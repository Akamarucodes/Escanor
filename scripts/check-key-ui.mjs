import { readFileSync } from 'node:fs';

let m;
let source = '';
try {
  source = readFileSync('src/key-ui.js', 'utf8');
  m = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
} catch (e) {
  console.log('FAIL could not load src/key-ui.js: ' + e.message);
  process.exit(1);
}

function makeDoc() {
  function el(tag) {
    return {
      tag, children: [], attrs: {}, className: '', _text: '', disabled: false, value: '',
      get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); },
      set textContent(v) { this._text = String(v); this.children = []; },
      appendChild(c) { this.children.push(c); return c; },
      setAttribute(k, v) { this.attrs[k] = String(v); },
    };
  }
  return { createElement: el };
}

const t = (f) => { try { return f(); } catch (e) { return false; } };
const walk = (n, f) => { f(n); n.children.forEach((c) => walk(c, f)); };
const find = (n, cls) => { const out = []; walk(n, (x) => { if ((' ' + x.className + ' ').includes(' ' + cls + ' ')) out.push(x); }); return out; };
const one = (n, cls) => find(n, cls)[0];
const render = (saved, run) => { const box = makeDoc().createElement('div'); m.renderKeyPanel(box, m.keyState(saved, run), makeDoc()); return box; };

const checks = [
  ['keyState: saved is true only for exactly true', t(() => m.keyState(true, {}).saved === true && m.keyState('yes', {}).saved === false && m.keyState(null, {}).saved === false)],
  ['keyState: garbage run input gives a safe state', t(() => { const s = m.keyState(false, null); return s.busy === false && s.error === '' && s.notice === ''; })],
  ['keyState: busy only for exactly true', t(() => m.keyState(false, { busy: true }).busy === true && m.keyState(false, { busy: 'x' }).busy === false)],
  ['keyState: error and notice are cut at 300 characters', t(() => { const s = m.keyState(false, { error: 'E'.repeat(400), notice: 'N'.repeat(400) }); return s.error.length === 300 && s.notice.length === 300; })],
  ['render: status says No key saved yet when there is none', t(() => one(render(false, {}), 'kp-status').textContent === 'No key saved yet.')],
  ['render: status says A key is saved when there is one', t(() => one(render(true, {}), 'kp-status').textContent === 'A key is saved.')],
  ['render: the input is a password field that browsers do not autofill or spell-check', t(() => { const i = one(render(false, {}), 'kp-input'); return i && i.tag === 'input' && i.attrs.type === 'password' && i.attrs.autocomplete === 'off' && i.attrs.spellcheck === 'false'; })],
  ['render: the input has an accessible label', t(() => one(render(false, {}), 'kp-input').attrs['aria-label'] === 'Gemini API key')],
  ['render: Save button says Save key when none is saved and Replace key when one is', t(() => one(render(false, {}), 'kp-save').textContent === 'Save key' && one(render(true, {}), 'kp-save').textContent === 'Replace key')],
  ['render: Remove button only when a key is saved', t(() => !one(render(false, {}), 'kp-remove') && one(render(true, {}), 'kp-remove').textContent === 'Remove key')],
  ['render: buttons are type=button and disabled while busy', t(() => { const b = render(true, { busy: true }); return ['kp-save', 'kp-remove'].every((c) => one(b, c).disabled === true && one(b, c).attrs.type === 'button') && one(b, 'kp-input').disabled === true; })],
  ['render: buttons are enabled when not busy', t(() => { const b = render(true, {}); return one(b, 'kp-save').disabled === false && one(b, 'kp-remove').disabled === false; })],
  ['render: the hint says where to get a free key and that it stays in the Keychain', t(() => { const h = one(render(false, {}), 'kp-hint').textContent; return h.includes('aistudio.google.com/apikey') && /Keychain/.test(h); })],
  ['render: an error is shown as an alert, a notice is not', t(() => { const e = one(render(false, { error: 'bad key' }), 'kp-error'); const n = one(render(false, { notice: 'Saved.' }), 'kp-notice'); return e && e.textContent === 'bad key' && e.attrs.role === 'alert' && n && n.textContent === 'Saved.'; })],
  ['render: no error or notice element when there is none', t(() => { const b = render(false, {}); return !one(b, 'kp-error') && !one(b, 'kp-notice'); })],
  ['render: drawing twice replaces the old content', t(() => { const box = makeDoc().createElement('div'); const d = makeDoc(); m.renderKeyPanel(box, m.keyState(false, {}), d); m.renderKeyPanel(box, m.keyState(false, {}), d); return find(box, 'kp-input').length === 1; })],
  ['source: no innerHTML, outerHTML or insertAdjacentHTML', !/innerHTML|outerHTML|insertAdjacentHTML/.test(source)],
  ['source: the panel never reads or stores a key value itself', !/localStorage|sessionStorage|\.value\s*=/.test(source)],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
