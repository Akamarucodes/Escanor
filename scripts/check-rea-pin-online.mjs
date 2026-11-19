import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve, join } from 'node:path';

// Needs the network and npm. Run by hand: npm run verify:rea-pin. It is not named check:*, so the offline gate skips it.
// It asks the npm registry for the published integrity of the pinned REA release and compares it with the value in rea.rs.
const root = resolve(new URL('..', import.meta.url).pathname);
const rea = readFileSync(join(root, 'src-tauri', 'src', 'rea.rs'), 'utf8');
const pinned = /pub const REA_PACKAGE: &str = "([^"]+)";/.exec(rea)?.[1];
const recorded = /pub const REA_INTEGRITY: &str = "([^"]+)";/.exec(rea)?.[1];
if (!pinned || !recorded) { console.log('FAIL could not read REA_PACKAGE and REA_INTEGRITY from rea.rs'); process.exit(1); }

const r = spawnSync('npm', ['view', pinned, 'dist.integrity'], { encoding: 'utf8' });
if (r.status !== 0) { console.log('FAIL npm view failed (network or npm problem):\n' + (r.stderr || r.error || '').toString().slice(0, 500)); process.exit(1); }
const live = r.stdout.trim();
console.log('package  ' + pinned + '\nrecorded ' + recorded + '\nregistry ' + live);
if (live === recorded) { console.log('ok   the registry integrity matches the value recorded in rea.rs'); process.exit(0); }
console.log('FAIL the registry integrity differs from rea.rs: do not update the pin until you know why');
process.exit(1);
