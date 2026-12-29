import { afterDelete, followScroll } from '../src/chat-state.js';

import { readFileSync } from 'node:fs';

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

// ---------------------------------------------------------------- following a reply (P235)
// a scrolling box as the page's: scrollTop is held between 0 and the furthest it can go; a scroll event comes later, when the test says
function scroller() {
  let top = 0, height = 1000; const on = [];
  const box = {
    clientHeight: 400,
    get scrollHeight() { return height; },
    get scrollTop() { return top; },
    set scrollTop(v) { top = Math.max(0, Math.min(v, height - 400)); },
    addEventListener(type, fn) { if (type === 'scroll') on.push(fn); },
  };
  const event = () => on.forEach((f) => f());
  return { box, grow: (by) => { height += by; }, scrollTo: (v) => { box.scrollTop = v; event(); }, quietly: (v) => { box.scrollTop = v; }, bounce: (v) => { top = v; event(); }, event, atEnd: () => top === height - 400 };
}
const following = () => { const s = scroller(); s.follow = followScroll(s.box); s.follow(); s.event(); return s; };
check('p235: at the end, new text is followed', () => { const s = following(); s.grow(200); s.follow(); s.event(); s.grow(300); s.follow(); return s.atEnd(); });
check('p235: scrolled up, even a little, the place is kept while text arrives', () => {
  const s = following(); s.scrollTo(590); s.grow(200); s.follow(); s.grow(200); s.follow(); return s.box.scrollTop === 590;
});
check('p235: scrolled up and the next text is there before the scroll event: the place is still kept', () => {
  const s = following(); s.quietly(300); s.grow(200); s.follow(); return s.box.scrollTop === 300;
});
check('p235: a scroll event that comes after more text has arrived does not end the following', () => {
  const s = following(); s.grow(200); s.follow(); s.grow(200); s.event(); s.follow(); return s.atEnd();
});
check('p235: back near the end, it follows again', () => {
  const s = following(); s.scrollTo(100); s.grow(200); s.follow(); s.scrollTo(770); s.grow(100); s.follow(); return s.atEnd();
});
check('p235: scrolling down but not yet near the end does not', () => {
  const s = following(); s.scrollTo(100); s.grow(1000); s.scrollTo(500); s.follow(); return s.box.scrollTop === 500;
});
check('p235: the bounce of a trackpad past the end does not end the following', () => {
  const s = following(); s.bounce(640); s.bounce(600); s.grow(200); s.follow(); return s.atEnd();
});
check('p235: force shows the end wherever the reader is, and following goes on from there', () => {
  const s = following(); s.scrollTo(100); s.follow(true); const shown = s.atEnd(); s.grow(200); s.follow(); return shown && s.atEnd();
});
check('p235: the page follows a reply through followScroll, and passes force on', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  return /followScroll\(\$\("scroll"\)\)/.test(main) && /scrollToEnd: function \(force\) \{ follow\(force === true\); \}/.test(main);
});

check('p235: the icons added under a finished reply are shown to a reader who is at the end', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  return /addActions: function \(el, saved\) \{ el\.appendChild\([^\n]*\); follow\(false\); \},/.test(main);
});

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
