/* Voice panel: pick the voice, preview it, switch automatic speaking on or off, and show the voice's credit line.
   State is plain data computed from what the `list_voices` command returns; the panel is built with createElement
   and textContent only (no HTML strings are ever parsed), so a voice name or credit can never become markup.
   This file only builds the panel. Clicks and the commands they trigger are wired in main.js. */

var MAX_NAME = 40;

function text(s) {
  return String(s === undefined || s === null ? "" : s);
}

export function panelState(list, opts) {
  var o = typeof opts === "object" && opts !== null ? opts : {};
  var voices = [];
  var selectedId = "", credit = "", canPreview = false;
  if (Array.isArray(list)) {
    list.forEach(function (v) {
      if (typeof v !== "object" || v === null) return;
      if (typeof v.id !== "string" || v.id === "") return;
      var installed = v.installed === true;
      var selected = v.selected === true;
      var name = text(v.name || v.id).slice(0, MAX_NAME);
      voices.push({ id: v.id, label: installed ? name : name + " (not installed)", installed: installed, selected: selected, disabled: !installed });
      if (selected && selectedId === "") {
        selectedId = v.id;
        credit = text(v.credit);
        canPreview = installed;
      }
    });
  }
  return { voices: voices, selectedId: selectedId, credit: credit, canPreview: canPreview, speakOn: o.speakOn === true, speaking: o.speaking === true };
}

export function renderVoicePanel(box, state, doc) {
  var d = doc || document;
  function node(tag, cls, content) {
    var n = d.createElement(tag);
    if (cls) n.className = cls;
    if (content !== undefined) n.textContent = content;
    return n;
  }
  box.textContent = "";
  box.className = "voicepanel";

  var row = node("div", "vp-row");
  row.appendChild(node("span", "vp-label", "Voice"));
  var select = node("select", "vp-select");
  select.setAttribute("aria-label", "Voice");
  state.voices.forEach(function (v) {
    var option = node("option", "", v.label);
    option.value = v.id;
    option.selected = v.selected;
    option.disabled = v.disabled;
    select.appendChild(option);
  });
  row.appendChild(select);
  var preview = node("button", "vp-preview", state.speaking ? "Stop" : "Preview");
  preview.setAttribute("type", "button");
  preview.disabled = state.speaking ? false : !state.canPreview;
  row.appendChild(preview);
  box.appendChild(row);

  var auto = node("label", "vp-switch");
  var check = node("input", "vp-auto");
  check.setAttribute("type", "checkbox");
  check.checked = state.speakOn === true;
  auto.appendChild(check);
  auto.appendChild(node("span", "", "Speak replies"));
  box.appendChild(auto);

  if (state.credit) box.appendChild(node("div", "vp-credit", state.credit));
  return box;
}
