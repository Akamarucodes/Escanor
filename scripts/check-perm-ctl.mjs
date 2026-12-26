import { readFileSync } from 'node:fs';

// Behaviour tests for the Settings > Permissions controller (src/perm-ctl.js), run with a scripted stand-in for the app.
let createPermissions;
try {
  const src = readFileSync('src/perm-ctl.js', 'utf8');
  // perm-ctl.js imports ./latest.js, so load it from disk by path instead of a data: URL.
  ({ createPermissions } = await import(new URL('../src/perm-ctl.js', import.meta.url).href));
  if (typeof createPermissions !== 'function' || src.length === 0) throw new Error('createPermissions is not exported');
} catch (e) {
  console.log('FAIL could not load src/perm-ctl.js: ' + e.message);
  process.exit(1);
}

const checks = [];
function check(name, fn) {
  const done = (ok) => checks.push([name, ok === true]);
  return Promise.resolve().then(fn).then(done, (e) => { console.log('     threw: ' + (e && e.message)); done(false); });
}
const tick = () => new Promise((r) => setTimeout(r, 0));
const settle = async () => { for (let i = 0; i < 12; i++) await tick(); };
function gate() { let open, fail; const p = new Promise((res, rej) => { open = res; fail = rej; }); return { p, open, fail }; }

// `script` maps a command name to a list of answers (value, Error or promise), used in order; the last one repeats.
function setup(script, renderThrows) {
  const calls = [], logs = [], drawn = [], used = {};
  const invoke = (cmd, args) => {
    calls.push(args === undefined ? [cmd] : [cmd, args]);
    const list = script[cmd] || [null];
    const n = used[cmd] = (used[cmd] || 0) + 1;
    const v = list[Math.min(n - 1, list.length - 1)];
    return v instanceof Error ? Promise.reject(v.message) : Promise.resolve(v);
  };
  const ctl = createPermissions({ invoke, render: (d) => { if (renderThrows) throw new Error('draw failed'); drawn.push(d); }, log: (...a) => logs.push(a) });
  return { ctl, calls, logs, drawn, last: () => drawn[drawn.length - 1] };
}
const A = { grants: [{ id: 1 }], tools: [] };
const B = { grants: [], tools: [{ tool: 'forget', blocked: true }] };

await check('load asks load_permissions with no arguments and draws what it got', async () => {
  const t = setup({ load_permissions: [A] }); await t.ctl.load();
  return t.calls.length === 1 && same(t.calls[0], ['load_permissions']) && t.drawn.length === 1 && t.last() === A;
});
await check('a failed load is logged as "load_permissions failed" with the reason, the panel is told why, nothing throws', async () => {
  const t = setup({ load_permissions: [new Error('db busy')] }); await t.ctl.load();
  return t.drawn.length === 1 && t.last().error === 'Could not load the permissions: db busy' && t.logs.length === 1 && t.logs[0][0] === 'load_permissions failed' && t.logs[0][1] === 'db busy';
});
await check('an error while drawing is logged the same way', async () => {
  const t = setup({ load_permissions: [A] }, true); await t.ctl.load();
  return t.logs.length === 1 && t.logs[0][0] === 'load_permissions failed';
});
await check('an older, slower answer that arrives after a newer one is not drawn', async () => {
  const slow = gate(), fast = gate(); const t = setup({ load_permissions: [slow.p, fast.p] });
  t.ctl.load(); t.ctl.load();
  fast.open(B); await settle(); slow.open(A); await settle();
  return t.drawn.length === 1 && t.last() === B;
});
await check('revoke asks revoke_always_grant with { id } and then reloads the list', async () => {
  const t = setup({ revoke_always_grant: [null], load_permissions: [B] }); await t.ctl.revoke(7);
  return same(t.calls, [['revoke_always_grant', { id: 7 }], ['load_permissions']]) && t.last() === B;
});
await check('setBlocked asks set_tool_blocked with { tool, blocked } and then reloads the list', async () => {
  const t = setup({ set_tool_blocked: [null], load_permissions: [B] }); await t.ctl.setBlocked('forget', true);
  return same(t.calls, [['set_tool_blocked', { tool: 'forget', blocked: true }], ['load_permissions']]) && t.last() === B;
});
await check('setBlocked sends a real boolean even if given a truthy or falsy value', async () => {
  const t = setup({}); await t.ctl.setBlocked('remember', 1); await t.ctl.setBlocked('remember', 0);
  const sent = t.calls.filter((c) => c[0] === 'set_tool_blocked').map((c) => c[1].blocked);
  return same(sent, [true, false]);
});
await check('a failed revoke is logged as "revoke_always_grant failed" and the list is still reloaded so the screen shows the truth', async () => {
  const t = setup({ revoke_always_grant: [new Error('no such folder')], load_permissions: [A] }); await t.ctl.revoke(7);
  return t.logs.length === 1 && t.logs[0][0] === 'revoke_always_grant failed' && t.logs[0][1] === 'no such folder' && t.calls[t.calls.length - 1][0] === 'load_permissions' && same(t.last().grants, A.grants) && t.last().error === 'Could not save that change: no such folder';
});
await check('a failed setBlocked is logged as "set_tool_blocked failed" and the list is still reloaded', async () => {
  const t = setup({ set_tool_blocked: [new Error('unknown tool')], load_permissions: [A] }); await t.ctl.setBlocked('nope', true);
  return t.logs.length === 1 && t.logs[0][0] === 'set_tool_blocked failed' && t.logs[0][1] === 'unknown tool' && t.calls[t.calls.length - 1][0] === 'load_permissions' && same(t.last().grants, A.grants) && t.last().error === 'Could not save that change: unknown tool';
});
await check('revoke and setBlocked give back promises that are done once the list is drawn', async () => {
  const t = setup({ load_permissions: [A] }); const p = t.ctl.revoke(1); const q = t.ctl.setBlocked('remember', false);
  const ok = typeof p.then === 'function' && typeof q.then === 'function'; await p; await q;
  return ok && t.drawn.length >= 1;
});
await check('a click made while an older load is still in flight wins: the older answer is not drawn', async () => {
  const slow = gate(); const t = setup({ load_permissions: [slow.p, B], set_tool_blocked: [null] });
  t.ctl.load(); await t.ctl.setBlocked('forget', true); slow.open(A); await settle();
  return t.drawn.length === 1 && t.last() === B;
});

await check('a load that fails after a good one keeps what was on screen and says why', async () => {
  const t = setup({ load_permissions: [B, new Error('locked')] }); await t.ctl.load(); await t.ctl.load();
  return t.drawn.length === 2 && same(t.last().tools, B.tools) && t.last().error === 'Could not load the permissions: locked';
});
await check('the reason a change failed is gone the next time the panel is loaded', async () => {
  const t = setup({ set_tool_blocked: [new Error('busy')], load_permissions: [A] }); await t.ctl.setBlocked('forget', true); await t.ctl.load();
  return t.last() === A;
});

function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
