import { readFileSync } from 'node:fs';

const main = readFileSync('src/main.js', 'utf8');
const html = readFileSync('src/index.html', 'utf8');
const css = readFileSync('src/styles.css', 'utf8');
const ctl = (() => { try { return readFileSync('src/persona-ctl.js', 'utf8'); } catch (e) { return ''; } })();
const log = readFileSync('CHANGELOG.md', 'utf8');
const unreleased = log.split(/\n## 0\.3\.0 - /)[0]; // everything since 0.3.0: Unreleased plus the 0.3.1 section (entries move there at a release)
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));

const checks = [
  ['index.html: a Personality section with the #personaMaster checkbox sits in Settings after the voice box', html.indexOf('id="personaMaster"') > html.indexOf('id="voiceBox"') && html.indexOf('id="personaMaster"') < html.indexOf('id="actionLog"') && /<h3>Personality<\/h3>/.test(html)],
  ['index.html: the checkbox is a real checkbox input with the label "Address me as master"', /<input[^>]*type="checkbox"[^>]*id="personaMaster"|<input[^>]*id="personaMaster"[^>]*type="checkbox"/.test(html) && html.includes('Address me as &quot;master&quot;') === false && /Address me as (&quot;|")?master(&quot;|")?/.test(html)],
  ['main.js imports createPersona from ./persona-ctl.js', /import\s*\{\s*createPersona\s*\}\s*from\s*"\.\/persona-ctl\.js"/.test(main)],
  ['main.js: the controller is built with the app invoke (with or without arguments), the checkbox as box { get, set } and console.error as log', /var personaCtl = createPersona\(\{\s*invoke: function \(c, a\) \{ return a === undefined \? T\.invoke\(c\) : T\.invoke\(c, a\); \},\s*box: \{ get: function \(\) \{ return \$\("personaMaster"\)\.checked; \}, set: function \(on\) \{ \$\("personaMaster"\)\.checked = on; \} \},\s*log: function \(m, e\) \{ console\.error\(m, e\); \},\s*tell: function \(text\) \{[^\n]*\}\s*\}\);/.test(main)],
  ['main.js: the tell port puts the sentence in the .personabox as an alert, as text only', /tell: function \(text\) \{[^\n]*\$\("personaMaster"\)\.closest\("\.personabox"\)[^\n]*setAttribute\("role", "alert"\)[^\n]*textContent = text;[^\n]*\}/.test(main)],
  ['main.js: a change of the box goes to personaCtl.change with the checked state', /\$\("personaMaster"\)\.addEventListener\("change", function \(ev\) \{ personaCtl\.change\(ev\.target\.checked === true\); \}\);/.test(main)],
  ['main.js: opening Settings loads the persona with personaCtl.load()', /function openSettings\(\) \{[^}]*personaCtl\.load\(\)/.test(main)],
  ['main.js: the voice controller is told the master switch through master: function () { return personaCtl.master(); } (the greeting itself is tested in check-voice-ctl)', /master: function \(\) \{ return personaCtl\.master\(\); \}/.test(main)],
  ['main.js: none of the old switch code is left (callMaster, loadPersona, get_call_master, set_call_master)', ['callMaster', 'loadPersona', 'get_call_master', 'set_call_master'].every((x) => !main.includes(x))],
  ['persona-ctl.js does not touch the page or the app itself: no document, window, $(, T.invoke, console, localStorage and no innerHTML', ctl.length > 0 && !/\bdocument\b|\bwindow\b|\$\(|\bT\.invoke|\bconsole\b|\blocalStorage\b|innerHTML|outerHTML|insertAdjacentHTML/.test(ctl.replace(/\/\*[\s\S]*?\*\//g, ''))],
  ['persona-ctl.js asks the app for get_call_master and set_call_master', /get_call_master/.test(ctl) && /set_call_master/.test(ctl)],
  ['main.js: still no innerHTML, outerHTML or insertAdjacentHTML', !/innerHTML|outerHTML|insertAdjacentHTML/.test(main)],
  ['index.html: the #personaMaster checkbox has no "checked" attribute (the switch is off by default)', (() => { const m = html.match(/<input[^>]*id="personaMaster"[^>]*>/); return m !== null && !/\bchecked\b/.test(m[0]); })()],
  ['persona-ctl.js: the controller starts from off (stored = false) and counts only a stored true as on', /var stored = false;/.test(ctl) && /stored = on === true;/.test(ctl) && !/on !== false/.test(ctl)],
  ['CHANGELOG.md (0.3.4, Changed): says "Address me as master" is now off by default and that a saved choice is kept', (() => { const u = (log.split('\n## 0.3.4 - ')[1] || '').split('\n## ')[0]; const ch = (u.split('### Changed')[1] || '').split('### ')[0]; return /Address me as master[^\n]*off by default/i.test(ch) && /(saved|chosen|your) (choice|switch|setting)[^\n]*(kept|unchanged|stays)/i.test(ch); })()],
  ['styles.css: the personality row rule', css.includes('.persona-row {')],
  ['package.json: check:persona-wiring and check:persona-ctl scripts', pkg.scripts['check:persona-wiring'] === 'node scripts/check-persona-wiring.mjs' && pkg.scripts['check:persona-ctl'] === 'node scripts/check-persona-ctl.mjs'],
  ['CHANGELOG.md (changes since 0.3.0): says in Fixed that quick clicks on the "Address me as master" box no longer leave it out of step with what is stored', /### Fixed[\s\S]*master[^\n]*(quick|fast|several|overlap)/i.test(unreleased)],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
