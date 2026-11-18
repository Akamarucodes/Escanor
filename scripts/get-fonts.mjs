// Downloads the interface fonts once, so the app ships them and never asks Google for them at launch.
// Run by hand on a Mac with internet:  npm run fonts
// It writes src/fonts/*.woff2, the licence file of each family, and src/fonts.css, then you commit them.
import { mkdirSync, writeFileSync } from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';

const CSS_URL =
  'https://fonts.googleapis.com/css2?family=Michroma&family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Mono:wght@400;500&display=swap';
// Google serves WOFF2 only to a browser it recognises.
const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15';
const WANTED = [
  ['Michroma', '400'],
  ['IBM Plex Sans', '400'],
  ['IBM Plex Sans', '500'],
  ['IBM Plex Sans', '600'],
  ['IBM Plex Mono', '400'],
  ['IBM Plex Mono', '500'],
];
// Licence files live in the google/fonts repository, one folder per family.
const LICENCES = [
  ['michroma', 'https://raw.githubusercontent.com/google/fonts/main/ofl/michroma/OFL.txt'],
  ['ibm-plex-sans', 'https://raw.githubusercontent.com/google/fonts/main/ofl/ibmplexsans/OFL.txt'],
  ['ibm-plex-mono', 'https://raw.githubusercontent.com/google/fonts/main/ofl/ibmplexmono/OFL.txt'],
];

/** Reads Google's CSS: every "/* subset *\/ @font-face { ... }" block becomes one entry. */
export function parseFontFaces(css) {
  const faces = [];
  const re = /\/\*\s*([\w-]+)\s*\*\/\s*@font-face\s*\{([^}]*)\}/g;
  let m;
  while ((m = re.exec(css))) {
    const body = m[2];
    const get = (prop) => {
      const x = new RegExp(`${prop}\\s*:\\s*([^;]+);`).exec(body);
      return x ? x[1].trim() : '';
    };
    const url = /url\(([^)]+)\)/.exec(body);
    faces.push({
      subset: m[1],
      family: get('font-family').replace(/['"]/g, ''),
      style: get('font-style'),
      weight: get('font-weight'),
      url: url ? url[1].replace(/['"]/g, '') : '',
      range: get('unicode-range'),
    });
  }
  return faces;
}

/** Only the latin subset, only WOFF2 files. */
export function pickLatin(faces) {
  return faces.filter((f) => f.subset === 'latin' && f.url.endsWith('.woff2'));
}

/** "IBM Plex Sans" at 500 becomes ibm-plex-sans-500.woff2. */
export function fontFileName(face) {
  const slug = face.family.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return `${slug}-${face.weight}.woff2`;
}

/** The @font-face rules the app loads: every file is under fonts/, no web address. */
export function buildFontsCss(faces) {
  const rules = faces.map(
    (f) =>
      `@font-face {\n  font-family: '${f.family}';\n  font-style: ${f.style};\n  font-weight: ${f.weight};\n` +
      `  font-display: ${f.family === 'Michroma' ? 'block' : 'swap'};\n` +
      `  src: url(fonts/${fontFileName(f)}) format('woff2');\n  unicode-range: ${f.range};\n}\n`,
  );
  return `/* Made by scripts/get-fonts.mjs. Do not edit by hand. Licences: src/fonts/OFL-*.txt */\n${rules.join('\n')}`;
}

async function download(url, what) {
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
  if (!res.ok) throw new Error(`${what}: HTTP ${res.status} for ${url}`);
  return res;
}

async function main() {
  const src = new URL('../src/', import.meta.url);
  const dir = new URL('fonts/', src);
  mkdirSync(dir, { recursive: true });

  const css = await (await download(CSS_URL, 'font CSS')).text();
  const latin = pickLatin(parseFontFaces(css));
  const chosen = [];
  const missing = [];
  for (const [family, weight] of WANTED) {
    const face = latin.find((f) => f.family === family && f.weight === weight && f.style === 'normal');
    if (face) chosen.push(face);
    else missing.push(`${family} ${weight}`);
  }
  if (missing.length) {
    throw new Error(
      `Google's CSS has no latin WOFF2 face for: ${missing.join(', ')}. Found ${latin.length} latin faces. Nothing was written.`,
    );
  }

  const files = [];
  for (const face of chosen) {
    const bytes = Buffer.from(await (await download(face.url, fontFileName(face))).arrayBuffer());
    if (bytes.length < 1024 || bytes.subarray(0, 4).toString('latin1') !== 'wOF2') {
      throw new Error(`${fontFileName(face)} is not a WOFF2 file (${bytes.length} bytes). Nothing was written.`);
    }
    files.push([fontFileName(face), bytes]);
  }
  const licences = [];
  for (const [name, url] of LICENCES) {
    const text = await (await download(url, `licence ${name}`)).text();
    if (!/SIL OPEN FONT LICENSE/i.test(text)) throw new Error(`licence ${name} does not look like the SIL Open Font License. Nothing was written.`);
    licences.push([`OFL-${name}.txt`, text]);
  }

  for (const [name, bytes] of files) writeFileSync(new URL(name, dir), bytes);
  for (const [name, text] of licences) writeFileSync(new URL(name, dir), text);
  writeFileSync(new URL('fonts.css', src), buildFontsCss(chosen));

  for (const [name, bytes] of files) console.log(`font     ${name}  ${bytes.length} bytes`);
  for (const [name, text] of licences) console.log(`licence  ${name}  first line: ${text.split('\n')[0].trim()}`);
  console.log(`wrote ${fileURLToPath(new URL('fonts.css', src))}`);
  console.log('Next: git add src/fonts src/fonts.css && commit, then run: npm run check:offline-ui');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(`get-fonts failed: ${e.message}`);
    process.exit(1);
  });
}
