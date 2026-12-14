import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

// Behaviour tests for the orb drawing code (src/orb-engine.js, P118): the icon of the tool diamond, the pretend sound levels, the size of the
// canvas, how the orb eases and spins in each mode, the tool diamond's life, and a golden record: the whole list of drawing calls for five
// scenarios (listed below) must hash to the numbers measured on the code as it was in main.js before the move (b41d3d6).
let m;
try {
  m = await import('../src/orb-engine.js');
} catch (e) {
  console.log('FAIL could not load src/orb-engine.js: ' + e.message);
  process.exit(1);
}

const checks = [];
function check(name, fn) {
  let ok = false;
  try { ok = fn() === true; } catch (e) { console.log('     threw: ' + (e && e.message)); }
  checks.push([name, ok]);
}
const near = (a, b, eps = 1e-9) => Math.abs(a - b) < eps;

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
function fakeCanvas(rec, w, h) {
  let width = 0, height = 0;
  return {
    clientWidth: w, clientHeight: h,
    get width() { return width; }, set width(v) { width = v; rec.log.push('canvas.width=' + v); },
    get height() { return height; }, set height(v) { height = v; rec.log.push('canvas.height=' + v); },
    getContext: () => rec.ctx,
  };
}
function seeded(seed = 123456789) { let s = seed; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
function withRandom(fn, rnd) { const real = Math.random; Math.random = rnd; try { return fn(); } finally { Math.random = real; } }
const hash = (lines) => createHash('sha256').update(lines.join('\n')).digest('hex').slice(0, 16);

// an orb on a pretend canvas; env.dpr and env.world.mode can be changed while it runs
function make(opts = {}) {
  const rec = recorder(), canvas = fakeCanvas(rec, opts.w === undefined ? 800 : opts.w, opts.h === undefined ? 600 : opts.h);
  const env = { world: { mode: 'idle' }, dpr: opts.dpr === undefined ? 1 : opts.dpr };
  const orb = new m.Orb(canvas, !!opts.fixed, { world: env.world, reduce: !!opts.reduce, devicePixelRatio: () => env.dpr });
  return { rec, canvas, env, orb };
}

// ---- the icon of the tool diamond
const ICON = m.ICON;
check('the real tools each have their own icon: analyze code, write_file pencil, run_tests flask, remember / forget / read_file / read_evidence gear', () =>
  m.iconFor('analyze_javascript_application') === ICON.code && m.iconFor('write_file') === ICON.pencil && m.iconFor('run_tests') === ICON.flask
  && m.iconFor('remember') === ICON.gear && m.iconFor('forget') === ICON.gear && m.iconFor('read_file') === ICON.gear && m.iconFor('read_evidence') === ICON.gear);
check('forget does not get the create sparkle (its name contains "forge")', () => m.iconFor('forget') !== ICON.sparkle);
check('the tool names in the Rust code (the constants in agent.rs) are exactly the names the icon table lists', () => {
  const agent = readFileSync('src-tauri/src/agent.rs', 'utf8');
  const names = [...agent.matchAll(/pub const (?:TOOL_NAME|WRITE_FILE|RUN_TESTS|REMEMBER|FORGET|READ_FILE|READ_EVIDENCE): &str = "([a-z_]+)";/g)].map((x) => x[1]);
  return names.length === 7 && JSON.stringify(names.slice().sort()) === JSON.stringify(Object.keys(m.TOOL_ICONS).sort());
});
check('a tool name that is not in the table is matched by its words, as before', () => {
  const want = { take_screenshot: 'camera', web_search: 'search', fetch_page: 'globe', decompile_apk: 'code', run_command: 'terminal', describe_image: 'eye', create_skill: 'sparkle',
    inspect_binary: 'search', trace_calls: 'code', verify_build: 'flask', exec_shell: 'terminal', see_screen: 'eye', new_thing: 'sparkle', capture_window: 'camera',
    lookup_symbol: 'search', url_open: 'globe', draft_text: 'pencil', implement_x: 'pencil', check_it: 'flask', find_in_files: 'search', exec_it: 'terminal', computer_vision: 'eye' };
  return Object.entries(want).every(([name, key]) => m.iconFor(name) === ICON[key]);
});
check('a tool name with no known word gets the gear', () => m.iconFor('zzz') === ICON.gear && m.iconFor('') === ICON.gear);
check('names every object has (constructor, toString, hasOwnProperty, __proto__) get the gear, not something inherited from the table', () =>
  ['constructor', 'toString', 'hasOwnProperty', '__proto__', 'valueOf'].every((n) => m.iconFor(n) === ICON.gear));

// ---- the pretend sound levels
check('simProcessing has the same values as before and stays between 0.35 and 0.9', () => {
  const want = [[0, 0.714120736], [0.5, 0.682507259], [1.3, 0.796330822], [7, 0.444940479]];
  if (!want.every(([t, v]) => near(m.simProcessing(t), v, 1e-8))) return false;
  for (let t = 0; t < 60; t += 0.013) { const v = m.simProcessing(t); if (v < 0.35 - 1e-12 || v > 0.9 + 1e-12) return false; }
  return true;
});
check('simSpeaking has the same values as before (quiet gaps included) and stays between 0 and 1', () => {
  const want = [[0, 0.103090757], [0.3, 0.123580533], [0.5, 0.442775499], [1.7, 0.630509425], [2.9, 0.047867412], [10, 0.127678883]];
  if (!want.every(([t, v]) => near(m.simSpeaking(t), v, 1e-8))) return false;
  for (let t = 0; t < 60; t += 0.013) { const v = m.simSpeaking(t); if (v < 0 || v > 1) return false; }
  return true;
});

// ---- the core and drawCore
check('coreState starts the three rotations at random angles between 0 and 10, the rings at 0 and 60 degrees, no particles, time 0', () => {
  const c = withRandom(() => m.coreState(), () => 0.5);
  return c.rx === 5 && c.ry === 5 && c.rz === 5 && c.r1 === 0 && near(c.r2, Math.PI / 3) && Array.isArray(c.parts) && c.parts.length === 0 && c.t === 0;
});
check('drawCore draws nothing when the core is too faint (alpha 0.01 or less) or too small (radius 0.5 or less), and does not move time on', () => {
  const r = recorder(), S = withRandom(() => m.coreState(), seeded());
  m.drawCore(r.ctx, S, 40, 0.2, 1, 0.016, 0.01); m.drawCore(r.ctx, S, 0.5, 0.2, 1, 0.016, 1); m.drawCore(r.ctx, S, 40, 0.2, 1, 0.016, 0);
  return r.log.length === 0 && S.t === 0;
});
check('drawCore draws just above those limits and moves time on by the step', () => {
  const r = recorder(), S = withRandom(() => m.coreState(), seeded());
  withRandom(() => m.drawCore(r.ctx, S, 0.51, 0.2, 1, 0.016, 0.0101), seeded());
  return r.log.length > 20 && near(S.t, 0.016) && r.log[0] === 'save()' && r.log[r.log.length - 1] === 'restore()';
});

// ---- the canvas size
check('a canvas with no size is left alone: nothing drawn and not resized', () => {
  const t = make({ w: 0, h: 600 }); t.orb.frame(1 / 60, 16);
  const u = make({ w: 800, h: 0 }); u.orb.frame(1 / 60, 16);
  return t.rec.log.length === 0 && u.rec.log.length === 0 && t.canvas.width === 0 && u.canvas.height === 0;
});
check('the canvas gets the css size times the pixel ratio, rounded; the ratio is cut at 2', () => {
  const t = make({ w: 801, h: 601, dpr: 1.5 }); t.orb.frame(1 / 60, 16);
  const u = make({ w: 800, h: 600, dpr: 3 }); u.orb.frame(1 / 60, 16);
  return t.canvas.width === 1202 && t.canvas.height === 902 && u.canvas.width === 1600 && u.canvas.height === 1200;
});
check('a missing or zero pixel ratio counts as 1', () => {
  const t = make({ dpr: 0 }); t.orb.frame(1 / 60, 16);
  const u = make({ dpr: undefined }); u.env.dpr = undefined; u.orb.frame(1 / 60, 16);
  return t.canvas.width === 800 && u.canvas.width === 800;
});
check('the canvas is resized only when its size or the pixel ratio changes', () => {
  const t = make(); const widths = () => t.rec.log.filter((l) => l.startsWith('canvas.width=')).length;
  t.orb.frame(1 / 60, 16); t.orb.frame(1 / 60, 33); t.orb.frame(1 / 60, 50);
  const a = widths(); t.canvas.clientWidth = 400; t.orb.frame(1 / 60, 66);
  const b = widths(); t.env.dpr = 2; t.orb.frame(1 / 60, 83); t.orb.frame(1 / 60, 100);
  return a === 1 && b === 2 && widths() === 3 && t.canvas.width === 800;
});
check('every frame sets the pixel-ratio transform and clears the whole canvas in css pixels before drawing', () => {
  const t = make({ dpr: 2 }); t.orb.frame(1 / 60, 16);
  const i = t.rec.log.indexOf('setTransform(2,0,0,2,0,0)');
  return i >= 0 && t.rec.log[i + 1] === 'clearRect(0,0,800,600)';
});

// ---- the modes
check('the orb shrinks toward 0.55 while processing and grows back toward 1 otherwise', () => {
  const t = make(); t.env.world.mode = 'processing'; t.orb.frame(1 / 60, 16);
  const first = t.orb.modeScale; for (let i = 0; i < 100; i++) t.orb.frame(1 / 60, 33 + i * 16);
  const low = t.orb.modeScale; t.env.world.mode = 'speaking'; for (let i = 0; i < 100; i++) t.orb.frame(1 / 60, 2000 + i * 16);
  return near(first, 1 + (0.55 - 1) * 0.12) && near(low, 0.55, 1e-4) && near(t.orb.modeScale, 1, 1e-4);
});
check('the small brand orb (fixed) ignores the mode', () => {
  const t = make({ fixed: true }); t.env.world.mode = 'processing'; for (let i = 0; i < 50; i++) t.orb.frame(1 / 60, 16 + i * 16);
  return t.orb.modeScale === 1;
});
check('the first frame turns the outer ring by a step that depends on the mode: idle 1x, processing 2.4x, speaking 1.5x, listening 1.2x', () => {
  const step = (level, spin) => (0.006 + level * 0.012) * spin;
  const want = { idle: step(0.12, 1), processing: step(m.simProcessing(0), 2.4), speaking: step(m.simSpeaking(0), 1.5), listening: step(0.15 + 0.7 * m.simSpeaking(0), 1.2) };
  return Object.entries(want).every(([mode, v]) => {
    const t = make(); t.env.world.mode = mode; withRandom(() => t.orb.frame(1 / 60, 16), seeded());
    return near(t.orb.S.r1, v);
  });
});
check('with reduced motion the core is at full strength on the first frame; without it the core fades in', () => {
  const alpha = (reduce) => { const t = make({ reduce }); withRandom(() => t.orb.frame(1 / 60, 16), seeded()); const l = t.rec.log.find((x) => x.startsWith('set globalAlpha=')); return Number(l.split('=')[1]); };
  return alpha(true) === 1 && alpha(false) < 0.1;
});

// ---- the tool diamond
check('setTool starts a diamond with the tool\'s icon at the given time', () => {
  const t = make(); t.orb.setTool('write_file', 1000);
  return t.orb.cue.icon === ICON.pencil && t.orb.cue.t0 === 1000 && t.orb.cue.out === 0 && t.orb.cue.swapAt === 0;
});
check('the same icon again changes nothing; another icon swaps it in place and marks the time, the diamond keeps its start', () => {
  const t = make(); t.orb.setTool('write_file', 1000); const cue = t.orb.cue;
  t.orb.setTool('write_file', 1500);
  const same = t.orb.cue === cue && cue.swapAt === 0 && cue.t0 === 1000;
  t.orb.setTool('run_tests', 1600);
  return same && t.orb.cue === cue && cue.icon === ICON.flask && cue.swapAt === 1600 && cue.t0 === 1000;
});
check('clearTool starts the fade-out once; a second clearTool does not move it; with no diamond it does nothing', () => {
  const t = make(); t.orb.clearTool(500);
  t.orb.setTool('write_file', 1000); t.orb.clearTool(2000); t.orb.clearTool(2100);
  return t.orb.cue.out === 2000;
});
check('a tool that starts while the diamond is fading gets a new diamond', () => {
  const t = make(); t.orb.setTool('write_file', 1000); t.orb.clearTool(2000); const old = t.orb.cue;
  t.orb.setTool('run_tests', 2100);
  return t.orb.cue !== old && t.orb.cue.icon === ICON.flask && t.orb.cue.t0 === 2100 && t.orb.cue.out === 0;
});
check('the diamond is dropped by the frame once its 320 ms fade-out is over, not before', () => {
  const t = make(); t.orb.setTool('write_file', 1000); t.orb.clearTool(2000);
  withRandom(() => { t.orb.frame(1 / 60, 2319); }, seeded()); const during = t.orb.cue !== null;
  withRandom(() => { t.orb.frame(1 / 60, 2320); }, seeded());
  return during && t.orb.cue === null;
});
check('drawToolDiamond says true while the diamond shows and false when its fade-out is done', () => {
  const r = recorder(), cue = { icon: ICON.gear, t0: 0, out: 0, swapAt: 0 };
  const a = m.drawToolDiamond(r.ctx, cue, 800, 600, 100); cue.out = 1000;
  const b = m.drawToolDiamond(r.ctx, cue, 800, 600, 1100), c = m.drawToolDiamond(r.ctx, cue, 800, 600, 1320);
  return a === true && b === true && c === false;
});

// ---- golden record: the drawing calls of five scenarios, measured on the code before it was moved (b41d3d6)
const TOOLS = ['take_screenshot', 'web_search', 'fetch_page', 'decompile_apk', 'run_tests', 'write_file', 'run_command', 'describe_image', 'create_skill', 'remember', 'analyze_javascript_application', 'read_file', 'some_new_tool'];
function orbScenario(opts) {
  return withRandom(() => {
    const t = make({ reduce: opts.reduce, fixed: opts.fixed, dpr: opts.dpr }); const { orb, rec, canvas, env } = t;
    let now = 0;
    for (let i = 0; i < 420; i++) {
      now += 16.6667;
      env.world.mode = ['idle', 'processing', 'speaking', 'listening', 'idle'][Math.floor(i / 90) % 5];
      if (i % 25 === 0 && i < 400) orb.setTool(TOOLS[(i / 25) % TOOLS.length], now);
      if (i === 60 || i === 130 || i === 133 || i === 300) orb.clearTool(now);
      if (i === 70) orb.setTool('write_file', now);
      if (i === 150) { canvas.clientWidth = 400; canvas.clientHeight = 300; }
      if (i === 180) env.dpr = 1.5;
      if (i === 190) env.dpr = 3;
      if (i === 250) canvas.clientWidth = 0;
      if (i === 260) canvas.clientWidth = 400;
      orb.frame(i % 50 === 49 ? 0.05 : 1 / 60, now);
      rec.log.push('--frame ' + i);
    }
    return rec.log;
  }, seeded());
}
function coreScenario() {
  return withRandom(() => {
    const rec = recorder(), S = m.coreState();
    for (let i = 0; i < 200; i++) { m.drawCore(rec.ctx, S, 40 + 20 * Math.sin(i / 10), 0.22, 1, 1 / 60, i < 5 ? 0.005 : 1); rec.log.push('--core ' + i); }
    m.drawCore(rec.ctx, S, 0.4, 0.5, 1, 1 / 60, 1); m.drawCore(rec.ctx, S, 10, 0.5, 1, 1 / 60, 0.01);
    return rec.log;
  }, seeded(42));
}
const GOLDEN = [
  ['the orb through every mode, ten tool icons, a swap, a resize and three pixel ratios', () => orbScenario({}), '97e4c738e1129848', 184617],
  ['the same with reduced motion', () => orbScenario({ reduce: true }), '241f81dc96351430', 184617],
  ['the small brand orb (fixed)', () => orbScenario({ fixed: true }), '094009ec616e031d', 184701],
  ['the same starting at pixel ratio 2', () => orbScenario({ dpr: 2 }), 'a0367039a8be9956', 184617],
  ['the Skills map core (drawCore on its own state)', () => coreScenario(), 'e1b597dedd1e8e32', 61799],
];
for (const [name, run, want, lines] of GOLDEN) {
  check('golden record: ' + name + ' draws exactly what it drew before the move (' + lines + ' calls, hash ' + want + ')', () => {
    const log = run();
    if (log.length !== lines || hash(log) !== want) console.log('     got ' + log.length + ' calls, hash ' + hash(log));
    return log.length === lines && hash(log) === want;
  });
}

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
