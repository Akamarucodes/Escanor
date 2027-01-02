mod keystore;
mod launch;
mod live;
mod live_cmd;
mod memory_cmd;
mod navguard;
mod api_key;
mod api_key_cmd;
mod backup;
mod rea;
mod reader;
mod agent;
mod approval;
mod backend;
mod chat;
mod children;
mod grants;
mod provider;
mod persona_cmd;
mod provider_cmd;
mod sse;
mod startup;
mod stop;
mod store;
mod toolpath;
mod sandbox;
mod sandbox_profile;
mod stt;
mod tts;
mod voice;
mod voice_cmd;
mod voice_setup;
mod voice_setup_cmd;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let result = tauri::Builder::default()
        .plugin(navguard::plugin())
        .setup(|app| {
            use tauri::Manager;
            // An error returned to Tauri from here is a panic inside its event loop, so it is handled here (see startup.rs).
            let opened = (|| -> Result<(), Box<dyn std::error::Error>> {
                let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
                std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
                keystore::use_key_folder(dir.join("keys"));
                let leftovers = rea::remove_leftover_stdout_files(&dir.join("analyses"));
                if leftovers > 0 {
                    eprintln!("escanor: removed {leftovers} leftover REA output file(s) from the analyses folder");
                }
                let db_path = dir.join("escanor.db");
                let store = store::Store::open_file(&db_path).map_err(|e| startup::database_failure_message(&e, &db_path))?;
                app.manage(std::sync::Mutex::new(store));
                app.manage(std::sync::Arc::new(approval::Approvals::new()));
                app.manage(std::sync::Arc::new(grants::ChatGrants::new()));
                app.manage(std::sync::Arc::new(stop::Runs::new()));
                app.manage(tts::Speaker::new());
                app.manage(std::sync::Arc::new(live_cmd::LiveSessions::new()));
                app.manage(voice_setup::SetupLock::new());
                launch::start(app.handle());
                Ok(())
            })();
            startup::setup_or_quit(opened, |message| startup::quit_with(app.handle(), message))
        })
        .invoke_handler(tauri::generate_handler![
            store::load_state,
            store::create_chat,
            store::rename_chat,
            backup::backup_chats,
            backup::restore_chats,
            backup::save_chat_text,
            store::add_message,
            store::replace_last,
            store::set_tabs,
            store::delete_chat,
            store::load_analyses,
            store::delete_analysis,
            store::load_actions,
            store::load_permissions,
            store::revoke_always_grant,
            store::set_tool_blocked,
            backend::chat_agent,
            backend::approve_tool,
            backend::stop_run,
            backend::suggest_title,
            voice_cmd::list_voices,
            voice_cmd::set_voice_choice,
            voice_cmd::speak,
            voice_cmd::stop_speaking,
            voice_cmd::synthesize_chunk,
            voice_cmd::play_chunk,
            voice_cmd::transcribe_audio,
            live_cmd::live_start,
            live_cmd::live_audio,
            live_cmd::live_audio_end,
            live_cmd::live_stop,
            voice_setup_cmd::voice_setup_status,
            voice_setup_cmd::run_voice_setup,
            api_key_cmd::api_key_status,
            api_key_cmd::save_api_key,
            api_key_cmd::remove_api_key,
            provider_cmd::list_providers,
            provider_cmd::set_provider_choice,
            provider_cmd::get_workspace_id,
            provider_cmd::set_workspace_id,
            persona_cmd::get_call_master,
            persona_cmd::set_call_master,
            persona_cmd::get_instructions,
            persona_cmd::set_instructions,
            memory_cmd::list_memories,
            memory_cmd::delete_memory
        ])
        .build(tauri::generate_context!());
    match result {
        Ok(app) => app.run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                quit(app);
            }
        }),
        Err(e) => {
            startup::report(startup::TITLE, &e.to_string());
            std::process::exit(1);
        }
    }
}

/// What must not outlive the app: the voice that is playing and the helper processes.
fn quit(app: &tauri::AppHandle) {
    use tauri::Manager;
    children::quit();
    if let Some(speaker) = app.try_state::<tts::Speaker>() {
        speaker.stop();
    }
}
