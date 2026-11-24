import { readFileSync } from 'node:fs';

// The universal build (Apple Silicon + Intel in one app) is documented only as far as it was proven: the .app was built on an
// Apple Silicon Mac and `lipo -archs` showed both slices. It has never been run on an Intel Mac, and the published download is
// still the Apple Silicon one. This check keeps the script, the README and the CHANGELOG in step with that, and keeps the README
// from claiming more than was shown.
const root = new URL('../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
const pkg = JSON.parse(read('package.json'));
const readme = read('README.md');
const changelog = read('CHANGELOG.md');
const section = (text, name) => { const i = text.indexOf('\n## ' + name); return i < 0 ? '' : text.slice(i + 1).split('\n## ')[0]; };
const build = section(readme, 'Build it yourself');
const install = section(readme, 'Install');
const limits = section(readme, 'Known limits');
const unreleased = section(changelog, 'Unreleased');
const APP = 'src-tauri/target/universal-apple-darwin/release/bundle/macos/escanor.app';

const checks = [
  ['package.json: build:universal runs tauri build for universal-apple-darwin', pkg.scripts['build:universal'] === 'tauri build --target universal-apple-darwin'],
  ['package.json lists this check as check:universal', pkg.scripts['check:universal'] === 'node scripts/check-universal.mjs'],
  ['Build section: adds both Rust targets with one rustup command', build.includes('rustup target add aarch64-apple-darwin x86_64-apple-darwin')],
  ['Build section: builds the app with npm run build:universal -- --bundles app', build.includes('npm run build:universal -- --bundles app')],
  ['Build section: names where the universal app ends up', build.includes(APP)],
  ['Build section: shows the lipo -archs check and its expected output "x86_64 arm64"', /lipo -archs/.test(build) && build.includes('x86_64 arm64')],
  ['Build section: says the universal app has not been run on an Intel Mac', /not been run on an Intel Mac/i.test(build)],
  ['Install section: the published download is still Apple Silicon only and will not run on an Intel Mac', /Apple Silicon/.test(install) && /will not run on an Intel Mac/i.test(install)],
  ['Known limits: the published download is Apple Silicon only, a universal app can be built from source', /published download is for Apple Silicon only/i.test(limits) && /universal/i.test(limits) && /from source|Build it yourself/i.test(limits)],
  ['Known limits: no longer says there is no build for Intel Macs', !/none for Intel Macs/i.test(limits)],
  ['Known limits: says the universal app was never run on an Intel Mac and that the voice packages were only checked on PyPI (pip download), not installed on Intel', /not been run on an Intel Mac/i.test(limits) && /pip download/.test(limits) && /PyPI/.test(limits) && /not been installed/i.test(limits)],
  ['the README makes no claim that Intel works or is supported', !/\b(runs|works|is supported|supports?) (on )?(an? )?Intel\b/i.test(readme)],
  ['CHANGELOG Unreleased: an Added entry for npm run build:universal, honest that it was not run on an Intel Mac and the download is unchanged', /### Added/.test(unreleased) && /build:universal/.test(unreleased) && /universal/i.test(unreleased) && /not been run on an Intel Mac/i.test(unreleased) && /still the Apple Silicon one/i.test(unreleased)],
  ['CHANGELOG Unreleased: says the pinned voice packages were checked for Intel builds with pip download, not installed on an Intel Mac', /pip download/.test(unreleased) && /not installed on an Intel Mac/i.test(unreleased)],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
