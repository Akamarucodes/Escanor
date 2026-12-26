import { readFileSync } from 'node:fs';
import { createActionLog } from '../src/actions-ctl.js';

// Behaviour tests for the Settings > Activity log controller (src/actions-ctl.js), run with a scripted stand-in for the app's
// load_actions command, plus checks that main.js uses it. The controller asks for the log, hands the list to render(list) and
// lets only the newest answer replace what is drawn.
const checks = [];
function check(name, fn) {
  const done = (ok) => checks.push([name, ok === true]);
  return Promise.resolve().then(fn).then(done, (e) => { console.log('     threw: ' + (e && e.message)); done(false); });
}
const tick = () => new Promise((r) => setTimeout(r, 0));
const settle = async () => { for (let i = 0; i < 12; i++) await tick(); };
function gate() { let open, fail; const p = new Promise((res, rej) => { open = res; fail = rej; }); return { p, open, fail }; }

// `answers` is a list: one entry per load_actions call, a value, an Error (a failure) or a promise.
function setup(answers, renderThrows) {
  const calls = [], logs = [], drawn = [];
  let n = 0;
  const invoke = (cmd, args) => {
    calls.push(args === undefined ? [cmd] : [cmd, args]);
    const v = answers[Math.min(n++, answers.length - 1)];
    return v instanceof Error ? Promise.reject(v.message) : Promise.resolve(v);
  };
  const ctl = createActionLog({ invoke, render: (list) => { if (renderThrows) throw new Error('draw failed'); drawn.push(list); }, log: (...a) => logs.push(a) });
  return { ctl, calls, logs, drawn, last: () => drawn[drawn.length - 1] };
}
const ONE = [{ id: 1, tool: 'remember', outcome: 'ran' }];
const TWO = [{ id: 2, tool: 'forget', outcome: 'denied' }, { id: 1, tool: 'remember', outcome: 'ran' }];

await check('load asks load_actions with no arguments and hands the list it got to render', async () => {
  const t = setup([ONE]); await t.ctl.load();
  return t.calls.length === 1 && t.calls[0].length === 1 && t.calls[0][0] === 'load_actions' && t.drawn.length === 1 && t.last() === ONE;
});
await check('load gives back a promise that is done once the list is drawn', async () => {
  const t = setup([ONE]); const p = t.ctl.load(); const isPromise = typeof p.then === 'function'; await p;
  return isPromise && t.drawn.length === 1;
});
await check('a failed load is logged as "load_actions failed" with the reason, the panel is told why and nothing throws', async () => {
  const t = setup([new Error('db busy')]); await t.ctl.load();
  return t.drawn.length === 1 && t.last().failed === 'Could not load the activity log: db busy' && t.logs.length === 1 && t.logs[0][0] === 'load_actions failed' && t.logs[0][1] === 'db busy';
});
await check('a load that fails after a good one keeps the list and says why', async () => {
  const t = setup([ONE, new Error('locked')]); await t.ctl.load(); await t.ctl.load();
  return t.drawn.length === 2 && t.last().list === ONE && t.last().failed === 'Could not load the activity log: locked';
});
await check('the log shows why it could not be loaded, keeps the old rows and does not claim that nothing has run', async () => {
  const { actionRows, renderActions } = await import('../src/actions-ui.js');
  const el = () => ({ children: [], className: '', attrs: {}, _t: '', set textContent(v) { this._t = String(v); this.children = []; }, get textContent() { return this._t + this.children.map((c) => c.textContent).join('|'); }, appendChild(c) { this.children.push(c); return c; }, setAttribute(k, v) { this.attrs[k] = v; } });
  const draw = (x) => renderActions(el(), actionRows(x), { createElement: el });
  const none = draw({ failed: 'Could not load the activity log: x', list: null }), old = draw({ failed: 'Could not load the activity log: x', list: ONE });
  return none.textContent.includes('activity log: x') && !none.textContent.includes('Nothing has run yet') && none.children[0].attrs.role === 'alert' && old.textContent.includes('activity log: x') && old.textContent.includes('Remember');
});
await check('an error while drawing is logged the same way and does not throw', async () => {
  const t = setup([ONE], true); await t.ctl.load();
  return t.logs.length === 1 && t.logs[0][0] === 'load_actions failed';
});
await check('an older, slower answer that arrives after a newer one is not drawn', async () => {
  const slow = gate(), fast = gate(); const t = setup([slow.p, fast.p]);
  t.ctl.load(); t.ctl.load();
  fast.open(TWO); await settle(); slow.open(ONE); await settle();
  return t.drawn.length === 1 && t.last() === TWO;
});
await check('answers that arrive in order are both drawn and the newest is left on screen', async () => {
  const a = gate(), b = gate(); const t = setup([a.p, b.p]);
  t.ctl.load(); t.ctl.load();
  a.open(ONE); await settle(); b.open(TWO); await settle();
  return t.drawn.length === 2 && t.drawn[0] === ONE && t.last() === TWO;
});
await check('when the newest load fails, the older answer is still drawn', async () => {
  const slow = gate(), bad = gate(); const t = setup([slow.p, bad.p]);
  t.ctl.load(); t.ctl.load();
  bad.fail('db busy'); await settle(); slow.open(ONE); await settle();
  return t.drawn.length === 1 && t.last() === ONE && t.logs.length === 1 && t.logs[0][1] === 'db busy';
});
await check('an older load that fails after a newer one was drawn is logged and leaves the drawing alone', async () => {
  const slow = gate(), fast = gate(); const t = setup([slow.p, fast.p]);
  t.ctl.load(); t.ctl.load();
  fast.open(TWO); await settle(); slow.fail('too late'); await settle();
  return t.drawn.length === 1 && t.last() === TWO && t.logs.length === 1 && t.logs[0][1] === 'too late';
});
await check('a load that starts after an answer was drawn is drawn too', async () => {
  const t = setup([ONE, TWO]); await t.ctl.load(); await t.ctl.load();
  return t.drawn.length === 2 && t.last() === TWO;
});

const main = readFileSync('src/main.js', 'utf8');
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const wiring = [
  ['main.js imports createActionLog from ./actions-ctl.js', /import\s*\{[^}]*\bcreateActionLog\b[^}]*\}\s*from\s*"\.\/actions-ctl\.js"/.test(main)],
  ['main.js builds the controller with the app invoke, a render that draws actionRows into #actionLog with renderActions, and the console logger', /var actionsCtl = createActionLog\(\{[\s\S]{0,420}invoke: function \(c, a\) \{ return a === undefined \? T\.invoke\(c\) : T\.invoke\(c, a\); \},[\s\S]{0,200}render: function \(list\) \{ renderActions\(\$\("actionLog"\), actionRows\(list\), document\); \},[\s\S]{0,120}log: function \(m, e\) \{ console\.error\(m, e\); \}/.test(main)],
  ['main.js: loadActions only calls actionsCtl.load()', /function loadActions\(\) \{ return actionsCtl\.load\(\); \}/.test(main)],
  ['main.js no longer asks load_actions itself', !/invoke\("load_actions"\)/.test(main)],
  ['main.js: opening Settings still reloads the activity log', /function openSettings\(\) \{[^}]*loadActions\(\)/.test(main)],
  ['package.json: check:actions-ctl and check:latest scripts', pkg.scripts['check:actions-ctl'] === 'node scripts/check-actions-ctl.mjs' && pkg.scripts['check:latest'] === 'node scripts/check-latest.mjs'],
];
for (const [name, ok] of wiring) checks.push([name, ok]);

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
