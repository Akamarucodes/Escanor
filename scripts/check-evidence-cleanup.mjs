import { readFileSync } from 'node:fs';

// Evidence cleanup (p107). The rule itself is tested in Rust (rea.rs, cleanup_tests): every run deletes REA's own output file
// (analysis-<number>.stdout.json), a run that fails, is stopped or times out leaves no files, and a sweep at start-up deletes the output files
// that older versions left behind. This check keeps the start-up call wired and the documents telling the same story.
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const lib = read('src-tauri/src/lib.rs');
const rea = read('src-tauri/src/rea.rs');
const readme = read('README.md');
const log = read('CHANGELOG.md');
const pkg = read('package.json');

const unreleased = (log.split('\n## Unreleased')[1] || '').split('\n## ')[0];
const changed = (unreleased.split('### Changed')[1] || '').split('### ')[0];
const row = (readme.split('\n').find((l) => l.startsWith('| Chats, facts, saved analyses')) || '');
const setup = (lib.split('.setup(|app|')[1] || '').split('.invoke_handler')[0];
const cleanupEntry = changed.split('\n').find((l) => /output file/i.test(l)) || '';

const checks = [
  ['rea.rs defines pub fn remove_leftover_stdout_files', /pub fn remove_leftover_stdout_files\(/.test(rea)],
  ['lib.rs: setup deletes the leftover output files of the analyses folder with rea::remove_leftover_stdout_files(&dir.join("analyses"))', /rea::remove_leftover_stdout_files\(&dir\.join\("analyses"\)\)/.test(setup)],
  ['lib.rs: the sweep runs before launch::start', setup.indexOf('remove_leftover_stdout_files') > -1 && setup.indexOf('remove_leftover_stdout_files') < setup.indexOf('launch::start')],
  ['README.md: the data folder row says REA\'s output file is deleted when the run ends', /output file[^|]*deleted when the run ends/.test(row)],
  ['README.md: the data folder row says a run that fails or is stopped leaves no files, and that older leftovers are deleted at start-up', /fails or is stopped leaves no files/.test(row) && /(older|earlier) versions[^|]*deleted at start-up|deleted at start-up/.test(row)],
  ['README.md: the data folder row still says the analyses folder holds the full evidence of each finished analysis', /analyses` folder[^|]*evidence[^|]*finished analysis/.test(row)],
  ['CHANGELOG.md (Unreleased, Changed): says REA\'s output file is deleted after each run, a failed or stopped run leaves no files, and saved evidence is kept', /deleted/.test(cleanupEntry) && /fail/i.test(cleanupEntry) && /stopp/i.test(cleanupEntry) && /(saved|finished) (analysis|evidence|analyses)[^.\n]*(kept|stays|still)|evidence[^.\n]*(kept|stays|still)/i.test(cleanupEntry)],
  ['package.json lists this check as check:evidence-cleanup', /"check:evidence-cleanup":\s*"node scripts\/check-evidence-cleanup\.mjs"/.test(pkg)],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
