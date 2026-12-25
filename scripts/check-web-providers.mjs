// Behaviour tests for the web version's provider table and key rules (web/providers.js, P83). The browser build of Escanor has no Rust side, so what
// src-tauri/src/provider.rs, provider_cmd.rs and api_key.rs decide is written again in JavaScript. These tests pin that copy to the Rust one: the model
// names and labels must still appear in the Rust source (so a change on one side is noticed on the other), and the key and workspace-ID rules must behave
// the same. The web build offers Gemini and Claude only: OpenAI is desktop-only until a browser call to it has been proven (see CHANGELOG).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(new URL('..', import.meta.url).pathname);
let mod;
try {
  mod = await import('../web/providers.js');
} catch (e) {
  console.log('FAIL could not load web/providers.js: ' + e.message);
  process.exit(1);
}
const { PROVIDERS, DEFAULT_PROVIDER_ID, MAX_KEY_CHARS, providerById, providerOrDefault, workspaceIdOffered, cleanWorkspaceId, cleanKey, missingKeyMessage, providerViews, workspaceView } = mod;

const checks = [];
function check(name, fn) {
  let ok = false;
  try { ok = fn() === true; } catch (e) { console.log('     threw: ' + (e && e.stack || e)); }
  checks.push([name, ok]);
}
const msg = (fn) => { try { fn(); return null; } catch (e) { return String(e && e.message !== undefined ? e.message : e); } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const rust = (f) => readFileSync(resolve(root, 'src-tauri', 'src', f), 'utf8');
const providerRs = rust('provider.rs'), chatRs = rust('chat.rs');

// ---------- the table ----------
check('the web build lists Gemini first and Claude second, and nothing else', () => same(PROVIDERS.map((p) => p.id), ['gemini', 'claude']));
check('Gemini is the default provider, as in the desktop app', () => DEFAULT_PROVIDER_ID === 'gemini' && /DEFAULT_PROVIDER_ID: &str = "gemini"/.test(providerRs));
check('the labels are the desktop labels, word for word', () => same(PROVIDERS.map((p) => p.label), ['Google Gemini', 'Anthropic Claude']) && providerRs.includes('label: "Google Gemini"') && providerRs.includes('label: "Anthropic Claude"'));
check('every model name is one the desktop app uses (it appears in chat.rs or provider.rs)', () => {
  const rs = providerRs + chatRs;
  return PROVIDERS.every((p) => [...p.models, p.smartModel, p.imageModel].filter(Boolean).every((m) => rs.includes('"' + m + '"')));
});
check('Gemini: ordinary models, smart model and picture model are the desktop ones', () => {
  const g = providerById('gemini');
  return same(g.models, ['gemini-flash-lite-latest', 'gemma-4-26b-a4b-it']) && g.smartModel === 'gemini-3.5-flash' && g.imageModel === 'gemini-flash-lite-latest';
});
check('Claude: haiku for ordinary messages, sonnet for hard ones, and no picture model', () => {
  const c = providerById('claude');
  return same(c.models, ['claude-haiku-5-5']) && c.smartModel === 'claude-sonnet-5-5' && c.imageModel === null;
});
check('every provider has a web address for its API that is https and names the real host', () => {
  const g = providerById('gemini'), c = providerById('claude');
  return g.host === 'https://generativelanguage.googleapis.com' && c.host === 'https://api.anthropic.com';
});
check('every key hint is one short line that says where the key lives (this browser)', () => PROVIDERS.every((p) => typeof p.keyHint === 'string' && p.keyHint.trim() !== '' && p.keyHint.length <= 200 && !p.keyHint.includes('\n') && /this browser/i.test(p.keyHint)));
check('the Gemini hint names aistudio.google.com/apikey and the Claude hint names the Claude Console', () => providerById('gemini').keyHint.includes('aistudio.google.com/apikey') && providerById('claude').keyHint.includes('Claude Console'));
check('no key hint says the key is kept on a Mac or in a private file (that is the desktop app)', () => PROVIDERS.every((p) => !/\bMac\b|private file|Keychain/.test(p.keyHint)));

// ---------- looking a provider up ----------
check('providerById finds each id', () => providerById('claude').label === 'Anthropic Claude' && providerById('gemini').label === 'Google Gemini');
check('an unknown id (even a desktop one such as openai) is refused and at most 40 characters of it are repeated', () => {
  const m = msg(() => providerById('openai'));
  const long = msg(() => providerById('x'.repeat(100)));
  return m === 'unknown provider: openai' && long === 'unknown provider: ' + 'x'.repeat(40);
});
check('providerOrDefault gives the default for nothing, a stale id and a non-string, and the provider for a good id', () =>
  providerOrDefault(null).id === 'gemini' && providerOrDefault(undefined).id === 'gemini' && providerOrDefault('openai').id === 'gemini' && providerOrDefault(5).id === 'gemini' && providerOrDefault('claude').id === 'claude');

// ---------- the workspace ID ----------
check('only Claude offers the workspace ID field', () => workspaceIdOffered(providerById('claude')) === true && workspaceIdOffered(providerById('gemini')) === false);
check('a workspace ID is trimmed and kept; a blank one means none (null)', () =>
  cleanWorkspaceId('  wrkspc_01Ab-C  ') === 'wrkspc_01Ab-C' && cleanWorkspaceId('') === null && cleanWorkspaceId('   \t ') === null && cleanWorkspaceId('id\n') === 'id');
check('a workspace ID with other characters is refused and never echoed', () => {
  const bad = ['wrk space', 'id;x', 'id\r\nX-Evil: 1', 'wrkspc_ä', 'a/b'];
  const m = msg(() => cleanWorkspaceId('secret value!'));
  return bad.every((b) => msg(() => cleanWorkspaceId(b)) !== null) && m !== null && !m.includes('secret');
});
check('an API key pasted as a workspace ID is refused, and the message does not repeat it (P166, as the desktop app does)', () => {
  return ['AIzaSyA1234567890abcdefghijklmnopqrstu', 'sk-proj-abcdefghij1234567890', '  sk-ant-api03-abcdefghij  '].every((key) => {
    const m = msg(() => cleanWorkspaceId(key));
    return m !== null && m.includes('API key') && !m.includes(key.trim().slice(0, 8));
  });
});
check('a workspace ID is at most 100 characters', () => cleanWorkspaceId('a'.repeat(100)) === 'a'.repeat(100) && msg(() => cleanWorkspaceId('a'.repeat(101))) !== null);
check('workspaceView shows the saved value only for a provider that offers the field', () =>
  same(workspaceView(providerById('claude'), 'wrk_1'), { offered: true, value: 'wrk_1' }) && same(workspaceView(providerById('claude'), null), { offered: true, value: '' }) && same(workspaceView(providerById('gemini'), 'wrk_1'), { offered: false, value: '' }));

// ---------- a pasted key ----------
check('a normal key is kept as it is', () => cleanKey('AIzaSyA1b2C3d4E5f6G7h8I9j0K-L_mNoPqRsTu') === 'AIzaSyA1b2C3d4E5f6G7h8I9j0K-L_mNoPqRsTu');
check('spaces and line breaks around a pasted key are removed', () => cleanKey('  AIzaSyKey123456789012345678901234567890\n') === 'AIzaSyKey123456789012345678901234567890' && cleanKey('\tabcdefghij\r\n') === 'abcdefghij');
check('an empty or blank key is refused with "Paste your API key first."', () => ['', '   ', '\n\t '].every((b) => msg(() => cleanKey(b)) === 'Paste your API key first.'));
check('a key with a space or line break inside is refused', () => ['AIza key', 'AIza\nkey', 'AIza\tkey', 'two words here'].every((b) => (msg(() => cleanKey(b)) || '').includes('spaces or line breaks')));
check('a key with control or non-ASCII characters is refused', () => ['AIza\u0000key', 'AIza\u0007key', 'clé-secrète', 'AIza🔑key', 'AIza​key'].every((b) => msg(() => cleanKey(b)) !== null));
check('a key longer than 300 characters is refused with "too long"; exactly 300 is accepted', () => MAX_KEY_CHARS === 300 && cleanKey('a'.repeat(300)).length === 300 && (msg(() => cleanKey('a'.repeat(301))) || '').includes('too long'));
check('a refusal never repeats the key', () => {
  const a = msg(() => cleanKey('SECRETSECRET secret-with-space'));
  const b = msg(() => cleanKey('LEAKCHECK' + 'x'.repeat(400)));
  return a !== null && b !== null && !a.includes('SECRETSECRET') && !a.includes('secret-with-space') && !b.includes('LEAKCHECK');
});
check('the missing-key message names the provider and only that one, points to Settings > API key and keeps the reason', () => {
  const c = missingKeyMessage('Anthropic Claude', 'no key is saved in this browser');
  const g = missingKeyMessage('Google Gemini', 'x');
  return c.includes('No Anthropic Claude API key is available.') && !c.includes('Gemini') && c.includes('Settings') && c.includes('under API key') && c.includes('no key is saved in this browser') && g.includes('No Google Gemini API key is available.') && !g.includes('Claude');
});
check('the missing-key message stays short for a very long reason', () => missingKeyMessage('Google Gemini', 'r'.repeat(5000)).length < 600);

// ---------- what Settings receives ----------
check('providerViews lists every provider in order with exactly the fields Settings reads, and marks the selected one', () => {
  const v = providerViews('claude', (p) => p.id === 'gemini');
  return v.length === 2 && same(Object.keys(v[0]), ['id', 'label', 'key_hint', 'selected', 'key_saved']) && v[0].id === 'gemini' && v[0].selected === false && v[0].key_saved === true && v[1].id === 'claude' && v[1].selected === true && v[1].key_saved === false;
});
check('providerViews never carries an address or a key', () => !JSON.stringify(providerViews('gemini', () => true)).match(/https:|host|models|smart/i));

// ---------- hardening found by the mutation run (added with the green commit) ----------
check('nothing at all (null, undefined) is a blank key and a blank workspace ID, never the text "null" or "undefined"', () =>
  msg(() => cleanKey(null)) === 'Paste your API key first.' && msg(() => cleanKey(undefined)) === 'Paste your API key first.' && cleanWorkspaceId(null) === null && cleanWorkspaceId(undefined) === null);
check('the missing-key message with no reason has empty brackets and a long reason is cut at exactly 200 characters', () => {
  const none = missingKeyMessage('Google Gemini', undefined), nul = missingKeyMessage('Google Gemini', null), long = missingKeyMessage('Google Gemini', 'r'.repeat(300));
  return none.endsWith('under API key. ()') && nul.endsWith('under API key. ()') && long.includes('(' + 'r'.repeat(200) + ')') && !long.includes('r'.repeat(201));
});
check('the "too long" refusal says the limit (300)', () => (msg(() => cleanKey('a'.repeat(301))) || '').includes('more than 300 characters'));

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
