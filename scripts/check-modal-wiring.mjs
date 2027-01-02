import { readFileSync } from 'node:fs';

// Wiring checks for P48: the Settings dialog in src/main.js opens and closes through src/modal.js.
const main = readFileSync('src/main.js', 'utf8');
const pkg = readFileSync('package.json', 'utf8');
const log = readFileSync('CHANGELOG.md', 'utf8');
const unreleased = log.split('\n## 0.2.0 - ')[0]; // everything newer than 0.2.0: Unreleased, and the 0.2.1 section once it is released

const checks = [
  ['main.js imports createModal from ./modal.js', /import \{ createModal \} from "\.\/modal\.js";/.test(main)],
  ['main.js: the Settings modal is made from #settings, #app (the page behind), the Close button, a return target chosen at close time and what a press on the dark area does', /var settingsModal = createModal\(\{ dialog: \$\("settings"\), background: \$\("app"\), firstFocus: \$\("settingsClose"\), returnFocus: settingsReturnTarget, onBackdrop: closeSettings \}\);/.test(main)],
  ['main.js: a click on the dark area is left to the modal, which ignores drags (P164)', !/\$\("settings"\)\.addEventListener\("click"/.test(main)],
  ['main.js: focus goes back to the Settings button, or to the sidebar toggle when the sidebar is off-screen (narrow window, toggle shown)', /function settingsReturnTarget\(\) \{ return getComputedStyle\(\$\("railToggle"\)\)\.display !== "none" \? \$\("railToggle"\) : \$\("navSettings"\); \}/.test(main) && main.indexOf('function settingsReturnTarget') < main.indexOf('var settingsModal')],
  ['main.js: openSettings opens the modal and still loads the panels', /function openSettings\(\) \{ settingsModal\.open\(\); loadActions\(\); loadSetup\(\); keyCtl\.load\(\); personaCtl\.load\(\); instructionsCtl\.load\(\); permCtl\.load\(\); memoryCtl\.load\(\); \}/.test(main)],
  ['main.js: closeSettings closes the modal and does nothing else', /function closeSettings\(\) \{ settingsModal\.close\(\); \}/.test(main)],
  ['main.js: Escape closes only when the dialog is open (asks the modal)', /ev\.key === "Escape" && settingsModal\.isOpen\(\)/.test(main)],
  ['main.js: nothing else sets the dialog hidden any more', !/\$\("settings"\)\.hidden\s*=/.test(main)],
  ['package.json lists check:modal and check:modal-wiring', /"check:modal":\s*"node scripts\/check-modal\.mjs"/.test(pkg) && /"check:modal-wiring":\s*"node scripts\/check-modal-wiring\.mjs"/.test(pkg)],
  ['CHANGELOG.md (newer than 0.2.0): Fixed says keyboard focus stays inside the Settings dialog', /### Fixed/.test(unreleased) && /focus/i.test(unreleased) && /Settings/.test(unreleased) && /Tab/.test(unreleased)],
  ['CHANGELOG.md Unreleased: Fixed says closing Settings no longer sends focus to a hidden button in a narrow window', (() => { const u = log.split('\n## 0.2.1 - ')[0]; return /### Fixed/.test(u) && /narrow/i.test(u) && /focus/i.test(u) && /Settings/.test(u); })()],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
