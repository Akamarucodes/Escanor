import { readFileSync } from 'node:fs';

// Behaviour tests for src/modal.js (P48): while the Settings dialog is open the page behind it is inert, so keyboard focus
// (Tab) and screen readers stay inside the dialog; closing gives the page back and returns focus to the button that opened it.
// Order matters and is tested: the dialog must be visible before focus moves into it, and the page must be un-inert before
// focus goes back to it (focus() on an inert element does nothing).
let m;
try {
  const src = readFileSync('src/modal.js', 'utf8');
  m = await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'));
} catch (e) {
  console.log('FAIL could not load src/modal.js: ' + e.message);
  process.exit(1);
}
const t = (f) => { try { return f(); } catch (e) { return false; } };
function scene() {
  const log = [];
  const dialog = { hidden: true };
  const background = { inert: false };
  const firstFocus = { focus() { log.push('first:' + (dialog.hidden ? 'dialog hidden' : 'dialog shown') + ',' + (background.inert ? 'inert' : 'live')); } };
  const returnFocus = { focus() { log.push('return:' + (background.inert ? 'inert' : 'live') + ',' + (dialog.hidden ? 'dialog hidden' : 'dialog shown')); } };
  return { log, dialog, background, firstFocus, returnFocus, modal: m.createModal({ dialog, background, firstFocus, returnFocus }) };
}

// P164: a press on the dark area around the dialog closes it. The dialog element is the dark area; `card` stands for anything inside it.
// The browser gives a click to the common ancestor of where the button went down and where it came up, so a drag from a text field out onto
// the dark area (or the other way round) arrives as a click on the dark area and used to close Settings, losing what was typed.
function backdrop() {
  const handlers = {};
  const dialog = { hidden: true, addEventListener(type, fn) { (handlers[type] = handlers[type] || []).push(fn); } };
  const card = {};
  let asked = 0;
  const x = m.createModal({ dialog, background: { inert: false }, onBackdrop: () => { asked++; } });
  const fire = (type, target) => (handlers[type] || []).forEach((fn) => fn({ target }));
  const press = (down, up) => { fire('mousedown', down === 'card' ? card : dialog); fire('mouseup', up === 'card' ? card : dialog); fire('click', down === up && down === 'card' ? card : dialog); };
  x.open();
  return { press, fire, dialog, asked: () => asked };
}

const checks = [
  ['a press and release on the dark area asks to close, once', t(() => { const s = backdrop(); s.press('outside', 'outside'); return s.asked() === 1; })],
  ['a press and release inside the card does not', t(() => { const s = backdrop(); s.press('card', 'card'); return s.asked() === 0; })],
  ['a drag from inside the card out onto the dark area does not close', t(() => { const s = backdrop(); s.press('card', 'outside'); return s.asked() === 0; })],
  ['a drag from the dark area into the card does not close', t(() => { const s = backdrop(); s.press('outside', 'card'); return s.asked() === 0; })],
  ['after such a drag the next plain press on the dark area still closes', t(() => { const s = backdrop(); s.press('card', 'outside'); s.press('outside', 'card'); s.press('outside', 'outside'); return s.asked() === 1; })],
  ['a click with no press of its own reuses nothing from the press before it', t(() => { const s = backdrop(); s.press('outside', 'outside'); s.fire('click', s.dialog); return s.asked() === 1; })],
  ['modal.js exports createModal', typeof m.createModal === 'function'],
  ['createModal gives open, close and isOpen', t(() => { const s = scene(); return ['open', 'close', 'isOpen'].every((k) => typeof s.modal[k] === 'function'); })],
  ['creating it changes nothing yet (dialog stays hidden, page stays live)', t(() => { const s = scene(); return s.dialog.hidden === true && s.background.inert === false && s.log.length === 0; })],
  ['open shows the dialog, makes the page inert and focuses the first control once', t(() => { const s = scene(); s.modal.open(); return s.dialog.hidden === false && s.background.inert === true && s.log.length === 1 && s.log[0].startsWith('first:'); })],
  ['open focuses only after the dialog is shown and the page is inert', t(() => { const s = scene(); s.modal.open(); return s.log[0] === 'first:dialog shown,inert'; })],
  ['close hides the dialog, gives the page back and focuses the button that opened it', t(() => { const s = scene(); s.modal.open(); s.log.length = 0; s.modal.close(); return s.dialog.hidden === true && s.background.inert === false && s.log.length === 1 && s.log[0].startsWith('return:'); })],
  ['close returns focus only after the page is live again (focus on an inert element does nothing)', t(() => { const s = scene(); s.modal.open(); s.log.length = 0; s.modal.close(); return s.log[0] === 'return:live,dialog hidden'; })],
  ['isOpen follows open and close', t(() => { const s = scene(); const a = s.modal.isOpen(); s.modal.open(); const b = s.modal.isOpen(); s.modal.close(); return a === false && b === true && s.modal.isOpen() === false; })],
  ['open twice and close twice leave a consistent state', t(() => { const s = scene(); s.modal.open(); s.modal.open(); const open = s.dialog.hidden === false && s.background.inert === true; s.modal.close(); s.modal.close(); return open && s.dialog.hidden === true && s.background.inert === false; })],
  ['returnFocus may be a function; close asks it at close time and focuses what it returns (the page is live by then)', t(() => { const s = scene(); const seen = []; const target = { focus() { seen.push('target:' + (s.background.inert ? 'inert' : 'live')); } };
    const x = m.createModal({ dialog: s.dialog, background: s.background, firstFocus: s.firstFocus, returnFocus: () => { seen.push('asked:' + (s.background.inert ? 'inert' : 'live') + ',' + (s.dialog.hidden ? 'dialog hidden' : 'dialog shown')); return target; } });
    x.open(); const askedOnOpen = seen.length; x.close(); return askedOnOpen === 0 && seen.join('|') === 'asked:live,dialog hidden|target:live'; })],
  ['returnFocus as a function is asked again on every close (the right button can change between openings)', t(() => { const s = scene(); const hits = []; const a = { focus() { hits.push('a'); } }, b = { focus() { hits.push('b'); } }; let pick = a;
    const x = m.createModal({ dialog: s.dialog, background: s.background, returnFocus: () => pick }); x.open(); x.close(); pick = b; x.open(); x.close(); return hits.join('') === 'ab'; })],
  ['a returnFocus function that returns nothing does not break close', t(() => { const d = { hidden: true }, b = { inert: false }; const x = m.createModal({ dialog: d, background: b, returnFocus: () => null }); x.open(); x.close(); return d.hidden === true && b.inert === false; })],
  ['a missing returnFocus or firstFocus does not throw', t(() => { const d = { hidden: true }, b = { inert: false }; const x = m.createModal({ dialog: d, background: b }); x.open(); x.close(); return d.hidden === true && b.inert === false; })],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
