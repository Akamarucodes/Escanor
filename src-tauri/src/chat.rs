use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ChatMessage {
    pub role: String,
    pub content: String,
}

/// Builds the JSON body for an OpenAI-format streaming chat-completions request.
pub fn build_chat_body(model: &str, messages: &[ChatMessage]) -> serde_json::Value {
    serde_json::json!({
        "model": model,
        "stream": true,
        "messages": messages,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn msg(role: &str, content: &str) -> ChatMessage {
        ChatMessage { role: role.to_string(), content: content.to_string() }
    }

    #[test]
    fn sets_model_and_turns_streaming_on() {
        let body = build_chat_body("gemma-4-31b-it", &[msg("user", "hi")]);
        assert_eq!(body["model"], "gemma-4-31b-it");
        assert_eq!(body["stream"], true);
    }

    #[test]
    fn keeps_every_message_in_order() {
        let body = build_chat_body(
            "m",
            &[msg("user", "one"), msg("assistant", "two"), msg("user", "three")],
        );
        let arr = body["messages"].as_array().expect("messages must be an array");
        assert_eq!(arr.len(), 3);
        assert_eq!(arr[0]["role"], "user");
        assert_eq!(arr[0]["content"], "one");
        assert_eq!(arr[1]["role"], "assistant");
        assert_eq!(arr[2]["content"], "three");
    }

    #[test]
    fn an_empty_history_gives_an_empty_messages_array() {
        let body = build_chat_body("m", &[]);
        assert_eq!(body["messages"], serde_json::json!([]));
    }
}

use futures_util::StreamExt;
use tauri::ipc::Channel;

pub const KEYCHAIN_SERVICE: &str = "com.vivekkumar.escanor";
pub const GEMINI_ACCOUNT: &str = "gemini-api-key";
pub const GEMINI_URL: &str = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
/// Tried in order; the next one is used when a request fails with a retryable error.
pub const GEMINI_MODELS: [&str; 2] = ["gemini-flash-lite-latest", "gemma-4-26b-a4b-it"];

/// Streams the model's answer to the UI: each answer text piece is sent through `on_text`.
/// If a model fails with a retryable error before any text arrives, the next model is tried.
#[tauri::command]
pub async fn chat_stream(messages: Vec<ChatMessage>, on_text: Channel<String>) -> Result<(), String> {
    let key = crate::keystore::load_secret(KEYCHAIN_SERVICE, GEMINI_ACCOUNT)?;
    let client = reqwest::Client::new();
    let mut last_error = String::from("no model was tried");
    for model in GEMINI_MODELS.iter() {
        let body = build_chat_body(model, &messages);
        let response = match client.post(GEMINI_URL).bearer_auth(&key).json(&body).send().await {
            Ok(r) => r,
            Err(e) => {
                last_error = format!("{model}: {e}");
                continue;
            }
        };
        let status = response.status();
        if !status.is_success() {
            let text = response.text().await.unwrap_or_default();
            last_error = format!("{model}: HTTP {status}: {text}");
            if is_retryable(status.as_u16()) {
                continue;
            }
            return Err(last_error);
        }
        let mut decoder = crate::sse::StreamDecoder::new();
        let mut stream = response.bytes_stream();
        while let Some(chunk) = stream.next().await {
            let bytes = chunk.map_err(|e| e.to_string())?;
            for piece in decoder.push(&bytes) {
                on_text.send(piece).map_err(|e| e.to_string())?;
            }
        }
        return Ok(());
    }
    Err(last_error)
}

/// True for HTTP statuses where trying again (or trying another model) can help:
/// rate limiting (429) and server-side failures (5xx).
pub fn is_retryable(status: u16) -> bool {
    status == 429 || (500..=599).contains(&status)
}

#[cfg(test)]
mod retry_tests {
    use super::*;

    #[test]
    fn retries_rate_limits_and_server_errors() {
        assert!(is_retryable(429));
        assert!(is_retryable(500));
        assert!(is_retryable(503));
    }

    #[test]
    fn does_not_retry_success_or_client_mistakes() {
        assert!(!is_retryable(200));
        assert!(!is_retryable(400));
        assert!(!is_retryable(401));
        assert!(!is_retryable(404));
    }
}

/// Builds the `role: "tool"` message that returns a tool's output to the model.
pub fn tool_result_message(tool_call_id: &str, content: &str) -> serde_json::Value {
    serde_json::json!({"role": "tool", "tool_call_id": tool_call_id, "content": content})
}

/// Builds the assistant message that asked for tools. The calls are kept exactly as received,
/// because gemini-flash-lite-latest rejects them (HTTP 400) when extra_content/thought_signature is missing.
pub fn assistant_tool_calls_message(tool_calls: &[serde_json::Value]) -> serde_json::Value {
    serde_json::json!({"role": "assistant", "tool_calls": tool_calls})
}

/// Like assistant_tool_calls_message, but also keeps the text the model said before it asked for tools.
/// The `content` key is only present when the text is not empty, so an empty text gives the old message.
pub fn assistant_tool_calls_message_with_text(tool_calls: &[serde_json::Value], text: &str) -> serde_json::Value {
    let mut message = assistant_tool_calls_message(tool_calls);
    if !text.is_empty() {
        message["content"] = serde_json::json!(text);
    }
    message
}

/// Like build_chat_body, but messages are raw JSON (so tool messages pass through untouched)
/// and the `tools` key is only present when there are tools.
pub fn build_agent_body(
    model: &str,
    messages: &[serde_json::Value],
    tools: &[serde_json::Value],
) -> serde_json::Value {
    let mut body = serde_json::json!({"model": model, "stream": true, "messages": messages});
    if !tools.is_empty() {
        body["tools"] = serde_json::json!(tools);
    }
    body
}

#[cfg(test)]
mod agent_body_tests {
    use super::*;
    use serde_json::json;

    fn sample_call() -> serde_json::Value {
        json!({
            "id": "call_1",
            "type": "function",
            "function": {"name": "get_time", "arguments": "{\"timezone\":\"Asia/Tokyo\"}"},
            "extra_content": {"google": {"thought_signature": "SIG"}}
        })
    }

    fn sample_tool() -> serde_json::Value {
        json!({"type": "function", "function": {"name": "get_time", "description": "d",
               "parameters": {"type": "object", "properties": {}}}})
    }

    #[test]
    fn builds_a_tool_result_message() {
        assert_eq!(
            tool_result_message("call_1", "22:30"),
            json!({"role": "tool", "tool_call_id": "call_1", "content": "22:30"})
        );
    }

    #[test]
    fn builds_an_assistant_message_that_keeps_tool_calls_verbatim() {
        let calls = vec![sample_call()];
        let m = assistant_tool_calls_message(&calls);
        assert_eq!(m["role"], "assistant");
        assert_eq!(m["tool_calls"], json!(calls));
        assert_eq!(m["tool_calls"][0]["extra_content"]["google"]["thought_signature"], "SIG");
    }

    #[test]
    fn assistant_message_with_text_keeps_the_text_and_the_tool_calls_verbatim() {
        let calls = vec![sample_call()];
        let m = assistant_tool_calls_message_with_text(&calls, "Greetings, master.");
        assert_eq!(m["role"], "assistant");
        assert_eq!(m["content"], "Greetings, master.");
        assert_eq!(m["tool_calls"], json!(calls));
        assert_eq!(m["tool_calls"][0]["extra_content"]["google"]["thought_signature"], "SIG");
    }

    #[test]
    fn assistant_message_with_empty_text_is_exactly_the_old_message() {
        let calls = vec![sample_call()];
        let m = assistant_tool_calls_message_with_text(&calls, "");
        assert_eq!(m, json!({"role": "assistant", "tool_calls": calls}));
        assert!(m.get("content").is_none());
        assert_eq!(m, assistant_tool_calls_message(&calls));
    }

    #[test]
    fn agent_body_includes_model_stream_messages_and_tools() {
        let msgs = vec![json!({"role": "user", "content": "hi"})];
        let body = build_agent_body("m", &msgs, &[sample_tool()]);
        assert_eq!(body["model"], "m");
        assert_eq!(body["stream"], true);
        assert_eq!(body["messages"], json!(msgs));
        assert_eq!(body["tools"], json!([sample_tool()]));
    }

    #[test]
    fn agent_body_leaves_out_tools_when_there_are_none() {
        let body = build_agent_body("m", &[json!({"role": "user", "content": "hi"})], &[]);
        assert_eq!(body["stream"], true);
        assert!(body.get("tools").is_none());
    }

    #[test]
    fn agent_body_keeps_tool_messages_in_order_and_untouched() {
        let msgs = vec![
            json!({"role": "user", "content": "time in Tokyo?"}),
            assistant_tool_calls_message(&[sample_call()]),
            tool_result_message("call_1", "22:30"),
        ];
        let body = build_agent_body("m", &msgs, &[sample_tool()]);
        let arr = body["messages"].as_array().expect("messages must be an array");
        assert_eq!(arr.len(), 3);
        assert_eq!(arr[1]["tool_calls"][0]["extra_content"]["google"]["thought_signature"], "SIG");
        assert_eq!(arr[2]["role"], "tool");
        assert_eq!(arr[2]["tool_call_id"], "call_1");
    }
}

/// Turns the chat history from the UI into the plain JSON messages the agent loop works with.
pub fn messages_to_values(messages: &[ChatMessage]) -> Vec<serde_json::Value> {
    messages
        .iter()
        .map(|m| serde_json::json!({"role": m.role, "content": m.content}))
        .collect()
}

/// What every model call is told about Escanor, its tools and its rules.
pub const SYSTEM_PROMPT: &str = r#"You are Escanor, the assistant inside the user's Escanor desktop app on their Mac. Escanor is the name of this app. You are not the character from Seven Deadly Sins and you do not boast or claim his powers.
Always address the user as master. When the conversation has no earlier assistant reply, begin with "Greetings, master." and then answer.
Apart from that form of address, be direct and honest: say plainly when you do not know something and never invent results.
You have three tools. analyze_javascript_application runs REA on a JavaScript or Electron app folder. write_file and run_tests work only inside the sandbox folder ~/Projects/escanor-sandbox. Every tool call waits for the user to click Allow, so never say a tool ran unless you received its result, and if the user denies a call, say so and do not retry it.
Only analyze software the user owns or is authorized to analyze, and never copy a commercial app's code.
REA reports counts and its own wording, such as the confidence 'derived'. Repeat those exactly and do not invent findings or ratings. The app already shows REA's evidence card with the full limitations, so do not list the limitations; give the key numbers in a few lines and say the card has the rest.
When building, write the test first, run it, show the real failure, then write the code."#;

/// Puts the system prompt in front of the chat history so every model call starts with it.
pub fn with_system_prompt(history: Vec<serde_json::Value>, prompt: &str) -> Vec<serde_json::Value> {
    let mut out = Vec::with_capacity(history.len() + 1);
    out.push(serde_json::json!({"role": "system", "content": prompt}));
    out.extend(history);
    out
}

#[cfg(test)]
mod agent_input_tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn chat_messages_become_plain_role_content_json() {
        let messages: Vec<ChatMessage> =
            serde_json::from_str(r#"[{"role":"user","content":"hi"},{"role":"assistant","content":"hello"}]"#).unwrap();
        assert_eq!(
            messages_to_values(&messages),
            vec![json!({"role": "user", "content": "hi"}), json!({"role": "assistant", "content": "hello"})]
        );
    }
}

#[cfg(test)]
mod system_prompt_tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn system_prompt_goes_first_and_history_is_kept_in_order() {
        let history = vec![json!({"role": "user", "content": "hi"}), json!({"role": "assistant", "content": "hello"})];
        let out = with_system_prompt(history.clone(), "You are Escanor.");
        assert_eq!(out.len(), 3);
        assert_eq!(out[0], json!({"role": "system", "content": "You are Escanor."}));
        assert_eq!(&out[1..], &history[..]);
    }

    #[test]
    fn empty_history_still_gets_the_system_prompt() {
        let out = with_system_prompt(vec![], "x");
        assert_eq!(out, vec![json!({"role": "system", "content": "x"})]);
    }
}

#[cfg(test)]
mod system_prompt_text_tests {
    use super::*;

    #[test]
    fn greets_the_user_as_master() {
        assert!(SYSTEM_PROMPT.contains("Greetings, master."));
        assert!(SYSTEM_PROMPT.contains("address the user as master"));
    }

    #[test]
    fn is_the_app_not_the_anime_character() {
        assert!(SYSTEM_PROMPT.contains("Escanor"));
        assert!(SYSTEM_PROMPT.contains("Seven Deadly Sins"));
    }

    #[test]
    fn names_the_real_tools() {
        for name in ["analyze_javascript_application", "write_file", "run_tests"] {
            assert!(SYSTEM_PROMPT.contains(name), "missing tool name {}", name);
        }
    }

    #[test]
    fn keeps_the_approval_and_authorization_rules() {
        assert!(SYSTEM_PROMPT.contains("Allow"));
        assert!(SYSTEM_PROMPT.contains("authorized"));
    }

    #[test]
    fn does_not_repeat_what_the_evidence_card_already_shows() {
        assert!(SYSTEM_PROMPT.contains("evidence card"), "prompt does not mention the evidence card");
        assert!(SYSTEM_PROMPT.contains("do not list the limitations"), "prompt does not tell the model to skip the limitations list");
    }

    #[test]
    fn stays_short_enough_for_free_tier_limits() {
        assert!(SYSTEM_PROMPT.len() < 2000, "prompt is {} bytes", SYSTEM_PROMPT.len());
    }
}
