use serde_json::{json, Value};

/// Arguments for `npx`: runs the pinned REA version (the one tested by hand) in summary mode and
/// saves the complete Evidence to `evidence_out`. Every value is its own argument, so paths with spaces are safe.
pub fn rea_args(path: &str, evidence_out: &str) -> Vec<String> {
    [
        "-y",
        "rea-agents@6.8.0",
        "analyze-javascript-application",
        path,
        "--detail",
        "summary",
        "--evidence_output",
        evidence_out,
        "--json",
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
        return Err(format!("REA error {code} ({category}): {message} [retryable: {retryable}]"));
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
        ]
        .iter()
        .map(|s| s.to_string())
        .collect();
        assert_eq!(rea_args("/a b/app", "/tmp/out.json"), expected);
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

/// Parses one stderr line from REA; returns None for anything that is not a `rea_progress` event.
pub fn parse_progress(line: &str) -> Option<Progress> {
    let v: Value = serde_json::from_str(line.trim()).ok()?;
    serde_json::from_value(v.get("rea_progress")?.clone()).ok()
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
