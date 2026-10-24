import { readFileSync } from 'node:fs';

const css = readFileSync('src/styles.css', 'utf8');
const checks = [
  ['.main-content is a flex container so views fill the window height', /\.main-content\s*\{[^}]*display\s*:\s*flex/],
  ['.main-content stacks its views in a column', /\.main-content\s*\{[^}]*flex-direction\s*:\s*column/],
];

let failed = 0;
for (const [name, re] of checks) {
  const ok = re.test(css);
  console.log((ok ? 'PASS ' : 'FAIL ') + name);
  if (!ok) failed++;
}
process.exit(failed ? 1 : 0);
