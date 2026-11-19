import { readFileSync, readdirSync } from 'node:fs';
import { resolve, join } from 'node:path';

// `npm run gate` runs every check:* script, then the Rust build-warning check and `cargo test --lib`, so the gate no longer lives only in pasted commands.
// The list of checks is read from package.json, so a new check:* script cannot be forgotten.
const root = resolve(new URL('..', import.meta.url).pathname);
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const { checkScriptNames, gateSteps } = await import('./check-all.mjs');

const sample = { tauri: 'tauri', 'check:a': 'x', 'verify:b': 'y', fonts: 'z', 'check:c': 'w', gate: 'g' };
const jsOnly = gateSteps(sample, { rust: false });
const withRust = gateSteps(sample, { rust: true });
const realChecks = Object.keys(pkg.scripts).filter((k) => k.startsWith('check:'));
const checkFiles = readdirSync(join(root, 'scripts')).filter((n) => /^check-[a-z0-9-]+\.(mjs|py|sh)$/.test(n) && n !== 'check-all.mjs');
const referenced = (f) => Object.values(pkg.scripts).some((v) => v.includes(`scripts/${f}`)) || readFileSync(join(root, 'scripts', 'check-all.mjs'), 'utf8').includes(`scripts/${f}`);

const checks = [
  ['checkScriptNames keeps only check:* keys, in package order', JSON.stringify(checkScriptNames(sample)) === JSON.stringify(['check:a', 'check:c'])],
  ['js-only plan is just the check:* scripts, run through npm', JSON.stringify(jsOnly.map((s) => s.name)) === JSON.stringify(['check:a', 'check:c']) && jsOnly.every((s) => s.cmd === 'npm' && s.args[0] === 'run' && s.args[1] === s.name)],
  ['rust plan adds the warning check first, then cargo test --lib, after every JS check', JSON.stringify(withRust.map((s) => s.name)) === JSON.stringify(['check:a', 'check:c', 'rust-warnings', 'cargo-test'])],
  ['cargo test step runs `cargo test --lib` in src-tauri', (() => { const s = withRust.find((x) => x.name === 'cargo-test'); return !!s && s.cmd === 'cargo' && s.args.join(' ') === 'test --lib' && /src-tauri$/.test(s.cwd); })()],
  ['rust-warnings step runs scripts/check-rust-warnings.sh', (() => { const s = withRust.find((x) => x.name === 'rust-warnings'); return !!s && s.cmd === 'bash' && s.args[0].endsWith('scripts/check-rust-warnings.sh'); })()],
  ['the real package.json plan covers every check:* script', gateSteps(pkg.scripts, { rust: false }).length === realChecks.length && realChecks.length >= 37],
  ['package.json has "gate" = node scripts/check-all.mjs', pkg.scripts.gate === 'node scripts/check-all.mjs'],
  ['package.json lists this check as check:gate', pkg.scripts['check:gate'] === 'node scripts/check-gate.mjs'],
  ['every scripts/check-* file is reachable from package.json or the gate', checkFiles.every(referenced), checkFiles.filter((f) => !referenced(f)).join(', ')],
];

let failed = 0;
for (const [name, ok, extra] of checks) {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && extra ? ` (${extra})` : ''}`);
  if (!ok) failed++;
}
console.log(`${checks.length - failed}/${checks.length} checks passed`);
process.exit(failed ? 1 : 0);
