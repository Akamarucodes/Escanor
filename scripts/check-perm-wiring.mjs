import { readFileSync } from 'node:fs';

// Settings > Permissions: main.js, index.html, styles.css, the Tauri commands, package.json and the docs all agree.
const read = (f) => { try { return readFileSync(f, 'utf8'); } catch (e) { return ''; } };
const main = read('src/main.js');
const html = read('src/index.html');
const css = read('src/styles.css');
const lib = read('src-tauri/src/lib.rs');
const store = read('src-tauri/src/store.rs');
const ctl = read('src/perm-ctl.js');
const readme = read('README.md');
const security = read('SECURITY.md');
const changelog = read('CHANGELOG.md');
const unreleased = changelog.split(/\n## 0\.3\.0 - /)[0];
const pkg = JSON.parse(read('package.json'));
const settings = html.slice(html.indexOf('id="settings"'));
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');

const checks = [
  ['index.html: Settings has a Permissions section with #permBox, after the Personality section and before Activity', /<h3>Permissions<\/h3>\s*<div id="permBox">/.test(settings) && settings.indexOf('id="permBox"') > settings.indexOf('id="personaMaster"') && settings.indexOf('id="permBox"') < settings.indexOf('id="actionLog"')],
  ['main.js imports permissionView and renderPermissions from ./perm-ui.js', /import\s*\{[^}]*\bpermissionView\b[^}]*\brenderPermissions\b[^}]*\}\s*from\s*"\.\/perm-ui\.js"/.test(main) || /import\s*\{[^}]*\brenderPermissions\b[^}]*\bpermissionView\b[^}]*\}\s*from\s*"\.\/perm-ui\.js"/.test(main)],
  ['main.js imports createPermissions from ./perm-ctl.js', /import\s*\{\s*createPermissions\s*\}\s*from\s*"\.\/perm-ctl\.js"/.test(main)],
  ['main.js builds the controller with the app invoke, a render into #permBox with renderPermissions(permissionView(data)), and the console logger', /var permCtl = createPermissions\(\{\s*invoke: function \(c, a\) \{ return a === undefined \? T\.invoke\(c\) : T\.invoke\(c, a\); \},\s*render: function \(data\) \{ permFocus\(function \(\) \{ renderPermissions\(\$\("permBox"\), permissionView\(data\), \{ revoke: function \(id\) \{ return permCtl\.revoke\(id\); \}, block: function \(tool, on\) \{ return permCtl\.setBlocked\(tool, on\); \} \}, document\); \}\); \},\s*log: function \(m, e\) \{ console\.error\(m, e\); \}\s*\}\);/.test(main)],
  ['main.js: opening Settings reloads the permissions with permCtl.load()', /function openSettings\(\) \{[^}]*permCtl\.load\(\)/.test(main)],
  ['main.js: still no innerHTML, outerHTML or insertAdjacentHTML', main.length > 0 && !/innerHTML|outerHTML|insertAdjacentHTML/.test(main)],
  ['perm-ctl.js does not touch the page or the app itself: no document, window, $(, T.invoke, console, localStorage', ctl.length > 0 && !/\bdocument\b|\bwindow\b|\$\(|\bT\.invoke|\bconsole\b|\blocalStorage\b|innerHTML/.test(strip(ctl))],
  ['perm-ctl.js asks the app for load_permissions, revoke_always_grant and set_tool_blocked', ['load_permissions', 'revoke_always_grant', 'set_tool_blocked'].every((c) => ctl.includes('"' + c + '"'))],
  ['perm-ctl.js uses createLatest from ./latest.js so only the newest answer is drawn', /import\s*\{\s*createLatest\s*\}\s*from\s*"\.\/latest\.js"/.test(ctl) && /createLatest\(\)/.test(ctl)],
  ['styles.css: the permission box, rows, folder, empty line and Revoke button rules', ['.permbox {', '.perm-grant {', '.perm-folder {', '.perm-empty {', '.perm-tool {', '.perm-revoke {'].every((s) => css.includes(s))],
  ['store.rs: the three commands load_permissions, revoke_always_grant and set_tool_blocked exist as tauri commands', ['load_permissions', 'revoke_always_grant', 'set_tool_blocked'].every((c) => new RegExp('#\\[tauri::command\\]\\s*pub fn ' + c + '\\(').test(store))],
  ['lib.rs: the three commands are registered', ['store::load_permissions', 'store::revoke_always_grant', 'store::set_tool_blocked'].every((c) => lib.includes(c))],
  ['package.json: check:perm-ui, check:perm-ctl and check:perm-wiring scripts', pkg.scripts['check:perm-ui'] === 'node scripts/check-perm-ui.mjs' && pkg.scripts['check:perm-ctl'] === 'node scripts/check-perm-ctl.mjs' && pkg.scripts['check:perm-wiring'] === 'node scripts/check-perm-wiring.mjs'],
  ['README.md: describes Settings > Permissions with revoking an Always allow folder and blocking a tool', /Settings > Permissions/.test(readme) && /revoke/i.test(readme) && /block/i.test(readme)],
  ['SECURITY.md: says a tool blocked in Settings > Permissions is refused before any card or grant, and that a saved Always allow folder can be revoked there', /Settings > Permissions/.test(security) && /blocked[^.]*(before|without)[^.]*(card|asking|ask)|refus[^.]*blocked|blocked[^.]*refus/i.test(security) && /revok/i.test(security)],
  ['CHANGELOG.md (since 0.3.0): lists the Permissions panel with Revoke and Blocked, and the database moving to version 4', /Settings > Permissions/.test(unreleased) && /Revoke/.test(unreleased) && /Blocked/.test(unreleased) && /version 4/.test(unreleased)],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
