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

const KEYCHAIN_SERVICE: &str = "com.vivekkumar.escanor";
const GEMINI_ACCOUNT: &str = "gemini-api-key";
const GEMINI_URL: &str = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
/// Tried in order; the next one is used when a request fails with a retryable error.
const GEMINI_MODELS: [&str; 2] = ["gemini-flash-lite-latest", "gemma-4-26b-a4b-it"];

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
