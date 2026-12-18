// Live voice, protocol part (P123 batch a): the messages Escanor sends to and gets from the Gemini Live API
// (a WebSocket that takes speech in and gives speech out). This file builds and reads those messages and nothing else:
// no network, no audio device. The WebSocket itself and the commands the page calls come in the next batch.
// Shapes were measured on his Mac with his key by scripts/probes/probe-live.mjs (2026-12-18): `responseModalities` must be
// inside `setup.generationConfig`; the server sends `serverContent` with modelTurn audio (24 kHz 16-bit PCM, base64),
// inputTranscription, outputTranscription, interrupted and turnComplete.
// Tests are written before the code (red first).

#![allow(dead_code)] // nothing calls this until live_cmd.rs (next batch); that batch removes this line

use crate::api_key::clean_key;
use crate::stt::decode_base64;
use serde_json::{json, Value};

/// The model that worked with his key on 2026-12-18 and is the documented default for low-latency voice.
pub const DEFAULT_MODEL: &str = "gemini-3.8-live";

/// The older preview model that also opened a session; used only if the default is refused.
pub const FALLBACK_MODEL: &str = "gemini-3.1-flash-live-preview";

/// The Live API WebSocket address (the key is added as ?key=).
pub const ENDPOINT: &str = "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent";

/// What the page sends: 16 kHz, 16-bit, mono, little-endian PCM.
pub const INPUT_MIME: &str = "audio/pcm;rate=16000";

/// What the service sends back: 24 kHz, 16-bit, mono PCM.
pub const OUTPUT_RATE: u32 = 24000;

/// The most base64 text one outgoing audio piece may hold (about 48 KB of audio, 1.5 s). The page sends about 100 ms pieces.
pub const MAX_AUDIO_BASE64: usize = 64 * 1024;

/// How the model is told to behave in a spoken conversation.
pub const LIVE_PROMPT: &str = "You are Escanor, the assistant inside the user's Escanor desktop app on their Mac. Escanor is the name of this app. You are not the character from Seven Deadly Sins and you do not boast or claim his powers. You are talking out loud with the user, so answer in short, natural spoken sentences, with no lists, no markdown and no code. Be warm and direct. If the user wants code written, files read or an app analysed, say that this is done in the text chat, not in voice. If you did not catch what was said, ask the user to say it again instead of guessing.";

/// One thing the service told us.
#[derive(Debug, Clone, PartialEq)]
pub enum LiveEvent {
    SetupComplete,
    /// A piece of spoken audio, base64 of 24 kHz 16-bit PCM, passed on untouched.
    Audio(String),
    /// What the service heard the user say.
    InputText(String),
    /// What the model said, as text.
    OutputText(String),
    /// The user spoke over the model: everything not yet played must be dropped.
    Interrupted,
    TurnComplete,
    /// The service will close this session soon.
    GoAway,
    Error(String),
}

/// The WebSocket address with the key added, the key percent-encoded.
pub fn live_url(key: &str) -> Result<String, String> {
    let key = clean_key(key)?;
    let mut encoded = String::new();
    for b in key.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => encoded.push(b as char),
            _ => encoded.push_str(&format!("%{b:02X}")),
        }
    }
    Ok(format!("{ENDPOINT}?key={encoded}"))
}

/// The first message: which model, speech out, how to behave, and transcripts of both sides.
pub fn setup_message(model: &str, system_prompt: &str) -> String {
    let model = if model.starts_with("models/") { model.to_string() } else { format!("models/{model}") };
    json!({
        "setup": {
            "model": model,
            "generationConfig": { "responseModalities": ["AUDIO"] },
            "systemInstruction": { "parts": [{ "text": system_prompt }] },
            "inputAudioTranscription": {},
            "outputAudioTranscription": {}
        }
    })
    .to_string()
}

/// One piece of the user's voice (base64 of 16 kHz 16-bit mono PCM).
pub fn audio_message(pcm_base64: &str) -> Result<String, String> {
    if pcm_base64.is_empty() {
        return Err("there is no audio in this piece".to_string());
    }
    if pcm_base64.len() > MAX_AUDIO_BASE64 {
        return Err(format!("this audio piece is too large ({} characters, at most {MAX_AUDIO_BASE64})", pcm_base64.len()));
    }
    let bytes = decode_base64(pcm_base64)?;
    if bytes.is_empty() || bytes.len() % 2 != 0 {
        return Err("16-bit audio needs an even number of bytes".to_string());
    }
    Ok(json!({ "realtimeInput": { "audio": { "data": pcm_base64, "mimeType": INPUT_MIME } } }).to_string())
}

/// Tells the service the microphone has stopped, so it answers what it already has.
pub fn audio_end_message() -> String {
    json!({ "realtimeInput": { "audioStreamEnd": true } }).to_string()
}

fn transcript(content: &Value, field: &str) -> Option<String> {
    let text = content.get(field)?.get("text")?.as_str()?;
    if text.is_empty() { None } else { Some(text.to_string()) }
}

/// Reads one text frame from the service into the events it holds, in the order they must be handled.
pub fn parse_server_message(text: &str) -> Vec<LiveEvent> {
    let v: Value = match serde_json::from_str(text) {
        Ok(v) => v,
        Err(_) => return vec![LiveEvent::Error("The live service sent something that is not JSON.".to_string())],
    };
    let mut out = Vec::new();
    if v.get("setupComplete").is_some() {
        out.push(LiveEvent::SetupComplete);
    }
    if let Some(content) = v.get("serverContent") {
        if content.get("interrupted").and_then(Value::as_bool) == Some(true) {
            out.push(LiveEvent::Interrupted);
        }
        let parts = content.get("modelTurn").and_then(|t| t.get("parts")).and_then(Value::as_array);
        for part in parts.into_iter().flatten() {
            let Some(data) = part.get("inlineData") else { continue };
            let mime = data.get("mimeType").and_then(Value::as_str).unwrap_or("");
            let audio = data.get("data").and_then(Value::as_str).unwrap_or("");
            if mime.starts_with("audio/pcm") && !audio.is_empty() {
                out.push(LiveEvent::Audio(audio.to_string()));
            }
        }
        if let Some(t) = transcript(content, "inputTranscription") {
            out.push(LiveEvent::InputText(t));
        }
        if let Some(t) = transcript(content, "outputTranscription") {
            out.push(LiveEvent::OutputText(t));
        }
        if content.get("turnComplete").and_then(Value::as_bool) == Some(true) {
            out.push(LiveEvent::TurnComplete);
        }
    }
    if v.get("goAway").is_some() {
        out.push(LiveEvent::GoAway);
    }
    if let Some(e) = v.get("error") {
        let message = e.get("message").and_then(Value::as_str).map(str::to_string).unwrap_or_else(|| e.to_string());
        let code = e.get("code").map(|c| format!("{c}: ")).unwrap_or_default();
        out.push(LiveEvent::Error(format!("{code}{message}").chars().take(300).collect()));
    }
    out
}

/// Replaces every copy of the key in `text` with [key].
pub fn redact(text: &str, key: &str) -> String {
    if key.is_empty() {
        return text.to_string();
    }
    text.replace(key, "[key]")
}

/// A sentence for the person when the connection closes: what happened and what to do, never the key.
pub fn close_explanation(code: u16, reason: &str, key: &str) -> String {
    let reason: String = redact(reason, key).trim().chars().take(200).collect();
    let why = if reason.is_empty() { String::new() } else { format!(" ({reason})") };
    match code {
        1000 | 1001 => "The live conversation ended.".to_string(),
        1007 => format!("Google refused the live setup{why}. This is a fault in Escanor, so please report it."),
        1008 => format!("Google refused the connection{why}. Check the Gemini API key and its limits in Settings, then try again."),
        1011 | 1013 | 1014 => format!("Google's live service had a problem{why}. Please try again in a moment."),
        _ => format!("The live connection closed (code {code}){why}."),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse(v: Value) -> Vec<LiveEvent> {
        parse_server_message(&v.to_string())
    }

    fn b64(bytes: &[u8]) -> String {
        const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        let mut out = String::new();
        for c in bytes.chunks(3) {
            let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
            out.push(T[(n >> 18) as usize & 63] as char);
            out.push(T[(n >> 12) as usize & 63] as char);
            out.push(if c.len() > 1 { T[(n >> 6) as usize & 63] as char } else { '=' });
            out.push(if c.len() > 2 { T[n as usize & 63] as char } else { '=' });
        }
        out
    }

    // ----- address -----

    #[test]
    fn the_address_is_the_live_endpoint_with_the_key() {
        let url = live_url("AIzaSy-abc_123").unwrap();
        assert_eq!(url, format!("{ENDPOINT}?key=AIzaSy-abc_123"));
        assert!(url.starts_with("wss://generativelanguage.googleapis.com/ws/"));
    }

    #[test]
    fn a_key_with_special_characters_is_percent_encoded() {
        let url = live_url("a&b#c=d").unwrap();
        assert!(url.ends_with("?key=a%26b%23c%3Dd"), "{url}");
    }

    #[test]
    fn spaces_around_the_key_are_removed_and_a_bad_key_is_refused_without_repeating_it() {
        assert!(live_url("  AIzaSy-x \n").unwrap().ends_with("?key=AIzaSy-x"));
        let e = live_url("has space inside").unwrap_err();
        assert!(!e.contains("has space inside"), "{e}");
        assert!(live_url("   ").is_err());
    }

    // ----- setup message -----

    fn setup(model: &str) -> Value {
        serde_json::from_str(&setup_message(model, "Be brief.")).unwrap()
    }

    #[test]
    fn the_setup_names_the_model_with_the_models_prefix_once() {
        assert_eq!(setup("gemini-3.8-live")["setup"]["model"], "models/gemini-3.8-live");
        assert_eq!(setup("models/gemini-3.8-live")["setup"]["model"], "models/gemini-3.8-live");
    }

    #[test]
    fn speech_out_is_asked_for_inside_generation_config_and_not_at_the_top_of_setup() {
        let s = setup(DEFAULT_MODEL);
        assert_eq!(s["setup"]["generationConfig"]["responseModalities"], json!(["AUDIO"]));
        assert!(s["setup"].get("responseModalities").is_none(), "the service rejects it there: {s}");
    }

    #[test]
    fn the_setup_asks_for_transcripts_of_both_sides() {
        let s = setup(DEFAULT_MODEL);
        assert!(s["setup"]["inputAudioTranscription"].is_object());
        assert!(s["setup"]["outputAudioTranscription"].is_object());
    }

    #[test]
    fn the_setup_carries_the_prompt_unchanged_and_offers_no_tools() {
        let text = "Say \"hi\"\nthen stop. Ünï";
        let s: Value = serde_json::from_str(&setup_message(DEFAULT_MODEL, text)).unwrap();
        assert_eq!(s["setup"]["systemInstruction"]["parts"][0]["text"], text);
        assert!(s["setup"].get("tools").is_none());
    }

    #[test]
    fn the_models_are_the_two_that_opened_a_session_with_his_key() {
        assert_eq!(DEFAULT_MODEL, "gemini-3.8-live");
        assert_eq!(FALLBACK_MODEL, "gemini-3.1-flash-live-preview");
    }

    #[test]
    fn the_live_prompt_is_short_spoken_and_does_not_mention_tools() {
        assert!(LIVE_PROMPT.len() < 1200);
        assert!(LIVE_PROMPT.contains("Escanor") && LIVE_PROMPT.contains("out loud"));
        assert!(LIVE_PROMPT.contains("text chat"), "voice must say code and files are done in text");
        assert!(!LIVE_PROMPT.to_lowercase().contains("master"));
    }

    // ----- audio going out -----

    #[test]
    fn an_audio_piece_is_wrapped_as_realtime_input_with_the_16k_mime() {
        let data = b64(&[1, 0, 2, 0, 3, 0, 4, 0]);
        let m: Value = serde_json::from_str(&audio_message(&data).unwrap()).unwrap();
        assert_eq!(m["realtimeInput"]["audio"]["data"], data.as_str());
        assert_eq!(m["realtimeInput"]["audio"]["mimeType"], "audio/pcm;rate=16000");
        assert_eq!(INPUT_MIME, "audio/pcm;rate=16000");
    }

    #[test]
    fn an_empty_or_invalid_or_odd_length_audio_piece_is_refused() {
        assert!(audio_message("").is_err());
        assert!(audio_message("!!!!").is_err());
        assert!(audio_message(&b64(&[1, 0, 2])).is_err(), "16-bit samples need an even number of bytes");
    }

    #[test]
    fn an_audio_piece_over_the_size_limit_is_refused_and_the_limit_itself_is_fine() {
        let ok = "AAAA".repeat(MAX_AUDIO_BASE64 / 4);
        assert_eq!(ok.len(), MAX_AUDIO_BASE64);
        assert!(audio_message(&ok).is_ok());
        let big = "AAAA".repeat(MAX_AUDIO_BASE64 / 4 + 1);
        assert!(audio_message(&big).is_err());
    }

    #[test]
    fn the_end_of_audio_message_is_audio_stream_end() {
        let m: Value = serde_json::from_str(&audio_end_message()).unwrap();
        assert_eq!(m, json!({"realtimeInput": {"audioStreamEnd": true}}));
    }

    // ----- messages coming in -----

    #[test]
    fn setup_complete_is_recognised() {
        assert_eq!(parse(json!({"setupComplete": {}})), vec![LiveEvent::SetupComplete]);
    }

    #[test]
    fn model_audio_is_passed_on_as_the_same_base64() {
        let m = json!({"serverContent": {"modelTurn": {"parts": [{"inlineData": {"mimeType": "audio/pcm;rate=24000", "data": "AAABAAIA"}}]}}});
        assert_eq!(parse(m), vec![LiveEvent::Audio("AAABAAIA".to_string())]);
    }

    #[test]
    fn several_audio_parts_keep_their_order_and_text_or_other_parts_are_ignored() {
        let m = json!({"serverContent": {"modelTurn": {"parts": [
            {"inlineData": {"mimeType": "audio/pcm;rate=24000", "data": "AAAA"}},
            {"text": "thinking out loud"},
            {"inlineData": {"mimeType": "image/png", "data": "iVBO"}},
            {"inlineData": {"mimeType": "audio/pcm;rate=24000", "data": ""}},
            {"inlineData": {"mimeType": "audio/pcm;rate=24000", "data": "BBBB"}}
        ]}}});
        assert_eq!(parse(m), vec![LiveEvent::Audio("AAAA".into()), LiveEvent::Audio("BBBB".into())]);
    }

    #[test]
    fn transcripts_and_turn_complete_are_read_and_audio_comes_before_them() {
        let m = json!({"serverContent": {
            "outputTranscription": {"text": "Two plus three equals five."},
            "inputTranscription": {"text": "What is 2 + 3?"},
            "modelTurn": {"parts": [{"inlineData": {"mimeType": "audio/pcm;rate=24000", "data": "AAAA"}}]},
            "turnComplete": true
        }, "usageMetadata": {"totalTokenCount": 40}});
        assert_eq!(parse(m), vec![
            LiveEvent::Audio("AAAA".into()),
            LiveEvent::InputText("What is 2 + 3?".into()),
            LiveEvent::OutputText("Two plus three equals five.".into()),
            LiveEvent::TurnComplete,
        ]);
    }

    #[test]
    fn interrupted_comes_first_so_the_play_queue_is_cleared_before_anything_new_is_queued() {
        let m = json!({"serverContent": {"turnComplete": true, "interrupted": true,
            "modelTurn": {"parts": [{"inlineData": {"mimeType": "audio/pcm;rate=24000", "data": "AAAA"}}]}}});
        assert_eq!(parse(m), vec![LiveEvent::Interrupted, LiveEvent::Audio("AAAA".into()), LiveEvent::TurnComplete]);
    }

    #[test]
    fn false_flags_and_empty_transcripts_make_no_events() {
        let m = json!({"serverContent": {"interrupted": false, "turnComplete": false,
            "inputTranscription": {"text": ""}, "outputTranscription": {}}});
        assert_eq!(parse(m), vec![]);
    }

    #[test]
    fn the_message_kinds_seen_in_the_probe_that_need_no_action_make_no_events() {
        for m in [
            json!({"sessionResumptionUpdate": {"newHandle": "x", "resumable": true}}),
            json!({"voiceActivity": {"voiceActivityType": "ACTIVITY_START"}}),
            json!({"serverContent": {"generationComplete": true}}),
            json!({"usageMetadata": {"totalTokenCount": 1}}),
            json!({}),
        ] {
            assert_eq!(parse(m.clone()), vec![], "{m}");
        }
    }

    #[test]
    fn go_away_is_recognised() {
        assert_eq!(parse(json!({"goAway": {"timeLeft": "50s"}})), vec![LiveEvent::GoAway]);
    }

    #[test]
    fn an_error_message_is_passed_on_short() {
        let long = "x".repeat(2000);
        let e = parse(json!({"error": {"code": 429, "message": long}}));
        match e.as_slice() {
            [LiveEvent::Error(t)] => { assert!(t.len() <= 300 && t.contains("xxx"), "{}", t.len()); }
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn text_that_is_not_json_is_an_error_event_and_does_not_panic() {
        match parse_server_message("not json at all").as_slice() {
            [LiveEvent::Error(t)] => assert!(!t.is_empty()),
            other => panic!("{other:?}"),
        }
        assert!(matches!(parse_server_message("").as_slice(), [LiveEvent::Error(_)]));
    }

    // ----- the key never leaks -----

    #[test]
    fn redact_replaces_every_copy_of_the_key() {
        let k = "AIzaSy-secret-123";
        assert_eq!(redact(&format!("bad {k} and {k}"), k), "bad [key] and [key]");
        assert_eq!(redact("nothing here", k), "nothing here");
        assert_eq!(redact("keep this", ""), "keep this", "an empty key must not blank the text");
    }

    #[test]
    fn a_close_explanation_never_contains_the_key_and_stays_short() {
        let k = "AIzaSy-secret-123";
        for code in [1000u16, 1001, 1006, 1007, 1008, 1011, 4000] {
            let t = close_explanation(code, &format!("wss://x/?key={k} refused {}", "y".repeat(1000)), k);
            assert!(!t.contains(k), "{code}: {t}");
            assert!(t.len() <= 400, "{code}: {}", t.len());
        }
    }

    #[test]
    fn close_codes_say_what_to_do() {
        let k = "AIzaSy-key-for-this-test";
        assert!(close_explanation(1008, "API key not valid", k).contains("Settings"));
        assert!(close_explanation(1007, "Unknown name", k).contains("Unknown name"));
        assert!(close_explanation(1011, "", k).to_lowercase().contains("try again"));
        assert!(close_explanation(1000, "", k).to_lowercase().contains("ended"));
        assert!(close_explanation(4321, "", k).contains("4321"));
    }
}
