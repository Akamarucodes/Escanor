// API key commands (P11, P13): save, check and remove the key of the chosen provider (a private key file, see keystore.rs) from Settings.
// The rules for a pasted key live in api_key.rs (tested there). Tests are written before the code (red first).

use crate::chat::KEYCHAIN_SERVICE;
use crate::keystore::{delete_secret, load_secret_cached, save_secret};
use crate::provider::selected_provider;
use crate::store::Store;
use std::sync::Mutex;

/// Is a key saved under `service`/`account`?
pub fn key_saved(service: &str, account: &str) -> bool {
    load_secret_cached(service, account).is_ok()
}

/// Whether a key is saved for `account`, without reading the key file when the app already knows: the answer recorded in the
/// store is used. Only when nothing is recorded yet (first run after an update) is `probe` called (it reads the key file),
/// and its answer is recorded so it is asked once.
pub fn saved_status(store: &Mutex<Store>, account: &str, probe: &dyn Fn() -> bool) -> bool {
    let known = match store.lock() {
        Ok(guard) => guard.key_saved_flag(account).ok().flatten(),
        Err(_) => None,
    };
    if let Some(saved) = known {
        return saved;
    }
    let answer = probe();
    record_saved(store, account, answer);
    answer
}

/// Records whether a key is saved for `account`. A store problem is ignored: the next status check asks the key file again.
pub fn record_saved(store: &Mutex<Store>, account: &str, saved: bool) {
    if let Ok(guard) = store.lock() {
        let _ = guard.set_key_saved_flag(account, saved);
    }
}

/// `save_key`, and on success record that a key is saved.
pub fn save_and_record(store: &Mutex<Store>, service: &str, account: &str, raw: &str) -> Result<(), String> {
    save_key(service, account, raw)?;
    record_saved(store, account, true);
    Ok(())
}

/// `remove_key`, and on success record that no key is saved.
pub fn remove_and_record(store: &Mutex<Store>, service: &str, account: &str) -> Result<(), String> {
    remove_key(service, account)?;
    record_saved(store, account, false);
    Ok(())
}

/// Checks the pasted key with `clean_key`, then saves it (replacing an older one). A refused key saves nothing.
pub fn save_key(service: &str, account: &str, raw: &str) -> Result<(), String> {
    let key = crate::api_key::clean_key(raw)?;
    save_secret(service, account, &key)
}

/// Removes the key. A key that is not there is not an error. The file is removed without reading it first: one that cannot
/// be read (damaged, or its permissions changed) may still hold a key.
pub fn remove_key(service: &str, account: &str) -> Result<(), String> {
    delete_secret(service, account)
}

/// True when a key is saved for the provider chosen in Settings (the key itself is never sent to the UI).
#[tauri::command]
pub fn api_key_status(store: tauri::State<'_, Mutex<Store>>) -> bool {
    let account = selected_provider(store.inner()).account;
    saved_status(store.inner(), account, &|| key_saved(KEYCHAIN_SERVICE, account))
}

/// Saves the key the user pasted into Settings for the chosen provider.
#[tauri::command]
pub fn save_api_key(store: tauri::State<'_, Mutex<Store>>, key: String) -> Result<(), String> {
    save_and_record(store.inner(), KEYCHAIN_SERVICE, selected_provider(store.inner()).account, &key)
}

/// Removes the saved key of the chosen provider.
#[tauri::command]
pub fn remove_api_key(store: tauri::State<'_, Mutex<Store>>) -> Result<(), String> {
    remove_and_record(store.inner(), KEYCHAIN_SERVICE, selected_provider(store.inner()).account)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::keystore::load_secret;

    const SERVICE: &str = "com.vivekkumar.escanor.test";

    fn account(tag: &str) -> String {
        format!("keytest-{tag}-{}", std::process::id())
    }

    #[test]
    fn a_saved_key_is_reported_loaded_and_trimmed_then_removed() {
        let a = account("roundtrip");
        assert!(!key_saved(SERVICE, &a));
        save_key(SERVICE, &a, "  AIzaSy-test-key-123\n").unwrap();
        assert!(key_saved(SERVICE, &a));
        assert_eq!(load_secret(SERVICE, &a).unwrap(), "AIzaSy-test-key-123");
        remove_key(SERVICE, &a).unwrap();
        assert!(!key_saved(SERVICE, &a));
    }

    #[test]
    fn removing_a_key_file_that_cannot_be_read_still_removes_it() {
        let a = account("damaged");
        save_key(SERVICE, &a, "first-key").unwrap();
        let file = crate::keystore::key_file(&std::env::temp_dir().join("escanor-key-tests"), SERVICE, &a).unwrap();
        // damaged on disk: part of a key is still in it, but it is not text any more
        std::fs::write(&file, b"AIzaSy-half-a-key\xff\xfe").unwrap();
        crate::keystore::forget_cached(SERVICE, &a);
        assert_eq!(remove_key(SERVICE, &a), Ok(()));
        assert!(!file.exists(), "Remove said it worked and the file is still there");
    }

    #[test]
    fn removing_a_key_that_is_not_there_is_fine() {
        let a = account("absent");
        assert_eq!(remove_key(SERVICE, &a), Ok(()));
        assert_eq!(remove_key(SERVICE, &a), Ok(()));
    }

    #[test]
    fn a_bad_key_is_refused_and_nothing_is_saved() {
        let a = account("bad");
        assert!(save_key(SERVICE, &a, "has a space").is_err());
        assert!(save_key(SERVICE, &a, "   ").is_err());
        assert!(!key_saved(SERVICE, &a));
    }

    #[test]
    fn saving_again_replaces_the_old_key() {
        let a = account("replace");
        save_key(SERVICE, &a, "first-key").unwrap();
        save_key(SERVICE, &a, "second-key").unwrap();
        assert_eq!(load_secret(SERVICE, &a).unwrap(), "second-key");
        remove_key(SERVICE, &a).unwrap();
    }

    #[test]
    fn a_failed_save_does_not_leak_the_key_in_the_error() {
        let a = account("leak");
        let err = save_key(SERVICE, &a, "LEAKCHECK has space").unwrap_err();
        assert!(!err.contains("LEAKCHECK"), "{err}");
    }
}

#[cfg(test)]
mod status_tests {
    use super::*;
    use std::cell::Cell;

    fn store() -> Mutex<Store> {
        Mutex::new(Store::open_in_memory().unwrap())
    }

    #[test]
    fn when_nothing_is_recorded_the_keychain_is_asked_once_and_the_answer_is_recorded() {
        let s = store();
        let asked = Cell::new(0);
        let probe = || { asked.set(asked.get() + 1); true };
        assert!(saved_status(&s, "gemini", &probe));
        assert!(saved_status(&s, "gemini", &probe));
        assert!(saved_status(&s, "gemini", &probe));
        assert_eq!(asked.get(), 1);
    }

    #[test]
    fn a_recorded_no_is_believed_without_asking_the_keychain() {
        let s = store();
        record_saved(&s, "claude", false);
        let asked = Cell::new(0);
        let probe = || { asked.set(asked.get() + 1); true };
        assert!(!saved_status(&s, "claude", &probe));
        assert_eq!(asked.get(), 0);
    }

    #[test]
    fn a_recorded_yes_is_believed_without_asking_the_keychain() {
        let s = store();
        record_saved(&s, "gemini", true);
        let probe = || -> bool { panic!("the Keychain must not be asked") };
        assert!(saved_status(&s, "gemini", &probe));
    }

    #[test]
    fn a_keychain_answer_of_no_is_recorded_too() {
        let s = store();
        let asked = Cell::new(0);
        let probe = || { asked.set(asked.get() + 1); false };
        assert!(!saved_status(&s, "openai", &probe));
        assert!(!saved_status(&s, "openai", &probe));
        assert_eq!(asked.get(), 1);
    }

    #[test]
    fn recording_for_one_account_does_not_change_another() {
        let s = store();
        record_saved(&s, "gemini", true);
        let probe = || false;
        assert!(!saved_status(&s, "claude", &probe));
    }

    #[test]
    fn saving_a_key_records_yes_and_removing_it_records_no() {
        let s = store();
        let a = format!("statustest-{}", std::process::id());
        save_and_record(&s, SERVICE_FOR_TESTS, &a, "AIzaSy-test-key-123").unwrap();
        let never = || -> bool { panic!("the Keychain must not be asked") };
        assert!(saved_status(&s, &a, &never));
        remove_and_record(&s, SERVICE_FOR_TESTS, &a).unwrap();
        assert!(!saved_status(&s, &a, &never));
    }

    #[test]
    fn a_refused_key_records_nothing() {
        let s = store();
        let a = format!("statusbad-{}", std::process::id());
        assert!(save_and_record(&s, SERVICE_FOR_TESTS, &a, "has a space").is_err());
        let probe = || false;
        assert!(!saved_status(&s, &a, &probe));
    }

    const SERVICE_FOR_TESTS: &str = "com.vivekkumar.escanor.test";
}
