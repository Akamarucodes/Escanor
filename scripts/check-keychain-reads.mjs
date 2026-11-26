import { readFileSync } from 'node:fs';

// A key is read from its file once per run (an earlier version read the macOS Keychain, where every read could ask for the login password).
// These checks keep the number of reads small: opening Settings and sending a chat message must not read the key again and again.
const cmd = readFileSync('src-tauri/src/api_key_cmd.rs', 'utf8').split('#[cfg(test)]')[0];
const prov = readFileSync('src-tauri/src/provider_cmd.rs', 'utf8').split('#[cfg(test)]')[0];
const back = readFileSync('src-tauri/src/backend.rs', 'utf8').split('#[cfg(test)]')[0];
const keys = readFileSync('src-tauri/src/keystore.rs', 'utf8').split('#[cfg(test)]')[0];
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const body = (src, name) => { const i = src.indexOf('pub fn ' + name); return i < 0 ? '' : src.slice(i, src.indexOf('\n}\n', i)); };

const checks = [
  ['api_key_status answers from the recorded flag (saved_status), not by reading the Keychain directly', /saved_status\(/.test(body(cmd, 'api_key_status')) && !/load_secret/.test(body(cmd, 'api_key_status'))],
  ['list_providers answers from the recorded flag (saved_status) for every provider', /saved_status\(/.test(body(prov, 'list_providers'))],
  ['list_providers does not call key_saved (a Keychain read) directly', !/\bkey_saved\(/.test(body(prov, 'list_providers').replace(/saved_status[^\n]*/g, ''))],
  ['saving a key records "saved" and removing it records "not saved"', /save_and_record\(/.test(body(cmd, 'save_api_key')) && /remove_and_record\(/.test(body(cmd, 'remove_api_key'))],
  ['the chat reads the key through the cached loader, so one answer does not read the Keychain once per model call', /load_secret_cached/.test(body(back, 'complete')) || /load_secret_cached/.test(back)],
  ['the chat no longer passes the uncached load_secret to load_provider_key', !/load_provider_key\(provider, &crate::keystore::load_secret\)/.test(back)],
  ['keystore has the cache, and saving or deleting a key forgets the cached copy', /pub struct SecretCache/.test(keys) && /fn save_secret[\s\S]*?forget/.test(keys) && /fn delete_secret[\s\S]*?forget/.test(keys)],
  ['package.json lists this check as check:keychain-reads', pkg.scripts['check:keychain-reads'] === 'node scripts/check-keychain-reads.mjs'],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
