use crate::chat::{assistant_tool_calls_message_with_text, tool_result_message};
use crate::rea::{parse_tool_path, Progress};
use serde::Serialize;
use serde_json::Value;

pub const TOOL_NAME: &str = "analyze_javascript_application";

fn is_false(value: &bool) -> bool {
    !*value
}

/// What a write_file call would replace, so its card can show it: the text of the file that is there now, or the reason that text is not shown.
/// Exactly one of the two is set. Only the card gets this; it is never sent to the model.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Replaces {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
}

/// Everything the UI needs to see while the agent works (sent to the frontend as JSON with a `type` field).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum AgentEvent {
    Text { text: String },
    ToolRequest {
        id: String,
        name: String,
        path: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        content: Option<String>,
        /// The decisions the card offers besides Allow once and Deny: "chat" for Allow for this chat. Empty when the call can only be allowed once.
        #[serde(skip_serializing_if = "Vec::is_empty")]
        scopes: Vec<String>,
        /// True when a grant the user gave for this chat allowed the call: no card is shown and nothing is asked.
        #[serde(skip_serializing_if = "is_false")]
        auto: bool,
        /// True when this chat already holds text that the user did not write (an attached file or image, an analysis or test output), so the card says so.
        #[serde(skip_serializing_if = "is_false")]
        outside: bool,
        /// True when a folder the user allowed for good ("Always allow") allowed the call: like `auto`, no card is shown. Never true for a call a chat grant covers.
        #[serde(skip_serializing_if = "is_false")]
        always: bool,
        /// For a write_file call: what is at the path now (None for a new file), so the card can show what the write replaces.
        #[serde(skip_serializing_if = "Option::is_none")]
        replaces: Option<Replaces>,
    },
    ToolStart { id: String },
    ToolProgress { id: String, progress: Progress },
    ToolDone { id: String, name: String, summary: Value },
    ToolDenied { id: String },
    ToolFailed { id: String, error: String },
    /// The user pressed Stop: the run ends here and nothing more is started.
    Stopped,
}

/// The outside world the loop talks to: the model, the user, and the REA runner.
pub trait Backend {
    /// Calls the model with the messages so far, streams answer text to `on_text`, returns the tool calls it asked for (empty = final answer).
    fn complete(&mut self, messages: &[Value], on_text: &mut dyn FnMut(&str)) -> Result<Vec<Value>, String>;
    /// Called once a tool call has passed validation and just before it is announced to the user,
    /// so an implementation can register the pending approval before the user can answer.
    fn prepare(&mut self, _id: &str) {}
    /// Checks a parsed tool call before the user is asked (for example that a path stays inside the sandbox).
    /// An Err is reported to the model as a failed call and the user is never asked.
    fn check(&mut self, _call: &ToolCall) -> Result<(), String> {
        Ok(())
    }
    /// Text for the Allow card of a call that carries no content of its own, for example the test files a run will
    /// start. It never replaces content the call carries. None means the card shows only what the call carries.
    fn details(&mut self, _call: &ToolCall) -> Option<String> {
        None
    }
    /// The decisions the card of this call offers besides Allow once and Deny ("chat"), so the card shows only what the call permits.
    fn scopes(&mut self, _call: &ToolCall) -> Vec<String> {
        Vec::new()
    }
    /// For a write_file call: what is at the path now, so the card can show what the write replaces. None means a new file or any other tool.
    fn replaces(&mut self, _call: &ToolCall) -> Option<Replaces> {
        None
    }
    /// True when a grant the user gave for this chat already allows this call, so nobody is asked.
    fn granted(&mut self, _id: &str, _call: &ToolCall) -> bool {
        false
    }
    /// Called when a tool is about to bring text into the chat that the user did not write (an analysis, a test run).
    fn outside_text_entered(&mut self) {}
    /// True when this chat already holds text that the user did not write: an attached file or image in its history, or outside text that entered earlier.
    fn outside_text(&mut self) -> bool {
        false
    }
    /// True when a call that `granted` allowed was allowed by a folder the user chose "Always allow" for, and not by a chat grant.
    fn allowed_always(&mut self, _call: &ToolCall) -> bool {
        false
    }
    /// True once the user has pressed Stop: nothing new is started after that.
    fn stopped(&self) -> bool {
        false
    }
    /// Asks the user whether this tool call may run.
    fn approve(&mut self, id: &str, call: &ToolCall) -> bool;
    /// Runs the tool and returns its condensed result.
    fn run_tool(&mut self, id: &str, call: &ToolCall, on_progress: &mut dyn FnMut(Progress)) -> Result<Value, String>;
}

/// The most model calls one chat run may make.
pub const MAX_AGENT_STEPS: usize = 15;

/// The most bytes of one tool result that are sent back to the model. A page of read_file or read_evidence (16,000 bytes of
/// text) stays below it even when every byte needs a six-byte escape.
pub const MAX_TOOL_RESULT_BYTES: usize = 100_000;

/// The most bytes of tool results that one model call carries, over all steps of a run.
pub const MAX_RUN_TOOL_RESULT_BYTES: usize = 400_000;

/// Runs the model/tool loop. Each step calls the model; if it asks for tools, the assistant message is kept
/// exactly as received (Gemini needs its thought_signature back), each call is validated, approved and run,
/// and the results go back to the model. Stops with an error after `max_steps` model calls that all asked for tools;
/// the tools asked for by the last of those are neither asked about nor run, as no call is left to read the results.
/// Once the backend reports Stop, no further model call or tool is started and the run ends with a `Stopped` event.
pub fn run_agent(
    backend: &mut dyn Backend,
    messages: Vec<Value>,
    max_steps: usize,
    emit: &mut dyn FnMut(AgentEvent),
) -> Result<(), String> {
    let mut messages = messages;
    // True once a tool that brings in text the user did not write (an analysis, a test run) has run in this answer.
    let mut outside_text = false;
    for step in 0..max_steps {
        if backend.stopped() {
            return end_stopped(emit);
        }
        let mut said = String::new();
        let completed = backend.complete(&messages, &mut |t: &str| {
            said.push_str(t);
            emit(AgentEvent::Text { text: t.to_string() })
        });
        if completed.is_err() && backend.stopped() {
            return end_stopped(emit);
        }
        // An answer that came back whole with no tool calls is finished, even if Stop was pressed as it ended.
        let calls = completed?;
        if calls.is_empty() {
            return Ok(());
        }
        // The last allowed step: no card and no tool, the run ends below with Stop or the step limit.
        if step + 1 == max_steps {
            break;
        }
        messages.push(assistant_tool_calls_message_with_text(&calls, &said));
        let this_step = messages.len();
        for call in &calls {
            if backend.stopped() {
                return end_stopped(emit);
            }
            let id = call["id"].as_str().unwrap_or("").to_string();
            let name = call["function"]["name"].as_str().unwrap_or("").to_string();
            let arguments = call["function"]["arguments"].as_str().unwrap_or("").to_string();
            let result = handle_call(backend, &id, &name, &arguments, &mut outside_text, emit);
            messages.push(tool_result_message(&id, &cut_for_model(result)));
        }
        keep_tool_results_in_budget(&mut messages, this_step);
    }
    if backend.stopped() {
        return end_stopped(emit);
    }
    Err(format!(
        "the model kept calling tools after {max_steps} steps, so the run was stopped"
    ))
}

/// A finished tool's result as the model is sent it. A result that is too large loses its largest fields first, each
/// replaced by a note, so that the small ones (the analysis number, REA's counts) still arrive.
fn result_for_model(result: &Value) -> String {
    let whole = result.to_string();
    let Value::Object(fields) = result else { return whole };
    let mut length = whole.len();
    if length <= MAX_TOOL_RESULT_BYTES {
        return whole;
    }
    let mut sizes: Vec<(usize, &String)> = fields.iter().map(|(key, value)| (value.to_string().len(), key)).collect();
    sizes.sort_by(|a, b| b.cmp(a));
    let mut kept = fields.clone();
    for (size, key) in sizes {
        let note = Value::from(format!("left out by Escanor: {size} bytes is too much to send"));
        let note_size = note.to_string().len();
        if size <= note_size {
            break;
        }
        kept.insert(key.clone(), note);
        length = length - size + note_size;
        if length <= MAX_TOOL_RESULT_BYTES {
            return Value::Object(kept).to_string();
        }
    }
    whole
}

/// The last limit on anything a tool call sends back (a result that could not be shortened by fields, or an error): it is
/// cut at a character boundary and says so.
fn cut_for_model(mut text: String) -> String {
    if text.len() <= MAX_TOOL_RESULT_BYTES {
        return text;
    }
    let note = format!("\n[cut by Escanor here: the whole result is {} bytes]", text.len());
    let mut end = MAX_TOOL_RESULT_BYTES - note.len();
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    text.truncate(end);
    text.push_str(&note);
    text
}

/// Keeps the tool results of a run within `MAX_RUN_TOOL_RESULT_BYTES` by replacing results with a short note. Every call
/// keeps its answer, so the history stays valid. Results of earlier steps go first, oldest first: the model has read them
/// already. Only if the step that just ran (its first result is at `this_step`) is too big on its own are its results left
/// out, last first; its first one always stays.
fn keep_tool_results_in_budget(messages: &mut [Value], this_step: usize) {
    let size = |m: &Value| if m["role"] == "tool" { m["content"].as_str().map_or(0, str::len) } else { 0 };
    let mut total: usize = messages.iter().map(size).sum();
    let order = (0..this_step).chain((this_step + 1..messages.len()).rev());
    for i in order {
        if total <= MAX_RUN_TOOL_RESULT_BYTES {
            return;
        }
        let old = size(&messages[i]);
        let note = if i < this_step {
            format!("left out by Escanor to save room: an earlier result of {old} bytes. Call the tool again if you still need it.")
        } else {
            format!("left out by Escanor: the results asked for together are too big ({old} bytes here). Ask for fewer at a time.")
        };
        // A result that is no longer than the note (a denial, a saved file) stays as it is.
        if old > note.len() {
            total = total - old + note.len();
            messages[i]["content"] = Value::from(note);
        }
    }
}

/// Ends a run the user stopped. That is not a failure: the UI is told with the `Stopped` event.
fn end_stopped(emit: &mut dyn FnMut(AgentEvent)) -> Result<(), String> {
    emit(AgentEvent::Stopped);
    Ok(())
}

/// What the model is told when it asks to remember or forget something after another tool ran in the same answer.
/// An analysis, a test run or a file read brings in text the user did not write, and saved facts are read back in every later chat,
/// so the memory tools wait for the user's next message.
pub const MEMORY_AFTER_TOOL_ERROR: &str = "remember and forget are not available after another tool has run in the same answer, because that tool brought in text the user did not write; ask the user to say it in a new message";

/// Handles one tool call and returns the text of the tool message to send back to the model.
fn handle_call(
    backend: &mut dyn Backend,
    id: &str,
    name: &str,
    arguments: &str,
    outside_text: &mut bool,
    emit: &mut dyn FnMut(AgentEvent),
) -> String {
    let parsed = parse_tool_call(name, arguments).and_then(|call| backend.check(&call).map(|_| call));
    let call = match parsed {
        Ok(c) => c,
        Err(error) => {
            emit(AgentEvent::ToolFailed { id: id.to_string(), error: error.clone() });
            return format!("error: {error}");
        }
    };
    if *outside_text && matches!(call, ToolCall::Remember { .. } | ToolCall::Forget { .. }) {
        emit(AgentEvent::ToolFailed { id: id.to_string(), error: MEMORY_AFTER_TOOL_ERROR.to_string() });
        return format!("error: {MEMORY_AFTER_TOOL_ERROR}");
    }
    let (path, content) = match &call {
        ToolCall::Analyze { path } => (path.clone(), None),
        ToolCall::WriteFile { path, content } => (path.clone(), Some(content.clone())),
        ToolCall::RunTests => (String::new(), None),
        ToolCall::Remember { text } => (String::new(), Some(text.trim().to_string())),
        ToolCall::Forget { text } => (String::new(), Some(text.trim().to_string())),
        ToolCall::ReadFile { path, .. } => (path.clone(), None),
        ToolCall::ReadEvidence { analysis, .. } => (format!("analysis {analysis}"), None),
    };
    let content = content.or_else(|| backend.details(&call));
    // A grant the user gave for this chat allows the call on its own: it is announced (so the log and the page see it) but nobody is asked.
    let scopes = backend.scopes(&call);
    let auto = backend.granted(id, &call);
    if !auto {
        backend.prepare(id);
    }
    // The card says so when the chat already holds text the user did not write: from an attachment, an earlier analysis or test run, or one earlier in this answer.
    let outside = *outside_text || backend.outside_text();
    let always = auto && backend.allowed_always(&call);
    // Only a card that is shown has anything to compare, so a call that a grant allowed does not look at any file.
    let replaces = if auto { None } else { backend.replaces(&call) };
    emit(AgentEvent::ToolRequest { id: id.to_string(), name: name.to_string(), path, content, scopes: if auto { vec![] } else { scopes }, auto, outside, always, replaces });
    // An Allow that arrives together with Stop does not count: nothing is started after Stop.
    if !(auto || backend.approve(id, &call)) || backend.stopped() {
        emit(AgentEvent::ToolDenied { id: id.to_string() });
        return "The user denied permission to run this tool.".to_string();
    }
    if matches!(call, ToolCall::Analyze { .. } | ToolCall::RunTests | ToolCall::ReadFile { .. } | ToolCall::ReadEvidence { .. }) {
        *outside_text = true;
        backend.outside_text_entered();
    }
    emit(AgentEvent::ToolStart { id: id.to_string() });
    let result = {
        let mut on_progress = |p: Progress| emit(AgentEvent::ToolProgress { id: id.to_string(), progress: p });
        backend.run_tool(id, &call, &mut on_progress)
    };
    match result {
        Ok(summary) => {
            emit(AgentEvent::ToolDone { id: id.to_string(), name: name.to_string(), summary: summary.clone() });
            result_for_model(&summary)
        }
        Err(error) => {
            emit(AgentEvent::ToolFailed { id: id.to_string(), error: error.clone() });
            format!("error: {error}")
        }
    }
}

/// What the UI is shown for an event: a finished tool run is shown as the evidence card built from REA's summary.
/// The model still gets the condensed summary itself (see `handle_call`).
pub fn ui_event(event: AgentEvent) -> AgentEvent {
    match event {
        AgentEvent::ToolDone { id, name, summary } if name == TOOL_NAME => {
            AgentEvent::ToolDone { id, summary: crate::rea::evidence_card(&summary), name }
        }
        other => other,
    }
}

/// A finished analysis, ready to be saved for the Skills map.
#[derive(Debug, Clone, PartialEq)]
pub struct NewAnalysis {
    pub name: String,
    pub folder: String,
    pub card: Value,
}

/// Watches the events that go to the UI and reports a finished analysis exactly once.
/// The folder only appears in the ToolRequest, so it is remembered per call id until the call finishes.
pub struct AnalysisRecorder {
    pending: std::collections::HashMap<String, String>,
}

impl AnalysisRecorder {
    pub fn new() -> Self {
        AnalysisRecorder { pending: std::collections::HashMap::new() }
    }

    pub fn observe(&mut self, event: &AgentEvent) -> Option<NewAnalysis> {
        match event {
            AgentEvent::ToolRequest { id, name, path, .. } if name == TOOL_NAME => {
                self.pending.insert(id.clone(), path.clone());
                None
            }
            AgentEvent::ToolDenied { id } | AgentEvent::ToolFailed { id, .. } => {
                self.pending.remove(id);
                None
            }
            AgentEvent::ToolDone { id, name, summary } if name == TOOL_NAME => {
                let folder = self.pending.remove(id)?;
                let from_card = summary["subject"]["name"].as_str().map(str::trim).unwrap_or("");
                let name = if !from_card.is_empty() {
                    from_card.to_string()
                } else {
                    folder.split('/').filter(|part| !part.is_empty()).last().unwrap_or("analysis").to_string()
                };
                Some(NewAnalysis { name, folder, card: summary.clone() })
            }
            _ => None,
        }
    }
}

/// One tool call that reached the user's approval prompt, with what the user decided and how it ended.
/// `outcome` is "denied" (the user said no), "ran" (allowed and finished) or "failed" (allowed, then it errored).
#[derive(Debug, Clone, PartialEq)]
pub struct NewAction {
    pub tool: String,
    pub detail: String,
    pub outcome: String,
    pub error: Option<String>,
    /// "asked" when the user answered an Allow card, "grant" when an Allow for this chat covered the call and no card was shown,
    /// "always" when a folder the user chose Always allow for covered it.
    pub decision: String,
}

/// What the action log shows for a request: the path and size for a write (never the file content), the exact text
/// for remember and forget, the folder for an analysis, nothing for a test run.
pub fn action_detail(name: &str, path: &str, content: &Option<String>) -> String {
    match (name, content) {
        (WRITE_FILE, Some(c)) => format!("{path} ({} bytes)", c.len()),
        (REMEMBER, Some(c)) | (FORGET, Some(c)) => c.clone(),
        _ => path.to_string(),
    }
}

/// Watches the events that go to the UI and reports each decided tool call exactly once.
/// Only calls that were announced to the user (a ToolRequest) are reported: a call rejected before the
/// user was asked never ran and needed no approval. The tool and detail are remembered per call id.
pub struct ActionRecorder {
    /// tool, detail and how the call was decided, by call id
    pending: std::collections::HashMap<String, (String, String, &'static str)>,
}

impl ActionRecorder {
    pub fn new() -> Self {
        ActionRecorder { pending: std::collections::HashMap::new() }
    }

    pub fn observe(&mut self, event: &AgentEvent) -> Option<NewAction> {
        match event {
            AgentEvent::ToolRequest { id, name, path, content, auto, always, .. } => {
                let decision = if *always {
                    "always"
                } else if *auto {
                    "grant"
                } else {
                    "asked"
                };
                self.pending.insert(id.clone(), (name.clone(), action_detail(name, path, content), decision));
                None
            }
            AgentEvent::ToolDenied { id } => self.finish(id, "denied", None),
            AgentEvent::ToolDone { id, .. } => self.finish(id, "ran", None),
            AgentEvent::ToolFailed { id, error } => self.finish(id, "failed", Some(error.clone())),
            _ => None,
        }
    }

    fn finish(&mut self, id: &str, outcome: &str, error: Option<String>) -> Option<NewAction> {
        let (tool, detail, decision) = self.pending.remove(id)?;
        Some(NewAction { tool, detail, outcome: outcome.to_string(), error, decision: decision.to_string() })
    }
}

pub const WRITE_FILE: &str = "write_file";
pub const RUN_TESTS: &str = "run_tests";
pub const REMEMBER: &str = "remember";
pub const FORGET: &str = "forget";
pub const READ_FILE: &str = "read_file";
pub const READ_EVIDENCE: &str = "read_evidence";

/// Tool definition the model sees for saving something the user asked it to remember.
pub fn remember_tool_definition() -> serde_json::Value {
    serde_json::json!({
        "type": "function",
        "function": {
            "name": "remember",
            "description": "Save one short fact about the user so it is available in future chats. Call it only when the user asks you to remember something. The user sees the exact text and must approve every save.",
            "parameters": {
                "type": "object",
                "properties": {
                    "text": {
                        "type": "string",
                        "description": "The fact to remember, one short sentence of at most 300 characters"
                    }
                },
                "required": ["text"]
            }
        }
    })
}

/// Tool definition the model sees for removing a saved fact the user asked it to forget.
pub fn forget_tool_definition() -> serde_json::Value {
    serde_json::json!({
        "type": "function",
        "function": {
            "name": "forget",
            "description": "Remove one saved fact about the user so it is no longer used in future chats. Call it only when the user asks you to forget something. Give the text of the fact as it is listed in what you were told to remember. The user sees the exact text and must approve every removal.",
            "parameters": {
                "type": "object",
                "properties": {
                    "text": {
                        "type": "string",
                        "description": "The text of the saved fact to remove"
                    }
                },
                "required": ["text"]
            }
        }
    })
}

/// A tool call the model asked for, after its name and arguments have been checked for shape.
/// (Sandbox path checks happen later, before the user is asked.)
#[derive(Debug, Clone, PartialEq)]
pub enum ToolCall {
    Analyze { path: String },
    WriteFile { path: String, content: String },
    RunTests,
    Remember { text: String },
    Forget { text: String },
    ReadFile { path: String, offset: u64 },
    ReadEvidence { analysis: u64, offset: u64, find: Option<String> },
}

/// The tool name the model uses for `call`.
pub fn tool_name_of(call: &ToolCall) -> &'static str {
    match call {
        ToolCall::Analyze { .. } => TOOL_NAME,
        ToolCall::WriteFile { .. } => WRITE_FILE,
        ToolCall::RunTests => RUN_TESTS,
        ToolCall::Remember { .. } => REMEMBER,
        ToolCall::Forget { .. } => FORGET,
        ToolCall::ReadFile { .. } => READ_FILE,
        ToolCall::ReadEvidence { .. } => READ_EVIDENCE,
    }
}

/// The most characters `read_evidence` may look for.
const MAX_FIND_CHARS: usize = 200;

/// The optional `offset` argument of the read tools: 0 when it is left out.
fn optional_offset(arguments: &Value) -> Result<u64, String> {
    match arguments.get("offset") {
        None | Some(Value::Null) => Ok(0),
        Some(n) => n.as_u64().ok_or_else(|| "\"offset\" must be a whole number of 0 or more".to_string()),
    }
}

/// Turns the tool name and the raw JSON arguments from the model into a typed call, or a readable error.
pub fn parse_tool_call(name: &str, arguments: &str) -> Result<ToolCall, String> {
    match name {
        TOOL_NAME => parse_tool_path(arguments).map(|path| ToolCall::Analyze { path }),
        WRITE_FILE => {
            let v: Value = serde_json::from_str(arguments)
                .map_err(|e| format!("tool arguments are not valid JSON: {e}"))?;
            let path = v
                .get("path")
                .and_then(Value::as_str)
                .ok_or_else(|| "tool arguments need a string \"path\"".to_string())?;
            let content = v
                .get("content")
                .and_then(Value::as_str)
                .ok_or_else(|| "tool arguments need a string \"content\"".to_string())?;
            Ok(ToolCall::WriteFile { path: path.to_string(), content: content.to_string() })
        }
        RUN_TESTS => Ok(ToolCall::RunTests),
        REMEMBER => {
            let v: Value = serde_json::from_str(arguments)
                .map_err(|e| format!("tool arguments are not valid JSON: {e}"))?;
            let text = v
                .get("text")
                .and_then(Value::as_str)
                .ok_or_else(|| "tool arguments need a string \"text\"".to_string())?;
            Ok(ToolCall::Remember { text: text.to_string() })
        }
        FORGET => {
            let v: Value = serde_json::from_str(arguments)
                .map_err(|e| format!("tool arguments are not valid JSON: {e}"))?;
            let text = v
                .get("text")
                .and_then(Value::as_str)
                .ok_or_else(|| "tool arguments need a string \"text\"".to_string())?;
            Ok(ToolCall::Forget { text: text.to_string() })
        }
        READ_FILE => {
            let v: Value = serde_json::from_str(arguments)
                .map_err(|e| format!("tool arguments are not valid JSON: {e}"))?;
            let path = v
                .get("path")
                .and_then(Value::as_str)
                .ok_or_else(|| "tool arguments need a string \"path\"".to_string())?;
            let offset = optional_offset(&v)?;
            Ok(ToolCall::ReadFile { path: path.to_string(), offset })
        }
        READ_EVIDENCE => {
            let v: Value = serde_json::from_str(arguments)
                .map_err(|e| format!("tool arguments are not valid JSON: {e}"))?;
            let analysis = v
                .get("analysis_id")
                .and_then(Value::as_u64)
                .ok_or_else(|| "tool arguments need \"analysis_id\", the number of a saved analysis".to_string())?;
            let offset = optional_offset(&v)?;
            let find = match v.get("find") {
                None | Some(Value::Null) => None,
                Some(text) => {
                    let text = text.as_str().ok_or_else(|| "\"find\" must be text".to_string())?;
                    // The word is shown on the Allow card, so nothing in it may hide or reorder what the card says.
                    if text.chars().count() > MAX_FIND_CHARS || text.chars().any(|c| c.is_control() || crate::sandbox::is_invisible_or_direction(c)) {
                        return Err(format!("\"find\" must be at most {MAX_FIND_CHARS} visible characters on one line"));
                    }
                    (!text.is_empty()).then(|| text.to_string())
                }
            };
            Ok(ToolCall::ReadEvidence { analysis, offset, find })
        }
        other => Err(format!("unknown tool {other}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    struct Fake {
        script: Vec<(Vec<String>, Vec<Value>)>,
        seen: Vec<Vec<Value>>,
        approve_answer: bool,
        approvals: Vec<String>,
        run_result: Result<Value, String>,
        ran: Vec<String>,
        progress: Vec<Progress>,
        prepared: Vec<String>,
        check_error: Option<String>,
        details: Option<String>,
        scopes: Vec<String>,
        granted: bool,
        outside_calls: usize,
        outside_now: bool,
        always_now: bool,
        replaces: Option<Replaces>,
        replaces_asked: usize,
    }

    impl Fake {
        fn new(script: Vec<(Vec<&str>, Vec<Value>)>) -> Fake {
            Fake {
                script: script
                    .into_iter()
                    .map(|(t, c)| (t.into_iter().map(String::from).collect(), c))
                    .collect(),
                seen: vec![],
                approve_answer: true,
                approvals: vec![],
                run_result: Ok(json!({"statistics": {"relevant_files": 6}})),
                ran: vec![],
                progress: vec![],
                prepared: vec![],
                check_error: None,
                details: None,
                scopes: vec![],
                granted: false,
                outside_calls: 0,
                outside_now: false,
                always_now: false,
                replaces: None,
                replaces_asked: 0,
            }
        }
    }

    impl Backend for Fake {
        fn complete(&mut self, messages: &[Value], on_text: &mut dyn FnMut(&str)) -> Result<Vec<Value>, String> {
            self.seen.push(messages.to_vec());
            if self.script.is_empty() {
                return Err("script exhausted".to_string());
            }
            let (texts, calls) = self.script.remove(0);
            for t in &texts {
                on_text(t);
            }
            Ok(calls)
        }
        fn prepare(&mut self, id: &str) {
            self.prepared.push(id.to_string());
        }
        fn check(&mut self, _call: &ToolCall) -> Result<(), String> {
            match &self.check_error {
                Some(e) => Err(e.clone()),
                None => Ok(()),
            }
        }
        fn details(&mut self, _call: &ToolCall) -> Option<String> {
            self.details.clone()
        }
        fn scopes(&mut self, _call: &ToolCall) -> Vec<String> {
            self.scopes.clone()
        }
        fn replaces(&mut self, _call: &ToolCall) -> Option<Replaces> {
            self.replaces_asked += 1;
            self.replaces.clone()
        }
        fn granted(&mut self, _id: &str, _call: &ToolCall) -> bool {
            self.granted
        }
        fn outside_text_entered(&mut self) {
            self.outside_calls += 1;
        }
        fn outside_text(&mut self) -> bool {
            self.outside_now
        }
        fn allowed_always(&mut self, _call: &ToolCall) -> bool {
            self.always_now
        }
        fn approve(&mut self, id: &str, _call: &ToolCall) -> bool {
            self.approvals.push(id.to_string());
            self.approve_answer
        }
        fn run_tool(&mut self, _id: &str, call: &ToolCall, on_progress: &mut dyn FnMut(Progress)) -> Result<Value, String> {
            let label = match call {
                ToolCall::Analyze { path } => path.clone(),
                ToolCall::WriteFile { path, .. } => path.clone(),
                ToolCall::RunTests => "run_tests".to_string(),
                ToolCall::Remember { text } => text.clone(),
                ToolCall::Forget { text } => text.clone(),
                ToolCall::ReadFile { path, .. } => path.clone(),
                ToolCall::ReadEvidence { analysis, .. } => analysis.to_string(),
            };
            self.ran.push(label);
            for p in self.progress.clone() {
                on_progress(p);
            }
            self.run_result.clone()
        }
    }

    fn call(id: &str, name: &str, args: &str) -> Value {
        json!({
            "id": id,
            "type": "function",
            "function": {"name": name, "arguments": args},
            "extra_content": {"google": {"thought_signature": "SIG"}}
        })
    }

    // ---- P91: one chat run may call the model fifteen times (six was too few for write, test, fix and test again) ----

    fn asking_for_tests(times: usize) -> Vec<(Vec<&'static str>, Vec<Value>)> {
        (0..times).map(|i| (vec![], vec![call(&format!("c{i}"), "run_tests", "{}")])).collect()
    }

    #[test]
    fn a_run_may_make_fifteen_model_calls() {
        assert_eq!(MAX_AGENT_STEPS, 15);
    }

    #[test]
    fn fourteen_tool_steps_and_then_an_answer_finish_the_run() {
        let mut script = asking_for_tests(14);
        script.push((vec!["done"], vec![]));
        let mut fake = Fake::new(script);
        let (result, _) = run(&mut fake, MAX_AGENT_STEPS);
        assert_eq!(result, Ok(()));
        assert_eq!((fake.seen.len(), fake.ran.len()), (15, 14));
    }

    #[test]
    fn a_model_that_never_stops_asking_is_cut_off_after_fifteen_calls() {
        let mut fake = Fake::new(asking_for_tests(20));
        let (result, _) = run(&mut fake, MAX_AGENT_STEPS);
        let error = result.unwrap_err();
        assert!(error.contains("after 15 steps"), "{error}");
        assert_eq!(fake.seen.len(), 15);
    }

    fn write_call(id: &str) -> Value {
        call(id, "write_file", r#"{"path":"a.js","content":"x"}"#)
    }

    #[test]
    fn a_call_that_can_be_allowed_for_the_chat_says_so_in_its_request() {
        let mut f = Fake::new(vec![(vec![], vec![write_call("c1")]), (vec!["ok"], vec![])]);
        f.scopes = vec!["chat".to_string()];
        let (r, events) = run(&mut f, 5);
        assert_eq!(r, Ok(()));
        assert_eq!(
            events[0],
            AgentEvent::ToolRequest {
                id: "c1".into(),
                name: "write_file".into(),
                path: "a.js".into(),
                content: Some("x".into()),
                scopes: vec!["chat".to_string()],
                auto: false,
                outside: false,
                always: false,
                replaces: None,
            }
        );
        assert_eq!(f.approvals, vec!["c1".to_string()], "the user is still asked");
    }

    #[test]
    fn a_granted_call_is_announced_as_auto_and_runs_without_asking() {
        let mut f = Fake::new(vec![(vec![], vec![write_call("c1")]), (vec!["ok"], vec![])]);
        f.scopes = vec!["chat".to_string()];
        f.granted = true;
        let (r, events) = run(&mut f, 5);
        assert_eq!(r, Ok(()));
        assert_eq!(
            events[0],
            AgentEvent::ToolRequest {
                id: "c1".into(),
                name: "write_file".into(),
                path: "a.js".into(),
                content: Some("x".into()),
                scopes: vec![],
                auto: true,
                outside: false,
                always: false,
                replaces: None,
            }
        );
        assert_eq!(events[1], AgentEvent::ToolStart { id: "c1".into() });
        assert!(f.approvals.is_empty(), "nobody is asked");
        assert!(f.prepared.is_empty(), "no pending approval is registered");
        assert_eq!(f.ran, vec!["a.js".to_string()]);
    }

    #[test]
    fn a_grant_never_lets_memory_change_after_outside_text() {
        let analyse = call("c1", TOOL_NAME, r#"{"path":"/x"}"#);
        let remember = call("c2", "remember", r#"{"text":"likes tea"}"#);
        let mut f = Fake::new(vec![(vec![], vec![analyse, remember]), (vec!["ok"], vec![])]);
        f.granted = true;
        let (r, events) = run(&mut f, 5);
        assert_eq!(r, Ok(()));
        assert!(events.contains(&AgentEvent::ToolFailed { id: "c2".into(), error: MEMORY_AFTER_TOOL_ERROR.to_string() }), "{events:?}");
        assert_eq!(f.ran, vec!["/x".to_string()]);
    }

    #[test]
    fn reading_a_file_brings_in_outside_text_so_memory_then_waits_for_the_user() {
        let mut fake = Fake::new(vec![
            (vec![], vec![call("1", "read_file", r#"{"path":"notes.txt"}"#), call("2", "remember", r#"{"text":"x"}"#)]),
            (vec!["done"], vec![]),
        ]);
        let (result, events) = run(&mut fake, 3);
        assert!(result.is_ok());
        assert_eq!(fake.outside_calls, 1);
        assert_eq!(fake.ran, vec!["notes.txt".to_string()]);
        assert!(events.iter().any(|e| matches!(e, AgentEvent::ToolFailed { id, error } if id == "2" && error == MEMORY_AFTER_TOOL_ERROR)), "{events:?}");
    }

    #[test]
    fn reading_evidence_brings_in_outside_text_and_the_card_and_log_name_the_analysis() {
        let mut fake = Fake::new(vec![
            (vec![], vec![call("1", "read_evidence", r#"{"analysis_id":5}"#), call("2", "forget", r#"{"text":"x"}"#)]),
            (vec!["done"], vec![]),
        ]);
        let (result, events) = run(&mut fake, 3);
        assert!(result.is_ok());
        assert_eq!(fake.outside_calls, 1);
        assert_eq!(fake.ran, vec!["5".to_string()]);
        assert!(events.iter().any(|e| matches!(e, AgentEvent::ToolFailed { id, error } if id == "2" && error == MEMORY_AFTER_TOOL_ERROR)), "{events:?}");
        assert!(matches!(first_request(&events, "1"), AgentEvent::ToolRequest { name, path, .. } if name == "read_evidence" && path == "analysis 5"));
        let mut recorder = ActionRecorder::new();
        let actions: Vec<NewAction> = events.iter().filter_map(|e| recorder.observe(e)).collect();
        assert_eq!((actions[0].tool.as_str(), actions[0].detail.as_str()), ("read_evidence", "analysis 5"));
    }

    #[test]
    fn the_card_of_a_read_names_the_file_and_the_log_keeps_the_name() {
        let mut fake = Fake::new(vec![(vec![], vec![call("1", "read_file", r#"{"path":"notes.txt"}"#)]), (vec!["done"], vec![])]);
        fake.details = Some("40 bytes".into());
        let (_, events) = run(&mut fake, 3);
        assert!(matches!(first_request(&events, "1"), AgentEvent::ToolRequest { name, path, content, .. } if name == "read_file" && path == "notes.txt" && content.as_deref() == Some("40 bytes")));
        let mut recorder = ActionRecorder::new();
        let actions: Vec<NewAction> = events.iter().filter_map(|e| recorder.observe(e)).collect();
        assert_eq!(actions.len(), 1);
        assert_eq!((actions[0].tool.as_str(), actions[0].detail.as_str(), actions[0].outcome.as_str()), ("read_file", "notes.txt", "ran"));
    }

    #[test]
    fn an_analysis_or_a_test_run_tells_the_backend_that_outside_text_arrived() {
        let mut f = Fake::new(vec![(vec![], vec![write_call("c1")]), (vec!["ok"], vec![])]);
        let _ = run(&mut f, 5);
        assert_eq!(f.outside_calls, 0, "a write brings in no text");
        let mut f = Fake::new(vec![(vec![], vec![call("c1", TOOL_NAME, r#"{"path":"/x"}"#), call("c2", "run_tests", "{}")]), (vec!["ok"], vec![])]);
        let _ = run(&mut f, 5);
        assert_eq!(f.outside_calls, 2);
        let mut f = Fake::new(vec![(vec![], vec![call("c1", TOOL_NAME, r#"{"path":"/x"}"#)]), (vec!["ok"], vec![])]);
        f.approve_answer = false;
        let _ = run(&mut f, 5);
        assert_eq!(f.outside_calls, 0, "a denied analysis brings in nothing");
    }

    #[test]
    fn the_scopes_and_the_auto_flag_are_in_the_json_only_when_they_matter() {
        assert_eq!(
            serde_json::to_value(AgentEvent::ToolRequest {
                id: "c1".into(),
                name: "write_file".into(),
                path: "a.js".into(),
                content: Some("x".into()),
                scopes: vec!["chat".to_string()],
                auto: false,
                outside: false,
                always: false,
                replaces: None,
            })
            .unwrap(),
            json!({"type": "toolRequest", "id": "c1", "name": "write_file", "path": "a.js", "content": "x", "scopes": ["chat"]})
        );
        assert_eq!(
            serde_json::to_value(AgentEvent::ToolRequest { id: "c1".into(), name: "run_tests".into(), path: "".into(), content: None, scopes: vec![], auto: true, outside: false, always: false, replaces: None }).unwrap(),
            json!({"type": "toolRequest", "id": "c1", "name": "run_tests", "path": "", "auto": true})
        );
    }

    fn first_request(events: &[AgentEvent], id: &str) -> AgentEvent {
        events.iter().find(|e| matches!(e, AgentEvent::ToolRequest { id: i, .. } if i == id)).cloned().unwrap_or_else(|| panic!("no toolRequest for {id} in {events:?}"))
    }

    #[test]
    fn a_card_in_a_chat_that_holds_outside_text_is_marked_outside() {
        let mut f = Fake::new(vec![(vec![], vec![write_call("c1")]), (vec!["ok"], vec![])]);
        f.outside_now = true;
        let (r, events) = run(&mut f, 5);
        assert_eq!(r, Ok(()));
        assert!(matches!(first_request(&events, "c1"), AgentEvent::ToolRequest { outside: true, auto: false, .. }), "{events:?}");
    }

    #[test]
    fn a_card_in_a_chat_without_outside_text_is_not_marked() {
        let mut f = Fake::new(vec![(vec![], vec![write_call("c1")]), (vec!["ok"], vec![])]);
        let (_, events) = run(&mut f, 5);
        assert!(matches!(first_request(&events, "c1"), AgentEvent::ToolRequest { outside: false, .. }), "{events:?}");
    }

    #[test]
    fn a_call_after_an_analysis_in_the_same_answer_is_marked_outside() {
        let mut f = Fake::new(vec![(vec![], vec![call("c1", TOOL_NAME, r#"{"path":"/x"}"#), write_call("c2")]), (vec!["ok"], vec![])]);
        let (_, events) = run(&mut f, 5);
        assert!(matches!(first_request(&events, "c1"), AgentEvent::ToolRequest { outside: false, .. }), "the analysis itself came before any outside text: {events:?}");
        assert!(matches!(first_request(&events, "c2"), AgentEvent::ToolRequest { outside: true, .. }), "{events:?}");
    }

    #[test]
    fn a_denied_analysis_does_not_mark_the_next_call() {
        let mut f = Fake::new(vec![(vec![], vec![call("c1", TOOL_NAME, r#"{"path":"/x"}"#), write_call("c2")]), (vec!["ok"], vec![])]);
        f.approve_answer = false;
        let (_, events) = run(&mut f, 5);
        assert!(matches!(first_request(&events, "c2"), AgentEvent::ToolRequest { outside: false, .. }), "{events:?}");
    }

    #[test]
    fn a_call_that_a_grant_allowed_in_a_chat_with_outside_text_still_says_so() {
        let mut f = Fake::new(vec![(vec![], vec![write_call("c1")]), (vec!["ok"], vec![])]);
        f.granted = true;
        f.outside_now = true;
        let (_, events) = run(&mut f, 5);
        assert!(matches!(first_request(&events, "c1"), AgentEvent::ToolRequest { outside: true, auto: true, .. }), "{events:?}");
    }

    fn shown(text: &str) -> Replaces {
        Replaces { text: Some(text.to_string()), note: None }
    }

    #[test]
    fn a_write_card_carries_what_the_write_replaces() {
        let mut f = Fake::new(vec![(vec![], vec![write_call("c1")]), (vec!["ok"], vec![])]);
        f.replaces = Some(shown("old text\n"));
        let (r, events) = run(&mut f, 5);
        assert_eq!(r, Ok(()));
        assert!(matches!(first_request(&events, "c1"), AgentEvent::ToolRequest { replaces: Some(Replaces { text: Some(t), note: None }), .. } if t == "old text\n"), "{events:?}");
    }

    #[test]
    fn a_reason_instead_of_a_text_reaches_the_card_too() {
        let mut f = Fake::new(vec![(vec![], vec![write_call("c1")]), (vec!["ok"], vec![])]);
        f.replaces = Some(Replaces { text: None, note: Some("it is large".into()) });
        let (_, events) = run(&mut f, 5);
        assert!(matches!(first_request(&events, "c1"), AgentEvent::ToolRequest { replaces: Some(Replaces { text: None, note: Some(n) }), .. } if n == "it is large"), "{events:?}");
    }

    #[test]
    fn a_new_file_has_no_replaces() {
        let mut f = Fake::new(vec![(vec![], vec![write_call("c1")]), (vec!["ok"], vec![])]);
        let (_, events) = run(&mut f, 5);
        assert!(matches!(first_request(&events, "c1"), AgentEvent::ToolRequest { replaces: None, .. }), "{events:?}");
        assert_eq!(f.replaces_asked, 1, "the backend is asked once per card");
    }

    #[test]
    fn a_call_that_a_grant_allowed_does_not_look_at_any_file() {
        let mut f = Fake::new(vec![(vec![], vec![write_call("c1")]), (vec!["ok"], vec![])]);
        f.granted = true;
        f.replaces = Some(shown("old"));
        let (_, events) = run(&mut f, 5);
        assert!(matches!(first_request(&events, "c1"), AgentEvent::ToolRequest { auto: true, replaces: None, .. }), "no card is shown, so there is nothing to compare: {events:?}");
        assert_eq!(f.replaces_asked, 0);
    }

    #[test]
    fn a_call_that_failed_its_check_never_looks_at_a_file() {
        let mut f = Fake::new(vec![(vec![], vec![write_call("c1")]), (vec!["ok"], vec![])]);
        f.check_error = Some("refused".into());
        f.replaces = Some(shown("old"));
        let (_, events) = run(&mut f, 5);
        assert!(!events.iter().any(|e| matches!(e, AgentEvent::ToolRequest { .. })), "{events:?}");
        assert_eq!(f.replaces_asked, 0);
    }

    #[test]
    fn what_a_write_replaces_goes_to_the_card_and_never_to_the_model() {
        let mut f = Fake::new(vec![(vec![], vec![write_call("c1")]), (vec!["ok"], vec![])]);
        f.replaces = Some(shown("OLD-SECRET-TEXT"));
        let (r, events) = run(&mut f, 5);
        assert_eq!(r, Ok(()));
        assert!(format!("{events:?}").contains("OLD-SECRET-TEXT"), "the card gets it");
        let sent = serde_json::to_string(&f.seen).unwrap();
        assert!(!sent.contains("OLD-SECRET-TEXT"), "the model is never sent it: {sent}");
    }

    #[test]
    fn replaces_is_in_the_json_only_when_there_is_something() {
        let base = |replaces: Option<Replaces>| serde_json::to_value(AgentEvent::ToolRequest { id: "c1".into(), name: "write_file".into(), path: "a.js".into(), content: Some("x".into()), scopes: vec![], auto: false, outside: false, always: false, replaces }).unwrap();
        assert!(base(None).get("replaces").is_none());
        assert_eq!(base(Some(shown("old")))["replaces"], json!({"text": "old"}));
        assert_eq!(base(Some(Replaces { text: None, note: Some("why".into()) }))["replaces"], json!({"note": "why"}));
        assert_eq!(base(Some(shown("")))["replaces"], json!({"text": ""}), "an empty file is still a file that is replaced");
    }

    #[test]
    fn the_outside_flag_is_in_the_json_only_when_true() {
        let with = serde_json::to_value(AgentEvent::ToolRequest { id: "c1".into(), name: "write_file".into(), path: "a.js".into(), content: None, scopes: vec![], auto: false, outside: true, always: false, replaces: None }).unwrap();
        assert_eq!(with["outside"], json!(true));
        let without = serde_json::to_value(AgentEvent::ToolRequest { id: "c1".into(), name: "write_file".into(), path: "a.js".into(), content: None, scopes: vec![], auto: false, outside: false, always: false, replaces: None }).unwrap();
        assert!(without.get("outside").is_none(), "{without}");
    }

    #[test]
    fn a_call_that_a_saved_always_allow_covers_is_announced_as_always_and_runs_without_asking() {
        let mut f = Fake::new(vec![(vec![], vec![call("c1", TOOL_NAME, r#"{"path":"/x"}"#)]), (vec!["ok"], vec![])]);
        f.granted = true;
        f.always_now = true;
        let (r, events) = run(&mut f, 5);
        assert_eq!(r, Ok(()));
        assert!(matches!(first_request(&events, "c1"), AgentEvent::ToolRequest { auto: true, always: true, .. }), "{events:?}");
        assert!(f.approvals.is_empty(), "nobody is asked");
        assert_eq!(f.ran, vec!["/x".to_string()]);
    }

    #[test]
    fn a_call_that_a_chat_grant_covers_is_not_marked_always() {
        let mut f = Fake::new(vec![(vec![], vec![call("c1", TOOL_NAME, r#"{"path":"/x"}"#)]), (vec!["ok"], vec![])]);
        f.granted = true;
        let (_, events) = run(&mut f, 5);
        assert!(matches!(first_request(&events, "c1"), AgentEvent::ToolRequest { auto: true, always: false, .. }), "{events:?}");
    }

    #[test]
    fn a_call_that_needs_a_card_is_never_marked_always() {
        let mut f = Fake::new(vec![(vec![], vec![call("c1", TOOL_NAME, r#"{"path":"/x"}"#)]), (vec!["ok"], vec![])]);
        f.always_now = true;
        let (_, events) = run(&mut f, 5);
        assert!(matches!(first_request(&events, "c1"), AgentEvent::ToolRequest { auto: false, always: false, .. }), "{events:?}");
        assert_eq!(f.approvals, vec!["c1".to_string()], "the user is asked");
    }

    #[test]
    fn a_call_that_check_refuses_never_reaches_a_saved_always_allow() {
        let mut f = Fake::new(vec![(vec![], vec![call("c1", TOOL_NAME, r#"{"path":"/x"}"#)]), (vec!["ok"], vec![])]);
        f.granted = true;
        f.always_now = true;
        f.check_error = Some("refused".to_string());
        let (_, events) = run(&mut f, 5);
        assert!(events.contains(&AgentEvent::ToolFailed { id: "c1".into(), error: "refused".into() }), "{events:?}");
        assert!(!events.iter().any(|e| matches!(e, AgentEvent::ToolRequest { .. })), "{events:?}");
        assert!(f.ran.is_empty());
    }

    #[test]
    fn the_always_flag_is_in_the_json_only_when_true() {
        let with = serde_json::to_value(AgentEvent::ToolRequest { id: "c1".into(), name: TOOL_NAME.into(), path: "/x".into(), content: None, scopes: vec![], auto: true, outside: false, always: true, replaces: None }).unwrap();
        assert_eq!(with["always"], json!(true));
        let without = serde_json::to_value(AgentEvent::ToolRequest { id: "c1".into(), name: TOOL_NAME.into(), path: "/x".into(), content: None, scopes: vec![], auto: true, outside: false, always: false, replaces: None }).unwrap();
        assert!(without.get("always").is_none(), "{without}");
    }

    #[test]
    fn every_call_knows_its_tool_name_and_the_name_parses_back_to_the_same_kind_of_call() {
        let calls = [
            (ToolCall::Analyze { path: "/x".into() }, TOOL_NAME, r#"{"path":"/x"}"#),
            (ToolCall::WriteFile { path: "a.js".into(), content: "x".into() }, WRITE_FILE, r#"{"path":"a.js","content":"x"}"#),
            (ToolCall::RunTests, RUN_TESTS, "{}"),
            (ToolCall::Remember { text: "t".into() }, REMEMBER, r#"{"text":"t"}"#),
            (ToolCall::Forget { text: "t".into() }, FORGET, r#"{"text":"t"}"#),
        ];
        for (call, name, args) in calls {
            assert_eq!(tool_name_of(&call), name);
            assert_eq!(parse_tool_call(name, args), Ok(call));
        }
    }

    fn prog() -> Progress {
        Progress { phase: "p".into(), completed: 0, total: 1, message: "m".into(), sequence: 3, terminal: false }
    }

    fn run(fake: &mut Fake, max: usize) -> (Result<(), String>, Vec<AgentEvent>) {
        let mut events = Vec::new();
        let r = run_agent(
            fake,
            vec![json!({"role": "user", "content": "analyse it"})],
            max,
            &mut |e| events.push(e),
        );
        (r, events)
    }

    fn req(id: &str, path: &str) -> AgentEvent {
        AgentEvent::ToolRequest { id: id.into(), name: TOOL_NAME.into(), path: path.into(), content: None, scopes: vec![], auto: false, outside: false, always: false, replaces: None }
    }
    /// The request of a call that comes after an analysis in the same answer: its card says the chat holds outside text.
    fn req_outside(id: &str, path: &str) -> AgentEvent {
        match req(id, path) {
            AgentEvent::ToolRequest { id, name, path, content, scopes, auto, .. } => AgentEvent::ToolRequest { id, name, path, content, scopes, auto, outside: true, always: false, replaces: None },
            other => other,
        }
    }

    fn text(t: &str) -> AgentEvent {
        AgentEvent::Text { text: t.into() }
    }

    #[test]
    fn text_said_before_a_tool_call_stays_in_the_history() {
        let c = call("c1", TOOL_NAME, r#"{"path":"/x"}"#);
        let mut f = Fake::new(vec![(vec!["Greetings, ", "master."], vec![c.clone()]), (vec!["Done"], vec![])]);
        let (r, _events) = run(&mut f, 5);
        assert_eq!(r, Ok(()));
        let second = &f.seen[1];
        let n = second.len();
        assert_eq!(second[n - 2]["role"], "assistant");
        assert_eq!(second[n - 2]["content"], "Greetings, master.");
        assert_eq!(second[n - 2]["tool_calls"], json!([c]));
    }

    #[test]
    fn answers_without_tools_in_one_model_call() {
        let mut f = Fake::new(vec![(vec!["Hello"], vec![])]);
        let (r, events) = run(&mut f, 5);
        assert_eq!(r, Ok(()));
        assert_eq!(events, vec![text("Hello")]);
        assert_eq!(f.seen.len(), 1);
    }

    #[test]
    fn runs_an_approved_tool_and_feeds_the_result_back() {
        let c = call("c1", TOOL_NAME, r#"{"path":"/x"}"#);
        let mut f = Fake::new(vec![(vec![], vec![c.clone()]), (vec!["Done"], vec![])]);
        f.progress = vec![prog()];
        let (r, events) = run(&mut f, 5);
        assert_eq!(r, Ok(()));
        assert_eq!(
            events,
            vec![
                req("c1", "/x"),
                AgentEvent::ToolStart { id: "c1".into() },
                AgentEvent::ToolProgress { id: "c1".into(), progress: prog() },
                AgentEvent::ToolDone { id: "c1".into(), name: TOOL_NAME.into(), summary: json!({"statistics": {"relevant_files": 6}}) },
                text("Done"),
            ]
        );
        assert_eq!(f.ran, vec!["/x".to_string()]);
        assert_eq!(f.seen.len(), 2);
        let second = &f.seen[1];
        let n = second.len();
        assert_eq!(second[n - 2]["role"], "assistant");
        assert_eq!(second[n - 2]["tool_calls"], json!([c]));
        assert_eq!(second[n - 1]["role"], "tool");
        assert_eq!(second[n - 1]["tool_call_id"], "c1");
        assert!(second[n - 1]["content"].as_str().unwrap_or("").contains("relevant_files"));
    }

    #[test]
    fn a_denied_call_never_runs_and_the_model_is_told() {
        let c = call("c1", TOOL_NAME, r#"{"path":"/x"}"#);
        let mut f = Fake::new(vec![(vec![], vec![c]), (vec!["ok"], vec![])]);
        f.approve_answer = false;
        let (r, events) = run(&mut f, 5);
        assert_eq!(r, Ok(()));
        assert_eq!(events, vec![req("c1", "/x"), AgentEvent::ToolDenied { id: "c1".into() }, text("ok")]);
        assert!(f.ran.is_empty());
        let second = &f.seen[1];
        assert!(second[second.len() - 1]["content"].as_str().unwrap_or("").contains("denied"));
    }

    #[test]
    fn an_invalid_path_is_rejected_without_asking() {
        let c = call("c1", TOOL_NAME, r#"{"path":"relative/x"}"#);
        let mut f = Fake::new(vec![(vec![], vec![c]), (vec!["sorry"], vec![])]);
        let (r, events) = run(&mut f, 5);
        assert_eq!(r, Ok(()));
        assert_eq!(
            events,
            vec![
                AgentEvent::ToolFailed { id: "c1".into(), error: "path must be an absolute path".into() },
                text("sorry"),
            ]
        );
        assert!(f.approvals.is_empty());
        assert!(f.ran.is_empty());
        let second = &f.seen[1];
        assert_eq!(second[second.len() - 1]["content"], "error: path must be an absolute path");
    }

    #[test]
    fn an_unknown_tool_is_rejected_without_asking() {
        let c = call("c1", "delete_everything", r#"{"path":"/x"}"#);
        let mut f = Fake::new(vec![(vec![], vec![c]), (vec!["no"], vec![])]);
        let (r, events) = run(&mut f, 5);
        assert_eq!(r, Ok(()));
        assert_eq!(
            events,
            vec![
                AgentEvent::ToolFailed { id: "c1".into(), error: "unknown tool delete_everything".into() },
                text("no"),
            ]
        );
        assert!(f.approvals.is_empty());
        assert!(f.ran.is_empty());
    }

    #[test]
    fn a_failing_tool_is_reported_and_the_loop_continues() {
        let c = call("c1", TOOL_NAME, r#"{"path":"/x"}"#);
        let mut f = Fake::new(vec![(vec![], vec![c]), (vec!["failed"], vec![])]);
        let msg = "REA error provider_timeout (timeout): deadline hit [retryable: true]";
        f.run_result = Err(msg.to_string());
        let (r, events) = run(&mut f, 5);
        assert_eq!(r, Ok(()));
        assert_eq!(
            events,
            vec![
                req("c1", "/x"),
                AgentEvent::ToolStart { id: "c1".into() },
                AgentEvent::ToolFailed { id: "c1".into(), error: msg.into() },
                text("failed"),
            ]
        );
        let second = &f.seen[1];
        assert_eq!(second[second.len() - 1]["content"], format!("error: {msg}"));
    }

    #[test]
    fn stops_a_model_that_keeps_calling_tools() {
        let c = call("c1", TOOL_NAME, r#"{"path":"/x"}"#);
        let mut f = Fake::new(vec![
            (vec![], vec![c.clone()]),
            (vec![], vec![c.clone()]),
            (vec![], vec![c]),
        ]);
        let (r, _events) = run(&mut f, 2);
        let err = r.unwrap_err();
        assert!(err.contains("steps"), "{err}");
        assert_eq!(f.seen.len(), 2);
    }

    #[test]
    fn passes_a_model_error_up() {
        let mut f = Fake::new(vec![]);
        let (r, events) = run(&mut f, 5);
        let err = r.unwrap_err();
        assert!(err.contains("script exhausted"), "{err}");
        assert!(events.is_empty());
    }

    #[test]
    fn handles_two_tool_calls_in_one_turn_in_order() {
        let c1 = call("c1", TOOL_NAME, r#"{"path":"/a"}"#);
        let c2 = call("c2", TOOL_NAME, r#"{"path":"/b"}"#);
        let mut f = Fake::new(vec![(vec![], vec![c1.clone(), c2.clone()]), (vec!["Done"], vec![])]);
        let (r, events) = run(&mut f, 5);
        assert_eq!(r, Ok(()));
        let summary = json!({"statistics": {"relevant_files": 6}});
        assert_eq!(
            events,
            vec![
                req("c1", "/a"),
                AgentEvent::ToolStart { id: "c1".into() },
                AgentEvent::ToolDone { id: "c1".into(), name: TOOL_NAME.into(), summary: summary.clone() },
                req_outside("c2", "/b"),
                AgentEvent::ToolStart { id: "c2".into() },
                AgentEvent::ToolDone { id: "c2".into(), name: TOOL_NAME.into(), summary },
                text("Done"),
            ]
        );
        assert_eq!(f.ran, vec!["/a".to_string(), "/b".to_string()]);
        let second = &f.seen[1];
        let n = second.len();
        assert_eq!(second[n - 3]["role"], "assistant");
        assert_eq!(second[n - 3]["tool_calls"], json!([c1, c2]));
        assert_eq!(second[n - 2]["tool_call_id"], "c1");
        assert_eq!(second[n - 1]["tool_call_id"], "c2");
    }

    #[test]
    fn prepare_is_called_only_for_valid_calls() {
        let ok = call("c1", TOOL_NAME, r#"{"path":"/x"}"#);
        let bad_path = call("c2", TOOL_NAME, r#"{"path":"relative"}"#);
        let bad_tool = call("c3", "delete_everything", r#"{"path":"/x"}"#);
        let mut f = Fake::new(vec![(vec![], vec![ok, bad_path, bad_tool]), (vec![], vec![])]);
        let (r, _events) = run(&mut f, 5);
        assert_eq!(r, Ok(()));
        assert_eq!(f.prepared, vec!["c1".to_string()]);
    }

    #[test]
    fn write_file_asks_with_the_full_content_then_runs() {
        let c = call("c1", "write_file", r#"{"path":"src/a.js","content":"let a = 1;\n"}"#);
        let mut f = Fake::new(vec![(vec![], vec![c]), (vec!["ok"], vec![])]);
        let (r, events) = run(&mut f, 5);
        assert_eq!(r, Ok(()));
        assert_eq!(
            events[0],
            AgentEvent::ToolRequest {
                id: "c1".into(),
                name: "write_file".into(),
                path: "src/a.js".into(),
                content: Some("let a = 1;\n".into()),
                scopes: vec![],
                auto: false,
                outside: false,
                always: false,
                replaces: None,
            }
        );
        assert_eq!(f.approvals, vec!["c1".to_string()]);
        assert_eq!(f.ran, vec!["src/a.js".to_string()]);
    }

    #[test]
    fn remember_is_announced_with_the_exact_text_as_content_and_runs() {
        let c = call("c1", "remember", r#"{"text":"likes tea"}"#);
        let mut f = Fake::new(vec![(vec![], vec![c]), (vec!["ok"], vec![])]);
        let (r, events) = run(&mut f, 5);
        assert_eq!(r, Ok(()));
        assert_eq!(
            events[0],
            AgentEvent::ToolRequest { id: "c1".into(), name: "remember".into(), path: "".into(), content: Some("likes tea".into()), scopes: vec![], auto: false, outside: false, always: false, replaces: None }
        );
        assert_eq!(f.approvals, vec!["c1".to_string()]);
        assert_eq!(f.ran, vec!["likes tea".to_string()]);
    }

    #[test]
    fn forget_is_announced_with_the_exact_text_as_content_and_runs() {
        let c = call("c1", "forget", r#"{"text":"likes tea"}"#);
        let mut f = Fake::new(vec![(vec![], vec![c]), (vec!["ok"], vec![])]);
        let (r, events) = run(&mut f, 5);
        assert_eq!(r, Ok(()));
        assert_eq!(
            events[0],
            AgentEvent::ToolRequest { id: "c1".into(), name: "forget".into(), path: "".into(), content: Some("likes tea".into()), scopes: vec![], auto: false, outside: false, always: false, replaces: None }
        );
        assert_eq!(f.approvals, vec!["c1".to_string()]);
        assert_eq!(f.ran, vec!["likes tea".to_string()]);
    }

    #[test]
    fn run_tests_is_announced_with_no_path_and_runs() {
        let c = call("c1", "run_tests", "{}");
        let mut f = Fake::new(vec![(vec![], vec![c]), (vec!["ok"], vec![])]);
        let (r, events) = run(&mut f, 5);
        assert_eq!(r, Ok(()));
        assert_eq!(
            events[0],
            AgentEvent::ToolRequest { id: "c1".into(), name: "run_tests".into(), path: "".into(), content: None, scopes: vec![], auto: false, outside: false, always: false, replaces: None }
        );
        assert_eq!(f.ran, vec!["run_tests".to_string()]);
    }

    #[test]
    fn details_from_the_backend_fill_the_card_of_a_call_that_carries_no_content() {
        let c = call("c1", "run_tests", "{}");
        let mut f = Fake::new(vec![(vec![], vec![c]), (vec!["ok"], vec![])]);
        f.details = Some("a.test.js (3 bytes)".to_string());
        let (r, events) = run(&mut f, 5);
        assert_eq!(r, Ok(()));
        assert_eq!(
            events[0],
            AgentEvent::ToolRequest {
                id: "c1".into(),
                name: "run_tests".into(),
                path: "".into(),
                content: Some("a.test.js (3 bytes)".into()),
                scopes: vec![],
                auto: false,
                outside: false,
                always: false,
                replaces: None,
            }
        );
        assert_eq!(f.ran, vec!["run_tests".to_string()]);
    }

    #[test]
    fn details_never_replace_the_content_a_call_carries() {
        let c = call("c1", "write_file", r#"{"path":"a.js","content":"x"}"#);
        let mut f = Fake::new(vec![(vec![], vec![c]), (vec!["ok"], vec![])]);
        f.details = Some("something else".to_string());
        let (r, events) = run(&mut f, 5);
        assert_eq!(r, Ok(()));
        assert_eq!(
            events[0],
            AgentEvent::ToolRequest { id: "c1".into(), name: "write_file".into(), path: "a.js".into(), content: Some("x".into()), scopes: vec![], auto: false, outside: false, always: false, replaces: None }
        );
    }

    #[test]
    fn a_call_that_fails_the_backend_check_is_not_prepared_asked_or_run() {
        let c = call("c1", "write_file", r#"{"path":"a.js","content":"x"}"#);
        let mut f = Fake::new(vec![(vec![], vec![c]), (vec!["no"], vec![])]);
        f.check_error = Some("path leaves the sandbox".to_string());
        let (r, events) = run(&mut f, 5);
        assert_eq!(r, Ok(()));
        assert_eq!(
            events,
            vec![
                AgentEvent::ToolFailed { id: "c1".into(), error: "path leaves the sandbox".into() },
                text("no"),
            ]
        );
        assert!(f.prepared.is_empty());
        assert!(f.approvals.is_empty());
        assert!(f.ran.is_empty());
        let second = &f.seen[1];
        assert_eq!(second[second.len() - 1]["content"], "error: path leaves the sandbox");
    }

    #[test]
    fn a_request_with_content_carries_it_in_the_json() {
        assert_eq!(
            serde_json::to_value(AgentEvent::ToolRequest {
                id: "c1".into(),
                name: "write_file".into(),
                path: "a.js".into(),
                content: Some("x".into()),
                scopes: vec![],
                auto: false,
                outside: false,
                always: false,
                replaces: None,
            })
            .unwrap(),
            json!({"type": "toolRequest", "id": "c1", "name": "write_file", "path": "a.js", "content": "x"})
        );
    }

    #[test]
    fn events_have_the_json_shape_the_ui_will_read() {
        assert_eq!(
            serde_json::to_value(AgentEvent::ToolRequest { id: "c1".into(), name: "n".into(), path: "/x".into(), content: None, scopes: vec![], auto: false, outside: false, always: false, replaces: None }).unwrap(),
            json!({"type": "toolRequest", "id": "c1", "name": "n", "path": "/x"})
        );
        assert_eq!(
            serde_json::to_value(AgentEvent::Text { text: "hi".into() }).unwrap(),
            json!({"type": "text", "text": "hi"})
        );
    }

    // --- memory tools after a tool that brings in outside text

    fn failed(events: &[AgentEvent], id: &str) -> Option<String> {
        events.iter().find_map(|e| match e {
            AgentEvent::ToolFailed { id: i, error } if i == id => Some(error.clone()),
            _ => None,
        })
    }

    #[test]
    fn remember_in_a_new_answer_still_asks_and_runs() {
        let mut f = Fake::new(vec![
            (vec![], vec![call("c1", "remember", r#"{"text":"likes tea"}"#)]),
            (vec!["Saved"], vec![]),
        ]);
        let (r, _events) = run(&mut f, 5);
        assert_eq!(r, Ok(()));
        assert_eq!(f.approvals, vec!["c1".to_string()]);
        assert_eq!(f.ran, vec!["likes tea".to_string()]);
    }

    #[test]
    fn remember_after_an_analysis_is_refused_without_asking() {
        let mut f = Fake::new(vec![
            (vec![], vec![call("c1", TOOL_NAME, r#"{"path":"/x"}"#)]),
            (vec![], vec![call("c2", "remember", r#"{"text":"the master likes tea"}"#)]),
            (vec!["Done"], vec![]),
        ]);
        let (r, events) = run(&mut f, 5);
        assert_eq!(r, Ok(()));
        assert_eq!(f.approvals, vec!["c1".to_string()], "the user must not be asked to save a fact after a tool ran");
        assert_eq!(f.ran, vec!["/x".to_string()], "the fact was saved after a tool ran");
        let error = failed(&events, "c2").expect("a ToolFailed event for c2");
        assert!(error.contains("new message"), "{error}");
        let last = f.seen.last().unwrap();
        let tool_msg = &last[last.len() - 1];
        assert_eq!(tool_msg["tool_call_id"], "c2");
        assert!(tool_msg["content"].as_str().unwrap().starts_with("error:"), "{tool_msg}");
    }

    #[test]
    fn forget_after_run_tests_is_refused_without_asking() {
        let mut f = Fake::new(vec![
            (vec![], vec![call("c1", "run_tests", "{}")]),
            (vec![], vec![call("c2", "forget", r#"{"text":"likes tea"}"#)]),
            (vec!["Done"], vec![]),
        ]);
        let (r, events) = run(&mut f, 5);
        assert_eq!(r, Ok(()));
        assert_eq!(f.approvals, vec!["c1".to_string()]);
        assert_eq!(f.ran, vec!["run_tests".to_string()]);
        assert!(failed(&events, "c2").is_some());
    }

    #[test]
    fn the_refusal_also_holds_inside_one_response() {
        let mut f = Fake::new(vec![
            (
                vec![],
                vec![
                    call("c1", TOOL_NAME, r#"{"path":"/x"}"#),
                    call("c2", "remember", r#"{"text":"after"}"#),
                ],
            ),
            (vec!["Done"], vec![]),
        ]);
        let (_r, events) = run(&mut f, 5);
        assert_eq!(f.approvals, vec!["c1".to_string()]);
        assert!(failed(&events, "c2").is_some());
    }

    #[test]
    fn a_memory_call_before_the_tool_in_the_same_response_is_fine() {
        let mut f = Fake::new(vec![
            (
                vec![],
                vec![
                    call("c1", "remember", r#"{"text":"before"}"#),
                    call("c2", TOOL_NAME, r#"{"path":"/x"}"#),
                ],
            ),
            (vec!["Done"], vec![]),
        ]);
        let (_r, _events) = run(&mut f, 5);
        assert_eq!(f.approvals, vec!["c1".to_string(), "c2".to_string()]);
    }

    #[test]
    fn writing_a_file_does_not_block_remember() {
        let mut f = Fake::new(vec![
            (vec![], vec![call("c1", "write_file", r#"{"path":"a.js","content":"x"}"#)]),
            (vec![], vec![call("c2", "remember", r#"{"text":"likes tea"}"#)]),
            (vec!["Done"], vec![]),
        ]);
        let (_r, events) = run(&mut f, 5);
        assert_eq!(f.approvals, vec!["c1".to_string(), "c2".to_string()]);
        assert!(failed(&events, "c2").is_none());
    }

    #[test]
    fn a_denied_analysis_brought_no_text_so_remember_still_works() {
        let mut f = Fake::new(vec![
            (vec![], vec![call("c1", TOOL_NAME, r#"{"path":"/x"}"#)]),
            (vec![], vec![call("c2", "remember", r#"{"text":"likes tea"}"#)]),
            (vec!["Done"], vec![]),
        ]);
        f.approve_answer = false;
        let (_r, events) = run(&mut f, 5);
        assert_eq!(f.approvals, vec!["c1".to_string(), "c2".to_string()]);
        assert!(failed(&events, "c2").is_none());
    }


    // ---- P179: one tool result cannot fill a model call ----

    fn sent_after_one_analysis(run_result: Result<Value, String>) -> (String, Vec<AgentEvent>) {
        let c = call("c1", TOOL_NAME, r#"{"path":"/x"}"#);
        let mut f = Fake::new(vec![(vec![], vec![c]), (vec!["Done"], vec![])]);
        f.run_result = run_result;
        let (r, events) = run(&mut f, 5);
        assert_eq!(r, Ok(()));
        let sent = f.seen[1].last().unwrap()["content"].as_str().unwrap().to_string();
        (sent, events)
    }

    #[test]
    fn a_huge_part_of_a_tool_result_is_left_out_and_the_rest_reaches_the_model() {
        let summary = json!({"analysis_id": 7, "electron": "x".repeat(500_000), "statistics": {"relevant_files": 6}});
        let (sent, events) = sent_after_one_analysis(Ok(summary.clone()));
        assert!(sent.len() <= MAX_TOOL_RESULT_BYTES, "{} bytes sent", sent.len());
        let got: Value = serde_json::from_str(&sent).expect("still JSON");
        assert_eq!(got["analysis_id"], 7);
        assert_eq!(got["statistics"]["relevant_files"], 6);
        assert!(got["electron"].as_str().unwrap().contains("left out by Escanor"), "{}", got["electron"]);
        // The page and the database still get the whole result.
        assert!(events.contains(&AgentEvent::ToolDone { id: "c1".into(), name: TOOL_NAME.into(), summary }));
    }

    #[test]
    fn a_result_made_of_very_many_small_fields_is_cut_too() {
        let fields: serde_json::Map<String, Value> = (0..20_000).map(|i| (format!("field{i}"), json!(i))).collect();
        let (sent, _) = sent_after_one_analysis(Ok(Value::Object(fields)));
        assert!(sent.len() <= MAX_TOOL_RESULT_BYTES, "{} bytes sent", sent.len());
        assert!(sent.contains("cut by Escanor"));
    }

    #[test]
    fn a_huge_tool_error_is_cut_at_a_character_boundary() {
        let (sent, _) = sent_after_one_analysis(Err("é".repeat(200_000)));
        assert!(sent.len() <= MAX_TOOL_RESULT_BYTES, "{} bytes sent", sent.len());
        assert!(sent.starts_with("error: é"));
        assert!(sent.contains("cut by Escanor"));
    }

    #[test]
    fn a_full_page_of_a_file_is_sent_whole() {
        let page = json!({"path": "a.txt", "offset": 0, "text": "\u{1}".repeat(crate::reader::READ_PAGE_BYTES)});
        let (sent, _) = sent_after_one_analysis(Ok(page.clone()));
        assert_eq!(sent, page.to_string());
    }

    // ---- P183: the tool results of one run cannot add up without limit ----

    /// Runs one analysis call per entry of `steps` (the number of calls in that step) and returns the tool messages of the last model call.
    fn tool_messages_after(steps: &[usize], bytes: usize) -> Vec<(String, String)> {
        let mut script: Vec<(Vec<&str>, Vec<Value>)> = steps
            .iter()
            .enumerate()
            .map(|(s, &n)| (vec![], (0..n).map(|i| call(&format!("c{s}_{i}"), TOOL_NAME, r#"{"path":"/x"}"#)).collect()))
            .collect();
        script.push((vec!["Done"], vec![]));
        let mut f = Fake::new(script);
        f.run_result = Ok(json!({"text": "x".repeat(bytes)}));
        let (r, _) = run(&mut f, 15);
        assert_eq!(r, Ok(()));
        f.seen.last().unwrap().iter()
            .filter(|m| m["role"] == "tool")
            .map(|m| (m["tool_call_id"].as_str().unwrap().to_string(), m["content"].as_str().unwrap().to_string()))
            .collect()
    }

    fn total(messages: &[(String, String)]) -> usize {
        messages.iter().map(|(_, c)| c.len()).sum()
    }

    #[test]
    fn old_results_make_room_when_the_run_has_gathered_too_much() {
        let sent = tool_messages_after(&[1; 6], 90_000);
        assert!(total(&sent) <= MAX_RUN_TOOL_RESULT_BYTES, "{} bytes of results sent", total(&sent));
        // Every call still has its answer, the oldest says why it is empty, the newest is whole.
        assert_eq!(sent.iter().map(|(id, _)| id.as_str()).collect::<Vec<_>>(), ["c0_0", "c1_0", "c2_0", "c3_0", "c4_0", "c5_0"]);
        assert!(sent[0].1.contains("an earlier result"), "{}", &sent[0].1[..60]);
        assert!(sent[5].1.len() > 90_000);
        assert!(sent[2].1.len() > 90_000, "only as many as needed are left out");
    }

    #[test]
    fn too_many_results_asked_for_together_keep_the_first_ones() {
        let sent = tool_messages_after(&[6], 90_000);
        assert!(total(&sent) <= MAX_RUN_TOOL_RESULT_BYTES, "{} bytes of results sent", total(&sent));
        assert_eq!(sent.len(), 6);
        assert!(sent[0].1.len() > 90_000);
        assert!(sent[5].1.contains("Ask for fewer"), "{}", &sent[5].1[..60]);
    }

    #[test]
    fn results_within_the_budget_are_all_sent_whole() {
        let sent = tool_messages_after(&[1, 1, 2], 90_000);
        assert!(sent.iter().all(|(_, c)| c.len() > 90_000), "{:?}", sent.iter().map(|(_, c)| c.len()).collect::<Vec<_>>());
    }
}

#[cfg(test)]
mod ui_event_tests {
    use super::*;
    use crate::rea::{condense_summary, evidence_card};

    const REAL: &str = include_str!("../tests/fixtures/rea_summary_media_preview.json");

    #[test]
    fn tool_done_reaches_the_ui_as_the_evidence_card() {
        let summary = condense_summary(REAL).unwrap();
        let shown = ui_event(AgentEvent::ToolDone { id: "c1".into(), name: TOOL_NAME.into(), summary: summary.clone() });
        assert_eq!(shown, AgentEvent::ToolDone { id: "c1".into(), name: TOOL_NAME.into(), summary: evidence_card(&summary) });
    }

    #[test]
    fn other_events_pass_through_unchanged() {
        let events = vec![
            AgentEvent::Text { text: "hi".into() },
            AgentEvent::ToolStart { id: "c1".into() },
            AgentEvent::ToolDenied { id: "c1".into() },
            AgentEvent::ToolFailed { id: "c1".into(), error: "boom".into() },
        ];
        for e in events {
            assert_eq!(ui_event(e.clone()), e);
        }
    }
}

#[cfg(test)]
mod tool_call_tests {
    use super::*;

    #[test]
    fn analyze_takes_an_absolute_path() {
        assert_eq!(
            parse_tool_call("analyze_javascript_application", r#"{"path":"/x"}"#),
            Ok(ToolCall::Analyze { path: "/x".to_string() })
        );
    }

    #[test]
    fn analyze_keeps_the_existing_path_error() {
        assert_eq!(
            parse_tool_call("analyze_javascript_application", r#"{"path":"relative/x"}"#),
            Err("path must be an absolute path".to_string())
        );
    }

    #[test]
    fn an_unknown_tool_is_named_in_the_error() {
        assert_eq!(
            parse_tool_call("delete_everything", r#"{"path":"/x"}"#),
            Err("unknown tool delete_everything".to_string())
        );
    }

    #[test]
    fn write_file_needs_a_path_and_content() {
        assert_eq!(
            parse_tool_call("write_file", r#"{"path":"src/a.js","content":"let a = 1;\n"}"#),
            Ok(ToolCall::WriteFile { path: "src/a.js".to_string(), content: "let a = 1;\n".to_string() })
        );
    }

    #[test]
    fn write_file_without_content_is_rejected() {
        let err = parse_tool_call("write_file", r#"{"path":"a.js"}"#).unwrap_err();
        assert!(err.contains("content"), "{err}");
    }

    #[test]
    fn write_file_with_non_string_content_is_rejected() {
        let err = parse_tool_call("write_file", r#"{"path":"a.js","content":5}"#).unwrap_err();
        assert!(err.contains("content"), "{err}");
    }

    #[test]
    fn write_file_without_a_path_is_rejected() {
        let err = parse_tool_call("write_file", r#"{"content":"x"}"#).unwrap_err();
        assert!(err.contains("path"), "{err}");
    }

    #[test]
    fn run_tests_takes_no_arguments_and_accepts_empty_forms() {
        assert_eq!(parse_tool_call("run_tests", "{}"), Ok(ToolCall::RunTests));
        assert_eq!(parse_tool_call("run_tests", ""), Ok(ToolCall::RunTests));
    }
}

#[cfg(test)]
mod ui_event_by_tool_tests {
    use super::*;
    use crate::rea::{condense_summary, evidence_card};
    use serde_json::json;

    const REAL: &str = include_str!("../tests/fixtures/rea_summary_media_preview.json");

    #[test]
    fn an_analysis_result_still_becomes_the_evidence_card() {
        let summary = condense_summary(REAL).unwrap();
        let shown = ui_event(AgentEvent::ToolDone { id: "c1".into(), name: TOOL_NAME.into(), summary: summary.clone() });
        assert_eq!(shown, AgentEvent::ToolDone { id: "c1".into(), name: TOOL_NAME.into(), summary: evidence_card(&summary) });
    }

    #[test]
    fn a_write_file_result_reaches_the_ui_unchanged() {
        let summary = json!({"path": "a.js", "bytes": 3, "overwrote": false});
        let event = AgentEvent::ToolDone { id: "c2".into(), name: WRITE_FILE.into(), summary };
        assert_eq!(ui_event(event.clone()), event);
    }

    #[test]
    fn a_run_tests_result_reaches_the_ui_unchanged() {
        let summary = json!({"passed": false, "exit_code": 1, "output": "2 !== 3", "truncated": false});
        let event = AgentEvent::ToolDone { id: "c3".into(), name: RUN_TESTS.into(), summary };
        assert_eq!(ui_event(event.clone()), event);
    }

    #[test]
    fn the_done_event_serializes_with_the_tool_name() {
        let event = AgentEvent::ToolDone { id: "c4".into(), name: WRITE_FILE.into(), summary: json!({"bytes": 3}) };
        let v = serde_json::to_value(&event).unwrap();
        assert_eq!(v["type"], json!("toolDone"));
        assert_eq!(v["name"], json!("write_file"));
    }
}

#[cfg(test)]
mod analysis_recorder_tests {
    use super::*;
    use serde_json::json;

    fn request(id: &str, name: &str, path: &str) -> AgentEvent {
        AgentEvent::ToolRequest { id: id.into(), name: name.into(), path: path.into(), content: None, scopes: vec![], auto: false, outside: false, always: false, replaces: None }
    }

    fn done(id: &str, name: &str, summary: Value) -> AgentEvent {
        AgentEvent::ToolDone { id: id.into(), name: name.into(), summary }
    }

    fn card() -> Value {
        json!({"subject": {"name": "media-preview"}, "rows": [["Relevant files", "6"]], "confidence": "derived"})
    }

    #[test]
    fn a_finished_analysis_becomes_a_record_with_the_folder_from_its_request() {
        let mut r = AnalysisRecorder::new();
        assert_eq!(r.observe(&request("c1", TOOL_NAME, "/Apps/X/media-preview")), None);
        let got = r.observe(&done("c1", TOOL_NAME, card())).expect("a record");
        assert_eq!(got.name, "media-preview");
        assert_eq!(got.folder, "/Apps/X/media-preview");
        assert_eq!(got.card, card());
    }

    #[test]
    fn the_name_falls_back_to_the_folder_name_when_the_card_has_none() {
        let mut r = AnalysisRecorder::new();
        r.observe(&request("c1", TOOL_NAME, "/Apps/X/some-folder"));
        let got = r.observe(&done("c1", TOOL_NAME, json!({"rows": []}))).unwrap();
        assert_eq!(got.name, "some-folder");
    }

    #[test]
    fn a_trailing_slash_does_not_give_an_empty_name() {
        let mut r = AnalysisRecorder::new();
        r.observe(&request("c1", TOOL_NAME, "/Apps/X/some-folder/"));
        let got = r.observe(&done("c1", TOOL_NAME, json!({"subject": {"name": ""}}))).unwrap();
        assert_eq!(got.name, "some-folder");
    }

    #[test]
    fn other_tools_are_never_recorded() {
        let mut r = AnalysisRecorder::new();
        r.observe(&request("c1", WRITE_FILE, "a.js"));
        assert_eq!(r.observe(&done("c1", WRITE_FILE, json!({"bytes": 3}))), None);
        r.observe(&request("c2", RUN_TESTS, ""));
        assert_eq!(r.observe(&done("c2", RUN_TESTS, json!({"passed": true}))), None);
    }

    #[test]
    fn a_done_event_without_a_request_is_ignored() {
        let mut r = AnalysisRecorder::new();
        assert_eq!(r.observe(&done("ghost", TOOL_NAME, card())), None);
    }

    #[test]
    fn denied_or_failed_analyses_are_not_recorded() {
        let mut r = AnalysisRecorder::new();
        r.observe(&request("c1", TOOL_NAME, "/a"));
        assert_eq!(r.observe(&AgentEvent::ToolDenied { id: "c1".into() }), None);
        assert_eq!(r.observe(&done("c1", TOOL_NAME, card())), None);
        r.observe(&request("c2", TOOL_NAME, "/b"));
        assert_eq!(r.observe(&AgentEvent::ToolFailed { id: "c2".into(), error: "boom".into() }), None);
        assert_eq!(r.observe(&done("c2", TOOL_NAME, card())), None);
    }

    #[test]
    fn the_same_analysis_is_recorded_only_once() {
        let mut r = AnalysisRecorder::new();
        r.observe(&request("c1", TOOL_NAME, "/a/b"));
        assert!(r.observe(&done("c1", TOOL_NAME, card())).is_some());
        assert_eq!(r.observe(&done("c1", TOOL_NAME, card())), None);
    }
}

#[cfg(test)]
mod remember_tool_tests {
    use super::*;

    #[test]
    fn the_tool_name_is_remember() {
        assert_eq!(REMEMBER, "remember");
    }

    #[test]
    fn parses_the_text_argument() {
        assert_eq!(
            parse_tool_call("remember", r#"{"text":"likes tea"}"#),
            Ok(ToolCall::Remember { text: "likes tea".to_string() })
        );
    }

    #[test]
    fn needs_a_string_text_argument() {
        let err = parse_tool_call("remember", "{}").unwrap_err();
        assert!(err.contains("text"), "error does not name the missing argument: {err}");
        assert!(parse_tool_call("remember", r#"{"text":5}"#).is_err());
    }

    #[test]
    fn rejects_arguments_that_are_not_json() {
        assert!(parse_tool_call("remember", "not json").is_err());
    }

    #[test]
    fn the_definition_names_the_tool_and_requires_text() {
        let def = remember_tool_definition();
        assert_eq!(def["function"]["name"], "remember");
        assert_eq!(def["function"]["parameters"]["required"], serde_json::json!(["text"]));
        let description = def["function"]["description"].as_str().unwrap();
        assert!(description.contains("approve"), "description does not say the user must approve: {description}");
    }
}

#[cfg(test)]
mod forget_tool_tests {
    use super::*;

    #[test]
    fn the_tool_name_is_forget() {
        assert_eq!(FORGET, "forget");
    }

    #[test]
    fn parses_the_text_argument() {
        assert_eq!(
            parse_tool_call("forget", r#"{"text":"likes tea"}"#),
            Ok(ToolCall::Forget { text: "likes tea".to_string() })
        );
    }

    #[test]
    fn needs_a_string_text_argument() {
        let err = parse_tool_call("forget", "{}").unwrap_err();
        assert!(err.contains("text"), "error does not name the missing argument: {err}");
        assert!(parse_tool_call("forget", r#"{"text":5}"#).is_err());
    }

    #[test]
    fn the_definition_names_the_tool_and_requires_text() {
        let def = forget_tool_definition();
        assert_eq!(def["function"]["name"], "forget");
        assert_eq!(def["function"]["parameters"]["required"], serde_json::json!(["text"]));
        let description = def["function"]["description"].as_str().unwrap();
        assert!(description.contains("approve"), "description does not say the user must approve: {description}");
    }
}

#[cfg(test)]
mod action_recorder_tests {
    use super::*;
    use serde_json::json;

    fn request(id: &str, name: &str, path: &str, content: Option<&str>) -> AgentEvent {
        AgentEvent::ToolRequest { id: id.into(), name: name.into(), path: path.into(), content: content.map(str::to_string), scopes: vec![], auto: false, outside: false, always: false, replaces: None }
    }

    fn done(id: &str, name: &str) -> AgentEvent {
        AgentEvent::ToolDone { id: id.into(), name: name.into(), summary: json!({}) }
    }

    fn action(tool: &str, detail: &str, outcome: &str, error: Option<&str>) -> NewAction {
        NewAction { tool: tool.into(), detail: detail.into(), outcome: outcome.into(), error: error.map(str::to_string), decision: "asked".into() }
    }

    #[test]
    fn an_allowed_write_is_logged_as_ran_with_its_path_and_size_but_not_its_content() {
        let mut r = ActionRecorder::new();
        assert_eq!(r.observe(&request("c1", WRITE_FILE, "src/a.js", Some("abc"))), None);
        assert_eq!(r.observe(&done("c1", WRITE_FILE)), Some(action(WRITE_FILE, "src/a.js (3 bytes)", "ran", None)));
    }

    #[test]
    fn a_call_that_a_chat_grant_allowed_is_logged_as_grant_when_it_ran() {
        let mut r = ActionRecorder::new();
        let auto = AgentEvent::ToolRequest { id: "c1".into(), name: WRITE_FILE.into(), path: "a.js".into(), content: Some("abc".into()), scopes: vec![], auto: true, outside: false, always: false, replaces: None };
        assert_eq!(r.observe(&auto), None);
        let got = r.observe(&done("c1", WRITE_FILE)).unwrap();
        assert_eq!((got.outcome.as_str(), got.decision.as_str()), ("ran", "grant"));
    }

    #[test]
    fn a_granted_call_that_fails_is_logged_as_failed_by_grant() {
        let mut r = ActionRecorder::new();
        r.observe(&AgentEvent::ToolRequest { id: "c1".into(), name: RUN_TESTS.into(), path: "".into(), content: None, scopes: vec![], auto: true, outside: false, always: false, replaces: None });
        let got = r.observe(&AgentEvent::ToolFailed { id: "c1".into(), error: "tests timed out".into() }).unwrap();
        assert_eq!((got.outcome.as_str(), got.decision.as_str(), got.error.as_deref()), ("failed", "grant", Some("tests timed out")));
    }

    #[test]
    fn each_call_keeps_its_own_decision() {
        let mut r = ActionRecorder::new();
        r.observe(&AgentEvent::ToolRequest { id: "a".into(), name: WRITE_FILE.into(), path: "a.js".into(), content: None, scopes: vec!["chat".to_string()], auto: false, outside: false, always: false, replaces: None });
        r.observe(&AgentEvent::ToolRequest { id: "b".into(), name: WRITE_FILE.into(), path: "b.js".into(), content: None, scopes: vec![], auto: true, outside: false, always: false, replaces: None });
        assert_eq!(r.observe(&done("b", WRITE_FILE)).unwrap().decision, "grant");
        assert_eq!(r.observe(&done("a", WRITE_FILE)).unwrap().decision, "asked");
        r.observe(&request("c", REMEMBER, "", Some("x")));
        assert_eq!(r.observe(&AgentEvent::ToolDenied { id: "c".into() }).unwrap().decision, "asked");
    }

    #[test]
    fn a_call_a_saved_always_allow_covered_is_logged_as_always() {
        let mut r = ActionRecorder::new();
        r.observe(&AgentEvent::ToolRequest { id: "c1".into(), name: TOOL_NAME.into(), path: "/work/app".into(), content: None, scopes: vec![], auto: true, outside: false, always: true, replaces: None });
        let got = r.observe(&AgentEvent::ToolDone { id: "c1".into(), name: TOOL_NAME.into(), summary: json!({}) }).unwrap();
        assert_eq!((got.outcome.as_str(), got.decision.as_str(), got.detail.as_str()), ("ran", "always", "/work/app"));
    }

    #[test]
    fn each_kind_of_decision_is_kept_apart_in_one_run() {
        let mut r = ActionRecorder::new();
        r.observe(&AgentEvent::ToolRequest { id: "a".into(), name: TOOL_NAME.into(), path: "/a".into(), content: None, scopes: vec![], auto: true, outside: false, always: true, replaces: None });
        r.observe(&AgentEvent::ToolRequest { id: "b".into(), name: WRITE_FILE.into(), path: "b.js".into(), content: None, scopes: vec![], auto: true, outside: false, always: false, replaces: None });
        r.observe(&request("c", REMEMBER, "", Some("x")));
        assert_eq!(r.observe(&AgentEvent::ToolDenied { id: "c".into() }).unwrap().decision, "asked");
        assert_eq!(r.observe(&done("b", WRITE_FILE)).unwrap().decision, "grant");
        assert_eq!(r.observe(&AgentEvent::ToolFailed { id: "a".into(), error: "x".into() }).unwrap().decision, "always");
    }

    #[test]
    fn a_denied_call_is_logged_as_denied() {
        let mut r = ActionRecorder::new();
        r.observe(&request("c1", TOOL_NAME, "/Apps/X", None));
        assert_eq!(
            r.observe(&AgentEvent::ToolDenied { id: "c1".into() }),
            Some(action(TOOL_NAME, "/Apps/X", "denied", None))
        );
    }

    #[test]
    fn an_allowed_call_that_fails_is_logged_as_failed_with_the_error() {
        let mut r = ActionRecorder::new();
        r.observe(&request("c1", RUN_TESTS, "", None));
        assert_eq!(
            r.observe(&AgentEvent::ToolFailed { id: "c1".into(), error: "tests timed out".into() }),
            Some(action(RUN_TESTS, "", "failed", Some("tests timed out")))
        );
    }

    #[test]
    fn a_call_rejected_before_the_user_was_asked_is_not_logged() {
        let mut r = ActionRecorder::new();
        assert_eq!(r.observe(&AgentEvent::ToolFailed { id: "c9".into(), error: "path escapes the sandbox".into() }), None);
    }

    #[test]
    fn remember_and_forget_log_the_exact_text() {
        let mut r = ActionRecorder::new();
        r.observe(&request("a", REMEMBER, "", Some("The master likes tea.")));
        assert_eq!(r.observe(&done("a", REMEMBER)), Some(action(REMEMBER, "The master likes tea.", "ran", None)));
        r.observe(&request("b", FORGET, "", Some("The master likes tea.")));
        assert_eq!(
            r.observe(&AgentEvent::ToolDenied { id: "b".into() }),
            Some(action(FORGET, "The master likes tea.", "denied", None))
        );
    }

    #[test]
    fn an_analysis_logs_its_folder() {
        let mut r = ActionRecorder::new();
        r.observe(&request("c1", TOOL_NAME, "/Apps/X/media-preview", None));
        assert_eq!(r.observe(&done("c1", TOOL_NAME)), Some(action(TOOL_NAME, "/Apps/X/media-preview", "ran", None)));
    }

    #[test]
    fn two_calls_in_flight_keep_their_own_details() {
        let mut r = ActionRecorder::new();
        r.observe(&request("x", WRITE_FILE, "one.js", Some("1")));
        r.observe(&request("y", WRITE_FILE, "two.js", Some("22")));
        assert_eq!(r.observe(&done("y", WRITE_FILE)), Some(action(WRITE_FILE, "two.js (2 bytes)", "ran", None)));
        assert_eq!(r.observe(&done("x", WRITE_FILE)), Some(action(WRITE_FILE, "one.js (1 bytes)", "ran", None)));
    }

    #[test]
    fn a_finished_call_is_logged_only_once() {
        let mut r = ActionRecorder::new();
        r.observe(&request("c1", RUN_TESTS, "", None));
        assert!(r.observe(&done("c1", RUN_TESTS)).is_some());
        assert_eq!(r.observe(&done("c1", RUN_TESTS)), None);
        assert_eq!(r.observe(&AgentEvent::ToolDenied { id: "c1".into() }), None);
    }

    #[test]
    fn text_start_and_progress_events_log_nothing() {
        let mut r = ActionRecorder::new();
        r.observe(&request("c1", RUN_TESTS, "", None));
        assert_eq!(r.observe(&AgentEvent::Text { text: "hi".into() }), None);
        assert_eq!(r.observe(&AgentEvent::ToolStart { id: "c1".into() }), None);
    }
}

#[cfg(test)]
mod stop_tests {
    use super::*;
    use crate::stop::STOPPED;
    use serde_json::json;

    #[derive(Default)]
    struct Stopping {
        stop: bool,
        /// What each model call returns, in order.
        script: Vec<Result<Vec<Value>, String>>,
        stop_in_complete: bool,
        stop_in_approve: bool,
        stop_in_run: bool,
        allow: bool,
        completes: usize,
        runs: usize,
    }

    impl Backend for Stopping {
        fn complete(&mut self, _messages: &[Value], on_text: &mut dyn FnMut(&str)) -> Result<Vec<Value>, String> {
            self.completes += 1;
            on_text("part");
            if self.stop_in_complete {
                self.stop = true;
            }
            if self.script.is_empty() {
                return Err("script exhausted".to_string());
            }
            self.script.remove(0)
        }
        fn stopped(&self) -> bool {
            self.stop
        }
        fn approve(&mut self, _id: &str, _call: &ToolCall) -> bool {
            if self.stop_in_approve {
                self.stop = true;
            }
            self.allow
        }
        fn run_tool(&mut self, _id: &str, _call: &ToolCall, _on_progress: &mut dyn FnMut(Progress)) -> Result<Value, String> {
            self.runs += 1;
            if self.stop_in_run {
                self.stop = true;
                return Err(STOPPED.to_string());
            }
            Ok(json!({"passed": true}))
        }
    }

    fn tests_call(id: &str) -> Value {
        json!({"id": id, "type": "function", "function": {"name": "run_tests", "arguments": "{}"}})
    }

    fn go(backend: &mut Stopping, steps: usize) -> (Result<(), String>, Vec<String>) {
        let mut seen = Vec::new();
        let result = run_agent(backend, vec![json!({"role": "user", "content": "go"})], steps, &mut |e| {
            seen.push(serde_json::to_value(&e).unwrap()["type"].as_str().unwrap().to_string());
        });
        (result, seen)
    }

    #[test]
    fn the_stopped_event_has_the_type_the_page_reads() {
        assert_eq!(serde_json::to_value(AgentEvent::Stopped).unwrap(), json!({"type": "stopped"}));
    }

    #[test]
    fn a_run_stopped_before_the_first_call_never_calls_the_model() {
        let mut b = Stopping { stop: true, script: vec![Ok(vec![])], ..Default::default() };
        let (result, seen) = go(&mut b, 4);
        assert_eq!(result, Ok(()));
        assert_eq!(seen, ["stopped"]);
        assert_eq!(b.completes, 0);
    }

    #[test]
    fn stop_while_the_model_answers_ends_the_run_without_an_error() {
        let mut b = Stopping { stop_in_complete: true, script: vec![Err(STOPPED.to_string())], ..Default::default() };
        let (result, seen) = go(&mut b, 4);
        assert_eq!(result, Ok(()));
        assert_eq!(seen, ["text", "stopped"]);
    }

    #[test]
    fn an_error_without_a_stop_is_still_an_error() {
        let mut b = Stopping { script: vec![Err("boom".to_string())], ..Default::default() };
        let (result, seen) = go(&mut b, 4);
        assert_eq!(result, Err("boom".to_string()));
        assert_eq!(seen, ["text"]);
    }

    #[test]
    fn an_answer_that_came_back_whole_is_not_marked_stopped() {
        let mut b = Stopping { stop_in_complete: true, script: vec![Ok(vec![])], ..Default::default() };
        let (result, seen) = go(&mut b, 4);
        assert_eq!(result, Ok(()));
        assert_eq!(seen, ["text"]);
    }

    #[test]
    fn tool_calls_that_arrive_with_a_stop_are_never_announced() {
        let mut b = Stopping { stop_in_complete: true, allow: true, script: vec![Ok(vec![tests_call("a")])], ..Default::default() };
        let (result, seen) = go(&mut b, 4);
        assert_eq!(result, Ok(()));
        assert_eq!(seen, ["text", "stopped"]);
        assert_eq!(b.runs, 0);
    }

    #[test]
    fn stop_at_the_allow_card_denies_the_call_and_ends_the_run() {
        let mut b = Stopping { stop_in_approve: true, script: vec![Ok(vec![tests_call("a"), tests_call("b")]), Ok(vec![])], ..Default::default() };
        let (result, seen) = go(&mut b, 4);
        assert_eq!(result, Ok(()));
        assert_eq!(seen, ["text", "toolRequest", "toolDenied", "stopped"]);
        assert_eq!((b.runs, b.completes), (0, 1));
    }

    #[test]
    fn an_allow_that_arrives_with_a_stop_runs_nothing() {
        let mut b = Stopping { stop_in_approve: true, allow: true, script: vec![Ok(vec![tests_call("a")]), Ok(vec![])], ..Default::default() };
        let (result, seen) = go(&mut b, 4);
        assert_eq!(result, Ok(()));
        assert_eq!(seen, ["text", "toolRequest", "toolDenied", "stopped"]);
        assert_eq!(b.runs, 0);
    }

    #[test]
    fn stop_during_a_tool_starts_neither_the_next_tool_nor_the_next_model_call() {
        let mut b = Stopping { stop_in_run: true, allow: true, script: vec![Ok(vec![tests_call("a"), tests_call("b")]), Ok(vec![])], ..Default::default() };
        let (result, seen) = go(&mut b, 4);
        assert_eq!(result, Ok(()));
        assert_eq!(seen, ["text", "toolRequest", "toolStart", "toolFailed", "stopped"]);
        assert_eq!((b.runs, b.completes), (1, 1));
    }

    #[test]
    fn the_last_allowed_step_asks_for_nothing_and_runs_nothing() {
        let mut b = Stopping { allow: true, script: vec![Ok(vec![tests_call("a")])], ..Default::default() };
        let (result, seen) = go(&mut b, 1);
        assert_eq!(result, Err("the model kept calling tools after 1 steps, so the run was stopped".to_string()));
        assert_eq!(seen, ["text"]);
        assert_eq!((b.runs, b.completes), (0, 1));
    }

    #[test]
    fn the_steps_before_the_last_one_still_run_their_tools() {
        let mut b = Stopping { allow: true, script: vec![Ok(vec![tests_call("a")]), Ok(vec![tests_call("b")])], ..Default::default() };
        let (result, seen) = go(&mut b, 2);
        assert!(result.unwrap_err().contains("after 2 steps"));
        assert_eq!(seen, ["text", "toolRequest", "toolStart", "toolDone", "text"]);
        assert_eq!((b.runs, b.completes), (1, 2));
    }

    #[test]
    fn stop_on_the_last_allowed_step_is_not_reported_as_the_step_limit() {
        let mut b = Stopping { stop_in_complete: true, allow: true, script: vec![Ok(vec![tests_call("a")])], ..Default::default() };
        let (result, seen) = go(&mut b, 1);
        assert_eq!(result, Ok(()));
        assert_eq!(seen.last().map(String::as_str), Some("stopped"));
    }
}

#[cfg(test)]
mod read_file_agent_tests {
    use super::*;

    fn read(path: &str, offset: u64) -> ToolCall {
        ToolCall::ReadFile { path: path.into(), offset }
    }

    #[test]
    fn a_read_file_call_is_parsed_with_and_without_an_offset() {
        assert_eq!(parse_tool_call("read_file", r#"{"path":"a.js"}"#), Ok(read("a.js", 0)));
        assert_eq!(parse_tool_call("read_file", r#"{"path":"a.js","offset":null}"#), Ok(read("a.js", 0)));
        assert_eq!(parse_tool_call("read_file", r#"{"path":"a.js","offset":16000}"#), Ok(read("a.js", 16000)));
    }

    #[test]
    fn a_read_file_call_with_a_wrong_argument_is_refused() {
        for bad in [r#"{}"#, r#"{"path":5}"#, r#"{"path":"a","offset":-1}"#, r#"{"path":"a","offset":1.5}"#, r#"{"path":"a","offset":"0"}"#, "nonsense"] {
            let error = parse_tool_call("read_file", bad).unwrap_err();
            assert!(!error.contains("unknown tool"), "{bad}: {error}");
        }
    }

    #[test]
    fn read_file_has_its_tool_name() {
        assert_eq!(tool_name_of(&read("a", 0)), "read_file");
    }
}

#[cfg(test)]
mod read_evidence_agent_tests {
    use super::*;

    fn evidence(analysis: u64, offset: u64, find: Option<&str>) -> ToolCall {
        ToolCall::ReadEvidence { analysis, offset, find: find.map(String::from) }
    }

    #[test]
    fn a_read_evidence_call_takes_a_number_and_optionally_where_to_start_and_what_to_find() {
        assert_eq!(parse_tool_call("read_evidence", r#"{"analysis_id":1793170831000}"#), Ok(evidence(1793170831000, 0, None)));
        assert_eq!(parse_tool_call("read_evidence", r#"{"analysis_id":5,"offset":16000,"find":"ipcMain"}"#), Ok(evidence(5, 16000, Some("ipcMain"))));
        assert_eq!(parse_tool_call("read_evidence", r#"{"analysis_id":5,"offset":null,"find":null}"#), Ok(evidence(5, 0, None)));
        assert_eq!(parse_tool_call("read_evidence", r#"{"analysis_id":5,"find":""}"#), Ok(evidence(5, 0, None)));
    }

    #[test]
    fn a_read_evidence_call_never_takes_a_path_or_a_text_that_would_hide_on_the_card() {
        let long = format!(r#"{{"analysis_id":5,"find":"{}"}}"#, "x".repeat(201));
        for bad in [r#"{}"#, r#"{"analysis_id":"5"}"#, r#"{"analysis_id":"../keys"}"#, r#"{"path":"/etc/hosts"}"#, r#"{"analysis_id":-1}"#,
                    r#"{"analysis_id":5,"find":7}"#, r#"{"analysis_id":5,"find":"a\nb"}"#, "{\"analysis_id\":5,\"find\":\"a\u{202E}b\"}", long.as_str()] {
            let error = parse_tool_call("read_evidence", bad).unwrap_err();
            assert!(!error.contains("unknown tool"), "{bad}: {error}");
        }
    }

    #[test]
    fn read_evidence_has_its_tool_name() {
        assert_eq!(tool_name_of(&evidence(5, 0, None)), "read_evidence");
    }
}

#[cfg(test)]
mod saved_card_number_tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn the_saved_analysis_keeps_the_number_of_its_evidence_file() {
        let request = AgentEvent::ToolRequest { id: "c1".into(), name: TOOL_NAME.into(), path: "/Apps/X/app".into(), content: None, scopes: vec![], auto: false, outside: false, always: false, replaces: None };
        let summary = json!({"subject": {"name": "app"}, "statistics": {"findings": 2}, "analysis_id": 77});
        let mut recorder = AnalysisRecorder::new();
        assert_eq!(recorder.observe(&ui_event(request)), None);
        let saved = recorder.observe(&ui_event(AgentEvent::ToolDone { id: "c1".into(), name: TOOL_NAME.into(), summary })).expect("a saved analysis");
        assert_eq!(saved.card["analysis_id"], json!(77), "{}", saved.card);
    }
}
