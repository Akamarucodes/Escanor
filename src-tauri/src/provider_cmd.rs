// Provider commands, Tauri part (P13 batch B): the JSON the Settings screen receives and the commands it can call.
// The logic lives in provider.rs (tested there); this file only converts and forwards.
// Tests are written before the code (red first). The key itself never appears here, only whether one is saved.

use crate::chat::KEYCHAIN_SERVICE;
use crate::provider::{self, Provider, PROVIDERS};
use crate::store::Store;
use serde::Serialize;
use std::sync::Mutex;

/// One provider as the Settings screen receives it. No URL, account name or key: only what the screen shows.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct ProviderView {
    pub id: String,
    pub label: String,
    pub key_hint: String,
    pub selected: bool,
    pub key_saved: bool,
}

/// All providers in Settings order, with `selected` marked and `key_saved` answered by `key_saved` for each one.
pub fn provider_views(selected: &Provider, key_saved: &dyn Fn(&Provider) -> bool) -> Vec<ProviderView> {
    PROVIDERS
        .iter()
        .map(|p| ProviderView {
            id: p.id.to_string(),
            label: p.label.to_string(),
            key_hint: p.key_hint.to_string(),
            selected: p.id == selected.id,
            key_saved: key_saved(p),
        })
        .collect()
}

/// The optional workspace ID field as the Settings screen receives it: whether the chosen provider has one, and the saved value.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct WorkspaceView {
    pub offered: bool,
    pub value: String,
}

/// The workspace field for `provider`. A provider without the field never shows a value.
pub fn workspace_view(provider: &Provider, saved: Option<&str>) -> WorkspaceView {
    let offered = provider::workspace_id_offered(provider);
    WorkspaceView { offered, value: if offered { saved.unwrap_or("").to_string() } else { String::new() } }
}

/// The workspace ID field for the chosen provider, with its saved value.
#[tauri::command]
pub fn get_workspace_id(store: tauri::State<'_, Mutex<Store>>) -> WorkspaceView {
    let selected = provider::selected_provider(store.inner());
    workspace_view(selected, provider::saved_workspace_id(store.inner()).as_deref())
}

/// Saves the workspace ID typed in Settings (empty clears it).
#[tauri::command]
pub fn set_workspace_id(store: tauri::State<'_, Mutex<Store>>, value: String) -> Result<(), String> {
    provider::save_workspace_id(store.inner(), &value)
}

/// The providers for the Settings picker, with the chosen one marked and whether a key is saved for each.
#[tauri::command]
pub fn list_providers(store: tauri::State<'_, Mutex<Store>>) -> Vec<ProviderView> {
    let selected = provider::selected_provider(store.inner());
    provider_views(selected, &|p| crate::api_key_cmd::saved_status(store.inner(), p.account, &|| crate::api_key_cmd::key_saved(KEYCHAIN_SERVICE, p.account)))
}

/// Saves the provider the user picked.
#[tauri::command]
pub fn set_provider_choice(store: tauri::State<'_, Mutex<Store>>, id: String) -> Result<(), String> {
    provider::choose_provider(store.inner(), &id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::provider::{provider_by_id, PROVIDERS};

    fn claude() -> &'static crate::provider::Provider {
        provider_by_id("claude").unwrap()
    }

    #[test]
    fn every_provider_is_listed_in_settings_order() {
        let views = provider_views(provider_by_id("gemini").unwrap(), &|_| false);
        let ids: Vec<&str> = views.iter().map(|v| v.id.as_str()).collect();
        assert_eq!(ids, vec!["gemini", "claude", "openai"]);
        assert_eq!(views.len(), PROVIDERS.len());
    }

    #[test]
    fn exactly_the_selected_provider_is_marked() {
        let views = provider_views(claude(), &|_| false);
        assert_eq!(views.iter().filter(|v| v.selected).count(), 1);
        assert!(views.iter().find(|v| v.id == "claude").unwrap().selected);
        assert!(!views.iter().find(|v| v.id == "gemini").unwrap().selected);
    }

    #[test]
    fn the_key_flag_comes_from_the_check_for_each_provider() {
        let views = provider_views(claude(), &|p| p.id == "gemini");
        assert!(views.iter().find(|v| v.id == "gemini").unwrap().key_saved);
        assert!(!views.iter().find(|v| v.id == "claude").unwrap().key_saved);
    }

    #[test]
    fn labels_and_hints_come_from_the_table() {
        let views = provider_views(claude(), &|_| false);
        for (v, p) in views.iter().zip(PROVIDERS.iter()) {
            assert_eq!(v.label, p.label);
            assert_eq!(v.key_hint, p.key_hint);
        }
    }

    #[test]
    fn the_json_has_exactly_the_fields_the_ui_needs_and_no_key_or_url() {
        let views = provider_views(claude(), &|_| true);
        let json = serde_json::to_value(&views).unwrap();
        let first = json[0].as_object().unwrap();
        let mut keys: Vec<&str> = first.keys().map(|k| k.as_str()).collect();
        keys.sort();
        assert_eq!(keys, vec!["id", "key_hint", "key_saved", "label", "selected"]);
        let text = json.to_string();
        assert!(!text.contains("https://"), "{text}");
        assert!(!text.contains("api-key"), "{text}");
    }

    #[test]
    fn only_claude_offers_the_workspace_field_and_shows_the_saved_value() {
        let v = workspace_view(claude(), Some("wrkspc_1"));
        assert!(v.offered);
        assert_eq!(v.value, "wrkspc_1");
        let g = workspace_view(provider_by_id("gemini").unwrap(), Some("wrkspc_1"));
        assert!(!g.offered);
        assert_eq!(g.value, "", "a provider without the field never shows a value");
    }

    #[test]
    fn with_nothing_saved_the_workspace_value_is_empty() {
        let v = workspace_view(claude(), None);
        assert!(v.offered);
        assert_eq!(v.value, "");
    }

    #[test]
    fn the_workspace_json_has_exactly_offered_and_value() {
        let json = serde_json::to_value(workspace_view(claude(), Some("wrkspc_1"))).unwrap();
        let mut keys: Vec<&str> = json.as_object().unwrap().keys().map(|k| k.as_str()).collect();
        keys.sort();
        assert_eq!(keys, vec!["offered", "value"]);
    }
}
