import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

// P69: the macOS Keychain is not used any more (p62 moved the API keys to private files), so the `keyring` crate and the 64 packages only it pulled in
// (the Keychain store, the Linux Secret Service store with zbus and its async runtime, the Windows store, a second generation of RustCrypto crates, and tracing-attributes,
// which nothing else switches on: cargo dropped it when it wrote the lock on the Mac)
// must be gone from src-tauri/Cargo.toml and src-tauri/Cargo.lock, and the words that explained the manual macOS job by keyring must be gone from the docs.
// Cargo.lock is written by cargo, and the sandbox that prepares this batch has no Rust toolchain, so the lock is checked here the way cargo writes it:
// every package is reachable from `escanor`, every dependency resolves to exactly one package, a dependency carries a version only when its name has several
// packages, and the direct dependencies of `escanor` in the lock are the ones Cargo.toml lists. The Mac gate (cargo test) is what finally proves the lock.
const root = resolve(new URL('..', import.meta.url).pathname);
const read = (...p) => readFileSync(join(root, ...p), 'utf8');

function parseLock(text) {
  const packages = [];
  for (const block of text.split(/\n(?=\[\[package\]\]\n)/).filter((b) => b.startsWith('[[package]]'))) {
    const field = (k) => (block.match(new RegExp('^' + k + ' = "([^"]*)"', 'm')) || [])[1];
    const depsText = (block.match(/^dependencies = \[\n([\s\S]*?)\n\]/m) || [])[1] || '';
    packages.push({ name: field('name'), version: field('version'), source: field('source') || '', deps: [...depsText.matchAll(/^ "([^"]+)",?$/gm)].map((m) => m[1]) });
  }
  return packages;
}

function lockProblems(packages, rootName) {
  const problems = [];
  const byName = new Map();
  for (const p of packages) byName.set(p.name, [...(byName.get(p.name) || []), p]);
  const resolveRef = (ref) => {
    const [, name, version, source] = ref.match(/^(\S+)(?: (\S+))?(?: \((.+)\))?$/);
    const all = byName.get(name) || [];
    const found = all.filter((p) => (!version || p.version === version) && (!source || p.source.includes(source)));
    const multiVersion = new Set(all.map((p) => p.version)).size > 1;
    return { found, writtenRight: multiVersion ? !!version : !version && !source, wanted: multiVersion ? 'name and version' : 'the bare name' };
  };
  for (const p of packages) {
    for (const ref of p.deps) {
      const { found, writtenRight, wanted } = resolveRef(ref);
      if (found.length !== 1) problems.push(p.name + ' ' + p.version + ': dependency "' + ref + '" resolves to ' + found.length + ' packages');
      else if (!writtenRight) problems.push(p.name + ' ' + p.version + ': dependency "' + ref + '" should be written with ' + wanted);
    }
  }
  const start = packages.find((p) => p.name === rootName && !p.source);
  const seen = new Set();
  const stack = start ? [start] : [];
  while (stack.length) {
    const p = stack.pop();
    if (seen.has(p)) continue;
    seen.add(p);
    for (const ref of p.deps) stack.push(...resolveRef(ref).found);
  }
  for (const p of packages) if (!seen.has(p)) problems.push('orphan package ' + p.name + ' ' + p.version + ' (nothing reachable from ' + rootName + ' needs it)');
  return problems;
}

function rsFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? rsFiles(join(dir, e.name)) : e.name.endsWith('.rs') ? [join(dir, e.name)] : []));
}

// the crate names listed under [dependencies] / [build-dependencies] of Cargo.toml
function tomlDeps(toml) {
  const names = [];
  let section = '';
  for (const line of toml.split('\n')) {
    const h = line.match(/^\[(.+)\]\s*$/);
    if (h) { section = h[1]; continue; }
    const d = line.match(/^([A-Za-z0-9_-]+)\s*=/);
    if (d && (section === 'dependencies' || section === 'build-dependencies')) names.push(d[1]);
  }
  return names.sort();
}

const KEYRING_CRATES = ['keyring', 'keyring-core', 'apple-native-keyring-store', 'windows-native-keyring-store', 'zbus-secret-service-keyring-store'];
const GONE_WITH_IT = ['zbus', 'zvariant', 'secret-service', 'async-io', 'async-executor', 'rustix', 'hkdf', 'cbc', 'aes', 'tracing-attributes'];

const toml = read('src-tauri', 'Cargo.toml');
const lockText = read('src-tauri', 'Cargo.lock');
const packages = parseLock(lockText);
const lockNames = new Set(packages.map((p) => p.name));
const escanorEntry = packages.find((p) => p.name === 'escanor' && !p.source) || { deps: [] };
const rustSource = rsFiles(join(root, 'src-tauri', 'src')).map((f) => readFileSync(f, 'utf8')).join('\n');
const pkg = JSON.parse(read('package.json'));
const changelogUnreleased = read('CHANGELOG.md').split(/\n## 0\.3\.0 - /)[0]; // everything since 0.3.0: Unreleased plus the 0.3.1 section
const lockWord = (n) => (n.match(/^(\S+)/) || [])[1];

const checks = [
  ['Cargo.toml no longer lists the keyring crate or the apple-native-keyring-store feature', !/^\s*keyring\s*=/m.test(toml) && !/apple-native-keyring-store/.test(toml)],
  ['Cargo.toml still lists the other direct dependencies the code needs (tauri, serde, serde_json, reqwest, futures-util, rusqlite, and since p123 tokio and tokio-tungstenite for the Live voice WebSocket) and the build dependency tauri-build', JSON.stringify(tomlDeps(toml)) === JSON.stringify(['futures-util', 'reqwest', 'rusqlite', 'serde', 'serde_json', 'tauri', 'tauri-build', 'tokio', 'tokio-tungstenite'])],
  ['Cargo.lock has none of the five keyring crates (keyring, keyring-core and the three store crates)', KEYRING_CRATES.every((n) => !lockNames.has(n))],
  ['Cargo.lock has none of the packages that only keyring pulled in (zbus, zvariant, secret-service, async-io, async-executor, rustix, hkdf, cbc, aes, tracing-attributes)', GONE_WITH_IT.every((n) => !lockNames.has(n))],
  ['the escanor entry in Cargo.lock depends on exactly the crates Cargo.toml lists', JSON.stringify(escanorEntry.deps.map(lockWord).sort()) === JSON.stringify(tomlDeps(toml))],
  ['the lock parser finds the packages (more than 400, including escanor, tauri, reqwest and rusqlite)', packages.length > 400 && ['escanor', 'tauri', 'reqwest', 'rusqlite'].every((n) => lockNames.has(n))],
  ['Cargo.lock is consistent: every package is reachable from escanor, every dependency resolves to one package and is written the way cargo writes it', (() => { const p = lockProblems(packages, 'escanor'); p.slice(0, 6).forEach((x) => console.log('     ' + x)); return p.length === 0; })()],
  ['the lock checker itself notices an orphan, a wrongly written dependency and an unresolvable one (it is not vacuous)', (() => { const fake = [{ name: 'escanor', version: '1', source: '', deps: ['a 1.0.0', 'ghost'] }, { name: 'a', version: '1.0.0', source: 's', deps: [] }, { name: 'stray', version: '1', source: 's', deps: [] }]; const p = lockProblems(fake, 'escanor'); return p.some((x) => /orphan package stray/.test(x)) && p.some((x) => /should be written with the bare name/.test(x)) && p.some((x) => /"ghost" resolves to 0 packages/.test(x)); })()],
  ['the lock checker accepts two versions of one name written with their versions, and wants the version dropped once only one is left', (() => { const two = [{ name: 'escanor', version: '1', source: '', deps: ['d 1.0.0', 'd 2.0.0'] }, { name: 'd', version: '1.0.0', source: 's', deps: [] }, { name: 'd', version: '2.0.0', source: 's', deps: [] }]; const one = [{ name: 'escanor', version: '1', source: '', deps: ['d 1.0.0'] }, { name: 'd', version: '1.0.0', source: 's', deps: [] }]; return lockProblems(two, 'escanor').length === 0 && lockProblems(one, 'escanor').some((x) => /bare name/.test(x)); })()],
  ['no Rust source mentions keyring', !/keyring/i.test(rustSource)],
  ['ci.yml and check-ci.mjs no longer explain the manual macOS job by the keyring crate', !/keyring/i.test(read('.github', 'workflows', 'ci.yml')) && !/keyring/i.test(read('scripts', 'check-ci.mjs'))],
  ['README describes keystore.rs as the API key files, not the Keychain', !/the Keychain and the database/.test(read('README.md')) && /the API key files and the database \(`keystore\.rs`, `store\.rs`\)/.test(read('README.md'))],
  ['CHANGELOG (changes since 0.3.0) has a Removed section that says the keyring crate and what only it needed were removed', /### Removed\n[\s\S]*keyring crate/.test(changelogUnreleased)],
  ['package.json lists this check as check:no-keyring', pkg.scripts['check:no-keyring'] === 'node scripts/check-no-keyring.mjs'],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
