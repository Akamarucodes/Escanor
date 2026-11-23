import { readFileSync } from 'node:fs';

// Wiring checks for P47: the message box in src/main.js asks src/composer.js whether a key press sends.
const main = readFileSync('src/main.js', 'utf8');
const pkg = readFileSync('package.json', 'utf8');
const log = readFileSync('CHANGELOG.md', 'utf8');
const unreleased = log.split('\n## 0.2.0 - ')[0]; // everything newer than 0.2.0: Unreleased, and the 0.2.1 section once it is released

const checks = [
  ['main.js imports isSendKey from ./composer.js', /import \{ isSendKey \} from "\.\/composer\.js";/.test(main)],
  ['main.js: the message box sends only when isSendKey says so (and then stops the new line)', /\$\("input"\)\.addEventListener\("keydown", function \(e\) \{ if \(isSendKey\(e\)\) \{ e\.preventDefault\(\); send\(\$\("input"\)\.value\); \} \}\);/.test(main)],
  ['main.js: the old Enter test (e.key === "Enter" && !e.shiftKey) is gone from the message box', !/\$\("input"\)\.addEventListener\("keydown", function \(e\) \{ if \(e\.key === "Enter"/.test(main)],
  ['package.json lists check:composer and check:composer-wiring', /"check:composer":\s*"node scripts\/check-composer\.mjs"/.test(pkg) && /"check:composer-wiring":\s*"node scripts\/check-composer-wiring\.mjs"/.test(pkg)],
  ['CHANGELOG.md (newer than 0.2.0): Fixed says Enter that confirms a composition no longer sends the message', /### Fixed/.test(unreleased) && /composition/i.test(unreleased) && /Enter/.test(unreleased)],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
