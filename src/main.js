import { ANALYZE, toolLabel, doneLabel, statusFor, approvalView, testView, savedEvidence, messageParts, mapTree, analysisDetail } from "./tools-ui.js";
import { renderMarkdown } from "./markdown.js";
import { overlayStart, overlayProgress, overlayDone, overlayFail, renderOverlay } from "./overlay.js";
import { panelState, renderVoicePanel } from "./voice-ui.js";
import { setupState, renderSetupPanel } from "./setup-ui.js";
import { keyState, renderKeyPanel } from "./key-ui.js";
import { armReveal } from "./reveal.js";
import { applyRail, readCollapsed, toggleRail } from "./rail.js";
import { loadImage } from "./image.js";
import { readAttachment, addPending, formatMessage, splitMessage, buildHistory, chipText, titleSource, ACCEPT } from "./attach.js";
import { afterDelete } from "./chat-state.js";
import { actionRows, renderActions } from "./actions-ui.js";
import { createRecorder, judgeTake, encodeWav, bytesToBase64, explainMicError, explainTranscribeError, joinTranscript, TARGET_RATE, normalizePeak, describeTake, describeLevels } from "./mic.js";

(function () {
  var TAU = Math.PI * 2;
  var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  function $(id) { return document.getElementById(id); }

  /* ================= Orb engine (ported from Elfie's overlay, recoloured blue) ================= */
  var PHI = (1 + Math.sqrt(5)) / 2;
  var VERTS = [[-1, PHI, 0], [1, PHI, 0], [-1, -PHI, 0], [1, -PHI, 0], [0, -1, PHI], [0, 1, PHI], [0, -1, -PHI], [0, 1, -PHI], [PHI, 0, -1], [PHI, 0, 1], [-PHI, 0, -1], [-PHI, 0, 1]].map(function (v) {
    var l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l];
  });
  var EDGES = [[0,1],[0,5],[0,7],[0,10],[0,11],[1,5],[1,7],[1,8],[1,9],[2,3],[2,4],[2,6],[2,10],[2,11],[3,4],[3,6],[3,8],[3,9],[4,5],[4,9],[4,11],[5,9],[5,11],[6,7],[6,8],[6,10],[7,8],[7,10],[8,9],[10,11]];
  function rotatePoint(p, ax, ay, az) {
    var x = p[0], y = p[1], z = p[2];
    var y1 = y * Math.cos(ax) - z * Math.sin(ax), z1 = y * Math.sin(ax) + z * Math.cos(ax);
    var x2 = x * Math.cos(ay) + z1 * Math.sin(ay), z2 = -x * Math.sin(ay) + z1 * Math.cos(ay);
    return [x2 * Math.cos(az) - y1 * Math.sin(az), x2 * Math.sin(az) + y1 * Math.cos(az), z2];
  }
  function project(p, scale, dist) { var f = dist / (dist - p[2]); return [p[0] * f * scale, p[1] * f * scale]; }

  function coreState() { return { rx: Math.random() * 10, ry: Math.random() * 10, rz: Math.random() * 10, r1: 0, r2: Math.PI / 3, parts: [], t: 0 }; }
  function drawRing(ctx, radius, rot, squash, color, dash, width) {
    ctx.save(); ctx.rotate(rot); ctx.scale(1, squash); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash);
    ctx.beginPath(); ctx.ellipse(0, 0, radius, radius, 0, 0, TAU); ctx.stroke(); ctx.restore();
  }
  function drawCore(ctx, S, baseR, level, spin, dt, alpha) {
    if (alpha <= 0.01 || baseR <= 0.5) return;
    var f = dt * 60;
    S.t += dt;
    var coreR = baseR * 0.20 * (1 + level * 0.5);
    ctx.save();
    ctx.globalAlpha = Math.min(1, alpha);
    ctx.globalCompositeOperation = "lighter";
    var i, rayCount = 14;
    for (i = 0; i < rayCount; i++) {
      var a = (i / rayCount) * TAU + S.t * 0.05 * spin;
      var len = baseR * (1.25 + 0.5 * Math.sin(S.t * 1.3 + i)) * (0.55 + level * 0.9);
      var g = ctx.createLinearGradient(0, 0, Math.cos(a) * len, Math.sin(a) * len);
      g.addColorStop(0, "rgba(200,232,255,0.5)"); g.addColorStop(1, "rgba(200,232,255,0)");
      ctx.strokeStyle = g; ctx.lineWidth = 1 + level;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * len, Math.sin(a) * len); ctx.stroke();
    }
    S.r1 += (0.006 + level * 0.012) * spin * f;
    S.r2 -= (0.004 + level * 0.009) * spin * f;
    drawRing(ctx, baseR * (0.88 + level * 0.3), S.r1, 0.34, "rgba(165,218,255,0.55)", [18, 9, 4, 9], 3.2);
    drawRing(ctx, baseR * (0.98 + level * 0.38), S.r2, 0.55, "rgba(150,228,255,0.45)", [24, 7], 2.6);

    S.rx += (0.12 + level * 0.05) * dt * spin; S.ry += (0.18 + level * 0.08) * dt * spin; S.rz += (0.07 + level * 0.03) * dt * spin;
    var proj = VERTS.map(function (v) { return project(rotatePoint(v, S.rx, S.ry, S.rz), coreR * 2.4, 3); });
    ctx.strokeStyle = "rgba(235,246,255," + (0.55 + level * 0.3).toFixed(3) + ")";
    ctx.lineWidth = 1.1; ctx.setLineDash([]);
    for (i = 0; i < EDGES.length; i++) {
      var e = EDGES[i]; ctx.beginPath(); ctx.moveTo(proj[e[0]][0], proj[e[0]][1]); ctx.lineTo(proj[e[1]][0], proj[e[1]][1]); ctx.stroke();
    }
    var chance = (0.12 + level * 0.5) * f;
    if (Math.random() < chance) S.parts.push({ angle: Math.random() * TAU, speed: 0.35 + Math.random() * 0.9, r: 6 + Math.random() * 8, size: 0.8 + Math.random() * 1.8, life: 1, decay: 0.003 + Math.random() * 0.006 });
    for (i = S.parts.length - 1; i >= 0; i--) {
      var p = S.parts[i];
      p.r += p.speed * (1 + level * 2.2) * f; p.life -= p.decay * f;
      if (p.life <= 0 || p.r > baseR * 2.3) { S.parts.splice(i, 1); continue; }
      ctx.fillStyle = "rgba(215,240,255," + (p.life * 0.8).toFixed(3) + ")";
      ctx.beginPath(); ctx.arc(Math.cos(p.angle) * p.r, Math.sin(p.angle) * p.r, p.size, 0, TAU); ctx.fill();
    }
    var glowR = coreR * (2.1 + level * 1.6);
    var g2 = ctx.createRadialGradient(0, 0, 0, 0, 0, glowR);
    g2.addColorStop(0, "rgba(255,255,255,0.95)"); g2.addColorStop(0.25, "rgba(190,230,255,0.55)"); g2.addColorStop(1, "rgba(150,210,255,0)");
    ctx.fillStyle = g2; ctx.beginPath(); ctx.arc(0, 0, glowR, 0, TAU); ctx.fill();
    ctx.restore();
  }

  /* tool diamond: a rotated box with a vector icon, shown while a tool runs */
  var ICON = {
    search: function (c) { c.beginPath(); c.arc(-0.18, -0.18, 0.58, 0, TAU); c.stroke(); c.beginPath(); c.moveTo(0.24, 0.24); c.lineTo(0.82, 0.82); c.stroke(); },
    globe: function (c) { c.beginPath(); c.arc(0, 0, 0.82, 0, TAU); c.stroke(); c.beginPath(); c.moveTo(-0.82, 0); c.lineTo(0.82, 0); c.stroke(); c.beginPath(); c.ellipse(0, 0, 0.4, 0.82, 0, 0, TAU); c.stroke(); },
    camera: function (c) { c.beginPath(); c.moveTo(-0.85, -0.28); c.lineTo(-0.48, -0.28); c.lineTo(-0.32, -0.58); c.lineTo(0.32, -0.58); c.lineTo(0.48, -0.28); c.lineTo(0.85, -0.28); c.lineTo(0.85, 0.62); c.lineTo(-0.85, 0.62); c.closePath(); c.stroke(); c.beginPath(); c.arc(0, 0.16, 0.3, 0, TAU); c.stroke(); },
    eye: function (c) { c.beginPath(); c.moveTo(-0.9, 0); c.quadraticCurveTo(0, -0.74, 0.9, 0); c.quadraticCurveTo(0, 0.74, -0.9, 0); c.closePath(); c.stroke(); c.beginPath(); c.arc(0, 0, 0.25, 0, TAU); c.fill(); },
    terminal: function (c) { c.beginPath(); c.rect(-0.88, -0.66, 1.76, 1.32); c.stroke(); c.beginPath(); c.moveTo(-0.5, -0.22); c.lineTo(-0.14, 0.06); c.lineTo(-0.5, 0.34); c.stroke(); c.beginPath(); c.moveTo(0.08, 0.34); c.lineTo(0.56, 0.34); c.stroke(); },
    code: function (c) { c.beginPath(); c.moveTo(-0.3, -0.55); c.lineTo(-0.82, 0); c.lineTo(-0.3, 0.55); c.stroke(); c.beginPath(); c.moveTo(0.3, -0.55); c.lineTo(0.82, 0); c.lineTo(0.3, 0.55); c.stroke(); c.beginPath(); c.moveTo(0.14, -0.7); c.lineTo(-0.14, 0.7); c.stroke(); },
    sparkle: function (c) { c.beginPath(); c.moveTo(0, -0.95); c.quadraticCurveTo(0.13, -0.13, 0.95, 0); c.quadraticCurveTo(0.13, 0.13, 0, 0.95); c.quadraticCurveTo(-0.13, 0.13, -0.95, 0); c.quadraticCurveTo(-0.13, -0.13, 0, -0.95); c.fill(); },
    pencil: function (c) { c.beginPath(); c.moveTo(-0.78, 0.78); c.lineTo(-0.6, 0.18); c.lineTo(0.4, -0.82); c.lineTo(0.82, -0.4); c.lineTo(-0.18, 0.6); c.closePath(); c.stroke(); c.beginPath(); c.moveTo(-0.6, 0.18); c.lineTo(-0.18, 0.6); c.stroke(); },
    flask: function (c) { c.beginPath(); c.moveTo(-0.3, -0.8); c.lineTo(-0.3, -0.14); c.lineTo(-0.76, 0.64); c.quadraticCurveTo(-0.88, 0.86, -0.6, 0.86); c.lineTo(0.6, 0.86); c.quadraticCurveTo(0.88, 0.86, 0.76, 0.64); c.lineTo(0.3, -0.14); c.lineTo(0.3, -0.8); c.stroke(); c.beginPath(); c.moveTo(-0.48, -0.8); c.lineTo(0.48, -0.8); c.stroke(); },
    gear: function (c) { c.beginPath(); c.arc(0, 0, 0.5, 0, TAU); c.stroke(); for (var i = 0; i < 8; i++) { var a = i * Math.PI / 4; c.beginPath(); c.moveTo(Math.cos(a) * 0.56, Math.sin(a) * 0.56); c.lineTo(Math.cos(a) * 0.9, Math.sin(a) * 0.9); c.stroke(); } c.beginPath(); c.arc(0, 0, 0.17, 0, TAU); c.stroke(); }
  };
  var TOOL_PATTERNS = [
    [/screenshot|capture/, ICON.camera], [/search|find|lookup|inspect/, ICON.search], [/fetch|browse|url|http|web/, ICON.globe],
    [/trace|decompile|analy|code|symbol|reference/, ICON.code], [/test|check|verify/, ICON.flask], [/write|draft|edit|build|implement/, ICON.pencil],
    [/command|shell|exec/, ICON.terminal], [/see|vision|image/, ICON.eye], [/skill|forge|create|new/, ICON.sparkle]
  ];
  function iconFor(name) { for (var i = 0; i < TOOL_PATTERNS.length; i++) if (TOOL_PATTERNS[i][0].test(name)) return TOOL_PATTERNS[i][1]; return ICON.gear; }
  function drawToolDiamond(ctx, cue, W, H, now) {
    var inP = Math.min(1, (now - cue.t0) / 420), alpha = 1;
    if (cue.out) { var p = (now - cue.out) / 320; if (p >= 1) return false; alpha = 1 - p; }
    var size = Math.min(W, H) * 0.19, breath = 1 + Math.sin(now / 620) * 0.022, layers = 6;
    ctx.save(); ctx.translate(W / 2, H / 2); ctx.globalCompositeOperation = "source-over";
    ctx.save(); ctx.rotate(Math.PI / 4); ctx.scale(breath, breath); ctx.globalAlpha = alpha;
    ctx.fillStyle = "rgba(3,6,10,0.94)"; ctx.strokeStyle = "rgba(190,228,255,0.9)"; ctx.lineWidth = 2;
    var lh = size / layers, n = Math.ceil(inP * layers);
    for (var i = 0; i < n; i++) { var lp = Math.min(1, inP * layers - i), w = size * (0.25 + lp * 0.75); ctx.fillRect(-w / 2, -size / 2 + i * lh, w, lh + 0.6); }
    if (inP > 0.35) { ctx.globalAlpha = alpha * Math.min(1, (inP - 0.35) / 0.65); ctx.strokeRect(-size / 2, -size / 2, size, size); }
    ctx.restore();
    var ia = alpha * Math.max(0, (inP - 0.5) / 0.5);
    if (cue.swapAt) ia *= Math.min(1, (now - cue.swapAt) / 200);
    if (ia > 0.01) {
      ctx.globalAlpha = ia; ctx.strokeStyle = "#eaf4ff"; ctx.fillStyle = "#eaf4ff";
      var s = (size / Math.SQRT2) * 0.5 * 0.72;
      ctx.save(); ctx.scale(s, s); ctx.lineWidth = 0.15; ctx.lineCap = "round"; ctx.lineJoin = "round"; cue.icon(ctx); ctx.restore();
    }
    ctx.restore();
    return true;
  }

  var world = { mode: "idle" };
  function simProcessing(t) { var a = Math.sin(t * 5.2) * 0.5 + 0.5, b = Math.sin(t * 9.7 + 1.1) * 0.5 + 0.5; return 0.35 + 0.35 * a + 0.2 * b; }
  function simSpeaking(t) {
    var s1 = Math.sin(t * 15) * 0.5 + 0.5, s2 = Math.sin(t * 7.3 + 1.3) * 0.5 + 0.5, s3 = Math.sin(t * 3.1 + 2.7) * 0.5 + 0.5;
    var v = (s1 * 0.5 + s2 * 0.3 + s3 * 0.2) * (0.6 + 0.4 * Math.sin(t * 1.6));
    if ((t * 1.7) % 3 < 0.16) v *= 0.25;
    return Math.max(0, Math.min(1, v));
  }

  function Orb(canvas, fixed) {
    this.c = canvas; this.ctx = canvas.getContext("2d"); this.S = coreState(); this.fixed = !!fixed;
    this.open = 0; this.modeScale = 1; this.energy = 0; this.cue = null; this.w = 0; this.h = 0; this.dpr = 1;
  }
  Orb.prototype.setTool = function (name, now) {
    var icon = iconFor(name);
    if (this.cue && !this.cue.out) { if (this.cue.icon !== icon) { this.cue.icon = icon; this.cue.swapAt = now; } return; }
    this.cue = { icon: icon, t0: now, out: 0, swapAt: 0 };
  };
  Orb.prototype.clearTool = function (now) { if (this.cue && !this.cue.out) this.cue.out = now; };
  Orb.prototype.frame = function (dt, now) {
    var c = this.c, cw = c.clientWidth, ch = c.clientHeight;
    if (!cw || !ch) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (cw !== this.w || ch !== this.h || dpr !== this.dpr) { this.w = cw; this.h = ch; this.dpr = dpr; c.width = Math.round(cw * dpr); c.height = Math.round(ch * dpr); }
    var ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, cw, ch);
    var mode = this.fixed ? "idle" : world.mode, level = 0.2, spin = 1;
    if (mode === "processing") { level = simProcessing(this.S.t); spin = 2.4; }
    else if (mode === "speaking") { level = simSpeaking(this.S.t); spin = 1.5; }
    else if (mode === "listening") { level = 0.15 + 0.7 * simSpeaking(this.S.t); spin = 1.2; }
    else { level = 0.12 + 0.06 * Math.sin(this.S.t * 0.8); }
    this.modeScale += ((mode === "processing" ? 0.55 : 1) - this.modeScale) * 0.12;
    this.open += dt * 60;
    var p = Math.min(1, this.open / 34), os, oa;
    if (reduce) { os = 1; oa = 1; }
    else if (p < 0.7) { var k = p / 0.7; os = k * 1.18; oa = Math.min(1, k * 1.6); }
    else { var k2 = (p - 0.7) / 0.3; os = 1.18 - k2 * 0.18; oa = 1; }
    var baseR = Math.min(cw, ch) * 0.27 * Math.max(0.02, os) * this.modeScale;
    ctx.save(); ctx.translate(cw / 2, ch / 2);
    drawCore(ctx, this.S, baseR, level, spin, dt, oa);
    ctx.restore();
    if (this.cue && !drawToolDiamond(ctx, this.cue, cw, ch, now)) this.cue = null;
  };

  var orb = new Orb($("orb"), false);
  var brand = new Orb($("brandOrb"), true);

  /* typed status line under the orb */
  var status = { text: "", t0: 0 };
  function setStatus(txt) { status.text = txt || ""; status.t0 = performance.now(); if (!txt) $("status").textContent = ""; }

  /* ================= Chats ================= */
  var chats = [];
  var open = [], active = null, busy = false, view = "chat";
  var T = window.__TAURI__.core;

  /* ================= Voice (P9): Piper speaks replies; the panel in Settings picks the voice ================= */
  var voiceList = [];
  var speaking = false; /* stays false until playback is tracked for real (a later step), so the button always says Preview */
  function readSpeakOn() { try { return localStorage.getItem("escanor.speakReplies") === "1"; } catch (e) { return false; } }
  var speakOn = readSpeakOn();
  function saveSpeakOn() { try { localStorage.setItem("escanor.speakReplies", speakOn ? "1" : "0"); } catch (e) { /* the switch still works until the app restarts */ } }
  function drawVoice() { renderVoicePanel($("voiceBox"), panelState(voiceList, { speakOn: speakOn, speaking: speaking }), document); }
  function loadVoices() {
    return T.invoke("list_voices").then(function (list) { voiceList = list; drawVoice(); }).catch(function (e) { console.error("list_voices failed", e); });
  }
  function stopSpeech() { T.invoke("stop_speaking").catch(function (e) { console.error("stop_speaking failed", e); }); }
  function speakReply(text, host) {
    return T.invoke("speak", { text: text }).then(function (r) {
      if (r && r.spoken && host) {
        var note = document.createElement("div"); note.className = "voice-note"; note.textContent = r.credit; host.appendChild(note);
      }
    }).catch(function (e) {
      console.error("speak failed", e);
      setStatus("VOICE ERROR: " + String(e).slice(0, 80));
      setTimeout(function () { if (!busy) setStatus(""); }, 5000);
    });
  }
  /* ================= API key (P11, P13): the provider is picked and its key pasted in Settings; the key is kept in the macOS Keychain ================= */
  var keySaved = false;
  var keyProviders = [];
  var keyWorkspace = { offered: false, value: "" };
  var keyRun = { busy: false, error: "", notice: "" };
  function drawKey() { renderKeyPanel($("keyBox"), keyState(keySaved, keyRun, keyProviders, keyWorkspace), document); }
  function loadProviders() {
    return T.invoke("list_providers").then(function (list) {
      keyProviders = Array.isArray(list) ? list : [];
      drawKey();
    }).catch(function (e) { console.error("list_providers failed", e); });
  }
  function loadWorkspace() {
    return T.invoke("get_workspace_id").then(function (w) {
      keyWorkspace = typeof w === "object" && w !== null ? w : { offered: false, value: "" };
      drawKey();
    }).catch(function (e) { console.error("get_workspace_id failed", e); });
  }
  function loadKey() {
    return T.invoke("api_key_status").then(function (saved) { keySaved = saved === true; drawKey(); return loadProviders().then(loadWorkspace); }).catch(function (e) { console.error("api_key_status failed", e); });
  }
  function chooseProvider(id) {
    if (keyRun.busy) return;
    keyRun = { busy: true, error: "", notice: "" };
    drawKey();
    T.invoke("set_provider_choice", { id: id }).then(function () {
      keyRun = { busy: false, error: "", notice: "" };
      return loadKey();
    }).catch(function (e) {
      console.error("set_provider_choice failed", e);
      keyRun = { busy: false, error: String(e), notice: "" };
      return loadKey();
    });
  }
  function saveKey() {
    if (keyRun.busy) return;
    var field = $("keyBox").querySelector(".kp-input");
    var pasted = field ? field.value : "";
    keyRun = { busy: true, error: "", notice: "" };
    drawKey();
    T.invoke("save_api_key", { key: pasted }).then(function () {
      keyRun = { busy: false, error: "", notice: "Key saved." };
      return loadKey();
    }).catch(function (e) {
      console.error("save_api_key failed", e);
      keyRun = { busy: false, error: String(e), notice: "" };
      drawKey();
    });
    pasted = "";
  }
  function saveWorkspace() {
    if (keyRun.busy) return;
    var field = $("keyBox").querySelector(".kp-workspace");
    var typed = field ? field.value : "";
    keyRun = { busy: true, error: "", notice: "" };
    drawKey();
    T.invoke("set_workspace_id", { value: typed }).then(function () {
      keyRun = { busy: false, error: "", notice: typed.trim() === "" ? "Workspace ID cleared." : "Workspace ID saved." };
      return loadKey();
    }).catch(function (e) {
      console.error("set_workspace_id failed", e);
      keyRun = { busy: false, error: String(e), notice: "" };
      return loadKey();
    });
  }
  function removeKey() {
    if (keyRun.busy) return;
    keyRun = { busy: true, error: "", notice: "" };
    drawKey();
    T.invoke("remove_api_key").then(function () {
      keyRun = { busy: false, error: "", notice: "Key removed." };
      return loadKey();
    }).catch(function (e) {
      console.error("remove_api_key failed", e);
      keyRun = { busy: false, error: String(e), notice: "" };
      drawKey();
    });
  }
  $("keyBox").addEventListener("click", function (ev) {
    if (ev.target.className === "kp-save") saveKey();
    else if (ev.target.className === "kp-remove") removeKey();
    else if (ev.target.className === "kp-ws-save") saveWorkspace();
  });
  $("keyBox").addEventListener("change", function (ev) {
    if (ev.target.className === "kp-provider") chooseProvider(ev.target.value);
  });
  $("keyBox").addEventListener("keydown", function (ev) {
    if (ev.key === "Enter" && ev.target.className === "kp-input") { ev.preventDefault(); saveKey(); }
    else if (ev.key === "Enter" && ev.target.className === "kp-workspace") { ev.preventDefault(); saveWorkspace(); }
  });
  /* ================= Voice setup (P11): installs what the voice needs on a machine that does not have it yet ================= */
  var setupView = null;
  var setupRun = { running: false, line: "", error: "" };
  function drawSetup() { renderSetupPanel($("setupBox"), setupState(setupView, setupRun), document); }
  function loadSetup() {
    return T.invoke("voice_setup_status").then(function (v) { setupView = v; drawSetup(); }).catch(function (e) { console.error("voice_setup_status failed", e); });
  }
  function runSetup() {
    if (setupRun.running) return;
    setupRun = { running: true, line: "Starting...", error: "" };
    drawSetup();
    var progress = new window.__TAURI__.core.Channel();
    progress.onmessage = function (p) { setupRun.line = p.line; drawSetup(); };
    T.invoke("run_voice_setup", { onProgress: progress }).then(function () {
      setupRun = { running: false, line: "", error: "" };
      return loadSetup().then(function () { return loadVoices(); });
    }).catch(function (e) {
      console.error("run_voice_setup failed", e);
      setupRun = { running: false, line: "", error: String(e) };
      drawSetup();
      loadSetup();
    });
  }
  $("setupBox").addEventListener("click", function (ev) {
    if (ev.target.className === "sp-install") runSetup();
  });
  $("voiceBox").addEventListener("change", function (ev) {
    var t = ev.target;
    if (t.className === "vp-select") {
      T.invoke("set_voice_choice", { id: t.value }).then(function () { return loadVoices(); }).catch(function (e) { console.error("set_voice_choice failed", e); loadVoices(); });
    } else if (t.className === "vp-auto") {
      speakOn = t.checked === true; saveSpeakOn();
      if (!speakOn) stopSpeech();
      drawVoice();
    }
  });
  $("voiceBox").addEventListener("click", function (ev) {
    if (ev.target.className !== "vp-preview") return;
    var sel = voiceList.filter(function (v) { return v.selected; })[0];
    if (sel) speakReply((callMaster ? "Greetings, master. This is " : "Hello. This is ") + sel.name + ".", null);
  });
  function persistTabs() { T.invoke("set_tabs", { open: open, active: active }).catch(function (e) { console.error("set_tabs failed", e); }); }
  function byId(id) { for (var i = 0; i < chats.length; i++) if (chats[i].id === id) return chats[i]; }

  var confirmingDelete = null; /* id of the chat whose row currently asks "Delete this chat?" */
  function renderRail() {
    var ul = $("history"); ul.textContent = "";
    chats.forEach(function (c) {
      var li = document.createElement("li"); li.className = "hist-row";
      if (confirmingDelete === c.id) {
        var q = document.createElement("div"); q.className = "hist-confirm";
        var msg = document.createElement("span"); msg.textContent = "Delete this chat?";
        var yes = document.createElement("button"); yes.type = "button"; yes.className = "hist-confirm-yes"; yes.textContent = "Delete";
        var no = document.createElement("button"); no.type = "button"; no.className = "hist-confirm-no"; no.textContent = "Cancel";
        yes.addEventListener("click", function () { confirmingDelete = null; deleteChat(c.id); });
        no.addEventListener("click", function () { confirmingDelete = null; renderRail(); });
        q.appendChild(msg); q.appendChild(yes); q.appendChild(no); li.appendChild(q); ul.appendChild(li);
        return;
      }
      var b = document.createElement("button");
      b.type = "button"; b.textContent = c.title; if (c.id === active && view === "chat") b.setAttribute("aria-current", "true");
      b.addEventListener("click", function () { openChat(c.id); $("app").classList.remove("open"); });
      var d = document.createElement("button"); d.type = "button"; d.className = "hist-del"; d.textContent = "×";
      d.setAttribute("aria-label", "Delete " + c.title);
      d.addEventListener("click", function (ev) { ev.stopPropagation(); if (busy) return; confirmingDelete = c.id; renderRail(); });
      li.appendChild(b); li.appendChild(d); ul.appendChild(li);
    });
  }
  function deleteChat(id) {
    if (busy) return;
    T.invoke("delete_chat", { id: id }).then(function (found) {
      var r = afterDelete(chats, open, active, id);
      chats = r.chats; open = r.open; active = r.active;
      if (r.needNew) { renderRail(); renderTabs(); return newChat(); }
      refresh(); persistTabs();
    }).catch(function (e) { console.error("delete_chat failed", e); renderRail(); });
  }
  function renderTabs() {
    var bar = $("tabbar");
    Array.prototype.slice.call(bar.querySelectorAll(".tab,.plus")).forEach(function (n) { n.remove(); });
    open.forEach(function (id) {
      var c = byId(id), tab = document.createElement("div");
      tab.className = "tab"; tab.setAttribute("role", "tab"); tab.tabIndex = 0;
      tab.setAttribute("aria-selected", id === active && view === "chat" ? "true" : "false");
      var s = document.createElement("span"); s.className = "t"; s.textContent = c.title;
      var x = document.createElement("button"); x.className = "x"; x.type = "button"; x.setAttribute("aria-label", "Close " + c.title); x.textContent = "×";
      x.addEventListener("click", function (ev) { ev.stopPropagation(); closeTab(id); });
      tab.appendChild(s); tab.appendChild(x);
      tab.addEventListener("click", function () { openChat(id); });
      tab.addEventListener("keydown", function (ev) { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); openChat(id); } });
      bar.appendChild(tab);
    });
    var p = document.createElement("button"); p.className = "plus"; p.type = "button"; p.setAttribute("aria-label", "New tab"); p.textContent = "+";
    p.addEventListener("click", newChat); bar.appendChild(p);
  }
  function chipEl(label, done) {
    var d = document.createElement("div"); d.className = "tool" + (done ? " done" : "");
    var dot = document.createElement("span"); dot.className = "dot"; var b = document.createElement("b"); b.textContent = label;
    d.appendChild(dot); d.appendChild(b); return d;
  }
  function testResultEl(v) {
    var d = document.createElement("div"); d.className = "test-result " + (v.ok ? "pass" : "fail");
    var h = document.createElement("div"); h.className = "test-head"; h.textContent = v.headline; d.appendChild(h);
    if (v.output) { var pre = document.createElement("pre"); pre.className = "test-output"; pre.textContent = v.output; d.appendChild(pre); }
    if (v.note) { var n = document.createElement("div"); n.className = "test-note"; n.textContent = v.note; d.appendChild(n); }
    return d;
  }
  function approvalEl(req) {
    var d = document.createElement("div"); d.className = "approval";
    var view = approvalView(req);
    var t = document.createElement("div"); t.className = "approval-title"; t.textContent = view.title;
    var pa = document.createElement("code"); pa.className = "approval-path"; pa.textContent = view.path;
    var n = document.createElement("div"); n.className = "approval-note"; n.textContent = view.note;
    var body = null;
    if (view.content !== null) { body = document.createElement("pre"); body.className = "approval-content"; body.textContent = view.content; }
    var row = document.createElement("div"); row.className = "approval-actions";
    var allow = document.createElement("button"); allow.type = "button"; allow.className = "approval-allow"; allow.textContent = "Allow";
    var deny = document.createElement("button"); deny.type = "button"; deny.className = "approval-deny"; deny.textContent = "Deny";
    var state = document.createElement("span"); state.className = "approval-state";
    function answer(ok) {
      allow.disabled = true; deny.disabled = true;
      state.textContent = ok ? "Allowed." : "Denied.";
      T.invoke("approve_tool", { id: req.id, allow: ok }).then(function (found) {
        if (!found) state.textContent = "Nothing is waiting for this answer any more (it may have timed out).";
      }).catch(function (e) { state.textContent = "Could not send your answer: " + e; });
    }
    allow.addEventListener("click", function () { answer(true); });
    deny.addEventListener("click", function () { answer(false); });
    row.appendChild(allow); row.appendChild(deny); row.appendChild(state);
    d.appendChild(t); if (view.path) d.appendChild(pa); d.appendChild(n); if (body) d.appendChild(body); d.appendChild(row);
    return d;
  }
  function evidenceEl(ev) {
    var box = document.createElement("div"); box.className = "evidence";
    var h = document.createElement("header");
    var a = document.createElement("span"); a.textContent = "Evidence" + (ev.subject && ev.subject.name ? " · " + ev.subject.name : "");
    var b = document.createElement("span"); b.textContent = "REA" + (ev.confidence ? " · " + ev.confidence : "");
    h.appendChild(a); h.appendChild(b); box.appendChild(h);
    (ev.rows || []).forEach(function (r) {
      var row = document.createElement("div"); row.className = "ev-row";
      var k = document.createElement("span"); k.className = "k"; k.textContent = r[0];
      var v = document.createElement("span"); v.className = "v"; v.textContent = r[1];
      row.appendChild(k); row.appendChild(v); box.appendChild(row);
    });
    var parts = [];
    if (ev.coverage) parts.push("Coverage: " + ev.coverage);
    if (ev.authority) parts.push("Authority: " + ev.authority);
    if (parts.length) { var meta = document.createElement("div"); meta.className = "ev-meta"; meta.textContent = parts.join(" · "); box.appendChild(meta); }
    [["Limitations", ev.limitations], ["Unknowns", ev.unknowns]].forEach(function (g) {
      var list = g[1]; if (!list || !list.length) return;
      var d = document.createElement("details"); d.className = "ev-details";
      var sm = document.createElement("summary"); sm.textContent = g[0] + " (" + list.length + ")"; d.appendChild(sm);
      var ul = document.createElement("ul");
      list.forEach(function (t) { var li = document.createElement("li"); li.textContent = String(t); ul.appendChild(li); });
      d.appendChild(ul); box.appendChild(d);
    });
    if (ev.bundle && ev.bundle.path) {
      var f = document.createElement("footer"); var note = document.createElement("span");
      note.style.cssText = "flex-basis:100%;font-size:12px;color:var(--ink-dim);word-break:break-all";
      note.textContent = "Full evidence file: " + ev.bundle.path + (ev.bundle.bytes ? " (" + (ev.bundle.bytes / 1048576).toFixed(1) + " MB)" : "");
      f.appendChild(note); box.appendChild(f);
    }
    return box;
  }
  function renderMsgs() {
    var c = byId(active), box = $("msgs"); box.textContent = "";
    c.msgs.forEach(function (m) {
      var el = document.createElement("div");
      if (m.r === "u") {
        el.className = "msg user";
        var parts = splitMessage(m.t);
        if (!parts.files.length && !parts.images.length) el.textContent = m.t;
        else {
          if (parts.text) { var tx = document.createElement("div"); tx.className = "att-text"; tx.textContent = parts.text; el.appendChild(tx); }
          (m.imgs || []).forEach(function (im) { var pic = document.createElement("img"); pic.className = "msg-img"; pic.alt = im.name; pic.src = im.dataUrl; el.appendChild(pic); });
          var row = document.createElement("div");
          parts.images.concat(parts.files).forEach(function (f) { var chip = document.createElement("span"); chip.className = "att-chip"; var lab = document.createElement("span"); lab.textContent = chipText(f); chip.appendChild(lab); row.appendChild(chip); });
          el.appendChild(row);
        }
      }
      else {
        el.className = "msg bot";
        (m.steps || []).forEach(function (s) { el.appendChild(chipEl(s, true)); });
        var parts = messageParts(m.ev);
        parts.tests.forEach(function (tv) { el.appendChild(testResultEl(tv)); });
        var p = document.createElement("div"); p.className = "md"; renderMarkdown(p, m.t); el.appendChild(p);
        if (parts.evidence) el.appendChild(evidenceEl(parts.evidence));
      }
      box.appendChild(el);
    });
    $("viewChat").classList.toggle("chatting", c.msgs.length > 0);
    $("scroll").scrollTop = $("scroll").scrollHeight;
  }
  function refresh() { renderRail(); renderTabs(); renderMsgs(); }
  function setView(v) {
    view = v;
    $("viewChat").classList.toggle("on", v === "chat"); $("viewMap").classList.toggle("on", v === "map");
    $("navChat").setAttribute("aria-current", v === "chat" ? "page" : "false"); $("navMap").setAttribute("aria-current", v === "map" ? "page" : "false");
    if (v === "map") { mapReveal = performance.now(); loadMap(); }
    renderRail(); renderTabs();
  }
  function openChat(id) { if (busy) return; if (open.indexOf(id) < 0) open.push(id); active = id; persistTabs(); setView("chat"); renderMsgs(); }
  function closeTab(id) {
    if (busy) return;
    var i = open.indexOf(id); open.splice(i, 1);
    if (!open.length) { newChat(); return; }
    if (active === id) active = open[Math.max(0, i - 1)];
    refresh(); persistTabs();
  }
  function newChat() {
    if (busy) return;
    busy = true;
    return T.invoke("create_chat", { title: "New chat" }).then(function (id) {
      var c = { id: id, title: "New chat", msgs: [] }; chats.unshift(c); open.push(c.id); active = c.id;
      busy = false; persistTabs(); setView("chat"); renderMsgs(); $("input").focus();
    }).catch(function (e) { busy = false; console.error("create_chat failed", e); });
  }

  function send(text) {
    text = (text || "").trim(); var atts = pending;
    if ((!text && !atts.length) || busy) return;
    if (view !== "chat") setView("chat");
    var c = byId(active); busy = true; clearOrbActivity(); stopSpeech();
    var title = titleSource(text, atts); text = formatMessage(text, atts); pending = []; renderTray();
    if (c.title === "New chat") { c.title = title.length > 30 ? title.slice(0, 30) + "…" : title; renderRail(); renderTabs(); T.invoke("rename_chat", { id: c.id, title: c.title }).catch(function (e) { console.error("rename_chat failed", e); }); }
    c.msgs.push({ r: "u", t: text, imgs: atts.filter(function (a) { return a.kind === "image"; }).map(function (a) { return { name: a.name, dataUrl: a.dataUrl }; }) }); renderMsgs();
    T.invoke("add_message", { chatId: c.id, msg: { r: "u", t: text, steps: [], ev: null } }).catch(function (e) { console.error("add_message failed", e); });
    $("input").value = ""; $("input").style.height = "auto";
    var history = buildHistory(c.msgs);
    var el = document.createElement("div"); el.className = "msg bot"; $("msgs").appendChild(el);
    var p = document.createElement("div"); p.className = "md"; el.appendChild(p);
    var scr = $("scroll"), reply = "", steps = [], items = {}, afterTool = false, evidence = null, evEl = null, testViews = [];
    var ovState = null, ovEl = null, ovId = null, ovTimer = null;
    function drawOverlay() { if (ovEl && ovState) renderOverlay(ovEl, ovState, performance.now()); }
    world.mode = "processing"; setStatus("THINKING...");
    function finish(failed) {
      clearInterval(ovTimer); ovTimer = null;
      if (ovState && ovState.status === "running") { ovState = overlayFail(ovState, "the run stopped before REA finished", performance.now()); drawOverlay(); }
      if (!failed && reply) {
        c.msgs.push({ r: "b", steps: steps, ev: savedEvidence(evidence, testViews), t: reply });
        T.invoke("add_message", { chatId: c.id, msg: { r: "b", t: reply, steps: steps, ev: savedEvidence(evidence, testViews) } }).catch(function (e) { console.error("add_message failed", e); });
      }
      if (!failed && reply && speakOn) speakReply(reply, el);
      orb.clearTool(performance.now());
      world.mode = "idle"; setStatus(""); busy = false;
    }
    var channel = new window.__TAURI__.core.Channel();
    channel.onmessage = function (ev) {
      if (ev.type === "text") {
        if (afterTool && reply) reply += "\n\n";
        afterTool = false;
        if (world.mode !== "speaking") { world.mode = "speaking"; setStatus(""); }
        reply += ev.text; renderMarkdown(p, reply);
      } else if (ev.type === "toolRequest") {
        items[ev.id] = { name: ev.name, path: ev.path, card: approvalEl(ev), chip: null };
        el.insertBefore(items[ev.id].card, p); afterTool = true;
        world.mode = "processing"; setStatus("WAITING FOR YOUR APPROVAL...");
      } else if (ev.type === "toolStart") {
        var st = items[ev.id]; if (!st) return;
        if (st.card) { st.card.remove(); st.card = null; }
        st.chip = chipEl(toolLabel(st.name, st.path), false); el.insertBefore(st.chip, p);
        if (st.name === ANALYZE) { clearInterval(ovTimer); ovId = ev.id; ovState = overlayStart(st.path, performance.now()); ovEl = document.createElement("div"); el.insertBefore(ovEl, p); drawOverlay(); ovTimer = setInterval(function () { drawOverlay(); }, 1000); }
        world.mode = "processing"; orb.setTool(st.name, performance.now()); setStatus(statusFor(st.name));
      } else if (ev.type === "toolProgress") {
        if (ovState && ev.id === ovId) { ovState = overlayProgress(ovState, ev.progress); drawOverlay(); }
        var pr = ev.progress || {}, line = "ANALYZING";
        if (pr.total) line += " " + (pr.completed || 0) + "/" + pr.total;
        if (pr.message) line += " " + String(pr.message).slice(0, 48);
        setStatus(line.toUpperCase());
      } else if (ev.type === "toolDone") {
        var dn = items[ev.id];
        if (ovState && ev.id === ovId) { clearInterval(ovTimer); ovTimer = null; ovState = overlayDone(ovState, ev.summary, performance.now()); drawOverlay(); }
        if (dn && dn.chip) { var lbl = doneLabel(dn.name, dn.path, ev.summary); dn.chip.className = "tool done"; dn.chip.lastChild.textContent = lbl; steps.push(lbl); }
        if (ev.name === "run_tests") { var tv = testView(ev.summary); testViews.push(tv); el.insertBefore(testResultEl(tv), p); }
        if (ev.summary && ev.summary.rows) { if (evEl) evEl.remove(); evidence = ev.summary; evEl = evidenceEl(evidence); el.appendChild(evEl); }
        orb.clearTool(performance.now()); setStatus("THINKING...");
      } else if (ev.type === "toolDenied") {
        var dd = items[ev.id];
        if (dd) {
          if (dd.card) { dd.card.remove(); dd.card = null; }
          dd.chip = chipEl(toolLabel(dd.name, dd.path) + " · denied", false); el.insertBefore(dd.chip, p);
        }
        setStatus("THINKING...");
      } else if (ev.type === "toolFailed") {
        if (ovState && ev.id === ovId) { clearInterval(ovTimer); ovTimer = null; ovState = overlayFail(ovState, ev.error, performance.now()); drawOverlay(); }
        var ff = items[ev.id] || (items[ev.id] = { name: "", path: "", card: null, chip: null });
        if (ff.card) { ff.card.remove(); ff.card = null; }
        if (!ff.chip) { ff.chip = chipEl("", false); el.insertBefore(ff.chip, p); }
        ff.chip.lastChild.textContent = (ff.name ? toolLabel(ff.name, ff.path) : "tool call") + " · failed: " + String(ev.error).slice(0, 200);
        orb.clearTool(performance.now()); setStatus("THINKING..."); afterTool = true;
      }
      scr.scrollTop = scr.scrollHeight;
    };
    window.__TAURI__.core.invoke("chat_agent", { messages: history, onEvent: channel })
      .then(function () { if (!reply) p.textContent = "(the model returned no answer)"; finish(false); })
      .catch(function (err) { p.textContent = "Error: " + err; finish(true); });
  }

  $("msgs").addEventListener("click", function (e) {
    var a = e.target && e.target.closest ? e.target.closest("a") : null;
    if (a) e.preventDefault();
  });

  /* a new message or a mic take starts from a clean orb: no tool diamond and no status text */
  function clearOrbActivity() {
    orb.clearTool(performance.now()); setStatus("");
  }

  /* ================= Mic input (P11) ================= */
  /* Click the mic, speak, click it again: the take becomes text through the transcribe_audio command (Whisper) and is put
     in the composer for the user to read, change and send. Nothing is sent automatically. */
  var micState = "idle"; /* idle | starting | recording | transcribing */
  var recorder = createRecorder({
    getUserMedia: navigator.mediaDevices && navigator.mediaDevices.getUserMedia ? function (constraints) { return navigator.mediaDevices.getUserMedia(constraints); } : null,
    AudioContext: window.AudioContext || window.webkitAudioContext
  }, function () { if (micState === "recording") endTake(); }, function (why) {
    if (micState !== "recording") return;
    /* ended by itself (a pause after speech, or no speech found): transcribe it like a click, since Whisper's voice filter
       decides if words are in it and a misjudged quiet take must not be thrown away unheard */
    endTake();
  });

  function setMic(state) {
    micState = state;
    var b = $("mic");
    b.setAttribute("aria-pressed", state === "recording" ? "true" : "false");
    b.disabled = state === "transcribing";
  }
  function idleIfFree() { if (!busy) { world.mode = "idle"; setStatus(""); } }

  function startTake() {
    clearOrbActivity(); stopSpeech();
    setMic("starting"); setStatus("OPENING THE MICROPHONE...");
    recorder.start().then(function () {
      setMic("recording");
      world.mode = "listening"; setStatus("LISTENING... PAUSE WHEN YOU ARE DONE, OR CLICK THE MIC");
    }).catch(function (err) {
      console.error("mic start failed", err);
      setMic("idle"); world.mode = "idle"; setStatus(explainMicError(err));
    });
  }

  function endTake() {
    setMic("transcribing"); setStatus("TRANSCRIBING...");
    if (!busy) world.mode = "processing";
    recorder.stop().then(function (samples) {
      var verdict = judgeTake(samples);
      if (!verdict.ok) { setStatus(verdict.message); return null; }
      return T.invoke("transcribe_audio", { wavBase64: bytesToBase64(encodeWav(normalizePeak(samples), TARGET_RATE)) }).then(function (text) {
        var said = String(text || "").trim();
        if (!said) { setStatus("NO SPEECH HEARD (" + describeTake(samples) + "; " + describeLevels(recorder.levels) + "). TRY AGAIN"); return; }
        $("input").value = joinTranscript($("input").value, said);
        $("input").dispatchEvent(new Event("input"));
        $("input").focus();
        setStatus("");
      });
    }).catch(function (err) {
      console.error("transcribe failed", err);
      setStatus(explainTranscribeError(err));
    }).then(function () { setMic("idle"); if (!busy) world.mode = "idle"; });
  }

  $("mic").addEventListener("click", function () {
    if (micState === "transcribing" || micState === "starting") return;
    if (micState === "recording") { endTake(); return; }
    if (busy) return;
    startTake();
  });

  /* ================= Skills map ================= */
  var COLORS = { pkg: [207, 233, 255], skill: [180, 186, 196], proj: [242, 184, 75], file: [201, 149, 79], int: [255, 255, 255], tool: [122, 162, 247], leaf: [160, 200, 235] };
  var KIND_R = { pkg: 11, proj: 11, int: 11, skill: 7, file: 5, tool: 5.5, leaf: 5.5 };
  var KIND_LABEL = { pkg: "Saved analysis", skill: "Skill", proj: "Project", file: "Project file", int: "Connection", tool: "Tool", leaf: "Finding" };
  var mapCanvas = $("mapCanvas"), mctx = mapCanvas.getContext("2d");
  var G = null, mapState = coreState(), mapReveal = 0, grabbed = -1, selected = 0, mdpr = 1, mw = 0, mh = 0, dragInfo = null;

  function buildMap(analyses) {
    var nodes = [{ id: "core", label: "Escanor", k: "core", x: 0, y: 0, hx: 0, hy: 0, vx: 0, vy: 0, r: 22 }], links = [];
    var R1 = 1, R2 = 0.4, tree = mapTree(analyses), n = tree.length;
    tree.forEach(function (p, i) {
      var ang = (i / n) * TAU - Math.PI / 2, hx = Math.cos(ang) * R1, hy = Math.sin(ang) * R1;
      nodes.push({ id: "p" + i, label: p.n, k: p.k, x: hx, y: hy, hx: hx, hy: hy, vx: 0, vy: 0, r: KIND_R[p.k], a: p.a });
      var pi = nodes.length - 1; links.push({ a: 0, b: pi, bend: (0.14 + Math.random() * 0.2) * (i % 2 ? 1 : -1), ph: Math.random() * TAU });
      (p.c || []).forEach(function (ch, j) {
        var sub = ang + (j - ((p.c.length - 1) / 2)) * 0.55, cx = hx + Math.cos(sub) * R2, cy = hy + Math.sin(sub) * R2;
        nodes.push({ id: "c" + i + "_" + j, label: ch[0], k: ch[1], x: cx, y: cy, hx: cx, hy: cy, vx: 0, vy: 0, r: KIND_R[ch[1]] });
        links.push({ a: pi, b: nodes.length - 1, bend: (0.14 + Math.random() * 0.2) * (j % 2 ? 1 : -1), ph: Math.random() * TAU });
      });
    });
    nodes.forEach(function (nd, i) { nd.rev = (i / nodes.length) * 0.5; nd.scale = 0; });
    return { nodes: nodes, links: links };
  }
  G = buildMap([]);
  var UNIT = 1; /* px per layout unit, set from canvas size */
  function layoutUnits() {
    var u = Math.min(mw, mh) * 0.30; if (!u) return;
    if (u !== UNIT) {
      var k = u / UNIT;
      G.nodes.forEach(function (nd) { nd.x *= k; nd.y *= k; nd.hx *= k; nd.hy *= k; nd.vx *= k; nd.vy *= k; });
      G.links.forEach(function (l) { l.rest = null; });
      UNIT = u;
    }
    G.links.forEach(function (l) { if (!l.rest) { var a = G.nodes[l.a], b = G.nodes[l.b]; l.rest = Math.hypot(b.hx - a.hx, b.hy - a.hy); } });
  }
  function stepPhysics(dt) {
    var N = G.nodes, n = N.length, i, j, REP = 5500 * (UNIT * UNIT) / 22500;
    dt = Math.min(dt, 0.033);
    for (i = 0; i < n; i++) for (j = i + 1; j < n; j++) {
      var a = N[i], b = N[j], dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy;
      if (d2 < 1) { dx = Math.random() - 0.5; dy = Math.random() - 0.5; d2 = dx * dx + dy * dy + 0.01; }
      var d = Math.sqrt(d2), minD = a.r + b.r + 14, f = REP / d2 + (d < minD ? (minD - d) * 60 : 0), fx = dx / d * f, fy = dy / d * f;
      if (i !== 0 && i !== grabbed) { a.vx -= fx * dt; a.vy -= fy * dt; }
      if (j !== grabbed) { b.vx += fx * dt; b.vy += fy * dt; }
    }
    G.links.forEach(function (l) {
      var a = N[l.a], b = N[l.b], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 0.0001, s = (d - l.rest) * 9, fx = dx / d * s, fy = dy / d * s;
      if (l.a !== 0 && l.a !== grabbed) { a.vx += fx * dt; a.vy += fy * dt; }
      if (l.b !== grabbed) { b.vx -= fx * dt; b.vy -= fy * dt; }
    });
    var damp = Math.exp(-5 * dt);
    for (i = 1; i < n; i++) {
      var nd = N[i]; if (i === grabbed) continue;
      nd.vx += (nd.hx - nd.x) * 4 * dt; nd.vy += (nd.hy - nd.y) * 4 * dt;
      nd.vx *= damp; nd.vy *= damp;
      var sp = Math.hypot(nd.vx, nd.vy), mx = 1500; if (sp > mx) { nd.vx = nd.vx / sp * mx; nd.vy = nd.vy / sp * mx; }
      nd.x += nd.vx * dt; nd.y += nd.vy * dt;
    }
  }
  function smooth(x) { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); }
  function mapFrame(dt, now) {
    var cw = mapCanvas.clientWidth, ch = mapCanvas.clientHeight; if (!cw || !ch) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (cw !== mw || ch !== mh || dpr !== mdpr) { mw = cw; mh = ch; mdpr = dpr; mapCanvas.width = Math.round(cw * dpr); mapCanvas.height = Math.round(ch * dpr); }
    layoutUnits();
    stepPhysics(dt);
    var c = mctx, cx = cw / 2, cy = ch / 2, t = (now - mapReveal) / 1000;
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
      var col = COLORS[nd.k] || [255, 255, 255], rad = nd.r * nd.scale, x = cx + nd.x, y = cy + nd.y, sel = i === selected;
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
  function showDetail(i) {
    var nd = G.nodes[i], d = $("detail"); d.textContent = "";
    var k = document.createElement("div"); k.className = "kind";
    var h = document.createElement("h3"); d.appendChild(k); d.appendChild(h);
    if (i === 0 || !nd.a) {
      k.textContent = "Core"; h.textContent = nd.label;
      var core = document.createElement("p");
      core.textContent = "The orb. It speeds up while Escanor works and shows which tool is running." + (G.nodes.length === 1 ? " No analyses are saved yet. Finish one in a chat and it appears here." : "");
      d.appendChild(core); return;
    }
    var v = analysisDetail(nd.a, nd.label);
    k.textContent = v.kind; h.textContent = v.title;
    v.lines.forEach(function (t) { var p = document.createElement("p"); p.textContent = t; d.appendChild(p); });
  }
  function loadMap() {
    T.invoke("load_analyses").then(function (list) {
      G = buildMap(list); UNIT = 1; grabbed = -1; dragInfo = null; mapCanvas.classList.remove("dragging");
      selected = 0; mapReveal = performance.now(); showDetail(0);
    }).catch(function (e) { console.error("load_analyses failed", e); });
  }
  function pt(e) { var r = mapCanvas.getBoundingClientRect(); return { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 }; }
  function pick(p) {
    var best = -1, bd = 1e9;
    for (var i = 0; i < G.nodes.length; i++) {
      var nd = G.nodes[i], d = Math.hypot(nd.x - p.x, nd.y - p.y), rr = i === 0 ? 34 : Math.max(nd.r + 10, 16);
      if (d < rr && d < bd) { bd = d; best = i; }
    }
    return best;
  }
  mapCanvas.addEventListener("pointerdown", function (e) {
    var p = pt(e), i = pick(p); if (i < 0) return;
    selected = i; showDetail(i);
    if (i === 0) return;
    grabbed = i; dragInfo = { x: e.clientX, y: e.clientY, moved: false }; mapCanvas.setPointerCapture(e.pointerId); mapCanvas.classList.add("dragging");
  });
  mapCanvas.addEventListener("pointermove", function (e) {
    if (grabbed < 0) return;
    if (Math.abs(e.clientX - dragInfo.x) > 3 || Math.abs(e.clientY - dragInfo.y) > 3) dragInfo.moved = true;
    var p = pt(e), nd = G.nodes[grabbed]; nd.x = p.x; nd.y = p.y; nd.vx = 0; nd.vy = 0;
  });
  function endDrag() { grabbed = -1; dragInfo = null; mapCanvas.classList.remove("dragging"); }
  mapCanvas.addEventListener("pointerup", endDrag); mapCanvas.addEventListener("pointercancel", endDrag);

  /* ================= wiring ================= */
  /* ---- file upload (batch 2): text files are read here, shown as chips, and sent inside the message ---- */
  var pending = [];
  function renderTray(note) {
    var tray = $("attachTray"); tray.textContent = "";
    pending.forEach(function (a) {
      var chip = document.createElement("span"); chip.className = "att-chip";
      if (a.kind === "image") { var th = document.createElement("img"); th.className = "att-thumb"; th.alt = ""; th.src = a.dataUrl; chip.appendChild(th); }
      var lab = document.createElement("span"); lab.textContent = chipText(a); chip.appendChild(lab);
      var x = document.createElement("button"); x.type = "button"; x.className = "att-x"; x.textContent = "×"; x.setAttribute("aria-label", "Remove " + a.name);
      x.addEventListener("click", function () { pending = pending.filter(function (p) { return p !== a; }); renderTray(); $("input").focus(); });
      chip.appendChild(x); tray.appendChild(chip);
    });
    if (note) { var n = document.createElement("div"); n.className = "attach-note"; n.textContent = note; tray.appendChild(n); }
    tray.hidden = !pending.length && !note;
  }
  $("fileInput").setAttribute("accept", ACCEPT);
  $("attach").addEventListener("click", function () { if (!busy) $("fileInput").click(); });
  $("fileInput").addEventListener("change", function () {
    var files = Array.prototype.slice.call($("fileInput").files || []);
    $("fileInput").value = "";
    var notes = [];
    files.reduce(function (chain, file) {
      return chain.then(function () {
        return readAttachment(file, function (f) { return f.text(); }, loadImage).then(function (r) {
          if (!r.ok) { notes.push(r.error); return; }
          var added = addPending(pending, r.att);
          if (added.error) notes.push(added.error); else pending = added.list;
        });
      });
    }, Promise.resolve()).then(function () { renderTray(notes.join(" ")); });
  });
  $("form").addEventListener("submit", function (e) { e.preventDefault(); send($("input").value); });
  $("input").addEventListener("keydown", function (e) { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send($("input").value); } });
  $("input").addEventListener("input", function () { this.style.height = "auto"; this.style.height = Math.min(this.scrollHeight, 140) + "px"; });
  function loadActions() {
    return T.invoke("load_actions").then(function (list) { renderActions($("actionLog"), actionRows(list), document); }).catch(function (e) { console.error("load_actions failed", e); });
  }
  var callMaster = true;
  function loadPersona() {
    return T.invoke("get_call_master").then(function (on) { callMaster = on !== false; $("personaMaster").checked = callMaster; }).catch(function (e) { console.error("get_call_master failed", e); });
  }
  $("personaMaster").addEventListener("change", function (ev) {
    var want = ev.target.checked === true;
    T.invoke("set_call_master", { on: want }).then(function () { callMaster = want; }).catch(function (e) { console.error("set_call_master failed", e); $("personaMaster").checked = callMaster; });
  });
  function openSettings() { $("settings").hidden = false; $("settingsClose").focus(); loadActions(); loadSetup(); loadKey(); loadPersona(); }
  function closeSettings() { $("settings").hidden = true; $("navSettings").focus(); }
  $("navSettings").addEventListener("click", function () { openSettings(); $("app").classList.remove("open"); });
  $("settingsClose").addEventListener("click", function () { closeSettings(); });
  $("settings").addEventListener("click", function (ev) { if (ev.target === $("settings")) closeSettings(); });
  document.addEventListener("keydown", function (ev) {
    if (ev.key === "Escape" && !$("settings").hidden) { closeSettings(); }
    else if (ev.key === "Escape" && confirmingDelete !== null) { confirmingDelete = null; renderRail(); }
  });
  $("newChat").addEventListener("click", function () { newChat(); $("app").classList.remove("open"); });
  $("navChat").addEventListener("click", function () { setView("chat"); $("app").classList.remove("open"); });
  $("navMap").addEventListener("click", function () { setView("map"); $("app").classList.remove("open"); });
  function railStorage() { try { return window.localStorage; } catch (e) { return null; } }
  function railIsNarrow() { try { return window.matchMedia("(max-width: 760px)").matches; } catch (e) { return false; } }
  applyRail($("app"), $("brandToggle"), readCollapsed(railStorage()));
  $("brandToggle").addEventListener("click", function () { toggleRail($("app"), $("brandToggle"), railStorage(), railIsNarrow()); });
  $("railToggle").addEventListener("click", function () { toggleRail($("app"), $("brandToggle"), railStorage(), true); });
  Array.prototype.forEach.call(document.querySelectorAll("#chips .chip"), function (b) { b.addEventListener("click", function () { send(b.textContent); }); });

  var last = performance.now();
  function loop(now) {
    var dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (view === "chat") {
      orb.S.t += 0; orb.frame(dt, now);
      var secs = Math.floor((now - status.t0) / 1000 * 22), el = $("status");
      if (status.text) { var tx = status.text.slice(0, Math.max(0, secs)); if (el.textContent !== tx) el.textContent = tx; }
    } else mapFrame(dt, now);
    brand.frame(dt, now);
    requestAnimationFrame(loop);
  }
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
  showDetail(0);
  requestAnimationFrame(loop);
  loadVoices();
  T.invoke("load_state").then(function (st) {
    chats = st.chats;
    open = st.open.filter(function (id) { return !!byId(id); });
    active = st.active;
    if (!byId(active)) active = open.length ? open[open.length - 1] : null;
    if (!chats.length) return newChat();
    if (!open.length) { open.push(chats[0].id); active = chats[0].id; }
    persistTabs(); refresh();
  }).catch(function (e) { console.error("load_state failed", e); });
})();
