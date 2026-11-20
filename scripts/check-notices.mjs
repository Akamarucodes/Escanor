import { readFileSync, existsSync } from 'node:fs';

const has = existsSync('THIRD_PARTY_NOTICES.md');
const notice = has ? readFileSync('THIRD_PARTY_NOTICES.md', 'utf8') : '';
const readme = readFileSync('README.md', 'utf8');
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));

const checks = [
  ['THIRD_PARTY_NOTICES.md exists', has],
  ['it names the Elfie assistant, its repository and the orb file the code comes from', notice.includes('Elfie') && notice.includes('github.com/izumiishikawa/elfie-assistant') && notice.includes('great_sage.html')],
  ['it states the MIT licence and reproduces the permission and warranty text', notice.includes('The MIT License (MIT)') && notice.includes('Permission is hereby granted, free of charge') && notice.includes('THE SOFTWARE IS PROVIDED "AS IS"')],
  ['it reproduces the copyright line exactly as the Elfie LICENSE file has it and says where and when it was read', notice.includes('Copyright (c) 2015-present 650 Industries, Inc. (aka Expo)') && /read on 2026-11-20/.test(notice)],
  ['it says that this line names Expo and not the Elfie author, instead of hiding that', /names Expo/.test(notice)],
  ['README.md links to THIRD_PARTY_NOTICES.md from the credits', /\]\(THIRD_PARTY_NOTICES\.md\)/.test(readme)],
  ['package.json: check:notices script', pkg.scripts['check:notices'] === 'node scripts/check-notices.mjs'],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
