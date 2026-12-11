import { readFileSync } from 'node:fs';

// src-tauri/Cargo.toml must not keep the Tauri template placeholders ("A Tauri App", authors = ["you"]),
// and it must say what the crate is, who it belongs to and where it lives.
// The licence is MIT, the licence of the LICENSE file (see check-license).
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const cargo = read('src-tauri/Cargo.toml');
const pkg = read('package.json');

const pkgSection = (cargo.match(/\[package\]([\s\S]*?)(?:\n\[|$)/) || [, ''])[1];
const field = (name) => {
  const m = pkgSection.match(new RegExp('^' + name + '\\s*=\\s*"([^"]*)"', 'm'));
  return m ? m[1] : null;
};
const authorsLine = (pkgSection.match(/^authors\s*=\s*\[([^\]]*)\]/m) || [, null])[1];

const description = field('description');
const repository = field('repository');

const checks = [
  ['Cargo.toml has a [package] section', pkgSection.length > 0],
  ['description is not the Tauri template text', description !== null && !/a tauri app/i.test(description)],
  ['description is at least 20 characters', description !== null && description.length >= 20],
  ['description names Escanor', description !== null && /escanor/i.test(description)],
  ['authors is not the template placeholder "you"', authorsLine !== null && !/"you"/i.test(authorsLine)],
  ['authors lists at least one name', authorsLine !== null && /"[^"]+"/.test(authorsLine)],
  ['repository points at the GitHub repo', repository === 'https://github.com/Akamarucodes/escanor'],
  ['readme is README.md and that file is one level up', /^readme\s*=\s*"\.\.\/README\.md"/m.test(pkgSection)],
  ['publish = false (this crate is an app, not for crates.io)', /^publish\s*=\s*false/m.test(pkgSection)],
  ['Cargo.toml says license = "MIT", the licence of the LICENSE file', /^license\s*=\s*"MIT"\s*$/m.test(pkgSection)],
  ['package name and version still match package.json', field('name') === 'escanor' && /"version":\s*"0\.3\.4"/.test(pkg) && field('version') === '0.3.4'],
  ['package.json lists this check as check:cargo-metadata', /"check:cargo-metadata":\s*"node scripts\/check-cargo-metadata\.mjs"/.test(pkg)],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
