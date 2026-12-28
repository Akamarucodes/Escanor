// The opening line of an empty chat (P218): the line at the top of a new chat changes with the time of day and the weekday, is not the same twice in a row,
// stays put while the same empty chat is redrawn, and can use a name. Behaviour tests with a pretend element, clock and storage, then the wiring.
import { readFileSync } from 'node:fs';
import { createWelcome, linesFor, cleanName, MAX_NAME } from '../src/welcome.js';

let failed = 0, ran = 0;
function check(name, fn) {
  ran++;
  let ok = false;
  try { ok = fn() === true; } catch (e) { console.log('  threw: ' + e.message); }
  if (!ok) { failed++; console.log('FAIL ' + name); }
}
const at = (day, hour) => new Date(2026, 11, day, hour, 0, 0); // 28 Dec 2026 is a Monday
function store() { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }; }
function make(o = {}) {
  const el = { textContent: 'old' }, storage = 'storage' in o ? o.storage : store(), state = { time: o.time || at(29, 9), master: false, r: 0 };
  const g = createWelcome({ el, storage, now: () => state.time, random: () => state.r, master: () => state.master });
  return { el, g, storage, state };
}

check('every time of day has several lines, and they differ between morning, afternoon, evening and night', () => {
  const sets = [9, 14, 19, 23].map((h) => linesFor(at(29, h)));
  return sets.every((s) => s.length >= 4 && new Set(s).size === s.length) && new Set(sets.map((s) => s.join('|'))).size === 4;
});
check('the edges: 4:59 is night, 5 morning, 12 afternoon, 17 evening, 22 night', () => {
  const k = (h) => linesFor(at(29, h)).join('|');
  return k(4) === k(23) && k(5) === k(11) && k(12) === k(16) && k(17) === k(21) && k(22) === k(23) && k(5) !== k(4) && k(12) !== k(11) && k(17) !== k(16) && k(22) !== k(21);
});
check('Monday, Friday and the weekend add their own line', () => {
  const tue = linesFor(at(29, 9)).length;
  return linesFor(at(28, 9)).length === tue + 1 && linesFor(new Date(2027, 0, 1, 9)).length === tue + 1 && linesFor(new Date(2027, 0, 2, 9)).length === tue + 1;
});
check('every line has one place for the name', () => [28, 29, 30, 31].every((d) => [3, 9, 14, 19].every((h) => linesFor(at(d, h)).every((l) => l.split('{n}').length === 2))));
check('show() writes a line for that time, with no leftover {n}', () => {
  const t = make(); t.g.show(1);
  return linesFor(t.state.time).map((l) => l.replace('{n}', '')).includes(t.el.textContent);
});
check('the same empty chat keeps its line when it is drawn again', () => {
  const t = make(); t.g.show(1); const first = t.el.textContent; t.state.r = 0.7; t.g.show(1);
  return t.el.textContent === first && first !== 'old';
});
check('the next new chat gets another line, even when chance picks the same place', () => {
  const t = make(); const seen = [];
  for (let id = 1; id <= 6; id++) { t.g.show(id); seen.push(t.el.textContent); }
  return seen.every((s, i) => i === 0 || s !== seen[i - 1]);
});
check('the last line is remembered over a restart, so a launch does not repeat it', () => {
  const a = make(); a.g.show(1); const b = make({ storage: a.storage }); b.g.show(1);
  return a.el.textContent !== b.el.textContent && b.el.textContent !== 'old';
});
check('chance at the very top of its range still gives a line', () => { const t = make(); t.state.r = 0.999999; t.g.show(1); return t.el.textContent !== 'old' && !/undefined/.test(t.el.textContent); });
check('the same chat gets a new line when the time of day has moved on', () => {
  const t = make(); t.g.show(1); t.state.time = at(29, 19); t.g.show(1);
  return linesFor(t.state.time).map((l) => l.replace('{n}', '')).includes(t.el.textContent);
});
check('a saved name is used; with no name the Settings switch gives "master"; the name wins over the switch', () => {
  const t = make(); t.state.master = true; t.g.show(1); const m = t.el.textContent;
  t.g.setName('Sahil'); const n = t.el.textContent;
  t.g.setName(''); t.state.master = false; t.g.show(1);
  return /, master/.test(m) && /, Sahil/.test(n) && !/master/.test(n) && !/, (Sahil|master)/.test(t.el.textContent);
});
check('setting a name changes the line shown, not which line it is', () => {
  const t = make(); t.g.show(1); const before = t.el.textContent; t.g.setName('Sahil');
  return t.el.textContent.replace(', Sahil', '') === before && t.g.name() === 'Sahil';
});
check('cleanName: trimmed, spaces folded, hidden and control characters out, at most 40 characters', () =>
  MAX_NAME === 40 && cleanName('  Sa\u202Ehil \n  K  ') === 'Sahil K' && cleanName('x'.repeat(60)).length === 40 && cleanName(null) === '' && cleanName('😀'.repeat(41)) === '😀'.repeat(40));
check('with no storage, or one that throws, the opening line still works and nothing is thrown', () => {
  const bad = { getItem() { throw new Error('no'); }, setItem() { throw new Error('no'); }, removeItem() { throw new Error('no'); } };
  return [null, bad].every((s) => { const t = make({ storage: s }); t.g.show(1); t.g.setName('A'); t.g.show(2); return /, A/.test(t.el.textContent); });
});

const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../src/index.html', import.meta.url), 'utf8');
check('index.html: the heading of the empty chat has id welcome, and Settings has the name box', () => /<h1 id="welcome">/.test(html) && /<input[^>]*id="userName"[^>]*maxlength="40"/.test(html));
check('main.js: an empty chat shows the opening line for that chat', () => /if \(!c\.msgs\.length\) welcome\.show\(c\.id\);/.test(main));
check('main.js: the name box saves the name, and the stored switch is read at start', () => /\$\("userName"\)\.addEventListener\("input"/.test(main) && /personaCtl\.load\(\)\.then\(/.test(main));

console.log(failed ? `${failed} of ${ran} checks FAILED` : `all ${ran} checks passed`);
process.exit(failed ? 1 : 0);
