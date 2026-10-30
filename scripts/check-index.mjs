import { readFileSync } from 'node:fs';

const html = readFileSync('src/index.html', 'utf8');
const count = (re) => (html.match(re) || []).length;
const checks = [
  ['no inline <style> block', count(/<style[\s>]/g) === 0],
  ['no inline <script> block (only src= scripts)', count(/<script(?![^>]*\bsrc=)[^>]*>/g) === 0],
  ['exactly one <title>', count(/<title>/g) === 1],
  ['exactly one Google Fonts link', count(/fonts\.googleapis\.com/g) === 1],
  ['links styles.css', /href="styles\.css"/.test(html)],
  ['loads main.js as a module', /<script[^>]*type="module"[^>]*src="[^"]*main\.js"/.test(html)],
  ['contains the app root (id="app")', /id="app"/.test(html)],
  ['composer note no longer claims only REA waits for Allow', !html.includes('REA analysis only runs after you click Allow')],
  ['composer note says tools only run after Allow', html.includes('Tools only run after you click Allow.')],
  ['sidebar footer says tools need approval', html.includes('Tools: only with approval')],
];

let failed = 0;
for (const [name, ok] of checks) {
  console.log((ok ? 'PASS ' : 'FAIL ') + name);
  if (!ok) failed++;
}
process.exit(failed ? 1 : 0);
