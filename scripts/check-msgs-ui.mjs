// Behaviour tests for drawing the chat's messages (src/msgs-ui.js, P116): what a user message and a reply look like on the page, which parts a
// reply has and in which order, and that nothing a message says is ever put on the page as markup. The module is run against a small stand-in
// for the page, with the card builders and the markdown writer replaced by recorders, so what is checked is the element tree it makes.
let m;
try {
  m = await import('../src/msgs-ui.js');
} catch (e) {
  console.log('FAIL could not load src/msgs-ui.js: ' + e.message);
  process.exit(1);
}
const attach = await import('../src/attach.js');

const checks = [];
function check(name, fn) {
  let ok = false;
  try { ok = fn() === true; } catch (e) { console.log('     threw: ' + (e && e.stack || e)); }
  checks.push([name, ok]);
}

function node(tag) {
  const n = {
    tag, className: '', alt: undefined, src: undefined, children: [], _text: '',
    get textContent() { return n._text + n.children.map((c) => c.textContent).join(''); },
    set textContent(v) { n.children = []; n._text = String(v); },
    appendChild(c) { n.children.push(c); return c; },
    removed: [],
    removeChild(c) { n.removed.push(c); n.children = n.children.filter((x) => x !== c); return c; },
    insertBefore(c, at) { const i = n.children.indexOf(at); if (i < 0) n.children.push(c); else n.children.splice(i, 0, c); return c; },
  };
  return n;
}
const doc = { createElement: (tag) => node(tag) };
const kinds = (n) => n.children.map((c) => (c.className ? c.className.split(' ').join('.') : c.tag));

const IMAGE = { kind: 'image', name: 'a.png', dataUrl: 'data:image/png;base64,AAAA' };
const FILE = { kind: 'text', name: 'n.txt', text: 'hello', truncated: false };

function draw(msgs, over = {}) {
  const box = node('div');
  box.children = [node('stale'), node('stale')];
  const calls = { chip: [], test: [], evidence: [], markdown: [] };
  const mk = (kind) => (...a) => { const n = node('div'); n.className = 'card-' + kind; calls[kind].push(a); return n; };
  m.drawMessages({
    doc, box, msgs,
    chipEl: mk('chip'), testResultEl: mk('test'), evidenceEl: mk('evidence'),
    renderMarkdown: (p, text) => { calls.markdown.push([p, text]); p.textContent = 'MD:' + text; },
    ...over,
  });
  return { box, calls };
}
const userMsg = (text, atts = [], imgs) => ({ r: 'u', t: attach.formatMessage(text, atts), imgs });

// ---- the list
check('the box is emptied first, and an empty list leaves it empty', () => {
  const r = draw([]);
  return r.box.children.length === 0;
});
check('one element per message, in order, and the old children are gone', () => {
  const r = draw([{ r: 'u', t: 'one' }, { r: 'b', t: 'two', steps: [], ev: null }, { r: 'u', t: 'three' }]);
  return r.box.children.length === 3 && kinds(r.box).join() === 'msg.user,msg.bot,msg.user' && r.box.children[2].textContent === 'three';
});

// ---- user messages
check('a plain user message is one div (msg user) holding the text and nothing else', () => {
  const r = draw([{ r: 'u', t: 'hello there' }]);
  const el = r.box.children[0];
  return el.tag === 'div' && el.className === 'msg user' && el._text === 'hello there' && el.children.length === 0;
});
check('a user message is never read as markdown or markup', () => {
  const r = draw([{ r: 'u', t: '**bold** <b>x</b>' }]);
  return r.calls.markdown.length === 0 && r.box.children[0].textContent === '**bold** <b>x</b>' && r.box.children[0].innerHTML === undefined;
});
check('a user message with a file: the typed text in att-text, then one row with a chip (att-chip) that says what chipText says', () => {
  const t = attach.formatMessage('look', [FILE]);
  const r = draw([{ r: 'u', t }]);
  const el = r.box.children[0];
  const want = attach.chipText(attach.splitMessage(t).files[0]);
  const row = el.children[1];
  return el.className === 'msg user' && el._text === '' && kinds(el).join() === 'att-text,div'
    && el.children[0].tag === 'div' && el.children[0].textContent === 'look'
    && row.children.length === 1 && row.children[0].tag === 'span' && row.children[0].className === 'att-chip'
    && row.children[0].textContent === want && want.includes('n.txt');
});
check('files with no typed text: no att-text, only the chip row', () => {
  const r = draw([{ r: 'u', t: attach.formatMessage('', [FILE]) }]);
  return kinds(r.box.children[0]).join() === 'div';
});
check('a picture sent in this session is drawn (img msg-img with its name as alt and its data as src) after the text and before the chips', () => {
  const t = attach.formatMessage('see', [IMAGE]);
  const r = draw([{ r: 'u', t, imgs: [{ name: 'a.png', dataUrl: 'data:image/png;base64,AAAA' }] }]);
  const el = r.box.children[0];
  const img = el.children[1];
  return kinds(el).join() === 'att-text,msg-img,div' && img.tag === 'img' && img.alt === 'a.png' && img.src === 'data:image/png;base64,AAAA'
    && el.children[2].children[0].textContent === 'a.png · image';
});
check('after a restart the pictures are not kept: the message shows the chip only, and no img', () => {
  const t = attach.formatMessage('see', [IMAGE]);
  const r = draw([{ r: 'u', t }]);
  return kinds(r.box.children[0]).join() === 'att-text,div' && r.box.children[0].children[1].children[0].textContent === 'a.png · image';
});
check('pictures and files together: all pictures first, then all files, in one row of chips', () => {
  const t = attach.formatMessage('both', [FILE, IMAGE]);
  const r = draw([{ r: 'u', t, imgs: [{ name: 'a.png', dataUrl: 'u' }] }]);
  const row = r.box.children[0].children[2];
  return row.children.map((c) => c.textContent).join('|') === 'a.png · image|' + attach.chipText(attach.splitMessage(t).files[0]);
});

// ---- replies
check('a plain reply is one div (msg bot) holding one md part written by renderMarkdown', () => {
  const r = draw([{ r: 'b', t: 'the answer', steps: [], ev: null }]);
  const el = r.box.children[0];
  return el.className === 'msg bot' && kinds(el).join() === 'md' && el.children[0].tag === 'div' && el.children[0].textContent === 'MD:the answer'
    && r.calls.markdown.length === 1 && r.calls.markdown[0][0] === el.children[0] && r.calls.markdown[0][1] === 'the answer';
});
check('a full reply has these parts in this order: the step chips, the test results, the answer, the evidence card, the note', () => {
  const ev = { rows: [{ a: 1 }], tests: [{ ok: true }, { ok: false }], cut: 'stopped' };
  const r = draw([{ r: 'b', t: 'done', steps: ['one', 'two'], ev }]);
  return kinds(r.box.children[0]).join() === 'card-chip,card-chip,card-test,card-test,md,card-evidence,cut-note';
});
check('each step goes to chipEl(label, true), in order', () => {
  const r = draw([{ r: 'b', t: 'x', steps: ['one', 'two'], ev: null }]);
  return JSON.stringify(r.calls.chip) === JSON.stringify([['one', true], ['two', true]]);
});
check('each saved test result goes to testResultEl, and the evidence goes to evidenceEl as saved', () => {
  const t1 = { ok: true }, t2 = { ok: false };
  const ev = { rows: [{ a: 1 }], tests: [t1, t2] };
  const r = draw([{ r: 'b', t: 'x', steps: [], ev }]);
  return r.calls.test.length === 2 && r.calls.test[0][0] === t1 && r.calls.test[1][0] === t2 && r.calls.evidence.length === 1 && r.calls.evidence[0][0] === ev;
});
check('a record with no rows has no evidence card; a record with only tests has the test results and no evidence card', () => {
  const a = draw([{ r: 'b', t: 'x', steps: [], ev: { tests: [{ ok: true }] } }]);
  const b = draw([{ r: 'b', t: 'x', steps: [], ev: { cut: 'failed' } }]);
  return kinds(a.box.children[0]).join() === 'card-test,md' && a.calls.evidence.length === 0 && kinds(b.box.children[0]).join() === 'md,cut-note';
});
check('the note under a cut reply is text (div cut-note) and says what messageParts says', () => {
  const r = draw([{ r: 'b', t: 'half', steps: [], ev: { cut: 'stopped' } }]);
  const note = r.box.children[0].children[1];
  return note.tag === 'div' && note.className === 'cut-note' && note._text === 'Incomplete reply: you stopped it.' && note.children.length === 0;
});
check('a finished reply and an unknown cut value have no note', () => {
  const a = draw([{ r: 'b', t: 'x', steps: [], ev: null }]);
  const b = draw([{ r: 'b', t: 'x', steps: [], ev: { cut: 'toString' } }]);
  return kinds(a.box.children[0]).join() === 'md' && kinds(b.box.children[0]).join() === 'md';
});
check('a reply saved without steps or evidence (older data) is drawn as a plain reply', () => {
  const r = draw([{ r: 'b', t: 'old' }]);
  return kinds(r.box.children[0]).join() === 'md' && r.box.children[0].children[0].textContent === 'MD:old';
});
check('any role other than u is drawn as a reply', () => {
  const r = draw([{ r: 'z', t: 'odd' }, { t: 'no role' }]);
  return kinds(r.box).join() === 'msg.bot,msg.bot';
});
check('a reply never touches innerHTML (its text goes through renderMarkdown only)', () => {
  const r = draw([{ r: 'b', t: '<img src=x onerror=alert(1)>', steps: [], ev: { cut: 'failed' } }]);
  const all = (n) => [n].concat(...n.children.map(all));
  return all(r.box).every((n) => n.innerHTML === undefined) && r.calls.markdown[0][1] === '<img src=x onerror=alert(1)>';
});

// ---- P181: Retry and Edit
function live(tag) {
  const n = node(tag);
  n.listeners = {}; n.addEventListener = (t, f) => { n.listeners[t] = f; }; n.focus = () => { n.focused = true; };
  return n;
}
const liveDoc = { createElement: live };
const all = (n) => [n].concat(...n.children.map(all));
const labelled = (n, label) => all(n).find((x) => x.tag === 'button' && x.textContent === label);
const qa = [{ r: 'u', t: 'q1' }, { r: 'b', t: 'a1', steps: [] }, { r: 'u', t: 'q2' }, { r: 'b', t: 'a2', steps: [] }];
const drawLive = (msgs, actions) => draw(msgs, { doc: liveDoc, actions }).box;
check('with actions, one row with Retry and Edit message follows the last message, and its buttons call them', () => {
  const hit = [];
  const box = drawLive(qa, { retry: () => hit.push('r'), edit: () => hit.push('e') });
  const row = box.children[box.children.length - 1];
  labelled(row, 'Retry').listeners.click(); labelled(row, 'Edit message').listeners.click();
  return box.children.length === 5 && row.className === 'msg-actions' && row.children.every((b) => b.type === 'button') && hit.join() === 'r,e';
});
check('no row without actions, in an empty chat, or in a chat with no question', () =>
  drawLive(qa, null).children.length === 4 && drawLive([], { retry() {}, edit() {} }).children.length === 0 && drawLive([{ r: 'b', t: 'hi', steps: [] }], { retry() {}, edit() {} }).children.length === 1);

check('P195: Retry is not offered when more than one reply follows the last question; Edit message still is', () => {
  const two = [...qa, { r: 'b', t: 'said in Live', steps: [] }], acts = { retry() {}, edit() {} };
  const names = (box) => box.children[box.children.length - 1].children.map((b) => b.textContent).join();
  return names(drawLive(two, acts)) === 'Edit message' && names(drawLive(qa, acts)) === 'Retry,Edit message' && names(drawLive(qa.slice(0, 3), acts)) === 'Retry,Edit message';
});

const opened = (msgs = qa) => {
  const box = drawLive(msgs, null);
  const got = { sent: [], cancelled: 0, box };
  m.openEditor({ doc: liveDoc, box, msgs, isSendKey: (ev) => ev.key === 'Enter' && !ev.shiftKey, send: (t) => got.sent.push(t), cancel: () => { got.cancelled++; } });
  got.bubble = box.children.filter((c) => c.className === 'msg user').pop();
  got.input = all(got.bubble).find((x) => x.tag === 'textarea');
  return got;
};
check('the editor opens in the last question, holding its typed text, with the cursor in it', () => {
  const g = opened();
  return g.input.value === 'q2' && g.input.focused === true && g.box.children[0].textContent === 'q1' && g.bubble._text === '';
});
check('the editor holds only the typed text of a message with a file', () => opened([userMsg('look', [FILE])]).input.value === 'look');
check('Send hands over the new text, Cancel cancels', () => {
  const g = opened(); g.input.value = 'changed';
  labelled(g.bubble, 'Send').listeners.click(); labelled(g.bubble, 'Cancel').listeners.click();
  return g.sent.join() === 'changed' && g.cancelled === 1;
});
check('Enter sends and Escape cancels; Shift+Enter is left to the box', () => {
  const g = opened(); let stopped = 0;
  const press = (key, shiftKey) => g.input.listeners.keydown({ key, shiftKey, preventDefault: () => stopped++ });
  press('Enter', true); press('Enter', false); press('Escape', false);
  return g.sent.join() === 'q2' && g.cancelled === 1 && stopped === 1;
});

check('Escape that only drops a half typed word of an input method keeps the editor open (P191)', () => {
  const g = opened(); const press = (ev) => g.input.listeners.keydown({ key: 'Escape', shiftKey: false, preventDefault() {}, ...ev });
  press({ isComposing: true }); press({ keyCode: 229 });
  const kept = g.cancelled; press({});
  return kept === 0 && g.cancelled === 1;
});

// ---- P196: a line saved by Live redraws the list while the edit box is open
const chatNow = () => [{ r: 'u', t: 'q1' }, { r: 'b', t: 'a1', steps: [] }, { r: 'u', t: 'q2' }, { r: 'b', t: 'a2', steps: [] }];
function editing() {
  const msgs = chatNow(), box = drawLive(msgs, null), got = { sent: [], stale: 0, msgs, box };
  m.openEditor({ doc: liveDoc, box, msgs, isSendKey: (ev) => ev.key === 'Enter' && !ev.shiftKey, send: (t) => got.sent.push(t), cancel() {}, stale: () => { got.stale++; } });
  got.bubble = box.children[2]; got.input = all(got.bubble).find((x) => x.tag === 'textarea'); got.input.value = 'half typed';
  got.redraw = (over) => m.drawMessages({ doc: liveDoc, box, msgs, chipEl: () => node('div'), testResultEl: () => node('div'), evidenceEl: () => node('div'), renderMarkdown: (p, t) => { p.textContent = t; }, actions: null, ...over });
  return got;
}
check('P196: redrawn with keepEditor, the edit box stays where it is, with its text, and is never taken off the page', () => {
  const g = editing(); g.msgs.push({ r: 'u', t: 'said' }, { r: 'b', t: 'heard', steps: [] }); g.redraw({ keepEditor: true }); g.redraw({ keepEditor: true });
  return g.box.children.length === 6 && g.box.children[2] === g.bubble && g.input.value === 'half typed' && !g.box.removed.includes(g.bubble)
    && [0, 1, 3, 4, 5].map((i) => g.box.children[i].textContent).join('|') === 'q1|a1|a2|said|heard';
});
check('P196: any other redraw closes the box, and so does a redraw after its question was replaced', () => {
  const a = editing(); a.redraw({}); const b = editing(); b.msgs.splice(2, 2, { r: 'u', t: 'new q' }); b.redraw({ keepEditor: true });
  return !a.box.children.includes(a.bubble) && !b.box.children.includes(b.bubble) && a.box.children.length === 4 && b.box.children.length === 3;
});
check('P196: once a newer question is in the chat, Send and Enter do not send and say why; the text stays', () => {
  const g = editing(); g.msgs.push({ r: 'u', t: 'said in Live' }); g.redraw({ keepEditor: true });
  labelled(g.bubble, 'Send').listeners.click(); g.input.listeners.keydown({ key: 'Enter', preventDefault() {} });
  return g.sent.length === 0 && g.stale === 2 && g.input.value === 'half typed';
});
check('P196: a reply added by Live leaves the question the same, so the edit is sent', () => {
  const g = editing(); g.msgs.push({ r: 'b', t: 'more', steps: [] }); g.redraw({ keepEditor: true });
  labelled(g.bubble, 'Send').listeners.click();
  return g.sent.join() === 'half typed' && g.stale === 0;
});

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
