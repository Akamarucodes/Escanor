import { createApprovalCard } from "./approval-ctl.js";
import { createPersona } from "./persona-ctl.js";
import { createInstructions } from "./instructions-ctl.js";
import { addReplyNote, chipCard, evidenceCard, testResultCard } from "./cards-ui.js";
import { createWelcome } from "./welcome.js";
import { bindShortcuts } from "./shortcuts.js";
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
import { createDrafts } from "./drafts.js";
import { createChats } from "./chats-ctl.js";
import { createBackupController } from "./backup-ctl.js";
import { createChatTextController } from "./chat-text.js";
import { createRun } from "./run-ctl.js";
import { createSender } from "./send-ctl.js";
import { drawMessages, actionRow, openEditor, markReading } from "./msgs-ui.js";
import { createLoop } from "./loop-ctl.js";
import { Orb } from "./orb-engine.js";
import { createMapView } from "./map-engine.js";
import { createStopButton } from "./stop-ctl.js";
import { isSendKey } from "./composer.js";
import { createModal } from "./modal.js";
import { createPictureView } from "./picture-view.js";
import { createFocusKeeper } from "./keep-focus.js";
import { createMap } from "./map-ctl.js";
import { actionRows, renderActions } from "./actions-ui.js";
import { createActionLog } from "./actions-ctl.js";
import { permissionView, renderPermissions } from "./perm-ui.js";
import { createPermissions } from "./perm-ctl.js";
import { createMemory } from "./memory-ctl.js";
import { memoryView, renderMemory } from "./memory-ui.js";
import { createRecorder } from "./mic.js";
import { createMicController } from "./mic-ctl.js";
import { OUTPUT_RATE, openLiveAudio } from "./live-audio.js";
import { createPlayer } from "./live-play.js";
import { createLive } from "./live-ctl.js";
import { createLiveChat } from "./live-chat.js";
import { followScroll } from "./follow.js";

(function () {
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
  var voiceFocus = createFocusKeeper($("voiceBox"), document);
  var voiceCtl = createVoiceController({
    invoke: function (c, a) { return a === undefined ? T.invoke(c) : T.invoke(c, a); },
    render: function (state) { voiceFocus(function () { renderVoicePanel($("voiceBox"), state, document); }); },
    store: { read: readSpeakOn, write: saveSpeakOn },
    master: function () { return personaCtl.master(); },
    showCredit: function (host, text) { addReplyNote(document, $("scroll"), host, text); },
    onSpeakError: function (m) {
      setStatus("VOICE ERROR: " + m);
      setTimeout(function () { if (!busy) setStatus(""); }, 5000);
    },
    log: function (m, e) { console.error(m, e); },
    onReading: function () { markReading($("msgs"), voiceCtl.reading()); },
    onNothingToRead: function () { setStatus("NOTHING TO READ ALOUD IN THIS REPLY"); setTimeout(function () { if (!busy) setStatus(""); }, 5000); },
    onCanSpeak: function (yes) { document.body.classList.toggle("can-speak", yes); }
  });
  function loadVoices() { return voiceCtl.load(); }
  function stopSpeech() { voiceCtl.stop(); }
  /* ================= API key (P11, P13): the provider is picked and its key pasted in Settings; the key is kept in a private file (keystore.rs). The logic is in key-ctl.js ================= */
  var keyFocus = createFocusKeeper($("keyBox"), document);
  var keyCtl = createKeyController({
    invoke: function (c, a) { return a === undefined ? T.invoke(c) : T.invoke(c, a); },
    box: function () { return $("keyBox"); },
    render: function (state) { keyFocus(function () { renderKeyPanel($("keyBox"), state, document); }); },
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
  var setupFocus = createFocusKeeper($("setupBox"), document);
  var setupCtl = createSetupController({
    invoke: function (c, a) { return a === undefined ? T.invoke(c) : T.invoke(c, a); },
    channel: function () { return new window.__TAURI__.core.Channel(); },
    render: function (state) { setupFocus(function () { renderSetupPanel($("setupBox"), state, document); }); },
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
    doc: document, history: $("history"), tabbar: $("tabbar"), search: $("histSearch"),
    busy: function () { return busy; },
    setBusy: function (on) { busy = on; },
    view: function () { return view; },
    setView: function (v) { setView(v); },
    renderMessages: function () { renderMsgs(); },
    closeRail: function () { $("app").classList.remove("open"); },
    focusInput: function () { $("input").focus(); },
    setStatus: setStatus,
    log: function (m, e) { console.error(m, e); },
    stopSpeech: stopSpeech
  });
  /* Settings > Chat backup: the logic is in backup-ctl.js, the reading and writing in backup.rs */
  createBackupController({
    download: $("chatBackupSave"), restore: $("chatBackupRestore"), input: $("chatBackupFile"), status: $("chatBackupStatus"),
    invoke: function (c, a) { return T.invoke(c, a); }, busy: function () { return busy; },
    reload: chatsCtl.load, now: function () { return new Date(); },
    log: function (m, e) { console.error(m, e); }
  });
  /* Settings > This chat: the chat you are in as a Markdown file (chat-text.js); the app or the browser version writes it */
  var chatTextCtl = createChatTextController({
    button: $("chatTextSave"), status: $("chatTextStatus"), chat: function () { return chatsCtl.current(); },
    invoke: function (c, a) { return T.invoke(c, a); }, busy: function () { return busy; }, now: function () { return new Date(); },
    log: function (m, e) { console.error(m, e); }
  });
  function chipEl(label, done) { return chipCard(document, label, done); }
  function testResultEl(v) { return testResultCard(document, v); }
  function approvalEl(req) {
    return createApprovalCard({ req: req, doc: document, invoke: function (c, a) { return a === undefined ? T.invoke(c) : T.invoke(c, a); }, focusInput: function () { $("input").focus(); } });
  }
  function evidenceEl(ev) { return evidenceCard(document, ev); }
  /* The opening line of an empty chat: the logic is in welcome.js. */
  function pageStorage() { try { return window.localStorage; } catch (e) { return null; } }
  var welcome = createWelcome({ el: $("welcome"), storage: pageStorage(), now: function () { return new Date(); }, master: function () { return $("personaMaster").checked; } });
  function redrawWelcome() { var c = chatsCtl.current(); if (c && !c.msgs.length) welcome.show(c.id); }
  /* P235: while a reply arrives the chat follows it, unless the reader has scrolled up */
  var follow = followScroll($("scroll"), $("toEnd"), function () { $("input").focus(); });
  /* The message list: drawing the messages is in msgs-ui.js; the class that moves the composer down and the scroll stay here. */
  function renderMsgs(keepEditor) {
    var c = chatsCtl.current(), box = $("msgs");
    drawMessages({ doc: document, box: box, msgs: c.msgs, chipEl: chipEl, testResultEl: testResultEl, evidenceEl: evidenceEl, renderMarkdown: renderMarkdown, actions: busy ? null : msgActions, keepEditor: keepEditor === true, tools: msgTools });
    drafts.show(c.id);
    $("viewChat").classList.toggle("chatting", c.msgs.length > 0);
    /* P236: keepEditor is the redraw for a line saved by Live: a reader who scrolled up keeps the place */
    if (keepEditor === true) follow(false); else follow(true);
    if (!c.msgs.length) welcome.show(c.id);
  }
  function setView(v) {
    view = v;
    $("viewChat").classList.toggle("on", v === "chat"); $("viewMap").classList.toggle("on", v === "map");
    $("navChat").setAttribute("aria-current", v === "chat" ? "page" : "false"); $("navMap").setAttribute("aria-current", v === "map" ? "page" : "false");
    if (v === "map") { mapCtl.open(); }
    if (v === "chat") sizeInput(); /* P245: a chat that changed behind the map was measured while hidden */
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
  createPictureView({ doc: document, box: $("msgs"), background: $("app"), fallback: $("input"), Observer: window.MutationObserver });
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
     in the composer for the user to read, change and send. It is never sent automatically. The logic is in mic-ctl.js. */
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
    live: function () { return liveCtl.state() !== "off"; },
    invoke: function (c, a) { return a === undefined ? T.invoke(c) : T.invoke(c, a); },
    button: {
      setPressed: function (on) { $("mic").setAttribute("aria-pressed", on ? "true" : "false"); },
      setDisabled: function (off) { $("mic").disabled = off; }
    },
    hold: function () { return drafts.hold(); },
    composer: {
      read: function () { return $("input").value; },
      put: function (text) { $("input").value = text; $("input").dispatchEvent(new Event("input")); $("input").focus(); }
    },
    log: function (m, e) { console.error(m, e); },
    later: function (fn) { setTimeout(fn, 500); }
  });
  $("mic").addEventListener("click", function () { micCtl.click(); });

  /* ================= Skills map ================= */
  var mapCanvas = $("mapCanvas");

  /* The graph, the selection, the detail panel, the mouse and the keyboard live in map-ctl.js; the physics and the drawing live in map-engine.js and read the graph from it. */
  var mapCtl = createMap({
    canvas: mapCanvas, detail: $("detail"), doc: document,
    invoke: function (c, a) { return a === undefined ? T.invoke(c) : T.invoke(c, a); },
    now: function () { return performance.now(); },
    random: function () { return Math.random(); },
    onGraph: function () { mapView.resetScale(); },
    log: function (m, e) { console.error(m, e); }
  });
  var mapView = createMapView({
    canvas: mapCanvas,
    graph: function () { return mapCtl.graph(); },
    grabbed: function () { return mapCtl.grabbed(); },
    selected: function () { return mapCtl.selected(); },
    revealAt: function () { return mapCtl.revealAt(); },
    devicePixelRatio: function () { return window.devicePixelRatio; },
    random: function () { return Math.random(); }
  });

  /* ================= wiring ================= */
  /* ---- file upload: text files and pictures are read in the page, shown as chips, and sent inside the message. The logic is in attach-ctl.js. ---- */
  var attachCtl = createAttach({
    doc: document, tray: $("attachTray"), fileInput: $("fileInput"), button: $("attach"),
    busy: function () { return busy; },
    focusInput: function () { $("input").focus(); },
    loadImage: loadImage,
    log: function (m, e) { console.error(m, e); },
    page: document, input: $("input"), zone: $("app"),
    blocked: function () { return settingsModal.isOpen() || $("app").inert === true; },
    show: function () { if (view !== "chat") setView("chat"); },
    rename: function (f, name) { return new File([f], name, { type: f.type }); },
    later: function (fn, ms) { return setTimeout(fn, ms); }, cancel: function (id) { clearTimeout(id); }
  });
  /* Each chat keeps its own typed words and chosen files (P244) */
  function sizeInput() {
    var i = $("input"); i.style.height = "auto";
    if (i.value && i.scrollHeight) i.style.height = Math.min(i.scrollHeight, 140) + "px"; /* the hidden chat view measures 0 */
  }
  var drafts = createDrafts({ input: $("input"), attach: attachCtl, resize: sizeInput, has: function (id) { return chatsCtl.state().chats.some(function (c) { return c.id === id; }); } });
  /* Retry and Edit message (P181): the rules are in send-ctl.js, the buttons and the edit box in msgs-ui.js */
  var msgActions = { retry: function () { sender.retry(); toBox(); }, edit: editLast };
  /* Copy under a message (P199): false when the clipboard refuses, so the button does not show that it copied */
  function copyText(text) {
    return new Promise(function (resolve) { resolve(navigator.clipboard.writeText(text)); }).then(function () { return true; }, function (e) { console.error("copy failed", e); setStatus("COULD NOT COPY"); return false; });
  }
  msgActions.copy = function () { var c = chatsCtl.current(), m = c && c.msgs[c.msgs.length - 1]; return m && m.r !== "u" ? copyText(m.t) : false; };
  var msgTools = { copy: copyText, retry: msgActions.retry, edit: editLast };
  /* Read aloud under a reply (P202). The desktop app plays the voice itself, so Live or an open mic take would hear it as
     the person speaking (and Live would send it on): refused while either is going. */
  function readAloud(m, host) {
    if (!m) return;
    if (liveCtl.state() !== "off") { setStatus("END LIVE FIRST, THEN READ ALOUD"); return; }
    if (micCtl.state() === "starting" || micCtl.state() === "recording") { setStatus("STOP THE MIC FIRST, THEN READ ALOUD"); return; }
    /* the voice's credit goes under the reply once, however often it is read */
    voiceCtl.readAloud(m, m.t, host && !host.querySelector(".voice-note") ? host : null);
  }
  msgTools.read = readAloud;
  msgActions.read = readAloud;
  msgTools.reading = msgActions.reading = function () { return voiceCtl.reading(); };
  msgActions.lastReply = function () { var c = chatsCtl.current(), m = c && c.msgs[c.msgs.length - 1]; return m && m.r !== "u" ? m : null; };
  function toBox() { if (busy) $("input").focus(); } /* the pressed button is gone once an answer is being made */
  function editLast() {
    var c = chatsCtl.current();
    if (!c || busy) return;
    openEditor({ doc: document, box: $("msgs"), msgs: c.msgs, isSendKey: isSendKey, send: function (t) { if (busy) { setStatus("END LIVE FIRST, THEN SEND THE EDIT"); return; } sender.edit(t); toBox(); }, cancel: closeEditor, stale: function () { setStatus("NOT SENT: A NEWER QUESTION IS IN THE CHAT. COPY YOUR TEXT, THEN CANCEL"); } });
  }
  function closeEditor() { renderMsgs(); $("input").focus(); } /* the keyboard cursor goes back to the message box, not to the page */
  var sender = createSender({
    busy: function () { return busy; },
    setBusy: function (on) { busy = on; if (!on) chatsCtl.searchAgain(); },
    live: function () { return liveCtl.state() !== "off"; },
    attach: attachCtl,
    view: function () { return view; },
    setView: function (v) { setView(v); },
    chats: chatsCtl,
    setStatus: setStatus,
    clearActivity: clearOrbActivity,
    stopSpeech: stopSpeech,
    cancelMic: function () { micCtl.cancel(); },
    renderMessages: function () { renderMsgs(); chatsCtl.searchAgain(); },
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
          scrollToEnd: function (force) { follow(force === true); }
        },
        speech: { begin: function (host) { return voiceCtl.begin(host); } },
        save: r.save, release: r.release
      });
    },
    channel: function () { return new window.__TAURI__.core.Channel(); },
    chatAgent: function (a) { return window.__TAURI__.core.invoke("chat_agent", a); },
    stop: stopCtl,
    addActions: function (el, saved) { el.appendChild(actionRow(document, saved ? msgActions : { retry: msgActions.retry, edit: msgActions.edit })); follow(false); },
    log: function (m, e) { console.error(m, e); }
  });
  $("form").addEventListener("submit", function (e) { e.preventDefault(); send($("input").value); });
  $("input").addEventListener("keydown", function (e) { if (isSendKey(e)) { e.preventDefault(); send($("input").value); } });
  $("input").addEventListener("input", function () { this.style.height = "auto"; this.style.height = Math.min(this.scrollHeight, 140) + "px"; });
  /* Live voice (P123): talk with Google's Live API like a phone call; the microphone goes to Google while it is on, and what was said is saved into the chat. The logic is in live-ctl.js, the sound in live-audio.js and live-play.js, the connection and the key in live_cmd.rs. */
  var liveChat = createLiveChat({ chats: chatsCtl, invoke: function (c, a) { return T.invoke(c, a); }, render: function () { renderMsgs(true); }, setStatus: setStatus, log: function (m, e) { console.error(m, e); } });
  var liveCtl = createLive({
    invoke: function (c, a) { return a === undefined ? T.invoke(c) : T.invoke(c, a); },
    channel: function () { return new window.__TAURI__.core.Channel(); },
    openAudio: function (onBlock, onLost) {
      return openLiveAudio({
        getUserMedia: navigator.mediaDevices && navigator.mediaDevices.getUserMedia ? function (constraints) { return navigator.mediaDevices.getUserMedia(constraints); } : null,
        AudioContext: window.AudioContext || window.webkitAudioContext
      }, onBlock, onLost);
    },
    makePlayer: function (ctx, handlers) { return createPlayer({ ctx: ctx, rate: OUTPUT_RATE, lead: 0.06, onStart: handlers.onStart, onIdle: handlers.onIdle }); },
    world: world,
    setStatus: setStatus,
    button: { setPressed: function (on) { $("live").setAttribute("aria-pressed", on ? "true" : "false"); } },
    busy: function () { return busy; },
    /* Live redraws without Retry and Edit while it is on; they are added, not redrawn, so nothing on the page is lost (P190) */
    lock: function (on) { busy = on; var c = chatsCtl.current(); if (!on && c && c.msgs.some(function (m) { return m.r === "u"; }) && !$("msgs").querySelector(".msg-actions")) $("msgs").appendChild(actionRow(document, msgActions, c.msgs)); },
    chat: function () { return chatsCtl.current(); },
    addMessage: function (chatId, msg) { liveChat.add(chatId, msg); chatsCtl.searchAgain(); },
    autoTitle: function (c, text) { chatsCtl.autoTitle(c, text); },
    stopSpeech: stopSpeech,
    cancelMic: function () { micCtl.cancel(); },
    log: function (m, e) { console.error(m, e); }
  });
  $("live").addEventListener("click", function () { liveCtl.toggle(); });
  /* The activity log in Settings: the logic (only the newest answer is drawn) is in actions-ctl.js. */
  var actionsCtl = createActionLog({
    invoke: function (c, a) { return a === undefined ? T.invoke(c) : T.invoke(c, a); },
    render: function (list) { renderActions($("actionLog"), actionRows(list), document); },
    log: function (m, e) { console.error(m, e); }
  });
  function loadActions() { return actionsCtl.load(); }
  /* Settings > Permissions: saved Always allow folders (Revoke) and a Blocked switch per tool; the logic is in perm-ctl.js. */
  var permFocus = createFocusKeeper($("permBox"), document);
  var permCtl = createPermissions({
    invoke: function (c, a) { return a === undefined ? T.invoke(c) : T.invoke(c, a); },
    render: function (data) { permFocus(function () { renderPermissions($("permBox"), permissionView(data), { revoke: function (id) { return permCtl.revoke(id); }, block: function (tool, on) { return permCtl.setBlocked(tool, on); } }, document); }); },
    log: function (m, e) { console.error(m, e); }
  });
  /* Settings > What Escanor remembers: the saved facts, each can be forgotten (memory-ctl.js, memory-ui.js) */
  var memoryFocus = createFocusKeeper($("memoryBox"), document);
  var memoryCtl = createMemory({
    invoke: function (c, a) { return a === undefined ? T.invoke(c) : T.invoke(c, a); },
    render: function (data) { memoryFocus(function () { renderMemory($("memoryBox"), memoryView(data), { forget: function (id) { return memoryCtl.forget(id); } }, document); }); },
    log: function (m, e) { console.error(m, e); }
  });
  var personaCtl = createPersona({
    invoke: function (c, a) { return a === undefined ? T.invoke(c) : T.invoke(c, a); },
    box: { get: function () { return $("personaMaster").checked; }, set: function (on) { $("personaMaster").checked = on; } },
    log: function (m, e) { console.error(m, e); },
    tell: function (text) { var box = $("personaMaster").closest(".personabox"), n = box.querySelector(".kp-error") || box.appendChild(document.createElement("div")); n.className = "kp-error"; n.setAttribute("role", "alert"); n.textContent = text; }
  });
  $("personaMaster").addEventListener("change", function (ev) { personaCtl.change(ev.target.checked === true); });
  $("personaMaster").addEventListener("change", function () { redrawWelcome(); });
  /* Settings > Personality: how the person wants to be answered (instructions-ctl.js) */
  var instructionsCtl = createInstructions({
    invoke: function (c, a) { return a === undefined ? T.invoke(c) : T.invoke(c, a); },
    box: $("userInstructions"),
    tell: function (text, bad) { var n = $("instructionsStatus"); n.className = bad ? "kp-error" : "kp-hint"; n.textContent = text; },
    log: function (m, e) { console.error(m, e); },
    later: function (fn, ms) { return window.setTimeout(fn, ms); }, cancel: function (id) { window.clearTimeout(id); }
  });
  $("userInstructions").addEventListener("input", instructionsCtl.edited);
  $("userInstructions").addEventListener("change", instructionsCtl.flush);
  $("userName").value = welcome.name();
  $("userName").addEventListener("input", function () { welcome.setName($("userName").value); });
  // In a narrow window the sidebar (and its Settings button) is slid out of view and the sidebar toggle is shown instead: focus goes back to whichever is on screen.
  function settingsReturnTarget() { return getComputedStyle($("railToggle")).display !== "none" ? $("railToggle") : $("navSettings"); }
  var settingsModal = createModal({ dialog: $("settings"), background: $("app"), firstFocus: $("settingsClose"), returnFocus: settingsReturnTarget, onBackdrop: closeSettings });
  function openSettings() { settingsModal.open(); loadActions(); loadSetup(); keyCtl.load(); personaCtl.load(); instructionsCtl.load(); permCtl.load(); memoryCtl.load(); }
  function closeSettings() { settingsModal.close(); }
  $("navSettings").addEventListener("click", function () { openSettings(); chatTextCtl.clear(); $("app").classList.remove("open"); });
  $("settingsClose").addEventListener("click", function () { closeSettings(); });
  document.addEventListener("keydown", function (ev) {
    if (ev.key === "Escape" && settingsModal.isOpen()) { closeSettings(); }
    else if (ev.key === "Escape" && chatsCtl.isConfirming()) { chatsCtl.cancelConfirm(); }
  });
  $("newChat").addEventListener("click", function () { chatsCtl.newChat(); $("app").classList.remove("open"); });
  bindShortcuts({
    doc: document, mac: /Mac|iPhone|iPad/.test(navigator.platform),
    blocked: function () { return settingsModal.isOpen() || $("app").inert === true; }, /* inert: a dialog is open over the app (P229: also the picture view) */
    newChat: function () { chatsCtl.newChat(); $("app").classList.remove("open"); },
    search: function () {
      if (railIsNarrow()) $("app").classList.add("open"); else if ($("app").classList.contains("rail-collapsed")) toggleRail($("app"), $("brandToggle"), railStorage(), false);
      $("histSearch").focus();
    },
    /* P237: what Escape is meant for before it is meant for Stop: a delete question, the Skills map, an Allow card nobody has answered */
    escapeTaken: function () { return chatsCtl.isConfirming() || $("viewMap").classList.contains("on") || !!$("msgs").querySelector(".approval button:not([disabled])"); },
    stop: function () { var b = $("stop"); if (b.hidden || b.disabled) return false; b.click(); return true; },
  });
  $("navChat").addEventListener("click", function () { setView("chat"); $("app").classList.remove("open"); });
  $("navMap").addEventListener("click", function () { setView("map"); $("app").classList.remove("open"); });
  function railStorage() { try { return window.localStorage; } catch (e) { return null; } }
  function railIsNarrow() { try { return window.matchMedia("(max-width: 760px)").matches; } catch (e) { return false; } }
  applyRail($("app"), $("brandToggle"), readCollapsed(railStorage()));
  $("brandToggle").addEventListener("click", function () { toggleRail($("app"), $("brandToggle"), railStorage(), railIsNarrow()); });
  $("railToggle").addEventListener("click", function () { toggleRail($("app"), $("brandToggle"), railStorage(), true); });
  Array.prototype.forEach.call(document.querySelectorAll("#chips .chip"), function (b) { b.addEventListener("click", function () { sender.send(b.textContent, { keepDraft: true }); }); });

  /* The animation loop: a frame for the orb (or the map), the typed status line and the brand orb. The logic is in loop-ctl.js. */
  var loopCtl = createLoop({
    now: function () { return performance.now(); },
    raf: function (fn) { return requestAnimationFrame(fn); },
    view: function () { return view; },
    orbFrame: function (dt, now) { orb.frame(dt, now); },
    mapFrame: function (dt, now) { mapView.frame(dt, now); },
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
  personaCtl.load().then(redrawWelcome);
})();
