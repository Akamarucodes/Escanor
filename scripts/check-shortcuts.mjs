// Keyboard shortcuts (P225): Command+N (Ctrl+N away from a Mac) starts a new chat, Command+K goes to the chat search.
import { readFileSync } from 'node:fs';
import { bindShortcuts } from '../src/shortcuts.js';
import { createModal } from '../src/modal.js';

let failed = 0, ran = 0;
function check(name, fn) {
  ran++;
  let ok = false;
  try { ok = fn() === true; } catch (e) { console.log('  threw: ' + e.message); }
  if (!ok) { failed++; console.log('FAIL ' + name); }
}
function setup(mac = true, blocked = false) {
  const did = []; let handler = () => {};
  bindShortcuts({ doc: { addEventListener: (type, fn) => { if (type === 'keydown') handler = fn; } }, mac, blocked: () => blocked, newChat: () => did.push('new'), search: () => did.push('search') });
  const press = (init) => { const ev = Object.assign({ key: '', metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, repeat: false, isComposing: false, defaultPrevented: false }, init); ev.preventDefault = () => { ev.defaultPrevented = true; }; handler(ev); return ev; };
  return { did, press };
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

check('Command+N starts a new chat and Command+K goes to the search, and the key does nothing else', () => {
  const t = setup(); const a = t.press({ key: 'n', metaKey: true }), b = t.press({ key: 'K', metaKey: true });
  return same(t.did, ['new', 'search']) && a.defaultPrevented && b.defaultPrevented;
});
check('on a Mac, Ctrl+N and Ctrl+K are left to the text box', () => { const t = setup(); const a = t.press({ key: 'n', ctrlKey: true }); t.press({ key: 'k', ctrlKey: true }); return t.did.length === 0 && !a.defaultPrevented; });
check('away from a Mac, Ctrl is the key', () => { const t = setup(false); t.press({ key: 'n', ctrlKey: true }); t.press({ key: 'k', metaKey: true }); return same(t.did, ['new']); });
check('nothing without the key, with Shift or Alt, on auto repeat, while an input method composes, or when the key was already used', () => {
  const t = setup();
  [{}, { metaKey: true, shiftKey: true }, { metaKey: true, altKey: true }, { metaKey: true, repeat: true }, { metaKey: true, isComposing: true }, { metaKey: true, defaultPrevented: true }].forEach((m) => t.press(Object.assign({ key: 'n' }, m)));
  return t.did.length === 0;
});
check('nothing happens while Settings is open', () => { const t = setup(true, true); t.press({ key: 'n', metaKey: true }); return t.did.length === 0; });
check('P229: with a layout that types another alphabet (Russian, Hindi, Greek, Hebrew, Arabic, Thai) the N and K keys work by their place', () => {
  const t = setup(false);
  [['т', 'KeyN'], ['л', 'KeyK'], ['ल', 'KeyN'], ['क', 'KeyK'], ['ν', 'KeyN'], ['מ', 'KeyN'], ['ى', 'KeyN'], ['ื', 'KeyN']].forEach(([key, code]) => t.press({ key, code, ctrlKey: true }));
  return same(t.did, ['new', 'search', 'new', 'search', 'new', 'new', 'new', 'new']);
});
check('P229: a Latin layout is read by its letter, not by the place of the key (Dvorak, BEPO), and other keys do nothing', () => {
  const t = setup(false);
  [['b', 'KeyN'], ['t', 'KeyK'], ['’', 'KeyN'], ['Dead', 'KeyN'], ['ß', 'KeyK'], ['я', 'KeyZ'], ['Enter', 'Enter']].forEach(([key, code]) => t.press({ key, code, ctrlKey: true }));
  const before = t.did.length; t.press({ key: 'n', code: 'KeyL', ctrlKey: true });
  return before === 0 && same(t.did, ['new']);
});
const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
check('main.js binds the shortcuts to the new chat, the search box and the Settings dialog', () =>
  /bindShortcuts\(\{[\s\S]{0,400}blocked: function \(\) \{ return settingsModal\.isOpen\(\)[^}]*\}[\s\S]{0,300}newChat[\s\S]{0,300}histSearch/.test(main));
check('P229: the shortcuts do nothing while any dialog is open over the app: Settings, or a picture seen large', () => {
  const found = main.match(/bindShortcuts\(\{[\s\S]{0,200}blocked: (function \(\) \{[^}]*\}),/);
  const app = { inert: false }, settings = { isOpen: () => false };
  const blocked = new Function('$', 'settingsModal', 'return ' + found[1])(() => app, settings);
  const parts = { dialog: { hidden: true, addEventListener() {} }, background: app, firstFocus: null, returnFocus: null };
  const modal = createModal(parts), shut = blocked(); /* the picture view opens and closes through createModal, with the app as its background */
  modal.open(); const open = blocked(); modal.close();
  return shut === false && open === true && blocked() === false && /createPictureView\(\{[^}]*background: \$\("app"\)/.test(main);
});

console.log(failed ? `${failed} of ${ran} checks FAILED` : `all ${ran} checks passed`);
process.exit(failed ? 1 : 0);
