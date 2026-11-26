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
const render = (saved, run, providers, workspace) => { const box = makeDoc().createElement('div'); m.renderKeyPanel(box, m.keyState(saved, run, providers, workspace), makeDoc()); return box; };
const PROVIDERS = [
  { id: 'gemini', label: 'Google Gemini', key_hint: 'Get a free key at aistudio.google.com/apikey. It is kept in a private file on this Mac.', selected: true, key_saved: true },
  { id: 'claude', label: 'Anthropic Claude', key_hint: 'Create an API key in the Claude Console. It is kept in a private file on this Mac.', selected: false, key_saved: false },
];
const CLAUDE_SELECTED = [{ ...PROVIDERS[0], selected: false }, { ...PROVIDERS[1], selected: true }];

const checks = [
  ['keyState: saved is true only for exactly true', t(() => m.keyState(true, {}).saved === true && m.keyState('yes', {}).saved === false && m.keyState(null, {}).saved === false)],
  ['keyState: garbage run input gives a safe state', t(() => { const s = m.keyState(false, null); return s.busy === false && s.error === '' && s.notice === ''; })],
  ['keyState: busy only for exactly true', t(() => m.keyState(false, { busy: true }).busy === true && m.keyState(false, { busy: 'x' }).busy === false)],
  ['keyState: error and notice are cut at 300 characters', t(() => { const s = m.keyState(false, { error: 'E'.repeat(400), notice: 'N'.repeat(400) }); return s.error.length === 300 && s.notice.length === 300; })],
  ['render: status says No key saved yet when there is none', t(() => one(render(false, {}), 'kp-status').textContent === 'No key saved yet.')],
  ['render: status says A key is saved when there is one', t(() => one(render(true, {}), 'kp-status').textContent === 'A key is saved.')],
  ['render: the input is a password field that browsers do not autofill or spell-check', t(() => { const i = one(render(false, {}), 'kp-input'); return i && i.tag === 'input' && i.attrs.type === 'password' && i.attrs.autocomplete === 'off' && i.attrs.spellcheck === 'false'; })],
  ['render: without provider data the input label is a plain API key', t(() => one(render(false, {}), 'kp-input').attrs['aria-label'] === 'API key')],
  ['render: the input label names the selected provider', t(() => one(render(true, {}, PROVIDERS), 'kp-input').attrs['aria-label'] === 'Google Gemini API key' && one(render(false, {}, CLAUDE_SELECTED), 'kp-input').attrs['aria-label'] === 'Anthropic Claude API key')],
  ['render: Save button says Save key when none is saved and Replace key when one is', t(() => one(render(false, {}), 'kp-save').textContent === 'Save key' && one(render(true, {}), 'kp-save').textContent === 'Replace key')],
  ['render: Remove button only when a key is saved', t(() => !one(render(false, {}), 'kp-remove') && one(render(true, {}), 'kp-remove').textContent === 'Remove key')],
  ['render: buttons are type=button and disabled while busy', t(() => { const b = render(true, { busy: true }); return ['kp-save', 'kp-remove'].every((c) => one(b, c).disabled === true && one(b, c).attrs.type === 'button') && one(b, 'kp-input').disabled === true; })],
  ['render: buttons are enabled when not busy', t(() => { const b = render(true, {}); return one(b, 'kp-save').disabled === false && one(b, 'kp-remove').disabled === false; })],
  ['render: without provider data the hint only says the key stays in a private file on this Mac and names no provider', t(() => { const h = one(render(false, {}), 'kp-hint').textContent; return /private file/.test(h) && !/Keychain/.test(h) && !/Gemini|Claude|aistudio/i.test(h); })],
  ['render: the hint comes from the selected provider', t(() => one(render(true, {}, PROVIDERS), 'kp-hint').textContent.includes('aistudio.google.com/apikey') && one(render(false, {}, CLAUDE_SELECTED), 'kp-hint').textContent.includes('Claude Console'))],
  ['render: no provider list means no provider picker', t(() => !one(render(false, {}), 'kp-provider') && !one(render(false, {}, []), 'kp-provider'))],
  ['render: the provider picker is a select with an accessible label, first in the panel', t(() => { const b = render(true, {}, PROVIDERS); const sel = one(b, 'kp-provider'); return sel && sel.tag === 'select' && sel.attrs['aria-label'] === 'Provider' && b.children.indexOf(sel) < b.children.indexOf(one(b, 'kp-status')); })],
  ['render: one option per provider, value is the id, label is the name', t(() => { const o = find(render(true, {}, PROVIDERS), 'kp-option'); return o.length === 2 && o[0].tag === 'option' && o[0].attrs.value === 'gemini' && o[1].attrs.value === 'claude' && o[0].textContent.startsWith('Google Gemini') && o[1].textContent.startsWith('Anthropic Claude'); })],
  ['render: an option says when a key is saved for that provider', t(() => { const o = find(render(true, {}, PROVIDERS), 'kp-option'); return o[0].textContent.includes('key saved') && !o[1].textContent.includes('key saved'); })],
  ['render: exactly the selected provider option is selected', t(() => { const a = find(render(true, {}, PROVIDERS), 'kp-option'); const b = find(render(false, {}, CLAUDE_SELECTED), 'kp-option'); return a[0].selected === true && a[1].selected === false && b[0].selected === false && b[1].selected === true; })],
  ['render: with no provider marked selected the first one is shown as selected', t(() => { const p = PROVIDERS.map((x) => ({ ...x, selected: false })); const o = find(render(false, {}, p), 'kp-option'); return o[0].selected === true && o[1].selected === false; })],
  ['render: the picker is disabled while busy and enabled otherwise', t(() => one(render(true, { busy: true }, PROVIDERS), 'kp-provider').disabled === true && one(render(true, {}, PROVIDERS), 'kp-provider').disabled === false)],
  ['providers: entries without a string id or label are ignored', t(() => m.keyState(true, {}, [null, 5, {}, { id: 'x' }, { label: 'y' }, PROVIDERS[0]]).providers.length === 1)],
  ['providers: at most 8, labels cut at 100 and hints at 300 characters', t(() => { const many = Array.from({ length: 12 }, (_, i) => ({ id: 'p' + i, label: 'L'.repeat(150), key_hint: 'H'.repeat(400), selected: false, key_saved: false })); const s = m.keyState(false, {}, many); return s.providers.length === 8 && s.providers[0].label.length === 100 && s.providers[0].hint.length === 300; })],
  ['providers: selected and saved are true only for exactly true', t(() => { const p = m.keyState(false, {}, [{ id: 'a', label: 'A', key_hint: '', selected: 'yes', key_saved: 1 }]).providers[0]; return p.selected === false && p.saved === false; })],
  ['providers: not an array gives an empty list', t(() => m.keyState(false, {}, 'x').providers.length === 0 && m.keyState(false, {}).providers.length === 0)],

  ['render: an error is shown as an alert, a notice is not', t(() => { const e = one(render(false, { error: 'bad key' }), 'kp-error'); const n = one(render(false, { notice: 'Saved.' }), 'kp-notice'); return e && e.textContent === 'bad key' && e.attrs.role === 'alert' && n && n.textContent === 'Saved.'; })],
  ['render: no error or notice element when there is none', t(() => { const b = render(false, {}); return !one(b, 'kp-error') && !one(b, 'kp-notice'); })],
  ['render: drawing twice replaces the old content', t(() => { const box = makeDoc().createElement('div'); const d = makeDoc(); m.renderKeyPanel(box, m.keyState(false, {}), d); m.renderKeyPanel(box, m.keyState(false, {}), d); return find(box, 'kp-input').length === 1; })],
  ['workspace: keyState keeps offered only for exactly true and cuts the value at 100 characters', t(() => { const a = m.keyState(false, {}, [], { offered: true, value: 'W'.repeat(150) }).workspace; const b = m.keyState(false, {}, [], { offered: 'yes', value: 5 }).workspace; return a.offered === true && a.value.length === 100 && b.offered === false && b.value === ''; })],
  ['workspace: garbage or missing workspace data gives a safe state', t(() => { const a = m.keyState(false, {}).workspace; const b = m.keyState(false, {}, [], null).workspace; return a.offered === false && a.value === '' && b.offered === false && b.value === ''; })],
  ['workspace: no field when the provider does not offer it', t(() => { const b = render(true, {}, PROVIDERS, { offered: false, value: '' }); return !one(b, 'kp-workspace') && !one(b, 'kp-ws-save') && !one(b, 'kp-label'); })],
  ['workspace: no field when no workspace data was given', t(() => !one(render(true, {}, PROVIDERS), 'kp-workspace'))],
  ['workspace: an offered field is a plain text input (an ID is not a secret) with the saved value and an accessible label', t(() => { const i = one(render(true, {}, CLAUDE_SELECTED, { offered: true, value: 'wrkspc_1' }), 'kp-workspace'); return i && i.tag === 'input' && i.attrs.type === 'text' && i.attrs.value === 'wrkspc_1' && i.attrs.autocomplete === 'off' && i.attrs.spellcheck === 'false' && i.attrs['aria-label'] === 'Anthropic Claude workspace ID'; })],
  ['workspace: the field has its own label, a Save workspace ID button and an explaining hint after the key hint', t(() => { const b = render(true, {}, CLAUDE_SELECTED, { offered: true, value: '' }); const hints = find(b, 'kp-hint'); const btn = one(b, 'kp-ws-save'); return one(b, 'kp-label').textContent === 'Workspace ID (optional)' && btn && btn.tag === 'button' && btn.attrs.type === 'button' && btn.textContent === 'Save workspace ID' && hints.length === 2 && /workspace/i.test(hints[1].textContent) && hints[0].textContent.includes('Claude Console'); })],
  ['workspace: the field and its button are disabled while busy and enabled otherwise', t(() => { const busy = render(true, { busy: true }, CLAUDE_SELECTED, { offered: true, value: '' }); const idle = render(true, {}, CLAUDE_SELECTED, { offered: true, value: '' }); return one(busy, 'kp-workspace').disabled === true && one(busy, 'kp-ws-save').disabled === true && one(idle, 'kp-workspace').disabled === false && one(idle, 'kp-ws-save').disabled === false; })],
  ['workspace: the key input and the key buttons are unchanged by the extra field', t(() => { const b = render(true, {}, CLAUDE_SELECTED, { offered: true, value: 'x' }); return find(b, 'kp-input').length === 1 && one(b, 'kp-input').attrs.type === 'password' && one(b, 'kp-save').textContent === 'Replace key'; })],
  ['workspace: an error or notice is still the last thing in the panel', t(() => { const b = render(true, { error: 'bad' }, CLAUDE_SELECTED, { offered: true, value: '' }); return b.children[b.children.length - 1] === one(b, 'kp-error'); })],
  ['source: no innerHTML, outerHTML or insertAdjacentHTML', !/innerHTML|outerHTML|insertAdjacentHTML/.test(source)],
  ['source: the panel never reads or stores a key value itself', !/localStorage|sessionStorage|\.value\s*=/.test(source)],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
