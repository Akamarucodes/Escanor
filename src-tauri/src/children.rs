//! The helper processes the app starts (REA, the test run, Python, pip, curl, Piper, the login shell probe). Each leads
//! its own process group, so it would go on running after the app has quit unless it is ended then.

use std::io;
use std::os::unix::process::CommandExt;
use std::process::{Child, Command};
use std::sync::{Mutex, MutexGuard};

struct Live {
    quitting: bool,
    groups: Vec<u32>,
}

static LIVE: Mutex<Live> = Mutex::new(Live { quitting: false, groups: Vec::new() });

fn live() -> MutexGuard<'static, Live> {
    LIVE.lock().unwrap_or_else(|e| e.into_inner())
}

/// A helper's place in the list of running ones: it is there from `spawn` until this is dropped.
pub struct Helper {
    group: u32,
}

impl Drop for Helper {
    fn drop(&mut self) {
        live().groups.retain(|group| *group != self.group);
    }
}

/// Starts `command` as the leader of its own process group and lists it until the returned `Helper` is dropped; hold
/// that for as long as the helper is waited for. Nothing starts once the app is quitting.
pub fn spawn(command: &mut Command) -> io::Result<(Child, Helper)> {
    command.process_group(0);
    // Held across the start, so `quit` either sees this helper or refuses it.
    let mut live = live();
    if live.quitting {
        return Err(io::Error::other("Escanor is quitting"));
    }
    let child = command.spawn()?;
    let group = child.id();
    live.groups.push(group);
    Ok((child, Helper { group }))
}

/// Kills the process group of every helper that is running and refuses new ones. lib.rs calls this when the app quits.
pub fn quit() {
    let mut live = live();
    live.quitting = true;
    for group in &live.groups {
        let _ = Command::new("kill").args(["-KILL", "--", &format!("-{group}")]).status();
    }
}

#[cfg(test)]
mod tests {
    //! Quitting ends the app's process, so each case runs this test binary again as a stand-in app: it starts a helper
    //! the way the app does, quits while the helper runs, and exits. The test then looks at what is still running.

    use std::path::{Path, PathBuf};
    use std::process::{Command, Stdio};
    use std::time::{Duration, Instant};

    const CASE: &str = "ESCANOR_QUIT_CASE";
    const DIR: &str = "ESCANOR_QUIT_DIR";
    const LONG: Duration = Duration::from_secs(60);

    /// A helper that starts a process of its own and then waits, noting both process ids beside itself.
    const HELPER: &str = "#!/bin/sh\nhere=$(dirname \"$0\")\nsleep 60 &\necho $! > \"$here/child.pid\"\necho $$ > \"$here/helper.pid\"\nwait\n";

    fn write_script(path: &Path) {
        use std::os::unix::fs::PermissionsExt;
        std::fs::write(path, HELPER).unwrap();
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o755)).unwrap();
    }

    fn pid_in(file: &Path) -> Option<u32> {
        std::fs::read_to_string(file).ok()?.trim().parse().ok()
    }

    fn wait_for_pid(file: &Path) {
        let until = Instant::now() + Duration::from_secs(30);
        while pid_in(file).is_none() {
            assert!(Instant::now() < until, "the helper never started ({})", file.display());
            std::thread::sleep(Duration::from_millis(10));
        }
    }

    /// The stand-in app. Without CASE in the environment (an ordinary test run) it does nothing.
    #[test]
    fn stand_in_app() {
        let Ok(case) = std::env::var(CASE) else { return };
        let dir = PathBuf::from(std::env::var(DIR).unwrap());
        let script = dir.join(if case == "rea" { "npx" } else { "helper.sh" });
        write_script(&script);
        let script_arg = vec![script.to_str().unwrap().to_string()];
        let started = dir.join(if case == "tests" { "project/pid.txt" } else { "helper.pid" });
        let folder = dir.clone();
        match case.as_str() {
            // Python, pip, curl and Whisper
            "capture" => drop(std::thread::spawn(move || crate::stt::run_capture(Path::new("/bin/sh"), &script_arg, LONG))),
            // Piper
            "stdin" => drop(std::thread::spawn(move || crate::tts::run_with_stdin(Path::new("/bin/sh"), &script_arg, "x", LONG))),
            "shell" => drop(std::thread::spawn(move || {
                let args: Vec<&str> = script_arg.iter().map(String::as_str).collect();
                crate::toolpath::shell_path_with(Path::new("/bin/sh"), &args, LONG)
            })),
            "rea" => drop(std::thread::spawn(move || {
                let app_path = format!("{}:/usr/bin:/bin", folder.display());
                let out = folder.join("out.json");
                crate::rea::run_analysis_with("/tmp", &out, Some(LONG), &crate::stop::StopFlag::new(), &app_path, &mut |_| {})
            })),
            "tests" => {
                let root = dir.join("project");
                std::fs::create_dir_all(&root).unwrap();
                // the real path: on macOS the temporary folder is reached through a link, which node's permission model refuses
                let root = root.canonicalize().unwrap();
                std::fs::write(
                    root.join("hang.test.js"),
                    "const test = require(\"node:test\"); const fs = require(\"fs\"); test(\"hang\", () => { fs.writeFileSync(\"pid.txt\", String(process.pid)); setInterval(() => {}, 1000); return new Promise(() => {}); });",
                )
                .unwrap();
                drop(std::thread::spawn(move || eprintln!("test run: {:?}", crate::sandbox::run_node_tests(&root, LONG, 10_000, &crate::stop::StopFlag::new()).map(|r| r.output))));
            }
            // a step that comes after the quit, such as the next one of the voice setup
            "after" => {
                super::quit();
                let result = crate::stt::run_capture(Path::new("/bin/sh"), &script_arg, Duration::from_secs(2));
                let refused = matches!(&result, Err(e) if e.contains("quitting"));
                std::process::exit(if refused && !started.exists() { 0 } else { 3 });
            }
            other => panic!("unknown case {other}"),
        }
        wait_for_pid(&started);
        super::quit();
        std::process::exit(0);
    }

    fn running(pid: u32) -> bool {
        let out = Command::new("ps").args(["-o", "stat=", "-p", &pid.to_string()]).output().unwrap();
        let state = String::from_utf8_lossy(&out.stdout);
        // a zombie has ended and only waits to be collected
        !state.trim().is_empty() && !state.trim().starts_with('Z')
    }

    /// Runs the stand-in app for `case` and returns the helper's processes that are still running after it has gone.
    /// They are ended here, so a failing test leaves nothing behind.
    fn left_running_after_quit(case: &str) -> Vec<String> {
        let dir = std::env::temp_dir().join(format!("escanor-quit-{}-{case}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let log = std::fs::File::create(dir.join("app.log")).unwrap();
        let status = Command::new(std::env::current_exe().unwrap())
            .args(["--exact", "children::tests::stand_in_app", "--nocapture", "--test-threads=1"])
            .env(CASE, case)
            .env(DIR, &dir)
            .stdin(Stdio::null())
            .stdout(log.try_clone().unwrap())
            .stderr(log)
            .status()
            .unwrap();
        let files: &[&str] = if case == "tests" { &["project/pid.txt"] } else { &["helper.pid", "child.pid"] };
        let pids: Vec<(&str, Option<u32>)> = files.iter().map(|f| (*f, pid_in(&dir.join(f)))).collect();
        let until = Instant::now() + Duration::from_secs(5);
        while pids.iter().any(|(_, pid)| pid.is_some_and(running)) && Instant::now() < until {
            std::thread::sleep(Duration::from_millis(20));
        }
        let left: Vec<String> = pids.iter().filter(|(_, pid)| pid.is_some_and(running)).map(|(f, _)| f.to_string()).collect();
        for pid in pids.iter().filter_map(|(_, pid)| *pid).filter(|pid| running(*pid)) {
            let _ = Command::new("kill").args(["-KILL", &pid.to_string()]).status();
        }
        let log = std::fs::read_to_string(dir.join("app.log")).unwrap_or_default();
        assert!(status.success(), "the stand-in app failed ({status}):\n{log}");
        if case != "after" {
            assert!(pids.iter().all(|(_, pid)| pid.is_some()), "a helper did not start:\n{log}");
        }
        let _ = std::fs::remove_dir_all(&dir);
        left
    }

    fn assert_ends_with_the_app(case: &str) {
        let left = left_running_after_quit(case);
        assert!(left.is_empty(), "still running after the app quit: {left:?}");
    }

    #[test]
    fn quitting_ends_a_python_pip_curl_or_whisper_step() {
        assert_ends_with_the_app("capture");
    }

    #[test]
    fn quitting_ends_piper() {
        assert_ends_with_the_app("stdin");
    }

    #[test]
    fn quitting_ends_the_login_shell_probe() {
        assert_ends_with_the_app("shell");
    }

    #[test]
    fn quitting_ends_an_analysis() {
        assert_ends_with_the_app("rea");
    }

    #[test]
    fn quitting_ends_a_test_run() {
        assert_ends_with_the_app("tests");
    }

    #[test]
    fn nothing_new_starts_once_the_app_is_quitting() {
        assert_ends_with_the_app("after");
    }

    /// A source check, like the check:*-wiring scripts: a running app cannot be quit from a unit test.
    #[test]
    fn lib_rs_ends_playback_and_helpers_when_the_app_quits() {
        let lib = include_str!("lib.rs");
        for part in ["tauri::RunEvent::Exit", "speaker.stop()", "children::quit()"] {
            assert!(lib.contains(part), "lib.rs has no {part}");
        }
    }
}
