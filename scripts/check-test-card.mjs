import { readFileSync } from 'node:fs';

// The run-tests card (p112) shows the text of every test file. The rules are tested where they live: the text of the card in Rust (reader.rs test_card_tests, backend.rs
// details test) and what the card says around it in check-tools-ui.mjs. This check keeps the pieces connected and the documents telling the same story.
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const backend = read('src-tauri/src/backend.rs');
const reader = read('src-tauri/src/reader.rs');
const readme = read('README.md');
const security = read('SECURITY.md');
const log = read('CHANGELOG.md');
const pkg = read('package.json');

const realImpl = (backend.split('impl Backend for RealBackend')[1] || '').split('\n}\n')[0];
const details = (realImpl.split('fn details(')[1] || '').split('\n    }\n')[0];
const beforeTests = (text) => text.split(/\n#\[cfg\(test\)\]\nmod /)[0];
const code = beforeTests(reader);
const unreleased = (log.split('\n## 0.3.4 - ')[1] || '').split('\n## ')[0]; // the 0.3.4 section (the entry moved there from Unreleased when 0.3.4 was finished)
const changed = (unreleased.split('### Changed')[1] || '').split('### ')[0];
const entry = changed.split('\n').find((l) => /run-tests card/i.test(l) && /text/i.test(l)) || '';
const row = readme.split('\n').find((l) => l.startsWith('| Allow cards')) || '';
const secLine = security.split('\n').find((l) => l.startsWith('- **The run-tests card shows')) || '';

const checks = [
  ['reader.rs defines describe_test_run and the 64,000-byte limit of the text on one card', /pub fn describe_test_run\(/.test(code) && /pub const TEST_CARD_BYTES: usize = 64_000;/.test(code)],
  ['reader.rs: describe_test_run reads each file through read_file_page (the same path rules, no links, text only), never by a plain open', /read_file_page\(/.test((code.split('pub fn describe_test_run(')[1] || '').split('\n}\n')[0])],
  ['reader.rs: invisible and direction-changing characters are shown as code points (is_invisible_or_direction)', /is_invisible_or_direction/.test(code)],
  ['backend.rs: the run_tests details come from describe_test_run in this chat\'s folder', /ToolCall::RunTests => list_test_files\(&self\.sandbox_root\)\.ok\(\)\.map\(\|files\| describe_test_run\(&self\.sandbox_root, &files\)\)/.test(details)],
  ['README.md: the Allow cards row says the run-tests card shows the text of each test file and that cut-off text is marked', /text of (each|every) test file/i.test(row) && /(cut off|not shown)/i.test(row)],
  ['SECURITY.md: the run-tests line says the card shows the text of each test file, which marks are used for cut-off or missing text, and that files the tests import are not shown', /text of (each|every) (`\*\.test\.js` )?(test )?file/i.test(secLine) && /16,000 bytes/.test(secLine) && /64,000 bytes/.test(secLine) && /import/i.test(secLine) && /not shown/i.test(secLine)],
  ['SECURITY.md: the old limit "shows file names and sizes, not what is inside the files" is gone', !/shows file names and sizes, not what is inside/.test(security)],
  ['CHANGELOG.md (0.3.4, Changed): says the run-tests card shows the text of every test file, with the 16,000 and 64,000 byte limits and a first line that says when not all text is shown', entry !== '' && /16,000/.test(entry) && /64,000/.test(entry) && /(not all|cut off)/i.test(entry)],
  ['CHANGELOG.md: the entry says files that the tests import are not shown and that invisible characters are shown as code points', /import/i.test(entry) && /(code points?|U\+)/i.test(entry)],
  ['package.json lists check:test-card', /"check:test-card":\s*"node scripts\/check-test-card\.mjs"/.test(pkg)],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
