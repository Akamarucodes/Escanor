// First-run voice setup, Tauri part (P11): the JSON the Settings dialog receives and the two commands it can call.
// The logic lives in voice_setup.rs (tested there); this file only converts and forwards.
// Tests are written before the code (red first).

use crate::voice_setup::{self, Progress, ProgressState, SetupLock, SetupRequest, SetupStatus};
use serde::Serialize;
use std::path::{Path, PathBuf};

/// One installable part as Settings shows it.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct PartView {
    pub label: String,
    pub installed: bool,
}

/// What `voice_setup_status` tells the UI.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct SetupView {
    pub complete: bool,
    pub parts: Vec<PartView>,
}

/// One progress report as the dialog receives it (`state` is started, done or failed).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct ProgressView {
    pub index: usize,
    pub total: usize,
    pub id: String,
    pub label: String,
    pub state: &'static str,
    pub line: String,
}

pub fn setup_view(status: &SetupStatus, whisper_model: &str) -> SetupView {
    SetupView {
        complete: status.complete(),
        parts: voice_setup::status_lines(status, whisper_model).into_iter().map(|(label, installed)| PartView { label, installed }).collect(),
    }
}

pub fn progress_view(p: &Progress) -> ProgressView {
    ProgressView {
        index: p.index,
        total: p.total,
        id: p.id.clone(),
        label: p.label.clone(),
        state: match p.state {
            ProgressState::Started => "started",
            ProgressState::Done => "done",
            ProgressState::Failed => "failed",
        },
        line: voice_setup::progress_line(p),
    }
}

/// Where Hugging Face keeps its models for this user (HF_HOME when set, otherwise ~/.cache/huggingface).
pub fn hf_home_for(home: &Path, env_hf_home: Option<&str>) -> PathBuf {
    voice_setup::hf_home_dir(home, env_hf_home)
}

/// The folders the setup works in: the voice folder under the app data folder and the Hugging Face cache.
fn setup_folders(app: &tauri::AppHandle) -> Result<(PathBuf, PathBuf), String> {
    use tauri::Manager;
    let voice_dir = crate::tts::voice_dir(&app.path().app_data_dir().map_err(|e| e.to_string())?);
    let home = app.path().home_dir().map_err(|e| e.to_string())?;
    let env_hf = std::env::var("HF_HOME").ok();
    Ok((voice_dir, hf_home_for(&home, env_hf.as_deref())))
}

fn voice_ids() -> Vec<&'static str> {
    crate::tts::VOICES.iter().map(|v| v.id).collect()
}

/// What is installed right now (looks at files only, so it is quick enough to call whenever Settings opens).
#[tauri::command]
pub fn voice_setup_status(app: tauri::AppHandle) -> Result<SetupView, String> {
    let (voice_dir, hf_home) = setup_folders(&app)?;
    let ids = voice_ids();
    Ok(setup_view(&voice_setup::status(&voice_dir, &ids, &hf_home, crate::stt::MODEL), crate::stt::MODEL))
}

/// Installs whatever is missing, reporting each step on `on_progress`. Only one setup runs at a time. Runs on a worker
/// thread so the window stays responsive.
#[tauri::command]
pub async fn run_voice_setup(
    app: tauri::AppHandle,
    lock: tauri::State<'_, SetupLock>,
    on_progress: tauri::ipc::Channel<ProgressView>,
) -> Result<(), String> {
    let run = lock.try_start().ok_or_else(|| "the voice setup is already running".to_string())?;
    let (voice_dir, hf_home) = setup_folders(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let _run = run; // held until the setup ends, then the lock is freed
        let ids = voice_ids();
        let req = SetupRequest {
            voice_dir: &voice_dir,
            voice_ids: &ids,
            hf_home: &hf_home,
            whisper_model: crate::stt::MODEL,
            system_python: Path::new(voice_setup::SYSTEM_PYTHON),
        };
        voice_setup::run_setup(
            &req,
            &mut |step| voice_setup::run_step(step),
            &mut |p| {
                let _ = on_progress.send(progress_view(p));
            },
        )
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::voice_setup::{Progress, ProgressState, SetupStatus};
    use serde_json::json;

    fn status(venv: bool, voice_ok: bool) -> SetupStatus {
        SetupStatus { venv, piper: venv, whisper_package: venv, voices: vec![("en_GB-alba-medium".to_string(), voice_ok)], whisper_model: false }
    }

    #[test]
    fn the_setup_view_lists_every_part_with_its_state() {
        let v = serde_json::to_value(setup_view(&status(true, false), "small.en")).unwrap();
        assert_eq!(
            v,
            json!({
                "complete": false,
                "parts": [
                    {"label": "Voice environment", "installed": true},
                    {"label": "Piper (speech output)", "installed": true},
                    {"label": "Whisper (speech input)", "installed": true},
                    {"label": "Voice en_GB-alba-medium", "installed": false},
                    {"label": "Whisper model small.en", "installed": false}
                ]
            })
        );
    }

    #[test]
    fn the_setup_view_is_complete_only_when_everything_is_installed() {
        let all = SetupStatus { venv: true, piper: true, whisper_package: true, voices: vec![("a-b-c".to_string(), true)], whisper_model: true };
        assert!(serde_json::to_value(setup_view(&all, "small.en")).unwrap()["complete"].as_bool().unwrap());
    }

    #[test]
    fn a_progress_view_has_exactly_the_fields_the_dialog_reads() {
        let p = Progress { index: 2, total: 5, id: "packages".into(), label: "Installing the speech packages".into(), state: ProgressState::Started };
        assert_eq!(
            serde_json::to_value(progress_view(&p)).unwrap(),
            json!({"index": 2, "total": 5, "id": "packages", "label": "Installing the speech packages", "state": "started", "line": "Step 2 of 5: Installing the speech packages..."})
        );
    }

    #[test]
    fn the_progress_states_are_started_done_and_failed() {
        let state = |s| serde_json::to_value(progress_view(&Progress { index: 1, total: 1, id: "x".into(), label: "L".into(), state: s })).unwrap()["state"].clone();
        assert_eq!(state(ProgressState::Started), json!("started"));
        assert_eq!(state(ProgressState::Done), json!("done"));
        assert_eq!(state(ProgressState::Failed), json!("failed"));
    }

    #[test]
    fn the_hugging_face_folder_follows_hf_home_and_otherwise_the_home_folder() {
        assert_eq!(hf_home_for(std::path::Path::new("/Users/me"), Some("/data/hf")), std::path::PathBuf::from("/data/hf"));
        assert_eq!(hf_home_for(std::path::Path::new("/Users/me"), None), std::path::PathBuf::from("/Users/me/.cache/huggingface"));
    }
}
