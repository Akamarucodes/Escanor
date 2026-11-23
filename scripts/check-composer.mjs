import { readFileSync } from 'node:fs';

// Behaviour tests for src/composer.js (P47): which key press in the message box sends the message.
// Enter sends, Shift+Enter makes a new line, and the Enter that only confirms an IME composition (Hindi, Japanese, Chinese,
// Korean keyboards) must NOT send: it fires with isComposing true, and in Safari/WebKit (which Tauri uses on macOS) it can
// arrive just after compositionend with isComposing false and keyCode 229.
let m;
try {
  const src = readFileSync('src/composer.js', 'utf8');
  m = await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'));
} catch (e) {
  console.log('FAIL could not load src/composer.js: ' + e.message);
  process.exit(1);
}
const send = (ev) => { try { return m.isSendKey(ev); } catch (e) { return 'threw: ' + e.message; } };

const checks = [
  ['composer.js exports isSendKey', typeof m.isSendKey === 'function'],
  ['a plain Enter sends', send({ key: 'Enter', shiftKey: false, isComposing: false, keyCode: 13 }) === true],
  ['an Enter with only the key name (no other fields) sends', send({ key: 'Enter' }) === true],
  ['Shift+Enter does not send (new line)', send({ key: 'Enter', shiftKey: true, isComposing: false, keyCode: 13 }) === false],
  ['Enter while an IME composition is running (isComposing true) does not send', send({ key: 'Enter', shiftKey: false, isComposing: true, keyCode: 229 }) === false],
  ['Enter with isComposing true and keyCode 13 does not send', send({ key: 'Enter', isComposing: true, keyCode: 13 }) === false],
  ['the Safari style Enter after compositionend (isComposing false, keyCode 229) does not send', send({ key: 'Enter', shiftKey: false, isComposing: false, keyCode: 229 }) === false],
  ['other keys do not send (letters, Space, Tab, Escape, Process)', ['a', ' ', 'Tab', 'Escape', 'Process', 'NumpadEnter'].every((k) => send({ key: k }) === false)],
  ['no event, null and an empty object do not send and do not throw', send(undefined) === false && send(null) === false && send({}) === false],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
