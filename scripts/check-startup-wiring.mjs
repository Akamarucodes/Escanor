import { readFileSync } from 'node:fs';

// Wiring checks for P52: when Escanor cannot start (for example its chat database cannot be opened) it says so in a dialog and
// quits cleanly, instead of a silent panic and a macOS crash report. The Rust logic is tested in src-tauri/src/startup.rs.
const lib = readFileSync('src-tauri/src/lib.rs', 'utf8');
const startup = (() => { try { return readFileSync('src-tauri/src/startup.rs', 'utf8'); } catch (e) { return ''; } })();
const readme = readFileSync('README.md', 'utf8');
const pkg = readFileSync('package.json', 'utf8');
const log = readFileSync('CHANGELOG.md', 'utf8');
const unreleased = log.split('\n## 0.2.1 - ')[0];
const code = startup.split('#[cfg(test)]')[0]; // the part that ships, without the tests

const checks = [
  ['lib.rs declares mod startup', /^mod startup;/m.test(lib)],
  ['lib.rs: a failure to open the database becomes startup::database_failure_message(&e, &db_path) (error, then file path and advice)', /Store::open_file\(&db_path\)\.map_err\(\|e\| startup::database_failure_message\(&e, &db_path\)\)\?/.test(lib)],
  ['lib.rs: setup never hands its error to Tauri (Tauri panics on it): it goes through startup::setup_or_quit to startup::quit_with', /startup::setup_or_quit\(\w+, \|message\| startup::quit_with\(app\.handle\(\), message\)\)\s*\}\)\s*\.invoke_handler/.test(lib)],
  ['lib.rs: a failure of the app run is shown with startup::report(startup::TITLE, ...) and the process exits with code 1', /startup::report\(startup::TITLE, &e\.to_string\(\)\)/.test(lib) && /std::process::exit\(1\)/.test(lib)],
  ['lib.rs: the panicking .expect("error while running tauri application") is gone (release builds abort on panic, which gives a crash report and no message)', !/expect\("error while running tauri application"\)/.test(lib)],
  ['startup.rs: report prints to stderr and shows the dialog through osascript, ignoring a failure to start it', /eprintln!/.test(code) && /Command::new\("osascript"\)/.test(code) && /let _ = Command::new\("osascript"\)/.test(code)],
  ['startup.rs: the shipped code never deletes or moves the database file', !/remove_file|remove_dir|rename\(/.test(code)],
  ['startup.rs: no test calls report (it would open a real dialog on the developer Mac)', !/report\(/.test(startup.slice(startup.indexOf('#[cfg(test)]')))],
  ['README Troubleshooting has a row for "Escanor could not start" that says the chats are kept, not to delete the file, and to update when the database is from a newer version', /\| [^|\n]*Escanor could not start[^|\n]*\|[^|\n]*Do not delete[^|\n]*\|/.test(readme) && /newer version/.test(readme.slice(readme.indexOf('## Troubleshooting')))],
  ['package.json lists check:startup-wiring', /"check:startup-wiring":\s*"node scripts\/check-startup-wiring\.mjs"/.test(pkg)],
  ['CHANGELOG.md Unreleased: says a start-up failure now shows a message (database cannot be opened) instead of a silent crash', /### Fixed/.test(unreleased) && /database/i.test(unreleased) && /could not start|message/i.test(unreleased) && /crash/i.test(unreleased)],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
