import { readFileSync } from 'node:fs';

// Wiring checks for P117: src/main.js hands the animation loop and the typing of the status line to src/loop-ctl.js and passes it the frame
// functions. What the loop does is tested by running it (check-loop-ctl.mjs); these checks only look at how the two are joined.
const read = (p) => { try { return readFileSync(p, 'utf8'); } catch (e) { return ''; } };
const main = read('src/main.js');
const ctl = read('src/loop-ctl.js');
const pkg = JSON.parse(read('package.json'));

const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
const code = stripComments(ctl);
const start = main.indexOf('var loopCtl = createLoop({');
const build = start >= 0 ? main.slice(start, main.indexOf('\n  });', start) + 6) : '';
const portNames = (s) => [...s.matchAll(/^    ([a-zA-Z]+):/gm)].map((x) => x[1]).sort().join(',');

const checks = [
  ['main.js imports createLoop from ./loop-ctl.js', /import\s*\{\s*createLoop\s*\}\s*from\s*"\.\/loop-ctl\.js";/.test(main)],
  ['main.js builds the loop with exactly these ports: now, raf, view, orbFrame, mapFrame, brandFrame, status, log', build !== '' && portNames(build) === 'brandFrame,log,mapFrame,now,orbFrame,raf,status,view'],
  ['main.js: now is performance.now() and raf is requestAnimationFrame', /now: function \(\) \{ return performance\.now\(\); \}/.test(build) && /raf: function \(fn\) \{ return requestAnimationFrame\(fn\); \}/.test(build)],
  ['main.js: the view port reads the current view, the three frame ports call orb.frame, mapView.frame and brand.frame with the step and the time', /view: function \(\) \{ return view; \}/.test(build) && /orbFrame: function \(dt, now\) \{ orb\.frame\(dt, now\); \}/.test(build) && /mapFrame: function \(dt, now\) \{ mapView\.frame\(dt, now\); \},/.test(build) && /brandFrame: function \(dt, now\) \{ brand\.frame\(dt, now\); \}/.test(build)],
  ['main.js: the status port reads the status object, the text shown in #status, and writes the typed text into #status', /read: function \(\) \{ return status; \}/.test(build) && /shown: function \(\) \{ return \$\("status"\)\.textContent; \}/.test(build) && /show: function \(text\) \{ \$\("status"\)\.textContent = text; \}/.test(build)],
  ['main.js: the log port writes to console.error with the text and the error', /log: function \(m, e\) \{ console\.error\(m, e\); \}/.test(build)],
  ['main.js: at the start the detail panel is filled with mapCtl.showDetail(0), then the loop starts with loopCtl.start()', /setStatus\(""\);\s*mapCtl\.showDetail\(0\);\s*loopCtl\.start\(\);/.test(main)],
  ['main.js: the old loop is gone (no function loop, no requestAnimationFrame(loop), no orb.S.t += 0, no typing code: status.t0 only where setStatus stores it)', !/function loop\(|requestAnimationFrame\(loop\)|orb\.S\.t \+= 0|var last = performance\.now\(\)/.test(main) && (main.match(/status\.t0/g) || []).length === 1],
  ['loop-ctl.js does not touch the page or the app itself: no document, window, performance, requestAnimationFrame, localStorage, console, Math.random or $(', !/\b(document|window|performance|requestAnimationFrame|localStorage|console)\b|Math\.random|\$\(/.test(code)],
  ['loop-ctl.js has no imports and no top-level state: its only top-level lets are the two constants', (ctl.match(/^import /gm) || []).length === 0 && !/^(var|let) /m.test(ctl) && (ctl.match(/^export const /gm) || []).length === 2],
  ['loop-ctl.js asks for the next frame after the parts have run, in createLoop only (one o.raf call besides start)', (code.match(/o\.raf\(/g) || []).length === 2],
  ['package.json lists check:loop-ctl and check:loop-wiring', pkg.scripts['check:loop-ctl'] === 'node scripts/check-loop-ctl.mjs' && pkg.scripts['check:loop-wiring'] === 'node scripts/check-loop-wiring.mjs'],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
