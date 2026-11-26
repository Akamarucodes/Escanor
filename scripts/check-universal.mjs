import { readFileSync } from 'node:fs';

// The universal build (Apple Silicon + Intel in one app) is documented only as far as it was proven: the app was built on an
// Apple Silicon Mac and `lipo -archs` showed both slices, and the Apple Silicon half runs there. The Intel half has never been run
// on an Intel Mac. Since 0.3.0 the published download is the universal .dmg. This check keeps the script, the README and the
// CHANGELOG in step with that, and keeps the README from claiming more than was shown.
const root = new URL('../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
const pkg = JSON.parse(read('package.json'));
const readme = read('README.md');
const changelog = read('CHANGELOG.md');
const section = (text, name) => { const i = text.indexOf('\n## ' + name); return i < 0 ? '' : text.slice(i + 1).split('\n## ')[0]; };
const build = section(readme, 'Build it yourself');
const install = section(readme, 'Install');
const limits = section(readme, 'Known limits');
const release = section(changelog, '0.3.0');
const APP = 'src-tauri/target/universal-apple-darwin/release/bundle/macos/escanor.app';

const checks = [
  ['package.json: build:universal runs tauri build for universal-apple-darwin', pkg.scripts['build:universal'] === 'tauri build --target universal-apple-darwin'],
  ['package.json lists this check as check:universal', pkg.scripts['check:universal'] === 'node scripts/check-universal.mjs'],
  ['Build section: adds both Rust targets with one rustup command', build.includes('rustup target add aarch64-apple-darwin x86_64-apple-darwin')],
  ['Build section: builds the app with npm run build:universal -- --bundles app', build.includes('npm run build:universal -- --bundles app')],
  ['Build section: names where the universal app ends up', build.includes(APP)],
  ['Build section: shows the lipo -archs check and its expected output "x86_64 arm64"', /lipo -archs/.test(build) && build.includes('x86_64 arm64')],
  ['Build section: says the universal app has not been run on an Intel Mac', /not been run on an Intel Mac/i.test(build)],
  ['Build section: gives the universal dmg command and the dmg path with the current version', build.includes('CI=true npm run build:universal -- --bundles dmg') && build.includes('src-tauri/target/universal-apple-darwin/release/bundle/dmg/escanor_' + pkg.version + '_universal.dmg')],
  ['Install section: the download is the universal dmg of this version, the Apple Silicon half is the one that was run, and the Intel half has not been run on an Intel Mac', install.includes('escanor_' + pkg.version + '_universal.dmg') && /Apple Silicon/.test(install) && /not been run on an Intel Mac/i.test(install) && !/will not run on an Intel Mac/i.test(install)],
  ['Known limits: the download is universal and the Intel half has not been run on an Intel Mac', /download is universal/i.test(limits) && /not been run on an Intel Mac/i.test(limits)],
  ['Known limits: no longer says there is no build for Intel Macs', !/none for Intel Macs/i.test(limits)],
  ['Known limits: says the universal app was never run on an Intel Mac and that the voice packages were only checked on PyPI (pip download), not installed on Intel', /not been run on an Intel Mac/i.test(limits) && /pip download/.test(limits) && /PyPI/.test(limits) && /not been installed/i.test(limits)],
  ['the README makes no claim that Intel works or is supported', !/\b(runs|works|is supported|supports?) (on )?(an? )?Intel\b/i.test(readme)],
  ['CHANGELOG 0.3.0: Added entry for npm run build:universal and a Changed entry that the download is now the universal dmg, honest that the Intel half has not been run on an Intel Mac', /### Added/.test(release) && /### Changed/.test(release) && /build:universal/.test(release) && release.includes('escanor_0.3.0_universal.dmg') && /not been run on an Intel Mac/i.test(release)],
  ['CHANGELOG 0.3.0: says the pinned voice packages were checked for Intel builds with pip download, not installed on an Intel Mac', /pip download/.test(release) && /not installed on an Intel Mac/i.test(release)],
  ['CHANGELOG: the 0.3.0 release moved everything out of Unreleased (it holds only changes made after the release, listed under Fixed, Added, Changed or Removed)', (() => { const u = section(changelog, 'Unreleased').replace(/^## Unreleased/, '').trim(); return /^Nothing yet\.$/.test(u) || /^### (Added|Changed|Removed|Fixed)/.test(u); })()],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
