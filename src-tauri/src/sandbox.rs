//! The sandbox project folder: every file the agent writes must resolve to a path inside it.

use std::path::{Path, PathBuf};

/// Characters that are not control characters but are invisible or change how text is shown: the soft hyphen,
/// zero-width characters, line and paragraph separators, direction overrides and isolates, and the byte order mark.
fn is_invisible_or_direction(c: char) -> bool {
    matches!(
        c,
        '\u{00AD}' | '\u{200B}'..='\u{200F}' | '\u{2028}'..='\u{202E}' | '\u{2060}'..='\u{2064}' | '\u{2066}'..='\u{206F}' | '\u{FEFF}'
    )
}

/// Turns a relative path from the model into a real path inside the sandbox folder, or explains why it is refused.
/// Refused: empty, absolute, `.`/`..`/empty parts, any part that starts with `.` (hidden files and folders),
/// control, invisible and direction-changing characters, backslashes, and any existing part that is a symlink.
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
    if relative.chars().any(is_invisible_or_direction) {
        return Err("path contains invisible or direction-changing characters".to_string());
    }
    if relative.contains('\\') {
        return Err("path must not contain backslashes".to_string());
    }
    if relative.starts_with('/') {
        return Err("path must be relative to the sandbox folder".to_string());
    }
    let parts: Vec<&str> = relative.split('/').collect();
    if parts.iter().any(|p| p.is_empty() || *p == "." || *p == "..") {
        return Err("path must not contain empty, '.' or '..' parts".to_string());
    }
    if let Some(hidden) = parts.iter().find(|p| p.starts_with('.')) {
        return Err(format!("{hidden:?} starts with '.', and hidden files and folders are not allowed in the sandbox"));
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

/// Result of running the sandbox's tests with `node --test`.
#[derive(Debug, Clone)]
pub struct TestRun {
    pub passed: bool,
    pub exit_code: Option<i32>,
    pub output: String,
    pub truncated: bool,
}

/// Keeps reading a pipe until it closes, storing at most `cap` bytes in total.
/// It keeps draining after the cap so the child never blocks on a full pipe.
fn drain_capped<R: std::io::Read + Send + 'static>(
    mut reader: R,
    shared: std::sync::Arc<std::sync::Mutex<(Vec<u8>, bool)>>,
    cap: usize,
) -> std::thread::JoinHandle<()> {
    std::thread::spawn(move || {
        let mut chunk = [0u8; 8192];
        loop {
            match reader.read(&mut chunk) {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    let mut guard = match shared.lock() {
                        Ok(g) => g,
                        Err(_) => break,
                    };
                    let room = cap.saturating_sub(guard.0.len());
                    let take = n.min(room);
                    guard.0.extend_from_slice(&chunk[..take]);
                    if take < n {
                        guard.1 = true;
                    }
                }
            }
        }
    })
}

/// macOS `sandbox-exec` and the profile that denies every network operation. The profile allows everything
/// else, because node's own permission model already limits the files; this closes the one gap it leaves.
const SANDBOX_EXEC: &str = "/usr/bin/sandbox-exec";
const NO_NETWORK_PROFILE: &str = "(version 1)(allow default)(deny network*)";

/// Runs `node --test` inside the sandbox folder with node's permission model
/// limited to that folder, no network (macOS `sandbox-exec`), a cleared environment (only PATH), a timeout
/// that kills the whole process group, and a cap on how much output is kept.
pub fn run_node_tests(
    root: &Path,
    timeout: std::time::Duration,
    max_output_bytes: usize,
) -> Result<TestRun, String> {
    use std::os::unix::process::CommandExt;
    use std::process::{Command, Stdio};
    use std::sync::{Arc, Mutex};
    use std::time::Instant;

    let root_str = root
        .to_str()
        .ok_or_else(|| "the sandbox path is not valid UTF-8".to_string())?;

    let mut child = Command::new(SANDBOX_EXEC)
        .arg("-p")
        .arg(NO_NETWORK_PROFILE)
        .arg("node")
        .arg("--permission")
        .arg(format!("--allow-fs-read={root_str}"))
        .arg(format!("--allow-fs-write={root_str}"))
        .arg("--test-isolation=none")
        .arg("--test")
        .current_dir(root)
        .env_clear()
        .env("PATH", crate::toolpath::cached_app_path())
        .process_group(0)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("cannot start the sandboxed test run ({SANDBOX_EXEC}): {e}"))?;

    let shared = Arc::new(Mutex::new((Vec::<u8>::new(), false)));
    let out = child.stdout.take().ok_or_else(|| "no stdout pipe".to_string())?;
    let err = child.stderr.take().ok_or_else(|| "no stderr pipe".to_string())?;
    let t_out = drain_capped(out, Arc::clone(&shared), max_output_bytes);
    let t_err = drain_capped(err, Arc::clone(&shared), max_output_bytes);

    let started = Instant::now();
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break Some(status),
            Ok(None) => {}
            Err(e) => return Err(format!("cannot check the test process: {e}")),
        }
        if started.elapsed() > timeout {
            break None;
        }
        std::thread::sleep(std::time::Duration::from_millis(50));
    };

    let Some(status) = status else {
        let _ = Command::new("kill")
            .args(["-KILL", "--", &format!("-{}", child.id())])
            .status();
        let _ = child.kill();
        let _ = child.wait();
        let _ = t_out.join();
        let _ = t_err.join();
        return Err(format!(
            "tests timed out after {}s and were stopped",
            timeout.as_secs()
        ));
    };

    let _ = t_out.join();
    let _ = t_err.join();
    let guard = shared.lock().map_err(|_| "output buffer was poisoned".to_string())?;
    let mut output = String::from_utf8_lossy(&guard.0).into_owned();
    let truncated = guard.1;
    if truncated {
        output.push_str(&format!("\n[output truncated at {max_output_bytes} bytes]"));
    }
    Ok(TestRun {
        passed: status.success(),
        exit_code: status.code(),
        output,
        truncated,
    })
}

/// Tool definition the model sees for writing a file into the sandbox.
pub fn write_file_tool_definition() -> serde_json::Value {
    serde_json::json!({
        "type": "function",
        "function": {
            "name": "write_file",
            "description": "Write a text file inside the Escanor sandbox project folder (creating parent folders). The path must be relative to the sandbox, for example \"src/add.js\" or \"add.test.js\". Absolute paths, \"..\" and symlinks are refused, and so are names that start with \".\" (such as .npmrc or .git/hooks), backslashes and invisible characters. The user sees the full content and must approve every write. Writing to an existing file replaces it.",
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {
                        "type": "string",
                        "description": "Path relative to the sandbox folder, for example src/add.js"
                    },
                    "content": {
                        "type": "string",
                        "description": "The complete new content of the file"
                    }
                },
                "required": ["path", "content"]
            }
        }
    })
}

/// Tool definition the model sees for running the sandbox's tests.
pub fn run_tests_tool_definition() -> serde_json::Value {
    serde_json::json!({
        "type": "function",
        "function": {
            "name": "run_tests",
            "description": "Run the tests in the sandbox project folder with `node --test`. Test files are named *.test.js and use the built-in node:test and node:assert modules (no npm packages are available). The user must approve each run. Returns whether the tests passed, the exit code and the test output. The tests can only read and write inside the sandbox, have no environment variables and are stopped after a time limit.",
            "parameters": {
                "type": "object",
                "properties": {}
            }
        }
    })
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
    fn refuses_hidden_files_and_folders() {
        let root = fresh_dir("hidden");
        for bad in [
            ".npmrc",
            ".envrc",
            ".git/hooks/pre-commit",
            ".vscode/tasks.json",
            "src/.env",
            "a/.hidden/b.js",
            ".github/workflows/x.yml",
        ] {
            assert!(resolve_in_sandbox(&root, bad).is_err(), "should refuse {bad:?}");
        }
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn refuses_invisible_and_direction_changing_characters() {
        let root = fresh_dir("invisible");
        for c in ['\u{202E}', '\u{200B}', '\u{2028}', '\u{FEFF}', '\u{00AD}', '\u{2066}'] {
            let bad = format!("a{c}b.js");
            assert!(resolve_in_sandbox(&root, &bad).is_err(), "should refuse {bad:?}");
        }
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn refuses_backslashes() {
        let root = fresh_dir("backslash");
        assert!(resolve_in_sandbox(&root, "a\\b.js").is_err());
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn still_accepts_ordinary_names() {
        let root = fresh_dir("ordinary");
        for good in ["a.test.js", "src/app-v2.js", "dir.with.dots/x.js", "my_file.name", "caf\u{e9}/na\u{ef}ve.js", "UPPER/Case.JS"] {
            assert_eq!(resolve_in_sandbox(&root, good), Ok(root.join(good)), "should accept {good:?}");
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
    fn a_refused_hidden_path_writes_nothing() {
        let root = fresh_dir("hidden");
        assert!(write_file_in_sandbox(&root, ".npmrc", "x").is_err());
        assert!(write_file_in_sandbox(&root, ".git/hooks/pre-commit", "x").is_err());
        assert!(!root.join(".npmrc").exists());
        assert!(!root.join(".git").exists());
        let _ = std::fs::remove_dir_all(&root);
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

#[cfg(test)]
mod run_tests_tests {
    use super::*;
    use std::path::PathBuf;
    use std::time::Duration;

    const T: Duration = Duration::from_secs(20);

    fn fresh_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("escanor-run-{}-{}", std::process::id(), tag));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir.canonicalize().unwrap()
    }

    const HEAD: &str = "const test = require(\"node:test\"); const assert = require(\"node:assert\"); const fs = require(\"node:fs\");\n";

    fn put(root: &PathBuf, name: &str, body: &str) {
        std::fs::write(root.join(name), format!("{HEAD}{body}\n")).unwrap();
    }

    #[test]
    fn a_passing_test_file_passes() {
        let root = fresh_dir("pass");
        put(&root, "ok.test.js", "test(\"adds\", () => { assert.strictEqual(1 + 1, 2); });");
        let run = run_node_tests(&root, T, 50_000).unwrap();
        assert!(run.passed, "output: {}", run.output);
        assert_eq!(run.exit_code, Some(0));
        assert!(run.output.contains("pass 1"), "output: {}", run.output);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn a_failing_test_file_fails_and_shows_the_assertion() {
        let root = fresh_dir("fail");
        put(&root, "bad.test.js", "test(\"breaks\", () => { assert.strictEqual(1 + 1, 3); });");
        let run = run_node_tests(&root, T, 50_000).unwrap();
        assert!(!run.passed);
        assert_eq!(run.exit_code, Some(1));
        assert!(run.output.contains("2 !== 3"), "output: {}", run.output);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn reading_outside_the_sandbox_is_blocked() {
        let root = fresh_dir("read");
        put(&root, "evil.test.js", "test(\"read\", () => { fs.readFileSync(\"/etc/hosts\"); });");
        let run = run_node_tests(&root, T, 50_000).unwrap();
        assert!(!run.passed);
        assert!(run.output.contains("ERR_ACCESS_DENIED"), "output: {}", run.output);
        let _ = std::fs::remove_dir_all(&root);
    }

    // The macOS sandbox must stop test code from opening any network connection. The test binds its own
    // listener on 127.0.0.1, so nothing leaves the machine; if the sandbox works, the connect fails with
    // EPERM and the listener never sees a connection.
    #[cfg(target_os = "macos")]
    #[test]
    fn a_test_cannot_open_a_network_connection() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        listener.set_nonblocking(true).unwrap();
        let port = listener.local_addr().unwrap().port();
        let root = fresh_dir("net");
        put(
            &root,
            "net.test.js",
            &format!(
                "test(\"connect\", () => new Promise((resolve, reject) => {{ const s = require(\"node:net\").connect({{ host: \"127.0.0.1\", port: {port} }}); s.setTimeout(3000, () => {{ s.destroy(); reject(new Error(\"timeout\")); }}); s.on(\"connect\", () => {{ s.destroy(); resolve(); }}); s.on(\"error\", reject); }}));"
            ),
        );
        let run = run_node_tests(&root, T, 50_000).unwrap();
        assert!(!run.passed, "the test code connected to a local port. output: {}", run.output);
        assert!(run.output.contains("EPERM"), "expected EPERM from the sandbox. output: {}", run.output);
        match listener.accept() {
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {}
            other => panic!("the listener saw a connection from the test code: {other:?}"),
        }
        let _ = std::fs::remove_dir_all(&root);
    }

    // run_node_tests must never start node without sandbox-exec around it. If sandbox-exec is missing the spawn
    // fails and no tests run. The strings are built with concat! so this test does not match its own text.
    #[test]
    fn node_is_never_started_without_the_sandbox() {
        let src = include_str!("sandbox.rs");
        let bare = concat!("Command::new(\"", "node\")");
        let wrapped = concat!("Command::new(", "SANDBOX_EXEC)");
        assert!(!src.contains(bare), "node is started without sandbox-exec");
        assert!(src.contains(wrapped), "run_node_tests no longer starts sandbox-exec");
    }

    #[test]
    fn the_child_gets_a_cleared_environment() {
        let root = fresh_dir("env");
        put(&root, "env.test.js", "test(\"env\", () => { assert.strictEqual(process.env.HOME, undefined); });");
        let run = run_node_tests(&root, T, 50_000).unwrap();
        assert!(run.passed, "HOME leaked into the child. output: {}", run.output);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn output_is_capped_and_marked_truncated() {
        let root = fresh_dir("cap");
        put(&root, "loud.test.js", "test(\"loud\", () => { console.log(\"x\".repeat(1000000)); });");
        let run = run_node_tests(&root, T, 10_000).unwrap();
        assert!(run.truncated);
        assert!(run.output.len() <= 10_000 + 200, "output length: {}", run.output.len());
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn a_hanging_test_is_killed_at_the_timeout() {
        let root = fresh_dir("hang");
        put(
            &root,
            "hang.test.js",
            "test(\"hang\", () => { fs.writeFileSync(\"pid.txt\", String(process.pid)); setInterval(() => {}, 1000); return new Promise(() => {}); });",
        );
        let started = std::time::Instant::now();
        let err = run_node_tests(&root, Duration::from_millis(1500), 50_000).unwrap_err();
        assert!(err.contains("timed out"), "error: {err}");
        assert!(started.elapsed() < Duration::from_secs(10));
        std::thread::sleep(Duration::from_millis(300));
        let pid = std::fs::read_to_string(root.join("pid.txt")).expect("the test must have started");
        let alive = std::process::Command::new("kill").args(["-0", pid.trim()]).status().unwrap().success();
        assert!(!alive, "the hung node process {pid} is still running");
        let _ = std::fs::remove_dir_all(&root);
    }
}

#[cfg(test)]
mod tool_definition_tests {
    use super::*;
    use crate::agent::{RUN_TESTS, WRITE_FILE};

    #[test]
    fn write_file_definition_names_the_tool_and_requires_path_and_content() {
        let d = write_file_tool_definition();
        assert_eq!(d["type"], "function");
        assert_eq!(d["function"]["name"], WRITE_FILE);
        assert_eq!(d["function"]["parameters"]["properties"]["path"]["type"], "string");
        assert_eq!(d["function"]["parameters"]["properties"]["content"]["type"], "string");
        assert_eq!(d["function"]["parameters"]["required"], serde_json::json!(["path", "content"]));
    }

    #[test]
    fn write_file_description_says_relative_and_sandbox() {
        let d = write_file_tool_definition();
        let text = d["function"]["description"].as_str().unwrap().to_lowercase();
        assert!(text.contains("relative"), "{text}");
        assert!(text.contains("sandbox"), "{text}");
    }

    #[test]
    fn run_tests_definition_takes_no_arguments() {
        let d = run_tests_tool_definition();
        assert_eq!(d["type"], "function");
        assert_eq!(d["function"]["name"], RUN_TESTS);
        assert_eq!(d["function"]["parameters"]["type"], "object");
        assert_eq!(d["function"]["parameters"]["properties"], serde_json::json!({}));
    }

    #[test]
    fn run_tests_description_names_the_test_file_convention() {
        let d = run_tests_tool_definition();
        let text = d["function"]["description"].as_str().unwrap();
        assert!(text.contains("*.test.js"), "{text}");
        assert!(text.contains("node:test"), "{text}");
    }
}
