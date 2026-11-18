import { readFileSync, existsSync } from 'node:fs';

// The opening animation lives in its own transparent window (splash.html), so no window box is visible.
// Rust shows the real window after the splash; the main page fades in. This checks every piece and that they agree.
const read = (p) => { try { return readFileSync(p, 'utf8'); } catch (e) { return ''; } };
const conf = (() => { try { return JSON.parse(read('src-tauri/tauri.conf.json')); } catch (e) { return null; } })();
const wins = (conf && conf.app && conf.app.windows) || [];
const mainW = wins.find((w) => w.label === 'main') || {};
const splashW = wins.find((w) => w.label === 'splash') || {};
const html = read('src/splash.html');
const css = read('src/splash.css');
const index = read('src/index.html');
const styles = read('src/styles.css');
const main = read('src/main.js');
const launch = read('src-tauri/src/launch.rs');
const lib = read('src-tauri/src/lib.rs');
const reveal = read('src/reveal.js');
const pkg = JSON.parse(read('package.json') || '{}');
const caps = read('src-tauri/capabilities/default.json');

const letters = [...html.matchAll(/<span class="splash-letter">([A-Z])<\/span>/g)].map((x) => x[1]).join('');
const spMs = Number((launch.match(/pub const SPLASH_MS: u64 = (\d+);/) || [0, 0])[1]);
const out = css.match(/\.splash-stage \{[^}]*animation: splash-out (\d+)ms [a-z-]+ (\d+)ms forwards/) || [];
const outEnd = Number(out[1] || 0) + Number(out[2] || 0);
const eventRs = (launch.match(/emit\("([a-z-]+)"/) || [])[1];
const eventJs = (reveal.match(/listen\("([a-z-]+)"/) || [])[1];

const checks = [
  ['tauri.conf.json is valid JSON with two windows: main and splash', conf && wins.length === 2 && mainW.label === 'main' && splashW.label === 'splash'],
  ['main window: starts hidden, keeps its title and size', mainW.visible === false && mainW.title === 'Escanor' && mainW.width === 1280 && mainW.height === 800 && mainW.minWidth === 900 && mainW.minHeight === 600],
  ['splash window: loads splash.html', splashW.url === 'splash.html'],
  ['splash window: transparent, no frame, no shadow, not resizable (so no box shows)', splashW.transparent === true && splashW.decorations === false && splashW.shadow === false && splashW.resizable === false],
  ['splash window: centered, on top, visible from the start', splashW.center === true && splashW.alwaysOnTop === true && splashW.visible !== false],
  ['splash window: big enough for the glowing name (width 700-1000, height 200-320)', splashW.width >= 700 && splashW.width <= 1000 && splashW.height >= 200 && splashW.height <= 320],
  ['no macOSPrivateApi flag (Tauri 2.12.5 is locked and has it always on)', !(conf && conf.app && 'macOSPrivateApi' in conf.app)],
  ['capabilities still only target the main window (the splash uses no commands)', /"windows":\s*\["main"\]/.test(caps)],

  ['splash.html: the letters spell ESCANOR, one span each', letters === 'ESCANOR'],
  ['splash.html: stage, line, stylesheet splash.css, and the fonts.css link (Michroma ships in the app)', /class="splash-stage"/.test(html) && /<div class="splash-line"><\/div>/.test(html) && /href="splash\.css"/.test(html) && /href="fonts\.css"/.test(html) && !/googleapis/.test(html)],
  ['splash.html: no script, no inline style, no buttons or inputs', !/<script/.test(html) && !/<style/.test(html) && !/<(button|input|a)[\s>]/.test(html)],
  ['splash.css: page background is transparent (html and body)', /html, body \{[^}]*background: transparent/.test(css)],
  ['splash.css: no scrollbars, centered stage', /html, body \{[^}]*overflow: hidden/.test(css) && /\.splash-stage \{[^}]*display: flex;[^}]*align-items: center;[^}]*justify-content: center/.test(css)],
  ['splash.css: letters are glowing outlines that fill (outline, fill, tracking, line keyframes)', ['splash-letter', 'splash-fill', 'splash-track', 'splash-line', 'splash-out'].every((k) => new RegExp('@keyframes ' + k + ' \\{').test(css)) && /-webkit-text-stroke: 1px var\(--glow\)/.test(css)],
  ['splash.css: colours defined here (page does not load styles.css)', /--glow: #8fd8ff/.test(css) && /--glow-soft: #3a7fa6/.test(css) && /--font-display: "Michroma"/.test(css)],
  ['splash.css: each of the 7 letters has its own delay pair', [1, 2, 3, 4, 5, 6, 7].every((n) => new RegExp('\\.splash-letter:nth-child\\(' + n + '\\) \\{[^}]*animation-delay: \\d+ms, \\d+ms').test(css))],
  ['splash.css: the whole name fades out at the end (splash-out on .splash-stage)', outEnd > 0],
  ['splash.css: the fade-out ends no later than SPLASH_MS and at most 600 ms before it', spMs > 0 && outEnd <= spMs && outEnd >= spMs - 600],
  ['splash.css: reduced motion keeps the name still', /@media \(prefers-reduced-motion: reduce\) \{[^@]*\.splash-letter[^@]*animation: none[^@]*\.splash-name[^@]*animation: none/.test(css.replace(/\n\s*/g, ' '))],

  ['launch.rs: SPLASH_MS between 2500 and 4000', spMs >= 2500 && spMs <= 4000],
  ['launch.rs: window labels main and splash match the config', /pub const MAIN_LABEL: &str = "main";/.test(launch) && /pub const SPLASH_LABEL: &str = "splash";/.test(launch)],
  ['launch.rs: runs on its own thread, so the timer works even if the splash page fails', /std::thread::spawn/.test(launch) && /std::thread::sleep\(std::time::Duration::from_millis\(SPLASH_MS\)\)/.test(launch)],
  ['launch.rs: shows and focuses the main window, then closes the splash (in that order)', /\.show\(\)/.test(launch) && /set_focus\(\)/.test(launch) && launch.indexOf('.show()') < launch.indexOf('.close()')],
  ['launch.rs: emits an event to the main page after showing it', !!eventRs && launch.indexOf('.show()') < launch.indexOf('.emit(')],
  ['launch.rs: errors are logged, never unwrapped (no unwrap/expect/panic)', !/\.unwrap\(\)|\.expect\(|panic!/.test(launch)],
  ['lib.rs: declares mod launch and starts it in setup', /^mod launch;/m.test(lib) && /launch::start\(/.test(lib)],
  ['the event name in launch.rs equals the one listened to in reveal.js', !!eventRs && eventRs === eventJs],

  ['index.html: the old in-window splash overlay is gone', !/id="splash"/.test(index) && !/splash-letter/.test(index)],
  ['styles.css: no .splash rules left in the app stylesheet', !/\.splash/.test(styles)],
  ['styles.css: waiting makes the app see-through and it fades in over 400-600 ms', /\.waiting \.app \{[^}]*opacity: 0/.test(styles) && /\.app \{[^}]*transition: opacity (4|5|6)\d\dms/.test(styles)],
  ['styles.css: entering the waiting state is instant (transition: none), only leaving it fades', /\.waiting \.app \{[^}]*opacity: 0;[^}]*transition: none/.test(styles)],
  ['styles.css: reduced motion removes the fade', /@media \(prefers-reduced-motion: reduce\) \{[^@]*\.app \{[^}]*transition: none/.test(styles.replace(/\n\s*/g, ' '))],
  ['main.js: imports armReveal from ./reveal.js and no longer imports runSplash', /import \{ armReveal \} from "\.\/reveal\.js";/.test(main) && !/runSplash|splash\.js/.test(main)],
  ['main.js: arming is inside try/catch and uses the real Tauri event listen', /try \{ armReveal\(document\.body, revealEnv\(\)\); \} catch \(e\) \{/.test(main) && /listen: [\s\S]{0,200}__TAURI__\.event\.listen/.test(main)],
  ['main.js: arming happens before the state is loaded', main.indexOf('armReveal(') > -1 && main.indexOf('armReveal(') < main.indexOf('T.invoke("load_state")')],
  ['main.js: still no innerHTML, outerHTML or insertAdjacentHTML', !/innerHTML|outerHTML|insertAdjacentHTML/.test(main)],
  ['src/splash.js (the old overlay timer) is deleted', !existsSync('src/splash.js')],
  ['package.json: check:reveal and check:splash-wiring exist, old check:splash is gone', pkg.scripts && pkg.scripts['check:reveal'] === 'node scripts/check-reveal.mjs' && pkg.scripts['check:splash-wiring'] === 'node scripts/check-splash-wiring.mjs' && !('check:splash' in pkg.scripts)],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
