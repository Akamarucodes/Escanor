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
