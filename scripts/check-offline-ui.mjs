import { readFileSync, existsSync, readdirSync } from 'node:fs';

// The window must not ask the web for anything of its own: a content-security policy that allows only the app itself
// and Tauri's IPC, and fonts that ship inside the app (src/fonts, made by `npm run fonts`).
const root = new URL('../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
const conf = JSON.parse(read('src-tauri/tauri.conf.json'));
const csp = (conf.app && conf.app.security && conf.app.security.csp) || null;
const directives = {};
if (typeof csp === 'string') {
  for (const part of csp.split(';')) {
    const [name, ...values] = part.trim().split(/\s+/);
    if (name) directives[name] = values;
  }
}
const d = (name) => directives[name] || [];
const html = { index: read('src/index.html'), splash: read('src/splash.html') };
const cssFiles = readdirSync(new URL('src/', root)).filter((f) => f.endsWith('.css'));
const cssAll = cssFiles.map((f) => [f, read(`src/${f}`)]);
const hasWeb = (text) => /https?:\/\//i.test(text);
const fontsCss = existsSync(new URL('src/fonts.css', root)) ? read('src/fonts.css') : null;
const fontUrls = fontsCss ? [...fontsCss.matchAll(/url\(([^)]+)\)/g)].map((m) => m[1].replace(/['"]/g, '')) : [];

const checks = [
  ['tauri.conf.json has a csp string (it was null)', typeof csp === 'string' && csp.length > 20],
  ["default-src is only 'self'", d('default-src').join(' ') === "'self'"],
  ["script-src is only 'self' (no unsafe-inline, no unsafe-eval)", d('script-src').join(' ') === "'self'"],
  ["no directive allows 'unsafe-eval' or a wildcard host", !/unsafe-eval|\s\*(\s|;|$)/.test(csp || '')],
  ["object-src, base-uri and frame-ancestors are 'none'", ['object-src', 'base-uri', 'frame-ancestors'].every((n) => d(n).join(' ') === "'none'")],
  ["form-action is 'none'", d('form-action').join(' ') === "'none'"],
  ["font-src is only 'self'", d('font-src').join(' ') === "'self'"],
  ["img-src allows the app, data: (thumbnails) and blob: (picked images), nothing else",
    [...d('img-src')].sort().join(' ') === "'self' blob: data:"],
  ["style-src is 'self' and 'unsafe-inline' (the page sets style attributes), no web host",
    [...d('style-src')].sort().join(' ') === "'self' 'unsafe-inline'"],
  ['connect-src allows only Tauri IPC (ipc: and http://ipc.localhost)', [...d('connect-src')].sort().join(' ') === 'http://ipc.localhost ipc:'],
  ['no https:// or http:// host appears in the policy except the IPC one', !/https?:\/\/(?!ipc\.localhost)/.test(csp || '')],
  ['index.html names no web address', !hasWeb(html.index)],
  ['splash.html names no web address', !hasWeb(html.splash)],
  ['no stylesheet in src names a web address', cssAll.every(([, text]) => !hasWeb(text))],
  ['index.html and splash.html each link fonts.css once',
    (html.index.match(/href="fonts\.css"/g) || []).length === 1 && (html.splash.match(/href="fonts\.css"/g) || []).length === 1],
  ['src/fonts.css exists (made by npm run fonts)', fontsCss !== null],
  ['fonts.css has the 6 faces: Michroma 400, IBM Plex Sans 400/500/600, IBM Plex Mono 400/500',
    fontsCss !== null && (fontsCss.match(/@font-face/g) || []).length === 6 &&
    /Michroma/.test(fontsCss) && (fontsCss.match(/IBM Plex Sans/g) || []).length === 3 && (fontsCss.match(/IBM Plex Mono/g) || []).length === 2],
  ['every url() in fonts.css is fonts/<name>.woff2 and the file exists',
    fontUrls.length === 6 && fontUrls.every((u) => /^fonts\/[a-z0-9-]+\.woff2$/.test(u) && existsSync(new URL(`src/${u}`, root)))],
  ['every font file is a real WOFF2 (starts with wOF2) and larger than 1 KB',
    fontUrls.length === 6 && fontUrls.every((u) => {
      const p = new URL(`src/${u}`, root);
      if (!existsSync(p)) return false;
      const b = readFileSync(p);
      return b.length > 1024 && b.subarray(0, 4).toString('latin1') === 'wOF2';
    })],
  ['the three licence files exist and say SIL Open Font License',
    ['michroma', 'ibm-plex-sans', 'ibm-plex-mono'].every((n) => {
      const p = new URL(`src/fonts/OFL-${n}.txt`, root);
      return existsSync(p) && /SIL OPEN FONT LICENSE/i.test(readFileSync(p, 'utf8'));
    })],
];

let failed = 0;
for (const [name, ok] of checks) {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`);
  if (!ok) failed += 1;
}
console.log(`\n${checks.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
