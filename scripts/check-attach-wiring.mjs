import { readFileSync } from 'node:fs';

// Wiring checks for P68: src/main.js must hand the attach tray and the file picker to src/attach-ctl.js, send must use it (and must not send while a
// chosen file is still being read), and the module must stay free of the page. What the module does is tested by running it (check-attach-ctl.mjs);
// these checks only look at how the two are joined.
const main = readFileSync('src/main.js', 'utf8');
const msgsUi = (() => { try { return readFileSync('src/msgs-ui.js', 'utf8'); } catch (e) { return ''; } })();
const sendCtl = (() => { try { return readFileSync('src/send-ctl.js', 'utf8'); } catch (e) { return ''; } })();
const ctl = (() => { try { return readFileSync('src/attach-ctl.js', 'utf8'); } catch (e) { return ''; } })();
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const conf = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'));
const css = readFileSync('src/styles.css', 'utf8');

const importLine = (src, from) => (src.match(new RegExp('import\\s*\\{([^}]*)\\}\\s*from\\s*"\\./' + from.replace('.', '\\.') + '"')) || [null, ''])[1];
const imports = (src, from, name) => new RegExp('\\b' + name + '\\b').test(importLine(src, from));
const names = (line) => line.split(',').map((s) => s.trim()).filter(Boolean).sort();
const start = main.indexOf('/* ---- file upload');
const block = start >= 0 ? main.slice(start, start + 900) : '';
const gone = ['var pending', 'function renderTray', 'renderTray(', 'att-x', 'attach-note', 'att-thumb', 'readAttachment', 'addPending', 'ACCEPT'];

const checks = [
  ['main.js imports createAttach from ./attach-ctl.js', imports(main, 'attach-ctl.js', 'createAttach')],
  ['main.js takes nothing from ./attach.js (reading and adding files moved to attach-ctl.js, sending to send-ctl.js, which takes formatMessage, buildHistory, titleSource and withTypedText, and drawing messages to msgs-ui.js, which takes splitMessage and chipText)', !/from\s*"\.\/attach\.js"/.test(main) && JSON.stringify(names(importLine(sendCtl, 'attach.js'))) === JSON.stringify(['buildHistory', 'formatMessage', 'titleSource', 'withTypedText']) && JSON.stringify(names(importLine(msgsUi, 'attach.js'))) === JSON.stringify(['chipText', 'splitMessage'])],
  ['attach-ctl.js imports readAttachment, addPending, chipText and ACCEPT from ./attach.js', imports(ctl, 'attach.js', 'readAttachment') && imports(ctl, 'attach.js', 'addPending') && imports(ctl, 'attach.js', 'chipText') && imports(ctl, 'attach.js', 'ACCEPT')],
  ['attach-ctl.js does not touch the page or the app itself: no document, window, $(, T.invoke, console, localStorage and no innerHTML (everything comes in as an argument)', ctl.length > 0 && !/\bdocument\b|\bwindow\b|\$\(|\bT\.invoke|\bconsole\b|\blocalStorage\b|innerHTML|outerHTML|insertAdjacentHTML/.test(ctl.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, ''))],
  ['main.js: the controller is built in the file upload section', block.length > 200 && /var attachCtl = createAttach\(\{/.test(block)],
  ['main.js: the controller gets the page document, #attachTray, #fileInput and #attach', /doc: document, tray: \$\("attachTray"\), fileInput: \$\("fileInput"\), button: \$\("attach"\),/.test(block)],
  ['main.js: the controller gets the shared busy lock (to read), the cursor for the message box, loadImage and a log', /busy: function \(\) \{ return busy; \},\s*focusInput: function \(\) \{ \$\("input"\)\.focus\(\); \},\s*loadImage: loadImage,\s*log: function \(m, e\) \{ console\.error\(m, e\); \}/.test(block)],
  ['main.js: none of the old tray and picker code is left (' + gone.join(', ') + ')', gone.every((s) => !main.includes(s))],
  ['send-ctl.js: send stops while an answer is being made or a chosen file is still being read, before it takes anything (tested in check-send-ctl.mjs)', /function send\(text, opts\) \{\s*text = \(text \|\| ""\)\.trim\(\);\s*if \(o\.busy\(\) \|\| !o\.attach\.ready\(\)\) return;\s*var keepDraft = !!opts && opts\.keepDraft === true;\s*var atts = keepDraft \? \[\] : o\.attach\.list\(\);\s*if \(!text && !atts\.length\) return;/.test(sendCtl)],
  ['send-ctl.js: send hands the files over with attach.take() after the title and the message text are made, and nowhere else', /titleSource\(text, atts\);[^\n]*formatMessage\(text, atts\);\s*if \(!keepDraft\) o\.attach\.take\(\);/.test(sendCtl) && (sendCtl.match(/o\.attach\.take\(\)/g) || []).length === 1 && /attach: attachCtl,/.test(main)],
  ['send-ctl.js: the controller is asked about the files only through ready, list and take, and main.js asks it nothing itself', JSON.stringify([...new Set(sendCtl.match(/o\.attach\.(\w+)/g) || [])].sort()) === JSON.stringify(['o.attach.list', 'o.attach.ready', 'o.attach.take']) && !/attachCtl\./.test(main)],
  ['P240: the app window leaves dropped files to the page (dragDropEnabled false; with the native handler on, the page gets no drop)', (conf.app.windows.find((w) => w.label === 'main') || {}).dragDropEnabled === false],
  ['P240: main.js gives the controller the page, the message box, the hint element, the dialog test, the chat view, a rename and timers', /page: document, input: \$\("input"\), zone: \$\("app"\),\s*blocked: function \(\) \{ return settingsModal\.isOpen\(\) \|\| \$\("app"\)\.inert === true; \},\s*show: function \(\) \{ if \(view !== "chat"\) setView\("chat"\); \},\s*rename: function \(f, name\) \{ return new File\(\[f\], name, \{ type: f\.type \}\); \},\s*later: function \(fn, ms\) \{ return setTimeout\(fn, ms\); \}, cancel: function \(id\) \{ clearTimeout\(id\); \}/.test(main)],
  ['P240: the drop hint has a style', /\.app\.dropping \.composer-wrap::before \{[^}]*content: "Drop to attach"/.test(css)],
  ['package.json lists check:attach-ctl and check:attach-wiring', pkg.scripts['check:attach-ctl'] === 'node scripts/check-attach-ctl.mjs' && pkg.scripts['check:attach-wiring'] === 'node scripts/check-attach-wiring.mjs'],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
