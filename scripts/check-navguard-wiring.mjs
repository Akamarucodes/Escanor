import { readFileSync } from 'node:fs';

// The navigation guard (src-tauri/src/navguard.rs) only protects the window when lib.rs registers it as a Tauri plugin,
// because Tauri asks plugins before the window navigates. The rule itself is tested in Rust (navguard::tests).
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const lib = read('src-tauri/src/lib.rs');
const guard = read('src-tauri/src/navguard.rs');
const caps = JSON.parse(read('src-tauri/capabilities/default.json'));
const conf = JSON.parse(read('src-tauri/tauri.conf.json'));

const checks = [
  ['lib.rs declares mod navguard', /^mod navguard;$/m.test(lib)],
  ['lib.rs registers the guard with .plugin(navguard::plugin())', /\.plugin\(navguard::plugin\(\)\)/.test(lib)],
  ['navguard.rs builds a plugin whose on_navigation hook asks navigation_allowed', /pub fn plugin\b/.test(guard) && /\.on_navigation\(\s*\|[^|]*\|\s*navigation_allowed\(url\)\s*\)/.test(guard)],
  ['the rule allows only tauri://localhost, tauri.localhost and about:blank (no other host name is written in navguard.rs outside tests)', (() => { const code = guard.split('#[cfg(test)]')[0]; const hosts = [...code.matchAll(/"([a-z][a-z0-9.-]*)"/g)].map((m) => m[1]).filter((h) => /\./.test(h) || h === 'localhost'); return hosts.length > 0 && hosts.every((h) => h === 'tauri.localhost' || h === 'localhost'); })()],
  ['the window is still not given a remote page: no capability lists remote URLs', !('remote' in caps) && !JSON.stringify(caps.permissions).includes('http')],
  ['the window still loads only the bundled pages (no devUrl, frontendDist is the src folder)', conf.build && !conf.build.devUrl && conf.build.frontendDist === '../src'],
  ['package.json lists this check as check:navguard-wiring', /"check:navguard-wiring":\s*"node scripts\/check-navguard-wiring\.mjs"/.test(read('package.json'))],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
