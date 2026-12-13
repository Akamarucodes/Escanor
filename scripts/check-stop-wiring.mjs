import { readFileSync } from 'node:fs';

// Wiring checks for P93: the page's Stop button is connected to src/stop-ctl.js and to the app's stop_run command.
// What the module does is tested by running it (check-stop-ctl.mjs); these checks only look at how the parts are joined.
const read = (p) => { try { return readFileSync(p, 'utf8'); } catch (e) { return ''; } };
const main = read('src/main.js');
const html = read('src/index.html');
const css = read('src/styles.css');
const lib = read('src-tauri/src/lib.rs');
const readme = read('README.md');
const pkg = JSON.parse(read('package.json'));
const unreleased = (read('CHANGELOG.md').split('\n## 0.3.4 - ')[1] || '').split('\n## ')[0];

const checks = [
  ['index.html: a Stop button, not a submit button, hidden until a run starts, sits in the composer before Send',
    /<button class="stop" id="stop" type="button" aria-label="Stop"[^>]* hidden>[^<]*<\/button>\s*<button class="send" id="send" type="submit" aria-label="Send">/.test(html)],
  ['styles.css: a hidden Send or Stop button really is not shown (their display rule would override the hidden attribute)', /\.send\[hidden\], \.stop\[hidden\] \{ display: none; \}/.test(css)],
  ['main.js imports createStopButton from ./stop-ctl.js', /import \{ createStopButton \} from "\.\/stop-ctl\.js";/.test(main)],
  ['main.js builds it with both buttons, the document and invoke', /var stopCtl = createStopButton\(\{\s*stop: \$\("stop"\), send: \$\("send"\), doc: document,\s*invoke: function \(c\) \{ return T\.invoke\(c\); \},/.test(main)],
  ['send-ctl.js: send shows Stop before the run is started (main.js hands it the Stop button; the order is tested in check-send-ctl.mjs)', /o\.stop\.show\(\);\s*new Promise\(function \(resolve\) \{ resolve\(o\.chatAgent\(/.test(read('src/send-ctl.js')) && /stop: stopCtl,/.test(main)],
  ['send-ctl.js: the end of a run brings Send back (release gives the chat back and hides Stop)', /function release\(\) \{ o\.setBusy\(false\); o\.stop\.hide\(\); \}/.test(read('src/send-ctl.js')) && /release: release/.test(read('src/send-ctl.js'))],
  ['lib.rs registers the stop_run command and the list of runs', /backend::stop_run,/.test(lib) && /app\.manage\(std::sync::Arc::new\(stop::Runs::new\(\)\)\);/.test(lib)],
  ['README.md says what Stop does', /\|\s*Stop\s*\|[^\n]*incomplete/i.test(readme)],
  ['CHANGELOG.md 0.3.4 records the Stop button under Added', /### Added/.test(unreleased) && /Stop button/.test(unreleased)],
  ['package.json lists check:stop-ctl and check:stop-wiring', pkg.scripts['check:stop-ctl'] === 'node scripts/check-stop-ctl.mjs' && pkg.scripts['check:stop-wiring'] === 'node scripts/check-stop-wiring.mjs'],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
