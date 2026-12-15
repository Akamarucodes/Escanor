import { createHash } from 'node:crypto';

// Behaviour tests for the Skills map's physics and drawing (src/map-engine.js, P119): the colours, the easing, the layout scale, the springs and the
// repulsion that move the nodes, the canvas size, the reveal, what is drawn for each node, and a golden record: the whole list of drawing calls for nine
// scenarios (listed below) must hash to the numbers measured on the code as it was in main.js before the move (3808e43).
let m;
try {
  m = await import('../src/map-engine.js');
} catch (e) {
  console.log('FAIL could not load src/map-engine.js: ' + e.message);
  process.exit(1);
}

const checks = [];
function check(name, fn) {
  let ok = false;
  try { ok = fn() === true; } catch (e) { console.log('     threw: ' + (e && e.message)); }
  checks.push([name, ok]);
}
const near = (a, b, eps = 1e-9) => Math.abs(a - b) < eps;
const TAU = Math.PI * 2;

// ---- a 2D context that writes down every call and every property that is set
function recorder() {
  const log = []; let gid = 0;
  const fmt = (v) => typeof v === 'number' ? String(Number(v.toFixed(9))) : (v && v.__g ? 'grad#' + v.__g : Array.isArray(v) ? '[' + v.map(fmt).join(',') + ']' : JSON.stringify(v));
  const store = {};
  const ctx = new Proxy(store, {
    get(t, k) {
      if (k in t) return t[k];
      return (...a) => {
        log.push(String(k) + '(' + a.map(fmt).join(',') + ')');
        if (k === 'createLinearGradient' || k === 'createRadialGradient') { const g = { __g: ++gid, addColorStop: (...b) => log.push('grad#' + g.__g + '.addColorStop(' + b.map(fmt).join(',') + ')') }; return g; }
        return undefined;
      };
    },
    set(t, k, v) { t[k] = v; log.push('set ' + String(k) + '=' + fmt(v)); return true; },
  });
  return { ctx, log };
}
function seeded(seed = 123456789) { let s = seed; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
function withRandom(fn, rnd) { const real = Math.random; Math.random = rnd; try { return fn(); } finally { Math.random = real; } }
const hash = (lines) => createHash('sha256').update(lines.join('\n')).digest('hex').slice(0, 16);

// ---- a graph in the shape map-ctl.js builds: the core plus n nodes on a circle, a link from the core to each, and any extra links
const KINDS = ['pkg', 'skill', 'proj', 'file', 'int', 'tool', 'leaf'];
function graph(n, seed, extra) {
  const r = seeded(seed), nodes = [{ id: 'core', label: 'Escanor', k: 'core', x: 0, y: 0, hx: 0, hy: 0, vx: 0, vy: 0, r: 22 }], links = [];
  for (let i = 0; i < n; i++) {
    const ang = (i / n) * TAU - Math.PI / 2, hx = Math.cos(ang), hy = Math.sin(ang);
    nodes.push({ id: 'p' + i, label: 'Node ' + i, k: KINDS[i % 7], x: hx, y: hy, hx, hy, vx: 0, vy: 0, r: 8 + (i % 4) * 2 });
    links.push({ a: 0, b: nodes.length - 1, bend: (0.14 + r() * 0.2) * (i % 2 ? 1 : -1), ph: r() * TAU });
  }
  if (extra) extra.forEach(([a, b]) => links.push({ a, b, bend: 0.1, ph: 1 }));
  nodes.forEach((nd, i) => { nd.rev = (i / nodes.length) * 0.5; nd.scale = 0; });
  return { nodes, links };
}
// a bare node for the physics tests
const node = (x, y, o = {}) => Object.assign({ x, y, hx: x, hy: y, vx: 0, vy: 0, r: 10 }, o);
const bare = (nodes, links = []) => ({ nodes, links });

// ---- a map view on a pretend canvas; env can be changed while it runs
function make(opts = {}) {
  const rec = recorder();
  const env = { w: opts.w === undefined ? 800 : opts.w, h: opts.h === undefined ? 600 : opts.h, dpr: opts.dpr === undefined ? 1 : opts.dpr,
    G: opts.G || graph(6, 11), held: -1, sel: 0, reveal: 0, calls: [] };
  const canvas = {
    get clientWidth() { return env.w; }, get clientHeight() { return env.h; },
    get width() { return this._w || 0; }, set width(v) { this._w = v; rec.log.push('canvas.width=' + v); },
    get height() { return this._h || 0; }, set height(v) { this._h = v; rec.log.push('canvas.height=' + v); },
    getContext: (kind) => { env.calls.push(kind); return rec.ctx; },
  };
  const view = m.createMapView({
    canvas, graph: () => env.G, grabbed: () => env.held, selected: () => env.sel, revealAt: () => env.reveal,
    devicePixelRatio: () => env.dpr, random: opts.random || (() => 0.5),
  });
  return { rec, canvas, env, view };
}
const run = (t, frames, dt = 1 / 60, start = 0) => { let now = start; for (let i = 0; i < frames; i++) { now += dt * 1000; withRandom(() => t.view.frame(dt, now), seeded()); } return now; };

// ---- the colours and the easing
check('the colours of the seven kinds of node are the ones the map always had', () => {
  const want = { pkg: [207, 233, 255], skill: [180, 186, 196], proj: [242, 184, 75], file: [201, 149, 79], int: [255, 255, 255], tool: [122, 162, 247], leaf: [160, 200, 235] };
  return JSON.stringify(m.COLORS) === JSON.stringify(want);
});
check('smooth eases 0 to 1: 0 at 0, 1 at 1, half at half, 0.15625 at a quarter, and holds at the ends outside 0..1', () =>
  m.smooth(0) === 0 && m.smooth(1) === 1 && m.smooth(0.5) === 0.5 && near(m.smooth(0.25), 0.15625) && near(m.smooth(0.75), 0.84375)
  && m.smooth(-3) === 0 && m.smooth(7) === 1 && m.smooth(-0.001) === 0 && m.smooth(1.001) === 1);

// ---- the layout scale
check('layoutUnits: one unit is 30% of the shorter side of the canvas, and the nodes, their homes and their speeds are scaled by the change', () => {
  const G = bare([node(1, 2, { hx: 3, hy: 4, vx: 5, vy: 6 }), node(-1, -2, { hx: 0.5, hy: 0.25, vx: -1, vy: 2 })]);
  const u = m.layoutUnits(G, 1000, 500, 1);
  const a = G.nodes[0], b = G.nodes[1];
  return near(u, 150) && near(a.x, 150) && near(a.y, 300) && near(a.hx, 450) && near(a.hy, 600) && near(a.vx, 750) && near(a.vy, 900)
    && near(b.x, -150) && near(b.y, -300) && near(b.hx, 75) && near(b.hy, 37.5) && near(b.vx, -150) && near(b.vy, 300);
});
check('layoutUnits uses the shorter side whichever it is', () => {
  const tall = m.layoutUnits(bare([node(0, 0)]), 400, 900, 1), wide = m.layoutUnits(bare([node(0, 0)]), 900, 400, 1);
  return near(tall, 120) && near(wide, 120);
});
check('layoutUnits measures the springs again in the new scale: the rest length is the distance between the two home places', () => {
  const G = bare([node(0, 0, { hx: 0, hy: 0 }), node(0, 0, { hx: 3, hy: 4 })], [{ a: 0, b: 1, rest: 99 }]);
  const u = m.layoutUnits(G, 200, 200, 1);
  return near(u, 60) && near(G.links[0].rest, 5 * 60);
});
check('layoutUnits keeps the scale and the rest lengths when nothing changed, and keeps a rest length that is already set', () => {
  const G = bare([node(0, 0, { hx: 0, hy: 0 }), node(10, 0, { hx: 10, hy: 0 })], [{ a: 0, b: 1, rest: null }]);
  const u1 = m.layoutUnits(G, 100, 100, 1); const rest1 = G.links[0].rest;
  const x1 = G.nodes[1].x;
  G.links[0].rest = 1234;
  const u2 = m.layoutUnits(G, 100, 100, u1);
  return near(u1, 30) && near(rest1, 300) && u2 === u1 && G.links[0].rest === 1234 && G.nodes[1].x === x1;
});
check('layoutUnits gives a missing rest length (null or 0) a value', () => {
  const G = bare([node(0, 0, { hx: 0, hy: 0 }), node(0, 0, { hx: 2, hy: 0 })], [{ a: 0, b: 1, rest: 0 }]);
  m.layoutUnits(G, 100, 100, 30);
  return near(G.links[0].rest, 2);
});
check('layoutUnits does nothing and returns the old scale when the canvas has no size', () => {
  const G = bare([node(5, 5)], [{ a: 0, b: 0, rest: null }]);
  const u = m.layoutUnits(G, 0, 500, 42), v = m.layoutUnits(G, 500, 0, 42);
  return u === 42 && v === 42 && G.nodes[0].x === 5 && G.links[0].rest === null;
});

// ---- the physics
function step(G, held, dt, unit, random = () => 0.5) { m.stepPhysics(G, held, dt, unit, random); return G; }
check('two nodes push each other apart along the line between them, with a force of 5500 * unit^2 / 22500 / distance^2 (unit 150 = 5500)', () => {
  const G = bare([node(0, 0, { r: 1 }), node(100, 0, { r: 1 }), node(-100, 0, { r: 1 })]);
  step(G, -1, 0.01, 150);
  // node 1 and node 2 are 200 apart (force 5500/40000), node 0 is 100 from each (force 0.55) but never moves; nothing else acts on them
  const f = 5500 / 10000, g = 5500 / 40000, dt = 0.01, damp = Math.exp(-5 * dt);
  return G.nodes[0].vx === 0 && G.nodes[0].x === 0
    && near(G.nodes[1].vx, (f * dt + g * dt) * damp, 1e-12) && near(G.nodes[2].vx, -(f * dt + g * dt) * damp, 1e-12) && G.nodes[1].vy === 0 && G.nodes[2].vy === 0;
});
check('the force scales with the square of the unit: unit 300 gives four times the push of unit 150', () => {
  const a = step(bare([node(0, 0, { r: 1 }), node(100, 0, { r: 1 })]), -1, 0.01, 150).nodes[1].vx;
  const b = step(bare([node(0, 0, { r: 1 }), node(100, 0, { r: 1 })]), -1, 0.01, 300).nodes[1].vx;
  return a > 0 && near(b / a, 4, 1e-9);
});
check('two nodes closer than their radii plus 14 are pushed apart harder, by (that gap) * 60', () => {
  const near1 = step(bare([node(0, 0, { r: 1 }), node(10, 0, { r: 10 })]), -1, 0.01, 150).nodes[1].vx; // minD 1+10+14 = 25, d = 10
  const far = step(bare([node(0, 0, { r: 1 }), node(26, 0, { r: 10 })]), -1, 0.01, 150).nodes[1].vx;
  const damp = Math.exp(-5 * 0.01);
  return near(near1, (5500 / 100 + 15 * 60) * 0.01 * damp, 1e-9) && near(far, (5500 / 676) * 0.01 * damp, 1e-9);
});
check('the core (node 0) never moves and is never pushed, and the node the mouse holds is never moved by anything', () => {
  const G = bare([node(0, 0), node(5, 0), node(0, 5), node(30, 30, { hx: 100, hy: 100, vx: 7, vy: 8 })], [{ a: 0, b: 1, rest: 100 }, { a: 1, b: 3, rest: 5 }]);
  step(G, 3, 0.02, 150);
  const core = G.nodes[0], held = G.nodes[3];
  return core.x === 0 && core.y === 0 && core.vx === 0 && core.vy === 0 && held.x === 30 && held.y === 30 && held.vx === 7 && held.vy === 8
    && (G.nodes[1].x !== 5 || G.nodes[1].vx !== 0) && G.nodes[2].vy !== 0;
});
check('a held node still pushes and pulls the others', () => {
  const held = bare([node(0, 0, { r: 1 }), node(20, 0, { r: 1 }), node(40, 0, { r: 1 })], [{ a: 1, b: 2, rest: 100 }]);
  step(held, 1, 0.01, 150);
  return held.nodes[2].vx > 0 && held.nodes[2].vx !== 0 && held.nodes[1].vx === 0;
});
check('a link is a spring: it pulls the two ends together when longer than its rest length, apart when shorter, with a force of 9 per unit of stretch', () => {
  const longer = bare([node(0, 0, { r: 0 }), node(100, 0, { r: 0 })], [{ a: 0, b: 1, rest: 60 }]);
  const shorter = bare([node(0, 0, { r: 0 }), node(100, 0, { r: 0 })], [{ a: 0, b: 1, rest: 150 }]);
  const dt = 0.01, damp = Math.exp(-5 * dt), rep = 5500 / 10000 * dt;
  step(longer, -1, dt, 150); step(shorter, -1, dt, 150);
  return near(longer.nodes[1].vx, (rep - 40 * 9 * dt) * damp, 1e-9) && near(shorter.nodes[1].vx, (rep + 50 * 9 * dt) * damp, 1e-9);
});
check('a link between two nodes that are not the core moves both ends, in opposite directions; a link from the core moves only the other end', () => {
  const G = bare([node(0, 0), node(100, 0, { r: 0 }), node(300, 0, { r: 0 })], [{ a: 1, b: 2, rest: 50 }]);
  step(G, -1, 0.01, 1e-9); // with no repulsion
  const pulls = G.nodes[1].vx > 0 && G.nodes[2].vx < 0 && near(G.nodes[1].vx, -G.nodes[2].vx, 1e-12);
  const H = bare([node(0, 0), node(100, 0, { r: 0 })], [{ a: 0, b: 1, rest: 50 }]);
  step(H, -1, 0.01, 1e-9);
  return pulls && H.nodes[0].vx === 0 && H.nodes[1].vx < 0;
});
check('every node but the core is pulled toward its home place with a force of 4 per unit and slowed by exp(-5 dt)', () => {
  const G = bare([node(0, 0), node(100, 200, { hx: 140, hy: 170, r: 0 })]);
  step(G, -1, 0.02, 1e-9);
  const dt = 0.02, damp = Math.exp(-5 * dt), vx = 40 * 4 * dt * damp, vy = -30 * 4 * dt * damp;
  return near(G.nodes[1].vx, vx, 1e-9) && near(G.nodes[1].vy, vy, 1e-9) && near(G.nodes[1].x, 100 + vx * dt, 1e-9) && near(G.nodes[1].y, 200 + vy * dt, 1e-9);
});
check('the speed of a node is cut at 1500 and keeps its direction', () => {
  const G = bare([node(0, 0), node(0, 0, { vx: 3000, vy: -4000, hx: 0, hy: 0 })]);
  step(G, -1, 0.001, 1e-9, () => 0.5);
  const v = G.nodes[1], sp = Math.hypot(v.vx, v.vy);
  return near(sp, 1500, 1e-6) && v.vx > 0 && v.vy < 0 && near(v.vx / v.vy, -0.75, 1e-9);
});
check('the step is cut at 0.033 seconds: a step of 1 second moves nodes exactly as much as a step of 0.033, and a step of 0.032 moves them less', () => {
  const mk = () => bare([node(0, 0), node(10, 20, { hx: 50, hy: -30 }), node(15, 22, { hx: -50, hy: 30 })], [{ a: 0, b: 1, rest: 5 }]);
  const a = step(mk(), -1, 1, 150), b = step(mk(), -1, 0.033, 150), c = step(mk(), -1, 0.032, 150);
  return a.nodes.every((n, i) => n.x === b.nodes[i].x && n.vy === b.nodes[i].vy) && c.nodes[1].x !== b.nodes[1].x && Math.abs(c.nodes[1].vx) < Math.abs(b.nodes[1].vx) + 1e9;
});
check('two nodes on the very same spot (closer than 1) are pushed apart in a direction taken from the random numbers; nothing else calls random', () => {
  const asked = []; const seq = [0.9, 0.2];
  const G = bare([node(0, 0), node(100, 100, { r: 0 }), node(100.2, 100.2, { r: 0 })]);
  m.stepPhysics(G, -1, 0.01, 150, () => { const v = seq[asked.length] === undefined ? 0.5 : seq[asked.length]; asked.push(v); return v; });
  // the first two numbers are the direction (0.4, -0.3) from the first node to the second: the second goes that way, the first the other way
  const away = G.nodes[2].vx > 0 && G.nodes[1].vx < 0 && G.nodes[2].vy < 0 && G.nodes[1].vy > 0 && near(G.nodes[2].vx / -G.nodes[2].vy, 0.4 / 0.3, 1e-3);
  const apart = bare([node(0, 0), node(50, 0), node(0, 50)]); let calls = 0;
  m.stepPhysics(apart, -1, 0.01, 150, () => { calls++; return 0.5; });
  return asked.length === 2 && away && calls === 0;
});
check('only nodes closer than 1 are treated as being on the same spot: at a distance of exactly 1 or 1.2 random is not asked', () => {
  const asks = (gap) => { let calls = 0; m.stepPhysics(bare([node(0, 0), node(100, 100, { r: 0 }), node(100 + gap, 100, { r: 0 })]), -1, 0.01, 150, () => { calls++; return 0.5; }); return calls; };
  return asks(1) === 0 && asks(1.2) === 0 && asks(0.9) === 2;
});
check('a spring whose two ends are on the same spot does not turn anything into NaN', () => {
  const G = bare([node(0, 0), node(100, 100, { r: 0 }), node(100, 100, { r: 0 })], [{ a: 1, b: 2, rest: 50 }]);
  step(G, -1, 0.01, 150, () => 0.9);
  return G.nodes.every((n) => Number.isFinite(n.x) && Number.isFinite(n.y) && Number.isFinite(n.vx) && Number.isFinite(n.vy));
});
check('a node with no neighbour near it just settles toward home: it stops when it is home and not moving', () => {
  const G = bare([node(0, 0), node(100, 100, { hx: 100, hy: 100, r: 0 })]);
  step(G, -1, 0.02, 1e-9);
  return near(G.nodes[1].x, 100, 1e-6) && near(G.nodes[1].y, 100, 1e-6) && near(G.nodes[1].vx, 0, 1e-6);
});
check('with no nodes or only the core a step does nothing and does not throw', () => {
  const G = bare([node(0, 0)]); step(G, -1, 0.02, 150); step(bare([]), -1, 0.02, 150);
  return G.nodes[0].x === 0 && G.nodes[0].vx === 0;
});

// ---- the canvas size
check('createMapView asks the canvas for its 2d context once, when it is made', () => {
  const t = make(); run(t, 3);
  return t.env.calls.length === 1 && t.env.calls[0] === '2d';
});
check('a canvas with no size is left alone: nothing drawn, not resized, the physics not stepped', () => {
  const t = make({ w: 0, h: 600 }); run(t, 2);
  const u = make({ w: 800, h: 0 }); run(u, 2);
  return t.rec.log.length === 0 && u.rec.log.length === 0 && t.canvas.width === 0 && u.canvas.height === 0 && t.env.G.nodes[1].x === Math.cos(-Math.PI / 2) + 0 * 1 && u.env.G.nodes[2].vx === 0;
});
check('the canvas gets the css size times the pixel ratio, rounded; the ratio is cut at 2', () => {
  const t = make({ w: 801, h: 601, dpr: 1.5 }); run(t, 1);
  const u = make({ w: 800, h: 600, dpr: 3 }); run(u, 1);
  return t.canvas.width === 1202 && t.canvas.height === 902 && u.canvas.width === 1600 && u.canvas.height === 1200;
});
check('a missing or zero pixel ratio counts as 1', () => {
  const t = make({ dpr: 0 }); run(t, 1);
  const u = make({ dpr: undefined }); u.env.dpr = undefined; run(u, 1);
  return t.canvas.width === 800 && u.canvas.width === 800;
});
check('the canvas is resized only when its size or the pixel ratio changes', () => {
  const t = make(); const widths = () => t.rec.log.filter((l) => l.startsWith('canvas.width=')).length;
  let now = run(t, 3);
  const a = widths(); t.env.w = 400; now = run(t, 1, 1 / 60, now);
  const b = widths(); t.env.dpr = 2; now = run(t, 2, 1 / 60, now);
  const c = widths(); t.env.h = 300; run(t, 1, 1 / 60, now);
  return a === 1 && b === 2 && c === 3 && widths() === 4 && t.canvas.width === 800 && t.canvas.height === 600;
});
check('every frame sets the pixel-ratio transform, clears the whole canvas in css pixels and starts from source-over', () => {
  const t = make({ dpr: 2 }); run(t, 1);
  const i = t.rec.log.indexOf('setTransform(2,0,0,2,0,0)');
  return i >= 0 && t.rec.log[i + 1] === 'clearRect(0,0,800,600)' && t.rec.log[i + 2] === 'set globalCompositeOperation="source-over"';
});
check('the layout scale follows the canvas: after the first frame the nodes are in pixels (unit = 30% of the shorter side), and a resize rescales them', () => {
  const t = make({ G: graph(3, 5) }); run(t, 1);
  const n1 = t.env.G.nodes[1], first = Math.hypot(n1.hx, n1.hy);
  t.env.w = 400; t.env.h = 300; run(t, 1);
  return near(first, 180, 1e-6) && near(Math.hypot(n1.hx, n1.hy), 90, 1e-6);
});
check('resetScale starts the scale again from 1: a new graph in layout units is brought to pixels, and without it the new graph would stay tiny', () => {
  const t = make({ G: graph(3, 5) }); let now = run(t, 2);
  t.env.G = graph(3, 6); t.view.resetScale(); now = run(t, 1, 1 / 60, now);
  const scaled = Math.hypot(t.env.G.nodes[1].hx, t.env.G.nodes[1].hy);
  const u = make({ G: graph(3, 5) }); let n2 = run(u, 2);
  u.env.G = graph(3, 6); run(u, 1, 1 / 60, n2);
  return near(scaled, 180, 1e-6) && near(Math.hypot(u.env.G.nodes[1].hx, u.env.G.nodes[1].hy), 1, 1e-6);
});
check('the page can swap the graph, the selection, the held node and the reveal time between frames: every frame reads them again', () => {
  const t = make({ G: graph(2, 7) }); let now = run(t, 20);
  t.env.G = graph(4, 8); t.view.resetScale(); t.env.sel = 3; t.env.held = 2; t.env.reveal = now;
  const before = t.rec.log.length; now = run(t, 1, 1 / 60, now);
  const fresh = t.rec.log.slice(before);
  return t.env.G.nodes.length === 5 && fresh.filter((l) => l.startsWith('arc(')).length === 0 && t.env.G.nodes[2].vx === 0;
});

// ---- the reveal and what is drawn
// the drawing calls of the frame after `frames - 1` earlier ones
function lastFrame(t, frames) { const now = run(t, frames - 1); const mark = t.rec.log.length; run(t, 1, 1 / 60, now); return t.rec.log.slice(mark); }
const arcs = (log) => log.filter((l) => l.startsWith('arc('));
const texts = (log) => log.filter((l) => l.startsWith('fillText('));
// a scene with one node of kind `k` (index 1) whose own reveal scale is `scale` at the moment drawn; the core is index 0
function sceneAt(scale, k = 'pkg') {
  let lo = 0, hi = 1;
  for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (m.smooth(mid) < scale) lo = mid; else hi = mid; }
  const t = make({ G: graph(1, 3) }); t.env.G.nodes[1].k = k; t.env.G.nodes[0].rev = 0; t.env.G.nodes[1].rev = 0; t.env.reveal = 0;
  const mark = t.rec.log.length; withRandom(() => t.view.frame(1 / 60, lo * 0.22 * 1000), seeded());
  return { t, log: t.rec.log.slice(mark) };
}
const grads = (log) => log.filter((l) => l.startsWith('createRadialGradient('));
check('at the moment the map is opened no node, no link and no label is drawn yet, only the core and the caption', () => {
  const t = make(); t.env.reveal = 0; withRandom(() => t.view.frame(1 / 60, 0), seeded());
  return grads(t.rec.log).length === 0 && !t.rec.log.some((l) => l.startsWith('moveTo(')) && texts(t.rec.log).length === 1;
});
check('nodes appear one after another: node i is revealed from (i / count) * 0.5 seconds on, over 0.22 seconds', () => {
  const t = make({ G: graph(5, 3) }); t.env.reveal = 0;
  withRandom(() => t.view.frame(1 / 60, 100), seeded()); // 0.1 s: the core (rev 0) is up and node 1 (rev 1/6*0.5 = 0.083) has just begun
  const s = t.env.G.nodes.map((n) => n.scale);
  return near(s[0], m.smooth(0.1 / 0.22), 1e-9) && near(s[1], m.smooth((0.1 - 0.5 / 6) / 0.22), 1e-9) && s[2] === 0 && s[5] === 0;
});
check('the reveal is counted from the moment the page gives (revealAt), in seconds', () => {
  const t = make({ G: graph(2, 3) }); t.env.reveal = 5000; withRandom(() => t.view.frame(1 / 60, 5100), seeded());
  return near(t.env.G.nodes[0].scale, m.smooth(0.1 / 0.22), 1e-9);
});
check('after the reveal every node is at full size (scale 1) and has its label', () => {
  const t = make({ G: graph(4, 3) }); const log = lastFrame(t, 130);
  return t.env.G.nodes.every((n) => n.scale === 1) && texts(log).length === 5 && texts(log).filter((l) => /Node \d/.test(l)).length === 4;
});
check('a node is drawn only once it is bigger than 0.01 (halo and disc) and its label only once it is bigger than 0.4', () => {
  const faint = sceneAt(0.005), low = sceneAt(0.3), mid = sceneAt(0.5), top = sceneAt(0.4000001);
  const labels = (r) => texts(r.log).filter((l) => l.includes('Node 0'));
  const disc = (r, sc) => { const n = r.t.env.G.nodes[1]; return r.log.some((l) => l.startsWith('arc(') && l.endsWith(',' + String(Number((n.r * sc).toFixed(9))) + ',0,' + String(Number(TAU.toFixed(9))) + ')')); };
  const edge = sceneAt(0.0101), under = sceneAt(0.0099), under4 = sceneAt(0.3999999);
  return !disc(faint, 0.005) && disc(low, 0.3) && labels(low).length === 0 && disc(mid, 0.5) && labels(mid).length === 1
    && disc(edge, 0.0101) && !disc(under, 0.0099) && labels(top).length === 1 && labels(under4).length === 0;
});
check('a node or a link whose scale is exactly 0.01 is still hidden (this time makes smooth() give exactly 0.01)', () => {
  const t = make({ G: graph(1, 3) }); t.env.G.nodes.forEach((n) => { n.rev = 0; }); t.env.reveal = 0;
  withRandom(() => t.view.frame(1 / 60, 12.958689871202957), seeded());
  const sc = t.env.G.nodes.map((n) => n.scale);
  return sc[0] === 0.01 && sc[1] === 0.01 && !t.rec.log.some((l) => l.startsWith('quadraticCurveTo(')) && !t.rec.log.some((l) => l.startsWith('createRadialGradient('));
});
check('a link is drawn only once both of its ends are bigger than 0.01: one end still hidden means no curve', () => {
  const t = make({ G: graph(2, 3) }); const G = t.env.G; G.nodes.forEach((n) => { n.rev = 0; });
  G.nodes[2].rev = 100; t.env.reveal = 0; withRandom(() => t.view.frame(1 / 60, 500), seeded());
  return t.rec.log.filter((l) => l.startsWith('quadraticCurveTo(')).length === 1;
});
check('a link is a curve from one node to the other, bent sideways by its own bend plus a slow wobble of 0.03 with the time', () => {
  const at = (ms) => { const t = make({ G: graph(1, 3) }); t.env.G.nodes.forEach((n) => { n.rev = 0; }); t.env.reveal = 0; const l = t.env.G.links[0]; l.bend = 0.2; l.ph = 0.5;
    const mark = t.rec.log.length; withRandom(() => t.view.frame(1 / 60, ms), seeded()); const log = t.rec.log.slice(mark);
    const mv = log.find((x) => x.startsWith('moveTo(')), q = log.find((x) => x.startsWith('quadraticCurveTo(')); return { mv, q, t, l }; };
  const r = at(3000), nd = r.t.env.G.nodes[1];
  const x1 = 400, y1 = 300, x2 = 400 + nd.x, y2 = 300 + nd.y, dx = x2 - x1, dy = y2 - y1, bend = 0.2 + Math.sin(3000 / 2800 + 0.5) * 0.03;
  const want = 'quadraticCurveTo(' + [(x1 + x2) / 2 + dy * bend, (y1 + y2) / 2 - dx * bend, x2, y2].map((v) => String(Number(v.toFixed(9)))).join(',') + ')';
  return r.mv === 'moveTo(400,300)' && r.q === want && at(3700).q !== r.q;
});
check('a link is a thin pale line whose strength is 0.3 times the smaller of its two ends\' scales', () => {
  const t = make({ G: graph(1, 3) }); const log = lastFrame(t, 130);
  const link = log.filter((l) => l.startsWith('set strokeStyle="rgba(190,215,235,'));
  const half = sceneAt(0.5).log.filter((l) => l.startsWith('set strokeStyle="rgba(190,215,235,'));
  return link.length === 1 && link[0] === 'set strokeStyle="rgba(190,215,235,0.300)"' && log.includes('set lineWidth=1.2') && log.includes('setLineDash([])')
    && half.length === 1 && half[0] === 'set strokeStyle="rgba(190,215,235,0.150)"';
});
check('each node is a coloured halo (additive, 2.6 times its radius) and a disc (source-over) in its kind\'s colour; the radius is the node\'s radius times its scale', () => {
  const t = make({ G: graph(2, 3) }); const log = lastFrame(t, 130);
  const N = t.env.G.nodes, n1 = N[1];
  const x = 400 + n1.x, y = 300 + n1.y, f = (v) => String(Number(v.toFixed(9)));
  return log.includes('createRadialGradient(' + [x, y, 0, x, y, n1.r * 2.6].map(f).join(',') + ')') && log.includes('arc(' + [x, y, n1.r * 2.6, 0, TAU].map(f).join(',') + ')')
    && log.includes('arc(' + [x, y, n1.r, 0, TAU].map(f).join(',') + ')') && log.includes('set globalCompositeOperation="lighter"')
    && log.some((l) => l.startsWith('grad#') && l.includes('addColorStop(0,"rgba(207,233,255,0.200)")')) && log.some((l) => l.startsWith('grad#') && l.includes('addColorStop(1,"rgba(255,255,255,0)")'))
    && log.includes('set fillStyle="rgba(207,233,255,0.750)"') && log.includes('set fillStyle="rgba(180,186,196,0.750)"');
});
check('a node smaller than full size has a smaller disc: the radius follows the scale', () => {
  const { t, log } = sceneAt(0.5); const n1 = t.env.G.nodes[1], x = 400 + n1.x, y = 300 + n1.y;
  return log.includes('arc(' + [x, y, n1.r * 0.5].map((v) => String(Number(v.toFixed(9)))).join(',') + ',0,' + String(Number(TAU.toFixed(9))) + ')');
});
check('a node of a kind with no colour is white', () => {
  const { log } = sceneAt(1, 'mystery');
  return log.includes('set fillStyle="rgba(255,255,255,0.750)"') && log.some((l) => l.includes('addColorStop(0,"rgba(255,255,255,0.200)")'));
});
check('every kind has its own colour: the disc of each kind uses its entry of COLORS', () => {
  return Object.entries(m.COLORS).every(([k, c]) => sceneAt(1, k).log.includes('set fillStyle="rgba(' + c.join(',') + ',0.750)"'));
});
check('the selected node has a stronger halo (0.4 instead of 0.2) and a pale ring 4 pixels outside it; the others have neither', () => {
  const sel = make({ G: graph(2, 3) }); sel.env.sel = 2; const a = lastFrame(sel, 130);
  const none = make({ G: graph(2, 3) }); none.env.sel = 0; const b = lastFrame(none, 130);
  const n2 = sel.env.G.nodes[2], x = 400 + n2.x, y = 300 + n2.y, f = (v) => String(Number(v.toFixed(9)));
  const strong = (log) => log.filter((l) => l.includes('addColorStop(0,') && l.includes(',0.400)')).length;
  const rings = (log) => log.filter((l) => l === 'set strokeStyle="rgba(143,216,255,0.9)"').length;
  return strong(a) === 1 && rings(a) === 1 && a.includes('arc(' + [x, y, n2.r + 4, 0, TAU].map(f).join(',') + ')') && a.includes('set lineWidth=1.5')
    && strong(b) === 0 && rings(b) === 0;
});
check('the core (node 0) is drawn by drawCore at the middle, not as a disc, and is never given the selected ring', () => {
  const t = make({ G: graph(1, 3) }); t.env.sel = 0; const log = lastFrame(t, 130);
  const i = log.indexOf('translate(400,300)');
  return log.filter((l) => l === 'set strokeStyle="rgba(143,216,255,0.9)"').length === 0 && i > 0 && log[i - 1] === 'save()' && log.some((l, j) => j > i && l === 'restore()');
});
check('the core grows in over 0.3 seconds: it is not drawn at the start and is drawn after', () => {
  const t = make({ G: graph(1, 3) }); t.env.reveal = 0; withRandom(() => t.view.frame(1 / 60, 0), seeded());
  const early = t.rec.log.includes('translate(400,300)') && t.rec.log.some((l) => l.startsWith('createLinearGradient('));
  const u = make({ G: graph(1, 3) }); u.env.reveal = 0; withRandom(() => u.view.frame(1 / 60, 400), seeded());
  return early === false && u.rec.log.some((l) => l.startsWith('createLinearGradient('));
});
check('labels: pkg, proj and int are bold 11px and brighter (0.85); the others are 10px and dimmer (0.7); each sits 7 pixels above its disc', () => {
  const bold = sceneAt(1, 'pkg'), small = sceneAt(1, 'skill'), proj = sceneAt(1, 'proj'), int = sceneAt(1, 'int');
  const n = bold.t.env.G.nodes[1], y = 300 + n.y - n.r - 7, x = 400 + n.x, f = (v) => String(Number(v.toFixed(9)));
  const has = (r, font, fill) => r.log.includes('set font="' + font + ' \'IBM Plex Sans\', system-ui, sans-serif"') && r.log.includes('set fillStyle="rgba(' + fill + ')"');
  return has(bold, '600 11px', '235,245,255,0.850') && has(proj, '600 11px', '235,245,255,0.850') && has(int, '600 11px', '235,245,255,0.850')
    && has(small, '10px', '190,205,220,0.700') && !has(small, '600 11px', '235,245,255,0.850')
    && bold.log.includes('fillText("Node 0",' + f(x) + ',' + f(y) + ')') && bold.log.includes('set textAlign="center"');
});
check('every frame ends with the caption "Escanor" under the core: bold 12px, centred, 0.8 strong once the core is in', () => {
  const t = make(); const log = lastFrame(t, 130);
  const cap = log.length - 1, y = 300 + 600 * 0.085 * 1.5 + 14;
  return log[cap] === 'fillText("Escanor",400,' + String(Number(y.toFixed(9))) + ')' && log[cap - 1] === 'set textAlign="center"'
    && log[cap - 2] === 'set font="600 12px \'IBM Plex Sans\', system-ui, sans-serif"' && log[cap - 3] === 'set fillStyle="rgba(235,245,255,0.800)"';
});
check('the caption fades in with the core: invisible at the start', () => {
  const t = make(); t.env.reveal = 0; withRandom(() => t.view.frame(1 / 60, 0), seeded());
  return t.rec.log.includes('set fillStyle="rgba(235,245,255,0.000)"');
});

// ---- golden record: the drawing calls of nine scenarios, measured on the code before it was moved (3808e43)
function scenario(fn) {
  return withRandom(() => {
    const env = { w: 800, h: 600, dpr: 1, held: -1, sel: 0, reveal: 0, G: null }, rec = recorder();
    const canvas = {
      get clientWidth() { return env.w; }, get clientHeight() { return env.h; },
      get width() { return this._w || 0; }, set width(v) { this._w = v; rec.log.push('canvas.width=' + v); },
      get height() { return this._h || 0; }, set height(v) { this._h = v; rec.log.push('canvas.height=' + v); },
      getContext: () => rec.ctx,
    };
    const v = m.createMapView({ canvas, graph: () => env.G, grabbed: () => env.held, selected: () => env.sel, revealAt: () => env.reveal, devicePixelRatio: () => env.dpr, random: () => Math.random() });
    let now = 0;
    const go = (frames, dt = 1 / 60) => { for (let i = 0; i < frames; i++) { now += dt * 1000; v.frame(dt, now); } };
    fn(env, v, go, () => now);
    return rec.log;
  }, seeded(987654321));
}
// the golden graphs use their own generator (the same as the one the numbers were measured with)
function gold(n, seed, extra) { return graph(n, seed, extra); }
const GOLDEN = [
  ['six nodes and two extra links, 150 frames', (env, v, go) => { env.G = gold(6, 11, [[1, 2], [3, 4]]); go(150); }, '54556e6fd4575deb', 72609],
  ['a resize, a bigger pixel ratio (cut at 2) and a selected node', (env, v, go) => { env.G = gold(7, 12); env.w = 1000; env.h = 700; env.dpr = 2; env.sel = 2; go(60); env.w = 600; env.h = 500; env.dpr = 3; go(60); env.dpr = 1.5; go(10); }, '382292087dcb435e', 63230],
  ['a node held by the mouse and then let go', (env, v, go) => { env.G = gold(5, 13, [[2, 3]]); go(30); env.held = 3; env.G.nodes[3].x = 40; env.G.nodes[3].y = -60; go(100); env.held = -1; go(50); }, '242d0ae04e84c14f', 84280],
  ['only the core', (env, v, go) => { env.G = gold(0, 14); go(60); }, 'a78f7fa3e6055ce2', 18149],
  ['a new graph after resetScale', (env, v, go, nowFn) => { env.G = gold(4, 15); go(50); env.G = gold(6, 16, [[1, 5]]); v.resetScale(); env.reveal = nowFn(); go(80); }, '731a2cfe63f0c78b', 53836],
  ['a canvas with no size, then a size, then none again', (env, v, go) => { env.G = gold(3, 17); env.w = 0; env.h = 0; go(10); env.w = 640; env.h = 480; go(20); env.h = 0; go(5); }, 'd9112a117308cc9a', 6846],
  ['two nodes on the same spot', (env, v, go) => { env.G = gold(4, 18); const N = env.G.nodes; N[2].x = N[1].x = 0.2; N[2].y = N[1].y = 0.2; N[1].hx = N[2].hx = 0.2; N[1].hy = N[2].hy = 0.2; go(40); }, '668c70379c1be09a', 14073],
  ['very long steps (0.5 s)', (env, v, go) => { env.G = gold(5, 19); go(5, 0.5); go(60); }, 'a7fd5e8ec738e843', 28585],
  ['a node flung at an absurd speed', (env, v, go) => { env.G = gold(3, 20); env.G.nodes[1].vx = 99999; env.G.nodes[1].vy = -99999; go(40); }, '2baa183443f0b491', 13429],
];
for (const [name, fn, want, lines] of GOLDEN) {
  check('golden record: ' + name + ' draws exactly what it drew before the move (' + lines + ' calls, hash ' + want + ')', () => {
    const log = scenario(fn);
    if (log.length !== lines || hash(log) !== want) console.log('     got ' + log.length + ' calls, hash ' + hash(log));
    return log.length === lines && hash(log) === want;
  });
}

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
