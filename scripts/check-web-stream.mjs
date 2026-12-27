// Behaviour tests for the web version's reply stream reader (web/stream.js, P84b). A model's answer arrives as server-sent events in network chunks that can end
// anywhere, even in the middle of a character. The reader turns those chunks into the pieces of text to show, and notices three things the chat must not
// miss: the stream finished properly, the answer was cut short at the provider's length limit, and the provider sent an error in the middle of the stream.
// Gemini is read in the OpenAI-compatible chunk shape (src-tauri/src/sse.rs openai_text_delta, including its reasoning "thought" quirks); Claude in
// Anthropic's native stream. No tool calls: the browser version has none.
let mod;
try {
  mod = await import('../web/stream.js');
} catch (e) {
  console.log('FAIL could not load web/stream.js: ' + e.message);
  process.exit(1);
}
const { createStreamReader } = mod;

const checks = [];
function check(name, fn) {
  let ok = false;
  try { ok = fn() === true; } catch (e) { console.log('     threw: ' + (e && e.message || e)); }
  checks.push([name, ok]);
}
const msg = (fn) => { try { fn(); return null; } catch (e) { return String(e && e.message !== undefined ? e.message : e); } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const bytes = (s) => new TextEncoder().encode(s);

// ---------- sample streams ----------
const gChunk = (delta, finish = null) => 'data: ' + JSON.stringify({ id: 'c1', object: 'chat.completion.chunk', choices: [{ index: 0, delta, finish_reason: finish }] }) + '\n\n';
const gText = (t) => gChunk({ content: t });
const G_DONE = 'data: [DONE]\n\n';
const G_STREAM = gChunk({ role: 'assistant', content: '' }) + gText('Hello, ') + gText('caf\u00e9 ') + gText('\u{1F600}!') + gChunk({}, 'stop') + G_DONE;
const G_TEXTS = ['Hello, ', 'caf\u00e9 ', '\u{1F600}!'];

const cEvent = (type, data) => 'event: ' + type + '\ndata: ' + JSON.stringify(Object.assign({ type }, data)) + '\n\n';
const cText = (t) => cEvent('content_block_delta', { index: 0, delta: { type: 'text_delta', text: t } });
const C_STREAM = cEvent('message_start', { message: { id: 'm', role: 'assistant', content: [] } }) + cEvent('content_block_start', { index: 0, content_block: { type: 'text', text: '' } }) +
  cEvent('ping', {}) + cText('Hello, ') + cText('caf\u00e9 ') + cText('\u{1F600}!') + cEvent('content_block_stop', { index: 0 }) +
  cEvent('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 5 } }) + cEvent('message_stop', {});
const C_TEXTS = G_TEXTS;

const feed = (id, parts) => { const r = createStreamReader(id); const out = []; for (const p of parts) out.push(...r.push(p)); out.push(...r.end()); return { r, out }; };
const joined = (a) => a.join('');

// ---------- Gemini ----------
check('Gemini: the pieces of text come out in order, and nothing else', () => same(feed('gemini', [G_STREAM]).out, G_TEXTS));
check('Gemini: the first chunk (role only, empty text) and the last (no text, finish_reason) give no text', () => same(feed('gemini', [gChunk({ role: 'assistant', content: '' }) + gChunk({}, 'stop')]).out, []));
check('Gemini: done only after [DONE]', () => { const r = createStreamReader('gemini'); r.push(gText('a') + gChunk({}, 'stop')); const before = r.done(); r.push(G_DONE); return before === false && r.done() === true; });
check('Gemini: a chunk flagged as a thought is not shown', () => same(feed('gemini', [gChunk({ content: '<thought>planning', extra_content: { google: { thought: true } } }) + gText('Answer')]).out, ['Answer']));
check('Gemini: only what follows a closing thought tag is shown; nothing after it gives no text', () =>
  same(feed('gemini', [gText('</thought>Hello there')]).out, ['Hello there']) && same(feed('gemini', [gText('still thinking</thought>')]).out, []));
check('Gemini: empty, missing or non-text content gives no text, and a chunk with no choices (usage) is ignored', () =>
  same(feed('gemini', [gText('') + gChunk({ content: null }) + gChunk({ content: 5 }) + 'data: {"usage":{"total_tokens":3}}\n\n' + 'data: {"choices":[]}\n\n' + gText('ok')]).out, ['ok']));
check('Gemini: comment lines, event lines, blank lines, [DONE] and broken JSON are skipped without a throw', () =>
  same(feed('gemini', [': keep-alive\n\nevent: x\n\ndata: {not json\n\ndata:\n\n' + gText('fine') + 'data: [DONE]\n\n']).out, ['fine']));
check('Gemini: a data line with no space after the colon is read', () => same(feed('gemini', ['data:{"choices":[{"delta":{"content":"tight"}}]}\n\n']).out, ['tight']));
check('Gemini: line ends of CRLF are read like LF', () => same(feed('gemini', [G_STREAM.split('\n').join('\r\n')]).out, G_TEXTS));
check('Gemini: cut short only when the provider says the answer hit its length limit', () =>
  feed('gemini', [gText('a') + gChunk({}, 'length') + G_DONE]).r.cutShort() === true && feed('gemini', [G_STREAM]).r.cutShort() === false);
check('Gemini: blocked only when the answer was stopped by a content filter', () =>
  feed('gemini', [gText('a') + gChunk({}, 'content_filter') + G_DONE]).r.blocked() === true && feed('gemini', [G_STREAM]).r.blocked() === false &&
  feed('gemini', [gText('a') + gChunk({}, 'length') + G_DONE]).r.blocked() === false);
check('Claude: blocked when the stop reason is a refusal, and not for a finished answer', () =>
  feed('claude', [cText('a') + cEvent('message_delta', { delta: { stop_reason: 'refusal' } }) + cEvent('message_stop', {})]).r.blocked() === true && feed('claude', [C_STREAM]).r.blocked() === false);
check('Claude: an answer that filled the context window is cut short', () =>
  feed('claude', [cText('a') + cEvent('message_delta', { delta: { stop_reason: 'model_context_window_exceeded' } }) + cEvent('message_stop', {})]).r.cutShort() === true);
check('Gemini: an error object in the stream is kept as the provider\'s own message, and a clean stream has none', () =>
  feed('gemini', [gText('a') + 'data: {"error":{"code":503,"message":"The model is overloaded."}}\n\n']).r.failure() === 'The model is overloaded.' && feed('gemini', [G_STREAM]).r.failure() === null);
check('Gemini: a long error message is cut to 200 characters with three dots', () => feed('gemini', ['data: ' + JSON.stringify({ error: { message: 'e'.repeat(250) } }) + '\n\n']).r.failure() === 'e'.repeat(200) + '...');
check('Gemini: cut anywhere (every split point of the whole stream as text), the pieces joined are the same text', () => {
  for (let i = 0; i <= G_STREAM.length; i++) if (joined(feed('gemini', [G_STREAM.slice(0, i), G_STREAM.slice(i)]).out) !== joined(G_TEXTS)) return false;
  return true;
});
check('Gemini: cut anywhere as bytes, even inside a character of two or four bytes, the text is the same', () => {
  const all = bytes(G_STREAM);
  for (let i = 0; i <= all.length; i++) if (joined(feed('gemini', [all.slice(0, i), all.slice(i)]).out) !== joined(G_TEXTS)) return false;
  return true;
});
check('Gemini: one byte at a time gives the same text and the same finish', () => { const f = feed('gemini', Array.from(bytes(G_STREAM), (b) => Uint8Array.of(b))); return joined(f.out) === joined(G_TEXTS) && f.r.done() === true; });
check('Gemini: a last line with no line end is read when the stream ends (end), not before', () => {
  const r = createStreamReader('gemini');
  const early = r.push('data: {"choices":[{"delta":{"content":"tail"}}]}');
  return same(early, []) && same(r.end(), ['tail']) && same(r.end(), []);
});
check('Gemini: pushing nothing gives nothing, and each answer is a new array', () => { const r = createStreamReader('gemini'); const a = r.push(''), b = r.push(new Uint8Array(0)); return same(a, []) && same(b, []) && a !== b; });

// ---------- Claude ----------
check('Claude: the pieces of text come out in order, and message_start, block start and stop, ping and message_delta give none', () => same(feed('claude', [C_STREAM]).out, C_TEXTS));
check('Claude: done only after message_stop', () => { const r = createStreamReader('claude'); r.push(cText('a')); const before = r.done(); r.push(cEvent('message_stop', {})); return before === false && r.done() === true; });
check('Claude: thinking, signature and tool-input pieces are not shown, and an empty text piece gives none', () =>
  same(feed('claude', [cEvent('content_block_delta', { index: 0, delta: { type: 'thinking_delta', thinking: 'hmm' } }) + cEvent('content_block_delta', { index: 0, delta: { type: 'signature_delta', signature: 'S' } }) + cEvent('content_block_delta', { index: 0, delta: { type: 'input_json_delta', partial_json: '{' } }) + cText('') + cText('shown')]).out, ['shown']));
check('Claude: cut short only when the stop reason is max_tokens', () =>
  feed('claude', [cText('a') + cEvent('message_delta', { delta: { stop_reason: 'max_tokens' } }) + cEvent('message_stop', {})]).r.cutShort() === true && feed('claude', [C_STREAM]).r.cutShort() === false);
check('Claude: an error event is kept as the provider\'s own message, and a clean stream has none', () =>
  feed('claude', [cText('a') + cEvent('error', { error: { type: 'overloaded_error', message: 'Overloaded' } })]).r.failure() === 'Overloaded' && feed('claude', [C_STREAM]).r.failure() === null);
check('Claude: lines that are not data lines (event names, comments) and broken JSON are skipped without a throw', () => same(feed('claude', ['event: ping\n: comment\ndata: {oops\n\n' + cText('fine')]).out, ['fine']));
check('Claude: cut anywhere as bytes the text is the same and the stream finishes', () => {
  const all = bytes(C_STREAM);
  for (let i = 0; i <= all.length; i++) { const f = feed('claude', [all.slice(0, i), all.slice(i)]); if (joined(f.out) !== joined(C_TEXTS) || f.r.done() !== true) return false; }
  return true;
});
check('Claude: line ends of CRLF are read like LF', () => same(feed('claude', [C_STREAM.split('\n').join('\r\n')]).out, C_TEXTS));

// ---------- both ----------
check('a stream that stops with no finish is not done (the connection was cut)', () => feed('gemini', [gText('half')]).r.done() === false && feed('claude', [cText('half')]).r.done() === false);
check('a provider that is not in the table is refused, and the message repeats at most 40 characters of the id', () => { const m = msg(() => createStreamReader('x'.repeat(100))); return m !== null && /unknown provider/.test(m) && !m.includes('x'.repeat(41)); });

// ---------- P187: what the service sent when a reply ends early (the browser's copy of P186 in src-tauri/src/sse.rs) ----------
const KEY = 'SECRET-KEY-987';
const ended = (id, parts) => { const r = createStreamReader(id, KEY); for (const p of parts) r.push(p); r.end(); return r; };
const PRETTY = '[{\n  "error": {\n    "code": 503,\n    "message": "The model is overloaded."\n  }\n}]';
check('an error sent as a plain body, not on a data line, is the failure (both providers)', () =>
  ['gemini', 'claude'].every((id) => ended(id, [PRETTY]).failure() === 'The model is overloaded.' && ended(id, ['{"error":{"message":"quota"}}\n']).failure() === 'quota'));
check('an error wrapped in a list on a data line is the failure', () => ended('gemini', ['data: [{"error":{"message":"deadline"}}]\n\n']).failure() === 'deadline');
check('a plain error body is read the same wherever the network cuts it', () => {
  const all = bytes(PRETTY);
  for (let i = 0; i <= all.length; i++) if (ended('gemini', [all.slice(0, i), all.slice(i)]).failure() !== 'The model is overloaded.') return false;
  return true;
});
check('other text in an unfinished reply is kept on one line, without the key', () => {
  const r = ended('gemini', [gText('Hi') + 'upstream connect error\r\n  for ' + KEY + ' and ' + KEY + '\n']);
  return r.alsoSent() === 'upstream connect error for [key] and [key]' && r.failure() === null;
});
check('no piece of the key is left when the 200 character cut would fall inside it', () => {
  const said = ended('gemini', ['x'.repeat(193) + KEY + ' tail']).alsoSent();
  return said === 'x'.repeat(193) + '[key] t...';
});
check('no piece of the key is left when the limit on what is kept would fall inside it', () => ended('gemini', ['a' + ' '.repeat(4086) + KEY]).alsoSent() === 'a [key]');
check('only about 4096 characters are kept, however much arrives', () => ended('gemini', ['a' + ' '.repeat(5000) + '\nlate\n']).alsoSent() === 'a');
check('long other text is cut to 200 characters with three dots', () => ended('claude', ['y'.repeat(100000)]).alsoSent() === 'y'.repeat(200) + '...');
check('comment, event, id, retry and blank lines and broken data lines are not reported', () => {
  const r = ended('gemini', [': keep-alive\n\nevent: message\nid: 4\nretry: 100\ndata: {oops\n   \n' + gText('Hi')]);
  return r.alsoSent() === null && r.failure() === null;
});
check('a finished, cut-off or blocked answer is not turned into a failure by a stray error body', () => {
  const stray = '{"error":{"message":"late"}}\n';
  const fine = ended('gemini', [G_STREAM + stray]), long = ended('gemini', [gText('a') + gChunk({}, 'length') + stray]), stopped = ended('gemini', [gText('a') + gChunk({}, 'content_filter') + stray]);
  return fine.failure() === null && long.failure() === null && long.cutShort() === true && stopped.failure() === null && stopped.blocked() === true;
});

// ---------- P194: an error with no message is still an error, as in the desktop app (src-tauri/src/sse.rs) ----------
const SAID = 'the service reported an error';
const bare = (error) => 'data: ' + JSON.stringify({ error }) + '\n\n';
check('Gemini: an error with no message is a failure, also when [DONE] follows it', () =>
  [{ code: 503 }, { message: '  ' }, { message: 7 }, 'overloaded'].every((e) => feed('gemini', [gText('half') + bare(e) + G_DONE]).r.failure() === SAID));
check('Gemini: the same inside a list', () => ended('gemini', ['data: [{"error":{"code":500}}]\n\n']).failure() === SAID);
check('Claude: an error event with no message is a failure', () =>
  [{ type: 'overloaded_error' }, { message: '' }].every((e) => feed('claude', [cText('half') + cEvent('error', { error: e })]).r.failure() === SAID));
check('"error": null on a piece of text is not a failure', () => {
  const r = feed('gemini', ['data: ' + JSON.stringify({ error: null, choices: [{ index: 0, delta: { content: 'fine' }, finish_reason: 'stop' }] }) + '\n\n' + G_DONE]);
  return r.r.failure() === null && same(r.out, ['fine']);
});

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' of ' + checks.length + ' checks FAILED' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
