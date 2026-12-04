// Behaviour tests for the Stop button (src/stop-ctl.js, P93): which of Send and Stop is on screen, what pressing Stop asks
// the app for, and what happens when that answer is false, fails, or arrives after the run has already ended.
let m;
try {
  m = await import('../src/stop-ctl.js');
} catch (e) {
  console.log('FAIL could not load src/stop-ctl.js: ' + e.message);
  process.exit(1);
}

const checks = [];
async function check(name, fn) {
  let ok = false;
  try { ok = (await fn()) === true; } catch (e) { console.log('     threw: ' + (e && e.message)); }
  checks.push([name, ok]);
}
const settle = () => new Promise((r) => setTimeout(r, 0));

function setup() {
  const doc = { activeElement: null };
  const button = (hidden) => {
    const listeners = [];
    return { hidden, disabled: false, addEventListener: (type, fn) => { if (type === 'click') listeners.push(fn); }, click() { for (const f of listeners) f({}); } };
  };
  const stop = button(true), send = button(false), input = {};
  const log = { calls: [], status: [], errors: [], focused: 0 };
  const waiting = [];
  const ctl = m.createStopButton({
    stop, send, doc,
    invoke: (c) => { log.calls.push(c); return new Promise((resolve, reject) => waiting.push({ resolve, reject })); },
    setStatus: (s) => log.status.push(s),
    focusInput: () => { log.focused++; doc.activeElement = input; },
    log: (text, e) => log.errors.push([text, e]),
  });
  const last = () => log.status[log.status.length - 1];
  return { ctl, stop, send, doc, input, log, waiting, last };
}

await check('show puts Stop in the place of Send, ready to be pressed', () => {
  const s = setup(); s.ctl.show();
  return s.stop.hidden === false && s.send.hidden === true && s.stop.disabled === false && s.log.calls.length === 0;
});
await check('hide brings Send back', () => {
  const s = setup(); s.ctl.show(); s.ctl.hide();
  return s.stop.hidden === true && s.send.hidden === false;
});
await check('pressing Stop asks for stop_run once, disables the button, says STOPPING and puts focus in the message box', async () => {
  const s = setup(); s.ctl.show(); s.stop.click(); s.stop.click();
  await settle();
  return s.log.calls.join() === 'stop_run' && s.stop.disabled === true && s.last() === 'STOPPING...' && s.doc.activeElement === s.input;
});
await check('when the app says a run was told to stop, the button stays disabled and nothing more is written', async () => {
  const s = setup(); s.ctl.show(); s.stop.click(); await settle();
  s.waiting[0].resolve(true); await settle();
  return s.stop.disabled === true && s.log.status.length === 1;
});
await check('when no run was found, Stop can be pressed again and the status line says so', async () => {
  const s = setup(); s.ctl.show(); s.stop.click(); await settle();
  s.waiting[0].resolve(false); await settle();
  const said = s.last();
  s.stop.click(); await settle();
  return said === 'NOTHING TO STOP YET. PRESS STOP AGAIN' && s.log.calls.length === 2;
});
await check('when the app cannot be reached, Stop comes back with the reason (cut short) and the failure is recorded', async () => {
  const s = setup(); s.ctl.show(); s.stop.click(); await settle();
  s.waiting[0].reject('x'.repeat(200)); await settle();
  return s.stop.disabled === false && s.last() === 'COULD NOT STOP: ' + 'x'.repeat(80) && s.log.errors.length === 1;
});
await check('an invoke that throws at once is handled the same way', async () => {
  const s = setup(); const said = [];
  const stop = { hidden: true, disabled: false, fns: [], addEventListener(t, f) { this.fns.push(f); } };
  const ctl = m.createStopButton({ stop, send: { hidden: false }, doc: {}, invoke: () => { throw new Error('gone'); }, setStatus: (t) => said.push(t), focusInput: () => {}, log: () => {} });
  ctl.show(); stop.fns[0]({}); await settle();
  return stop.disabled === false && said[said.length - 1] === 'COULD NOT STOP: gone' && s !== null;
});
await check('an answer that arrives after the run has ended changes nothing, also when the next run is already going', async () => {
  const s = setup(); s.ctl.show(); s.stop.click(); await settle();
  s.ctl.hide(); s.ctl.show(); s.stop.click(); await settle();
  const count = s.log.status.length;
  s.waiting[0].resolve(false); await settle();
  return s.log.status.length === count && s.stop.disabled === true;
});
await check('a failure that arrives after the run has ended is ignored', async () => {
  const s = setup(); s.ctl.show(); s.stop.click(); await settle();
  s.ctl.hide(); const count = s.log.status.length;
  s.waiting[0].reject(new Error('late')); await settle();
  return s.log.status.length === count && s.log.errors.length === 0;
});
await check('the next run starts with Stop enabled again', () => {
  const s = setup(); s.ctl.show(); s.stop.click(); s.ctl.hide(); s.ctl.show();
  return s.stop.disabled === false;
});
await check('a press when no run is going asks for nothing', async () => {
  const s = setup(); s.stop.click(); s.ctl.show(); s.ctl.hide(); s.stop.click(); await settle();
  return s.log.calls.length === 0;
});
await check('focus on Send moves to the message box when Stop replaces it', () => {
  const s = setup(); s.doc.activeElement = s.send; s.ctl.show();
  return s.doc.activeElement === s.input;
});
await check('focus on Stop moves to the message box when the run ends', () => {
  const s = setup(); s.ctl.show(); s.doc.activeElement = s.stop; s.ctl.hide();
  return s.doc.activeElement === s.input;
});
await check('focus anywhere else is left alone', () => {
  const s = setup(); const other = {}; s.doc.activeElement = other; s.ctl.show(); s.ctl.hide();
  return s.doc.activeElement === other && s.log.focused === 0;
});

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
