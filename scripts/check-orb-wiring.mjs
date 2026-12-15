import { readFileSync } from 'node:fs';

// Wiring checks for P118: the orb drawing code lives in src/orb-engine.js and src/main.js only creates the two orbs (the big one and the small
// brand one), shares the mode object and the reduced-motion setting with them, and keeps the Skills map's use of drawCore. What the engine
// draws is tested by running it (check-orb-engine.mjs); these checks only look at how the two are joined.
const read = (p) => { try { return readFileSync(p, 'utf8'); } catch (e) { return ''; } };
const main = read('src/main.js');
const eng = read('src/orb-engine.js');
const port = read('scripts/check-port.mjs');
const pkg = JSON.parse(read('package.json'));

const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
const code = stripComments(eng);
const importLine = (src, from) => (src.match(new RegExp('import\\s*\\{([^}]*)\\}\\s*from\\s*"\\./' + from.replace('.', '\\.') + '"')) || [null, ''])[1];
const names = (line) => line.split(',').map((s) => s.trim()).filter(Boolean).sort();
const exported = [...code.matchAll(/^export (?:const|var|function) ([A-Za-z_]+)/gm)].map((x) => x[1]).sort();

const checks = [
  ['main.js imports only Orb from ./orb-engine.js (the Skills map draws its core in map-engine.js)', JSON.stringify(names(importLine(main, 'orb-engine.js'))) === JSON.stringify(['Orb'])],
  ['main.js keeps the shared mode object and passes it with the reduced-motion setting and the pixel ratio to the orbs', /var world = \{ mode: "idle" \};/.test(main) && /var orbEnv = \{ world: world, reduce: reduce, devicePixelRatio: function \(\) \{ return window\.devicePixelRatio; \} \};/.test(main)],
  ['main.js creates the big orb on #orb (not fixed) and the brand orb on #brandOrb (fixed), both with the same environment', /var orb = new Orb\(\$\("orb"\), false, orbEnv\);/.test(main) && /var brand = new Orb\(\$\("brandOrb"\), true, orbEnv\);/.test(main)],
  ['main.js: none of the engine code is left (no vertices, edges, rotation, rings, icons, tool patterns, sound levels, Orb function or prototype)', !/\b(PHI|VERTS|EDGES|rotatePoint|drawRing|drawToolDiamond|ICON|TOOL_PATTERNS|iconFor|simProcessing|simSpeaking|Orb\.prototype)\b|function Orb\b|function coreState|function drawCore/.test(main)],
  ['map-engine.js: the Skills map still draws its core with drawCore on its own coreState (imported from ./orb-engine.js)', /mapState = coreState\(\)/.test(read('src/map-engine.js')) && /drawCore\(c, mapState, /.test(read('src/map-engine.js')) && /import \{ coreState, drawCore \} from "\.\/orb-engine\.js"/.test(read('src/map-engine.js'))],
  ['orb-engine.js does not touch the page or the app: no document, window, performance, requestAnimationFrame, localStorage, console or $(', !/\b(document|window|performance|requestAnimationFrame|localStorage|console)\b|\$\(/.test(code)],
  ['orb-engine.js has no imports', (eng.match(/^import /gm) || []).length === 0],
  ['orb-engine.js exports exactly Orb, ICON, TOOL_ICONS, iconFor, coreState, drawCore, drawToolDiamond, simProcessing, simSpeaking', JSON.stringify(exported) === JSON.stringify(['ICON', 'Orb', 'TOOL_ICONS', 'coreState', 'drawCore', 'drawToolDiamond', 'iconFor', 'simProcessing', 'simSpeaking'].sort())],
  ['check-port.mjs looks for drawToolDiamond in src/orb-engine.js (it is not in main.js any more)', /\["src\/orb-engine\.js", "drawToolDiamond"\]/.test(port) && !/\["src\/main\.js", "drawToolDiamond"\]/.test(port)],
  ['package.json lists check:orb-engine and check:orb-wiring', pkg.scripts['check:orb-engine'] === 'node scripts/check-orb-engine.mjs' && pkg.scripts['check:orb-wiring'] === 'node scripts/check-orb-wiring.mjs'],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
