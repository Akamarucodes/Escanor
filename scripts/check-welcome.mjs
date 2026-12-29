// The opening line of an empty chat (P218, made plain in P222): "Good morning", "Good afternoon" or "Good evening", with a name when there is one.
// Behaviour tests with a pretend element, clock and storage, then the wiring.
import { readFileSync } from 'node:fs';
import { createWelcome, lineFor, cleanName, MAX_NAME } from '../src/welcome.js';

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
  const el = { textContent: 'old' }, storage = 'storage' in o ? o.storage : store(), state = { time: o.time || at(29, 9), master: false };
  const g = createWelcome({ el, storage, now: () => state.time, master: () => state.master });
  return { el, g, storage, state };
}

check('the line is a plain greeting for the time of day: morning from 5, afternoon from 12, evening from 17 and through the night', () =>
  [[4, 'evening'], [5, 'morning'], [11, 'morning'], [12, 'afternoon'], [16, 'afternoon'], [17, 'evening'], [23, 'evening'], [0, 'evening']]
    .every(([h, part]) => lineFor(at(29, h)) === 'Good ' + part));
check('the day of the week changes nothing', () => [27, 28, 29, 30, 31].every((d) => lineFor(at(d, 9)) === 'Good morning'));
check('show() writes that line, and every new chat at the same time gets the same words', () => {
  const t = make(); t.g.show(1); const a = t.el.textContent; t.g.show(2);
  return a === 'Good morning' && t.el.textContent === 'Good morning';
});
check('the line follows the clock the next time it is shown', () => { const t = make(); t.g.show(1); t.state.time = at(29, 19); t.g.show(1); return t.el.textContent === 'Good evening'; });
check('a saved name is used; with no name the Settings switch gives "master"; the name wins over the switch', () => {
  const t = make(); t.state.master = true; t.g.show(1); const m = t.el.textContent;
  t.g.setName('Sahil'); const n = t.el.textContent;
  t.g.setName(''); t.state.master = false; t.g.show(1);
  return m === 'Good morning, master' && n === 'Good morning, Sahil' && t.el.textContent === 'Good morning';
});
check('a name is kept over a restart', () => { const a = make(); a.g.setName('Sahil'); const b = make({ storage: a.storage }); b.g.show(1); return b.el.textContent === 'Good morning, Sahil' && b.g.name() === 'Sahil'; });
check('cleanName: trimmed, spaces folded, hidden and control characters out, at most 40 characters', () =>
  MAX_NAME === 40 && cleanName('  Sa\u202Ehil \n  K  ') === 'Sahil K' && cleanName('x'.repeat(60)).length === 40 && cleanName(null) === '' && cleanName('😀'.repeat(41)) === '😀'.repeat(40));
check('P229: a name keeps the joiners that Hindi, Persian and emoji are written with; at the ends they are dropped', () =>
  cleanName('क्\u200dष') === 'क्\u200dष' && cleanName('می\u200cترا') === 'می\u200cترا' && cleanName('Sahil 👨\u200d👩\u200d👧') === 'Sahil 👨\u200d👩\u200d👧' &&
  cleanName('\u200cSahil\u200d') === 'Sahil' && cleanName('\u200d \u200c') === '' && cleanName('x'.repeat(39) + '\u200dy') === 'x'.repeat(39));
check('with no storage, or one that throws, the opening line still works and nothing is thrown', () => {
  const bad = { getItem() { throw new Error('no'); }, setItem() { throw new Error('no'); }, removeItem() { throw new Error('no'); } };
  return [null, bad].every((s) => { const t = make({ storage: s }); t.g.show(1); t.g.setName('A'); t.g.show(2); return t.el.textContent === 'Good morning, A'; });
});

const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../src/index.html', import.meta.url), 'utf8');
check('index.html: the heading of the empty chat has id welcome, and Settings has the name box', () => /<h1 id="welcome">/.test(html) && /<input[^>]*id="userName"[^>]*maxlength="40"/.test(html));
check('main.js: an empty chat shows the opening line for that chat', () => /if \(!c\.msgs\.length\) welcome\.show\(c\.id\);/.test(main));
check('main.js: the name box saves the name, and the stored switch is read at start', () => /\$\("userName"\)\.addEventListener\("input"/.test(main) && /personaCtl\.load\(\)\.then\(/.test(main));

console.log(failed ? `${failed} of ${ran} checks FAILED` : `all ${ran} checks passed`);
process.exit(failed ? 1 : 0);
