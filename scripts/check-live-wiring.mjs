import { readFileSync } from 'node:fs';
import { createLive } from '../src/live-ctl.js';
import { createLiveChat } from '../src/live-chat.js';
import { drawMessages, actionRow } from '../src/msgs-ui.js';

// Wiring checks for P123 batch c: how src/main.js and index.html join the Live voice modules (src/live-ctl.js, src/live-audio.js,
// src/live-play.js) to the page, and that the README and SECURITY.md tell the truth about it. What the modules do is tested by
// running them (check-live-ctl.mjs, check-live-audio.mjs, check-live-play.mjs).
const main = readFileSync('src/main.js', 'utf8');
const html = readFileSync('src/index.html', 'utf8');
const readme = readFileSync('README.md', 'utf8');
const security = readFileSync('SECURITY.md', 'utf8');
const read = (f) => { try { return readFileSync(f, 'utf8'); } catch (e) { return ''; } };
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const start = main.indexOf('var liveCtl = createLive({');
const block = start >= 0 ? main.slice(start, main.indexOf('\n  });', start)) : '';
const composer = (html.match(/<form class="composer"[\s\S]*?<\/form>/) || [''])[0];
const leaves = (/^## What leaves your Mac$([\s\S]*?)(?=^## )/m.exec(readme) || ['', ''])[1];
const noPage = (text) => { const code = text.replace(/deps\.AudioContext/g, ''); return code.length > 0 && !/\b(document|window|navigator|performance|localStorage|AudioContext)\b/.test(code) && !/(^|[^.\w])(setTimeout|setInterval|clearInterval|clearTimeout)\(/.test(code); };

const checks = [
  ['index.html: a Live button in the composer after the mic, not a submit button, off at first, with a label and a title that says the voice goes to Google', /<button[^>]*id="live"[^>]*type="button"[^>]*aria-pressed="false"[^>]*aria-label="Live voice conversation"[^>]*title="[^"]*Google[^"]*"/.test(composer) && composer.indexOf('id="live"') > composer.indexOf('id="mic"')],
  ['main.js imports openLiveAudio and OUTPUT_RATE, createPlayer and createLive from the three live modules', /import \{ OUTPUT_RATE, openLiveAudio \} from "\.\/live-audio\.js";/.test(main) && /import \{ createPlayer \} from "\.\/live-play\.js";/.test(main) && /import \{ createLive \} from "\.\/live-ctl\.js";/.test(main) && block.length > 0],
  ['main.js: the microphone is opened with getUserMedia and the AudioContext of the window, and the voice is played by a player of the output rate', /openLiveAudio\(\{/.test(block) && /getUserMedia: navigator\.mediaDevices && navigator\.mediaDevices\.getUserMedia \? function \(constraints\) \{ return navigator\.mediaDevices\.getUserMedia\(constraints\); \} : null,/.test(block) && /AudioContext: window\.AudioContext \|\| window\.webkitAudioContext/.test(block) && /createPlayer\(\{ ctx: ctx, rate: OUTPUT_RATE,/.test(block)],
  ['main.js: the controller is told when the microphone stops by itself', /openAudio: function \(onBlock, onLost\) \{/.test(block) && /\}, onBlock, onLost\);/.test(block)],
  ['main.js: it talks to the app through the invoke helper and a new event channel', /invoke: function \(c, a\) \{ return a === undefined \? T\.invoke\(c\) : T\.invoke\(c, a\); \},/.test(block) && /channel: function \(\) \{ return new window\.__TAURI__\.core\.Channel\(\); \},/.test(block)],
  ['main.js: while live, the chat is locked with the same busy flag a reply uses, and the chat it works in is the current one', /busy: function \(\) \{ return busy; \},/.test(block) && /lock: function \(on\) \{ busy = on;[^\n]*\},/.test(block) && /chat: function \(\) \{ return chatsCtl\.current\(\); \},/.test(block)],
  ['main.js: what is said goes into the open chat through createLiveChat (which keeps it with add_message), and the list is redrawn with renderMsgs', /import \{ createLiveChat \} from "\.\/live-chat\.js";/.test(main) && /var liveChat = createLiveChat\(\{ chats: chatsCtl, invoke: function \(c, a\) \{ return T\.invoke\(c, a\); \}, render: function \(\) \{ renderMsgs\(true\); \}, setStatus: setStatus,/.test(main) && /addMessage: function \(chatId, msg\) \{ liveChat\.add\(chatId, msg\); chatsCtl\.searchAgain\(\); \},/.test(block) && /autoTitle: function \(c, text\) \{ chatsCtl\.autoTitle\(c, text\); \},/.test(block)],
  ['main.js: starting live stops speech and a mic take', /stopSpeech: stopSpeech,/.test(block) && /cancelMic: function \(\) \{ micCtl\.cancel\(\); \},/.test(block)],
  ['main.js: the Live button toggles it', /\$\("live"\)\.addEventListener\("click", function \(\) \{ liveCtl\.toggle\(\); \}\);/.test(main)],
  ['live-ctl.js, live-play.js, live-audio.js and live-chat.js do not touch the page, storage, audio or timers of their own', ['src/live-ctl.js', 'src/live-play.js', 'src/live-audio.js', 'src/live-chat.js'].every((f) => noPage(strip(read(f))))],
  ['README, What leaves your Mac: says Live mode streams the microphone audio to Google while it is on', /Live[^\n]*(streams?|sends?)[^\n]*(microphone|voice|audio)[^\n]*Google/i.test(leaves)],
  ['README, What leaves your Mac: the line that the recording stays on the Mac is limited to outside Live mode', /outside Live[^\n]*recording[^\n]*(stays on your Mac|does not leave)/i.test(leaves)],
  ['README says Live mode is off at every start and that headphones keep Escanor from hearing itself', /Live[^\n]*off at every start/i.test(readme) && /headphones/i.test(readme)],
  ['SECURITY.md, Known limits: Live voice streams the microphone to Google, with the unpaid-tier warning, off at every start', /\*\*Live voice streams your microphone to Google\.\*\*[^\n]*while it is on[^\n]*(unpaid|free)[^\n]*off at every start/i.test(security)],
];

// P190: Retry and Edit message after Live. The real live controller, live chat and message drawing run with the lock line of main.js on a
// stand-in page. Nothing is redrawn when Live ends, so nothing that is on the page and not saved can be lost.
function node(tag) {
  const n = { tag, className: '', children: [], own: '',
    get textContent() { return n.own; }, set textContent(v) { n.own = String(v); n.children = []; },
    appendChild(c) { n.children.push(c); return c; }, setAttribute() {}, addEventListener() {},
    removeChild(c) { n.children = n.children.filter((x) => x !== c); return c; },
    insertBefore(c, at) { const i = n.children.indexOf(at); if (i < 0) n.children.push(c); else n.children.splice(i, 0, c); return c; },
    querySelector(sel) { for (const c of n.children) { if ('.' + c.className === sel) return c; const found = c.querySelector(sel); if (found) return found; } return null; } };
  return n;
}
const lockSource = (/\n\s*lock: (function \(on\) \{[^\n]*\}),\n/.exec(block) || [])[1];
const settle = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r)); };
async function liveRun(msgs, before, said) {
  const doc = { createElement: node }, box = node('div'), chat = { id: 1, msgs };
  const chats = { current: () => chat, state: () => ({ chats: [chat] }) };
  const actions = { retry() {}, edit() {} };
  let busy = () => false;
  const draw = () => drawMessages({ doc, box, msgs: chat.msgs, chipEl: () => node('span'), testResultEl: () => node('div'), evidenceEl: () => node('div'), renderMarkdown: (el, t) => { el.textContent = t; }, actions: busy() ? null : actions });
  draw();
  if (before) before(box);
  const made = new Function('$', 'chatsCtl', 'actionRow', 'document', 'msgActions', 'var busy = false; return { lock: ' + lockSource + ', busy: function () { return busy; } };')(() => box, chats, actionRow, doc, actions);
  busy = made.busy;
  const liveChat = createLiveChat({ chats, invoke: () => Promise.resolve(), render: draw, setStatus() {}, log() {} });
  let channel = null;
  const live = createLive({ invoke: () => Promise.resolve(true), channel: () => (channel = { onmessage: null }),
    openAudio: () => Promise.resolve({ ctx: {}, rate: 48000, close() {} }), makePlayer: () => ({ push() {}, clear() {}, playing: () => false }),
    world: {}, setStatus() {}, button: { setPressed() {} }, busy: made.busy, lock: made.lock, chat: () => chat,
    addMessage: (id, msg) => { liveChat.add(id, msg); }, autoTitle() {}, stopSpeech() {}, cancelMic() {}, log() {} });
  const page = box.children.slice();
  live.toggle(); await settle(); channel.onmessage({ kind: 'ready' });
  for (const ev of said) channel.onmessage(ev);
  const during = rows(box);
  live.toggle(); await settle();
  return { box, page, during, busy: made.busy() };
}
const rows = (n) => n.children.reduce((sum, c) => sum + (c.className === 'msg-actions' ? 1 : 0) + rows(c), 0);
const last = (box) => box.children[box.children.length - 1];
const TALK = [{ kind: 'input_text', text: 'hello' }, { kind: 'output_text', text: 'hi' }, { kind: 'turn_complete' }];
const asked = () => [{ r: 'u', t: 'q' }, { r: 'b', t: 'a', steps: [], ev: null }];
const behaviour = async (name, fn) => { let ok = false; try { ok = (await fn()) === true; } catch (e) { console.log('     threw: ' + e.message); } checks.push([name, ok]); };
await behaviour('after a Live conversation that said something, Retry and Edit message follow the last line, once', async () => {
  const r = await liveRun(asked(), null, TALK);
  return r.during === 0 && rows(r.box) === 1 && last(r.box).className === 'msg-actions' && r.box.children.length === 5 && r.busy === false;
});
await behaviour('the same in a chat that was empty before Live', async () => {
  const r = await liveRun([], null, TALK);
  return rows(r.box) === 1 && last(r.box).className === 'msg-actions';
});
await behaviour('a turn still in progress when Live is ended is drawn and gets the row too', async () => {
  const r = await liveRun([], null, TALK.slice(0, 2));
  return rows(r.box) === 1 && r.box.children.length === 3 && last(r.box).className === 'msg-actions';
});
await behaviour('when Live said nothing the page is left exactly as it was: nothing redrawn, no second row, an unsaved note stays', async () => {
  const note = node('div'); note.className = 'run-error';
  const r = await liveRun(asked(), (box) => { box.appendChild(note); }, []);
  return r.box.children.length === r.page.length && r.page.every((x, i) => r.box.children[i] === x) && rows(r.box) === 1;
});
await behaviour('a row that is inside a reply box counts: no second one is added', async () => {
  const r = await liveRun(asked(), (box) => { const row = last(box); box.children.pop(); last(box).appendChild(row); }, []);
  return rows(r.box) === 1 && r.box.children.length === 2;
});
await behaviour('P195: after a Live reply that follows a typed answer, the added row has no Retry', async () => {
  const r = await liveRun(asked(), null, [{ kind: 'output_text', text: 'more' }, { kind: 'turn_complete' }]);
  return rows(r.box) === 1 && last(r.box).children.map((b) => b.textContent).join() === 'Edit message';
});
await behaviour('a chat with no question gets no row', async () => {
  const r = await liveRun([], null, [{ kind: 'output_text', text: 'hi' }, { kind: 'turn_complete' }]);
  return rows(r.box) === 0 && r.box.children.length === 1;
});

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
