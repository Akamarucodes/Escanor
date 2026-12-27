import { readFileSync } from 'node:fs';

// Wiring checks for P46: src/main.js must use src/failure.js where a run or the chat database fails, and the stylesheet and the
// changelog must say the same thing. What the module does is tested by running it (check-failure.mjs).
const main = readFileSync('src/main.js', 'utf8');
const css = readFileSync('src/styles.css', 'utf8');
const log = readFileSync('CHANGELOG.md', 'utf8');
const unreleased = log.split('\n## 0.2.0 - ')[0]; // everything newer than 0.2.0: Unreleased, and the 0.2.1 section once it is released
const at = (needle) => main.indexOf(needle);
const read = (p) => { try { return readFileSync(p, 'utf8'); } catch (e) { return ''; } };
const chats = read('src/chats-ctl.js');
const sendCtl = read('src/send-ctl.js');

const checks = [
  ['send-ctl.js imports noChatMessage from ./failure.js; chats-ctl.js imports startupFailure and newChatFailure; run-ctl.js imports showRunFailure', /import\s*\{[^}]*\bnoChatMessage\b[^}]*\}\s*from\s*"\.\/failure\.js"/.test(sendCtl) && /import\s*\{(?=[^}]*startupFailure)(?=[^}]*newChatFailure)[^}]*\}\s*from\s*"\.\/failure\.js"/.test(chats) && /import\s*\{[^}]*\bshowRunFailure\b[^}]*\}\s*from\s*"\.\/failure\.js"/.test(read('src/run-ctl.js'))],
  ['send-ctl.js: a failed run goes through run.fail(err), which shows it with showRunFailure and gives the chat back (tested in check-run-ctl.mjs and check-send-ctl.mjs)', /\.catch\(function \(err\) \{ job\.reason = failureReason\(err\); run\.fail\(err\); \}\)/.test(sendCtl)],
  ['main.js: the failed run no longer writes the error straight into the reply body (that wiped the half answer)', !main.includes('p.textContent = "Error: "')],
  ['send-ctl.js: send looks for the open chat before it takes the busy lock, and says so on the status line when there is none (tested in check-send-ctl.mjs)', /var c = o\.chats\.current\(\);\s*if \(!c\) \{ o\.setStatus\(noChatMessage\(\)\); return; \}\s*var job = lock\(c\);/.test(sendCtl) && /function lock\(c\) \{\s*o\.setBusy\(true\);/.test(sendCtl)],
  ['send-ctl.js: the guard comes before the user message is added (send does nothing else when there is no chat)', sendCtl.indexOf('o.setStatus(noChatMessage())') > 0 && sendCtl.indexOf('o.setStatus(noChatMessage())') < sendCtl.indexOf('c.msgs.push({ r: "u"')],
  ['chats-ctl.js: a failed create_chat and a failed load_state are shown on the status line with newChatFailure and startupFailure (what they say is tested in check-chats-ctl.mjs); main.js hands the controller the status line', /o\.log\("create_chat failed", e\); o\.setStatus\(newChatFailure\(e\)\);/.test(chats) && /o\.log\("load_state failed", e\); o\.setStatus\(startupFailure\(e\)\);/.test(chats) && /setStatus: setStatus,\s*log:/.test(main)],
  ['styles.css: the note under a half answer (.run-error, .run-error-text, .run-error-hint)', /\.run-error \{/.test(css) && /\.run-error-text \{/.test(css) && /\.run-error-hint \{/.test(css)],
  ['CHANGELOG.md (newer than 0.2.0): a Fixed section that says a half answer stays on screen and is not saved', /### Fixed/.test(unreleased) && /half answer|reply that stops/i.test(unreleased) && /not saved/i.test(unreleased)],
  ['CHANGELOG.md (newer than 0.2.0) says Send with no open chat now explains itself', /no (open )?chat/i.test(unreleased) && /status line/i.test(unreleased)],
  ['send-ctl.js (P75): imports showSaveFailure from ./failure.js', /import\s*\{[^}]*\bshowSaveFailure\b[^}]*\}\s*from\s*"\.\/failure\.js"/.test(sendCtl)],
  ['send-ctl.js (P75): both add_message saves show a failed save on the page: the one for your message with "your message", the one for the reply with "this reply"; the log line stays (what is shown is tested in check-send-ctl.mjs)', (() => {
    return (sendCtl.match(/o\.invoke\(/g) || []).length === 1
      && /ask\(command, args\)\.catch\(function \(e\) \{\s*o\.log\(command \+ " failed", e\);\s*var el = box\(\);\s*if \(el\) showSaveFailure\(o\.doc, el, what, e\);/.test(sendCtl)
      && /keep\("add_message", \{ chatId: c\.id, msg: withPictures\(\{ r: "u", t: text, steps: \[\], ev: null \}, imgs\) \}, function \(\) \{ return job\.el; \}, "your message"\);/.test(sendCtl)
      && /keep\("add_message", args, function \(\) \{ return el; \}, "this reply"\);/.test(sendCtl);
  })()],
  ['CHANGELOG.md (P75, newer than 0.3.0): a Fixed entry says a message or reply that could not be saved now shows a note in the chat instead of only a line in the console', (() => { const u = log.split('\n## 0.3.0 - ')[0].split('\n## 0.3.1 - ')[0]; return /### Fixed/.test(u) && /could not be saved|cannot be saved|failed save/i.test(u) && /console/i.test(u); })()],
  ['package.json lists check:failure and check:failure-wiring', (() => { const p = readFileSync('package.json', 'utf8'); return /"check:failure":\s*"node scripts\/check-failure\.mjs"/.test(p) && /"check:failure-wiring":\s*"node scripts\/check-failure-wiring\.mjs"/.test(p); })()],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
