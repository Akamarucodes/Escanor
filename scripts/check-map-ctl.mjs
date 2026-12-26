// Behaviour tests for the Skills map controller (src/map-ctl.js, P70): the graph of saved analyses, which node is selected, the detail panel,
// picking and dragging a node with the mouse, and moving the selection with the keyboard. The drawing and the physics stay in main.js; they read
// the graph, the selected node, the grabbed node and the reveal time from the controller.
// It runs the real code against a small stand-in for the page (a canvas with real event bubbling, a detail panel) and scripted answers from the
// app, so what is checked is what ends up on the page, not what the source says. New in P70: an answer to an older "load the analyses" request that
// arrives after a newer one is thrown away (before, it replaced the newer graph and put the selection back on the core).
// New in P114: the detail panel of a saved analysis ends with an actions area holding a Delete this analysis button. It asks first (Delete or Keep it), calls
// delete_analysis with the row id of the analysis shown, reloads the map afterwards and says what happened to the evidence file; a failure leaves the map as it was.
let createMap, analysisDetail;
try {
  ({ createMap } = await import('../src/map-ctl.js'));
  ({ analysisDetail } = await import('../src/tools-ui.js'));
} catch (e) {
  console.log('FAIL could not load src/map-ctl.js: ' + e.message);
  process.exit(1);
}

const checks = [];
function check(name, fn) {
  const done = (ok) => checks.push([name, ok === true]);
  return Promise.resolve().then(fn).then(done, (e) => { console.log('     threw: ' + (e && e.stack || e)); done(false); });
}
const tick = () => new Promise((r) => setTimeout(r, 0));
const settle = async () => { for (let i = 0; i < 12; i++) await tick(); };
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const near = (a, b) => Math.abs(a - b) < 1e-9;
const TAU = Math.PI * 2;

// A stand-in for page elements. textContent reads like the real one (own text plus the children's); writing replaces the children.
let focused = null; // the element that last took the keyboard focus
function node(tag) {
  const n = {
    tag, className: '', parent: null, children: [], listeners: {}, _text: '',
    get textContent() { return n._text + n.children.map((c) => c.textContent).join(''); },
    set textContent(v) { n.children.forEach((c) => { c.parent = null; }); n.children = []; n._text = String(v); },
    appendChild(c) { if (c.parent) c.remove(); c.parent = n; n.children.push(c); return c; },
    remove() { if (n.parent) { n.parent.children.splice(n.parent.children.indexOf(n), 1); n.parent = null; } },
    focus() { if (!n.disabled) focused = n; },
    contains(x) { for (; x; x = x.parent) if (x === n) return true; return false; },
    addEventListener(type, fn) { (n.listeners[type] = n.listeners[type] || []).push(fn); },
  };
  return n;
}
function fire(target, type, init = {}) {
  const ev = Object.assign({ type, target, defaultPrevented: false }, init);
  ev.preventDefault = () => { ev.defaultPrevented = true; };
  (target.listeners[type] || []).slice().forEach((fn) => fn.call(target, ev));
  return ev;
}

const A = [
  { id: 3, name: 'sales.csv', folder: '/data', created_ms: 1700000000000, card: { rows: [['Rows', '120'], ['Mean', '4.5']], confidence: 'high', coverage: '100%' } },
  { id: 2, name: 'sales.csv', card: { rows: [['Rows', '90']] } },
  { id: 1, name: 'notes.txt', card: {} },
];
const many = (n) => Array.from({ length: n }, (_, i) => ({ id: n - i, name: 'a' + (n - i), card: {} }));
const CORE_TEXT = 'The orb. It speeds up while Escanor works and shows which tool is running.';
const NONE_YET = ' No analyses are saved yet. Finish one in a chat and it appears here.';

// The canvas is 400 x 300 at (100, 50): its centre is at (300, 200) on the screen.
function setup(opts = {}) {
  const ui = { t: 1000, calls: [], logs: [], graphs: 0, captured: [], classes: new Set() };
  const canvas = node('canvas');
  canvas.getBoundingClientRect = () => ({ left: 100, top: 50, width: 400, height: 300 });
  canvas.setPointerCapture = (id) => { ui.captured.push(id); };
  canvas.classList = { add: (c) => ui.classes.add(c), remove: (c) => ui.classes.delete(c), contains: (c) => ui.classes.has(c) };
  const detail = node('div');
  focused = null;
  const body = node('body');
  // like a browser: a focused element that was taken off the page leaves the focus on the body
  const doc = { createElement: (tag) => node(tag), body, get activeElement() { return focused && (focused === canvas || focused === ui.other || detail.contains(focused)) ? focused : body; } };
  ui.doc = doc;
  const answers = opts.answers || [];
  const invoke = (cmd, args) => { ui.calls.push([cmd, args]); if (!answers.length) return Promise.resolve(opts.list === undefined ? A : opts.list); const a = answers.shift(); return typeof a === 'function' ? a() : a; };
  let r = 0; const seq = opts.random;
  const random = () => (seq ? seq[r++ % seq.length] : 0.5);
  const ctl = createMap({ canvas, detail, doc, invoke, now: () => ui.t, random, onGraph: () => { ui.graphs++; }, log: (m, e) => { ui.logs.push([m, String(e && e.message || e)]); } });
  const shown = () => detail.children.filter((c) => c.className !== 'actions').map((c) => c.className + ':' + c.textContent);
  // put the nodes where the page's layout would have them: pixels from the centre
  const place = (spots) => { spots.forEach((s, i) => { const nd = ctl.graph().nodes[i + 1]; nd.x = s[0]; nd.y = s[1]; }); };
  const down = (x, y, extra = {}) => fire(canvas, 'pointerdown', Object.assign({ clientX: 300 + x, clientY: 200 + y, pointerId: 7 }, extra));
  const move = (x, y) => fire(canvas, 'pointermove', { clientX: 300 + x, clientY: 200 + y });
  const key = (k, extra = {}) => fire(canvas, 'keydown', Object.assign({ key: k }, extra));
  return { ui, canvas, detail, ctl, shown, place, down, move, key };
}
async function loaded(opts) { const s = setup(opts); await s.ctl.open(); return s; }

// ---------- before anything is loaded ----------
await check('createMap is exported and the graph starts as just the core: id core, label Escanor, kind core, radius 22, at the centre, no links', async () => {
  const s = setup(); const g = s.ctl.graph(); const c = g.nodes[0];
  return g.nodes.length === 1 && g.links.length === 0 && c.id === 'core' && c.label === 'Escanor' && c.k === 'core' && c.r === 22 && c.x === 0 && c.y === 0 && c.hx === 0 && c.hy === 0 && c.vx === 0 && c.vy === 0;
});
await check('at the start the core is selected, nothing is grabbed, the reveal time is 0, the app was not asked for anything and nothing was written to the detail panel', async () => {
  const s = setup();
  return s.ctl.selected() === 0 && s.ctl.grabbed() === -1 && s.ctl.revealAt() === 0 && s.ui.calls.length === 0 && s.detail.children.length === 0 && s.ui.graphs === 0;
});
await check('the controller listens on the canvas for pointerdown, pointermove, pointerup, pointercancel and keydown, and for nothing else', async () => {
  const s = setup(); return same(Object.keys(s.canvas.listeners).sort(), ['keydown', 'pointercancel', 'pointerdown', 'pointermove', 'pointerup']);
});

// ---------- the detail panel ----------
await check('showDetail(0) with only the core shows kind Core, the title Escanor and the orb text with the "No analyses are saved yet" sentence', async () => {
  const s = setup(); s.ctl.showDetail(0);
  return same(s.shown(), ['kind:Core', ':Escanor', ':' + CORE_TEXT + NONE_YET]) && s.detail.children[1].tag === 'h3' && s.detail.children[0].tag === 'div';
});
await check('showDetail(0) once analyses are loaded shows the orb text without the "No analyses" sentence', async () => {
  const s = await loaded(); s.ctl.showDetail(0); return same(s.shown(), ['kind:Core', ':Escanor', ':' + CORE_TEXT]);
});
await check('showDetail(n) for an analysis shows kind and title from analysisDetail, then one paragraph per line, and only the real text (no markup)', async () => {
  const s = await loaded(); s.ctl.showDetail(1);
  const v = analysisDetail(A[0], 'sales.csv #3');
  const want = ['kind:' + v.kind, ':' + v.title].concat(v.lines.map((l) => ':' + l));
  return same(s.shown(), want) && v.lines.includes('Rows: 120') && v.lines.includes('REA confidence: high') && s.detail.children[2].tag === 'p' && v.kind === 'Saved analysis' && v.title === 'sales.csv #3';
});
await check('a node that carries no analysis is described like the core (kind Core, its own label)', async () => {
  const s = await loaded(); s.ctl.graph().nodes[1].a = undefined; s.ctl.showDetail(1);
  return s.shown()[0] === 'kind:Core' && s.shown()[1] === ':sales.csv #3';
});
await check('each showDetail replaces what was in the panel (a second call does not stack up paragraphs)', async () => {
  const s = await loaded(); s.ctl.showDetail(1); s.ctl.showDetail(3); s.ctl.showDetail(3);
  return same(s.shown(), ['kind:Saved analysis', ':notes.txt']);
});
await check('a label with markup characters is shown as plain text and the controller never sets innerHTML', async () => {
  const s = await loaded({ list: [{ id: 1, name: '<b>x</b>', card: {} }] }); s.ctl.showDetail(1);
  return s.shown()[1] === ':<b>x</b>' && !('innerHTML' in s.detail) && s.detail.children.every((c) => !('innerHTML' in c));
});

// ---------- loading ----------
await check('open() asks the app for load_analyses, once, with no arguments', async () => {
  const s = setup(); await s.ctl.open(); return same(s.ui.calls, [['load_analyses', undefined]]);
});
await check('open() sets the reveal time to now at once (before the answer), and again when the answer arrives', async () => {
  const d = deferred(); const s = setup({ answers: [d.promise] }); s.ui.t = 2000; const p = s.ctl.open();
  const first = s.ctl.revealAt(); s.ui.t = 2500; d.resolve(A); await p; return first === 2000 && s.ctl.revealAt() === 2500;
});
await check('open() returns the promise of the load, which is done when the graph is in place', async () => {
  const d = deferred(); const s = setup({ answers: [d.promise] }); let done = false; const p = s.ctl.open(); p.then(() => { done = true; });
  await settle(); const before = done; d.resolve(A); await p; return before === false && s.ctl.graph().nodes.length === 4;
});
await check('after the answer the graph is the core plus one node per saved analysis, newest first, same-named ones told apart by #id', async () => {
  const s = await loaded(); const n = s.ctl.graph().nodes;
  return same(n.map((x) => x.label), ['Escanor', 'sales.csv #3', 'sales.csv #2', 'notes.txt']) && same(n.map((x) => x.id), ['core', 'p0', 'p1', 'p2']) && n.slice(1).every((x) => x.k === 'pkg' && x.r === 11);
});
await check('each analysis node keeps its own analysis (the same object) in .a, the core has none', async () => {
  const s = await loaded(); const n = s.ctl.graph().nodes; return n[0].a === undefined && n[1].a === A[0] && n[2].a === A[1] && n[3].a === A[2];
});
await check('the nodes sit on a ring of radius 1 starting at the top (12 o\'clock) and going clockwise, home = start position, at rest', async () => {
  const s = await loaded(); const n = s.ctl.graph().nodes;
  return [1, 2, 3].every((k) => { const ang = ((k - 1) / 3) * TAU - Math.PI / 2; const x = n[k]; return near(x.x, Math.cos(ang)) && near(x.y, Math.sin(ang)) && x.hx === x.x && x.hy === x.y && x.vx === 0 && x.vy === 0; })
    && near(n[1].x, 0) && near(n[1].y, -1) && n[0].x === 0 && n[0].y === 0;
});
await check('the reveal order: node i appears at i / count * 0.5 seconds, every node starts at scale 0', async () => {
  const s = await loaded(); const n = s.ctl.graph().nodes;
  return same(n.map((x) => x.rev), [0, 0.125, 0.25, 0.375]) && n.every((x) => x.scale === 0);
});
await check('there is one link from the core to each analysis node, in order', async () => {
  const s = await loaded(); const l = s.ctl.graph().links; return l.length === 3 && l.every((x, i) => x.a === 0 && x.b === i + 1);
});
await check('a link bends by 0.14 + 0.2 * the first random draw, to one side or the other alternately (even index negative, odd positive), with a phase of the second draw times a full turn', async () => {
  const s = await loaded({ random: [0.25, 0.75, 1, 0, 0.5, 0.5] }); const l = s.ctl.graph().links;
  return near(l[0].bend, -(0.14 + 0.25 * 0.2)) && near(l[0].ph, 0.75 * TAU) && near(l[1].bend, 0.14 + 1 * 0.2) && near(l[1].ph, 0) && near(l[2].bend, -(0.14 + 0.5 * 0.2)) && near(l[2].ph, 0.5 * TAU);
});
await check('no more than 12 analyses are drawn (13 nodes with the core)', async () => {
  const s = await loaded({ list: many(20) }); const n = s.ctl.graph().nodes; return n.length === 13 && n[1].a.id === 20 && n[12].a.id === 9;
});
await check('an answer that is not a list gives just the core, with the "No analyses" text', async () => {
  const s = await loaded({ list: null }); return s.ctl.graph().nodes.length === 1 && s.shown()[2] === ':' + CORE_TEXT + NONE_YET;
});
await check('a new graph puts the selection on the core, shows the core in the panel, lets go of a grabbed node and removes the dragging look', async () => {
  const s = await loaded(); s.place([[100, 0], [0, 100], [-100, 0]]); s.ctl.showDetail(2);
  s.down(100, 0); // grab node 1
  const grabbed = s.ctl.grabbed() === 1 && s.ui.classes.has('dragging');
  await s.ctl.open();
  return grabbed && s.ctl.selected() === 0 && s.ctl.grabbed() === -1 && !s.ui.classes.has('dragging') && s.shown()[0] === 'kind:Core';
});
await check('a new graph is a new object (the page asks graph() each frame) and onGraph is called once for each one, after the graph is in place', async () => {
  const s = setup(); const g0 = s.ctl.graph(); let nodesWhenCalled = -1;
  const t = createMap({ canvas: s.canvas, detail: s.detail, doc: { createElement: node }, invoke: () => Promise.resolve(A), now: () => 1, random: () => 0.5, onGraph: () => { nodesWhenCalled = t.graph().nodes.length; }, log() {} });
  await t.open(); await s.ctl.open();
  return s.ctl.graph() !== g0 && s.ui.graphs === 1 && nodesWhenCalled === 4;
});
await check('when the load fails: it is logged as ("load_analyses failed", error), the graph, the selection and onGraph are left alone and nothing throws', async () => {
  const bad = setup({ answers: [() => Promise.reject(new Error('db down'))] }); await bad.ctl.open();
  const s = setup({ answers: [Promise.resolve(A), () => Promise.reject(new Error('db down'))] }); await s.ctl.open(); s.key('ArrowRight');
  const g = s.ctl.graph(), shown = s.shown(); await s.ctl.open();
  return same(bad.ui.logs, [['load_analyses failed', 'db down']]) && bad.ctl.graph().nodes.length === 1 && bad.ui.graphs === 0
    && same(s.ui.logs, [['load_analyses failed', 'db down']]) && s.ctl.graph() === g && s.ctl.selected() === 1 && same(s.shown(), shown) && s.ui.graphs === 1;
});
await check('an error while the graph is being built is logged the same way ("load_analyses failed"), the old graph stays and open() still finishes', async () => {
  const s = await loaded(); const g = s.ctl.graph(); const boom = setup({ random: null });
  const t = createMap({ canvas: boom.canvas, detail: boom.detail, doc: { createElement: node }, invoke: () => Promise.resolve(A), now: () => 1, random: () => { throw new Error('no dice'); }, onGraph() {}, log: (m, e) => { boom.ui.logs.push([m, e.message]); } });
  await t.open(); const before = t.graph().nodes.length;
  return same(boom.ui.logs, [['load_analyses failed', 'no dice']]) && before === 1 && g === s.ctl.graph();
});
await check('a failed load still moves the reveal time to the moment open() was called, and does not touch it again', async () => {
  const s = setup({ answers: [() => Promise.reject(new Error('x'))] }); s.ui.t = 4000; const p = s.ctl.open(); s.ui.t = 4900; await p; return s.ctl.revealAt() === 4000;
});

// ---------- stale answers (new in P70) ----------
await check('an answer to an older open() that arrives after a newer one is thrown away: the newer graph stays, the selection stays, the panel stays, onGraph is not called again', async () => {
  const slow = deferred(), fast = deferred(); const s = setup({ answers: [slow.promise, fast.promise] });
  const p1 = s.ctl.open(); const p2 = s.ctl.open(); fast.resolve([A[2]]); await p2;
  s.key('ArrowRight'); const g = s.ctl.graph(), shown = s.shown(), sel = s.ctl.selected(), reveal = s.ctl.revealAt();
  s.ui.t = 9999; slow.resolve(A); await p1;
  return g.nodes.length === 2 && s.ctl.graph() === g && sel === 1 && s.ctl.selected() === 1 && same(s.shown(), shown) && s.ui.graphs === 1 && s.ctl.revealAt() === reveal;
});
await check('two requests answered in the order they were made: the first answer is already stale and is thrown away, the second one draws the graph', async () => {
  const a = deferred(), b = deferred(); const s = setup({ answers: [a.promise, b.promise] });
  const p1 = s.ctl.open(); const p2 = s.ctl.open(); a.resolve(A); await p1; const mid = s.ctl.graph().nodes.length; b.resolve([A[2]]); await p2;
  return mid === 1 && s.ctl.graph().nodes.length === 2 && s.ui.graphs === 1;
});
await check('a stale answer is thrown away even when it arrives first and the newer one fails: nothing is drawn from the old list', async () => {
  const a = deferred(), b = deferred(); const s = setup({ answers: [a.promise, b.promise] });
  const p1 = s.ctl.open(); const p2 = s.ctl.open(); a.resolve(A); await p1; b.reject(new Error('late')); await p2;
  return s.ctl.graph().nodes.length === 1 && s.ui.graphs === 0 && same(s.ui.logs, [['load_analyses failed', 'late']]);
});
await check('a stale failure is ignored: nothing is logged when an older request fails after a newer one answered', async () => {
  const a = deferred(), b = deferred(); const s = setup({ answers: [a.promise, b.promise] });
  const p1 = s.ctl.open(); const p2 = s.ctl.open(); b.resolve(A); await p2; a.reject(new Error('old')); await p1;
  return s.ctl.graph().nodes.length === 4 && s.ui.logs.length === 0;
});

// ---------- picking and dragging ----------
await check('pointerdown on a node selects it, shows its details, grabs it, shows the dragging look and captures the pointer', async () => {
  const s = await loaded(); s.place([[100, 0], [0, 100], [-100, 0]]); s.down(0, 100);
  const v = analysisDetail(A[1], 'sales.csv #2');
  return s.ctl.selected() === 2 && s.ctl.grabbed() === 2 && s.ui.classes.has('dragging') && same(s.ui.captured, [7]) && s.shown()[1] === ':' + v.title && s.shown()[0] === 'kind:' + v.kind;
});
await check('pointerdown on the core selects it and shows the core text, but does not grab it, capture the pointer or show the dragging look', async () => {
  const s = await loaded(); s.place([[100, 0], [0, 100], [-100, 0]]); s.ctl.showDetail(1); s.down(5, -5);
  return s.ctl.selected() === 0 && s.ctl.grabbed() === -1 && !s.ui.classes.has('dragging') && s.ui.captured.length === 0 && same(s.shown(), ['kind:Core', ':Escanor', ':' + CORE_TEXT]);
});
await check('pointerdown on empty space changes nothing (selection, panel, grab, look)', async () => {
  const s = await loaded(); s.place([[100, 0], [0, 100], [-100, 0]]); s.down(100, 0); s.move(100, 0); fire(s.canvas, 'pointerup', {}); const before = s.shown(); const sel = s.ctl.selected();
  s.down(-150, -120);
  return s.ctl.selected() === sel && same(s.shown(), before) && s.ctl.grabbed() === -1 && s.ui.captured.length === 1;
});
await check('the pick area of an analysis node is its radius + 10 (21 for the 11 px nodes): 20.5 px away hits it, 21 px away misses', async () => {
  const s = await loaded(); s.place([[100, 0], [0, 100], [-100, 0]]);
  s.down(100 + 20.5, 0); const hit = s.ctl.selected() === 1; fire(s.canvas, 'pointerup', {}); s.ctl.showDetail(0); s.key('Home');
  s.down(100 + 21, 0); const miss = s.ctl.selected() === 0 && s.ctl.grabbed() === -1;
  return hit && miss;
});
await check('the pick area of the core is 34 px: 33.5 px away selects it, 34 px away does not', async () => {
  const s = await loaded(); s.place([[200, 0], [0, 200], [-200, 0]]); s.key('ArrowRight');
  s.down(0, 34); const miss = s.ctl.selected() === 1; s.down(33.5, 0); const hit = s.ctl.selected() === 0;
  return miss && hit;
});
await check('a node with a small radius still has a pick area of at least 16 px (the rule is max(radius + 10, 16)), so a bigger radius widens it', async () => {
  const s = await loaded(); s.place([[100, 0], [0, 100], [-100, 0]]); s.ctl.graph().nodes[1].r = 2; s.ctl.graph().nodes[2].r = 30;
  s.down(100 + 15.5, 0); const small = s.ctl.selected() === 1; fire(s.canvas, 'pointerup', {}); s.down(100 + 16, 0); const smallMiss = s.ctl.selected() === 1 && s.ctl.grabbed() === -1;
  s.down(0, 100 + 39.5); const big = s.ctl.selected() === 2; fire(s.canvas, 'pointerup', {}); s.down(0, 100 + 40.5); const bigMiss = s.ctl.selected() === 2 && s.ctl.grabbed() === -1;
  return small && smallMiss && big && bigMiss;
});
await check('when two nodes overlap the nearer one is picked', async () => {
  const s = await loaded(); s.place([[100, 0], [110, 0], [-100, 0]]);
  s.down(108, 0); const second = s.ctl.selected() === 2; fire(s.canvas, 'pointerup', {}); s.down(102, 0);
  return second && s.ctl.selected() === 1;
});
await check('when two nodes are exactly as near, the first one in the list is picked', async () => {
  const s = await loaded(); s.place([[100, 0], [100, 0], [-100, 0]]); s.down(100, 0); return s.ctl.selected() === 1 && s.ctl.grabbed() === 1;
});
await check('pointer positions are measured from the centre of the canvas (its left, top, width and height), not from the page corner', async () => {
  const s = await loaded(); s.place([[100, -60], [0, 100], [-100, 0]]); s.down(100, -60);
  return s.ctl.selected() === 1;
});
await check('pointermove while a node is grabbed puts it under the pointer (relative to the centre) and stops its motion', async () => {
  const s = await loaded(); s.place([[100, 0], [0, 100], [-100, 0]]); const nd = s.ctl.graph().nodes[1]; nd.vx = 40; nd.vy = -30;
  s.down(100, 0); s.move(60, -40); const a = nd.x === 60 && nd.y === -40 && nd.vx === 0 && nd.vy === 0;
  s.move(-5, 25); return a && nd.x === -5 && nd.y === 25;
});
await check('pointermove moves only the grabbed node, and does nothing when nothing is grabbed', async () => {
  const s = await loaded(); s.place([[100, 0], [0, 100], [-100, 0]]); const n = s.ctl.graph().nodes;
  s.move(55, 55); const idle = n[1].x === 100 && n[2].y === 100 && n[3].x === -100;
  s.down(0, 100); s.move(10, 10);
  return idle && n[1].x === 100 && n[1].y === 0 && n[3].x === -100 && n[3].y === 0 && n[2].x === 10 && n[2].y === 10 && n[0].x === 0 && n[0].y === 0;
});
await check('pointermove on the core never drags it (the core is not grabbed)', async () => {
  const s = await loaded(); s.place([[100, 0], [0, 100], [-100, 0]]); s.down(0, 0); s.move(50, 50); const c = s.ctl.graph().nodes[0]; return c.x === 0 && c.y === 0;
});
await check('pointerup lets go: not grabbed, the dragging look is gone, the node stays where it was dropped, the selection and the panel stay', async () => {
  const s = await loaded(); s.place([[100, 0], [0, 100], [-100, 0]]); s.down(100, 0); s.move(30, 30); const shown = s.shown();
  fire(s.canvas, 'pointerup', {}); s.move(70, 70); const nd = s.ctl.graph().nodes[1];
  return s.ctl.grabbed() === -1 && !s.ui.classes.has('dragging') && nd.x === 30 && nd.y === 30 && s.ctl.selected() === 1 && same(s.shown(), shown);
});
await check('pointercancel lets go the same way as pointerup', async () => {
  const s = await loaded(); s.place([[100, 0], [0, 100], [-100, 0]]); s.down(100, 0); fire(s.canvas, 'pointercancel', {}); s.move(70, 70);
  return s.ctl.grabbed() === -1 && !s.ui.classes.has('dragging') && s.ctl.graph().nodes[1].x === 100;
});
await check('pointerup and pointercancel with nothing grabbed are harmless', async () => {
  const s = setup(); fire(s.canvas, 'pointerup', {}); fire(s.canvas, 'pointercancel', {}); return s.ctl.grabbed() === -1 && !s.ui.classes.has('dragging');
});

// ---------- keyboard ----------
await check('ArrowRight and ArrowDown go to the next node, ArrowLeft and ArrowUp to the previous one, and the panel follows', async () => {
  const s = await loaded(); s.key('ArrowRight'); const a = s.ctl.selected() === 1 && s.shown()[1] === ':sales.csv #3';
  s.key('ArrowDown'); const b = s.ctl.selected() === 2 && s.shown()[1] === ':sales.csv #2';
  s.key('ArrowLeft'); const c = s.ctl.selected() === 1; s.key('ArrowUp'); return a && b && c && s.ctl.selected() === 0 && s.shown()[0] === 'kind:Core';
});
await check('the arrow keys wrap around, Home goes to the core and End to the last node', async () => {
  const s = await loaded(); s.key('ArrowLeft'); const a = s.ctl.selected() === 3; s.key('ArrowRight'); const b = s.ctl.selected() === 0; s.key('End'); const c = s.ctl.selected() === 3 && s.shown()[1] === ':notes.txt';
  s.key('Home'); return a && b && c && s.ctl.selected() === 0;
});
await check('a handled key is prevented (the page does not scroll); other keys (letters, Enter, Space, Tab, Escape, PageDown) are not prevented and change nothing', async () => {
  const s = await loaded();
  const handled = ['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown', 'Home', 'End'].every((k) => s.key(k).defaultPrevented === true);
  s.key('Home'); s.key('ArrowRight'); const shown = s.shown();
  const others = ['a', 'Enter', ' ', 'Tab', 'Escape', 'PageDown'].every((k) => s.key(k).defaultPrevented === false);
  return handled && others && s.ctl.selected() === 1 && same(s.shown(), shown) && s.shown()[1] === ':sales.csv #3';
});
await check('keys with Ctrl, Alt or Cmd held are left alone (not prevented, selection unchanged), but Shift does not stop them', async () => {
  const s = await loaded(); const held = ['ctrlKey', 'altKey', 'metaKey'].map((m) => s.key('ArrowRight', { [m]: true }));
  const left = held.every((e) => e.defaultPrevented === false) && s.ctl.selected() === 0;
  const shift = s.key('ArrowRight', { shiftKey: true }); return left && shift.defaultPrevented === true && s.ctl.selected() === 1;
});
await check('with only the core every movement key stays on the core, rewrites the panel and is prevented', async () => {
  const s = setup(); const r = ['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown', 'Home', 'End'].map((k) => s.key(k));
  return r.every((e) => e.defaultPrevented === true) && s.ctl.selected() === 0 && same(s.shown(), ['kind:Core', ':Escanor', ':' + CORE_TEXT + NONE_YET]);
});
await check('keyboard moves use the number of nodes of the graph that is showing now (after a reload End goes to the new last node)', async () => {
  const s = await loaded(); s.key('End'); const a = s.ctl.selected() === 3;
  const t = setup({ list: [A[0]] }); await t.ctl.open(); t.key('End');
  return a && t.ctl.selected() === 1;
});
await check('selecting with the keyboard does not grab anything', async () => {
  const s = await loaded(); s.key('ArrowRight'); s.key('End'); return s.ctl.grabbed() === -1 && !s.ui.classes.has('dragging');
});
await check('after a keyboard move a click on empty space leaves that selection alone', async () => {
  const s = await loaded(); s.place([[100, 0], [0, 100], [-100, 0]]); s.key('End'); s.down(-150, -120); return s.ctl.selected() === 3 && s.shown()[1] === ':notes.txt';
});

// ---------- deleting a saved analysis (P114) ----------
const actionsOf = (s) => s.detail.children.find((c) => c.className === 'actions');
const buttonsOf = (s) => { const a = actionsOf(s); return a ? a.children.filter((c) => c.tag === 'button') : []; };
const labelsOf = (s) => buttonsOf(s).map((b) => b.textContent);
const partOf = (s, cls) => { const a = actionsOf(s); const p = a && a.children.find((c) => c.className === cls); return p ? p.textContent : null; };
const click = (b) => { if (!b) throw new Error('that button is not on the page'); return fire(b, 'click'); };
const press = (s, label) => click(buttonsOf(s).find((b) => b.textContent === label));
const ASK = 'Delete this saved analysis and its evidence file? The chats that showed it keep their own copy of the card.';
const DELETE_CALLS = (s) => s.ui.calls.filter((c) => c[0] === 'delete_analysis');
// A map with the three analyses of A loaded, the first analysis (id 3) shown, and scripted answers for what follows.
async function withDelete(then) {
  const s = setup({ answers: [Promise.resolve(A), ...then] }); await s.ctl.open(); s.key('ArrowRight'); return s; // selects node 1 the way the page does
}

await check('the panel of a saved analysis ends with an actions area holding one enabled button, Delete this analysis; the core has none', async () => {
  const s = await loaded(); s.ctl.showDetail(1);
  const a = actionsOf(s), b = buttonsOf(s);
  const last = s.detail.children[s.detail.children.length - 1] === a;
  s.ctl.showDetail(0);
  return !!a && last && same(b.map((x) => x.textContent), ['Delete this analysis']) && b[0].type === 'button' && !b[0].disabled && actionsOf(s) === undefined;
});
await check('clicking Delete this analysis asks first: the question, Delete and Keep it, and nothing is sent to the app', async () => {
  const s = await withDelete([]); click(buttonsOf(s)[0]);
  const noMarkup = actionsOf(s).children.every((c) => !('innerHTML' in c)) && !('innerHTML' in actionsOf(s));
  return same(labelsOf(s), ['Delete', 'Keep it']) && partOf(s, 'ask') === ASK && DELETE_CALLS(s).length === 0 && s.ui.calls.length === 1 && noMarkup;
});
await check('Keep it goes back to the single button and deletes nothing', async () => {
  const s = await withDelete([]); click(buttonsOf(s)[0]); press(s, 'Keep it');
  return same(labelsOf(s), ['Delete this analysis']) && partOf(s, 'ask') === null && s.ui.calls.length === 1 && !buttonsOf(s)[0].disabled;
});
await check('Delete calls delete_analysis once with the row id of the analysis shown, and both buttons are disabled while it waits', async () => {
  const d = deferred(); const s = await withDelete([d.promise, Promise.resolve(A.slice(1))]);
  click(buttonsOf(s)[0]); press(s, 'Delete');
  const first = same(DELETE_CALLS(s), [['delete_analysis', { id: 3 }]]) && buttonsOf(s).every((b) => b.disabled === true);
  click(buttonsOf(s)[0]); click(buttonsOf(s)[1]);
  const guarded = DELETE_CALLS(s).length === 1 && s.ui.calls.length === 2;
  d.resolve({ removed: true, evidence: 'removed' }); await settle();
  return first && guarded;
});
await check('after a successful delete the map is loaded again with one analysis fewer, the core is selected and a note says its evidence file is deleted too', async () => {
  const s = await withDelete([Promise.resolve({ removed: true, evidence: 'removed' }), Promise.resolve(A.slice(1))]);
  click(buttonsOf(s)[0]); press(s, 'Delete'); await settle();
  return same(s.ui.calls.map((c) => c[0]), ['load_analyses', 'delete_analysis', 'load_analyses']) && s.ctl.graph().nodes.length === 3 && s.ctl.selected() === 0
    && same(s.shown(), ['kind:Core', ':Escanor', ':' + CORE_TEXT, 'note:Deleted. Its evidence file is deleted too.']) && s.ui.logs.length === 0;
});
for (const [result, note] of [
  [{ removed: true, evidence: 'missing' }, 'Deleted. Its evidence file was already gone.'],
  [{ removed: true, evidence: 'not_kept' }, 'Deleted. This analysis was saved before Escanor kept the link to its evidence file, so that file stays in the analyses folder.'],
  [{ removed: false, evidence: 'none' }, 'That analysis was already deleted.'],
  [{ removed: true, evidence: 'something new' }, 'Deleted.'],
  [undefined, 'Deleted.'],
]) {
  await check('the note after a delete says what happened: ' + JSON.stringify(result), async () => {
    const s = await withDelete([Promise.resolve(result), Promise.resolve(A.slice(1))]);
    click(buttonsOf(s)[0]); press(s, 'Delete'); await settle();
    return s.shown()[3] === 'note:' + note && s.shown().length === 4 && s.ctl.graph().nodes.length === 3;
  });
}
await check('a failed delete leaves the map as it was, says why in the panel, logs it and offers the button again', async () => {
  const s = await withDelete([Promise.reject(new Error('disk full'))]); const g = s.ctl.graph(), shown = s.shown();
  click(buttonsOf(s)[0]); press(s, 'Delete'); await settle();
  return s.ctl.graph() === g && s.ctl.selected() === 1 && same(s.shown(), shown) && s.ui.calls.length === 2
    && partOf(s, 'error') === 'Could not delete: disk full' && same(labelsOf(s), ['Delete this analysis']) && !buttonsOf(s)[0].disabled
    && same(s.ui.logs, [['delete_analysis failed', 'disk full']]);
});
await check('an error that arrives as plain text (as the app sends it) is shown as it is', async () => {
  const s = await withDelete([Promise.reject('the database is locked')]);
  click(buttonsOf(s)[0]); press(s, 'Delete'); await settle();
  return partOf(s, 'error') === 'Could not delete: the database is locked';
});
await check('after a failure the same button asks again and can delete (the state is not stuck)', async () => {
  const s = await withDelete([Promise.reject('busy'), Promise.resolve({ removed: true, evidence: 'removed' }), Promise.resolve(A.slice(1))]);
  click(buttonsOf(s)[0]); press(s, 'Delete'); await settle(); click(buttonsOf(s)[0]);
  const asks = partOf(s, 'ask') === ASK && partOf(s, 'error') === null;
  press(s, 'Delete'); await settle();
  return asks && DELETE_CALLS(s).length === 2 && s.ctl.graph().nodes.length === 3;
});
await check('moving the selection drops the question: the next analysis shows the single button again', async () => {
  const s = await withDelete([]); click(buttonsOf(s)[0]); s.key('ArrowRight');
  return s.ctl.selected() === 2 && same(labelsOf(s), ['Delete this analysis']) && partOf(s, 'ask') === null;
});
await check('a failure that arrives after the selection moved is not painted on the panel of another analysis', async () => {
  const d = deferred(); const s = await withDelete([d.promise]);
  click(buttonsOf(s)[0]); press(s, 'Delete'); s.key('ArrowRight');
  d.reject(new Error('late')); await settle();
  return s.ctl.selected() === 2 && same(labelsOf(s), ['Delete this analysis']) && partOf(s, 'error') === null && !buttonsOf(s)[0].disabled && s.ui.logs.length === 1;
});
await check('deleting the analysis that is shown while another is selected later: the delete used the id of the one that was shown', async () => {
  const d = deferred(); const s = await withDelete([d.promise, Promise.resolve(A.filter((a) => a.id !== 3))]);
  click(buttonsOf(s)[0]); press(s, 'Delete'); s.key('ArrowRight'); d.resolve({ removed: true, evidence: 'removed' }); await settle();
  return same(DELETE_CALLS(s), [['delete_analysis', { id: 3 }]]) && s.ctl.selected() === 0 && s.shown()[3] === 'note:Deleted. Its evidence file is deleted too.';
});
await check('while a delete waits, Keep it does nothing: the question and the disabled buttons stay', async () => {
  const d = deferred(); const s = await withDelete([d.promise, Promise.resolve(A.slice(1))]);
  click(buttonsOf(s)[0]); press(s, 'Delete'); press(s, 'Keep it');
  const stays = same(labelsOf(s), ['Delete', 'Keep it']) && partOf(s, 'ask') === ASK && buttonsOf(s).every((b) => b.disabled === true);
  d.resolve({ removed: true, evidence: 'removed' }); await settle();
  return stays;
});
await check('after a successful delete another analysis can be deleted (the one-at-a-time guard is released)', async () => {
  const s = await withDelete([Promise.resolve({ removed: true, evidence: 'removed' }), Promise.resolve(A.slice(1)), Promise.resolve({ removed: true, evidence: 'missing' }), Promise.resolve(A.slice(2))]);
  click(buttonsOf(s)[0]); press(s, 'Delete'); await settle();
  s.key('ArrowRight'); click(buttonsOf(s)[0]); press(s, 'Delete'); await settle();
  return same(DELETE_CALLS(s), [['delete_analysis', { id: 3 }], ['delete_analysis', { id: 2 }]]) && s.ctl.graph().nodes.length === 2 && s.shown()[3] === 'note:Deleted. Its evidence file was already gone.';
});

// ---------- P178: the focus, a load that fails, and more analyses than the map holds ----------
const button = (s, label) => buttonsOf(s).find((b) => b.textContent === label);
const tabTo = (s, label) => { const b = button(s, label); b.focus(); click(b); };
await check('asking about a delete puts the keyboard focus on Keep it, and Keep it puts it back on Delete this analysis', async () => {
  const s = await withDelete([]); tabTo(s, 'Delete this analysis');
  const asked = s.ui.doc.activeElement === button(s, 'Keep it');
  click(button(s, 'Keep it'));
  return asked && s.ui.doc.activeElement === button(s, 'Delete this analysis');
});
await check('after a delete the keyboard focus is on the map', async () => {
  const s = await withDelete([Promise.resolve({ removed: true, evidence: 'removed' }), Promise.resolve(A.slice(1))]);
  tabTo(s, 'Delete this analysis'); tabTo(s, 'Delete'); await settle();
  return s.ui.doc.activeElement === s.canvas;
});
await check('after a delete that failed the keyboard focus is on Delete this analysis again', async () => {
  const s = await withDelete([Promise.reject(new Error('disk full'))]);
  tabTo(s, 'Delete this analysis'); tabTo(s, 'Delete'); await settle();
  return s.ui.doc.activeElement === button(s, 'Delete this analysis');
});
await check('a delete that ends while the user is somewhere else leaves the focus there', async () => {
  const d = deferred(); const s = await withDelete([d.promise, Promise.resolve(A.slice(1))]);
  tabTo(s, 'Delete this analysis'); tabTo(s, 'Delete');
  s.ui.other = node('textarea'); s.ui.other.focus();
  d.resolve({ removed: true, evidence: 'removed' }); await settle();
  return s.ui.doc.activeElement === s.ui.other;
});
await check('when the analyses cannot be loaded the panel says so and why, not that none are saved', async () => {
  const s = setup({ answers: [() => Promise.reject(new Error('file is damaged'))] }); await s.ctl.open();
  const text = s.detail.textContent;
  s.ctl.showDetail(0);
  return text.includes('Could not load the saved analyses: file is damaged') && !text.includes('No analyses are saved yet') && s.detail.textContent === text;
});
await check('a load that works after one that failed takes the reason away', async () => {
  const s = setup({ answers: [() => Promise.reject(new Error('busy')), () => Promise.resolve(A)] }); await s.ctl.open(); await s.ctl.open();
  return !s.detail.textContent.includes('Could not load') && s.ctl.graph().nodes.length === 4;
});
await check('with more analyses than the map holds, the core panel says how many are not shown', async () => {
  const s = await loaded({ list: many(15) });
  return s.ctl.graph().nodes.length === 13 && s.detail.textContent.includes('The map shows the 12 newest of 15 saved analyses. Delete one of them to see an older one.');
});
await check('with 12 analyses the core panel says nothing about older ones', async () => {
  const s = await loaded({ list: many(12) }); return !s.detail.textContent.includes('newest');
});

await check('a delete that worked but whose reload failed leaves no dead buttons: the core panel says both', async () => {
  const s = await withDelete([Promise.resolve({ removed: true, evidence: 'removed' }), () => Promise.reject(new Error('busy'))]);
  click(buttonsOf(s)[0]); press(s, 'Delete'); await settle();
  return actionsOf(s) === undefined && s.ctl.selected() === 0 && s.detail.textContent.includes('Could not load the saved analyses: busy') && s.detail.textContent.includes('Deleted. Its evidence file is deleted too.');
});

const failed = checks.filter(([, ok]) => !ok).length;
for (const [name, ok] of checks) console.log((ok ? 'ok   ' : 'FAIL ') + name);
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
