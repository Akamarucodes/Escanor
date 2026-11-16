import { readFileSync } from 'node:fs';

// Escanor never opens links or files with the system opener (markdown links are blocked on purpose, see check-markdown-wiring),
// so the opener plugin must not be built in, listed as a dependency, or granted in the window's capabilities.
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const lib = read('src-tauri/src/lib.rs');
const cargo = read('src-tauri/Cargo.toml');
const capText = read('src-tauri/capabilities/default.json');
const pkg = read('package.json');
let caps = null;
try { caps = JSON.parse(capText); } catch { /* reported by the check below */ }

const checks = [
  ['lib.rs does not register the opener plugin', !/tauri_plugin_opener|plugin\(.*opener/.test(lib)],
  ['Cargo.toml has no tauri-plugin-opener dependency', !/tauri-plugin-opener/.test(cargo)],
  ['capabilities/default.json is valid JSON with a permissions list', !!caps && Array.isArray(caps.permissions)],
  ['capabilities/default.json grants nothing from opener', !!caps && !caps.permissions.some((p) => String(p.identifier || p).startsWith('opener:'))],
  ['capabilities/default.json still grants core:default (the window keeps working)', !!caps && caps.permissions.includes('core:default')],
  ['package.json has no @tauri-apps/plugin-opener dependency', !/plugin-opener/.test(pkg)],
  ['package.json lists this check as check:no-opener', /"check:no-opener":\s*"node scripts\/check-no-opener\.mjs"/.test(pkg)],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
