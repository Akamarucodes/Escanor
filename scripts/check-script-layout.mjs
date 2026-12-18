import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';

// scripts/ holds only the check scripts that `npm run check:*` runs, plus make-icons.py and get-fonts.mjs (run by hand once: npm run fonts). The measuring and diagnosing
// scripts (probes, the recorded-take diagnostic, the prompt candidates the greeting probe can read) live in scripts/probes/
// and are kept, because code comments cite them as the evidence for the Whisper settings and the tool-calling wording.
const root = resolve(new URL('..', import.meta.url).pathname);
const rel = (...parts) => join(root, ...parts);
const read = (...parts) => readFileSync(rel(...parts), 'utf8');
const PROBES = ['probe-greeting.mjs', 'probe-image.py', 'probe-live.mjs', 'probe-robustness.py', 'probe-roundtrip.py', 'prompt-candidate-2.txt', 'prompt-candidate.txt', 'try-take.py'];

const topFiles = readdirSync(rel('scripts'), { withFileTypes: true }).filter((d) => d.isFile()).map((d) => d.name);
const probeFiles = existsSync(rel('scripts', 'probes')) ? readdirSync(rel('scripts', 'probes')).sort() : [];

const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((d) => d.isDirectory() ? (d.name === '__pycache__' ? [] : walk(join(dir, d.name))) : [join(dir, d.name)]);
const texts = [rel('README.md'), rel('package.json'), ...walk(rel('scripts')), ...walk(rel('src-tauri', 'src')), rel('src-tauri', 'voice', 'transcribe.py')]
  .filter((f) => !f.endsWith('check-script-layout.mjs') && !/\.(png|icns|ico)$/.test(f))
  .map((f) => [f, readFileSync(f, 'utf8')]);
const staleRefs = texts.filter(([, t]) => /scripts\/(probe-|try-take|prompt-candidate)/.test(t)).map(([f]) => f.replace(root + '/', ''));

const chatRs = read('src-tauri', 'src', 'chat.rs');
const transcribe = read('src-tauri', 'voice', 'transcribe.py');
const readme = read('README.md');
const tryTake = existsSync(rel('scripts', 'probes', 'try-take.py')) ? read('scripts', 'probes', 'try-take.py') : '';

const checks = [
  ['scripts/ itself holds only check-* scripts, make-icons.py and get-fonts.mjs', topFiles.every((n) => /^check-[a-z0-9-]+\.(mjs|py|sh)$/.test(n) || n === 'make-icons.py' || n === 'get-fonts.mjs'), topFiles.filter((n) => !/^check-[a-z0-9-]+\.(mjs|py|sh)$/.test(n) && n !== 'make-icons.py').join(', ')],
  ['scripts/probes/ exists and holds exactly the eight probe files', JSON.stringify(probeFiles) === JSON.stringify(PROBES), probeFiles.join(', ')],
  ['nothing still names the old paths scripts/probe-*, scripts/try-take or scripts/prompt-candidate*', staleRefs.length === 0, staleRefs.join(', ')],
  ['chat.rs cites scripts/probes/probe-greeting.mjs and that file exists', /scripts\/probes\/probe-greeting\.mjs/.test(chatRs) && existsSync(rel('scripts', 'probes', 'probe-greeting.mjs'))],
  ['transcribe.py cites scripts/probes/probe-roundtrip.py and that file exists', /scripts\/probes\/probe-roundtrip\.py/.test(transcribe) && existsSync(rel('scripts', 'probes', 'probe-roundtrip.py'))],
  ['try-take.py reaches transcribe.py from its new folder (two levels up)', /os\.path\.join\(HERE, "\.\.", "\.\.", "src-tauri", "voice", "transcribe\.py"\)/.test(tryTake) && existsSync(resolve(rel('scripts', 'probes'), '..', '..', 'src-tauri', 'voice', 'transcribe.py'))],
  ['README Project layout lists scripts/probes/', /\|\s*`scripts\/probes\/`\s*\|/.test(readme)],
  ['package.json lists this check as check:script-layout', /"check:script-layout":\s*"node scripts\/check-script-layout\.mjs"/.test(read('package.json'))],
];

let failed = 0;
for (const [name, ok, detail] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name + (!ok && detail ? '  [' + detail + ']' : '')); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
