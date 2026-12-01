import { createLatest } from '../src/latest.js';

// Behaviour tests for the "newest answer wins" helper (src/latest.js).
const checks = [];
const check = (name, fn) => { let ok = false; try { ok = fn() === true; } catch (e) { console.log('     threw: ' + e.message); } checks.push([name, ok]); };

check('the only ask is fresh, and stays fresh when asked again', () => { const l = createLatest(); const f = l.start(); return f() === true && f() === true; });
check('an older ask answered after a newer one is not fresh', () => { const l = createLatest(); const a = l.start(); const b = l.start(); return b() === true && a() === false; });
check('an older ask answered before the newer one is fresh, and so is the newer one after it', () => { const l = createLatest(); const a = l.start(); const b = l.start(); return a() === true && b() === true; });
check('when the newest ask never answers (it failed), the older answer is still fresh', () => { const l = createLatest(); const a = l.start(); l.start(); return a() === true; });
check('an ask that already answered stays fresh until a newer ask answers, then is stale', () => { const l = createLatest(); const a = l.start(); const b = l.start(); return a() === true && a() === true && b() === true && a() === false; });
check('three asks answered 3, 1, 2: only the newest one is used', () => { const l = createLatest(); const a = l.start(); const b = l.start(); const c = l.start(); return c() === true && a() === false && b() === false; });
check('three asks answered 1, 3, 2: the second is dropped', () => { const l = createLatest(); const a = l.start(); const b = l.start(); const c = l.start(); return a() === true && c() === true && b() === false; });
check('a stale answer does not make a later, newer ask stale', () => { const l = createLatest(); const a = l.start(); const b = l.start(); b(); a(); const c = l.start(); return c() === true; });
check('two helpers do not share their order', () => { const x = createLatest(); const y = createLatest(); const xa = x.start(); const xb = x.start(); const ya = y.start(); xb(); return ya() === true && xa() === false; });

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
