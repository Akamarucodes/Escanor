// The orb's drawing code (P118), moved out of src/main.js: the icosahedron core with its rays, rings and particles, the tool diamond with its icons,
// the pretend sound levels and the Orb that puts them on a canvas. It draws only on the canvas it is given and reads the mode and the
// reduced-motion setting from the environment it is given, so it is tested by drawing on a pretend canvas (scripts/check-orb-engine.mjs).
// The Skills map draws its own core with drawCore and coreState. The orb was ported from Elfie's overlay and recoloured blue (see THIRD_PARTY_NOTICES.md).
const TAU = Math.PI * 2;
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

export function coreState() { return { rx: Math.random() * 10, ry: Math.random() * 10, rz: Math.random() * 10, r1: 0, r2: Math.PI / 3, parts: [], t: 0 }; }
function drawRing(ctx, radius, rot, squash, color, dash, width) {
  ctx.save(); ctx.rotate(rot); ctx.scale(1, squash); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash);
  ctx.beginPath(); ctx.ellipse(0, 0, radius, radius, 0, 0, TAU); ctx.stroke(); ctx.restore();
}
export function drawCore(ctx, S, baseR, level, spin, dt, alpha) {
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
export var ICON = {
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
/* The icon of each real tool, by its exact name (the names in agent.rs; check-orb-engine.mjs compares the two lists). A name that is not
   here is matched by its words below: that is how "forget" once got the sparkle meant for "create", because it contains "forge". */
export var TOOL_ICONS = {
  analyze_javascript_application: ICON.code, write_file: ICON.pencil, run_tests: ICON.flask,
  remember: ICON.gear, forget: ICON.gear, read_file: ICON.gear, read_evidence: ICON.gear
};
export function iconFor(name) {
  if (Object.prototype.hasOwnProperty.call(TOOL_ICONS, name)) return TOOL_ICONS[name];
  for (var i = 0; i < TOOL_PATTERNS.length; i++) if (TOOL_PATTERNS[i][0].test(name)) return TOOL_PATTERNS[i][1];
  return ICON.gear;
}
export function drawToolDiamond(ctx, cue, W, H, now) {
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

export function simProcessing(t) { var a = Math.sin(t * 5.2) * 0.5 + 0.5, b = Math.sin(t * 9.7 + 1.1) * 0.5 + 0.5; return 0.35 + 0.35 * a + 0.2 * b; }
export function simSpeaking(t) {
  var s1 = Math.sin(t * 15) * 0.5 + 0.5, s2 = Math.sin(t * 7.3 + 1.3) * 0.5 + 0.5, s3 = Math.sin(t * 3.1 + 2.7) * 0.5 + 0.5;
  var v = (s1 * 0.5 + s2 * 0.3 + s3 * 0.2) * (0.6 + 0.4 * Math.sin(t * 1.6));
  if ((t * 1.7) % 3 < 0.16) v *= 0.25;
  return Math.max(0, Math.min(1, v));
}

/* env = { world: { mode }, reduce: reduced motion is on, devicePixelRatio() }. The orb reads the mode from env.world on every frame. */
export function Orb(canvas, fixed, env) {
  this.c = canvas; this.ctx = canvas.getContext("2d"); this.S = coreState(); this.fixed = !!fixed; this.env = env;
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
  var dpr = Math.min(this.env.devicePixelRatio() || 1, 2);
  if (cw !== this.w || ch !== this.h || dpr !== this.dpr) { this.w = cw; this.h = ch; this.dpr = dpr; c.width = Math.round(cw * dpr); c.height = Math.round(ch * dpr); }
  var ctx = this.ctx;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, cw, ch);
  var mode = this.fixed ? "idle" : this.env.world.mode, level = 0.2, spin = 1;
  if (mode === "processing") { level = simProcessing(this.S.t); spin = 2.4; }
  else if (mode === "speaking") { level = simSpeaking(this.S.t); spin = 1.5; }
  else if (mode === "listening") { level = 0.15 + 0.7 * simSpeaking(this.S.t); spin = 1.2; }
  else { level = 0.12 + 0.06 * Math.sin(this.S.t * 0.8); }
  this.modeScale += ((mode === "processing" ? 0.55 : 1) - this.modeScale) * 0.12;
  this.open += dt * 60;
  var p = Math.min(1, this.open / 34), os, oa;
  if (this.env.reduce) { os = 1; oa = 1; }
  else if (p < 0.7) { var k = p / 0.7; os = k * 1.18; oa = Math.min(1, k * 1.6); }
  else { var k2 = (p - 0.7) / 0.3; os = 1.18 - k2 * 0.18; oa = 1; }
  var baseR = Math.min(cw, ch) * 0.27 * Math.max(0.02, os) * this.modeScale;
  ctx.save(); ctx.translate(cw / 2, ch / 2);
  drawCore(ctx, this.S, baseR, level, spin, dt, oa);
  ctx.restore();
  if (this.cue && !drawToolDiamond(ctx, this.cue, cw, ch, now)) this.cue = null;
};
