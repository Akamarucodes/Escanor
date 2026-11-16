import { readFileSync } from 'node:fs';

// The UI talks to the model only through chat_agent. The older chat_stream command had no caller left (no JS invokes it),
// was Gemini-only, and bypassed the provider setting, so it must not stay registered or compiled in.
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const lib = read('src-tauri/src/lib.rs');
const chat = read('src-tauri/src/chat.rs');
const pkg = read('package.json');
const jsFiles = ['src/main.js', 'src/key-ui.js', 'src/attach.js', 'src/setup-ui.js', 'src/actions-ui.js'];
const jsText = jsFiles.map((f) => { try { return read(f); } catch { return ''; } }).join('\n');

const checks = [
  ['lib.rs does not register chat_stream', !/chat_stream/.test(lib)],
  ['chat.rs does not define chat_stream', !/fn\s+chat_stream/.test(chat)],
  ['chat.rs no longer imports futures_util::StreamExt (only chat_stream used it)', !/use\s+futures_util::StreamExt/.test(chat)],
  ['chat.rs no longer imports tauri::ipc::Channel (only chat_stream used it)', !/use\s+tauri::ipc::Channel/.test(chat)],
  ['chat.rs no longer defines build_chat_body (only chat_stream and its own tests used it)', !/fn\s+build_chat_body/.test(chat)],
  ['chat.rs still defines build_agent_body (the real request body builder)', /pub fn build_agent_body/.test(chat)],
  ['chat.rs still defines is_retryable (should_try_next_model uses it)', /pub fn is_retryable/.test(chat)],
  ['chat.rs still defines GEMINI_URL, GEMINI_MODELS and KEYCHAIN_SERVICE (provider.rs uses them)', /pub const GEMINI_URL/.test(chat) && /pub const GEMINI_MODELS/.test(chat) && /pub const KEYCHAIN_SERVICE/.test(chat)],
  ['no front-end file invokes chat_stream', !/chat_stream/.test(jsText)],
  ['package.json lists this check as check:no-chat-stream', /"check:no-chat-stream":\s*"node scripts\/check-no-chat-stream\.mjs"/.test(pkg)],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
