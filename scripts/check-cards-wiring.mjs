import { readFileSync } from 'node:fs';

// Wiring checks for P72: src/main.js must draw the tool chip, the test result box and the evidence card with src/cards-ui.js, and the module must stay free of the page.
// What the cards look like is tested by running them (check-cards-ui.mjs); these checks only look at how the two are joined.
const main = readFileSync('src/main.js', 'utf8');
const ui = (() => { try { return readFileSync('src/cards-ui.js', 'utf8'); } catch (e) { return ''; } })();
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const log = readFileSync('CHANGELOG.md', 'utf8');
const unreleased = log.split(/\n## 0\.3\.0 - /)[0]; // everything since 0.3.0: Unreleased plus the 0.3.1 section (entries move there at a release)
const importLine = (src, from) => (src.match(new RegExp('import\\s*\\{([^}]*)\\}\\s*from\\s*"\\./' + from.replace('.', '\\.') + '"')) || [null, ''])[1];
const names = (line) => line.split(',').map((s) => s.trim()).filter(Boolean).sort();
const noComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

const checks = [
  ['main.js imports addReplyNote, chipCard, evidenceCard and testResultCard from ./cards-ui.js', JSON.stringify(names(importLine(main, 'cards-ui.js'))) === JSON.stringify(['addReplyNote', 'chipCard', 'evidenceCard', 'testResultCard'])],
  ['main.js: chipEl(label, done) is a one-line wrapper around chipCard(document, label, done)', /^  function chipEl\(label, done\) \{ return chipCard\(document, label, done\); \}$/m.test(main)],
  ['main.js: testResultEl(v) is a one-line wrapper around testResultCard(document, v)', /^  function testResultEl\(v\) \{ return testResultCard\(document, v\); \}$/m.test(main)],
  ['main.js: evidenceEl(ev) is a one-line wrapper around evidenceCard(document, ev)', /^  function evidenceEl\(ev\) \{ return evidenceCard\(document, ev\); \}$/m.test(main)],
  ['main.js: none of the old card code is left (tool done, dot, test-result, test-head, test-output, test-note, ev-row, ev-meta, ev-details, Full evidence file)', ['"tool" + (done', 'className = "dot"', 'test-result', 'test-head', 'test-output', 'test-note', 'ev-row', 'ev-meta', 'ev-details', 'Full evidence file'].every((s) => !main.includes(s))],
  ['main.js: the run still gets chipEl, testResultEl and evidenceEl', /chipEl: chipEl, testResultEl: testResultEl, evidenceEl: evidenceEl,/.test(main)],
  ['cards-ui.js does not touch the page: no document, window, $(, console, localStorage and no innerHTML (the document comes in as an argument)', ui.length > 0 && !/\bdocument\b|\bwindow\b|\$\(|\bconsole\b|\blocalStorage\b|innerHTML|outerHTML|insertAdjacentHTML/.test(noComments(ui))],
  ['cards-ui.js exports addReplyNote, chipCard, testResultCard and evidenceCard and keeps no state of its own', ['addReplyNote', 'chipCard', 'testResultCard', 'evidenceCard'].every((n) => new RegExp('export function ' + n + '\\(').test(ui)) && !/^(var|let|const) /m.test(noComments(ui))],
  ['package.json lists check:cards-ui and check:cards-wiring', pkg.scripts['check:cards-ui'] === 'node scripts/check-cards-ui.mjs' && pkg.scripts['check:cards-wiring'] === 'node scripts/check-cards-wiring.mjs'],
  ['CHANGELOG.md (changes since 0.3.0): says in Fixed that a damaged evidence card no longer stops saved chats from being drawn at startup', /### Fixed[\s\S]*evidence[^\n]*(damaged|malformed|broken)[^\n]*(start|open|draw)/i.test(unreleased)],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
