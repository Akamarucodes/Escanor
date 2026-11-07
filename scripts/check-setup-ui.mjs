import { readFileSync } from 'node:fs';

let m;
let source = '';
try {
  source = readFileSync('src/setup-ui.js', 'utf8');
  m = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
} catch (e) {
  console.log('FAIL could not load src/setup-ui.js: ' + e.message);
  process.exit(1);
}

function makeDoc() {
  function el(tag) {
    return {
      tag, children: [], attrs: {}, className: '', _text: '', disabled: false,
      get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); },
      set textContent(v) { this._text = String(v); this.children = []; },
      appendChild(c) { this.children.push(c); return c; },
      setAttribute(k, v) { this.attrs[k] = String(v); },
    };
  }
  return { createElement: el };
}

const t = (f) => { try { return f(); } catch (e) { return false; } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const walk = (n, f) => { f(n); n.children.forEach((c) => walk(c, f)); };
const find = (n, cls) => { const out = []; walk(n, (x) => { if ((' ' + x.className + ' ').includes(' ' + cls + ' ')) out.push(x); }); return out; };
const one = (n, cls) => find(n, cls)[0];

const missing = { complete: false, parts: [{ label: 'Voice environment', installed: true }, { label: 'Voice <b>x</b>', installed: false }] };
const done = { complete: true, parts: [{ label: 'Voice environment', installed: true }] };
const render = (view, run) => { const box = makeDoc().createElement('div'); m.renderSetupPanel(box, m.setupState(view, run), makeDoc()); return box; };

const checks = [
  ['setupState: a missing part allows installing', t(() => { const s = m.setupState(missing, {}); return s.canInstall === true && s.complete === false && s.running === false; })],
  ['setupState: nothing to install when complete', t(() => m.setupState(done, {}).canInstall === false)],
  ['setupState: no install while one is running', t(() => { const s = m.setupState(missing, { running: true }); return s.canInstall === false && s.running === true; })],
  ['setupState: garbage input gives an empty, safe state', t(() => { const s = m.setupState(null, null); return same(s.parts, []) && s.canInstall === false && s.line === '' && s.error === ''; })],
  ['setupState: parts without a label are dropped, labels are cut at 80 characters', t(() => { const s = m.setupState({ complete: false, parts: [{ installed: true }, null, { label: 'x'.repeat(200), installed: false }] }, {}); return s.parts.length === 1 && s.parts[0].label.length === 80; })],
  ['setupState: installed is true only for exactly true', t(() => m.setupState({ complete: false, parts: [{ label: 'a', installed: 'yes' }] }, {}).parts[0].installed === false)],
  ['setupState: complete is true only for exactly true', t(() => m.setupState({ complete: 'yes', parts: [] }, {}).complete === false)],
  ['setupState: line and error come from the run, cut at 300 characters', t(() => { const s = m.setupState(missing, { line: 'L'.repeat(400), error: 'E'.repeat(400) }); return s.line.length === 300 && s.error.length === 300; })],
  ['render: one row per part with Installed or Missing', t(() => { const b = render(missing, {}); const rows = find(b, 'sp-part'); return rows.length === 2 && rows[0].textContent.includes('Installed') && rows[1].textContent.includes('Missing'); })],
  ['render: a label is text, never markup', t(() => render(missing, {}).textContent.includes('Voice <b>x</b>'))],
  ['render: the install button shows when something is missing and is enabled', t(() => { const b = one(render(missing, {}), 'sp-install'); return b && b.textContent === 'Install voice components' && b.disabled === false && b.attrs.type === 'button'; })],
  ['render: while running the button says Installing and is disabled', t(() => { const b = one(render(missing, { running: true }), 'sp-install'); return b && b.textContent === 'Installing...' && b.disabled === true; })],
  ['render: no button and a ready note when complete', t(() => { const b = render(done, {}); return !one(b, 'sp-install') && one(b, 'sp-note').textContent === 'Voice input and output are ready.'; })],
  ['render: the progress line is shown', t(() => one(render(missing, { running: true, line: 'Step 1 of 3: Creating the voice environment...' }), 'sp-line').textContent === 'Step 1 of 3: Creating the voice environment...')],
  ['render: an error is shown as an alert', t(() => { const e = one(render(missing, { error: 'no internet' }), 'sp-error'); return e && e.textContent === 'no internet' && e.attrs.role === 'alert'; })],
  ['render: no progress line or error element when there is none', t(() => { const b = render(missing, {}); return !one(b, 'sp-line') && !one(b, 'sp-error'); })],
  ['render: drawing twice replaces the old content', t(() => { const box = makeDoc().createElement('div'); const d = makeDoc(); m.renderSetupPanel(box, m.setupState(missing, {}), d); m.renderSetupPanel(box, m.setupState(missing, {}), d); return find(box, 'sp-part').length === 2; })],
  ['source: no innerHTML, outerHTML or insertAdjacentHTML', !/innerHTML|outerHTML|insertAdjacentHTML/.test(source)],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
