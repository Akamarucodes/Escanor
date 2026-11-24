import { readFileSync } from 'node:fs';

const main = readFileSync('src/main.js', 'utf8');
const run = (() => { try { return readFileSync('src/run-ctl.js', 'utf8'); } catch (e) { return ''; } })(); // the run handler lives here since P56; what it does with the overlay is tested by running it in check-run-ctl.mjs
const css = readFileSync('src/styles.css', 'utf8');
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));

const count = (s, needle) => s.split(needle).length - 1;

const checks = [
  ['run-ctl.js imports the overlay state functions and main.js imports renderOverlay from ./overlay.js', /import\s*\{[^}]*overlayStart[^}]*overlayProgress[^}]*overlayDone[^}]*overlayFail[^}]*\}\s*from\s*"\.\/overlay\.js"/.test(run) && /import\s*\{[^}]*\brenderOverlay\b[^}]*\}\s*from\s*"\.\/overlay\.js"/.test(main)],
  ['run-ctl.js imports ANALYZE from ./tools-ui.js', /import\s*\{[^}]*\bANALYZE\b[^}]*\}\s*from\s*"\.\/tools-ui\.js"/.test(run)],
  ['main.js: renderOverlay is handed to the run as drawOverlay', /drawOverlay: renderOverlay,/.test(main)],
  ['main.js and run-ctl.js: still no innerHTML, outerHTML or insertAdjacentHTML', !/innerHTML|outerHTML|insertAdjacentHTML/.test(main + run)],
  ['styles.css: .overlay card', css.includes('.overlay {')],
  ['styles.css: running, ok and fail variants', css.includes('.overlay.running {') && css.includes('.overlay.ok {') && css.includes('.overlay.fail {')],
  ['styles.css: header, title, time, subject', ['.ov-head {', '.ov-title {', '.ov-time {', '.ov-subject {'].every((s) => css.includes(s))],
  ['styles.css: progress bar, lines and notes', ['.ov-bar {', '.ov-lines {', '.ov-line {', '.ov-note {'].every((s) => css.includes(s))],
  ['styles.css: the bar animation stops for reduced motion', /prefers-reduced-motion: reduce\)[^\n]*\.ov-bar/.test(css)],
  ['package.json: check:overlay and check:overlay-wiring scripts', pkg.scripts['check:overlay'] === 'node scripts/check-overlay.mjs' && pkg.scripts['check:overlay-wiring'] === 'node scripts/check-overlay-wiring.mjs'],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
