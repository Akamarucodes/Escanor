import { readFileSync } from 'node:fs';

// Wiring checks for P48: the Settings dialog in src/main.js opens and closes through src/modal.js.
const main = readFileSync('src/main.js', 'utf8');
const pkg = readFileSync('package.json', 'utf8');
const log = readFileSync('CHANGELOG.md', 'utf8');
const unreleased = log.split('\n## 0.2.0 - ')[0]; // everything newer than 0.2.0: Unreleased, and the 0.2.1 section once it is released

const checks = [
  ['main.js imports createModal from ./modal.js', /import \{ createModal \} from "\.\/modal\.js";/.test(main)],
  ['main.js: the Settings modal is made from #settings, #app (the page behind), the Close button and the Settings button', /var settingsModal = createModal\(\{ dialog: \$\("settings"\), background: \$\("app"\), firstFocus: \$\("settingsClose"\), returnFocus: \$\("navSettings"\) \}\);/.test(main)],
  ['main.js: openSettings opens the modal and still loads the panels', /function openSettings\(\) \{ settingsModal\.open\(\); loadActions\(\); loadSetup\(\); keyCtl\.load\(\); loadPersona\(\); \}/.test(main)],
  ['main.js: closeSettings closes the modal and does nothing else', /function closeSettings\(\) \{ settingsModal\.close\(\); \}/.test(main)],
  ['main.js: Escape closes only when the dialog is open (asks the modal)', /ev\.key === "Escape" && settingsModal\.isOpen\(\)/.test(main)],
  ['main.js: nothing else sets the dialog hidden any more', !/\$\("settings"\)\.hidden\s*=/.test(main)],
  ['package.json lists check:modal and check:modal-wiring', /"check:modal":\s*"node scripts\/check-modal\.mjs"/.test(pkg) && /"check:modal-wiring":\s*"node scripts\/check-modal-wiring\.mjs"/.test(pkg)],
  ['CHANGELOG.md (newer than 0.2.0): Fixed says keyboard focus stays inside the Settings dialog', /### Fixed/.test(unreleased) && /focus/i.test(unreleased) && /Settings/.test(unreleased) && /Tab/.test(unreleased)],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
