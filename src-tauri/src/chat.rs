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
const GEMINI_MODEL: &str = "gemini-flash-lite-latest";

/// Streams the model's answer to the UI: each answer text piece is sent through `on_text`.
#[tauri::command]
pub async fn chat_stream(messages: Vec<ChatMessage>, on_text: Channel<String>) -> Result<(), String> {
    let key = crate::keystore::load_secret(KEYCHAIN_SERVICE, GEMINI_ACCOUNT)?;
    let body = build_chat_body(GEMINI_MODEL, &messages);
    let response = reqwest::Client::new()
        .post(GEMINI_URL)
        .bearer_auth(key)
        .json(&body)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let status = response.status();
    if !status.is_success() {
        let text = response.text().await.unwrap_or_default();
        return Err(format!("HTTP {status}: {text}"));
    }
    let mut decoder = crate::sse::StreamDecoder::new();
    let mut stream = response.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let bytes = chunk.map_err(|e| e.to_string())?;
        for piece in decoder.push(&bytes) {
            on_text.send(piece).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}
