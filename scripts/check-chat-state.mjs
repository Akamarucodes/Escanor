import { afterDelete } from '../src/chat-state.js';

const chat = (id) => ({ id, title: 't' + id, msgs: [] });
const checks = [];
function check(name, fn) { let ok = false; try { ok = fn() === true; } catch (e) { console.log('     threw: ' + e.message); } checks.push([name, ok]); }
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const ids = (cs) => cs.map((c) => c.id);

check('deleting a background chat removes it from the list and leaves tabs and the active chat alone', () => {
  const r = afterDelete([chat(3), chat(2), chat(1)], [1, 3], 3, 2);
  return same(ids(r.chats), [3, 1]) && same(r.open, [1, 3]) && r.active === 3 && r.needNew === false;
});
check('deleting an open, non-active chat removes its tab and keeps the active chat', () => {
  const r = afterDelete([chat(3), chat(2), chat(1)], [1, 2, 3], 3, 1);
  return same(ids(r.chats), [3, 2]) && same(r.open, [2, 3]) && r.active === 3 && r.needNew === false;
});
check('deleting the active chat moves to the tab on its left', () => {
  const r = afterDelete([chat(3), chat(2), chat(1)], [1, 2, 3], 2, 2);
  return same(r.open, [1, 3]) && r.active === 1 && r.needNew === false;
});
check('deleting the active first tab moves to the new first tab', () => {
  const r = afterDelete([chat(3), chat(2), chat(1)], [1, 2, 3], 1, 1);
  return same(r.open, [2, 3]) && r.active === 2 && r.needNew === false;
});
check('deleting the only open chat opens the newest remaining chat', () => {
  const r = afterDelete([chat(3), chat(2), chat(1)], [2], 2, 2);
  return same(ids(r.chats), [3, 1]) && same(r.open, [3]) && r.active === 3 && r.needNew === false;
});
check('deleting the very last chat asks for a new empty chat', () => {
  const r = afterDelete([chat(1)], [1], 1, 1);
  return r.chats.length === 0 && r.open.length === 0 && r.active === null && r.needNew === true;
});
check('an unknown id changes nothing', () => {
  const r = afterDelete([chat(2), chat(1)], [1], 1, 99);
  return same(ids(r.chats), [2, 1]) && same(r.open, [1]) && r.active === 1 && r.needNew === false;
});
check('the input arrays are not modified', () => {
  const cs = [chat(2), chat(1)], op = [1, 2];
  afterDelete(cs, op, 2, 2);
  return same(ids(cs), [2, 1]) && same(op, [1, 2]);
});

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
