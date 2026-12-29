import { readFileSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';

// CI runs the same gate as the Mac: `npm run gate -- --js-only` on a Linux runner and the whole gate (with the Rust half) on a macOS runner, the platform the app is built for. The Linux job runs on every push
// to main and every pull request. The macOS job runs only when started by hand (P226): GitHub often had no macOS runner to give, marked the whole run failed and sent an email although nothing was wrong,
// and every merge runs the whole gate on the Mac anyway. Node, Rust and every action are pinned.
const root = resolve(new URL('..', import.meta.url).pathname);
const rel = (...p) => join(root, ...p);
const read = (...p) => (existsSync(rel(...p)) ? readFileSync(rel(...p), 'utf8') : '');
const wf = read('.github', 'workflows', 'ci.yml');
const pkg = JSON.parse(read('package.json'));
const toolchain = read('rust-toolchain.toml');
const uses = [...wf.matchAll(/^\s*-?\s*uses:\s*(\S+)/gm)].map((m) => m[1]);
const jobBlock = (name) => { const m = wf.match(new RegExp(`^  ${name}:\\n([\\s\\S]*?)(?=^  [a-z-]+:\\n|(?![\\s\\S]))`, 'm')); return m ? m[1] : ''; };
const js = jobBlock('js');
const rust = jobBlock('rust');
const comments = wf.split('\n').filter((l) => l.startsWith('#')).join('\n');

const checks = [
  ['.github/workflows/ci.yml exists', wf.length > 0],
  ['triggers: push to main, pull_request, workflow_dispatch', /^on:/m.test(wf) && /push:\s*\n\s*branches:\s*\[main\]/.test(wf) && /^\s*pull_request:/m.test(wf) && /^\s*workflow_dispatch:/m.test(wf)],
  ['token is read-only (permissions: contents: read)', /^permissions:\s*\n\s*contents:\s*read\s*$/m.test(wf)],
  ['js job runs on ubuntu-latest', /runs-on:\s*ubuntu-latest/.test(js)],
  ['js job runs `npm run gate -- --js-only`', /run:\s*npm run gate -- --js-only/.test(js)],
  ['js job pins Node 22.23.5', /node-version:\s*['"]?22\.23\.5['"]?\s*$/m.test(js)],
  ['rust job runs on macos-latest, and only when the workflow is started by hand, so a push to main cannot fail for want of a macOS runner', /runs-on:\s*macos-latest/.test(rust) && /^\s*if:\s*github\.event_name == 'workflow_dispatch'\s*$/m.test(rust)],
  ['the js job has no condition: it runs on every push to main, every pull request and by hand', !/^\s*if:/m.test(js)],
  ['a comment in ci.yml says the macOS job is started by hand, and what a public or private repository means for its cost', /by hand/i.test(comments) && /public repositor/i.test(comments) && /private/i.test(comments)],
  ['rust job installs Rust 1.99.1 and runs `npm run gate`', /rustup toolchain install 1\.99\.1/.test(rust) && /run:\s*npm run gate\s*$/m.test(rust)],
  ['every action is pinned to a 40-character commit SHA', uses.length >= 2 && uses.every((u) => /^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/.test(u)), uses.filter((u) => !/@[0-9a-f]{40}$/.test(u)).join(', ')],
  ['rust-toolchain.toml pins channel 1.99.1', /channel\s*=\s*"1\.99\.1"/.test(toolchain)],
  ['package.json lists this check as check:ci', pkg.scripts['check:ci'] === 'node scripts/check-ci.mjs'],
];

let failed = 0;
for (const [name, ok, extra] of checks) {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && extra ? ` (${extra})` : ''}`);
  if (!ok) failed++;
}
console.log(`${checks.length - failed}/${checks.length} checks passed`);
process.exit(failed ? 1 : 0);
