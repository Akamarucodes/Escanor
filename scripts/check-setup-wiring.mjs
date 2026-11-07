import { readFileSync } from 'node:fs';

const main = readFileSync('src/main.js', 'utf8');
const html = readFileSync('src/index.html', 'utf8');
const css = readFileSync('src/styles.css', 'utf8');
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));

const checks = [
  ['main.js: imports setupState and renderSetupPanel from ./setup-ui.js', /import\s*\{[^}]*\bsetupState\b[^}]*\brenderSetupPanel\b[^}]*\}\s*from\s*"\.\/setup-ui\.js"/.test(main)],
  ['index.html: #setupBox lives inside the Settings dialog, after the voice box and before Activity', html.includes('id="setupBox"') && html.indexOf('id="setupBox"') > html.indexOf('id="voiceBox"') && html.indexOf('id="setupBox"') < html.indexOf('id="actionLog"')],
  ['main.js: drawSetup renders the panel from setupView and setupRun', /function drawSetup\(\) \{[^}]*renderSetupPanel\(\$\("setupBox"\), setupState\(setupView, setupRun\), document\)/.test(main)],
  ['main.js: loadSetup asks voice_setup_status, keeps the answer and redraws', /function loadSetup\(\) \{[\s\S]{0,300}T\.invoke\("voice_setup_status"\)[\s\S]{0,200}setupView = [\s\S]{0,80}drawSetup\(\)/.test(main)],
  ['main.js: opening Settings reloads the setup status', /function openSettings\(\) \{[^}]*loadSetup\(\)/.test(main)],
  ['main.js: runSetup does nothing while a setup is already running', /function runSetup\(\) \{\s*if \(setupRun\.running\) return;/.test(main)],
  ['main.js: runSetup receives progress on a Channel and shows each line', /function runSetup\(\) \{[\s\S]{0,600}new window\.__TAURI__\.core\.Channel\(\)[\s\S]{0,300}\.onmessage = function \(p\) \{[\s\S]{0,200}setupRun\.line = p\.line/.test(main)],
  ['main.js: runSetup calls run_voice_setup with onProgress', /T\.invoke\("run_voice_setup", \{ onProgress: [a-zA-Z]+ \}\)/.test(main)],
  ['main.js: a failed setup shows the error and stops running', /\.catch\(function \(e\) \{[^}]*setupRun = \{ running: false, line: "", error: String\(e\) \}/.test(main)],
  ['main.js: a finished setup reloads the setup status and the voice list', /run_voice_setup[\s\S]{0,500}loadSetup\(\)[\s\S]{0,200}loadVoices\(\)/.test(main)],
  ['main.js: the install button click starts the setup', /\$\("setupBox"\)\.addEventListener\("click", function \(ev\) \{[\s\S]{0,200}sp-install[\s\S]{0,100}runSetup\(\)/.test(main)],
  ['main.js: still no innerHTML, outerHTML or insertAdjacentHTML', !/innerHTML|outerHTML|insertAdjacentHTML/.test(main)],
  ['styles.css: the setup panel rules', ['.setuppanel {', '.sp-part {', '.sp-mark.ok {', '.sp-mark.missing {', '.sp-install {', '.sp-line {', '.sp-error {', '.sp-note {'].every((s) => css.includes(s))],
  ['package.json: check:setup-ui and check:setup-wiring scripts', pkg.scripts['check:setup-ui'] === 'node scripts/check-setup-ui.mjs' && pkg.scripts['check:setup-wiring'] === 'node scripts/check-setup-wiring.mjs'],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
