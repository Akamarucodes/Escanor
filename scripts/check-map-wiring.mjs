import { readFileSync } from 'node:fs';

// Wiring checks for P70: src/main.js must hand the Skills map (the graph, the selection, the detail panel, mouse picking and dragging, the keyboard)
// to src/map-ctl.js and read the graph, the selected node, the grabbed node and the reveal time back from it for the physics and the drawing, and the
// module must stay free of the page. What the module does is tested by running it (check-map-ctl.mjs); these checks only look at how the two are joined.
const main = readFileSync('src/main.js', 'utf8');
const ctl = (() => { try { return readFileSync('src/map-ctl.js', 'utf8'); } catch (e) { return ''; } })();
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const log = readFileSync('CHANGELOG.md', 'utf8');
const css = readFileSync('src/styles.css', 'utf8');
const readme = readFileSync('README.md', 'utf8');
const security = readFileSync('SECURITY.md', 'utf8');
const unreleased = log.split(/\n## 0\.3\.0 - /)[0]; // everything since 0.3.0: Unreleased plus the 0.3.1 section (entries move there at a release)

const importLine = (src, from) => (src.match(new RegExp('import\\s*\\{([^}]*)\\}\\s*from\\s*"\\./' + from.replace('.', '\\.') + '"')) || [null, ''])[1];
const imports = (src, from, name) => new RegExp('\\b' + name + '\\b').test(importLine(src, from));
const names = (line) => line.split(',').map((s) => s.trim()).filter(Boolean).sort();
const noComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const body = (name) => { const i = main.indexOf('function ' + name + '('); return i < 0 ? '' : main.slice(i, main.indexOf('\n  }\n', i)); };
const start = main.indexOf('var mapCtl = createMap({');
const block = start >= 0 ? main.slice(start, start + 600) : '';
const gone = ['function buildMap', 'function showDetail', 'function loadMap', 'function pt(', 'function pick(', 'function endDrag', 'dragInfo', 'mapReveal', 'KIND_R', 'nextNode', '"load_analyses"', 'mapCanvas.addEventListener', 'setPointerCapture'];
const used = (main.match(/mapCtl\.(\w+)/g) || []).map((s) => s.slice('mapCtl.'.length));

const checks = [
  ['main.js imports createMap from ./map-ctl.js', imports(main, 'map-ctl.js', 'createMap')],
  ['main.js takes only messageParts from ./tools-ui.js (mapTree and analysisDetail moved to map-ctl.js, approvalView to approval-ctl.js) and no longer imports nextNode', JSON.stringify(names(importLine(main, 'tools-ui.js'))) === JSON.stringify(['messageParts']) && !/import[^;]*\bnextNode\b/.test(main)],
  ['map-ctl.js imports mapTree and analysisDetail from ./tools-ui.js and nextNode from ./map-keys.js', imports(ctl, 'tools-ui.js', 'mapTree') && imports(ctl, 'tools-ui.js', 'analysisDetail') && imports(ctl, 'map-keys.js', 'nextNode')],
  ['map-ctl.js does not touch the page or the app itself: no document, window, performance, $(, T.invoke, console, localStorage, Math.random, requestAnimationFrame and no innerHTML (everything comes in as an argument)', ctl.length > 0 && !/\bdocument\b|\bwindow\b|\bperformance\b|\$\(|\bT\.invoke|\bconsole\b|\blocalStorage\b|Math\.random|requestAnimationFrame|innerHTML|outerHTML|insertAdjacentHTML/.test(noComments(ctl))],
  ['main.js: the controller is built in the Skills map section', block.length > 200 && /var mapCtl = createMap\(\{/.test(block)],
  ['main.js: the controller gets the canvas, the #detail panel and the page document', /canvas: mapCanvas, detail: \$\("detail"\), doc: document,/.test(block)],
  ['main.js: the controller talks to the app through T.invoke (with or without arguments), reads the clock with performance.now() and random numbers with Math.random()', /invoke: function \(c, a\) \{ return a === undefined \? T\.invoke\(c\) : T\.invoke\(c, a\); \},\s*now: function \(\) \{ return performance\.now\(\); \},\s*random: function \(\) \{ return Math\.random\(\); \},/.test(block)],
  ['main.js: a new graph restarts the layout scale (onGraph sets UNIT = 1) and failures are logged to the console', /onGraph: function \(\) \{ UNIT = 1; \},\s*log: function \(m, e\) \{ console\.error\(m, e\); \}\s*\}\);/.test(block)],
  ['main.js: none of the old map code is left (' + gone.join(', ') + ')', gone.every((s) => !main.includes(s))],
  ['main.js: opening the map view calls mapCtl.open() (it sets the reveal time and loads the analyses)', /if \(v === "map"\) \{ mapCtl\.open\(\); \}/.test(main)],
  ['main.js: at the start the detail panel is filled with mapCtl.showDetail(0) just before the loop starts', /setStatus\(""\);\s*mapCtl\.showDetail\(0\);\s*requestAnimationFrame\(loop\);/.test(main)],
  ['main.js: layoutUnits, stepPhysics and mapFrame each take the graph from mapCtl.graph() at their start, and the page never assigns the graph itself', ['layoutUnits', 'stepPhysics', 'mapFrame'].every((f) => /^\s*function \w+\([^)]*\) \{\s*var [^;]*\bG = mapCtl\.graph\(\)/.test(body(f))) && !/\bG = (?!mapCtl\.graph\(\))/.test(noComments(main))],
  ['main.js: stepPhysics reads the grabbed node from mapCtl.grabbed() and mapFrame reads the selection from mapCtl.selected() and the reveal time from mapCtl.revealAt()', /mapCtl\.grabbed\(\)/.test(body('stepPhysics')) && /mapCtl\.selected\(\)/.test(body('mapFrame')) && /mapCtl\.revealAt\(\)/.test(body('mapFrame'))],
  ['main.js: the controller is used only through graph, selected, grabbed, revealAt, open and showDetail, and every one of them is used', used.every((n) => ['graph', 'selected', 'grabbed', 'revealAt', 'open', 'showDetail'].includes(n)) && ['graph', 'selected', 'grabbed', 'revealAt', 'open', 'showDetail'].every((n) => used.includes(n))],
  ['main.js: the page does not assign selection or grab state any more (no "selected =" or "grabbed =")', !/\bselected = |\bgrabbed = /.test(noComments(main))],
  ['package.json lists check:map-ctl and check:map-wiring', pkg.scripts['check:map-ctl'] === 'node scripts/check-map-ctl.mjs' && pkg.scripts['check:map-wiring'] === 'node scripts/check-map-wiring.mjs'],
  ['styles.css styles the buttons of the detail panel (.detail .actions button), the question (.ask), the note and the error', /\.detail \.actions button/.test(css) && /\.detail \.ask\b/.test(css) && /\.detail \.note\b/.test(css) && /\.detail \.error\b/.test(css)],
  ['map-ctl.js calls delete_analysis with { id: ... } (the row number only) and nothing else about the analysis', /o\.invoke\("delete_analysis", \{ id: [\w.]+ \}\)/.test(ctl)],
  ['README.md says that a saved analysis can be deleted in the Skills map, with its evidence file', /Delete this analysis[^\n]*evidence file/.test(readme)],
  ['SECURITY.md says that deleting a saved analysis is the user\'s own button, not a tool the model can call', /\*\*Deleting a saved analysis is yours alone\.\*\*[^\n]*not a tool/.test(security)],
  ['CHANGELOG.md (changes since 0.3.0): says in Added that the Skills map can delete a saved analysis with its evidence file', /### Added[\s\S]*Delete this analysis[^\n]*evidence file/.test(unreleased)],
  ['CHANGELOG.md (changes since 0.3.0): says in Fixed that the Skills map no longer lets an older, slower answer replace a newer one', /### Fixed[\s\S]*Skills map[^\n]*(older|slower|late)/i.test(unreleased)],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
