/// Extracts the text from one Anthropic streaming `data:` line.
/// Returns None for every event that carries no text (message_start, ping, ...).
pub fn text_delta(line: &str) -> Option<String> {
    let json = line.strip_prefix("data:")?.trim();
    let event: serde_json::Value = serde_json::from_str(json).ok()?;
    if event.get("type")?.as_str()? != "content_block_delta" {
        return None;
    }
    let delta = event.get("delta")?;
    if delta.get("type")?.as_str()? != "text_delta" {
        return None;
    }
    Some(delta.get("text")?.as_str()?.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn returns_text_for_a_text_delta_event() {
        let line = r#"data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hello"}}"#;
        assert_eq!(text_delta(line), Some("Hello".to_string()));
    }

    #[test]
    fn ignores_events_without_text() {
        assert_eq!(text_delta(r#"data: {"type":"message_start","message":{}}"#), None);
        assert_eq!(text_delta(r#"data: {"type":"ping"}"#), None);
        assert_eq!(text_delta(r#"data: {"type":"content_block_stop","index":0}"#), None);
    }

    #[test]
    fn ignores_garbage_and_non_data_lines() {
        assert_eq!(text_delta(""), None);
        assert_eq!(text_delta("event: content_block_delta"), None);
        assert_eq!(text_delta("data: not json"), None);
    }
}
