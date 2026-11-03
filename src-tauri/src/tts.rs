// Voice output (P9 batch 2). Pure helpers first: what Escanor says, how Piper is started, which voice and credit.
// Tests are written before the code (red first).

use std::path::{Path, PathBuf};

/// A Piper voice Escanor can speak with. `credit` is shown wherever its audio plays (the voices' licenses ask for it).
pub struct Voice {
    pub id: &'static str,
    pub name: &'static str,
    pub credit: &'static str,
}

pub const DEFAULT_VOICE_ID: &str = "en_GB-alba-medium";

pub const VOICES: [Voice; 2] = [
    Voice {
        id: "en_GB-alba-medium",
        name: "Alba",
        credit: "Voice: Alba (Piper en_GB-alba-medium), from the Alba speech corpus by Valentini-Botinhao and Yamagishi, University of Edinburgh, 2019, licensed CC BY 4.0.",
    },
    Voice {
        id: "en_GB-jenny_dioco-medium",
        name: "Jenny",
        credit: "Voice: Jenny (Dioco), Piper en_GB-jenny_dioco-medium.",
    },
];

pub fn find_voice(id: &str) -> Option<&'static Voice> {
    VOICES.iter().find(|v| v.id == id)
}

/// The saved choice if it names a listed voice, otherwise the default.
pub fn voice_or_default(saved: Option<&str>) -> &'static Voice {
    saved.and_then(find_voice).unwrap_or_else(|| find_voice(DEFAULT_VOICE_ID).expect("the default voice is listed"))
}

pub struct VoicePaths {
    pub python: PathBuf,
    pub model: PathBuf,
}

/// Where the Python (with piper-tts installed) and the model of voice `voice_id` live under the voice folder.
pub fn voice_paths(voice_dir: &Path, voice_id: &str) -> VoicePaths {
    VoicePaths {
        python: voice_dir.join("venv").join("bin").join("python3"),
        model: voice_dir.join("models").join(format!("{voice_id}.onnx")),
    }
}

/// Arguments for the Python that runs Piper as a module; the text to say goes to its stdin, so it never meets a shell.
/// Every value is its own argument, so paths with spaces are safe.
pub fn piper_args(model: &str, out_wav: &str) -> Vec<String> {
    ["-m", "piper", "-m", model, "-f", out_wav].iter().map(|s| s.to_string()).collect()
}

fn strip_links(s: &str) -> String {
    let mut out = String::new();
    let mut rest = s;
    while let Some(open) = rest.find('[') {
        let after = &rest[open + 1..];
        if let Some(mid) = after.find("](") {
            if let Some(close) = after[mid + 2..].find(')') {
                out.push_str(&rest[..open]);
                out.push_str(&after[..mid]);
                rest = &after[mid + 2 + close + 1..];
                continue;
            }
        }
        out.push_str(&rest[..open + 1]);
        rest = after;
    }
    out.push_str(rest);
    out
}

fn replace_bare_urls(s: &str) -> String {
    s.split_whitespace()
        .map(|tok| {
            if tok.starts_with("http://") || tok.starts_with("https://") {
                let body = tok.trim_end_matches(|c: char| ".,;:!?)".contains(c));
                format!("link{}", &tok[body.len()..])
            } else {
                tok.to_string()
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

fn strip_block_marker(line: &str) -> &str {
    let t = line.trim();
    if t.starts_with('#') {
        return t.trim_start_matches('#').trim_start();
    }
    for m in ["- ", "* ", "+ "] {
        if let Some(r) = t.strip_prefix(m) {
            return r.trim_start();
        }
    }
    let digits = t.chars().take_while(|c| c.is_ascii_digit()).count();
    if digits > 0 {
        if let Some(r) = t[digits..].strip_prefix(". ") {
            return r.trim_start();
        }
    }
    t
}

/// Turns a markdown reply into plain text that sounds right when spoken: no markup, no code, no URLs.
pub fn speakable_text(markdown: &str) -> String {
    let mut pieces: Vec<String> = Vec::new();
    let mut in_code = false;
    for line in markdown.lines() {
        if line.trim_start().starts_with("```") {
            if !in_code {
                pieces.push("The code is shown on screen.".to_string());
            }
            in_code = !in_code;
            continue;
        }
        if in_code {
            continue;
        }
        let text = replace_bare_urls(&strip_links(strip_block_marker(line)));
        let text = text.replace("**", "").replace("__", "").replace(['*', '`'], "");
        let text = text.trim();
        if text.is_empty() {
            continue;
        }
        let ends_ok = text.ends_with(['.', '!', '?', ':', ';', ',']);
        pieces.push(if ends_ok { text.to_string() } else { format!("{text}.") });
    }
    pieces.join(" ")
}

/// Cuts `text` to at most `max_chars` characters: at the last sentence end that fits, else at the last space, else hard.
pub fn limit_for_speech(text: &str, max_chars: usize) -> String {
    let chars: Vec<char> = text.chars().collect();
    if chars.len() <= max_chars {
        return text.to_string();
    }
    let head = &chars[..max_chars];
    let sentence_end = (0..head.len()).rev().find(|&i| {
        matches!(head[i], '.' | '!' | '?') && chars.get(i + 1).map_or(true, |c| c.is_whitespace())
    });
    if let Some(i) = sentence_end {
        return head[..=i].iter().collect();
    }
    if let Some(i) = head.iter().rposition(|c| c.is_whitespace()) {
        return head[..i].iter().collect::<String>().trim_end().to_string();
    }
    head.iter().collect()
}

/// The longest reply Escanor reads aloud in one go (about a minute of speech); the rest stays on screen.
pub const MAX_SPOKEN_CHARS: usize = 1200;

/// Where the voice (Python venv + model) is installed under the app data folder.
pub fn voice_dir(app_data: &Path) -> PathBuf {
    app_data.join("voice")
}

/// What to say for a reply: spoken-style text capped at MAX_SPOKEN_CHARS, or None when there is nothing to say.
pub fn plan_speech(markdown: &str) -> Option<String> {
    let said = speakable_text(markdown);
    if said.trim().is_empty() {
        return None;
    }
    let capped = limit_for_speech(&said, MAX_SPOKEN_CHARS);
    if capped.trim().is_empty() { None } else { Some(capped) }
}

/// Runs `program` with `args`, sends `input` on its stdin, and waits at most `timeout`.
/// Ok on exit status 0. Err carries the exit code and the end of stderr; after the timeout the whole process group is killed.
pub fn run_with_stdin(
    program: &Path,
    args: &[String],
    input: &str,
    timeout: std::time::Duration,
) -> Result<(), String> {
    use std::io::{Read, Write};
    use std::os::unix::process::CommandExt;
    use std::process::{Command, Stdio};
    use std::time::Instant;

    let mut child = Command::new(program)
        .args(args)
        .process_group(0)
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("cannot start {}: {e}", program.display()))?;
    let mut stdin = child.stdin.take().ok_or_else(|| "no stdin pipe".to_string())?;
    let mut stderr = child.stderr.take().ok_or_else(|| "no stderr pipe".to_string())?;
    let data = input.to_string();
    // Own threads, so a program that never reads stdin or never stops writing stderr cannot block this one.
    // A write error (the program exited early) is not ours to report; the exit status is.
    std::thread::spawn(move || {
        let _ = stdin.write_all(data.as_bytes());
    });
    let (tx, rx) = std::sync::mpsc::channel::<String>();
    std::thread::spawn(move || {
        let mut s = String::new();
        let _ = stderr.read_to_string(&mut s);
        let _ = tx.send(s);
    });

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
        std::thread::sleep(std::time::Duration::from_millis(10));
    };
    if status.success() {
        return Ok(());
    }
    let err_text = rx.recv_timeout(std::time::Duration::from_millis(500)).unwrap_or_default();
    let chars: Vec<char> = err_text.trim().chars().collect();
    let tail: String = chars[chars.len().saturating_sub(400)..].iter().collect();
    match status.code() {
        Some(code) => Err(format!("{} exited with code {code}: {tail}", program.display())),
        None => Err(format!("{} was stopped by a signal: {tail}", program.display())),
    }
}

/// macOS audio player used for the generated WAV files.
pub const AFPLAY: &str = "/usr/bin/afplay";

/// One voice as the picker shows it.
#[derive(Debug, Clone, PartialEq)]
pub struct VoiceInfo {
    pub id: &'static str,
    pub name: &'static str,
    pub credit: &'static str,
    pub installed: bool,
    pub selected: bool,
}

/// Every listed voice, in table order. `installed` = its model file exists; `selected` = the saved choice (else the default).
pub fn voice_list(voice_dir: &Path, saved: Option<&str>) -> Vec<VoiceInfo> {
    let chosen = voice_or_default(saved).id;
    VOICES
        .iter()
        .map(|v| VoiceInfo {
            id: v.id,
            name: v.name,
            credit: v.credit,
            installed: voice_paths(voice_dir, v.id).model.is_file(),
            selected: v.id == chosen,
        })
        .collect()
}

/// Turns `text` into a WAV file at `out` with the voice `voice_id` installed under `voice_dir`.
pub fn synthesize(
    voice_dir: &Path,
    voice_id: &str,
    text: &str,
    out: &Path,
    timeout: std::time::Duration,
) -> Result<(), String> {
    if find_voice(voice_id).is_none() {
        return Err(format!("unknown voice: {voice_id}"));
    }
    let paths = voice_paths(voice_dir, voice_id);
    if !paths.model.is_file() {
        return Err(format!("voice {voice_id} is not installed: {} is missing", paths.model.display()));
    }
    if let Some(parent) = out.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("cannot create {}: {e}", parent.display()))?;
    }
    let model = paths.model.to_str().ok_or_else(|| "the model path is not valid UTF-8".to_string())?;
    let out_str = out.to_str().ok_or_else(|| "the output path is not valid UTF-8".to_string())?;
    run_with_stdin(&paths.python, &piper_args(model, out_str), text, timeout)?;
    match std::fs::metadata(out) {
        Ok(m) if m.len() > 0 => Ok(()),
        _ => Err(format!("Piper finished but wrote no audio to {}", out.display())),
    }
}

/// Plays one program at a time (the audio player). Starting a new one stops the one before; `stop` cuts it off.
pub struct Speaker {
    child: std::sync::Mutex<Option<std::process::Child>>,
}

impl Speaker {
    pub fn new() -> Speaker {
        Speaker { child: std::sync::Mutex::new(None) }
    }

    fn slot(&self) -> std::sync::MutexGuard<'_, Option<std::process::Child>> {
        self.child.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Kills the child if it still runs and reaps it (no zombie). True when it was still running.
    fn end(child: &mut std::process::Child) -> bool {
        let running = matches!(child.try_wait(), Ok(None));
        if running {
            let _ = child.kill();
        }
        let _ = child.wait();
        running
    }

    /// Starts `program args` without waiting for it, stops whatever played before, and returns the new process id.
    pub fn play(&self, program: &Path, args: &[String]) -> Result<u32, String> {
        use std::process::{Command, Stdio};
        let mut slot = self.slot();
        if let Some(mut old) = slot.take() {
            Speaker::end(&mut old);
        }
        let child = Command::new(program)
            .args(args)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| format!("cannot start {}: {e}", program.display()))?;
        let pid = child.id();
        *slot = Some(child);
        Ok(pid)
    }

    /// Stops the current playback. True when something was still playing.
    pub fn stop(&self) -> bool {
        match self.slot().take() {
            Some(mut child) => Speaker::end(&mut child),
            None => false,
        }
    }

    pub fn is_playing(&self) -> bool {
        let mut slot = self.slot();
        let running = match slot.as_mut() {
            Some(child) => matches!(child.try_wait(), Ok(None)),
            None => false,
        };
        if !running {
            *slot = None;
        }
        running
    }
}

/// What `speak_reply` did: whether anything was said, with which voice, the credit to show, and the player's process id.
#[derive(Debug, Clone, PartialEq)]
pub struct SpokenReply {
    pub spoken: bool,
    pub voice_id: &'static str,
    pub credit: &'static str,
    pub pid: Option<u32>,
}

/// Says a reply aloud: plans what to say, stops earlier audio (so its file is not rewritten while it plays), makes the
/// WAV with the saved voice (or the default), and starts `player` on it without waiting.
/// A reply with nothing to say is not an error and touches nothing.
pub fn speak_reply(
    speaker: &Speaker,
    voice_dir: &Path,
    saved_voice: Option<&str>,
    markdown: &str,
    player: &Path,
    timeout: std::time::Duration,
) -> Result<SpokenReply, String> {
    let voice = voice_or_default(saved_voice);
    let text = match plan_speech(markdown) {
        Some(t) => t,
        None => return Ok(SpokenReply { spoken: false, voice_id: voice.id, credit: voice.credit, pid: None }),
    };
    speaker.stop();
    let wav = voice_dir.join("out").join("speech.wav");
    synthesize(voice_dir, voice.id, &text, &wav, timeout)?;
    let wav_str = wav.to_str().ok_or_else(|| "the audio path is not valid UTF-8".to_string())?;
    let pid = speaker.play(player, &[wav_str.to_string()])?;
    Ok(SpokenReply { spoken: true, voice_id: voice.id, credit: voice.credit, pid: Some(pid) })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    #[test]
    fn plain_text_is_unchanged() {
        assert_eq!(speakable_text("Greetings, master. The analysis is complete."), "Greetings, master. The analysis is complete.");
    }

    #[test]
    fn empty_or_blank_text_gives_nothing_to_say() {
        assert_eq!(speakable_text(""), "");
        assert_eq!(speakable_text("  \n \n\t"), "");
    }

    #[test]
    fn bold_and_italic_markers_are_dropped() {
        assert_eq!(speakable_text("This is **bold** and *italic* and __bold2__."), "This is bold and italic and bold2.");
    }

    #[test]
    fn heading_markers_are_dropped_and_each_line_ends_in_punctuation() {
        assert_eq!(speakable_text("## Result\nAll good."), "Result. All good.");
    }

    #[test]
    fn list_items_become_short_sentences() {
        assert_eq!(speakable_text("- one\n- two\n* three"), "one. two. three.");
        assert_eq!(speakable_text("1. first\n2. second."), "first. second.");
    }

    #[test]
    fn a_line_ending_in_a_colon_or_question_mark_is_left_alone() {
        assert_eq!(speakable_text("Found these:\n- a\nShall I continue?"), "Found these: a. Shall I continue?");
    }

    #[test]
    fn a_fenced_code_block_is_replaced_by_one_short_note() {
        let md = "Here it is:\n```js\nconst a = 1;\nconsole.log(a);\n```\nDone.";
        assert_eq!(speakable_text(md), "Here it is: The code is shown on screen. Done.");
    }

    #[test]
    fn an_unclosed_code_block_does_not_read_the_code_aloud() {
        let md = "Start.\n```\nconst a = 1;";
        let said = speakable_text(md);
        assert!(!said.contains("const"), "said: {said}");
        assert!(said.starts_with("Start."));
    }

    #[test]
    fn inline_code_keeps_its_text_without_backticks() {
        assert_eq!(speakable_text("Call `run_tests` now."), "Call run_tests now.");
    }

    #[test]
    fn links_say_their_text_and_bare_urls_say_link() {
        assert_eq!(speakable_text("Read [the docs](https://example.com/a?b=1) first."), "Read the docs first.");
        assert_eq!(speakable_text("See https://example.com/a/b now."), "See link now.");
    }

    #[test]
    fn long_text_is_cut_at_the_last_sentence_end_that_fits() {
        assert_eq!(limit_for_speech("One two. Three four five six.", 20), "One two.");
    }

    #[test]
    fn short_text_is_not_cut() {
        assert_eq!(limit_for_speech("Short one.", 100), "Short one.");
    }

    #[test]
    fn without_a_sentence_end_the_cut_is_at_the_last_space() {
        assert_eq!(limit_for_speech("abcdefghij klmnopqrstuv", 15), "abcdefghij");
    }

    #[test]
    fn without_any_space_the_cut_counts_characters_not_bytes() {
        assert_eq!(limit_for_speech("ééééé", 3), "ééé");
    }

    #[test]
    fn piper_runs_as_a_python_module_with_the_paths_as_single_arguments() {
        let args = piper_args("/a b/models/v.onnx", "/tmp/x y/out.wav");
        assert_eq!(args, vec!["-m", "piper", "-m", "/a b/models/v.onnx", "-f", "/tmp/x y/out.wav"]);
    }

    #[test]
    fn voice_files_live_under_the_voice_folder() {
        let p = voice_paths(Path::new("/data/voice"), "en_GB-jenny_dioco-medium");
        assert_eq!(p.python, Path::new("/data/voice/venv/bin/python3"));
        assert_eq!(p.model, Path::new("/data/voice/models/en_GB-jenny_dioco-medium.onnx"));
    }

    #[test]
    fn the_listed_voices_are_alba_and_jenny_with_unique_ids() {
        let ids: Vec<&str> = VOICES.iter().map(|v| v.id).collect();
        let names: Vec<&str> = VOICES.iter().map(|v| v.name).collect();
        assert_eq!(ids, vec!["en_GB-alba-medium", "en_GB-jenny_dioco-medium"]);
        assert_eq!(names, vec!["Alba", "Jenny"]);
    }

    #[test]
    fn alba_is_the_default_voice_and_is_listed() {
        assert_eq!(DEFAULT_VOICE_ID, "en_GB-alba-medium");
        assert!(find_voice(DEFAULT_VOICE_ID).is_some());
    }

    #[test]
    fn an_unknown_voice_id_is_not_found() {
        assert!(find_voice("en_US-nobody-medium").is_none());
        assert!(find_voice("").is_none());
    }

    #[test]
    fn a_missing_or_unknown_choice_falls_back_to_the_default_voice() {
        assert_eq!(voice_or_default(None).id, DEFAULT_VOICE_ID);
        assert_eq!(voice_or_default(Some("nope")).id, DEFAULT_VOICE_ID);
        assert_eq!(voice_or_default(Some("en_GB-jenny_dioco-medium")).id, "en_GB-jenny_dioco-medium");
    }

    #[test]
    fn alba_credit_names_the_corpus_license_and_university() {
        let c = find_voice("en_GB-alba-medium").unwrap().credit;
        assert!(c.contains("Alba"), "{c}");
        assert!(c.contains("CC BY 4.0"), "{c}");
        assert!(c.contains("University of Edinburgh"), "{c}");
    }

    #[test]
    fn jenny_credit_uses_the_required_attribution_text() {
        let c = find_voice("en_GB-jenny_dioco-medium").unwrap().credit;
        assert!(c.contains("Jenny (Dioco)"), "{c}");
    }

    #[test]
    fn every_credit_names_its_own_voice() {
        for v in VOICES.iter() {
            assert!(v.credit.contains(v.name), "{}: {}", v.id, v.credit);
        }
    }
}

#[cfg(test)]
mod run_tests {
    use super::*;
    use std::path::Path;
    use std::time::{Duration, Instant};

    fn temp_file(tag: &str) -> std::path::PathBuf {
        let n = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos();
        std::env::temp_dir().join(format!("escanor-tts-{tag}-{}-{n}.txt", std::process::id()))
    }

    fn sh(script: &str, extra: &[&str]) -> Vec<String> {
        let mut v = vec!["-c".to_string(), script.to_string(), "sh".to_string()];
        v.extend(extra.iter().map(|s| s.to_string()));
        v
    }

    #[test]
    fn the_voice_folder_is_under_the_app_data_folder() {
        assert_eq!(voice_dir(Path::new("/data/app")), Path::new("/data/app/voice"));
    }

    #[test]
    fn blank_text_plans_no_speech() {
        assert_eq!(plan_speech(""), None);
        assert_eq!(plan_speech("  \n "), None);
        assert_eq!(plan_speech("```\ncode only\n```").as_deref(), Some("The code is shown on screen."));
    }

    #[test]
    fn planned_speech_has_no_markup() {
        assert_eq!(plan_speech("**Hi** there").as_deref(), Some("Hi there."));
    }

    #[test]
    fn planned_speech_is_capped_and_ends_at_a_sentence() {
        let long = "This is a sentence. ".repeat(500);
        let said = plan_speech(&long).unwrap();
        assert!(said.chars().count() <= MAX_SPOKEN_CHARS, "{} chars", said.chars().count());
        assert!(said.ends_with('.'));
    }

    #[test]
    fn the_input_reaches_the_program_on_stdin() {
        let out = temp_file("stdin");
        let args = sh("cat > \"$1\"", &[out.to_str().unwrap()]);
        run_with_stdin(Path::new("/bin/sh"), &args, "Greetings, master.", Duration::from_secs(5)).unwrap();
        assert_eq!(std::fs::read_to_string(&out).unwrap(), "Greetings, master.");
        let _ = std::fs::remove_file(&out);
    }

    #[test]
    fn a_failing_program_reports_its_exit_code_and_stderr() {
        let err = run_with_stdin(Path::new("/bin/sh"), &sh("echo boom >&2; exit 3", &[]), "x", Duration::from_secs(5)).unwrap_err();
        assert!(err.contains('3'), "{err}");
        assert!(err.contains("boom"), "{err}");
    }

    #[test]
    fn a_missing_program_says_it_cannot_start() {
        let err = run_with_stdin(Path::new("/no/such/python3"), &[], "x", Duration::from_secs(5)).unwrap_err();
        assert!(err.contains("cannot start"), "{err}");
        assert!(err.contains("/no/such/python3"), "{err}");
    }

    #[test]
    fn a_program_that_runs_too_long_is_killed() {
        let started = Instant::now();
        let err = run_with_stdin(Path::new("/bin/sh"), &sh("sleep 5", &[]), "x", Duration::from_millis(300)).unwrap_err();
        assert!(err.contains("timed out"), "{err}");
        assert!(started.elapsed() < Duration::from_secs(3), "took {:?}", started.elapsed());
    }

    #[test]
    fn a_program_that_never_reads_stdin_does_not_hang_the_caller() {
        let big = "x".repeat(1_000_000);
        let started = Instant::now();
        let res = run_with_stdin(Path::new("/bin/sh"), &sh("sleep 5", &[]), &big, Duration::from_millis(300));
        assert!(res.unwrap_err().contains("timed out"));
        assert!(started.elapsed() < Duration::from_secs(3), "took {:?}", started.elapsed());
    }

    #[test]
    fn a_program_that_exits_without_reading_is_not_an_error() {
        let big = "x".repeat(1_000_000);
        run_with_stdin(Path::new("/bin/sh"), &sh("exit 0", &[]), &big, Duration::from_secs(5)).unwrap();
    }

    // Needs every listed voice installed in the app data folder (see the install step); run with --ignored.
    #[test]
    #[ignore]
    fn speaks_for_real_with_every_listed_voice() {
        let home = std::env::var("HOME").unwrap();
        let dir = voice_dir(&Path::new(&home).join("Library/Application Support/com.vivekkumar.escanor"));
        for v in VOICES.iter() {
            let paths = voice_paths(&dir, v.id);
            let out = std::env::temp_dir().join(format!("escanor-real-voice-{}-{}.wav", v.id, std::process::id()));
            let args = piper_args(paths.model.to_str().unwrap(), out.to_str().unwrap());
            run_with_stdin(&paths.python, &args, "Greetings, master.", Duration::from_secs(60))
                .unwrap_or_else(|e| panic!("{}: {e}", v.id));
            let size = std::fs::metadata(&out).unwrap().len();
            let _ = std::fs::remove_file(&out);
            assert!(size > 10_000, "{}: wav is only {size} bytes", v.id);
        }
    }
}

#[cfg(test)]
mod speaker_tests {
    use super::*;
    use std::path::Path;
    use std::time::{Duration, Instant};

    fn temp_dir(tag: &str) -> std::path::PathBuf {
        let n = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos();
        let d = std::env::temp_dir().join(format!("escanor-speaker-{tag}-{}-{n}", std::process::id()));
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    fn sh(script: &str) -> Vec<String> {
        vec!["-c".to_string(), script.to_string()]
    }

    fn alive(pid: u32) -> bool {
        std::process::Command::new("kill").args(["-0", &pid.to_string()]).status().unwrap().success()
    }

    fn wait_until(mut cond: impl FnMut() -> bool) -> bool {
        let start = Instant::now();
        while start.elapsed() < Duration::from_secs(3) {
            if cond() {
                return true;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
        false
    }

    #[test]
    fn the_voice_list_marks_installed_models_and_the_selected_voice() {
        let dir = temp_dir("list");
        std::fs::create_dir_all(dir.join("models")).unwrap();
        std::fs::write(dir.join("models").join("en_GB-alba-medium.onnx"), b"x").unwrap();
        let list = voice_list(&dir, Some("en_GB-jenny_dioco-medium"));
        assert_eq!(list.len(), 2);
        assert_eq!((list[0].id, list[0].installed, list[0].selected), ("en_GB-alba-medium", true, false));
        assert_eq!((list[1].id, list[1].installed, list[1].selected), ("en_GB-jenny_dioco-medium", false, true));
        assert_eq!(list[0].name, "Alba");
        assert!(list[1].credit.contains("Jenny (Dioco)"));
    }

    #[test]
    fn with_no_saved_choice_the_default_voice_is_the_selected_one() {
        let dir = temp_dir("default");
        let list = voice_list(&dir, None);
        let selected: Vec<&str> = list.iter().filter(|v| v.selected).map(|v| v.id).collect();
        assert_eq!(selected, vec![DEFAULT_VOICE_ID]);
        assert!(list.iter().all(|v| !v.installed));
    }

    #[test]
    fn a_stale_saved_choice_still_selects_exactly_one_voice() {
        let dir = temp_dir("stale");
        let list = voice_list(&dir, Some("en_US-gone-medium"));
        assert_eq!(list.iter().filter(|v| v.selected).count(), 1);
        assert!(list.iter().find(|v| v.id == DEFAULT_VOICE_ID).unwrap().selected);
    }

    #[test]
    fn synthesizing_with_a_voice_that_is_not_installed_says_so() {
        let dir = temp_dir("missing");
        let out = dir.join("out.wav");
        let err = synthesize(&dir, "en_GB-alba-medium", "Hello.", &out, Duration::from_secs(5)).unwrap_err();
        assert!(err.contains("not installed"), "{err}");
        assert!(err.contains("en_GB-alba-medium"), "{err}");
    }

    #[test]
    fn synthesizing_an_unlisted_voice_is_refused() {
        let dir = temp_dir("unlisted");
        let out = dir.join("out.wav");
        let err = synthesize(&dir, "en_US-nobody-medium", "Hello.", &out, Duration::from_secs(5)).unwrap_err();
        assert!(err.contains("unknown voice"), "{err}");
    }

    #[test]
    fn a_new_speaker_is_not_playing() {
        let sp = Speaker::new();
        assert!(!sp.is_playing());
        assert!(!sp.stop());
    }

    #[test]
    fn play_starts_a_program_and_stop_ends_it() {
        let sp = Speaker::new();
        let pid = sp.play(Path::new("/bin/sh"), &sh("sleep 5")).unwrap();
        assert!(sp.is_playing());
        assert!(alive(pid));
        assert!(sp.stop());
        assert!(wait_until(|| !alive(pid)), "process {pid} still alive after stop");
        assert!(!sp.is_playing());
        assert!(!sp.stop());
    }

    #[test]
    fn a_second_play_stops_the_first() {
        let sp = Speaker::new();
        let first = sp.play(Path::new("/bin/sh"), &sh("sleep 5")).unwrap();
        let second = sp.play(Path::new("/bin/sh"), &sh("sleep 5")).unwrap();
        assert_ne!(first, second);
        assert!(wait_until(|| !alive(first)), "first process {first} still alive");
        assert!(sp.is_playing());
        sp.stop();
        assert!(wait_until(|| !alive(second)));
    }

    #[test]
    fn a_program_that_finishes_by_itself_is_no_longer_playing() {
        let sp = Speaker::new();
        sp.play(Path::new("/bin/sh"), &sh("exit 0")).unwrap();
        assert!(wait_until(|| !sp.is_playing()));
    }

    #[test]
    fn play_reports_a_program_that_cannot_start() {
        let sp = Speaker::new();
        let err = sp.play(Path::new("/no/such/player"), &[]).unwrap_err();
        assert!(err.contains("cannot start"), "{err}");
        assert!(!sp.is_playing());
    }
}

#[cfg(test)]
mod speak_reply_tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;
    use std::time::Duration;

    const TIMEOUT: Duration = Duration::from_secs(10);

    fn temp_dir(tag: &str) -> PathBuf {
        let n = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos();
        let d = std::env::temp_dir().join(format!("escanor-reply-{tag}-{}-{n}", std::process::id()));
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    fn script(path: &Path, body: &str) {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, format!("#!/bin/sh\n{body}\n")).unwrap();
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o755)).unwrap();
    }

    /// A voice folder whose "Python" is a shell script that acts like `python3 -m piper -m MODEL -f OUT`:
    /// it saves the text from stdin to OUT.txt, its arguments to OUT.args, whether the process in `prior.pid`
    /// was still alive at that moment to OUT.prior, and writes a small file to OUT.
    fn fake_voice_dir(tag: &str, installed: &[&str]) -> PathBuf {
        let dir = temp_dir(tag);
        let prior = dir.join("prior.pid");
        script(
            &dir.join("venv").join("bin").join("python3"),
            &format!(
                "out=\"\"; args=\"\"\nwhile [ $# -gt 0 ]; do if [ \"$1\" = \"-f\" ]; then out=\"$2\"; fi; args=\"$args $1\"; shift; done\n\
                 cat > \"$out.txt\"\necho \"$args\" > \"$out.args\"\n\
                 if [ -f \"{p}\" ] && kill -0 \"$(cat \"{p}\")\" 2>/dev/null; then echo alive > \"$out.prior\"; else echo dead > \"$out.prior\"; fi\n\
                 printf 'RIFFfake' > \"$out\"",
                p = prior.display()
            ),
        );
        std::fs::create_dir_all(dir.join("models")).unwrap();
        for v in installed {
            std::fs::write(dir.join("models").join(format!("{v}.onnx")), b"x").unwrap();
        }
        dir
    }

    /// A "player" that records its arguments to `args.txt` next to it and then waits (like afplay playing audio).
    fn fake_player(dir: &Path) -> PathBuf {
        let p = dir.join("player.sh");
        script(&p, &format!("echo \"$@\" > \"{}\"\nexec sleep 30", dir.join("args.txt").display()));
        p
    }

    fn wav(dir: &Path) -> PathBuf {
        dir.join("out").join("speech.wav")
    }

    fn read(p: &Path) -> String {
        std::fs::read_to_string(p).unwrap_or_default()
    }

    fn wait_for_file(p: &Path) -> bool {
        for _ in 0..150 {
            if p.is_file() {
                return true;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
        false
    }

    #[test]
    fn a_reply_with_nothing_to_say_is_not_spoken_and_needs_no_voice_folder() {
        let dir = temp_dir("empty"); // no venv, no models
        let sp = Speaker::new();
        let r = speak_reply(&sp, &dir, None, "   \n\n", Path::new("/nonexistent/player"), TIMEOUT).unwrap();
        assert!(!r.spoken);
        assert_eq!(r.pid, None);
        assert!(!sp.is_playing());
        assert!(!wav(&dir).exists());
    }

    #[test]
    fn a_reply_is_made_into_audio_with_the_default_voice_and_played() {
        let dir = fake_voice_dir("default", &[DEFAULT_VOICE_ID]);
        let player = fake_player(&dir);
        let sp = Speaker::new();
        let r = speak_reply(&sp, &dir, None, "**Greetings**, master. See [docs](http://x.y).", &player, TIMEOUT).unwrap();
        assert!(r.spoken);
        assert_eq!(r.voice_id, DEFAULT_VOICE_ID);
        assert_eq!(r.credit, find_voice(DEFAULT_VOICE_ID).unwrap().credit);
        assert!(r.pid.is_some());
        assert!(sp.is_playing());
        // what Piper received is the spoken-style text, not the markdown
        let said = read(&dir.join("out").join("speech.wav.txt"));
        assert_eq!(said.trim(), plan_speech("**Greetings**, master. See [docs](http://x.y).").unwrap().trim());
        assert!(!said.contains("**") && !said.contains("http"));
        // the player was handed the wav path
        assert!(wait_for_file(&dir.join("args.txt")));
        assert_eq!(read(&dir.join("args.txt")).trim(), wav(&dir).to_str().unwrap());
        sp.stop();
    }

    #[test]
    fn the_saved_voice_speaks_and_its_credit_is_returned() {
        let jenny = "en_GB-jenny_dioco-medium";
        let dir = fake_voice_dir("saved", &[DEFAULT_VOICE_ID, jenny]);
        let player = fake_player(&dir);
        let sp = Speaker::new();
        let r = speak_reply(&sp, &dir, Some(jenny), "Hello master.", &player, TIMEOUT).unwrap();
        assert_eq!(r.voice_id, jenny);
        assert!(r.credit.contains("Jenny (Dioco)"));
        let args = read(&dir.join("out").join("speech.wav.args"));
        assert!(args.contains(&format!("{jenny}.onnx")), "{args}");
        sp.stop();
    }

    #[test]
    fn a_saved_voice_that_is_no_longer_listed_falls_back_to_the_default() {
        let dir = fake_voice_dir("stale", &[DEFAULT_VOICE_ID]);
        let player = fake_player(&dir);
        let sp = Speaker::new();
        let r = speak_reply(&sp, &dir, Some("en_GB-gone-medium"), "Hello master.", &player, TIMEOUT).unwrap();
        assert_eq!(r.voice_id, DEFAULT_VOICE_ID);
        sp.stop();
    }

    #[test]
    fn earlier_audio_is_stopped_before_the_audio_file_is_rewritten() {
        let dir = fake_voice_dir("order", &[DEFAULT_VOICE_ID]);
        let player = fake_player(&dir);
        let sp = Speaker::new();
        let first = sp.play(Path::new("/bin/sleep"), &["30".to_string()]).unwrap();
        std::fs::write(dir.join("prior.pid"), first.to_string()).unwrap();
        speak_reply(&sp, &dir, None, "Second reply.", &player, TIMEOUT).unwrap();
        // at the moment Piper ran, the earlier player was already gone
        assert_eq!(read(&dir.join("out").join("speech.wav.prior")).trim(), "dead");
        sp.stop();
    }

    #[test]
    fn a_voice_that_is_not_installed_is_an_error_naming_it_and_nothing_plays() {
        let dir = fake_voice_dir("missing", &[]);
        let player = fake_player(&dir);
        let sp = Speaker::new();
        let e = speak_reply(&sp, &dir, None, "Hello master.", &player, TIMEOUT).unwrap_err();
        assert!(e.contains(DEFAULT_VOICE_ID), "{e}");
        assert!(!sp.is_playing());
    }

    #[test]
    fn a_player_that_cannot_start_is_an_error_naming_it() {
        let dir = fake_voice_dir("noplayer", &[DEFAULT_VOICE_ID]);
        let sp = Speaker::new();
        let e = speak_reply(&sp, &dir, None, "Hello master.", Path::new("/nonexistent/player"), TIMEOUT).unwrap_err();
        assert!(e.contains("/nonexistent/player"), "{e}");
        assert!(!sp.is_playing());
    }

    #[test]
    fn a_piper_that_fails_is_an_error_and_nothing_plays() {
        let dir = fake_voice_dir("piperfail", &[DEFAULT_VOICE_ID]);
        script(&dir.join("venv").join("bin").join("python3"), "echo boom >&2\nexit 3");
        let player = fake_player(&dir);
        let sp = Speaker::new();
        let e = speak_reply(&sp, &dir, None, "Hello master.", &player, TIMEOUT).unwrap_err();
        assert!(e.contains("boom") || e.contains('3'), "{e}");
        assert!(!sp.is_playing());
    }
}
