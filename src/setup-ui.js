/* Voice setup panel (P11): shows what the voice needs (environment, Piper, Whisper, voices, Whisper model), lets the
   user install what is missing, and shows progress. State is plain data computed from what `voice_setup_status`
   returns plus the current run; the panel is built with createElement and textContent only (no HTML strings are ever
   parsed). This file only builds the panel. Clicks and the commands they trigger are wired in main.js. */

var MAX_LABEL = 80;
var MAX_LINE = 300;

function text(s, max) {
  return String(s === undefined || s === null ? "" : s).slice(0, max);
}

export function setupState(view, run) {
  var v = typeof view === "object" && view !== null ? view : {};
  var r = typeof run === "object" && run !== null ? run : {};
  var parts = [];
  if (Array.isArray(v.parts)) {
    v.parts.forEach(function (p) {
      if (typeof p !== "object" || p === null) return;
      if (typeof p.label !== "string" || p.label === "") return;
      parts.push({ label: text(p.label, MAX_LABEL), installed: p.installed === true });
    });
  }
  var complete = v.complete === true;
  var running = r.running === true;
  return {
    complete: complete,
    parts: parts,
    running: running,
    canInstall: parts.length > 0 && !complete && !running,
    line: text(r.line, MAX_LINE),
    error: text(r.error, MAX_LINE),
  };
}

export function renderSetupPanel(box, state, doc) {
  var d = doc || document;
  function node(tag, cls, content) {
    var n = d.createElement(tag);
    if (cls) n.className = cls;
    if (content !== undefined) n.textContent = content;
    return n;
  }
  box.textContent = "";
  box.className = "setuppanel";

  state.parts.forEach(function (p) {
    var row = node("div", "sp-part");
    row.appendChild(node("span", "sp-mark" + (p.installed ? " ok" : " missing"), p.installed ? "Installed" : "Missing"));
    row.appendChild(node("span", "sp-label", p.label));
    box.appendChild(row);
  });

  if (state.complete) {
    box.appendChild(node("div", "sp-note", "Voice input and output are ready."));
  } else if (state.parts.length > 0) {
    var button = node("button", "sp-install", state.running ? "Installing..." : "Install voice components");
    button.setAttribute("type", "button");
    button.disabled = state.running || !state.canInstall;
    box.appendChild(button);
  }

  if (state.line) box.appendChild(node("div", "sp-line", state.line));
  if (state.error) {
    var err = node("div", "sp-error", state.error);
    err.setAttribute("role", "alert");
    box.appendChild(err);
  }
  return box;
}
