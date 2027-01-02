// Save one chat as a Markdown file (p251): the text (src/chat-text.js), the Settings controller and its wiring, and the browser version's answer
// (web/shim.js, web/store.js). Behaviour tests with pretend elements and a scripted app. The desktop writer is tested in src-tauri/src/backup.rs.
import { readFileSync } from 'node:fs';
import { chatToMarkdown, createChatTextController } from '../src/chat-text.js';
import { formatMessage } from '../src/attach.js';
import { createWebStore, keyStorageKey } from '../web/store.js';
import { createShim } from '../web/shim.js';
import { DESKTOP_ONLY_BOXES } from '../web/boot.js';

const checks = [];
async function check(name, fn) {
  let ok = false;
  try { ok = (await fn()) === true; } catch (e) { console.log('     threw: ' + (e && e.message || e)); }
  checks.push([name, ok]);
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const tick = () => new Promise((r) => setTimeout(r, 0));
const u = (t, extra) => Object.assign({ r: 'u', t, steps: [], ev: null }, extra);
const b = (t, extra) => Object.assign({ r: 'b', t, steps: [], ev: null }, extra);
const chat = (title, ...msgs) => ({ id: 1, title, msgs });

await check('the title, then each message under who said it, in order, with code blocks as written', () => {
  const code = 'Run this:\n\n```js\nconst a = "<b>";\n\n  // **not** bold\n```';
  return chatToMarkdown(chat('My chat', u('How?'), b(code))) === '# My chat\n\n## You\n\nHow?\n\n## Escanor\n\n' + code + '\n';
});
await check('a title of several lines is one heading line, and a chat with none has a name', () =>
  chatToMarkdown(chat('one\n## two\r\nthree', u('x'))).startsWith('# one ## two three\n') && chatToMarkdown(chat('  ', u('x'))).startsWith('# Untitled chat\n'));
await check('attached pictures and files are named only: no file text and no picture data', () => {
  const sent = formatMessage('see these', [{ kind: 'image', name: 'a.png' }, { kind: 'text', name: 'notes.txt', text: 'SECRET FILE TEXT', truncated: false }]);
  const out = chatToMarkdown(chat('t', u(sent, { imgs: [{ name: 'a.png', dataUrl: 'data:image/png;base64,QUJD' }] })));
  return out === '# t\n\n## You\n\nsee these\n\n> Picture: a.png (not in this file)\n\n> Attached file: notes.txt (not in this file)\n';
});
await check('a message that is only a file still shows what was sent', () =>
  chatToMarkdown(chat('t', u(formatMessage('', [{ kind: 'text', name: 'x.py', text: 'print(1)', truncated: false }])))) === '# t\n\n## You\n\n> Attached file: x.py (not in this file)\n');
await check('an open code block is closed, so that the next speaker is not inside it', () => {
  const out = chatToMarkdown(chat('t', b('````md\n```js\nx', { ev: { cut: 'stopped' } }), u('~~~\ny'), b('z')));
  return out === '# t\n\n## Escanor\n\n````md\n```js\nx\n````\n\n> This reply is incomplete: it was cut off before it finished.\n\n## You\n\n~~~\ny\n~~~\n\n## Escanor\n\nz\n';
});
await check('a closed block and backticks inside a line add nothing', () => {
  const t = '```\na\n```\nuse ``` to fence\n```inline``` code';
  return chatToMarkdown(chat('t', b(t))) === '# t\n\n## Escanor\n\n' + t + '\n';
});
// p265: a fence under a list item ends with its item, so the heading of the next speaker already ends it. A closing line
// added at the margin would open a new block and take the next speakers into it.
const alone = (t) => chatToMarkdown(chat('t', b(t), u('next'))) === '# t\n\n## Escanor\n\n' + t + '\n\n## You\n\nnext\n';
await check('p265: a whole code block that starts on the line of its list mark adds nothing', () =>
  alone('- ```js\n  x\n  ```\nDone.') && alone('1. ```\n   x\n   ```') && alone('- - ~~~\n    x\n    ~~~'));
await check('p265: a block left open under a list item adds nothing', () =>
  alone('1. Install it:\n\n   ```bash\n   npm i') && alone('- item\n  ~~~') && alone('- ```js\n  x') && alone('- item\nmore of it\n  ```\n  x'));
await check('p265: a block left open under a list item that has since ended adds nothing', () => alone('- item\n  ```\n  x\nAfter the list.'));
await check('p265: a block opened after a list has ended is still closed', () =>
  chatToMarkdown(chat('t', b('- item\n\nText.\n  ```\n  x'))).endsWith('\n  x\n```\n') && chatToMarkdown(chat('t', b('- item\n```\n  x'))).endsWith('\n  x\n```\n'));
await check('p265: an HTML comment or block left open is closed, so that what follows is not hidden', () => {
  const end = (t) => chatToMarkdown(chat('t', u(t))).slice(('# t\n\n## You\n\n' + t).length);
  return end('<!--\nnote') === '\n-->\n' && end('<pre>\nx') === '\n</pre>\n' && end('<Script>\nx') === '\n</script>\n' && end('<?php\nx') === '\n?>\n' &&
    end('<![CDATA[\nx') === '\n]]>\n' && end('<!-- done -->') === '\n' && end('<pre>x</pre>') === '\n' && end('text <!-- in a line') === '\n' && end('```\n<!--\n```') === '\n' && end('    <!--') === '\n';
});
await check('p265: very many list marks and quote marks are read in under 1.5 seconds', () => {
  const start = Date.now(); chatToMarkdown(chat('t', b('- - '.repeat(25000) + 'x'), b('> '.repeat(50000) + 'x'), b('- a\n'.repeat(20000))));
  return Date.now() - start < 1500;
});
await check('p265: lines that end with a carriage return alone are lines too', () => chatToMarkdown(chat('t', b('a\r```\rx'))).endsWith('x\n```\n'));
// p269: a message's own "## You" reads like another speaker. Its words stay as written; the real headings are numbered.
const NOTE = '> A message below has a line that reads like a speaker heading. Only a heading that ends in (message N) starts a new message.';
await check('p269: a message with its own speaker line is kept as written, and the real headings are numbered', () => {
  const t = 'I pasted this:\n\n## You\n\nhello';
  return chatToMarkdown(chat('t', u(t), b('ok'))) === '# t\n\n' + NOTE + '\n\n## You (message 1)\n\n' + t + '\n\n## Escanor (message 2)\n\nok\n';
});
await check('p269: also for a reply, for the underlined kind of heading, in any case, and inside code', () =>
  ['## Escanor', '## escanor ##', 'You\n---', '```md\n## You\n```', 'a\r## You\rb'].every((t) => chatToMarkdown(chat('t', b(t), u('x'))).includes('## You (message 2)')));
await check('p269: a line that only resembles one changes nothing', () =>
  ['### You', '> ## You', '## Yours', 'say ## You', '    ## You', 'You\n\n---'].every((t) => chatToMarkdown(chat('t', b(t))) === '# t\n\n## Escanor\n\n' + t + '\n'));
await check('p269: a pasted saved chat with numbered headings gets the real ones marked apart', () => {
  const t = '## You (message 1)\n\nold words\n\n## Escanor (message 2) *';
  const out = chatToMarkdown(chat('t', u(t), b('ok')));
  return out.includes('\n\n## You (message 1) **\n\n' + t + '\n\n## Escanor (message 2) **\n\nok\n') && out.includes('ends in (message N) ** starts');
});
await check('a reply with only cards says it has no text', () =>
  chatToMarkdown(chat('t', b('', { ev: { tests: [] } }))) === '# t\n\n## Escanor\n\n> No text in this reply.\n');

const el = () => ({ textContent: '', disabled: false, listeners: {}, addEventListener(t, f) { this.listeners[t] = f; } });
function setup(o = {}) {
  const ui = { busy: false, chat: 'chat' in o ? o.chat : chat('My chat', u('hi'), b('hello')) }, calls = [], logs = [];
  const button = el(), status = el();
  const ctl = createChatTextController({
    button, status, invoke: (c, a) => { calls.push([c, a]); return o.invoke ? o.invoke(c, a) : Promise.resolve({ path: '/Users/s/Downloads/escanor-chat-2026-03-05.md' }); },
    chat: () => ui.chat, busy: () => ui.busy, now: () => new Date(2026, 2, 5, 23, 30), log: (...a) => logs.push(a),
  });
  const press = async () => { if (button.listeners.click) button.listeners.click({ target: button }); for (let i = 0; i < 8; i++) await tick(); };
  return { button, status, ui, calls, logs, press, ctl };
}
await check('the button saves the chat you are in, under the local date, and says where', async () => {
  const t = setup(); await t.press();
  return same(t.calls, [['save_chat_text', { date: '2026-03-05', text: chatToMarkdown(t.ui.chat) }]]) && t.calls[0][1].text.includes('hello') &&
    t.status.textContent === 'Saved to /Users/s/Downloads/escanor-chat-2026-03-05.md.' && t.button.disabled === false;
});
await check('a browser download is called a download', async () => {
  const t = setup({ invoke: () => Promise.resolve({ download: 'escanor-chat-2026-03-05.md' }) }); await t.press();
  return t.status.textContent === 'Download started: escanor-chat-2026-03-05.md.';
});
await check('an empty chat and no chat save nothing and say so', async () => {
  const a = setup({ chat: chat('New chat') }); await a.press();
  const n = setup({ chat: null }); await n.press();
  return a.calls.length === 0 && n.calls.length === 0 && [a, n].every((t) => t.status.textContent === 'There is nothing in this chat to save yet.');
});
await check('nothing is saved while a reply is being made', async () => {
  const t = setup(); t.ui.busy = true; await t.press();
  return t.calls.length === 0 && t.status.textContent === 'Wait for the reply to finish, then save.';
});
await check('one save at a time: the button is off while the app is writing', async () => {
  let done; const t = setup({ invoke: () => new Promise((r) => { done = r; }) });
  await t.press(); const during = t.button.disabled; await t.press();
  done({ path: 'p' }); for (let i = 0; i < 8; i++) await tick();
  return during === true && t.calls.length === 1 && t.button.disabled === false;
});
await check('a refusal is shown in words and logged', async () => {
  const t = setup({ invoke: () => Promise.reject('The disk is full.') }); await t.press();
  return t.status.textContent === 'Not saved: The disk is full.' && t.logs.length === 1 && t.button.disabled === false;
});

// ---------- the browser version ----------
const KEY = 'AIzaSyFAKE_chat_text_key_0123456789';
function web() {
  const data = new Map(), downloads = [];
  const storage = { getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k) };
  storage.setItem(keyStorageKey('gemini'), KEY);
  const invoke = createShim({ store: createWebStore({ storage }), download: (name, text) => downloads.push([name, text]) }).core.invoke;
  const save = (text, date = '2026-03-05') => invoke('save_chat_text', { date, text }).then((r) => ['ok', r], (e) => ['refused', e]);
  return { save, downloads };
}
await check('the browser version downloads the text as a .md file', async () => {
  const w = web(), got = await w.save('# t\n');
  return same(got, ['ok', { download: 'escanor-chat-2026-03-05.md' }]) && same(w.downloads, [['escanor-chat-2026-03-05.md', '# t\n']]);
});
await check('the browser version refuses a text that holds a saved key, without repeating it', async () => {
  const w = web(), got = await w.save('my key is ' + KEY);
  return got[0] === 'refused' && /contains the API key you saved/.test(got[1]) && !got[1].includes(KEY.slice(0, 8)) && w.downloads.length === 0;
});
await check('the browser version takes only a date for the file name', async () => {
  const w = web(), got = await w.save('x', '../../evil');
  return got[0] === 'refused' && w.downloads.length === 0;
});

// ---------- wiring ----------
const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const html = read('../src/index.html'), main = read('../src/main.js'), lib = read('../src-tauri/src/lib.rs'), boot = read('../web/boot.js');
await check('p262: clearing takes away what an earlier save said, but not while a save is running', async () => {
  let done; const t = setup({ invoke: () => new Promise((r) => { done = r; }) });
  await t.press(); t.ctl.clear(); const during = t.status.textContent;
  done({ path: 'p' }); for (let i = 0; i < 8; i++) await tick();
  t.ctl.clear();
  return during === 'Saving...' && t.status.textContent === '';
});
await check('p262: opening Settings clears it', () => /\$\("navSettings"\)\.addEventListener\("click", function \(\) \{ openSettings\(\); chatTextCtl\.clear\(\);/.test(main) && /var chatTextCtl = createChatTextController\(\{/.test(main));
await check('index.html has the button and a status that is read out, in a box the browser version keeps', () =>
  /<div class="keypanel" id="chatTextBox">[\s\S]{0,400}id="chatTextSave"[\s\S]{0,400}id="chatTextStatus" role="status"/.test(html) && !DESKTOP_ONLY_BOXES.includes('chatTextBox'));
await check('main.js wires the button to the chat you are in', () =>
  /createChatTextController\(\{[\s\S]{0,300}chatTextSave[\s\S]{0,300}chat: function \(\) \{ return chatsCtl\.current\(\); \}/.test(main));
await check('lib.rs registers the command and boot.js gives the shim a way to download', () =>
  /backup::save_chat_text,/.test(lib) && /createShim\(\{[^}]*download:/.test(boot));

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
