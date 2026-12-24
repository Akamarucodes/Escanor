/// Where the API keys are kept: one small file per key in a private `keys` folder inside the app's data folder. The macOS Keychain is
/// not used, so macOS never asks for the login password for a key. The files are not encrypted; they are readable only by the user
/// (mode 0600 in a folder with mode 0700). All functions take service/account so tests can use throwaway names.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};

/// Keys already read from their file in this run of the app, so a key is read once per run and then kept in memory, instead of once
/// per model call. Only successful reads are kept; saving or deleting a key forgets its copy.
pub struct SecretCache {
    map: Mutex<HashMap<(String, String), String>>,
    /// Counts the calls to `forget`, so a key read before one is not remembered after it. It only changes while `map` is locked.
    forgets: AtomicU64,
}

impl SecretCache {
    pub fn new() -> Self {
        SecretCache { map: Mutex::new(HashMap::new()), forgets: AtomicU64::new(0) }
    }

    /// The cached key for `service`/`account`, or the result of `load` (cached when it succeeds). The lock is not held while `load` runs.
    pub fn get_or_load(&self, service: &str, account: &str, load: &dyn Fn(&str, &str) -> Result<String, String>) -> Result<String, String> {
        let id = (service.to_string(), account.to_string());
        let (hit, forgets) = {
            let map = self.map.lock().unwrap_or_else(|e| e.into_inner());
            (map.get(&id).cloned(), self.forgets.load(Ordering::SeqCst))
        };
        if let Some(secret) = hit {
            return Ok(secret);
        }
        let secret = load(service, account)?;
        let mut map = self.map.lock().unwrap_or_else(|e| e.into_inner());
        if self.forgets.load(Ordering::SeqCst) == forgets {
            map.insert(id, secret.clone());
        }
        Ok(secret)
    }

    /// Drops the cached copy, so the next read goes to the key file.
    pub fn forget(&self, service: &str, account: &str) {
        let mut map = self.map.lock().unwrap_or_else(|e| e.into_inner());
        self.forgets.fetch_add(1, Ordering::SeqCst);
        map.remove(&(service.to_string(), account.to_string()));
    }
}

static CACHE: OnceLock<SecretCache> = OnceLock::new();

fn cache() -> &'static SecretCache {
    CACHE.get_or_init(SecretCache::new)
}

/// Like `load_secret`, but a key that was already read in this run comes from memory.
pub fn load_secret_cached(service: &str, account: &str) -> Result<String, String> {
    cache().get_or_load(service, account, &load_secret)
}

/// Drops the copy kept in memory (tests that change a key file behind the store's back).
#[cfg(test)]
pub fn forget_cached(service: &str, account: &str) {
    cache().forget(service, account);
}

static KEY_FOLDER: OnceLock<PathBuf> = OnceLock::new();

/// Tells the key store which folder holds the key files. Called once at start-up with a `keys` folder inside the app data folder.
pub fn use_key_folder(dir: PathBuf) {
    let _ = KEY_FOLDER.set(dir);
}

fn key_folder() -> Result<PathBuf, String> {
    if cfg!(test) {
        return Ok(std::env::temp_dir().join("escanor-key-tests"));
    }
    KEY_FOLDER.get().cloned().ok_or_else(|| "the folder for the API keys is not set up".to_string())
}

/// The file that holds the key of `account` under `service`. A name may only use letters, digits, '.', '-' and '_' (and not "__",
/// which separates the two parts), so a name can never point outside the folder or collide with another key.
pub fn key_file(dir: &Path, service: &str, account: &str) -> Result<PathBuf, String> {
    for part in [service, account] {
        let allowed = !part.is_empty()
            && part.len() <= 120
            && !part.contains("__")
            && part.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_');
        if !allowed {
            return Err("the name of a key may only use letters, digits, '.', '-' and '_'".to_string());
        }
    }
    Ok(dir.join(format!("{service}__{account}.key")))
}

/// Saves the key in `dir`, replacing an older one. The key is written to a temporary file that only the user can read and then renamed
/// into place, so a half-written key is never read. No error message contains the key.
pub fn save_secret_in(dir: &Path, service: &str, account: &str, secret: &str) -> Result<(), String> {
    let path = key_file(dir, service, account)?;
    std::fs::create_dir_all(dir).map_err(|e| format!("cannot create the folder for the API keys: {e}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(dir, std::fs::Permissions::from_mode(0o700));
    }
    let tmp = path.with_extension("tmp");
    let _ = std::fs::remove_file(&tmp);
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let written = options.open(&tmp).and_then(|mut file| {
        use std::io::Write;
        file.write_all(secret.as_bytes())?;
        file.sync_all()
    });
    if let Err(e) = written {
        let _ = std::fs::remove_file(&tmp);
        return Err(format!("cannot save the key: {e}"));
    }
    std::fs::rename(&tmp, &path).map_err(|e| {
        let _ = std::fs::remove_file(&tmp);
        format!("cannot save the key: {e}")
    })
}

/// Reads the key from `dir`. A missing or empty file is "no key saved".
pub fn load_secret_in(dir: &Path, service: &str, account: &str) -> Result<String, String> {
    let path = key_file(dir, service, account)?;
    match std::fs::read_to_string(&path) {
        Ok(text) => {
            let key = text.trim().to_string();
            if key.is_empty() { Err("No key saved".to_string()) } else { Ok(key) }
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Err("No key saved".to_string()),
        Err(e) => Err(format!("cannot read the key: {e}")),
    }
}

/// Deletes the key from `dir`, and the temporary file a stopped save may have left beside it, which holds a key too.
/// A key that is not there is not an error.
pub fn delete_secret_in(dir: &Path, service: &str, account: &str) -> Result<(), String> {
    let path = key_file(dir, service, account)?;
    for file in [path.with_extension("tmp"), path] {
        match std::fs::remove_file(&file) {
            Ok(()) => {}
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return Err(format!("cannot remove the key: {e}")),
        }
    }
    Ok(())
}

pub fn save_secret(service: &str, account: &str, secret: &str) -> Result<(), String> {
    let result = key_folder().and_then(|dir| save_secret_in(&dir, service, account, secret));
    cache().forget(service, account);
    result
}

pub fn load_secret(service: &str, account: &str) -> Result<String, String> {
    load_secret_in(&key_folder()?, service, account)
}

pub fn delete_secret(service: &str, account: &str) -> Result<(), String> {
    let result = key_folder().and_then(|dir| delete_secret_in(&dir, service, account));
    cache().forget(service, account);
    result
}

#[cfg(test)]
mod cache_tests {
    use super::*;
    use std::cell::Cell;

    fn found<'a>(secret: &'static str, calls: &'a Cell<u32>) -> impl Fn(&str, &str) -> Result<String, String> + 'a {
        move |_, _| { calls.set(calls.get() + 1); Ok(secret.to_string()) }
    }

    #[test]
    fn a_key_is_read_from_the_keychain_once_and_then_served_from_memory() {
        let cache = SecretCache::new();
        let calls = Cell::new(0);
        let load = found("k1", &calls);
        assert_eq!(cache.get_or_load("svc", "acc", &load), Ok("k1".to_string()));
        assert_eq!(cache.get_or_load("svc", "acc", &load), Ok("k1".to_string()));
        assert_eq!(cache.get_or_load("svc", "acc", &load), Ok("k1".to_string()));
        assert_eq!(calls.get(), 1);
    }

    #[test]
    fn a_failed_read_is_not_remembered() {
        let cache = SecretCache::new();
        let calls = Cell::new(0);
        let missing = |_: &str, _: &str| -> Result<String, String> { calls.set(calls.get() + 1); Err("No matching entry".to_string()) };
        assert_eq!(cache.get_or_load("svc", "acc", &missing), Err("No matching entry".to_string()));
        assert_eq!(cache.get_or_load("svc", "acc", &missing), Err("No matching entry".to_string()));
        assert_eq!(calls.get(), 2);
    }

    #[test]
    fn forgetting_a_key_makes_the_next_read_go_to_the_keychain_again() {
        let cache = SecretCache::new();
        let calls = Cell::new(0);
        let load = found("k1", &calls);
        cache.get_or_load("svc", "acc", &load).unwrap();
        cache.forget("svc", "acc");
        cache.get_or_load("svc", "acc", &load).unwrap();
        assert_eq!(calls.get(), 2);
    }

    #[test]
    fn each_account_has_its_own_entry() {
        let cache = SecretCache::new();
        let by_account = |_: &str, account: &str| -> Result<String, String> { Ok(format!("key-of-{account}")) };
        assert_eq!(cache.get_or_load("svc", "gemini", &by_account), Ok("key-of-gemini".to_string()));
        assert_eq!(cache.get_or_load("svc", "claude", &by_account), Ok("key-of-claude".to_string()));
        cache.forget("svc", "gemini");
        let calls = Cell::new(0);
        let counting = found("fresh", &calls);
        assert_eq!(cache.get_or_load("svc", "claude", &counting), Ok("key-of-claude".to_string()));
        assert_eq!(calls.get(), 0);
    }

    #[test]
    fn saving_and_deleting_through_the_keychain_wrappers_forget_the_cached_key() {
        let service = "com.vivekkumar.escanor.test";
        let account = format!("cachetest-{}", std::process::id());
        save_secret(service, &account, "first").unwrap();
        assert_eq!(load_secret_cached(service, &account), Ok("first".to_string()));
        save_secret(service, &account, "second").unwrap();
        assert_eq!(load_secret_cached(service, &account), Ok("second".to_string()));
        delete_secret(service, &account).unwrap();
        assert!(load_secret_cached(service, &account).is_err());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn saves_loads_and_deletes_a_secret() {
        let service = "com.vivekkumar.escanor.test";
        let account = format!("test-{}", std::process::id());

        save_secret(service, &account, "sk-test-123").expect("save should succeed");
        assert_eq!(load_secret(service, &account).expect("load should succeed"), "sk-test-123");
        delete_secret(service, &account).expect("delete should succeed");
        assert!(load_secret(service, &account).is_err(), "secret must be gone after delete");
    }
}

#[cfg(test)]
mod file_tests {
    use super::*;

    const SERVICE: &str = "com.vivekkumar.escanor.test";

    fn fresh_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("escanor-keyfile-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        dir
    }

    #[test]
    fn removing_a_key_also_removes_what_a_stopped_save_left() {
        let dir = fresh_dir("leftover-tmp");
        save_secret_in(&dir, SERVICE, "gemini-api-key", "first-key").unwrap();
        // the app was stopped between writing the new key and renaming it into place
        let tmp = key_file(&dir, SERVICE, "gemini-api-key").unwrap().with_extension("tmp");
        std::fs::write(&tmp, "second-key").unwrap();
        delete_secret_in(&dir, SERVICE, "gemini-api-key").unwrap();
        assert!(!tmp.exists(), "a key is still on disk after it was removed");
    }

    #[test]
    fn a_key_removed_while_it_was_being_read_is_not_kept_in_memory() {
        let cache = SecretCache::new();
        // the removal lands between reading the file and remembering what was read
        let read_then_removed = |s: &str, a: &str| {
            cache.forget(s, a);
            Ok("old-key".to_string())
        };
        assert_eq!(cache.get_or_load(SERVICE, "x", &read_then_removed), Ok("old-key".to_string()));
        assert_eq!(cache.get_or_load(SERVICE, "x", &|_, _| Err("No key saved".to_string())), Err("No key saved".to_string()));
    }

    #[test]
    fn a_key_is_saved_loaded_replaced_and_deleted() {
        let dir = fresh_dir("roundtrip");
        save_secret_in(&dir, SERVICE, "gemini-api-key", "first-key").unwrap();
        assert_eq!(load_secret_in(&dir, SERVICE, "gemini-api-key"), Ok("first-key".to_string()));
        save_secret_in(&dir, SERVICE, "gemini-api-key", "second-key").unwrap();
        assert_eq!(load_secret_in(&dir, SERVICE, "gemini-api-key"), Ok("second-key".to_string()));
        delete_secret_in(&dir, SERVICE, "gemini-api-key").unwrap();
        assert!(load_secret_in(&dir, SERVICE, "gemini-api-key").is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[cfg(unix)]
    #[test]
    fn the_key_file_and_its_folder_can_be_read_only_by_the_user() {
        use std::os::unix::fs::PermissionsExt;
        let dir = fresh_dir("private");
        save_secret_in(&dir, SERVICE, "claude", "k").unwrap();
        let file_mode = std::fs::metadata(key_file(&dir, SERVICE, "claude").unwrap()).unwrap().permissions().mode() & 0o777;
        let dir_mode = std::fs::metadata(&dir).unwrap().permissions().mode() & 0o777;
        assert_eq!(file_mode, 0o600);
        assert_eq!(dir_mode, 0o700);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[cfg(unix)]
    #[test]
    fn saving_over_a_file_with_looser_permissions_makes_it_private_again() {
        use std::os::unix::fs::PermissionsExt;
        let dir = fresh_dir("loose");
        std::fs::create_dir_all(&dir).unwrap();
        let path = key_file(&dir, SERVICE, "openai-api-key").unwrap();
        std::fs::write(&path, "old").unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o644)).unwrap();
        save_secret_in(&dir, SERVICE, "openai-api-key", "new").unwrap();
        assert_eq!(std::fs::metadata(&path).unwrap().permissions().mode() & 0o777, 0o600);
        assert_eq!(load_secret_in(&dir, SERVICE, "openai-api-key"), Ok("new".to_string()));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_key_that_is_not_there_cannot_be_loaded_and_deleting_it_is_fine() {
        let dir = fresh_dir("absent");
        assert!(load_secret_in(&dir, SERVICE, "openai-api-key").is_err());
        assert_eq!(delete_secret_in(&dir, SERVICE, "openai-api-key"), Ok(()));
        assert!(!dir.exists(), "reading or deleting must not create the folder");
    }

    #[test]
    fn a_name_cannot_point_outside_the_key_folder() {
        let dir = fresh_dir("names");
        for bad in ["../evil", "a/b", "a\\b", "", "has space", "tab\there", "nul\0x", "é", "a__b"] {
            assert!(save_secret_in(&dir, SERVICE, bad, "k").is_err(), "{bad:?}");
            assert!(load_secret_in(&dir, SERVICE, bad).is_err(), "{bad:?}");
            assert!(delete_secret_in(&dir, SERVICE, bad).is_err(), "{bad:?}");
        }
        assert!(save_secret_in(&dir, "bad/service", "gemini-api-key", "k").is_err());
        assert!(!dir.exists(), "a refused name must not create anything");
    }

    #[test]
    fn the_names_the_app_uses_give_one_distinct_file_each() {
        let dir = PathBuf::from("/keys");
        let a = key_file(&dir, "com.vivekkumar.escanor", "gemini-api-key").unwrap();
        let b = key_file(&dir, "com.vivekkumar.escanor", "anthropic-api-key").unwrap();
        let c = key_file(&dir, "com.vivekkumar.escanor", "openai-api-key").unwrap();
        assert_eq!(a, PathBuf::from("/keys/com.vivekkumar.escanor__gemini-api-key.key"));
        assert!(a != b && b != c && a != c);
        assert_eq!(a.parent(), Some(dir.as_path()));
    }

    #[test]
    fn saving_leaves_no_temporary_file_and_no_other_file_in_the_folder() {
        let dir = fresh_dir("tmp");
        save_secret_in(&dir, SERVICE, "gemini-api-key", "k1").unwrap();
        save_secret_in(&dir, SERVICE, "gemini-api-key", "k2").unwrap();
        let names: Vec<String> = std::fs::read_dir(&dir).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().to_string()).collect();
        assert_eq!(names, vec![format!("{SERVICE}__gemini-api-key.key")]);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_failed_save_does_not_put_the_key_in_the_error() {
        let dir = fresh_dir("blocked");
        std::fs::create_dir_all(&dir).unwrap();
        let blocker = dir.join("not-a-folder");
        std::fs::write(&blocker, "x").unwrap();
        let err = save_secret_in(&blocker.join("keys"), SERVICE, "gemini-api-key", "SECRET-VALUE-123").unwrap_err();
        assert!(!err.contains("SECRET-VALUE-123"), "{err}");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_failed_write_or_rename_does_not_put_the_key_in_the_error_or_leave_a_temporary_file() {
        let dir = fresh_dir("failwrite");
        std::fs::create_dir_all(&dir).unwrap();
        // the temporary file name is taken by a folder: the write fails
        let tmp = key_file(&dir, SERVICE, "gemini-api-key").unwrap().with_extension("tmp");
        std::fs::create_dir_all(&tmp).unwrap();
        let err = save_secret_in(&dir, SERVICE, "gemini-api-key", "SECRET-VALUE-123").unwrap_err();
        assert!(!err.contains("SECRET-VALUE-123"), "{err}");
        std::fs::remove_dir_all(&tmp).unwrap();
        // the key file name is taken by a folder with something in it: the rename fails and the temporary file is removed again
        let path = key_file(&dir, SERVICE, "claude").unwrap();
        std::fs::create_dir_all(path.join("inside")).unwrap();
        let err = save_secret_in(&dir, SERVICE, "claude", "SECRET-VALUE-456").unwrap_err();
        assert!(!err.contains("SECRET-VALUE-456"), "{err}");
        assert!(!path.with_extension("tmp").exists());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_key_file_edited_by_hand_with_a_trailing_newline_still_loads_the_key() {
        let dir = fresh_dir("newline");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(key_file(&dir, SERVICE, "gemini-api-key").unwrap(), "AIzaSy-test\n").unwrap();
        assert_eq!(load_secret_in(&dir, SERVICE, "gemini-api-key"), Ok("AIzaSy-test".to_string()));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn an_empty_key_file_counts_as_no_key() {
        let dir = fresh_dir("empty");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(key_file(&dir, SERVICE, "claude").unwrap(), "  \n").unwrap();
        assert!(load_secret_in(&dir, SERVICE, "claude").is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn each_provider_has_its_own_key() {
        let dir = fresh_dir("two");
        save_secret_in(&dir, SERVICE, "gemini-api-key", "g").unwrap();
        save_secret_in(&dir, SERVICE, "anthropic-api-key", "a").unwrap();
        delete_secret_in(&dir, SERVICE, "gemini-api-key").unwrap();
        assert!(load_secret_in(&dir, SERVICE, "gemini-api-key").is_err());
        assert_eq!(load_secret_in(&dir, SERVICE, "anthropic-api-key"), Ok("a".to_string()));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
