// The notes of a GitHub Release: the CHANGELOG section of one version. Run by .github/workflows/release.yml: node .github/release-notes.mjs <file to write>.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function releaseNotes(changelog, version) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('not a version: ' + version);
  const section = changelog.split(/^## /m).find((s) => s.startsWith(version + ' - ')) || '';
  const notes = section.slice(section.indexOf('\n') + 1).trim();
  if (!notes) throw new Error('CHANGELOG.md has no section for ' + version);
  return notes + '\n';
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = new URL('../', import.meta.url);
  const version = JSON.parse(readFileSync(new URL('package.json', root), 'utf8')).version;
  writeFileSync(process.argv[2], releaseNotes(readFileSync(new URL('CHANGELOG.md', root), 'utf8'), version));
  console.log('release notes for ' + version + ' written');
}
