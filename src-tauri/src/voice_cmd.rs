// Voice commands, Tauri part (P9 batch 2): the JSON the UI receives and the commands it can call.
// The logic lives in voice.rs (tested there); this file only converts and forwards.
// Tests are written before the code (red first).

use crate::store::Store;
use crate::tts::{self, Speaker, SpokenReply, VoiceInfo};
use serde::Serialize;
use std::sync::Mutex;
use std::time::Duration;

/// The audio player for the generated WAV files (macOS).
pub const PLAYER: &str = tts::AFPLAY;

/// How long Piper may take to make one reply's audio before it is killed.
pub const SPEAK_TIMEOUT: Duration = Duration::from_secs(60);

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

/// Cuts off the current speech. True when something was still playing.
#[tauri::command]
pub fn stop_speaking(speaker: tauri::State<'_, Speaker>) -> bool {
    crate::voice::stop(speaker.inner())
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
    fn the_player_is_afplay_and_the_speech_timeout_is_finite() {
        assert_eq!(PLAYER, "/usr/bin/afplay");
        assert!(SPEAK_TIMEOUT.as_secs() >= 10 && SPEAK_TIMEOUT.as_secs() <= 120);
    }
}
