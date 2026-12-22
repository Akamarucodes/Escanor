// p142: in the browser version a plain sentence under the key box says where the key is and who else can reach it. On a github.io address the browser
// keeps one storage for every page of that account. The sentence is added by web/boot.js, outside #keyBox (src/key-ui.js empties that box each time it
// draws), so the desktop window does not change.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(new URL('..', import.meta.url).pathname);
const bootMod = await import('../web/boot.js');
const { boot, addKeyNote, KEY_NOTE } = bootMod;

const checks = [];
function check(name, fn) {
  let ok = false;
  try { ok = fn() === true; } catch (e) { console.log('     threw: ' + (e && e.message || e)); }
  checks.push([name, ok]);
}

class El {
  constructor(tag) { this.tagName = tag.toUpperCase(); this.children = []; this.attrs = {}; this.style = {}; this.className = ''; this._text = ''; this.parentNode = null; }
  set textContent(v) { this._text = String(v); this.children = []; }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }
  set innerHTML(v) { throw new Error('innerHTML was used'); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  addEventListener() {}
  appendChild(c) { c.parentNode = this; this.children.push(c); return c; }
  insertBefore(c, before) { c.parentNode = this; const at = before === null ? this.children.length : this.children.indexOf(before); this.children.splice(at, 0, c); return c; }
  get nextSibling() { const l = this.parentNode ? this.parentNode.children : []; return l[l.indexOf(this) + 1] || null; }
  find(pred) { for (const c of this.children) { if (pred(c)) return c; const r = c.find(pred); if (r) return r; } return null; }
}
/* the settings card as src/index.html has it: a heading, the key box, the next heading */
function page(opts) {
  const o = opts || {}, card = new El('div'), listeners = [];
  const heading = card.appendChild(new El('h3')), keyBox = new El('div');
  keyBox.setAttribute('id', 'keyBox');
  if (!o.noKeyBox) card.appendChild(keyBox);
  if (!o.keyBoxLast) card.appendChild(new El('h3'));
  const doc = { readyState: o.readyState || 'complete', body: new El('body'), getElementById: (id) => card.find((e) => e.getAttribute('id') === id), querySelector: (sel) => (sel === '.settings-card' ? card : null), querySelectorAll: () => [],
    createElement: (t) => new El(t), addEventListener: (type, fn) => listeners.push([type, fn]) };
  return { doc, card, heading, keyBox, listeners };
}
const storage = () => ({ getItem: () => null, setItem() {}, removeItem() {} });
const notes = (card) => card.children.filter((e) => e.getAttribute('id') === 'keyNote');

check('the sentence is one sentence in plain words: the key stays in this browser, other pages of the same github.io address can share it, remove it when done', () =>
  /stays in this browser/.test(KEY_NOTE) && /other pages on the same github\.io address/.test(KEY_NOTE) && /share/.test(KEY_NOTE) && /Remove key/.test(KEY_NOTE) && /when you are done/.test(KEY_NOTE) &&
  KEY_NOTE.endsWith('.') && !/[.!?]\s/.test(KEY_NOTE) && KEY_NOTE.length < 220);
check('boot puts it directly under the key box, outside the box', () => {
  const p = page();
  boot({ document: p.doc, localStorage: storage() });
  const n = notes(p.card)[0];
  return notes(p.card).length === 1 && p.keyBox.nextSibling === n && n.textContent === KEY_NOTE && n.className === 'kp-hint' && p.keyBox.children.length === 0;
});
check('it stays when the key panel empties and draws its box again', () => {
  const p = page();
  addKeyNote(p.doc);
  p.keyBox.textContent = '';
  return notes(p.card).length === 1 && p.keyBox.nextSibling === notes(p.card)[0];
});
check('it is added once, also when the box is the last thing in the card', () => {
  const p = page({ keyBoxLast: true });
  const a = addKeyNote(p.doc), b = addKeyNote(p.doc);
  return a !== null && a === b && notes(p.card).length === 1 && p.card.children[p.card.children.length - 1] === a;
});
check('a page without a key box gets nothing and still boots', () => {
  const p = page({ noKeyBox: true });
  return addKeyNote(p.doc) === null && boot({ document: p.doc, localStorage: storage() }) === true && notes(p.card).length === 0;
});
check('a page that is still loading gets it when it is ready, not before', () => {
  const p = page({ readyState: 'loading' });
  boot({ document: p.doc, localStorage: storage() });
  const before = notes(p.card).length;
  p.listeners.filter(([t]) => t === 'DOMContentLoaded').forEach(([, fn]) => fn());
  return before === 0 && notes(p.card).length === 1;
});
check('the desktop window does not change: nothing is added where the app is real, and its page and key panel do not hold the sentence', () => {
  const p = page();
  const ran = boot({ __TAURI__: { core: {} }, document: p.doc, localStorage: storage() });
  const desktop = ['src/index.html', 'src/key-ui.js', 'src/main.js'].map((f) => readFileSync(resolve(root, f), 'utf8')).join('\n');
  return ran === false && notes(p.card).length === 0 && !/github\.io/.test(desktop) && !/web\/boot\.js/.test(desktop);
});
const changelog = readFileSync(resolve(root, 'CHANGELOG.md'), 'utf8');
const unreleased = (changelog.split('\n## Unreleased')[1] || '').split('\n## ')[0];
check('the CHANGELOG Unreleased section says the browser version has the note under the key box', () => /^- .*under the key box.*github\.io/m.test(unreleased));
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
check('package.json lists this check as check:web-keynote', () => pkg.scripts['check:web-keynote'] === 'node scripts/check-web-keynote.mjs');

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
