// The GitHub Release (P227): a workflow that only a person starts makes a draft release for the version in package.json, with that version's CHANGELOG section as its notes.
import { readFileSync, existsSync } from 'node:fs';
import { releaseNotes } from '../.github/release-notes.mjs';

let failed = 0, ran = 0;
function check(name, fn) {
  ran++;
  let ok = false;
  try { ok = fn() === true; } catch (e) { console.log('  threw: ' + e.message); }
  if (!ok) { failed++; console.log('FAIL ' + name); }
}
const read = (p) => { const u = new URL('../' + p, import.meta.url); return existsSync(u) ? readFileSync(u, 'utf8') : ''; };
const log = '# Changelog\n\n## Unreleased\n\nNothing yet.\n\n## 2.1.0 - 2027-01-02\n\nWhat it is.\n\n### Added\n\n- A thing.\n\n## 2.0.0 - 2027-01-01\n\n- Old.\n';
const throws = (fn) => { try { fn(); return false; } catch (e) { return true; } };

check('the notes are exactly the section of that version', () => releaseNotes(log, '2.1.0') === 'What it is.\n\n### Added\n\n- A thing.\n');
check('a version with no dated section, or "Unreleased", is refused', () => throws(() => releaseNotes(log, '2.2.0')) && throws(() => releaseNotes(log, '2')) && throws(() => releaseNotes(log, 'Unreleased')));
check('the CHANGELOG has notes for the version in package.json', () => releaseNotes(read('CHANGELOG.md'), JSON.parse(read('package.json')).version).length > 100);

const wf = read('.github/workflows/release.yml');
const code = wf.split('\n').filter((l) => !l.trim().startsWith('#')).join('\n');
const uses = [...code.matchAll(/^\s*-?\s*uses:\s*(\S+)/gm)].map((m) => m[1]);
check('release.yml: only a person starts it', () => /^on:\n  workflow_dispatch:\n\n/m.test(code));
check('release.yml: from main only, on Linux', () => /if: github\.ref == 'refs\/heads\/main'/.test(code) && /runs-on: ubuntu-latest/.test(code) && !/macos/.test(code));
check('release.yml: may only read, except the one job that writes the release', () => /^permissions:\n  contents: read\n/m.test(code) && /\n    permissions:\n      contents: write\n/.test(code) && !/secrets\./.test(code));
check('release.yml: makes a draft of the commit it ran on, and refuses a version that already has a release', () =>
  /gh release create "v\$V" --draft --target "\$GITHUB_SHA"/.test(code) && /if gh release view "v\$V"[^\n]*; then[^\n]*exit 1; fi/.test(code) && /node \.github\/release-notes\.mjs/.test(code));
check('release.yml: every action is pinned to a commit', () => uses.length >= 2 && uses.every((u) => /^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/.test(u)));
check('package.json lists this check as check:release', () => /"check:release": "node scripts\/check-release\.mjs"/.test(read('package.json')));

console.log(failed ? `${failed} of ${ran} checks FAILED` : `all ${ran} checks passed`);
process.exit(failed ? 1 : 0);
