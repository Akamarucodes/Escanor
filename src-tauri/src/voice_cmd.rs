// Voice commands, Tauri part (P9 batch 2): the JSON the UI receives and the commands it can call.
// The logic lives in voice.rs (tested there); this file only converts and forwards.
// Tests are written before the code (red first).

use crate::store::Store;
use crate::tts::{self, Speaker, SpokenChunk, SpokenReply, VoiceInfo};
use serde::Serialize;
use std::sync::Mutex;
use std::time::Duration;

/// The audio player for the generated WAV files (macOS).
pub const PLAYER: &str = tts::AFPLAY;

/// How long Piper may take to make one reply's audio before it is killed.
pub const SPEAK_TIMEOUT: Duration = Duration::from_secs(60);

/// How long one chunk may play before the player is stopped. A chunk is at most 280 characters, well under a minute.
pub const PLAY_TIMEOUT: Duration = Duration::from_secs(120);

/// One voice as the picker receives it.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct VoiceView {
    pub id: String,
    pub name: String,
    pub credit: String,
    pub installed: bool,
    pub selected: bool,
}

impl From<&VoiceInfo> for VoiceView {
    fn from(v: &VoiceInfo) -> VoiceView {
        VoiceView {
            id: v.id.to_string(),
            name: v.name.to_string(),
            credit: v.credit.to_string(),
            installed: v.installed,
            selected: v.selected,
        }
    }
}

/// What `speak` tells the UI: whether anything was said and which voice (with its credit line to show).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct SpokenView {
    pub spoken: bool,
    pub voice_id: String,
    pub credit: String,
}

impl From<&SpokenReply> for SpokenView {
    fn from(r: &SpokenReply) -> SpokenView {
        SpokenView { spoken: r.spoken, voice_id: r.voice_id.to_string(), credit: r.credit.to_string() }
    }
}

/// What `synthesize_chunk` tells the UI: whether there is audio to play, the stop count to play it with, and the voice.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct ChunkView {
    pub spoken: bool,
    pub turn: u64,
    pub voice_id: String,
    pub credit: String,
}

impl From<&SpokenChunk> for ChunkView {
    fn from(c: &SpokenChunk) -> ChunkView {
        ChunkView { spoken: c.spoken, turn: c.turn, voice_id: c.voice_id.to_string(), credit: c.credit.to_string() }
    }
}

/// The listed voices for the picker (installed or not, one selected).
#[tauri::command]
pub fn list_voices(app: tauri::AppHandle, store: tauri::State<'_, Mutex<Store>>) -> Result<Vec<VoiceView>, String> {
    use tauri::Manager;
    let app_data = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let list = crate::voice::voices(store.inner(), &tts::voice_dir(&app_data))?;
    Ok(list.iter().map(VoiceView::from).collect())
}

/// Saves the voice the user picked.
#[tauri::command]
pub fn set_voice_choice(store: tauri::State<'_, Mutex<Store>>, id: String) -> Result<(), String> {
    crate::voice::choose(store.inner(), &id)
}

/// Says `text` aloud with the saved voice. Runs on a worker thread so the window stays responsive while Piper works.
#[tauri::command]
pub async fn speak(app: tauri::AppHandle, text: String) -> Result<SpokenView, String> {
    use tauri::Manager;
    let voice_dir = tts::voice_dir(&app.path().app_data_dir().map_err(|e| e.to_string())?);
    tauri::async_runtime::spawn_blocking(move || {
        let store = app.state::<Mutex<Store>>();
        let speaker = app.state::<Speaker>();
        let said = crate::voice::speak_text(store.inner(), speaker.inner(), &voice_dir, &text, std::path::Path::new(PLAYER), SPEAK_TIMEOUT);
        said.map(|r| SpokenView::from(&r))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Makes the audio of one chunk of a reply. The stop count is read now, so a stop that comes later throws the chunk away.
#[tauri::command]
pub async fn synthesize_chunk(app: tauri::AppHandle, id: u32, text: String) -> Result<ChunkView, String> {
    use tauri::Manager;
    let voice_dir = tts::voice_dir(&app.path().app_data_dir().map_err(|e| e.to_string())?);
    let turn = app.state::<Speaker>().turn();
    tauri::async_runtime::spawn_blocking(move || {
        let store = app.state::<Mutex<Store>>();
        let speaker = app.state::<Speaker>();
        let made = crate::voice::make_chunk(store.inner(), speaker.inner(), turn, &voice_dir, id, &text, SPEAK_TIMEOUT);
        made.map(|c| ChunkView::from(&c))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Plays a chunk made by `synthesize_chunk` and answers when it has ended. False when speech was stopped.
#[tauri::command]
pub async fn play_chunk(app: tauri::AppHandle, id: u32, turn: u64) -> Result<bool, String> {
    use tauri::Manager;
    let voice_dir = tts::voice_dir(&app.path().app_data_dir().map_err(|e| e.to_string())?);
    tauri::async_runtime::spawn_blocking(move || {
        let speaker = app.state::<Speaker>();
        tts::play_chunk(speaker.inner(), turn, &voice_dir, id, std::path::Path::new(PLAYER), PLAY_TIMEOUT)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Cuts off the current speech. True when something was still playing.
#[tauri::command]
pub fn stop_speaking(speaker: tauri::State<'_, Speaker>) -> bool {
    crate::voice::stop(speaker.inner())
}

/// Turns a recorded take (a 16 kHz mono WAV as base64 text) into text with Whisper. Runs on a worker thread so the window
/// stays responsive while the model works. No speech gives an empty string.
#[tauri::command]
pub async fn transcribe_audio(app: tauri::AppHandle, wav_base64: String) -> Result<String, String> {
    use tauri::Manager;
    let voice_dir = tts::voice_dir(&app.path().app_data_dir().map_err(|e| e.to_string())?);
    tauri::async_runtime::spawn_blocking(move || {
        crate::stt::transcribe_base64(&voice_dir, &wav_base64, crate::stt::TRANSCRIBE_TIMEOUT)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_voice_view_has_exactly_the_picker_fields() {
        let info = VoiceInfo { id: "en_GB-alba-medium", name: "Alba", credit: "Voice: Alba.", installed: true, selected: false };
        let v = serde_json::to_value(VoiceView::from(&info)).unwrap();
        assert_eq!(
            v,
            json!({"id": "en_GB-alba-medium", "name": "Alba", "credit": "Voice: Alba.", "installed": true, "selected": false})
        );
    }

    #[test]
    fn a_spoken_view_has_spoken_voice_id_and_credit_but_not_the_process_id() {
        let r = SpokenReply { spoken: true, voice_id: "en_GB-alba-medium", credit: "Voice: Alba.", pid: Some(4242) };
        let v = serde_json::to_value(SpokenView::from(&r)).unwrap();
        assert_eq!(v, json!({"spoken": true, "voice_id": "en_GB-alba-medium", "credit": "Voice: Alba."}));
    }

    #[test]
    fn a_reply_that_was_not_spoken_says_so() {
        let r = SpokenReply { spoken: false, voice_id: "en_GB-alba-medium", credit: "Voice: Alba.", pid: None };
        let v = serde_json::to_value(SpokenView::from(&r)).unwrap();
        assert_eq!(v["spoken"], json!(false));
    }

    #[test]
    fn a_chunk_view_has_spoken_turn_voice_id_and_credit() {
        let c = SpokenChunk { spoken: true, turn: 3, voice_id: "en_GB-alba-medium", credit: "Voice: Alba." };
        let v = serde_json::to_value(ChunkView::from(&c)).unwrap();
        assert_eq!(v, json!({"spoken": true, "turn": 3, "voice_id": "en_GB-alba-medium", "credit": "Voice: Alba."}));
    }

    #[test]
    fn the_player_is_afplay_and_the_speech_timeout_is_finite() {
        assert_eq!(PLAYER, "/usr/bin/afplay");
        assert!(SPEAK_TIMEOUT.as_secs() >= 10 && SPEAK_TIMEOUT.as_secs() <= 120);
    }

    // Needs the Alba voice and faster-whisper installed in the voice folder of the app data (see the install step);
    // run with --ignored. Piper says a phrase, the real helper transcribes it, and no take file may be left behind.
    #[test]
    #[ignore]
    fn real_speech_is_heard_as_the_words_that_were_spoken() {
        let home = std::env::var("HOME").unwrap();
        let dir = tts::voice_dir(&std::path::Path::new(&home).join("Library/Application Support/com.vivekkumar.escanor"));
        let wav_path = std::env::temp_dir().join(format!("escanor-stt-real-{}.wav", std::process::id()));
        tts::synthesize(&dir, "en_GB-alba-medium", "Open the settings", &wav_path, Duration::from_secs(60)).unwrap();
        let bytes = std::fs::read(&wav_path).unwrap();
        let _ = std::fs::remove_file(&wav_path);
        let started = std::time::Instant::now();
        let text = crate::stt::transcribe_wav(&dir, &bytes, crate::stt::TRANSCRIBE_TIMEOUT).unwrap();
        println!("heard {text:?} in {:?}", started.elapsed());
        assert!(text.to_lowercase().contains("settings"), "heard {text:?}");
        assert_eq!(std::fs::read_dir(dir.join("takes")).map(|d| d.count()).unwrap_or(0), 0);
    }
}
