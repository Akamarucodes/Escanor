// Provider table (P13, batch A): which model providers Escanor can talk to, and what is different about each one.
// Tests are written before the code (red first). Nothing here reads or stores a key; the account name is only
// the label the key is saved under (api_key_cmd.rs does the saving).

use crate::chat::{GEMINI_ACCOUNT, GEMINI_MODELS, GEMINI_URL, IMAGE_MODEL, SMART_MODEL};
use crate::store::Store;
use std::sync::Mutex;

/// One model provider that speaks the OpenAI chat-completions format.
#[derive(Debug)]
pub struct Provider {
    /// Short stable name, saved as the user's choice. Lowercase letters, digits and dashes only.
    pub id: &'static str,
    /// The name shown in Settings.
    pub label: &'static str,
    /// The full chat-completions URL.
    pub url: &'static str,
    /// The account the key is saved under, which names its key file (the service is always KEYCHAIN_SERVICE).
    pub account: &'static str,
    /// The models tried in order for an ordinary request.
    pub models: &'static [&'static str],
    /// Tried first for a hard task, when the provider has one.
    pub smart_model: Option<&'static str>,
    /// The only model used for a request that carries an image; None means images are not offered.
    pub image_model: Option<&'static str>,
    /// One short line shown under the key field.
    pub key_hint: &'static str,
}

/// The provider used until the user chooses another one. It is the one Escanor has always used.
pub const DEFAULT_PROVIDER_ID: &str = "gemini";

/// Every provider Escanor can use, in the order Settings lists them. The first one is the default.
/// Claude goes through Anthropic's OpenAI-compatible endpoint (documented as a layer for testing and comparison);
/// it has not been tried with a real key yet.
/// OpenAI uses its own chat-completions endpoint. The model names come from the model list returned for the user's key
/// (probe run 2026-11-15), but no chat request has succeeded yet (HTTP 429, no credits), so it is untested end to end.
pub static PROVIDERS: [Provider; 3] = [
    Provider {
        id: "gemini",
        label: "Google Gemini",
        url: GEMINI_URL,
        account: GEMINI_ACCOUNT,
        models: &GEMINI_MODELS,
        smart_model: Some(SMART_MODEL),
        image_model: Some(IMAGE_MODEL),
        key_hint: "Get a free key at aistudio.google.com/apikey. It is kept in a private file on this Mac, never in the app's chats.",
    },
    Provider {
        id: "claude",
        label: "Anthropic Claude",
        url: "https://api.anthropic.com/v1/chat/completions",
        account: "anthropic-api-key",
        models: &["claude-haiku-5-5"],
        smart_model: Some("claude-sonnet-5-5"),
        image_model: None,
        key_hint: "Create an API key in the Claude Console; API use is billed separately from a Claude.ai plan. It is kept in a private file on this Mac, never in the app's chats.",
    },
    Provider {
        id: "openai",
        label: "OpenAI GPT",
        url: "https://api.openai.com/v1/chat/completions",
        account: "openai-api-key",
        models: &["gpt-4.1-mini"],
        smart_model: Some("gpt-4.1"),
        image_model: None,
        key_hint: "Create an API key in the OpenAI dashboard; API use is billed separately from a ChatGPT plan. It is kept in a private file on this Mac, never in the app's chats.",
    },
];

/// The default provider.
pub fn default_provider() -> &'static Provider {
    PROVIDERS.iter().find(|p| p.id == DEFAULT_PROVIDER_ID).unwrap_or(&PROVIDERS[0])
}

/// The ids of all providers, in Settings order.
#[allow(dead_code)] // only the tests list the ids; Settings gets the full list from provider_cmd.rs
pub fn provider_ids() -> Vec<&'static str> {
    PROVIDERS.iter().map(|p| p.id).collect()
}

/// Looks a provider up by its exact id. An unknown id is refused; the message repeats at most 40 characters of it.
pub fn provider_by_id(id: &str) -> Result<&'static Provider, String> {
    PROVIDERS.iter().find(|p| p.id == id).ok_or_else(|| {
        let shown: String = id.chars().take(40).collect();
        format!("unknown provider: {shown}")
    })
}

/// The provider for a saved id. A missing or stale id (one no longer in the table) gives the default provider.
pub fn provider_or_default(saved: Option<&str>) -> &'static Provider {
    saved.and_then(|id| provider_by_id(id).ok()).unwrap_or_else(default_provider)
}

/// The provider the user chose in Settings. If nothing is saved, the saved id is stale or the store cannot be read,
/// the default provider is used, so a database problem never breaks the chat.
pub fn selected_provider(store: &Mutex<Store>) -> &'static Provider {
    let saved = match store.lock() {
        Ok(guard) => guard.saved_provider().ok().flatten(),
        Err(_) => None,
    };
    provider_or_default(saved.as_deref())
}

/// Saves the provider the user picked. Only ids in the table are accepted.
pub fn choose_provider(store: &Mutex<Store>, id: &str) -> Result<(), String> {
    let guard = store.lock().map_err(|_| "the settings store is busy".to_string())?;
    guard.set_provider(id)
}

/// The header that tells Anthropic which workspace a personal or service account key belongs to.
pub const WORKSPACE_ID_HEADER: &str = "anthropic-workspace-id";

/// The longest workspace ID Settings accepts.
const MAX_WORKSPACE_ID: usize = 100;

/// Whether Settings offers the optional workspace ID field for `provider`. Only Claude has one: Anthropic requires the
/// header for personal and service account keys that are not tied to a workspace (workspace keys work without it).
pub fn workspace_id_offered(provider: &Provider) -> bool {
    provider.id == "claude"
}

/// Checks a workspace ID typed in Settings. Surrounding spaces are removed; an empty value means "none" (clears it).
/// Only letters, digits, dashes and underscores are accepted, at most 100 characters, so the value is always a safe header value.
/// The refusal never repeats what was typed.
pub fn clean_workspace_id(raw: &str) -> Result<Option<String>, String> {
    let id = raw.trim();
    if id.is_empty() {
        return Ok(None);
    }
    // a key pasted into this field would be kept in the database and sent as a header: Google's keys start "AIza", Claude's and OpenAI's "sk-"
    if id.starts_with("AIza") || id.starts_with("sk-") {
        return Err("That looks like an API key, not a workspace ID. Paste it under API key instead.".to_string());
    }
    if id.chars().count() > MAX_WORKSPACE_ID || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-') {
        return Err("A workspace ID has only letters, digits, dashes and underscores, and at most 100 characters.".to_string());
    }
    Ok(Some(id.to_string()))
}

/// The extra headers every request to `provider` carries besides the bearer key: the workspace ID header for Claude when a
/// valid ID is saved, nothing for any other provider.
pub fn request_headers(provider: &Provider, workspace_id: Option<&str>) -> Vec<(&'static str, String)> {
    if !workspace_id_offered(provider) {
        return Vec::new();
    }
    match workspace_id.map(clean_workspace_id) {
        Some(Ok(Some(id))) => vec![(WORKSPACE_ID_HEADER, id)],
        _ => Vec::new(),
    }
}

/// The saved workspace ID. A store that cannot be read gives None, so a database problem never breaks the chat.
pub fn saved_workspace_id(store: &Mutex<Store>) -> Option<String> {
    match store.lock() {
        Ok(guard) => guard.workspace_id().ok().flatten(),
        Err(_) => None,
    }
}

/// Saves the workspace ID typed in Settings (empty clears it). A value `clean_workspace_id` refuses is not saved.
pub fn save_workspace_id(store: &Mutex<Store>, raw: &str) -> Result<(), String> {
    let guard = store.lock().map_err(|_| "the settings store is busy".to_string())?;
    guard.set_workspace_id(raw)
}

#[cfg(test)]
mod tests {
    #[test]
    fn an_api_key_pasted_as_a_workspace_id_is_refused_and_not_repeated() {
        for key in ["AIzaSyA1234567890abcdefghijklmnopqrstu", "sk-proj-abcdefghij1234567890"] {
            let err = super::clean_workspace_id(key).expect_err("a key must not be saved as a workspace ID");
            assert!(!err.contains(&key[..8]) && err.contains("API key"), "{err}");
        }
        assert_eq!(super::clean_workspace_id("wrkspc_01AbCd-9"), Ok(Some("wrkspc_01AbCd-9".to_string())));
    }

    use super::*;
    use crate::chat::{GEMINI_ACCOUNT, GEMINI_MODELS, GEMINI_URL, IMAGE_MODEL, SMART_MODEL};
    use std::collections::HashSet;

    #[test]
    fn the_default_provider_is_gemini_so_existing_installs_do_not_change() {
        assert_eq!(DEFAULT_PROVIDER_ID, "gemini");
        assert_eq!(default_provider().id, "gemini");
        assert_eq!(provider_by_id("gemini").unwrap().id, "gemini");
        assert_eq!(PROVIDERS[0].id, DEFAULT_PROVIDER_ID);
    }

    #[test]
    fn the_gemini_entry_is_exactly_what_chat_rs_uses_today() {
        let g = provider_by_id("gemini").unwrap();
        assert_eq!(g.url, GEMINI_URL);
        assert_eq!(g.account, GEMINI_ACCOUNT);
        assert_eq!(g.models, &GEMINI_MODELS[..]);
        assert_eq!(g.smart_model, Some(SMART_MODEL));
        assert_eq!(g.image_model, Some(IMAGE_MODEL));
    }

    #[test]
    fn the_claude_entry_uses_anthropics_openai_compatible_endpoint_and_its_own_key() {
        let c = provider_by_id("claude").unwrap();
        assert_eq!(c.url, "https://api.anthropic.com/v1/chat/completions");
        assert_eq!(c.account, "anthropic-api-key");
        assert_eq!(c.models, &["claude-haiku-5-5"][..]);
        assert_eq!(c.smart_model, Some("claude-sonnet-5-5"));
        // Not probed on this layer, so images stay off for it.
        assert_eq!(c.image_model, None);
    }

    #[test]
    fn the_openai_entry_uses_openais_chat_completions_endpoint_and_its_own_key() {
        let o = provider_by_id("openai").unwrap();
        assert_eq!(o.label, "OpenAI GPT");
        assert_eq!(o.url, "https://api.openai.com/v1/chat/completions");
        // The same account the earlier OpenAI key test already used.
        assert_eq!(o.account, "openai-api-key");
        // Both names were in the model list returned for the user's own key (probe run 2026-11-15).
        assert_eq!(o.models, &["gpt-4.1-mini"][..]);
        assert_eq!(o.smart_model, Some("gpt-4.1"));
        // No image request has been probed on this provider, so images stay off for it.
        assert_eq!(o.image_model, None);
        assert!(o.key_hint.contains("OpenAI"), "{}", o.key_hint);
    }

    #[test]
    fn the_ids_come_in_a_fixed_order_with_gemini_first() {
        assert_eq!(provider_ids(), vec!["gemini", "claude", "openai"]);
    }

    #[test]
    fn ids_labels_and_accounts_are_unique_and_not_empty() {
        let mut ids = HashSet::new();
        let mut labels = HashSet::new();
        let mut accounts = HashSet::new();
        for p in PROVIDERS.iter() {
            assert!(!p.id.is_empty() && p.id.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-'), "{}", p.id);
            assert!(!p.label.trim().is_empty(), "{}", p.id);
            assert!(!p.account.trim().is_empty(), "{}", p.id);
            assert!(ids.insert(p.id), "duplicate id {}", p.id);
            assert!(labels.insert(p.label), "duplicate label {}", p.label);
            assert!(accounts.insert(p.account), "duplicate account {}", p.account);
        }
    }

    #[test]
    fn every_url_is_https_and_a_chat_completions_endpoint() {
        for p in PROVIDERS.iter() {
            assert!(p.url.starts_with("https://"), "{}: {}", p.id, p.url);
            assert!(p.url.ends_with("/chat/completions"), "{}: {}", p.id, p.url);
            assert!(!p.url.chars().any(|c| c.is_whitespace()), "{}: {}", p.id, p.url);
        }
    }

    #[test]
    fn every_provider_has_at_least_one_model_and_no_blank_or_repeated_names() {
        for p in PROVIDERS.iter() {
            assert!(!p.models.is_empty(), "{} has no model", p.id);
            let mut seen = HashSet::new();
            for m in p.models.iter() {
                assert!(!m.trim().is_empty() && !m.chars().any(|c| c.is_whitespace()), "{}: {m:?}", p.id);
                assert!(seen.insert(*m), "{}: repeated model {m}", p.id);
            }
            for extra in [p.smart_model, p.image_model].into_iter().flatten() {
                assert!(!extra.trim().is_empty() && !extra.chars().any(|c| c.is_whitespace()), "{}: {extra:?}", p.id);
            }
        }
    }

    #[test]
    fn every_key_hint_is_one_short_line() {
        for p in PROVIDERS.iter() {
            assert!(!p.key_hint.trim().is_empty(), "{}", p.id);
            assert!(p.key_hint.chars().count() <= 200, "{}", p.id);
            assert!(!p.key_hint.contains('\n'), "{}", p.id);
        }
    }

    #[test]
    fn an_unknown_id_is_refused_and_ids_must_match_exactly() {
        assert_eq!(provider_by_id("nobody").unwrap_err(), "unknown provider: nobody");
        assert!(provider_by_id("").is_err());
        assert!(provider_by_id("Gemini").is_err());
        assert!(provider_by_id(" gemini").is_err());
    }

    #[test]
    fn a_refusal_cuts_a_very_long_id_short() {
        let err = provider_by_id(&"x".repeat(500)).unwrap_err();
        assert!(err.starts_with("unknown provider: "), "{err}");
        assert!(err.chars().count() < 80, "{}", err.chars().count());
    }

    #[test]
    fn a_missing_or_stale_saved_id_gives_the_default_provider() {
        assert_eq!(provider_or_default(None).id, "gemini");
        assert_eq!(provider_or_default(Some("gone")).id, "gemini");
        assert_eq!(provider_or_default(Some("")).id, "gemini");
        assert_eq!(provider_or_default(Some("Claude")).id, "gemini");
    }

    #[test]
    fn a_saved_id_gives_that_provider() {
        assert_eq!(provider_or_default(Some("claude")).id, "claude");
        assert_eq!(provider_or_default(Some("openai")).id, "openai");
        assert_eq!(provider_or_default(Some("gemini")).id, "gemini");
    }
}

#[cfg(test)]
mod choice_tests {
    use super::*;
    use crate::store::Store;
    use std::sync::Mutex;

    fn store() -> Mutex<Store> {
        Mutex::new(Store::open_in_memory().unwrap())
    }

    #[test]
    fn a_new_install_uses_gemini() {
        assert_eq!(selected_provider(&store()).id, "gemini");
    }

    #[test]
    fn a_chosen_provider_is_the_selected_one() {
        let s = store();
        choose_provider(&s, "claude").unwrap();
        assert_eq!(selected_provider(&s).id, "claude");
        choose_provider(&s, "openai").unwrap();
        assert_eq!(selected_provider(&s).id, "openai");
        choose_provider(&s, "gemini").unwrap();
        assert_eq!(selected_provider(&s).id, "gemini");
    }

    #[test]
    fn an_unknown_choice_is_refused_and_the_selection_stays() {
        let s = store();
        choose_provider(&s, "claude").unwrap();
        let err = choose_provider(&s, "nobody").unwrap_err();
        assert_eq!(err, "unknown provider: nobody");
        assert_eq!(selected_provider(&s).id, "claude");
    }

    #[test]
    fn a_poisoned_store_falls_back_to_the_default_and_refuses_a_choice() {
        let s = store();
        choose_provider(&s, "claude").unwrap();
        let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let _guard = s.lock().unwrap();
            panic!("poison the lock");
        }));
        assert_eq!(selected_provider(&s).id, "gemini");
        assert!(choose_provider(&s, "claude").is_err());
    }
    #[test]
    fn only_the_claude_entry_takes_a_workspace_id() {
        assert!(workspace_id_offered(provider_by_id("claude").unwrap()));
        assert!(!workspace_id_offered(provider_by_id("gemini").unwrap()));
        assert!(!workspace_id_offered(provider_by_id("openai").unwrap()));
    }

    #[test]
    fn a_workspace_id_is_trimmed_and_kept() {
        assert_eq!(clean_workspace_id("  wrkspc_01Ab-C  "), Ok(Some("wrkspc_01Ab-C".to_string())));
        assert_eq!(clean_workspace_id("wrkspc_1"), Ok(Some("wrkspc_1".to_string())));
    }

    #[test]
    fn an_empty_or_blank_workspace_id_means_none() {
        assert_eq!(clean_workspace_id(""), Ok(None));
        assert_eq!(clean_workspace_id("   \t "), Ok(None));
    }

    #[test]
    fn a_workspace_id_with_other_characters_is_refused_and_never_echoed() {
        for bad in ["wrk space", "id;x", "id\r\nX-Evil: 1", "wrkspc_\u{e4}", "a/b", "id\n"] {
            let shown = clean_workspace_id(bad);
            // a trailing newline is whitespace and is trimmed, so only the others are refused
            if bad == "id\n" {
                assert_eq!(shown, Ok(Some("id".to_string())));
            } else {
                assert!(shown.is_err(), "{bad:?} should be refused");
            }
        }
        let message = clean_workspace_id("secret value!").unwrap_err();
        assert!(!message.contains("secret"), "{message}");
    }

    #[test]
    fn a_workspace_id_is_at_most_100_characters() {
        assert!(clean_workspace_id(&"a".repeat(100)).unwrap().is_some());
        assert!(clean_workspace_id(&"a".repeat(101)).is_err());
    }

    #[test]
    fn the_claude_request_carries_the_workspace_id_header_when_one_is_saved() {
        let c = provider_by_id("claude").unwrap();
        assert_eq!(WORKSPACE_ID_HEADER, "anthropic-workspace-id");
        assert_eq!(request_headers(c, Some("wrkspc_1")), vec![("anthropic-workspace-id", "wrkspc_1".to_string())]);
        assert!(request_headers(c, None).is_empty());
        assert!(request_headers(c, Some("")).is_empty());
        assert!(request_headers(c, Some("bad value")).is_empty());
    }

    #[test]
    fn no_other_provider_ever_gets_the_workspace_id_header() {
        assert!(request_headers(provider_by_id("gemini").unwrap(), Some("wrkspc_1")).is_empty());
        assert!(request_headers(provider_by_id("openai").unwrap(), Some("wrkspc_1")).is_empty());
    }

    #[test]
    fn saving_a_workspace_id_goes_through_the_store_and_refuses_bad_ones() {
        let store = Mutex::new(Store::open_in_memory().unwrap());
        assert_eq!(saved_workspace_id(&store), None);
        save_workspace_id(&store, " wrkspc_7 ").unwrap();
        assert_eq!(saved_workspace_id(&store), Some("wrkspc_7".to_string()));
        assert!(save_workspace_id(&store, "bad id").is_err());
        assert_eq!(saved_workspace_id(&store), Some("wrkspc_7".to_string()), "a refused value keeps the old one");
        save_workspace_id(&store, "").unwrap();
        assert_eq!(saved_workspace_id(&store), None, "an empty value clears it");
    }
}
