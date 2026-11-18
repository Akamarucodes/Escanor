import { existsSync } from 'node:fs';

// scripts/get-fonts.mjs downloads the interface fonts once (run by hand on a Mac with internet) so the app never
// asks Google for them. This check tests its pure parts on a SYNTHETIC sample written to look like Google's CSS;
// the real download is proven only by running `npm run fonts` and reading its output.
const root = new URL('../', import.meta.url);
const exists = existsSync(new URL('scripts/get-fonts.mjs', root));
let mod = null;
let importError = '';
if (exists) {
  try { mod = await import(new URL('scripts/get-fonts.mjs', root)); } catch (e) { importError = String(e); }
}

const sample = `
/* latin-ext */
@font-face {
  font-family: 'IBM Plex Sans';
  font-style: normal;
  font-weight: 500;
  font-display: swap;
  src: url(https://fonts.gstatic.com/s/ibmplexsans/v1/ext500.woff2) format('woff2');
  unicode-range: U+0100-02BA;
}
/* latin */
@font-face {
  font-family: 'IBM Plex Sans';
  font-style: normal;
  font-weight: 500;
  font-display: swap;
  src: url(https://fonts.gstatic.com/s/ibmplexsans/v1/lat500.woff2) format('woff2');
  unicode-range: U+0000-00FF, U+0131;
}
/* latin */
@font-face {
  font-family: 'Michroma';
  font-style: normal;
  font-weight: 400;
  font-display: swap;
  src: url(https://fonts.gstatic.com/s/michroma/v1/mich.woff2) format('woff2');
  unicode-range: U+0000-00FF;
}
`;

const faces = mod && mod.parseFontFaces ? mod.parseFontFaces(sample) : [];
const latin = mod && mod.pickLatin ? mod.pickLatin(faces) : [];
const css = mod && mod.buildFontsCss ? mod.buildFontsCss(latin) : '';
const plex = latin.find((f) => f.family === 'IBM Plex Sans');

const checks = [
  ['scripts/get-fonts.mjs exists', exists],
  ['importing it does not start a download or throw', mod !== null && importError === ''],
  ['it exports parseFontFaces, pickLatin, fontFileName and buildFontsCss',
    !!mod && ['parseFontFaces', 'pickLatin', 'fontFileName', 'buildFontsCss'].every((n) => typeof mod[n] === 'function')],
  ['parseFontFaces finds the three faces in the sample', faces.length === 3],
  ['a face carries subset, family, style, weight, url and range',
    !!plex && plex.subset === 'latin' && plex.style === 'normal' && plex.weight === '500' &&
    plex.url === 'https://fonts.gstatic.com/s/ibmplexsans/v1/lat500.woff2' && plex.range.startsWith('U+0000-00FF')],
  ['pickLatin keeps only the latin subset (the latin-ext face is dropped)', latin.length === 2 && latin.every((f) => f.subset === 'latin')],
  ['fontFileName builds a plain file name from family and weight',
    !!mod && !!plex && typeof mod.fontFileName === 'function' && mod.fontFileName(plex) === 'ibm-plex-sans-500.woff2'],
  ['buildFontsCss points every url() at a file under fonts/ and names no web address',
    css.includes('url(fonts/ibm-plex-sans-500.woff2)') && css.includes('url(fonts/michroma-400.woff2)') && !/https?:/.test(css)],
  ['buildFontsCss keeps the unicode-range of each face', css.includes('unicode-range: U+0000-00FF, U+0131;')],
  ['the display font (Michroma) is block, as the splash needs; the others are swap',
    /font-family: 'Michroma';[^}]*font-display: block/.test(css) && /font-family: 'IBM Plex Sans';[^}]*font-display: swap/.test(css)],
  ['parseFontFaces on text with no faces gives an empty list', !!mod && mod.parseFontFaces('nothing here').length === 0],
];

let failed = 0;
for (const [name, ok] of checks) {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`);
  if (!ok) failed += 1;
}
if (importError) console.log(`import error: ${importError}`);
console.log(`\n${checks.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
