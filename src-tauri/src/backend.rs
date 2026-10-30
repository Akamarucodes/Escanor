use crate::agent::{Backend, ToolCall};
use crate::approval::Approvals;
use crate::chat::{build_agent_body, is_retryable, GEMINI_ACCOUNT, GEMINI_MODELS, GEMINI_URL, KEYCHAIN_SERVICE};
use crate::rea::{evidence_path, rea_tool_definition, run_analysis, Progress};
use crate::sandbox::{resolve_in_sandbox, run_node_tests, run_tests_tool_definition, write_file_in_sandbox, write_file_tool_definition};
use crate::sse::StreamDecoder;
use futures_util::StreamExt;
use serde_json::Value;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::mpsc::Receiver;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

/// How long the user has to answer an approval prompt before it counts as a denial.
const APPROVAL_WAIT: Duration = Duration::from_secs(600);
/// Upper limit for one whole REA analysis (REA has its own 5-minute deadline per source file).
const ANALYSIS_TIMEOUT: Duration = Duration::from_secs(1800);
/// Upper limit for one run of the sandbox tests.
const TEST_TIMEOUT: Duration = Duration::from_secs(60);
/// How much test output is kept for the model.
const TEST_OUTPUT_LIMIT: usize = 8_000;

/// The real model, the real user prompt and the real REA runner behind the agent loop.
pub struct RealBackend<'a> {
    approvals: &'a Approvals,
    analyses_dir: PathBuf,
    sandbox_root: PathBuf,
    waiting: HashMap<String, Receiver<bool>>,
}

impl<'a> RealBackend<'a> {
    pub fn new(approvals: &'a Approvals, analyses_dir: PathBuf, sandbox_root: PathBuf) -> Self {
        RealBackend { approvals, analyses_dir, sandbox_root, waiting: HashMap::new() }
    }
}

impl Backend for RealBackend<'_> {
    fn complete(&mut self, messages: &[Value], on_text: &mut dyn FnMut(&str)) -> Result<Vec<Value>, String> {
        let key = crate::keystore::load_secret(KEYCHAIN_SERVICE, GEMINI_ACCOUNT)?;
        let tools = vec![rea_tool_definition(), write_file_tool_definition(), run_tests_tool_definition()];
        tauri::async_runtime::block_on(complete_async(&key, messages, &tools, on_text))
    }

    fn check(&mut self, call: &ToolCall) -> Result<(), String> {
        match call {
            ToolCall::Analyze { .. } | ToolCall::RunTests => Ok(()),
            ToolCall::WriteFile { path, .. } => resolve_in_sandbox(&self.sandbox_root, path).map(|_| ()),
        }
    }

    fn prepare(&mut self, id: &str) {
        let rx = self.approvals.request(id);
        self.waiting.insert(id.to_string(), rx);
    }

    fn approve(&mut self, id: &str, _call: &ToolCall) -> bool {
        match self.waiting.remove(id) {
            Some(rx) => rx.recv_timeout(APPROVAL_WAIT).unwrap_or(false),
            None => false,
        }
    }

    fn run_tool(&mut self, _id: &str, call: &ToolCall, on_progress: &mut dyn FnMut(Progress)) -> Result<Value, String> {
        match call {
            ToolCall::Analyze { path } => {
                let millis = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
                let out = evidence_path(&self.analyses_dir, millis);
                run_analysis(path, &out, ANALYSIS_TIMEOUT, on_progress)
            }
            ToolCall::WriteFile { path, content } => {
                let outcome = write_file_in_sandbox(&self.sandbox_root, path, content)?;
                Ok(serde_json::json!({"path": path, "bytes": outcome.bytes, "overwrote": outcome.overwrote}))
            }
            ToolCall::RunTests => {
                let run = run_node_tests(&self.sandbox_root, TEST_TIMEOUT, TEST_OUTPUT_LIMIT)?;
                Ok(serde_json::json!({
                    "passed": run.passed,
                    "exit_code": run.exit_code,
                    "output": run.output,
                    "truncated": run.truncated
                }))
            }
        }
    }
}

/// One streamed model call with the same retry/fallback rule as chat_stream: the next model is tried
/// only when a request fails with a retryable error before any answer arrives.
async fn complete_async(
    key: &str,
    messages: &[Value],
    tools: &[Value],
    on_text: &mut dyn FnMut(&str),
) -> Result<Vec<Value>, String> {
    let client = reqwest::Client::new();
    let mut last_error = String::from("no model was tried");
    for model in GEMINI_MODELS.iter() {
        let body = build_agent_body(model, messages, tools);
        let response = match client.post(GEMINI_URL).bearer_auth(key).json(&body).send().await {
            Ok(r) => r,
            Err(e) => {
                last_error = format!("{model}: {e}");
                continue;
            }
        };
        let status = response.status();
        if !status.is_success() {
            let text = response.text().await.unwrap_or_default();
            last_error = format!("{model}: HTTP {status}: {text}");
            if is_retryable(status.as_u16()) {
                continue;
            }
            return Err(last_error);
        }
        let mut decoder = StreamDecoder::new();
        let mut stream = response.bytes_stream();
        while let Some(chunk) = stream.next().await {
            let bytes = chunk.map_err(|e| e.to_string())?;
            for piece in decoder.push(&bytes) {
                on_text(&piece);
            }
        }
        return Ok(decoder.take_tool_calls());
    }
    Err(last_error)
}

/// Runs the agent loop for the UI: events (text, tool requests, progress, results) go to `on_event`.
#[tauri::command]
pub async fn chat_agent(
    app: tauri::AppHandle,
    approvals: tauri::State<'_, std::sync::Arc<Approvals>>,
    messages: Vec<crate::chat::ChatMessage>,
    on_event: tauri::ipc::Channel<crate::agent::AgentEvent>,
) -> Result<(), String> {
    use tauri::Manager;
    let analyses_dir = app.path().app_data_dir().map_err(|e| e.to_string())?.join("analyses");
    let sandbox_root = app.path().home_dir().map_err(|e| e.to_string())?.join("Projects").join("escanor-sandbox");
    std::fs::create_dir_all(&sandbox_root).map_err(|e| e.to_string())?;
    let approvals = approvals.inner().clone();
    let values = crate::chat::messages_to_values(&messages);
    tauri::async_runtime::spawn_blocking(move || {
        let mut backend = RealBackend::new(&approvals, analyses_dir, sandbox_root);
        crate::agent::run_agent(&mut backend, values, 6, &mut |event| {
            let _ = on_event.send(crate::agent::ui_event(event));
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// The user's Allow/Deny answer for a pending tool call. Returns false if nothing was waiting under `id`.
#[tauri::command]
pub fn approve_tool(approvals: tauri::State<'_, std::sync::Arc<Approvals>>, id: String, allow: bool) -> bool {
    approvals.resolve(&id, allow)
}

#[cfg(test)]
mod real_tests {
    use super::*;
    use crate::agent::{run_agent, AgentEvent};
    use serde_json::json;

    const TARGET: &str = "/Applications/Visual Studio Code.app/Contents/Resources/app/extensions/media-preview";

    // Needs: the Gemini key in the Keychain, network access, Node/npm, and VS Code installed.
    // Run with: cargo test --lib backend::real_tests -- --ignored --nocapture
    #[test]
    #[ignore]
    fn real_model_asks_for_the_tool_and_answers_from_its_result() {
        let approvals = Approvals::new();
        let dir = std::env::temp_dir().join(format!("escanor-agent-{}", std::process::id()));
        let mut backend = RealBackend::new(&approvals, dir.clone(), dir.join("sandbox"));
        let mut events: Vec<AgentEvent> = Vec::new();
        let mut answer = String::new();
        let prompt = format!(
            "Use the analyze_javascript_application tool on {TARGET} and then reply with only the number of relevant files it found."
        );
        let result = run_agent(&mut backend, vec![json!({"role": "user", "content": prompt})], 4, &mut |e| {
            if let AgentEvent::ToolRequest { id, .. } = &e {
                assert!(approvals.resolve(id, true), "the approval must already be registered when the request is announced");
            }
            if let AgentEvent::Text { text } = &e {
                answer.push_str(text);
            }
            events.push(e);
        });
        let _ = std::fs::remove_dir_all(&dir);
        let mut progress_events = 0;
        for e in &events {
            if let AgentEvent::ToolProgress { .. } = e {
                progress_events += 1;
                continue;
            }
            let line = format!("{e:?}");
            println!("EVENT {}", line.chars().take(300).collect::<String>());
        }
        println!("progress events: {progress_events}");
        println!("answer: {answer}");
        result.expect("the agent run must succeed");
        assert!(
            events.iter().any(|e| matches!(e, AgentEvent::ToolDone { .. })),
            "the tool never completed"
        );
        assert!(answer.contains('6'), "the answer should contain 6: {answer}");
    }
}

#[cfg(test)]
mod sandbox_backend_tests {
    use super::*;
    use serde_json::json;

    fn temp_root(name: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!("escanor-backend-{}-{}", std::process::id(), name));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(root.join("sandbox")).unwrap();
        root
    }

    fn write(path: &str, content: &str) -> ToolCall {
        ToolCall::WriteFile { path: path.to_string(), content: content.to_string() }
    }

    #[test]
    fn check_accepts_a_write_inside_the_sandbox() {
        let approvals = Approvals::new();
        let root = temp_root("check-ok");
        let mut backend = RealBackend::new(&approvals, root.join("analyses"), root.join("sandbox"));
        assert_eq!(backend.check(&write("src/a.js", "x")), Ok(()));
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn check_rejects_a_write_that_escapes_the_sandbox() {
        let approvals = Approvals::new();
        let root = temp_root("check-escape");
        let mut backend = RealBackend::new(&approvals, root.join("analyses"), root.join("sandbox"));
        assert!(backend.check(&write("../evil.js", "x")).is_err());
        assert!(backend.check(&write("/etc/evil.js", "x")).is_err());
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn check_accepts_run_tests() {
        let approvals = Approvals::new();
        let root = temp_root("check-tests");
        let mut backend = RealBackend::new(&approvals, root.join("analyses"), root.join("sandbox"));
        assert_eq!(backend.check(&ToolCall::RunTests), Ok(()));
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn run_tool_writes_the_file_and_reports_what_happened() {
        let approvals = Approvals::new();
        let root = temp_root("run-write");
        let mut backend = RealBackend::new(&approvals, root.join("analyses"), root.join("sandbox"));
        let first = backend.run_tool("1", &write("a.js", "abc"), &mut |_p: Progress| {}).unwrap();
        assert_eq!(first["path"], json!("a.js"));
        assert_eq!(first["bytes"], json!(3));
        assert_eq!(first["overwrote"], json!(false));
        let second = backend.run_tool("2", &write("a.js", "abcd"), &mut |_p: Progress| {}).unwrap();
        assert_eq!(second["overwrote"], json!(true));
        assert_eq!(std::fs::read_to_string(root.join("sandbox/a.js")).unwrap(), "abcd");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn run_tool_runs_tests_and_reports_pass_and_fail() {
        let approvals = Approvals::new();
        let root = temp_root("run-tests");
        let mut backend = RealBackend::new(&approvals, root.join("analyses"), root.join("sandbox"));
        let ok = r#"const test = require('node:test'); const assert = require('node:assert'); test('adds', () => { assert.strictEqual(1 + 1, 2); });"#;
        backend.run_tool("1", &write("ok.test.js", ok), &mut |_p: Progress| {}).unwrap();
        let passed = backend.run_tool("2", &ToolCall::RunTests, &mut |_p: Progress| {}).unwrap();
        assert_eq!(passed["passed"], json!(true), "result: {passed}");
        let bad = r#"const test = require('node:test'); const assert = require('node:assert'); test('breaks', () => { assert.strictEqual(2, 3); });"#;
        backend.run_tool("3", &write("bad.test.js", bad), &mut |_p: Progress| {}).unwrap();
        let failed = backend.run_tool("4", &ToolCall::RunTests, &mut |_p: Progress| {}).unwrap();
        assert_eq!(failed["passed"], json!(false), "result: {failed}");
        assert!(failed["output"].as_str().unwrap().contains("2 !== 3"), "result: {failed}");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn run_tool_refuses_a_write_outside_the_sandbox() {
        let approvals = Approvals::new();
        let root = temp_root("run-escape");
        let mut backend = RealBackend::new(&approvals, root.join("analyses"), root.join("sandbox"));
        assert!(backend.run_tool("1", &write("../evil.js", "x"), &mut |_p: Progress| {}).is_err());
        assert!(!root.join("evil.js").exists());
        let _ = std::fs::remove_dir_all(&root);
    }
}
