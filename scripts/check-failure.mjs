import { readFileSync } from 'node:fs';

// Behaviour tests for src/failure.js (P46): what the chat shows when a run fails, and what the status line says when the chat
// database cannot be used. The module runs for real with a small stand-in for the page's document, so what is checked is what
// ends up on the page. The point of the module: a reply that stopped half way keeps the text that already arrived.
let m, src;
try {
  src = readFileSync('src/failure.js', 'utf8');
  m = await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'));
} catch (e) {
  console.log('FAIL could not load src/failure.js: ' + e.message);
  process.exit(1);
}

// A stand-in for the page: textContent works like the real one (reading joins the children, writing replaces all of them).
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
// A reply box like the one in the chat: `el` holds a body `p` (where the markdown of the reply is drawn) and later cards.
function scene(partial) {
  const doc = makeDoc();
  const box = doc.createElement('div');
  const body = doc.createElement('div');
  if (partial) { const para = doc.createElement('p'); para.textContent = partial; body.appendChild(para); }
  box.appendChild(body);
  return { doc, box, body };
}
const t = (f) => { try { return f(); } catch (e) { return false; } };
const walk = (n, f) => { f(n); n.children.forEach((c) => walk(c, f)); };
const all = (n) => { const out = []; walk(n, (x) => out.push(x)); return out; };

const STALL = 'gemini-flash-lite-latest: stopped answering while its reply was arriving';
const names = ['failureReason', 'runFailure', 'showRunFailure', 'noChatMessage', 'startupFailure', 'newChatFailure', 'saveFailure', 'showSaveFailure'];
const circular = (() => { const o = { a: 1 }; o.self = o; return o; })();

const checks = [
  ['failure.js exports ' + names.join(', '), names.every((n) => typeof m[n] === 'function')],
  ['a reply that already has text is kept; the text is "Error: " plus the reason and the hint says the answer is incomplete and saved with that mark (P92)', t(() => {
    const f = m.runFailure('The first half of the answer.', STALL);
    return f.kept === true && f.text === 'Error: ' + STALL && /incomplete/i.test(f.hint) && /saved/i.test(f.hint) && /marked/i.test(f.hint) && !/not saved/i.test(f.hint);
  })],
  ['no reply (undefined, null, empty, only spaces and newlines) is not kept and has no hint', t(() => [undefined, null, '', '   \n\t '].every((r) => { const f = m.runFailure(r, 'boom'); return f.kept === false && f.hint === '' && f.text === 'Error: boom'; }))],
  ['a string reason is used as it is, trimmed', t(() => m.failureReason('  boom\n') === 'boom' && m.runFailure(null, 'No Gemini API key is available.').text === 'Error: No Gemini API key is available.')],
  ['an Error object gives its message; an object without a message is shown as JSON', t(() => m.failureReason(new Error('bad thing')) === 'bad thing' && m.failureReason({ code: 7 }) === '{"code":7}')],
  ['null, undefined, an empty string and an empty message give "no details were given"', t(() => [null, undefined, '', '  ', new Error('')].every((e) => m.failureReason(e) === 'no details were given'))],
  ['an object that cannot be written as JSON does not throw', t(() => typeof m.failureReason(circular) === 'string' && m.failureReason(circular).length > 0)],
  ['a failed run with partial text: the text stays on the page and one note is added after it', t(() => {
    const s = scene('The first half of the answer.');
    const before = s.body.children.length;
    const f = m.showRunFailure(s.doc, s.box, s.body, 'The first half of the answer.', STALL);
    const note = s.box.children[1];
    return f.kept === true && s.body.textContent === 'The first half of the answer.' && s.body.children.length === before
      && s.box.children.length === 2 && note.className === 'run-error'
      && note.children.length === 2 && note.children[0].className === 'run-error-text' && note.children[0].textContent === 'Error: ' + STALL
      && note.children[1].className === 'run-error-hint' && /incomplete/i.test(note.children[1].textContent);
  })],
  ['a failed run with no text: the reply body shows the error as plain text and no note is added', t(() => {
    const s = scene('');
    const f = m.showRunFailure(s.doc, s.box, s.body, '', 'No Gemini API key is available.');
    return f.kept === false && s.body.textContent === 'Error: No Gemini API key is available.' && s.body.children.length === 0 && s.box.children.length === 1;
  })],
  ['a failed run with only whitespace as its reply counts as no text', t(() => {
    const s = scene('');
    m.showRunFailure(s.doc, s.box, s.body, ' \n ', 'boom');
    return s.body.textContent === 'Error: boom' && s.box.children.length === 1;
  })],
  ['error text is never turned into markup: tags in it stay text, in both cases', t(() => {
    const bad = '<img src=x onerror=alert(1)><script>boom()</script>';
    const a = scene('half'); m.showRunFailure(a.doc, a.box, a.body, 'half', bad);
    const b = scene(''); m.showRunFailure(b.doc, b.box, b.body, '', bad);
    const tags = [...all(a.box), ...all(b.box)].map((n) => n.tag);
    return !tags.includes('img') && !tags.includes('script') && a.box.textContent.includes(bad) && b.box.textContent.includes(bad);
  })],
  ['noChatMessage says no chat is open and points at the + button', t(() => { const s = m.noChatMessage(); return typeof s === 'string' && /NO CHAT IS OPEN/.test(s) && s.includes('+'); })],
  ['startupFailure names the saved chats and keeps at most 80 characters of the reason', t(() => { const s = m.startupFailure('x'.repeat(200)); return s === 'COULD NOT READ YOUR SAVED CHATS: ' + 'x'.repeat(80); })],
  ['newChatFailure names the new chat and keeps at most 80 characters of the reason', t(() => { const s = m.newChatFailure(new Error('y'.repeat(200))); return s === 'COULD NOT START A NEW CHAT: ' + 'y'.repeat(80); })],
  ['startupFailure and newChatFailure survive null, undefined and circular input', t(() => [null, undefined, circular].every((e) => /no details were given|\{/.test(m.startupFailure(e)) && /no details were given|\{/.test(m.newChatFailure(e))))],
  ['saveFailure (P75): the text is "Could not save " plus what was not saved plus the reason, and the hint says it is on screen but not saved in this chat', t(() => {
    const f = m.saveFailure('your message', 'database is locked');
    const g = m.saveFailure('this reply', new Error('disk full'));
    return f.text === 'Could not save your message: database is locked' && /not saved/i.test(f.hint) && /on screen|shown/i.test(f.hint)
      && g.text === 'Could not save this reply: disk full';
  })],
  ['saveFailure: an empty or missing reason gives "no details were given", and an object that cannot be written as JSON does not throw', t(() => [null, undefined, '', '  ', new Error('')].every((e) => m.saveFailure('your message', e).text === 'Could not save your message: no details were given') && m.saveFailure('this reply', circular).text.startsWith('Could not save this reply: ')) ],
  ['showSaveFailure: one note is added after what the reply box already holds, the reply text is not touched, and the note has the error text and the hint', t(() => {
    const s = scene('Hello from the model.');
    const f = m.showSaveFailure(s.doc, s.box, 'your message', 'database is locked');
    const note = s.box.children[1];
    return s.box.children.length === 2 && s.body.textContent === 'Hello from the model.' && f.text === 'Could not save your message: database is locked'
      && note.className === 'run-error' && note.children.length === 2
      && note.children[0].className === 'run-error-text' && note.children[0].textContent === 'Could not save your message: database is locked'
      && note.children[1].className === 'run-error-hint' && /not saved/i.test(note.children[1].textContent);
  })],
  ['showSaveFailure: a failed save of the message and a failed save of the reply give two separate notes', t(() => {
    const s = scene('Hello from the model.');
    m.showSaveFailure(s.doc, s.box, 'your message', 'a'); m.showSaveFailure(s.doc, s.box, 'this reply', 'b');
    const notes = s.box.children.filter((c) => c.className === 'run-error');
    return notes.length === 2 && notes[0].children[0].textContent === 'Could not save your message: a' && notes[1].children[0].textContent === 'Could not save this reply: b';
  })],
  ['showSaveFailure: error text is never turned into markup', t(() => {
    const bad = '<img src=x onerror=alert(1)><script>boom()</script>';
    const s = scene('half'); m.showSaveFailure(s.doc, s.box, 'your message', bad);
    return !all(s.box).some((n) => n.tag === 'img' || n.tag === 'script') && s.box.textContent.includes(bad);
  })],
  ['the module never parses markup (no innerHTML, outerHTML, insertAdjacentHTML or eval)', !/innerHTML|outerHTML|insertAdjacentHTML|eval\(/.test(src)],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
