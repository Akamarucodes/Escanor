// Behaviour tests for the animation loop (src/loop-ctl.js, P117): what runs on each screen frame, how the status line is typed out, and that
// one frame that fails (a canvas error, a bad graph) is logged and skipped instead of stopping the loop for good.
let m;
try {
  m = await import('../src/loop-ctl.js');
} catch (e) {
  console.log('FAIL could not load src/loop-ctl.js: ' + e.message);
  process.exit(1);
}

const checks = [];
function check(name, fn) {
  let ok = false;
  try { ok = fn() === true; } catch (e) { console.log('     threw: ' + (e && e.message)); }
  checks.push([name, ok]);
}

// A loop with every port recorded. `frame(t)` runs the frame that is waiting for the screen, as if the screen asked for it at time t.
function setup(over = {}) {
  const events = [], pending = [], errors = [];
  const st = { view: 'chat', clock: 1000, status: { text: '', t0: 1000 }, shown: '' };
  const o = {
    now: () => st.clock,
    raf: (fn) => { pending.push(fn); return pending.length; },
    view: () => st.view,
    orbFrame: (dt, now) => events.push(['orb', dt, now]),
    mapFrame: (dt, now) => events.push(['map', dt, now]),
    brandFrame: (dt, now) => events.push(['brand', dt, now]),
    status: { read: () => st.status, shown: () => st.shown, show: (t) => { st.shown = t; events.push(['show', t]); } },
    log: (text, e) => errors.push([text, e]),
    ...over,
  };
  const ctl = m.createLoop(o);
  const frame = (t) => { const fn = pending.shift(); if (!fn) throw new Error('no frame was waiting'); fn(t); };
  const names = () => events.map((e) => e[0] + (e[0] === 'show' ? ':' + e[1] : '')).join(',');
  return { ctl, o, st, events, pending, errors, frame, names };
}

// ---- the typed status line
check('typedStatus: 22 characters a second, none before the first one is due', () =>
  m.CHARS_PER_SECOND === 22 && m.typedStatus('ABCDEFGHIJ', 0, 0) === '' && m.typedStatus('ABCDEFGHIJ', 0, 45) === '' && m.typedStatus('ABCDEFGHIJ', 0, 46) === 'A');
check('typedStatus: the fifth character appears at 228 ms, not at 227 ms', () =>
  m.typedStatus('ABCDEFGHIJ', 0, 227) === 'ABCD' && m.typedStatus('ABCDEFGHIJ', 0, 228) === 'ABCDE');
check('typedStatus: counts from the moment the text was set, not from zero', () =>
  m.typedStatus('ABCDEFGHIJ', 5000, 5228) === 'ABCDE' && m.typedStatus('ABCDEFGHIJ', 5000, 5000) === '');
check('typedStatus: a short text shows whole once it is typed, and stays whole', () =>
  m.typedStatus('abc', 0, 100000) === 'abc' && m.typedStatus('THINKING...', 0, 1000) === 'THINKING...');
check('typedStatus: no text gives an empty string; a time before the start gives an empty string, not a cut from the end', () =>
  m.typedStatus('', 0, 5000) === '' && m.typedStatus(undefined, 0, 5000) === '' && m.typedStatus('ABCDEFGHIJ', 500, 100) === '');

// ---- starting
check('nothing is scheduled until start; start asks the screen for one frame', () => {
  const s = setup();
  const before = s.pending.length; s.ctl.start();
  return before === 0 && s.pending.length === 1;
});
check('start twice does not run two loops', () => {
  const s = setup(); s.ctl.start(); s.ctl.start();
  s.frame(1016);
  return s.pending.length === 1;
});
check('every frame asks the screen for the next one, for ever', () => {
  const s = setup(); s.ctl.start();
  for (let i = 1; i <= 50; i++) { s.frame(1000 + i * 16); if (s.pending.length !== 1) return false; }
  return true;
});

// ---- time between frames
check('the step is the time since the previous frame in seconds; the first one counts from when the loop was made', () => {
  const s = setup(); s.ctl.start();
  s.frame(1016); s.frame(1032);
  const orb = s.events.filter((e) => e[0] === 'orb');
  return Math.abs(orb[0][1] - 0.016) < 1e-9 && Math.abs(orb[1][1] - 0.016) < 1e-9 && orb[0][2] === 1016 && orb[1][2] === 1032;
});
check('a long pause (a hidden window) is cut to 0.05 s so nothing jumps', () => {
  const s = setup(); s.ctl.start();
  s.frame(1016); s.frame(9016);
  const orb = s.events.filter((e) => e[0] === 'orb');
  return orb[1][1] === 0.05 && m.MAX_STEP === 0.05;
});

// ---- which parts run
check('in the chat view a frame draws the orb, types the status line, then draws the brand orb', () => {
  const s = setup(); s.st.status = { text: 'ABCDEFGHIJ', t0: 1000 }; s.ctl.start();
  s.frame(1228);
  return s.names() === 'orb,show:ABCDE,brand';
});
check('in the map view a frame draws the map and the brand orb; no orb, no status typing', () => {
  const s = setup(); s.st.view = 'map'; s.st.status = { text: 'ABCDEFGHIJ', t0: 1000 }; s.ctl.start();
  s.frame(1228);
  return s.names() === 'map,brand' && s.st.shown === '';
});
check('the view is read on every frame: chat, then map, then chat again', () => {
  const s = setup(); s.ctl.start();
  s.frame(1016); s.st.view = 'map'; s.frame(1032); s.st.view = 'chat'; s.frame(1048);
  return s.names() === 'orb,brand,map,brand,orb,brand';
});
check('the map frame gets the same step and time as the orb frame would', () => {
  const s = setup(); s.st.view = 'map'; s.ctl.start();
  s.frame(1020);
  const e = s.events[0];
  return e[0] === 'map' && Math.abs(e[1] - 0.02) < 1e-9 && e[2] === 1020;
});
check('the brand orb gets the same step and time in both views', () => {
  const s = setup(); s.ctl.start();
  s.frame(1020); s.st.view = 'map'; s.frame(1050);
  const brand = s.events.filter((e) => e[0] === 'brand');
  return brand.length === 2 && Math.abs(brand[0][1] - 0.02) < 1e-9 && brand[0][2] === 1020 && Math.abs(brand[1][1] - 0.03) < 1e-9 && brand[1][2] === 1050;
});

// ---- the typed status line on screen
check('the status line grows as time passes and is written only when the shown text has to change', () => {
  const s = setup(); s.st.status = { text: 'ABCDEFGHIJ', t0: 1000 }; s.ctl.start();
  s.frame(1100); s.frame(1101); s.frame(1150); s.frame(1228);
  const shown = s.events.filter((e) => e[0] === 'show').map((e) => e[1]);
  return shown.join() === 'AB,ABC,ABCDE';
});
check('a text that is already on screen is not written again', () => {
  const s = setup(); s.st.status = { text: 'ABCDEFGHIJ', t0: 1000 }; s.st.shown = 'AB'; s.ctl.start();
  s.frame(1100);
  return s.events.every((e) => e[0] !== 'show');
});
check('an empty status text writes nothing (clearing the line is done where the text is set)', () => {
  const s = setup(); s.st.status = { text: '', t0: 1000 }; s.st.shown = 'OLD'; s.ctl.start();
  s.frame(1500);
  return s.events.every((e) => e[0] !== 'show') && s.st.shown === 'OLD';
});
check('a new text restarts the typing from its own start time', () => {
  const s = setup(); s.st.status = { text: 'ABCDEFGHIJ', t0: 1000 }; s.ctl.start();
  s.frame(1228);
  s.st.status = { text: 'XYZ', t0: 1300 }; s.frame(1346);
  const shown = s.events.filter((e) => e[0] === 'show').map((e) => e[1]);
  return shown.join() === 'ABCDE,X';
});

// ---- a frame that fails
check('an orb frame that throws is logged with the part name and the error; the status line and the brand orb still run on that frame', () => {
  const err = new Error('canvas lost');
  const s = setup({ orbFrame: () => { throw err; } }); s.st.status = { text: 'ABCDEFGHIJ', t0: 1000 }; s.ctl.start();
  s.frame(1228);
  return s.errors.length === 1 && /orb/.test(s.errors[0][0]) && s.errors[0][1] === err && s.names() === 'show:ABCDE,brand';
});
check('after a failed frame the loop is still going: the next frame is asked for and runs', () => {
  let fail = true; const s = setup({ orbFrame: (dt, now) => { if (fail) throw new Error('x'); s.events.push(['orb', dt, now]); } }); s.ctl.start();
  s.frame(1016); fail = false; s.frame(1032);
  return s.pending.length === 1 && s.names() === 'brand,orb,brand';
});
check('the same error on every frame is logged once, not 60 times a second', () => {
  const s = setup({ orbFrame: () => { throw new Error('canvas lost'); } }); s.ctl.start();
  for (let i = 1; i <= 100; i++) s.frame(1000 + i * 16);
  return s.errors.length === 1 && s.pending.length === 1;
});
check('a different error is logged again', () => {
  let n = 0; const s = setup({ orbFrame: () => { throw new Error(n++ < 3 ? 'first' : 'second'); } }); s.ctl.start();
  for (let i = 1; i <= 6; i++) s.frame(1000 + i * 16);
  return s.errors.length === 2 && s.errors[0][1].message === 'first' && s.errors[1][1].message === 'second';
});
check('an error that comes back after a good frame is logged again', () => {
  let fail = true; const s = setup({ orbFrame: () => { if (fail) throw new Error('canvas lost'); } }); s.ctl.start();
  s.frame(1016); s.frame(1032); fail = false; s.frame(1048); fail = true; s.frame(1064); s.frame(1080);
  return s.errors.length === 2;
});
check('the three parts keep separate error memories: two parts failing with the same words are both logged', () => {
  const s = setup({ orbFrame: () => { throw new Error('boom'); }, brandFrame: () => { throw new Error('boom'); } }); s.ctl.start();
  s.frame(1016);
  return s.errors.length === 2 && /orb/.test(s.errors[0][0]) && /brand/.test(s.errors[1][0]);
});
check('a map frame that throws is logged as the map; the brand orb and the next frame still happen', () => {
  const s = setup({ mapFrame: () => { throw new Error('bad link'); } }); s.st.view = 'map'; s.ctl.start();
  s.frame(1016);
  return s.errors.length === 1 && /map/.test(s.errors[0][0]) && s.names() === 'brand' && s.pending.length === 1;
});
check('a brand frame that throws is logged as the brand; the next frame still happens', () => {
  const s = setup({ brandFrame: () => { throw new Error('nope'); } }); s.ctl.start();
  s.frame(1016);
  return s.errors.length === 1 && /brand/.test(s.errors[0][0]) && s.names() === 'orb' && s.pending.length === 1;
});
check('a status port that throws is logged as the status; the orb and brand frames still run', () => {
  const s = setup(); s.o.status.read = () => { throw new Error('no status'); };
  s.ctl.start(); s.frame(1016);
  return s.errors.length === 1 && /status/.test(s.errors[0][0]) && s.names() === 'orb,brand' && s.pending.length === 1;
});
check('a view port that throws is logged and the next frame is still asked for; the loop works again when it recovers', () => {
  let bad = true; const s = setup({ view: () => { if (bad) throw new Error('no view'); return 'chat'; } }); s.ctl.start();
  s.frame(1016); bad = false; s.frame(1032);
  return s.errors.length === 1 && s.pending.length === 1 && s.names() === 'orb,brand';
});
check('something thrown that is not an Error (a string) is logged once and does not stop the loop', () => {
  const s = setup({ orbFrame: () => { throw 'oops'; } }); s.ctl.start();
  s.frame(1016); s.frame(1032); s.frame(1048);
  return s.errors.length === 1 && s.errors[0][1] === 'oops' && s.pending.length === 1;
});
check('a log port that throws does not stop the loop', () => {
  const s = setup({ orbFrame: () => { throw new Error('x'); }, log: () => { throw new Error('log is broken'); } }); s.ctl.start();
  s.frame(1016); s.frame(1032);
  return s.pending.length === 1 && s.names() === 'brand,brand';
});

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
