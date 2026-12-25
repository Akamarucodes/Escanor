use crate::stop::{watch_child, Ended, StopFlag, STOPPED};
use serde_json::{json, Value};

/// The one REA release the app runs, as an exact version (never a range). `scripts/check-rea-pin.mjs` keeps the README in step.
pub const REA_PACKAGE: &str = "rea-agents@6.8.0";

/// The integrity value npm's registry publishes for `REA_PACKAGE` (from `npm view rea-agents@6.8.0 dist.integrity`).
/// `npx` is not given this value, so it does not enforce it at run time; `npm run verify:rea-pin` compares it with the live registry.
#[cfg(test)]
pub const REA_INTEGRITY: &str = "sha512-9QDeRnGqEDzABZyr04eLnBXBv/c6I9/TWu/6M0MD4pEfkySI/BIgwTODIbAReX3C1x6hjw9+Jlx4A2yUSPZ9ww==";

/// The only environment variables `npx` and REA get: the home folder and user name npm needs for its cache and settings,
/// the temp folder and language, and the proxy and certificate settings that let npm reach the registry. Everything else
/// (API keys, tokens, NODE_OPTIONS, npm_config_* overrides) stays behind. PATH is set separately.
const REA_ENV_ALLOWED: &[&str] = &[
    "HOME", "USER", "LOGNAME", "TMPDIR", "LANG", "LC_ALL", "LC_CTYPE",
    "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY", "http_proxy", "https_proxy", "all_proxy", "no_proxy",
    "SSL_CERT_FILE", "SSL_CERT_DIR", "NODE_EXTRA_CA_CERTS",
];

/// Builds the environment for the REA process from the app's own variables: `path` first, then only the allowed names.
pub fn rea_env(parent: &[(String, String)], path: &str) -> Vec<(String, String)> {
    let mut out = vec![("PATH".to_string(), path.to_string())];
    for name in REA_ENV_ALLOWED {
        if let Some((k, v)) = parent.iter().find(|(k, _)| k == name) {
            out.push((k.clone(), v.clone()));
        }
    }
    out
}

/// The command that runs REA: `program` (npx in the app) with `args`, started with a cleared environment rebuilt from the allowed list only.
/// The caller adds the process group and the pipes.
pub fn rea_command(program: &str, args: &[String], parent_env: &[(String, String)], app_path: &str) -> std::process::Command {
    let mut command = std::process::Command::new(program);
    command.env_clear().envs(rea_env(parent_env, app_path)).args(args);
    command
}

/// Arguments for `npx`: runs the pinned REA version (the one tested by hand) in summary mode and
/// saves the complete Evidence to `evidence_out`. Every value is its own argument, so paths with spaces are safe.
pub fn rea_args(path: &str, evidence_out: &str) -> Vec<String> {
    [
        "-y",
        REA_PACKAGE,
        "analyze-javascript-application",
        path,
        "--detail",
        "summary",
        "--evidence_output",
        evidence_out,
        "--json",
        // REA stops reading a source file after 300000 ms unless told otherwise; this is the largest value it accepts (an integer, 1 to 2147483647).
        "--analysis-timeout-ms",
        "2147483647",
    ]
    .iter()
    .map(|s| s.to_string())
    .collect()
}

/// Turns REA's stdout (summary mode) into a compact value for the model.
/// REA reports failures as a JSON object with an `error` key on stdout; those become an Err with its code and message.
pub fn condense_summary(stdout: &str) -> Result<Value, String> {
    let d: Value = serde_json::from_str(stdout).map_err(|e| format!("REA output is not valid JSON: {e}"))?;
    if d.get("error").is_some() {
        let code = d.get("code").and_then(Value::as_str).unwrap_or("unknown");
        let category = d.get("category").and_then(Value::as_str).unwrap_or("unknown");
        let message = d.get("message").and_then(Value::as_str).unwrap_or("no message");
        let retryable = d.get("retryable").and_then(Value::as_bool).unwrap_or(false);
        return Err(rea_error_text(code, category, message, retryable));
    }
    let s = d.get("summary").ok_or_else(|| "REA output has no summary object".to_string())?;
    let nr = s
        .get("normalized_result")
        .ok_or_else(|| "REA summary has no normalized_result".to_string())?;
    let inner = nr
        .get("summary")
        .ok_or_else(|| "REA summary has no inner summary".to_string())?;
    let limitations: Vec<Value> = nr.get("limitations").and_then(Value::as_array).cloned().unwrap_or_default();
    let new_unknowns: Vec<Value> = nr
        .get("unknowns")
        .and_then(Value::as_array)
        .map(|a| a.iter().filter(|u| !limitations.contains(u)).cloned().collect())
        .unwrap_or_default();
    Ok(json!({
        "subject": {"name": s["subject"]["name"], "path": s["subject"]["local_path"]},
        "statistics": inner["statistics"],
        "electron": inner["electron"],
        "coverage": nr["coverage"],
        "confidence": s["confidence"],
        "authority": s["authority"],
        "limitations": limitations,
        "unknowns": new_unknowns,
        "evidence_bundle": d["evidence_bundle"],
    }))
}

/// Builds the evidence card shown in the chat from `condense_summary` output.
/// Only REA's own numbers and wording are shown (no invented ratings); Electron counts appear only when above zero.
pub fn evidence_card(summary: &Value) -> Value {
    fn text(v: &Value) -> Option<String> {
        match v {
            Value::Number(n) => Some(n.to_string()),
            Value::String(s) => Some(s.clone()),
            _ => None,
        }
    }
    let mut rows: Vec<Value> = Vec::new();
    for (key, label) in [
        ("relevant_files", "Relevant files"),
        ("parsed_javascript_files", "Parsed JavaScript files"),
        ("findings", "Findings"),
        ("modules", "Modules"),
        ("parse_failures", "Parse failures"),
    ] {
        if let Some(t) = text(&summary["statistics"][key]) {
            rows.push(json!([label, t]));
        }
    }
    let electron = &summary["electron"];
    for (value, label) in [
        (&electron["browser_windows"], "Electron browser windows"),
        (&electron["preload_entrypoints"], "Electron preload entrypoints"),
        (&electron["context_bridge_apis"], "Electron context bridge APIs"),
        (&electron["exposed_api_members"], "Electron exposed API members"),
        (&electron["utility_processes"], "Electron utility processes"),
        (&electron["native_addon_bindings"], "Electron native addon bindings"),
        (&electron["ipc"]["operations"], "Electron IPC operations"),
    ] {
        if value.as_u64().unwrap_or(0) > 0 {
            if let Some(t) = text(value) {
                rows.push(json!([label, t]));
            }
        }
    }
    let cov = &summary["coverage"];
    let coverage = format!(
        "{}: {} of {} examined",
        cov["status"].as_str().unwrap_or("unknown"),
        text(&cov["examined"]).unwrap_or_else(|| "?".to_string()),
        text(&cov["total"]).unwrap_or_else(|| "?".to_string())
    );
    let mut card = json!({
        "subject": summary["subject"],
        "rows": rows,
        "confidence": summary["confidence"],
        "authority": summary["authority"],
        "coverage": coverage,
        "limitations": summary["limitations"],
        "unknowns": summary["unknowns"],
        "bundle": summary["evidence_bundle"],
    });
    // The number of the evidence file (`analysis-<number>.json`) that Escanor made for this run. A saved analysis keeps it so that deleting the analysis
    // can find its file again. Only a whole number is kept: it becomes part of a file name.
    if let Some(number) = summary["analysis_id"].as_u64() {
        card["analysis_id"] = json!(number);
    }
    card
}

#[cfg(test)]
mod tests {
    use super::*;

    // A real `analyze-javascript-application --detail summary` stdout (REA 6.8.0, VS Code's media-preview extension).
    const REAL: &str = include_str!("../tests/fixtures/rea_summary_media_preview.json");

    #[test]
    fn builds_the_command_line_that_was_run_for_real() {
        let expected: Vec<String> = [
            "-y",
            "rea-agents@6.8.0",
            "analyze-javascript-application",
            "/a b/app",
            "--detail",
            "summary",
            "--evidence_output",
            "/tmp/out.json",
            "--json",
            "--analysis-timeout-ms",
            "2147483647",
        ]
        .iter()
        .map(|s| s.to_string())
        .collect();
        assert_eq!(rea_args("/a b/app", "/tmp/out.json"), expected);
    }

    #[test]
    fn rea_s_own_time_limit_is_set_to_the_largest_value_it_accepts() {
        // Measured with REA 6.8.0 (analyze-javascript-application --schema): analysisTimeoutMs is an integer from 1 to 2147483647 and the default is 300000.
        let args = rea_args("/a", "/b");
        let at: Vec<usize> = args.iter().enumerate().filter(|(_, a)| a.as_str() == "--analysis-timeout-ms").map(|(i, _)| i).collect();
        assert_eq!(at.len(), 1, "{args:?}");
        let value: i64 = args.get(at[0] + 1).expect("a value after the flag").parse().expect("a number");
        assert_eq!(value, i64::from(i32::MAX));
        assert!(at[0] > 3, "the flag comes after the path: {args:?}");
    }

    #[test]
    fn keeps_statistics_electron_counts_and_provenance_from_a_real_summary() {
        let v = condense_summary(REAL).expect("a real REA summary must condense");
        assert_eq!(v["subject"]["name"], "media-preview");
        assert_eq!(v["statistics"]["relevant_files"], 6);
        assert_eq!(v["statistics"]["parsed_javascript_files"], 4);
        assert_eq!(v["statistics"]["findings"], 23);
        assert_eq!(v["statistics"]["text_bytes_read"], 49681);
        assert_eq!(v["electron"]["ipc"]["operations"], 0);
        assert_eq!(v["confidence"], "derived");
        assert_eq!(v["authority"], "shipped-artifact");
        assert_eq!(v["evidence_bundle"]["path"], "/tmp/rea_bundle_1793170831.json");
        assert_eq!(v["evidence_bundle"]["bytes"], 11674136);
    }

    #[test]
    fn lists_limitations_once_and_keeps_only_unknowns_that_are_new() {
        let v = condense_summary(REAL).expect("a real REA summary must condense");
        let lims = v["limitations"].as_array().expect("limitations must be a list");
        assert_eq!(lims.len(), 16);
        let unk = v["unknowns"].as_array().expect("unknowns must be a list");
        assert!(unk
            .iter()
            .any(|u| u.as_str() == Some("2355 semantic graph unknowns remain in the parent Evidence.")));
        for u in unk {
            assert!(!lims.contains(u), "a limitation was repeated as an unknown: {u}");
        }
        assert!(v.to_string().len() < 8000, "condensed output should stay small");
    }

    #[test]
    fn turns_a_rea_error_into_a_readable_message() {
        let err_json = r#"{"error":"JavaScript application analysis failed","code":"provider_timeout","category":"timeout","message":"JavaScript source analysis reached its 300000ms per-source server/provider deadline (analysis_timeout_ms), not the MCP client deadline.","retryable":true}"#;
        let err = condense_summary(err_json).unwrap_err();
        assert!(err.contains("provider_timeout"), "{err}");
        assert!(err.contains("300000ms"), "{err}");
        assert!(err.contains("retryable: true"), "{err}");
    }

    #[test]
    fn rejects_text_that_is_not_json() {
        let err = condense_summary("npm warn something").unwrap_err();
        assert!(err.contains("not valid JSON"), "{err}");
    }

    #[test]
    fn rejects_json_without_a_summary() {
        let err = condense_summary(r#"{"foo":1}"#).unwrap_err();
        assert!(err.contains("summary"), "{err}");
    }
}

use serde::{Deserialize, Serialize};

/// One progress event REA prints on stderr while it works (a JSON line with a `rea_progress` object).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Progress {
    pub phase: String,
    pub completed: u64,
    pub total: u64,
    pub message: String,
    pub sequence: u64,
    #[serde(default)]
    pub terminal: bool,
}

/// The tool definition sent to the model (OpenAI function format).
pub fn rea_tool_definition() -> Value {
    json!({
        "type": "function",
        "function": {
            "name": "analyze_javascript_application",
            "description": "Statically analyse a local JavaScript/Electron application folder or .asar file with REA and return a summary (file counts, Electron windows, preload scripts, IPC) together with REA's stated limitations. The complete evidence is saved to disk. Only use this on software the user owns or is authorized to analyse.",
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {
                        "type": "string",
                        "description": "Absolute path to an extracted JavaScript/Electron application folder or an .asar file"
                    }
                },
                "required": ["path"]
            }
        }
    })
}

/// Reads and validates the `path` argument the model chose. Model output is untrusted input.
pub fn parse_tool_path(arguments: &str) -> Result<String, String> {
    let v: Value = serde_json::from_str(arguments)
        .map_err(|e| format!("tool arguments are not valid JSON: {e}"))?;
    let path = v
        .get("path")
        .and_then(Value::as_str)
        .ok_or_else(|| "tool arguments need a string \"path\"".to_string())?;
    if path.chars().any(|c| c.is_control()) {
        return Err("path contains control characters".to_string());
    }
    if !path.starts_with('/') {
        return Err("path must be an absolute path".to_string());
    }
    if path.split('/').any(|part| part == "..") {
        return Err("path must not contain '..'".to_string());
    }
    Ok(path.to_string())
}

/// Refuses to analyse `private` (Escanor's own data folder, with the API key files and the database), anything inside
/// it, or a folder that contains it. Folders are compared by what they are on disk (device and file number), so a link,
/// another spelling or another path to the same folder does not get past this. What cannot be looked at is refused.
pub fn check_analysis_target(path: &str, private: &std::path::Path) -> Result<(), String> {
    use std::os::unix::fs::MetadataExt;
    use std::path::{Path, PathBuf};
    let identity = |p: &Path| std::fs::metadata(p).ok().map(|m| (m.dev(), m.ino()));
    let target = Path::new(path).canonicalize().map_err(|e| format!("cannot open {path}: {e}"))?;
    let private = private
        .canonicalize()
        .map_err(|e| format!("cannot check the path against Escanor's own data folder: {e}"))?;
    let (target_id, private_id) = match (identity(&target), identity(&private)) {
        (Some(t), Some(p)) => (t, p),
        _ => return Err("cannot check the path against Escanor's own data folder".to_string()),
    };
    if target.ancestors().any(|a| identity(a) == Some(private_id)) {
        return Err(format!("{path} is Escanor's own data folder or inside it (API key files and database), which is never analysed"));
    }
    // macOS also shows the data volume under /System/Volumes/Data, whose parents are not parents of the usual path.
    let mut places: Vec<PathBuf> = vec![private.clone()];
    if let Ok(rest) = private.strip_prefix("/") {
        let again = Path::new("/System/Volumes/Data").join(rest);
        if identity(&again) == Some(private_id) {
            places.push(again);
        }
    }
    if places.iter().any(|place| place.ancestors().any(|a| identity(a) == Some(target_id))) {
        return Err(format!("{path} contains Escanor's own data folder (API key files and database), so it is not analysed; choose the app's own folder"));
    }
    Ok(())
}

/// Parses one stderr line from REA; returns None for anything that is not a `rea_progress` event.
pub fn parse_progress(line: &str) -> Option<Progress> {
    let v: Value = serde_json::from_str(line.trim()).ok()?;
    serde_json::from_value(v.get("rea_progress")?.clone()).ok()
}

/// Deletes what earlier analyses left in `analyses_dir` that nothing will use:
/// - REA's stdout copy of each run, `analysis-<digits>.stdout.json`;
/// - the evidence of a run that never ended (the app quit or crashed while it ran, so it may be half written). Such a
///   run is known by its marker `analysis-<digits>.json.running`; the marker is removed too.
///
/// Only regular files with exactly these names are removed (never a link or a folder), and evidence without a marker
/// stays. Returns how many output and evidence files were removed; a missing folder is not an error.
pub fn remove_leftover_stdout_files(analyses_dir: &std::path::Path) -> usize {
    let Ok(entries) = std::fs::read_dir(analyses_dir) else {
        return 0;
    };
    // DirEntry::file_type does not follow links: a link is never a regular file here.
    let names: Vec<String> = entries
        .flatten()
        .filter(|entry| entry.file_type().map(|t| t.is_file()).unwrap_or(false))
        .filter_map(|entry| entry.file_name().into_string().ok())
        .collect();
    let mut removed = 0;
    for name in names {
        let path = analyses_dir.join(&name);
        if is_stdout_file_name(&name) {
            removed += usize::from(std::fs::remove_file(&path).is_ok());
        } else if let Some(evidence) = name.strip_suffix(".running").filter(|e| is_evidence_file_name(e)) {
            let evidence = analyses_dir.join(evidence);
            if std::fs::symlink_metadata(&evidence).map(|m| m.is_file()).unwrap_or(false) {
                removed += usize::from(std::fs::remove_file(&evidence).is_ok());
            }
            // The marker goes only once the evidence is gone, so that a failed removal is tried again.
            if !std::fs::symlink_metadata(&evidence).map(|m| m.is_file()).unwrap_or(false) {
                let _ = std::fs::remove_file(&path);
            }
        }
    }
    removed
}

/// `analysis-<digits>.json`, exactly.
fn is_evidence_file_name(name: &str) -> bool {
    name.strip_prefix("analysis-")
        .and_then(|rest| rest.strip_suffix(".json"))
        .is_some_and(|digits| !digits.is_empty() && digits.bytes().all(|b| b.is_ascii_digit()))
}

/// The marker that says the run saving at `evidence_out` has not ended (`analysis-<n>.json.running`).
fn running_marker_for(evidence_out: &std::path::Path) -> std::path::PathBuf {
    let mut name = evidence_out.as_os_str().to_owned();
    name.push(".running");
    name.into()
}

/// `analysis-<digits>.stdout.json`, exactly.
fn is_stdout_file_name(name: &str) -> bool {
    name.strip_prefix("analysis-")
        .and_then(|rest| rest.strip_suffix(".stdout.json"))
        .is_some_and(|digits| !digits.is_empty() && digits.bytes().all(|b| b.is_ascii_digit()))
}

/// Where REA's stdout for the run that saves its evidence at `evidence_out` goes (`analysis-<n>.json` gives `analysis-<n>.stdout.json`).
fn stdout_path_for(evidence_out: &std::path::Path) -> std::path::PathBuf {
    evidence_out.with_extension("stdout.json")
}

/// A fresh file name for each analysis's complete Evidence (REA never overwrites an existing file).
pub fn evidence_path(analyses_dir: &std::path::Path, unix_millis: u128) -> std::path::PathBuf {
    analyses_dir.join(format!("analysis-{unix_millis}.json"))
}

#[cfg(test)]
mod tool_tests {
    use super::*;
    use std::path::{Path, PathBuf};

    #[test]
    fn tool_definition_names_the_tool_and_requires_a_path() {
        let t = rea_tool_definition();
        assert_eq!(t["type"], "function");
        assert_eq!(t["function"]["name"], "analyze_javascript_application");
        assert_eq!(t["function"]["parameters"]["required"], json!(["path"]));
        assert_eq!(t["function"]["parameters"]["properties"]["path"]["type"], "string");
    }

    #[test]
    fn tool_definition_states_the_authorization_rule() {
        let d = rea_tool_definition()["function"]["description"]
            .as_str()
            .unwrap_or("")
            .to_lowercase();
        assert!(d.contains("authorized"), "{d}");
        assert!(d.contains("own"), "{d}");
    }

    #[test]
    fn accepts_an_absolute_path_from_tool_arguments() {
        let args = r#"{"path":"/Applications/Visual Studio Code.app/Contents/Resources/app/extensions/media-preview"}"#;
        assert_eq!(
            parse_tool_path(args),
            Ok("/Applications/Visual Studio Code.app/Contents/Resources/app/extensions/media-preview".to_string())
        );
    }

    #[test]
    fn rejects_a_relative_path() {
        let err = parse_tool_path(r#"{"path":"Applications/foo"}"#).unwrap_err();
        assert!(err.contains("absolute"), "{err}");
        let err = parse_tool_path(r#"{"path":""}"#).unwrap_err();
        assert!(err.contains("absolute"), "{err}");
    }

    #[test]
    fn rejects_parent_directory_components() {
        let err = parse_tool_path(r#"{"path":"/Applications/../etc"}"#).unwrap_err();
        assert!(err.contains(".."), "{err}");
    }

    #[test]
    fn rejects_missing_or_non_string_path() {
        let err = parse_tool_path(r#"{"folder":"/x"}"#).unwrap_err();
        assert!(err.contains("path"), "{err}");
        let err = parse_tool_path(r#"{"path":42}"#).unwrap_err();
        assert!(err.contains("path"), "{err}");
    }

    #[test]
    fn rejects_invalid_json_arguments() {
        let err = parse_tool_path("not json").unwrap_err();
        assert!(err.contains("not valid JSON"), "{err}");
    }

    #[test]
    fn reads_a_real_progress_line_and_ignores_other_stderr_lines() {
        let line = r#"{"rea_progress":{"phase":"parse_javascript_sources","completed":0,"total":1,"message":"Processing 6191 selected application files","sequence":3}}"#;
        assert_eq!(
            parse_progress(line),
            Some(Progress {
                phase: "parse_javascript_sources".to_string(),
                completed: 0,
                total: 1,
                message: "Processing 6191 selected application files".to_string(),
                sequence: 3,
                terminal: false,
            })
        );
        assert_eq!(parse_progress("npm warn EBADENGINE Unsupported engine {"), None);
        assert_eq!(parse_progress(""), None);
        assert_eq!(parse_progress(r#"{"other":1}"#), None);
    }

    #[test]
    fn reads_the_terminal_progress_line() {
        let line = r#"{"rea_progress":{"phase":"analyze_javascript_application","completed":1,"total":1,"message":"Application graph and Electron boundaries reconstructed","terminal":true,"sequence":39}}"#;
        let p = parse_progress(line).expect("a real terminal line must parse");
        assert!(p.terminal);
        assert_eq!(p.sequence, 39);
        assert_eq!(p.completed, 1);
    }

    #[test]
    fn evidence_path_uses_the_timestamp_in_the_analyses_folder() {
        assert_eq!(
            evidence_path(Path::new("/data/analyses"), 1793170831000),
            PathBuf::from("/data/analyses/analysis-1793170831000.json")
        );
        assert_ne!(
            evidence_path(Path::new("/data/analyses"), 1),
            evidence_path(Path::new("/data/analyses"), 2)
        );
    }
}

/// One readable line for a REA error object.
fn rea_error_text(code: &str, category: &str, message: &str, retryable: bool) -> String {
    format!("REA error {code} ({category}): {message} [retryable: {retryable}]")
}

const MAX_SMALL_OUTPUT: u64 = 2 * 1024 * 1024;

/// Reads REA's saved stdout. Small files go through condense_summary. Larger files can only be REA errors
/// (their `details` can hold hundreds of MB of partial results), so they are streamed past without loading them.
pub fn condense_output_file(path: &std::path::Path) -> Result<Value, String> {
    let len = std::fs::metadata(path)
        .map_err(|e| format!("cannot read REA output {}: {e}", path.display()))?
        .len();
    if len <= MAX_SMALL_OUTPUT {
        let text = std::fs::read_to_string(path)
            .map_err(|e| format!("cannot read REA output {}: {e}", path.display()))?;
        return condense_summary(&text);
    }
    #[derive(Deserialize)]
    struct Probe {
        error: Option<String>,
        code: Option<String>,
        category: Option<String>,
        message: Option<String>,
        retryable: Option<bool>,
    }
    let file = std::fs::File::open(path)
        .map_err(|e| format!("cannot read REA output {}: {e}", path.display()))?;
    let probe: Probe = serde_json::from_reader(std::io::BufReader::new(file))
        .map_err(|e| format!("REA output of {len} bytes is not a readable summary or error: {e}"))?;
    if probe.error.is_some() {
        Err(rea_error_text(
            probe.code.as_deref().unwrap_or("unknown"),
            probe.category.as_deref().unwrap_or("unknown"),
            probe.message.as_deref().unwrap_or("no message"),
            probe.retryable.unwrap_or(false),
        ))
    } else {
        Err(format!("REA output is too large ({len} bytes) to be a summary"))
    }
}

/// Runs REA on `path` in summary mode and returns the condensed result.
/// The complete Evidence is saved at `evidence_out`; REA's stdout goes to a sibling file (<name>.stdout.json) that is deleted when the run ends.
/// A run that fails, is stopped or times out leaves no files: the evidence file is deleted too, unless it was already there before the run.
/// A run cut off by the app quitting is cleared at the next start (`remove_leftover_stdout_files`).
/// `on_progress` receives every `rea_progress` event as it arrives. After `timeout` (None: no limit), or when Stop is pressed, the whole process group is killed.
pub fn run_analysis(
    path: &str,
    evidence_out: &std::path::Path,
    timeout: Option<std::time::Duration>,
    stop: &StopFlag,
    on_progress: &mut dyn FnMut(Progress),
) -> Result<Value, String> {
    run_analysis_with(path, evidence_out, timeout, stop, crate::toolpath::cached_app_path(), on_progress)
}

/// `run_analysis` with the PATH to find `npx` in given by the caller (the tests use a stand-in npx).
pub(crate) fn run_analysis_with(
    path: &str,
    evidence_out: &std::path::Path,
    timeout: Option<std::time::Duration>,
    stop: &StopFlag,
    app_path: &str,
    on_progress: &mut dyn FnMut(Progress),
) -> Result<Value, String> {
    // A file that is already there is not this run's to delete.
    let evidence_existed = std::fs::symlink_metadata(evidence_out).is_ok();
    // Quitting ends the app with no clean-up. The marker lets the next start know this run's evidence is unfinished.
    // If it cannot be written the run still goes ahead: the run itself reports a folder that cannot be written.
    let marker = running_marker_for(evidence_out);
    if !evidence_existed {
        if let Some(dir) = evidence_out.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        let _ = std::fs::File::create(&marker);
    }
    let result = analysis_run(path, evidence_out, timeout, stop, app_path, on_progress);
    // REA's stdout copy is only needed to build the result above; the card keeps what matters.
    let _ = std::fs::remove_file(stdout_path_for(evidence_out));
    if result.is_err() && !evidence_existed {
        let _ = std::fs::remove_file(evidence_out);
    }
    // Last, so that a quit during this clean-up is still seen by the next start.
    if !evidence_existed {
        let _ = std::fs::remove_file(marker);
    }
    result
}

/// After REA has exited, its stderr is read until it has been quiet this long ...
const STDERR_QUIET: std::time::Duration = std::time::Duration::from_millis(500);
/// ... and never for longer than this.
const STDERR_LAST: std::time::Duration = std::time::Duration::from_secs(3);

/// The run itself, without the clean-up of `run_analysis_with`.
fn analysis_run(
    path: &str,
    evidence_out: &std::path::Path,
    timeout: Option<std::time::Duration>,
    stop: &StopFlag,
    app_path: &str,
    on_progress: &mut dyn FnMut(Progress),
) -> Result<Value, String> {
    use std::collections::VecDeque;
    use std::io::{BufRead, BufReader};
    use std::process::Stdio;
    use std::sync::mpsc;

    if stop.is_stopped() {
        return Err(STOPPED.to_string());
    }
    if let Some(dir) = evidence_out.parent() {
        std::fs::create_dir_all(dir).map_err(|e| format!("cannot create {}: {e}", dir.display()))?;
    }
    let stdout_path = stdout_path_for(evidence_out);
    let stdout_file = std::fs::File::create(&stdout_path)
        .map_err(|e| format!("cannot create {}: {e}", stdout_path.display()))?;
    let out_str = evidence_out
        .to_str()
        .ok_or_else(|| "the evidence path is not valid UTF-8".to_string())?;

    let parent_env: Vec<(String, String)> = std::env::vars().collect();
    let mut command = rea_command("npx", &rea_args(path, out_str), &parent_env, app_path);
    command.stdin(Stdio::null()).stdout(Stdio::from(stdout_file)).stderr(Stdio::piped());
    let (mut child, _helper) = crate::children::spawn(&mut command)
        .map_err(|e| crate::toolpath::start_error("npx", &e))?;
    let stderr = child.stderr.take().ok_or_else(|| "no stderr pipe".to_string())?;

    let (tx, rx) = mpsc::channel::<String>();
    // Read as bytes: a line that is not UTF-8 must not end the reading, because REA is killed by the closed pipe at its next line.
    // The thread is not joined. A process REA leaves behind can hold the pipe open for as long as it lives.
    std::thread::spawn(move || {
        for line in BufReader::new(stderr).split(b'\n') {
            let Ok(line) = line else { break };
            if tx.send(String::from_utf8_lossy(&line).into_owned()).is_err() {
                break;
            }
        }
    });

    let mut tail: VecDeque<String> = VecDeque::new();
    let mut take_lines = |rx: &mpsc::Receiver<String>, on_progress: &mut dyn FnMut(Progress)| {
        while let Ok(line) = rx.try_recv() {
            match parse_progress(&line) {
                Some(p) => on_progress(p),
                None => {
                    tail.push_back(line);
                    if tail.len() > 12 {
                        tail.pop_front();
                    }
                }
            }
        }
    };

    // `watch_child` kills the whole process group (npx and the node process it started) when it has to end the run.
    let ended = watch_child(&mut child, timeout, stop, &mut || take_lines(&rx, on_progress))
        .map_err(|e| format!("cannot check the REA process: {e}"))?;
    let status = match ended {
        Ended::Exited(status) => status,
        Ended::TimedOut => return Err(format!("REA analysis timed out after {}s and was stopped", timeout.map_or(0, |t| t.as_secs()))),
        Ended::Stopped => return Err(STOPPED.to_string()),
    };

    // What REA wrote last may still be on its way: take lines until the pipe closes, or until it has been quiet for a moment.
    // Something left behind that never stops writing is cut off after STDERR_LAST.
    let until = std::time::Instant::now() + STDERR_LAST;
    while let Some(left) = until.checked_duration_since(std::time::Instant::now()) {
        let Ok(line) = rx.recv_timeout(left.min(STDERR_QUIET)) else { break };
        match parse_progress(&line) {
            Some(p) => on_progress(p),
            None => {
                tail.push_back(line);
                if tail.len() > 12 {
                    tail.pop_front();
                }
            }
        }
    }

    match condense_output_file(&stdout_path) {
        Ok(v) => Ok(v),
        Err(e) => {
            let t: Vec<String> = tail.iter().cloned().collect();
            if !status.success() && !e.starts_with("REA error") && !t.is_empty() {
                Err(format!("{e}; stderr tail: {}", t.join(" | ")))
            } else {
                Err(e)
            }
        }
    }
}

#[cfg(test)]
mod file_tests {
    use super::*;
    use std::path::Path;

    #[test]
    fn condenses_a_small_real_output_file() {
        let fixture = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/rea_summary_media_preview.json");
        let v = condense_output_file(&fixture).expect("the real fixture must condense");
        assert_eq!(v["subject"]["name"], "media-preview");
        assert_eq!(v["statistics"]["relevant_files"], 6);
    }

    #[test]
    fn reports_a_large_error_file_without_loading_it() {
        let path = std::env::temp_dir().join(format!("escanor-big-error-{}.json", std::process::id()));
        let big = json!({
            "error": "JavaScript application analysis failed",
            "code": "provider_timeout",
            "category": "timeout",
            "message": "deadline hit",
            "retryable": true,
            "details": {"blob": "a".repeat(3_000_000)}
        });
        std::fs::write(&path, big.to_string()).expect("write temp file");
        let err = condense_output_file(&path).unwrap_err();
        let _ = std::fs::remove_file(&path);
        assert!(err.contains("provider_timeout"), "{err}");
        assert!(err.contains("deadline hit"), "{err}");
        assert!(err.contains("retryable: true"), "{err}");
    }

    #[test]
    fn reports_a_missing_file() {
        let err = condense_output_file(Path::new("/nonexistent/escanor.json")).unwrap_err();
        assert!(err.contains("cannot read"), "{err}");
    }
}

#[cfg(test)]
mod real_tests {
    use super::*;
    use std::path::Path;
    use std::time::Duration;

    const TARGET: &str = "/Applications/Visual Studio Code.app/Contents/Resources/app/extensions/media-preview";

    fn scratch_dir(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("escanor-rea-{name}-{}", std::process::id()));
        std::fs::create_dir_all(&dir).expect("scratch dir");
        dir
    }

    // Needs Node/npm, network access to npm, and VS Code installed.
    // Run with: cargo test --lib rea::real_tests -- --ignored --test-threads=1
    #[test]
    #[ignore]
    fn real_analysis_of_a_small_extension() {
        assert!(Path::new(TARGET).exists(), "VS Code's media-preview extension must exist for this test");
        let dir = scratch_dir("ok");
        let out = evidence_path(&dir, 1);
        let mut events: Vec<Progress> = Vec::new();
        let result = run_analysis(TARGET, &out, Some(Duration::from_secs(180)), &StopFlag::new(), &mut |p| events.push(p))
            .expect("the real analysis must succeed");
        assert_eq!(result["subject"]["name"], "media-preview");
        assert_eq!(result["statistics"]["relevant_files"], 6);
        assert!(events.iter().any(|p| p.terminal), "no terminal progress event was seen");
        let size = std::fs::metadata(&out).map(|m| m.len()).unwrap_or(0);
        assert!(size > 1_000_000, "complete Evidence file missing or too small: {size} bytes");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    #[ignore]
    fn real_timeout_kills_the_whole_process_tree() {
        assert!(Path::new(TARGET).exists(), "VS Code's media-preview extension must exist for this test");
        let dir = scratch_dir("kill");
        let out = evidence_path(&dir, 2);
        let err = run_analysis(TARGET, &out, Some(Duration::from_secs(3)), &StopFlag::new(), &mut |_| {}).unwrap_err();
        assert!(err.contains("timed out"), "{err}");
        std::thread::sleep(Duration::from_secs(2));
        let alive = std::process::Command::new("pgrep")
            .args(["-f", &out.display().to_string()])
            .output()
            .expect("pgrep must run");
        let left = String::from_utf8_lossy(&alive.stdout).to_string();
        let _ = std::fs::remove_dir_all(&dir);
        assert!(left.trim().is_empty(), "REA processes are still running after the timeout: {left}");
    }
}

#[cfg(test)]
mod card_tests {
    use super::*;
    use serde_json::json;

    const REAL: &str = include_str!("../tests/fixtures/rea_summary_media_preview.json");

    fn row(card: &Value, label: &str) -> Option<String> {
        card["rows"]
            .as_array()?
            .iter()
            .find(|r| r[0] == label)
            .map(|r| r[1].as_str().unwrap_or("").to_string())
    }

    #[test]
    fn card_shows_rea_numbers_wording_and_evidence_file() {
        let card = evidence_card(&condense_summary(REAL).unwrap());
        assert_eq!(row(&card, "Relevant files").as_deref(), Some("6"));
        assert_eq!(row(&card, "Parsed JavaScript files").as_deref(), Some("4"));
        assert_eq!(row(&card, "Findings").as_deref(), Some("23"));
        assert_eq!(row(&card, "Modules").as_deref(), Some("1"));
        assert_eq!(row(&card, "Parse failures").as_deref(), Some("0"));
        assert_eq!(card["confidence"], "derived");
        assert_eq!(card["authority"], "shipped-artifact");
        assert_eq!(card["coverage"], "complete-within-view: 12 of 12 examined");
        assert_eq!(card["limitations"].as_array().unwrap().len(), 16);
        assert_eq!(card["unknowns"].as_array().unwrap().len(), 2);
        assert_eq!(card["bundle"]["path"], "/tmp/rea_bundle_1793170831.json");
        assert_eq!(card["bundle"]["bytes"], 11674136);
        assert_eq!(card["subject"]["name"], "media-preview");
    }

    #[test]
    fn electron_rows_appear_only_when_the_count_is_above_zero() {
        let mut summary = condense_summary(REAL).unwrap();
        let card = evidence_card(&summary);
        assert!(
            card["rows"].as_array().unwrap().iter().all(|r| !r[0].as_str().unwrap().starts_with("Electron")),
            "all Electron counts are 0 in the real fixture, so no Electron row should be shown"
        );
        summary["electron"]["browser_windows"] = json!(2);
        let card = evidence_card(&summary);
        assert_eq!(row(&card, "Electron browser windows").as_deref(), Some("2"));
    }
}

#[cfg(test)]
mod env_and_pin_tests {
    use super::*;

    fn vars(pairs: &[(&str, &str)]) -> Vec<(String, String)> {
        pairs.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect()
    }

    fn names(v: &[(String, String)]) -> Vec<&str> {
        v.iter().map(|(k, _)| k.as_str()).collect()
    }

    fn value<'a>(v: &'a [(String, String)], key: &str) -> Option<&'a str> {
        v.iter().find(|(k, _)| k == key).map(|(_, val)| val.as_str())
    }

    #[test]
    fn rea_env_never_passes_keys_tokens_or_node_options() {
        let parent = vars(&[
            ("GEMINI_API_KEY", "g"),
            ("OPENAI_API_KEY", "o"),
            ("ANTHROPIC_API_KEY", "a"),
            ("AWS_SECRET_ACCESS_KEY", "s"),
            ("GITHUB_TOKEN", "t"),
            ("NPM_TOKEN", "n"),
            ("NODE_OPTIONS", "--require /tmp/evil.js"),
            ("npm_config_registry", "https://example.invalid"),
            ("MY_CUSTOM_SETTING", "x"),
            ("HOME", "/Users/someone"),
        ]);
        let out = rea_env(&parent, "/usr/bin");
        for bad in ["GEMINI_API_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "AWS_SECRET_ACCESS_KEY", "GITHUB_TOKEN", "NPM_TOKEN", "NODE_OPTIONS", "npm_config_registry", "MY_CUSTOM_SETTING"] {
            assert!(value(&out, bad).is_none(), "{bad} must not reach REA: {:?}", names(&out));
        }
    }

    #[test]
    fn rea_env_uses_the_given_path_not_the_inherited_one() {
        let parent = vars(&[("PATH", "/inherited/bin"), ("HOME", "/Users/someone")]);
        let out = rea_env(&parent, "/opt/homebrew/bin:/usr/bin");
        assert_eq!(value(&out, "PATH"), Some("/opt/homebrew/bin:/usr/bin"));
        assert_eq!(out.iter().filter(|(k, _)| k == "PATH").count(), 1);
    }

    #[test]
    fn rea_env_still_gives_npm_its_home_and_the_network_settings() {
        let parent = vars(&[
            ("HOME", "/Users/someone"),
            ("USER", "someone"),
            ("TMPDIR", "/var/folders/x/"),
            ("LANG", "en_US.UTF-8"),
            ("HTTPS_PROXY", "http://proxy:3128"),
            ("https_proxy", "http://proxy:3128"),
            ("NO_PROXY", "localhost"),
            ("SSL_CERT_FILE", "/etc/ssl/cert.pem"),
            ("NODE_EXTRA_CA_CERTS", "/etc/ssl/corp.pem"),
        ]);
        let out = rea_env(&parent, "/usr/bin");
        for keep in ["HOME", "USER", "TMPDIR", "LANG", "HTTPS_PROXY", "https_proxy", "NO_PROXY", "SSL_CERT_FILE", "NODE_EXTRA_CA_CERTS"] {
            assert!(value(&out, keep).is_some(), "{keep} should be kept: {:?}", names(&out));
        }
        assert_eq!(value(&out, "HOME"), Some("/Users/someone"));
    }

    #[test]
    fn rea_env_with_nothing_to_keep_is_just_the_path() {
        let out = rea_env(&vars(&[("SECRET", "x")]), "/usr/bin");
        assert_eq!(out, vars(&[("PATH", "/usr/bin")]));
    }

    // Behaviour tests for the command run_analysis starts (they replace the two that searched this file's source text for `.env_clear()` and `rea_env(`).
    #[test]
    fn the_analysis_command_runs_with_only_the_allowed_environment() {
        let parent = vars(&[("SECRET_TOKEN", "x"), ("HOME", "/home/me"), ("PATH", "/inherited/bin")]);
        // `env` with no arguments prints the environment it was given.
        let out = rea_command("/usr/bin/env", &[], &parent, "/app/path").output().expect("env starts");
        let text = String::from_utf8_lossy(&out.stdout).to_string();
        assert!(!text.contains("SECRET_TOKEN"), "the app's secrets reached the child: {text}");
        assert!(!text.contains("/inherited/bin"), "the inherited PATH reached the child: {text}");
        assert!(text.lines().any(|l| l == "PATH=/app/path"), "{text}");
        assert!(text.lines().any(|l| l == "HOME=/home/me"), "{text}");
    }

    #[test]
    fn the_analysis_command_is_the_given_program_with_the_pinned_arguments() {
        let wanted = rea_args("/some/app", "/out/evidence.json");
        let cmd = rea_command("npx", &wanted, &vars(&[]), "/usr/bin");
        assert_eq!(cmd.get_program(), "npx");
        let args: Vec<String> = cmd.get_args().map(|a| a.to_string_lossy().to_string()).collect();
        assert_eq!(args, wanted);
    }

    #[test]
    fn the_rea_package_is_one_exact_version_and_the_arguments_use_it() {
        let (name, version) = REA_PACKAGE.split_once('@').expect("name@version");
        assert_eq!(name, "rea-agents");
        let parts: Vec<&str> = version.split('.').collect();
        assert_eq!(parts.len(), 3, "an exact major.minor.patch, not a range: {version}");
        assert!(parts.iter().all(|p| !p.is_empty() && p.chars().all(|c| c.is_ascii_digit())), "{version}");
        assert_eq!(rea_args("/a", "/b")[1], REA_PACKAGE);
    }

    #[test]
    fn the_recorded_integrity_is_a_sha512_value() {
        let b64 = REA_INTEGRITY.strip_prefix("sha512-").expect("starts with sha512-");
        assert_eq!(b64.len(), 88, "a sha512 digest is 88 base64 characters");
        assert!(b64.ends_with("=="));
        assert!(b64.chars().all(|c| c.is_ascii_alphanumeric() || c == '+' || c == '/' || c == '='));
    }
}

#[cfg(test)]
mod stop_tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;
    use std::time::{Duration, Instant};

    /// A folder holding an `npx` that runs `script` instead of the real one.
    fn fake_npx(name: &str, script: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("escanor-rea-stop-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let npx = dir.join("npx");
        std::fs::write(&npx, format!("#!/bin/sh\n{script}\n")).unwrap();
        std::fs::set_permissions(&npx, std::fs::Permissions::from_mode(0o755)).unwrap();
        dir
    }

    fn path_with(dir: &std::path::Path) -> String {
        format!("{}:/usr/bin:/bin", dir.display())
    }

    #[test]
    fn stop_ends_a_running_analysis() {
        let dir = fake_npx("running", "sleep 8 &\nwait");
        let flag = StopFlag::new();
        let later = flag.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(500));
            later.stop();
        });
        let started = Instant::now();
        let result = run_analysis_with("/tmp", &dir.join("out.json"), Some(Duration::from_secs(30)), &flag, &path_with(&dir), &mut |_| {});
        let took = started.elapsed();
        let _ = std::fs::remove_dir_all(&dir);
        assert_eq!(result, Err(STOPPED.to_string()));
        assert!(took < Duration::from_secs(5), "took {took:?}");
    }

    #[test]
    fn an_analysis_does_not_start_after_stop() {
        let dir = fake_npx("not-started", "touch \"$(dirname \"$0\")/started\"");
        let flag = StopFlag::new();
        flag.stop();
        let result = run_analysis_with("/tmp", &dir.join("out.json"), Some(Duration::from_secs(30)), &flag, &path_with(&dir), &mut |_| {});
        let started = dir.join("started").exists();
        let _ = std::fs::remove_dir_all(&dir);
        assert_eq!(result, Err(STOPPED.to_string()));
        assert!(!started, "npx must not be started");
    }
}

#[cfg(test)]
mod cleanup_tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;
    use std::path::{Path, PathBuf};
    use std::time::Duration;

    const FIXTURE: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures/rea_summary_media_preview.json");

    /// A scratch folder with an `npx` that first finds the --evidence_output path in its arguments (as `out`), then runs `script`.
    fn fake_npx(name: &str, script: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("escanor-rea-clean-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let npx = dir.join("npx");
        let find_out = "out=\"\"\nwhile [ $# -gt 0 ]; do if [ \"$1\" = \"--evidence_output\" ]; then out=\"$2\"; fi; shift; done\n";
        std::fs::write(&npx, format!("#!/bin/sh\n{find_out}{script}\n")).unwrap();
        std::fs::set_permissions(&npx, std::fs::Permissions::from_mode(0o755)).unwrap();
        dir
    }

    fn path_with(dir: &Path) -> String {
        format!("{}:/usr/bin:/bin", dir.display())
    }

    /// The names in `dir`, sorted.
    fn names(dir: &Path) -> Vec<String> {
        let mut out: Vec<String> = match std::fs::read_dir(dir) {
            Ok(entries) => entries.map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect(),
            Err(_) => vec![],
        };
        out.sort();
        out
    }

    fn run(dir: &Path, timeout: Option<Duration>, flag: &StopFlag) -> (Result<Value, String>, PathBuf) {
        let analyses = dir.join("analyses");
        let out = evidence_path(&analyses, 1);
        let result = run_analysis_with("/tmp", &out, timeout, flag, &path_with(dir), &mut |_| {});
        (result, analyses)
    }

    // p174: quitting (or a crash) ends the app with no clean-up, while REA may have written only part of its evidence
    #[test]
    fn a_run_cut_off_by_quitting_leaves_nothing_after_the_next_start() {
        let dir = fake_npx("cut-off", "printf '{\"half\":' > \"$out\"\ntouch \"$(dirname \"$0\")/half-written\"\nsleep 30");
        let flag = StopFlag::new();
        let (other_dir, other_flag) = (dir.clone(), flag.clone());
        let running = std::thread::spawn(move || run(&other_dir, Some(Duration::from_secs(60)), &other_flag));
        let until = std::time::Instant::now() + Duration::from_secs(20);
        while !dir.join("half-written").exists() {
            assert!(std::time::Instant::now() < until, "the stand-in npx never started");
            std::thread::sleep(Duration::from_millis(10));
        }
        // the files are now as a quit at this moment would leave them; this is what the next start does with them
        let analyses = dir.join("analyses");
        remove_leftover_stdout_files(&analyses);
        let left = names(&analyses);
        flag.stop();
        let _ = running.join();
        let _ = std::fs::remove_dir_all(&dir);
        assert!(left.is_empty(), "left in the analyses folder after the next start: {left:?}");
    }

    #[test]
    fn the_start_up_sweep_keeps_finished_evidence_and_follows_no_link() {
        let dir = std::env::temp_dir().join(format!("escanor-rea-clean-{}-sweep-keeps", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let analyses = dir.join("analyses");
        std::fs::create_dir_all(&analyses).unwrap();
        std::fs::write(analyses.join("analysis-5.json"), "finished").unwrap();
        std::fs::write(dir.join("elsewhere.json"), "not the sweep's").unwrap();
        std::os::unix::fs::symlink(dir.join("elsewhere.json"), analyses.join("analysis-6.json")).unwrap();
        std::fs::write(analyses.join("analysis-6.json.running"), "").unwrap();
        std::fs::write(analyses.join("notes.running"), "").unwrap();
        remove_leftover_stdout_files(&analyses);
        let finished = std::fs::read_to_string(analyses.join("analysis-5.json")).unwrap_or_default();
        let linked = std::fs::read_to_string(dir.join("elsewhere.json")).unwrap_or_default();
        let other = analyses.join("notes.running").exists();
        let _ = std::fs::remove_dir_all(&dir);
        assert_eq!((finished.as_str(), linked.as_str(), other), ("finished", "not the sweep's", true));
    }

    #[test]
    fn a_finished_analysis_keeps_its_evidence_and_removes_rea_s_output_file() {
        let dir = fake_npx("ok", &format!("echo '{{\"bundle\":\"x\"}}' > \"$out\"\ncat '{FIXTURE}'"));
        let (result, analyses) = run(&dir, Some(Duration::from_secs(30)), &StopFlag::new());
        let found = names(&analyses);
        let evidence = std::fs::read_to_string(analyses.join("analysis-1.json")).unwrap_or_default();
        let _ = std::fs::remove_dir_all(&dir);
        assert_eq!(result.expect("the run must succeed")["subject"]["name"], "media-preview");
        assert_eq!(found, vec!["analysis-1.json".to_string()]);
        assert!(evidence.contains("bundle"), "{evidence}");
    }

    #[test]
    fn a_line_on_stderr_that_is_not_utf8_does_not_end_the_analysis() {
        let step = r#"{"rea_progress":{"phase":"after","completed":1,"total":2,"message":"still here","sequence":2}}"#;
        // the pause lets the reader see the bad line before the next one is written
        let dir = fake_npx("bytes", &format!("printf 'warn \\377\\376\\n' >&2\nsleep 1\necho '{step}' >&2\ncat '{FIXTURE}'"));
        let mut phases = Vec::new();
        let out = evidence_path(&dir.join("analyses"), 1);
        let result = run_analysis_with("/tmp", &out, Some(Duration::from_secs(30)), &StopFlag::new(), &path_with(&dir), &mut |p| phases.push(p.phase));
        let _ = std::fs::remove_dir_all(&dir);
        assert_eq!(result.expect("the run must succeed")["subject"]["name"], "media-preview");
        assert_eq!(phases, vec!["after".to_string()]);
    }

    #[test]
    fn a_process_left_behind_with_stderr_open_does_not_hold_the_analysis() {
        let dir = fake_npx("leftover", &format!("sleep 60 >&2 &\necho $! > \"$(dirname \"$0\")/pid\"\ncat '{FIXTURE}'"));
        let (send, recv) = std::sync::mpsc::channel();
        let folder = dir.clone();
        std::thread::spawn(move || {
            let _ = send.send(run(&folder, Some(Duration::from_secs(90)), &StopFlag::new()).0);
        });
        let result = recv.recv_timeout(Duration::from_secs(20));
        if let Ok(pid) = std::fs::read_to_string(dir.join("pid")) {
            let _ = std::process::Command::new("/bin/sh").arg("-c").arg(format!("kill {} 2>/dev/null", pid.trim())).status();
        }
        let _ = std::fs::remove_dir_all(&dir);
        let value = result.expect("the analysis must end although something still holds its stderr").expect("and succeed");
        assert_eq!(value["subject"]["name"], "media-preview");
    }

    #[test]
    fn a_process_left_behind_that_keeps_writing_does_not_hold_the_analysis() {
        // it ends by itself after about a minute, and at once when the pipe is closed
        let dir = fake_npx("chatty", &format!("(i=0; while [ $i -lt 600 ]; do echo noise >&2 || exit; sleep 0.1; i=$((i+1)); done) &\ncat '{FIXTURE}'"));
        let (send, recv) = std::sync::mpsc::channel();
        let folder = dir.clone();
        std::thread::spawn(move || {
            let _ = send.send(run(&folder, Some(Duration::from_secs(90)), &StopFlag::new()).0);
        });
        let result = recv.recv_timeout(Duration::from_secs(20));
        let _ = std::fs::remove_dir_all(&dir);
        result.expect("the analysis must end although something keeps writing to its stderr").expect("and succeed");
    }

    #[test]
    fn a_run_that_ends_in_a_rea_error_leaves_no_files() {
        let error = r#"{"error":"failed","code":"provider_timeout","category":"timeout","message":"deadline hit","retryable":true}"#;
        let dir = fake_npx("error", &format!("echo '{error}'\nexit 1"));
        let (result, analyses) = run(&dir, Some(Duration::from_secs(30)), &StopFlag::new());
        let found = names(&analyses);
        let _ = std::fs::remove_dir_all(&dir);
        assert!(result.unwrap_err().contains("provider_timeout"));
        assert_eq!(found, Vec::<String>::new());
    }

    #[test]
    fn a_failed_run_removes_the_partial_evidence_it_wrote() {
        let error = r#"{"error":"failed","code":"internal","category":"internal","message":"broke","retryable":false}"#;
        let dir = fake_npx("partial", &format!("echo '{{\"half\":' > \"$out\"\necho '{error}'\nexit 1"));
        let (result, analyses) = run(&dir, Some(Duration::from_secs(30)), &StopFlag::new());
        let found = names(&analyses);
        let _ = std::fs::remove_dir_all(&dir);
        assert!(result.is_err());
        assert_eq!(found, Vec::<String>::new());
    }

    #[test]
    fn a_stopped_run_leaves_no_files() {
        let dir = fake_npx("stopped", "echo '{\"half\":' > \"$out\"\nsleep 8 &\nwait");
        let flag = StopFlag::new();
        let later = flag.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(500));
            later.stop();
        });
        let (result, analyses) = run(&dir, Some(Duration::from_secs(30)), &flag);
        let found = names(&analyses);
        let _ = std::fs::remove_dir_all(&dir);
        assert_eq!(result, Err(STOPPED.to_string()));
        assert_eq!(found, Vec::<String>::new());
    }

    #[test]
    fn a_run_that_times_out_leaves_no_files() {
        let dir = fake_npx("timeout", "echo '{\"half\":' > \"$out\"\nsleep 8 &\nwait");
        let (result, analyses) = run(&dir, Some(Duration::from_secs(1)), &StopFlag::new());
        let found = names(&analyses);
        let _ = std::fs::remove_dir_all(&dir);
        assert!(result.unwrap_err().contains("timed out"));
        assert_eq!(found, Vec::<String>::new());
    }

    #[test]
    fn a_run_with_no_limit_is_not_timed_out_and_keeps_its_evidence() {
        // The stand-in takes 2 seconds: a limit of 1 second (see a_run_that_times_out_leaves_no_files) would have killed it.
        let dir = fake_npx("nolimit", &format!("sleep 2\necho '{{\"bundle\":\"x\"}}' > \"$out\"\ncat '{FIXTURE}'"));
        let (result, analyses) = run(&dir, None, &StopFlag::new());
        let found = names(&analyses);
        let _ = std::fs::remove_dir_all(&dir);
        assert_eq!(result.expect("the run must succeed")["subject"]["name"], "media-preview");
        assert_eq!(found, vec!["analysis-1.json".to_string()]);
    }

    #[test]
    fn a_run_with_no_limit_can_still_be_stopped_and_leaves_no_files() {
        let dir = fake_npx("nolimit-stop", "echo '{\"half\":' > \"$out\"\nsleep 30 &\nwait");
        let flag = StopFlag::new();
        let later = flag.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(700));
            later.stop();
        });
        let started = std::time::Instant::now();
        let (result, analyses) = run(&dir, None, &flag);
        let found = names(&analyses);
        let _ = std::fs::remove_dir_all(&dir);
        assert_eq!(result, Err(STOPPED.to_string()));
        assert_eq!(found, Vec::<String>::new());
        assert!(started.elapsed() < Duration::from_secs(10), "took {:?}", started.elapsed());
    }

    #[test]
    fn a_failed_run_never_deletes_an_evidence_file_that_was_already_there() {
        let error = r#"{"error":"failed","code":"internal","category":"internal","message":"exists","retryable":false}"#;
        let dir = fake_npx("existing", &format!("echo '{error}'\nexit 1"));
        let analyses = dir.join("analyses");
        std::fs::create_dir_all(&analyses).unwrap();
        std::fs::write(analyses.join("analysis-1.json"), "mine").unwrap();
        let (result, _) = run(&dir, Some(Duration::from_secs(30)), &StopFlag::new());
        let found = names(&analyses);
        let kept = std::fs::read_to_string(analyses.join("analysis-1.json")).unwrap_or_default();
        let _ = std::fs::remove_dir_all(&dir);
        assert!(result.is_err());
        assert_eq!(found, vec!["analysis-1.json".to_string()]);
        assert_eq!(kept, "mine");
    }

    fn sweep_folder(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("escanor-sweep-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn the_sweep_removes_only_regular_stdout_files_of_analyses() {
        let dir = sweep_folder("only");
        let elsewhere = sweep_folder("only-target");
        std::fs::write(elsewhere.join("precious"), "keep me").unwrap();
        for name in ["analysis-1.json", "analysis-1.stdout.json", "analysis-1793170831000.stdout.json", "analysis-x.stdout.json", "analysis-.stdout.json", "notes.stdout.json", "analysis-3.stdout.json.bak", "Analysis-3.stdout.json"] {
            std::fs::write(dir.join(name), "{}").unwrap();
        }
        std::fs::create_dir(dir.join("analysis-4.stdout.json")).unwrap();
        std::os::unix::fs::symlink(elsewhere.join("precious"), dir.join("analysis-5.stdout.json")).unwrap();
        let removed = remove_leftover_stdout_files(&dir);
        let found = names(&dir);
        let precious = std::fs::read_to_string(elsewhere.join("precious")).unwrap_or_default();
        let _ = std::fs::remove_dir_all(&dir);
        let _ = std::fs::remove_dir_all(&elsewhere);
        assert_eq!(removed, 2);
        assert_eq!(
            found,
            ["Analysis-3.stdout.json", "analysis-.stdout.json", "analysis-1.json", "analysis-3.stdout.json.bak", "analysis-4.stdout.json", "analysis-5.stdout.json", "analysis-x.stdout.json", "notes.stdout.json"].map(String::from).to_vec()
        );
        assert_eq!(precious, "keep me");
    }

    #[test]
    fn the_sweep_copes_with_a_missing_or_empty_folder() {
        let missing = std::env::temp_dir().join(format!("escanor-sweep-{}-missing", std::process::id()));
        let _ = std::fs::remove_dir_all(&missing);
        assert_eq!(remove_leftover_stdout_files(&missing), 0);
        let empty = sweep_folder("empty");
        assert_eq!(remove_leftover_stdout_files(&empty), 0);
        let _ = std::fs::remove_dir_all(&empty);
    }
}

#[cfg(test)]
mod own_data_tests {
    use super::check_analysis_target;
    use std::path::PathBuf;

    /// base/data/keys/one.key is the private side; base/app and base/data-other are folders anyone may analyse.
    fn layout(tag: &str) -> (PathBuf, PathBuf) {
        let base = std::env::temp_dir().join(format!("escanor-own-{}-{}", std::process::id(), tag));
        let _ = std::fs::remove_dir_all(&base);
        for folder in ["data/keys", "app", "data-other"] {
            std::fs::create_dir_all(base.join(folder)).unwrap();
        }
        std::fs::write(base.join("data/keys/one.key"), "k").unwrap();
        let base = base.canonicalize().unwrap();
        let data = base.join("data");
        (base, data)
    }

    fn refused(path: &std::path::Path, data: &std::path::Path) -> String {
        let result = check_analysis_target(path.to_str().unwrap(), data);
        result.expect_err(&format!("{} was allowed", path.display()))
    }

    #[test]
    fn escanors_own_folder_and_everything_in_it_is_refused() {
        let (base, data) = layout("inside");
        for path in [data.clone(), data.join("keys"), data.join("keys/one.key")] {
            let why = refused(&path, &data);
            assert!(why.contains("Escanor's own data folder"), "{why}");
        }
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn a_folder_that_contains_it_is_refused() {
        let (base, data) = layout("around");
        for path in [base.clone(), base.parent().unwrap().to_path_buf(), PathBuf::from("/")] {
            let why = refused(&path, &data);
            assert!(why.contains("contains Escanor's own data folder"), "{why}");
        }
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn other_folders_are_still_analysed_even_with_a_similar_name() {
        let (base, data) = layout("beside");
        for folder in ["app", "data-other"] {
            assert_eq!(check_analysis_target(base.join(folder).to_str().unwrap(), &data), Ok(()));
        }
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn a_link_that_leads_into_it_is_refused() {
        let (base, data) = layout("link");
        let shortcut = base.join("app/shortcut");
        std::os::unix::fs::symlink(data.join("keys"), &shortcut).unwrap();
        assert!(refused(&shortcut, &data).contains("Escanor's own data folder"));
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn a_path_that_cannot_be_checked_is_refused() {
        let (base, data) = layout("missing");
        assert!(refused(&base.join("nothing-here"), &data).contains("cannot open"));
        assert!(refused(&base.join("app"), &base.join("no-data-folder")).contains("cannot check"));
        let _ = std::fs::remove_dir_all(&base);
    }

    // macOS compares names without case by default, and shows the data volume a second time under /System/Volumes/Data.
    #[cfg(target_os = "macos")]
    #[test]
    fn another_spelling_or_the_data_volume_path_does_not_get_past_it() {
        let home = PathBuf::from(std::env::var("HOME").unwrap());
        let base = home.join(format!("escanor-own-mac-{}", std::process::id()));
        std::fs::create_dir_all(base.join("Data/keys")).unwrap();
        let data = base.join("Data");
        let results = [
            check_analysis_target(base.join("data/KEYS").to_str().unwrap(), &data),
            check_analysis_target("/System/Volumes/Data", &data),
            check_analysis_target("/System", &data),
            check_analysis_target(&format!("/System/Volumes/Data{}", data.join("keys").display()), &data),
        ];
        let _ = std::fs::remove_dir_all(&base);
        for result in results {
            assert!(result.as_ref().is_err_and(|e| e.contains("Escanor's own data folder")), "{result:?}");
        }
    }
}

#[cfg(test)]
mod card_number_tests {
    use super::*;

    fn summary() -> Value {
        json!({"subject": {"name": "x"}, "statistics": {"findings": 2}, "coverage": {"status": "complete", "examined": 1, "total": 1}})
    }

    #[test]
    fn the_card_keeps_the_number_of_the_evidence_file() {
        let mut s = summary();
        s["analysis_id"] = json!(1234);
        let card = evidence_card(&s);
        assert_eq!(card["analysis_id"], json!(1234));
        assert_eq!(card["rows"], json!([["Findings", "2"]]), "the rest of the card is unchanged");
    }

    #[test]
    fn a_summary_without_a_number_gives_a_card_without_one() {
        let card = evidence_card(&summary());
        assert!(!card.as_object().unwrap().contains_key("analysis_id"), "{card}");
    }

    #[test]
    fn a_number_that_is_not_a_whole_number_is_not_kept() {
        for bad in [json!("1234"), json!("../x"), json!(-5), json!(1.5), json!(null), json!([1]), json!(true)] {
            let mut s = summary();
            s["analysis_id"] = bad.clone();
            let card = evidence_card(&s);
            assert!(!card.as_object().unwrap().contains_key("analysis_id"), "{bad}: {card}");
        }
    }
}
