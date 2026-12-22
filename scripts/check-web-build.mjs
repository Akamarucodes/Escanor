// Behaviour tests for the web version's static build (web/build.mjs, P85b). `npm run build:web` copies the window code (src/), the web files (web/) and a changed
// index.html into dist-web/, a folder of plain static files that any web server can serve. It is not part of the gate (it is not a check:*), and these tests
// build into a temporary folder. The page differs from the desktop one in exactly two places: a Content-Security-Policy that lets the page talk to the two
// providers and nothing else, and the boot script that installs the shim before src/main.js runs. Also here: every command the window code uses must be one the shim
// answers, so a new desktop command cannot silently break the browser version.
import { readFileSync, readdirSync, existsSync, mkdtempSync, writeFileSync, mkdirSync, rmSync, statSync, symlinkSync, cpSync } from 'node:fs';
import { resolve, join, dirname, relative, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';

const root = resolve(new URL('..', import.meta.url).pathname);
let mod;
try {
  mod = await import('../web/build.mjs');
} catch (e) {
  console.log('FAIL could not load web/build.mjs: ' + e.message);
  process.exit(1);
}
const { buildWeb } = mod;
const { PROVIDERS } = await import('../web/providers.js');
const { createShim } = await import('../web/shim.js');
const { createWebStore } = await import('../web/store.js');

const checks = [];
function check(name, fn) {
  let ok = false;
  try { ok = fn() === true; } catch (e) { console.log('     threw: ' + (e && e.message || e)); }
  checks.push([name, ok]);
}
async function checkAsync(name, fn) {
  let ok = false;
  try { ok = (await fn()) === true; } catch (e) { console.log('     threw: ' + (e && e.message || e)); }
  checks.push([name, ok]);
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const rd = (...p) => readFileSync(join(root, ...p), 'utf8');
const walk = (dir) => existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).flatMap((d) => d.isDirectory() ? walk(join(dir, d.name)) : [join(dir, d.name)]) : [];
const rels = (dir) => walk(dir).map((f) => relative(dir, f).split(sep).join('/')).sort();
const hashOf = (dir) => createHash('sha256').update(walk(dir).sort().map((f) => relative(dir, f) + '\0' + readFileSync(f).toString('base64')).join('\n')).digest('hex');
const msg = (fn) => { try { fn(); return null; } catch (e) { return String(e && e.message !== undefined ? e.message : e); } };

const tmp = mkdtempSync(join(tmpdir(), 'escanor-web-build-'));
const out = join(tmp, 'site');
const before = [hashOf(join(root, 'src')), hashOf(join(root, 'web'))];
let result = null, buildError = null;
try { result = buildWeb({ root, out }); } catch (e) { buildError = e; console.log('     threw while building: ' + (e && e.message || e)); }

const srcFiles = readdirSync(join(root, 'src'), { withFileTypes: true }).filter((d) => d.isFile() && /\.js$/.test(d.name)).map((d) => d.name);
const fontFiles = rels(join(root, 'src', 'fonts')).map((f) => 'fonts/' + f);
const webFiles = readdirSync(join(root, 'web')).filter((n) => /\.js$/.test(n) && n !== 'build.mjs').map((n) => 'web/' + n);
const expected = ['index.html', 'styles.css', 'fonts.css', ...srcFiles, ...fontFiles, ...webFiles].sort();

// ---------- what is in the folder ----------
check('the build ran and says which files it wrote', () => buildError === null && result !== null && Array.isArray(result.files));
check('the folder holds index.html, styles.css, fonts.css, every src/*.js, the fonts, and the web files, and nothing else', () => result !== null && same(rels(out), expected) && same(result.files, expected));
check('the web files include boot, shim, store, providers, chat, stream and agent; the build script itself is not copied', () => result !== null && ['boot', 'shim', 'store', 'providers', 'chat', 'stream', 'agent'].every((n) => expected.includes('web/' + n + '.js')) && !expected.includes('web/build.mjs') && !existsSync(join(out, 'web', 'build.mjs')));
check('the desktop splash window is not part of the site', () => existsSync(join(out, 'index.html')) && !existsSync(join(out, 'splash.html')) && !existsSync(join(out, 'splash.css')));
check('every copied file is byte for byte the source file', () => result !== null && [...srcFiles.map((f) => [join(root, 'src', f), join(out, f)]), ...webFiles.map((f) => [join(root, f), join(out, f)]), [join(root, 'src', 'styles.css'), join(out, 'styles.css')], [join(root, 'src', 'fonts.css'), join(out, 'fonts.css')], ...fontFiles.map((f) => [join(root, 'src', f), join(out, f)])].every(([a, b]) => existsSync(b) && readFileSync(a).equals(readFileSync(b))));
check('building does not change src/ or web/', () => result !== null && hashOf(join(root, 'src')) === before[0] && hashOf(join(root, 'web')) === before[1]);

// ---------- index.html ----------
const original = rd('src', 'index.html');
const page = existsSync(join(out, 'index.html')) ? readFileSync(join(out, 'index.html'), 'utf8') : '';
const cspMeta = (page.match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)" \/>/) || [])[0];
const csp = (page.match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)" \/>/) || [])[1] || '';
const directives = Object.fromEntries(csp.split(';').map((d) => d.trim()).filter(Boolean).map((d) => { const [name, ...vals] = d.split(/\s+/); return [name, vals]; }));
check('the page is the desktop page with two insertions: the security policy meta and the boot script; taking them out gives the original, byte for byte', () => {
  const boot = page.match(/\n? *<script type="module" src="web\/boot\.js"><\/script>/);
  return cspMeta !== undefined && boot !== null && page.replace(/\n? *<meta http-equiv="Content-Security-Policy" content="[^"]*" \/>/, '').replace(/\n? *<script type="module" src="web\/boot\.js"><\/script>/, '') === original;
});
check('the policy meta comes right after the charset meta, before every link and script; the boot script comes before main.js', () => {
  const at = (s) => page.indexOf(s);
  return at('<meta charset="UTF-8" />') !== -1 && at('<meta charset="UTF-8" />') < at('Content-Security-Policy') && at('Content-Security-Policy') < at('<link') && at('Content-Security-Policy') < at('<script') && at('src="web/boot.js"') !== -1 && at('src="web/boot.js"') < at('src="main.js"');
});
check('the policy: own files only, and the network is the two providers\' hosts and nothing else', () =>
  same(directives['default-src'], ["'self'"]) && same(directives['script-src'], ["'self'"]) && same(directives['connect-src'], PROVIDERS.map((p) => p.host)) &&
  same(directives['object-src'], ["'none'"]) && same(directives['base-uri'], ["'none'"]) && same(directives['form-action'], ["'none'"]) &&
  same(directives['img-src'], ["'self'", 'data:', 'blob:']) && same(directives['font-src'], ["'self'"]) && same(directives['style-src'], ["'self'", "'unsafe-inline'"]));
check('the policy has no unsafe-eval, no wildcard and no http: host', () => !/unsafe-eval|\*|http:/.test(csp) && csp.length > 100);
check('the desktop security policy of tauri.conf.json is untouched (the web page has its own)', () => /connect-src ipc: http:\/\/ipc\.localhost/.test(rd('src-tauri', 'tauri.conf.json')));

// ---------- every link in the site goes somewhere ----------
const siteJs = walk(out).filter((f) => f.endsWith('.js'));
check('every import in the site\'s scripts is a relative path to a file that is in the site', () => {
  const re = /^(?:import|export)\s[^;'"]*?\bfrom\s*["']([^"']+)["']|^import\s*["']([^"']+)["']|\bimport\s*\(\s*["']([^"']+)["']\s*\)/gm; // import and export lines, side-effect imports, import("..."); not the English word "from" in a string
  return siteJs.length > 20 && siteJs.every((f) => {
    const text = readFileSync(f, 'utf8'); let m;
    while ((m = re.exec(text)) !== null) {
      const spec = m[1] || m[2] || m[3];
      if (!/^\.\.?\//.test(spec)) return false;
      const target = resolve(dirname(f), spec);
      if (!target.startsWith(out + sep) || !existsSync(target)) return false;
    }
    return true;
  });
});
check('the page\'s links and scripts, and the font files the stylesheet names, are all in the site', () => {
  const refs = [...page.matchAll(/(?:href|src)="([^"]+)"/g)].map((m) => m[1]);
  const fonts = [...readFileSync(join(out, 'fonts.css'), 'utf8').matchAll(/url\(([^)]+)\)/g)].map((m) => m[1].replace(/['"]/g, ''));
  return refs.length >= 4 && [...refs, ...fonts].every((r) => existsSync(join(out, r)));
});

// ---------- the build never deletes ----------
check('the build script has no delete in it at all (no rmSync, unlinkSync, rmdirSync or rm)', () => { const src = rd('web', 'build.mjs'); return src.length > 500 && !/\b(rmSync|unlinkSync|rmdirSync|rm)\b/.test(src.replace(/\/\*[\s\S]*?\*\//g, '')); });
check('a folder that already holds anything, a finished build included, is refused in words and every file in it stays as it was', () => {
  const h1 = hashOf(out);
  const again = msg(() => buildWeb({ root, out }));
  const other = join(tmp, 'mine'); mkdirSync(other); writeFileSync(join(other, 'keep.txt'), 'mine');
  const m = msg(() => buildWeb({ root, out: other }));
  return again !== null && /refusing/i.test(again) && /not empty/i.test(again) && hashOf(out) === h1 && m !== null && /refusing/i.test(m) && readFileSync(join(other, 'keep.txt'), 'utf8') === 'mine' && rels(other).length === 1;
});
check('the same sources built into two new folders give the same files, byte for byte', () => { const second = join(tmp, 'site2'); buildWeb({ root, out: second }); return hashOf(second) === hashOf(out); });
check('a folder inside a new folder that does not exist yet is made as needed', () => { const deep = join(tmp, 'a', 'b', 'c'); buildWeb({ root, out: deep }); return existsSync(join(deep, 'index.html')); });
check('an empty folder that already exists is fine', () => { const empty = join(tmp, 'empty'); mkdirSync(empty); buildWeb({ root, out: empty }); return existsSync(join(empty, 'index.html')); });
check('the repository, src/, web/ and design/ are never taken as the output folder', () => {
  const sizes = () => [walk(join(root, 'src')).length, walk(join(root, 'web')).length];
  const s0 = sizes();
  const refused = [root, join(root, 'src'), join(root, 'web'), join(root, 'design'), join(root, 'src', 'fonts'), join(root, 'newfolder'), dirname(root)].map((o) => msg(() => buildWeb({ root, out: o })));
  return refused.every((m) => m !== null && /refusing/i.test(m)) && same(sizes(), s0) && existsSync(join(root, 'package.json')) && !existsSync(join(root, 'newfolder'));
});

// ---------- a link cannot smuggle the output into the repository (review R7) ----------
const linkTo = (target, name) => { const l = join(tmp, name); symlinkSync(target, l); return l; };
const repoFiles = () => [walk(join(root, 'src')).length, walk(join(root, 'web')).length, walk(join(root, 'scripts')).length];
check('R7: a folder reached through a link into src/ is refused, and nothing is written into src/', () => {
  const before = repoFiles(), l = linkTo(join(root, 'src'), 'link-src');
  const m = msg(() => buildWeb({ root, out: join(l, 'newbuild') }));
  return m !== null && /refusing/i.test(m) && same(repoFiles(), before) && !existsSync(join(root, 'src', 'newbuild'));
});
check('R7: a link to the repository itself, or to a folder that holds it, is refused as the output folder', () => {
  const before = repoFiles();
  const toRepo = msg(() => buildWeb({ root, out: linkTo(root, 'link-repo') }));
  const toParent = msg(() => buildWeb({ root, out: linkTo(dirname(root), 'link-parent') }));
  const underRepoLink = msg(() => buildWeb({ root, out: join(linkTo(root, 'link-repo2'), 'web', 'x') }));
  return [toRepo, toParent].every((m) => m !== null && /refusing/i.test(m) && /holds it/i.test(m)) && underRepoLink !== null && /refusing/i.test(underRepoLink) && same(repoFiles(), before) && !existsSync(join(root, 'web', 'x'));
});
check('R7: a repository path given through a link is still recognised: src/ is refused, dist-web is allowed', () => {
  const rl = linkTo(root, 'root-link');
  const bad = msg(() => buildWeb({ root: rl, out: join(root, 'src', 'viaroot') }));
  const good = join(tmp, 'ok-via-root-link');
  const m = msg(() => buildWeb({ root: rl, out: good }));
  return bad !== null && /refusing/i.test(bad) && !existsSync(join(root, 'src', 'viaroot')) && m === null && existsSync(join(good, 'index.html'));
});
check('R7: dist-web stays allowed when the repository is reached through a link', () => {
  const rl = linkTo(root, 'root-link-dist'), dist = join(root, 'dist-web'), existed = existsSync(dist);
  const target = join(dist, 'r7-test-' + process.pid);
  try {
    const m = msg(() => buildWeb({ root: rl, out: join(rl, 'dist-web', 'r7-test-' + process.pid) }));
    return m === null && existsSync(join(target, 'index.html'));
  } finally {
    rmSync(target, { recursive: true, force: true });
    if (!existed) rmSync(dist, { recursive: true, force: true });
  }
});
check('R7: a link to a new or empty folder outside the repository is fine and gets the whole site', () => {
  const target = join(tmp, 'real-target'); mkdirSync(target);
  const l = linkTo(target, 'link-ok');
  buildWeb({ root, out: join(l, 'site') });
  return existsSync(join(target, 'site', 'index.html')) && existsSync(join(target, 'site', 'web', 'boot.js'));
});
check('R7: the refusal of a linked folder says it in words, and the folder that was refused is the one that was asked for', () => {
  const l = linkTo(join(root, 'web'), 'link-web');
  const asked = join(l, 'again');
  const m = msg(() => buildWeb({ root, out: asked }));
  return m !== null && m.includes(asked) && /inside the repository/i.test(m);
});

check('R7: a link that points nowhere on the way to the output folder is refused in words, and nothing is made behind it', () => {
  const l = linkTo(join(root, 'src', 'not-there-yet'), 'link-dangling');
  const m = msg(() => buildWeb({ root, out: join(l, 'site') }));
  return m !== null && /refusing/i.test(m) && /points nowhere/i.test(m) && !existsSync(join(root, 'src', 'not-there-yet')) && repoFiles()[0] === walk(join(root, 'src')).length;
});

// ---------- F5: a disk that ignores the case of letters (the macOS default) ----------
// These run only on such a disk (the macOS job of CI, the Mac); on a disk that tells the spellings apart there is nothing to test.
// The repository here is a copy in the temporary folder, so a build that goes wrong never writes into the real one.
const copyHome = join(tmp, 'casecheck'), copy = join(copyHome, 'repo');
mkdirSync(copy, { recursive: true });
for (const d of ['src', 'web']) cpSync(join(root, d), join(copy, d), { recursive: true });
const otherLetters = join(copyHome, 'REPO');
if (existsSync(otherLetters)) {
  check('F5: src/ of the repository written in other letters is refused, and nothing is written into it', () => {
    const m = msg(() => buildWeb({ root: copy, out: join(otherLetters, 'src', 'newcase') }));
    return m !== null && /refusing/i.test(m) && /only dist-web/i.test(m) && !existsSync(join(copy, 'src', 'newcase'));
  });
  check('F5: the repository itself written in other letters is refused as the repository', () => {
    const m = msg(() => buildWeb({ root: copy, out: otherLetters }));
    return m !== null && /refusing/i.test(m) && /holds it/i.test(m);
  });
  check('F5: dist-web inside the repository written in other letters is still allowed', () => {
    mkdirSync(join(copy, 'dist-web'), { recursive: true });
    const m = msg(() => buildWeb({ root: copy, out: join(otherLetters, 'DIST-WEB', 'build-case') }));
    return m === null && existsSync(join(copy, 'dist-web', 'build-case', 'index.html'));
  });
} else {
  console.log('skip F5: this disk tells the case of letters apart');
}

// ---------- how it is run ----------
const pkg = JSON.parse(rd('package.json'));
check('npm run build:web runs web/build.mjs, and it is not a check (so the gate does not run it)', () => pkg.scripts['build:web'] === 'node web/build.mjs' && !Object.keys(pkg.scripts).some((k) => k.startsWith('check:') && /build-web|web\/build/.test(pkg.scripts[k])));
check('dist-web is ignored by git', () => rd('.gitignore').split('\n').map((l) => l.trim()).includes('dist-web'));

// ---------- the shim answers every command the window uses ----------
await checkAsync('every command the window code invokes is one the shim knows (none is "unknown command")', async () => {
  const names = new Set();
  for (const f of srcFiles) for (const m of rd('src', f).matchAll(/invoke\(\s*"([a-z_]+)"/g)) names.add(m[1]);
  const shim = createShim({ store: createWebStore({ storage: { getItem: () => null, setItem() {}, removeItem() {} } }) });
  if (names.size < 25) return false;
  for (const name of names) {
    try { await shim.core.invoke(name, {}); } catch (e) { if (/^unknown command/.test(String(e))) { console.log('     the shim does not know: ' + name); return false; } }
  }
  return true;
});

rmSync(tmp, { recursive: true, force: true });
let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' of ' + checks.length + ' checks FAILED' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
