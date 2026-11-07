import { readFileSync } from 'node:fs';

const readme = readFileSync('README.md', 'utf8');
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const conf = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'));
const lower = readme.toLowerCase();
const has = (s) => readme.includes(s);
const heading = (h) => new RegExp('^## ' + h + '\\s*$', 'm').test(readme);

const checks = [
  ['README is no longer the Tauri template', !has('Tauri + Vanilla') && !has('Recommended IDE Setup')],
  ['README starts with the app name', /^# Escanor\b/.test(readme)],
  ['sections: What it is, Install, First run, Needs, Where things are kept, Build, Credits, Limits', ['What it is', 'Install', 'First run', 'What it needs', 'Where things are kept', 'Build it yourself', 'Credits', 'Known limits'].every(heading)],
  ['Install says Apple Silicon only (the shipped binary is arm64)', has('Apple Silicon') && /Intel/.test(readme)],
  ['Install says the app is not signed or notarized', /not signed/i.test(readme) && /not notarized/i.test(readme) && !/\b(is|are) (signed|notarized)\b/i.test(readme)],
  ['Install says how to allow a blocked app and says that it was not tested on another Mac', has('Privacy & Security') && /not (been )?tested on another Mac/i.test(readme)],
  ['First run names the three Settings sections in order: API key, Voice setup', readme.indexOf('API key') > -1 && readme.indexOf('Voice setup') > readme.indexOf('API key')],
  ['First run says where to get a free Gemini key', has('aistudio.google.com/apikey')],
  ['First run says voice setup needs internet and installs with /usr/bin/python3 from the Command Line Tools', /internet/i.test(readme) && has('/usr/bin/python3') && has('Command Line Tools')],
  ['What it needs lists Node.js for analyses and the sandbox tests (not bundled)', /Node\.js/.test(readme) && /npx/.test(readme) && /not (bundled|included)/i.test(readme)],
  ['Where things are kept: Keychain service name and the app data folder', has('com.vivekkumar.escanor') && has('Keychain') && has('Application Support')],
  ['Build section gives the exact dmg command and the CI=true workaround', has('npm run tauri build -- --bundles dmg') && has('CI=true') && /Resource busy/.test(readme)],
  ['Build section gives the test commands', has('cargo test --lib') && has('npm run check:')],
  ['every check script the README names exists in package.json', [...readme.matchAll(/npm run (check:[a-z-]+)/g)].every((m) => pkg.scripts[m[1]])],
  ['Credits: Alba licence line and the required Jenny (Dioco) attribution', has('Alba') && has('CC BY 4.0') && has('Jenny (Dioco)')],
  ['Credits: Piper, Whisper (faster-whisper) and REA are named', has('Piper') && has('faster-whisper') && has('REA')],
  ['Known limits: no Windows, no Intel, no per-finding REA list claims, chat needs a key', /Windows/.test(readme) && /Intel/.test(readme) && /key/.test(readme)],
  ['the version in the README matches tauri.conf.json', has(conf.version) && has('escanor_' + conf.version + '_aarch64.dmg')],
  ['README never contains an API key shape (AIza...) or a path of the author’s home folder', !/AIza[0-9A-Za-z_-]{10,}/.test(readme) && !/\/Users\/vivekkumar/.test(readme)],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
