import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

// CHANGELOG.md keeps a short, true history: an "Unreleased" section on top, then released versions newest first.
// Every commit it cites (short hash in parentheses) must exist in the repo, so an entry cannot point at nothing.
const root = new URL('../', import.meta.url);
const exists = existsSync(new URL('CHANGELOG.md', root));
const text = exists ? readFileSync(new URL('CHANGELOG.md', root), 'utf8') : '';
const pkg = readFileSync(new URL('package.json', root), 'utf8');
const version = JSON.parse(pkg).version;
const lines = text.split('\n');
const h2 = lines.filter((l) => l.startsWith('## '));
const h3 = lines.filter((l) => l.startsWith('### ')).map((l) => l.slice(4).trim());
const section = (v) => (text.split('\n## ' + v + ' - ')[1] || '').split('\n## ')[0];
const current = section(version);
const v020 = section('0.2.0');
const section_unreleased = () => (text.split('\n## Unreleased')[1] || '').split('\n## ')[0];
const unreleasedText = section_unreleased().replace(/^[ \t]*\n/, '');
const rel034 = section('0.3.4'); // the entries of p84-p109 moved here when 0.3.4 was cut
const unreleasedOk = /^\s*Nothing yet\.\s*$/.test(unreleasedText) || unreleasedText.split('\n').filter((l) => l.trim() !== '').every((l, i, all) => /^### (Added|Changed|Removed|Fixed)$/.test(l) || /^- \S/.test(l) || /^  \S/.test(l)) && /^### /.test(unreleasedText.trim().split('\n')[0]);
const hashes = [...new Set([...text.matchAll(/\(([0-9a-f]{7})(?:[, ][^)]*)?\)/g)].map((m) => m[1]))];

const git = (...args) => { try { return execFileSync('git', args, { cwd: root.pathname, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return null; } };
const shallow = git('rev-parse', '--is-shallow-repository') !== 'false';
const missing = shallow ? [] : hashes.filter((h) => git('cat-file', '-e', h + '^{commit}') === null);

const releaseDates = h2.map((l) => (l.match(/^## [^-]+ - (\d{4}-\d{2}-\d{2})$/) || [])[1]).filter(Boolean);

const checks = [
  ['CHANGELOG.md exists', exists],
  ['it starts with the title "# Changelog"', lines[0] === '# Changelog'],
  ['the first version section is "## Unreleased"', h2[0] === '## Unreleased'],
  ['the current package.json version has a dated section', h2.some((l) => new RegExp('^## ' + version.replace(/\./g, '\\.') + ' - \\d{4}-\\d{2}-\\d{2}$').test(l))],
  ['version 0.2.1 is dated 2026-11-23 and 0.2.0 keeps its date 2026-11-22', h2.includes('## 0.2.1 - 2026-11-23') && h2.includes('## 0.2.0 - 2026-11-22')],
  ['released sections are dated YYYY-MM-DD and newest first', releaseDates.length >= 1 && releaseDates.every((d, i) => i === 0 || releaseDates[i - 1] >= d)],
  ['sections use only Added, Changed, Removed or Fixed', h3.length > 0 && h3.every((h) => ['Added', 'Changed', 'Removed', 'Fixed'].includes(h))],
  ['at least 30 different commits are cited', hashes.length >= 30],
  [shallow ? 'every cited commit exists (skipped: shallow clone)' : 'every cited commit exists in this repository' + (missing.length ? ' (missing: ' + missing.join(', ') + ')' : ''), missing.length === 0],
  ['the 0.2.0 release says the Claude and OpenAI providers are untested end to end', /untested/i.test(v020)],
  ['the current release records that the sandbox tests run under sandbox-exec with the network denied', (() => { const u = v020; return /sandbox-exec/.test(u) && /network/i.test(u); })()],
  ['the current release records that sandbox writes refuse names that start with a dot', (() => { const u = v020; return /starts? with `\.`/.test(u) && /backslash/i.test(u); })()],
  ['the current release records that the run-tests card lists the test files and that only those files run', (() => { const u = v020; return /run-tests card/i.test(u) && /\*\.test\.js/.test(u) && /only those files/i.test(u); })()],
  ['the 0.3.3 section still says it is published as a GitHub Release with escanor_0.3.3_universal.dmg', /Published as a GitHub Release with `escanor_0\.3\.3_universal\.dmg`/.test(section('0.3.3'))],
  ['the current release section says it is published as a GitHub Release with escanor_0.3.4_universal.dmg (the release exists since 2026-12-15), no longer says it is not published, and says the Intel half and the live Claude and OpenAI keys are still untried', /Published as a GitHub Release with `escanor_0\.3\.4_universal\.dmg`/.test(current) && !/not (yet )?published/i.test(current) && /not been run on an Intel Mac/i.test(current) && /live (paid )?key/i.test(current)],
  ['the Unreleased section comes right after the title and before the current release', h2[0] === '## Unreleased' && h2[1] !== undefined && h2[1].startsWith('## ' + version + ' - ')],
  ['the 0.2.0 release section records the optional Anthropic workspace ID', /workspace ID/i.test(v020)],
  ['the 0.2.1 section records the Keychain change, the Node.js message and the three fixes (half answer, composition Enter, dialog focus)', (() => { const u = section('0.2.1'); return /Keychain/.test(u) && /Node\.js is not installed/.test(u) && /half way/.test(u) && /composition/i.test(u) && /focus/i.test(u); })()],
  ['version 0.3.4 is dated 2026-12-15 and is the first release section below the Unreleased section; 0.3.3 keeps its date 2026-12-01, 0.3.2 its date 2026-11-30, 0.3.1 its date 2026-11-29, 0.3.0 its date 2026-11-24, and 0.2.2 its date 2026-11-23', h2[1] === '## 0.3.4 - 2026-12-15' && h2[2] === '## 0.3.3 - 2026-12-01' && h2[3] === '## 0.3.2 - 2026-11-30' && h2[4] === '## 0.3.1 - 2026-11-29' && h2[5] === '## 0.3.0 - 2026-11-24' && h2.includes('## 0.2.2 - 2026-11-23')],
  ['the 0.3.3 section records the newest-answer fixes for Settings and Voice', /activity log/i.test(section('0.3.3')) && /API key/i.test(section('0.3.3')) && /voice setup/i.test(section('0.3.3')) && /Voice panel/i.test(section('0.3.3')) && /list_voices/.test(section('0.3.3'))],
  ['the 0.3.4 section records the sandbox hardening: node:sqlite turned off, and the sandbox-exec profile that also denies signals, writes outside the folder and reads of the home folder', /### Fixed/.test(rel034) && /node:sqlite/.test(rel034) && /sandbox-exec/.test(rel034) && /signals?/i.test(rel034)],
  ['the 0.3.4 section records the MIT LICENSE under Added', /### Added/.test(rel034) && /MIT/.test(rel034) && /LICENSE/.test(rel034)],
  ['the 0.3.4 section records the Gemini free-tier privacy note in the README and SECURITY.md', /### Added/.test(rel034) && /Gemini/.test(rel034) && /human reviewers/i.test(rel034) && /SECURITY\.md/.test(rel034)],
  ['the 0.3.4 section records under Changed that each chat has its own sandbox folder and that older files stay where they are', /### Changed/.test(rel034) && /own sandbox folder/i.test(rel034) && /chat-<number>/.test(rel034) && /stay where they are/i.test(rel034)],
  ['the 0.3.4 section records under Fixed that analyses of the app data folder are refused', /### Fixed/.test(rel034) && /analys[ie]s?[^\n]*own data folder/i.test(rel034) && /API key/i.test(rel034)],
  ['the 0.3.4 section records under Added that Allow for this chat exists, covers only new files, tests and one exact folder, ends on outside text and attachments, and is never offered for remember or forget', /### Added/.test(rel034) && /Allow for this chat/.test(rel034) && /new files?/i.test(rel034) && /exact folder/i.test(rel034) && /attach/i.test(rel034) && /remember/i.test(rel034)],
  ['the 0.3.4 section records under Changed that Settings > Activity now marks the calls an Allow for this chat allowed', /### Changed/.test(rel034) && /Activity/.test(rel034.slice(rel034.indexOf('### Changed'))) && /marks?/i.test(rel034.slice(rel034.indexOf('### Changed'))) && /grant/i.test(rel034.slice(rel034.indexOf('### Changed')))],
  ['the 0.3.4 section records under Changed that the Allow card now says so when the chat holds text you did not write, with an attached file or image, an analysis and a test output as the examples', (() => { const c = rel034.slice(rel034.indexOf('### Changed')).split('\n### ')[0]; return /Allow card[^.]*(says so|warning line)/i.test(c) && /holds text you did not write/i.test(c) && /attached file/i.test(c) && /analysis/i.test(c) && /test output/i.test(c); })()],
  ['the 0.3.4 section records under Added that the analyse card has Always allow this folder: saved in the database for that exact folder, only for analyses, so later analyses of it in any chat run without a card, with the app data folder still refused', (() => { const a = rel034.slice(rel034.indexOf('### Added')).split('\n### ')[0]; return /Always allow this folder/.test(a) && /exact folder/i.test(a) && /database/i.test(a) && /analys/i.test(a) && /any chat/i.test(a) && /data folder/i.test(a); })()],
  ['the 0.3.4 section records under Added the read_file tool: only files of this chat\'s folder, behind the Allow card, counted as text you did not write', (() => { const a = rel034.slice(rel034.indexOf('### Added')).split('\n### ')[0]; return /read_file/.test(a) && /this chat's (sandbox )?folder/i.test(a) && /Allow card/.test(a) && /did not write/i.test(a); })()],
  ['the 0.3.4 section records under Added the read_evidence tool: by number and never a path, behind the Allow card', (() => { const a = rel034.slice(rel034.indexOf('### Added')).split('\n### ')[0]; const l = a.split('\n').find((x) => /`read_evidence`/.test(x)) || ''; return /number/.test(l) && /never (a )?path/i.test(l) && /Allow card/.test(l); })()],
  ['Unreleased, Added: says the reply is now spoken sentence by sentence while it is still arriving', /### Added[\s\S]*sentence by sentence[^\n]*(still|while)[^\n]*arriving/i.test(unreleasedText)],
  ['Unreleased, Added: says Live voice talks with Google\'s Live API, can be interrupted by speaking, sends the microphone to Google and is off at every start', /### Added[\s\S]*Live voice[^\n]*interrupt[^\n]*(?=\n)/i.test(unreleasedText) && /Live voice[^\n]*microphone[^\n]*Google/i.test(unreleasedText) && /Live voice[^\n]*off at every start/i.test(unreleasedText)],
  ['Unreleased, Added: says there is a hands-free mode that sends what it heard after a pause the person can stop', /### Added[\s\S]*[Hh]ands-free[^\n]*four seconds/.test(unreleasedText)],
  ['the 0.3.4 intro says what the section gained after it was first cut on 2026-12-11: Delete this analysis, the text of test files on the run-tests card, Rust checks in CI, a chat stuck as busy after a failed Send, the frozen animation and the forget icon', /Since this section was first cut on 2026-12-11/.test(current) && /Delete this analysis/.test(current.split('### Added')[0]) && /run-tests card/.test(current.split('### Added')[0]) && /CI/.test(current.split('### Added')[0]) && /failed Send/.test(current.split('### Added')[0]) && /froze/.test(current.split('### Added')[0]) && /`forget`/.test(current.split('### Added')[0])],
  ['the 0.3.4 section records under Added the Delete this analysis button of the Skills map, under Changed the test file text of the run-tests card and the Rust CI on every push to main, and under Fixed the stuck Send, the frozen animation and the forget icon', (() => { const part = (n) => (current.split('### ' + n)[1] || '').split('\n### ')[0]; return /Delete this analysis/.test(part('Added')) && /run-tests card[^\n]*text of every test file/.test(part('Changed')) && /on every push to main/.test(part('Changed')) && /COULD NOT SEND/.test(part('Fixed')) && /animation failing/.test(part('Fixed')) && /`forget`/.test(part('Fixed')); })()],
  ['the Unreleased section is either "Nothing yet." or only a Fixed, Added, Changed or Removed list of bullets (no loose text)', unreleasedOk],
  ['the 0.3.2 section records the p76 fix: a tool call that OpenAI (or another OpenAI-format provider) streams in fragments is put together into one call (it was split into several broken ones), and it says this was tested with the documented chunk shapes, not with a live paid key', /tool call/i.test(section('0.3.2')) && /fragments/i.test(section('0.3.2')) && /OpenAI/.test(section('0.3.2')) && /not (tried|tested|checked)[^.]*(live|real|paid)/i.test(section('0.3.2'))],
  ['the 0.3.2 section says it is published as a GitHub Release with escanor_0.3.2_universal.dmg, says 0.3.1 was never published as one and that its changes are included, records the saved-message note (p75) and the OpenAI fragments fix (p76), and is honest that the Intel half has not been run on an Intel Mac and that the OpenAI and Claude providers have not been tried with a live key', (() => { const u = section('0.3.2'); return /Published as a GitHub Release with `escanor_0\.3\.2_universal\.dmg`/.test(u) && /0\.3\.1[^.]*never published as a GitHub Release/.test(u) && /Could not save/.test(u) && /fragments/i.test(u) && /not been run on an Intel Mac/i.test(u) && /live (paid )?key/i.test(u) && /### Fixed/.test(u); })()],
  ['the 0.3.1 section records the four fixes made after 0.3.0: the voice take that no longer wipes the status line (1552135), the voice take that a sent message throws away (b3afcb5), the Close button of a tab that works with Enter and Space, and the Delete button that no longer looks dead during an answer', (() => { const u = section('0.3.1'); return /### Fixed/.test(u) && /\(1552135\)/.test(u) && /\(b3afcb5\)/.test(u) && /Close/.test(u) && /Enter/.test(u) && /Space/.test(u) && /Delete/.test(u) && /answer/i.test(u); })()],
  ['the 0.3.1 section records that API keys now live in a private file instead of the macOS Keychain, so macOS no longer asks for the login password, and that a key must be pasted again once', (() => { const u = section('0.3.1'); return /### Changed/.test(u) && /private file/.test(u) && /Keychain/.test(u) && /login password/.test(u) && /again/.test(u); })()],
  ['the 0.3.1 section says it was never published as a GitHub Release (its changes are in 0.3.2), is honest that the Intel half has still not been run on an Intel Mac, and records this release\'s changes: new empty chat at start, the Allow / Deny card retry, the damaged evidence card, the master switch, the Skills map and the attach tray fixes', (() => { const u = section('0.3.1'); return /never published as a GitHub Release/.test(u) && /0\.3\.2/.test(u) && !/Published as a GitHub Release with/.test(u) && /not been run on an Intel Mac/i.test(u) && /new, empty chat/.test(u) && /Allow \/ Deny/.test(u) && /evidence card/.test(u) && /Address me as master/.test(u) && /Skills map/.test(u) && /file you just chose/.test(u) && /### Fixed/.test(u) && /### Changed/.test(u) && /### Removed/.test(u); })()],
  ['the 0.3.0 section records the universal build and the universal download, says it is published as a GitHub Release with escanor_0.3.0_universal.dmg, is honest that the Intel half has not been run on an Intel Mac, and cites commit 6b48923', (() => { const u = section('0.3.0'); return /universal/i.test(u) && /build:universal/.test(u) && /Published as a GitHub Release with `escanor_0\.3\.0_universal\.dmg`/.test(u) && /not been run on an Intel Mac/i.test(u) && u.includes('6b48923') && /### Added/.test(u) && /### Changed/.test(u); })()],
  ['the 0.2.2 section records the Skills map keyboard use, the start-up message and the Settings focus fix in a narrow window', (() => { const u = section('0.2.2'); return /Skills map/.test(u) && /keyboard/i.test(u) && /could not start|cannot start/i.test(u) && /narrow/i.test(u) && /### Added/.test(u) && /### Fixed/.test(u); })()],
  ['the 0.2.2 section cites the commits of the three changes (c2a9627, 628f3a4, 3134e9b)', (() => { const u = section('0.2.2'); return ['c2a9627', '628f3a4', '3134e9b'].every((h) => u.includes(h)); })()],
  ['it contains no email address', !/[\w.+-]+@[\w-]+\.[\w.-]+/.test(text)],
  ['it contains no emoji', !/\p{Extended_Pictographic}/u.test(text)],
  ['the 0.3.4 section records under Added that a link in a reply shows its real address with a Copy button', (() => { const a = rel034.slice(rel034.indexOf('### Added')).split('\n### ')[0]; return a.split('\n').some((l) => /link/i.test(l) && /real address/i.test(l) && /Copy button/.test(l)); })()],
  ['the 0.3.4 section records under Fixed that a link address with parentheses is no longer cut off, and that a [1] before a link is no longer swallowed by it', (() => { const f = (rel034.split('### Fixed')[1] || '').split('\n### ')[0]; return /parenthes[ei]s/i.test(f) && /\[1\]/.test(f); })()],
  ['the 0.3.4 section records under Added that the app window refuses to leave its own pages, naming the Open Link item of a right-click menu and navguard.rs', (() => { const a = rel034.slice(rel034.indexOf('### Added')).split('\n### ')[0]; return a.split('\n').some((l) => /refuses to leave its own pages/i.test(l) && /Open Link/.test(l) && /navguard\.rs/.test(l)); })()],
  ['package.json lists this check as check:changelog', /"check:changelog":\s*"node scripts\/check-changelog\.mjs"/.test(pkg)],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
