import { readFileSync } from 'node:fs';

// Wiring checks for P51 (moved with the map code to src/map-ctl.js in P70): the Skills map canvas can take keyboard focus, and arrow keys move between nodes through src/map-keys.js.
const main = (() => { try { return readFileSync('src/map-ctl.js', 'utf8'); } catch (e) { return ''; } })();
const html = readFileSync('src/index.html', 'utf8');
const pkg = readFileSync('package.json', 'utf8');
const log = readFileSync('CHANGELOG.md', 'utf8');
const unreleased = log.split('\n## 0.2.1 - ')[0]; // the Unreleased section only
const start = main.indexOf('canvas.addEventListener("keydown"');
const handler = start < 0 ? '' : main.slice(start, main.indexOf('\n', main.indexOf('});', start)));
const canvasTag = (html.match(/<canvas id="mapCanvas"[^>]*>/) || [''])[0];
const detailTag = (html.match(/<div class="detail" id="detail"[^>]*>/) || [''])[0];

const checks = [
  ['map-ctl.js imports nextNode from ./map-keys.js', /import \{ nextNode \} from "\.\/map-keys\.js";/.test(main)],
  ['map-ctl.js: the map canvas has a keydown handler', start >= 0],
  ['map-ctl.js: the handler asks nextNode(G.nodes.length, selected, e.key)', /nextNode\(G\.nodes\.length, selected, e\.key\)/.test(handler)],
  ['map-ctl.js: the handler ignores key presses with Ctrl, Alt or Cmd held (shortcuts stay shortcuts)', /e\.altKey \|\| e\.ctrlKey \|\| e\.metaKey/.test(handler)],
  ['map-ctl.js: a handled key calls preventDefault (the page does not scroll) and updates selected and the detail panel', /preventDefault\(\)/.test(handler) && /selected = j/.test(handler) && /showDetail\(j\)/.test(handler)],
  ['index.html: the map canvas can take keyboard focus (tabindex="0")', /tabindex="0"/.test(canvasTag)],
  ['index.html: the map canvas label says the arrow keys move between nodes', /arrow keys/i.test(canvasTag)],
  ['index.html: the detail panel is a polite live region, so a screen reader reads the selected node', /aria-live="polite"/.test(detailTag)],
  ['index.html: the map heading text mentions the arrow keys', /arrow keys/i.test((html.match(/<h2>SKILLS MAP<\/h2><p>[^<]*<\/p>/) || [''])[0])],
  ['package.json lists check:mapkeys and check:mapkeys-wiring', /"check:mapkeys":\s*"node scripts\/check-mapkeys\.mjs"/.test(pkg) && /"check:mapkeys-wiring":\s*"node scripts\/check-mapkeys-wiring\.mjs"/.test(pkg)],
  ['CHANGELOG.md Unreleased: says the Skills map can be used with the keyboard (Tab to it, arrow keys between nodes)', /Skills map/.test(unreleased) && /keyboard/i.test(unreleased) && /arrow/i.test(unreleased)],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
