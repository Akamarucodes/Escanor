import { readFileSync } from 'node:fs';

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
  ['main.js: while live, the chat is locked with the same busy flag a reply uses, and the chat it works in is the current one', /busy: function \(\) \{ return busy; \},/.test(block) && /lock: function \(on\) \{ busy = on; \},/.test(block) && /chat: function \(\) \{ return chatsCtl\.current\(\); \},/.test(block)],
  ['main.js: what is said goes into the open chat through createLiveChat (which keeps it with add_message), and the list is redrawn with renderMsgs', /import \{ createLiveChat \} from "\.\/live-chat\.js";/.test(main) && /var liveChat = createLiveChat\(\{ chats: chatsCtl, invoke: function \(c, a\) \{ return T\.invoke\(c, a\); \}, render: function \(\) \{ renderMsgs\(\); \}, setStatus: setStatus,/.test(main) && /addMessage: function \(chatId, msg\) \{ liveChat\.add\(chatId, msg\); \},/.test(block) && /autoTitle: function \(c, text\) \{ chatsCtl\.autoTitle\(c, text\); \},/.test(block)],
  ['main.js: starting live stops speech and a mic take', /stopSpeech: stopSpeech,/.test(block) && /cancelMic: function \(\) \{ micCtl\.cancel\(\); \},/.test(block)],
  ['main.js: the Live button toggles it', /\$\("live"\)\.addEventListener\("click", function \(\) \{ liveCtl\.toggle\(\); \}\);/.test(main)],
  ['live-ctl.js, live-play.js, live-audio.js and live-chat.js do not touch the page, storage, audio or timers of their own', ['src/live-ctl.js', 'src/live-play.js', 'src/live-audio.js', 'src/live-chat.js'].every((f) => noPage(strip(read(f))))],
  ['README, What leaves your Mac: says Live mode streams the microphone audio to Google while it is on', /Live[^\n]*(streams?|sends?)[^\n]*(microphone|voice|audio)[^\n]*Google/i.test(leaves)],
  ['README, What leaves your Mac: the line that the recording stays on the Mac is limited to outside Live mode', /outside Live[^\n]*recording[^\n]*(stays on your Mac|does not leave)/i.test(leaves)],
  ['README says Live mode is off at every start and that headphones keep Escanor from hearing itself', /Live[^\n]*off at every start/i.test(readme) && /headphones/i.test(readme)],
  ['SECURITY.md, Known limits: Live voice streams the microphone to Google, with the unpaid-tier warning, off at every start', /\*\*Live voice streams your microphone to Google\.\*\*[^\n]*while it is on[^\n]*(unpaid|free)[^\n]*off at every start/i.test(security)],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
