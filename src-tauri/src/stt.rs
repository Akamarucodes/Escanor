// Speech-to-text, Rust part (P11 mic): takes the WAV the window recorded, hands it to the Whisper helper
// (src-tauri/voice/transcribe.py, run by the Python of the voice folder) and returns the text.
// Uses only std, so it can be tested without the app. Tests are written before the code (red first).

use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, Receiver};
use std::time::{Duration, Instant};

/// The helper script, embedded in the program so a packaged app does not depend on where the source folder is.
pub const HELPER_SOURCE: &str = include_str!("../voice/transcribe.py");

/// The Whisper model (measured on Escanor's own voices: 10/10 and 9/10 exact with this model and the helper's settings).
pub const MODEL: &str = "small.en";

/// How long one transcription may take before it is killed. The first run downloads the model, so this is generous.
pub const TRANSCRIBE_TIMEOUT: Duration = Duration::from_secs(240);

/// The largest recording accepted: mic.js cuts a take at 60 s of 16 kHz mono 16-bit audio, which is 1,920,044 bytes.
pub const MAX_WAV_BYTES: usize = 4_000_000;

const MIN_WAV_BYTES: usize = 44; // the canonical WAV header

/// The most of the helper's stdout or stderr that is kept; the rest is read and thrown away so the helper never blocks.
pub const MAX_CAPTURE_BYTES: usize = 1_000_000;

/// How the Python is started: the program and the flags that come before the helper's own arguments.
#[derive(Debug, Clone, PartialEq)]
pub struct Interpreter {
    pub program: PathBuf,
    pub flags: Vec<String>,
}

/// What a finished program printed and how it ended (`code` is None when a signal ended it).
#[derive(Debug, Clone, PartialEq)]
pub struct Captured {
    pub code: Option<i32>,
    pub stdout: String,
    pub stderr: String,
}

/// Where the voice environment's Python, the helper script and the temporary takes live.
#[derive(Debug, Clone, PartialEq)]
pub struct SttPaths {
    pub python: PathBuf,
    pub helper: PathBuf,
    pub takes: PathBuf,
}

pub fn stt_paths(voice_dir: &Path) -> SttPaths {
    SttPaths {
        python: voice_dir.join("venv").join("bin").join("python3"),
        helper: voice_dir.join("transcribe.py"),
        takes: voice_dir.join("takes"),
    }
}

/// The helper's arguments (after the interpreter's flags). Each value is its own argument, so paths with spaces are safe.
/// The vocabulary prompt is left out on purpose: the helper's DEFAULT_PROMPT is the one measured.
pub fn stt_args(helper: &Path, wav: &Path, model: &str) -> Vec<String> {
    vec![helper.to_string_lossy().into_owned(), wav.to_string_lossy().into_owned(), model.to_string()]
}

fn base64_value(c: u8) -> Option<u8> {
    match c {
        b'A'..=b'Z' => Some(c - b'A'),
        b'a'..=b'z' => Some(c - b'a' + 26),
        b'0'..=b'9' => Some(c - b'0' + 52),
        b'+' => Some(62),
        b'/' => Some(63),
        _ => None,
    }
}

/// Decodes standard base64 (RFC 4648, with padding). Spaces and line breaks are ignored; anything else odd is an error.
pub fn decode_base64(text: &str) -> Result<Vec<u8>, String> {
    let clean: Vec<u8> = text.bytes().filter(|b| !b.is_ascii_whitespace()).collect();
    if clean.len() % 4 != 0 {
        return Err("invalid base64: the length is not a multiple of 4".to_string());
    }
    let groups = clean.len() / 4;
    let mut out = Vec::with_capacity(groups * 3);
    for (index, chunk) in clean.chunks(4).enumerate() {
        let is_last = index + 1 == groups;
        let mut values = [0u8; 4];
        let mut padding = 0;
        for (i, &c) in chunk.iter().enumerate() {
            if c == b'=' {
                if !is_last || i < 2 {
                    return Err("invalid base64: padding in the wrong place".to_string());
                }
                padding += 1;
            } else {
                if padding > 0 {
                    return Err("invalid base64: padding in the wrong place".to_string());
                }
                values[i] = base64_value(c).ok_or_else(|| "invalid base64: unexpected character".to_string())?;
            }
        }
        out.push((values[0] << 2) | (values[1] >> 4));
        if padding < 2 {
            out.push((values[1] << 4) | (values[2] >> 2));
        }
        if padding < 1 {
            out.push((values[2] << 6) | values[3]);
        }
    }
    Ok(out)
}

/// Accepts only something that looks like a WAV file of a sane size: a header, RIFF/WAVE markers, at most MAX_WAV_BYTES.
pub fn check_wav(bytes: &[u8]) -> Result<(), String> {
    if bytes.len() < MIN_WAV_BYTES {
        return Err("the recording is too short to be a WAV file".to_string());
    }
    if &bytes[0..4] != b"RIFF" || &bytes[8..12] != b"WAVE" {
        return Err("the recording is not a WAV file".to_string());
    }
    if bytes.len() > MAX_WAV_BYTES {
        return Err(format!("the recording is too long ({} bytes, at most {MAX_WAV_BYTES})", bytes.len()));
    }
    Ok(())
}

/// The message for a helper that ended with `code` (see the exit codes in voice/transcribe.py) and printed `stderr`.
pub fn explain_failure(code: Option<i32>, stderr: &str) -> String {
    let chars: Vec<char> = stderr.trim().chars().collect();
    let tail: String = chars[chars.len().saturating_sub(400)..].iter().collect();
    match code {
        Some(10) => "faster-whisper is not installed in the voice environment (install it with: pip install faster-whisper, using the pip of the voice folder's venv)".to_string(),
        Some(11) => format!("transcription failed: {tail}"),
        Some(c) => format!("the transcription helper exited with code {c}: {tail}"),
        None => format!("the transcription helper was stopped by a signal: {tail}"),
    }
}

/// Reads up to `limit` bytes of a pipe in its own thread, sends them when done, then throws the rest away so the program
/// writing to the pipe is never blocked or cut off.
fn read_bounded<R: Read + Send + 'static>(mut pipe: R, limit: usize) -> Receiver<Vec<u8>> {
    let (tx, rx) = mpsc::channel();
    std::thread::spawn(move || {
        let mut kept = Vec::new();
        let _ = pipe.by_ref().take(limit as u64).read_to_end(&mut kept);
        let _ = tx.send(kept);
        let _ = std::io::copy(&mut pipe, &mut std::io::sink());
    });
    rx
}

fn collect_text(rx: Receiver<Vec<u8>>) -> String {
    let bytes = rx.recv_timeout(Duration::from_secs(2)).unwrap_or_default();
    String::from_utf8_lossy(&bytes).into_owned()
}

/// Runs `program args` with no stdin, waits at most `timeout`, and returns what it printed and how it ended.
/// A program that ran but failed is Ok (the caller reads `code`); Err is for a program that could not start or timed out,
/// in which case the whole process group is killed.
pub fn run_capture(program: &Path, args: &[String], timeout: Duration) -> Result<Captured, String> {
    use std::os::unix::process::CommandExt;
    use std::process::{Command, Stdio};

    let mut child = Command::new(program)
        .args(args)
        .process_group(0)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("cannot start {}: {e}", program.display()))?;
    let stdout = child.stdout.take().ok_or_else(|| "no stdout pipe".to_string())?;
    let stderr = child.stderr.take().ok_or_else(|| "no stderr pipe".to_string())?;
    let out_rx = read_bounded(stdout, MAX_CAPTURE_BYTES);
    let err_rx = read_bounded(stderr, MAX_CAPTURE_BYTES);

    let started = Instant::now();
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) => {}
            Err(e) => return Err(format!("cannot wait for {}: {e}", program.display())),
        }
        if started.elapsed() >= timeout {
            let _ = Command::new("kill").args(["-9", &format!("-{}", child.id())]).status();
            let _ = child.kill();
            let _ = child.wait();
            return Err(format!("{} timed out after {:?} and was stopped", program.display(), timeout));
        }
        std::thread::sleep(Duration::from_millis(10));
    };
    Ok(Captured { code: status.code(), stdout: collect_text(out_rx), stderr: collect_text(err_rx) })
}

/// Makes sure voice_dir/transcribe.py holds the embedded helper (written when missing or different) and returns its path.
pub fn ensure_helper(voice_dir: &Path) -> Result<PathBuf, String> {
    let path = stt_paths(voice_dir).helper;
    if std::fs::read_to_string(&path).map(|s| s == HELPER_SOURCE).unwrap_or(false) {
        return Ok(path);
    }
    std::fs::create_dir_all(voice_dir).map_err(|e| format!("cannot create {}: {e}", voice_dir.display()))?;
    std::fs::write(&path, HELPER_SOURCE).map_err(|e| format!("cannot write {}: {e}", path.display()))?;
    Ok(path)
}

/// A recording on disk that is deleted when this goes out of scope, however the transcription ended.
struct Take(PathBuf);

impl Drop for Take {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

/// A take older than this cannot belong to a transcription that still runs (one is stopped after TRANSCRIBE_TIMEOUT).
const STALE_TAKE: Duration = Duration::from_secs(2 * TRANSCRIBE_TIMEOUT.as_secs());

/// Removes recordings that an earlier run left behind: quitting the app during a transcription skips `Take`'s cleanup.
/// The age comes from the name (`take-<nanoseconds>-...`); any other file is left alone. Best effort.
fn remove_stale_takes(takes_dir: &Path) {
    let Ok(now) = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH) else { return };
    let Ok(entries) = std::fs::read_dir(takes_dir) else { return };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        let made = name.strip_prefix("take-").and_then(|rest| rest.split('-').next()).and_then(|n| n.parse::<u128>().ok());
        if made.is_some_and(|made| now.as_nanos().saturating_sub(made) > STALE_TAKE.as_nanos()) {
            let _ = std::fs::remove_file(entry.path());
        }
    }
}

/// Writes the recording to a new file (readable only by the user) in `takes_dir`.
fn write_take(takes_dir: &Path, wav: &[u8]) -> Result<Take, String> {
    use std::os::unix::fs::OpenOptionsExt;
    use std::sync::atomic::{AtomicUsize, Ordering};
    static COUNTER: AtomicUsize = AtomicUsize::new(0);
    let nanos = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    let name = format!("take-{nanos}-{}-{}.wav", std::process::id(), COUNTER.fetch_add(1, Ordering::SeqCst));
    let path = takes_dir.join(name);
    let mut file = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(0o600)
        .open(&path)
        .map_err(|e| format!("cannot create {}: {e}", path.display()))?;
    let take = Take(path); // from here on the file is removed when `take` is dropped, even if the write fails
    file.write_all(wav).map_err(|e| format!("cannot write {}: {e}", take.0.display()))?;
    Ok(take)
}

/// Transcribes one recording with `interp` running the helper. The recording is checked first, written to `takes_dir`
/// for the helper to read, and deleted again whatever happens, except that a take with no text is kept as
/// `last-empty-take.wav` (replacing the previous one). No speech gives Ok("").
pub fn transcribe_with(
    interp: &Interpreter,
    helper: &Path,
    takes_dir: &Path,
    wav: &[u8],
    model: &str,
    timeout: Duration,
) -> Result<String, String> {
    check_wav(wav)?;
    std::fs::create_dir_all(takes_dir).map_err(|e| format!("cannot create {}: {e}", takes_dir.display()))?;
    remove_stale_takes(takes_dir);
    let take = write_take(takes_dir, wav)?;
    let mut args = interp.flags.clone();
    args.extend(stt_args(helper, &take.0, model));
    let done = run_capture(&interp.program, &args, timeout)?;
    match done.code {
        Some(0) => {
            let text = done.stdout.trim().to_string();
            if text.is_empty() {
                // keep the newest take that Whisper found nothing in, so a missed word can be examined; best effort
                let _ = std::fs::rename(&take.0, last_empty_take_path(takes_dir));
            }
            Ok(text)
        }
        code => Err(explain_failure(code, &done.stderr)),
    }
}

/// The one recording kept for debugging: the newest take that came back without text. Each new empty take replaces it.
pub fn last_empty_take_path(takes_dir: &Path) -> PathBuf {
    takes_dir.join("last-empty-take.wav")
}

/// Transcribes one recording with the Python of the voice folder (`python3 -I`, so nothing in the folder can shadow a module).
pub fn transcribe_wav(voice_dir: &Path, wav: &[u8], timeout: Duration) -> Result<String, String> {
    check_wav(wav)?;
    let paths = stt_paths(voice_dir);
    if !paths.python.is_file() {
        return Err(format!(
            "voice input is not set up: {} is missing (the voice environment needs faster-whisper installed)",
            paths.python.display()
        ));
    }
    let helper = ensure_helper(voice_dir)?;
    let interp = Interpreter { program: paths.python, flags: vec!["-I".to_string()] };
    transcribe_with(&interp, &helper, &paths.takes, wav, MODEL, timeout)
}

/// The window sends the take as base64 text: decode it, then transcribe.
pub fn transcribe_base64(voice_dir: &Path, wav_base64: &str, timeout: Duration) -> Result<String, String> {
    let wav = decode_base64(wav_base64)?;
    transcribe_wav(voice_dir, &wav, timeout)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::{Path, PathBuf};
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::time::{Duration, Instant};

    const SEC: Duration = Duration::from_secs(5);

    fn temp_dir(tag: &str) -> PathBuf {
        static N: AtomicUsize = AtomicUsize::new(0);
        let n = N.fetch_add(1, Ordering::SeqCst);
        let d = std::env::temp_dir().join(format!("escanor-stt-{tag}-{}-{n}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    /// A stand-in for Python: /bin/sh running `script`; the helper path, wav path and model arrive as $1, $2, $3.
    fn sh(script: &str) -> Interpreter {
        Interpreter { program: PathBuf::from("/bin/sh"), flags: vec!["-c".to_string(), script.to_string(), "sh".to_string()] }
    }

    fn args(list: &[&str]) -> Vec<String> {
        list.iter().map(|s| s.to_string()).collect()
    }

    /// A minimal WAV-looking take: 44 header bytes (RIFF....WAVE) followed by `n` data bytes.
    fn wav(n: usize) -> Vec<u8> {
        let mut v = vec![0u8; 44 + n];
        v[..4].copy_from_slice(b"RIFF");
        v[8..12].copy_from_slice(b"WAVE");
        v
    }

    fn files_in(dir: &Path) -> usize {
        std::fs::read_dir(dir).map(|d| d.count()).unwrap_or(0)
    }

    // ---- base64 (the window sends the take as base64 text)

    #[test]
    fn base64_decodes_the_rfc_4648_vectors() {
        for (text, bytes) in [("", ""), ("Zg==", "f"), ("Zm8=", "fo"), ("Zm9v", "foo"), ("Zm9vYg==", "foob"), ("Zm9vYmE=", "fooba"), ("Zm9vYmFy", "foobar")] {
            assert_eq!(decode_base64(text).unwrap(), bytes.as_bytes(), "{text:?}");
        }
    }

    #[test]
    fn base64_decodes_the_last_two_alphabet_characters() {
        assert_eq!(decode_base64("+/++").unwrap(), vec![0xFB, 0xFF, 0xBE]);
    }

    #[test]
    fn base64_ignores_line_breaks_and_spaces() {
        assert_eq!(decode_base64("Zm9v\nYmFy ").unwrap(), b"foobar");
    }

    #[test]
    fn base64_rejects_characters_outside_the_alphabet() {
        let err = decode_base64("Zm9v!A==").unwrap_err();
        assert!(err.contains("base64"), "{err}");
    }

    #[test]
    fn base64_rejects_a_length_that_is_not_a_multiple_of_four() {
        assert!(decode_base64("Zm9vY").unwrap_err().contains("base64"));
        assert!(decode_base64("Zm9").unwrap_err().contains("base64"));
    }

    #[test]
    fn base64_rejects_padding_anywhere_but_the_end() {
        assert!(decode_base64("Zg==Zg==").unwrap_err().contains("base64"));
        assert!(decode_base64("Z===").unwrap_err().contains("base64"));
        assert!(decode_base64("=Zg=").unwrap_err().contains("base64"));
    }

    // ---- what is accepted as a recording

    #[test]
    fn a_wav_with_a_header_is_accepted() {
        assert!(check_wav(&wav(0)).is_ok());
        assert!(check_wav(&wav(32000)).is_ok());
    }

    #[test]
    fn an_empty_or_cut_off_recording_is_refused() {
        assert!(check_wav(&[]).unwrap_err().contains("too short"));
        assert!(check_wav(&wav(0)[..43]).unwrap_err().contains("too short"));
    }

    #[test]
    fn something_that_is_not_a_wav_is_refused() {
        let mut not_riff = wav(10);
        not_riff[..4].copy_from_slice(b"JUNK");
        assert!(check_wav(&not_riff).unwrap_err().contains("not a WAV"));
        let mut not_wave = wav(10);
        not_wave[8..12].copy_from_slice(b"AVI ");
        assert!(check_wav(&not_wave).unwrap_err().contains("not a WAV"));
    }

    #[test]
    fn a_recording_over_the_size_limit_is_refused_and_the_limit_itself_is_fine() {
        assert!(check_wav(&wav(MAX_WAV_BYTES - 44)).is_ok());
        assert!(check_wav(&wav(MAX_WAV_BYTES - 44 + 1)).unwrap_err().contains("too long"));
    }

    #[test]
    fn a_full_sixty_second_take_fits_under_the_limit() {
        // mic.js: 60 s at 16 kHz, mono, 16-bit, plus the 44 byte header
        assert!(MAX_WAV_BYTES >= 44 + 60 * 16000 * 2);
    }

    // ---- paths and arguments

    #[test]
    fn the_python_helper_and_takes_live_in_the_voice_folder() {
        let p = stt_paths(Path::new("/data/voice"));
        assert_eq!(p.python, PathBuf::from("/data/voice/venv/bin/python3"));
        assert_eq!(p.helper, PathBuf::from("/data/voice/transcribe.py"));
        assert_eq!(p.takes, PathBuf::from("/data/voice/takes"));
    }

    #[test]
    fn the_helper_gets_its_path_the_wav_and_the_model_as_separate_arguments() {
        let a = stt_args(Path::new("/my data/voice/transcribe.py"), Path::new("/my data/voice/takes/a b.wav"), "small.en");
        assert_eq!(a, args(&["/my data/voice/transcribe.py", "/my data/voice/takes/a b.wav", "small.en"]));
    }

    #[test]
    fn the_model_is_small_en_and_the_timeout_allows_a_first_download() {
        assert_eq!(MODEL, "small.en");
        assert!(TRANSCRIBE_TIMEOUT >= Duration::from_secs(60) && TRANSCRIBE_TIMEOUT <= Duration::from_secs(600));
    }

    #[test]
    fn the_embedded_helper_is_the_checked_script() {
        assert!(HELPER_SOURCE.contains("def run(argv, factory)"));
        assert!(HELPER_SOURCE.contains("DEFAULT_PROMPT"));
        assert!(HELPER_SOURCE.contains("faster_whisper"));
    }

    // ---- failure texts

    #[test]
    fn exit_code_10_says_faster_whisper_is_not_installed_and_how_to_install_it() {
        let m = explain_failure(Some(10), "error: faster-whisper is not installed");
        assert!(m.contains("faster-whisper") && m.contains("not installed"), "{m}");
        assert!(m.contains("pip install faster-whisper"), "{m}");
    }

    #[test]
    fn exit_code_11_passes_the_reason_on() {
        let m = explain_failure(Some(11), "error: unreadable audio\n");
        assert!(m.contains("unreadable audio"), "{m}");
    }

    #[test]
    fn another_exit_code_is_named_with_the_error_text() {
        let m = explain_failure(Some(7), "something broke");
        assert!(m.contains('7') && m.contains("something broke"), "{m}");
    }

    #[test]
    fn a_program_stopped_by_a_signal_says_so() {
        assert!(explain_failure(None, "").contains("stopped by a signal"));
    }

    #[test]
    fn a_long_error_text_keeps_only_its_end() {
        let m = explain_failure(Some(11), &format!("{}END", "x".repeat(1000)));
        assert!(m.contains("END"), "{m}");
        assert!(m.len() < 700, "{} bytes", m.len());
    }

    // ---- running a program and capturing what it prints

    #[test]
    fn run_capture_returns_stdout_and_the_exit_code() {
        let out = run_capture(Path::new("/bin/sh"), &args(&["-c", "echo hello"]), SEC).unwrap();
        assert_eq!(out.code, Some(0));
        assert_eq!(out.stdout, "hello\n");
        assert_eq!(out.stderr, "");
    }

    #[test]
    fn run_capture_returns_a_failing_exit_code_and_stderr_as_data() {
        let out = run_capture(Path::new("/bin/sh"), &args(&["-c", "echo boom >&2; exit 3"]), SEC).unwrap();
        assert_eq!(out.code, Some(3));
        assert!(out.stderr.contains("boom"), "{:?}", out.stderr);
        assert_eq!(out.stdout, "");
    }

    #[test]
    fn run_capture_names_a_program_that_cannot_start() {
        let err = run_capture(Path::new("/no/such/python3"), &[], SEC).unwrap_err();
        assert!(err.contains("cannot start") && err.contains("/no/such/python3"), "{err}");
    }

    #[test]
    fn run_capture_kills_a_program_that_runs_too_long() {
        let started = Instant::now();
        let err = run_capture(Path::new("/bin/sh"), &args(&["-c", "sleep 5"]), Duration::from_millis(300)).unwrap_err();
        assert!(err.contains("timed out"), "{err}");
        assert!(started.elapsed() < Duration::from_secs(3), "took {:?}", started.elapsed());
    }

    #[test]
    fn run_capture_does_not_panic_on_output_that_is_not_utf8() {
        let out = run_capture(Path::new("/bin/sh"), &args(&["-c", "printf '\\377'"]), SEC).unwrap();
        assert!(out.stdout.contains('\u{FFFD}'), "{:?}", out.stdout);
    }

    #[test]
    fn run_capture_keeps_at_most_the_capture_limit_of_stdout() {
        let started = Instant::now();
        let out = run_capture(Path::new("/bin/sh"), &args(&["-c", "head -c 3000000 /dev/zero | tr '\\0' x"]), SEC).unwrap();
        assert!(out.stdout.len() <= MAX_CAPTURE_BYTES, "{} bytes", out.stdout.len());
        assert!(!out.stdout.is_empty());
        assert!(started.elapsed() < Duration::from_secs(4), "took {:?}", started.elapsed());
    }

    #[test]
    fn run_capture_gives_the_program_no_stdin_to_wait_on() {
        let out = run_capture(Path::new("/bin/sh"), &args(&["-c", "cat; echo done"]), SEC).unwrap();
        assert_eq!(out.stdout, "done\n");
    }

    // ---- the helper file in the voice folder

    #[test]
    fn ensure_helper_writes_the_embedded_script_and_creates_the_folder() {
        let d = temp_dir("helper-new").join("voice");
        let path = ensure_helper(&d).unwrap();
        assert_eq!(path, d.join("transcribe.py"));
        assert_eq!(std::fs::read_to_string(&path).unwrap(), HELPER_SOURCE);
    }

    #[test]
    fn ensure_helper_replaces_an_older_copy() {
        let d = temp_dir("helper-old");
        std::fs::write(d.join("transcribe.py"), "old version").unwrap();
        let path = ensure_helper(&d).unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), HELPER_SOURCE);
    }

    // ---- transcribing one take

    #[test]
    fn a_recording_left_by_an_earlier_run_is_removed_and_a_new_one_is_not() {
        let d = temp_dir("leftover");
        let takes = d.join("takes");
        std::fs::create_dir_all(&takes).unwrap();
        // the app was quit during a transcription: nothing removed the recording
        let old = takes.join("take-1000-999-0.wav");
        std::fs::write(&old, wav(10)).unwrap();
        // a take made a moment ago may belong to a transcription that is still running
        let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos();
        let running = takes.join(format!("take-{now}-999-0.wav"));
        std::fs::write(&running, wav(10)).unwrap();
        std::fs::write(last_empty_take_path(&takes), wav(10)).unwrap();
        transcribe_with(&sh("echo hi"), &d.join("t.py"), &takes, &wav(100), "small.en", SEC).unwrap();
        assert!(!old.exists(), "the old recording is still on disk");
        assert!(running.exists() && last_empty_take_path(&takes).exists());
    }

    #[test]
    fn a_take_is_transcribed_and_the_text_is_trimmed() {
        let d = temp_dir("ok");
        let text = transcribe_with(&sh("echo '  Open the settings.  '"), &d.join("t.py"), &d.join("takes"), &wav(100), "small.en", SEC).unwrap();
        assert_eq!(text, "Open the settings.");
    }

    #[test]
    fn the_helper_is_called_with_its_path_a_wav_and_the_model_and_nothing_else() {
        let d = temp_dir("args");
        let script = "echo \"$#|$1|$3\"";
        let text = transcribe_with(&sh(script), &d.join("t.py"), &d.join("takes"), &wav(100), "small.en", SEC).unwrap();
        assert_eq!(text, format!("3|{}|small.en", d.join("t.py").display()));
    }

    #[test]
    fn the_helper_receives_exactly_the_recorded_bytes() {
        let d = temp_dir("bytes");
        let copy = d.join("copy.wav");
        let mut bytes = wav(500);
        for (i, b) in bytes.iter_mut().enumerate().skip(44) {
            *b = (i % 251) as u8;
        }
        let script = format!("cp \"$2\" '{}'; echo ok", copy.display());
        transcribe_with(&sh(&script), &d.join("t.py"), &d.join("takes"), &bytes, "small.en", SEC).unwrap();
        assert_eq!(std::fs::read(&copy).unwrap(), bytes);
    }

    #[test]
    fn the_take_is_a_wav_file_inside_the_takes_folder_and_each_call_gets_its_own() {
        let d = temp_dir("names");
        let log = d.join("log.txt");
        let takes = d.join("takes");
        let script = format!("echo \"$2\" >> '{}'; echo ok", log.display());
        transcribe_with(&sh(&script), &d.join("t.py"), &takes, &wav(100), "small.en", SEC).unwrap();
        transcribe_with(&sh(&script), &d.join("t.py"), &takes, &wav(100), "small.en", SEC).unwrap();
        let text = std::fs::read_to_string(&log).unwrap();
        let lines: Vec<&str> = text.lines().collect();
        assert_eq!(lines.len(), 2);
        assert_ne!(lines[0], lines[1]);
        for l in lines {
            assert!(l.starts_with(takes.to_str().unwrap()) && l.ends_with(".wav"), "{l}");
        }
    }

    #[test]
    fn the_take_is_deleted_after_a_success() {
        let d = temp_dir("del-ok");
        transcribe_with(&sh("echo hi"), &d.join("t.py"), &d.join("takes"), &wav(100), "small.en", SEC).unwrap();
        assert_eq!(files_in(&d.join("takes")), 0);
    }

    #[test]
    fn the_take_is_deleted_after_a_failure() {
        let d = temp_dir("del-fail");
        let err = transcribe_with(&sh("echo 'error: unreadable audio' >&2; exit 11"), &d.join("t.py"), &d.join("takes"), &wav(100), "small.en", SEC).unwrap_err();
        assert!(err.contains("unreadable audio"), "{err}");
        assert_eq!(files_in(&d.join("takes")), 0);
    }

    #[test]
    fn the_take_is_deleted_after_a_timeout() {
        let d = temp_dir("del-timeout");
        let err = transcribe_with(&sh("sleep 5"), &d.join("t.py"), &d.join("takes"), &wav(100), "small.en", Duration::from_millis(300)).unwrap_err();
        assert!(err.contains("timed out"), "{err}");
        assert_eq!(files_in(&d.join("takes")), 0);
    }

    #[test]
    fn a_take_with_no_speech_gives_empty_text_not_an_error() {
        let d = temp_dir("silence");
        let text = transcribe_with(&sh("exit 0"), &d.join("t.py"), &d.join("takes"), &wav(100), "small.en", SEC).unwrap();
        assert_eq!(text, "");
    }

    // ---- the last take that came back empty is kept, so a missed word can be examined (P11 mic debugging)

    #[test]
    fn a_take_with_no_text_is_kept_as_the_last_empty_take() {
        let d = temp_dir("keep-empty");
        let takes = d.join("takes");
        let mut bytes = wav(300);
        for (i, b) in bytes.iter_mut().enumerate().skip(44) {
            *b = (i % 7) as u8;
        }
        let text = transcribe_with(&sh("exit 0"), &d.join("t.py"), &takes, &bytes, "small.en", SEC).unwrap();
        assert_eq!(text, "");
        assert_eq!(last_empty_take_path(&takes), takes.join("last-empty-take.wav"));
        assert_eq!(std::fs::read(last_empty_take_path(&takes)).unwrap(), bytes);
        assert_eq!(files_in(&takes), 1);
    }

    #[test]
    fn output_that_is_only_whitespace_counts_as_no_text() {
        let d = temp_dir("keep-blank");
        let takes = d.join("takes");
        let text = transcribe_with(&sh("echo '   '"), &d.join("t.py"), &takes, &wav(100), "small.en", SEC).unwrap();
        assert_eq!(text, "");
        assert!(last_empty_take_path(&takes).is_file());
        assert_eq!(files_in(&takes), 1);
    }

    #[test]
    fn a_newer_empty_take_replaces_the_older_one() {
        let d = temp_dir("keep-replace");
        let takes = d.join("takes");
        let first = wav(100);
        let second = wav(200);
        transcribe_with(&sh("exit 0"), &d.join("t.py"), &takes, &first, "small.en", SEC).unwrap();
        transcribe_with(&sh("exit 0"), &d.join("t.py"), &takes, &second, "small.en", SEC).unwrap();
        assert_eq!(std::fs::read(last_empty_take_path(&takes)).unwrap(), second);
        assert_eq!(files_in(&takes), 1);
    }

    #[test]
    fn a_take_with_text_is_still_deleted_and_leaves_the_kept_empty_take_alone() {
        let d = temp_dir("keep-text");
        let takes = d.join("takes");
        let empty = wav(100);
        transcribe_with(&sh("exit 0"), &d.join("t.py"), &takes, &empty, "small.en", SEC).unwrap();
        transcribe_with(&sh("echo hello"), &d.join("t.py"), &takes, &wav(200), "small.en", SEC).unwrap();
        assert_eq!(files_in(&takes), 1);
        assert_eq!(std::fs::read(last_empty_take_path(&takes)).unwrap(), empty);
    }

    #[test]
    fn a_failed_take_is_not_kept_as_an_empty_take() {
        let d = temp_dir("keep-fail");
        let takes = d.join("takes");
        let _ = transcribe_with(&sh("echo 'error: x' >&2; exit 11"), &d.join("t.py"), &takes, &wav(100), "small.en", SEC).unwrap_err();
        assert!(!last_empty_take_path(&takes).exists());
        assert_eq!(files_in(&takes), 0);
    }

    #[test]
    fn a_missing_faster_whisper_gives_the_install_message() {
        let d = temp_dir("not-installed");
        let err = transcribe_with(&sh("echo 'error: faster-whisper is not installed' >&2; exit 10"), &d.join("t.py"), &d.join("takes"), &wav(100), "small.en", SEC).unwrap_err();
        assert!(err.contains("pip install faster-whisper"), "{err}");
    }

    #[test]
    fn a_bad_recording_is_refused_before_anything_runs_or_is_written() {
        let d = temp_dir("bad-wav");
        let marker = d.join("ran");
        let script = format!("touch '{}'", marker.display());
        let err = transcribe_with(&sh(&script), &d.join("t.py"), &d.join("takes"), b"nope", "small.en", SEC).unwrap_err();
        assert!(err.contains("WAV"), "{err}");
        assert!(!marker.exists());
        assert!(!d.join("takes").exists());
    }

    // ---- the whole path from a voice folder

    #[test]
    fn without_the_voice_python_the_message_says_voice_input_is_not_set_up_and_nothing_is_written() {
        let d = temp_dir("no-python");
        let err = transcribe_wav(&d, &wav(100), SEC).unwrap_err();
        assert!(err.contains("not set up") && err.contains("venv/bin/python3"), "{err}");
        assert!(!d.join("transcribe.py").exists());
        assert!(!d.join("takes").exists());
    }

    #[test]
    fn a_bad_wav_is_refused_before_the_python_is_looked_for() {
        let d = temp_dir("bad-wav-first");
        let err = transcribe_wav(&d, b"nope", SEC).unwrap_err();
        assert!(err.contains("WAV"), "{err}");
    }

    #[test]
    fn text_that_is_not_base64_is_refused() {
        let d = temp_dir("bad-b64");
        let err = transcribe_base64(&d, "!!!", SEC).unwrap_err();
        assert!(err.contains("base64"), "{err}");
    }
}
