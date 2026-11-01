import { readFileSync } from 'node:fs';

const main = readFileSync('src/main.js', 'utf8');
const css = readFileSync('src/styles.css', 'utf8');
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));

const count = (s, needle) => s.split(needle).length - 1;

const checks = [
  ['main.js: imports the overlay functions from ./overlay.js', /import\s*\{[^}]*overlayStart[^}]*overlayProgress[^}]*overlayDone[^}]*overlayFail[^}]*renderOverlay[^}]*\}\s*from\s*"\.\/overlay\.js"/.test(main)],
  ['main.js: imports ANALYZE from ./tools-ui.js', /import\s*\{[^}]*\bANALYZE\b[^}]*\}\s*from\s*"\.\/tools-ui\.js"/.test(main)],
  ['main.js: the overlay starts on toolStart, only for the REA analyze tool', /ev\.type === "toolStart"[\s\S]{0,700}st\.name === ANALYZE[\s\S]{0,300}overlayStart\(/.test(main)],
  ['main.js: the overlay card is inserted before the reply text, like the tool chips', main.includes('el.insertBefore(ovEl, p)')],
  ['main.js: progress events feed overlayProgress for the same tool id only', /ev\.type === "toolProgress"[\s\S]{0,400}ev\.id === ovId[\s\S]{0,200}overlayProgress\(ovState, ev\.progress\)/.test(main)],
  ['main.js: toolDone feeds overlayDone with the real summary', /ev\.type === "toolDone"[\s\S]{0,700}overlayDone\(ovState, ev\.summary/.test(main)],
  ['main.js: toolFailed feeds overlayFail with the real error', /ev\.type === "toolFailed"[\s\S]{0,700}overlayFail\(ovState, ev\.error/.test(main)],
  ['main.js: finish() ends a still-running overlay as failed', /function finish\(failed\) \{[\s\S]{0,900}overlayFail\(ovState,/.test(main)],
  ['main.js: an elapsed-time timer is created and cleared', count(main, 'setInterval(function () { drawOverlay(); }') === 1 && count(main, 'clearInterval(ovTimer)') >= 2],
  ['main.js: a drawOverlay helper re-renders with renderOverlay and the current time', /function drawOverlay\(\) \{[^}]*renderOverlay\(ovEl, ovState, performance\.now\(\)\)/.test(main)],
  ['main.js: the existing status line for progress is still there', main.includes('var pr = ev.progress || {}, line = "ANALYZING";')],
  ['main.js: still no innerHTML, outerHTML or insertAdjacentHTML', !/innerHTML|outerHTML|insertAdjacentHTML/.test(main)],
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
