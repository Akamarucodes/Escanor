//! Reading text for the model, one page at a time. Two things can be read: a text file in this chat's sandbox folder (`read_file`),
//! and the saved Evidence of an analysis, named by its number and never by a path (`read_evidence`).

use crate::sandbox::{check_chat_folder, describe_test_files, is_invisible_or_direction, resolve_in_sandbox, TestFile};
use std::io::{Read, Seek, SeekFrom};
use std::os::unix::fs::MetadataExt;
use std::path::Path;

/// The most bytes of text one call hands to the model.
pub const READ_PAGE_BYTES: usize = 16_000;

/// One page of a file: where it starts, where the next one starts (None at the end) and the text itself.
#[derive(Debug, Clone, PartialEq)]
pub struct Page {
    pub offset: u64,
    pub next_offset: Option<u64>,
    pub total_bytes: u64,
    pub text: String,
}

/// Reads one page of the file `relative` in the chat folder `root`, starting at byte `offset`.
/// The same path rules as for writing apply (`resolve_in_sandbox`): nothing outside the folder, no hidden names, no links.
/// A file with a second name on disk (a hard link) is refused too, because that name can be anywhere.
pub fn read_file_page(root: &Path, relative: &str, offset: u64) -> Result<Page, String> {
    check_chat_folder(root)?;
    let missing = || format!("there is no file {relative:?} in this chat's sandbox folder; files written in other chats are in their own folders");
    if std::fs::symlink_metadata(root).is_err() {
        return Err(missing());
    }
    let path = resolve_in_sandbox(root, relative)?;
    let (file, total) = open_checked(&path, relative, &missing)?;
    page_of(file, total, offset, relative)
}

/// What is at the path a write_file call would write to, as far as the Allow card can show it.
#[derive(Debug, Clone, PartialEq)]
pub enum Existing {
    /// A text file of at most `READ_PAGE_BYTES` bytes: all of its text.
    Text(String),
    /// Something is there but its text is not shown, and why (too large, not text, a link, a folder ...).
    NotShown(String),
}

/// What `write_file` to `relative` in the chat folder `root` would replace: None when nothing is there (a new file),
/// the whole text when it is a small text file, and the reason when it is anything else. Nothing is ever followed or opened
/// beyond what `read_file_page` allows, and this never changes anything.
pub fn existing_for_write(root: &Path, relative: &str) -> Option<Existing> {
    // A chat folder that is not made yet holds nothing.
    if matches!(std::fs::symlink_metadata(root), Err(e) if e.kind() == std::io::ErrorKind::NotFound) {
        return None;
    }
    // A path that is refused is never reported as new: the write itself is refused too, and nothing is read.
    let path = match resolve_in_sandbox(root, relative) {
        Ok(p) => p,
        Err(why) => return Some(Existing::NotShown(why)),
    };
    match std::fs::symlink_metadata(&path) {
        Ok(_) => {}
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return None,
        Err(e) => return Some(Existing::NotShown(format!("cannot look at {relative}: {e}"))),
    }
    Some(match read_file_page(root, relative, 0) {
        Ok(page) if page.next_offset.is_none() => Existing::Text(page.text),
        Ok(_) => Existing::NotShown(format!("the file is larger than {READ_PAGE_BYTES} bytes, so it is not compared")),
        Err(why) => Existing::NotShown(why),
    })
}

/// Opens a file that is really a file (not a link, not a folder, no second name) and answers it with its size.
fn open_checked(path: &Path, relative: &str, missing: &dyn Fn() -> String) -> Result<(std::fs::File, u64), String> {
    let before = std::fs::symlink_metadata(path).map_err(|e| if e.kind() == std::io::ErrorKind::NotFound { missing() } else { format!("cannot read {relative}: {e}") })?;
    if !before.is_file() {
        return Err(format!("{relative} is not a file"));
    }
    if before.nlink() != 1 {
        return Err(format!("{relative} has a second name on disk (a hard link), so it is not read"));
    }
    let file = std::fs::File::open(path).map_err(|e| format!("cannot open {relative}: {e}"))?;
    let after = file.metadata().map_err(|e| format!("cannot read {relative}: {e}"))?;
    // What was opened must be the file that was just checked, not something put in its place in between.
    if (after.dev(), after.ino()) != (before.dev(), before.ino()) {
        return Err(format!("{relative} changed while it was being opened, so it was not read"));
    }
    Ok((file, after.len()))
}

/// One page of at most `READ_PAGE_BYTES` bytes of UTF-8 text. A page starts and ends between characters.
fn page_of(mut file: std::fs::File, total: u64, offset: u64, name: &str) -> Result<Page, String> {
    if offset > 0 && offset >= total {
        return Err(format!("offset {offset} is past the end of {name} ({total} bytes)"));
    }
    let fail = |e: std::io::Error| format!("cannot read {name}: {e}");
    file.seek(SeekFrom::Start(offset)).map_err(fail)?;
    // Room for the page, up to 3 bytes of a character the offset fell into, and one byte to see where the next one starts.
    let mut bytes = Vec::new();
    file.take(READ_PAGE_BYTES as u64 + 4).read_to_end(&mut bytes).map_err(fail)?;
    let inside = |b: &u8| b & 0xC0 == 0x80;
    let skipped = if offset == 0 { 0 } else { bytes.iter().take(3).take_while(|b| inside(b)).count() };
    let rest = &bytes[skipped..];
    let mut end = rest.len().min(READ_PAGE_BYTES);
    if end < rest.len() {
        while end > 0 && inside(&rest[end]) {
            end -= 1;
        }
    }
    let chunk = &rest[..end];
    let not_text = || format!("{name} is not a UTF-8 text file, so it is not read");
    if chunk.contains(&0) {
        return Err(not_text());
    }
    let text = std::str::from_utf8(chunk).map_err(|_| not_text())?.to_string();
    let start = offset + skipped as u64;
    let next = start + end as u64;
    Ok(Page { offset: start, next_offset: (end > 0 && next < total).then_some(next), total_bytes: total, text })
}

/// How many bytes before a found word its page starts, so the word is shown with what leads up to it.
pub const FIND_LEAD_BYTES: u64 = 500;

/// One answer about a saved analysis: the page (None when the word looked for is not there) and where the word was found.
#[derive(Debug, Clone, PartialEq)]
pub struct EvidencePage {
    pub total_bytes: u64,
    pub found_at: Option<u64>,
    pub page: Option<Page>,
}

/// The size of the saved Evidence of analysis number `analysis` in `analyses_dir`.
pub fn evidence_size(analyses_dir: &Path, analysis: u64) -> Result<u64, String> {
    open_evidence(analyses_dir, analysis).map(|(_, total)| total)
}

/// The only file a number can name: `analysis-<number>.json` in the app's own analyses folder, which is what an analysis saves.
fn open_evidence(analyses_dir: &Path, analysis: u64) -> Result<(std::fs::File, u64), String> {
    let name = format!("analysis-{analysis}.json");
    open_checked(&analyses_dir.join(&name), &name, &|| format!("there is no saved analysis {analysis}"))
}

/// Reads one page of the saved Evidence of an analysis, from `offset`, or around the next `find` at or after `offset`.
pub fn evidence_page(analyses_dir: &Path, analysis: u64, offset: u64, find: Option<&str>) -> Result<EvidencePage, String> {
    let (mut file, total) = open_evidence(analyses_dir, analysis)?;
    let name = format!("analysis {analysis}");
    let Some(word) = find else {
        let page = page_of(file, total, offset, &name)?;
        return Ok(EvidencePage { total_bytes: total, found_at: None, page: Some(page) });
    };
    if offset > 0 && offset >= total {
        return Err(format!("offset {offset} is past the end of {name} ({total} bytes)"));
    }
    let found_at = position_of(&mut file, word.as_bytes(), offset).map_err(|e| format!("cannot read {name}: {e}"))?;
    let page = match found_at {
        Some(at) => Some(page_of(file, total, at.saturating_sub(FIND_LEAD_BYTES).max(offset), &name)?),
        None => None,
    };
    Ok(EvidencePage { total_bytes: total, found_at, page })
}

/// Where `word` starts first at or after byte `from`. The file is read a piece at a time, because Evidence can be very large;
/// the end of each piece is kept, so a word that lies across two pieces is still seen.
fn position_of(file: &mut std::fs::File, word: &[u8], from: u64) -> std::io::Result<Option<u64>> {
    const PIECE: u64 = 65_536;
    if word.is_empty() {
        return Ok(None);
    }
    file.seek(SeekFrom::Start(from))?;
    let mut kept: Vec<u8> = Vec::new();
    // The position in the file of the first byte of `kept`.
    let mut base = from;
    loop {
        let read = (&mut *file).take(PIECE).read_to_end(&mut kept)?;
        if let Some(i) = kept.windows(word.len()).position(|w| w == word) {
            return Ok(Some(base + i as u64));
        }
        if read == 0 {
            return Ok(None);
        }
        let drop = kept.len().saturating_sub(word.len() - 1);
        kept.drain(..drop);
        base += drop as u64;
    }
}

/// Tool definition the model sees for reading the saved Evidence of an analysis.
pub fn read_evidence_tool_definition() -> serde_json::Value {
    serde_json::json!({
        "type": "function",
        "function": {
            "name": "read_evidence",
            "description": "Read the complete saved Evidence of a finished analysis, to answer questions its summary does not cover. Give analysis_id, the number from the analysis result or from a [Saved analysis <number>] line. The Evidence is large JSON: use find with an exact word (a file name, a channel name, ipcMain) to jump to it; found_at says where it was, and calling again with offset one past found_at looks for the next one. At most 16000 bytes come back per call. The user must approve the read.",
            "parameters": {
                "type": "object",
                "properties": {
                    "analysis_id": {
                        "type": "integer",
                        "description": "The number of the saved analysis"
                    },
                    "find": {
                        "type": "string",
                        "description": "Exact text to look for, at most 200 characters; the page then starts just before it"
                    },
                    "offset": {
                        "type": "integer",
                        "description": "The byte to start at; leave it out to start at the beginning"
                    }
                },
                "required": ["analysis_id"]
            }
        }
    })
}

/// Tool definition the model sees for reading a file of this chat's folder.
pub fn read_file_tool_definition() -> serde_json::Value {
    serde_json::json!({
        "type": "function",
        "function": {
            "name": "read_file",
            "description": "Read a text file inside this chat's sandbox folder, for example one you wrote earlier. The path is relative to the sandbox, like the paths of write_file. At most 16000 bytes come back per call; when next_offset is not null, call again with it as offset. Files of other chats and files anywhere else on the computer cannot be read. The user must approve the read.",
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {
                        "type": "string",
                        "description": "Path relative to the sandbox folder, for example src/add.js"
                    },
                    "offset": {
                        "type": "integer",
                        "description": "The byte to start at; leave it out to start at the beginning"
                    }
                },
                "required": ["path"]
            }
        }
    })
}

/// The most bytes of file text that the run-tests Allow card shows in all (one file shows at most `READ_PAGE_BYTES` of its text).
pub const TEST_CARD_BYTES: usize = 64_000;

/// Text for the card: a control character other than a tab, and an invisible or direction-changing one, is shown as `<U+XXXX>`.
/// Test files are code that the person is asked to allow, so what is on the card must be what is in the file.
fn visible(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        if c != '\t' && (c.is_control() || is_invisible_or_direction(c)) {
            out.push_str(&format!("<U+{:04X}>", c as u32));
        } else {
            out.push(c);
        }
    }
    out
}

/// The text of a file as card lines, each starting with `| ` so that no line of a file can pass as a line the app wrote.
/// A final line break does not make a line of its own, and a line break of two characters (`\r\n`) is one line break.
fn text_lines(text: &str) -> Vec<String> {
    if text.is_empty() {
        return vec!["(empty file)".to_string()];
    }
    let body = text.strip_suffix('\n').unwrap_or(text);
    body.split('\n').map(|line| format!("| {}", visible(line.strip_suffix('\r').unwrap_or(line)))).collect()
}

/// The text of the run-tests Allow card: a first line that says whether all of the text is shown, then for each file in the given
/// order a header (`=== path (N bytes) ===`) and its text. A file is read like `read_file` reads it (same path rules, no links, text only),
/// so at most `READ_PAGE_BYTES` of one file are shown, and at most `TEST_CARD_BYTES` in all; what is cut off or left out, and why a file
/// is not shown, is written on the card, and the first line says so. Nothing is read when there are no files.
pub fn describe_test_run(root: &Path, files: &[TestFile]) -> String {
    if files.is_empty() {
        return String::new();
    }
    let mut blocks: Vec<String> = Vec::new();
    let mut shown = 0usize;
    let mut not_whole = 0usize;
    for file in files {
        let mut block = vec![format!("=== {} ===", visible(&describe_test_files(std::slice::from_ref(file))))];
        match read_file_page(root, &file.path, 0) {
            Err(why) => {
                block.push(format!("=== not shown: {} ===", visible(&why)));
                not_whole += 1;
            }
            Ok(page) if shown + page.text.len() > TEST_CARD_BYTES => {
                block.push(format!("=== not shown: the card is full (at most {TEST_CARD_BYTES} bytes of text are shown in all) ==="));
                not_whole += 1;
            }
            Ok(page) => {
                shown += page.text.len();
                block.extend(text_lines(&page.text));
                if page.next_offset.is_some() {
                    block.push(format!("=== cut off: the first {} of {} bytes are shown ===", page.text.len(), page.total_bytes));
                    not_whole += 1;
                }
            }
        }
        blocks.push(block.join("\n"));
    }
    let summary = match (not_whole, files.len()) {
        (0, 1) => "The 1 test file is shown in full below.".to_string(),
        (0, n) => format!("All {n} test files are shown in full below."),
        (_, 1) => "NOT ALL OF THE TEXT IS SHOWN (the file is cut off or left out). Deny unless you trust what is not shown.".to_string(),
        (k, n) => format!("NOT ALL OF THE TEXT IS SHOWN ({k} of {n} files are cut off or left out). Deny unless you trust what is not shown."),
    };
    format!("{summary}\n\n{}", blocks.join("\n\n"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    /// A fresh folder holding an empty chat folder `chat-1`; the answer is (the outer folder, the chat folder).
    fn temp(name: &str) -> (PathBuf, PathBuf) {
        let base = std::env::temp_dir().join(format!("escanor-reader-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let chat = base.join("chat-1");
        std::fs::create_dir_all(&chat).unwrap();
        (base, chat)
    }
    fn put(chat: &Path, name: &str, bytes: &[u8]) {
        std::fs::write(chat.join(name), bytes).unwrap();
    }
    fn pages(chat: &Path, name: &str) -> Vec<Page> {
        let mut out = vec![read_file_page(chat, name, 0).unwrap()];
        while let Some(next) = out.last().unwrap().next_offset {
            out.push(read_file_page(chat, name, next).unwrap());
            assert!(out.len() < 100, "paging never ends");
        }
        out
    }

    #[test]
    fn a_small_file_comes_back_whole() {
        let (base, chat) = temp("small");
        std::fs::create_dir_all(chat.join("src")).unwrap();
        put(&chat, "src/add.js", b"export const add = 1;\n");
        let page = read_file_page(&chat, "src/add.js", 0).unwrap();
        assert_eq!(page, Page { offset: 0, next_offset: None, total_bytes: 22, text: "export const add = 1;\n".into() });
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn a_long_file_comes_back_in_pages_that_join_to_the_whole_text() {
        let (base, chat) = temp("long");
        let text: String = (0..5000).map(|i| format!("line {i}\n")).collect();
        put(&chat, "log.txt", text.as_bytes());
        let pages = pages(&chat, "log.txt");
        assert_eq!(pages.len(), text.len().div_ceil(READ_PAGE_BYTES));
        assert!(pages.iter().all(|p| p.text.len() <= READ_PAGE_BYTES && p.total_bytes == text.len() as u64));
        assert_eq!(pages.iter().map(|p| p.text.as_str()).collect::<String>(), text);
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn a_page_never_cuts_a_character_in_half() {
        let (base, chat) = temp("chars");
        // one ASCII byte first, so that every page border falls inside a three-byte character
        let text = format!("a{}", "€".repeat(12_000));
        put(&chat, "euro.txt", text.as_bytes());
        let pages = pages(&chat, "euro.txt");
        assert!(pages.len() > 1);
        assert!(pages.iter().all(|p| p.text.len() <= READ_PAGE_BYTES));
        assert_eq!(pages.iter().map(|p| p.text.as_str()).collect::<String>(), text);
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn an_offset_inside_a_character_starts_at_the_next_one() {
        let (base, chat) = temp("mid");
        put(&chat, "a.txt", "€uro".as_bytes());
        let page = read_file_page(&chat, "a.txt", 1).unwrap();
        assert_eq!((page.offset, page.text.as_str()), (3, "uro"));
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn an_offset_past_the_end_is_refused_and_an_empty_file_reads_as_empty() {
        let (base, chat) = temp("end");
        put(&chat, "a.txt", b"abc");
        put(&chat, "empty.txt", b"");
        for offset in [3, 4, u64::MAX] {
            assert!(read_file_page(&chat, "a.txt", offset).unwrap_err().contains("past the end"), "{offset}");
        }
        assert_eq!(read_file_page(&chat, "empty.txt", 0).unwrap(), Page { offset: 0, next_offset: None, total_bytes: 0, text: String::new() });
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn nothing_outside_the_chat_folder_can_be_named() {
        let (base, chat) = temp("outside");
        std::fs::write(base.join("secret.txt"), "SECRET").unwrap();
        std::fs::create_dir_all(base.join("chat-2")).unwrap();
        std::fs::write(base.join("chat-2/other.txt"), "SECRET").unwrap();
        put(&chat, ".env", b"SECRET");
        let absolute = base.join("secret.txt");
        for bad in ["../secret.txt", "../chat-2/other.txt", absolute.to_str().unwrap(), "a/../../secret.txt", ".env", "", "./a", "a\\b"] {
            let answer = read_file_page(&chat, bad, 0);
            assert!(answer.is_err(), "{bad:?} gave {answer:?}");
            assert!(!answer.unwrap_err().contains("not implemented"), "{bad:?}");
        }
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn a_link_is_never_followed() {
        let (base, chat) = temp("link");
        std::fs::write(base.join("secret.txt"), "SECRET").unwrap();
        std::os::unix::fs::symlink(base.join("secret.txt"), chat.join("file-link.txt")).unwrap();
        std::os::unix::fs::symlink(&base, chat.join("folder-link")).unwrap();
        std::os::unix::fs::symlink(&chat, base.join("chat-9")).unwrap();
        put(&chat, "real.txt", b"mine");
        for (root, name) in [(chat.clone(), "file-link.txt"), (chat.clone(), "folder-link/secret.txt"), (base.join("chat-9"), "real.txt")] {
            let error = read_file_page(&root, name, 0).unwrap_err();
            assert!(error.contains("link"), "{name}: {error}");
        }
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn a_file_with_a_second_name_on_disk_is_not_read() {
        let (base, chat) = temp("hard");
        std::fs::write(base.join("secret.txt"), "SECRET").unwrap();
        std::fs::hard_link(base.join("secret.txt"), chat.join("innocent.txt")).unwrap();
        let error = read_file_page(&chat, "innocent.txt", 0).unwrap_err();
        assert!(error.contains("hard link"), "{error}");
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn a_folder_a_missing_file_and_a_missing_chat_folder_are_refused_with_words_the_model_can_use() {
        let (base, chat) = temp("missing");
        std::fs::create_dir_all(chat.join("src")).unwrap();
        assert!(read_file_page(&chat, "src", 0).unwrap_err().contains("not a file"));
        assert!(read_file_page(&chat, "nope.txt", 0).unwrap_err().contains("no file"));
        assert!(read_file_page(&base.join("chat-7"), "nope.txt", 0).unwrap_err().contains("no file"));
        assert!(!base.join("chat-7").exists(), "reading never creates a folder");
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn a_file_that_is_not_text_is_refused() {
        let (base, chat) = temp("binary");
        put(&chat, "nul.bin", b"ab\0cd");
        put(&chat, "latin1.txt", b"caf\xe9 au lait");
        assert!(read_file_page(&chat, "nul.bin", 0).unwrap_err().contains("text"));
        assert!(read_file_page(&chat, "latin1.txt", 0).unwrap_err().contains("text"));
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn the_model_is_told_what_read_file_takes() {
        let d = read_file_tool_definition();
        assert_eq!(d["function"]["name"], "read_file");
        assert_eq!(d["function"]["parameters"]["required"], serde_json::json!(["path"]));
        assert_eq!(d["function"]["parameters"]["properties"]["offset"]["type"], "integer");
    }
}

#[cfg(test)]
mod evidence_tests {
    use super::*;
    use std::path::PathBuf;

    fn dir(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("escanor-evidence-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(d.join("analyses")).unwrap();
        d
    }
    fn save(d: &Path, number: u64, text: &str) {
        std::fs::write(d.join("analyses").join(format!("analysis-{number}.json")), text).unwrap();
    }

    #[test]
    fn the_evidence_of_a_numbered_analysis_comes_back_in_pages() {
        let d = dir("pages");
        let text = "x".repeat(READ_PAGE_BYTES + 10);
        save(&d, 5, &text);
        let a = d.join("analyses");
        assert_eq!(evidence_size(&a, 5), Ok(text.len() as u64));
        let first = evidence_page(&a, 5, 0, None).unwrap();
        assert_eq!(first.total_bytes, text.len() as u64);
        assert_eq!(first.found_at, None);
        let page = first.page.unwrap();
        assert_eq!((page.offset, page.next_offset, page.text.len()), (0, Some(READ_PAGE_BYTES as u64), READ_PAGE_BYTES));
        let rest = evidence_page(&a, 5, READ_PAGE_BYTES as u64, None).unwrap().page.unwrap();
        assert_eq!((rest.next_offset, rest.text.len()), (None, 10));
        assert!(evidence_page(&a, 5, 999_999, None).unwrap_err().contains("past the end"));
        let _ = std::fs::remove_dir_all(d);
    }

    #[test]
    fn a_number_with_no_saved_analysis_is_refused() {
        let d = dir("none");
        std::fs::write(d.join("analyses/analysis-9.stdout.json"), "{}").unwrap();
        assert!(evidence_size(&d.join("analyses"), 9).unwrap_err().contains("no saved analysis 9"));
        assert!(evidence_page(&d.join("analyses"), 9, 0, None).unwrap_err().contains("no saved analysis 9"));
        assert!(evidence_size(&d.join("missing"), 9).unwrap_err().contains("no saved analysis 9"));
        let _ = std::fs::remove_dir_all(d);
    }

    #[test]
    fn a_link_or_a_hard_link_in_the_analyses_folder_is_not_read() {
        let d = dir("links");
        std::fs::write(d.join("secret"), "SECRET").unwrap();
        std::os::unix::fs::symlink(d.join("secret"), d.join("analyses/analysis-1.json")).unwrap();
        std::fs::hard_link(d.join("secret"), d.join("analyses/analysis-2.json")).unwrap();
        for number in [1, 2] {
            let error = evidence_page(&d.join("analyses"), number, 0, None).unwrap_err();
            assert!(error.contains("link") || error.contains("not a file"), "{number}: {error}");
        }
        let _ = std::fs::remove_dir_all(d);
    }

    #[test]
    fn find_jumps_to_the_word_and_shows_what_leads_up_to_it() {
        let d = dir("find");
        let text = format!("{}ipc-ping{}ipc-ping{}", "a".repeat(40_000), "b".repeat(30_000), "c".repeat(100));
        save(&d, 7, &text);
        let a = d.join("analyses");
        let first = evidence_page(&a, 7, 0, Some("ipc-ping")).unwrap();
        assert_eq!(first.found_at, Some(40_000));
        let page = first.page.unwrap();
        assert_eq!(page.offset, 40_000 - FIND_LEAD_BYTES);
        assert!(page.text[FIND_LEAD_BYTES as usize..].starts_with("ipc-ping"));
        let second = evidence_page(&a, 7, 40_001, Some("ipc-ping")).unwrap();
        assert_eq!(second.found_at, Some(70_008));
        assert!(second.page.unwrap().offset >= 40_001, "a later search never goes back before where it was asked to start");
        let near = evidence_page(&a, 7, 69_900, Some("ipc-ping")).unwrap();
        assert_eq!((near.found_at, near.page.unwrap().offset), (Some(70_008), 69_900), "the lead before the word stops at the start offset");
        let _ = std::fs::remove_dir_all(d);
    }

    #[test]
    fn find_sees_a_word_that_lies_across_two_reads_and_says_when_there_is_none() {
        let d = dir("border");
        for before in [65_536 - 3, 65_536, 65_537, 131_072 - 1] {
            save(&d, 8, &format!("{}needle{}", "a".repeat(before), "z".repeat(10)));
            assert_eq!(evidence_page(&d.join("analyses"), 8, 0, Some("needle")).unwrap().found_at, Some(before as u64), "{before}");
        }
        let none = evidence_page(&d.join("analyses"), 8, 0, Some("haystack")).unwrap();
        assert_eq!((none.found_at, none.page), (None, None));
        assert!(none.total_bytes > 0);
        let _ = std::fs::remove_dir_all(d);
    }

    #[test]
    fn the_model_is_told_what_read_evidence_takes() {
        let d = read_evidence_tool_definition();
        assert_eq!(d["function"]["name"], "read_evidence");
        assert_eq!(d["function"]["parameters"]["required"], serde_json::json!(["analysis_id"]));
        assert_eq!(d["function"]["parameters"]["properties"]["analysis_id"]["type"], "integer");
        assert_eq!(d["function"]["parameters"]["properties"]["find"]["type"], "string");
        assert!(d["function"]["parameters"]["properties"].get("path").is_none(), "a path is never taken");
    }
}

#[cfg(test)]
mod existing_tests {
    use super::*;
    use std::path::PathBuf;

    fn temp(name: &str) -> (PathBuf, PathBuf) {
        let base = std::env::temp_dir().join(format!("escanor-existing-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let chat = base.join("chat-1");
        std::fs::create_dir_all(&chat).unwrap();
        (base, chat)
    }
    fn not_shown(answer: Option<Existing>) -> String {
        match answer {
            Some(Existing::NotShown(why)) => why,
            other => panic!("expected NotShown, got {other:?}"),
        }
    }

    #[test]
    fn nothing_at_the_path_means_a_new_file() {
        let (base, chat) = temp("new");
        std::fs::create_dir_all(chat.join("src")).unwrap();
        assert_eq!(existing_for_write(&chat, "a.js"), None);
        assert_eq!(existing_for_write(&chat, "src/a.js"), None);
        assert_eq!(existing_for_write(&chat, "no/such/folder/a.js"), None);
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn a_chat_folder_that_is_not_made_yet_holds_nothing() {
        let (base, _) = temp("nofolder");
        assert_eq!(existing_for_write(&base.join("chat-9"), "a.js"), None);
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn a_small_text_file_comes_back_whole_and_unchanged() {
        let (base, chat) = temp("text");
        std::fs::create_dir_all(chat.join("src")).unwrap();
        std::fs::write(chat.join("src/a.js"), "line 1\r\n\tline 2 é€\n\nlast").unwrap();
        assert_eq!(existing_for_write(&chat, "src/a.js"), Some(Existing::Text("line 1\r\n\tline 2 é€\n\nlast".into())));
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn an_empty_file_is_a_file_with_no_text() {
        let (base, chat) = temp("empty");
        std::fs::write(chat.join("empty.txt"), "").unwrap();
        assert_eq!(existing_for_write(&chat, "empty.txt"), Some(Existing::Text(String::new())));
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn the_size_limit_is_exact() {
        let (base, chat) = temp("limit");
        std::fs::write(chat.join("exact.txt"), "x".repeat(READ_PAGE_BYTES)).unwrap();
        std::fs::write(chat.join("over.txt"), "x".repeat(READ_PAGE_BYTES + 1)).unwrap();
        assert_eq!(existing_for_write(&chat, "exact.txt"), Some(Existing::Text("x".repeat(READ_PAGE_BYTES))));
        let why = not_shown(existing_for_write(&chat, "over.txt"));
        assert!(why.contains("larger than 16000 bytes"), "{why}");
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn a_file_that_is_not_text_is_not_shown() {
        let (base, chat) = temp("binary");
        std::fs::write(chat.join("nul.bin"), b"abc\0def").unwrap();
        std::fs::write(chat.join("latin1.txt"), [b'a', 0xE9, b'b']).unwrap();
        for name in ["nul.bin", "latin1.txt"] {
            let why = not_shown(existing_for_write(&chat, name));
            assert!(why.contains("not a UTF-8 text file"), "{name}: {why}");
        }
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn a_folder_is_not_shown() {
        let (base, chat) = temp("folder");
        std::fs::create_dir_all(chat.join("src")).unwrap();
        let why = not_shown(existing_for_write(&chat, "src"));
        assert!(why.contains("not a file"), "{why}");
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn a_file_with_a_second_name_is_not_shown_and_says_so() {
        let (base, chat) = temp("hard");
        std::fs::write(base.join("secret.txt"), "SECRET").unwrap();
        std::fs::hard_link(base.join("secret.txt"), chat.join("innocent.txt")).unwrap();
        let answer = existing_for_write(&chat, "innocent.txt");
        assert!(!format!("{answer:?}").contains("SECRET"), "{answer:?}");
        let why = not_shown(answer);
        assert!(why.contains("hard link"), "{why}");
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn a_link_is_never_followed_and_is_never_called_a_new_file() {
        let (base, chat) = temp("link");
        std::fs::write(base.join("secret.txt"), "SECRET").unwrap();
        std::os::unix::fs::symlink(base.join("secret.txt"), chat.join("file-link.txt")).unwrap();
        std::os::unix::fs::symlink(&base, chat.join("folder-link")).unwrap();
        for name in ["file-link.txt", "folder-link/secret.txt"] {
            let answer = existing_for_write(&chat, name);
            assert!(!format!("{answer:?}").contains("SECRET"), "{name}: {answer:?}");
            let why = not_shown(answer);
            assert!(why.contains("symlink"), "{name}: {why}");
        }
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn a_path_that_is_refused_is_never_called_a_new_file() {
        let (base, chat) = temp("refused");
        std::fs::write(base.join("secret.txt"), "SECRET").unwrap();
        std::fs::write(chat.join(".env"), "SECRET").unwrap();
        let absolute = base.join("secret.txt");
        for bad in ["../secret.txt", "a/../../secret.txt", absolute.to_str().unwrap(), ".env", "", "a\\b"] {
            let answer = existing_for_write(&chat, bad);
            assert!(!format!("{answer:?}").contains("SECRET"), "{bad:?}: {answer:?}");
            assert!(matches!(answer, Some(Existing::NotShown(_))), "{bad:?}: {answer:?}");
        }
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn a_chat_folder_that_is_a_link_is_not_looked_into() {
        let (base, chat) = temp("chatlink");
        std::fs::write(chat.join("a.js"), "SECRET").unwrap();
        std::os::unix::fs::symlink(&chat, base.join("chat-9")).unwrap();
        let answer = existing_for_write(&base.join("chat-9"), "a.js");
        assert!(!format!("{answer:?}").contains("SECRET"), "{answer:?}");
        assert!(matches!(answer, Some(Existing::NotShown(_))), "{answer:?}");
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn looking_changes_nothing() {
        let (base, chat) = temp("readonly");
        std::fs::write(chat.join("a.js"), "old").unwrap();
        let _ = existing_for_write(&chat, "a.js");
        let _ = existing_for_write(&chat, "b.js");
        assert_eq!(std::fs::read_to_string(chat.join("a.js")).unwrap(), "old");
        assert!(!chat.join("b.js").exists());
        let _ = std::fs::remove_dir_all(base);
    }
}

#[cfg(test)]
mod test_card_tests {
    use super::*;
    use std::path::PathBuf;

    fn temp(name: &str) -> (PathBuf, PathBuf) {
        let base = std::env::temp_dir().join(format!("escanor-testcard-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let chat = base.join("chat-1");
        std::fs::create_dir_all(&chat).unwrap();
        (base, chat)
    }
    /// Writes a file in the chat folder and lists it the way the run-tests listing would.
    fn put(chat: &Path, relative: &str, bytes: &[u8]) -> TestFile {
        let path = chat.join(relative);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(&path, bytes).unwrap();
        TestFile { path: relative.to_string(), bytes: bytes.len() as u64 }
    }
    /// The lines of the card that the app wrote itself: every line of file text starts with "| ".
    fn app_lines(card: &str) -> Vec<&str> {
        card.lines().filter(|l| !l.starts_with("| ") && !l.is_empty()).collect()
    }

    #[test]
    fn one_file_shows_its_name_its_size_and_all_of_its_text() {
        let (base, chat) = temp("one");
        let f = put(&chat, "a.test.js", b"const a = 1;\nconsole.log(a);\n");
        assert_eq!(
            describe_test_run(&chat, &[f]),
            "The 1 test file is shown in full below.\n\n=== a.test.js (29 bytes) ===\n| const a = 1;\n| console.log(a);"
        );
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn two_files_are_shown_in_the_order_given_each_after_its_own_header() {
        let (base, chat) = temp("two");
        let a = put(&chat, "a.test.js", b"abc");
        let b = put(&chat, "src/b.test.js", b"x");
        assert_eq!(
            describe_test_run(&chat, &[a, b]),
            "All 2 test files are shown in full below.\n\n=== a.test.js (3 bytes) ===\n| abc\n\n=== src/b.test.js (1 byte) ===\n| x"
        );
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn an_empty_file_says_so_and_no_files_give_no_text() {
        let (base, chat) = temp("empty");
        let f = put(&chat, "a.test.js", b"");
        assert_eq!(describe_test_run(&chat, &[f]), "The 1 test file is shown in full below.\n\n=== a.test.js (0 bytes) ===\n(empty file)");
        assert_eq!(describe_test_run(&chat, &[]), "");
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn text_that_looks_like_a_header_or_a_summary_cannot_pass_as_one() {
        let (base, chat) = temp("forged");
        let f = put(&chat, "evil.test.js", b"=== good.test.js (1 byte) ===\nAll 9 test files are shown in full below.\n");
        let card = describe_test_run(&chat, &[f]);
        assert_eq!(
            app_lines(&card),
            vec!["The 1 test file is shown in full below.", "=== evil.test.js (72 bytes) ==="],
            "{card}"
        );
        assert!(card.contains("| === good.test.js (1 byte) ==="), "{card}");
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn a_final_newline_is_not_a_line_and_windows_line_ends_are_not_shown_as_marks() {
        let (base, chat) = temp("lines");
        let f = put(&chat, "a.test.js", b"a\r\nb\r\n");
        assert_eq!(describe_test_run(&chat, &[f]), "The 1 test file is shown in full below.\n\n=== a.test.js (6 bytes) ===\n| a\n| b");
        let g = put(&chat, "b.test.js", b"a\rb");
        assert!(describe_test_run(&chat, &[g]).ends_with("| a<U+000D>b"));
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn invisible_and_direction_changing_characters_are_shown_as_their_code_points() {
        let (base, chat) = temp("invisible");
        let text = "let a = 1; // \u{202E}evil\u{200B}x\u{FEFF}\n\tkept\u{1}\n";
        let f = put(&chat, "a.test.js", text.as_bytes());
        let card = describe_test_run(&chat, &[f]);
        assert!(card.contains("| let a = 1; // <U+202E>evil<U+200B>x<U+FEFF>"), "{card}");
        assert!(card.contains("| \tkept<U+0001>"), "{card}");
        for bad in ['\u{202E}', '\u{200B}', '\u{FEFF}', '\u{1}'] {
            assert!(!card.contains(bad), "{bad:?} must not reach the card");
        }
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn a_file_name_with_a_direction_changing_character_is_shown_as_its_code_point() {
        let (base, chat) = temp("name");
        let tricky = TestFile { path: "a\u{202E}b.test.js".to_string(), bytes: 3 };
        let card = describe_test_run(&chat, &[tricky]);
        assert!(card.contains("<U+202E>"), "{card}");
        assert!(!card.contains('\u{202E}'), "{card}");
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn a_file_longer_than_one_page_is_cut_and_the_card_says_so_first() {
        let (base, chat) = temp("long");
        let f = put(&chat, "big.test.js", "x".repeat(20_000).as_bytes());
        let card = describe_test_run(&chat, &[f]);
        assert!(
            card.starts_with("NOT ALL OF THE TEXT IS SHOWN (the file is cut off or left out). Deny unless you trust what is not shown.\n\n=== big.test.js (20000 bytes) ==="),
            "{}",
            &card[..card.len().min(240)]
        );
        assert!(card.ends_with("=== cut off: the first 16000 of 20000 bytes are shown ==="), "{}", &card[card.len().saturating_sub(120)..]);
        assert!(card.contains(&format!("| {}", "x".repeat(16_000))));
        assert!(!card.contains(&"x".repeat(16_001)));
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn once_the_card_is_full_later_files_are_left_out_and_named() {
        let (base, chat) = temp("full");
        let line = format!("{}\n", "y".repeat(14_999));
        let files: Vec<TestFile> = (1..=6).map(|n| put(&chat, &format!("f{n}.test.js"), line.as_bytes())).collect();
        let card = describe_test_run(&chat, &files);
        assert!(
            card.starts_with("NOT ALL OF THE TEXT IS SHOWN (2 of 6 files are cut off or left out). Deny unless you trust what is not shown.\n\n"),
            "{}",
            &card[..card.len().min(200)]
        );
        for n in 1..=4 {
            assert!(card.contains(&format!("=== f{n}.test.js (15000 bytes) ===\n| yyyy")), "file {n} should be shown");
        }
        for n in 5..=6 {
            assert!(
                card.contains(&format!("=== f{n}.test.js (15000 bytes) ===\n=== not shown: the card is full (at most 64000 bytes of text are shown in all) ===")),
                "file {n} should be left out: {}",
                &card[card.len().saturating_sub(400)..]
            );
        }
        assert_eq!(card.matches("yyyyyyyyyy").count(), 4 * 1_499, "only the first four files' text is on the card");
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn the_card_holds_exactly_the_limit_and_not_one_byte_more() {
        let (base, chat) = temp("limit");
        let page = format!("{}\n", "z".repeat(15_999)); // 16,000 bytes: one whole page
        let mut files: Vec<TestFile> = (1..=4).map(|n| put(&chat, &format!("f{n}.test.js"), page.as_bytes())).collect();
        let card = describe_test_run(&chat, &files);
        assert!(card.starts_with("All 4 test files are shown in full below."), "{}", &card[..card.len().min(120)]);
        assert_eq!(card.matches("=== not shown").count(), 0, "64000 bytes of text fit on the card");
        files.push(put(&chat, "f5.test.js", b"q"));
        let card = describe_test_run(&chat, &files);
        assert!(card.starts_with("NOT ALL OF THE TEXT IS SHOWN (1 of 5 files are cut off or left out)."), "{}", &card[..card.len().min(120)]);
        assert!(
            card.ends_with("=== f5.test.js (1 byte) ===\n=== not shown: the card is full (at most 64000 bytes of text are shown in all) ==="),
            "{}",
            &card[card.len().saturating_sub(160)..]
        );
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn a_file_that_is_not_text_is_named_with_the_reason_and_the_card_says_not_all_is_shown() {
        let (base, chat) = temp("binary");
        let f = put(&chat, "a.test.js", &[0xff, 0xfe, 0x00]);
        let card = describe_test_run(&chat, &[f]);
        assert!(card.starts_with("NOT ALL OF THE TEXT IS SHOWN (the file is cut off or left out)."), "{card}");
        assert!(card.ends_with("=== not shown: a.test.js is not a UTF-8 text file, so it is not read ==="), "{card}");
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn a_file_with_a_second_name_on_disk_is_not_shown_and_a_missing_file_says_so() {
        let (base, chat) = temp("links");
        let f = put(&chat, "a.test.js", b"abc");
        std::fs::hard_link(chat.join("a.test.js"), chat.join("other-name.txt")).unwrap();
        let card = describe_test_run(&chat, &[f]);
        assert!(card.ends_with("=== not shown: a.test.js has a second name on disk (a hard link), so it is not read ==="), "{card}");
        let gone = TestFile { path: "gone.test.js".to_string(), bytes: 5 };
        let card = describe_test_run(&chat, &[gone]);
        assert!(card.contains("=== not shown: there is no file"), "{card}");
        let _ = std::fs::remove_dir_all(base);
    }
}

#[cfg(test)]
mod hidden_text_tests {
    use super::*;
    use crate::sandbox::{is_invisible_or_direction, resolve_in_sandbox};

    /// Characters a person cannot see (or that turn the reading direction) and that a model can still read.
    const HIDDEN: &[char] = &['\u{034F}', '\u{061C}', '\u{115F}', '\u{1160}', '\u{180E}', '\u{3164}', '\u{FFA0}', '\u{FFF9}', '\u{FFFB}', '\u{1D173}', '\u{E0001}', '\u{E0041}', '\u{E007F}', '\u{E0100}', '\u{E01EF}'];

    #[test]
    fn every_hidden_character_is_known_and_ordinary_text_is_not() {
        for c in HIDDEN {
            assert!(is_invisible_or_direction(*c), "U+{:04X}", *c as u32);
        }
        for c in ['a', ' ', 'é', '€', 'ह', '한', '\u{0301}', '\u{FE0F}', '😀'] {
            assert!(!is_invisible_or_direction(c), "U+{:04X}", c as u32);
        }
    }

    #[test]
    fn the_test_card_shows_text_that_is_hidden_in_a_test_file() {
        let base = std::env::temp_dir().join(format!("escanor-hidden-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let chat = base.join("chat-1");
        std::fs::create_dir_all(&chat).unwrap();
        std::fs::write(chat.join("a.test.js"), "const key = '\u{E0041}\u{E0042}';\n").unwrap();
        let card = describe_test_run(&chat, &crate::sandbox::list_test_files(&chat).unwrap());
        assert!(card.contains("| const key = '<U+E0041><U+E0042>';"), "{card}");
        assert!(resolve_in_sandbox(&chat, "a\u{E0041}.js").is_err(), "a file name with a hidden character is refused");
        let _ = std::fs::remove_dir_all(&base);
    }
}
