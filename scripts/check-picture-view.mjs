// P206: click a picture in the chat to see it large; click or Escape closes. Runs src/picture-view.js against a small stand-in page.
import { readFileSync } from 'node:fs';
import { createPictureView } from '../src/picture-view.js';
const read = (p) => { try { return readFileSync(p, 'utf8'); } catch (e) { return ''; } };

let focused = null, redraw = () => {};
function el(tag) {
  const e = {
    tagName: tag.toUpperCase(), className: '', children: [], parentNode: null, attrs: {}, listeners: {}, hidden: false, inert: false, isConnected: true, src: '', alt: '',
    appendChild(c) { c.parentNode = e; e.children.push(c); return c; },
    setAttribute(k, v) { e.attrs[k] = String(v); }, getAttribute(k) { return k in e.attrs ? e.attrs[k] : null; },
    addEventListener(t, f) { (e.listeners[t] = e.listeners[t] || []).push(f); },
    fire(t, more) { const ev = Object.assign({ target: e, stopped: false, prevented: false, preventDefault() { ev.prevented = true; }, stopPropagation() { ev.stopped = true; } }, more); for (let n = e; n && !ev.stopped; n = n.parentNode) (n.listeners[t] || []).forEach((f) => f(ev)); return ev; },
    querySelectorAll(sel) { const cls = sel.replace('img.', ''); return walk(e).filter((n) => n.tagName === 'IMG' && n.className === cls); },
    focus() { focused = e; }
  };
  return e;
}
function walk(n) { return n.children.flatMap((c) => [c].concat(walk(c))); }
function picture(name, src) { const i = el('img'); i.className = 'msg-img'; i.alt = name; i.src = src; return i; }

const body = el('body'), app = body.appendChild(el('div')), box = app.appendChild(el('div')), input = app.appendChild(el('textarea'));
const doc = { body, createElement: el };
const first = box.appendChild(picture('cat.png', 'data:image/jpeg;base64,CAT'));
class Observer { constructor(f) { redraw = f; } observe() {} }
const made = createPictureView({ doc, box, background: app, fallback: input, Observer });
const view = () => body.children.find((c) => c.className === 'picture-view');
const shown = () => !!view() && view().hidden === false;
const results = [];
const check = (name, ok) => results.push([name, !!ok]);

check('a picture already in the chat can be focused and is named as a button', first.getAttribute('tabindex') === '0' && first.getAttribute('role') === 'button' && first.getAttribute('aria-label') === 'View picture cat.png');
const later = box.appendChild(picture('dog.png', 'data:image/jpeg;base64,DOG'));
redraw();
check('a picture drawn later is made the same', later.getAttribute('tabindex') === '0' && later.getAttribute('aria-label') === 'View picture dog.png');
check('nothing is shown before a picture is pressed', !shown());

first.fire('click');
const big = view() && walk(view()).find((n) => n.tagName === 'IMG'), close = view() && walk(view()).find((n) => n.tagName === 'BUTTON');
check('a click shows that picture large', shown() && big && big.src === first.src && big.alt === 'cat.png');
check('it is a dialog outside the app, and the app behind it is inert', view() && view().getAttribute('role') === 'dialog' && view().getAttribute('aria-modal') === 'true' && view().parentNode === body && app.inert === true);
check('focus moves to its Close button', close && focused === close && close.getAttribute('aria-label') === 'Close picture');
if (view()) big.fire('click');
check('a click on the large picture closes it, gives the app back and returns focus', !shown() && app.inert === false && focused === first);

const enter = later.fire('keydown', { key: 'Enter' });
check('Enter on a picture opens it', shown() && enter.prevented && view() && walk(view()).find((n) => n.tagName === 'IMG').src === later.src);
const esc = view() ? close.fire('keydown', { key: 'Escape' }) : { stopped: false };
check('Escape closes it, focus goes back, and the key goes no further', !shown() && focused === later && esc.stopped);

first.fire('keydown', { key: ' ' });
check('Space opens it too, as for any button', shown());
if (view()) view().fire('click');
first.fire('keydown', { key: 'Enter', repeat: true });
check('a held key does not open it again', !shown());
first.fire('keydown', { key: 'a' });
input.fire('click');
box.fire('click');
check('other keys and other things in the chat open nothing', !shown());

first.fire('click');
box.children.splice(0, 1); first.isConnected = false;
const redrawn = box.appendChild(picture('cat.png', first.src)); redraw();
if (view()) view().fire('click');
check('after the chat was redrawn, focus goes to the same picture', focused === redrawn);
redrawn.fire('click');
box.children.length = 0; redrawn.isConnected = false;
if (view()) view().fire('click');
check('when the picture is gone, focus goes to the message box', focused === input);
check('one view is used however often it opens', body.children.filter((c) => c.className === 'picture-view').length === 1);

const source = read('src/picture-view.js'), main = read('src/main.js'), css = read('src/styles.css');
check('the module sends nothing and opens no window', source && !/\b(fetch|XMLHttpRequest|invoke|sendBeacon|innerHTML|window)\b|\.open\(\s*["'h]/.test(source.replace(/\/\*[\s\S]*?\*\//g, '')));
check('main.js wires it once, to the message list, with the app behind and the message box to fall back on', (main.match(/createPictureView\(/g) || []).length === 1 && /createPictureView\(\{ doc: document, box: \$\("msgs"\), background: \$\("app"\), fallback: \$\("input"\), Observer: window\.MutationObserver \}\);/.test(main));
check('styles: the view covers the window, stays hidden when closed, and pictures show they can be pressed', /\.picture-view \{[^}]*position: fixed;[^}]*inset: 0;/.test(css) && /\.picture-view\[hidden\] \{ display: none; \}/.test(css) && /\.msg-img \{[^}]*cursor: zoom-in;/.test(css));
check('package.json lists this check', JSON.parse(read('package.json')).scripts['check:picture-view'] === 'node scripts/check-picture-view.mjs');

let failed = 0;
for (const [name, ok] of results) { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`); if (!ok) failed++; }
console.log(failed ? `${failed} check(s) failed` : `all ${results.length} checks passed`);
process.exit(failed ? 1 : 0);
