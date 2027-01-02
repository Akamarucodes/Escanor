// Settings > What Escanor remembers (P276): the saved facts, listed and removable by the person. The model can only add or remove one
// through an Allow card; these are for the Settings buttons and are not tools the model can call.
// Tests are written before the code (red first).

use crate::store::{Store, StoredFact};
use std::sync::Mutex;

/// The saved facts, oldest first.
pub fn read_memories(store: &Mutex<Store>) -> Result<Vec<StoredFact>, String> {
    let guard = store.lock().map_err(|e| e.to_string())?;
    guard.list_facts()
}

/// Removes one. False when there is no fact with this id.
pub fn remove_memory(store: &Mutex<Store>, id: i64) -> Result<bool, String> {
    let guard = store.lock().map_err(|e| e.to_string())?;
    guard.delete_fact(id)
}

#[tauri::command]
pub fn list_memories(store: tauri::State<'_, Mutex<Store>>) -> Result<Vec<StoredFact>, String> {
    read_memories(store.inner())
}

#[tauri::command]
pub fn delete_memory(store: tauri::State<'_, Mutex<Store>>, id: i64) -> Result<bool, String> {
    remove_memory(store.inner(), id)
}

#[cfg(test)]
mod memory_tests {
    use super::*;

    fn two_facts() -> (Mutex<Store>, i64, i64) {
        let store = Store::open_in_memory().unwrap();
        let tea = store.add_fact("likes tea", 1000).unwrap();
        let mac = store.add_fact("uses a Mac", 2000).unwrap();
        (Mutex::new(store), tea, mac)
    }

    fn texts(store: &Mutex<Store>) -> Vec<String> {
        read_memories(store).unwrap().into_iter().map(|f| f.text).collect()
    }

    #[test]
    fn the_saved_facts_are_listed_oldest_first() {
        let (store, _, _) = two_facts();
        assert_eq!(texts(&store), ["likes tea", "uses a Mac"]);
    }

    #[test]
    fn forgetting_removes_only_that_fact() {
        let (store, tea, _) = two_facts();
        assert!(remove_memory(&store, tea).unwrap());
        assert_eq!(texts(&store), ["uses a Mac"]);
        assert!(!remove_memory(&store, tea).unwrap(), "it is already gone");
    }

    #[test]
    fn a_forgotten_fact_leaves_what_the_model_is_told() {
        let (store, tea, _) = two_facts();
        assert!(crate::backend::system_prompt_for(&store).contains("likes tea"));
        remove_memory(&store, tea).unwrap();
        let prompt = crate::backend::system_prompt_for(&store);
        assert!(!prompt.contains("likes tea"), "a forgotten fact is still sent");
        assert!(prompt.contains("uses a Mac"));
    }
}
