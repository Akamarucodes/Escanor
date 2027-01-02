// Persona commands (P33): the Settings switch "Address me as master". The logic is two plain functions so tests need no running app.
// Tests are written before the code (red first).

use crate::store::Store;
use std::sync::Mutex;

/// Is the switch on? Off when nothing is saved or the store cannot be read, so a database problem never adds a title the user did not ask for.
pub fn read_call_master(store: &Mutex<Store>) -> bool {
    store.lock().ok().and_then(|guard| guard.call_master().ok()).unwrap_or(false)
}

/// Saves the switch.
pub fn write_call_master(store: &Mutex<Store>, on: bool) -> Result<(), String> {
    let guard = store.lock().map_err(|e| e.to_string())?;
    guard.set_call_master(on)
}

/// True when the user wants to be addressed as "master" (the Settings switch).
#[tauri::command]
pub fn get_call_master(store: tauri::State<'_, Mutex<Store>>) -> bool {
    read_call_master(store.inner())
}

/// Saves the Settings switch.
#[tauri::command]
pub fn set_call_master(store: tauri::State<'_, Mutex<Store>>, on: bool) -> Result<(), String> {
    write_call_master(store.inner(), on)
}

/// What is saved under "How should Escanor answer you?".
pub fn read_instructions(store: &Mutex<Store>) -> Result<String, String> {
    let guard = store.lock().map_err(|e| e.to_string())?;
    guard.instructions()
}

/// Saves it.
pub fn write_instructions(store: &Mutex<Store>, text: &str) -> Result<(), String> {
    let guard = store.lock().map_err(|e| e.to_string())?;
    guard.set_instructions(text)
}

#[tauri::command]
pub fn get_instructions(store: tauri::State<'_, Mutex<Store>>) -> Result<String, String> {
    read_instructions(store.inner())
}

#[tauri::command]
pub fn set_instructions(store: tauri::State<'_, Mutex<Store>>, text: String) -> Result<(), String> {
    write_instructions(store.inner(), &text)
}

#[cfg(test)]
mod instructions_tests {
    use super::*;

    #[test]
    fn what_is_written_is_read_back() {
        let store = Mutex::new(Store::open_in_memory().unwrap());
        write_instructions(&store, "Use simple words.").unwrap();
        assert_eq!(read_instructions(&store).unwrap(), "Use simple words.");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_switch_is_off_by_default() {
        let store = Mutex::new(Store::open_in_memory().unwrap());
        assert!(!read_call_master(&store));
    }

    #[test]
    fn a_store_that_cannot_be_locked_reads_as_off() {
        let store = Mutex::new(Store::open_in_memory().unwrap());
        let _ = std::thread::scope(|s| s.spawn(|| -> () { let _guard = store.lock().unwrap(); panic!("poison the lock on purpose") }).join());
        assert!(store.is_poisoned());
        assert!(!read_call_master(&store));
    }

    #[test]
    fn a_switch_that_cannot_be_read_reads_as_off() {
        let path = std::env::temp_dir().join(format!("escanor-persona-unreadable-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        let store = Mutex::new(Store::open_file(&path).unwrap());
        write_call_master(&store, true).unwrap();
        assert!(read_call_master(&store), "the saved on must be read while the table is there");
        rusqlite::Connection::open(&path).unwrap().execute_batch("DROP TABLE meta").unwrap();
        assert!(store.lock().unwrap().call_master().is_err(), "the test setup must make the switch unreadable");
        let read = read_call_master(&store);
        let _ = std::fs::remove_file(&path);
        assert!(!read);
    }

    #[test]
    fn a_saved_on_is_read_back_as_on_and_off_again() {
        let store = Mutex::new(Store::open_in_memory().unwrap());
        write_call_master(&store, true).unwrap();
        assert!(read_call_master(&store));
        write_call_master(&store, false).unwrap();
        assert!(!read_call_master(&store));
    }

    #[test]
    fn the_switch_is_stored_where_the_prompt_reads_it() {
        let store = Mutex::new(Store::open_in_memory().unwrap());
        write_call_master(&store, true).unwrap();
        assert!(store.lock().unwrap().call_master().unwrap());
    }
}
