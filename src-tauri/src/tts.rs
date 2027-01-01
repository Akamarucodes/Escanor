// Voice output (P9 batch 2). Pure helpers first: what Escanor says, how Piper is started, which voice and credit.
// Tests are written before the code (red first).

use std::path::{Path, PathBuf};

/// How Piper speaks a voice. Piper's own defaults are length_scale 1.0, noise_scale 0.667, noise_w 0.8, sentence_silence 0.2.
/// length_scale above 1 slows the speech; noise_scale and noise_w add variation in pitch and rhythm;
/// sentence_silence is the pause in seconds after each sentence.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Tuning {
    pub length_scale: f32,
    pub noise_scale: f32,
    pub noise_w: f32,
    pub sentence_silence: f32,
}

/// A Piper voice Escanor can speak with. `credit` is shown wherever its audio plays (the voices' licenses ask for it).
pub struct Voice {
    pub id: &'static str,
    pub name: &'static str,
    pub credit: &'static str,
    pub tuning: Tuning,
}

pub const DEFAULT_VOICE_ID: &str = "en_GB-alba-medium";

pub const VOICES: [Voice; 2] = [
    Voice {
        id: "en_GB-alba-medium",
        name: "Alba",
        credit: "Voice: Alba (Piper en_GB-alba-medium), from the Alba speech corpus by Valentini-Botinhao and Yamagishi, University of Edinburgh, 2019, licensed CC BY 4.0.",
        tuning: Tuning { length_scale: 1.08, noise_scale: 0.72, noise_w: 0.9, sentence_silence: 0.4 },
    },
    Voice {
        id: "en_GB-jenny_dioco-medium",
        name: "Jenny",
        credit: "Voice: Jenny (Dioco), Piper en_GB-jenny_dioco-medium.",
        tuning: Tuning { length_scale: 1.15, noise_scale: 0.72, noise_w: 0.9, sentence_silence: 0.4 },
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
pub fn piper_args(model: &str, out_wav: &str, tuning: &Tuning) -> Vec<String> {
    vec![
        "-m".to_string(),
        "piper".to_string(),
        "-m".to_string(),
        model.to_string(),
        "-f".to_string(),
        out_wav.to_string(),
        "--length-scale".to_string(),
        tuning.length_scale.to_string(),
        "--noise-scale".to_string(),
        tuning.noise_scale.to_string(),
        "--noise-w-scale".to_string(),
        tuning.noise_w.to_string(),
        "--sentence-silence".to_string(),
        tuning.sentence_silence.to_string(),
    ]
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

// The ">" marks of a quoted line, however deep, are not words.
fn strip_quote(line: &str) -> &str {
    let mut rest = line.trim_start();
    while let Some(after) = rest.strip_prefix('>') {
        rest = after.trim_start();
    }
    rest
}

// The rule under a table's heading: cells of dashes, each with an optional colon at either end.
fn is_table_rule(line: &str) -> bool {
    let line = line.trim();
    line.contains('|')
        && line.trim_matches('|').split('|').all(|cell| {
            let cell = cell.trim();
            let cell = cell.strip_prefix(':').unwrap_or(cell);
            let cell = cell.strip_suffix(':').unwrap_or(cell);
            !cell.is_empty() && cell.chars().all(|c| c == '-')
        })
}

// A table row as it is said: its cells with commas between them. "\|" and a pipe inside code are part of a cell.
fn table_row(line: &str) -> String {
    let mut cells = vec![String::new()];
    let mut in_tick = false;
    let mut chars = line.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '\\' if chars.peek() == Some(&'|') => {
                if let (Some(cell), Some(pipe)) = (cells.last_mut(), chars.next()) {
                    cell.push(pipe);
                }
            }
            '|' if !in_tick => cells.push(String::new()),
            _ => {
                in_tick ^= c == '`';
                if let Some(cell) = cells.last_mut() {
                    cell.push(c);
                }
            }
        }
    }
    cells.iter().map(|c| c.trim()).filter(|c| !c.is_empty()).collect::<Vec<_>>().join(", ")
}

// A line of three or more "-", "*" or "_", spaces allowed, draws a rule and says nothing.
fn is_rule_line(line: &str) -> bool {
    let mut marks = line.chars().filter(|c| !c.is_whitespace());
    let Some(first) = marks.next() else { return false };
    let mut count = 1;
    matches!(first, '-' | '*' | '_') && marks.all(|c| {
        count += 1;
        c == first
    }) && count >= 3
}

// The box of a checklist item: an empty one says nothing, a ticked one says that the item is done.
fn without_box(item: &str) -> String {
    for (mark, said) in [("[ ]", ""), ("[x]", "Done: "), ("[X]", "Done: ")] {
        if let Some(rest) = item.strip_prefix(mark) {
            if rest.starts_with(' ') {
                return format!("{said}{}", rest.trim_start());
            }
            if rest.is_empty() {
                return String::new();
            }
        }
    }
    item.to_string()
}

// A line that may open or end a block of code: how many backticks it begins with (three or more) and what follows them. A line
// with another backtick further on is text, as the screen draws it (FENCE in src/markdown.js).
fn fence(line: &str) -> Option<(usize, &str)> {
    let rest = line.trim_start_matches('`');
    let ticks = line.len() - rest.len();
    (ticks >= 3 && !rest.contains('`')).then(|| (ticks, rest.trim()))
}

/// Turns a markdown reply into plain text that sounds right when spoken: no markup, no code, no URLs.
pub fn speakable_text(markdown: &str) -> String {
    let mut pieces: Vec<String> = Vec::new();
    let mut code = 0; // the backticks that opened the block of code we are in; 0 outside one
    let mut quoted_code = false;
    let mut in_table = false;
    let mut lines = markdown.lines().peekable();
    while let Some(line) = lines.next() {
        // A block of code inside a quote ends with its quote.
        if code > 0 && quoted_code && !line.trim_start().starts_with('>') {
            code = 0;
        }
        // Inside code that is not quoted, a ">" is part of the code, so "> ```" there does not end it.
        let line = if code > 0 && !quoted_code { line.trim_start() } else {
            quoted_code = line.trim_start().starts_with('>');
            strip_quote(line)
        };
        if let Some((ticks, after)) = fence(line) {
            if code == 0 {
                in_table = false;
                pieces.push("The code is shown on screen.".to_string());
                code = ticks;
                continue;
            }
            if ticks >= code && after.is_empty() {
                code = 0;
                continue;
            }
        }
        if code > 0 {
            continue;
        }
        if is_rule_line(line) {
            in_table = false;
            continue;
        }
        let row;
        in_table = in_table && line.contains('|');
        if !in_table && line.contains('|') && lines.peek().is_some_and(|next| is_table_rule(strip_quote(next))) {
            lines.next();
            in_table = true;
        }
        let said = if in_table {
            row = table_row(line);
            row.as_str()
        } else {
            let item = strip_block_marker(line);
            // only after a list mark: "[x] marks the spot" at the start of a sentence stays as it is
            row = if item != line.trim() && !line.trim().starts_with('#') { without_box(item) } else { item.to_string() };
            row.as_str()
        };
        let text = replace_bare_urls(&strip_links(said));
        let text = text.replace("**", "").replace("__", "").replace("~~", "").replace(['*', '`'], "");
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

const GREETING: &str = "Greetings, master.";

/// When the speech starts with the greeting and more words follow, the greeting is left out of the audio, because every way
/// of saying it left an audible pause in Alba (measured on the user's Mac). Only the text sent to Piper changes: the reply shown
/// in the app keeps its greeting. A reply that is only the greeting, or has it anywhere else, is returned unchanged.
fn without_greeting(said: &str) -> String {
    if let Some(rest) = said.strip_prefix(GREETING) {
        if rest.starts_with(' ') && !rest.trim().is_empty() {
            return rest.trim_start().to_string();
        }
    }
    said.to_string()
}

/// What to say for a reply: spoken-style text capped at MAX_SPOKEN_CHARS, or None when there is nothing to say.
pub fn plan_speech(markdown: &str) -> Option<String> {
    let said = without_greeting(&speakable_text(markdown));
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
    use std::process::{Command, Stdio};
    use std::time::Instant;

    let mut command = Command::new(program);
    command.args(args).stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::piped());
    let (mut child, _helper) = crate::children::spawn(&mut command)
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
    let voice = find_voice(voice_id).ok_or_else(|| format!("unknown voice: {voice_id}"))?;
    let paths = voice_paths(voice_dir, voice_id);
    if !paths.model.is_file() {
        return Err(format!("voice {voice_id} is not installed: {} is missing", paths.model.display()));
    }
    if let Some(parent) = out.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("cannot create {}: {e}", parent.display()))?;
    }
    let model = paths.model.to_str().ok_or_else(|| "the model path is not valid UTF-8".to_string())?;
    let out_str = out.to_str().ok_or_else(|| "the output path is not valid UTF-8".to_string())?;
    run_with_stdin(&paths.python, &piper_args(model, out_str, &voice.tuning), text, timeout)?;
    match std::fs::metadata(out) {
        Ok(m) if m.len() > 0 => Ok(()),
        _ => Err(format!("Piper finished but wrote no audio to {}", out.display())),
    }
}

/// The audio files made and still to be played, each with a number that says which making of it this is, so removing what was
/// played never takes a newer file of the same name.
type Files = std::sync::Mutex<std::collections::HashMap<PathBuf, u64>>;

fn locked<T>(mutex: &std::sync::Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|e| e.into_inner())
}

/// Removes `path`, unless a newer file has taken its place since `number` was read.
fn discard_file(files: &Files, path: &Path, number: u64) {
    let mut files = locked(files);
    if files.get(path) == Some(&number) {
        files.remove(path);
        let _ = std::fs::remove_file(path);
    }
}

/// Plays one program at a time (the audio player). Starting a new one stops the one before; `stop` cuts it off.
/// Spoken audio does not stay on disk: a file is removed once it has played, and `stop` removes all of them.
pub struct Speaker {
    child: std::sync::Arc<std::sync::Mutex<Option<std::process::Child>>>,
    /// Counts the stops. It only changes while `child` is locked.
    turn: std::sync::atomic::AtomicU64,
    files: std::sync::Arc<Files>,
    made: std::sync::atomic::AtomicU64,
}

impl Speaker {
    pub fn new() -> Speaker {
        Speaker {
            child: Default::default(),
            turn: std::sync::atomic::AtomicU64::new(0),
            files: Default::default(),
            made: std::sync::atomic::AtomicU64::new(0),
        }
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
        Speaker::start(&mut self.slot(), program, args)
    }

    fn start(slot: &mut Option<std::process::Child>, program: &Path, args: &[String]) -> Result<u32, String> {
        use std::process::{Command, Stdio};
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

    /// How many times speech has been stopped. A chunk made before a stop is neither kept nor played after it.
    pub fn turn(&self) -> u64 {
        self.turn.load(std::sync::atomic::Ordering::SeqCst)
    }

    /// Like `play`, but only when nothing has been stopped since `turn` was read; None then.
    pub fn play_if(&self, turn: u64, program: &Path, args: &[String]) -> Result<Option<u32>, String> {
        let mut slot = self.slot();
        if self.turn() != turn {
            return Ok(None);
        }
        Speaker::start(&mut slot, program, args).map(Some)
    }

    /// Renames `from` to `to` when nothing has been stopped since `turn` was read, else removes `from`. True when renamed.
    pub fn keep_if(&self, turn: u64, from: &Path, to: &Path) -> Result<bool, String> {
        let _slot = self.slot();
        if self.turn() != turn {
            let _ = std::fs::remove_file(from);
            return Ok(false);
        }
        std::fs::rename(from, to).map_err(|e| format!("cannot keep {}: {e}", to.display()))?;
        self.hold(to);
        Ok(true)
    }

    /// Notes a finished audio file, to be removed when it is done with. Returns its number.
    fn hold(&self, path: &Path) -> u64 {
        let number = self.made.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        locked(&self.files).insert(path.to_path_buf(), number);
        number
    }

    fn holding(&self, path: &Path) -> Option<u64> {
        locked(&self.files).get(path).copied()
    }

    fn discard(&self, path: &Path, number: u64) {
        discard_file(&self.files, path, number);
    }

    /// Removes `path` once the player `pid` no longer plays it. It only looks at the player, so `wait` still answers for it.
    fn discard_after(&self, pid: u32, path: PathBuf, number: u64) {
        let (child, files) = (self.child.clone(), self.files.clone());
        std::thread::spawn(move || {
            while locked(&child).as_mut().filter(|c| c.id() == pid).is_some_and(|c| matches!(c.try_wait(), Ok(None))) {
                std::thread::sleep(std::time::Duration::from_millis(50));
            }
            discard_file(&files, &path, number);
        });
    }

    /// Waits until the player `pid` ends. True when it played to the end, false when it was stopped or replaced.
    /// One that runs longer than `limit` is stopped.
    pub fn wait(&self, pid: u32, limit: std::time::Duration) -> Result<bool, String> {
        let started = std::time::Instant::now();
        loop {
            {
                // the lock is held only to look, so stop() is never kept waiting
                let mut slot = self.slot();
                let Some(child) = slot.as_mut().filter(|c| c.id() == pid) else {
                    return Ok(false);
                };
                match child.try_wait() {
                    Ok(Some(status)) => {
                        *slot = None;
                        return if status.success() { Ok(true) } else { Err(format!("the audio player failed: {status}")) };
                    }
                    Ok(None) => {}
                    Err(e) => return Err(format!("cannot wait for the audio player: {e}")),
                }
                if started.elapsed() >= limit {
                    if let Some(mut child) = slot.take() {
                        Speaker::end(&mut child);
                    }
                    return Err("the audio player took too long and was stopped".to_string());
                }
            }
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
    }

    /// Stops the current playback and removes the audio that was playing or waiting. True when something was still playing.
    pub fn stop(&self) -> bool {
        let mut slot = self.slot();
        self.turn.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        let was_playing = match slot.take() {
            Some(mut child) => Speaker::end(&mut child),
            None => false,
        };
        for (path, _) in locked(&self.files).drain() {
            let _ = std::fs::remove_file(path);
        }
        was_playing
    }

    #[cfg(test)]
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

/// One piece of a reply that is spoken while the rest is still arriving: whether audio was made and kept, the stop count
/// to play it with, the voice and its credit.
#[derive(Debug, Clone, PartialEq)]
pub struct SpokenChunk {
    pub spoken: bool,
    pub turn: u64,
    pub voice_id: &'static str,
    pub credit: &'static str,
}

/// How many chunk files there are. A reply has at most three chunks waiting, so none is overwritten before it was played.
const CHUNK_SLOTS: u32 = 8;

/// The WAV file of chunk `id`.
pub fn chunk_wav(voice_dir: &Path, id: u32) -> PathBuf {
    voice_dir.join("out").join(format!("chunk-{}.wav", id % CHUNK_SLOTS))
}

/// An audio file untouched for this long, that this run does not hold, is nobody's (Piper and the player are stopped well before).
const STALE_AUDIO: std::time::Duration = std::time::Duration::from_secs(600);

/// Removes audio that an earlier run left behind when the app was quit: finished or half made. Best effort.
fn remove_stale_audio(speaker: &Speaker, out_dir: &Path) {
    let Ok(entries) = std::fs::read_dir(out_dir) else { return };
    for entry in entries.flatten() {
        if !entry.file_name().to_string_lossy().ends_with(".wav") || speaker.holding(&entry.path()).is_some() {
            continue;
        }
        let age = entry.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok());
        if age.is_some_and(|age| age > STALE_AUDIO) {
            let _ = std::fs::remove_file(entry.path());
        }
    }
}

/// Makes the audio of chunk `id` of a reply with the saved voice (or the default). `turn` is `speaker.turn()` from when the
/// chunk was asked for: after a stop the audio is not made, or thrown away. Piper writes a temporary file that is renamed
/// into place, so a late chunk can never overwrite a newer one.
#[allow(clippy::too_many_arguments)]
pub fn make_chunk(
    speaker: &Speaker,
    turn: u64,
    voice_dir: &Path,
    saved_voice: Option<&str>,
    id: u32,
    markdown: &str,
    timeout: std::time::Duration,
) -> Result<SpokenChunk, String> {
    let voice = voice_or_default(saved_voice);
    let chunk = |spoken| SpokenChunk { spoken, turn, voice_id: voice.id, credit: voice.credit };
    let Some(text) = plan_speech(markdown) else {
        return Ok(chunk(false));
    };
    if speaker.turn() != turn {
        return Ok(chunk(false));
    }
    remove_stale_audio(speaker, &voice_dir.join("out"));
    let wav = chunk_wav(voice_dir, id);
    let part = wav.with_extension(format!("{id}-{turn}.part.wav"));
    if let Err(e) = synthesize(voice_dir, voice.id, &text, &part, timeout) {
        let _ = std::fs::remove_file(&part);
        return Err(e);
    }
    Ok(chunk(speaker.keep_if(turn, &part, &wav)?))
}

/// Plays chunk `id`, waits for it and removes its file. False when speech was stopped before or while it played.
pub fn play_chunk(
    speaker: &Speaker,
    turn: u64,
    voice_dir: &Path,
    id: u32,
    player: &Path,
    limit: std::time::Duration,
) -> Result<bool, String> {
    let path = chunk_wav(voice_dir, id);
    let wav = path.to_str().ok_or_else(|| "the audio path is not valid UTF-8".to_string())?;
    let number = speaker.holding(&path);
    let result = match speaker.play_if(turn, player, &[wav.to_string()]) {
        Ok(None) => return Ok(false), // stopped before it played: the stop removed it
        Ok(Some(pid)) => speaker.wait(pid, limit),
        Err(e) => Err(e),
    };
    // played, stopped, replaced or unplayable: it is not wanted again
    if let Some(number) = number {
        speaker.discard(&path, number);
    }
    result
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
    remove_stale_audio(speaker, &voice_dir.join("out"));
    let wav = voice_dir.join("out").join("speech.wav");
    if let Err(e) = synthesize(voice_dir, voice.id, &text, &wav, timeout) {
        let _ = std::fs::remove_file(&wav);
        return Err(e);
    }
    let number = speaker.hold(&wav);
    let wav_str = wav.to_str().ok_or_else(|| "the audio path is not valid UTF-8".to_string())?;
    let pid = match speaker.play(player, &[wav_str.to_string()]) {
        Ok(pid) => pid,
        Err(e) => {
            speaker.discard(&wav, number);
            return Err(e);
        }
    };
    speaker.discard_after(pid, wav.clone(), number);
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
    fn a_table_is_read_row_by_row_without_its_pipes_and_rule_line() {
        let md = "| Name | Age |\n|:-----|----:|\n| Asha | 31 |\nBo | 4";
        assert_eq!(speakable_text(md), "Name, Age. Asha, 31. Bo, 4.");
    }

    #[test]
    fn rule_lines_are_not_read() {
        assert_eq!(speakable_text("One.\n\n---\n\n***\n___\n- - -\n> ----\nTwo."), "One. Two.");
        assert_eq!(speakable_text("- one\n--\n* two"), "one. --. two.");
    }

    #[test]
    fn strikethrough_marks_and_checklist_boxes_are_not_read() {
        assert_eq!(speakable_text("~~Old~~ new."), "Old new.");
        assert_eq!(speakable_text("- [ ] buy milk\n- [x] call Asha\n1. [X] done thing"), "buy milk. Done: call Asha. Done: done thing.");
        assert_eq!(speakable_text("See [x] in the list."), "See [x] in the list.");
        assert_eq!(speakable_text("[x] marks the spot."), "[x] marks the spot.");
        assert_eq!(speakable_text("- [x](https://a.co) y"), "x y.");
    }

    #[test]
    fn a_table_ends_where_the_pipes_end_and_a_pipe_inside_code_stays_in_its_cell() {
        assert_eq!(speakable_text("A | B\n--|--\n1 | 2\nThen.\nUse a || b here."), "A, B. 1, 2. Then. Use a || b here.");
        assert_eq!(speakable_text("| `p || q` | x |\n|---|---|"), "p || q, x.");
    }

    #[test]
    fn a_quote_mark_inside_code_does_not_end_the_code_and_quoted_code_is_not_read() {
        assert_eq!(speakable_text("```\n> ```\nsecret\n```\nDone."), "The code is shown on screen. Done.");
        assert_eq!(speakable_text("> ```\n> secret\n> ```\n> Done."), "The code is shown on screen. Done.");
    }

    #[test]
    fn quote_marks_are_not_read_and_pipes_in_ordinary_text_are_kept() {
        assert_eq!(speakable_text("> ## Note\n>> - take care"), "Note. take care.");
        assert_eq!(speakable_text("Use a || b here."), "Use a || b here.");
        assert_eq!(speakable_text("Cost: 3 > 2."), "Cost: 3 > 2.");
    }

    // p258: the fences are the ones the screen knows (src/markdown.js)
    #[test]
    fn a_longer_fence_holds_shorter_ones_and_a_fence_with_a_language_does_not_end_the_code() {
        assert_eq!(speakable_text("````md\n```js\nsecret\n```\n````\nDone."), "The code is shown on screen. Done.");
        assert_eq!(speakable_text("```\n```python\nsecret\n```\nDone."), "The code is shown on screen. Done.");
    }

    #[test]
    fn backticks_closed_on_the_same_line_are_not_a_fence_and_the_rest_is_read() {
        assert_eq!(speakable_text("```npm i``` then run.\nDone."), "npm i then run. Done.");
    }

    #[test]
    fn code_left_open_inside_a_quote_ends_with_the_quote() {
        assert_eq!(speakable_text("> ```\n> secret\nDone."), "The code is shown on screen. Done.");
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

    fn sample_tuning() -> Tuning {
        Tuning { length_scale: 1.25, noise_scale: 0.75, noise_w: 0.9, sentence_silence: 0.4 }
    }

    #[test]
    fn piper_runs_as_a_python_module_with_the_paths_as_single_arguments() {
        let args = piper_args("/a b/models/v.onnx", "/tmp/x y/out.wav", &sample_tuning());
        assert_eq!(args[..6].to_vec(), vec!["-m", "piper", "-m", "/a b/models/v.onnx", "-f", "/tmp/x y/out.wav"]);
    }

    // Flag names checked against piper-tts 1.8.0 on the user's Mac (python3 -m piper --help).
    #[test]
    fn piper_gets_the_pace_variation_and_pause_options() {
        let args = piper_args("/m.onnx", "/o.wav", &sample_tuning());
        assert_eq!(
            args,
            vec![
                "-m", "piper", "-m", "/m.onnx", "-f", "/o.wav",
                "--length-scale", "1.25", "--noise-scale", "0.75", "--noise-w-scale", "0.9", "--sentence-silence", "0.4",
            ]
        );
    }

    #[test]
    fn every_voice_has_tuning_inside_safe_bounds() {
        for v in VOICES.iter() {
            let t = v.tuning;
            assert!((1.0..=1.5).contains(&t.length_scale), "{}: length_scale {}", v.id, t.length_scale);
            assert!((0.5..=0.9).contains(&t.noise_scale), "{}: noise_scale {}", v.id, t.noise_scale);
            assert!((0.6..=1.1).contains(&t.noise_w), "{}: noise_w {}", v.id, t.noise_w);
            assert!((0.2..=0.8).contains(&t.sentence_silence), "{}: sentence_silence {}", v.id, t.sentence_silence);
        }
    }

    // After the first tuning (Jenny 1.25) she measured 3.03 words/s and still felt slower to the user than Alba (2.83 words/s)
    // and he asked for her to be faster, so her length_scale must come down.
    #[test]
    fn jenny_is_sped_up_from_the_first_tuning() {
        let jenny = find_voice("en_GB-jenny_dioco-medium").unwrap().tuning.length_scale;
        assert!(jenny <= 1.2, "jenny length_scale is still {jenny}");
    }

    // Measured on the same 30-word text with Piper's defaults: Alba 3.41 words/s, Jenny 3.99 words/s.
    #[test]
    fn jenny_is_slowed_more_than_alba_because_she_speaks_faster() {
        let alba = find_voice("en_GB-alba-medium").unwrap().tuning.length_scale;
        let jenny = find_voice("en_GB-jenny_dioco-medium").unwrap().tuning.length_scale;
        assert!(jenny > alba, "jenny {jenny} must be above alba {alba}");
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

    // The user decided the spoken greeting is left out: every way of saying it left an audible pause in Alba. The written reply keeps
    // the greeting (speakable_text is unchanged) and the model still addresses him as master; only the audio starts at the next words.
    #[test]
    fn the_greeting_is_not_spoken_when_more_words_follow() {
        assert_eq!(
            plan_speech("Greetings, master. I am so sorry to hear that.").as_deref(),
            Some("I am so sorry to hear that.")
        );
    }

    #[test]
    fn the_greeting_on_its_own_line_is_not_spoken() {
        assert_eq!(
            plan_speech("Greetings, master.\n\nI have run the analysis.").as_deref(),
            Some("I have run the analysis.")
        );
    }

    #[test]
    fn the_greeting_is_not_spoken_before_markdown_either() {
        assert_eq!(
            plan_speech("Greetings, master. **Done**: the analysis has finished.").as_deref(),
            Some("Done: the analysis has finished.")
        );
    }

    #[test]
    fn the_written_reply_still_starts_with_the_greeting() {
        assert!(speakable_text("Greetings, master. I am so sorry to hear that.").starts_with("Greetings, master."));
    }

    #[test]
    fn a_greeting_alone_is_left_as_it_is() {
        assert_eq!(plan_speech("Greetings, master.").as_deref(), Some("Greetings, master."));
    }

    #[test]
    fn a_greeting_that_is_not_at_the_start_is_left_as_it_is() {
        assert_eq!(
            plan_speech("Hello there. Greetings, master. Done.").as_deref(),
            Some("Hello there. Greetings, master. Done.")
        );
    }

    #[test]
    fn a_greeting_followed_by_dots_is_left_as_it_is() {
        assert_eq!(plan_speech("Greetings, master... well.").as_deref(), Some("Greetings, master... well."));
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
            let args = piper_args(paths.model.to_str().unwrap(), out.to_str().unwrap(), &v.tuning);
            run_with_stdin(&paths.python, &args, "Greetings, master.", Duration::from_secs(60))
                .unwrap_or_else(|e| panic!("{}: {e}", v.id));
            let size = std::fs::metadata(&out).unwrap().len();
            let _ = std::fs::remove_file(&out);
            assert!(size > 10_000, "{}: wav is only {size} bytes", v.id);
        }
    }

    /// Seconds of audio in a WAV file, read from its fmt and data chunks.
    fn wav_seconds(b: &[u8]) -> Option<f64> {
        if b.len() < 12 || &b[0..4] != b"RIFF" || &b[8..12] != b"WAVE" {
            return None;
        }
        let mut pos = 12usize;
        let mut bytes_per_sec: Option<f64> = None;
        while pos + 8 <= b.len() {
            let id = &b[pos..pos + 4];
            let size = u32::from_le_bytes([b[pos + 4], b[pos + 5], b[pos + 6], b[pos + 7]]) as usize;
            let body = pos + 8;
            if id == b"fmt " {
                if body + 16 > b.len() {
                    return None;
                }
                let channels = u16::from_le_bytes([b[body + 2], b[body + 3]]) as f64;
                let rate = u32::from_le_bytes([b[body + 4], b[body + 5], b[body + 6], b[body + 7]]) as f64;
                let bits = u16::from_le_bytes([b[body + 14], b[body + 15]]) as f64;
                bytes_per_sec = Some(rate * channels * bits / 8.0);
            } else if id == b"data" {
                let bps = bytes_per_sec?;
                if bps <= 0.0 {
                    return None;
                }
                let len = size.min(b.len() - body);
                return Some(len as f64 / bps);
            }
            pos = body + size + (size % 2);
        }
        None
    }

    fn make_wav(rate: u32, data_bytes: usize) -> Vec<u8> {
        let mut v = Vec::new();
        v.extend_from_slice(b"RIFF");
        v.extend_from_slice(&((36 + data_bytes) as u32).to_le_bytes());
        v.extend_from_slice(b"WAVEfmt ");
        v.extend_from_slice(&16u32.to_le_bytes());
        v.extend_from_slice(&1u16.to_le_bytes());
        v.extend_from_slice(&1u16.to_le_bytes());
        v.extend_from_slice(&rate.to_le_bytes());
        v.extend_from_slice(&(rate * 2).to_le_bytes());
        v.extend_from_slice(&2u16.to_le_bytes());
        v.extend_from_slice(&16u16.to_le_bytes());
        v.extend_from_slice(b"data");
        v.extend_from_slice(&(data_bytes as u32).to_le_bytes());
        v.extend(std::iter::repeat(0u8).take(data_bytes));
        v
    }

    #[test]
    fn wav_seconds_reads_the_length_of_mono_16_bit_audio() {
        let secs = wav_seconds(&make_wav(22050, 22050 * 2 * 3)).unwrap();
        assert!((secs - 3.0).abs() < 1e-9, "{secs}");
    }

    #[test]
    fn wav_seconds_rejects_files_that_are_not_wav() {
        assert_eq!(wav_seconds(b"not a wav file at all"), None);
        assert_eq!(wav_seconds(&[]), None);
    }

    #[test]
    fn wav_seconds_needs_the_fmt_chunk_before_the_data_chunk() {
        let mut v = Vec::new();
        v.extend_from_slice(b"RIFF");
        v.extend_from_slice(&40u32.to_le_bytes());
        v.extend_from_slice(b"WAVEdata");
        v.extend_from_slice(&4u32.to_le_bytes());
        v.extend_from_slice(&[0, 0, 0, 0]);
        assert_eq!(wav_seconds(&v), None);
    }

    #[test]
    fn wav_seconds_uses_only_the_bytes_that_are_really_there() {
        let mut v = make_wav(22050, 22050 * 2);
        v.truncate(v.len() - 22050); // the header still claims 1 s, only 0.5 s is left
        let secs = wav_seconds(&v).unwrap();
        assert!((secs - 0.5).abs() < 1e-9, "{secs}");
    }

    /// Mono 16-bit samples of a WAV file with their sample rate.
    fn wav_samples(b: &[u8]) -> Option<(u32, Vec<i16>)> {
        if b.len() < 12 || &b[0..4] != b"RIFF" || &b[8..12] != b"WAVE" {
            return None;
        }
        let mut pos = 12usize;
        let mut rate: Option<u32> = None;
        while pos + 8 <= b.len() {
            let id = &b[pos..pos + 4];
            let size = u32::from_le_bytes([b[pos + 4], b[pos + 5], b[pos + 6], b[pos + 7]]) as usize;
            let body = pos + 8;
            if id == b"fmt " {
                if body + 16 > b.len() {
                    return None;
                }
                let channels = u16::from_le_bytes([b[body + 2], b[body + 3]]);
                let bits = u16::from_le_bytes([b[body + 14], b[body + 15]]);
                if channels != 1 || bits != 16 {
                    return None;
                }
                rate = Some(u32::from_le_bytes([b[body + 4], b[body + 5], b[body + 6], b[body + 7]]));
            } else if id == b"data" {
                let r = rate?;
                let len = size.min(b.len() - body);
                let samples = b[body..body + len].chunks_exact(2).map(|c| i16::from_le_bytes([c[0], c[1]])).collect();
                return Some((r, samples));
            }
            pos = body + size + (size % 2);
        }
        None
    }

    /// The longest stretch of near-silence between two sounding moments, in seconds, looking only at the first
    /// `max_secs` of audio. A 10 ms window counts as quiet when every sample in it is below `threshold`.
    /// Silence before the first sound and after the last sound does not count.
    fn longest_gap_seconds(rate: u32, samples: &[i16], max_secs: f64, threshold: u16) -> f64 {
        let win = (rate as usize / 100).max(1);
        let limit = ((max_secs * rate as f64) as usize).min(samples.len());
        let loud: Vec<bool> = samples[..limit].chunks(win).map(|w| w.iter().any(|x| x.unsigned_abs() >= threshold)).collect();
        let (Some(first), Some(last)) = (loud.iter().position(|&l| l), loud.iter().rposition(|&l| l)) else {
            return 0.0;
        };
        let mut longest = 0usize;
        let mut run = 0usize;
        for &l in &loud[first..=last] {
            if l {
                run = 0;
            } else {
                run += 1;
                longest = longest.max(run);
            }
        }
        longest as f64 * win as f64 / rate as f64
    }

    /// Every stretch of near-silence between two sounding moments that lasts at least `min_secs`, as (start, length) in seconds,
    /// looking only at the first `max_secs` of audio. Windows and threshold work as in longest_gap_seconds.
    fn gaps_between_sounds(rate: u32, samples: &[i16], max_secs: f64, threshold: u16, min_secs: f64) -> Vec<(f64, f64)> {
        let win = (rate as usize / 100).max(1);
        let limit = ((max_secs * rate as f64) as usize).min(samples.len());
        let loud: Vec<bool> = samples[..limit].chunks(win).map(|w| w.iter().any(|x| x.unsigned_abs() >= threshold)).collect();
        let (Some(first), Some(last)) = (loud.iter().position(|&l| l), loud.iter().rposition(|&l| l)) else {
            return Vec::new();
        };
        let secs = |n: usize| n as f64 * win as f64 / rate as f64;
        let mut gaps = Vec::new();
        let mut run_start: Option<usize> = None;
        for i in first..=last {
            if loud[i] {
                if let Some(st) = run_start.take() {
                    if secs(i - st) >= min_secs {
                        gaps.push((secs(st), secs(i - st)));
                    }
                }
            } else if run_start.is_none() {
                run_start = Some(i);
            }
        }
        gaps
    }

    fn tone(n: usize) -> Vec<i16> {
        (0..n).map(|i| if i % 2 == 0 { 8000 } else { -8000 }).collect()
    }

    #[test]
    fn the_gap_between_two_sounds_is_measured() {
        let mut s = tone(11025);
        s.extend(std::iter::repeat(0i16).take(8820));
        s.extend(tone(11025));
        let gap = longest_gap_seconds(22050, &s, 10.0, 300);
        assert!((gap - 0.4).abs() <= 0.011, "{gap}");
    }

    #[test]
    fn silence_before_and_after_the_sound_is_not_a_gap() {
        let mut s = vec![0i16; 22050];
        s.extend(tone(6615));
        s.extend(vec![0i16; 22050]);
        assert_eq!(longest_gap_seconds(22050, &s, 10.0, 300), 0.0);
    }

    #[test]
    fn all_silence_has_no_gap() {
        assert_eq!(longest_gap_seconds(22050, &vec![0i16; 44100], 10.0, 300), 0.0);
    }

    #[test]
    fn a_gap_after_the_time_limit_is_not_counted() {
        let mut s = tone(11025);
        s.extend(tone(11025));
        s.extend(vec![0i16; 22050]);
        s.extend(tone(11025));
        assert_eq!(longest_gap_seconds(22050, &s, 1.0, 300), 0.0);
    }

    #[test]
    fn every_gap_is_listed_with_its_start_and_length() {
        let mut s = tone(6615); // 0.3 s
        s.extend(std::iter::repeat(0i16).take(4410)); // 0.2 s
        s.extend(tone(6615));
        s.extend(std::iter::repeat(0i16).take(11025)); // 0.5 s
        s.extend(tone(6615));
        let gaps = gaps_between_sounds(22050, &s, 10.0, 300, 0.1);
        assert_eq!(gaps.len(), 2, "{gaps:?}");
        // Windows are 10 ms and a window that touches a sound counts as sound, so a gap can lose up to one window at each end.
        assert!((gaps[0].0 - 0.3).abs() <= 0.011 && (gaps[0].1 - 0.2).abs() <= 0.021, "{gaps:?}");
        assert!((gaps[1].0 - 0.8).abs() <= 0.011 && (gaps[1].1 - 0.5).abs() <= 0.021, "{gaps:?}");
    }

    #[test]
    fn gaps_shorter_than_the_minimum_are_not_listed() {
        let mut s = tone(6615);
        s.extend(std::iter::repeat(0i16).take(1100)); // 0.05 s
        s.extend(tone(6615));
        assert!(gaps_between_sounds(22050, &s, 10.0, 300, 0.1).is_empty());
    }

    #[test]
    fn leading_and_trailing_silence_and_gaps_after_the_limit_are_not_listed() {
        let mut s = vec![0i16; 22050];
        s.extend(tone(6615));
        s.extend(vec![0i16; 22050]);
        assert!(gaps_between_sounds(22050, &s, 10.0, 300, 0.1).is_empty());
        let mut t = tone(11025);
        t.extend(vec![0i16; 11025]);
        t.extend(tone(11025));
        assert!(gaps_between_sounds(22050, &t, 0.9, 300, 0.1).is_empty());
    }

    #[test]
    fn wav_samples_reads_back_what_was_written() {
        let samples = vec![1i16, -2, 300, -32768, 32767];
        let mut wav = make_wav(22050, samples.len() * 2);
        for (i, s) in samples.iter().enumerate() {
            let b = s.to_le_bytes();
            wav[44 + 2 * i] = b[0];
            wav[44 + 2 * i + 1] = b[1];
        }
        assert_eq!(wav_samples(&wav), Some((22050, samples)));
    }

    #[test]
    fn wav_samples_rejects_stereo_and_non_wav() {
        assert_eq!(wav_samples(b"nope"), None);
        let mut wav = make_wav(22050, 4);
        wav[22] = 2; // two channels
        assert_eq!(wav_samples(&wav), None);
    }

    // Needs every listed voice installed; run with --ignored --nocapture. Prints every quiet gap of 0.10 s or more in the first
    // 3.5 s for four spellings of the same greeting, so the choice rests on what Piper really does. Asserts only that audio exists.
    #[test]
    #[ignore]
    fn real_greeting_gaps_by_spelling() {
        let rest = "I am so sorry to hear that you had a rough day.";
        let variants: Vec<(&str, String)> = vec![
            ("period", format!("Greetings, master. {rest}")),
            ("comma-comma", format!("Greetings, master, {rest}")),
            ("plan_speech", plan_speech(&format!("Greetings, master. {rest}")).unwrap()),
            ("no-first-comma", format!("Greetings master, {rest}")),
            ("no-commas", format!("Greetings master {rest}")),
        ];
        let home = std::env::var("HOME").unwrap();
        let dir = voice_dir(&Path::new(&home).join("Library/Application Support/com.vivekkumar.escanor"));
        for v in VOICES.iter() {
            for (tag, text) in &variants {
                let out = std::env::temp_dir().join(format!("escanor-spell-{tag}-{}-{}.wav", v.id, std::process::id()));
                synthesize(&dir, v.id, text, &out, Duration::from_secs(60)).unwrap_or_else(|e| panic!("{}: {e}", v.id));
                let (rate, samples) = wav_samples(&std::fs::read(&out).unwrap()).expect("a mono 16-bit wav");
                let _ = std::fs::remove_file(&out);
                assert!(!samples.is_empty(), "{} {tag}: no audio", v.id);
                let gaps: Vec<String> = gaps_between_sounds(rate, &samples, 3.5, 300, 0.10)
                    .iter()
                    .map(|(st, len)| format!("{st:.2}s+{len:.2}s"))
                    .collect();
                println!("SPELL {} {tag}: [{}]  text: {text}", v.id, gaps.join(", "));
            }
        }
    }

    // Needs every listed voice installed; run with --ignored --nocapture. Goes through synthesize(), the code the app uses.
    // Before tuning, the same text gave Alba 3.41 and Jenny 3.99 words/s.
    #[test]
    #[ignore]
    fn real_voices_speak_at_a_similar_calm_pace() {
        let text = "Greetings, master. I am so sorry to hear that you had a rough day. Come and sit down, and tell me all about it. I am right here for you.";
        let words = text.split_whitespace().count() as f64;
        let home = std::env::var("HOME").unwrap();
        let dir = voice_dir(&Path::new(&home).join("Library/Application Support/com.vivekkumar.escanor"));
        let mut rates: Vec<(&str, f64)> = Vec::new();
        for v in VOICES.iter() {
            let out = std::env::temp_dir().join(format!("escanor-pace-{}-{}.wav", v.id, std::process::id()));
            synthesize(&dir, v.id, text, &out, Duration::from_secs(60)).unwrap_or_else(|e| panic!("{}: {e}", v.id));
            let secs = wav_seconds(&std::fs::read(&out).unwrap()).expect("a readable wav");
            let _ = std::fs::remove_file(&out);
            let rate = words / secs;
            println!("PACE {}: {:.2} s, {:.2} words/s", v.id, secs, rate);
            rates.push((v.id, rate));
        }
        for (id, rate) in &rates {
            assert!((2.6..=3.4).contains(rate), "{id}: {rate:.2} words/s is outside 2.6..3.4");
        }
        let max = rates.iter().map(|r| r.1).fold(f64::MIN, f64::max);
        let min = rates.iter().map(|r| r.1).fold(f64::MAX, f64::min);
        // 10% after the first tuning (2.83 vs 3.03); widened to 20% because the user asked for Jenny to be faster.
        assert!(max / min <= 1.20, "voices differ by {:.0}%", (max / min - 1.0) * 100.0);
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

    // ---- speaking while the reply streams (P121) ----

    fn chunk_dir(tag: &str) -> PathBuf {
        let n = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos();
        let dir = std::env::temp_dir().join(format!("escanor-chunk-{tag}-{}-{n}", std::process::id()));
        std::fs::create_dir_all(dir.join("models")).unwrap();
        std::fs::write(dir.join("models").join(format!("{DEFAULT_VOICE_ID}.onnx")), b"x").unwrap();
        // the "Python": writes the text it is given into the output file; "fail" in the text makes it fail
        chunk_script(
            &dir.join("venv").join("bin").join("python3"),
            "out=\"\"\nwhile [ $# -gt 0 ]; do if [ \"$1\" = \"-f\" ]; then out=\"$2\"; fi; shift; done\n\
             said=$(cat)\nprintf '%s' \"$said\" > \"$out\"\ncase \"$said\" in *fail*) echo broken >&2; exit 3;; esac",
        );
        dir
    }

    fn chunk_script(path: &Path, body: &str) {
        use std::os::unix::fs::PermissionsExt;
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, format!("#!/bin/sh\n{body}\n")).unwrap();
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o755)).unwrap();
    }

    fn made(speaker: &Speaker, dir: &Path, id: u32, text: &str) -> Result<SpokenChunk, String> {
        make_chunk(speaker, speaker.turn(), dir, None, id, text, std::time::Duration::from_secs(20))
    }

    fn out_files(dir: &Path) -> Vec<String> {
        let mut names: Vec<String> = std::fs::read_dir(dir.join("out"))
            .map(|d| d.map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect())
            .unwrap_or_default();
        names.sort();
        names
    }

    #[test]
    fn chunk_files_are_numbered_in_eight_slots() {
        let dir = Path::new("/v");
        assert_eq!(chunk_wav(dir, 0), Path::new("/v/out/chunk-0.wav"));
        assert_eq!(chunk_wav(dir, 7), Path::new("/v/out/chunk-7.wav"));
        assert_eq!(chunk_wav(dir, 8), Path::new("/v/out/chunk-0.wav"));
        assert_eq!(chunk_wav(dir, 19), Path::new("/v/out/chunk-3.wav"));
    }

    #[test]
    fn every_stop_adds_one_to_the_turn_and_playing_does_not() {
        let speaker = Speaker::new();
        assert_eq!(speaker.turn(), 0);
        speaker.stop();
        assert_eq!(speaker.turn(), 1);
        speaker.play(Path::new("/bin/sleep"), &["30".to_string()]).unwrap();
        assert_eq!(speaker.turn(), 1);
        speaker.stop();
        assert_eq!(speaker.turn(), 2);
    }

    #[test]
    fn play_if_starts_the_player_only_in_the_same_turn() {
        let speaker = Speaker::new();
        let turn = speaker.turn();
        assert!(speaker.play_if(turn, Path::new("/bin/sleep"), &["30".to_string()]).unwrap().is_some());
        assert!(speaker.is_playing());
        speaker.stop();
        assert_eq!(speaker.play_if(turn, Path::new("/bin/sleep"), &["30".to_string()]).unwrap(), None);
        assert!(!speaker.is_playing());
    }

    #[test]
    fn keep_if_renames_in_the_same_turn_and_removes_after_a_stop() {
        let dir = chunk_dir("keep");
        let (from, to) = (dir.join("a.tmp"), dir.join("a.wav"));
        let speaker = Speaker::new();
        std::fs::write(&from, b"one").unwrap();
        assert!(speaker.keep_if(speaker.turn(), &from, &to).unwrap());
        assert_eq!(std::fs::read(&to).unwrap(), b"one");
        let turn = speaker.turn();
        speaker.stop();
        assert!(!to.exists(), "a stop removes the audio that was waiting");
        std::fs::write(&to, b"newer").unwrap();
        std::fs::write(&from, b"two").unwrap();
        assert!(!speaker.keep_if(turn, &from, &to).unwrap());
        assert!(!from.exists());
        assert_eq!(std::fs::read(&to).unwrap(), b"newer", "a late chunk must not overwrite a newer one");
    }

    #[test]
    fn wait_says_true_for_a_player_that_ran_to_the_end() {
        let speaker = Speaker::new();
        let pid = speaker.play(Path::new("/bin/sleep"), &["0.2".to_string()]).unwrap();
        let started = std::time::Instant::now();
        assert_eq!(speaker.wait(pid, std::time::Duration::from_secs(10)), Ok(true));
        assert!(started.elapsed() >= std::time::Duration::from_millis(150), "did not wait for the end");
    }

    #[test]
    fn wait_says_false_when_speech_is_stopped_while_it_plays() {
        let speaker = Speaker::new();
        let pid = speaker.play(Path::new("/bin/sleep"), &["30".to_string()]).unwrap();
        std::thread::scope(|s| {
            let waiting = s.spawn(|| speaker.wait(pid, std::time::Duration::from_secs(20)));
            std::thread::sleep(std::time::Duration::from_millis(200));
            assert!(!waiting.is_finished(), "returned while the player was still running");
            assert!(speaker.stop());
            assert_eq!(waiting.join().unwrap(), Ok(false));
        });
    }

    #[test]
    fn wait_says_false_for_a_player_that_another_one_replaced() {
        let speaker = Speaker::new();
        let first = speaker.play(Path::new("/bin/sleep"), &["30".to_string()]).unwrap();
        speaker.play(Path::new("/bin/sleep"), &["30".to_string()]).unwrap();
        assert_eq!(speaker.wait(first, std::time::Duration::from_secs(5)), Ok(false));
        assert!(speaker.is_playing(), "waiting for the old one must not touch the new one");
        speaker.stop();
    }

    #[test]
    fn wait_reports_a_player_that_failed() {
        let speaker = Speaker::new();
        let pid = speaker.play(Path::new("/bin/sh"), &["-c".to_string(), "exit 7".to_string()]).unwrap();
        let e = speaker.wait(pid, std::time::Duration::from_secs(10)).unwrap_err();
        assert!(e.contains("the audio player failed"), "{e}");
    }

    #[test]
    fn wait_stops_a_player_that_runs_past_the_limit() {
        let speaker = Speaker::new();
        let pid = speaker.play(Path::new("/bin/sleep"), &["30".to_string()]).unwrap();
        let started = std::time::Instant::now();
        let e = speaker.wait(pid, std::time::Duration::from_millis(200)).unwrap_err();
        assert!(e.contains("took too long"), "{e}");
        assert!(started.elapsed() < std::time::Duration::from_secs(5), "the limit was not kept: {:?}", started.elapsed());
        assert!(!speaker.is_playing());
        let alive = std::process::Command::new("/bin/kill").args(["-0", &pid.to_string()]).stderr(std::process::Stdio::null()).status().unwrap();
        assert!(!alive.success(), "the player process is still there");
    }

    #[test]
    fn audio_half_made_by_an_earlier_run_is_removed_and_newer_work_is_not() {
        let dir = chunk_dir("leftover-part");
        let out = dir.join("out");
        std::fs::create_dir_all(&out).unwrap();
        // the app was quit while Piper worked: nothing removed the unfinished file
        let old = out.join("chunk-3.3-0.part.wav");
        std::fs::write(&old, b"RIFFold").unwrap();
        std::fs::File::options().write(true).open(&old).unwrap().set_modified(std::time::UNIX_EPOCH).unwrap();
        std::fs::write(out.join("chunk-4.4-0.part.wav"), b"RIFFrunning").unwrap();
        std::fs::write(out.join("chunk-5.wav"), b"RIFFold speech").unwrap();
        std::fs::File::options().write(true).open(out.join("chunk-5.wav")).unwrap().set_modified(std::time::UNIX_EPOCH).unwrap();
        made(&Speaker::new(), &dir, 1, "Hello there.").unwrap();
        let mut files = out_files(&dir);
        files.sort();
        assert_eq!(files, vec!["chunk-1.wav", "chunk-4.4-0.part.wav"]);
    }

    #[test]
    fn a_chunk_is_made_from_the_speakable_text_into_its_slot_and_no_temporary_file_stays() {
        let dir = chunk_dir("make");
        let speaker = Speaker::new();
        speaker.stop();
        let c = made(&speaker, &dir, 9, "**Hello** there.").unwrap();
        assert!(c.spoken);
        assert_eq!(c.turn, 1);
        assert_eq!(c.voice_id, DEFAULT_VOICE_ID);
        assert!(c.credit.contains("Alba"));
        assert_eq!(std::fs::read_to_string(chunk_wav(&dir, 9)).unwrap(), "Hello there.");
        assert_eq!(out_files(&dir), vec!["chunk-1.wav"]);
    }

    #[test]
    fn a_chunk_with_nothing_to_say_makes_no_audio() {
        let dir = chunk_dir("empty");
        assert_eq!(made(&Speaker::new(), &dir, 1, " \n  \n").map(|c| c.spoken), Ok(false));
        assert!(out_files(&dir).is_empty(), "{:?}", out_files(&dir));
    }

    #[test]
    fn a_chunk_asked_for_before_a_stop_is_not_made() {
        let dir = chunk_dir("stale");
        let speaker = Speaker::new();
        let turn = speaker.turn();
        speaker.stop();
        let c = make_chunk(&speaker, turn, &dir, None, 2, "Too late.", std::time::Duration::from_secs(20)).unwrap();
        assert!(!c.spoken);
        assert!(!dir.join("out").exists(), "Piper was run for a chunk nobody wants");
    }

    #[test]
    fn a_stop_while_a_chunk_is_being_made_throws_the_audio_away() {
        let dir = chunk_dir("race");
        chunk_script(
            &dir.join("venv").join("bin").join("python3"),
            "out=\"\"\nwhile [ $# -gt 0 ]; do if [ \"$1\" = \"-f\" ]; then out=\"$2\"; fi; shift; done\ncat > /dev/null\n: > \"$out.started\"\nsleep 1\nprintf 'x' > \"$out\"\nrm \"$out.started\"",
        );
        let speaker = Speaker::new();
        std::thread::scope(|s| {
            let making = s.spawn(|| made(&speaker, &dir, 3, "Hello."));
            for _ in 0..200 {
                if out_files(&dir).iter().any(|n| n.ends_with(".started")) {
                    break;
                }
                std::thread::sleep(std::time::Duration::from_millis(20));
            }
            speaker.stop();
            assert!(!making.join().unwrap().unwrap().spoken);
        });
        assert!(!chunk_wav(&dir, 3).exists());
        assert!(out_files(&dir).is_empty(), "{:?}", out_files(&dir));
    }

    #[test]
    fn a_chunk_that_piper_cannot_make_is_an_error_and_leaves_no_file() {
        let dir = chunk_dir("broken");
        let e = made(&Speaker::new(), &dir, 4, "please fail.").unwrap_err();
        assert!(e.contains("broken"), "{e}");
        assert!(out_files(&dir).is_empty(), "{:?}", out_files(&dir));
    }

    // ---- p156: spoken audio does not stay after it has played or was stopped

    const LONG: std::time::Duration = std::time::Duration::from_secs(20);

    fn wait_until(mut cond: impl FnMut() -> bool) -> bool {
        for _ in 0..250 {
            if cond() {
                return true;
            }
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
        false
    }

    #[test]
    fn a_chunk_is_removed_once_it_has_played() {
        let dir = chunk_dir("gone-played");
        let speaker = Speaker::new();
        made(&speaker, &dir, 1, "Hello.").unwrap();
        let player = dir.join("player.sh");
        chunk_script(&player, "exit 0");
        assert_eq!(play_chunk(&speaker, speaker.turn(), &dir, 1, &player, LONG), Ok(true));
        assert!(out_files(&dir).is_empty(), "{:?}", out_files(&dir));
    }

    #[test]
    fn a_stop_removes_the_chunk_that_was_playing_and_those_still_waiting() {
        let dir = chunk_dir("gone-stopped");
        let speaker = std::sync::Arc::new(Speaker::new());
        for id in 0..3 {
            made(&speaker, &dir, id, "Hello.").unwrap();
        }
        let player = dir.join("player.sh");
        chunk_script(&player, ": > \"$1.started\"\nexec sleep 30");
        let (other, d, turn, exe) = (speaker.clone(), dir.clone(), speaker.turn(), player.clone());
        let playing = std::thread::spawn(move || play_chunk(&other, turn, &d, 0, &exe, LONG));
        assert!(wait_until(|| dir.join("out").join("chunk-0.wav.started").exists()));
        speaker.stop();
        assert_eq!(playing.join().unwrap(), Ok(false));
        assert_eq!(out_files(&dir), vec!["chunk-0.wav.started"]);
    }

    #[test]
    fn a_chunk_that_cannot_be_played_is_removed_too() {
        let dir = chunk_dir("gone-failed");
        let speaker = Speaker::new();
        made(&speaker, &dir, 1, "Hello.").unwrap();
        assert!(play_chunk(&speaker, speaker.turn(), &dir, 1, Path::new("/nonexistent/player"), LONG).is_err());
        assert!(out_files(&dir).is_empty(), "{:?}", out_files(&dir));
    }

    #[test]
    fn a_newer_chunk_in_the_same_slot_is_not_removed_when_the_older_one_ends() {
        let dir = chunk_dir("same-slot");
        let speaker = std::sync::Arc::new(Speaker::new());
        made(&speaker, &dir, 1, "Older.").unwrap();
        let player = dir.join("player.sh");
        chunk_script(&player, ": > \"$1.started\"\nwhile [ ! -f \"$1.go\" ]; do sleep 0.02; done");
        let (other, d, turn, exe) = (speaker.clone(), dir.clone(), speaker.turn(), player.clone());
        let playing = std::thread::spawn(move || play_chunk(&other, turn, &d, 1, &exe, LONG));
        assert!(wait_until(|| dir.join("out").join("chunk-1.wav.started").exists()));
        made(&speaker, &dir, 9, "Newer.").unwrap();
        std::fs::write(dir.join("out").join("chunk-1.wav.go"), b"").unwrap();
        assert_eq!(playing.join().unwrap(), Ok(true));
        assert_eq!(std::fs::read_to_string(chunk_wav(&dir, 9)).unwrap(), "Newer.");
    }

    #[test]
    fn the_audio_of_a_whole_reply_is_removed_after_it_has_played() {
        let dir = chunk_dir("reply-played");
        let speaker = Speaker::new();
        let player = dir.join("player.sh");
        chunk_script(&player, ": > \"$1.started\"\nsleep 0.3");
        speak_reply(&speaker, &dir, None, "Hello there.", &player, LONG).unwrap();
        let wav = dir.join("out").join("speech.wav");
        assert!(wait_until(|| dir.join("out").join("speech.wav.started").exists()));
        assert!(wait_until(|| !wav.exists()), "the spoken reply is still on disk");
    }

    #[test]
    fn a_stop_removes_the_audio_of_a_whole_reply() {
        let dir = chunk_dir("reply-stopped");
        let speaker = Speaker::new();
        let player = dir.join("player.sh");
        chunk_script(&player, "exec sleep 30");
        speak_reply(&speaker, &dir, None, "Hello there.", &player, LONG).unwrap();
        speaker.stop();
        assert!(!dir.join("out").join("speech.wav").exists(), "the spoken reply is still on disk");
    }

    #[test]
    fn play_chunk_plays_the_slot_file_to_the_end() {
        let dir = chunk_dir("play");
        let speaker = Speaker::new();
        made(&speaker, &dir, 10, "Hello.").unwrap();
        let player = dir.join("player.sh");
        chunk_script(&player, "cp \"$1\" \"$1.played\"");
        assert_eq!(play_chunk(&speaker, speaker.turn(), &dir, 10, &player, std::time::Duration::from_secs(10)), Ok(true));
        assert_eq!(std::fs::read_to_string(dir.join("out").join("chunk-2.wav.played")).unwrap(), "Hello.");
    }

    #[test]
    fn play_chunk_does_not_play_a_chunk_from_before_a_stop() {
        let dir = chunk_dir("late");
        let speaker = Speaker::new();
        let turn = made(&speaker, &dir, 0, "Hello.").unwrap().turn;
        speaker.stop();
        let player = dir.join("player.sh");
        chunk_script(&player, ": > \"$1.played\"");
        assert_eq!(play_chunk(&speaker, turn, &dir, 0, &player, std::time::Duration::from_secs(10)), Ok(false));
        std::thread::sleep(std::time::Duration::from_millis(200));
        assert!(!dir.join("out").join("chunk-0.wav.played").exists());
    }
}
