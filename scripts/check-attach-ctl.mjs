import { createAttach } from '../src/attach-ctl.js';

// Behaviour tests for the attach controller (src/attach-ctl.js, P68): the Attach button, the file picker, the tray of chosen files (a chip per
// file with a remove button, a thumbnail for a picture, a note under them), and the hand-over of the files when a message is sent.
// It runs the real code against a small stand-in for the page (with real event bubbling) and scripted files, so what is checked is what ends
// up on the page, not what the source says. The one rule that is new in P68: a message is not sent while a chosen file is still being read
// (before, the file was left out of that message and then rode along with the NEXT one).
const checks = [];
function check(name, fn) {
  const done = (ok) => checks.push([name, ok === true]);
  return Promise.resolve().then(fn).then(done, (e) => { console.log('     threw: ' + (e && e.stack || e)); done(false); });
}
const tick = () => new Promise((r) => setTimeout(r, 0));
const settle = async () => { for (let i = 0; i < 12; i++) await tick(); };
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// A stand-in for page elements. textContent reads like the real one (own text plus the children's); writing replaces the children.
function node(tag) {
  const n = {
    tag, className: '', type: '', alt: null, src: '', hidden: undefined, parent: null, children: [], attrs: {}, listeners: {}, _text: '',
    get textContent() { return n._text + n.children.map((c) => c.textContent).join(''); },
    set textContent(v) { n.children.forEach((c) => { c.parent = null; }); n.children = []; n._text = String(v); },
    appendChild(c) { if (c.parent) c.remove(); c.parent = n; n.children.push(c); return c; },
    remove() { if (n.parent) { n.parent.children.splice(n.parent.children.indexOf(n), 1); n.parent = null; } },
    setAttribute(k, v) { n.attrs[k] = String(v); },
    getAttribute(k) { return k in n.attrs ? n.attrs[k] : null; },
    addEventListener(type, fn) { (n.listeners[type] = n.listeners[type] || []).push(fn); },
    querySelectorAll(sel) {
      const wanted = sel.split(',').map((s) => s.trim().replace(/^\./, ''));
      const out = [];
      (function walk(x) { x.children.forEach((c) => { if (wanted.some((w) => c.className.split(/\s+/).includes(w))) out.push(c); walk(c); }); })(n);
      return out;
    },
  };
  return n;
}
// An event that bubbles from the target up through its parents, like the real thing.
function fire(target, type, init = {}) {
  const ev = Object.assign({ type, target, defaultPrevented: false, stopped: false }, init);
  ev.preventDefault = () => { ev.defaultPrevented = true; };
  ev.stopPropagation = () => { ev.stopped = true; };
  for (let n = target; n; n = n.parent) {
    (n.listeners[type] || []).slice().forEach((fn) => fn.call(n, ev));
    if (ev.stopped) break;
  }
  return ev;
}

// scripted files: a text file whose read is instant, one whose read stays pending until release(), a picture
const textFile = (name, text, size) => ({ name, size: size === undefined ? text.length : size, type: '', text: () => Promise.resolve(text) });
function slowFile(name, text) {
  const d = deferred(); const reads = [];
  return { name, size: text.length, type: '', text: () => { reads.push(1); return d.promise; }, release: () => d.resolve(text), fail: () => d.reject(new Error('disk')), reads };
}
const pictureFile = (name) => ({ name, size: 5000, type: 'image/png', text: () => Promise.resolve('') });
const JPEG = 'data:image/jpeg;base64,QUJDRA==';

function setup(opts = {}) {
  const focus = [], logs = [], loaded = [];
  const ui = { busy: !!opts.busy, opened: 0 };
  const tray = node('div'); tray.hidden = true;
  const fileInput = node('input'); fileInput.files = []; fileInput.value = '';
  fileInput.click = () => { ui.opened++; };
  const button = node('button');
  const doc = { createElement: (tag) => node(tag) };
  const loadImage = opts.loadImage || ((f) => { loaded.push(f.name); return Promise.resolve({ dataUrl: JPEG, width: 4, height: 3 }); });
  // P240: the page (where files are dropped), the message box (where they are pasted), the element that shows the drop hint, and hand-run timers
  const page = node('page'); const input = node('textarea'); page.appendChild(input);
  const classes = new Set(); const zone = { classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c) } };
  const timers = new Map(); let timerId = 0; const shown = []; ui.blocked = false;
  const later = (fn, ms) => { timers.set(++timerId, { fn, ms }); return timerId; };
  const cancel = (id) => { timers.delete(id); };
  const runTimers = () => { const due = [...timers.values()]; timers.clear(); due.forEach((t) => t.fn()); };
  const ctl = createAttach({ doc, tray, fileInput, button, busy: () => ui.busy, focusInput: () => { focus.push('input'); }, loadImage, log: (m, e) => { logs.push([m, String(e)]); },
    page, input, zone, blocked: () => ui.blocked, show: () => { shown.push('chat'); }, rename: (f, name) => ({ name, size: f.size, type: f.type, text: f.text }), later, cancel });
  const pick = (files) => { fileInput.files = files; fileInput.value = files.length ? 'C:\\fakepath\\picked' : ''; fire(fileInput, 'change'); };
  const chips = () => tray.querySelectorAll('att-chip').map((c) => c.textContent);
  const note = () => { const n = tray.querySelectorAll('attach-note')[0]; return n ? n.textContent : null; };
  const names = () => ctl.list().map((a) => a.name);
  const data = (files, types, text, html) => ({ files, types: types || ['Files'], dropEffect: 'unset', getData: (k) => (k === 'text/plain' ? text || '' : k === 'text/html' ? html || '' : '') });
  const over = (dataTransfer) => fire(input, 'dragover', { dataTransfer });
  const drop = (files, types) => fire(input, 'drop', { dataTransfer: data(files, types) });
  const paste = (files, text, html) => fire(input, 'paste', { clipboardData: data(files, text ? ['text/plain', 'Files'] : ['Files'], text, html) });
  return { ctl, ui, tray, fileInput, button, focus, logs, loaded, pick, chips, note, names, doc, page, input, shown, timers, runTimers, data, over, drop, paste, hint: () => classes.has('dropping') };
}

const A = () => textFile('a.txt', 'hello');
const B = () => textFile('b.txt', 'world!');
const C = () => textFile('c.txt', 'c');
const D = () => textFile('d.txt', 'd');

// ---- start ----
await check('the file input is told which files to accept (the text, code and picture types of src/attach.js)', () => { const s = setup(); const a = s.fileInput.getAttribute('accept'); return typeof a === 'string' && a.includes('.txt') && a.includes('.png') && a.includes('text/*'); });
await check('nothing is drawn at start: the tray is left as the page has it (hidden) and nothing is chosen', () => { const s = setup(); return s.tray.hidden === true && s.tray.children.length === 0 && s.ctl.list().length === 0 && s.ctl.loading() === false; });

// ---- the Attach button ----
await check('the Attach button opens the file picker once', () => { const s = setup(); fire(s.button, 'click'); return s.ui.opened === 1; });
await check('the Attach button does nothing while an answer is being made', () => { const s = setup({ busy: true }); fire(s.button, 'click'); return s.ui.opened === 0; });
await check('the Attach button works again when the answer is over', () => { const s = setup({ busy: true }); fire(s.button, 'click'); s.ui.busy = false; fire(s.button, 'click'); return s.ui.opened === 1; });

// ---- choosing files ----
await check('one text file: a chip with its name and size, the tray is shown, the picker is cleared so the same file can be chosen again', async () => {
  const s = setup(); s.pick([A()]); await settle();
  return same(s.chips(), ['a.txt · 5 chars×']) && s.tray.hidden === false && s.fileInput.value === '' && same(s.names(), ['a.txt']) && s.note() === null;
});
await check('two files are kept in the order they were chosen', async () => { const s = setup(); s.pick([B(), A()]); await settle(); return same(s.names(), ['b.txt', 'a.txt']) && same(s.chips(), ['b.txt · 6 chars×', 'a.txt · 5 chars×']); });
await check('files are read one after the other, not all at once (the second read starts after the first has finished)', async () => {
  const s = setup(); const x = slowFile('x.txt', 'xx'), y = slowFile('y.txt', 'yy');
  s.pick([x, y]); await settle();
  const before = [x.reads.length, y.reads.length];
  x.release(); await settle();
  return same(before, [1, 0]) && y.reads.length === 1;
});
await check('a file chosen in a second pick is added after the first ones', async () => { const s = setup(); s.pick([A()]); await settle(); s.pick([B()]); await settle(); return same(s.names(), ['a.txt', 'b.txt']); });
await check('the same file name twice: a note says so and the list does not change', async () => { const s = setup(); s.pick([A()]); await settle(); s.pick([textFile('a.txt', 'other')]); await settle(); return same(s.chips(), ['a.txt · 5 chars×']) && s.note() === 'a.txt is already attached.'; });
await check('a 4th file: a note names the limit, the first three stay', async () => { const s = setup(); s.pick([A(), B(), C()]); await settle(); s.pick([D()]); await settle(); return same(s.names(), ['a.txt', 'b.txt', 'c.txt']) && /up to 3 files/.test(s.note() || ''); });
await check('a file that cannot be read gets a note with the reason; the good files of the same pick are still added', async () => {
  const s = setup(); s.pick([A(), { name: 'x.pdf', size: 10, type: 'application/pdf', text: () => Promise.resolve('%PDF') }, B()]); await settle();
  return same(s.names(), ['a.txt', 'b.txt']) && /x\.pdf is not a file Escanor can read/.test(s.note() || '');
});
await check('several problems in one pick are all in the note, in the order they happened, joined by a space', async () => {
  const s = setup(); s.pick([textFile('e.txt', '', 0), { name: 'x.pdf', size: 10, type: 'application/pdf', text: () => Promise.resolve('') }]); await settle();
  const n = s.note() || ''; return n.indexOf('e.txt is empty.') >= 0 && n.indexOf('x.pdf is not a file') > n.indexOf('e.txt is empty.') && n.includes('. x.pdf');
});
await check('a long file is cut and its chip says so', async () => { const s = setup(); s.pick([textFile('big.txt', 'y'.repeat(15000), 15000)]); await settle(); return /big\.txt · .* chars · cut from /.test(s.chips()[0] || ''); });
await check('a picture is shrunk through loadImage and shows a thumbnail (empty alt text) and its chip says image', async () => {
  const s = setup(); s.pick([pictureFile('p.png')]); await settle();
  const th = s.tray.querySelectorAll('att-thumb')[0];
  return same(s.loaded, ['p.png']) && !!th && th.tag === 'img' && th.src === JPEG && th.alt === '' && same(s.chips(), ['p.png · image×']);
});
await check('a picture that cannot be loaded gets a note and is not added', async () => { const s = setup({ loadImage: () => Promise.reject(new Error('bad')) }); s.pick([pictureFile('p.png')]); await settle(); return s.ctl.list().length === 0 && /Could not read p\.png/.test(s.note() || ''); });
await check('choosing nothing (the picker closed) changes nothing: files, tray and an old note stay as they were', async () => {
  const s = setup(); s.pick([A()]); await settle(); s.pick([A()]); await settle();
  const before = [s.chips(), s.note(), s.ctl.loading()]; s.fileInput.files = []; fire(s.fileInput, 'change'); await settle();
  return same([s.chips(), s.note(), s.ctl.loading()], before) && s.note() !== null;
});
await check('a new pick clears the note of the one before', async () => { const s = setup(); s.pick([A()]); await settle(); s.pick([A()]); await settle(); s.pick([B()]); await settle(); return s.note() === null && same(s.names(), ['a.txt', 'b.txt']); });

// ---- the remove button ----
await check('each chip has a button "×" that is a plain button with the label "Remove <name>"', async () => {
  const s = setup(); s.pick([A(), B()]); await settle();
  const xs = s.tray.querySelectorAll('att-x');
  return xs.length === 2 && xs.every((x) => x.type === 'button' && x.textContent === '×') && xs[0].getAttribute('aria-label') === 'Remove a.txt' && xs[1].getAttribute('aria-label') === 'Remove b.txt';
});
await check('the button removes only its own file, clears the note, and puts the cursor back in the message box', async () => {
  const s = setup(); s.pick([A(), B(), C()]); await settle(); s.pick([D()]); await settle();
  const note = s.note(); fire(s.tray.querySelectorAll('att-x')[1], 'click');
  return note !== null && same(s.names(), ['a.txt', 'c.txt']) && s.note() === null && same(s.focus, ['input']);
});
await check('removing the last file hides the tray', async () => { const s = setup(); s.pick([A()]); await settle(); fire(s.tray.querySelectorAll('att-x')[0], 'click'); return s.tray.hidden === true && s.chips().length === 0 && s.ctl.list().length === 0; });
await check('after a removal the same name can be chosen again', async () => { const s = setup(); s.pick([A()]); await settle(); fire(s.tray.querySelectorAll('att-x')[0], 'click'); s.pick([A()]); await settle(); return same(s.names(), ['a.txt']) && s.note() === null; });
await check('removing a file whose name is shared by nothing else keeps the other chips in the same order', async () => { const s = setup(); s.pick([A(), B(), C()]); await settle(); fire(s.tray.querySelectorAll('att-x')[0], 'click'); return same(s.chips(), ['b.txt · 6 chars×', 'c.txt · 1 chars×']); });

// ---- list and take (what send uses) ----
await check('list() gives the chosen files and is a copy: changing it changes nothing in the controller', async () => { const s = setup(); s.pick([A()]); await settle(); const l = s.ctl.list(); l.length = 0; return s.ctl.list().length === 1 && same(s.chips(), ['a.txt · 5 chars×']); });
await check('take() hands over the files and empties the tray (hidden, no chips, no note); a second take() gives nothing', async () => {
  const s = setup(); s.pick([A(), B()]); await settle(); s.pick([A()]); await settle();
  const got = s.ctl.take(); const again = s.ctl.take();
  return same(got.map((a) => a.name), ['a.txt', 'b.txt']) && got[0].text === 'hello' && again.length === 0 && s.tray.hidden === true && s.tray.children.length === 0 && s.ctl.list().length === 0;
});
await check('take() does not move the cursor (send keeps it where it is)', async () => { const s = setup(); s.pick([A()]); await settle(); s.ctl.take(); return s.focus.length === 0; });
await check('after take() new files start a fresh list', async () => { const s = setup(); s.pick([A()]); await settle(); s.ctl.take(); s.pick([B()]); await settle(); return same(s.names(), ['b.txt']); });

// ---- the new rule: no sending while a file is still being read ----
await check('while a file is being read: loading() is true and the tray shows a "Reading" note instead of staying silent', async () => {
  const s = setup(); const x = slowFile('x.txt', 'xx'); s.pick([x]); await settle();
  return s.ctl.loading() === true && s.tray.hidden === false && /reading/i.test(s.note() || '') && s.chips().length === 0;
});
await check('ready() is false while a file is being read, and says so in the tray (the page must not send)', async () => {
  const s = setup(); const x = slowFile('x.txt', 'xx'); s.pick([x]); await settle(); s.ctl.take();
  const r = s.ctl.ready(); return r === false && /still reading/i.test(s.note() || '') && /send again/i.test(s.note() || '') && s.tray.hidden === false;
});
await check('ready() is true when nothing is being read and then leaves the tray alone', async () => { const s = setup(); s.pick([A()]); await settle(); const html = s.tray.textContent; const r = s.ctl.ready(); return r === true && s.tray.textContent === html && s.note() === null; });
await check('when the read ends the file appears as a chip, the "Reading" note is gone and ready() is true again', async () => {
  const s = setup(); const x = slowFile('x.txt', 'xx'); s.pick([x]); await settle(); x.release(); await settle();
  return s.ctl.loading() === false && s.ctl.ready() === true && same(s.chips(), ['x.txt · 2 chars×']) && s.note() === null;
});
await check('the file read while send was refused is in the next send, once, and not lost', async () => {
  const s = setup(); const x = slowFile('x.txt', 'xx'); s.pick([x]); await settle();
  const first = s.ctl.ready(); x.release(); await settle(); const second = s.ctl.ready();
  return first === false && second === true && same(s.ctl.take().map((a) => a.name), ['x.txt']) && s.ctl.list().length === 0;
});
await check('removing a chip while another file is still being read keeps the "Reading" note', async () => {
  const s = setup(); s.pick([A()]); await settle(); const x = slowFile('x.txt', 'xx'); s.pick([x]); await settle();
  fire(s.tray.querySelectorAll('att-x')[0], 'click');
  return s.ctl.loading() === true && /reading/i.test(s.note() || '') && s.tray.hidden === false;
});
await check('two picks at once: still reading until BOTH have finished, and then both files and every note show', async () => {
  const s = setup(); const x = slowFile('x.txt', 'xx'), y = slowFile('y.txt', 'yy');
  s.pick([x]); await settle(); s.pick([y, textFile('x.txt', 'dup')]); await settle();
  y.release(); await settle(); const midNote = s.note(); const mid = [s.ctl.loading(), s.ctl.ready()];
  x.release(); await settle();
  return same(mid, [true, false]) && /reading/i.test(midNote || '') && s.ctl.loading() === false && same(s.names().sort(), ['x.txt', 'y.txt']) && /already attached/.test(s.note() || '') && !/reading/i.test(s.note() || '');
});
await check('a note made by a pick that is still running is not lost when a second pick starts', async () => {
  const s = setup(); const x = slowFile('x.txt', 'xx');
  s.pick([{ name: 'x.pdf', size: 10, type: 'application/pdf', text: () => Promise.resolve('') }, x]); await settle();
  s.pick([A()]); await settle(); const mid = s.note(); x.release(); await settle();
  return /reading/i.test(mid || '') && !/x\.pdf/.test(mid || '') && same(s.names().sort(), ['a.txt', 'x.txt']) && /x\.pdf is not a file/.test(s.note() || '');
});
await check('the notes of an earlier pick are not mixed into the notes of the next one when nothing was running in between', async () => {
  const s = setup(); s.pick([A()]); await settle(); s.pick([A()]); await settle(); const first = s.note();
  s.pick([A()]); await settle(); s.pick([B()]); await settle();
  return first === 'a.txt is already attached.' && s.note() === null;
});
await check('a file that fails in an unexpected way: the reading lock is released, a note says it, the problem is logged, and the next pick works', async () => {
  const s = setup(); const evil = { get name() { throw new Error('boom'); }, size: 1, type: 'text/plain', text: () => Promise.resolve('x') };
  s.pick([evil]); await settle();
  const after = [s.ctl.loading(), s.ctl.ready()];
  s.pick([A()]); await settle();
  return same(after, [false, true]) && s.logs.length === 1 && /attach/i.test(s.logs[0][0]) && same(s.names(), ['a.txt']) && s.note() === null;
});
await check('an unexpected failure shows a note for the person, not a stuck "Reading" message', async () => {
  const s = setup(); const evil = { get name() { throw new Error('boom'); }, size: 1, type: 'text/plain', text: () => Promise.resolve('x') };
  s.pick([evil]); await settle(); return /could not read/i.test(s.note() || '') && !/reading/i.test(s.note() || '');
});
await check('the files already chosen survive an unexpected failure of a later file in the same pick', async () => {
  const s = setup(); const evil = { get name() { throw new Error('boom'); }, size: 1, type: 'text/plain', text: () => Promise.resolve('x') };
  s.pick([A(), evil, B()]); await settle(); return s.names().includes('a.txt') && s.ctl.loading() === false;
});

await check('a file that is not UTF-8 is still attached, and the note and its chip say that characters could not be read', async () => {
  const s = setup(); const latin1 = new Blob([new Uint8Array([0x63, 0x61, 0x66, 0xE9])]);
  s.pick([{ name: 'a.csv', size: 4, type: 'text/csv', text: () => latin1.text() }]); await settle();
  return same(s.names(), ['a.csv']) && same(s.chips(), ['a.csv · 4 chars · unreadable characters×']) && /a\.csv/.test(s.note() || '') && /UTF-8/.test(s.note() || '');
});

// ---- the page's own elements ----
await check('the tray is drawn with createElement and textContent only (a file name with markup shows as plain text)', async () => {
  const s = setup(); s.pick([textFile('<b>x</b>.txt', 'hi')]); await settle();
  const chip = s.tray.querySelectorAll('att-chip')[0]; const label = chip.children[0];
  return label.tag === 'span' && label.textContent === '<b>x</b>.txt · 2 chars' && !/innerHTML/.test(JSON.stringify(Object.keys(s.tray)));
});
await check('the note is its own block under the chips (class attach-note, a div)', async () => { const s = setup(); s.pick([A()]); await settle(); s.pick([A()]); await settle(); const n = s.tray.querySelectorAll('attach-note')[0]; return !!n && n.tag === 'div' && s.tray.children[s.tray.children.length - 1] === n; });

// ---- drop files on the window (P240) ----
await check('files dragged over the window: the page takes them (no opening the file), the cursor says copy, and the drop hint shows', () => {
  const s = setup(); const d = s.data([]); const ev = s.over(d); return ev.defaultPrevented === true && d.dropEffect === 'copy' && s.hint() === true;
});
await check('dragged text (no files) is left to the page: nothing prevented, no hint', () => {
  const s = setup(); const d = s.data([], ['text/plain']); const ev = s.over(d); return ev.defaultPrevented === false && d.dropEffect === 'unset' && s.hint() === false;
});
await check('the hint goes when the drag stops arriving, and a later dragover restarts the wait (one timer, longer than the 550 ms a browser may leave between two)', () => {
  const s = setup(); s.over(s.data([])); s.over(s.data([])); const t = [...s.timers.values()];
  if (!(t.length === 1 && t[0].ms > 550 && s.hint())) return false;
  s.runTimers(); return s.hint() === false;
});
await check('dropped files are attached like picked ones, the hint goes and the cursor goes to the message box', async () => {
  const s = setup(); s.over(s.data([])); const ev = s.drop([A(), pictureFile('p.png')]); await settle();
  return ev.defaultPrevented === true && same(s.chips(), ['a.txt · 5 chars×', 'p.png · image×']) && s.hint() === false && same(s.focus, ['input']);
});
await check('dropping on the Skills map opens the chat, so the files are seen', async () => { const s = setup(); s.drop([A()]); await settle(); return same(s.shown, ['chat']); });
await check('the same limits hold for dropped files', async () => { const s = setup(); s.drop([A(), B(), C(), D()]); await settle(); return same(s.names(), ['a.txt', 'b.txt', 'c.txt']) && /up to 3 files/.test(s.note() || ''); });
await check('a drop while an answer is being made adds nothing and says why; the note goes by itself', async () => {
  const s = setup({ busy: true }); const ev = s.drop([A()]); await settle();
  const said = ev.defaultPrevented && s.ctl.list().length === 0 && /after this answer/i.test(s.note() || '');
  s.runTimers(); return said === true && s.tray.hidden === true && s.note() === null;
});
await check('while a dialog is open over the app: no hint, the cursor refuses, and nothing is added (nor is the file opened)', async () => {
  const s = setup(); s.ui.blocked = true; const d = s.data([]); const o = s.over(d); const ev = s.drop([A()]); await settle();
  return o.defaultPrevented && d.dropEffect === 'none' && s.hint() === false && ev.defaultPrevented && s.ctl.list().length === 0;
});
await check('a picture dragged from inside the app is not attached again; after that drag ends, a file from outside is', async () => {
  const s = setup(); fire(s.input, 'dragstart'); s.over(s.data([])); const hinted = s.hint(); s.drop([pictureFile('own.png')]); await settle();
  const own = s.ctl.list().length; fire(s.input, 'dragend'); s.drop([A()]); await settle();
  return hinted === false && own === 0 && same(s.names(), ['a.txt']);
});
await check('if the end of an inside drag never arrives, moving the mouse is enough to accept outside files again', async () => {
  const s = setup(); fire(s.input, 'dragstart'); fire(s.input, 'mousemove'); s.drop([A()]); await settle(); return same(s.names(), ['a.txt']);
});

// ---- paste into the message box (P240) ----
await check('a pasted screenshot is attached, and a second one too (each gets its own name)', async () => {
  const s = setup(); const ev = s.paste([pictureFile('image.png')]); await settle(); s.paste([pictureFile('image.png')]); await settle();
  return ev.defaultPrevented === true && same(s.chips(), ['pasted-1.png · image×', 'pasted-2.png · image×']);
});
await check('a paste that carries text as well as a picture (spreadsheet cells) stays a normal text paste', async () => {
  const s = setup(); const ev = s.paste([pictureFile('image.png')], 'a\tb\n1\t2'); await settle(); return ev.defaultPrevented === false && s.ctl.list().length === 0;
});
await check('copied files whose text is only their names are attached under their own names', async () => {
  const s = setup(); const ev = s.paste([A(), B()], 'a.txt\rb.txt'); await settle(); return ev.defaultPrevented === true && same(s.names(), ['a.txt', 'b.txt']);
});
await check('pasted text alone is left alone', () => { const s = setup(); const ev = s.paste([], 'hello'); return ev.defaultPrevented === false && s.ctl.list().length === 0; });
await check('a picture pasted while an answer is being made is not added, and the tray says why', async () => {
  const s = setup({ busy: true }); s.paste([pictureFile('image.png')]); await settle(); return s.ctl.list().length === 0 && /after this answer/i.test(s.note() || '');
});

// ---- a browser's Copy Image: the picture and its web address (P253) ----
await check('p253: a picture pasted with its web address as the only text is attached, and the address is not typed', async () => {
  const s = setup(); const ev = s.paste([pictureFile('image.png')], 'https://example.com/a/cat.png?w=200', '<meta charset="utf-8"><img src="https://example.com/a/cat.png">'); await settle();
  return ev.defaultPrevented === true && same(s.chips(), ['pasted-1.png · image×']);
});
await check('p253: the address may be http, in capitals, or end with a line break', async () => {
  const out = [];
  for (const text of ['http://example.com/x', 'HTTPS://EXAMPLE.COM/X', 'https://example.com/x\r\n']) {
    const s = setup(); const ev = s.paste([pictureFile('image.png')], text); await settle(); out.push(ev.defaultPrevented === true && s.ctl.list().length === 1);
  }
  return same(out, [true, true, true]);
});
await check('p253: with other words, a second address or another kind of address it stays a text paste', async () => {
  const out = [];
  for (const text of ['see https://example.com/x', 'https://example.com/x and more', 'https://a.example/1\nhttps://a.example/2', 'file:///Users/s/cat.png', 'https://', 'example.com/x']) {
    const s = setup(); const ev = s.paste([pictureFile('image.png')], text); await settle(); out.push(ev.defaultPrevented === false && s.ctl.list().length === 0);
  }
  return same(out, [true, true, true, true, true, true]);
});
await check('p253: an address with a file that is not a picture stays a text paste', async () => {
  const s = setup(); const ev = s.paste([A()], 'https://example.com/x'); await settle(); return ev.defaultPrevented === false && s.ctl.list().length === 0;
});
await check('p253: a spreadsheet cell that holds only an address (a table, with a picture of itself) stays a text paste', async () => {
  const s = setup(); const ev = s.paste([pictureFile('image.png')], 'https://example.com/x', '<html><body><table border=0><tr><td>https://example.com/x</td></tr></table></body></html>'); await settle();
  return ev.defaultPrevented === false && s.ctl.list().length === 0;
});
await check('p253: such a paste while an answer is being made is not added, and the tray says why', async () => {
  const s = setup({ busy: true }); const ev = s.paste([pictureFile('image.png')], 'https://example.com/x.png'); await settle();
  return ev.defaultPrevented === true && s.ctl.list().length === 0 && /after this answer/i.test(s.note() || '');
});

// ---- each chat keeps its own files (P244) ----
await check('files chosen in one chat are not in another, and are there again on return', async () => {
  const s = setup(); s.ctl.switchTo(1); s.pick([A()]); await settle(); s.ctl.switchTo(2);
  const away = [s.chips(), s.ctl.list().length, s.tray.hidden]; s.pick([B()]); await settle(); const two = s.names(); s.ctl.switchTo(1);
  return same(away, [[], 0, true]) && same(two, ['b.txt']) && same(s.chips(), ['a.txt · 5 chars×']) && s.tray.hidden === false;
});
await check('the chat that is first shown keeps what was chosen before', async () => { const s = setup(); s.pick([A()]); await settle(); s.ctl.switchTo(1); return same(s.names(), ['a.txt']); });
await check('a file still being read when the chat changes lands in the chat where it was chosen, and the other chat can send', async () => {
  const s = setup(); const x = slowFile('x.txt', 'xx'); s.ctl.switchTo(1); s.pick([x]); await settle(); s.ctl.switchTo(2);
  const away = [s.ctl.loading(), s.ctl.ready(), s.note()]; x.release(); await settle(); const two = s.names(); s.ctl.switchTo(1);
  return same(away, [false, true, null]) && same(two, []) && same(s.names(), ['x.txt']) && s.ctl.ready() === true;
});
await check('returning to a chat whose file is still being read says so', async () => {
  const s = setup(); const x = slowFile('x.txt', 'xx'); s.ctl.switchTo(1); s.pick([x]); await settle(); s.ctl.switchTo(2); s.ctl.switchTo(1);
  return s.ctl.loading() === true && /reading/i.test(s.note() || '');
});
await check('a problem found while away is told on return, once', async () => {
  const s = setup(); const x = slowFile('x.txt', 'xx'); s.ctl.switchTo(1); s.pick([x, textFile('e.txt', '', 0)]); await settle(); s.ctl.switchTo(2);
  x.release(); await settle(); const away = s.note(); s.ctl.switchTo(1); const back = s.note(); s.ctl.switchTo(2); s.ctl.switchTo(1);
  return away === null && /e\.txt is empty/.test(back || '') && s.note() === null;
});
await check('take() hands over only the files of the chat on screen', async () => {
  const s = setup(); s.ctl.switchTo(1); s.pick([A()]); await settle(); s.ctl.switchTo(2); s.pick([B()]); await settle();
  const got = s.ctl.take().map((a) => a.name); s.ctl.switchTo(1); return same(got, ['b.txt']) && same(s.names(), ['a.txt']);
});

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
