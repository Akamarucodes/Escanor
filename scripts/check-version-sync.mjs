import { readFileSync } from 'node:fs';

// One version, everywhere it is written: package.json is the reference. A release that bumps some files but not others
// (the lock files, Cargo.toml, tauri.conf.json, the README table) fails here instead of shipping a mixed-up build.
const root = new URL('../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
const pkg = JSON.parse(read('package.json'));
const lock = JSON.parse(read('package-lock.json'));
const conf = JSON.parse(read('src-tauri/tauri.conf.json'));
const cargoToml = read('src-tauri/Cargo.toml');
const cargoLock = read('src-tauri/Cargo.lock');
const readme = read('README.md');
const v = pkg.version;
const tomlVersion = (cargoToml.match(/^\[package\][\s\S]*?^version = "([^"]+)"/m) || [])[1];
const lockedEscanor = (cargoLock.match(/\[\[package\]\]\nname = "escanor"\nversion = "([^"]+)"/) || [])[1];

const checks = [
  ['package.json has a plain x.y.z version', /^\d+\.\d+\.\d+$/.test(v)],
  ['package-lock.json: the top version and the root package entry match', lock.version === v && lock.packages && lock.packages[''] && lock.packages[''].version === v],
  ['tauri.conf.json: version matches', conf.version === v],
  ['src-tauri/Cargo.toml: the package version matches', tomlVersion === v],
  ['src-tauri/Cargo.lock: the escanor entry matches', lockedEscanor === v],
  ['README.md: the At a glance table and the published universal .dmg name carry the same version', readme.includes('| Version | ' + v + ' |') && readme.includes('escanor_' + v + '_universal.dmg')],
  ['package.json lists this check as check:version-sync', typeof pkg.scripts['check:version-sync'] === 'string' && pkg.scripts['check:version-sync'].includes('check-version-sync.mjs')],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
