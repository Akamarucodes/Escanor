import { readFileSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';

// Offline check of the REA supply-chain pin. It reads the values recorded in rea.rs and checks they are well formed and
// that the README and SECURITY.md say the same thing. The check against the real npm registry is
// scripts/check-rea-pin-online.mjs (npm run verify:rea-pin); it needs the network, so the gate does not run it.
const root = resolve(new URL('..', import.meta.url).pathname);
const read = (...p) => readFileSync(join(root, ...p), 'utf8');
const rea = read('src-tauri', 'src', 'rea.rs');
const readme = read('README.md');
const security = read('SECURITY.md');
const pkg = JSON.parse(read('package.json'));

const pinned = /pub const REA_PACKAGE: &str = "([^"]+)";/.exec(rea)?.[1] ?? '';
const integrity = /pub const REA_INTEGRITY: &str = "([^"]+)";/.exec(rea)?.[1] ?? '';

const checks = [
  ['rea.rs records REA_PACKAGE as one exact version (name@x.y.z)', /^rea-agents@\d+\.\d+\.\d+$/.test(pinned), pinned],
  ['rea.rs records REA_INTEGRITY as a sha512 value (88 base64 characters)', /^sha512-[A-Za-z0-9+/]{86}==$/.test(integrity), integrity],
  ['rea_args builds the command from REA_PACKAGE, not a second copy of the version', /"-y",\s*REA_PACKAGE,/.test(rea)],
  ['the README names the same package string as rea.rs', pinned !== '' && readme.includes('npx -y ' + pinned)],
  ['the README says which Node versions REA declares, and that the app does not check them', /\^22\.23\.4/.test(readme) && /\^24\.22\.1/.test(readme) && /does not check/i.test(readme)],
  ['SECURITY.md says npx gets only a short list of environment variables', /short list of environment variables/i.test(security)],
  ['SECURITY.md no longer says npx inherits the normal environment', !/inherits your normal environment/i.test(security)],
  ['SECURITY.md says what the list does not do: files in your home folder stay readable and npm install scripts are not blocked', /home folder/i.test(security) && /install scripts/i.test(security)],
  ['package.json wires check:rea-pin and verify:rea-pin', /check-rea-pin\.mjs/.test(pkg.scripts['check:rea-pin'] ?? '') && /check-rea-pin-online\.mjs/.test(pkg.scripts['verify:rea-pin'] ?? '')],
  ['the online verifier exists', existsSync(join(root, 'scripts', 'check-rea-pin-online.mjs'))],
];

let failed = 0;
for (const [name, ok, detail] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name + (!ok && detail ? '  [' + detail + ']' : '')); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
