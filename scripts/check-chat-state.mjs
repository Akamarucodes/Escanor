import { afterDelete, dayLabel } from '../src/chat-state.js';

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

const at = (month, day, hour = 12, minute = 0) => new Date(2026, month - 1, day, hour, minute).getTime();
const NOW = at(12, 29, 17);
const says = (pairs, now = NOW) => same(pairs.map((p) => dayLabel(p[0], now)), pairs.map((p) => p[1]));
check('p234: Today starts at local midnight, Yesterday is the day before it', () =>
  says([[NOW, 'Today'], [at(12, 29, 0), 'Today'], [at(12, 29, 0) - 1, 'Yesterday'], [at(12, 28, 0), 'Yesterday'], [at(12, 28, 0) - 1, 'Previous 7 days']]));
check('p234: Previous 7 days, Previous 30 days, then Older', () =>
  says([[at(12, 22, 0), 'Previous 7 days'], [at(12, 22, 0) - 1, 'Previous 30 days'], [at(11, 29, 0), 'Previous 30 days'], [at(11, 29, 0) - 1, 'Older']]));
check('p234: a chat with no saved time is Older; a time ahead of the clock is Today', () =>
  says([[undefined, 'Older'], [null, 'Older'], [0, 'Older'], ['x', 'Older'], [NaN, 'Older'], [at(12, 31), 'Today']]));
check('p234: the days are counted on the calendar, across a month and a year', () =>
  says([[new Date(2026, 11, 31, 23, 59).getTime(), 'Yesterday'], [new Date(2026, 11, 25, 0, 0).getTime(), 'Previous 7 days']], new Date(2027, 0, 1, 0, 1).getTime()));

// ---------------------------------------------------------------- p247: the chat that opens when no tab is left
check('p247: with no tab left, pick() chooses which of the remaining chats opens; chats keeps its order', () => {
  let asked = null;
  const r = afterDelete([chat(3), chat(2), chat(1)], [3], 3, 3, (rest) => { asked = ids(rest); return rest[1]; });
  return same(asked, [2, 1]) && same(r.open, [1]) && r.active === 1 && same(ids(r.chats), [2, 1]);
});
check('p247: while a tab is left, the tabs win and pick() is not asked', () => {
  let asked = 0;
  const r = afterDelete([chat(3), chat(2), chat(1)], [2, 3], 3, 3, (rest) => { asked++; return rest[1]; });
  return asked === 0 && same(r.open, [2]) && r.active === 2;
});
check('p247: with no chat left, pick() is not asked', () => {
  let asked = 0;
  const r = afterDelete([chat(1)], [1], 1, 1, () => { asked++; });
  return asked === 0 && r.needNew === true;
});

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
