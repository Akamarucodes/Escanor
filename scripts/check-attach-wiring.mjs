import { readFileSync } from 'node:fs';

// Wiring checks for P68: src/main.js must hand the attach tray and the file picker to src/attach-ctl.js, send must use it (and must not send while a
// chosen file is still being read), and the module must stay free of the page. What the module does is tested by running it (check-attach-ctl.mjs);
// these checks only look at how the two are joined.
const main = readFileSync('src/main.js', 'utf8');
const ctl = (() => { try { return readFileSync('src/attach-ctl.js', 'utf8'); } catch (e) { return ''; } })();
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));

const importLine = (src, from) => (src.match(new RegExp('import\\s*\\{([^}]*)\\}\\s*from\\s*"\\./' + from.replace('.', '\\.') + '"')) || [null, ''])[1];
const imports = (src, from, name) => new RegExp('\\b' + name + '\\b').test(importLine(src, from));
const names = (line) => line.split(',').map((s) => s.trim()).filter(Boolean).sort();
const start = main.indexOf('/* ---- file upload');
const block = start >= 0 ? main.slice(start, start + 900) : '';
const gone = ['var pending', 'function renderTray', 'renderTray(', '$("fileInput")', '$("attach")', '$("attachTray")', 'att-x', 'attach-note', 'att-thumb', 'readAttachment', 'addPending', 'ACCEPT'];

const checks = [
  ['main.js imports createAttach from ./attach-ctl.js', imports(main, 'attach-ctl.js', 'createAttach')],
  ['main.js takes only formatMessage, splitMessage, buildHistory, chipText and titleSource from ./attach.js (reading and adding files moved to attach-ctl.js)', JSON.stringify(names(importLine(main, 'attach.js'))) === JSON.stringify(['buildHistory', 'chipText', 'formatMessage', 'splitMessage', 'titleSource'])],
  ['attach-ctl.js imports readAttachment, addPending, chipText and ACCEPT from ./attach.js', imports(ctl, 'attach.js', 'readAttachment') && imports(ctl, 'attach.js', 'addPending') && imports(ctl, 'attach.js', 'chipText') && imports(ctl, 'attach.js', 'ACCEPT')],
  ['attach-ctl.js does not touch the page or the app itself: no document, window, $(, T.invoke, console, localStorage and no innerHTML (everything comes in as an argument)', ctl.length > 0 && !/\bdocument\b|\bwindow\b|\$\(|\bT\.invoke|\bconsole\b|\blocalStorage\b|innerHTML|outerHTML|insertAdjacentHTML/.test(ctl.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, ''))],
  ['main.js: the controller is built in the file upload section', block.length > 200 && /var attachCtl = createAttach\(\{/.test(block)],
  ['main.js: the controller gets the page document, #attachTray, #fileInput and #attach', /doc: document, tray: \$\("attachTray"\), fileInput: \$\("fileInput"\), button: \$\("attach"\),/.test(block)],
  ['main.js: the controller gets the shared busy lock (to read), the cursor for the message box, loadImage and a log', /busy: function \(\) \{ return busy; \},\s*focusInput: function \(\) \{ \$\("input"\)\.focus\(\); \},\s*loadImage: loadImage,\s*log: function \(m, e\) \{ console\.error\(m, e\); \}/.test(block)],
  ['main.js: none of the old tray and picker code is left (' + gone.join(', ') + ')', gone.every((s) => !main.includes(s))],
  ['main.js: send stops while an answer is being made or a chosen file is still being read, before it takes anything', /function send\(text\) \{\s*text = \(text \|\| ""\)\.trim\(\);\s*if \(busy \|\| !attachCtl\.ready\(\)\) return;\s*var atts = attachCtl\.list\(\);\s*if \(!text && !atts\.length\) return;/.test(main)],
  ['main.js: send hands the files over with attachCtl.take() after the title and the message text are made, and nowhere else', /titleSource\(text, atts\);[^\n]*formatMessage\(text, atts\);\s*attachCtl\.take\(\);/.test(main) && (main.match(/attachCtl\.take\(\)/g) || []).length === 1],
  ['main.js: the controller is asked about the files only through ready, list and take', (main.match(/attachCtl\.(\w+)/g) || []).every((s) => ['attachCtl.ready', 'attachCtl.list', 'attachCtl.take'].includes(s))],
  ['package.json lists check:attach-ctl and check:attach-wiring', pkg.scripts['check:attach-ctl'] === 'node scripts/check-attach-ctl.mjs' && pkg.scripts['check:attach-wiring'] === 'node scripts/check-attach-wiring.mjs'],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
