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
