import { createApprovalCard } from "./approval-ctl.js";
import { createPersona } from "./persona-ctl.js";
import { addReplyNote, chipCard, evidenceCard, testResultCard } from "./cards-ui.js";
import { renderMarkdown } from "./markdown.js";
import { createLinkCopy } from "./link-ctl.js";
import { renderOverlay } from "./overlay.js";
import { renderVoicePanel } from "./voice-ui.js";
import { createVoiceController } from "./voice-ctl.js";
import { renderSetupPanel } from "./setup-ui.js";
import { createSetupController } from "./setup-ctl.js";
import { renderKeyPanel } from "./key-ui.js";
import { createKeyController } from "./key-ctl.js";
import { armReveal } from "./reveal.js";
import { applyRail, readCollapsed, toggleRail } from "./rail.js";
import { loadImage } from "./image.js";
import { createAttach } from "./attach-ctl.js";
import { createChats } from "./chats-ctl.js";
import { createRun } from "./run-ctl.js";
import { createSender } from "./send-ctl.js";
import { drawMessages } from "./msgs-ui.js";
import { createLoop } from "./loop-ctl.js";
import { Orb, coreState, drawCore } from "./orb-engine.js";
import { createStopButton } from "./stop-ctl.js";
import { isSendKey } from "./composer.js";
import { createModal } from "./modal.js";
import { createMap } from "./map-ctl.js";
import { actionRows, renderActions } from "./actions-ui.js";
import { createActionLog } from "./actions-ctl.js";
import { permissionView, renderPermissions } from "./perm-ui.js";
import { createPermissions } from "./perm-ctl.js";
import { createRecorder } from "./mic.js";
import { createMicController } from "./mic-ctl.js";

(function () {
  var TAU = Math.PI * 2;
  var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  function $(id) { return document.getElementById(id); }

  /* ================= Orb: the drawing code is in orb-engine.js (the core, the tool diamond, the Orb); main.js shares the mode and the settings with it ================= */
  var world = { mode: "idle" };
  var orbEnv = { world: world, reduce: reduce, devicePixelRatio: function () { return window.devicePixelRatio; } };
  var orb = new Orb($("orb"), false, orbEnv);
  var brand = new Orb($("brandOrb"), true, orbEnv);

  /* typed status line under the orb */
  var status = { text: "", t0: 0 };
  function setStatus(txt) { status.text = txt || ""; status.t0 = performance.now(); if (!txt) $("status").textContent = ""; }

  /* ================= Chats ================= */
  var busy = false, view = "chat";
  var T = window.__TAURI__.core;

  /* ================= Voice (P9): Piper speaks replies; the panel in Settings picks the voice. The logic is in voice-ctl.js ================= */
  function readSpeakOn() { try { return localStorage.getItem("escanor.speakReplies") === "1"; } catch (e) { return false; } }
  function saveSpeakOn(on) { try { localStorage.setItem("escanor.speakReplies", on ? "1" : "0"); } catch (e) { /* the switch still works until the app restarts */ } }
  var voiceCtl = createVoiceController({
    invoke: function (c, a) { return a === undefined ? T.invoke(c) : T.invoke(c, a); },
    render: function (state) { renderVoicePanel($("voiceBox"), state, document); },
    store: { read: readSpeakOn, write: saveSpeakOn },
    master: function () { return personaCtl.master(); },
    showCredit: function (host, text) { addReplyNote(document, $("scroll"), host, text); },
    onSpeakError: function (m) {
      setStatus("VOICE ERROR: " + m);
      setTimeout(function () { if (!busy) setStatus(""); }, 5000);
    },
    log: function (m, e) { console.error(m, e); }
  });
  function loadVoices() { return voiceCtl.load(); }
  function stopSpeech() { voiceCtl.stop(); }
  function speakReply(text, host) { return voiceCtl.speak(text, host); }
  /* ================= API key (P11, P13): the provider is picked and its key pasted in Settings; the key is kept in a private file (keystore.rs). The logic is in key-ctl.js ================= */
  var keyCtl = createKeyController({
    invoke: function (c, a) { return a === undefined ? T.invoke(c) : T.invoke(c, a); },
    box: function () { return $("keyBox"); },
    render: function (state) { renderKeyPanel($("keyBox"), state, document); },
    log: function (m, e) { console.error(m, e); }
  });
  $("keyBox").addEventListener("click", function (ev) {
    if (ev.target.className === "kp-save") keyCtl.save();
    else if (ev.target.className === "kp-remove") keyCtl.remove();
    else if (ev.target.className === "kp-ws-save") keyCtl.saveWorkspace();
  });
  $("keyBox").addEventListener("change", function (ev) {
    if (ev.target.className === "kp-provider") keyCtl.choose(ev.target.value);
  });
  $("keyBox").addEventListener("keydown", function (ev) {
    if (ev.key === "Enter" && ev.target.className === "kp-input") { ev.preventDefault(); keyCtl.save(); }
    else if (ev.key === "Enter" && ev.target.className === "kp-workspace") { ev.preventDefault(); keyCtl.saveWorkspace(); }
  });
  /* ================= Voice setup (P11): installs what the voice needs on a machine that does not have it yet. The logic is in setup-ctl.js ================= */
  var setupCtl = createSetupController({
    invoke: function (c, a) { return a === undefined ? T.invoke(c) : T.invoke(c, a); },
    channel: function () { return new window.__TAURI__.core.Channel(); },
    render: function (state) { renderSetupPanel($("setupBox"), state, document); },
    onInstalled: function () { return loadVoices(); },
    log: function (m, e) { console.error(m, e); }
  });
  function loadSetup() { return setupCtl.load(); }
  $("setupBox").addEventListener("click", function (ev) {
    if (ev.target.className === "sp-install") setupCtl.run();
  });
  $("voiceBox").addEventListener("change", function (ev) {
    var t = ev.target;
    if (t.className === "vp-select") voiceCtl.choose(t.value);
    else if (t.className === "vp-auto") voiceCtl.setAuto(t.checked);
  });
  $("voiceBox").addEventListener("click", function (ev) {
    if (ev.target.className !== "vp-preview") return;
    voiceCtl.preview();
  });
  /* ================= Chats: the open chats, the tabs and the history list. The logic is in chats-ctl.js ================= */
  var chatsCtl = createChats({
    invoke: function (c, a) { return a === undefined ? T.invoke(c) : T.invoke(c, a); },
    doc: document, history: $("history"), tabbar: $("tabbar"),
    busy: function () { return busy; },
    setBusy: function (on) { busy = on; },
    view: function () { return view; },
    setView: function (v) { setView(v); },
    renderMessages: function () { renderMsgs(); },
    closeRail: function () { $("app").classList.remove("open"); },
    focusInput: function () { $("input").focus(); },
    setStatus: setStatus,
    log: function (m, e) { console.error(m, e); }
  });
  function chipEl(label, done) { return chipCard(document, label, done); }
  function testResultEl(v) { return testResultCard(document, v); }
  function approvalEl(req) {
    return createApprovalCard({ req: req, doc: document, invoke: function (c, a) { return a === undefined ? T.invoke(c) : T.invoke(c, a); } });
  }
  function evidenceEl(ev) { return evidenceCard(document, ev); }
  /* The message list: drawing the messages is in msgs-ui.js; the class that moves the composer down and the scroll stay here. */
  function renderMsgs() {
    var c = chatsCtl.current(), box = $("msgs");
    drawMessages({ doc: document, box: box, msgs: c.msgs, chipEl: chipEl, testResultEl: testResultEl, evidenceEl: evidenceEl, renderMarkdown: renderMarkdown });
    $("viewChat").classList.toggle("chatting", c.msgs.length > 0);
    $("scroll").scrollTop = $("scroll").scrollHeight;
  }
  function setView(v) {
    view = v;
    $("viewChat").classList.toggle("on", v === "chat"); $("viewMap").classList.toggle("on", v === "map");
    $("navChat").setAttribute("aria-current", v === "chat" ? "page" : "false"); $("navMap").setAttribute("aria-current", v === "map" ? "page" : "false");
    if (v === "map") { mapCtl.open(); }
    chatsCtl.renderRail(); chatsCtl.renderTabs();
  }

  /* While an answer is being made, Stop takes the place of Send. The logic is in stop-ctl.js. */
  var stopCtl = createStopButton({
    stop: $("stop"), send: $("send"), doc: document,
    invoke: function (c) { return T.invoke(c); },
    setStatus: setStatus,
    focusInput: function () { $("input").focus(); },
    log: function (m, e) { console.error(m, e); }
  });

  /* Sending a message: the checks, the lock, the saved message, the reply box and the start of the run. The logic is in send-ctl.js (the sender is built in the wiring section below). */
  function send(text) { return sender.send(text); }

  /* links never open here; the Copy button next to one puts its address on the clipboard (link-ctl.js) */
  var copyLink = createLinkCopy({
    clipboard: navigator.clipboard,
    setTimeout: function (fn, ms) { return setTimeout(fn, ms); }, clearTimeout: function (id) { clearTimeout(id); }
  });
  $("msgs").addEventListener("click", function (e) {
    var a = e.target && e.target.closest ? e.target.closest("a") : null;
    if (a) e.preventDefault();
    copyLink(e.target);
  });

  /* a new message or a mic take starts from a clean orb: no tool diamond and no status text */
  function clearOrbActivity() {
    orb.clearTool(performance.now()); setStatus("");
  }

  /* ================= Mic input (P11) ================= */
  /* Click the mic, speak, click it again (or just pause): the take becomes text through the transcribe_audio command (Whisper) and is put
     in the composer for the user to read, change and send. Nothing is sent automatically. The logic is in mic-ctl.js. */
  var micCtl = createMicController({
    makeRecorder: function (onLimit, onEnd) {
      return createRecorder({
        getUserMedia: navigator.mediaDevices && navigator.mediaDevices.getUserMedia ? function (constraints) { return navigator.mediaDevices.getUserMedia(constraints); } : null,
        AudioContext: window.AudioContext || window.webkitAudioContext
      }, onLimit, onEnd);
    },
    world: world,
    busy: function () { return busy; },
    setStatus: setStatus,
    clearActivity: clearOrbActivity,
    stopSpeech: stopSpeech,
    invoke: function (c, a) { return a === undefined ? T.invoke(c) : T.invoke(c, a); },
    button: {
      setPressed: function (on) { $("mic").setAttribute("aria-pressed", on ? "true" : "false"); },
      setDisabled: function (off) { $("mic").disabled = off; }
    },
    composer: {
      read: function () { return $("input").value; },
      put: function (text) { $("input").value = text; $("input").dispatchEvent(new Event("input")); $("input").focus(); }
    },
    log: function (m, e) { console.error(m, e); }
  });
  $("mic").addEventListener("click", function () { micCtl.click(); });

  /* ================= Skills map ================= */
  var COLORS = { pkg: [207, 233, 255], skill: [180, 186, 196], proj: [242, 184, 75], file: [201, 149, 79], int: [255, 255, 255], tool: [122, 162, 247], leaf: [160, 200, 235] };
  var KIND_LABEL = { pkg: "Saved analysis", skill: "Skill", proj: "Project", file: "Project file", int: "Connection", tool: "Tool", leaf: "Finding" };
  var mapCanvas = $("mapCanvas"), mctx = mapCanvas.getContext("2d");
  var mapState = coreState(), mdpr = 1, mw = 0, mh = 0;

  /* The graph, the selection, the detail panel, the mouse and the keyboard live in map-ctl.js; the physics and the drawing below read the graph from it. */
  var mapCtl = createMap({
    canvas: mapCanvas, detail: $("detail"), doc: document,
    invoke: function (c, a) { return a === undefined ? T.invoke(c) : T.invoke(c, a); },
    now: function () { return performance.now(); },
    random: function () { return Math.random(); },
    onGraph: function () { UNIT = 1; },
    log: function (m, e) { console.error(m, e); }
  });
  var UNIT = 1; /* px per layout unit, set from canvas size */
  function layoutUnits() {
    var G = mapCtl.graph(), u = Math.min(mw, mh) * 0.30; if (!u) return;
    if (u !== UNIT) {
      var k = u / UNIT;
      G.nodes.forEach(function (nd) { nd.x *= k; nd.y *= k; nd.hx *= k; nd.hy *= k; nd.vx *= k; nd.vy *= k; });
      G.links.forEach(function (l) { l.rest = null; });
      UNIT = u;
    }
    G.links.forEach(function (l) { if (!l.rest) { var a = G.nodes[l.a], b = G.nodes[l.b]; l.rest = Math.hypot(b.hx - a.hx, b.hy - a.hy); } });
  }
  function stepPhysics(dt) {
    var G = mapCtl.graph(), held = mapCtl.grabbed(), N = G.nodes, n = N.length, i, j, REP = 5500 * (UNIT * UNIT) / 22500;
    dt = Math.min(dt, 0.033);
    for (i = 0; i < n; i++) for (j = i + 1; j < n; j++) {
      var a = N[i], b = N[j], dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy;
      if (d2 < 1) { dx = Math.random() - 0.5; dy = Math.random() - 0.5; d2 = dx * dx + dy * dy + 0.01; }
      var d = Math.sqrt(d2), minD = a.r + b.r + 14, f = REP / d2 + (d < minD ? (minD - d) * 60 : 0), fx = dx / d * f, fy = dy / d * f;
      if (i !== 0 && i !== held) { a.vx -= fx * dt; a.vy -= fy * dt; }
      if (j !== held) { b.vx += fx * dt; b.vy += fy * dt; }
    }
    G.links.forEach(function (l) {
      var a = N[l.a], b = N[l.b], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 0.0001, s = (d - l.rest) * 9, fx = dx / d * s, fy = dy / d * s;
      if (l.a !== 0 && l.a !== held) { a.vx += fx * dt; a.vy += fy * dt; }
      if (l.b !== held) { b.vx -= fx * dt; b.vy -= fy * dt; }
    });
    var damp = Math.exp(-5 * dt);
    for (i = 1; i < n; i++) {
      var nd = N[i]; if (i === held) continue;
      nd.vx += (nd.hx - nd.x) * 4 * dt; nd.vy += (nd.hy - nd.y) * 4 * dt;
      nd.vx *= damp; nd.vy *= damp;
      var sp = Math.hypot(nd.vx, nd.vy), mx = 1500; if (sp > mx) { nd.vx = nd.vx / sp * mx; nd.vy = nd.vy / sp * mx; }
      nd.x += nd.vx * dt; nd.y += nd.vy * dt;
    }
  }
  function smooth(x) { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); }
  function mapFrame(dt, now) {
    var G = mapCtl.graph(), picked = mapCtl.selected(), cw = mapCanvas.clientWidth, ch = mapCanvas.clientHeight; if (!cw || !ch) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (cw !== mw || ch !== mh || dpr !== mdpr) { mw = cw; mh = ch; mdpr = dpr; mapCanvas.width = Math.round(cw * dpr); mapCanvas.height = Math.round(ch * dpr); }
    layoutUnits();
    stepPhysics(dt);
    var c = mctx, cx = cw / 2, cy = ch / 2, t = (now - mapCtl.revealAt()) / 1000;
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, cw, ch);
    c.globalCompositeOperation = "source-over";
    var N = G.nodes, i;
    N.forEach(function (nd) { nd.scale = smooth((t - nd.rev) / 0.22); });
    G.links.forEach(function (l) {
      var a = N[l.a], b = N[l.b], s = Math.min(a.scale, b.scale); if (s <= 0.01) return;
      var x1 = cx + a.x, y1 = cy + a.y, x2 = cx + b.x, y2 = cy + b.y, dx = x2 - x1, dy = y2 - y1, bend = l.bend + Math.sin(now / 2800 + l.ph) * 0.03;
      c.strokeStyle = "rgba(190,215,235," + (0.3 * s).toFixed(3) + ")"; c.lineWidth = 1.2; c.setLineDash([]);
      c.beginPath(); c.moveTo(x1, y1); c.quadraticCurveTo((x1 + x2) / 2 + dy * bend, (y1 + y2) / 2 - dx * bend, x2, y2); c.stroke();
    });
    c.save(); c.translate(cx, cy); drawCore(c, mapState, Math.min(cw, ch) * 0.085 * smooth(t / 0.3), 0.22, 1, dt, 1); c.restore();
    for (i = 1; i < N.length; i++) {
      var nd = N[i]; if (nd.scale <= 0.01) continue;
      var col = COLORS[nd.k] || [255, 255, 255], rad = nd.r * nd.scale, x = cx + nd.x, y = cy + nd.y, sel = i === picked;
      c.globalCompositeOperation = "lighter";
      var halo = c.createRadialGradient(x, y, 0, x, y, rad * 2.6);
      halo.addColorStop(0, "rgba(" + col[0] + "," + col[1] + "," + col[2] + "," + ((sel ? 0.4 : 0.2) * nd.scale).toFixed(3) + ")"); halo.addColorStop(1, "rgba(255,255,255,0)");
      c.fillStyle = halo; c.beginPath(); c.arc(x, y, rad * 2.6, 0, TAU); c.fill();
      c.globalCompositeOperation = "source-over";
      c.fillStyle = "rgba(" + col[0] + "," + col[1] + "," + col[2] + "," + (0.75 * nd.scale).toFixed(3) + ")";
      c.beginPath(); c.arc(x, y, rad, 0, TAU); c.fill();
      if (sel) { c.strokeStyle = "rgba(143,216,255,0.9)"; c.lineWidth = 1.5; c.beginPath(); c.arc(x, y, rad + 4, 0, TAU); c.stroke(); }
      if (nd.scale > 0.4) {
        var big = nd.k === "pkg" || nd.k === "proj" || nd.k === "int";
        c.font = (big ? "600 11px " : "10px ") + "'IBM Plex Sans', system-ui, sans-serif"; c.textAlign = "center";
        c.fillStyle = big ? "rgba(235,245,255," + (0.85 * nd.scale).toFixed(3) + ")" : "rgba(190,205,220," + (0.7 * nd.scale).toFixed(3) + ")";
        c.fillText(nd.label, x, y - rad - 7);
      }
    }
    c.fillStyle = "rgba(235,245,255," + (0.8 * smooth(t / 0.3)).toFixed(3) + ")"; c.font = "600 12px 'IBM Plex Sans', system-ui, sans-serif"; c.textAlign = "center";
    c.fillText("Escanor", cx, cy + Math.min(cw, ch) * 0.085 * 1.5 + 14);
  }

  /* ================= wiring ================= */
  /* ---- file upload: text files and pictures are read in the page, shown as chips, and sent inside the message. The logic is in attach-ctl.js. ---- */
  var attachCtl = createAttach({
    doc: document, tray: $("attachTray"), fileInput: $("fileInput"), button: $("attach"),
    busy: function () { return busy; },
    focusInput: function () { $("input").focus(); },
    loadImage: loadImage,
    log: function (m, e) { console.error(m, e); }
  });
  var sender = createSender({
    busy: function () { return busy; },
    setBusy: function (on) { busy = on; },
    attach: attachCtl,
    view: function () { return view; },
    setView: function (v) { setView(v); },
    chats: chatsCtl,
    setStatus: setStatus,
    clearActivity: clearOrbActivity,
    stopSpeech: stopSpeech,
    cancelMic: function () { micCtl.cancel(); },
    renderMessages: function () { renderMsgs(); },
    invoke: function (c, a) { return T.invoke(c, a); },
    composer: { clear: function () { $("input").value = ""; $("input").style.height = "auto"; } },
    doc: document,
    msgs: $("msgs"),
    world: world,
    makeRun: function (r) {
      return createRun({
        el: r.el, body: r.body, doc: document, now: function () { return performance.now(); },
        timers: { setInterval: function (fn, ms) { return setInterval(fn, ms); }, clearInterval: function (id) { clearInterval(id); } },
        world: world, setStatus: setStatus, orb: orb,
        ui: {
          approvalEl: approvalEl, chipEl: chipEl, testResultEl: testResultEl, evidenceEl: evidenceEl,
          overlayEl: function () { return document.createElement("div"); },
          drawOverlay: renderOverlay,
          renderMarkdown: renderMarkdown,
          scrollToEnd: function () { var scr = $("scroll"); scr.scrollTop = scr.scrollHeight; }
        },
        speech: { isOn: function () { return voiceCtl.isOn(); }, speak: speakReply },
        save: r.save, release: r.release
      });
    },
    channel: function () { return new window.__TAURI__.core.Channel(); },
    chatAgent: function (a) { return window.__TAURI__.core.invoke("chat_agent", a); },
    stop: stopCtl,
    log: function (m, e) { console.error(m, e); }
  });
  $("form").addEventListener("submit", function (e) { e.preventDefault(); send($("input").value); });
  $("input").addEventListener("keydown", function (e) { if (isSendKey(e)) { e.preventDefault(); send($("input").value); } });
  $("input").addEventListener("input", function () { this.style.height = "auto"; this.style.height = Math.min(this.scrollHeight, 140) + "px"; });
  /* The activity log in Settings: the logic (only the newest answer is drawn) is in actions-ctl.js. */
  var actionsCtl = createActionLog({
    invoke: function (c, a) { return a === undefined ? T.invoke(c) : T.invoke(c, a); },
    render: function (list) { renderActions($("actionLog"), actionRows(list), document); },
    log: function (m, e) { console.error(m, e); }
  });
  function loadActions() { return actionsCtl.load(); }
  /* Settings > Permissions: saved Always allow folders (Revoke) and a Blocked switch per tool; the logic is in perm-ctl.js. */
  var permCtl = createPermissions({
    invoke: function (c, a) { return a === undefined ? T.invoke(c) : T.invoke(c, a); },
    render: function (data) { renderPermissions($("permBox"), permissionView(data), { revoke: function (id) { return permCtl.revoke(id); }, block: function (tool, on) { return permCtl.setBlocked(tool, on); } }, document); },
    log: function (m, e) { console.error(m, e); }
  });
  var personaCtl = createPersona({
    invoke: function (c, a) { return a === undefined ? T.invoke(c) : T.invoke(c, a); },
    box: { get: function () { return $("personaMaster").checked; }, set: function (on) { $("personaMaster").checked = on; } },
    log: function (m, e) { console.error(m, e); }
  });
  $("personaMaster").addEventListener("change", function (ev) { personaCtl.change(ev.target.checked === true); });
  // In a narrow window the sidebar (and its Settings button) is slid out of view and the sidebar toggle is shown instead: focus goes back to whichever is on screen.
  function settingsReturnTarget() { return getComputedStyle($("railToggle")).display !== "none" ? $("railToggle") : $("navSettings"); }
  var settingsModal = createModal({ dialog: $("settings"), background: $("app"), firstFocus: $("settingsClose"), returnFocus: settingsReturnTarget });
  function openSettings() { settingsModal.open(); loadActions(); loadSetup(); keyCtl.load(); personaCtl.load(); permCtl.load(); }
  function closeSettings() { settingsModal.close(); }
  $("navSettings").addEventListener("click", function () { openSettings(); $("app").classList.remove("open"); });
  $("settingsClose").addEventListener("click", function () { closeSettings(); });
  $("settings").addEventListener("click", function (ev) { if (ev.target === $("settings")) closeSettings(); });
  document.addEventListener("keydown", function (ev) {
    if (ev.key === "Escape" && settingsModal.isOpen()) { closeSettings(); }
    else if (ev.key === "Escape" && chatsCtl.isConfirming()) { chatsCtl.cancelConfirm(); }
  });
  $("newChat").addEventListener("click", function () { chatsCtl.newChat(); $("app").classList.remove("open"); });
  $("navChat").addEventListener("click", function () { setView("chat"); $("app").classList.remove("open"); });
  $("navMap").addEventListener("click", function () { setView("map"); $("app").classList.remove("open"); });
  function railStorage() { try { return window.localStorage; } catch (e) { return null; } }
  function railIsNarrow() { try { return window.matchMedia("(max-width: 760px)").matches; } catch (e) { return false; } }
  applyRail($("app"), $("brandToggle"), readCollapsed(railStorage()));
  $("brandToggle").addEventListener("click", function () { toggleRail($("app"), $("brandToggle"), railStorage(), railIsNarrow()); });
  $("railToggle").addEventListener("click", function () { toggleRail($("app"), $("brandToggle"), railStorage(), true); });
  Array.prototype.forEach.call(document.querySelectorAll("#chips .chip"), function (b) { b.addEventListener("click", function () { send(b.textContent); }); });

  /* The animation loop: a frame for the orb (or the map), the typed status line and the brand orb. The logic is in loop-ctl.js. */
  var loopCtl = createLoop({
    now: function () { return performance.now(); },
    raf: function (fn) { return requestAnimationFrame(fn); },
    view: function () { return view; },
    orbFrame: function (dt, now) { orb.frame(dt, now); },
    mapFrame: mapFrame,
    brandFrame: function (dt, now) { brand.frame(dt, now); },
    status: {
      read: function () { return status; },
      shown: function () { return $("status").textContent; },
      show: function (text) { $("status").textContent = text; }
    },
    log: function (m, e) { console.error(m, e); }
  });
  /* ================= Opening (P11): Rust shows this window after the splash window; the app then fades in ================= */
  function revealEnv() {
    var ev = window.__TAURI__ && window.__TAURI__.event;
    return {
      setTimeout: function (fn, ms) { return window.setTimeout(fn, ms); },
      clearTimeout: function (t) { window.clearTimeout(t); },
      listen: (ev && typeof ev.listen === "function") ? function (name, fn) { return window.__TAURI__.event.listen(name, fn); } : undefined,
    };
  }
  try { armReveal(document.body, revealEnv()); } catch (e) { console.error("reveal failed", e); document.body.classList.remove("waiting"); }

  setStatus("");
  mapCtl.showDetail(0);
  loopCtl.start();
  loadVoices();
  chatsCtl.load().then(function () { return chatsCtl.startFresh(); });
})();
