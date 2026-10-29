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
  var EVID = {
    rows: [["Entry point", "NotesSearchIndex.rebuild()", "High"], ["Ranking", "recency x title match, then body hits", "High"], ["Storage", "token index in a local SQLite file", "Med"]],
    note: "Sample output. Real results come from REA with their evidence and limits."
  };
  var STEPS_RE = [
    { tool: "inspect_desktop_application", status: "INSPECTING Notes.app BUNDLE...", label: "inspect_desktop_application · Notes.app" },
    { tool: "trace_native_symbols", status: "TRACING NotesSearchIndex...", label: "trace_native_symbols · NotesSearchIndex" },
    { tool: "trace_references", status: "FOLLOWING THE RANKING CALL...", label: "trace_references · ranking" },
    { tool: "write_implementation", status: "WRITING A SIMILAR MODULE...", label: "write_implementation · search.ts" },
    { tool: "run_tests", status: "RUNNING TESTS...", label: "run_tests · 12 passed" }
  ];
  var chats = [];
  var open = [], active = null, busy = false, view = "chat";
  var T = window.__TAURI__.core;
  function persistTabs() { T.invoke("set_tabs", { open: open, active: active }).catch(function (e) { console.error("set_tabs failed", e); }); }
  function byId(id) { for (var i = 0; i < chats.length; i++) if (chats[i].id === id) return chats[i]; }

  function renderRail() {
    var ul = $("history"); ul.textContent = "";
    chats.forEach(function (c) {
      var li = document.createElement("li"), b = document.createElement("button");
      b.type = "button"; b.textContent = c.title; if (c.id === active && view === "chat") b.setAttribute("aria-current", "true");
      b.addEventListener("click", function () { openChat(c.id); $("app").classList.remove("open"); });
      li.appendChild(b); ul.appendChild(li);
    });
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
  var TOOL = "analyze_javascript_application";
  function toolLabel(path) {
    var parts = String(path || "").split("/").filter(Boolean);
    return TOOL + " · " + (parts[parts.length - 1] || path);
  }
  function approvalEl(req) {
    var d = document.createElement("div"); d.className = "approval";
    var t = document.createElement("div"); t.className = "approval-title"; t.textContent = "Escanor wants to analyse this folder with REA";
    var pa = document.createElement("code"); pa.className = "approval-path"; pa.textContent = req.path;
    var n = document.createElement("div"); n.className = "approval-note"; n.textContent = "Only allow this for software you own or are authorised to analyse. Large folders can take many minutes.";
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
    d.appendChild(t); d.appendChild(pa); d.appendChild(n); d.appendChild(row);
    return d;
  }
  function evidenceEl(ev) {
    var box = document.createElement("div"); box.className = "evidence";
    var h = document.createElement("header"); var a = document.createElement("span"); a.textContent = "Evidence"; var b = document.createElement("span"); b.textContent = "3 findings"; h.appendChild(a); h.appendChild(b); box.appendChild(h);
    ev.rows.forEach(function (r) {
      var row = document.createElement("div"); row.className = "ev-row";
      var k = document.createElement("span"); k.className = "k"; k.textContent = r[0];
      var v = document.createElement("span"); v.className = "v"; v.textContent = r[1];
      var p = document.createElement("span"); p.className = "pill " + (r[2] === "High" ? "high" : "med"); p.textContent = r[2];
      row.appendChild(k); row.appendChild(v); row.appendChild(p); box.appendChild(row);
    });
    var f = document.createElement("footer");
    ["Build a similar feature", "Open in Skills map", "Export report"].forEach(function (lbl) {
      var btn = document.createElement("button"); btn.type = "button"; btn.textContent = lbl;
      btn.addEventListener("click", function () { if (lbl === "Open in Skills map") setView("map"); else if (lbl === "Build a similar feature") send("Build a similar feature"); });
      f.appendChild(btn);
    });
    var note = document.createElement("span"); note.style.cssText = "flex-basis:100%;font-size:12px;color:var(--ink-dim)"; note.textContent = ev.note; f.appendChild(note);
    box.appendChild(f); return box;
  }
  function renderMsgs() {
    var c = byId(active), box = $("msgs"); box.textContent = "";
    c.msgs.forEach(function (m) {
      var el = document.createElement("div");
      if (m.r === "u") { el.className = "msg user"; el.textContent = m.t; }
      else {
        el.className = "msg bot";
        (m.steps || []).forEach(function (s) { el.appendChild(chipEl(s, true)); });
        var p = document.createElement("p"); p.textContent = m.t; el.appendChild(p);
        if (m.ev) el.appendChild(evidenceEl(m.ev));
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
    if (v === "map") mapReveal = performance.now();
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

  function planFor(q) {
    var s = q.toLowerCase();
    if (/reverse|binary|exe|apk|analy|study|take apart|explain|inspect|notes|notion|updater/.test(s)) return { steps: STEPS_RE, ev: EVID, reply: "I inspected the app, traced the search entry point and followed the ranking call. The evidence is below, with how sure I am of each finding. I also wrote a similar module for your project and the tests pass." };
    if (/build|make|create|similar|feature|code/.test(s)) return { steps: [STEPS_RE[3], STEPS_RE[4]], ev: null, reply: "Done. I wrote the module and ran its tests. Tell me which file in your project it should go in." };
    return { steps: [], ev: null, reply: "Tell me which app or file to study and what you want built from it." };
  }
  function send(text) {
    text = (text || "").trim(); if (!text || busy) return;
    if (view !== "chat") setView("chat");
    var c = byId(active); busy = true; stopPreview();
    if (c.title === "New chat") { c.title = text.length > 30 ? text.slice(0, 30) + "…" : text; renderRail(); renderTabs(); T.invoke("rename_chat", { id: c.id, title: c.title }).catch(function (e) { console.error("rename_chat failed", e); }); }
    c.msgs.push({ r: "u", t: text }); renderMsgs();
    T.invoke("add_message", { chatId: c.id, msg: { r: "u", t: text, steps: [], ev: null } }).catch(function (e) { console.error("add_message failed", e); });
    $("input").value = ""; $("input").style.height = "auto";
    var history = c.msgs.map(function (m) { return { role: m.r === "u" ? "user" : "assistant", content: m.t }; });
    var el = document.createElement("div"); el.className = "msg bot"; $("msgs").appendChild(el);
    var p = document.createElement("p"); el.appendChild(p);
    var scr = $("scroll"), reply = "", steps = [], items = {}, afterTool = false;
    world.mode = "processing"; setStatus("THINKING...");
    function finish(failed) {
      if (!failed && reply) {
        c.msgs.push({ r: "b", steps: steps, ev: null, t: reply });
        T.invoke("add_message", { chatId: c.id, msg: { r: "b", t: reply, steps: steps, ev: null } }).catch(function (e) { console.error("add_message failed", e); });
      }
      orb.clearTool(performance.now());
      world.mode = "idle"; setStatus(""); busy = false;
    }
    var channel = new window.__TAURI__.core.Channel();
    channel.onmessage = function (ev) {
      if (ev.type === "text") {
        if (afterTool && reply) reply += "\n\n";
        afterTool = false;
        if (world.mode !== "speaking") { world.mode = "speaking"; setStatus(""); }
        reply += ev.text; p.textContent = reply;
      } else if (ev.type === "toolRequest") {
        items[ev.id] = { path: ev.path, card: approvalEl(ev), chip: null };
        el.insertBefore(items[ev.id].card, p); afterTool = true;
        world.mode = "processing"; setStatus("WAITING FOR YOUR APPROVAL...");
      } else if (ev.type === "toolStart") {
        var st = items[ev.id]; if (!st) return;
        if (st.card) { st.card.remove(); st.card = null; }
        st.chip = chipEl(toolLabel(st.path), false); el.insertBefore(st.chip, p);
        world.mode = "processing"; orb.setTool(TOOL, performance.now()); setStatus("ANALYZING...");
      } else if (ev.type === "toolProgress") {
        var pr = ev.progress || {}, line = "ANALYZING";
        if (pr.total) line += " " + (pr.completed || 0) + "/" + pr.total;
        if (pr.message) line += " " + String(pr.message).slice(0, 48);
        setStatus(line.toUpperCase());
      } else if (ev.type === "toolDone") {
        var dn = items[ev.id];
        if (dn && dn.chip) { dn.chip.className = "tool done"; steps.push(toolLabel(dn.path)); }
        orb.clearTool(performance.now()); setStatus("THINKING...");
      } else if (ev.type === "toolDenied") {
        var dd = items[ev.id];
        if (dd) {
          if (dd.card) { dd.card.remove(); dd.card = null; }
          dd.chip = chipEl(toolLabel(dd.path) + " · denied", false); el.insertBefore(dd.chip, p);
        }
        setStatus("THINKING...");
      } else if (ev.type === "toolFailed") {
        var ff = items[ev.id] || (items[ev.id] = { path: "", card: null, chip: null });
        if (ff.card) { ff.card.remove(); ff.card = null; }
        if (!ff.chip) { ff.chip = chipEl("", false); el.insertBefore(ff.chip, p); }
        ff.chip.lastChild.textContent = (ff.path ? toolLabel(ff.path) : TOOL) + " · failed: " + String(ev.error).slice(0, 200);
        orb.clearTool(performance.now()); setStatus("THINKING..."); afterTool = true;
      }
      scr.scrollTop = scr.scrollHeight;
    };
    window.__TAURI__.core.invoke("chat_agent", { messages: history, onEvent: channel })
      .then(function () { if (!reply) p.textContent = "(the model returned no answer)"; finish(false); })
      .catch(function (err) { p.textContent = "Error: " + err; finish(true); });
  }

  /* orb state preview buttons */
  var previewTimer = null, toolCycle = [["inspect_desktop_application", "INSPECTING Notes.app BUNDLE..."], ["trace_references", "FOLLOWING THE RANKING CALL..."], ["write_implementation", "WRITING A SIMILAR MODULE..."], ["run_tests", "RUNNING TESTS..."], ["fetch_docs", "FETCHING API DOCS..."], ["capture_screenshot", "CAPTURING THE WINDOW..."]], toolIdx = 0;
  function stopPreview() {
    if (previewTimer) { clearInterval(previewTimer); previewTimer = null; }
    orb.clearTool(performance.now()); setStatus("");
  }
  function setPreview(p) {
    if (busy) return;
    stopPreview();
    Array.prototype.forEach.call(document.querySelectorAll("#preview button"), function (b) { b.setAttribute("aria-pressed", b.getAttribute("data-p") === p ? "true" : "false"); });
    micOn = false; $("mic").setAttribute("aria-pressed", "false");
    if (p === "idle") world.mode = "idle";
    else if (p === "working") { world.mode = "processing"; setStatus("ANALYZING..."); }
    else if (p === "speaking") world.mode = "speaking";
    else if (p === "tool") {
      world.mode = "processing";
      var go = function () { var t = toolCycle[toolIdx++ % toolCycle.length]; orb.setTool(t[0], performance.now()); setStatus(t[1]); };
      go(); previewTimer = setInterval(go, 1800);
    }
  }
  var micOn = false;
  $("mic").addEventListener("click", function () {
    if (busy) return;
    stopPreview(); micOn = !micOn; this.setAttribute("aria-pressed", micOn ? "true" : "false");
    Array.prototype.forEach.call(document.querySelectorAll("#preview button"), function (b) { b.setAttribute("aria-pressed", "false"); });
    world.mode = micOn ? "listening" : "idle"; setStatus(micOn ? "LISTENING..." : "");
  });
  Array.prototype.forEach.call(document.querySelectorAll("#preview button"), function (b) { b.addEventListener("click", function () { setPreview(b.getAttribute("data-p")); }); });

  /* ================= Skills map ================= */
  var COLORS = { pkg: [207, 233, 255], skill: [180, 186, 196], proj: [242, 184, 75], file: [201, 149, 79], int: [255, 255, 255], tool: [122, 162, 247], leaf: [160, 200, 235] };
  var KIND_R = { pkg: 11, proj: 11, int: 11, skill: 7, file: 5, tool: 5.5, leaf: 5.5 };
  var KIND_LABEL = { pkg: "Saved analysis", skill: "Skill", proj: "Project", file: "Project file", int: "Connection", tool: "Tool", leaf: "Finding" };
  var DESC = {
    pkg: "A saved analysis. Click Open in a chat to continue it. Sample.",
    skill: "Something Escanor can do on its own. It can be switched on or off. Sample.",
    proj: "A project folder Escanor can read and edit. Sample.",
    file: "A file in the project that Escanor has worked on. Sample.",
    int: "A service Escanor is connected to. Sample.",
    tool: "A single action this connection lets Escanor run. Sample.",
    leaf: "A finding from the analysis, with its evidence saved. Sample."
  };
  var TREE = [
    { n: "Notes search", k: "pkg", c: [["NotesSearchIndex", "leaf"], ["ranking call", "leaf"]] },
    { n: "Notion clipboard", k: "pkg", c: [["preload bridge", "leaf"], ["IPC handler", "leaf"], ["rich format", "leaf"]] },
    { n: "updater.exe", k: "pkg", c: [["network call", "leaf"], ["signature check", "leaf"]] },
    { n: "Write Swift", k: "skill" }, { n: "Port to Tauri", k: "skill" }, { n: "Run tests", k: "skill" },
    { n: "jarvis", k: "proj", c: [["VoiceInput.kt", "file"], ["MainActivity.kt", "file"]] },
    { n: "neet-tracker", k: "proj", c: [["index.html", "file"]] },
    { n: "REA", k: "int", c: [["inspect_desktop_application", "tool"], ["analyze_javascript", "tool"], ["trace_references", "tool"], ["decompile_native", "tool"]] },
    { n: "Claude API", k: "int", c: [["chat", "tool"], ["write_code", "tool"]] }
  ];
  var mapCanvas = $("mapCanvas"), mctx = mapCanvas.getContext("2d");
  var G = null, mapState = coreState(), mapReveal = 0, grabbed = -1, selected = 0, mdpr = 1, mw = 0, mh = 0, dragInfo = null;

  function buildMap() {
    var nodes = [{ id: "core", label: "Escanor", k: "core", x: 0, y: 0, hx: 0, hy: 0, vx: 0, vy: 0, r: 22 }], links = [];
    var R1 = 1, R2 = 0.4, n = TREE.length;
    TREE.forEach(function (p, i) {
      var ang = (i / n) * TAU - Math.PI / 2, hx = Math.cos(ang) * R1, hy = Math.sin(ang) * R1;
      nodes.push({ id: "p" + i, label: p.n, k: p.k, x: hx, y: hy, hx: hx, hy: hy, vx: 0, vy: 0, r: KIND_R[p.k] });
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
  G = buildMap();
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
    var k = document.createElement("div"); k.className = "kind"; k.textContent = i === 0 ? "Core" : KIND_LABEL[nd.k];
    var h = document.createElement("h3"); h.textContent = nd.label;
    var p = document.createElement("p"); p.textContent = i === 0 ? "The orb. It speeds up while Escanor works and shows which tool is running." : DESC[nd.k];
    d.appendChild(k); d.appendChild(h); d.appendChild(p);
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
  $("form").addEventListener("submit", function (e) { e.preventDefault(); send($("input").value); });
  $("input").addEventListener("keydown", function (e) { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send($("input").value); } });
  $("input").addEventListener("input", function () { this.style.height = "auto"; this.style.height = Math.min(this.scrollHeight, 140) + "px"; });
  $("newChat").addEventListener("click", function () { newChat(); $("app").classList.remove("open"); });
  $("navChat").addEventListener("click", function () { setView("chat"); $("app").classList.remove("open"); });
  $("navMap").addEventListener("click", function () { setView("map"); $("app").classList.remove("open"); });
  $("railToggle").addEventListener("click", function () { $("app").classList.toggle("open"); });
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
  setStatus("");
  showDetail(0);
  requestAnimationFrame(loop);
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
