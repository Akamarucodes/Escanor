import { readFileSync } from 'node:fs';

// P164: the Settings panels (API key, Permissions) are built again after every action, which removed the control that had keyboard focus and
// left focus on the page body. src/keep-focus.js puts it back on the same control. Behaviour tests with a stand-in page, then the wiring.
const { createFocusKeeper } = await import('../src/keep-focus.js');

function page() {
  const body = { className: 'body' };
  const doc = { body, activeElement: body };
  let items = [];
  const box = { contains: (el) => el === box || items.includes(el), querySelectorAll: () => items.slice() };
  const control = (cls, label, disabled) => {
    const el = { className: cls, disabled: disabled === true, getAttribute: (n) => (n === 'aria-label' && label !== undefined ? label : null), focus() { if (!el.disabled) doc.activeElement = el; } };
    return el;
  };
  // building the panel again drops the old controls, and a focused one falls back to the body, as in a browser
  const build = (next) => () => { if (items.includes(doc.activeElement)) doc.activeElement = body; items = next; };
  const redraw = createFocusKeeper(box, doc);
  const show = (...next) => { redraw(build(next)); return next; };
  return { doc, body, box, control, show };
}
const t = (f) => { try { return f() === true; } catch (e) { console.log('     threw: ' + e.message); return false; } };
const main = readFileSync('src/main.js', 'utf8');

const checks = [
  ['the panel is built exactly once per redraw', t(() => { let n = 0; const p = page(); createFocusKeeper(p.box, p.doc)(() => { n++; }); return n === 1; })],
  ['focus goes to the same control of the new panel (same class and label)', t(() => { const p = page(); const [, a] = p.show(p.control('perm-block', 'Blocked: A'), p.control('perm-block', 'Blocked: B'));
    a.focus(); const [, b2] = p.show(p.control('perm-block', 'Blocked: A'), p.control('perm-block', 'Blocked: B')); return p.doc.activeElement === b2; })],
  ['a control without a label is found by its class', t(() => { const p = page(); const [a] = p.show(p.control('kp-save')); a.focus(); const [a2] = p.show(p.control('kp-save')); return p.doc.activeElement === a2; })],
  ['focus comes back after a redraw in which the control was disabled (the busy state)', t(() => { const p = page(); const [a] = p.show(p.control('kp-save')); a.focus();
    p.show(p.control('kp-save', undefined, true)); const meanwhile = p.doc.activeElement === p.body; const [a3] = p.show(p.control('kp-save')); return meanwhile && p.doc.activeElement === a3; })],
  ['if the control is gone, focus is not moved to another one, now or later', t(() => { const p = page(); const [a] = p.show(p.control('perm-revoke', 'Revoke /one'), p.control('perm-revoke', 'Revoke /two')); a.focus();
    p.show(p.control('perm-revoke', 'Revoke /two')); const moved = p.doc.activeElement !== p.body; p.show(p.control('perm-revoke', 'Revoke /one')); return !moved && p.doc.activeElement === p.body; })],
  ['focus that the user moved outside the panel meanwhile is left there', t(() => { const p = page(); const [a] = p.show(p.control('kp-save')); a.focus(); p.show(p.control('kp-save', undefined, true));
    const elsewhere = {}; p.doc.activeElement = elsewhere; p.show(p.control('kp-save')); return p.doc.activeElement === elsewhere; })],
  ['a panel that never had focus does not take it', t(() => { const p = page(); p.show(p.control('kp-save')); p.show(p.control('kp-save')); return p.doc.activeElement === p.body; })],
  ['two controls without a label are told apart by their class', t(() => { const p = page(); const [, a] = p.show(p.control('kp-save'), p.control('kp-remove')); a.focus();
    const [, a2] = p.show(p.control('kp-save'), p.control('kp-remove')); return p.doc.activeElement === a2; })],
  ['once focus is back the note is dropped: after a click on the page body, a later redraw does not take focus again', t(() => { const p = page(); const [a] = p.show(p.control('kp-save')); a.focus(); p.show(p.control('kp-save'));
    p.doc.activeElement = p.body; p.show(p.control('kp-save')); return p.doc.activeElement === p.body; })],
  ['main.js imports createFocusKeeper from ./keep-focus.js', /import \{ createFocusKeeper \} from "\.\/keep-focus\.js";/.test(main)],
  ['main.js: the API key panel is built through a focus keeper on #keyBox', /var keyFocus = createFocusKeeper\(\$\("keyBox"\), document\);/.test(main) && /keyFocus\(function \(\) \{ renderKeyPanel\(/.test(main)],
  ['main.js: the Permissions panel is built through a focus keeper on #permBox', /var permFocus = createFocusKeeper\(\$\("permBox"\), document\);/.test(main) && /permFocus\(function \(\) \{ renderPermissions\(/.test(main)],
  ['main.js: the Voice panel is built through a focus keeper on #voiceBox (P165)', /var voiceFocus = createFocusKeeper\(\$\("voiceBox"\), document\);/.test(main) && /voiceFocus\(function \(\) \{ renderVoicePanel\(/.test(main)],
  ['main.js: the Voice setup panel is built through a focus keeper on #setupBox (P165)', /var setupFocus = createFocusKeeper\(\$\("setupBox"\), document\);/.test(main) && /setupFocus\(function \(\) \{ renderSetupPanel\(/.test(main)],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
