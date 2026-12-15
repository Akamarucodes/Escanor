// The Skills map's physics and drawing (P119), moved out of src/main.js: the layout scale, the springs and repulsion that move the nodes, the colours,
// the reveal and the frame that puts the graph on the map canvas. The graph, the selection, the grabbed node and the moment the map was opened belong to
// map-ctl.js; this module only reads them each frame (through the functions it is given) and moves the nodes. It draws only on the canvas it is given and
// takes the pixel ratio and the random numbers from its environment, so it is tested by drawing on a pretend canvas (scripts/check-map-engine.mjs).
//   createMapView(o) takes   canvas             clientWidth, clientHeight, width, height and getContext("2d")
//                            graph()            { nodes, links } as map-ctl.js builds it
//                            grabbed()          the index of the node the mouse holds, -1 for none
//                            selected()         the index of the selected node
//                            revealAt()         the moment (ms) the map was opened, for the reveal
//                            devicePixelRatio() the screen's pixel ratio (the canvas is drawn at no more than 2)
//                            random()           a number from 0 up to 1 (used only to push two nodes that sit on the same spot apart)
//   and returns              frame(dt, now)     one step of the physics and one drawing
//                            resetScale()       the page calls it after a new graph is in place: the layout scale starts again from 1
import { coreState, drawCore } from "./orb-engine.js";

const TAU = Math.PI * 2;
export var COLORS = { pkg: [207, 233, 255], skill: [180, 186, 196], proj: [242, 184, 75], file: [201, 149, 79], int: [255, 255, 255], tool: [122, 162, 247], leaf: [160, 200, 235] };

export function smooth(x) { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); }

/* The layout scale: one layout unit is 30% of the shorter side of the canvas. When the scale changes the nodes, their home places and their speeds are
   scaled with it and the springs' rest lengths are measured again. Returns the scale in use (the old one when the canvas has no size). */
export function layoutUnits(G, mw, mh, unit) {
  var u = Math.min(mw, mh) * 0.30; if (!u) return unit;
  if (u !== unit) {
    var k = u / unit;
    G.nodes.forEach(function (nd) { nd.x *= k; nd.y *= k; nd.hx *= k; nd.hy *= k; nd.vx *= k; nd.vy *= k; });
    G.links.forEach(function (l) { l.rest = null; });
    unit = u;
  }
  G.links.forEach(function (l) { if (!l.rest) { var a = G.nodes[l.a], b = G.nodes[l.b]; l.rest = Math.hypot(b.hx - a.hx, b.hy - a.hy); } });
  return unit;
}

/* One step: nodes push each other away, links are springs, every node but the core is pulled home and slowed down. The core (node 0) never moves and
   the node the mouse holds is not moved by anything. */
export function stepPhysics(G, held, dt, unit, random) {
  var N = G.nodes, n = N.length, i, j, REP = 5500 * (unit * unit) / 22500;
  dt = Math.min(dt, 0.033);
  for (i = 0; i < n; i++) for (j = i + 1; j < n; j++) {
    var a = N[i], b = N[j], dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy;
    if (d2 < 1) { dx = random() - 0.5; dy = random() - 0.5; d2 = dx * dx + dy * dy + 0.01; }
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

export function createMapView(o) {
  var canvas = o.canvas, mctx = canvas.getContext("2d"), mapState = coreState(), mdpr = 1, mw = 0, mh = 0, unit = 1;

  function frame(dt, now) {
    var G = o.graph(), picked = o.selected(), cw = canvas.clientWidth, ch = canvas.clientHeight; if (!cw || !ch) return;
    var dpr = Math.min(o.devicePixelRatio() || 1, 2);
    if (cw !== mw || ch !== mh || dpr !== mdpr) { mw = cw; mh = ch; mdpr = dpr; canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr); }
    unit = layoutUnits(G, mw, mh, unit);
    stepPhysics(G, o.grabbed(), dt, unit, o.random);
    var c = mctx, cx = cw / 2, cy = ch / 2, t = (now - o.revealAt()) / 1000;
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

  return { frame: frame, resetScale: function () { unit = 1; } };
}
