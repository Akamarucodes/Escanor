import { readFileSync } from 'node:fs';

// Wiring checks for P60: src/main.js must hand the chat list (the chats, the tabs, the history list) to src/chats-ctl.js, and the module must
// stay free of the page. What the module does is tested by running it (check-chats-ctl.mjs); these checks only look at how the two are joined.
const main = readFileSync('src/main.js', 'utf8');
const sendCtl = (() => { try { return readFileSync('src/send-ctl.js', 'utf8'); } catch (e) { return ''; } })();
const ctl = (() => { try { return readFileSync('src/chats-ctl.js', 'utf8'); } catch (e) { return ''; } })();
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));

const importLine = (src, from) => (src.match(new RegExp('import\\s*\\{([^}]*)\\}\\s*from\\s*"\\./' + from.replace('.', '\\.') + '"')) || [null, ''])[1];
const imports = (src, from, name) => new RegExp('\\b' + name + '\\b').test(importLine(src, from));
// the code of a module without its comments, so the words in the header do not count
const code = ctl.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
// the part of main.js that builds the controller
const start = main.indexOf('/* ================= Chats:');
const block = start >= 0 ? main.slice(start, start + 1400) : '';
const gone = ['byId', 'persistTabs', 'confirmingDelete', 'deleteChat', 'function renderRail', 'function renderTabs', 'function refresh', 'function openChat', 'function closeTab', 'function newChat',
  '"set_tabs"', '"create_chat"', '"delete_chat"', '"rename_chat"', '"load_state"', 'hist-confirm', 'hist-del'];

const checks = [
  ['main.js imports createChats from ./chats-ctl.js', imports(main, 'chats-ctl.js', 'createChats')],
  ['main.js no longer imports afterDelete (chats-ctl.js does) and takes nothing from ./failure.js any more (send-ctl.js does, since P115)', !/chat-state\.js/.test(main) && !/from\s*"\.\/failure\.js"/.test(main)],
  ['chats-ctl.js imports afterDelete from ./chat-state.js and startupFailure and newChatFailure from ./failure.js', imports(ctl, 'chat-state.js', 'afterDelete') && imports(ctl, 'failure.js', 'startupFailure') && imports(ctl, 'failure.js', 'newChatFailure')],
  ['chats-ctl.js does not touch the page or the app itself: no document, window, $(, T.invoke, console, localStorage and no innerHTML (everything comes in as an argument)', ctl.length > 0 && !/\bdocument\b|\bwindow\b|\$\(|\bT\.invoke|\bconsole\b|\blocalStorage\b|innerHTML|outerHTML|insertAdjacentHTML/.test(code)],
  ['main.js: the controller is built in its own banner section', block.length > 200 && /var chatsCtl = createChats\(\{/.test(block)],
  ['main.js: the controller gets the app invoke, the page document, #history and #tabbar', /invoke: function \(c, a\) \{ return a === undefined \? T\.invoke\(c\) : T\.invoke\(c, a\); \},\s*doc: document, history: \$\("history"\), tabbar: \$\("tabbar"\),/.test(block)],
  ['main.js: the controller gets the shared busy lock (to read and to set), the view, setView, renderMsgs, the sidebar closer, the cursor, the status line and a log',
    /busy: function \(\) \{ return busy; \},\s*setBusy: function \(on\) \{ busy = on; \},\s*view: function \(\) \{ return view; \},\s*setView: function \(v\) \{ setView\(v\); \},\s*renderMessages: function \(\) \{ renderMsgs\(\); \},\s*closeRail: function \(\) \{ \$\("app"\)\.classList\.remove\("open"\); \},\s*focusInput: function \(\) \{ \$\("input"\)\.focus\(\); \},\s*setStatus: setStatus,\s*log: function \(m, e\) \{ console\.error\(m, e\); \}/.test(block)],
  ['main.js: the controller can stop speech, so a reply is not read aloud over another chat (P200)', /log: function \(m, e\) \{ console\.error\(m, e\); \},\s*stopSpeech: stopSpeech\s*\}\);/.test(block)],
  ['main.js: setView redraws the history list and the tabs through the controller (the controller relies on that after openChat and newChat)', /function setView\(v\) \{[\s\S]{0,700}chatsCtl\.renderRail\(\); chatsCtl\.renderTabs\(\);/.test(main)],
  ['main.js: none of the old chat list code is left (' + gone.join(', ') + ')', gone.every((s) => !main.includes(s))],
  ['main.js: the chats and tabs are no longer kept in main.js (no chats, open or active variables)', !/\bvar chats\b|\bvar open\b|\bactive = /.test(main) && /var busy = false, view = "chat";/.test(main)],
  ['main.js: the message list and send ask the controller for the active chat', /function renderMsgs\(keepEditor\) \{\s*var c = chatsCtl\.current\(\), box = \$\("msgs"\)/.test(main) && /var c = o\.chats\.current\(\);\s*if \(!c\) \{ o\.setStatus\(noChatMessage\(\)\); return; \}/.test(sendCtl) && /chats: chatsCtl,/.test(main)],
  ['send-ctl.js: the first message names a new chat through chats.autoTitle(c, title) (main.js hands over chatsCtl)', /titleSource\(text, atts\);[^\n]*o\.attach\.take\(\);\s*o\.chats\.autoTitle\(c, title\);/.test(sendCtl) && /chats: chatsCtl,/.test(main)],
  ['main.js: Escape puts a "Delete this chat?" row back through the controller, after the Settings check', /ev\.key === "Escape" && settingsModal\.isOpen\(\)[\s\S]{0,120}else if \(ev\.key === "Escape" && chatsCtl\.isConfirming\(\)\) \{ chatsCtl\.cancelConfirm\(\); \}/.test(main)],
  ['main.js: the New chat button makes a chat through the controller and then closes the sidebar', /\$\("newChat"\)\.addEventListener\("click", function \(\) \{ chatsCtl\.newChat\(\); \$\("app"\)\.classList\.remove\("open"\); \}\);/.test(main)],
  ['main.js: the saved chats are loaded once, by chatsCtl.load()', (main.match(/chatsCtl\.load\(\)/g) || []).length === 1],
  ['main.js: right after the saved chats are loaded, and nowhere else, chatsCtl.startFresh() opens the new chat the app starts in (P63)', /chatsCtl\.load\(\)\s*\.then\(function \(\) \{ return chatsCtl\.startFresh\(\); \}\)/.test(main) && (main.match(/chatsCtl\.startFresh\(\)/g) || []).length === 1],
  ['P214: main.js hands the controller the search box, and the page has it above the history list',
    /search: \$\("histSearch"\)/.test(block) && /<input[^>]*id="histSearch"[^>]*type="search"[^>]*aria-label="Search chats"[\s\S]{0,200}<ul class="history" id="history">/.test(readFileSync('src/index.html', 'utf8'))],
  ['P214: the search box is hidden with the history list when the sidebar is shrunk', /\.app\.rail-collapsed \.hist-search[^{]*\{[^}]*visibility: hidden/.test(readFileSync('src/styles.css', 'utf8'))],
  ['package.json lists check:chats-ctl and check:chats-wiring', pkg.scripts['check:chats-ctl'] === 'node scripts/check-chats-ctl.mjs' && pkg.scripts['check:chats-wiring'] === 'node scripts/check-chats-wiring.mjs'],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
