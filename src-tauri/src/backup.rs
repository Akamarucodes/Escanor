// Chat backup for the desktop app (P231): the same file as the browser version's (web/backup.js), so a backup moves between the two.
// The file is { app: "escanor-web-chats", version: 1, chats: [{ id, title, msgs: [{ r, t, steps, ev, imgs? }] }] }. It holds no key and no setting.
// Download writes a new file into the Downloads folder and never replaces one; Restore only adds chats.

use crate::store::{Store, StoredChat};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

/// The largest backup this app writes or reads. (The browser version reads up to 32 MB.)
pub const MAX_RESTORE_BYTES: usize = 256 * 1024 * 1024;
pub const WEB_MAX_BYTES: usize = 32 * 1024 * 1024;

/// A backup ready to be written.
pub struct Made {
    pub text: String,
    pub chats: usize,
    pub messages: usize,
}

/// The file text for these chats. `keys` are the saved API keys: a chat that holds one is refused, so that no key leaves in a file.
pub fn make_backup(_chats: Vec<StoredChat>, _keys: &[String]) -> Result<Made, String> {
    Err("not built yet".to_string())
}

/// The chats of a backup file, in its order. Their ids are not used: a restore gives new ones.
pub fn parse_backup(_text: &str) -> Result<Vec<StoredChat>, String> {
    Err("not built yet".to_string())
}

/// Writes `text` into a new file in `dir` named after `date` (YYYY-MM-DD). An existing file is never replaced.
pub fn write_new(_dir: &Path, _date: &str, _text: &str) -> Result<PathBuf, String> {
    Err("not built yet".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::{StoredImage, StoredMessage};
    use serde_json::json;

    // Both strings are also read by scripts/check-backup-ctl.mjs, which holds them to what web/backup.js writes and accepts.
    const DESKTOP_FILE: &str = r#"{"app":"escanor-web-chats","version":1,"chats":[{"id":2,"title":"Second","msgs":[{"r":"u","t":"look","steps":[],"ev":null,"imgs":[{"name":"a.png","dataUrl":"data:image/png;base64,AAAA"}]},{"r":"b","t":"seen","steps":["run_tests"],"ev":{"cut":"stopped","tests":[{"passed":true}]}}],"at":1767000000000},{"id":1,"title":"First","msgs":[]}]}"#;
    const WEB_FILE: &str = r#"{"app":"escanor-web-chats","version":1,"chats":[{"id":7,"title":"From the browser","msgs":[{"r":"u","t":"नमस्ते","steps":[],"ev":null},{"r":"b","t":"hello","steps":[],"ev":{"cut":"failed"}}]}]}"#;
    const KEY: &str = "AIzaSyFAKE_backup_test_key_0123456789";

    fn msg(r: &str, t: &str) -> StoredMessage {
        StoredMessage { r: r.into(), t: t.into(), steps: vec![], ev: None, imgs: vec![] }
    }

    fn picture(url: &str) -> StoredImage {
        StoredImage { name: "a.png".into(), data_url: url.into() }
    }

    fn sample() -> Store {
        let s = Store::open_in_memory().unwrap();
        s.create_chat("First").unwrap();
        let second = s.create_chat("Second").unwrap();
        s.add_message(second, &StoredMessage { imgs: vec![picture("data:image/png;base64,AAAA")], ..msg("u", "look") }).unwrap();
        s.add_message(second, &StoredMessage { steps: vec!["run_tests".into()], ev: Some(json!({"cut": "stopped", "tests": [{"passed": true}]})), ..msg("b", "seen") }).unwrap();
        s.set_used_ms(1, None).unwrap();
        s.set_used_ms(second, Some(1_767_000_000_000)).unwrap();
        s
    }

    fn times(s: &Store) -> Vec<Option<i64>> {
        s.load_state().unwrap().chats.iter().map(|c| c.at).collect()
    }

    fn one_chat(title: &str, msgs: Vec<StoredMessage>) -> Vec<StoredChat> {
        vec![StoredChat { id: 1, title: title.into(), msgs, at: None }]
    }

    fn refusal(text: &str) -> String {
        parse_backup(text).err().unwrap_or_else(|| "accepted".to_string())
    }

    fn file_with(msg_json: &str) -> String {
        format!(r#"{{"app":"escanor-web-chats","version":1,"chats":[{{"title":"T","msgs":[{msg_json}]}}]}}"#)
    }

    fn fresh_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("escanor-backup-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn the_desktop_file_is_the_browser_format() {
        let made = make_backup(sample().load_state().unwrap().chats, &[]).unwrap();
        assert_eq!((made.text.as_str(), made.chats, made.messages), (DESKTOP_FILE, 2, 2));
    }

    #[test]
    fn a_restore_brings_back_every_message_as_new_chats_in_the_same_order_and_changes_nothing_else() {
        let from = sample().load_state().unwrap().chats;
        let into = Store::open_in_memory().unwrap();
        let mine = into.create_chat("mine").unwrap();
        into.add_message(mine, &msg("u", "keep me")).unwrap();
        into.set_tabs(&[mine], Some(mine)).unwrap();
        into.add_chats(&parse_backup(&make_backup(from.clone(), &[]).unwrap().text).unwrap()).unwrap();
        let st = into.load_state().unwrap();
        assert_eq!(st.chats.iter().map(|c| c.title.as_str()).collect::<Vec<_>>(), vec!["Second", "First", "mine"]);
        assert_eq!(st.chats[0].msgs, from[0].msgs);
        assert_eq!((st.chats[0].at, st.chats[1].at), (Some(1_767_000_000_000), None));
        assert_eq!(st.chats[2].msgs, vec![msg("u", "keep me")]);
        assert_eq!((st.open, st.active), (vec![mine], Some(mine)));
    }

    #[test]
    fn a_restore_that_fails_part_way_adds_nothing() {
        let s = Store::open_in_memory().unwrap();
        s.fail_messages_holding("boom");
        let chats = vec![
            StoredChat { id: 0, title: "a".into(), msgs: vec![msg("u", "boom")], at: None },
            StoredChat { id: 0, title: "b".into(), msgs: vec![msg("u", "fine")], at: None },
        ];
        assert!(s.add_chats(&chats).is_err());
        assert!(s.load_state().unwrap().chats.is_empty());
    }

    #[test]
    fn a_file_from_the_browser_version_is_read() {
        let chats = parse_backup(WEB_FILE).unwrap();
        assert_eq!(chats.len(), 1);
        assert_eq!(chats[0].title, "From the browser");
        assert_eq!(chats[0].msgs[0], msg("u", "नमस्ते"));
        assert_eq!(chats[0].msgs[1].ev, Some(json!({"cut": "failed"})));
    }

    #[test]
    fn a_chat_that_holds_a_saved_key_is_not_written_to_a_file() {
        let keys = vec![KEY.to_string()];
        let in_text = one_chat("Plain", vec![msg("u", &format!("my key is {KEY}"))]);
        assert_eq!(make_backup(in_text, &keys).err().unwrap(), "The chat \"Plain\" contains the API key you saved. Delete that chat, then download again.");
        let in_card = one_chat("Plain", vec![StoredMessage { ev: Some(json!({"tests": [{"output": KEY}]})), ..msg("b", "x") }]);
        assert!(make_backup(in_card, &keys).is_err());
        let in_step = one_chat("Plain", vec![StoredMessage { steps: vec![format!("{}{KEY}", "x".repeat(2000))], ..msg("b", "x") }]);
        assert!(make_backup(in_step, &keys).is_err(), "a key past the cut of a long step still counts");
        let in_title = one_chat(&format!("key {}", &KEY[..12]), vec![msg("u", KEY)]);
        let said = make_backup(in_title, &keys).err().unwrap();
        assert!(said.starts_with("A chat contains") && !said.contains(&KEY[..8]), "{said}");
    }

    #[test]
    fn what_is_written_fits_the_browser_versions_limits() {
        let long = StoredMessage { steps: vec!["😀".repeat(600); 120], ..msg("b", "x") };
        let bad_picture = StoredMessage { imgs: vec![picture("data:image/png;base64,not base64!"), StoredImage { name: "n".repeat(400), ..picture("data:image/gif;base64,AA==") }], ..msg("u", "p") };
        let text = make_backup(one_chat(&"é".repeat(400), vec![long, bad_picture]), &[]).unwrap().text;
        let back = parse_backup(&text).unwrap();
        assert_eq!(back[0].title.chars().count(), 300);
        assert_eq!(back[0].msgs[0].steps.len(), 100);
        assert_eq!(back[0].msgs[0].steps[0].encode_utf16().count(), 1000);
        assert_eq!(back[0].msgs[1].imgs.len(), 1);
        assert_eq!(back[0].msgs[1].imgs[0].name.len(), 300);
    }

    #[test]
    fn a_file_that_is_not_a_backup_is_refused_in_words() {
        assert_eq!(refusal("{"), "The file is not JSON text.");
        assert_eq!(refusal("[]"), "The file is not an Escanor chat backup.");
        assert!(refusal(r#"{"app":"escanor-web-chats","version":2,"chats":[]}"#).starts_with("The file was made by a newer version"));
        assert!(refusal(r#"{"app":"escanor-web-chats","version":"1","chats":[]}"#).contains("unknown version"));
        assert!(refusal(r#"{"app":"escanor-web-chats","version":1,"chats":[],"keys":1}"#).contains("does not know: \"keys\""));
        assert!(refusal(r#"{"app":"escanor-web-chats","version":1,"chats":{}}"#).contains("no list of chats"));
        assert!(refusal(r#"{"app":"escanor-web-chats","version":1,"chats":[{"msgs":[]}]}"#).contains("Chat 1 is damaged"));
    }

    #[test]
    fn a_damaged_message_is_refused_whole() {
        for bad in [
            r#"{"r":"x","t":"a","steps":[]}"#,
            r#"{"r":"u","steps":[]}"#,
            r#"{"r":"u","t":"a","steps":[1]}"#,
            r#"{"r":"u","t":"a","steps":[],"ev":"x"}"#,
            r#"{"r":"u","t":"a","steps":[],"extra":1}"#,
            r#"{"r":"b","t":"a","steps":[],"imgs":[]}"#,
            r#"{"r":"u","t":"a","steps":[],"imgs":[{"name":"n","dataUrl":"https://example.com/a.png"}]}"#,
            r#"{"r":"u","t":"a","steps":[],"imgs":[{"name":"n","dataUrl":"data:image/png;base64,AA","x":1}]}"#,
        ] {
            assert_ne!(refusal(&file_with(bad)), "accepted", "{bad}");
        }
        assert_eq!(parse_backup(&file_with(r#"{"r":"u","t":"a","steps":[]}"#)).unwrap()[0].msgs, vec![msg("u", "a")]);
    }

    // P234: the database stamps a chat with the time whenever a message is inserted, so a restore has to put the file's time back afterwards.
    #[test]
    fn a_restore_keeps_each_chats_time_and_gives_none_where_the_file_has_none() {
        let into = Store::open_in_memory().unwrap();
        let mine = into.create_chat("mine").unwrap();
        into.set_used_ms(mine, Some(5)).unwrap();
        let file = r#"{"app":"escanor-web-chats","version":1,"chats":[{"title":"dated","msgs":[{"r":"u","t":"a","steps":[]}],"at":1700000000000},{"title":"undated","msgs":[{"r":"u","t":"b","steps":[]}]},{"title":"empty","msgs":[]}]}"#;
        into.add_chats(&parse_backup(file).unwrap()).unwrap();
        assert_eq!(times(&into), vec![Some(1_700_000_000_000), None, None, Some(5)]);
    }

    #[test]
    fn a_time_that_is_not_one_is_refused() {
        let with = |at: &str| format!(r#"{{"app":"escanor-web-chats","version":1,"chats":[{{"title":"T","msgs":[],"at":{at}}}]}}"#);
        for bad in ["0", "-1", "1.5", "\"x\"", "null", "9007199254740992"] {
            assert_eq!(refusal(&with(bad)), "Chat 1 is damaged: its time is not a time.", "{bad}");
        }
        assert_eq!(parse_backup(&with("9007199254740991")).unwrap()[0].at, Some(9_007_199_254_740_991));
    }

    #[test]
    fn a_backup_never_replaces_a_file() {
        let dir = fresh_dir("write");
        let first = write_new(&dir, "2026-12-29", "one").unwrap();
        let second = write_new(&dir, "2026-12-29", "two").unwrap();
        assert_eq!(first.file_name().unwrap(), "escanor-chats-2026-12-29.json");
        assert_eq!(second.file_name().unwrap(), "escanor-chats-2026-12-29-2.json");
        assert_eq!((std::fs::read_to_string(&first).unwrap(), std::fs::read_to_string(&second).unwrap()), ("one".to_string(), "two".to_string()));
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(std::fs::metadata(&first).unwrap().permissions().mode() & 0o777, 0o600);
        }
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn the_date_in_a_file_name_cannot_point_anywhere_else() {
        let dir = fresh_dir("date");
        for bad in ["", "../../evil", "2026-12-2/", "2026-12-29x", "2026/12/29", "２０２６-12-29"] {
            assert!(write_new(&dir, bad, "x").is_err(), "{bad:?}");
        }
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 0);
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
