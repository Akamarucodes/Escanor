/// Thin wrapper around the macOS Keychain (keyring crate, v1 API).
/// All functions take service/account so tests can use a throwaway entry.

#[cfg(test)] // only the keychain test uses it until the app saves keys from a settings screen
pub fn save_secret(service: &str, account: &str, secret: &str) -> Result<(), String> {
    let entry = keyring::Entry::new(service, account).map_err(|e| e.to_string())?;
    entry.set_password(secret).map_err(|e| e.to_string())
}

pub fn load_secret(service: &str, account: &str) -> Result<String, String> {
    let entry = keyring::Entry::new(service, account).map_err(|e| e.to_string())?;
    entry.get_password().map_err(|e| e.to_string())
}

#[cfg(test)] // only the keychain test uses it until the app removes keys from a settings screen
pub fn delete_secret(service: &str, account: &str) -> Result<(), String> {
    let entry = keyring::Entry::new(service, account).map_err(|e| e.to_string())?;
    entry.delete_credential().map_err(|e| e.to_string())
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
