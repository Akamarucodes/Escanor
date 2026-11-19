import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';

// The gate: `npm run gate` runs every check:* script from package.json (so a new check cannot be forgotten), then the Rust build-warning check and `cargo test --lib`.
// `npm run gate -- --js-only` skips the two Rust steps. verify:* scripts need the network and are not part of the gate.
const root = resolve(new URL('..', import.meta.url).pathname);

const RUST_WARNINGS = 'scripts/check-rust-warnings.sh';

export const checkScriptNames = (scripts) => Object.keys(scripts).filter((k) => k.startsWith('check:'));

export const gateSteps = (scripts, { rust }) => {
  const steps = checkScriptNames(scripts).map((name) => ({ name, cmd: 'npm', args: ['run', name, '--silent'], cwd: root }));
  if (rust) {
    steps.push({ name: 'rust-warnings', cmd: 'bash', args: [join(root, RUST_WARNINGS)], cwd: root });
    steps.push({ name: 'cargo-test', cmd: 'cargo', args: ['test', '--lib'], cwd: join(root, 'src-tauri') });
  }
  return steps;
};

const run = (step) => new Promise((done) => {
  const started = Date.now();
  const env = { ...process.env, PATH: `${process.env.HOME}/.cargo/bin:${process.env.PATH}` };
  const child = spawn(step.cmd, step.args, { cwd: step.cwd, env });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { out += d; });
  child.on('error', (e) => done({ step, code: 127, out: `${out}\n${e.message}`, ms: Date.now() - started }));
  child.on('close', (code) => done({ step, code: code ?? 1, out, ms: Date.now() - started }));
});

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const steps = gateSteps(pkg.scripts, { rust: !process.argv.includes('--js-only') });
  const failures = [];
  for (const step of steps) {
    const r = await run(step);
    const ok = r.code === 0;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${step.name} (${(r.ms / 1000).toFixed(1)} s)`);
    if (step.name === 'cargo-test') console.log(r.out.split('\n').filter((l) => /^test result:/.test(l)).join('\n'));
    if (!ok) { failures.push(step.name); console.log(r.out.trimEnd().split('\n').slice(-40).join('\n')); }
  }
  console.log(failures.length ? `GATE FAILED: ${failures.join(', ')}` : `GATE PASSED: ${steps.length} steps`);
  process.exit(failures.length ? 1 : 0);
}
