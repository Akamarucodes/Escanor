import { readFileSync } from 'node:fs';

// Wiring checks for P116: src/main.js hands drawing the chat's messages to src/msgs-ui.js and keeps only the parts that touch the page around
// the list. What the module draws is tested by running it (check-msgs-ui.mjs); these checks only look at how the two are joined.
const read = (p) => { try { return readFileSync(p, 'utf8'); } catch (e) { return ''; } };
const main = read('src/main.js');
const ui = read('src/msgs-ui.js');
const pkg = JSON.parse(read('package.json'));

const importLine = (src, from) => (src.match(new RegExp('import\\s*\\{([^}]*)\\}\\s*from\\s*"\\./' + from.replace('.', '\\.') + '"')) || [null, ''])[1];
const names = (line) => line.split(',').map((s) => s.trim()).filter(Boolean).sort();
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
const code = stripComments(ui);
const start = main.indexOf('function renderMsgs(keepEditor) {');
const render = start >= 0 ? main.slice(start, main.indexOf('\n  }\n', start) + 4) : '';

/* P199: run main.js's own copy functions with a clipboard that works and then one that refuses */
const source = (main.match(/ {2}function copyText\(text\) \{[\s\S]*?\n {2}msgActions\.copy = [^\n]*/) || [''])[0];
const copying = [];
if (source) {
  let refuse = false, chat = { msgs: [{ r: 'u', t: 'one' }, { r: 'b', t: 'two' }] };
  const clip = { clipboard: { writeText: (t) => { if (refuse) return Promise.reject(new Error('no')); copying.push(t); return Promise.resolve(); } } };
  const made = new Function('navigator', 'chatsCtl', 'setStatus', 'console', 'var msgActions = {};\n' + source + '\nreturn { copyText: copyText, last: msgActions.copy };')(clip, { current: () => chat }, (t) => copying.push(t), { error() {} });
  copying.push(await made.copyText('two'));
  refuse = true; copying.push(await made.copyText('x'));
  refuse = false; await made.last();
  chat = { msgs: [{ r: 'u', t: 'one' }] }; copying.push(made.last());
}

const checks = [
  ['main.js imports drawMessages from ./msgs-ui.js', /import\s*\{\s*drawMessages, actionRow, openEditor, markReading\s*\}\s*from\s*"\.\/msgs-ui\.js";/.test(main)],
  ['main.js: renderMsgs asks the controller for the open chat, draws its messages with drawMessages, then toggles the chatting class and scrolls to the end (P236: a Live line only if the reader is there)', /function renderMsgs\(keepEditor\) \{\s*var c = chatsCtl\.current\(\), box = \$\("msgs"\);\s*drawMessages\(\{/.test(render) && /\$\("viewChat"\)\.classList\.toggle\("chatting", c\.msgs\.length > 0\);[\s\S]*?if \(keepEditor === true\) follow\(false\); else \$\("scroll"\)\.scrollTop = \$\("scroll"\)\.scrollHeight;/.test(render)],
  ['main.js: drawMessages gets the page, the box, the messages, the three card makers and renderMarkdown', /drawMessages\(\{ doc: document, box: box, msgs: c\.msgs, chipEl: chipEl, testResultEl: testResultEl, evidenceEl: evidenceEl, renderMarkdown: renderMarkdown, actions: busy \? null : msgActions, keepEditor: keepEditor === true, tools: msgTools \}\);/.test(render)],
  ['main.js (P199): the icons under a message copy through copyText and use the same Retry and Edit message as the row under the reply', /var msgTools = \{ copy: copyText, retry: msgActions\.retry, edit: editLast \};/.test(main)],
  ['main.js (P199): copyText puts the text on the clipboard and says so when it cannot; the row under the reply copies the last reply only', copying.join() === 'two,true,COULD NOT COPY,false,two,false'],
  ['main.js: the two actions ask the sender to retry and open the editor, which sends through sender.edit', /var msgActions = \{ retry: function \(\) \{ sender\.retry\(\); toBox\(\); \}, edit: editLast \};/.test(main) && /openEditor\(\{ doc: document, box: \$\("msgs"\), msgs: c\.msgs, isSendKey: isSendKey, send: function \(t\) \{ if \(busy\) \{ setStatus\("END LIVE FIRST, THEN SEND THE EDIT"\); return; \} sender\.edit\(t\); toBox\(\); \}, cancel: closeEditor, stale: function \(\) \{ setStatus\("NOT SENT: A NEWER QUESTION IS IN THE CHAT\. COPY YOUR TEXT, THEN CANCEL"\); \} \}\);/.test(main)],
  ['main.js: none of the drawing code is left (no msg user, att-chip, att-text, msg-img or cut-note in main.js)', !/msg user|att-chip|att-text|msg-img|cut-note|splitMessage|chipText|messageParts/.test(main)],
  ['main.js takes nothing from ./attach.js and nothing from ./tools-ui.js any more', !/from\s*"\.\/attach\.js"/.test(main) && !/from\s*"\.\/tools-ui\.js"/.test(main)],
  ['msgs-ui.js imports only splitMessage and chipText from ./attach.js and messageParts from ./tools-ui.js', JSON.stringify(names(importLine(ui, 'attach.js'))) === JSON.stringify(['chipText', 'splitMessage']) && JSON.stringify(names(importLine(ui, 'tools-ui.js'))) === JSON.stringify(['messageParts']) && (ui.match(/^import /gm) || []).length === 2],
  ['msgs-ui.js does not touch the page by itself: no document, window, localStorage, performance or $( and no innerHTML, outerHTML or insertAdjacentHTML', !/\b(document|window|localStorage|performance)\b|\$\(/.test(code) && !/innerHTML|outerHTML|insertAdjacentHTML/.test(code)],
  ['msgs-ui.js writes the user text and the cut-off note as text (textContent), never as markup', /el\.textContent = m\.t;/.test(ui) && /cn\.textContent = bits\.note;/.test(ui)],
  ['package.json lists check:msgs-ui and check:msgs-wiring', pkg.scripts['check:msgs-ui'] === 'node scripts/check-msgs-ui.mjs' && pkg.scripts['check:msgs-wiring'] === 'node scripts/check-msgs-wiring.mjs'],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
