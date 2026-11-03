import { readFileSync } from 'node:fs';

let m;
let source = '';
try {
  source = readFileSync('src/voice-ui.js', 'utf8');
  m = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
} catch (e) {
  console.log('FAIL could not load src/voice-ui.js: ' + e.message);
  process.exit(1);
}

function makeDoc() {
  function el(tag) {
    return {
      tag, children: [], attrs: {}, className: '', _text: '',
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

// The shape list_voices really returned in the app (checked in the console on 2026-11-02).
const ALBA = { id: 'en_GB-alba-medium', name: 'Alba', credit: 'Voice: Alba (Piper en_GB-alba-medium), licensed CC BY 4.0.', installed: true, selected: true };
const JENNY = { id: 'en_GB-jenny_dioco-medium', name: 'Jenny', credit: 'Voice: Jenny (Dioco), Piper en_GB-jenny_dioco-medium.', installed: true, selected: false };
const LIST = [ALBA, JENNY];
const render = (state) => { const box = makeDoc().createElement('div'); m.renderVoicePanel(box, state, makeDoc()); return box; };

const checks = [
  ['state of the real list: Alba selected, credit shown, preview allowed', t(() => { const s = m.panelState(LIST, {}); return s.selectedId === ALBA.id && s.credit === ALBA.credit && s.canPreview === true && same(s.voices.map((v) => v.label), ['Alba', 'Jenny']); })],
  ['a voice that is not installed is labelled and disabled, the installed one is not', t(() => { const s = m.panelState([ALBA, { ...JENNY, installed: false }], {}); return s.voices[1].label === 'Jenny (not installed)' && s.voices[1].disabled === true && s.voices[0].disabled === false; })],
  ['the selected voice not installed: preview is not allowed', t(() => m.panelState([{ ...ALBA, installed: false }, JENNY], {}).canPreview === false)],
  ['no voice marked selected: empty selection, empty credit, no preview', t(() => { const s = m.panelState([{ ...ALBA, selected: false }, JENNY], {}); return s.selectedId === '' && s.credit === '' && s.canPreview === false; })],
  ['bad input gives an empty panel instead of throwing', t(() => [undefined, null, 'x', 5, {}].every((x) => { const s = m.panelState(x, {}); return s.voices.length === 0 && s.selectedId === '' && s.credit === '' && s.canPreview === false; }))],
  ['entries that are not objects or have no id are skipped', t(() => m.panelState([null, 'x', { name: 'No id' }, ALBA], {}).voices.length === 1)],
  ['speakOn and speaking are true only for the boolean true', t(() => { const a = m.panelState(LIST, { speakOn: true, speaking: true }); const b = m.panelState(LIST, { speakOn: 'yes', speaking: 1 }); const c = m.panelState(LIST); return a.speakOn === true && a.speaking === true && b.speakOn === false && b.speaking === false && c.speakOn === false && c.speaking === false; })],
  ['names are cut to 40 characters', t(() => m.panelState([{ ...ALBA, name: 'x'.repeat(100) }], {}).voices[0].label.length === 40)],
  ['panelState does not change its input', t(() => { const copy = JSON.parse(JSON.stringify(LIST)); m.panelState(LIST, { speakOn: true }); return same(copy, LIST); })],

  ['render: the select has one option per voice, the selected one marked', t(() => { const sel = one(render(m.panelState(LIST, {})), 'vp-select'); return sel.tag === 'select' && sel.children.length === 2 && sel.children[0].selected === true && sel.children[1].selected === false && sel.children[0].value === ALBA.id && sel.children[1].textContent === 'Jenny'; })],
  ['render: an option for a voice that is not installed is disabled', t(() => { const sel = one(render(m.panelState([ALBA, { ...JENNY, installed: false }], {})), 'vp-select'); return sel.children[1].disabled === true && sel.children[0].disabled === false; })],
  ['render: the preview button says Preview and is enabled when a voice can speak', t(() => { const b = one(render(m.panelState(LIST, {})), 'vp-preview'); return b.tag === 'button' && b.textContent === 'Preview' && b.disabled === false && b.attrs.type === 'button'; })],
  ['render: the preview button is disabled when nothing can be previewed', t(() => one(render(m.panelState([{ ...ALBA, installed: false }], {})), 'vp-preview').disabled === true)],
  ['render: while speaking the button says Stop and stays enabled', t(() => { const b = one(render(m.panelState([{ ...ALBA, installed: false }], { speaking: true })), 'vp-preview'); return b.textContent === 'Stop' && b.disabled === false; })],
  ['render: the Speak replies switch is a checkbox that follows speakOn', t(() => { const on = one(render(m.panelState(LIST, { speakOn: true })), 'vp-auto'); const off = one(render(m.panelState(LIST, {})), 'vp-auto'); return on.tag === 'input' && on.attrs.type === 'checkbox' && on.checked === true && off.checked === false; })],
  ['render: the switch has the label text Speak replies', t(() => render(m.panelState(LIST, {})).textContent.includes('Speak replies'))],
  ['render: the credit line shows the selected voice credit', t(() => one(render(m.panelState(LIST, {})), 'vp-credit').textContent === ALBA.credit)],
  ['render: no credit line when nothing is selected', t(() => find(render(m.panelState([{ ...ALBA, selected: false }], {})), 'vp-credit').length === 0)],
  ['render: markup in a name or credit stays plain text', t(() => { const box = render(m.panelState([{ ...ALBA, name: '<b>Al</b>', credit: '<img src=x onerror=1>' }], {})); const txt = box.textContent; return txt.includes('<b>Al</b>') && txt.includes('<img src=x onerror=1>') && find(box, 'vp-credit')[0].children.length === 0; })],
  ['render: drawing twice gives the same structure (it clears first)', t(() => { const box = makeDoc().createElement('div'); const st = m.panelState(LIST, {}); m.renderVoicePanel(box, st, makeDoc()); const n = box.children.length; m.renderVoicePanel(box, st, makeDoc()); return box.children.length === n && n > 0; })],
  ['render: the box gets the voicepanel class', t(() => render(m.panelState(LIST, {})).className.split(' ').includes('voicepanel'))],
  ['voice-ui.js source: no innerHTML, outerHTML or insertAdjacentHTML', !/innerHTML|outerHTML|insertAdjacentHTML/.test(source)],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
