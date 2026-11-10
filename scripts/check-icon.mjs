import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';

// The app icon: every file in src-tauri/icons must be Escanor's own icon (not the default Tauri template),
// have the right size, and the .icns / .ico containers must be structurally valid.
// TEMPLATE holds the first 16 hex characters of the sha256 of each default Tauri template file (taken from the repo before the icon work).
const TEMPLATE = {
  '128x128.png': '1f3689f6374b0553', '128x128@2x.png': '69194785eef43239', '32x32.png': 'd151f11e325f7502',
  'Square107x107Logo.png': 'fd8658ff0e2c177c', 'Square142x142Logo.png': 'c348fcf2d2f2f971', 'Square150x150Logo.png': 'd46dc2bc568f911b',
  'Square284x284Logo.png': '80d93a5257c89ea5', 'Square30x30Logo.png': 'c3ce70e22ec2ed3e', 'Square310x310Logo.png': '624dd93ddb1f0d69',
  'Square44x44Logo.png': 'f9eca6f00dba41cf', 'Square71x71Logo.png': '66a6b51da8962a94', 'Square89x89Logo.png': 'fe8da53273722bb6',
  'StoreLogo.png': '5412fce324344999', 'icon.icns': '3dc10493b7de48a6', 'icon.ico': 'e38ca88e1d5490f3', 'icon.png': 'b5d93c8ec365c08b',
};
const SIZES = { '32x32.png': 32, '128x128.png': 128, '128x128@2x.png': 256, 'icon.png': 512, 'StoreLogo.png': 50 };
for (const n of [30, 44, 71, 89, 107, 142, 150, 284, 310]) SIZES['Square' + n + 'x' + n + 'Logo.png'] = n;

const buf = (p) => { try { return readFileSync(p); } catch (e) { return null; } };
const hash = (b) => createHash('sha256').update(b).digest('hex').slice(0, 16);
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const png = (b) => (b && b.length > 24 && b.subarray(0, 8).equals(PNG_SIG) ? { w: b.readUInt32BE(16), h: b.readUInt32BE(20) } : null);

function icns(b) {
  if (!b || b.length < 16 || b.subarray(0, 4).toString('latin1') !== 'icns' || b.readUInt32BE(4) !== b.length) return null;
  const out = {};
  let o = 8;
  while (o + 8 <= b.length) {
    const type = b.subarray(o, o + 4).toString('latin1');
    const len = b.readUInt32BE(o + 4);
    if (len < 8 || o + len > b.length) return null;
    out[type] = png(b.subarray(o + 8, o + len));
    o += len;
  }
  return o === b.length ? out : null;
}
function ico(b) {
  if (!b || b.length < 22 || b.readUInt16LE(0) !== 0 || b.readUInt16LE(2) !== 1) return null;
  const n = b.readUInt16LE(4);
  const sizes = [];
  for (let i = 0; i < n; i++) {
    const e = 6 + i * 16;
    if (e + 16 > b.length) return null;
    const w = b[e] || 256;
    const len = b.readUInt32LE(e + 8);
    const off = b.readUInt32LE(e + 12);
    if (off + len > b.length) return null;
    sizes.push(w);
  }
  return sizes;
}

const svg = (buf('design/icon.svg') || Buffer.alloc(0)).toString('utf8');
const ids = [...svg.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
const refs = [...svg.matchAll(/url\(#([^)]+)\)/g)].map((m) => m[1]);
const src = png(buf('design/icon-1024.png'));
const ic = icns(buf('src-tauri/icons/icon.icns'));
const icoSizes = ico(buf('src-tauri/icons/icon.ico'));
const conf = (() => { try { return JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8')); } catch (e) { return null; } })();
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));

const checks = [
  ['design/icon.svg exists, is a plain SVG, uses the app palette (void #05080c, glow #8fd8ff), no script, no external URL', /^<svg[\s>]/.test(svg.trim()) && /#05080c/i.test(svg) && /#8fd8ff/i.test(svg) && !/<script/i.test(svg) && !/(href|src)="https?:/i.test(svg) && !/url\(https?:/i.test(svg)],
  ['design/icon.svg has no text (the icon is a shape, so no font can change it)', !/<text[\s>]/i.test(svg)],
  ['design/icon.svg: every id is unique (a repeated id silently breaks gradients and clip paths)', ids.length > 0 && new Set(ids).size === ids.length],
  ['design/icon.svg: every url(#id) reference points to an existing id', refs.length > 0 && refs.every((r) => ids.includes(r))],
  ['design/icon.svg: clips the artwork to the rounded tile (a clipPath is defined and used) and has an aria-label', /<clipPath /.test(svg) && /clip-path="url\(#/.test(svg) && /aria-label="[^"]{8,}"/.test(svg)],
  ['design/icon-1024.png is a 1024 x 1024 PNG (the source the icon files come from)', !!src && src.w === 1024 && src.h === 1024],
  ['scripts/make-icons.py exists (the icon set can be rebuilt from design/icon.svg)', existsSync('scripts/make-icons.py')],
];
for (const [name, size] of Object.entries(SIZES)) {
  const b = buf('src-tauri/icons/' + name);
  const p = png(b);
  checks.push(['icons/' + name + ' is a ' + size + ' x ' + size + ' PNG', !!p && p.w === size && p.h === size]);
}
for (const [name, h] of Object.entries(TEMPLATE)) {
  const b = buf('src-tauri/icons/' + name);
  checks.push(['icons/' + name + ' is not the default Tauri template file', !!b && hash(b) !== h]);
}
checks.push(
  ['icon.icns is a valid icns container (length matches, entries parse)', !!ic],
  ['icon.icns holds PNG images for 128, 256, 512 and 1024 px (ic07, ic08, ic09, ic10) with the right sizes', !!ic && [['ic07', 128], ['ic08', 256], ['ic09', 512], ['ic10', 1024]].every(([t, s]) => ic[t] && ic[t].w === s && ic[t].h === s)],
  ['icon.icns also holds the retina and small sizes (ic11 32, ic12 64, ic13 256, ic14 512, icp4 16, icp5 32, icp6 64)', !!ic && [['ic11', 32], ['ic12', 64], ['ic13', 256], ['ic14', 512], ['icp4', 16], ['icp5', 32], ['icp6', 64]].every(([t, s]) => ic[t] && ic[t].w === s && ic[t].h === s)],
  ['icon.ico is a valid ico with 16, 32, 48 and 256 px images', !!icoSizes && [16, 32, 48, 256].every((s) => icoSizes.includes(s))],
  ['tauri.conf.json still lists the five bundle icons, and every one exists', !!conf && ['icons/32x32.png', 'icons/128x128.png', 'icons/128x128@2x.png', 'icons/icon.icns', 'icons/icon.ico'].every((i) => conf.bundle.icon.includes(i) && existsSync('src-tauri/' + i))],
  ['package.json: the check:icon script', pkg.scripts['check:icon'] === 'node scripts/check-icon.mjs'],
);

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
