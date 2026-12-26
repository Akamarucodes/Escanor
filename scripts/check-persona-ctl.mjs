// Behaviour tests for the Settings "Address me as master" switch controller (src/persona-ctl.js, P73). It runs the real code against a stand-in for the
// checkbox and scripted answers from the app. New in P73: saves go one at a time and the newest click wins. Before, clicking the box three times quickly
// while the first save failed left the box ticked while the app had stored "off" (the failure put the box back to the old value, which was no longer
// what the last click wanted), and a slow answer to "what is stored" could overwrite a click made meanwhile.
let createPersona;
try {
  ({ createPersona } = await import('../src/persona-ctl.js'));
} catch (e) {
  console.log('FAIL could not load src/persona-ctl.js: ' + e.message);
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

// The app: every call is recorded; each answer is scripted (a function that returns a promise, so nothing is rejected before anyone listens).
function setup(opts = {}) {
  const calls = [], logs = [], tells = [], answers = opts.answers || [];
  const ui = { checked: opts.checked === undefined ? false : opts.checked, sets: [] };
  const invoke = (cmd, args) => { calls.push([cmd, args]); const a = answers.shift(); if (a === undefined) return Promise.resolve(cmd === 'get_call_master' ? false : null); return typeof a === 'function' ? a() : a; };
  const ctl = createPersona({ invoke, box: { get: () => ui.checked, set: (on) => { ui.checked = on; ui.sets.push(on); } }, log: (m, e) => logs.push([m, String(e && e.message || e)]), tell: (text) => tells.push(text) });
  // the user clicks the box: it flips, then the page tells the controller
  const click = () => { ui.checked = !ui.checked; ctl.change(ui.checked); };
  // what is on screen under the box: the last thing told (nothing told yet: nothing)
  const said = () => (tells.length ? tells[tells.length - 1] : '');
  return { ctl, calls, logs, tells, said, ui, click };
}
const rej = (r) => () => Promise.reject(r);
const ok = () => Promise.resolve(null);

// ---------- loading ----------
await check('createPersona is exported; before anything is loaded master() is false (off is the default) and the app was not asked for anything', async () => {
  const s = setup(); return typeof createPersona === 'function' && s.ctl.master() === false && s.calls.length === 0;
});
await check('load() asks get_call_master with no arguments, and ticks or unticks the box to the stored answer; master() follows', async () => {
  const s = setup({ checked: true, answers: [() => Promise.resolve(false)] }); await s.ctl.load();
  return same(s.calls, [['get_call_master', undefined]]) && s.ui.checked === false && s.ctl.master() === false;
});
await check('load() with a stored true ticks the box and master() is true', async () => {
  const s = setup({ checked: false, answers: [() => Promise.resolve(true)] }); await s.ctl.load();
  return s.ui.checked === true && s.ctl.master() === true;
});
await check('only a stored true counts as on: false, null, undefined, 1 and "yes" are off', async () => {
  const out = [];
  for (const v of [false, null, undefined, 1, 'yes']) { const s = setup({ checked: true, answers: [() => Promise.resolve(v)] }); await s.ctl.load(); out.push(s.ui.checked === false && s.ctl.master() === false); }
  return out.every(Boolean);
});
await check('if load fails it is logged as "get_call_master failed" and the box and master() stay as they were (off)', async () => {
  const s = setup({ checked: false, answers: [rej('db gone')] }); await s.ctl.load();
  return same(s.logs, [['get_call_master failed', 'db gone']]) && s.ui.checked === false && s.ctl.master() === false;
});
await check('a stored answer that arrives after the user clicked the box is thrown away (the click is newer)', async () => {
  const d = deferred(); const s = setup({ checked: true, answers: [() => d.promise, ok] }); const p = s.ctl.load();
  s.click(); d.resolve(true); await p; await settle();
  return s.ui.checked === false && s.ctl.master() === false && same(s.calls.map((c) => c[0]), ['get_call_master', 'set_call_master']);
});
await check('of two loads the newest answer wins even if the older one arrives last', async () => {
  const d1 = deferred(), d2 = deferred(); const s = setup({ checked: true, answers: [() => d1.promise, () => d2.promise] });
  const p1 = s.ctl.load(); const p2 = s.ctl.load(); d2.resolve(false); await p2; d1.resolve(true); await p1;
  return s.ui.checked === false && s.ctl.master() === false;
});

// ---------- saving ----------
await check('a click sends set_call_master with { on: the new value } once; on success master() follows and the box is left as the user set it', async () => {
  const s = setup(); s.click(); await settle();
  return same(s.calls, [['set_call_master', { on: true }]]) && s.ctl.master() === true && s.ui.checked === true && s.ui.sets.length === 0;
});
await check('a change to the value that is already stored is still sent (the app is told what the box shows)', async () => {
  const s = setup(); s.ctl.change(false); await settle(); return same(s.calls, [['set_call_master', { on: false }]]) && s.ctl.master() === false;
});
await check('master() does not change until the app has stored the value', async () => {
  const d = deferred(); const s = setup({ answers: [() => d.promise] }); s.click(); const during = s.ctl.master(); d.resolve(null); await settle(); return during === false && s.ctl.master() === true;
});
await check('if the save fails it is logged as "set_call_master failed", the box goes back to the stored value and master() does not change', async () => {
  const s = setup({ answers: [rej('disk full')] }); s.click(); await settle();
  return same(s.logs, [['set_call_master failed', 'disk full']]) && s.ui.checked === false && s.ctl.master() === false && same(s.ui.sets, [false]);
});
await check('an Error thrown at once (not returned) is handled the same way as a rejected answer', async () => {
  const s = setup({ answers: [() => { throw new Error('boom'); }] }); s.click(); await settle();
  return s.logs[0][0] === 'set_call_master failed' && s.ui.checked === false && s.ctl.master() === false;
});

// ---------- NEW in P73: overlapping clicks ----------
await check('clicks made while a save is on its way are not sent one by one: nothing new is asked until the first answer, and only the newest wish is sent', async () => {
  const d = deferred(); const s = setup({ answers: [() => d.promise, ok, ok] }); s.click(); s.click(); s.click();
  const during = s.calls.length; d.resolve(null); await settle();
  // clicks: on, off, on. The first save (on) is stored; the newest wish (on) equals it, so nothing more is sent
  return during === 1 && same(s.calls, [['set_call_master', { on: true }]]) && s.ctl.master() === true && s.ui.checked === true;
});
await check('a newer different wish is sent after the first save is stored', async () => {
  const d = deferred(); const s = setup({ answers: [() => d.promise, ok] }); s.click(); s.click(); d.resolve(null); await settle();
  return same(s.calls, [['set_call_master', { on: true }], ['set_call_master', { on: false }]]) && s.ctl.master() === false && s.ui.checked === false;
});
await check('THE BUG: on, off, on with the first save failing: the box stays on (the last click), the save is retried with on and master() ends on', async () => {
  const d = deferred(); const s = setup({ answers: [() => d.promise, ok] }); s.click(); s.click(); s.click(); d.reject('disk full'); await settle();
  return same(s.calls, [['set_call_master', { on: true }], ['set_call_master', { on: true }]]) && s.ui.checked === true && s.ctl.master() === true && s.ui.sets.length === 0;
});
await check('when the first save fails and the newest wish equals the stored value, nothing is sent again and the box shows the stored value', async () => {
  const d = deferred(); const s = setup({ answers: [() => d.promise] }); s.click(); s.click(); d.reject('x'); await settle();
  return s.calls.length === 1 && s.ui.checked === false && s.ctl.master() === false && s.logs.length === 1 && s.ui.sets.length === 0;
});
await check('if the retry fails too, the failure is logged again and the box goes back to the stored value', async () => {
  const d = deferred(); const s = setup({ answers: [() => d.promise, rej('still bad')] }); s.click(); s.click(); s.click(); d.reject('first'); await settle();
  return s.calls.length === 2 && s.logs.length === 2 && s.logs[1][1] === 'still bad' && s.ui.checked === false && s.ctl.master() === false;
});
await check('a value that is not true (undefined, 1, "yes") is sent as off: only true means on', async () => {
  const s = setup({ answers: [ok, ok, ok] }); s.ctl.change(undefined); await settle(); s.ctl.change(1); await settle(); s.ctl.change('yes'); await settle();
  return s.calls.length === 3 && s.calls.every((c) => c[1].on === false);
});
await check('load() copes with an app call that throws at once: it is logged and nothing is thrown', async () => {
  const s = setup({ answers: [() => { throw new Error('gone'); }] }); await s.ctl.load();
  return s.logs.length === 1 && s.logs[0][0] === 'get_call_master failed' && s.ctl.master() === false;
});
await check('after everything has settled a new click starts a fresh save', async () => {
  const s = setup({ answers: [ok, ok] }); s.click(); await settle(); s.click(); await settle();
  return same(s.calls, [['set_call_master', { on: true }], ['set_call_master', { on: false }]]) && s.ctl.master() === false;
});
await check('a failed save does not stop later saves: after a failure a new click is sent', async () => {
  const s = setup({ answers: [rej('x'), ok] }); s.click(); await settle(); s.click(); await settle();
  return s.calls.length === 2 && s.calls[1][1].on === true && s.ctl.master() === true;
});

// ---------- P188: a failed save is shown, not only logged ----------
const WHY = 'Could not save that change: ';
await check('a failed save that puts the box back says why', async () => {
  const s = setup({ answers: [rej('disk full')] }); s.click(); await settle();
  return s.said() === WHY + 'disk full' && s.ui.checked === false;
});
await check('an Error is shown by its message', async () => {
  const s = setup({ answers: [rej(new Error('database is locked'))] }); s.click(); await settle();
  return s.said() === WHY + 'database is locked';
});
await check('a save that works says nothing', async () => {
  const s = setup(); s.click(); await settle();
  return s.said() === '';
});
await check('the next click takes the sentence away at once', async () => {
  const d = deferred(); const s = setup({ answers: [rej('x'), () => d.promise] }); s.click(); await settle();
  const before = s.said(); s.click(); const after = s.said(); d.resolve(null); await settle();
  return before === WHY + 'x' && after === '' && s.said() === '';
});
await check('opening Settings again (load) takes the sentence away', async () => {
  const s = setup({ answers: [rej('x')] }); s.click(); await settle(); const before = s.said(); await s.ctl.load();
  return before === WHY + 'x' && s.said() === '';
});
await check('a failure followed by a newer wish that is saved says nothing', async () => {
  const d = deferred(); const s = setup({ answers: [() => d.promise, ok] }); s.click(); s.click(); s.click(); d.reject('disk full'); await settle();
  return s.tells.every((t) => t === '') && s.ctl.master() === true;
});
await check('a failure when the box already shows what is stored says nothing', async () => {
  const d = deferred(); const s = setup({ answers: [() => d.promise] }); s.click(); s.click(); d.reject('x'); await settle();
  return s.tells.every((t) => t === '') && s.ui.checked === false;
});
await check('when the retry fails too, its reason is the one shown', async () => {
  const d = deferred(); const s = setup({ answers: [() => d.promise, rej('still bad')] }); s.click(); s.click(); s.click(); d.reject('first'); await settle();
  return s.said() === WHY + 'still bad' && s.tells.filter((t) => t !== '').length === 1;
});

let failed = 0;
for (const [name, ok2] of checks) { console.log((ok2 ? 'ok   ' : 'FAIL ') + name); if (!ok2) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
