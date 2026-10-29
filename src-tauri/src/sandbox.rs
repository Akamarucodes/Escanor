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
