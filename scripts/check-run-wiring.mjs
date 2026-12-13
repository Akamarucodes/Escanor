import { readFileSync } from 'node:fs';

// Wiring checks for P56: src/main.js must hand the events of an answer to src/run-ctl.js, and the module must stay free of the page.
// What the module does is tested by running it (check-run-ctl.mjs); these checks only look at how the two are joined.
const main = readFileSync('src/main.js', 'utf8');
const sendCtl = (() => { try { return readFileSync('src/send-ctl.js', 'utf8'); } catch (e) { return ''; } })();
const run = (() => { try { return readFileSync('src/run-ctl.js', 'utf8'); } catch (e) { return ''; } })();
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const mainImport = (name, from) => new RegExp('import\\s*\\{[^}]*\\b' + name + '\\b[^}]*\\}\\s*from\\s*"\\./' + from + '"').test(main);
const runImport = (name, from) => new RegExp('import\\s*\\{[^}]*\\b' + name + '\\b[^}]*\\}\\s*from\\s*"\\./' + from + '"').test(run);
const gone = ['finish(', 'toolRequest', 'toolStart', 'toolProgress', 'toolDone', 'toolDenied', 'toolFailed', 'afterTool', 'ovState', 'ovTimer', 'testViews'];

const checks = [
  ['main.js imports createRun from ./run-ctl.js', mainImport('createRun', 'run-ctl.js')],
  ['main.js no longer imports what only the run handler used (ANALYZE, toolLabel, doneLabel, statusFor, testView, savedEvidence, overlayStart, overlayProgress, overlayDone, overlayFail, showRunFailure)',
    !['ANALYZE', 'toolLabel', 'doneLabel', 'statusFor', 'testView', 'savedEvidence', 'overlayStart', 'overlayProgress', 'overlayDone', 'overlayFail', 'showRunFailure'].some((n) => new RegExp('import\\s*\\{[^}]*\\b' + n + '\\b[^}]*\\}\\s*from').test(main))],
  ['main.js imports nothing from ./tools-ui.js any more (approvalView moved to approval-ctl.js in P71, messageParts to msgs-ui.js in P116) and still imports renderOverlay from ./overlay.js', !/from\s*"\.\/tools-ui\.js"/.test(main) && mainImport('renderOverlay', 'overlay.js')],
  ['run-ctl.js imports its tool and overlay helpers from ./tools-ui.js, ./overlay.js and ./failure.js',
    runImport('ANALYZE', 'tools-ui.js') && runImport('toolLabel', 'tools-ui.js') && runImport('doneLabel', 'tools-ui.js') && runImport('statusFor', 'tools-ui.js') && runImport('testView', 'tools-ui.js') && runImport('savedEvidence', 'tools-ui.js')
      && runImport('overlayStart', 'overlay.js') && runImport('overlayProgress', 'overlay.js') && runImport('overlayDone', 'overlay.js') && runImport('overlayFail', 'overlay.js') && runImport('showRunFailure', 'failure.js')],
  ['send-ctl.js builds the run (through makeRun) after the reply box exists, and main.js makes it with createRun({ el: r.el, body: r.body, doc: document, ... })', /var body = o\.doc\.createElement\("div"\); body\.className = "md"; el\.appendChild\(body\);[\s\S]{0,400}run = o\.makeRun\(\{\s*el: el, body: body,/.test(sendCtl) && /return createRun\(\{\s*el: r\.el, body: r\.body, doc: document,/.test(main)],
  ['main.js: the run gets the shared orb state, the status line, the orb and the real timers', /world: world, setStatus: setStatus, orb: orb,/.test(main) && /setInterval: function \(fn, ms\) \{ return setInterval\(fn, ms\); \}/.test(main) && /clearInterval: function \(id\) \{ clearInterval\(id\); \}/.test(main)],
  ['main.js: the run gets the card builders, renderOverlay as drawOverlay and renderMarkdown', /approvalEl: approvalEl, chipEl: chipEl, testResultEl: testResultEl, evidenceEl: evidenceEl,/.test(main) && /drawOverlay: renderOverlay,/.test(main) && /renderMarkdown: renderMarkdown,/.test(main)],
  ['main.js: the run speaks through the voice controller switch and speakReply', /speech: \{ isOn: function \(\) \{ return voiceCtl\.isOn\(\); \}, speak: speakReply \}/.test(main)],
  ['send-ctl.js: save puts the bot message in the chat and sends it to add_message with chatId, r, t, steps and ev, and shows a failed save (tested in check-send-ctl.mjs)', /save: function \(msg\) \{\s*c\.msgs\.push\(msg\);\s*keep\(c, \{ r: "b", t: msg\.t, steps: msg\.steps, ev: msg\.ev \}, function \(\) \{ return el; \}, "this reply"\);/.test(sendCtl) && /o\.invoke\("add_message", \{ chatId: chat\.id, msg: msg \}\)/.test(sendCtl) && /save: r\.save, release: r\.release/.test(main)],
  ['send-ctl.js: release gives the chat back (setBusy(false), wired to busy = on in main.js) and brings Send back', /function release\(\) \{ o\.setBusy\(false\); o\.stop\.hide\(\); \}/.test(sendCtl) && /setBusy: function \(on\) \{ busy = on; \},/.test(main)],
  ['send-ctl.js: events go to the run, and the end of the command to complete or fail', /channel\.onmessage = run\.onEvent;/.test(sendCtl) && /\.then\(function \(wasStopped\) \{ run\.complete\(wasStopped\); \}\)/.test(sendCtl) && /\.catch\(function \(err\) \{ run\.fail\(err\); \}\)/.test(sendCtl)],
  ['main.js: none of the per-event code is left (' + gone.join(', ') + ')', gone.every((s) => !main.includes(s))],
  ['run-ctl.js does not touch the page: no document, window, performance, localStorage, setInterval( or clearInterval( of its own', !/\b(document|window|performance|localStorage)\b/.test(run) && !/(^|[^.\w])(setInterval|clearInterval)\(/.test(run)],
  ['run-ctl.js: still no innerHTML, outerHTML or insertAdjacentHTML (here or in main.js)', !/innerHTML|outerHTML|insertAdjacentHTML/.test(run + main)],
  ['send-ctl.js: send tells chat_agent which chat is asking, so the tools get that chat\'s own folder (main.js passes it on to the app)', /o\.chatAgent\(\{ chatId: c\.id, messages: history, onEvent: channel \}\)/.test(sendCtl) && /window\.__TAURI__\.core\.invoke\("chat_agent", a\)/.test(main)],
  ['package.json lists check:run-ctl and check:run-wiring', pkg.scripts['check:run-ctl'] === 'node scripts/check-run-ctl.mjs' && pkg.scripts['check:run-wiring'] === 'node scripts/check-run-wiring.mjs'],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
