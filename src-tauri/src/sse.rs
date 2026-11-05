/// Extracts the text from one Anthropic streaming `data:` line.
/// Returns None for every event that carries no text (message_start, ping, ...).
#[cfg(test)] // Anthropic's stream format; the app talks to the OpenAI-compatible endpoint and uses openai_text_delta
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
    let delta = chunk.get("choices")?.get(0)?.get("delta")?;
    // Gemma/Gemini stream their reasoning as normal content, flagged as a thought.
    let is_thought = delta
        .get("extra_content")
        .and_then(|e| e.get("google"))
        .and_then(|g| g.get("thought"))
        .and_then(|t| t.as_bool())
        .unwrap_or(false);
    if is_thought {
        return None;
    }
    let mut text = delta.get("content")?.as_str()?;
    // The closing tag arrives glued to the first answer text; keep only what follows it.
    if let Some(pos) = text.find("</thought>") {
        text = &text[pos + "</thought>".len()..];
    }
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

/// Collects raw bytes from a streaming HTTP body and yields only complete lines.
/// A network chunk can end mid-line or mid-character; the tail is kept until its newline arrives.
#[derive(Default)]
pub struct LineBuffer {
    buf: Vec<u8>,
}

impl LineBuffer {
    #[cfg(test)] // the app builds it with Default; the tests use new()
    pub fn new() -> Self {
        Self::default()
    }

    pub fn push(&mut self, chunk: &[u8]) -> Vec<String> {
        self.buf.extend_from_slice(chunk);
        let mut lines = Vec::new();
        while let Some(pos) = self.buf.iter().position(|&b| b == b'\n') {
            let mut line: Vec<u8> = self.buf.drain(..=pos).collect();
            line.pop(); // the '\n'
            if line.last() == Some(&b'\r') {
                line.pop();
            }
            lines.push(String::from_utf8_lossy(&line).into_owned());
        }
        lines
    }
}

#[cfg(test)]
mod line_buffer_tests {
    use super::*;

    #[test]
    fn returns_a_complete_line_without_the_newline() {
        let mut b = LineBuffer::new();
        assert_eq!(b.push(b"data: one\n"), vec!["data: one".to_string()]);
    }

    #[test]
    fn joins_a_line_split_across_two_chunks() {
        let mut b = LineBuffer::new();
        assert_eq!(b.push(b"data: {\"a\":"), Vec::<String>::new());
        assert_eq!(b.push(b"1}\n"), vec!["data: {\"a\":1}".to_string()]);
    }

    #[test]
    fn returns_several_lines_from_one_chunk_and_keeps_the_tail() {
        let mut b = LineBuffer::new();
        assert_eq!(
            b.push(b"data: a\n\ndata: b\ndata: par"),
            vec!["data: a".to_string(), "".to_string(), "data: b".to_string()]
        );
        assert_eq!(b.push(b"tial\n"), vec!["data: partial".to_string()]);
    }

    #[test]
    fn strips_carriage_returns() {
        let mut b = LineBuffer::new();
        assert_eq!(b.push(b"data: x\r\n"), vec!["data: x".to_string()]);
    }

    #[test]
    fn keeps_a_multibyte_character_split_across_chunks_intact() {
        let bytes = "data: é\n".as_bytes(); // 'é' is two bytes
        let mut b = LineBuffer::new();
        assert_eq!(b.push(&bytes[..7]), Vec::<String>::new());
        assert_eq!(b.push(&bytes[7..]), vec!["data: é".to_string()]);
    }
}

#[cfg(test)]
mod openai_thought_tests {
    use super::*;

    #[test]
    fn skips_chunks_flagged_as_thought() {
        let line = r#"data: {"choices":[{"delta":{"content":"<thought>*   Goal: Say hello.","extra_content":{"google":{"thought":true}},"role":"assistant"},"index":0}],"model":"gemma-4-31b-it","object":"chat.completion.chunk"}"#;
        assert_eq!(openai_text_delta(line), None);
    }

    #[test]
    fn keeps_only_the_answer_after_the_closing_thought_tag() {
        let line = r#"data: {"choices":[{"delta":{"content":"</thought>Hello, how are you today?","role":"assistant"},"index":0}],"model":"gemma-4-31b-it","object":"chat.completion.chunk"}"#;
        assert_eq!(openai_text_delta(line), Some("Hello, how are you today?".to_string()));
    }

    #[test]
    fn returns_none_when_nothing_follows_the_closing_thought_tag() {
        let line = r#"data: {"choices":[{"delta":{"content":"</thought>","role":"assistant"},"index":0}],"object":"chat.completion.chunk"}"#;
        assert_eq!(openai_text_delta(line), None);
    }
}

/// Extracts the tool calls from one OpenAI chat-completions streaming `data:` line, unchanged.
/// Gemini sends each call whole in one chunk; extra_content (thought_signature) must survive untouched.
pub fn openai_tool_calls(line: &str) -> Vec<serde_json::Value> {
    let Some(json) = line.strip_prefix("data:") else {
        return Vec::new();
    };
    let Ok(chunk) = serde_json::from_str::<serde_json::Value>(json.trim()) else {
        return Vec::new();
    };
    chunk
        .get("choices")
        .and_then(|c| c.get(0))
        .and_then(|c| c.get("delta"))
        .and_then(|d| d.get("tool_calls"))
        .and_then(|t| t.as_array())
        .cloned()
        .unwrap_or_default()
}

/// Turns raw bytes of an OpenAI-format SSE body into the answer text pieces they contain.
#[derive(Default)]
pub struct StreamDecoder {
    lines: LineBuffer,
    tool_calls: Vec<serde_json::Value>,
}

impl StreamDecoder {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn push(&mut self, chunk: &[u8]) -> Vec<String> {
        let mut texts = Vec::new();
        for line in self.lines.push(chunk) {
            self.tool_calls.extend(openai_tool_calls(&line));
            if let Some(text) = openai_text_delta(&line) {
                texts.push(text);
            }
        }
        texts
    }
}

#[cfg(test)]
mod stream_decoder_tests {
    use super::*;

    const THOUGHT: &str = "data: {\"choices\":[{\"delta\":{\"content\":\"<thought>planning\",\"extra_content\":{\"google\":{\"thought\":true}},\"role\":\"assistant\"},\"index\":0}]}\n\n";
    const ANSWER: &str = "data: {\"choices\":[{\"delta\":{\"content\":\"</thought>Hello, how\",\"role\":\"assistant\"},\"index\":0}]}\n\n";
    const MORE: &str = "data: {\"choices\":[{\"delta\":{\"content\":\" are you?\",\"role\":\"assistant\"},\"index\":0}]}\n\n";
    const LAST: &str = "data: {\"choices\":[{\"delta\":{\"role\":\"assistant\"},\"finish_reason\":\"stop\",\"index\":0}]}\n\ndata: [DONE]\n\n";

    #[test]
    fn returns_only_answer_text_from_a_whole_stream_in_one_push() {
        let all = format!("{THOUGHT}{ANSWER}{MORE}{LAST}");
        let mut d = StreamDecoder::new();
        assert_eq!(d.push(all.as_bytes()), vec!["Hello, how".to_string(), " are you?".to_string()]);
    }

    #[test]
    fn gives_the_same_text_when_the_stream_arrives_in_tiny_pieces() {
        let all = format!("{THOUGHT}{ANSWER}{MORE}{LAST}");
        let mut d = StreamDecoder::new();
        let mut out: Vec<String> = Vec::new();
        for piece in all.as_bytes().chunks(7) {
            out.extend(d.push(piece));
        }
        assert_eq!(out, vec!["Hello, how".to_string(), " are you?".to_string()]);
    }

    #[test]
    fn returns_nothing_for_a_partial_line() {
        let mut d = StreamDecoder::new();
        assert_eq!(d.push(b"data: {\"choices\":[{\"delta\":{\"con"), Vec::<String>::new());
    }
}

impl StreamDecoder {
    /// Returns the tool calls seen so far, exactly as received, and clears the list.
    pub fn take_tool_calls(&mut self) -> Vec<serde_json::Value> {
        std::mem::take(&mut self.tool_calls)
    }
}

#[cfg(test)]
mod tool_call_tests {
    use super::*;

    // Real chunk shapes captured from the Gemini OpenAI-compatible endpoint (stream:true), 2026-10-27.
    const TOOL_FLASH: &str = r#"data: {"choices":[{"delta":{"role":"assistant","tool_calls":[{"extra_content":{"google":{"thought_signature":"EmAKXgFpFH0TB87/MpdvnLJPm973iDHpgsbcyIA/DC3OjYZ8PiNIR8jigyDN8eGeiRk/aubaIRs1qU7ZqWCZLYBcArFngLGKGPjZx/o3ILy+zkS2hQqsDHfM2gci5zpBg/4="}},"function":{"arguments":"{\"timezone\":\"Asia/Tokyo\"}","name":"get_time"},"id":"call_3801726","type":"function"}]},"index":0}],"model":"gemini-flash-lite-latest","object":"chat.completion.chunk"}"#;
    const SIG_FLASH: &str = "EmAKXgFpFH0TB87/MpdvnLJPm973iDHpgsbcyIA/DC3OjYZ8PiNIR8jigyDN8eGeiRk/aubaIRs1qU7ZqWCZLYBcArFngLGKGPjZx/o3ILy+zkS2hQqsDHfM2gci5zpBg/4=";
    const THOUGHT_GEMMA: &str = r#"data: {"choices":[{"delta":{"content":"<thought>The user wants the time in Tokyo.","extra_content":{"google":{"thought":true}},"role":"assistant"},"index":0}],"model":"gemma-4-26b-a4b-it","object":"chat.completion.chunk"}"#;
    const TOOL_GEMMA: &str = r#"data: {"choices":[{"delta":{"content":"</thought>","role":"assistant","tool_calls":[{"extra_content":{"google":{"thought_signature":"EiYKJGUyNDgzMGE3LTVjZDYtNDJmZS05OThiLWVlNTM5ZTcyYjljMw=="}},"function":{"arguments":"{\"timezone\":\"Asia/Tokyo\"}","name":"get_time"},"id":"call_3876691","type":"function"}]},"index":0}],"model":"gemma-4-26b-a4b-it","object":"chat.completion.chunk"}"#;
    const STOP: &str = r#"data: {"choices":[{"delta":{"role":"assistant"},"finish_reason":"stop","index":0}]}"#;
    const TEXT: &str = r#"data: {"choices":[{"delta":{"content":"Hello there","role":"assistant"},"index":0}]}"#;

    fn flash_stream() -> String {
        format!("{TOOL_FLASH}\n\n{STOP}\n\ndata: [DONE]\n\n")
    }

    #[test]
    fn finds_a_tool_call_sent_in_one_chunk_and_keeps_it_verbatim() {
        let mut d = StreamDecoder::new();
        let text = d.push(flash_stream().as_bytes());
        assert_eq!(text, Vec::<String>::new());
        let calls = d.take_tool_calls();
        assert_eq!(calls.len(), 1);
        assert_eq!(calls[0]["id"], "call_3801726");
        assert_eq!(calls[0]["function"]["name"], "get_time");
        assert_eq!(calls[0]["function"]["arguments"], r#"{"timezone":"Asia/Tokyo"}"#);
        assert_eq!(calls[0]["extra_content"]["google"]["thought_signature"], SIG_FLASH);
    }

    #[test]
    fn finds_the_tool_call_glued_to_the_closing_thought_tag() {
        let stream = format!("{THOUGHT_GEMMA}\n\n{TOOL_GEMMA}\n\n{STOP}\n\ndata: [DONE]\n\n");
        let mut d = StreamDecoder::new();
        assert_eq!(d.push(stream.as_bytes()), Vec::<String>::new());
        let calls = d.take_tool_calls();
        assert_eq!(calls.len(), 1);
        assert_eq!(calls[0]["id"], "call_3876691");
        assert_eq!(calls[0]["function"]["name"], "get_time");
    }

    #[test]
    fn finds_the_tool_call_when_the_stream_arrives_in_tiny_pieces() {
        let stream = flash_stream();
        let mut d = StreamDecoder::new();
        for piece in stream.as_bytes().chunks(7) {
            d.push(piece);
        }
        let calls = d.take_tool_calls();
        assert_eq!(calls.len(), 1);
        assert_eq!(calls[0]["function"]["name"], "get_time");
    }

    #[test]
    fn take_tool_calls_empties_the_list() {
        let mut d = StreamDecoder::new();
        d.push(flash_stream().as_bytes());
        assert_eq!(d.take_tool_calls().len(), 1);
        assert_eq!(d.take_tool_calls().len(), 0);
    }

    #[test]
    fn a_plain_text_answer_has_no_tool_calls() {
        let stream = format!("{TEXT}\n\n{STOP}\n\ndata: [DONE]\n\n");
        let mut d = StreamDecoder::new();
        assert_eq!(d.push(stream.as_bytes()), vec!["Hello there".to_string()]);
        assert_eq!(d.take_tool_calls().len(), 0);
    }
}
