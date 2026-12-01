import { createSetupController } from '../src/setup-ctl.js';

// Behaviour tests for the Settings > Voice setup controller (src/setup-ctl.js). It runs the real code with a scripted
// stand-in for the app's commands and a hand-driven progress channel.
const checks = [];
function check(name, fn) {
  const done = (ok) => checks.push([name, ok === true]);
  return Promise.resolve().then(fn).then(done, (e) => { console.log('     threw: ' + (e && e.message)); done(false); });
}
const tick = () => new Promise((r) => setTimeout(r, 0));
const settle = async () => { for (let i = 0; i < 12; i++) await tick(); };

const MISSING = { complete: false, parts: [{ label: 'Piper', installed: false }, { label: 'Whisper', installed: true }] };
const DONE = { complete: true, parts: [{ label: 'Piper', installed: true }] };

// `script` values: a value, an Error (failure), or a function (args) => value or promise. `status` may be a list: one answer per voice_setup_status call.
function setup(script, statuses) {
  const calls = [], logs = [], renders = [], installed = [], channels = [];
  let n = 0;
  const invoke = (cmd, args) => {
    calls.push(args === undefined ? [cmd] : [cmd, args]);
    if (cmd === 'voice_setup_status') {
      const v = statuses[Math.min(n++, statuses.length - 1)];
      return v instanceof Error ? Promise.reject(v.message) : Promise.resolve(v);
    }
    const s = script[cmd];
    try {
      const v = typeof s === 'function' ? s(args) : s;
      return v instanceof Error ? Promise.reject(v.message) : Promise.resolve(v);
    } catch (e) { return Promise.reject(e); }
  };
  const ctl = createSetupController({
    invoke,
    channel: () => { const c = { onmessage: null }; channels.push(c); return c; },
    render: (state) => renders.push(state),
    log: (...a) => logs.push(a),
    onInstalled: () => { installed.push(calls.length); return Promise.resolve(); }
  });
  const last = () => renders[renders.length - 1];
  const names = () => calls.map((c) => c[0]);
  return { ctl, calls, logs, renders, installed, channels, last, names };
}
function gate() { let open; const p = new Promise((r) => { open = r; }); return { p, open }; }

await check('load asks voice_setup_status and draws the parts; an install is offered when something is missing', async () => {
  const t = setup({}, [MISSING]); await t.ctl.load(); await settle();
  const s = t.last();
  return t.names().join() === 'voice_setup_status' && s.complete === false && s.parts.length === 2 && s.canInstall === true && s.running === false;
});
await check('a complete setup offers no install', async () => {
  const t = setup({}, [DONE]); await t.ctl.load(); await settle();
  return t.last().complete === true && t.last().canInstall === false;
});
await check('a failed status call is logged and nothing is drawn', async () => {
  const t = setup({}, [new Error('boom')]); await t.ctl.load(); await settle();
  return t.logs.length === 1 && t.logs[0][0] === 'voice_setup_status failed' && t.renders.length === 0;
});
await check('run shows "Starting..." at once, disables a second install, and sends run_voice_setup with the progress channel', async () => {
  const g = gate(); const t = setup({ run_voice_setup: () => g.p }, [MISSING]); await t.ctl.load();
  t.ctl.run(); const s = t.last();
  const call = t.calls.find((c) => c[0] === 'run_voice_setup');
  const ok = s.running === true && s.line === 'Starting...' && s.canInstall === false && call && call[1].onProgress === t.channels[0] && t.channels.length === 1;
  g.open(); await settle(); return ok;
});
await check('each progress line from the channel is shown', async () => {
  const g = gate(); const t = setup({ run_voice_setup: () => g.p }, [MISSING]); await t.ctl.load();
  t.ctl.run(); t.channels[0].onmessage({ line: 'Downloading Piper...' });
  const a = t.last().line; t.channels[0].onmessage({ line: 'Unpacking...' });
  const ok = a === 'Downloading Piper...' && t.last().line === 'Unpacking...' && t.last().running === true;
  g.open(); await settle(); return ok;
});
await check('a second run while one is running is ignored', async () => {
  const g = gate(); const t = setup({ run_voice_setup: () => g.p }, [MISSING]); await t.ctl.load();
  t.ctl.run(); t.ctl.run();
  const ok = t.names().filter((x) => x === 'run_voice_setup').length === 1;
  g.open(); await settle(); return ok;
});
await check('a finished setup stops running, reloads the status, then calls onInstalled once, in that order', async () => {
  const t = setup({ run_voice_setup: null }, [MISSING, DONE]); await t.ctl.load();
  t.ctl.run(); await settle();
  const s = t.last();
  return s.running === false && s.error === '' && s.line === '' && s.complete === true && t.names().join() === 'voice_setup_status,run_voice_setup,voice_setup_status' && t.installed.length === 1 && t.installed[0] === 3;
});
await check('a failed setup shows the error, stops running, reloads the status and does not call onInstalled', async () => {
  const t = setup({ run_voice_setup: new Error('no network') }, [MISSING, MISSING]); await t.ctl.load();
  t.ctl.run(); await settle();
  const s = t.last();
  return s.running === false && s.error === 'no network' && s.canInstall === true && t.names().join() === 'voice_setup_status,run_voice_setup,voice_setup_status' && t.installed.length === 0 && t.logs.some((l) => l[0] === 'run_voice_setup failed');
});
await check('after a failure the install can be started again', async () => {
  const t = setup({ run_voice_setup: new Error('no network') }, [MISSING]); await t.ctl.load();
  t.ctl.run(); await settle(); t.ctl.run(); await settle();
  return t.names().filter((x) => x === 'run_voice_setup').length === 2;
});
await check('a progress line that arrives after the run ended does not bring the running state back', async () => {
  const t = setup({ run_voice_setup: null }, [MISSING, DONE]); await t.ctl.load();
  t.ctl.run(); await settle(); const ch = t.channels[0];
  ch.onmessage({ line: 'late' });
  return t.last().running === false;
});

// P78: the answers to the status question can come back in any order; only the newest may be used.
function late() { let open, fail; const p = new Promise((res, rej) => { open = res; fail = rej; }); return { p, open, fail }; }
await check('an older status answer that arrives after a newer one is not drawn', async () => {
  const slow = late(), fast = late(); const t = setup({}, [slow.p, fast.p]);
  t.ctl.load(); t.ctl.load();
  fast.open(DONE); await settle(); slow.open(MISSING); await settle();
  return t.renders.length === 1 && t.last().complete === true;
});
await check('status answers that arrive in order are both drawn and the newest is left on screen', async () => {
  const a = late(), b = late(); const t = setup({}, [a.p, b.p]);
  t.ctl.load(); t.ctl.load();
  a.open(MISSING); await settle(); b.open(DONE); await settle();
  return t.renders.length === 2 && t.renders[0].complete === false && t.last().complete === true;
});
await check('when the newest status call fails, the older answer is still drawn', async () => {
  const slow = late(), bad = late(); const t = setup({}, [slow.p, bad.p]);
  t.ctl.load(); t.ctl.load();
  bad.fail('boom'); await settle(); slow.open(MISSING); await settle();
  return t.renders.length === 1 && t.last().complete === false && t.logs.length === 1 && t.logs[0][0] === 'voice_setup_status failed';
});
await check('an older load that fails after a newer one was drawn is logged and leaves the panel alone', async () => {
  const slow = late(), fast = late(); const t = setup({}, [slow.p, fast.p]);
  t.ctl.load(); t.ctl.load();
  fast.open(DONE); await settle(); slow.fail('late'); await settle();
  return t.renders.length === 1 && t.last().complete === true && t.logs.length === 1;
});
await check('an install that finishes shows the new status even when an older status question is still on its way', async () => {
  const slow = late(); const t = setup({ run_voice_setup: null }, [slow.p, DONE]);
  t.ctl.load(); t.ctl.run(); await settle();
  const before = t.last().complete; slow.open(MISSING); await settle();
  return before === true && t.last().complete === true && t.last().running === false && t.installed.length === 1;
});

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
