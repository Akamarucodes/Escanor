/* REA analysis overlay: a live card shown while an analysis runs, then a success or failure screen.
   Everything on it comes from real events: REA's own `rea_progress` lines and the tool's real result.
   No percentage is shown, because REA's `completed/total` counts belong to one phase, not to the whole run.
   State is plain data, the functions return a new state, and the card is built with createElement and
   textContent only (no HTML strings are ever parsed), so text from REA can never become markup. */

var MAX_LINES = 6;
var MAX_MESSAGE = 80;
var MAX_ERROR = 200;

export function elapsedLabel(ms) {
  if (typeof ms !== "number" || !isFinite(ms) || ms < 0) return "0:00";
  var total = Math.floor(ms / 1000);
  var h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
  function two(n) { return (n < 10 ? "0" : "") + n; }
  return h > 0 ? h + ":" + two(m) + ":" + two(s) : m + ":" + two(s);
}

export function progressLine(pr) {
  var p = pr || {};
  var phase = String(p.phase || "").replace(/_/g, " ").trim().toUpperCase() || "WORKING";
  var line = phase;
  if (typeof p.total === "number" && p.total > 0) line += " " + (p.completed || 0) + "/" + p.total;
  var msg = String(p.message || "").trim().slice(0, MAX_MESSAGE);
  if (msg) line += " · " + msg;
  return line;
}

export function overlayStart(folder, nowMs) {
  return { status: "running", folder: String(folder || ""), startedMs: nowMs, endedMs: null, lines: [], events: 0, seq: -1, terminal: false, hasEvidence: false, error: "", lastLine: "" };
}

function copy(state, changes) {
  var out = {};
  Object.keys(state).forEach(function (k) { out[k] = state[k]; });
  Object.keys(changes).forEach(function (k) { out[k] = changes[k]; });
  return out;
}

export function overlayProgress(state, pr) {
  if (!state || state.status !== "running") return state;
  if (typeof pr !== "object" || pr === null) return state;
  var hasSeq = typeof pr.sequence === "number";
  if (hasSeq && pr.sequence <= state.seq) return state;
  var lines = state.lines.concat([progressLine(pr)]).slice(-MAX_LINES);
  return copy(state, { lines: lines, events: state.events + 1, seq: hasSeq ? pr.sequence : state.seq, terminal: state.terminal || pr.terminal === true });
}

export function overlayDone(state, summary, nowMs) {
  if (!state || state.status !== "running") return state;
  var has = !!(summary && Array.isArray(summary.rows) && summary.rows.length > 0);
  return copy(state, { status: "done", endedMs: nowMs, hasEvidence: has });
}

export function overlayFail(state, error, nowMs) {
  if (!state || state.status !== "running") return state;
  var text = String(error === undefined || error === null || error === "" ? "unknown error" : error).slice(0, MAX_ERROR);
  return copy(state, { status: "failed", endedMs: nowMs, error: text, lastLine: state.lines.length ? state.lines[state.lines.length - 1] : "" });
}

function subjectOf(folder) {
  var parts = String(folder || "").split("/").filter(Boolean);
  return parts.length ? parts[parts.length - 1] : "";
}

export function overlayView(state, nowMs) {
  var end = state.endedMs === null || state.endedMs === undefined ? nowMs : state.endedMs;
  var view = { tone: "running", headline: "ANALYZING WITH REA", subject: subjectOf(state.folder), elapsed: elapsedLabel(end - state.startedMs), lines: state.lines.slice(), notes: [] };
  if (state.status === "done") {
    view.tone = "ok";
    view.headline = "ANALYSIS FINISHED";
    view.notes.push(state.events + (state.events === 1 ? " progress event" : " progress events") + " from REA");
    if (state.hasEvidence) view.notes.push("REA's evidence is shown below.");
  } else if (state.status === "failed") {
    view.tone = "fail";
    view.headline = "ANALYSIS FAILED";
    view.notes.push("Error: " + state.error);
    if (state.lastLine) view.notes.push("Last step: " + state.lastLine);
  }
  return view;
}

export function renderOverlay(box, state, nowMs, doc) {
  var d = doc || document;
  var v = overlayView(state, nowMs);
  function node(tag, cls, text) {
    var n = d.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  box.textContent = "";
  box.className = "overlay " + v.tone;
  var head = node("div", "ov-head");
  head.appendChild(node("span", "ov-title", v.headline));
  head.appendChild(node("span", "ov-time", v.elapsed));
  box.appendChild(head);
  box.appendChild(node("div", "ov-subject", v.subject));
  if (v.tone === "running") {
    var bar = node("progress", "ov-bar");
    bar.setAttribute("aria-label", "REA is working");
    box.appendChild(bar);
  }
  if (v.lines.length) {
    var ul = node("ul", "ov-lines");
    v.lines.forEach(function (l) { ul.appendChild(node("li", "ov-line", l)); });
    box.appendChild(ul);
  }
  v.notes.forEach(function (n) { box.appendChild(node("div", "ov-note", n)); });
  return box;
}
