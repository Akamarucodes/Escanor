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

/// Extracts the text from one OpenAI chat-completions streaming `data:` line.
/// Returns None for chunks with no text (role-only first chunk, final chunk, `[DONE]`).
pub fn openai_text_delta(line: &str) -> Option<String> {
    let json = line.strip_prefix("data:")?.trim();
    let chunk: serde_json::Value = serde_json::from_str(json).ok()?;
    let text = chunk
        .get("choices")?
        .get(0)?
        .get("delta")?
        .get("content")?
        .as_str()?;
    if text.is_empty() {
        None
    } else {
        Some(text.to_string())
    }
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

#[cfg(test)]
mod openai_tests {
    use super::*;

    #[test]
    fn returns_text_for_a_content_delta() {
        let line = r#"data: {"id":"chatcmpl-1","object":"chat.completion.chunk","choices":[{"index":0,"delta":{"content":"Hello"},"finish_reason":null}]}"#;
        assert_eq!(openai_text_delta(line), Some("Hello".to_string()));
    }

    #[test]
    fn ignores_chunks_without_text() {
        let role_only = r#"data: {"choices":[{"index":0,"delta":{"role":"assistant","content":""},"finish_reason":null}]}"#;
        let last = r#"data: {"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}"#;
        assert_eq!(openai_text_delta(role_only), None);
        assert_eq!(openai_text_delta(last), None);
        assert_eq!(openai_text_delta("data: [DONE]"), None);
    }

    #[test]
    fn ignores_garbage_and_non_data_lines() {
        assert_eq!(openai_text_delta(""), None);
        assert_eq!(openai_text_delta(": keep-alive"), None);
        assert_eq!(openai_text_delta("data: not json"), None);
    }
}
