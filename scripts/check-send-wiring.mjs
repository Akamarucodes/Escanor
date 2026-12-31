import { readFileSync } from 'node:fs';

// Wiring checks for P115: src/main.js hands sending a message to src/send-ctl.js, and the module stays free of the page. What the module
// does is tested by running it (check-send-ctl.mjs); these checks only look at how the two are joined.
const read = (p) => { try { return readFileSync(p, 'utf8'); } catch (e) { return ''; } };
const main = read('src/main.js');
const ctl = read('src/send-ctl.js');
const pkg = JSON.parse(read('package.json'));
const unreleased = (read('CHANGELOG.md').split('\n## 0.3.4 - ')[1] || '').split('\n## ')[0]; // the 0.3.4 section (the entry moved there from Unreleased when 0.3.4 was finished)

const importLine = (src, from) => (src.match(new RegExp('import\\s*\\{([^}]*)\\}\\s*from\\s*"\\./' + from.replace('.', '\\.') + '"')) || [null, ''])[1];
const names = (line) => line.split(',').map((s) => s.trim()).filter(Boolean).sort();

const open = main.indexOf('var sender = createSender({');
const block = open >= 0 ? main.slice(open, main.indexOf('\n  });', open) + 6) : '';
const at = (s) => main.indexOf(s);
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
const code = stripComments(ctl);

const checks = [
  ['main.js imports createSender from ./send-ctl.js', /import\s*\{\s*createSender\s*\}\s*from\s*"\.\/send-ctl\.js";/.test(main)],
  ['main.js: send is one line that hands the text to the sender', /function send\(text\) \{ return sender\.send\(text\); \}/.test(main)],
  ['main.js: a suggestion chip sends its text and keeps what is typed in the message box (P189)', /querySelectorAll\("#chips \.chip"\), function \(b\) \{ b\.addEventListener\("click", function \(\) \{ sender\.send\(b\.textContent, \{ keepDraft: true \}\); \}\); \}\);/.test(main)],
  ['main.js builds the sender after the files tray and before the form and the message box can call send', open > at('var attachCtl = createAttach({') && open < at('$("form").addEventListener("submit"')],
  ['main.js gives the sender the busy flag, the files tray, the chats, the view and the Stop button', /busy: function \(\) \{ return busy; \},\s*setBusy: function \(on\) \{ busy = on; if \(!on\) chatsCtl\.searchAgain\(\); \},/.test(block) && /attach: attachCtl,/.test(block) && /chats: chatsCtl,/.test(block) && /view: function \(\) \{ return view; \},\s*setView: function \(v\) \{ setView\(v\); \},/.test(block) && /stop: stopCtl,/.test(block)],
  ['main.js tells the sender whether Live holds the chat, for the words of a refused send (p252)', /live: function \(\) \{ return liveCtl\.state\(\) !== "off"; \},/.test(block)],
  ['main.js gives the sender the status line, the orb clear, the speech stop and the mic cancel', /\n    setStatus: setStatus,\s*clearActivity: clearOrbActivity,\s*stopSpeech: stopSpeech,\s*cancelMic: function \(\) \{ micCtl\.cancel\(\); \},/.test(block)],
  ['main.js gives the sender the message list, the shared orb state, the page and the message box', /renderMessages: function \(\) \{ renderMsgs\(\); chatsCtl\.searchAgain\(\); \},/.test(block) && /composer: \{ clear: function \(\) \{ \$\("input"\)\.value = ""; \$\("input"\)\.style\.height = "auto"; \} \},\s*doc: document,\s*msgs: \$\("msgs"\),\s*world: world,\s*makeRun:/.test(block)],
  ['main.js gives the sender the app: invoke for add_message, chat_agent, and the channel', /invoke: function \(c, a\) \{ return T\.invoke\(c, a\); \},/.test(block) && /chatAgent: function \(a\) \{ return window\.__TAURI__\.core\.invoke\("chat_agent", a\); \},/.test(block) && /channel: function \(\) \{ return new window\.__TAURI__\.core\.Channel\(\); \},/.test(block)],
  ['main.js builds the run with createRun from what the sender gives it (the reply box, its body, save and release) and the shared run parts', /makeRun: function \(r\) \{\s*return createRun\(\{\s*el: r\.el, body: r\.body, doc: document,/.test(block) && /save: r\.save, release: r\.release/.test(block) && /world: world, setStatus: setStatus, orb: orb,/.test(block) && /speech: \{ begin: function \(host\) \{ return voiceCtl\.begin\(host\); \} \}/.test(block)],
  ['main.js: none of the send code is left (chat_agent only in the sender block, no add_message, no busy = true, no createRun outside it, no msgs.push)', (main.match(/chat_agent/g) || []).length === 1 && !main.includes('add_message') && !main.includes('busy = true') && (main.match(/createRun\(/g) || []).length === 1 && !main.includes('msgs.push')],
  ['main.js takes nothing from ./attach.js and nothing from ./failure.js any more (msgs-ui.js and send-ctl.js do)', !/from\s*"\.\/attach\.js"/.test(main) && !/from\s*"\.\/failure\.js"/.test(main)],
  ['main.js: the sender puts Retry and Edit under a finished reply', /addActions: function \(el, saved\) \{ el\.appendChild\(actionRow\(document, saved \? msgActions : \{ retry: msgActions\.retry, edit: msgActions\.edit \}\)\); follow\(false\); \},/.test(block)],
  ['send-ctl.js imports only formatMessage, titleSource, buildHistory and withTypedText from ./attach.js and noChatMessage, showSaveFailure and failureReason from ./failure.js', JSON.stringify(names(importLine(ctl, 'attach.js'))) === JSON.stringify(['buildHistory', 'formatMessage', 'titleSource', 'withTypedText']) && JSON.stringify(names(importLine(ctl, 'failure.js'))) === JSON.stringify(['failureReason', 'noChatMessage', 'showSaveFailure']) && (ctl.match(/^import /gm) || []).length === 2],
  ['send-ctl.js does not touch the page: no document, window, performance, localStorage, T., setTimeout or setInterval of its own', !/\b(document|window|performance|localStorage|setTimeout|setInterval)\b/.test(code) && !/\bT\./.test(code)],
  ['send-ctl.js and main.js: still no innerHTML, outerHTML or insertAdjacentHTML', !/innerHTML|outerHTML|insertAdjacentHTML/.test(ctl + main)],
  ['send-ctl.js: a failure inside a send gives the chat back and says COULD NOT SEND, and the end of the command goes to run.complete or run.fail', /COULD NOT SEND: /.test(ctl) && /run\.complete\(wasStopped\)/.test(ctl) && /run\.fail\(err\)/.test(ctl)],
  ['CHANGELOG.md: 0.3.4 > Fixed says a failure inside Send now gives the chat back', /### Fixed/.test(unreleased) && /Send/.test(unreleased.split('### Fixed')[1] || '') && /COULD NOT SEND/.test(unreleased)],
  ['package.json lists check:send-ctl and check:send-wiring', pkg.scripts['check:send-ctl'] === 'node scripts/check-send-ctl.mjs' && pkg.scripts['check:send-wiring'] === 'node scripts/check-send-wiring.mjs'],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
