import { readFileSync } from 'node:fs';

const main = readFileSync('src/main.js', 'utf8');
const html = readFileSync('src/index.html', 'utf8');
const css = readFileSync('src/styles.css', 'utf8');
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));

const checks = [
  ['main.js: imports keyState and renderKeyPanel from ./key-ui.js', /import\s*\{[^}]*\bkeyState\b[^}]*\brenderKeyPanel\b[^}]*\}\s*from\s*"\.\/key-ui\.js"/.test(main)],
  ['index.html: #keyBox is the first section of the Settings dialog, before the voice box', html.includes('id="keyBox"') && html.indexOf('id="keyBox"') > html.indexOf('id="settings"') && html.indexOf('id="keyBox"') < html.indexOf('id="voiceBox"')],
  ['index.html: the section heading is API key (index.html never names a provider)', /<h3>API key<\/h3>\s*<div class="keybox" id="keyBox">/.test(html)],
  ['main.js: drawKey renders the panel from keySaved and keyRun', /function drawKey\(\) \{[^}]*renderKeyPanel\(\$\("keyBox"\), keyState\(keySaved, keyRun\), document\)/.test(main)],
  ['main.js: loadKey asks api_key_status, keeps the answer and redraws', /function loadKey\(\) \{[\s\S]{0,300}T\.invoke\("api_key_status"\)[\s\S]{0,200}keySaved = [\s\S]{0,80}drawKey\(\)/.test(main)],
  ['main.js: opening Settings reloads the key status', /function openSettings\(\) \{[^}]*loadKey\(\)/.test(main)],
  ['main.js: saveKey reads the input, ignores a second click while busy, and sends it to save_api_key', /function saveKey\(\) \{\s*if \(keyRun\.busy\) return;[\s\S]{0,400}querySelector\("\.kp-input"\)[\s\S]{0,400}T\.invoke\("save_api_key", \{ key: [a-zA-Z.]+ \}\)/.test(main)],
  ['main.js: after a save the input is cleared and the status reloaded', /T\.invoke\("save_api_key"[\s\S]{0,300}\.then\(function \(\) \{[\s\S]{0,300}loadKey\(\)/.test(main) && /\.value = ""/.test(main)],
  ['main.js: a refused key shows the error and keeps the form usable', /T\.invoke\("save_api_key"[\s\S]{0,900}\.catch\(function \(e\) \{[\s\S]{0,300}keyRun = \{ busy: false, error: String\(e\), notice: "" \}/.test(main)],
  ['main.js: removeKey calls remove_api_key and reloads the status', /function removeKey\(\) \{[\s\S]{0,400}T\.invoke\("remove_api_key"\)[\s\S]{0,300}loadKey\(\)/.test(main)],
  ['main.js: clicks on Save and Remove, and Enter in the field, are handled', /\$\("keyBox"\)\.addEventListener\("click"[\s\S]{0,300}kp-save[\s\S]{0,100}saveKey\(\)[\s\S]{0,200}kp-remove[\s\S]{0,100}removeKey\(\)/.test(main) && /\$\("keyBox"\)\.addEventListener\("keydown"[\s\S]{0,200}Enter[\s\S]{0,100}saveKey\(\)/.test(main)],
  ['main.js: the key is never written to the console, status line or localStorage', !/console\.[a-z]+\([^)]*\bkey\b(?!Run|Saved|State)/.test(main.replace(/"[^"]*"/g, '""')) && !/localStorage\.setItem\([^)]*[kK]ey/.test(main)],
  ['main.js: a failure of the key commands is logged without the key', /console\.error\("save_api_key failed", e\)/.test(main) && /console\.error\("remove_api_key failed", e\)/.test(main) && /console\.error\("api_key_status failed", e\)/.test(main)],
  ['main.js: still no innerHTML, outerHTML or insertAdjacentHTML', !/innerHTML|outerHTML|insertAdjacentHTML/.test(main)],
  ['styles.css: the key panel rules', ['.keybox {', '.keypanel {', '.kp-status {', '.kp-row {', '.kp-input {', '.kp-save {', '.kp-remove {', '.kp-hint {', '.kp-notice {', '.kp-error {'].every((s) => css.includes(s))],
  ['package.json: check:key-ui and check:key-wiring scripts', pkg.scripts['check:key-ui'] === 'node scripts/check-key-ui.mjs' && pkg.scripts['check:key-wiring'] === 'node scripts/check-key-wiring.mjs'],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
