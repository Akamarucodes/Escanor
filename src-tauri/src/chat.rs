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
