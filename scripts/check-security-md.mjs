import { readFileSync, existsSync } from 'node:fs';

// SECURITY.md must say how to report a problem and describe the security model as the code really is:
// what is protected, and the limits that are known today. It must not promise things the app does not do
// (signing, an offline app) and must not contain a private email address.
// The sandbox tests run under macOS sandbox-exec with every network operation denied (see sandbox.rs, proven by a Rust test).
const root = new URL('../', import.meta.url);
const exists = existsSync(new URL('SECURITY.md', root));
const text = exists ? readFileSync(new URL('SECURITY.md', root), 'utf8') : '';
const pkg = readFileSync(new URL('package.json', root), 'utf8');
const lines = text.split('\n');
const headings = lines.filter((l) => /^#{1,3} /.test(l)).map((l) => l.replace(/^#+ /, '').trim().toLowerCase());
const has = (re) => re.test(text);

const checks = [
  ['protected: analyses of the app data folder (API key files, database), of anything in it and of a folder that contains it are refused before you are asked', has(/analysis of[^.]*Application Support\/com\.vivekkumar\.escanor/i) && has(/folder that contains it/i) && has(/refused before you are asked/i)],
  ['limit: that refusal is about the folder on the card; what REA does with links inside an allowed folder has not been tested', has(/links inside[^.]*(not been|was not|is not) (tested|checked)/i)],
  ['protected: each chat has its own folder, ~/Projects/escanor-sandbox/chat-<number>, and one chat cannot write, read or run the files of another', has(/~\/Projects\/escanor-sandbox\/chat-<number>/) && has(/another chat/i)],
  ['limit: files from older versions stay in the sandbox folder itself where no chat reaches them, and deleting a chat leaves its folder on disk', has(/older versions?[^.]*stay/i) && has(/deleting a chat[^.]*(leaves|keeps)[^.]*folder/i)],
  ['protected: the app window refuses any navigation away from its own pages (the Open Link item of a right-click menu, a dropped link, a script), and navguard.rs is named', has(/window[^.]*refuses[^.]*navigat[^.]*own pages/i) && has(/Open Link/) && has(/navguard\.rs/)],
  ['SECURITY.md exists', exists],
  ['it starts with the title "# Security"', lines[0] === '# Security'],
  ['it has a "Reporting a problem" section', headings.includes('reporting a problem')],
  ['it has a "What is protected" section', headings.includes('what is protected')],
  ['it has a "Known limits" section', headings.includes('known limits')],
  ['it tells people not to post details in a public issue', has(/public issue/i)],
  ['it names the maintainer on GitHub (Akamarucodes)', has(/Akamarucodes/)],
  ['it contains no email address', !/[\w.+-]+@[\w-]+\.[\w.-]+/.test(text)],
  ['it says a tool call waits for your Allow unless you chose Allow for this chat, and is logged under Settings > Activity', has(/Allow/) && has(/Allow for this chat/) && has(/Settings > Activity/)],
  ['it no longer says every tool call waits for your Allow with nothing else', !/Every tool call waits for your Allow\.\*\*/.test(text)],
  ['it says a chat grant is kept in memory only and ends when Escanor quits or the chat is deleted', has(/in memory/i) && has(/(quit|close)[^.]*Escanor|Escanor[^.]*(quit|close)/i) && has(/deleting? (the|a) chat|chat is deleted/i)],
  ['it says a chat grant for writing never replaces a file, and remembering or forgetting is always asked', has(/never replaces? a file|never replace a file|only creates? new files/i) && has(/remember[^.]*forget[^.]*(every time|each time|always|only once)/i)],
  ['it says an analysis grant is for that exact folder only', has(/exact folder/i)],
  ['it says an analysis, a test run or an attachment cancels the write and test grants of the chat', has(/attach/i) && has(/cancel|end|revoke/i) && has(/analysis[^.]*test run|test run[^.]*analysis/i)],
  ['it says Settings > Activity marks the calls an Allow for this chat allowed, and no longer says it does not', has(/Activity[^.]*marks[^.]*grant/i) && !/not yet (say|show|mark)/i.test(text)],
  ['it says every Allow card says so while the chat holds text you did not write (an attached file or image, an analysis or a test output)', has(/holds text you did not write[^.]*Allow card[^.]*says so/i)],
  ['it says Always allow this folder is offered for analyses only, saved in the local database for that exact folder, and that REA is not sandboxed so such a folder is read without asking again', has(/Always allow this folder/) && has(/Always allow this folder[^.]*(local database|database)/i) && has(/Always allow[^.]*exact folder|exact folder[^.]*Always allow/i) && has(/(not sandboxed|is not run in the sandbox|not inside the sandbox)/i)],
  ['it says keys are kept in a private file in the app data folder (com.vivekkumar.escanor), readable only by your macOS user', has(/private file/) && has(/com\.vivekkumar\.escanor/) && has(/only (by )?your macOS user|only your macOS user/i)],
  ['limit: the key file is not encrypted and the app does not use the macOS Keychain', has(/not encrypted/i) && has(/does not use the macOS Keychain/i)],
  ['it no longer says keys live in the macOS Keychain or are never written to a file', !/live in the macOS Keychain/i.test(text) && !/never written to a file/i.test(text)],
  ['it says file writes are limited to ~/Projects/escanor-sandbox', has(/~\/Projects\/escanor-sandbox/)],
  ['protected: the sandbox tests run under sandbox-exec with every network operation denied', has(/sandbox-exec/) && has(/network operation/i)],
  ['it says the test run fails instead of starting without sandbox-exec', has(/sandbox-exec[^.]*(missing|unavailable|not available)[^.]*(not run|does not run|fails|refuses)/i)],
  ['it no longer says the test runner can reach the network', !/test runner can reach the network/i.test(text)],
  ['limit: the network denial covers only the test run, not analyses or model requests', has(/only the (sandbox )?test run/i)],
  ['protected: sandbox writes refuse names that start with a dot (such as .git/hooks or .npmrc), backslashes and invisible characters', has(/\.git\/hooks/) && has(/\.npmrc/) && has(/starts? with `\.`/) && has(/backslashes/) && has(/invisible/)],
  ['it no longer says hidden files are not blocked', !/hidden files are not blocked/i.test(text)],
  ['limit: other file names are accepted, so the path and content on the Allow card matter', has(/other (file )?names are accepted/i)],
  ['protected: the run-tests card lists every *.test.js file with its size and the run starts only those files', has(/run[- ]tests card lists/i) && has(/\*\.test\.js/) && has(/only those files/i)],
  ['limit: the run-tests card shows the text of each test file but not the files that they import', has(/run-tests card shows the text of each test file, but not the files that they import/i)],
  ['it no longer says the run-tests card lists no files', !/does not list which files|shows no path or file list/i.test(text)],
  ['limit: REA runs through npx -y with the inherited environment', has(/npx -y/) && has(/environment/i)],
  ['protected: a content-security policy limits the window to the app itself and Tauri IPC', has(/content-security policy/i) && has(/IPC/) && !/There is no content-security policy/i.test(text)],
  ['limit: the policy still allows inline styles (style-src unsafe-inline)', has(/inline styles?/i)],
  ['the interface fonts ship inside the app and nothing is loaded from Google Fonts at launch', has(/fonts (ship|are shipped|come) (inside|with|in) the app/i) && !/comes from Google Fonts|contacts Google/i.test(text)],
  ['limit: the app is not signed or notarized', has(/not signed/i) && has(/notarized/i)],
  ['limit: the universal download has an Intel half that has not been run on an Intel Mac, and Claude and OpenAI have not been tried with a live paid key', has(/universal/i) && has(/not been run on an Intel Mac/i) && has(/Claude/) && has(/OpenAI/) && has(/not been tried[^.]*live paid key/i)],
  ['it does not claim the whole app works offline', !/(works|runs) offline|no network access at all/i.test(text)],
  ['it does not claim a security audit or a guarantee', !/\b(audited|guarantee[sd]?|unbreakable|fully secure)\b/i.test(text)],
  ['protected: the test run turns node:sqlite off (--no-experimental-sqlite) because --permission does not cover it, and is refused when it cannot be turned off', has(/--no-experimental-sqlite/) && has(/node:sqlite/) && has(/(refus|not run)[^.]*sqlite|sqlite[^.]*(refus|not run)/i)],
  ['protected: sandbox-exec also denies signals to other processes, file writes outside the sandbox folder, and reads of /Users and /Volumes (except the sandbox folder and the Node install)', has(/signals? to other (processes|programs)/i) && has(/writes? outside/i) && has(/\/Users/) && has(/\/Volumes/)],
  ['it says Node\'s permission model is not a security boundary against malicious code and sandbox-exec is the real boundary', has(/permission model[^.]*(not|isn't)[^.]*(boundary|security)/i) && has(/sandbox-exec[^.]*(real|actual)|(real|actual)[^.]*sandbox-exec/i)],
  ['limit: test code can still read system files outside /Users and /Volumes, and sandbox-exec is marked deprecated by Apple', has(/system (files|folders)/i) && has(/deprecated/i)],
  ['limit: on Google\'s unpaid Gemini tier Google may use what is sent to improve its products and human reviewers may read it, and a key with a billing-enabled project is a paid service', (() => { const k = (text.split(/^## Known limits\s*$/m)[1] || ''); return /unpaid/i.test(k) && /Gemini/.test(k) && /human reviewers/i.test(k) && /improve/i.test(k) && /billing/i.test(k); })()],
  ['package.json lists this check as check:security-md', /"check:security-md":\s*"node scripts\/check-security-md\.mjs"/.test(pkg)],
  ['protected: read_file waits for the Allow card, reads only a file in the folder of the chat, refuses links, hard links and non-text files, hands over at most 16,000 bytes a time and counts as text you did not write', (() => { const p = (text.split(/^## What is protected\s*$/m)[1] || '').split(/^## /m)[0]; const l = p.split('\n').find((x) => /\*\*Reading a file/.test(x)) || ''; return /Allow card/.test(l) && /folder of the chat/i.test(l) && /hard links?/i.test(l) && /symlinks?|links/i.test(l) && /16,000 bytes/.test(l) && /did not write/i.test(l); })()],
  ['protected: read_evidence waits for the Allow card, takes a number and never a path, reads only the saved evidence of that analysis, hands over at most 16,000 bytes and counts as text you did not write', (() => { const p = (text.split(/^## What is protected\s*$/m)[1] || '').split(/^## /m)[0]; const l = p.split('\n').find((x) => /\*\*Reading saved evidence/.test(x)) || ''; return /Allow card/.test(l) && /number/.test(l) && /never a path/i.test(l) && /16,000 bytes/.test(l) && /did not write/i.test(l) && /any chat/i.test(l); })()],
  ['limit: hands-free sends what the microphone picked up without a click, so other people\'s speech can be sent', (() => { const k = (text.split(/^## Known limits\s*$/m)[1] || ''); return /hands-free[^\n]*without a click/i.test(k) && /other people|background/i.test(k); })()],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
