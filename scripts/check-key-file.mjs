import { readFileSync } from 'node:fs';

// API keys are kept in a private file (one per provider) in the app's data folder, not in the macOS Keychain, so macOS never asks for the login password.
// The behaviour is tested in src-tauri/src/keystore.rs (module file_tests). These checks keep the wiring and the wording true.
const read = (p) => readFileSync(p, 'utf8');
const prod = (p) => read(p).split('#[cfg(test)]')[0];
const keys = prod('src-tauri/src/keystore.rs');
const lib = read('src-tauri/src/lib.rs');
const storeFull = read('src-tauri/src/store.rs');
const flagFns = storeFull.slice(storeFull.indexOf('pub fn key_saved_flag'), storeFull.indexOf('pub fn set_key_saved_flag') + 300);
const provider = prod('src-tauri/src/provider.rs');
const keyUi = read('src/key-ui.js');
const pkg = JSON.parse(read('package.json'));
const setup = lib.slice(lib.indexOf('.setup(|app|'), lib.indexOf('.invoke_handler'));
const fnBody = (src, name) => { const i = src.indexOf('pub fn ' + name + '('); return i < 0 ? '' : src.slice(i, src.indexOf('\n}\n', i)); };

const checks = [
  ['keystore.rs no longer uses the keyring crate (the macOS Keychain)', !/keyring/.test(keys)],
  ['keystore.rs saves a key as a file: key_file, save_secret_in, load_secret_in, delete_secret_in and use_key_folder exist', ['key_file', 'save_secret_in', 'load_secret_in', 'delete_secret_in', 'use_key_folder'].every((n) => new RegExp('pub fn ' + n + '\\(').test(keys))],
  ['a key file is created with mode 0o600 inside a folder with mode 0o700', /0o600/.test(keys) && /0o700/.test(keys)],
  ['a key is written to a temporary file and renamed into place, so a half-written key is never read', /std::fs::rename\(/.test(keys)],
  ['a key name is limited to letters, digits, dot, dash and underscore, so it cannot point outside the key folder', /is_ascii_alphanumeric/.test(keys)],
  ['save_secret, load_secret and delete_secret all work in the key folder', ['save_secret', 'load_secret', 'delete_secret'].every((n) => /key_folder\(\)/.test(fnBody(keys, n)))],
  ['start-up gives keystore the key folder after the app data folder exists and before anything can read a key', (() => { const a = setup.indexOf('create_dir_all'), b = setup.indexOf('keystore::use_key_folder('), c = setup.indexOf('launch::start'); return a >= 0 && b > a && c > b; })()],
  ['the recorded "key saved" answer lives under key_file_saved_, so an answer recorded for the old Keychain is ignored', (flagFns.match(/key_file_saved_\{account\}/g) || []).length === 2 && !/key_saved_\{account\}/.test(flagFns)],
  ['no provider hint or comment in provider.rs mentions the Keychain, and the three hints say the key is kept in a private file', !/Keychain/.test(provider) && (provider.match(/private file/g) || []).length === 3],
  ['the Settings hint shown without provider data says private file and not Keychain', /private file/.test(keyUi) && !/Keychain/.test(keyUi)],
  ['package.json lists this check as check:key-file', pkg.scripts['check:key-file'] === 'node scripts/check-key-file.mjs'],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
