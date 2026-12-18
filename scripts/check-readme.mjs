import { readFileSync, existsSync, readdirSync } from 'node:fs';

const readme = readFileSync('README.md', 'utf8');
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const conf = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'));
const lower = readme.toLowerCase();
const has = (s) => readme.includes(s);
const heading = (h) => new RegExp('^## ' + h + '\\s*$', 'm').test(readme);

const read = (p) => { try { return readFileSync(p, 'utf8'); } catch (e) { return ''; } };
const imgs = [...readme.matchAll(/!\[([^\]]*)\]\(([^)\s]+)\)/g)];
const localLinks = [...readme.matchAll(/\]\((?!https?:|#|mailto:)([^)\s]+)\)/g)].map((m) => m[1].split('#')[0]).filter(Boolean);
const codePaths = [...new Set([...readme.matchAll(/`((?:src|src-tauri\/src|scripts|design|docs)\/[A-Za-z0-9_.\/-]*)`/g)].map((m) => m[1]))];
const mermaid = (readme.match(/```mermaid\n([\s\S]*?)```/) || [])[1] || '';
const banner = read('docs/banner.svg');
const shotDir = 'docs/screenshots';
const shots = existsSync(shotDir) ? readdirSync(shotDir) : [];
const pngInfo = (f) => { try { const b = readFileSync(f); const ok = b.length > 24 && b.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])); return ok ? { w: b.readUInt32BE(16), h: b.readUInt32BE(20), bytes: b.length } : null; } catch (e) { return null; } };
const shotSection = readme.includes('## Screenshots') ? readme.slice(readme.indexOf('## Screenshots'), readme.indexOf('## ', readme.indexOf('## Screenshots') + 3)) : '';

const sec = (name) => { const i = readme.indexOf('## ' + name); if (i < 0) return ''; const j = readme.indexOf('\n## ', i + 3); return readme.slice(i, j < 0 ? undefined : j); };
const tables = (() => { const out = []; let cur = null; for (const line of readme.split('\n')) { if (/^\|/.test(line)) { (cur = cur || []).push(line); } else if (cur) { out.push(cur); cur = null; } } if (cur) out.push(cur); return out; })();
const cells = (l) => l.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).length;
const tableOf = (name) => { const t = sec(name).split('\n').filter((l) => /^\|/.test(l)); return t; };
const dataRows = (t) => t.slice(2);

const checks = [
  ['Where things are kept says the agent writes only in the chat\'s own folder, chat-<number>, inside the sandbox folder', /Files the agent writes \|[^\n]*~\/Projects\/escanor-sandbox\/chat-<number>/.test(readme)],
  ['README opens with a banner image that has alt text, and the file exists as a valid SVG', imgs.length > 0 && imgs[0][2] === 'docs/banner.svg' && imgs[0][1].length >= 10 && /^<svg[\s>]/.test(banner.trim()) && /<\/svg>\s*$/.test(banner)],
  ['banner: names ESCANOR, uses the app palette (void #05080c, glow #8fd8ff), no script, no external URL', /ESCANOR/.test(banner) && /#05080c/i.test(banner) && /#8fd8ff/i.test(banner) && !/<script/i.test(banner) && !/(href|src)="https?:/i.test(banner) && !/url\(https?:/i.test(banner)],
  ['every image and every local link in the README points at a file that exists (no broken images)', imgs.every((m) => existsSync(m[2])) && localLinks.every((l) => existsSync(l))],
  ['every src/, src-tauri/src/, scripts/, design/ or docs/ path named in code spans exists', codePaths.length >= 7 && codePaths.every((c) => existsSync(c))],
  ['every bare Rust file name in code spans (like `chat.rs`) exists in src-tauri/src', (() => { const n = [...new Set([...readme.matchAll(/`([a-z_]+\.rs)`/g)].map((m) => m[1]))]; return n.length >= 6 && n.every((f) => existsSync('src-tauri/src/' + f)); })()],
  ['the app icon is not used as a logo (it is still the default Tauri template icon)', !/icons\//.test(readme)],
  ['What it is mentions the opening animation (the name alone on screen, then the window opens)', /opening animation|opens with/i.test(readme) && /ESCANOR/.test(readme.slice(readme.indexOf('## What it is'), readme.indexOf('## Install')))],
  ['How it works has a mermaid diagram naming the real parts: Gemini, REA, key file, SQLite, Piper, Whisper, sandbox', heading('How it works') && ['Gemini', 'REA', 'key file', 'SQLite', 'Piper', 'Whisper', 'sandbox'].every((w) => mermaid.includes(w)) && /^(flowchart|graph) /m.test(mermaid)],
  ['the diagram only names modules that exist (chat.rs, rea.rs, sandbox.rs, keystore.rs, store.rs, tts.rs, stt.rs when written)', [...mermaid.matchAll(/\b([a-z_]+\.rs)\b/g)].every((m) => existsSync('src-tauri/src/' + m[1]))],
  ['Troubleshooting section exists', heading('Troubleshooting')],
  ['Troubleshooting quotes the real "no key" message (api_key.rs template, Gemini label from provider.rs) and the real Node.js message from toolpath.rs', has('No Google Gemini API key is available') && read('src-tauri/src/api_key.rs').includes('No {label} API key is available') && read('src-tauri/src/provider.rs').includes('label: "Google Gemini"') && has('Node.js is not installed, or Escanor cannot find it') && read('src-tauri/src/toolpath.rs').includes('Node.js is not installed, or Escanor cannot find it.')],
  ['the old technical npx message is gone from the README (the app now shows the Node.js message)', !has('cannot start npx')],
  ['Troubleshooting covers: blocked app, no key, Node.js, voice parts Missing, microphone', /blocked/i.test(readme.slice(readme.indexOf('## Troubleshooting'))) && /Missing/.test(readme.slice(readme.indexOf('## Troubleshooting'))) && /microphone/i.test(readme.slice(readme.indexOf('## Troubleshooting'))) && /Node\.js/.test(readme.slice(readme.indexOf('## Troubleshooting')))],
  ['Project layout section lists the folders src, src-tauri/src, scripts, design, docs', heading('Project layout') && ['`src/`', '`src-tauri/src/`', '`scripts/`', '`design/`', '`docs/`'].every(has)],
  ['Screenshots section exists and shows docs/screenshots/chat.png with alt text', heading('Screenshots') && /!\[[^\]]{10,}\]\(docs\/screenshots\/chat\.png\)/.test(shotSection)],
  ['every file in docs/screenshots is a real PNG at least 800 px wide and under 1.5 MB, and is used in the README', shots.length >= 1 && shots.every((f) => { const i = pngInfo(shotDir + '/' + f); return i && i.w >= 800 && i.bytes < 1500000 && readme.includes('docs/screenshots/' + f); })],
  ['Screenshots section also shows docs/screenshots/settings.png with alt text naming Settings', /!\[[^\]]*Settings[^\]]{10,}\]\(docs\/screenshots\/settings\.png\)/.test(shotSection)],
  ['the Screenshots section says the Activity list is cropped out (it shows file paths) and the history and tabs too', /Activity/.test(shotSection) && /history/i.test(shotSection) && /tabs/i.test(shotSection) && /cropped/i.test(shotSection)],
  ['the Screenshots section says these are real screenshots of the app, taken on a Mac', /real/i.test(shotSection) && /Mac/.test(shotSection)],
  ['every table is valid GitHub markdown: a separator row, and every row has the same number of cells as the header', tables.length >= 4 && tables.every((t) => t.length >= 3 && /^\|(\s*:?-{3,}:?\s*\|)+$/.test(t[1].trim()) && t.every((r) => cells(r) === cells(t[0])))],
  ['At a glance: a table with the version from tauri.conf.json, Apple Silicon, Tauri 2, Gemini, Piper, Whisper, and the unsigned status', heading('At a glance') && (() => { const t = sec('At a glance'); return t.includes('| Version | ' + conf.version + ' |') && /\| Platform \|[^|]*Apple Silicon/.test(t) && /\| Built with \|[^|]*Tauri 2/.test(t) && /\| AI \|[^|]*Gemini/.test(t) && /Piper/.test(t) && /Whisper/.test(t) && /not signed or notarized/i.test(t); })()],
  ['At a glance clearly distinguishes the offline UI from the network features that need it', (() => { const t = sec('At a glance'); return /Offline UI/i.test(t) && /chat/i.test(t) && /analys/i.test(t) && /voice setup/i.test(t) && /network/i.test(t); })()],
  ['What it is: a Feature / What you get table with at least 6 rows', (() => { const t = tableOf('What it is'); return t.length >= 8 && /^\|\s*Feature\s*\|\s*What you get\s*\|$/.test(t[0].trim()); })()],
  ['Troubleshooting: a Problem / What to do table with at least 6 rows', (() => { const t = tableOf('Troubleshooting'); return t.length >= 8 && /^\|\s*Problem\s*\|\s*What to do\s*\|$/.test(t[0].trim()); })()],
  ['Project layout: a Folder / What it is table; each folder in the first column exists, and src, src-tauri/src, scripts, design, docs are all listed', (() => { const t = tableOf('Project layout'); if (t.length < 7 || !/^\|\s*Folder\s*\|\s*What it is\s*\|$/.test(t[0].trim())) return false; const f = dataRows(t).map((r) => (r.match(/^\|\s*`([^`]+)`/) || [])[1]); return f.every((x) => x && existsSync(x)) && ['src/', 'src-tauri/src/', 'scripts/', 'design/', 'docs/'].every((x) => f.includes(x)); })()],
  ['Build it yourself: a Prerequisites subsection and numbered steps 1 (run), 2 (build the dmg), 3 (checks) with code blocks', (() => { const b = sec('Build it yourself'); return /### Prerequisites/.test(b) && /### 1\. /.test(b) && /### 2\. /.test(b) && /### 3\. /.test(b) && (b.match(/```/g) || []).length >= 6; })()],
  ['no emoji anywhere (plain, professional style)', !/\p{Extended_Pictographic}/u.test(readme)],
  ['a licence is claimed only because the repository has a LICENSE file', existsSync('LICENSE') || !/this project is (licensed|released) under|released under the \[?mit/i.test(readme)],
  ['README is no longer the Tauri template', !has('Tauri + Vanilla') && !has('Recommended IDE Setup')],
  ['README starts with the app name (heading, banner may follow)', /^# Escanor\b/m.test(readme)],
  ['sections: What it is, Install, First run, Needs, Where things are kept, Build, Credits, Limits', ['What it is', 'How it works', 'Install', 'First run', 'What it needs', 'Where things are kept', 'Build it yourself', 'Project layout', 'Credits', 'Known limits'].every(heading)],
  ['Install says the download is universal (Apple Silicon and Intel) and that the Intel half has not been run on an Intel Mac', (() => { const i = sec('Install'); return /universal/i.test(i) && /Apple Silicon/.test(i) && /Intel/.test(i) && /not been run on an Intel Mac/i.test(i); })()],
  ['Install says the app is not signed or notarized', /not signed/i.test(readme) && /not notarized/i.test(readme) && !/\b(is|are) (signed|notarized)\b/i.test(readme)],
  ['Install says how to allow a blocked app and says that it was not tested on another Mac', has('Privacy & Security') && /not (been )?tested on another Mac/i.test(readme)],
  ['First run names the three Settings sections in order: API key, Voice setup', readme.indexOf('API key') > -1 && readme.indexOf('Voice setup') > readme.indexOf('API key')],
  ['First run says where to get a free Gemini key', has('aistudio.google.com/apikey')],
  ['First run says voice setup needs internet and installs with /usr/bin/python3 from the Command Line Tools', /internet/i.test(readme) && has('/usr/bin/python3') && has('Command Line Tools')],
  ['What it needs lists Node.js for analyses and the sandbox tests (not bundled)', /Node\.js/.test(readme) && /npx/.test(readme) && /not (bundled|included)/i.test(readme)],
  ['Where things are kept: the keys folder inside the app data folder', has('com.vivekkumar.escanor') && has('Application Support') && has('/keys/')],
  ['Where things are kept says the keys are not encrypted and the app does not use the macOS Keychain, so macOS never asks for the login password', has('not encrypted') && has('does not use the macOS Keychain') && has('login password')],
  ['Where things are kept tells people who used an older version to paste their key again once', has('paste') && has('older version')],
  ['Build section gives the exact dmg command and the CI=true workaround', has('npm run tauri build -- --bundles dmg') && has('CI=true') && /Resource busy/.test(readme)],
  ['Build section gives the test commands', has('cargo test --lib') && has('npm run check:')],
  ['every disk image file name in the README carries the current version from tauri.conf.json', (() => { const v = [...readme.matchAll(/escanor_(\d+\.\d+\.\d+)_/g)].map((m) => m[1]); return v.length >= 2 && v.every((x) => x === conf.version); })()],
  ['every check script the README names exists in package.json', [...readme.matchAll(/npm run (check:[a-z-]+)/g)].every((m) => pkg.scripts[m[1]])],
  ['Credits: Alba licence line and the required Jenny (Dioco) attribution', has('Alba') && has('CC BY 4.0') && has('Jenny (Dioco)')],
  ['Credits: Piper, Whisper (faster-whisper) and REA are named', has('Piper') && has('faster-whisper') && has('REA')],
  ['Known limits: no Windows, no Intel, no per-finding REA list claims, chat needs a key', /Windows/.test(readme) && /Intel/.test(readme) && /key/.test(readme)],
  ['the version in the README matches tauri.conf.json', has(conf.version) && has('escanor_' + conf.version + '_universal.dmg')],
  ['README never contains an API key shape (AIza...) or a path of the author’s home folder', !/AIza[0-9A-Za-z_-]{10,}/.test(readme) && !/\/Users\/vivekkumar/.test(readme)],
  // Providers (P13): the README must follow provider.rs, not say that Gemini is the only choice.
  ['README names every provider label from provider.rs (so a new provider forces a README update)', (() => { const labels = [...read('src-tauri/src/provider.rs').matchAll(/label: "([^"]+)"/g)].map((m) => m[1]); return labels.length >= 3 && labels.every((l) => readme.includes(l)); })()],
  ['At a glance: the AI row names Gemini, Claude and OpenAI and says it is your own key', /\| AI \|[^|]*Gemini[^|]*Claude[^|]*OpenAI[^|]*your own/.test(sec('At a glance'))],
  ['What it is: a Providers row and an Attach row', (() => { const t = dataRows(tableOf('What it is')); return t.some((r) => /^\|\s*Providers?\s*\|/.test(r)) && t.some((r) => /^\|\s*Attach\s*\|/.test(r)); })()],
  ['What it is: the Attach row names files and the four picture types (PNG, JPEG, WebP, GIF) and says pictures are not saved in the chat', (() => { const r = dataRows(tableOf('What it is')).find((x) => /^\|\s*Attach\s*\|/.test(x)) || ''; return /files/i.test(r) && ['PNG', 'JPEG', 'WebP', 'GIF'].every((w) => r.includes(w)) && /not saved/i.test(r); })()],
  ['the diagram names the model providers (Gemini, Claude, OpenAI) and the prose no longer says Gemini decides', ['Gemini', 'Claude', 'OpenAI'].every((w) => mermaid.includes(w)) && !/Gemini decides/.test(readme)],
  ['First run: the API key step says to choose a provider, lists Claude and OpenAI, and says those two have not been tried with a working chat', (() => { const f = sec('First run'); return /provider/i.test(f) && /Claude/.test(f) && /OpenAI/.test(f) && /not been tried/i.test(f) && f.includes('aistudio.google.com/apikey'); })()],
  ['What it needs asks for an API key for the chosen provider, not only a Gemini key', (() => { const n = sec('What it needs'); return /provider/i.test(n) && !/and a Gemini API key/.test(n); })()],
  ['Where things are kept names all three key accounts, and each exists in the source', (() => { const src = read('src-tauri/src/provider.rs') + read('src-tauri/src/chat.rs'); return ['gemini-api-key', 'anthropic-api-key', 'openai-api-key'].every((a) => has(a) && src.includes(a)); })()],
  ['Troubleshooting has the real "no model that can read pictures" message from chat.rs and a row for HTTP 429 or no credit', has('has no model that can read pictures') && read('src-tauri/src/chat.rs').includes('has no model that can read pictures') && /429/.test(sec('Troubleshooting')) && /credit/i.test(sec('Troubleshooting'))],
  ['Known limits: pictures are read by Gemini only, Claude and OpenAI have not been tried, and chat needs a key for the chosen provider', (() => { const k = sec('Known limits'); return /picture/i.test(k) && /Gemini/.test(k) && /Claude/.test(k) && /OpenAI/.test(k) && /not been tried/i.test(k) && /chosen provider|selected provider/i.test(k) && !/without a Gemini key/.test(k); })()],
  ['Troubleshooting quotes the real provider-error sentences from chat.rs ("has no credits left", "is rate limiting this key", "rejected the API key") and no longer describes a raw "HTTP 429" dump', (() => { const t = sec('Troubleshooting'); const src = read('src-tauri/src/chat.rs'); return ['has no credits left', 'is rate limiting this key', 'rejected the API key'].every((p) => t.includes(p) && src.includes(p)) && !/starts with a model name/.test(t); })()],
  ['Screenshots: the Settings screenshot alt text names the provider picker and the Personality section, and the old "taken before the provider picker" note is gone', /!\[[^\]]*provider picker[^\]]*Personality[^\]]*\]\(docs\/screenshots\/settings\.png\)/.test(shotSection) && !/before the provider picker/i.test(shotSection)],
  ['Screenshots: says the "Address me as master" switch is unticked in the Settings screenshot, which is also its default (off by default, not ticked by default)', /Address me as master/.test(shotSection) && /unticked/.test(shotSection) && /off by default/.test(shotSection) && !/(^|[^n])ticked by default/.test(shotSection)],
  ['Known limits no longer says the sandbox test runner can reach the network', !/test runner can reach the network/i.test(readme)],
  ['the Build row says the sandbox tests run without network access', /Build \|[^\n]*without (any )?network/i.test(readme)],
  ['Where things are kept says hidden names (starting with a dot) are refused for written files', /Files the agent writes[^\n]*(start(s|ing)? with a dot|hidden)/i.test(readme)],
  ['README has a "What leaves your Mac" section', /^## What leaves your Mac$/m.test(readme)],
  ['What leaves your Mac names every web address the code uses: the three model hosts, huggingface.co, the npm registry (rea-agents) and PyPI', (() => { const m = /^## What leaves your Mac$([\s\S]*?)(?=^## )/m.exec(readme); const t = m ? m[1] : ''; return ['generativelanguage.googleapis.com', 'api.openai.com', 'api.anthropic.com', 'huggingface.co', 'rea-agents', 'PyPI'].every((x) => t.includes(x)); })()],
  ['What leaves your Mac warns about the Gemini free tier: Google may use what is submitted to improve its products and human reviewers may read it (terms effective March 23, 2026), a billing-enabled project is a paid service, the European Economic Area, Switzerland and the United Kingdom get the paid-service terms, and Escanor cannot see which tier a key is on', (() => { const m = /^## What leaves your Mac$([\s\S]*?)(?=^## )/m.exec(readme); return !!m && /free tier|unpaid/i.test(m[1]) && /improve/i.test(m[1]) && /human reviewers/i.test(m[1]) && /March 23, 2026/.test(m[1]) && /Cloud Billing|billing/i.test(m[1]) && /European Economic Area/.test(m[1]) && /Switzerland/.test(m[1]) && /United Kingdom/.test(m[1]) && /cannot see which tier/i.test(m[1]) && /ai\.google\.dev\/gemini-api\/terms/.test(m[1]); })()],
  ['What leaves your Mac says the interface fonts ship inside the app', (() => { const m = /^## What leaves your Mac$([\s\S]*?)(?=^## )/m.exec(readme); return !!m && /fonts (ship|are shipped) (inside|in|with) the app/i.test(m[1]); })()],
  ['What leaves your Mac says Escanor has no analytics or telemetry code of its own and that dependencies were not audited', (() => { const m = /^## What leaves your Mac$([\s\S]*?)(?=^## )/m.exec(readme); return !!m && /no (analytics|telemetry)/i.test(m[1]) && /dependencies[^.]*not (been )?audited/i.test(m[1]); })()],
  ['the README no longer says the display font is loaded from Google Fonts', !/loaded from Google Fonts/i.test(readme)],
  ['the README says the Allow card has an Allow for this chat button, kept in memory only, and no longer says every call waits for Allow with nothing else', has('Allow for this chat') && /in memory/i.test(readme) && !has('Every tool call waits for your Allow') && !/\| Safety \| Every tool call waits/.test(readme)],
  ['the README says Activity marks the calls an Allow for this chat allowed, and no longer says it does not', /Activity[^.]*marks[^.]*(grant|Allow for this chat)/i.test(readme) && !/not yet marked/i.test(readme)],
  ['the README says the Allow card says so when the chat holds text you did not write (an attached file or image, an analysis or a test output)', /holds text you did not write[^.]*the card says so/i.test(readme)],
  ['the README says the analyse card also offers Always allow this folder, which is saved on your Mac for that exact folder, and that it is only for analyses', /Always allow this folder/.test(readme) && /Always allow this folder[^.]*(exact folder|that folder)/i.test(readme) && /(saved|kept)[^.]*(database|on your Mac)/i.test(readme.slice(readme.indexOf('Always allow this folder')))],
  ['the README says reading a file needs the Allow card, reaches only this chat\'s folder, and that Permissions can block it', /Read a file/.test(readme) && /read[^.]*only[^.]*this chat's (sandbox )?folder/i.test(readme) && /Write file, Read file, Read evidence, Run tests/.test(readme)],
  ['the README says the model can read the saved evidence of an analysis by its number, never by a path, behind the Allow card', /saved evidence of an analysis[^.]*by (its )?number/i.test(readme) && /never (by )?a path/i.test(readme)],
  ['the README says a link in a reply never opens, shows its real address and has a Copy button', /\| Links \|[^\n]*never open[^\n]*real address[^\n]*Copy/i.test(readme)],
  ['the README says the app window refuses to leave its own pages, so a right-click on a link cannot take it to a web page', /\| Links \|[^\n]*window[^\n]*refuses to leave its own pages/i.test(readme) && /\| Links \|[^\n]*right-click/i.test(readme)],
  ['the README says hands-free sends what it heard by itself after four seconds, and that the Allow cards still wait', /\| Voice[^\n]*hands-free[^\n]*four seconds[^\n]*Allow card/i.test(readme)],
  ['What leaves your Mac says hands-free sends without a click, so speech it picks up can reach the provider, and that the recording itself stays on the Mac outside Live mode, which streams the voice to Google', (() => { const m = /^## What leaves your Mac$([\s\S]*?)(?=^## )/m.exec(readme); return !!m && /hands-free[^\n]*without a click/i.test(m[1]) && /other people|background/i.test(m[1]) && /recording[^\n]*(stays on your Mac|does not leave)/i.test(m[1]) && /Live[^\n]*(streams?|sends?)[^\n]*(microphone|voice|audio)[^\n]*Google/i.test(m[1]); })()],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
