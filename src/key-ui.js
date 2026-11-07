/* Gemini API key panel (P11): shows whether a key is saved, lets the user paste a new one or remove it.
   State is plain data; the panel is built with createElement and textContent only (no HTML strings are ever parsed).
   The key itself never passes through this file: main.js reads it from the input when Save is clicked, sends it to the
   save_api_key command and clears the input. This file only builds the panel. */

var MAX_TEXT = 300;

function text(s) {
  return String(s === undefined || s === null ? "" : s).slice(0, MAX_TEXT);
}

export function keyState(saved, run) {
  var r = typeof run === "object" && run !== null ? run : {};
  return { saved: saved === true, busy: r.busy === true, error: text(r.error), notice: text(r.notice) };
}

export function renderKeyPanel(box, state, doc) {
  var d = doc || document;
  function node(tag, cls, content) {
    var n = d.createElement(tag);
    if (cls) n.className = cls;
    if (content !== undefined) n.textContent = content;
    return n;
  }
  box.textContent = "";
  box.className = "keypanel";

  box.appendChild(node("div", "kp-status", state.saved ? "A key is saved." : "No key saved yet."));

  var row = node("div", "kp-row");
  var input = node("input", "kp-input");
  input.setAttribute("type", "password");
  input.setAttribute("autocomplete", "off");
  input.setAttribute("spellcheck", "false");
  input.setAttribute("aria-label", "Gemini API key");
  input.setAttribute("placeholder", "Paste your key here");
  input.disabled = state.busy;
  row.appendChild(input);
  var save = node("button", "kp-save", state.saved ? "Replace key" : "Save key");
  save.setAttribute("type", "button");
  save.disabled = state.busy;
  row.appendChild(save);
  if (state.saved) {
    var remove = node("button", "kp-remove", "Remove key");
    remove.setAttribute("type", "button");
    remove.disabled = state.busy;
    row.appendChild(remove);
  }
  box.appendChild(row);

  box.appendChild(node("div", "kp-hint", "Get a free key at aistudio.google.com/apikey. It is kept in your Mac's Keychain, never in a file or in the app's chats."));
  if (state.notice) box.appendChild(node("div", "kp-notice", state.notice));
  if (state.error) {
    var err = node("div", "kp-error", state.error);
    err.setAttribute("role", "alert");
    box.appendChild(err);
  }
  return box;
}
