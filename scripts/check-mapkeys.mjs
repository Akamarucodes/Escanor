import { readFileSync } from 'node:fs';

// Behaviour tests for src/map-keys.js (P51): which Skills map node a key press selects, so the map can be used without a mouse.
// Arrow Right/Down go to the next node, Arrow Left/Up to the previous one (both wrap around), Home goes to the first (the
// Escanor core), End to the last. Any other key selects nothing. The number of nodes is always at least 1 (the core).
let m;
try {
  const src = readFileSync('src/map-keys.js', 'utf8');
  m = await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'));
} catch (e) {
  console.log('FAIL could not load src/map-keys.js: ' + e.message);
  process.exit(1);
}
const next = (count, cur, key) => { try { return m.nextNode(count, cur, key); } catch (e) { return 'threw: ' + e.message; } };

const checks = [
  ['map-keys.js exports nextNode', typeof m.nextNode === 'function'],
  ['ArrowRight goes to the next node', next(5, 0, 'ArrowRight') === 1 && next(5, 2, 'ArrowRight') === 3],
  ['ArrowDown goes to the next node', next(5, 1, 'ArrowDown') === 2],
  ['ArrowLeft goes to the previous node', next(5, 3, 'ArrowLeft') === 2],
  ['ArrowUp goes to the previous node', next(5, 4, 'ArrowUp') === 3],
  ['ArrowRight on the last node wraps to the first (the core)', next(5, 4, 'ArrowRight') === 0],
  ['ArrowLeft on the first node wraps to the last', next(5, 0, 'ArrowLeft') === 4],
  ['Home selects the first node, End selects the last', next(5, 3, 'Home') === 0 && next(5, 1, 'End') === 4],
  ['with only the core node, every movement key stays on it (0, not null)', ['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown', 'Home', 'End'].every((k) => next(1, 0, k) === 0)],
  ['other keys select nothing (null): letters, Enter, Space, Tab, Escape, PageDown', ['a', 'Enter', ' ', 'Tab', 'Escape', 'PageDown'].every((k) => next(5, 2, k) === null)],
  ['a current index outside the range is clamped first (99 of 3 nodes: ArrowRight wraps to 0, ArrowLeft goes to 1; -4: ArrowRight goes to 1)', next(3, 99, 'ArrowRight') === 0 && next(3, 99, 'ArrowLeft') === 1 && next(3, -4, 'ArrowRight') === 1],
  ['a count below 1 or not a whole number, and a missing key, give null and do not throw', next(0, 0, 'ArrowRight') === null && next(-2, 0, 'Home') === null && next(2.5, 0, 'End') === null && next(NaN, 0, 'End') === null && next(3, 0, undefined) === null],
  ['a current index that is not a number counts as 0', next(4, undefined, 'ArrowRight') === 1 && next(4, 'x', 'End') === 3],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
