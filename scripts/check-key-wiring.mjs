import { readFileSync } from 'node:fs';

const main = readFileSync('src/main.js', 'utf8');
const html = readFileSync('src/index.html', 'utf8');
const css = readFileSync('src/styles.css', 'utf8');
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));

const checks = [
  ['main.js: imports createKeyController from ./key-ctl.js and renderKeyPanel from ./key-ui.js', /import\s*\{[^}]*\bcreateKeyController\b[^}]*\}\s*from\s*"\.\/key-ctl\.js"/.test(main) && /import\s*\{[^}]*\brenderKeyPanel\b[^}]*\}\s*from\s*"\.\/key-ui\.js"/.test(main)],
  ['main.js: the controller is created once with the app invoke, the keyBox, a render function and console.error', /var keyCtl = createKeyController\(\{[\s\S]{0,500}T\.invoke\(c, a\)[\s\S]{0,200}\$\("keyBox"\)[\s\S]{0,200}renderKeyPanel\([\s\S]{0,200}console\.error/.test(main)],
  ['main.js: the key logic lives in key-ctl.js, not in main.js (no key command is invoked here)', !/T\.invoke\("(save_api_key|remove_api_key|set_provider_choice|set_workspace_id|get_workspace_id|list_providers|api_key_status)"/.test(main)],
  ['index.html: #keyBox is the first section of the Settings dialog, before the voice box', html.includes('id="keyBox"') && html.indexOf('id="keyBox"') > html.indexOf('id="settings"') && html.indexOf('id="keyBox"') < html.indexOf('id="voiceBox"')],
  ['index.html: the section heading is API key (index.html never names a provider)', /<h3>API key<\/h3>\s*<div class="keybox" id="keyBox">/.test(html)],
  ['main.js: opening Settings reloads the key status', /function openSettings\(\) \{[^}]*keyCtl\.load\(\)/.test(main)],
  ['main.js: clicks on Save, Remove and Save workspace ID, and Enter in either field, call the controller', /\$\("keyBox"\)\.addEventListener\("click"[\s\S]{0,500}kp-save[\s\S]{0,100}keyCtl\.save\(\)[\s\S]{0,200}kp-remove[\s\S]{0,100}keyCtl\.remove\(\)[\s\S]{0,200}kp-ws-save[\s\S]{0,100}keyCtl\.saveWorkspace\(\)/.test(main) && /\$\("keyBox"\)\.addEventListener\("keydown"[\s\S]{0,400}kp-input[\s\S]{0,100}keyCtl\.save\(\)[\s\S]{0,200}kp-workspace[\s\S]{0,100}keyCtl\.saveWorkspace\(\)/.test(main)],
  ['main.js: a change of the picker calls the controller with the chosen id', /\$\("keyBox"\)\.addEventListener\("change"[\s\S]{0,300}kp-provider[\s\S]{0,200}keyCtl\.choose\(ev\.target\.value\)/.test(main)],
  ['styles.css: the workspace field rules', ['.kp-workspace {', '.kp-ws-save {', '.kp-label {'].every((s) => css.includes(s))],
  ['styles.css: the provider picker rule', css.includes('.kp-provider {')],
  ['index.html still names no provider (the names come from the app)', !/Gemini|Claude|OpenAI|GPT/i.test(html)],
  ['main.js: still no innerHTML, outerHTML or insertAdjacentHTML', !/innerHTML|outerHTML|insertAdjacentHTML/.test(main)],
  ['styles.css: the key panel rules', ['.keybox {', '.keypanel {', '.kp-status {', '.kp-row {', '.kp-input {', '.kp-save {', '.kp-remove {', '.kp-hint {', '.kp-notice {', '.kp-error {'].every((s) => css.includes(s))],
  ['package.json: check:key-ui and check:key-wiring scripts', pkg.scripts['check:key-ui'] === 'node scripts/check-key-ui.mjs' && pkg.scripts['check:key-wiring'] === 'node scripts/check-key-wiring.mjs'],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
