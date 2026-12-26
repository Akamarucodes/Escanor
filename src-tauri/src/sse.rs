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
/// Tool calls are collected on the side (see `add_tool_call`).
#[derive(Default)]
pub struct StreamDecoder {
    lines: LineBuffer,
    tool_calls: Vec<serde_json::Value>,
    /// The `index` each entry of `tool_calls` was streamed with, in the same order (None when it came without one).
    indexes: Vec<Option<i64>>,
    /// The provider said the reply is complete: `[DONE]` or a finish_reason.
    finished: bool,
    /// The provider said the reply hit its length limit.
    cut_short: bool,
    /// The provider said its safety filter stopped the reply.
    filtered: bool,
    /// The message of an error the provider put inside the stream ("" when it sent none).
    error: Option<String>,
    /// The API key, so that an error message never shows any of it.
    secret: String,
    /// What arrived that is not part of an event stream (an error body, a plain sentence), without the key, up to
    /// about UNREAD_BYTES. It is the only trace of why a reply ended without saying so.
    unread: String,
}

/// How much of a provider's own error message is shown.
const ERROR_CHARS: usize = 200;

/// How much of what is not an event stream is kept.
const UNREAD_BYTES: usize = 4096;

/// The `error` of a chunk or a body. Gemini also sends it inside a list.
fn error_of(value: &serde_json::Value) -> Option<&serde_json::Value> {
    value.get("error").or_else(|| value.get(0)?.get("error")).filter(|e| !e.is_null())
}

/// True for an entry of a streamed `tool_calls` array that only continues a call: it has neither an id nor a function name.
/// OpenAI sends the id and the name in the first fragment of a call and only `arguments` pieces after that.
fn is_fragment(entry: &serde_json::Value) -> bool {
    let blank = |v: Option<&serde_json::Value>| v.and_then(|x| x.as_str()).is_none_or(|s| s.is_empty());
    blank(entry.get("id")) && blank(entry.pointer("/function/name"))
}

impl StreamDecoder {
    #[cfg(test)] // the app builds it with hiding(); the tests use new()
    pub fn new() -> Self {
        Self::default()
    }

    /// A decoder whose error messages never contain `secret`.
    pub fn hiding(secret: &str) -> Self {
        Self { secret: secret.to_string(), ..Self::default() }
    }

    /// Call when the connection has ended: reads a last line that came with no line end. Gives any text that was in it.
    pub fn finish(&mut self) -> Vec<String> {
        self.push(b"\n")
    }

    /// False when the reply was ended on purpose (its length limit, the safety filter): asking another model is for
    /// a reply that was lost, not for one that was refused or too long.
    pub fn may_ask_again(&self) -> bool {
        !self.cut_short && !self.filtered
    }

    /// What was wrong with how the reply ended, or None when it ended properly.
    pub fn ending_problem(&self) -> Option<String> {
        if let Some(message) = &self.error {
            return Some(self.reported(message));
        }
        if self.cut_short {
            return Some("the reply was cut off at its length limit".to_string());
        }
        if self.filtered {
            return Some("the reply was stopped by the service's safety filter".to_string());
        }
        if self.finished {
            return None;
        }
        let rest = self.unread.trim();
        let body = serde_json::from_str::<serde_json::Value>(rest).ok();
        if let Some(message) = body.as_ref().and_then(error_of).and_then(|e| e.get("message")).and_then(|m| m.as_str()) {
            return Some(self.reported(message.trim()));
        }
        let mut problem = "the reply ended before it was complete".to_string();
        if !rest.is_empty() {
            let line = rest.split_whitespace().collect::<Vec<_>>().join(" ");
            problem.push_str("; the service also sent: ");
            problem.push_str(&self.shown(&line));
        }
        Some(problem)
    }

    /// The provider's own words, ready for the chat. The key is taken out before the cut: a cut through the middle of it
    /// would leave a part that no longer matches.
    fn shown(&self, said: &str) -> String {
        let said = crate::live::redact(said, &self.secret);
        let mut shown: String = said.chars().take(ERROR_CHARS).collect();
        if said.chars().count() > ERROR_CHARS {
            shown.push_str("...");
        }
        shown
    }

    fn reported(&self, message: &str) -> String {
        let shown = self.shown(message);
        let colon = if shown.is_empty() { "" } else { ": " };
        format!("the service reported an error{colon}{shown}")
    }

    /// Keeps a line that is not a `data:` line, unless it is one of the other lines an event stream may hold.
    fn keep_unread(&mut self, line: &str) {
        let bookkeeping = line.trim().is_empty() || [":", "event:", "id:", "retry:"].iter().any(|start| line.starts_with(start));
        if bookkeeping || self.unread.len() >= UNREAD_BYTES {
            return;
        }
        let room = UNREAD_BYTES - self.unread.len();
        let clean = crate::live::redact(line, &self.secret);
        self.unread.extend(clean.chars().take(room));
        self.unread.push('\n');
    }

    /// Notes what one line says about how the reply ends.
    fn note_ending(&mut self, line: &str) {
        let Some(json) = line.strip_prefix("data:").map(str::trim) else {
            self.keep_unread(line);
            return;
        };
        if json == "[DONE]" {
            self.finished = true;
            return;
        }
        let Ok(chunk) = serde_json::from_str::<serde_json::Value>(json) else { return };
        if let Some(error) = error_of(&chunk) {
            self.error = Some(error.get("message").and_then(|m| m.as_str()).unwrap_or("").trim().to_string());
        }
        if let Some(reason) = chunk.pointer("/choices/0/finish_reason").and_then(|r| r.as_str()).filter(|r| !r.is_empty()) {
            self.finished = true;
            self.cut_short |= reason == "length";
            self.filtered |= reason == "content_filter";
        }
    }

    pub fn push(&mut self, chunk: &[u8]) -> Vec<String> {
        let mut texts = Vec::new();
        for line in self.lines.push(chunk) {
            self.note_ending(&line);
            for entry in openai_tool_calls(&line) {
                self.add_tool_call(entry);
            }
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

    // P186: a reply that does not finish keeps what the service said about it, also when it was not on a `data:` line.
    fn ending_of(body: &str) -> Option<String> {
        let mut decoder = StreamDecoder::hiding("SECRET-KEY-987");
        decoder.push(body.as_bytes());
        decoder.finish();
        decoder.ending_problem()
    }
    const SOME_TEXT: &str = "data: {\"choices\":[{\"delta\":{\"content\":\"Hi\"}}]}\n\n";

    #[test]
    fn an_error_sent_as_a_plain_body_is_reported() {
        let pretty = format!("{SOME_TEXT}[{{\n  \"error\": {{\n    \"code\": 503,\n    \"message\": \"The model is overloaded.\"\n  }}\n}}]\n");
        assert_eq!(ending_of(&pretty).as_deref(), Some("the service reported an error: The model is overloaded."));
        assert_eq!(ending_of("{\"error\":{\"message\":\"quota\"}}").as_deref(), Some("the service reported an error: quota"));
    }

    #[test]
    fn an_error_wrapped_in_a_list_on_a_data_line_is_reported() {
        assert_eq!(ending_of("data: [{\"error\":{\"message\":\"deadline\"}}]\n\n").as_deref(), Some("the service reported an error: deadline"));
    }

    #[test]
    fn other_text_in_an_unfinished_reply_is_shown_without_the_key_and_cut() {
        let said = ending_of(&format!("{SOME_TEXT}upstream connect error for SECRET-KEY-987\n")).unwrap();
        assert_eq!(said, "the reply ended before it was complete; the service also sent: upstream connect error for [key]");
        let long = ending_of(&"x".repeat(100_000)).unwrap();
        assert!(long.ends_with("...") && long.chars().count() < 300, "{}", long.len());
    }

    #[test]
    fn stream_bookkeeping_lines_are_not_shown_and_a_finished_reply_stays_finished() {
        let lines = ": keep-alive\nevent: message\nid: 4\nretry: 100\n\n";
        assert_eq!(ending_of(&format!("{lines}{SOME_TEXT}")).as_deref(), Some("the reply ended before it was complete"));
        assert_eq!(ending_of(&format!("{SOME_TEXT}data: [DONE]\n\nstray text\n")), None);
    }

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
    /// Adds one entry of a streamed `tool_calls` array (p76). An entry with an `index` and no id and no function name is a later
    /// fragment of the call that was started with that index (OpenAI streams a call that way): its `arguments` piece is joined to
    /// that call. Every other entry starts a call and is kept as received (Gemini sends each call whole, with its
    /// thought_signature), except that `index` is dropped: the assistant message the API takes back has { id, function, type } only.
    fn add_tool_call(&mut self, mut entry: serde_json::Value) {
        let index = entry.get("index").and_then(|i| i.as_i64());
        if let Some(i) = index {
            if is_fragment(&entry) {
                if let Some(pos) = self.indexes.iter().rposition(|x| *x == Some(i)) {
                    let piece = entry.pointer("/function/arguments").and_then(|a| a.as_str()).unwrap_or("").to_string();
                    if let Some(current) = self.tool_calls[pos].pointer_mut("/function/arguments") {
                        let joined = format!("{}{}", current.as_str().unwrap_or(""), piece);
                        *current = serde_json::Value::String(joined);
                        return;
                    }
                }
            }
        }
        if let Some(object) = entry.as_object_mut() {
            object.remove("index");
        }
        self.tool_calls.push(entry);
        self.indexes.push(index);
    }

    /// Returns the tool calls seen so far, with fragmented calls put together, and clears the list.
    pub fn take_tool_calls(&mut self) -> Vec<serde_json::Value> {
        self.indexes.clear();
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

#[cfg(test)]
mod tool_fragment_tests {
    use super::*;
    use serde_json::{json, Value};

    // Chunk shapes of an OpenAI chat-completions stream (p76). OpenAI streams one tool call in fragments: every entry of
    // `tool_calls` carries an `index`; `id`, `type` and `function.name` come in the first fragment only, and `function.arguments`
    // arrives in pieces in the later ones (OpenAI API reference, "Chat Completions streaming events"; real gpt-4o and
    // gpt-4o-mini chunks quoted in OpenAI forum posts). They are NOT captured from a live paid key: Escanor has none.
    // The finished call must look like the assistant message's tool call in the same reference: { id, function, type }, no index.
    fn start(index: u32, id: &str, name: &str) -> String {
        format!(
            r#"data: {{"id":"chatcmpl-1","object":"chat.completion.chunk","model":"gpt-4.1-mini","choices":[{{"index":0,"delta":{{"role":"assistant","content":null,"tool_calls":[{{"index":{index},"id":"{id}","type":"function","function":{{"name":"{name}","arguments":""}}}}]}},"finish_reason":null}}]}}"#
        )
    }
    fn piece(index: u32, arguments: &str) -> String {
        let escaped = serde_json::to_string(arguments).unwrap();
        format!(
            r#"data: {{"id":"chatcmpl-1","object":"chat.completion.chunk","model":"gpt-4.1-mini","choices":[{{"index":0,"delta":{{"tool_calls":[{{"index":{index},"function":{{"arguments":{escaped}}}}}]}},"finish_reason":null}}]}}"#
        )
    }
    const FINISH: &str = r#"data: {"id":"chatcmpl-1","object":"chat.completion.chunk","model":"gpt-4.1-mini","choices":[{"index":0,"delta":{},"finish_reason":"tool_calls"}]}"#;

    fn stream(parts: &[String]) -> String {
        let mut s = String::new();
        for p in parts {
            s.push_str(p);
            s.push_str("\n\n");
        }
        s.push_str(FINISH);
        s.push_str("\n\ndata: [DONE]\n\n");
        s
    }
    fn decode(s: &str) -> Vec<Value> {
        let mut d = StreamDecoder::new();
        d.push(s.as_bytes());
        d.take_tool_calls()
    }
    fn remember_in_pieces() -> Vec<String> {
        vec![start(0, "call_abc", "remember"), piece(0, "{\""), piece(0, "text"), piece(0, "\":\"likes tea\"}")]
    }

    #[test]
    fn one_openai_tool_call_sent_in_fragments_is_one_call_with_its_arguments_joined() {
        let calls = decode(&stream(&remember_in_pieces()));
        assert_eq!(calls.len(), 1, "got: {calls:?}");
        assert_eq!(calls[0]["id"], "call_abc");
        assert_eq!(calls[0]["type"], "function");
        assert_eq!(calls[0]["function"]["name"], "remember");
        assert_eq!(calls[0]["function"]["arguments"], r#"{"text":"likes tea"}"#);
    }

    #[test]
    fn the_finished_call_has_no_index_because_the_api_does_not_take_one_back() {
        let calls = decode(&stream(&remember_in_pieces()));
        assert_eq!(calls.len(), 1, "got: {calls:?}");
        assert!(calls[0].get("index").is_none(), "got: {:?}", calls[0]);
    }

    #[test]
    fn the_same_call_comes_out_when_the_stream_arrives_in_tiny_pieces() {
        let all = stream(&remember_in_pieces());
        let mut d = StreamDecoder::new();
        for bytes in all.as_bytes().chunks(7) {
            d.push(bytes);
        }
        let calls = d.take_tool_calls();
        assert_eq!(calls.len(), 1, "got: {calls:?}");
        assert_eq!(calls[0]["function"]["arguments"], r#"{"text":"likes tea"}"#);
    }

    #[test]
    fn a_call_with_no_arguments_keeps_empty_arguments_and_no_index() {
        let calls = decode(&stream(&[start(0, "call_t", "run_tests")]));
        assert_eq!(calls.len(), 1, "got: {calls:?}");
        assert_eq!(calls[0]["id"], "call_t");
        assert_eq!(calls[0]["function"]["arguments"], "");
        assert!(calls[0].get("index").is_none(), "got: {:?}", calls[0]);
    }

    #[test]
    fn two_openai_calls_in_one_turn_stay_two_calls_in_order_with_their_own_arguments() {
        let parts = vec![
            start(0, "call_a", "remember"),
            piece(0, "{\"text\":"),
            piece(0, "\"a\"}"),
            start(1, "call_b", "forget"),
            piece(1, "{\"text\":"),
            piece(1, "\"b\"}"),
        ];
        let calls = decode(&stream(&parts));
        assert_eq!(calls.len(), 2, "got: {calls:?}");
        assert_eq!((calls[0]["id"].as_str(), calls[0]["function"]["name"].as_str()), (Some("call_a"), Some("remember")));
        assert_eq!(calls[0]["function"]["arguments"], r#"{"text":"a"}"#);
        assert_eq!((calls[1]["id"].as_str(), calls[1]["function"]["name"].as_str()), (Some("call_b"), Some("forget")));
        assert_eq!(calls[1]["function"]["arguments"], r#"{"text":"b"}"#);
    }

    #[test]
    fn interleaved_fragments_find_their_own_call_by_index() {
        let parts = vec![
            start(0, "call_a", "remember"),
            start(1, "call_b", "forget"),
            piece(0, "{\"text\":\"a\"}"),
            piece(1, "{\"text\":\"b\"}"),
        ];
        let calls = decode(&stream(&parts));
        assert_eq!(calls.len(), 2, "got: {calls:?}");
        assert_eq!(calls[0]["function"]["arguments"], r#"{"text":"a"}"#);
        assert_eq!(calls[1]["function"]["arguments"], r#"{"text":"b"}"#);
    }

    #[test]
    fn answer_text_before_a_fragmented_call_is_still_returned_as_text() {
        let text = r#"data: {"id":"chatcmpl-1","object":"chat.completion.chunk","choices":[{"index":0,"delta":{"role":"assistant","content":"Saving that."},"finish_reason":null}]}"#.to_string();
        let mut parts = vec![text];
        parts.extend(remember_in_pieces());
        let mut d = StreamDecoder::new();
        let texts = d.push(stream(&parts).as_bytes());
        assert_eq!(texts, vec!["Saving that.".to_string()]);
        assert_eq!(d.take_tool_calls().len(), 1);
    }

    #[test]
    fn a_fragment_after_the_calls_were_taken_does_not_join_a_call_that_was_already_taken() {
        let mut d = StreamDecoder::new();
        d.push(stream(&remember_in_pieces()).as_bytes());
        let first = d.take_tool_calls();
        assert_eq!(first.len(), 1, "got: {first:?}");
        d.push(format!("{}\n\n", piece(0, "xyz")).as_bytes());
        let second = d.take_tool_calls();
        assert_eq!(second.len(), 1, "got: {second:?}");
        assert_eq!(second[0]["function"]["arguments"], "xyz");
        assert_eq!(first[0]["function"]["arguments"], r#"{"text":"likes tea"}"#);
    }

    // Gemini sends every call whole, with an id and a name; these must stay separate calls, exactly as before.
    #[test]
    fn gemini_style_whole_calls_in_separate_chunks_stay_separate_calls() {
        let one = r#"data: {"choices":[{"delta":{"role":"assistant","tool_calls":[{"function":{"arguments":"{\"text\":\"a\"}","name":"remember"},"id":"call_1","type":"function"}]},"index":0}]}"#;
        let two = r#"data: {"choices":[{"delta":{"role":"assistant","tool_calls":[{"function":{"arguments":"{\"text\":\"b\"}","name":"forget"},"id":"call_2","type":"function"}]},"index":0}]}"#;
        let calls = decode(&format!("{one}\n\n{two}\n\n{FINISH}\n\ndata: [DONE]\n\n"));
        assert_eq!(calls.len(), 2, "got: {calls:?}");
        assert_eq!(calls[0]["id"], "call_1");
        assert_eq!(calls[1]["id"], "call_2");
        assert_eq!(calls[1]["function"]["arguments"], r#"{"text":"b"}"#);
    }

    #[test]
    fn whole_calls_that_carry_the_same_index_but_each_an_id_and_name_are_not_merged() {
        let make = |id: &str, name: &str, args: &str| {
            let call = json!({"index": 0, "id": id, "type": "function", "function": {"name": name, "arguments": args}});
            format!("data: {}", json!({"choices": [{"index": 0, "delta": {"tool_calls": [call]}}]}))
        };
        let s = format!("{}\n\n{}\n\n", make("call_x", "remember", "{\"text\":\"a\"}"), make("call_y", "forget", "{\"text\":\"b\"}"));
        let calls = decode(&s);
        assert_eq!(calls.len(), 2, "got: {calls:?}");
        assert_eq!(calls[0]["function"]["arguments"], r#"{"text":"a"}"#);
        assert_eq!(calls[1]["function"]["arguments"], r#"{"text":"b"}"#);
    }

    #[test]
    fn a_fragment_whose_function_is_not_an_object_does_not_panic_or_change_the_call() {
        let odd = r#"data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"function":"oops"}]}}]}"#.to_string();
        let calls = decode(&stream(&[start(0, "call_a", "remember"), odd]));
        assert!(!calls.is_empty());
        assert_eq!(calls[0]["id"], "call_a");
        assert_eq!(calls[0]["function"]["arguments"], "");
    }

    #[test]
    fn whole_calls_with_an_empty_id_and_a_name_are_not_merged_even_when_they_share_an_index() {
        let make = |name: &str, args: &str| {
            let call = json!({"index": 0, "id": "", "type": "function", "function": {"name": name, "arguments": args}});
            format!("data: {}", json!({"choices": [{"index": 0, "delta": {"tool_calls": [call]}}]}))
        };
        let calls = decode(&format!("{}\n\n{}\n\n", make("remember", "{\"text\":\"a\"}"), make("forget", "{\"text\":\"b\"}")));
        assert_eq!(calls.len(), 2, "got: {calls:?}");
        assert_eq!(calls[0]["function"]["arguments"], r#"{"text":"a"}"#);
        assert_eq!(calls[1]["function"]["arguments"], r#"{"text":"b"}"#);
    }

    #[test]
    fn an_entry_with_an_id_but_no_name_starts_a_call_of_its_own() {
        let nameless = r#"data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"call_z","function":{"arguments":"{}"}}]}}]}"#.to_string();
        let calls = decode(&stream(&[start(0, "call_a", "remember"), nameless]));
        assert_eq!(calls.len(), 2, "got: {calls:?}");
        assert_eq!(calls[0]["function"]["arguments"], "");
        assert_eq!(calls[1]["id"], "call_z");
        assert_eq!(calls[1]["function"]["arguments"], "{}");
    }

    #[test]
    fn a_fragment_joins_the_newest_call_that_has_its_index() {
        let calls = decode(&stream(&[start(0, "call_a", "remember"), start(0, "call_b", "forget"), piece(0, "{}")]));
        assert_eq!(calls.len(), 2, "got: {calls:?}");
        assert_eq!(calls[0]["function"]["arguments"], "");
        assert_eq!(calls[1]["function"]["arguments"], "{}");
    }
}

#[cfg(test)]
mod stream_end_tests {
    use super::*;

    const TEXT: &str = "data: {\"choices\":[{\"delta\":{\"content\":\"Hello\"},\"index\":0}]}\n\n";
    const STOP: &str = "data: {\"choices\":[{\"delta\":{},\"finish_reason\":\"stop\",\"index\":0}]}\n\n";
    const LENGTH: &str = "data: {\"choices\":[{\"delta\":{},\"finish_reason\":\"length\",\"index\":0}]}\n\n";
    const CALLS: &str = "data: {\"choices\":[{\"delta\":{},\"finish_reason\":\"tool_calls\",\"index\":0}]}\n\n";
    const DONE: &str = "data: [DONE]\n\n";

    fn ended(stream: &str) -> Option<String> {
        let mut d = StreamDecoder::new();
        d.push(stream.as_bytes());
        d.finish();
        d.ending_problem()
    }

    #[test]
    fn a_reply_that_says_it_is_finished_has_no_problem() {
        for stream in [format!("{TEXT}{STOP}{DONE}"), format!("{TEXT}{STOP}"), format!("{TEXT}{DONE}"), format!("{CALLS}{DONE}")] {
            assert_eq!(ended(&stream), None, "{stream}");
        }
    }

    #[test]
    fn a_reply_that_just_ends_is_not_complete() {
        for stream in [TEXT.to_string(), String::new(), format!("{TEXT}data: {{\"choices\":[{{\"delta\":{{}},\"finish_reason\":null}}]}}\n\n")] {
            assert_eq!(ended(&stream), Some("the reply ended before it was complete".to_string()), "{stream}");
        }
    }

    #[test]
    fn a_reply_cut_at_its_length_limit_is_named_even_when_the_stream_closes_properly() {
        assert_eq!(ended(&format!("{TEXT}{LENGTH}{DONE}")), Some("the reply was cut off at its length limit".to_string()));
    }

    #[test]
    fn a_reply_stopped_by_the_safety_filter_is_named() {
        let filtered = "data: {\"choices\":[{\"delta\":{},\"finish_reason\":\"content_filter\",\"index\":0}]}\n\n";
        assert_eq!(ended(&format!("{TEXT}{filtered}{DONE}")), Some("the reply was stopped by the service's safety filter".to_string()));
    }

    #[test]
    fn an_error_inside_the_stream_is_reported_even_when_the_stream_closes_properly() {
        let error = "data: {\"error\":{\"message\":\" The model is overloaded. \",\"code\":503}}\n\n";
        assert_eq!(ended(&format!("{TEXT}{error}{DONE}")), Some("the service reported an error: The model is overloaded.".to_string()));
        assert_eq!(ended("data: {\"error\":{\"code\":500}}\n\n"), Some("the service reported an error".to_string()));
    }

    #[test]
    fn a_long_error_message_is_cut_to_200_characters() {
        let long = "é".repeat(500);
        let problem = ended(&format!("data: {{\"error\":{{\"message\":\"{long}\"}}}}\n\n")).unwrap();
        assert_eq!(problem, format!("the service reported an error: {}...", "é".repeat(200)));
    }

    #[test]
    fn a_last_line_with_no_line_end_is_read() {
        let mut d = StreamDecoder::new();
        assert_eq!(d.push(TEXT.as_bytes()), vec!["Hello".to_string()]);
        assert_eq!(d.push(b"data: {\"choices\":[{\"delta\":{\"content\":\" there\"},\"finish_reason\":\"stop\"}]}"), Vec::<String>::new());
        assert_eq!(d.finish(), vec![" there".to_string()]);
        assert_eq!(d.ending_problem(), None);
    }
}
