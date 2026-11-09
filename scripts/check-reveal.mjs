import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

// Tests src/reveal.js: the main page stays see-through ("waiting") until Rust says the main window is shown,
// then fades in. It always ends by itself (failsafe), and never hides the app if the event system is missing.
const file = resolve('src/reveal.js');
let m = null;
let loadError = '';
if (existsSync(file)) { try { m = await import(pathToFileURL(file).href); } catch (e) { loadError = String(e); } } else loadError = 'src/reveal.js does not exist';

function fakeEnv(opts) {
  const o = opts || {};
  const classes = new Set();
  const body = { classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c) } };
  let now = 0; let nextId = 1; const timers = new Map();
  const handlers = {}; const unlistenCalls = [];
  const env = {
    setTimeout: (fn, ms) => { const id = nextId++; timers.set(id, { at: now + ms, fn }); return id; },
    clearTimeout: (id) => { timers.delete(id); },
  };
  if (!o.noListen) {
    env.listen = (name, fn) => {
      if (o.listenThrows) throw new Error('boom');
      if (o.listenRejects) return Promise.reject(new Error('nope'));
      handlers[name] = fn;
      return Promise.resolve(() => { unlistenCalls.push(name); });
    };
  }
  const advance = (ms) => { const end = now + ms; for (;;) { let pick = null; for (const [id, t] of timers) if (t.at <= end && (!pick || t.at < pick[1].at)) pick = [id, t]; if (!pick) break; timers.delete(pick[0]); now = pick[1].at; pick[1].fn(); } now = end; };
  return { body, classes, env, handlers, unlistenCalls, advance, pending: () => timers.size };
}
const t = (fn) => { try { return !!fn(); } catch (e) { return false; } };
const tick = () => new Promise((r) => setTimeout(r, 0));

const checks = [
  ['src/reveal.js loads and exports armReveal and FAILSAFE_MS' + (loadError ? ' (' + loadError.slice(0, 80) + ')' : ''), t(() => m && typeof m.armReveal === 'function' && typeof m.FAILSAFE_MS === 'number')],
  ['failsafe is 4000 ms', t(() => m.FAILSAFE_MS === 4000)],
  ['arming adds the waiting class and listens for main-shown', t(() => { const f = fakeEnv(); m.armReveal(f.body, f.env); return f.classes.has('waiting') && typeof f.handlers['main-shown'] === 'function'; })],
  ['the main-shown event removes waiting', t(() => { const f = fakeEnv(); m.armReveal(f.body, f.env); f.handlers['main-shown'](); return !f.classes.has('waiting'); })],
  ['the event also clears the failsafe timer', t(() => { const f = fakeEnv(); m.armReveal(f.body, f.env); f.handlers['main-shown'](); return f.pending() === 0; })],
  ['without the event, the failsafe removes waiting after 4000 ms (not before)', t(() => { const f = fakeEnv(); m.armReveal(f.body, f.env); f.advance(3999); const before = f.classes.has('waiting'); f.advance(1); return before && !f.classes.has('waiting'); })],
  ['no event system at all: waiting is never added', t(() => { const f = fakeEnv({ noListen: true }); m.armReveal(f.body, f.env); return !f.classes.has('waiting') && f.pending() === 0; })],
  ['listen throwing: the failsafe still reveals the app', t(() => { const f = fakeEnv({ listenThrows: true }); m.armReveal(f.body, f.env); f.advance(4000); return !f.classes.has('waiting'); })],
  ['listen rejecting: the failsafe still reveals the app', async () => { const f = fakeEnv({ listenRejects: true }); m.armReveal(f.body, f.env); await tick(); f.advance(4000); return !f.classes.has('waiting'); }],
  ['the returned function reveals at once and is safe to call twice', t(() => { const f = fakeEnv(); const r = m.armReveal(f.body, f.env); r(); r(); return !f.classes.has('waiting') && f.pending() === 0; })],
  ['the listener is removed after the reveal (unlisten called once)', async () => { const f = fakeEnv(); m.armReveal(f.body, f.env); await tick(); f.handlers['main-shown'](); await tick(); return f.unlistenCalls.length === 1; }],
  ['a second main-shown event does nothing and does not throw', t(() => { const f = fakeEnv(); m.armReveal(f.body, f.env); f.handlers['main-shown'](); f.classes.add('waiting'); f.handlers['main-shown'](); return f.classes.has('waiting'); })],
];

let failed = 0;
for (const [name, r] of checks) { const ok = typeof r === 'function' ? await r().catch(() => false) : r; console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
