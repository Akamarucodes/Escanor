import { readFileSync, existsSync } from 'node:fs';

// Escanor is MIT licensed, with its own copyright line (not the copyright line of any other project).
// LICENSE must be the standard MIT text, package.json, package-lock.json and Cargo.toml must name the same licence,
// and README must say it and link the file. THIRD_PARTY_NOTICES.md keeps the notices of other projects.
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const has = (p) => existsSync(new URL('../' + p, import.meta.url));
const license = has('LICENSE') ? read('LICENSE') : '';
const readme = read('README.md');
const pkg = JSON.parse(read('package.json'));
const lock = JSON.parse(read('package-lock.json'));
const cargo = read('src-tauri/Cargo.toml');
const pkgSection = (cargo.match(/\[package\]([\s\S]*?)(?:\n\[|$)/) || [, ''])[1];
const squash = (t) => t.replace(/\s+/g, ' ').trim();

const STANDARD = `Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;

const checks = [
  ['LICENSE exists and starts with "MIT License"', has('LICENSE') && license.startsWith('MIT License\n')],
  ['LICENSE has the copyright line "Copyright (c) 2026 Akamarucodes" (the holder Cargo.toml names as author)', /^Copyright \(c\) 2026 Akamarucodes$/m.test(license) && /^authors\s*=\s*\["Akamarucodes"\]/m.test(pkgSection)],
  ['LICENSE is exactly the standard MIT permission and warranty text after the copyright line', squash(license).endsWith(squash(STANDARD)) && squash(license) === squash('MIT License Copyright (c) 2026 Akamarucodes ' + STANDARD)],
  ['LICENSE carries no other project\'s copyright (not Expo, 650 Industries, or Elfie)', has('LICENSE') && !/Expo|650 Industries|izumiishikawa|Elfie/i.test(license)],
  ['package.json says "license": "MIT"', pkg.license === 'MIT'],
  ['package-lock.json root entry says "license": "MIT" like package.json', lock.packages?.['']?.license === 'MIT' && pkg.license === 'MIT'],
  ['Cargo.toml [package] says license = "MIT"', /^license\s*=\s*"MIT"\s*$/m.test(pkgSection)],
  ['README has a License section that says MIT and links LICENSE', /^## License\s*$/m.test(readme) && /\bMIT\b/.test((readme.split(/^## License\s*$/m)[1] || '').split(/^## /m)[0]) && /\]\(LICENSE\)/.test(readme)],
  ['README says other projects keep their own licences and points at THIRD_PARTY_NOTICES.md from the License section', /THIRD_PARTY_NOTICES\.md/.test((readme.split(/^## License\s*$/m)[1] || '').split(/^## /m)[0])],
  ['THIRD_PARTY_NOTICES.md still holds the Elfie notice (the orb is ported from it)', has('THIRD_PARTY_NOTICES.md') && /Elfie/.test(read('THIRD_PARTY_NOTICES.md'))],
  ['package.json lists this check as check:license', pkg.scripts?.['check:license'] === 'node scripts/check-license.mjs'],
];

let failed = 0;
for (const [name, ok] of checks) {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`);
  if (!ok) failed++;
}
console.log(failed ? `\n${failed} of ${checks.length} license checks failed` : `\nAll ${checks.length} license checks passed`);
process.exit(failed ? 1 : 0);
