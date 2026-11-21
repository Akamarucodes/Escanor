/* API key panel (P11, P13): shows which provider is chosen, whether its key is saved, and lets the user paste a new key or remove it.
   State is plain data; the panel is built with createElement and textContent only (no HTML strings are ever parsed).
   The key itself never passes through this file: main.js reads it from the input when Save is clicked, sends it to the
   save_api_key command and clears the input. This file only builds the panel. */

var MAX_TEXT = 300;

function text(s) {
  return String(s === undefined || s === null ? "" : s).slice(0, MAX_TEXT);
}

var MAX_PROVIDERS = 8;

/* The provider list comes from the app (list_providers). Entries without a text id and label are ignored. */
function cleanProviders(list) {
  var out = [];
  if (!Array.isArray(list)) return out;
  for (var i = 0; i < list.length && out.length < MAX_PROVIDERS; i++) {
    var p = list[i];
    if (typeof p !== "object" || p === null) continue;
    if (typeof p.id !== "string" || typeof p.label !== "string" || p.id === "" || p.label === "") continue;
    out.push({ id: p.id.slice(0, 64), label: p.label.slice(0, 100), hint: text(p.key_hint), selected: p.selected === true, saved: p.key_saved === true });
  }
  return out;
}

var MAX_WORKSPACE = 100;

/* The optional workspace ID field (only some providers have one): whether to show it and the saved value. */
function cleanWorkspace(workspace) {
  var w = typeof workspace === "object" && workspace !== null ? workspace : {};
  var v = w.value;
  return { offered: w.offered === true, value: typeof v === "string" ? v.slice(0, MAX_WORKSPACE) : "" };
}

export function keyState(saved, run, providers, workspace) {
  var r = typeof run === "object" && run !== null ? run : {};
  return { saved: saved === true, busy: r.busy === true, error: text(r.error), notice: text(r.notice), providers: cleanProviders(providers), workspace: cleanWorkspace(workspace) };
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

  var providers = state.providers || [];
  var current = null;
  for (var i = 0; i < providers.length; i++) if (providers[i].selected) { current = providers[i]; break; }
  if (!current && providers.length > 0) current = providers[0];
  if (current) {
    var picker = node("select", "kp-provider");
    picker.setAttribute("aria-label", "Provider");
    picker.disabled = state.busy;
    for (var j = 0; j < providers.length; j++) {
      var opt = node("option", "kp-option", providers[j].label + (providers[j].saved ? " - key saved" : ""));
      opt.setAttribute("value", providers[j].id);
      opt.selected = providers[j] === current;
      picker.appendChild(opt);
    }
    box.appendChild(picker);
  }

  box.appendChild(node("div", "kp-status", state.saved ? "A key is saved." : "No key saved yet."));

  var row = node("div", "kp-row");
  var input = node("input", "kp-input");
  input.setAttribute("type", "password");
  input.setAttribute("autocomplete", "off");
  input.setAttribute("spellcheck", "false");
  input.setAttribute("aria-label", current ? current.label + " API key" : "API key");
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

  box.appendChild(node("div", "kp-hint", current && current.hint ? current.hint : "The key is kept in your Mac's Keychain, never in a file or in the app's chats."));
  var ws = state.workspace || { offered: false, value: "" };
  if (ws.offered) {
    box.appendChild(node("div", "kp-label", "Workspace ID (optional)"));
    var wsRow = node("div", "kp-row");
    var wsInput = node("input", "kp-workspace");
    wsInput.setAttribute("type", "text");
    wsInput.setAttribute("autocomplete", "off");
    wsInput.setAttribute("spellcheck", "false");
    wsInput.setAttribute("aria-label", (current ? current.label : "Provider") + " workspace ID");
    wsInput.setAttribute("placeholder", "Leave empty unless your key needs it");
    wsInput.setAttribute("value", ws.value);
    wsInput.disabled = state.busy;
    wsRow.appendChild(wsInput);
    var wsSave = node("button", "kp-ws-save", "Save workspace ID");
    wsSave.setAttribute("type", "button");
    wsSave.disabled = state.busy;
    wsRow.appendChild(wsSave);
    box.appendChild(wsRow);
    box.appendChild(node("div", "kp-hint", "Only needed if your key is a personal or service account key that is not tied to a workspace. Keys created inside a workspace work without it."));
  }
  if (state.notice) box.appendChild(node("div", "kp-notice", state.notice));
  if (state.error) {
    var err = node("div", "kp-error", state.error);
    err.setAttribute("role", "alert");
    box.appendChild(err);
  }
  return box;
}
