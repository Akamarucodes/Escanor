//! The PATH the app gives to the programs it starts that need Node: `npx` for REA and `node` for the sandbox tests.
//!
//! An app opened from Finder does not inherit the PATH of the user's terminal; it gets only the system folders
//! (/usr/bin:/bin:/usr/sbin:/sbin), so `npx` and `node` are not found even though they are installed. Started from a terminal
//! (`npm run tauri dev`) the inherited PATH already has them and is used as it is. Otherwise the PATH is built from the
//! inherited one, then the PATH the user's own login shell reports (this finds nvm, fnm, asdf and the like), then the usual
//! install folders. It is worked out once.
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::{Duration, Instant};

/// How long the login shell may take to report its PATH. A shell that hangs (a broken ~/.zshrc, say) is killed after this.
pub const SHELL_PATH_TIMEOUT: Duration = Duration::from_secs(4);

/// Printed around the PATH so that whatever else the shell's startup files print cannot be mistaken for it.
const MARK: &str = "__ESCANOR_PATH__";

/// Joins colon-separated PATH strings in order, dropping empty entries and repeated directories (the first one stays).
pub fn merge_paths(parts: &[&str]) -> String {
    let mut seen: Vec<&str> = Vec::new();
    for part in parts {
        for dir in part.split(':') {
            if !dir.is_empty() && !seen.contains(&dir) {
                seen.push(dir);
            }
        }
    }
    seen.join(":")
}

/// The text between the first two markers, trimmed. None when there are not two markers or nothing is between them.
pub fn extract_marked(output: &str) -> Option<String> {
    let start = output.find(MARK)? + MARK.len();
    let rest = &output[start..];
    let end = rest.find(MARK)?;
    let found = rest[..end].trim();
    if found.is_empty() { None } else { Some(found.to_string()) }
}

/// The first executable regular file called `name` in the directories of `path`.
pub fn find_program(name: &str, path: &str) -> Option<PathBuf> {
    use std::os::unix::fs::PermissionsExt;
    for dir in path.split(':') {
        if dir.is_empty() {
            continue;
        }
        let candidate = Path::new(dir).join(name);
        if let Ok(meta) = std::fs::metadata(&candidate) {
            if meta.is_file() && meta.permissions().mode() & 0o111 != 0 {
                return Some(candidate);
            }
        }
    }
    None
}

/// The folders where Node is usually installed on a Mac: Homebrew on Apple silicon, the nodejs.org installer and Homebrew on
/// Intel, and Volta.
pub fn fixed_dirs(home: &Path) -> Vec<PathBuf> {
    vec![
        PathBuf::from("/opt/homebrew/bin"),
        PathBuf::from("/usr/local/bin"),
        home.join(".volta/bin"),
    ]
}

/// The inherited PATH first, then the login shell's PATH (when it gave one), then the usual install folders.
pub fn combine(env_path: &str, shell_path: Option<&str>, home: &Path) -> String {
    let fixed = fixed_dirs(home)
        .iter()
        .map(|d| d.to_string_lossy().into_owned())
        .collect::<Vec<_>>()
        .join(":");
    merge_paths(&[env_path, shell_path.unwrap_or(""), &fixed])
}

/// True when both `node` and `npx` can be found on `path`.
pub fn tools_found_in(path: &str) -> bool {
    find_program("node", path).is_some() && find_program("npx", path).is_some()
}

/// Runs `shell args` with no input and returns the PATH it printed between the markers. None when the shell cannot start, does
/// not print the markers, or is still running after `timeout` (then its whole process group is killed).
pub fn shell_path_with(shell: &Path, args: &[&str], timeout: Duration) -> Option<String> {
    use std::io::Read;
    use std::os::unix::process::CommandExt;
    use std::process::{Command, Stdio};

    let mut child = Command::new(shell)
        .args(args)
        .process_group(0)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let mut stdout = child.stdout.take()?;
    let reader = std::thread::spawn(move || {
        let mut buf = Vec::new();
        let _ = stdout.read_to_end(&mut buf);
        buf
    });
    let started = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) => {
                if started.elapsed() >= timeout {
                    let _ = Command::new("kill").args(["-9", &format!("-{}", child.id())]).status();
                    let _ = child.kill();
                    let _ = child.wait();
                    return None;
                }
                std::thread::sleep(Duration::from_millis(20));
            }
            Err(_) => return None,
        }
    }
    let bytes = reader.join().ok()?;
    extract_marked(&String::from_utf8_lossy(&bytes))
}

/// Asks the user's login shell (interactive, so that ~/.zshrc runs and nvm and friends are set up) for its PATH.
pub fn shell_path(shell: &Path) -> Option<String> {
    let script = format!("printf '%s%s%s' '{MARK}' \"$PATH\" '{MARK}'");
    shell_path_with(shell, &["-i", "-l", "-c", &script], SHELL_PATH_TIMEOUT)
}

/// The PATH for the programs the app starts. `probe` asks the login shell and is only called when `node` or `npx` is not
/// already on the inherited PATH.
pub fn build_app_path(env_path: &str, home: &Path, probe: impl FnOnce() -> Option<String>) -> String {
    if tools_found_in(env_path) {
        return env_path.to_string();
    }
    combine(env_path, probe().as_deref(), home)
}

/// What the user reads when Node.js cannot be found. Analyses (`npx`) and test runs (`node`) both need it; it is not bundled.
pub const NODE_MISSING: &str = "Node.js is not installed, or Escanor cannot find it. Analyses and test runs need it. Install Node.js (version 22.13 or newer) from nodejs.org, then quit and reopen Escanor.";

/// The message for a program that could not be started: the Node.js message when the program was not found, otherwise the
/// program name with the system's own text.
pub fn start_error(program: &str, e: &std::io::Error) -> String {
    if e.kind() == std::io::ErrorKind::NotFound {
        NODE_MISSING.to_string()
    } else {
        format!("cannot start {program}: {e}")
    }
}

/// The PATH to give to `npx` and `node`, worked out on first use and kept.
pub fn cached_app_path() -> &'static str {
    static CACHE: OnceLock<String> = OnceLock::new();
    CACHE
        .get_or_init(|| {
            let env_path = std::env::var("PATH").unwrap_or_default();
            let home = PathBuf::from(std::env::var("HOME").unwrap_or_default());
            build_app_path(&env_path, &home, || {
                let shell = std::env::var("SHELL").ok().filter(|s| !s.is_empty()).unwrap_or_else(|| "/bin/zsh".to_string());
                shell_path(Path::new(&shell))
            })
        })
        .as_str()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;
    use std::os::unix::fs::PermissionsExt;
    use std::path::{Path, PathBuf};
    use std::time::{Duration, Instant};

    fn temp_dir(tag: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("escanor-toolpath-{}-{}", std::process::id(), tag));
        let _ = std::fs::remove_dir_all(&p);
        std::fs::create_dir_all(&p).unwrap();
        p
    }

    fn make_file(dir: &Path, name: &str, mode: u32) {
        let f = dir.join(name);
        std::fs::write(&f, "#!/bin/sh\n").unwrap();
        std::fs::set_permissions(&f, std::fs::Permissions::from_mode(mode)).unwrap();
    }

    const M: &str = "__ESCANOR_PATH__";

    // ---- merge_paths
    #[test]
    fn merge_paths_joins_the_parts_in_order_without_duplicates() {
        assert_eq!(merge_paths(&["/usr/bin:/bin", "/opt/x:/usr/bin", "/bin:/new"]), "/usr/bin:/bin:/opt/x:/new");
    }

    #[test]
    fn merge_paths_drops_empty_entries() {
        assert_eq!(merge_paths(&["", "/a::/b:", ""]), "/a:/b");
    }

    #[test]
    fn merge_paths_of_nothing_is_empty() {
        assert_eq!(merge_paths(&[]), "");
        assert_eq!(merge_paths(&[""]), "");
    }

    // ---- extract_marked
    #[test]
    fn extract_marked_finds_the_path_between_the_markers_despite_noise() {
        assert_eq!(extract_marked(&format!("hello from .zshrc\n{M}/a:/b{M}\nbye")), Some("/a:/b".to_string()));
    }

    #[test]
    fn extract_marked_is_none_without_markers() {
        assert_eq!(extract_marked("/usr/bin:/bin"), None);
        assert_eq!(extract_marked(""), None);
    }

    #[test]
    fn extract_marked_is_none_with_one_marker_only() {
        assert_eq!(extract_marked(&format!("{M}/a:/b")), None);
    }

    #[test]
    fn extract_marked_is_none_when_nothing_is_between_the_markers() {
        assert_eq!(extract_marked(&format!("{M}{M}")), None);
        assert_eq!(extract_marked(&format!("{M}  \n {M}")), None);
    }

    #[test]
    fn extract_marked_trims_whitespace_around_the_path() {
        assert_eq!(extract_marked(&format!("{M}  /a:/b\n{M}")), Some("/a:/b".to_string()));
    }

    #[test]
    fn extract_marked_uses_the_first_pair() {
        assert_eq!(extract_marked(&format!("{M}/a{M}x{M}/b{M}")), Some("/a".to_string()));
    }

    // ---- find_program
    #[test]
    fn find_program_finds_an_executable_file_in_a_later_directory() {
        let a = temp_dir("fp-a1");
        let b = temp_dir("fp-b1");
        make_file(&b, "node", 0o755);
        let path = format!("{}:{}", a.display(), b.display());
        assert_eq!(find_program("node", &path), Some(b.join("node")));
    }

    #[test]
    fn find_program_ignores_a_file_that_is_not_executable() {
        let a = temp_dir("fp-a2");
        make_file(&a, "node", 0o644);
        assert_eq!(find_program("node", &a.display().to_string()), None);
    }

    #[test]
    fn find_program_ignores_a_directory_with_that_name() {
        let a = temp_dir("fp-a3");
        std::fs::create_dir_all(a.join("node")).unwrap();
        assert_eq!(find_program("node", &a.display().to_string()), None);
    }

    #[test]
    fn find_program_is_none_for_a_missing_program_or_an_empty_path() {
        let a = temp_dir("fp-a4");
        assert_eq!(find_program("node", &a.display().to_string()), None);
        assert_eq!(find_program("node", ""), None);
        assert_eq!(find_program("node", ":"), None);
    }

    #[test]
    fn find_program_returns_the_first_match_in_path_order() {
        let a = temp_dir("fp-a5");
        let b = temp_dir("fp-b5");
        make_file(&a, "node", 0o755);
        make_file(&b, "node", 0o755);
        let path = format!("{}:{}", a.display(), b.display());
        assert_eq!(find_program("node", &path), Some(a.join("node")));
    }

    // ---- fixed_dirs and combine
    #[test]
    fn fixed_dirs_are_homebrew_then_usr_local_then_volta() {
        assert_eq!(
            fixed_dirs(Path::new("/Users/x")),
            vec![PathBuf::from("/opt/homebrew/bin"), PathBuf::from("/usr/local/bin"), PathBuf::from("/Users/x/.volta/bin")]
        );
    }

    #[test]
    fn combine_puts_the_inherited_path_first_then_the_shell_then_the_usual_places() {
        assert_eq!(
            combine("/usr/bin:/bin", Some("/Users/x/.nvm/v1/bin:/usr/bin"), Path::new("/Users/x")),
            "/usr/bin:/bin:/Users/x/.nvm/v1/bin:/opt/homebrew/bin:/usr/local/bin:/Users/x/.volta/bin"
        );
    }

    #[test]
    fn combine_without_a_shell_path_still_adds_the_usual_places() {
        assert_eq!(
            combine("/usr/bin:/bin", None, Path::new("/Users/x")),
            "/usr/bin:/bin:/opt/homebrew/bin:/usr/local/bin:/Users/x/.volta/bin"
        );
    }

    #[test]
    fn combine_does_not_repeat_a_directory_that_is_already_there() {
        assert_eq!(
            combine("/usr/local/bin:/usr/bin", None, Path::new("/Users/x")),
            "/usr/local/bin:/usr/bin:/opt/homebrew/bin:/Users/x/.volta/bin"
        );
    }

    // ---- start_error (what the user reads when npx or node cannot be started)
    #[test]
    fn a_program_that_is_not_found_gives_the_node_missing_message() {
        let e = std::io::Error::from(std::io::ErrorKind::NotFound);
        let m = start_error("npx", &e);
        assert_eq!(m, NODE_MISSING);
        assert!(m.starts_with("Node.js is not installed, or Escanor cannot find it."));
        assert!(m.contains("nodejs.org") && m.contains("reopen"));
    }

    #[test]
    fn another_start_failure_keeps_the_program_name_and_the_system_text() {
        let e = std::io::Error::from(std::io::ErrorKind::PermissionDenied);
        let m = start_error("npx", &e);
        assert!(m.starts_with("cannot start npx: "), "{m}");
        assert!(m.contains(&e.to_string()));
        assert!(!m.contains("nodejs.org"));
    }

    #[test]
    fn a_real_spawn_of_a_program_that_does_not_exist_gives_the_node_missing_message() {
        let e = std::process::Command::new("escanor-no-such-program-xyz").env("PATH", "/nonexistent").spawn().unwrap_err();
        assert_eq!(start_error("npx", &e), NODE_MISSING);
    }

    // ---- tools_found_in
    #[test]
    fn tools_found_in_needs_both_node_and_npx() {
        let both = temp_dir("tf-both");
        make_file(&both, "node", 0o755);
        make_file(&both, "npx", 0o755);
        let only_node = temp_dir("tf-node");
        make_file(&only_node, "node", 0o755);
        assert!(tools_found_in(&both.display().to_string()));
        assert!(!tools_found_in(&only_node.display().to_string()));
        assert!(!tools_found_in("/usr/bin:/bin"));
        assert!(!tools_found_in(""));
    }

    // ---- shell_path_with
    #[test]
    fn shell_path_with_reads_the_marked_path_and_ignores_other_output() {
        let script = format!("printf 'noise\\n'; printf '%s' '{M}/fake/bin:/x{M}'; printf 'more'");
        assert_eq!(shell_path_with(Path::new("/bin/sh"), &["-c", &script], Duration::from_secs(10)), Some("/fake/bin:/x".to_string()));
    }

    #[test]
    fn shell_path_with_is_none_when_the_shell_prints_no_markers() {
        assert_eq!(shell_path_with(Path::new("/bin/sh"), &["-c", "printf '/usr/bin'"], Duration::from_secs(10)), None);
    }

    #[test]
    fn shell_path_with_is_none_when_the_shell_does_not_exist() {
        assert_eq!(shell_path_with(Path::new("/nonexistent/shell"), &["-c", "true"], Duration::from_secs(10)), None);
    }

    #[test]
    fn shell_path_with_gives_up_on_a_shell_that_hangs() {
        let started = Instant::now();
        assert_eq!(shell_path_with(Path::new("/bin/sh"), &["-c", "sleep 30"], Duration::from_millis(300)), None);
        assert!(started.elapsed() < Duration::from_secs(5), "took {:?}", started.elapsed());
    }

    // ---- build_app_path
    #[test]
    fn build_app_path_keeps_the_inherited_path_and_skips_the_shell_when_node_and_npx_are_already_there() {
        let d = temp_dir("bap-found");
        make_file(&d, "node", 0o755);
        make_file(&d, "npx", 0o755);
        let env_path = format!("{}:/usr/bin", d.display());
        let asked = Cell::new(false);
        let out = build_app_path(&env_path, Path::new("/Users/x"), || {
            asked.set(true);
            Some("/never".to_string())
        });
        assert_eq!(out, env_path);
        assert!(!asked.get());
    }

    #[test]
    fn build_app_path_asks_the_shell_when_node_is_missing_and_merges_the_answer() {
        let asked = Cell::new(false);
        let out = build_app_path("/usr/bin:/bin:/usr/sbin:/sbin", Path::new("/Users/x"), || {
            asked.set(true);
            Some("/Users/x/.nvm/v1/bin".to_string())
        });
        assert!(asked.get());
        assert_eq!(
            out,
            "/usr/bin:/bin:/usr/sbin:/sbin:/Users/x/.nvm/v1/bin:/opt/homebrew/bin:/usr/local/bin:/Users/x/.volta/bin"
        );
    }

    #[test]
    fn build_app_path_falls_back_to_the_usual_places_when_the_shell_gives_nothing() {
        let out = build_app_path("/usr/bin:/bin", Path::new("/Users/x"), || None);
        assert_eq!(out, "/usr/bin:/bin:/opt/homebrew/bin:/usr/local/bin:/Users/x/.volta/bin");
    }
}
