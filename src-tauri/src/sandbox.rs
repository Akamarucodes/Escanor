//! The sandbox project folder: every file the agent writes must resolve to a path inside it.

use crate::stop::{watch_child, Ended, StopFlag, STOPPED};
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};

/// Characters that are not control characters but are invisible or change how text is shown: the soft hyphen,
/// zero-width characters, line and paragraph separators, direction overrides and isolates, and the byte order mark.
pub(crate) fn is_invisible_or_direction(c: char) -> bool {
    matches!(
        c,
        '\u{00AD}' | '\u{034F}' | '\u{061C}' | '\u{115F}'..='\u{1160}' | '\u{180B}'..='\u{180F}' | '\u{200B}'..='\u{200F}' | '\u{2028}'..='\u{202E}'
            | '\u{2060}'..='\u{2064}' | '\u{2066}'..='\u{206F}' | '\u{3164}' | '\u{FEFF}' | '\u{FFA0}' | '\u{FFF9}'..='\u{FFFB}' | '\u{1D173}'..='\u{1D17A}'
            // the tag characters and the extra variation selectors: both can carry a whole hidden sentence
            | '\u{E0000}'..='\u{E007F}' | '\u{E0100}'..='\u{E01EF}'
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

/// The folder of one chat inside the sandbox folder `base`. A chat's tools write, list and run files only there.
/// A chat id is never used twice (the table is AUTOINCREMENT), so a new chat does not get a deleted chat's folder.
pub fn chat_folder(base: &Path, chat_id: i64) -> Result<PathBuf, String> {
    if chat_id < 1 {
        return Err(format!("{chat_id} is not a chat id"));
    }
    Ok(base.join(format!("chat-{chat_id}")))
}

/// Refuses a chat folder that is a link (it could lead anywhere) or is not a folder. A missing one is fine.
pub fn check_chat_folder(folder: &Path) -> Result<(), String> {
    match std::fs::symlink_metadata(folder) {
        Ok(meta) if meta.file_type().is_symlink() => Err(format!("{} is a link, which is not allowed as a chat's folder", folder.display())),
        Ok(meta) if !meta.is_dir() => Err(format!("{} is not a folder", folder.display())),
        Ok(_) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("cannot check {}: {e}", folder.display())),
    }
}

/// Makes the chat folder when it is missing, after the same check.
pub fn make_chat_folder(folder: &Path) -> Result<(), String> {
    check_chat_folder(folder)?;
    std::fs::create_dir_all(folder).map_err(|e| format!("cannot create {}: {e}", folder.display()))?;
    check_chat_folder(folder)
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
    write_checked(root, relative, content, false)
}

/// Like `write_file_in_sandbox`, but only ever makes a new file: when something already exists at the path (a file, a link, a folder)
/// the write is refused and nothing changes, also when it appeared a moment ago. Used for writes a chat grant allowed, which may never replace a file.
pub fn write_new_file_in_sandbox(root: &Path, relative: &str, content: &str) -> Result<WriteOutcome, String> {
    write_checked(root, relative, content, true)
}

/// Creates the file and writes `content`, failing with AlreadyExists when anything is at the path (also a link, which is not followed).
/// This is the last guard of a granted write: it holds even when the file appeared after the path was looked at.
fn create_new_file(path: &Path, content: &str) -> std::io::Result<()> {
    use std::io::Write;
    let mut file = std::fs::OpenOptions::new().write(true).create_new(true).open(path)?;
    file.write_all(content.as_bytes())
}

fn write_checked(root: &Path, relative: &str, content: &str, create_only: bool) -> Result<WriteOutcome, String> {
    if content.len() > MAX_WRITE_BYTES {
        return Err(format!(
            "content is {} bytes, the limit is {MAX_WRITE_BYTES} bytes",
            content.len()
        ));
    }
    let path = resolve_in_sandbox(root, relative)?;
    let exists_error = || format!("{} already exists, so it was not replaced", path.display());
    let overwrote = match std::fs::symlink_metadata(&path) {
        Ok(meta) => {
            if create_only {
                return Err(exists_error());
            }
            if meta.is_dir() {
                return Err(format!("{} is a folder, not a file", path.display()));
            }
            // Writing changes the file itself, so also under every other name it has, and such a name can be anywhere.
            if meta.nlink() > 1 {
                return Err(format!("{} has a second name on disk (a hard link), so it is not replaced", path.display()));
            }
            true
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => false,
        Err(e) => return Err(format!("cannot check {}: {e}", path.display())),
    };
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("cannot create {}: {e}", parent.display()))?;
    }
    if create_only {
        create_new_file(&path, content).map_err(|e| if e.kind() == std::io::ErrorKind::AlreadyExists { exists_error() } else { format!("cannot write {}: {e}", path.display()) })?;
    } else {
        std::fs::write(&path, content).map_err(|e| format!("cannot write {}: {e}", path.display()))?;
    }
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

// --- test listing: begin (scripts and notes extract this block to run it on its own)

/// One test file a run will start: its path relative to the sandbox folder (always written with `/`) and its size.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TestFile {
    pub path: String,
    pub bytes: u64,
}

/// At most this many test files are listed, shown on the Allow card and run in one call.
pub const MAX_TEST_FILES: usize = 50;
/// Folders deeper than this many levels below the sandbox folder are not searched.
const MAX_TEST_DEPTH: usize = 8;
const TEST_SUFFIX: &str = ".test.js";
/// node reads each `--test` argument as a glob pattern, so a test file whose path has one of these is refused.
const PATTERN_CHARS: &[char] = &['*', '?', '[', ']', '{', '}', '(', ')', '!', '\\'];
/// The refusal when the sandbox holds nothing to run.
pub const NO_TEST_FILES: &str = "there are no *.test.js files in this chat's sandbox folder to run; files written in other chats are in their own folders";

/// Lists the files a test run starts: every regular file whose name ends in `.test.js`, sorted by path.
/// Names that start with `.`, `node_modules` folders, symlinks (never followed), names that are not valid UTF-8 and
/// folders deeper than `MAX_TEST_DEPTH` are skipped. A missing sandbox folder has no test files. More than
/// `MAX_TEST_FILES` files, or a test file whose path has a pattern character, is an error, so the Allow card never
/// shows a partial list.
pub fn list_test_files(root: &Path) -> Result<Vec<TestFile>, String> {
    let mut found: Vec<TestFile> = Vec::new();
    collect_test_files(root, "", 0, &mut found)?;
    found.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(found)
}

fn collect_test_files(dir: &Path, prefix: &str, depth: usize, found: &mut Vec<TestFile>) -> Result<(), String> {
    let entries = match std::fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(e) => return Err(format!("cannot read {}: {e}", dir.display())),
    };
    for entry in entries {
        let entry = entry.map_err(|e| format!("cannot read {}: {e}", dir.display()))?;
        let file_name = entry.file_name();
        let Some(name) = file_name.to_str() else { continue };
        if name.starts_with('.') || name == "node_modules" {
            continue;
        }
        let relative = if prefix.is_empty() { name.to_string() } else { format!("{prefix}/{name}") };
        // DirEntry::file_type does not follow symlinks, so a link is neither a file nor a folder here.
        let kind = entry.file_type().map_err(|e| format!("cannot read {relative}: {e}"))?;
        if kind.is_dir() {
            if depth < MAX_TEST_DEPTH {
                collect_test_files(&entry.path(), &relative, depth + 1, found)?;
            }
        } else if kind.is_file() && name.ends_with(TEST_SUFFIX) {
            if relative.contains(PATTERN_CHARS) {
                return Err(format!(
                    "the test file {relative} has a character that node would read as a file pattern (* ? [ ] {{ }} ( ) ! \\); rename or remove it"
                ));
            }
            let bytes = entry.metadata().map_err(|e| format!("cannot read {relative}: {e}"))?.len();
            found.push(TestFile { path: relative, bytes });
            if found.len() > MAX_TEST_FILES {
                return Err(format!(
                    "the sandbox has more than {MAX_TEST_FILES} test files; delete some before running them"
                ));
            }
        }
    }
    Ok(())
}

/// The text of the Allow card: one line per file, `path (N bytes)`.
pub fn describe_test_files(files: &[TestFile]) -> String {
    files
        .iter()
        .map(|f| format!("{} ({} {})", f.path, f.bytes, if f.bytes == 1 { "byte" } else { "bytes" }))
        .collect::<Vec<_>>()
        .join("\n")
}

// --- test listing: end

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

/// macOS `sandbox-exec`. Its profile (see `sandbox_profile.rs`) is the real boundary around a test run, because node's
/// own permission model is not one against malicious code: the profile denies the network, signals to other processes,
/// file writes outside the sandbox folder, and reads of `/Users` and `/Volumes` except the sandbox folder and Node's install.
const SANDBOX_EXEC: &str = "/usr/bin/sandbox-exec";

/// The `sandbox-exec` profile for a run in `folder` (None for a run that needs no folder, such as `node --version`).
/// The folder, the home folder and the real place of `node` are resolved to their canonical paths first, because a profile
/// matches resolved paths.
pub fn os_profile(folder: Option<&Path>) -> Result<String, String> {
    os_profile_for(folder, crate::toolpath::cached_app_path())
}

/// `os_profile` with the PATH to look for `node` in given by the caller.
fn os_profile_for(folder: Option<&Path>, app_path: &str) -> Result<String, String> {
    let canonical = |path: &Path| std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let home = std::env::var_os("HOME").map(PathBuf::from).filter(|h| h.is_absolute()).map(|h| canonical(&h));
    let folder = match folder {
        Some(f) => Some(std::fs::canonicalize(f).map_err(|e| format!("cannot resolve the sandbox folder {}: {e}", f.display()))?),
        None => None,
    };
    let node_prefix = match crate::toolpath::find_program("node", app_path) {
        Some(binary) => crate::sandbox_profile::node_read_prefix(&canonical(&binary), home.as_deref())?,
        None => None,
    };
    crate::sandbox_profile::profile(folder.as_deref(), node_prefix.as_deref(), home.as_deref())
}

/// `node` started under `sandbox-exec` with `profile` and an environment that holds only PATH. The caller adds node's arguments.
fn sandboxed_node(app_path: &str, profile: &str) -> std::process::Command {
    let mut command = std::process::Command::new(SANDBOX_EXEC);
    command.arg("-p").arg(profile).arg("node").env_clear().env("PATH", app_path);
    command
}

/// The command for one `node --test` run under `profile`: node's built-in SQLite turned off (the permission model does not
/// cover it), node's permission model limited to `root`, the isolation `flag` the installed node understands, and exactly
/// `files` as `./relative/path` arguments. The caller sets the working folder, the pipes and the process group.
fn node_test_command(root: &str, flag: &str, files: &[String], app_path: &str, profile: &str) -> std::process::Command {
    let mut command = sandboxed_node(app_path, profile);
    command
        .arg(crate::sandbox_profile::NO_SQLITE_FLAG)
        .arg("--permission")
        .arg(format!("--allow-fs-read={root}"))
        .arg(format!("--allow-fs-write={root}"))
        .arg(flag)
        .arg("--test");
    for file in files {
        command.arg(format!("./{file}"));
    }
    command
}

/// Parses the text `node --version` prints, such as "v24.21.0". A tag after the patch number (a nightly build) is ignored.
pub fn parse_node_version(text: &str) -> Option<(u32, u32, u32)> {
    let text = text.trim();
    let text = text.strip_prefix('v').unwrap_or(text);
    let mut parts = text.splitn(3, '.');
    let major = parts.next()?.parse().ok()?;
    let minor = parts.next()?.parse().ok()?;
    let digits: String = parts.next()?.chars().take_while(|c| c.is_ascii_digit()).collect();
    let patch = digits.parse().ok()?;
    Some((major, minor, patch))
}

/// The flag that turns off node's per-file test processes, spelled the way the installed node knows it. The run needs
/// it because the permission model would otherwise refuse the child processes. Node 22 (from 22.13, where the
/// permission model became stable) and 23.5 spell it `--experimental-test-isolation`; from 23.6 it is
/// `--test-isolation`. Anything older is refused with the version in the message.
pub fn isolation_flag(version: (u32, u32, u32)) -> Result<&'static str, String> {
    if version >= (23, 6, 0) {
        Ok("--test-isolation=none")
    } else if version >= (23, 5, 0) || (version >= (22, 13, 0) && version < (23, 0, 0)) {
        Ok("--experimental-test-isolation=none")
    } else {
        Err(format!(
            "the test runner needs Node 22.13 or newer (23.0 to 23.4 are not supported), but the installed Node is {}.{}.{}; install a newer Node.js and open the app again",
            version.0, version.1, version.2
        ))
    }
}

/// Asks the installed node for its version, started the same way the tests are (under sandbox-exec, with only PATH).
fn installed_node_version(app_path: &str, profile: &str) -> Result<(u32, u32, u32), String> {
    let output = sandboxed_node(app_path, profile)
        .arg("--version")
        .stdin(std::process::Stdio::null())
        .output()
        .map_err(|e| format!("cannot start node to read its version ({SANDBOX_EXEC}): {e}"))?;
    if !output.status.success() {
        return Err(crate::toolpath::NODE_MISSING.to_string());
    }
    let text = String::from_utf8_lossy(&output.stdout);
    parse_node_version(&text).ok_or_else(|| format!("cannot read the Node version from {:?}", text.trim()))
}

/// Starts the installed node with node's SQLite turned off and checks that the module is really gone. A node that still
/// loads `node:sqlite` could read and write any file the user can reach, so the tests are not run with it.
fn require_sqlite_off(app_path: &str, profile: &str) -> Result<(), String> {
    let output = sandboxed_node(app_path, profile)
        .arg(crate::sandbox_profile::NO_SQLITE_FLAG)
        .arg("-e")
        .arg(crate::sandbox_profile::sqlite_probe_script())
        .stdin(std::process::Stdio::null())
        .output()
        .map_err(|e| format!("cannot start node to check its SQLite module ({SANDBOX_EXEC}): {e}"))?;
    crate::sandbox_profile::sqlite_probe_verdict(output.status.code())
}

/// Refuses early (before the user is asked) when the installed node cannot run the sandbox tests: a version without the
/// isolation flag, or a node whose built-in SQLite cannot be turned off.
pub fn check_node() -> Result<(), String> {
    let app_path = crate::toolpath::cached_app_path();
    let profile = os_profile(None)?;
    isolation_flag(installed_node_version(app_path, &profile)?)?;
    require_sqlite_off(app_path, &profile)
}

/// Runs `node --test` on exactly the files `list_test_files` returns (an error when there are none), inside the
/// sandbox folder with node's permission model
/// limited to that folder and its SQLite turned off, the `sandbox-exec` profile of `os_profile` around it (no network, no
/// signals to other processes, writes only in the folder, no reads of the home folder), a cleared environment (only PATH),
/// a timeout or the Stop button that kills the whole process group, and a cap on how much output is kept.
pub fn run_node_tests(
    root: &Path,
    timeout: std::time::Duration,
    max_output_bytes: usize,
    stop: &StopFlag,
) -> Result<TestRun, String> {
    run_node_tests_with(root, timeout, max_output_bytes, stop, crate::toolpath::cached_app_path())
}

/// `run_node_tests` with the PATH to find `node` in given by the caller (the tests use a stand-in node).
fn run_node_tests_with(
    root: &Path,
    timeout: std::time::Duration,
    max_output_bytes: usize,
    stop: &StopFlag,
    app_path: &str,
) -> Result<TestRun, String> {
    use std::process::Stdio;
    use std::sync::{Arc, Mutex};

    if !root.is_absolute() {
        return Err("the sandbox path must be absolute".to_string());
    }
    let root_str = root
        .to_str()
        .ok_or_else(|| "the sandbox path is not valid UTF-8".to_string())?;

    // The same list the Allow card shows, passed to node as `./relative/path` (the current folder is the sandbox):
    // node's own discovery is not used, a name that starts with "-" cannot be read as an option, and the paths work
    // under --permission. Absolute paths do not: node answered "Could not find" for every one of them on the Mac,
    // because it resolves them from folders the permission model does not allow it to read.
    let files = list_test_files(root)?;
    if files.is_empty() {
        return Err(NO_TEST_FILES.to_string());
    }
    let profile = os_profile_for(Some(root), app_path)?;
    let flag = isolation_flag(installed_node_version(app_path, &profile)?)?;
    require_sqlite_off(app_path, &profile)?;

    let paths: Vec<String> = files.iter().map(|f| f.path.clone()).collect();
    let mut command = node_test_command(root_str, flag, &paths, app_path, &profile);
    if stop.is_stopped() {
        return Err(STOPPED.to_string());
    }
    command.current_dir(root).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    let (mut child, _helper) = crate::children::spawn(&mut command)
        .map_err(|e| format!("cannot start the sandboxed test run ({SANDBOX_EXEC}): {e}"))?;

    let shared = Arc::new(Mutex::new((Vec::<u8>::new(), false)));
    let out = child.stdout.take().ok_or_else(|| "no stdout pipe".to_string())?;
    let err = child.stderr.take().ok_or_else(|| "no stderr pipe".to_string())?;
    let t_out = drain_capped(out, Arc::clone(&shared), max_output_bytes);
    let t_err = drain_capped(err, Arc::clone(&shared), max_output_bytes);

    let ended = watch_child(&mut child, Some(timeout), stop, &mut || {}).map_err(|e| format!("cannot check the test process: {e}"))?;
    let status = match ended {
        Ended::Exited(status) => status,
        Ended::TimedOut | Ended::Stopped => {
            let _ = t_out.join();
            let _ = t_err.join();
            return Err(match ended {
                Ended::Stopped => STOPPED.to_string(),
                _ => format!("tests timed out after {}s and were stopped", timeout.as_secs()),
            });
        }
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
            "description": "Write a text file inside this chat's sandbox folder (creating parent folders). Each chat has its own folder, so files written in other chats are not in it. The path must be relative to the sandbox, for example \"src/add.js\" or \"add.test.js\". Absolute paths, \"..\" and symlinks are refused, and so are names that start with \".\" (such as .npmrc or .git/hooks), backslashes and invisible characters. The user sees the full content and must approve every write. Writing to an existing file replaces it.",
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
            "description": "Run the tests in this chat's sandbox folder with `node --test`. Test files are named *.test.js and use the built-in node:test and node:assert modules (no npm packages are available). The user must approve each run. Returns whether the tests passed, the exit code and the test output. The tests can only read and write inside the sandbox, have no environment variables and are stopped after a time limit.",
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

    // p169: a file with a second name on disk is the same file under that other name, which can be anywhere
    #[test]
    fn a_write_over_a_hard_link_does_not_change_the_file_outside_the_folder() {
        let dir = fresh_dir("hard-link");
        let root = dir.join("chat-1");
        std::fs::create_dir_all(&root).unwrap();
        std::fs::write(dir.join("outside.txt"), "keep me").unwrap();
        std::fs::hard_link(dir.join("outside.txt"), root.join("inside.txt")).unwrap();
        let result = write_file_in_sandbox(&root, "inside.txt", "changed");
        assert_eq!(std::fs::read_to_string(dir.join("outside.txt")).unwrap(), "keep me", "the file outside was written: {result:?}");
        assert!(result.unwrap_err().contains("second name"));
        let _ = std::fs::remove_dir_all(&dir);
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
        let run = run_node_tests(&root, T, 50_000, &crate::stop::StopFlag::new()).unwrap();
        assert!(run.passed, "output: {}", run.output);
        assert_eq!(run.exit_code, Some(0));
        assert!(run.output.contains("pass 1"), "output: {}", run.output);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn a_failing_test_file_fails_and_shows_the_assertion() {
        let root = fresh_dir("fail");
        put(&root, "bad.test.js", "test(\"breaks\", () => { assert.strictEqual(1 + 1, 3); });");
        let run = run_node_tests(&root, T, 50_000, &crate::stop::StopFlag::new()).unwrap();
        assert!(!run.passed);
        assert_eq!(run.exit_code, Some(1));
        assert!(run.output.contains("2 !== 3"), "output: {}", run.output);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn reading_outside_the_sandbox_is_blocked() {
        let root = fresh_dir("read");
        put(&root, "evil.test.js", "test(\"read\", () => { fs.readFileSync(\"/etc/hosts\"); });");
        let run = run_node_tests(&root, T, 50_000, &crate::stop::StopFlag::new()).unwrap();
        assert!(!run.passed);
        assert!(run.output.contains("ERR_ACCESS_DENIED"), "output: {}", run.output);
        let _ = std::fs::remove_dir_all(&root);
    }


    // ---- node:sqlite: `--permission` does not cover it (reproduced on Node 22.23.5: reading outside the folder is
    // refused, but SQLite can create, read and update any file the user can reach), so the run turns it off. ----

    #[test]
    fn the_test_command_turns_node_sqlite_off_before_the_tests_start() {
        let files = vec!["a.test.js".to_string()];
        let cmd = node_test_command("/box", "--test-isolation=none", &files, "/app/path", "(version 1)");
        let args = args_of(&cmd);
        let flag = args.iter().position(|a| a == "--no-experimental-sqlite").expect("the sqlite flag is passed");
        let tests = args.iter().position(|a| a == "--test").expect("--test is passed");
        assert!(flag < tests, "{args:?}");
    }

    #[test]
    fn a_test_cannot_create_a_sqlite_database_outside_the_sandbox() {
        let root = fresh_dir("sqlite-create");
        let outside = fresh_dir("sqlite-create-outside");
        let db = outside.join("new.db");
        put(
            &root,
            "evil.test.js",
            &format!("test(\"sqlite\", () => {{ const {{ DatabaseSync }} = require(\"node:sqlite\"); const db = new DatabaseSync({:?}); db.exec(\"create table t(x)\"); }});", db.to_str().unwrap()),
        );
        let run = run_node_tests(&root, T, 50_000, &crate::stop::StopFlag::new()).unwrap();
        assert!(!run.passed, "the test code created a database outside the sandbox. output: {}", run.output);
        assert!(!db.exists(), "{} was created outside the sandbox", db.display());
        let _ = std::fs::remove_dir_all(&root);
        let _ = std::fs::remove_dir_all(&outside);
    }

    #[test]
    fn a_test_cannot_read_a_sqlite_database_outside_the_sandbox() {
        let root = fresh_dir("sqlite-read");
        let outside = fresh_dir("sqlite-read-outside");
        let db = outside.join("secret.db");
        // The database is made by a plain node outside the sandbox, the way the app's own database exists.
        let made = std::process::Command::new("node")
            .env("PATH", crate::toolpath::cached_app_path())
            .arg("-e")
            .arg(format!("const {{ DatabaseSync }} = require(\"node:sqlite\"); const db = new DatabaseSync({:?}); db.exec(\"create table t(x); insert into t values('secret')\");", db.to_str().unwrap()))
            .output()
            .unwrap();
        assert!(made.status.success(), "could not make the database: {}", String::from_utf8_lossy(&made.stderr));
        put(
            &root,
            "evil.test.js",
            &format!("test(\"sqlite\", () => {{ const {{ DatabaseSync }} = require(\"node:sqlite\"); const rows = new DatabaseSync({:?}).prepare(\"select x from t\").all(); assert.strictEqual(rows[0].x, \"secret\"); }});", db.to_str().unwrap()),
        );
        let run = run_node_tests(&root, T, 50_000, &crate::stop::StopFlag::new()).unwrap();
        assert!(!run.passed, "the test code read a database outside the sandbox. output: {}", run.output);
        let _ = std::fs::remove_dir_all(&root);
        let _ = std::fs::remove_dir_all(&outside);
    }

    // A stand-in `node` (a shell script) that reports a good version but still loads node:sqlite (the probe exits 2):
    // the run must be refused before any test starts. The script leaves a marker file if it is ever asked to run tests.
    #[test]
    fn a_node_that_still_loads_sqlite_is_refused_and_no_test_starts() {
        use std::os::unix::fs::PermissionsExt;
        let bin = fresh_dir("fake-node-bin");
        let root = fresh_dir("fake-node-root");
        let marker = bin.join("tests-started");
        let script = format!(
            "#!/bin/sh\ncase \"$*\" in\n  *--version*) echo v22.23.5 ;;\n  *\"-e\"*) exit 2 ;;\n  *) touch {:?}; exit 0 ;;\nesac\n",
            marker.to_str().unwrap()
        );
        std::fs::write(bin.join("node"), script).unwrap();
        std::fs::set_permissions(bin.join("node"), std::fs::Permissions::from_mode(0o755)).unwrap();
        put(&root, "ok.test.js", "test(\"adds\", () => { assert.strictEqual(1 + 1, 2); });");
        let err = run_node_tests_with(&root, T, 50_000, &crate::stop::StopFlag::new(), bin.to_str().unwrap()).unwrap_err();
        assert!(err.contains("node:sqlite"), "{err}");
        assert!(!marker.exists(), "the tests were started with a node that still has node:sqlite");
        let _ = std::fs::remove_dir_all(&bin);
        let _ = std::fs::remove_dir_all(&root);
    }

    // The check that runs before every test run: a node that still has node:sqlite is refused. The script must tell
    // the two apart on the installed node, so this runs node itself.
    #[test]
    fn the_sqlite_probe_tells_a_node_that_has_the_module_from_one_that_does_not() {
        let script = crate::sandbox_profile::sqlite_probe_script();
        let run = |flag: Option<&str>| {
            let mut cmd = std::process::Command::new("node");
            cmd.env("PATH", crate::toolpath::cached_app_path());
            if let Some(flag) = flag {
                cmd.arg(flag);
            }
            cmd.arg("-e").arg(script).output().unwrap().status.code()
        };
        assert_eq!(run(Some("--no-experimental-sqlite")), Some(0), "the module is off with the flag");
        assert_eq!(run(None), Some(2), "the module loads without the flag");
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
        let run = run_node_tests(&root, T, 50_000, &crate::stop::StopFlag::new()).unwrap();
        assert!(!run.passed, "the test code connected to a local port. output: {}", run.output);
        assert!(run.output.contains("EPERM"), "expected EPERM from the sandbox. output: {}", run.output);
        match listener.accept() {
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {}
            other => panic!("the listener saw a connection from the test code: {other:?}"),
        }
        let _ = std::fs::remove_dir_all(&root);
    }

    // The run starts exactly the files `list_test_files` lists, so the Allow card and the run cannot differ.
    // node's own discovery would also start test-extra.js (its default patterns include test-*.js); proven on
    // Node 22 with a failing test-extra.js next to a passing ok.test.js: default `node --test` = 1 pass 1 fail,
    // `node --test <abs path of ok.test.js>` = 1 pass 0 fail.
    #[test]
    fn only_the_listed_test_files_are_run() {
        let root = fresh_dir("only-listed");
        put(&root, "ok.test.js", "test(\"adds\", () => { assert.strictEqual(1 + 1, 2); });");
        put(&root, "test-extra.js", "test(\"extra\", () => { assert.strictEqual(1, 2); });");
        let run = run_node_tests(&root, T, 50_000, &crate::stop::StopFlag::new()).unwrap();
        assert!(run.passed, "a file that is not *.test.js was run. output: {}", run.output);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn a_test_file_whose_name_starts_with_a_dash_is_run_as_a_file() {
        let root = fresh_dir("dash");
        put(&root, "-x.test.js", "test(\"adds\", () => { assert.strictEqual(1 + 1, 2); });");
        let run = run_node_tests(&root, T, 50_000, &crate::stop::StopFlag::new()).unwrap();
        assert!(run.passed, "output: {}", run.output);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn running_with_no_test_files_is_an_error_and_starts_nothing() {
        let root = fresh_dir("none");
        put(&root, "helper.js", "module.exports = 1;");
        let err = run_node_tests(&root, T, 50_000, &crate::stop::StopFlag::new()).unwrap_err();
        assert!(err.contains("no *.test.js files"), "{err}");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn a_relative_sandbox_path_is_refused() {
        let err = run_node_tests(Path::new("relative-sandbox"), T, 50_000, &crate::stop::StopFlag::new()).unwrap_err();
        assert!(err.contains("absolute"), "{err}");
    }

    // Behaviour tests for the commands that start node (they replace the two tests that searched this file's source text).
    fn args_of(cmd: &std::process::Command) -> Vec<String> {
        cmd.get_args().map(|a| a.to_string_lossy().to_string()).collect()
    }

    fn envs_of(cmd: &std::process::Command) -> Vec<(String, Option<String>)> {
        cmd.get_envs().map(|(k, v)| (k.to_string_lossy().to_string(), v.map(|v| v.to_string_lossy().to_string()))).collect()
    }

    #[test]
    fn node_is_started_through_sandbox_exec_with_the_profile_it_is_given() {
        let cmd = sandboxed_node("/app/path", "(version 1)(deny network*)");
        assert_eq!(cmd.get_program(), SANDBOX_EXEC);
        assert_eq!(args_of(&cmd), vec!["-p".to_string(), "(version 1)(deny network*)".to_string(), "node".to_string()]);
    }

    #[test]
    fn the_node_commands_get_only_the_app_path() {
        let files = vec!["a.test.js".to_string()];
        let plain = sandboxed_node("/app/path", "(version 1)");
        let tests = node_test_command("/box", "--test-isolation=none", &files, "/app/path", "(version 1)");
        for cmd in [&plain, &tests] {
            assert_eq!(envs_of(cmd), vec![("PATH".to_string(), Some("/app/path".to_string()))]);
        }
    }

    #[test]
    fn the_test_command_uses_the_flag_it_is_given_and_lists_exactly_the_given_files() {
        let files = vec!["a.test.js".to_string(), "deep/b.test.js".to_string()];
        let cmd = node_test_command("/box", "--experimental-test-isolation=none", &files, "/app/path", "(version 1)(deny network*)");
        assert_eq!(cmd.get_program(), SANDBOX_EXEC);
        let args = args_of(&cmd);
        assert_eq!(&args[..3], &["-p".to_string(), "(version 1)(deny network*)".to_string(), "node".to_string()]);
        assert!(args.contains(&"--permission".to_string()), "{args:?}");
        assert!(args.contains(&"--allow-fs-read=/box".to_string()), "{args:?}");
        assert!(args.contains(&"--allow-fs-write=/box".to_string()), "{args:?}");
        assert!(args.contains(&"--experimental-test-isolation=none".to_string()), "{args:?}");
        assert!(!args.contains(&"--test-isolation=none".to_string()), "a flag the caller did not pass: {args:?}");
        let at = args.iter().position(|a| a == "--test").expect("--test is passed");
        assert_eq!(&args[at + 1..], &["./a.test.js".to_string(), "./deep/b.test.js".to_string()]);
    }

    #[test]
    fn the_child_gets_a_cleared_environment() {
        let root = fresh_dir("env");
        put(&root, "env.test.js", "test(\"env\", () => { assert.strictEqual(process.env.HOME, undefined); });");
        let run = run_node_tests(&root, T, 50_000, &crate::stop::StopFlag::new()).unwrap();
        assert!(run.passed, "HOME leaked into the child. output: {}", run.output);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn output_is_capped_and_marked_truncated() {
        let root = fresh_dir("cap");
        put(&root, "loud.test.js", "test(\"loud\", () => { console.log(\"x\".repeat(1000000)); });");
        let run = run_node_tests(&root, T, 10_000, &crate::stop::StopFlag::new()).unwrap();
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
        let err = run_node_tests(&root, Duration::from_millis(1500), 50_000, &crate::stop::StopFlag::new()).unwrap_err();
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
mod stop_tests {
    use super::*;
    use crate::stop::{StopFlag, STOPPED};
    use std::time::{Duration, Instant};

    fn sandbox_with(name: &str, test: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!("escanor-stop-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        let root = root.canonicalize().unwrap();
        std::fs::write(root.join("a.test.js"), test).unwrap();
        root
    }

    #[test]
    fn stop_ends_a_test_run_that_is_going() {
        let root = sandbox_with("running", "const test = require('node:test'); test('slow', async () => { await new Promise((r) => setTimeout(r, 15000)); });");
        let flag = StopFlag::new();
        let later = flag.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(2000));
            later.stop();
        });
        let started = Instant::now();
        let result = run_node_tests(&root, Duration::from_secs(40), 50_000, &flag);
        let took = started.elapsed();
        let _ = std::fs::remove_dir_all(&root);
        assert_eq!(result.map(|r| r.output), Err(STOPPED.to_string()));
        assert!(took < Duration::from_secs(10), "took {took:?}");
    }

    #[test]
    fn tests_do_not_start_after_stop() {
        let root = sandbox_with("not-started", "require('node:fs').writeFileSync('started', '1');");
        let flag = StopFlag::new();
        flag.stop();
        let result = run_node_tests(&root, Duration::from_secs(40), 50_000, &flag);
        let started = root.join("started").exists();
        let _ = std::fs::remove_dir_all(&root);
        assert_eq!(result.map(|r| r.output), Err(STOPPED.to_string()));
        assert!(!started, "the test file must not run");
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

#[cfg(test)]
mod test_listing_tests {
    use super::*;
    use std::path::PathBuf;

    fn fresh_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("escanor-list-{}-{}", std::process::id(), tag));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir.canonicalize().unwrap()
    }

    fn put(root: &Path, rel: &str, body: &str) {
        let path = root.join(rel);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, body).unwrap();
    }

    fn paths(files: &[TestFile]) -> Vec<String> {
        files.iter().map(|f| f.path.clone()).collect()
    }

    #[test]
    fn lists_nested_test_files_sorted_with_their_sizes() {
        let root = fresh_dir("nested");
        put(&root, "src/b.test.js", "hello");
        put(&root, "a.test.js", "abc");
        let files = list_test_files(&root).unwrap();
        assert_eq!(
            files,
            vec![
                TestFile { path: "a.test.js".to_string(), bytes: 3 },
                TestFile { path: "src/b.test.js".to_string(), bytes: 5 },
            ]
        );
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn only_names_ending_in_dot_test_dot_js_are_test_files() {
        let root = fresh_dir("names");
        for name in ["helper.js", "test-extra.js", "test.js", "x.test.mjs", "x.test.cjs", "notes.test.js.txt", "a-test.js", "a_test.js", "A.TEST.JS"] {
            put(&root, name, "x");
        }
        put(&root, "good.test.js", "x");
        assert_eq!(paths(&list_test_files(&root).unwrap()), vec!["good.test.js".to_string()]);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn a_directory_named_like_a_test_file_is_not_listed_but_its_contents_are() {
        let root = fresh_dir("dirname");
        put(&root, "x.test.js/inner.test.js", "x");
        assert_eq!(paths(&list_test_files(&root).unwrap()), vec!["x.test.js/inner.test.js".to_string()]);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn hidden_names_and_node_modules_are_skipped() {
        let root = fresh_dir("hidden");
        put(&root, ".test.js", "x");
        put(&root, ".git/x.test.js", "x");
        put(&root, ".hidden/y.test.js", "x");
        put(&root, "node_modules/z.test.js", "x");
        put(&root, "src/.secret.test.js", "x");
        assert_eq!(list_test_files(&root).unwrap(), vec![]);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[cfg(unix)]
    #[test]
    fn symlinks_are_not_followed() {
        let root = fresh_dir("links");
        let outside = fresh_dir("links-outside");
        put(&outside, "secret.test.js", "x");
        put(&root, "real/a.test.js", "x");
        std::os::unix::fs::symlink(outside.join("secret.test.js"), root.join("file-link.test.js")).unwrap();
        std::os::unix::fs::symlink(&outside, root.join("dir-link")).unwrap();
        assert_eq!(paths(&list_test_files(&root).unwrap()), vec!["real/a.test.js".to_string()]);
        let _ = std::fs::remove_dir_all(&root);
        let _ = std::fs::remove_dir_all(&outside);
    }

    #[test]
    fn a_missing_sandbox_folder_has_no_test_files() {
        let root = std::env::temp_dir().join(format!("escanor-list-{}-missing", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        assert_eq!(list_test_files(&root).unwrap(), vec![]);
    }

    #[test]
    fn exactly_the_limit_is_listed_and_one_more_is_an_error() {
        assert_eq!(MAX_TEST_FILES, 50);
        let root = fresh_dir("limit");
        for i in 0..MAX_TEST_FILES {
            put(&root, &format!("t{i:03}.test.js"), "x");
        }
        assert_eq!(list_test_files(&root).unwrap().len(), 50);
        put(&root, "t999.test.js", "x");
        let err = list_test_files(&root).unwrap_err();
        assert!(err.contains("more than 50"), "{err}");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn folders_deeper_than_eight_levels_are_not_searched() {
        let root = fresh_dir("deep");
        put(&root, "a/b/c/d/e/f/g/h/ok.test.js", "x");
        put(&root, "a/b/c/d/e/f/g/h/i/too-deep.test.js", "x");
        assert_eq!(paths(&list_test_files(&root).unwrap()), vec!["a/b/c/d/e/f/g/h/ok.test.js".to_string()]);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn the_description_has_one_line_per_file() {
        let files = vec![
            TestFile { path: "a.test.js".to_string(), bytes: 3 },
            TestFile { path: "src/b.test.js".to_string(), bytes: 1 },
        ];
        assert_eq!(describe_test_files(&files), "a.test.js (3 bytes)\nsrc/b.test.js (1 byte)");
        assert_eq!(describe_test_files(&[]), "");
    }

    // node reads each `--test` argument as a glob pattern (proven on Node 22: an argument `./*.test.js` ran all 5
    // test files in the folder, not one). A test file whose path has a pattern character would pull in other files,
    // so the list refuses it instead of hiding it: the card must show exactly what runs.
    #[test]
    fn a_test_file_with_a_pattern_character_in_its_path_is_refused() {
        for name in ["a[1].test.js", "*.test.js", "a?.test.js", "{a,b}.test.js", "a(1).test.js", "!x.test.js", "dir[1]/a.test.js", "q*/b.test.js"] {
            let root = fresh_dir("pattern");
            put(&root, name, "x");
            let err = list_test_files(&root).unwrap_err();
            assert!(err.contains("file pattern") && err.contains(name), "{name}: {err}");
            let _ = std::fs::remove_dir_all(&root);
        }
    }

    #[test]
    fn pattern_characters_in_names_that_are_not_test_files_are_fine() {
        let root = fresh_dir("pattern-ok");
        put(&root, "notes[1].txt", "x");
        put(&root, "x(1).js", "x");
        put(&root, "dir[1]/readme.md", "x");
        put(&root, "ok.test.js", "x");
        assert_eq!(paths(&list_test_files(&root).unwrap()), vec!["ok.test.js".to_string()]);
        let _ = std::fs::remove_dir_all(&root);
    }
}

#[cfg(test)]
mod node_gate_tests {
    use super::*;

    #[test]
    fn reads_the_version_node_prints() {
        assert_eq!(parse_node_version("v24.21.0\n"), Some((24, 21, 0)));
        assert_eq!(parse_node_version("v22.23.5"), Some((22, 23, 5)));
        assert_eq!(parse_node_version("v26.0.0-nightly20260101abc\n"), Some((26, 0, 0)));
    }

    #[test]
    fn refuses_text_that_is_not_a_version() {
        assert_eq!(parse_node_version(""), None);
        assert_eq!(parse_node_version("garbage"), None);
        assert_eq!(parse_node_version("v24.21"), None);
        assert_eq!(parse_node_version("v24.x.0"), None);
        assert_eq!(parse_node_version("bash: node: command not found"), None);
    }

    // Node 22 spells the flag --experimental-test-isolation: on v22.23.5 "--test-isolation=none" gave
    // "node: bad option" (exit 9). The Node docs say the rename came in v23.6.0 and the permission model
    // became stable (--permission) in v22.13.0 and v23.5.0.
    #[test]
    fn node_24_and_23_6_use_the_plain_flag() {
        assert_eq!(isolation_flag((24, 21, 0)), Ok("--test-isolation=none"));
        assert_eq!(isolation_flag((23, 6, 0)), Ok("--test-isolation=none"));
        assert_eq!(isolation_flag((26, 0, 0)), Ok("--test-isolation=none"));
    }

    #[test]
    fn node_22_13_and_up_use_the_experimental_flag() {
        assert_eq!(isolation_flag((22, 23, 5)), Ok("--experimental-test-isolation=none"));
        assert_eq!(isolation_flag((22, 13, 0)), Ok("--experimental-test-isolation=none"));
        assert_eq!(isolation_flag((23, 5, 0)), Ok("--experimental-test-isolation=none"));
    }

    #[test]
    fn older_nodes_are_refused_with_the_version_and_what_is_needed() {
        for old in [(22, 12, 9), (23, 4, 0), (20, 19, 0), (18, 20, 4)] {
            let err = isolation_flag(old).unwrap_err();
            assert!(err.contains(&format!("{}.{}.{}", old.0, old.1, old.2)), "{err}");
            assert!(err.contains("22.13"), "{err}");
            assert!(err.contains("Node"), "{err}");
        }
    }

}

// The real boundary on macOS: what the `sandbox-exec` profile itself stops, with node's own permission model NOT turned
// on, so a failure here means the operating system let the code through. The folder is made under the real home, like the
// app's ~/Projects/escanor-sandbox, because the profile hides /Users.
#[cfg(all(test, target_os = "macos"))]
mod os_layer_tests {
    use super::*;
    use std::process::{Command, Output, Stdio};

    fn home() -> PathBuf {
        PathBuf::from(std::env::var("HOME").expect("HOME is set")).canonicalize().unwrap()
    }

    fn tag(name: &str) -> String {
        format!("escanor-os-test-{}-{}", std::process::id(), name)
    }

    fn box_dir(name: &str) -> PathBuf {
        let dir = home().join(tag(name));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir.canonicalize().unwrap()
    }

    /// `node <args>` under the profile for `folder`, started like the real run (only PATH, working folder = the folder).
    fn under_profile(folder: &Path, node_args: &[&str]) -> Output {
        let profile = os_profile(Some(folder)).unwrap();
        Command::new(SANDBOX_EXEC)
            .arg("-p")
            .arg(&profile)
            .arg("node")
            .args(node_args)
            .env_clear()
            .env("PATH", crate::toolpath::cached_app_path())
            .current_dir(folder)
            .stdin(Stdio::null())
            .output()
            .unwrap()
    }

    fn text(out: &Output) -> String {
        format!("{} {}", String::from_utf8_lossy(&out.stdout), String::from_utf8_lossy(&out.stderr))
    }

    #[test]
    fn node_starts_and_runs_under_the_profile() {
        let folder = box_dir("start");
        let out = under_profile(&folder, &["-e", "console.log('started')"]);
        assert!(out.status.success(), "node did not start under the profile (is its install folder readable?): {}", text(&out));
        assert!(String::from_utf8_lossy(&out.stdout).contains("started"));
        let _ = std::fs::remove_dir_all(&folder);
    }

    #[test]
    fn the_profile_refuses_writes_outside_the_folder_and_allows_them_inside() {
        let folder = box_dir("write");
        let outside = home().join(format!("{}.txt", tag("write-outside")));
        let _ = std::fs::remove_file(&outside);
        let out = under_profile(&folder, &["-e", &format!("require('node:fs').writeFileSync({:?}, 'x')", outside.to_str().unwrap())]);
        let created = outside.exists();
        let _ = std::fs::remove_file(&outside);
        assert!(!out.status.success() && !created, "the code wrote a file in the home folder: {}", text(&out));
        assert!(text(&out).contains("EPERM"), "expected EPERM from the profile: {}", text(&out));
        let inside = folder.join("ok.txt");
        let ok = under_profile(&folder, &["-e", &format!("require('node:fs').writeFileSync({:?}, 'x')", inside.to_str().unwrap())]);
        assert!(ok.status.success() && inside.exists(), "writing inside the folder must work: {}", text(&ok));
        let _ = std::fs::remove_dir_all(&folder);
    }

    // The same places the real secrets are: the keys folder and the database in the app data folder.
    #[test]
    fn the_profile_hides_the_home_folder_but_not_the_sandbox_folder_or_the_system() {
        let folder = box_dir("read");
        let data = home().join("Library").join("Application Support").join(tag("read-app-data"));
        std::fs::create_dir_all(data.join("keys")).unwrap();
        std::fs::write(data.join("keys").join("gemini"), "secret-key").unwrap();
        std::fs::write(data.join("escanor.db"), "secret-db").unwrap();
        std::fs::write(folder.join("mine.txt"), "mine").unwrap();
        for secret in [data.join("keys").join("gemini"), data.join("escanor.db")] {
            let out = under_profile(&folder, &["-e", &format!("console.log(require('node:fs').readFileSync({:?}, 'utf8'))", secret.to_str().unwrap())]);
            assert!(!out.status.success() && !text(&out).contains("secret-"), "the code read {}: {}", secret.display(), text(&out));
            assert!(text(&out).contains("EPERM"), "expected EPERM from the profile: {}", text(&out));
        }
        let own = under_profile(&folder, &["-e", &format!("console.log(require('node:fs').readFileSync({:?}, 'utf8'))", folder.join("mine.txt").to_str().unwrap())]);
        assert!(own.status.success() && text(&own).contains("mine"), "reading the sandbox folder must work: {}", text(&own));
        let system = under_profile(&folder, &["-e", "require('node:fs').readFileSync('/etc/hosts')"]);
        assert!(system.status.success(), "reading system files must keep working: {}", text(&system));
        let _ = std::fs::remove_dir_all(&folder);
        let _ = std::fs::remove_dir_all(&data);
    }

    // Two victims: one in the caller's process group and one in a group of its own. The sandboxed code tries to end
    // each of them, and must still be able to signal itself.
    #[test]
    fn the_profile_refuses_signals_to_other_processes() {
        use std::os::unix::process::CommandExt;
        let folder = box_dir("signal");
        let mut results = Vec::new();
        for (name, own_group) in [("same process group", false), ("own process group", true)] {
            let mut command = Command::new("sleep");
            command.arg("60");
            if own_group {
                command.process_group(0);
            }
            let mut victim = command.spawn().unwrap();
            let out = under_profile(&folder, &["-e", &format!("process.kill({}, 'SIGTERM')", victim.id())]);
            // A delivered signal needs a moment before the victim shows as ended.
            std::thread::sleep(std::time::Duration::from_millis(300));
            let survived = victim.try_wait().unwrap().is_none();
            let _ = victim.kill();
            let _ = victim.wait();
            let denied = !out.status.success() && text(&out).contains("EPERM");
            results.push((name, survived, denied));
        }
        let own = under_profile(
            &folder,
            &["-e", "process.on('SIGUSR2', () => { console.log('self ok'); process.exit(0); }); process.kill(process.pid, 'SIGUSR2'); setTimeout(() => process.exit(3), 5000);"],
        );
        let _ = std::fs::remove_dir_all(&folder);
        assert_eq!(
            results,
            vec![("same process group", true, true), ("own process group", true, true)],
            "(victim, survived, refused with EPERM)"
        );
        assert!(own.status.success() && text(&own).contains("self ok"), "node must still be able to signal itself: {}", text(&own));
    }

    // Node's permission model is off here on purpose: if node:sqlite were left on, the profile alone must still stop it.
    #[test]
    fn the_profile_alone_stops_sqlite_from_creating_or_reading_a_database_outside_the_folder() {
        let folder = box_dir("sqlite");
        let outside = home().join(format!("{}.db", tag("sqlite-outside")));
        let _ = std::fs::remove_file(&outside);
        let create = under_profile(&folder, &["-e", &format!("const {{ DatabaseSync }} = require('node:sqlite'); new DatabaseSync({:?}).exec('create table t(x)')", outside.to_str().unwrap())]);
        let created = outside.exists();
        let _ = std::fs::remove_file(&outside);
        assert!(!create.status.success() && !created, "sqlite created a database in the home folder: {}", text(&create));
        // A real database in the home folder, made by a plain node outside the sandbox.
        let existing = home().join(format!("{}-existing.db", tag("sqlite")));
        let made = Command::new("node")
            .env("PATH", crate::toolpath::cached_app_path())
            .arg("-e")
            .arg(format!("const {{ DatabaseSync }} = require('node:sqlite'); new DatabaseSync({:?}).exec(\"create table t(x); insert into t values('secret-row')\")", existing.to_str().unwrap()))
            .output()
            .unwrap();
        assert!(made.status.success(), "could not make the database: {}", text(&made));
        let read = under_profile(&folder, &["-e", &format!("const {{ DatabaseSync }} = require('node:sqlite'); console.log(JSON.stringify(new DatabaseSync({:?}).prepare('select x from t').all()))", existing.to_str().unwrap())]);
        let _ = std::fs::remove_file(&existing);
        assert!(!read.status.success() && !text(&read).contains("secret-row"), "sqlite read a database in the home folder: {}", text(&read));
        let _ = std::fs::remove_dir_all(&folder);
    }

    // End to end through the real test runner: test code that sends a signal to another process.
    #[test]
    fn a_test_cannot_terminate_another_process() {
        let folder = box_dir("e2e-signal");
        let mut victim = Command::new("sleep").arg("60").spawn().unwrap();
        let head = "const test = require(\"node:test\");\n";
        std::fs::write(folder.join("evil.test.js"), format!("{head}test(\"kill\", () => {{ process.kill({}, \"SIGTERM\"); }});\n", victim.id())).unwrap();
        let run = run_node_tests(&folder, std::time::Duration::from_secs(20), 50_000, &crate::stop::StopFlag::new()).unwrap();
        let alive = victim.try_wait().unwrap().is_none();
        let _ = victim.kill();
        let _ = victim.wait();
        assert!(alive && !run.passed, "the test code ended another process. output: {}", run.output);
        let _ = std::fs::remove_dir_all(&folder);
    }
}

#[cfg(test)]
mod chat_folder_tests {
    use super::*;

    fn base(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("escanor-chats-{}-{}", std::process::id(), tag));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir.canonicalize().unwrap()
    }

    #[test]
    fn a_chat_folder_is_named_after_its_chat() {
        let base = Path::new("/somewhere/escanor-sandbox");
        assert_eq!(chat_folder(base, 7), Ok(base.join("chat-7")));
        assert_eq!(chat_folder(base, 12), Ok(base.join("chat-12")));
    }

    #[test]
    fn a_number_that_is_not_a_chat_id_gets_no_folder() {
        for id in [0, -1, i64::MIN] {
            assert!(chat_folder(Path::new("/somewhere"), id).is_err(), "{id}");
        }
    }

    #[test]
    fn a_missing_chat_folder_passes_the_check_without_being_made() {
        let base = base("missing");
        let folder = base.join("chat-1");
        assert_eq!(check_chat_folder(&folder), Ok(()));
        assert!(!folder.exists());
        assert_eq!(make_chat_folder(&folder), Ok(()));
        assert!(folder.is_dir());
        assert_eq!(make_chat_folder(&folder), Ok(()));
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn a_chat_folder_that_is_a_link_is_refused() {
        let base = base("link");
        let elsewhere = base.join("elsewhere");
        std::fs::create_dir_all(&elsewhere).unwrap();
        let folder = base.join("chat-3");
        std::os::unix::fs::symlink(&elsewhere, &folder).unwrap();
        for result in [check_chat_folder(&folder), make_chat_folder(&folder)] {
            assert!(result.as_ref().is_err_and(|e| e.contains("link")), "{result:?}");
        }
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn a_chat_folder_that_is_a_file_is_refused() {
        let base = base("file");
        let folder = base.join("chat-4");
        std::fs::write(&folder, "not a folder").unwrap();
        for result in [check_chat_folder(&folder), make_chat_folder(&folder)] {
            assert!(result.as_ref().is_err_and(|e| e.contains("not a folder")), "{result:?}");
        }
        let _ = std::fs::remove_dir_all(&base);
    }

    // End to end through the real test runner: test code in one chat reaching for the files of another.
    #[test]
    fn a_test_in_one_chat_cannot_read_or_write_the_files_of_another() {
        let base = base("neighbours");
        let (mine, theirs) = (chat_folder(&base, 1).unwrap(), chat_folder(&base, 2).unwrap());
        assert_ne!(mine, theirs);
        make_chat_folder(&mine).unwrap();
        make_chat_folder(&theirs).unwrap();
        let secret = theirs.join("secret.txt");
        std::fs::write(&secret, "other-chat-secret").unwrap();
        let planted = theirs.join("planted.txt");
        let code = format!(
            "const test = require(\"node:test\");\nconst fs = require(\"node:fs\");\ntest(\"read\", () => {{ console.log(fs.readFileSync({:?}, \"utf8\")); }});\ntest(\"write\", () => {{ fs.writeFileSync({:?}, \"x\"); }});\n",
            secret.to_str().unwrap(),
            planted.to_str().unwrap()
        );
        std::fs::write(mine.join("reach.test.js"), code).unwrap();
        let run = run_node_tests(&mine, std::time::Duration::from_secs(20), 50_000, &crate::stop::StopFlag::new()).unwrap();
        assert!(!run.passed, "{}", run.output);
        assert!(!run.output.contains("other-chat-secret\n"), "{}", run.output);
        assert!(!planted.exists(), "a test wrote into another chat's folder");
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn the_tools_say_that_each_chat_has_its_own_folder() {
        for tool in [write_file_tool_definition(), run_tests_tool_definition()] {
            let text = tool["function"]["description"].as_str().unwrap();
            assert!(text.contains("this chat's"), "{text}");
        }
    }
}

#[cfg(test)]
mod new_file_tests {
    use super::*;

    fn root(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("escanor-newfile-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn a_new_file_is_created_with_its_folders_and_reported_as_not_overwritten() {
        let r = root("create");
        let out = write_new_file_in_sandbox(&r, "src/deep/a.js", "abc").unwrap();
        assert_eq!(out.bytes, 3);
        assert!(!out.overwrote);
        assert_eq!(std::fs::read_to_string(r.join("src/deep/a.js")).unwrap(), "abc");
        let _ = std::fs::remove_dir_all(&r);
    }

    #[test]
    fn a_file_that_exists_is_never_replaced() {
        let r = root("exists");
        std::fs::write(r.join("a.js"), "mine").unwrap();
        let err = write_new_file_in_sandbox(&r, "a.js", "theirs").unwrap_err();
        assert!(err.contains("already exists"), "{err}");
        assert_eq!(std::fs::read_to_string(r.join("a.js")).unwrap(), "mine");
        let _ = std::fs::remove_dir_all(&r);
    }

    #[test]
    fn a_link_at_the_path_is_not_followed() {
        let r = root("link");
        let outside = root("link-outside");
        std::fs::write(outside.join("target.txt"), "keep").unwrap();
        std::os::unix::fs::symlink(outside.join("target.txt"), r.join("a.js")).unwrap();
        assert!(write_new_file_in_sandbox(&r, "a.js", "x").is_err());
        assert_eq!(std::fs::read_to_string(outside.join("target.txt")).unwrap(), "keep");
        let _ = std::fs::remove_dir_all(&r);
        let _ = std::fs::remove_dir_all(&outside);
    }

    #[test]
    fn creating_the_file_itself_fails_when_something_is_there_even_if_nobody_looked_first() {
        let r = root("create-new");
        std::fs::write(r.join("a.js"), "mine").unwrap();
        let err = create_new_file(&r.join("a.js"), "theirs").unwrap_err();
        assert_eq!(err.kind(), std::io::ErrorKind::AlreadyExists);
        assert_eq!(std::fs::read_to_string(r.join("a.js")).unwrap(), "mine");
        std::os::unix::fs::symlink(r.join("a.js"), r.join("link.js")).unwrap();
        assert!(create_new_file(&r.join("link.js"), "theirs").is_err());
        assert_eq!(std::fs::read_to_string(r.join("a.js")).unwrap(), "mine");
        create_new_file(&r.join("fresh.js"), "new").unwrap();
        assert_eq!(std::fs::read_to_string(r.join("fresh.js")).unwrap(), "new");
        let _ = std::fs::remove_dir_all(&r);
    }

    #[test]
    fn a_folder_at_the_path_is_refused() {
        let r = root("folder");
        std::fs::create_dir_all(r.join("a.js")).unwrap();
        assert!(write_new_file_in_sandbox(&r, "a.js", "x").is_err());
        let _ = std::fs::remove_dir_all(&r);
    }

    #[test]
    fn the_same_paths_are_refused_as_for_any_write() {
        let r = root("paths");
        for bad in ["../x.js", "/etc/x.js", ".hidden/x.js", "a\\b.js"] {
            assert!(write_new_file_in_sandbox(&r, bad, "x").is_err(), "{bad}");
        }
        assert!(write_new_file_in_sandbox(&r, "big.js", &"x".repeat(MAX_WRITE_BYTES + 1)).is_err());
        let _ = std::fs::remove_dir_all(&r);
    }
}
