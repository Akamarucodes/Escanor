/// Thin wrapper around the macOS Keychain (keyring crate, v1 API).
/// All functions take service/account so tests can use a throwaway entry.

use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};

/// Keys already read from the Keychain in this run of the app. Every Keychain read can ask for the login password
/// (an unsigned app is not trusted by the item), so a key is read once per run and then kept in memory, instead of once
/// per model call. Only successful reads are kept; saving or deleting a key forgets its copy.
pub struct SecretCache {
    map: Mutex<HashMap<(String, String), String>>,
}

impl SecretCache {
    pub fn new() -> Self {
        SecretCache { map: Mutex::new(HashMap::new()) }
    }

    /// The cached key for `service`/`account`, or the result of `load` (cached when it succeeds). The lock is not held while `load` runs.
    pub fn get_or_load(&self, service: &str, account: &str, load: &dyn Fn(&str, &str) -> Result<String, String>) -> Result<String, String> {
        let id = (service.to_string(), account.to_string());
        let hit = { self.map.lock().unwrap_or_else(|e| e.into_inner()).get(&id).cloned() };
        if let Some(secret) = hit {
            return Ok(secret);
        }
        let secret = load(service, account)?;
        self.map.lock().unwrap_or_else(|e| e.into_inner()).insert(id, secret.clone());
        Ok(secret)
    }

    /// Drops the cached copy, so the next read goes to the Keychain.
    pub fn forget(&self, service: &str, account: &str) {
        self.map.lock().unwrap_or_else(|e| e.into_inner()).remove(&(service.to_string(), account.to_string()));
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

pub fn save_secret(service: &str, account: &str, secret: &str) -> Result<(), String> {
    let entry = keyring::Entry::new(service, account).map_err(|e| e.to_string())?;
    let result = entry.set_password(secret).map_err(|e| e.to_string());
    cache().forget(service, account);
    result
}

pub fn load_secret(service: &str, account: &str) -> Result<String, String> {
    let entry = keyring::Entry::new(service, account).map_err(|e| e.to_string())?;
    entry.get_password().map_err(|e| e.to_string())
}

pub fn delete_secret(service: &str, account: &str) -> Result<(), String> {
    let entry = keyring::Entry::new(service, account).map_err(|e| e.to_string())?;
    let result = entry.delete_credential().map_err(|e| e.to_string());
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
