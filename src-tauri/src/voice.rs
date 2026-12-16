// Voice commands, logic part (P9 batch 2): the glue between the store, the speaker and tts.rs.
// Plain functions that take the store and the speaker, so tests need no running app.
// Tests are written before the code (red first).

use crate::store::Store;
use crate::tts::{self, Speaker, SpokenChunk, SpokenReply, VoiceInfo};
use std::path::Path;
use std::sync::Mutex;
use std::time::Duration;

type R<T> = Result<T, String>;

/// The saved voice choice. The store is locked only for this read, so it is free again before any audio work starts.
fn saved(store: &Mutex<Store>) -> R<Option<String>> {
    let guard = store.lock().map_err(|e| e.to_string())?;
    let choice = guard.saved_voice();
    choice
}

/// Every listed voice for the picker: installed or not, and which one is selected (the saved choice, else the default).
pub fn voices(store: &Mutex<Store>, voice_dir: &Path) -> R<Vec<VoiceInfo>> {
    let choice = saved(store)?;
    Ok(tts::voice_list(voice_dir, choice.as_deref()))
}

/// Saves the chosen voice. An id that is not listed is an error and nothing changes.
pub fn choose(store: &Mutex<Store>, id: &str) -> R<()> {
    let guard = store.lock().map_err(|e| e.to_string())?;
    guard.set_voice(id)
}

/// Says a reply aloud with the saved voice (or the default). The store is not held while Piper makes the audio.
pub fn speak_text(
    store: &Mutex<Store>,
    speaker: &Speaker,
    voice_dir: &Path,
    markdown: &str,
    player: &Path,
    timeout: Duration,
) -> R<SpokenReply> {
    let choice = saved(store)?;
    tts::speak_reply(speaker, voice_dir, choice.as_deref(), markdown, player, timeout)
}

/// Makes one chunk of a reply that is spoken while it arrives. The store is not held while Piper makes the audio.
pub fn make_chunk(
    store: &Mutex<Store>,
    speaker: &Speaker,
    turn: u64,
    voice_dir: &Path,
    id: u32,
    markdown: &str,
    timeout: Duration,
) -> R<SpokenChunk> {
    let choice = saved(store)?;
    tts::make_chunk(speaker, turn, voice_dir, choice.as_deref(), id, markdown, timeout)
}

/// Cuts off the current speech. True when something was still playing.
pub fn stop(speaker: &Speaker) -> bool {
    speaker.stop()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;
    use std::path::PathBuf;

    const TIMEOUT: Duration = Duration::from_secs(10);
    const JENNY: &str = "en_GB-jenny_dioco-medium";

    fn temp_dir(tag: &str) -> PathBuf {
        let n = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos();
        let d = std::env::temp_dir().join(format!("escanor-voice-{tag}-{}-{n}", std::process::id()));
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    fn script(path: &Path, body: &str) {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, format!("#!/bin/sh\n{body}\n")).unwrap();
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o755)).unwrap();
    }

    /// A voice folder whose "Python" is a shell script that acts like `python3 -m piper -m MODEL -f OUT`:
    /// it creates OUT.started, waits `pause` seconds, saves the text from stdin to OUT.txt and its arguments
    /// to OUT.args, and writes a small file to OUT.
    fn fake_voice_dir(tag: &str, installed: &[&str], pause: &str) -> PathBuf {
        let dir = temp_dir(tag);
        script(
            &dir.join("venv").join("bin").join("python3"),
            &format!(
                "out=\"\"; args=\"\"\nwhile [ $# -gt 0 ]; do if [ \"$1\" = \"-f\" ]; then out=\"$2\"; fi; args=\"$args $1\"; shift; done\n\
                 : > \"$out.started\"\nsleep {pause}\ncat > \"$out.txt\"\necho \"$args\" > \"$out.args\"\nprintf 'RIFFfake' > \"$out\""
            ),
        );
        std::fs::create_dir_all(dir.join("models")).unwrap();
        for v in installed {
            std::fs::write(dir.join("models").join(format!("{v}.onnx")), b"x").unwrap();
        }
        dir
    }

    /// A "player" that waits like afplay playing audio.
    fn fake_player(dir: &Path) -> PathBuf {
        let p = dir.join("player.sh");
        script(&p, "exec sleep 30");
        p
    }

    fn store() -> Mutex<Store> {
        Mutex::new(Store::open_in_memory().unwrap())
    }

    fn wait_for_file(p: &Path) -> bool {
        for _ in 0..200 {
            if p.is_file() {
                return true;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
        false
    }

    #[test]
    fn the_voice_list_marks_the_default_as_selected_when_nothing_was_chosen() {
        let dir = temp_dir("list");
        std::fs::create_dir_all(dir.join("models")).unwrap();
        std::fs::write(dir.join("models").join(format!("{}.onnx", tts::DEFAULT_VOICE_ID)), b"x").unwrap();
        let list = voices(&store(), &dir).unwrap();
        assert_eq!(list.len(), 2);
        assert_eq!((list[0].id, list[0].installed, list[0].selected), (tts::DEFAULT_VOICE_ID, true, true));
        assert_eq!((list[1].id, list[1].installed, list[1].selected), (JENNY, false, false));
    }

    #[test]
    fn choosing_a_voice_is_saved_and_shown_as_selected() {
        let st = store();
        let dir = temp_dir("choose");
        choose(&st, JENNY).unwrap();
        assert_eq!(st.lock().unwrap().saved_voice().unwrap(), Some(JENNY.to_string()));
        let list = voices(&st, &dir).unwrap();
        assert!(!list[0].selected);
        assert!(list[1].selected);
    }

    #[test]
    fn choosing_an_unknown_voice_is_an_error_and_changes_nothing() {
        let st = store();
        let e = choose(&st, "en_GB-nobody-medium").unwrap_err();
        assert!(e.contains("unknown voice"), "{e}");
        assert_eq!(st.lock().unwrap().saved_voice().unwrap(), None);
    }

    #[test]
    fn speaking_uses_the_default_voice_when_none_was_chosen() {
        let dir = fake_voice_dir("default", &[tts::DEFAULT_VOICE_ID], "0");
        let player = fake_player(&dir);
        let speaker = Speaker::new();
        let r = speak_text(&store(), &speaker, &dir, "Greetings, master.", &player, TIMEOUT).unwrap();
        assert!(r.spoken);
        assert_eq!(r.voice_id, tts::DEFAULT_VOICE_ID);
        assert!(speaker.is_playing());
        speaker.stop();
    }

    #[test]
    fn speaking_uses_the_chosen_voice_and_returns_its_credit() {
        let dir = fake_voice_dir("chosen", &[tts::DEFAULT_VOICE_ID, JENNY], "0");
        let player = fake_player(&dir);
        let st = store();
        choose(&st, JENNY).unwrap();
        let speaker = Speaker::new();
        let r = speak_text(&st, &speaker, &dir, "Greetings, master.", &player, TIMEOUT).unwrap();
        assert_eq!(r.voice_id, JENNY);
        assert!(r.credit.contains("Jenny (Dioco)"), "{}", r.credit);
        let args = std::fs::read_to_string(dir.join("out").join("speech.wav.args")).unwrap();
        assert!(args.contains(&format!("{JENNY}.onnx")), "{args}");
        speaker.stop();
    }

    #[test]
    fn the_store_is_not_locked_while_the_voice_is_being_made() {
        let dir = fake_voice_dir("lock", &[tts::DEFAULT_VOICE_ID], "1");
        let player = fake_player(&dir);
        let st = store();
        let speaker = Speaker::new();
        std::thread::scope(|s| {
            let handle = s.spawn(|| speak_text(&st, &speaker, &dir, "Greetings, master.", &player, TIMEOUT));
            assert!(wait_for_file(&dir.join("out").join("speech.wav.started")), "Piper never started");
            assert!(st.try_lock().is_ok(), "the store must stay free while Piper is making the audio");
            assert!(handle.join().unwrap().unwrap().spoken);
        });
        speaker.stop();
    }

    #[test]
    fn stop_reports_whether_something_was_playing() {
        let speaker = Speaker::new();
        assert!(!stop(&speaker));
        speaker.play(Path::new("/bin/sleep"), &["30".to_string()]).unwrap();
        assert!(stop(&speaker));
        assert!(!speaker.is_playing());
        assert!(!stop(&speaker));
    }
}
