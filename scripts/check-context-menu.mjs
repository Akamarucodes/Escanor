// P185: right-clicking empty space in the desktop app offered "Reload", which throws away the page while an answer or a Live
// conversation goes on unseen in the app. src-tauri/src/context_menu.js (put into the desktop window only, by navguard) stops that
// menu, and leaves the menu with Copy and Paste in text boxes and on selected text.
import { readFileSync } from 'node:fs';

const source = readFileSync('src-tauri/src/context_menu.js', 'utf8');
const guard = readFileSync('src-tauri/src/navguard.rs', 'utf8');

const listeners = [];
let selection = null;
const document = { addEventListener: (type, fn, capture) => listeners.push({ type, fn, capture }) };
const window = { getSelection: () => selection };
new Function('document', 'window', source)(document, window);

/* true when the web view's own menu would open for a right-click at x, y on the element */
function menuOpens(target, x = 10, y = 10) {
  let prevented = false;
  const ev = { target, clientX: x, clientY: y, preventDefault: () => { prevented = true; } };
  listeners.filter((l) => l.type === 'contextmenu').forEach((l) => l.fn(ev));
  return !prevented;
}
const el = (tagName, extra = {}) => ({ tagName, isContentEditable: false, ...extra });
const select = (rect) => ({ isCollapsed: false, rangeCount: 1, getRangeAt: () => ({ getClientRects: () => [rect] }) });
const noText = { isCollapsed: true, rangeCount: 1, getRangeAt: () => ({ getClientRects: () => [] }) };

const checks = [];
const check = (name, ok) => checks.push([name, ok]);
selection = noText;
check('no menu on empty space, a button or a picture', !menuOpens(el('DIV')) && !menuOpens(el('BUTTON')) && !menuOpens(el('IMG')) && !menuOpens(el('BODY')));
check('the menu stays in the message box, the key field and editable text', menuOpens(el('TEXTAREA')) && menuOpens(el('INPUT', { type: 'text' })) && menuOpens(el('INPUT', { type: 'password' })) && menuOpens(el('DIV', { isContentEditable: true })));
check('no menu on a switch or a button-like input', !menuOpens(el('INPUT', { type: 'checkbox' })) && !menuOpens(el('INPUT', { type: 'file' })));
selection = select({ left: 0, right: 100, top: 0, bottom: 20 });
check('the menu stays on selected text', menuOpens(el('P'), 50, 10));
check('text selected somewhere else does not bring the menu back', !menuOpens(el('DIV'), 50, 200) && !menuOpens(el('DIV'), 200, 10));
selection = null;
check('no selection at all: no menu, and nothing throws', !menuOpens(el('DIV')));
check('the handler runs before the page can swallow the event', listeners.some((l) => l.type === 'contextmenu' && l.capture === true));
check('navguard.rs puts the script into the desktop window', /\.js_init_script\(include_str!\("context_menu\.js"\)\)/.test(guard));

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
