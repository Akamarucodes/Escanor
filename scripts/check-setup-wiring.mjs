import { readFileSync } from 'node:fs';

const main = readFileSync('src/main.js', 'utf8');
const ctl = readFileSync('src/setup-ctl.js', 'utf8');
const html = readFileSync('src/index.html', 'utf8');
const css = readFileSync('src/styles.css', 'utf8');
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));

const checks = [
  ['main.js: imports renderSetupPanel from ./setup-ui.js and createSetupController from ./setup-ctl.js', /import\s*\{[^}]*\brenderSetupPanel\b[^}]*\}\s*from\s*"\.\/setup-ui\.js"/.test(main) && /import\s*\{[^}]*\bcreateSetupController\b[^}]*\}\s*from\s*"\.\/setup-ctl\.js"/.test(main)],
  ['setup-ctl.js: imports setupState from ./setup-ui.js and draws it from the status and the run', /import\s*\{[^}]*\bsetupState\b[^}]*\}\s*from\s*"\.\/setup-ui\.js"/.test(ctl) && /setupState\(view, run\)/.test(ctl)],
  ['index.html: #setupBox lives inside the Settings dialog, after the voice box and before Activity', html.includes('id="setupBox"') && html.indexOf('id="setupBox"') > html.indexOf('id="voiceBox"') && html.indexOf('id="setupBox"') < html.indexOf('id="actionLog"')],
  ['main.js: opening Settings reloads the setup status', /function openSettings\(\) \{[^}]*loadSetup\(\)/.test(main)],
  ['main.js: createSetupController gets the app invoke, a Tauri Channel, the panel renderer and reloads the voices when an install finishes', /var setupCtl = createSetupController\(\{[\s\S]{0,900}invoke:[\s\S]{0,900}channel: function \(\) \{ return new window\.__TAURI__\.core\.Channel\(\); \}[\s\S]{0,900}render: function \(state\) \{ setupFocus\(function \(\) \{ renderSetupPanel\(\$\("setupBox"\), state, document\); \}\); \}[\s\S]{0,900}onInstalled: function \(\) \{ return loadVoices\(\); \}/.test(main)],
  ['main.js: loadSetup hands over to the controller', /function loadSetup\(\) \{ return setupCtl\.load\(\); \}/.test(main)],
  ['setup-ctl.js: run_voice_setup and voice_setup_status are the commands used', ctl.includes('"run_voice_setup"') && ctl.includes('"voice_setup_status"')],
  ['main.js: the install button click starts the setup through the controller', /\$\("setupBox"\)\.addEventListener\("click", function \(ev\) \{[\s\S]{0,200}sp-install[\s\S]{0,100}setupCtl\.run\(\)/.test(main)],
  ['main.js: still no innerHTML, outerHTML or insertAdjacentHTML', !/innerHTML|outerHTML|insertAdjacentHTML/.test(main)],
  ['setup-ctl.js: still no innerHTML, outerHTML or insertAdjacentHTML', !/innerHTML|outerHTML|insertAdjacentHTML/.test(ctl)],
  ['styles.css: the setup panel rules', ['.setuppanel {', '.sp-part {', '.sp-mark.ok {', '.sp-mark.missing {', '.sp-install {', '.sp-line {', '.sp-error {', '.sp-note {'].every((s) => css.includes(s))],
  ['package.json: check:setup-ui and check:setup-wiring scripts', pkg.scripts['check:setup-ui'] === 'node scripts/check-setup-ui.mjs' && pkg.scripts['check:setup-wiring'] === 'node scripts/check-setup-wiring.mjs'],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
