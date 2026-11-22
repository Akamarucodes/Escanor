import { readFileSync } from 'node:fs';

const main = readFileSync('src/main.js', 'utf8');
const html = readFileSync('src/index.html', 'utf8');
const css = readFileSync('src/styles.css', 'utf8');
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));

const checks = [
  ['index.html: a Personality section with the #personaMaster checkbox sits in Settings after the voice box', html.indexOf('id="personaMaster"') > html.indexOf('id="voiceBox"') && html.indexOf('id="personaMaster"') < html.indexOf('id="actionLog"') && /<h3>Personality<\/h3>/.test(html)],
  ['index.html: the checkbox is a real checkbox input with the label "Address me as master"', /<input[^>]*type="checkbox"[^>]*id="personaMaster"|<input[^>]*id="personaMaster"[^>]*type="checkbox"/.test(html) && html.includes('Address me as &quot;master&quot;') === false && /Address me as (&quot;|")?master(&quot;|")?/.test(html)],
  ['main.js: callMaster starts true', /var callMaster = true;/.test(main)],
  ['main.js: loadPersona asks get_call_master, keeps the answer and ticks the box', /function loadPersona\(\) \{[\s\S]{0,300}T\.invoke\("get_call_master"\)[\s\S]{0,300}callMaster = [\s\S]{0,200}\$\("personaMaster"\)\.checked = callMaster/.test(main)],
  ['main.js: opening Settings loads the persona', /function openSettings\(\) \{[^}]*loadPersona\(\)/.test(main)],
  ['main.js: a change of the box sends the new value to set_call_master', /\$\("personaMaster"\)\.addEventListener\("change"[\s\S]{0,300}T\.invoke\("set_call_master", \{ on: [a-zA-Z]+ \}\)/.test(main)],
  ['main.js: after a save callMaster follows the box, a failed save puts the box back and is logged', /T\.invoke\("set_call_master"[\s\S]{0,300}callMaster = [a-zA-Z]+[\s\S]{0,300}console\.error\("set_call_master failed", e\)[\s\S]{0,200}\.checked = callMaster/.test(main)],
  ['main.js: the voice controller is told the master switch through master: function () { return callMaster; } (the greeting itself is tested in check-voice-ctl)', /master: function \(\) \{ return callMaster; \}/.test(main)],
  ['main.js: still no innerHTML, outerHTML or insertAdjacentHTML', !/innerHTML|outerHTML|insertAdjacentHTML/.test(main)],
  ['styles.css: the personality row rule', css.includes('.persona-row {')],
  ['package.json: check:persona-wiring script', pkg.scripts['check:persona-wiring'] === 'node scripts/check-persona-wiring.mjs'],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
