// API key handling, pure part (P11): what a pasted key must look like and the message shown when no key is available.
// The key files and the Tauri commands live in keystore.rs and api_key_cmd.rs. Tests are written before the code (red first).
// Nothing here ever puts the key itself into a message: a pasted secret must not end up in the UI, a log or an error.

/// The longest key accepted (real keys are about 40 characters; this only stops a wrong paste of a whole document).
pub const MAX_KEY_CHARS: usize = 300;

/// What a pasted key must look like: surrounding spaces and line breaks are removed; what is left must be one run of
/// printable ASCII characters. The error never contains the key.
pub fn clean_key(raw: &str) -> Result<String, String> {
    let key = raw.trim();
    if key.is_empty() {
        return Err("Paste your API key first.".to_string());
    }
    if key.chars().any(|c| c.is_whitespace()) {
        return Err("A key has no spaces or line breaks inside. Copy it again and paste only the key.".to_string());
    }
    if key.chars().any(|c| !c.is_ascii_graphic()) {
        return Err("The key has characters a key never has. Copy it again and paste only the key.".to_string());
    }
    if key.chars().count() > MAX_KEY_CHARS {
        return Err(format!("That is too long for a key (more than {MAX_KEY_CHARS} characters). Paste only the key."));
    }
    Ok(key.to_string())
}

/// The message shown when the saved key of the provider in use (`label`, for example "Anthropic Claude") cannot be read:
/// where to fix it, plus the real reason (cut short).
pub fn missing_key_message(label: &str, reason: &str) -> String {
    let reason: String = reason.trim().chars().take(200).collect();
    format!("No {label} API key is available. Open Settings and add one under API key. ({reason})")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_normal_key_is_kept_as_it_is() {
        assert_eq!(clean_key("AIzaSyA1b2C3d4E5f6G7h8I9j0K-L_mNoPqRsTu"), Ok("AIzaSyA1b2C3d4E5f6G7h8I9j0K-L_mNoPqRsTu".to_string()));
    }

    #[test]
    fn spaces_and_newlines_around_a_pasted_key_are_removed() {
        assert_eq!(clean_key("  AIzaSyKey123456789012345678901234567890\n"), Ok("AIzaSyKey123456789012345678901234567890".to_string()));
        assert_eq!(clean_key("\tabcdefghij\r\n"), Ok("abcdefghij".to_string()));
    }

    #[test]
    fn an_empty_or_blank_key_is_refused_with_a_clear_message() {
        for blank in ["", "   ", "\n\t "] {
            assert_eq!(clean_key(blank), Err("Paste your API key first.".to_string()), "{blank:?}");
        }
    }

    #[test]
    fn a_key_with_a_space_or_line_break_inside_is_refused() {
        for bad in ["AIza key", "AIza\nkey", "AIza\tkey", "two words here"] {
            let err = clean_key(bad).unwrap_err();
            assert!(err.contains("spaces or line breaks"), "{bad:?}: {err}");
        }
    }

    #[test]
    fn a_key_with_control_or_non_ascii_characters_is_refused() {
        for bad in ["AIza\u{0}key", "AIza\u{7}key", "clé-secrète", "AIza🔑key", "AIza\u{200b}key"] {
            assert!(clean_key(bad).is_err(), "{bad:?}");
        }
    }

    #[test]
    fn a_key_longer_than_300_characters_is_refused() {
        assert!(clean_key(&"a".repeat(300)).is_ok());
        let err = clean_key(&"a".repeat(301)).unwrap_err();
        assert!(err.contains("too long"), "{err}");
    }

    #[test]
    fn a_refusal_never_repeats_the_key() {
        let secret = "SECRETSECRET secret-with-space";
        let err = clean_key(secret).unwrap_err();
        assert!(!err.contains("SECRETSECRET") && !err.contains("secret-with-space"), "{err}");
        let long = format!("LEAKCHECK{}", "x".repeat(400));
        assert!(!clean_key(&long).unwrap_err().contains("LEAKCHECK"));
    }

    #[test]
    fn the_missing_key_message_points_to_settings_and_keeps_the_real_reason() {
        let m = missing_key_message("Google Gemini", "No matching entry found in secure storage");
        assert!(m.contains("Settings"), "{m}");
        assert!(m.contains("Gemini API key"), "{m}");
        assert!(m.contains("under API key"), "{m}");
        assert!(m.contains("No matching entry found in secure storage"), "{m}");
    }

    #[test]
    fn the_missing_key_message_names_the_chosen_provider_and_only_that_one() {
        let m = missing_key_message("Anthropic Claude", "No matching entry found in secure storage");
        assert!(m.contains("No Anthropic Claude API key is available."), "{m}");
        assert!(!m.contains("Gemini"), "{m}");
        assert!(m.contains("Settings") && m.contains("under API key"), "{m}");
        let g = missing_key_message("Google Gemini", "x");
        assert!(g.contains("No Google Gemini API key is available."), "{g}");
        assert!(!g.contains("Claude"), "{g}");
    }

    #[test]
    fn the_missing_key_message_is_short_even_for_a_long_reason() {
        let m = missing_key_message("Google Gemini", &"r".repeat(5000));
        assert!(m.chars().count() < 600, "{}", m.chars().count());
    }
}
