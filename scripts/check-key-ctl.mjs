import { createKeyController } from '../src/key-ctl.js';

// Behaviour tests for the Settings > API key controller (src/key-ctl.js). It runs the real code with a scripted
// stand-in for the app's commands, so what is checked is what happens, not what the source text says.
const checks = [];
function check(name, fn) {
  const done = (ok) => checks.push([name, ok === true]);
  return Promise.resolve().then(fn).then(done, (e) => { console.log('     threw: ' + (e && e.message)); done(false); });
}
const tick = () => new Promise((r) => setTimeout(r, 0));
const settle = async () => { for (let i = 0; i < 12; i++) await tick(); };

// A fake app: `script` maps a command name to a value, or to a function (args) => value; a thrown or rejected value is a failure.
function setup(script, fields = {}) {
  const calls = [];
  const logs = [];
  const renders = [];
  const invoke = (cmd, args) => {
    calls.push(args === undefined ? [cmd] : [cmd, args]);
    const s = script[cmd];
    try {
      const v = typeof s === 'function' ? s(args) : s;
      return v instanceof Error ? Promise.reject(v.message) : Promise.resolve(v);
    } catch (e) { return Promise.reject(e); }
  };
  const box = { querySelector: (sel) => (fields[sel] === undefined ? null : { value: fields[sel] }) };
  const ctl = createKeyController({ invoke, box: () => box, render: (state) => renders.push(state), log: (...a) => logs.push(a) });
  const last = () => renders[renders.length - 1];
  const names = () => calls.map((c) => c[0]);
  return { ctl, calls, logs, renders, last, names };
}
const provs = [{ id: 'gemini', label: 'Google Gemini', key_hint: 'h', selected: true, key_saved: true }];
const base = { api_key_status: true, list_providers: provs, get_workspace_id: { offered: true, value: 'ws_1' } };

await check('load asks the app for key status, providers and workspace, in that order, and shows all three', async () => {
  const t = setup(base); await t.ctl.load(); await settle();
  const s = t.last();
  return t.names().join() === 'api_key_status,list_providers,get_workspace_id' && s.saved === true && s.providers.length === 1 && s.providers[0].id === 'gemini' && s.workspace.offered === true && s.workspace.value === 'ws_1';
});
await check('a failed status call is logged, nothing else is asked and nothing throws', async () => {
  const t = setup({ ...base, api_key_status: new Error('boom') }); await t.ctl.load(); await settle();
  return t.names().join() === 'api_key_status' && t.logs.length === 1 && t.logs[0][0] === 'api_key_status failed';
});
await check('a provider list that is not a list shows no providers; a workspace answer that is not an object shows none offered', async () => {
  const t = setup({ ...base, list_providers: 'x', get_workspace_id: 5 }); await t.ctl.load(); await settle();
  return t.last().providers.length === 0 && t.last().workspace.offered === false;
});
await check('save sends the pasted key once, shows busy while waiting, then "Key saved." and reloads the status', async () => {
  const t = setup(base, { '.kp-input': 'abc-123' }); t.ctl.save(); const busyNow = t.last().busy; await settle();
  const sends = t.calls.filter((c) => c[0] === 'save_api_key');
  return busyNow === true && sends.length === 1 && sends[0][1].key === 'abc-123' && t.last().notice === 'Key saved.' && t.last().busy === false && t.names().includes('api_key_status');
});
await check('a second save while the first is running is ignored', async () => {
  const t = setup(base, { '.kp-input': 'k' }); t.ctl.save(); t.ctl.save(); await settle();
  return t.names().filter((n) => n === 'save_api_key').length === 1;
});
await check('a refused key shows the error, ends the busy state, has no notice and does not reload', async () => {
  const t = setup({ ...base, save_api_key: new Error('That key was refused.') }, { '.kp-input': 'bad' }); t.ctl.save(); await settle();
  const s = t.last();
  return s.error === 'That key was refused.' && s.notice === '' && s.busy === false && !t.names().includes('api_key_status');
});
await check('the pasted key never reaches the log, even when the save fails', async () => {
  const t = setup({ ...base, save_api_key: new Error('refused') }, { '.kp-input': 'SECRET-KEY-VALUE' }); t.ctl.save(); await settle();
  return t.logs.length === 1 && !JSON.stringify(t.logs).includes('SECRET-KEY-VALUE');
});
await check('remove calls remove_api_key with no arguments, then "Key removed." and a reload', async () => {
  const t = setup(base); t.ctl.remove(); await settle();
  return t.calls[0].length === 1 && t.calls[0][0] === 'remove_api_key' && t.last().notice === 'Key removed.' && t.names().includes('api_key_status');
});
await check('a failed remove shows the error and ends the busy state', async () => {
  const t = setup({ ...base, remove_api_key: new Error('keychain locked') }); t.ctl.remove(); await settle();
  return t.last().error === 'keychain locked' && t.last().busy === false && t.logs[0][0] === 'remove_api_key failed';
});
await check('choosing a provider sends its id, then reloads the status and providers', async () => {
  const t = setup(base); t.ctl.choose('claude'); await settle();
  return t.calls[0][0] === 'set_provider_choice' && t.calls[0][1].id === 'claude' && t.names().slice(1).join() === 'api_key_status,list_providers,get_workspace_id';
});
await check('a refused provider change keeps its error on the panel after the reload and is logged', async () => {
  const t = setup({ ...base, set_provider_choice: new Error('unknown provider') }); t.ctl.choose('nope'); await settle();
  return t.last().error === 'unknown provider' && t.logs[0][0] === 'set_provider_choice failed' && t.names().includes('api_key_status');
});
await check('choose is ignored while another action is running', async () => {
  const t = setup(base, { '.kp-input': 'k' }); t.ctl.save(); t.ctl.choose('claude'); await settle();
  return !t.names().includes('set_provider_choice');
});
await check('save workspace ID sends the typed value and says "Workspace ID saved."', async () => {
  const t = setup(base, { '.kp-workspace': ' ws_abc ' }); t.ctl.saveWorkspace(); await settle();
  const c = t.calls.find((x) => x[0] === 'set_workspace_id');
  return c !== undefined && c[1].value === ' ws_abc ' && t.last().notice === 'Workspace ID saved.';
});
await check('an empty workspace ID field says "Workspace ID cleared."', async () => {
  const t = setup(base, { '.kp-workspace': '   ' }); t.ctl.saveWorkspace(); await settle();
  return t.last().notice === 'Workspace ID cleared.';
});
await check('a refused workspace ID shows its error after the reload and is logged', async () => {
  const t = setup({ ...base, set_workspace_id: new Error('letters, digits, dashes only') }, { '.kp-workspace': 'a b' }); t.ctl.saveWorkspace(); await settle();
  return t.last().error === 'letters, digits, dashes only' && t.logs[0][0] === 'set_workspace_id failed' && t.names().includes('api_key_status');
});
await check('a failed workspace read is logged and the panel keeps working', async () => {
  const t = setup({ ...base, get_workspace_id: new Error('x') }); await t.ctl.load(); await settle();
  return t.logs.some((l) => l[0] === 'get_workspace_id failed') && t.last().saved === true;
});

// P78: the answers to the questions asked when Settings opens can come back in any order; only the newest may be used.
function gate() { let open, fail; const p = new Promise((res, rej) => { open = res; fail = rej; }); return { p, open, fail }; }
function queued(list, fallback) { const q = list.slice(); return () => (q.length ? q.shift() : fallback); }
await check('an older status answer that arrives after a newer one does not change the panel or start another reload', async () => {
  const slow = gate(), fast = gate(); const t = setup({ ...base, api_key_status: queued([slow.p, fast.p], true) });
  t.ctl.load(); t.ctl.load();
  fast.open(true); await settle(); slow.open(false); await settle();
  return t.last().saved === true && t.renders.every((s) => s.saved === true) && t.names().filter((n) => n === 'list_providers').length === 1;
});
await check('status answers that arrive in order are both drawn and the newest is left on screen', async () => {
  const a = gate(), b = gate(); const t = setup({ ...base, api_key_status: queued([a.p, b.p], true) });
  t.ctl.load(); t.ctl.load();
  a.open(false); await settle(); b.open(true); await settle();
  return t.last().saved === true && t.renders.some((s) => s.saved === false);
});
await check('an older provider list that arrives after the newer one does not replace it', async () => {
  const slow = gate(), fast = gate(); const two = [provs[0], { id: 'claude', label: 'Claude', key_hint: 'k', selected: false, key_saved: false }];
  const t = setup({ ...base, list_providers: queued([slow.p, fast.p], two) });
  t.ctl.load(); await settle(); t.ctl.load(); await settle();
  fast.open(two); await settle(); slow.open(provs); await settle();
  return t.last().providers.length === 2 && t.renders.slice(-1)[0].providers.length === 2;
});
await check('an older workspace answer that arrives after the newer one does not replace it', async () => {
  const slow = gate(), fast = gate();
  const t = setup({ ...base, get_workspace_id: queued([slow.p, fast.p], base.get_workspace_id) });
  t.ctl.load(); await settle(); t.ctl.load(); await settle();
  fast.open({ offered: true, value: 'ws_new' }); await settle(); slow.open({ offered: true, value: 'ws_old' }); await settle();
  return t.last().workspace.value === 'ws_new';
});
await check('a reload after a save is not overwritten by an older reload that is still on its way', async () => {
  const slow = gate(); const t = setup({ ...base, api_key_status: queued([slow.p], true) }, { '.kp-input': 'k' });
  t.ctl.load(); await settle(); t.ctl.save(); await settle();
  slow.open(false); await settle();
  return t.last().saved === true && t.last().notice === 'Key saved.';
});
await check('when the newest status call fails, the older answer is still drawn', async () => {
  const slow = gate(), bad = gate(); const t = setup({ ...base, api_key_status: queued([slow.p, bad.p], true) });
  t.ctl.load(); t.ctl.load();
  bad.fail('boom'); await settle(); slow.open(true); await settle();
  return t.last().saved === true && t.logs.some((l) => l[0] === 'api_key_status failed');
});

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
