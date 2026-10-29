//! The sandbox project folder: every file the agent writes must resolve to a path inside it.

use std::path::{Path, PathBuf};

/// Turns a relative path from the model into a real path inside the sandbox folder, or explains why it is refused.
/// Refused: empty, absolute, `.`/`..`/empty parts, control characters, and any existing part that is a symlink.
pub fn resolve_in_sandbox(root: &Path, relative: &str) -> Result<PathBuf, String> {
    let root = root
        .canonicalize()
        .map_err(|e| format!("sandbox folder {} is not usable: {e}", root.display()))?;
    if relative.is_empty() {
        return Err("path is empty".to_string());
    }
    if relative.chars().any(|c| c.is_control()) {
        return Err("path contains control characters".to_string());
    }
    if relative.starts_with('/') {
        return Err("path must be relative to the sandbox folder".to_string());
    }
    let parts: Vec<&str> = relative.split('/').collect();
    if parts.iter().any(|p| p.is_empty() || *p == "." || *p == "..") {
        return Err("path must not contain empty, '.' or '..' parts".to_string());
    }
    let mut current = root.clone();
    let mut checking = true;
    for part in &parts {
        current.push(part);
        if !checking {
            continue;
        }
        match std::fs::symlink_metadata(&current) {
            Ok(meta) => {
                if meta.file_type().is_symlink() {
                    return Err(format!("{} is a symlink, which is not allowed in the sandbox", current.display()));
                }
                let real = current.canonicalize().map_err(|e| e.to_string())?;
                if !real.starts_with(&root) {
                    return Err("path leaves the sandbox folder".to_string());
                }
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => checking = false,
            Err(e) => return Err(format!("cannot check {}: {e}", current.display())),
        }
    }
    Ok(current)
}

/// The most text one write_file call may put into a file.
pub const MAX_WRITE_BYTES: usize = 200_000;

/// What a successful write did, so the UI can report it.
#[derive(Debug, Clone, PartialEq)]
pub struct WriteOutcome {
    pub path: PathBuf,
    pub bytes: usize,
    pub overwrote: bool,
}

/// Writes `content` to a file inside the sandbox. The path is checked first, so a refused path changes nothing on disk.
pub fn write_file_in_sandbox(root: &Path, relative: &str, content: &str) -> Result<WriteOutcome, String> {
    if content.len() > MAX_WRITE_BYTES {
        return Err(format!(
            "content is {} bytes, the limit is {MAX_WRITE_BYTES} bytes",
            content.len()
        ));
    }
    let path = resolve_in_sandbox(root, relative)?;
    let overwrote = match std::fs::symlink_metadata(&path) {
        Ok(meta) => {
            if meta.is_dir() {
                return Err(format!("{} is a folder, not a file", path.display()));
            }
            true
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => false,
        Err(e) => return Err(format!("cannot check {}: {e}", path.display())),
    };
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("cannot create {}: {e}", parent.display()))?;
    }
    std::fs::write(&path, content).map_err(|e| format!("cannot write {}: {e}", path.display()))?;
    Ok(WriteOutcome { path, bytes: content.len(), overwrote })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn fresh_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("escanor-sandbox-{}-{}", std::process::id(), tag));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir.canonicalize().unwrap()
    }

    #[test]
    fn accepts_a_nested_path_that_does_not_exist_yet() {
        let root = fresh_dir("ok");
        assert_eq!(resolve_in_sandbox(&root, "src/deep/a.js"), Ok(root.join("src/deep/a.js")));
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn rejects_absolute_paths() {
        let root = fresh_dir("abs");
        assert!(resolve_in_sandbox(&root, "/etc/passwd").is_err());
        assert!(resolve_in_sandbox(&root, "/tmp/x.js").is_err());
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn rejects_parent_directory_parts() {
        let root = fresh_dir("dots");
        for bad in ["..", "../x.js", "a/../../b.js", "a/../b.js"] {
            assert!(resolve_in_sandbox(&root, bad).is_err(), "should reject {bad:?}");
        }
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn rejects_empty_dot_and_control_characters() {
        let root = fresh_dir("odd");
        for bad in ["", ".", "a\nb.js", "a\0b.js", "a\tb.js"] {
            assert!(resolve_in_sandbox(&root, bad).is_err(), "should reject {bad:?}");
        }
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn rejects_a_path_through_a_symlink_that_leaves_the_sandbox() {
        let root = fresh_dir("link");
        let outside = fresh_dir("outside");
        std::os::unix::fs::symlink(&outside, root.join("escape")).unwrap();
        assert!(resolve_in_sandbox(&root, "escape/evil.js").is_err());
        assert!(resolve_in_sandbox(&root, "escape").is_err());
        let _ = std::fs::remove_dir_all(&root);
        let _ = std::fs::remove_dir_all(&outside);
    }

    #[test]
    fn rejects_a_sandbox_root_that_does_not_exist() {
        let missing = std::env::temp_dir().join(format!("escanor-sandbox-missing-{}", std::process::id()));
        assert!(resolve_in_sandbox(&missing, "a.js").is_err());
    }
}

#[cfg(test)]
mod write_tests {
    use super::*;
    use std::path::PathBuf;

    fn fresh_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("escanor-write-{}-{}", std::process::id(), tag));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir.canonicalize().unwrap()
    }

    #[test]
    fn writes_a_new_file_and_creates_parent_folders() {
        let root = fresh_dir("new");
        let out = write_file_in_sandbox(&root, "src/deep/a.js", "console.log(1);\n").unwrap();
        assert_eq!(out, WriteOutcome { path: root.join("src/deep/a.js"), bytes: 16, overwrote: false });
        assert_eq!(std::fs::read_to_string(root.join("src/deep/a.js")).unwrap(), "console.log(1);\n");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn reports_when_it_overwrites_an_existing_file() {
        let root = fresh_dir("over");
        write_file_in_sandbox(&root, "a.js", "one").unwrap();
        let out = write_file_in_sandbox(&root, "a.js", "two!").unwrap();
        assert!(out.overwrote);
        assert_eq!(out.bytes, 4);
        assert_eq!(std::fs::read_to_string(root.join("a.js")).unwrap(), "two!");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn refuses_content_over_the_size_limit_and_writes_nothing() {
        let root = fresh_dir("big");
        let big = "x".repeat(MAX_WRITE_BYTES + 1);
        assert!(write_file_in_sandbox(&root, "big.txt", &big).is_err());
        assert!(!root.join("big.txt").exists());
        let ok = "x".repeat(MAX_WRITE_BYTES);
        assert!(write_file_in_sandbox(&root, "ok.txt", &ok).is_ok());
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn a_refused_path_writes_nothing_and_creates_no_folders() {
        let root = fresh_dir("refused");
        assert!(write_file_in_sandbox(&root, "../escape.js", "x").is_err());
        assert!(write_file_in_sandbox(&root, "/tmp/escape.js", "x").is_err());
        assert_eq!(std::fs::read_dir(&root).unwrap().count(), 0, "the sandbox must stay empty");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn refuses_to_replace_a_folder_with_a_file() {
        let root = fresh_dir("dir");
        std::fs::create_dir_all(root.join("src")).unwrap();
        assert!(write_file_in_sandbox(&root, "src", "x").is_err());
        assert!(root.join("src").is_dir());
        let _ = std::fs::remove_dir_all(&root);
    }
}
