import { readFileSync } from 'node:fs';

// Wiring checks for P119: the Skills map's physics and drawing live in src/map-engine.js and src/main.js only builds the map view, gives it the
// canvas and the ways to read the graph, the selection, the grabbed node and the reveal time from map-ctl.js, and asks it for a frame from the
// animation loop. What the engine does is tested by running it (check-map-engine.mjs); these checks only look at how the two are joined.
const read = (p) => { try { return readFileSync(p, 'utf8'); } catch (e) { return ''; } };
const main = read('src/main.js');
const eng = read('src/map-engine.js');
const port = read('scripts/check-port.mjs');
const orbWiring = read('scripts/check-orb-wiring.mjs');
const mapWiring = read('scripts/check-map-wiring.mjs');
const pkg = JSON.parse(read('package.json'));

const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/[ \t]\/\/[^\n"']*$/gm, '');
const code = stripComments(eng), mainCode = stripComments(main);
const importLine = (src, from) => (src.match(new RegExp('import\\s*\\{([^}]*)\\}\\s*from\\s*"\\./' + from.replace('.', '\\.') + '"')) || [null, ''])[1];
const names = (line) => line.split(',').map((s) => s.trim()).filter(Boolean).sort();
const exported = [...code.matchAll(/^export (?:const|var|function) ([A-Za-z_]+)/gm)].map((x) => x[1]).sort();
const start = main.indexOf('var mapView = createMapView({');
const build = start >= 0 ? main.slice(start, main.indexOf('\n  });', start) + 6) : '';
const ctlStart = main.indexOf('var mapCtl = createMap({');
const ctlBlock = ctlStart >= 0 ? main.slice(ctlStart, main.indexOf('\n  });', ctlStart) + 6) : '';
const portNames = (b) => [...b.replace(/^[^\n]*\n/, '').matchAll(/^    (\w+):/gm)].map((x) => x[1]).sort().join(',');
const gone = ['COLORS', 'KIND_LABEL', 'UNIT', 'layoutUnits', 'stepPhysics', 'smooth', 'mapState', 'mctx', 'mdpr', 'function mapFrame', 'TAU', 'createRadialGradient', 'quadraticCurveTo'];

const checks = [
  ['main.js imports createMapView from ./map-engine.js, and nothing else from it', JSON.stringify(names(importLine(main, 'map-engine.js'))) === JSON.stringify(['createMapView'])],
  ['main.js imports only Orb from ./orb-engine.js (the map engine draws the map\'s core itself)', JSON.stringify(names(importLine(main, 'orb-engine.js'))) === JSON.stringify(['Orb'])],
  ['main.js builds the map view after the map controller, with exactly these ports: canvas, graph, grabbed, selected, revealAt, devicePixelRatio, random', build !== '' && ctlStart >= 0 && ctlStart < start && portNames(build) === 'canvas,devicePixelRatio,grabbed,graph,random,revealAt,selected'],
  ['main.js: the map view draws on #mapCanvas, the same canvas the controller listens to', /var mapCanvas = \$\("mapCanvas"\);/.test(main) && /canvas: mapCanvas,/.test(ctlBlock) && /canvas: mapCanvas,/.test(build)],
  ['main.js: the map view reads the graph, the grabbed node, the selection and the reveal time from the controller each time it is asked', /graph: function \(\) \{ return mapCtl\.graph\(\); \}/.test(build) && /grabbed: function \(\) \{ return mapCtl\.grabbed\(\); \}/.test(build) && /selected: function \(\) \{ return mapCtl\.selected\(\); \}/.test(build) && /revealAt: function \(\) \{ return mapCtl\.revealAt\(\); \}/.test(build)],
  ['main.js: the map view gets the screen\'s pixel ratio and Math.random through functions (read each time)', /devicePixelRatio: function \(\) \{ return window\.devicePixelRatio; \}/.test(build) && /random: function \(\) \{ return Math\.random\(\); \}/.test(build)],
  ['main.js: a new graph restarts the layout scale through the map view (onGraph calls mapView.resetScale()) and failures are logged to the console', /onGraph: function \(\) \{ mapView\.resetScale\(\); \},\s*log: function \(m, e\) \{ console\.error\(m, e\); \}\s*\}\);/.test(ctlBlock)],
  ['main.js: the animation loop gets the map frame from the map view with the step and the time', /mapFrame: function \(dt, now\) \{ mapView\.frame\(dt, now\); \},/.test(main)],
  ['main.js: none of the map engine code is left (' + gone.join(', ') + ')', gone.every((s) => !new RegExp('\\b' + s + '\\b').test(mainCode))],
  ['map-engine.js does not touch the page or the app: no document, window, performance, requestAnimationFrame, localStorage, console, $( and no Math.random (the page gives the random numbers)', eng.length > 0 && !/\b(document|window|performance|requestAnimationFrame|localStorage|console)\b|\$\(|Math\.random/.test(code)],
  ['map-engine.js has exactly one import: coreState and drawCore from ./orb-engine.js', (eng.match(/^import /gm) || []).length === 1 && JSON.stringify(names(importLine(eng, 'orb-engine.js'))) === JSON.stringify(['coreState', 'drawCore'])],
  ['map-engine.js exports exactly COLORS, smooth, layoutUnits, stepPhysics, createMapView', JSON.stringify(exported) === JSON.stringify(['COLORS', 'createMapView', 'layoutUnits', 'smooth', 'stepPhysics'])],
  ['check-port.mjs looks for stepPhysics in src/map-engine.js (it is not in main.js any more)', /\["src\/map-engine\.js", "stepPhysics"\]/.test(port) && !/\["src\/main\.js", "stepPhysics"\]/.test(port)],
  ['check-orb-wiring.mjs expects main.js to import only Orb, and expects the map\'s use of drawCore in map-engine.js', /JSON\.stringify\(\['Orb'\]\)/.test(orbWiring) && /map-engine\.js/.test(orbWiring) && !/main\.js: the Skills map still draws its core/.test(orbWiring)],
  ['check-map-wiring.mjs reads the physics and drawing functions from map-engine.js and expects the graph to be read through the map view ports', /map-engine\.js/.test(mapWiring) && /mapView\.resetScale\(\)/.test(mapWiring)],
  ['package.json lists check:map-engine and check:map-engine-wiring', pkg.scripts['check:map-engine'] === 'node scripts/check-map-engine.mjs' && pkg.scripts['check:map-engine-wiring'] === 'node scripts/check-map-engine-wiring.mjs'],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
