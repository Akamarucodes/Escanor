import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, chmodSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { readFileSync } from 'node:fs';

// Since P62 the Gemini key lives in a private file, not in the macOS Keychain. The three probes that call Gemini (scripts/probes/probe-image.py,
// probe-greeting.mjs and probe-live.mjs, added in P123) must read that file. Each has a --check-key mode that reads the key, says how long it is and exits, without any network call and
// without ever printing the key. These checks run the real probes against a throwaway HOME with a stand-in `security` command that records being called.
const root = resolve(new URL('..', import.meta.url).pathname);
const KEY = 'AIzaSy-probe-test-key-123';
const probes = [
  ['probe-image.py', 'python3', ['-I', 'scripts/probes/probe-image.py', '--check-key']],
  ['probe-greeting.mjs', process.execPath, ['scripts/probes/probe-greeting.mjs', '--check-key']],
  ['probe-live.mjs', process.execPath, ['scripts/probes/probe-live.mjs', '--check-key']],
];

function run(probe, keyText) {
  const tmp = mkdtempSync(join(tmpdir(), 'probe-key-'));
  const home = join(tmp, 'home'); const bin = join(tmp, 'bin'); const log = join(tmp, 'security-calls.txt');
  mkdirSync(home, { recursive: true }); mkdirSync(bin);
  writeFileSync(join(bin, 'security'), '#!/bin/sh\necho called >> "$STUB_LOG"\nexit 44\n'); chmodSync(join(bin, 'security'), 0o755);
  const folder = join(home, 'Library', 'Application Support', 'com.vivekkumar.escanor', 'keys');
  if (keyText !== undefined) { mkdirSync(folder, { recursive: true }); writeFileSync(join(folder, 'com.vivekkumar.escanor__gemini-api-key.key'), keyText, { mode: 0o600 }); }
  const r = spawnSync(probe[1], probe[2], { cwd: root, encoding: 'utf8', timeout: 30000, env: { HOME: home, PATH: bin + ':' + process.env.PATH, STUB_LOG: log } });
  return { status: r.status, out: (r.stdout || '') + (r.stderr || ''), securityCalled: existsSync(log), folder };
}

const checks = [];
for (const probe of probes) {
  const name = probe[0];
  const good = run(probe, KEY + '\n');
  checks.push([name + ': reads the key from the private key file and reports its length', good.status === 0 && good.out.includes('key ok: ' + KEY.length + ' characters'), good.out.trim().slice(0, 200)]);
  checks.push([name + ': never prints the key', !good.out.includes(KEY) && !good.out.includes('AIzaSy')]);
  checks.push([name + ': does not ask the macOS Keychain', !good.securityCalled]);
  const missing = run(probe, undefined);
  checks.push([name + ': no key file is a clear failure that points to Settings, without asking the Keychain', missing.status !== 0 && /Settings/.test(missing.out) && /keys/.test(missing.out) && !missing.securityCalled, missing.out.trim().slice(0, 200)]);
  const blank = run(probe, '  \n');
  checks.push([name + ': an empty key file is the same failure', blank.status !== 0 && /Settings/.test(blank.out) && !blank.securityCalled, blank.out.trim().slice(0, 200)]);
  const src = readFileSync(join(root, 'scripts', 'probes', name), 'utf8');
  checks.push([name + ': the source no longer mentions find-generic-password', !/find-generic-password/.test(src)]);
}

let failed = 0;
for (const [n, ok, detail] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + n + (!ok && detail ? '\n       ' + detail.replace(/\n/g, '\n       ') : '')); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
