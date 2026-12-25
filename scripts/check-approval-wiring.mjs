import { readFileSync } from 'node:fs';

// Wiring checks for P71: src/main.js must build the Allow / Deny card with src/approval-ctl.js, and the module must stay free of the page.
// What the card does is tested by running it (check-approval-ctl.mjs); these checks only look at how the two are joined.
const main = readFileSync('src/main.js', 'utf8');
const ctl = (() => { try { return readFileSync('src/approval-ctl.js', 'utf8'); } catch (e) { return ''; } })();
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const log = readFileSync('CHANGELOG.md', 'utf8');
const unreleased = log.split(/\n## 0\.3\.0 - /)[0]; // everything since 0.3.0: Unreleased plus the 0.3.1 section (entries move there at a release)

const importLine = (src, from) => (src.match(new RegExp('import\\s*\\{([^}]*)\\}\\s*from\\s*"\\./' + from.replace('.', '\\.') + '"')) || [null, ''])[1];
const imports = (src, from, name) => new RegExp('\\b' + name + '\\b').test(importLine(src, from));
const names = (line) => line.split(',').map((s) => s.trim()).filter(Boolean).sort();
const noComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const start = main.indexOf('function approvalEl(');
const block = start >= 0 ? main.slice(start, main.indexOf('\n  }\n', start)) : '';

const checks = [
  ['main.js imports createApprovalCard from ./approval-ctl.js', imports(main, 'approval-ctl.js', 'createApprovalCard')],
  ['main.js takes nothing from ./tools-ui.js (approvalView moved to approval-ctl.js, messageParts to msgs-ui.js)', !/from\s*"\.\/tools-ui\.js"/.test(main)],
  ['approval-ctl.js imports approvalView from ./tools-ui.js', imports(ctl, 'tools-ui.js', 'approvalView')],
  ['approval-ctl.js does not touch the page or the app itself: no document, window, $(, T.invoke, console, localStorage and no innerHTML (everything comes in as an argument)', ctl.length > 0 && !/\bdocument\b|\bwindow\b|\$\(|\bT\.invoke|\bconsole\b|\blocalStorage\b|innerHTML|outerHTML|insertAdjacentHTML/.test(noComments(ctl))],
  ['approval-ctl.js asks the app with approve_tool and keeps no state outside createApprovalCard', /approve_tool/.test(ctl) && !/^(var|let|const) /m.test(noComments(ctl))],
  ['main.js: approvalEl is a one-line wrapper that builds the card from the request, the page document, T.invoke (with or without arguments) and the message box for the cursor (p172)', block.length > 0 && /^function approvalEl\(req\) \{\s*return createApprovalCard\(\{ req: req, doc: document, invoke: function \(c, a\) \{ return a === undefined \? T\.invoke\(c\) : T\.invoke\(c, a\); \}, focusInput: function \(\) \{ \$\("input"\)\.focus\(\); \} \}\);\s*$/.test(block)],
  ['main.js: none of the old card code is left (approve_tool, approval-allow, approval-deny, approval-state, approval-title, approval-note, approval-content, approval-path, approvalView)', ['approve_tool', 'approval-allow', 'approval-deny', 'approval-state', 'approval-title', 'approval-note', 'approval-content', 'approval-path', 'approvalView'].every((s) => !main.includes(s))],
  ['main.js: the run still gets approvalEl (approvalEl: approvalEl)', /approvalEl: approvalEl,/.test(main)],
  ['package.json lists check:approval-ctl and check:approval-wiring', pkg.scripts['check:approval-ctl'] === 'node scripts/check-approval-ctl.mjs' && pkg.scripts['check:approval-wiring'] === 'node scripts/check-approval-wiring.mjs'],
  ['CHANGELOG.md (changes since 0.3.0): says in Fixed that the Allow / Deny card lets you press the buttons again when sending your answer failed', /### Fixed[\s\S]*Allow[^\n]*(again|retry|try)/i.test(unreleased)],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
