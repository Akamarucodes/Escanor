// First-run voice setup (P11 release): a clean Mac has no voice environment, so Piper (speech out) and Whisper (mic in)
// cannot run. This file works out what is missing, plans the steps to install it (the versions that were measured to work,
// pinned), runs the plan with progress and explains failures. It uses only std so it can be tested without the app or a
// network; the Tauri command and the real command runner are in voice_cmd.rs. Tests are written before the code (red first).

use std::path::{Path, PathBuf};
use std::time::Duration;

/// The Python that comes with Apple's Command Line Tools; the voice environment of the working setup uses it (3.9.6).
pub const SYSTEM_PYTHON: &str = "/usr/bin/python3";

/// The package versions of the voice environment that was measured to work (pip freeze of the working setup, 2026-11-06).
/// Everything is pinned so a new machine gets the same result and not whatever is newest.
pub const PINNED_PACKAGES: [&str; 8] = [
    "piper-tts==1.8.0",
    "faster-whisper==1.2.1",
    "ctranslate2==4.8.5",
    "onnxruntime==1.19.2",
    "numpy==2.0.2",
    "av==15.1.0",
    "huggingface_hub==1.8.0",
    "tokenizers==0.22.2",
];

const VOICES_BASE_URL: &str = "https://huggingface.co/rhasspy/piper-voices/resolve/main";

pub const VENV_TIMEOUT: Duration = Duration::from_secs(300);
pub const PIP_TIMEOUT: Duration = Duration::from_secs(1800);
pub const DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(1200);
pub const WHISPER_FETCH_TIMEOUT: Duration = Duration::from_secs(1800);

/// The download addresses (model, config) of a Piper voice id such as "en_GB-alba-medium"
/// (language_REGION-name-quality, laid out as en/en_GB/alba/medium/ in the piper-voices repository).
pub fn voice_urls(voice_id: &str) -> Result<(String, String), String> {
    let parts: Vec<&str> = voice_id.split('-').collect();
    let clean = |p: &str| !p.is_empty() && p.chars().all(|c| c.is_ascii_alphanumeric() || c == '_');
    if parts.len() != 3 || !parts.iter().all(|p| clean(p)) || !parts[0].contains('_') {
        return Err(format!("not a Piper voice id (expected language_REGION-name-quality): {voice_id:?}"));
    }
    let family = parts[0].split('_').next().unwrap_or("");
    let model = format!("{VOICES_BASE_URL}/{family}/{}/{}/{}/{voice_id}.onnx", parts[0], parts[1], parts[2]);
    let config = format!("{model}.json");
    Ok((model, config))
}

/// What is already installed.
#[derive(Debug, Clone, PartialEq)]
pub struct SetupStatus {
    pub venv: bool,
    pub piper: bool,
    pub whisper_package: bool,
    pub voices: Vec<(String, bool)>,
    pub whisper_model: bool,
}

impl SetupStatus {
    pub fn complete(&self) -> bool {
        self.venv && self.piper && self.whisper_package && self.whisper_model && self.voices.iter().all(|(_, ok)| *ok)
    }
}

fn venv_python(voice_dir: &Path) -> PathBuf {
    voice_dir.join("venv").join("bin").join("python3")
}

/// Is a package installed in the venv? `folder` is what Python imports, `dist` the name pip files it under.
/// A stopped pip leaves the folder with only some of its files, so the folder alone is not enough: pip writes INSTALLER into
/// the dist-info only after every file is in place. The python3.x folder name is not assumed.
fn has_package(voice_dir: &Path, folder: &str, dist: &str) -> bool {
    let lib = voice_dir.join("venv").join("lib");
    let Ok(pythons) = std::fs::read_dir(lib) else { return false };
    pythons.flatten().filter(|e| e.file_name().to_string_lossy().starts_with("python")).any(|python| {
        let site = python.path().join("site-packages");
        site.join(folder).is_dir() && finished(&site, dist)
    })
}

fn finished(site: &Path, dist: &str) -> bool {
    let prefix = format!("{dist}-");
    std::fs::read_dir(site).is_ok_and(|entries| {
        entries.flatten().any(|e| {
            let name = e.file_name().to_string_lossy().into_owned();
            name.starts_with(&prefix) && name.ends_with(".dist-info") && e.path().join("INSTALLER").is_file()
        })
    })
}

/// Is the Whisper model `model` (for example "small.en") in the Hugging Face cache `hf_home`?
fn has_whisper_model(hf_home: &Path, model: &str) -> bool {
    let snapshots = hf_home.join("hub").join(format!("models--Systran--faster-whisper-{model}")).join("snapshots");
    match std::fs::read_dir(snapshots) {
        Ok(entries) => entries.flatten().any(|e| e.path().join("model.bin").is_file()),
        Err(_) => false,
    }
}

/// Looks at the files only (nothing is started), so it is quick enough to call whenever Settings opens.
pub fn status(voice_dir: &Path, voice_ids: &[&str], hf_home: &Path, whisper_model: &str) -> SetupStatus {
    SetupStatus {
        // pip too: a stopped `python3 -m venv` leaves bin/python3 without it, and running the same command again repairs that
        venv: venv_python(voice_dir).is_file() && has_package(voice_dir, "pip", "pip"),
        piper: has_package(voice_dir, "piper", "piper_tts"),
        whisper_package: has_package(voice_dir, "faster_whisper", "faster_whisper"),
        voices: voice_ids
            .iter()
            .map(|id| {
                let models = voice_dir.join("models");
                (id.to_string(), models.join(format!("{id}.onnx")).is_file() && models.join(format!("{id}.onnx.json")).is_file())
            })
            .collect(),
        whisper_model: has_whisper_model(hf_home, whisper_model),
    }
}

/// What one step does.
#[derive(Debug, Clone, PartialEq)]
pub enum Action {
    /// Run a program and expect exit code 0.
    Run { program: PathBuf, args: Vec<String> },
    /// Download `url` to `dest` (through a .part file that is renamed when the download is complete).
    Download { url: String, dest: PathBuf },
}

#[derive(Debug, Clone, PartialEq)]
pub struct Step {
    pub id: String,
    pub label: String,
    pub action: Action,
    pub timeout: Duration,
}

/// The steps that are still needed, in the order they must run. An empty plan means everything is installed.
pub fn plan(voice_dir: &Path, status: &SetupStatus, system_python: &Path, whisper_model: &str) -> Vec<Step> {
    let py = venv_python(voice_dir);
    let mut steps = Vec::new();
    if !status.venv {
        steps.push(Step {
            id: "venv".into(),
            label: "Creating the voice environment".into(),
            action: Action::Run {
                program: system_python.to_path_buf(),
                args: vec!["-m".into(), "venv".into(), voice_dir.join("venv").to_string_lossy().into_owned()],
            },
            timeout: VENV_TIMEOUT,
        });
    }
    if !status.venv || !status.piper || !status.whisper_package {
        let mut args: Vec<String> = ["-m", "pip", "install", "--disable-pip-version-check"].iter().map(|s| s.to_string()).collect();
        args.extend(PINNED_PACKAGES.iter().map(|s| s.to_string()));
        steps.push(Step {
            id: "packages".into(),
            label: "Installing the speech packages (Piper and Whisper)".into(),
            action: Action::Run { program: py.clone(), args },
            timeout: PIP_TIMEOUT,
        });
    }
    for (id, ok) in &status.voices {
        if *ok {
            continue;
        }
        if let Ok((model_url, config_url)) = voice_urls(id) {
            let models = voice_dir.join("models");
            steps.push(Step {
                id: format!("voice:{id}:config"),
                label: format!("Downloading the settings of the voice {id}"),
                action: Action::Download { url: config_url, dest: models.join(format!("{id}.onnx.json")) },
                timeout: DOWNLOAD_TIMEOUT,
            });
            steps.push(Step {
                id: format!("voice:{id}:model"),
                label: format!("Downloading the voice {id} (about 63 MB)"),
                action: Action::Download { url: model_url, dest: models.join(format!("{id}.onnx")) },
                timeout: DOWNLOAD_TIMEOUT,
            });
        }
    }
    if !status.whisper_model {
        steps.push(Step {
            id: "whisper-model".into(),
            label: format!("Downloading the Whisper model {whisper_model}"),
            action: Action::Run {
                program: py,
                args: vec![
                    "-c".into(),
                    format!("from faster_whisper import WhisperModel; WhisperModel('{whisper_model}', device='cpu', compute_type='int8')"),
                ],
            },
            timeout: WHISPER_FETCH_TIMEOUT,
        });
    }
    steps
}

/// The file a download is written to until it is complete.
pub fn part_path(dest: &Path) -> PathBuf {
    let mut name = dest.file_name().map(|n| n.to_os_string()).unwrap_or_default();
    name.push(".part");
    dest.with_file_name(name)
}

/// curl's arguments: fail on HTTP errors, follow redirects (Hugging Face redirects to its CDN), quiet but show errors, retry.
pub fn curl_args(url: &str, part: &Path) -> Vec<String> {
    ["-fL", "-sS", "--retry", "3", "--connect-timeout", "20", "-o", &part.to_string_lossy(), url].iter().map(|s| s.to_string()).collect()
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum ProgressState {
    Started,
    Done,
    Failed,
}

/// One progress report: step `index` of `total` (counting from 1) changed to `state`.
#[derive(Debug, Clone, PartialEq)]
pub struct Progress {
    pub index: usize,
    pub total: usize,
    pub id: String,
    pub label: String,
    pub state: ProgressState,
}

/// Runs the steps one after the other with `runner`; the first failure stops the plan and is returned with the step's label.
pub fn run_plan(
    steps: &[Step],
    runner: &mut dyn FnMut(&Step) -> Result<(), String>,
    on_progress: &mut dyn FnMut(&Progress),
) -> Result<(), String> {
    let total = steps.len();
    for (i, step) in steps.iter().enumerate() {
        let report = |state| Progress { index: i + 1, total, id: step.id.clone(), label: step.label.clone(), state };
        on_progress(&report(ProgressState::Started));
        match runner(step) {
            Ok(()) => on_progress(&report(ProgressState::Done)),
            Err(why) => {
                on_progress(&report(ProgressState::Failed));
                return Err(format!("{} failed: {why}", step.label));
            }
        }
    }
    Ok(())
}

/// A readable reason for a step that ended with `code` and printed `stderr`.
pub fn explain_failure(step_id: &str, code: Option<i32>, stderr: &str) -> String {
    let chars: Vec<char> = stderr.trim().chars().collect();
    let tail: String = chars[chars.len().saturating_sub(400)..].iter().collect();
    let lower = stderr.to_lowercase();
    if lower.contains("xcode-select") || lower.contains("developer tools") {
        return "Apple's Command Line Tools are needed for Python. Run `xcode-select --install` in Terminal, wait until it finishes, then try again.".to_string();
    }
    let Some(c) = code else {
        return format!("the program was stopped by a signal: {tail}");
    };
    let needs_network = step_id == "packages" || step_id == "whisper-model" || step_id.starts_with("voice:");
    let hint = if needs_network { " (check your internet connection and try again)" } else { "" };
    format!("exit code {c}: {tail}{hint}")
}

/// The downloader that comes with every Mac. An absolute path, because an app opened from Finder does not get the shell's PATH.
pub const CURL: &str = "/usr/bin/curl";

/// Where Hugging Face keeps its downloaded models: HF_HOME when it is set (and not blank), otherwise ~/.cache/huggingface.
/// The environment is passed in (not read here) so the rule can be tested; an app opened from Finder has no HF_HOME.
pub fn hf_home_dir(home: &Path, env_hf_home: Option<&str>) -> PathBuf {
    match env_hf_home {
        Some(p) if !p.trim().is_empty() => PathBuf::from(p),
        _ => home.join(".cache").join("huggingface"),
    }
}

/// Runs one step of the plan for real, using the macOS curl for downloads.
pub fn run_step(step: &Step) -> Result<(), String> {
    run_step_with(step, Path::new(CURL), &[])
}

/// Runs one step. `curl` and `curl_flags` (flags that come before curl's own arguments) are parameters so the download
/// logic can be tested with a stand-in program. A failure comes back as a readable reason and leaves nothing half-done behind.
pub fn run_step_with(step: &Step, curl: &Path, curl_flags: &[String]) -> Result<(), String> {
    match &step.action {
        Action::Run { program, args } => {
            let done = crate::stt::run_capture(program, args, step.timeout)?;
            match done.code {
                Some(0) => Ok(()),
                code => Err(explain_failure(&step.id, code, &done.stderr)),
            }
        }
        Action::Download { url, dest } => download(step, url, dest, curl, curl_flags),
    }
}

/// Downloads `url` into a .part file next to `dest` and renames it to `dest` only when curl succeeded and the file has
/// content, so a stopped or failed download never leaves something that looks like a finished voice. An existing `dest` is
/// not touched unless the new download is complete.
fn download(step: &Step, url: &str, dest: &Path, curl: &Path, curl_flags: &[String]) -> Result<(), String> {
    if dest.file_name().is_none() {
        return Err(format!("the download destination {} has no file name", dest.display()));
    }
    if let Some(parent) = dest.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("cannot create {}: {e}", parent.display()))?;
    }
    let part = part_path(dest);
    let _ = std::fs::remove_file(&part); // an earlier, stopped try must never be mixed into this one
    let mut args = curl_flags.to_vec();
    args.extend(curl_args(url, &part));
    let result = match crate::stt::run_capture(curl, &args, step.timeout) {
        Err(why) => Err(why),
        Ok(done) if done.code == Some(0) => match std::fs::metadata(&part) {
            Ok(m) if m.len() > 0 => Ok(()),
            Ok(_) => Err(format!("the downloaded file {} is empty", dest.display())),
            Err(_) => Err(format!("the download finished but wrote no file for {}", dest.display())),
        },
        Ok(done) => Err(explain_failure(&step.id, done.code, &done.stderr)),
    };
    match result {
        Ok(()) => std::fs::rename(&part, dest).map_err(|e| {
            let _ = std::fs::remove_file(&part);
            format!("cannot move the finished download to {}: {e}", dest.display())
        }),
        Err(why) => {
            let _ = std::fs::remove_file(&part);
            Err(why)
        }
    }
}

/// Everything `run_setup` needs to know, so it can be tested without the real folders.
pub struct SetupRequest<'a> {
    pub voice_dir: &'a Path,
    pub voice_ids: &'a [&'a str],
    pub hf_home: &'a Path,
    pub whisper_model: &'a str,
    pub system_python: &'a Path,
}

/// Each installable part with its readable name and whether it is installed (the list Settings shows).
pub fn status_lines(status: &SetupStatus, whisper_model: &str) -> Vec<(String, bool)> {
    let mut lines = vec![
        ("Voice environment".to_string(), status.venv),
        ("Piper (speech output)".to_string(), status.piper),
        ("Whisper (speech input)".to_string(), status.whisper_package),
    ];
    for (id, ok) in &status.voices {
        lines.push((format!("Voice {id}"), *ok));
    }
    lines.push((format!("Whisper model {whisper_model}"), status.whisper_model));
    lines
}

/// One line of text for a progress report.
pub fn progress_line(p: &Progress) -> String {
    match p.state {
        ProgressState::Started => format!("Step {} of {}: {}...", p.index, p.total, p.label),
        ProgressState::Done => format!("Step {} of {} done: {}", p.index, p.total, p.label),
        ProgressState::Failed => format!("Step {} of {} failed: {}", p.index, p.total, p.label),
    }
}

/// Installs whatever is missing: looks at the files, plans, runs the steps (the first failure stops everything), then looks at
/// the files again, so a step that reported success but left something missing is still an error.
pub fn run_setup(
    req: &SetupRequest,
    runner: &mut dyn FnMut(&Step) -> Result<(), String>,
    on_progress: &mut dyn FnMut(&Progress),
) -> Result<(), String> {
    let before = status(req.voice_dir, req.voice_ids, req.hf_home, req.whisper_model);
    let steps = plan(req.voice_dir, &before, req.system_python, req.whisper_model);
    if steps.is_empty() {
        return Ok(());
    }
    run_plan(&steps, runner, on_progress)?;
    let after = status(req.voice_dir, req.voice_ids, req.hf_home, req.whisper_model);
    if after.complete() {
        return Ok(());
    }
    let missing: Vec<String> = status_lines(&after, req.whisper_model).into_iter().filter(|(_, ok)| !ok).map(|(l, _)| l).collect();
    Err(format!("the setup finished but these are still missing: {}", missing.join(", ")))
}

/// Lets only one setup run at a time. Clones share the same flag.
#[derive(Clone, Default)]
pub struct SetupLock(std::sync::Arc<std::sync::atomic::AtomicBool>);

/// Held while a setup runs; dropping it (also when the run panics) frees the lock.
pub struct SetupRun(std::sync::Arc<std::sync::atomic::AtomicBool>);

impl SetupLock {
    pub fn new() -> SetupLock {
        SetupLock::default()
    }

    /// Some(run) when no setup is running (the lock is now taken), None when one already is.
    pub fn try_start(&self) -> Option<SetupRun> {
        use std::sync::atomic::Ordering;
        match self.0.compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst) {
            Ok(_) => Some(SetupRun(self.0.clone())),
            Err(_) => None,
        }
    }
}

impl Drop for SetupRun {
    fn drop(&mut self) {
        self.0.store(false, std::sync::atomic::Ordering::SeqCst);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::{Path, PathBuf};
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::time::Duration;

    const ALBA: &str = "en_GB-alba-medium";
    const JENNY: &str = "en_GB-jenny_dioco-medium";

    fn temp_dir(tag: &str) -> PathBuf {
        static N: AtomicUsize = AtomicUsize::new(0);
        let n = N.fetch_add(1, Ordering::SeqCst);
        let d = std::env::temp_dir().join(format!("escanor-setup-{tag}-{}-{n}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    fn touch(path: &Path) {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, b"x").unwrap();
    }

    /// What pip leaves for a finished install: the package folder, and INSTALLER inside its dist-info.
    pub(super) fn pip_installed(voice: &Path, python: &str, folder: &str, dist: &str) {
        let site = voice.join("venv/lib").join(python).join("site-packages");
        std::fs::create_dir_all(site.join(folder)).unwrap();
        touch(&site.join(format!("{dist}-1.0.dist-info/INSTALLER")));
    }

    pub(super) fn environment_made(voice: &Path, python: &str) {
        touch(&voice.join("venv/bin/python3"));
        pip_installed(voice, python, "pip", "pip");
    }

    pub(super) fn packages_made(voice: &Path, python: &str) {
        pip_installed(voice, python, "piper", "piper_tts");
        pip_installed(voice, python, "faster_whisper", "faster_whisper");
    }

    /// Everything the setup installs, written into `voice` and `hf` as plain files.
    fn install_everything(voice: &Path, hf: &Path, ids: &[&str]) {
        environment_made(voice, "python3.9");
        packages_made(voice, "python3.9");
        for id in ids {
            touch(&voice.join("models").join(format!("{id}.onnx")));
            touch(&voice.join("models").join(format!("{id}.onnx.json")));
        }
        touch(&hf.join("hub/models--Systran--faster-whisper-small.en/snapshots/abc123/model.bin"));
    }

    fn ids() -> Vec<&'static str> {
        vec![ALBA, JENNY]
    }

    fn ids_of(steps: &[Step]) -> Vec<String> {
        steps.iter().map(|s| s.id.clone()).collect()
    }

    // ---- where the voice files come from
    #[test]
    fn alba_comes_from_the_piper_voices_repository() {
        let (model, config) = voice_urls(ALBA).unwrap();
        assert_eq!(model, "https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_GB/alba/medium/en_GB-alba-medium.onnx");
        assert_eq!(config, "https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_GB/alba/medium/en_GB-alba-medium.onnx.json");
    }

    #[test]
    fn jenny_keeps_the_underscore_in_her_name() {
        let (model, _) = voice_urls(JENNY).unwrap();
        assert_eq!(model, "https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_GB/jenny_dioco/medium/en_GB-jenny_dioco-medium.onnx");
    }

    #[test]
    fn a_voice_id_that_is_not_language_name_quality_is_refused() {
        for bad in ["alba", "en_GB-alba", "", "en_GB-alba-medium-extra", "../x-y-z", "en_GB-al/ba-medium", "en_GB-alba-medi um"] {
            assert!(voice_urls(bad).is_err(), "{bad:?} should be refused");
        }
    }

    // ---- what is installed
    #[test]
    fn an_empty_folder_has_nothing_installed() {
        let d = temp_dir("empty");
        let s = status(&d.join("voice"), &ids(), &d.join("hf"), "small.en");
        assert!(!s.venv && !s.piper && !s.whisper_package && !s.whisper_model);
        assert_eq!(s.voices, vec![(ALBA.to_string(), false), (JENNY.to_string(), false)]);
        assert!(!s.complete());
    }

    #[test]
    fn everything_in_place_is_complete() {
        let d = temp_dir("full");
        install_everything(&d.join("voice"), &d.join("hf"), &ids());
        let s = status(&d.join("voice"), &ids(), &d.join("hf"), "small.en");
        assert!(s.venv && s.piper && s.whisper_package && s.whisper_model);
        assert!(s.voices.iter().all(|(_, ok)| *ok));
        assert!(s.complete());
    }

    #[test]
    fn a_voice_needs_both_its_model_and_its_config() {
        let d = temp_dir("half-voice");
        let voice = d.join("voice");
        install_everything(&voice, &d.join("hf"), &ids());
        std::fs::remove_file(voice.join("models/en_GB-jenny_dioco-medium.onnx.json")).unwrap();
        let s = status(&voice, &ids(), &d.join("hf"), "small.en");
        assert_eq!(s.voices, vec![(ALBA.to_string(), true), (JENNY.to_string(), false)]);
        assert!(!s.complete());
    }

    #[test]
    fn an_environment_whose_creation_was_stopped_half_way_is_made_again() {
        // a killed `python3 -m venv` leaves bin/python3 and no pip
        let d = temp_dir("half-venv");
        let voice = d.join("voice");
        touch(&voice.join("venv/bin/python3"));
        let s = status(&voice, &ids(), &d.join("hf"), "small.en");
        assert!(!s.venv, "an environment without pip cannot install anything");
        assert_eq!(plan(&voice, &s, Path::new("/usr/bin/python3"), "small.en")[0].id, "venv");
    }

    #[test]
    fn a_package_whose_install_was_stopped_half_way_counts_as_missing() {
        // a killed pip leaves the package folder with some of its files and no finished dist-info
        let d = temp_dir("half-pip");
        let voice = d.join("voice");
        environment_made(&voice, "python3.9");
        touch(&voice.join("venv/lib/python3.9/site-packages/piper/__init__.py"));
        touch(&voice.join("venv/lib/python3.9/site-packages/faster_whisper/__init__.py"));
        touch(&voice.join("venv/lib/python3.9/site-packages/faster_whisper-1.2.1.dist-info/METADATA"));
        let s = status(&voice, &ids(), &d.join("hf"), "small.en");
        assert!(!s.piper && !s.whisper_package, "piper {} whisper {}", s.piper, s.whisper_package);
        assert!(plan(&voice, &s, Path::new("/usr/bin/python3"), "small.en").iter().any(|step| step.id == "packages"));
    }

    #[test]
    fn the_python_version_folder_does_not_matter_for_the_packages() {
        let d = temp_dir("pyver");
        let voice = d.join("voice");
        packages_made(&voice, "python3.13");
        let s = status(&voice, &ids(), &d.join("hf"), "small.en");
        assert!(s.piper && s.whisper_package);
    }

    #[test]
    fn a_whisper_cache_folder_without_the_model_file_does_not_count() {
        let d = temp_dir("hf-empty");
        std::fs::create_dir_all(d.join("hf/hub/models--Systran--faster-whisper-small.en/snapshots/abc")).unwrap();
        assert!(!status(&d.join("voice"), &ids(), &d.join("hf"), "small.en").whisper_model);
    }

    #[test]
    fn the_whisper_model_is_found_by_its_name() {
        let d = temp_dir("hf-name");
        touch(&d.join("hf/hub/models--Systran--faster-whisper-base.en/snapshots/abc/model.bin"));
        assert!(status(&d.join("voice"), &ids(), &d.join("hf"), "base.en").whisper_model);
        assert!(!status(&d.join("voice"), &ids(), &d.join("hf"), "small.en").whisper_model);
    }

    // ---- the plan
    #[test]
    fn a_clean_machine_gets_every_step_in_order() {
        let d = temp_dir("plan-all");
        let voice = d.join("voice");
        let s = status(&voice, &ids(), &d.join("hf"), "small.en");
        let steps = plan(&voice, &s, Path::new("/usr/bin/python3"), "small.en");
        assert_eq!(
            ids_of(&steps),
            vec![
                "venv",
                "packages",
                "voice:en_GB-alba-medium:config",
                "voice:en_GB-alba-medium:model",
                "voice:en_GB-jenny_dioco-medium:config",
                "voice:en_GB-jenny_dioco-medium:model",
                "whisper-model"
            ]
        );
    }

    #[test]
    fn the_venv_is_made_with_the_system_python() {
        let d = temp_dir("plan-venv");
        let voice = d.join("voice");
        let s = status(&voice, &ids(), &d.join("hf"), "small.en");
        let steps = plan(&voice, &s, Path::new("/usr/bin/python3"), "small.en");
        match &steps[0].action {
            Action::Run { program, args } => {
                assert_eq!(program, Path::new("/usr/bin/python3"));
                assert_eq!(args, &vec!["-m".to_string(), "venv".to_string(), voice.join("venv").to_str().unwrap().to_string()]);
            }
            other => panic!("expected a command, got {other:?}"),
        }
    }

    #[test]
    fn packages_are_installed_with_the_venv_python_at_exact_versions() {
        let d = temp_dir("plan-pip");
        let voice = d.join("voice");
        let s = status(&voice, &ids(), &d.join("hf"), "small.en");
        let steps = plan(&voice, &s, Path::new("/usr/bin/python3"), "small.en");
        match &steps[1].action {
            Action::Run { program, args } => {
                assert_eq!(program, &voice.join("venv/bin/python3"));
                assert_eq!(args[..4].to_vec(), vec!["-m", "pip", "install", "--disable-pip-version-check"]);
                for pin in PINNED_PACKAGES {
                    assert!(pin.contains("=="), "{pin} is not pinned");
                    assert!(args.contains(&pin.to_string()), "{pin} missing");
                }
            }
            other => panic!("expected a command, got {other:?}"),
        }
        for want in ["piper-tts==1.8.0", "faster-whisper==1.2.1", "ctranslate2==4.8.5", "onnxruntime==1.19.2", "numpy==2.0.2"] {
            assert!(PINNED_PACKAGES.contains(&want), "{want} is not in the pins");
        }
    }

    #[test]
    fn downloads_go_to_the_models_folder_over_https() {
        let d = temp_dir("plan-dl");
        let voice = d.join("voice");
        let s = status(&voice, &ids(), &d.join("hf"), "small.en");
        let steps = plan(&voice, &s, Path::new("/usr/bin/python3"), "small.en");
        let downloads: Vec<&Step> = steps.iter().filter(|s| matches!(s.action, Action::Download { .. })).collect();
        assert_eq!(downloads.len(), 4);
        for s in downloads {
            if let Action::Download { url, dest } = &s.action {
                assert!(url.starts_with("https://huggingface.co/rhasspy/piper-voices/resolve/main/"), "{url}");
                assert!(dest.starts_with(voice.join("models")), "{dest:?}");
                assert!(dest.to_str().unwrap().ends_with(".onnx") || dest.to_str().unwrap().ends_with(".onnx.json"));
            }
        }
    }

    #[test]
    fn the_whisper_model_is_fetched_by_loading_it_once() {
        let d = temp_dir("plan-whisper");
        let voice = d.join("voice");
        let s = status(&voice, &ids(), &d.join("hf"), "small.en");
        let steps = plan(&voice, &s, Path::new("/usr/bin/python3"), "small.en");
        match &steps.last().unwrap().action {
            Action::Run { program, args } => {
                assert_eq!(program, &voice.join("venv/bin/python3"));
                assert_eq!(args[0], "-c");
                assert!(args[1].contains("faster_whisper") && args[1].contains("'small.en'") && args[1].contains("int8"), "{}", args[1]);
            }
            other => panic!("expected a command, got {other:?}"),
        }
    }

    #[test]
    fn nothing_is_planned_when_everything_is_installed() {
        let d = temp_dir("plan-none");
        install_everything(&d.join("voice"), &d.join("hf"), &ids());
        let s = status(&d.join("voice"), &ids(), &d.join("hf"), "small.en");
        assert!(plan(&d.join("voice"), &s, Path::new("/usr/bin/python3"), "small.en").is_empty());
    }

    #[test]
    fn only_the_missing_voice_is_downloaded() {
        let d = temp_dir("plan-one");
        let voice = d.join("voice");
        install_everything(&voice, &d.join("hf"), &[ALBA]);
        let s = status(&voice, &ids(), &d.join("hf"), "small.en");
        let steps = plan(&voice, &s, Path::new("/usr/bin/python3"), "small.en");
        assert_eq!(ids_of(&steps), vec!["voice:en_GB-jenny_dioco-medium:config", "voice:en_GB-jenny_dioco-medium:model"]);
    }

    #[test]
    fn an_existing_venv_is_kept_but_missing_packages_are_still_installed() {
        let d = temp_dir("plan-pkgs");
        let voice = d.join("voice");
        install_everything(&voice, &d.join("hf"), &ids());
        std::fs::remove_dir_all(voice.join("venv/lib/python3.9/site-packages/piper")).unwrap();
        let s = status(&voice, &ids(), &d.join("hf"), "small.en");
        assert_eq!(ids_of(&plan(&voice, &s, Path::new("/usr/bin/python3"), "small.en")), vec!["packages"]);
    }

    #[test]
    fn every_step_has_a_label_and_a_timeout_that_allows_a_slow_connection() {
        let d = temp_dir("plan-meta");
        let voice = d.join("voice");
        let s = status(&voice, &ids(), &d.join("hf"), "small.en");
        for step in plan(&voice, &s, Path::new("/usr/bin/python3"), "small.en") {
            assert!(!step.label.is_empty(), "{}", step.id);
            assert!(step.timeout >= Duration::from_secs(60) && step.timeout <= Duration::from_secs(3600), "{}: {:?}", step.id, step.timeout);
        }
    }

    // ---- curl
    #[test]
    fn curl_follows_redirects_fails_on_http_errors_retries_and_writes_a_part_file() {
        let a = curl_args("https://example.org/a.onnx", Path::new("/data/a.onnx.part"));
        assert_eq!(a, vec!["-fL", "-sS", "--retry", "3", "--connect-timeout", "20", "-o", "/data/a.onnx.part", "https://example.org/a.onnx"]);
    }

    #[test]
    fn the_part_file_sits_next_to_the_destination() {
        assert_eq!(part_path(Path::new("/data/models/a.onnx")), PathBuf::from("/data/models/a.onnx.part"));
    }

    // ---- running a plan
    fn fake_steps() -> Vec<Step> {
        ["one", "two", "three"]
            .iter()
            .map(|id| Step { id: id.to_string(), label: format!("Step {id}"), action: Action::Run { program: PathBuf::from("/bin/true"), args: vec![] }, timeout: Duration::from_secs(60) })
            .collect()
    }

    #[test]
    fn a_plan_runs_in_order_and_reports_progress() {
        let mut ran = Vec::new();
        let mut events = Vec::new();
        let r = run_plan(&fake_steps(), &mut |s: &Step| { ran.push(s.id.clone()); Ok(()) }, &mut |p: &Progress| events.push((p.index, p.total, p.id.clone(), p.state)));
        assert_eq!(r, Ok(()));
        assert_eq!(ran, vec!["one", "two", "three"]);
        assert_eq!(
            events,
            vec![
                (1, 3, "one".to_string(), ProgressState::Started),
                (1, 3, "one".to_string(), ProgressState::Done),
                (2, 3, "two".to_string(), ProgressState::Started),
                (2, 3, "two".to_string(), ProgressState::Done),
                (3, 3, "three".to_string(), ProgressState::Started),
                (3, 3, "three".to_string(), ProgressState::Done),
            ]
        );
    }

    #[test]
    fn the_first_failure_stops_the_plan_and_names_the_step() {
        let mut ran = Vec::new();
        let mut states = Vec::new();
        let r = run_plan(&fake_steps(), &mut |s: &Step| { ran.push(s.id.clone()); if s.id == "two" { Err("no network".to_string()) } else { Ok(()) } }, &mut |p: &Progress| states.push((p.id.clone(), p.state)));
        let err = r.unwrap_err();
        assert!(err.contains("Step two") && err.contains("no network"), "{err}");
        assert_eq!(ran, vec!["one", "two"]);
        assert_eq!(states.last().unwrap(), &("two".to_string(), ProgressState::Failed));
    }

    #[test]
    fn an_empty_plan_is_fine() {
        assert_eq!(run_plan(&[], &mut |_s: &Step| panic!("nothing should run"), &mut |_p: &Progress| panic!("no progress")), Ok(()));
    }

    // ---- explaining failures
    #[test]
    fn a_missing_command_line_tools_message_says_how_to_install_them() {
        let m = explain_failure("venv", Some(1), "xcode-select: note: No developer tools were found, requesting install.");
        assert!(m.contains("xcode-select --install"), "{m}");
    }

    #[test]
    fn a_failed_package_install_keeps_the_end_of_pip_s_error_and_mentions_the_network() {
        let long = format!("{}\nERROR: Could not find a version that satisfies the requirement x", "line\n".repeat(500));
        let m = explain_failure("packages", Some(1), &long);
        assert!(m.contains("Could not find a version"), "{m}");
        assert!(m.len() < 1200, "{} chars", m.len());
        assert!(m.to_lowercase().contains("internet"), "{m}");
    }

    #[test]
    fn a_failed_download_mentions_the_connection() {
        let m = explain_failure("voice:en_GB-alba-medium:model", Some(6), "curl: (6) Could not resolve host: huggingface.co");
        assert!(m.contains("Could not resolve host") && m.to_lowercase().contains("internet"), "{m}");
    }

    #[test]
    fn a_program_stopped_by_a_signal_is_named() {
        assert!(explain_failure("packages", None, "").contains("signal"));
    }

    // ---- running one step for real (batch 2): a fake curl is a /bin/sh script, so no network and no file is executed
    fn sh_flags(script: &str) -> Vec<String> {
        vec!["-c".to_string(), script.to_string(), "fakecurl".to_string()]
    }

    // finds the file after -o and the url (the last argument) the way the real curl_args order them
    const FIND_OUT_AND_URL: &str = r#"out=""; last=""; while [ $# -gt 0 ]; do if [ "$1" = "-o" ]; then out="$2"; fi; last="$1"; shift; done; "#;

    fn fake_curl(body: &str) -> Vec<String> {
        sh_flags(&format!("{FIND_OUT_AND_URL}{body}"))
    }

    fn run_step_id(id: &str, program: &str, script: &str, timeout: Duration) -> Step {
        Step {
            id: id.to_string(),
            label: format!("step {id}"),
            action: Action::Run { program: PathBuf::from(program), args: vec!["-c".to_string(), script.to_string()] },
            timeout,
        }
    }

    fn download_step(url: &str, dest: &Path, timeout: Duration) -> Step {
        Step {
            id: "voice:en_GB-alba-medium:model".to_string(),
            label: "Downloading a voice".to_string(),
            action: Action::Download { url: url.to_string(), dest: dest.to_path_buf() },
            timeout,
        }
    }

    const LONG: Duration = Duration::from_secs(20);

    fn sh_run(step: &Step, flags: &[String]) -> Result<(), String> {
        run_step_with(step, Path::new("/bin/sh"), flags)
    }

    #[test]
    fn the_downloader_is_the_curl_that_comes_with_macos() {
        assert_eq!(CURL, "/usr/bin/curl");
    }

    #[test]
    fn the_hugging_face_cache_is_hf_home_when_set_and_otherwise_under_the_home_folder() {
        assert_eq!(hf_home_dir(Path::new("/Users/me"), Some("/data/hf")), PathBuf::from("/data/hf"));
        assert_eq!(hf_home_dir(Path::new("/Users/me"), None), PathBuf::from("/Users/me/.cache/huggingface"));
        assert_eq!(hf_home_dir(Path::new("/Users/me"), Some("")), PathBuf::from("/Users/me/.cache/huggingface"));
        assert_eq!(hf_home_dir(Path::new("/Users/me"), Some("   ")), PathBuf::from("/Users/me/.cache/huggingface"));
    }

    #[test]
    fn a_run_step_that_exits_zero_is_ok() {
        assert_eq!(run_step_with(&run_step_id("venv", "/bin/sh", "exit 0", LONG), Path::new(CURL), &[]), Ok(()));
    }

    #[test]
    fn a_run_step_that_fails_reports_the_exit_code_and_what_it_printed() {
        let err = run_step_with(&run_step_id("packages", "/bin/sh", "echo boom >&2; exit 3", LONG), Path::new(CURL), &[]).unwrap_err();
        assert!(err.contains("exit code 3") && err.contains("boom"), "{err}");
        assert!(err.to_lowercase().contains("internet"), "{err}");
    }

    #[test]
    fn a_failed_venv_step_does_not_blame_the_internet() {
        let err = run_step_with(&run_step_id("venv", "/bin/sh", "echo broken >&2; exit 1", LONG), Path::new(CURL), &[]).unwrap_err();
        assert!(!err.to_lowercase().contains("internet"), "{err}");
    }

    #[test]
    fn missing_command_line_tools_are_explained_when_the_python_shim_complains() {
        let script = "echo 'xcode-select: note: No developer tools were found, requesting install.' >&2; exit 1";
        let err = run_step_with(&run_step_id("venv", "/bin/sh", script, LONG), Path::new(CURL), &[]).unwrap_err();
        assert!(err.contains("xcode-select --install"), "{err}");
    }

    #[test]
    fn a_run_step_whose_program_does_not_exist_says_it_cannot_start() {
        let err = run_step_with(&run_step_id("venv", "/no/such/python3", "", LONG), Path::new(CURL), &[]).unwrap_err();
        assert!(err.contains("cannot start"), "{err}");
    }

    #[test]
    fn a_run_step_that_takes_too_long_is_stopped() {
        let started = std::time::Instant::now();
        let err = run_step_with(&run_step_id("packages", "/bin/sh", "sleep 5", Duration::from_millis(300)), Path::new(CURL), &[]).unwrap_err();
        assert!(err.contains("timed out"), "{err}");
        assert!(started.elapsed() < Duration::from_secs(4));
    }

    #[test]
    fn a_download_is_written_to_a_part_file_and_renamed_when_complete() {
        let d = temp_dir("dl-ok");
        let dest = d.join("voice/models/x.onnx");
        let step = download_step("https://example.test/x.onnx", &dest, LONG);
        sh_run(&step, &fake_curl(r#"printf 'model-bytes' > "$out""#)).unwrap();
        assert_eq!(std::fs::read_to_string(&dest).unwrap(), "model-bytes");
        assert!(!part_path(&dest).exists(), "the .part file must be gone");
    }

    #[test]
    fn curl_gets_the_url_and_the_part_file_from_curl_args() {
        let d = temp_dir("dl-args");
        let dest = d.join("x.onnx.json");
        let step = download_step("https://example.test/path/x.onnx.json", &dest, LONG);
        sh_run(&step, &fake_curl(r#"printf '%s|%s' "$last" "$out" > "$out""#)).unwrap();
        let got = std::fs::read_to_string(&dest).unwrap();
        assert_eq!(got, format!("https://example.test/path/x.onnx.json|{}", part_path(&dest).display()));
    }

    #[test]
    fn a_failed_download_leaves_no_destination_and_no_part_file_and_mentions_the_connection() {
        let d = temp_dir("dl-fail");
        let dest = d.join("models/x.onnx");
        let step = download_step("https://example.test/x.onnx", &dest, LONG);
        let body = r#"printf 'half' > "$out"; echo 'curl: (22) The requested URL returned error: 404' >&2; exit 22"#;
        let err = sh_run(&step, &fake_curl(body)).unwrap_err();
        assert!(err.contains("exit code 22") && err.contains("404") && err.to_lowercase().contains("internet"), "{err}");
        assert!(!dest.exists() && !part_path(&dest).exists());
    }

    #[test]
    fn a_failed_download_does_not_touch_a_file_that_was_already_there() {
        let d = temp_dir("dl-keep");
        let dest = d.join("x.onnx");
        std::fs::write(&dest, b"good-old").unwrap();
        let step = download_step("https://example.test/x.onnx", &dest, LONG);
        sh_run(&step, &fake_curl("exit 7")).unwrap_err();
        assert_eq!(std::fs::read_to_string(&dest).unwrap(), "good-old");
    }

    #[test]
    fn a_download_that_ends_up_empty_is_refused() {
        let d = temp_dir("dl-empty");
        let dest = d.join("x.onnx");
        let step = download_step("https://example.test/x.onnx", &dest, LONG);
        let err = sh_run(&step, &fake_curl(r#": > "$out""#)).unwrap_err();
        assert!(err.contains("empty"), "{err}");
        assert!(!dest.exists() && !part_path(&dest).exists());
    }

    #[test]
    fn a_download_that_wrote_nothing_at_all_is_refused() {
        let d = temp_dir("dl-nothing");
        let dest = d.join("x.onnx");
        let step = download_step("https://example.test/x.onnx", &dest, LONG);
        let err = sh_run(&step, &fake_curl("exit 0")).unwrap_err();
        assert!(err.contains("empty") || err.contains("no file"), "{err}");
        assert!(!dest.exists());
    }

    #[test]
    fn an_old_part_file_from_an_earlier_try_is_never_used() {
        let d = temp_dir("dl-stale");
        let dest = d.join("x.onnx");
        std::fs::write(part_path(&dest), b"old-half-download").unwrap();
        let step = download_step("https://example.test/x.onnx", &dest, LONG);
        // this curl appends, so a leftover .part would show up in the result
        sh_run(&step, &fake_curl(r#"printf 'new' >> "$out""#)).unwrap();
        assert_eq!(std::fs::read_to_string(&dest).unwrap(), "new");
    }

    #[test]
    fn a_stale_part_file_is_removed_when_the_next_try_fails() {
        let d = temp_dir("dl-stale-fail");
        let dest = d.join("x.onnx");
        std::fs::write(part_path(&dest), b"old-half-download").unwrap();
        let step = download_step("https://example.test/x.onnx", &dest, LONG);
        sh_run(&step, &fake_curl("exit 6")).unwrap_err();
        assert!(!part_path(&dest).exists());
    }

    #[test]
    fn a_download_that_takes_too_long_is_stopped_and_cleaned_up() {
        let d = temp_dir("dl-slow");
        let dest = d.join("x.onnx");
        let step = download_step("https://example.test/x.onnx", &dest, Duration::from_millis(300));
        let err = sh_run(&step, &fake_curl(r#"printf 'half' > "$out"; sleep 5"#)).unwrap_err();
        assert!(err.contains("timed out"), "{err}");
        assert!(!dest.exists() && !part_path(&dest).exists());
    }

    #[test]
    fn a_destination_without_a_file_name_is_refused_before_anything_runs() {
        let step = download_step("https://example.test/x", Path::new("/"), LONG);
        let err = sh_run(&step, &fake_curl("exit 0")).unwrap_err();
        assert!(err.contains("file name") || err.contains("destination"), "{err}");
    }

    #[test]
    fn a_whole_plan_runs_through_the_real_runner_and_stops_at_the_first_failure() {
        let d = temp_dir("plan-real");
        let first = d.join("a.bin");
        let second = d.join("b.bin");
        let third = d.join("c.bin");
        let steps = vec![
            download_step("https://example.test/a", &first, LONG),
            download_step("https://example.test/b", &second, LONG),
            download_step("https://example.test/c", &third, LONG),
        ];
        let flags = fake_curl(r#"case "$last" in */b) exit 22;; esac; printf 'ok' > "$out""#);
        let mut seen = Vec::new();
        let result = run_plan(&steps, &mut |s: &Step| sh_run(s, &flags), &mut |p: &Progress| seen.push((p.index, p.state)));
        assert!(result.unwrap_err().contains("exit code 22"));
        assert!(first.exists() && !second.exists() && !third.exists());
        assert_eq!(seen, vec![(1, ProgressState::Started), (1, ProgressState::Done), (2, ProgressState::Started), (2, ProgressState::Failed)]);
    }
}

#[cfg(test)]
mod setup_flow_tests {
    use super::tests::{environment_made, packages_made};
    use super::*;
    use std::path::{Path, PathBuf};
    use std::sync::atomic::{AtomicUsize, Ordering};

    const ALBA: &str = "en_GB-alba-medium";
    const JENNY: &str = "en_GB-jenny_dioco-medium";

    fn temp_dir(tag: &str) -> PathBuf {
        static N: AtomicUsize = AtomicUsize::new(0);
        let n = N.fetch_add(1, Ordering::SeqCst);
        let d = std::env::temp_dir().join(format!("escanor-flow-{tag}-{}-{n}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    fn touch(path: &Path) {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, b"x").unwrap();
    }

    /// Stands in for the real runner: makes the files the real step would make.
    fn pretend_to_install(voice: &Path, hf: &Path, step: &Step) -> Result<(), String> {
        match step.id.as_str() {
            "venv" => environment_made(voice, "python3.9"),
            "packages" => packages_made(voice, "python3.9"),
            "whisper-model" => touch(&hf.join("hub/models--Systran--faster-whisper-small.en/snapshots/abc/model.bin")),
            _ => match &step.action {
                Action::Download { dest, .. } => touch(dest),
                Action::Run { .. } => return Err("unexpected run step".into()),
            },
        }
        Ok(())
    }

    fn request<'a>(voice: &'a Path, hf: &'a Path, ids: &'a [&'a str]) -> SetupRequest<'a> {
        SetupRequest { voice_dir: voice, voice_ids: ids, hf_home: hf, whisper_model: "small.en", system_python: Path::new("/usr/bin/python3") }
    }

    #[test]
    fn a_clean_machine_is_set_up_and_every_step_is_reported_started_then_done() {
        let (voice, hf) = (temp_dir("v1"), temp_dir("h1"));
        let ids = [ALBA, JENNY];
        let mut seen: Vec<(usize, ProgressState)> = Vec::new();
        let result = run_setup(
            &request(&voice, &hf, &ids),
            &mut |s| pretend_to_install(&voice, &hf, s),
            &mut |p| seen.push((p.index, p.state)),
        );
        assert_eq!(result, Ok(()));
        // venv, packages, 2 downloads per voice (4), whisper model = 7 steps
        assert_eq!(seen.len(), 14);
        assert_eq!(seen[0], (1, ProgressState::Started));
        assert_eq!(seen[13], (7, ProgressState::Done));
        assert!(status(&voice, &ids, &hf, "small.en").complete());
    }

    #[test]
    fn nothing_runs_when_everything_is_installed() {
        let (voice, hf) = (temp_dir("v2"), temp_dir("h2"));
        let ids = [ALBA];
        for s in plan(&voice, &status(&voice, &ids, &hf, "small.en"), Path::new("/usr/bin/python3"), "small.en") {
            pretend_to_install(&voice, &hf, &s).unwrap();
        }
        let mut calls = 0;
        let mut reports = 0;
        let result = run_setup(&request(&voice, &hf, &ids), &mut |_| { calls += 1; Ok(()) }, &mut |_| reports += 1);
        assert_eq!(result, Ok(()));
        assert_eq!((calls, reports), (0, 0));
    }

    #[test]
    fn a_failing_step_stops_the_setup_and_later_steps_do_not_run() {
        let (voice, hf) = (temp_dir("v3"), temp_dir("h3"));
        let ids = [ALBA];
        let mut ran: Vec<String> = Vec::new();
        let result = run_setup(
            &request(&voice, &hf, &ids),
            &mut |s| {
                ran.push(s.id.clone());
                if s.id == "packages" { Err("no internet".into()) } else { pretend_to_install(&voice, &hf, s) }
            },
            &mut |_| {},
        );
        let err = result.unwrap_err();
        assert!(err.contains("Installing the speech packages"), "{err}");
        assert!(err.contains("no internet"), "{err}");
        assert_eq!(ran, vec!["venv".to_string(), "packages".to_string()]);
    }

    #[test]
    fn a_step_that_says_ok_but_installs_nothing_is_caught_by_the_final_check() {
        let (voice, hf) = (temp_dir("v4"), temp_dir("h4"));
        let ids = [ALBA];
        let err = run_setup(&request(&voice, &hf, &ids), &mut |_| Ok(()), &mut |_| {}).unwrap_err();
        assert!(err.contains("still missing"), "{err}");
        assert!(err.contains("Voice environment"), "{err}");
        assert!(err.contains(ALBA), "{err}");
        assert!(err.contains("Whisper model small.en"), "{err}");
    }

    #[test]
    fn the_status_list_names_every_part_and_whether_it_is_installed() {
        let (voice, hf) = (temp_dir("v5"), temp_dir("h5"));
        let ids = [ALBA, JENNY];
        let lines = status_lines(&status(&voice, &ids, &hf, "small.en"), "small.en");
        let labels: Vec<&str> = lines.iter().map(|(l, _)| l.as_str()).collect();
        assert_eq!(
            labels,
            vec![
                "Voice environment",
                "Piper (speech output)",
                "Whisper (speech input)",
                "Voice en_GB-alba-medium",
                "Voice en_GB-jenny_dioco-medium",
                "Whisper model small.en"
            ]
        );
        assert!(lines.iter().all(|(_, ok)| !ok));
        for s in plan(&voice, &status(&voice, &ids, &hf, "small.en"), Path::new("/usr/bin/python3"), "small.en") {
            pretend_to_install(&voice, &hf, &s).unwrap();
        }
        let lines = status_lines(&status(&voice, &ids, &hf, "small.en"), "small.en");
        assert!(lines.iter().all(|(_, ok)| *ok));
    }

    #[test]
    fn progress_lines_read_step_x_of_y() {
        let p = |state| Progress { index: 2, total: 5, id: "packages".into(), label: "Installing the speech packages".into(), state };
        assert_eq!(progress_line(&p(ProgressState::Started)), "Step 2 of 5: Installing the speech packages...");
        assert_eq!(progress_line(&p(ProgressState::Done)), "Step 2 of 5 done: Installing the speech packages");
        assert_eq!(progress_line(&p(ProgressState::Failed)), "Step 2 of 5 failed: Installing the speech packages");
    }

    #[test]
    fn only_one_setup_can_run_at_a_time() {
        let lock = SetupLock::new();
        let first = lock.try_start();
        assert!(first.is_some());
        assert!(lock.try_start().is_none());
        assert!(lock.clone().try_start().is_none(), "a clone shares the same flag");
        drop(first);
        assert!(lock.try_start().is_some(), "finishing (or dropping) the run frees the lock");
    }

    #[test]
    fn the_lock_is_freed_even_when_the_run_panics() {
        let lock = SetupLock::new();
        let l2 = lock.clone();
        let handle = std::thread::spawn(move || {
            let _run = l2.try_start().unwrap();
            panic!("boom");
        });
        assert!(handle.join().is_err());
        assert!(lock.try_start().is_some());
    }
}
