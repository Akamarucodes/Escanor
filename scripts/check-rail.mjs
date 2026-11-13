import { existsSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

// Batch 1 (sidebar shrink/grow effect). Tests src/rail.js with fake elements, then the wiring in index.html,
// styles.css and main.js. On a wide window a click on the ESCANOR logo (top of the rail) shrinks the rail to a slim
// icon strip and grows it back (animated, remembered); there is no extra icon in the tab bar. On a narrow window the
// tab bar button (only shown there) still opens the slide-over rail, and the logo closes it.
const file = resolve('src/rail.js');
let m = null;
let loadError = '';
if (existsSync(file)) { try { m = await import(pathToFileURL(file).href); } catch (e) { loadError = String(e); } } else loadError = 'src/rail.js does not exist';

const html = readFileSync('src/index.html', 'utf8');
const css = readFileSync('src/styles.css', 'utf8');
const main = readFileSync('src/main.js', 'utf8');
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const rail = html.slice(html.indexOf('<aside'), html.indexOf('</aside>'));
const tabbar = html.slice(html.indexOf('id="tabbar"'), html.indexOf('id="viewChat"'));

function fakeEl() {
  const classes = new Set(); const attrs = {};
  return { classes, attrs, classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c), toggle: (c) => { if (classes.has(c)) { classes.delete(c); return false; } classes.add(c); return true; } }, setAttribute: (k, v) => { attrs[k] = String(v); }, getAttribute: (k) => (k in attrs ? attrs[k] : null) };
}
function fakeStorage(initial, opts) {
  const o = opts || {}; const data = Object.assign({}, initial || {});
  return { data, getItem: (k) => { if (o.getThrows) throw new Error('blocked'); return k in data ? data[k] : null; }, setItem: (k, v) => { if (o.setThrows) throw new Error('blocked'); data[k] = String(v); } };
}
const t = (fn) => { try { return !!fn(); } catch (e) { return false; } };
const mediaBlock = (src, query) => { const i = src.indexOf(query); if (i < 0) return ''; let depth = 0; let started = false; for (let j = src.indexOf('{', i); j < src.length; j++) { if (src[j] === '{') { depth++; started = true; } else if (src[j] === '}') { depth--; if (started && depth === 0) return src.slice(i, j + 1); } } return ''; };
const wide = mediaBlock(css, '@media (min-width: 761px)');
const reduced = css.split('@media (prefers-reduced-motion: reduce)').slice(1).join('\n');

const checks = [
  ['src/rail.js loads and exports STORAGE_KEY, readCollapsed, applyRail, toggleRail' + (loadError ? ' (' + loadError.slice(0, 80) + ')' : ''), t(() => m && typeof m.STORAGE_KEY === 'string' && ['readCollapsed', 'applyRail', 'toggleRail'].every((n) => typeof m[n] === 'function'))],
  ['STORAGE_KEY is escanor.railCollapsed', t(() => m.STORAGE_KEY === 'escanor.railCollapsed')],
  ['readCollapsed: "1" is collapsed', t(() => m.readCollapsed(fakeStorage({ [m.STORAGE_KEY]: '1' })) === true)],
  ['readCollapsed: "0", nothing saved and junk are not collapsed', t(() => m.readCollapsed(fakeStorage({ [m.STORAGE_KEY]: '0' })) === false && m.readCollapsed(fakeStorage({})) === false && m.readCollapsed(fakeStorage({ [m.STORAGE_KEY]: 'yes' })) === false)],
  ['readCollapsed: blocked storage or no storage means not collapsed (never throws)', t(() => m.readCollapsed(fakeStorage({}, { getThrows: true })) === false && m.readCollapsed(null) === false && m.readCollapsed(undefined) === false)],
  ['applyRail(true): rail-collapsed on the app, button says it will expand', t(() => { const a = fakeEl(); const b = fakeEl(); m.applyRail(a, b, true); return a.classes.has('rail-collapsed') && b.attrs['aria-expanded'] === 'false' && b.attrs['aria-label'] === 'Expand sidebar'; })],
  ['applyRail(false): rail-collapsed removed, button says it will collapse', t(() => { const a = fakeEl(); const b = fakeEl(); a.classes.add('rail-collapsed'); m.applyRail(a, b, false); return !a.classes.has('rail-collapsed') && b.attrs['aria-expanded'] === 'true' && b.attrs['aria-label'] === 'Collapse sidebar'; })],
  ['applyRail alone never adds rail-anim (no animation when restoring at start)', t(() => { const a = fakeEl(); const b = fakeEl(); m.applyRail(a, b, true); return !a.classes.has('rail-anim'); })],
  ['applyRail tolerates a missing app or button', t(() => { m.applyRail(null, null, true); m.applyRail(fakeEl(), null, true); m.applyRail(null, fakeEl(), true); return true; })],
  ['toggleRail on a wide window: collapses, animates, saves "1" and returns true', t(() => { const a = fakeEl(); const b = fakeEl(); const s = fakeStorage({}); const r = m.toggleRail(a, b, s, false); return r === true && a.classes.has('rail-collapsed') && a.classes.has('rail-anim') && s.data[m.STORAGE_KEY] === '1'; })],
  ['toggleRail twice: back to full width, saves "0" and returns false', t(() => { const a = fakeEl(); const b = fakeEl(); const s = fakeStorage({}); m.toggleRail(a, b, s, false); const r = m.toggleRail(a, b, s, false); return r === false && !a.classes.has('rail-collapsed') && s.data[m.STORAGE_KEY] === '0' && b.attrs['aria-expanded'] === 'true'; })],
  ['toggleRail starts from the state already on the app (restored collapsed, one click expands)', t(() => { const a = fakeEl(); const b = fakeEl(); a.classes.add('rail-collapsed'); const r = m.toggleRail(a, b, fakeStorage({}), false); return r === false && !a.classes.has('rail-collapsed'); })],
  ['toggleRail with blocked storage still toggles and does not throw', t(() => { const a = fakeEl(); const b = fakeEl(); const r = m.toggleRail(a, b, fakeStorage({}, { setThrows: true }), false); return r === true && a.classes.has('rail-collapsed'); })],
  ['toggleRail with no storage still toggles', t(() => { const a = fakeEl(); const b = fakeEl(); return m.toggleRail(a, b, null, false) === true && a.classes.has('rail-collapsed'); })],
  ['toggleRail on a narrow window opens and closes the slide-over rail and leaves the collapsed state and storage alone', t(() => { const a = fakeEl(); const b = fakeEl(); const s = fakeStorage({}); m.toggleRail(a, b, s, true); const opened = a.classes.has('open'); m.toggleRail(a, b, s, true); return opened && !a.classes.has('open') && !a.classes.has('rail-collapsed') && !a.classes.has('rail-anim') && Object.keys(s.data).length === 0; })],
  // index.html
  ['index.html: the logo at the top of the rail is a button #brandToggle with aria-expanded and a label, holding the orb canvas and the name', /<button[^>]*class="brand"[^>]*id="brandToggle"[^>]*>[\s\S]*?<canvas id="brandOrb"[\s\S]*?<span class="brand-name label">ESCANOR<\/span>[\s\S]*?<\/button>/.test(rail) && /<button[^>]*id="brandToggle"[^>]*aria-expanded="true"/.test(rail) && /<button[^>]*id="brandToggle"[^>]*aria-label="Collapse sidebar"/.test(rail) && !/<div class="brand"/.test(rail)],
  ['index.html: the tab bar button #railToggle stays only for narrow windows, without the collapse label', /<button[^>]*id="railToggle"/.test(tabbar) && !/id="railToggle"[^>]*aria-expanded/.test(tabbar)],
  ['index.html: the rail buttons have a title so the icon-only strip still names them', ['newChat', 'navChat', 'navMap', 'navSettings'].every((id) => new RegExp('<button[^>]*id="' + id + '"[^>]*title="[^"]+"').test(rail))],
  ['index.html: every rail button text sits in a span.label (it can be hidden by CSS, still read by screen readers)', (rail.match(/<span class="label">/g) || []).length >= 4 && /class="brand-name label"/.test(rail)],
  ['index.html: the + of the New chat button stays visible outside the label', /<button[^>]*id="newChat"[\s\S]*?<span aria-hidden="true">\+<\/span>\s*<span class="label">New chat<\/span>/.test(rail)],
  // styles.css
  ['styles.css: the tab bar toggle is hidden on wide windows (the logo does the job there)', /\.rail-toggle \{[^}]*display: none/.test(css)],
  ['styles.css: the tab bar toggle is shown again on narrow windows', /@media \(max-width: 760px\)[\s\S]*?\.rail-toggle \{ display: (block|grid); \}/.test(css)],
  ['styles.css: the logo button is reset (no button chrome) and shows it is clickable', /\.brand \{[^}]*background: none[^}]*border: 0/.test(css) && /\.brand \{[^}]*cursor: pointer/.test(css) && /\.brand:hover canvas/.test(css)],
  ['styles.css: the collapsed rail is 64px wide, only on wide windows', /\.app\.rail-collapsed \{[^}]*grid-template-columns: 64px minmax\(0, 1fr\)/.test(wide)],
  ['styles.css: the width change is animated, only after a user click (rail-anim)', /\.app\.rail-anim \{[^}]*transition: grid-template-columns/.test(wide)],
  ['styles.css: collapsed rail hides labels, History heading and list (opacity and visibility, so nothing pops)', /rail-collapsed \.label/.test(wide) && /rail-collapsed \.rail h2/.test(wide) && /rail-collapsed \.history/.test(wide) && /visibility: hidden/.test(wide)],
  ['styles.css: the rail clips its contents while it changes width', /\.rail \{[^}]*overflow: hidden/.test(css)],
  ['styles.css: reduced motion turns the rail animation off', /rail-anim/.test(reduced) && /transition: none/.test(reduced)],
  ['styles.css: the rail has no fixed width rule that would fight the grid on wide windows', !/\.rail \{[^}]*\bwidth: 264px/.test(css.replace(/@media \(max-width: 760px\)[\s\S]*$/, ''))],
  // main.js
  ['main.js: imports applyRail, readCollapsed and toggleRail from ./rail.js', /import\s*\{[^}]*\bapplyRail\b[^}]*\}\s*from\s*"\.\/rail\.js"/.test(main) && /import\s*\{[^}]*\breadCollapsed\b[^}]*\}\s*from\s*"\.\/rail\.js"/.test(main) && /import\s*\{[^}]*\btoggleRail\b[^}]*\}\s*from\s*"\.\/rail\.js"/.test(main)],
  ['main.js: the saved state is applied at start from localStorage, on the logo button', /applyRail\(\$\("app"\), \$\("brandToggle"\), readCollapsed\(/.test(main)],
  ['main.js: the logo click goes through toggleRail with a narrow-window test', /\$\("brandToggle"\)\.addEventListener\("click"[\s\S]{0,200}toggleRail\(\$\("app"\), \$\("brandToggle"\), railStorage\(\), railIsNarrow\(\)\)/.test(main) && /matchMedia\("\(max-width: 760px\)"\)/.test(main)],
  ['main.js: the tab bar button always acts as the narrow-window opener', /\$\("railToggle"\)\.addEventListener\("click"[\s\S]{0,200}toggleRail\(\$\("app"\), \$\("brandToggle"\), railStorage\(\), true\)/.test(main)],
  ['main.js: the old direct classList.toggle("open") on the rail button is gone', !/\$\("railToggle"\)\.addEventListener\("click", function \(\) \{ \$\("app"\)\.classList\.toggle\("open"\)/.test(main)],
  ['main.js: still no innerHTML, outerHTML or insertAdjacentHTML', !/innerHTML|outerHTML|insertAdjacentHTML/.test(main)],
  ['package.json: check:rail script', pkg.scripts['check:rail'] === 'node scripts/check-rail.mjs'],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
