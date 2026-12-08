//! Reading text for the model, one page at a time. `read_file` can read only a file in this chat's sandbox folder.

use crate::sandbox::{check_chat_folder, resolve_in_sandbox};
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
    let before = std::fs::symlink_metadata(&path).map_err(|e| if e.kind() == std::io::ErrorKind::NotFound { missing() } else { format!("cannot read {relative}: {e}") })?;
    if !before.is_file() {
        return Err(format!("{relative} is not a file"));
    }
    if before.nlink() != 1 {
        return Err(format!("{relative} has a second name on disk (a hard link), so it is not read"));
    }
    let file = std::fs::File::open(&path).map_err(|e| format!("cannot open {relative}: {e}"))?;
    let after = file.metadata().map_err(|e| format!("cannot read {relative}: {e}"))?;
    // What was opened must be the file that was just checked, not something put in its place in between.
    if (after.dev(), after.ino()) != (before.dev(), before.ino()) {
        return Err(format!("{relative} changed while it was being opened, so it was not read"));
    }
    page_of(file, after.len(), offset, relative)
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
