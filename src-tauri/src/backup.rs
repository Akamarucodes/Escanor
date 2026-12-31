// Chat backup for the desktop app (P231): the same file as the browser version's (web/backup.js), so a backup moves between the two.
// The file is { app: "escanor-web-chats", version: 1, chats: [{ id, title, msgs: [{ r, t, steps, ev, imgs? }] }] }. It holds no key and no setting.
// Download writes a new file into the Downloads folder and never replaces one; Restore only adds chats.

use crate::store::{Store, StoredChat, StoredImage, StoredMessage, MAX_MESSAGE_PICTURES, MAX_PICTURE_CHARS};
use serde::Serialize;
use serde_json::{Map, Value};
use std::borrow::Cow;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::Manager;

/// The largest backup this app writes or reads. (The browser version reads up to 32 MB.)
pub const MAX_RESTORE_BYTES: usize = 256 * 1024 * 1024;
pub const WEB_MAX_BYTES: usize = 32 * 1024 * 1024;

const APP: &str = "escanor-web-chats";
const VERSION: u64 = 1;
// web/backup.js's limits. Its lengths are JavaScript's, so they are counted in UTF-16 units here too.
const MAX_CHATS: usize = 10_000;
const MAX_MESSAGES: usize = 20_000;
const MAX_STEPS: usize = 100;
const MAX_STEP_UNITS: usize = 1000;
const MAX_TITLE_UNITS: usize = 300;
const MAX_NAME_UNITS: usize = 300;
/// The largest whole number JavaScript holds exactly; a chat's time is from 1 to this.
const MAX_TIME: i64 = 9_007_199_254_740_991;
const PICTURE_TYPES: [&str; 4] = ["jpeg", "png", "webp", "gif"];

/// A backup ready to be written.
pub struct Made {
    pub text: String,
    pub chats: usize,
    pub messages: usize,
}

#[derive(Serialize)]
struct Envelope<'a> {
    app: &'a str,
    version: u64,
    chats: &'a [StoredChat],
}

fn units(text: &str) -> usize {
    text.encode_utf16().count()
}

/// The start of `text`, at most `max` UTF-16 units long, without splitting a character.
fn cut(text: &str, max: usize) -> String {
    let mut used = 0;
    text.chars().take_while(|c| {
        used += c.len_utf16();
        used <= max
    })
    .collect()
}

/// web/backup.js's rule for a picture: the data itself, of a picture type, base64 only, not too big.
fn is_picture(url: &str) -> bool {
    let Some(rest) = url.strip_prefix("data:image/") else { return false };
    let Some((kind, data)) = rest.split_once(";base64,") else { return false };
    let body = data.strip_suffix("==").or_else(|| data.strip_suffix('=')).unwrap_or(data);
    url.len() <= MAX_PICTURE_CHARS && PICTURE_TYPES.contains(&kind) && body.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'+' || b == b'/')
}

fn shares_piece(text: &str, key: &str) -> bool {
    let chars: Vec<char> = key.chars().collect();
    chars.windows(8).any(|piece| text.contains(&piece.iter().collect::<String>()))
}

/// Refuses when a chat holds a saved key anywhere, a card included. The chat is named unless its title shares a piece of a key.
fn refuse_keys(chats: &[StoredChat], keys: &[String]) -> Result<(), String> {
    for chat in chats {
        let whole = serde_json::to_string(chat).map_err(|e| e.to_string())?;
        let held = keys.iter().filter(|k| !k.is_empty()).any(|k| {
            let escaped = serde_json::to_string(k).unwrap_or_default();
            whole.contains(k.as_str()) || whole.contains(escaped.trim_matches('"'))
        });
        if held {
            let name = if keys.iter().any(|k| shares_piece(&chat.title, k)) { "A chat".to_string() } else { format!("The chat \"{}\"", chat.title) };
            return Err(format!("{name} contains the API key you saved. Delete that chat, then download again."));
        }
    }
    Ok(())
}

/// The file text for these chats. `keys` are the saved API keys: a chat that holds one is refused, so that no key leaves in a file.
pub fn make_backup(mut chats: Vec<StoredChat>, keys: &[String]) -> Result<Made, String> {
    refuse_keys(&chats, keys)?; // before any cut, so a cut cannot hide half a key
    for chat in &mut chats {
        chat.title = cut(&chat.title, MAX_TITLE_UNITS);
        chat.at = chat.at.filter(|at| (1..=MAX_TIME).contains(at));
        chat.msgs.retain(|m| m.r == "u" || m.r == "b");
        for m in &mut chat.msgs {
            m.steps.truncate(MAX_STEPS);
            for step in &mut m.steps {
                *step = cut(step, MAX_STEP_UNITS);
            }
            let yours = m.r == "u";
            m.imgs.retain(|p| yours && is_picture(&p.data_url));
            m.imgs.truncate(MAX_MESSAGE_PICTURES);
            for p in &mut m.imgs {
                p.name = cut(&p.name, MAX_NAME_UNITS);
            }
        }
    }
    let messages = chats.iter().map(|c| c.msgs.len()).sum();
    let text = serde_json::to_string(&Envelope { app: APP, version: VERSION, chats: &chats }).map_err(|e| e.to_string())?;
    // Read it back before it is written, so that a file that could not be restored is never handed out.
    parse_backup(&text)?;
    Ok(Made { text, chats: chats.len(), messages })
}

fn known_fields(object: &Map<String, Value>, allowed: &[&str], at: &str) -> Result<(), String> {
    match object.keys().find(|name| !allowed.contains(&name.as_str())) {
        Some(name) => Err(format!("The file has a field Escanor does not know: \"{}\"{at}.", cut(name, 40))),
        None => Ok(()),
    }
}

fn read_picture(p: &Value) -> Option<StoredImage> {
    let p = p.as_object()?;
    let name = p.get("name")?.as_str()?;
    let url = p.get("dataUrl")?.as_str()?;
    (p.len() == 2 && units(name) <= MAX_NAME_UNITS && is_picture(url)).then(|| StoredImage { name: name.to_string(), data_url: url.to_string() })
}

fn read_message(value: &Value, number: usize, chat: usize) -> Result<StoredMessage, String> {
    let name = format!("Message {number} of chat {chat}");
    let damaged = |why: &str| format!("{name} is damaged: {why}.");
    let m = value.as_object().ok_or_else(|| damaged("it is not an object"))?;
    known_fields(m, &["r", "t", "steps", "ev", "imgs"], &format!(" in message {number} of chat {chat}"))?;
    let r = m.get("r").and_then(Value::as_str).filter(|r| *r == "u" || *r == "b").ok_or_else(|| damaged("its role is not u or b"))?;
    let t = m.get("t").and_then(Value::as_str).ok_or_else(|| damaged("it has no text"))?;
    let steps: Vec<String> = m
        .get("steps")
        .and_then(Value::as_array)
        .and_then(|list| list.iter().map(|s| s.as_str().map(str::to_string)).collect())
        .ok_or_else(|| damaged("its steps are not a list of text"))?;
    if steps.len() > MAX_STEPS {
        return Err(format!("{name} has too many steps (more than {MAX_STEPS})."));
    }
    if steps.iter().any(|s| units(s) > MAX_STEP_UNITS) {
        return Err(format!("{name} has a step that is too long (more than {MAX_STEP_UNITS} characters)."));
    }
    let ev = match m.get("ev") {
        None | Some(Value::Null) => None,
        Some(card @ Value::Object(_)) => Some(card.clone()),
        Some(_) => return Err(damaged("its ev field is not a card")),
    };
    let imgs = match m.get("imgs") {
        None => Vec::new(),
        Some(list) => list
            .as_array()
            .filter(|list| r == "u" && list.len() <= MAX_MESSAGE_PICTURES)
            .and_then(|list| list.iter().map(read_picture).collect())
            .ok_or_else(|| damaged("it has a picture Escanor does not save"))?,
    };
    Ok(StoredMessage { r: r.to_string(), t: t.to_string(), steps, ev, imgs })
}

fn read_chat(value: &Value, number: usize) -> Result<StoredChat, String> {
    let damaged = |why: &str| format!("Chat {number} is damaged: {why}.");
    let c = value.as_object().ok_or_else(|| damaged("it is not an object"))?;
    known_fields(c, &["id", "title", "msgs", "at"], &format!(" in chat {number}"))?;
    if c.get("id").is_some_and(|id| !(id.is_i64() || id.is_u64())) {
        return Err(damaged("its number is not a whole number"));
    }
    let title = c.get("title").and_then(Value::as_str).ok_or_else(|| damaged("it has no title"))?;
    if units(title) > MAX_TITLE_UNITS {
        return Err(format!("Chat {number} has a title that is too long (more than {MAX_TITLE_UNITS} characters)."));
    }
    let msgs = c.get("msgs").and_then(Value::as_array).ok_or_else(|| damaged("it has no list of messages"))?;
    if msgs.len() > MAX_MESSAGES {
        return Err(format!("Chat {number} has too many messages (more than {MAX_MESSAGES})."));
    }
    let msgs = msgs.iter().enumerate().map(|(i, m)| read_message(m, i + 1, number)).collect::<Result<_, _>>()?;
    let at = match c.get("at") {
        None => None,
        Some(at) => Some(at.as_i64().filter(|at| (1..=MAX_TIME).contains(at)).ok_or_else(|| damaged("its time is not a time"))?),
    };
    Ok(StoredChat { id: 0, title: title.to_string(), msgs, at })
}

fn too_large() -> String {
    format!("The file is larger than {} MB.", MAX_RESTORE_BYTES / (1024 * 1024))
}

/// A browser can hold half of a two-part character and writes it in the file as \ud83d, which serde refuses, taking the whole file with it. Each such
/// half becomes \ufffd (the replacement mark); a whole pair and everything else stay as they are.
fn mend_halves(text: &str) -> Cow<'_, str> {
    let bytes = text.as_bytes();
    let code = |at: usize| -> Option<u32> {
        let six = bytes.get(at..at + 6)?;
        let hex = six.strip_prefix(b"\\u")?;
        hex.iter().try_fold(0, |n, b| Some(n * 16 + char::from(*b).to_digit(16)?))
    };
    let mut halves = Vec::new();
    let mut at = 0;
    while at + 1 < bytes.len() {
        if bytes[at] != b'\\' {
            at += 1;
            continue;
        }
        match code(at) {
            Some(0xD800..=0xDBFF) if matches!(code(at + 6), Some(0xDC00..=0xDFFF)) => at += 12,
            Some(0xD800..=0xDFFF) => {
                halves.push(at);
                at += 6;
            }
            _ => at += 2, // any other escape, \\ included
        }
    }
    if halves.is_empty() {
        return Cow::Borrowed(text);
    }
    let mut mended = text.to_string();
    for at in halves {
        mended.replace_range(at..at + 6, "\\ufffd");
    }
    Cow::Owned(mended)
}

/// The chats of a backup file, in its order. Their ids are not used: a restore gives new ones.
pub fn parse_backup(text: &str) -> Result<Vec<StoredChat>, String> {
    if text.len() > MAX_RESTORE_BYTES {
        return Err(too_large());
    }
    let data: Value = serde_json::from_str(&mend_halves(text)).map_err(|_| "The file is not JSON text.".to_string())?;
    let not_ours = || "The file is not an Escanor chat backup.".to_string();
    let top = data.as_object().filter(|o| o.get("app").and_then(Value::as_str) == Some(APP)).ok_or_else(not_ours)?;
    match top.get("version").and_then(Value::as_u64) {
        Some(VERSION) => {}
        Some(newer) if newer > VERSION => return Err(format!("The file was made by a newer version of Escanor (backup version {newer}; this app reads version {VERSION}).")),
        _ => return Err("The file has an unknown version.".to_string()),
    }
    known_fields(top, &["app", "version", "chats"], "")?;
    let chats = top.get("chats").and_then(Value::as_array).ok_or_else(|| "The file has no list of chats.".to_string())?;
    if chats.len() > MAX_CHATS {
        return Err(format!("The file has too many chats (more than {MAX_CHATS})."));
    }
    chats.iter().enumerate().map(|(i, c)| read_chat(c, i + 1)).collect()
}

fn is_date(date: &str) -> bool {
    date.len() == 10 && date.bytes().enumerate().all(|(i, b)| if i == 4 || i == 7 { b == b'-' } else { b.is_ascii_digit() })
}

/// Writes `text` into a new backup file in `dir` named after `date` (YYYY-MM-DD). An existing file is never replaced.
/// The file holds whole chats, so only its owner may read it.
pub fn write_new(dir: &Path, date: &str, text: &str) -> Result<PathBuf, String> {
    write_dated(dir, "escanor-chats", "json", "backups", date, text)
}

/// The same for one chat saved as text (Settings > This chat).
pub fn write_chat_text(dir: &Path, date: &str, text: &str) -> Result<PathBuf, String> {
    write_dated(dir, "escanor-chat", "md", "saved chats", date, text)
}

fn write_dated(dir: &Path, stem: &str, ext: &str, what: &str, date: &str, text: &str) -> Result<PathBuf, String> {
    if !is_date(date) {
        return Err("The date for the file name is not one.".to_string());
    }
    for number in 1..=100 {
        let name = if number == 1 { format!("{stem}-{date}.{ext}") } else { format!("{stem}-{date}-{number}.{ext}") };
        let path = dir.join(name);
        let mut options = std::fs::OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
        let mut file = match options.open(&path) {
            Ok(file) => file,
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(format!("The file could not be made: {e}")),
        };
        if let Err(e) = file.write_all(text.as_bytes()).and_then(|()| file.sync_all()) {
            let _ = std::fs::remove_file(&path); // half a file is worse than none
            return Err(format!("The file could not be written: {e}"));
        }
        return Ok(path);
    }
    Err(format!("There are already 100 {what} with this date in the folder. Move or delete some, then try again."))
}

#[derive(Serialize)]
pub struct Saved {
    pub path: String,
    pub chats: usize,
    pub messages: usize,
    #[serde(rename = "tooLargeForWeb")]
    pub too_large_for_web: bool,
}

#[derive(Serialize)]
pub struct Added {
    pub chats: usize,
    pub messages: usize,
}

/// The saved API keys, to keep them out of every file.
fn saved_keys() -> Vec<String> {
    crate::provider::PROVIDERS.iter().filter_map(|p| crate::keystore::load_secret(crate::chat::KEYCHAIN_SERVICE, p.account).ok()).collect()
}

fn refuse_key_in_text(text: &str, keys: &[String]) -> Result<(), String> {
    if keys.iter().any(|k| !k.is_empty() && text.contains(k.as_str())) {
        return Err("This chat contains the API key you saved, so it was not put into a file.".to_string());
    }
    Ok(())
}

fn downloads(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path().download_dir().map_err(|e| format!("The Downloads folder was not found: {e}"))
}

#[derive(Serialize)]
pub struct SavedText {
    pub path: String,
}

/// Settings > This chat > Save as a text file. The window makes the Markdown (src/chat-text.js).
#[tauri::command]
pub async fn save_chat_text(app: tauri::AppHandle, date: String, text: String) -> Result<SavedText, String> {
    refuse_key_in_text(&text, &saved_keys())?;
    let path = write_chat_text(&downloads(&app)?, &date, &text)?;
    Ok(SavedText { path: path.display().to_string() })
}

/// Settings > Chat backup > Download chats.
#[tauri::command]
pub async fn backup_chats(app: tauri::AppHandle, store: tauri::State<'_, Mutex<Store>>, date: String) -> Result<Saved, String> {
    let chats = store.lock().map_err(|e| e.to_string())?.load_state()?.chats;
    let made = make_backup(chats, &saved_keys())?;
    let path = write_new(&downloads(&app)?, &date, &made.text)?;
    Ok(Saved { path: path.display().to_string(), chats: made.chats, messages: made.messages, too_large_for_web: made.text.len() > WEB_MAX_BYTES })
}

/// Settings > Chat backup > Restore chats. Adds the chats; nothing saved is changed or removed.
#[tauri::command]
pub async fn restore_chats(store: tauri::State<'_, Mutex<Store>>, text: String) -> Result<Added, String> {
    let chats = parse_backup(&text)?;
    store.lock().map_err(|e| e.to_string())?.add_chats(&chats)?;
    Ok(Added { chats: chats.len(), messages: chats.iter().map(|c| c.msgs.len()).sum() })
}

#[cfg(test)]
mod tests {
    use super::*;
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

    // A browser can hold half of a character (a title cut by an older version) and writes it as \ud83d. It must not make the whole file unreadable.
    #[test]
    fn half_a_character_in_a_browser_file_is_read_as_the_replacement_mark() {
        let text = file_with(r#"{"r":"u","t":"a\ud83d b\udc00 c\ud83d\ude00 \\ud800","steps":[]}"#);
        assert_eq!(parse_backup(&text).unwrap()[0].msgs[0].t, "a\u{fffd} b\u{fffd} c\u{1f600} \\ud800");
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

    // p251: one chat as a Markdown file, written the same way as a backup.
    #[test]
    fn a_chat_text_file_never_replaces_a_file_and_only_its_owner_reads_it() {
        let dir = fresh_dir("text");
        let first = write_chat_text(&dir, "2026-12-31", "# one\n").unwrap();
        let second = write_chat_text(&dir, "2026-12-31", "# two\n").unwrap();
        assert_eq!(first.file_name().unwrap(), "escanor-chat-2026-12-31.md");
        assert_eq!(second.file_name().unwrap(), "escanor-chat-2026-12-31-2.md");
        assert_eq!((std::fs::read_to_string(&first).unwrap(), std::fs::read_to_string(&second).unwrap()), ("# one\n".to_string(), "# two\n".to_string()));
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(std::fs::metadata(&first).unwrap().permissions().mode() & 0o777, 0o600);
        }
        assert!(write_chat_text(&dir, "../../evil", "x").is_err());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_chat_text_that_holds_a_saved_key_is_refused_without_repeating_it() {
        let keys = vec![String::new(), KEY.to_string()];
        let said = refuse_key_in_text(&format!("my key is {KEY}"), &keys).err().unwrap_or_default();
        assert_eq!(said, "This chat contains the API key you saved, so it was not put into a file.");
        assert_eq!(refuse_key_in_text("nothing secret", &keys), Ok(()));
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
