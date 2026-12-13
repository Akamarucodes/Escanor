import { readFileSync } from 'node:fs';
import { savedEvidence, messageParts, testView } from '../src/tools-ui.js';

const main = readFileSync('src/main.js', 'utf8');
const msgsUi = (() => { try { return readFileSync('src/msgs-ui.js', 'utf8'); } catch (e) { return ''; } })();
const sendCtl = (() => { try { return readFileSync('src/send-ctl.js', 'utf8'); } catch (e) { return ''; } })();
const run = (() => { try { return readFileSync('src/run-ctl.js', 'utf8'); } catch (e) { return ''; } })();
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const view = testView({ passed: true, output: 'ok 1', truncated: false });
const rows = { rows: [1, 2] };

const checks = [
  ['savedEvidence: no evidence and no test result saves nothing', savedEvidence(null, []) === null],
  ['savedEvidence: evidence alone is saved unchanged', savedEvidence(rows, []) === rows],
  ['savedEvidence: a test result alone is saved as { tests: [view] }', JSON.stringify(savedEvidence(null, [view])) === JSON.stringify({ tests: [view] })],
  ['savedEvidence: evidence and a test result are saved together and the evidence object is not changed', (() => { const o = savedEvidence(rows, [view]); return o.rows === rows.rows && o.tests.length === 1 && rows.tests === undefined; })()],
  ['messageParts: nothing saved gives no evidence and no test results', (() => { const p = messageParts(null); return p.evidence === null && p.tests.length === 0; })()],
  ['messageParts: a saved test-only record gives test results and no evidence card', (() => { const p = messageParts({ tests: [view] }); return p.evidence === null && p.tests.length === 1; })()],
  ['messageParts: an old saved evidence record still gives the evidence card', (() => { const p = messageParts(rows); return p.evidence === rows && p.tests.length === 0; })()],
  ['messageParts: a record with both gives both', (() => { const p = messageParts(savedEvidence(rows, [view])); return p.evidence !== null && p.tests.length === 1; })()],
  ['savedEvidence (P92): a reply cut off with nothing else is saved as { cut: "failed" }', JSON.stringify(savedEvidence(null, [], 'failed')) === '{"cut":"failed"}'],
  ['savedEvidence (P92): the cut mark is kept next to the evidence and the test results, and the evidence object is not changed', (() => { const o = savedEvidence(rows, [view], 'failed'); return o.rows === rows.rows && o.tests.length === 1 && o.cut === 'failed' && rows.cut === undefined; })()],
  ['messageParts (P92): a cut off reply gives the note that says it is incomplete and why', messageParts({ cut: 'failed' }).note === 'Incomplete reply: the run stopped with an error.'],
  ['messageParts (P93): a reply the user stopped gives the note that says so', messageParts({ cut: 'stopped' }).note === 'Incomplete reply: you stopped it.'],
  ['messageParts (P92): a finished reply, an old record and an unknown cut value give no note', [null, rows, { tests: [view] }, { cut: 'other' }, { cut: 'toString' }, { cut: 5 }].every((ev) => messageParts(ev).note === '')],
  ['msgs-ui.js (P92): drawMessages puts the note under a saved reply that has one, as text', /bits\.note\) \{[\s\S]{0,200}className = "cut-note"[\s\S]{0,100}textContent = bits\.note[\s\S]{0,100}appendChild/.test(msgsUi)],
  ['styles.css (P92): the note has its style', readFileSync('src/styles.css', 'utf8').includes('.cut-note {')],
  ['CHANGELOG.md (changes since 0.3.0): says that a cut off reply is now saved and marked incomplete', /cut off[^\n]*saved[^\n]*incomplete/i.test(readFileSync('CHANGELOG.md', 'utf8').split(/\n## 0\.3\.0 - /)[0])],
  ['msgs-ui.js imports messageParts and run-ctl.js imports savedEvidence from ./tools-ui.js', /import \{[^}]*\bmessageParts\b[^}]*\} from "\.\/tools-ui\.js"/.test(msgsUi) && /import \{[^}]*\bsavedEvidence\b[^}]*\} from "\.\/tools-ui\.js"/.test(run)],
  ['run-ctl.js: a finished run_tests keeps its view in a list for this answer', /testViews = \[\]/.test(run) && /testViews\.push\(/.test(run)],
  ['run-ctl.js builds the saved evidence once with savedEvidence(evidence, testViews, cut) and send-ctl.js sends that same msg.ev to add_message', (run.match(/savedEvidence\(evidence, testViews, cut\)/g) || []).length === 1 && /ev: msg\.ev/.test(sendCtl)],
  ['msgs-ui.js: drawMessages draws the saved test results before the answer text and the evidence card from messageParts', /messageParts\(m\.ev\)[\s\S]{0,400}testResultEl\([\s\S]{0,400}renderMarkdown\(p, m\.t\)[\s\S]{0,300}bits\.evidence/.test(msgsUi)],
  ['main.js: still no innerHTML, outerHTML or insertAdjacentHTML', !/innerHTML|outerHTML|insertAdjacentHTML/.test(main)],
  ['package.json: check:saved-tests script', pkg.scripts['check:saved-tests'] === 'node scripts/check-saved-tests.mjs'],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
