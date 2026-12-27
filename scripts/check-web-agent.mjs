// Behaviour tests for the web version's send flow (web/agent.js, P84c): one answer, from the messages of a chat to the events the window already understands
// ({type:"text",text} for each piece, {type:"stopped"} when Stop was pressed). It is the browser's copy of the desktop chat_agent command: it tries the models of
// the provider in order (the next one for 429, 5xx, 400 and 404, never for a bad key), streams the answer through web/stream.js and puts a failure in plain
// words (web/chat.js describeFailure). The network is a pretend fetch here: nothing in this file has touched a real provider, so whether a browser is allowed
// to call Gemini or Claude directly is still unmeasured.
let mod;
try {
  mod = await import('../web/agent.js');
} catch (e) {
  console.log('FAIL could not load web/agent.js: ' + e.message);
  process.exit(1);
}
const { chatAgent } = mod;
const { providerById } = await import('../web/providers.js');
const { buildRequest, modelsFor, WEB_SYSTEM_PROMPT, promptForPersona, PICTURES_REFUSAL, describeFailure, HISTORY_BUDGET_BYTES } = await import('../web/chat.js');

const checks = [];
const pending = [];
function check(name, fn) {
  pending.push((async () => {
    let ok = false;
    try { ok = (await fn()) === true; } catch (e) { console.log('     threw: ' + (e && e.message || e)); }
    checks.push([name, ok]);
  })());
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const bytes = (s) => new TextEncoder().encode(s);
const rejection = async (p) => { try { await p; return null; } catch (e) { return String(e && e.message !== undefined ? e.message : e); } };

const gemini = providerById('gemini'), claude = providerById('claude');
const KEY = 'SECRET-KEY-987';
const u = (t) => ({ role: 'user', content: t });
const a = (t) => ({ role: 'assistant', content: t });

// ---------- pretend streams ----------
const gText = (t) => 'data: ' + JSON.stringify({ choices: [{ index: 0, delta: { content: t }, finish_reason: null }] }) + '\n\n';
const gEnd = 'data: ' + JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }) + '\n\ndata: [DONE]\n\n';
const cEvent = (type, data) => 'event: ' + type + '\ndata: ' + JSON.stringify(Object.assign({ type }, data)) + '\n\n';
const cText = (t) => cEvent('content_block_delta', { index: 0, delta: { type: 'text_delta', text: t } });
const cEnd = cEvent('message_delta', { delta: { stop_reason: 'end_turn' } }) + cEvent('message_stop', {});
const abortError = () => Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' });

/* A response whose body gives `chunks` one by one. A chunk may be a function returning a promise (a gate the test opens later). The read fails with an
   abort error when `signal` is aborted while it waits. `log.cancelled` says whether the reader was cancelled. */
function okResponse(chunks, signal, log) {
  let i = 0;
  return {
    ok: true, status: 200,
    text: async () => chunks.filter((c) => typeof c === 'string').join(''),
    body: {
      getReader() {
        return {
          read() {
            if (signal && signal.aborted) return Promise.reject(abortError());
            if (i >= chunks.length) return Promise.resolve({ done: true, value: undefined });
            const c = chunks[i++];
            const got = typeof c === 'function' ? c() : Promise.resolve(c);
            return new Promise((resolve, reject) => {
              if (signal) signal.addEventListener('abort', () => reject(abortError()), { once: true });
              got.then((v) => resolve({ done: false, value: typeof v === 'string' ? bytes(v) : v }), reject);
            });
          },
          cancel() { if (log) log.cancelled = true; return Promise.resolve(); }
        };
      }
    }
  };
}
const failResponse = (status, body) => ({ ok: false, status, text: async () => body, body: null });

/* Runs one answer with a pretend fetch that answers call n with script[n] (a response, or a function (url, init) giving a response or a promise). */
async function run(script, over) {
  const o = Object.assign({ provider: gemini, key: KEY, workspaceId: null, callMaster: true, messages: [u('hello')] }, over || {});
  const calls = [], events = [], log = { cancelled: false };
  const ctl = new AbortController();
  const fetchFn = (url, init) => {
    calls.push({ url, init });
    const s = script[Math.min(calls.length - 1, script.length - 1)];
    const r = typeof s === 'function' ? s(url, init, log) : s;
    return r instanceof Error ? Promise.reject(r) : Promise.resolve(r);
  };
  let result, error = null;
  try {
    result = await chatAgent({ provider: o.provider, key: o.key, workspaceId: o.workspaceId, callMaster: o.callMaster, messages: o.messages, onEvent: (e) => events.push(e), fetch: fetchFn, signal: o.signal || ctl.signal });
  } catch (e) { error = String(e && e.message !== undefined ? e.message : e); }
  return { calls, events, result, error, log, ctl };
}
const texts = (events) => events.filter((e) => e.type === 'text').map((e) => e.text);
const sentModels = (calls) => calls.map((c) => JSON.parse(c.init.body).model);

// ---------- a good answer ----------
check('Gemini: each piece of the answer is an event {type:"text",text} in order; the call ends with false (not stopped) and no error', async () => {
  const r = await run([okResponse([gText('Hello, '), gText('master.'), gEnd])]);
  return r.error === null && r.result === false && same(r.events, [{ type: 'text', text: 'Hello, ' }, { type: 'text', text: 'master.' }]);
});
check('Gemini: the request is the one chat.js builds for the first model, with the chat history and the prompt', async () => {
  const r = await run([okResponse([gText('x'), gEnd])], { messages: [u('hello'), a('hi'), u('again')] });
  const want = buildRequest({ provider: gemini, model: 'gemini-flash-lite-latest', history: [u('hello'), a('hi'), u('again')], prompt: WEB_SYSTEM_PROMPT, key: KEY });
  return r.calls.length === 1 && r.calls[0].url === want.url && r.calls[0].init.method === 'POST' && same(r.calls[0].init.headers, want.init.headers) && r.calls[0].init.body === want.init.body;
});
check('Claude: the pieces are events too, even when the network cuts a character in two', async () => {
  const whole = bytes(cText('caf\u00e9 \u{1F600}') + cEnd);
  const cut = whole.indexOf(0xc3) + 1; // the middle of the e-acute
  const r = await run([okResponse([whole.slice(0, cut), whole.slice(cut)])], { provider: claude });
  return r.error === null && same(texts(r.events), ['caf\u00e9 \u{1F600}']) && r.calls[0].url === 'https://api.anthropic.com/v1/messages' && r.calls[0].init.headers['x-api-key'] === KEY;
});
check('the pieces are given while the answer is still arriving, not after it is complete', async () => {
  let open; const gate = new Promise((res) => { open = res; });
  const events = [];
  const fetchFn = () => Promise.resolve(okResponse([gText('first'), () => gate.then(() => gText('second') + gEnd)]));
  const p = chatAgent({ provider: gemini, key: KEY, workspaceId: null, callMaster: true, messages: [u('hi')], onEvent: (e) => events.push(e), fetch: fetchFn, signal: new AbortController().signal });
  p.catch(() => {}); // a failing flow must fail this check, not end the script
  await new Promise((res) => setTimeout(res, 20));
  const early = same(texts(events), ['first']);
  open();
  await p;
  return early && same(texts(events), ['first', 'second']);
});
check('with no master switch given the prompt that is sent has no master in it (off unless switched on)', async () => {
  const r = await run([okResponse([gText('x'), gEnd])], { callMaster: undefined });
  const sys = JSON.parse(r.calls[0].init.body).messages[0];
  return sys.role === 'system' && sys.content === promptForPersona(WEB_SYSTEM_PROMPT, false) && !/master/i.test(sys.content);
});
check('with the master switch off the prompt that is sent has no master in it', async () => {
  const r = await run([okResponse([gText('x'), gEnd])], { callMaster: false });
  const sys = JSON.parse(r.calls[0].init.body).messages[0];
  return sys.role === 'system' && sys.content === promptForPersona(WEB_SYSTEM_PROMPT, false) && !/master/i.test(sys.content);
});
check('a very long chat is trimmed to the budget before it is sent, and what is sent starts with a user message', async () => {
  const big = 'w'.repeat(60000), msgs = [u(big), a(big), u(big), a(big), u(big), a(big), u('last')];
  const r = await run([okResponse([gText('x'), gEnd])], { messages: msgs });
  const sent = JSON.parse(r.calls[0].init.body).messages.slice(1);
  return sent.length < msgs.length && sent[0].role === 'user' && sent[sent.length - 1].content === 'last' && JSON.stringify(sent).length <= HISTORY_BUDGET_BYTES + 400;
});
check('a long latest message (a hard task) tries the smart model first', async () => {
  const r = await run([okResponse([gText('x'), gEnd])], { messages: [u('q'.repeat(600))] });
  return same(sentModels(r.calls), ['gemini-3.5-flash']);
});

// ---------- the next model ----------
check('429, 5xx, 400 and 404 each move on to the next model; the answer comes from the one that works', async () => {
  for (const status of [429, 500, 503, 400, 404]) {
    const r = await run([failResponse(status, '{"error":{"message":"no"}}'), okResponse([gText('fine'), gEnd])]);
    if (r.error !== null || !same(sentModels(r.calls), ['gemini-flash-lite-latest', 'gemma-4-26b-a4b-it']) || !same(texts(r.events), ['fine'])) return false;
  }
  return true;
});
check('a rejected key (401 or 403) stops at once: one call, the key-rejected sentence, no other model tried', async () => {
  for (const status of [401, 403]) {
    const r = await run([failResponse(status, 'nope'), okResponse([gText('never'), gEnd])]);
    if (r.calls.length !== 1 || r.error !== describeFailure('Google Gemini', 'gemini-flash-lite-latest', status, 'nope') || r.events.length !== 0) return false;
  }
  return true;
});
check('when every model fails with a retryable error the answer is the last one\'s failure sentence', async () => {
  const r = await run([failResponse(429, 'slow'), failResponse(503, 'down')]);
  return r.calls.length === 2 && r.error === describeFailure('Google Gemini', 'gemma-4-26b-a4b-it', 503, 'down') && r.result === undefined;
});
check('Claude with one ordinary model: a 529 is the end of the road, with its sentence', async () => {
  const r = await run([failResponse(529, 'overloaded')], { provider: claude });
  return r.calls.length === 1 && r.error === describeFailure('Anthropic Claude', 'claude-haiku-5-5', 529, 'overloaded');
});
check('a refusal that is no model\'s fault shows the provider\'s own words', async () => {
  const r = await run([failResponse(400, '{"error":{"message":"bad shape"}}')], { provider: claude });
  return r.error === 'Anthropic Claude refused the request (HTTP 400, model claude-haiku-5-5): bad shape';
});

// ---------- failures before any call ----------
check('a message with a picture is refused with the picture sentence and nothing is sent', async () => {
  const r = await run([okResponse([gText('x'), gEnd])], { messages: [{ role: 'user', content: [{ type: 'text', text: 'see' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,AA' } }] }] });
  return r.error === PICTURES_REFUSAL && r.calls.length === 0 && r.events.length === 0;
});
check('P211: a picture on an earlier question does not block the next one: it is left out with a note', async () => {
  const picture = { role: 'user', content: [{ type: 'text', text: 'see this' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,OLDPICTURE' } }] };
  const r = await run([okResponse([gText('x'), gEnd])], { messages: [picture, a('A cat.'), u('and now?')] });
  const sent = r.calls.length ? JSON.stringify(r.calls[0]) : '';
  return !r.error && r.calls.length === 1 && !sent.includes('OLDPICTURE') && !sent.includes('image_url') && sent.includes('see this') && sent.includes('cannot send pictures');
});
check('no key (blank or with a space in it): the missing-key sentence with the real reason, nothing is sent, and the key is not repeated', async () => {
  const blank = await run([okResponse([gEnd])], { key: '' });
  const spaced = await run([okResponse([gEnd])], { key: 'SEC RET' });
  return blank.calls.length === 0 && spaced.calls.length === 0 &&
    blank.error === 'No Google Gemini API key is available. Open Settings and add one under API key. (Paste your API key first.)' && /^No Google Gemini API key is available\./.test(spaced.error) && !spaced.error.includes('SEC');
});

// ---------- the network and the stream go wrong ----------
check('a request the browser could not make: one try, a sentence naming the provider and the model, never the key', async () => {
  const r = await run([new TypeError('Failed to fetch: ' + KEY)]);
  return r.calls.length === 1 && /^Could not reach Google Gemini from this browser \(model gemini-flash-lite-latest\)\./.test(r.error) && !r.error.includes(KEY) && /connection/i.test(r.error) && /refus|block/i.test(r.error);
});
check('an error sent inside the stream: the pieces that came are kept as events, and the call fails with the provider\'s own words', async () => {
  const r = await run([okResponse([gText('part'), 'data: {"error":{"code":503,"message":"The model is overloaded."}}\n\n'])]);
  return same(texts(r.events), ['part']) && r.error === 'Google Gemini stopped the answer part way: The model is overloaded.';
});
check('a stream that ends with no finish: the pieces are kept and the call fails saying the answer is not complete', async () => {
  const r = await run([okResponse([gText('half')])]);
  return same(texts(r.events), ['half']) && r.error === 'Google Gemini stopped sending the answer before it was complete. Try again.';
});
check('an answer cut at the length limit: the pieces are kept and the call fails saying so', async () => {
  const r = await run([okResponse([cText('long'), cEvent('message_delta', { delta: { stop_reason: 'max_tokens' } }) + cEvent('message_stop', {})])], { provider: claude });
  return same(texts(r.events), ['long']) && r.error === 'Anthropic Claude cut the answer off at its length limit.';
});
check('a complete answer with no text in it fails saying nothing came back (the window would save an empty reply)', async () => {
  const r = await run([okResponse([gEnd])]);
  return r.events.length === 0 && r.error === 'Google Gemini sent an answer with no text in it. Try again.';
});
check('after a failure inside the stream the reader is cancelled so the connection is let go', async () => {
  const r = await run([(url, init, log) => okResponse([gText('part'), 'data: {"error":{"message":"x"}}\n\n'], init.signal, log)]);
  return r.error !== null && r.log.cancelled === true;
});

// ---------- Stop ----------
check('Stop while the answer arrives: the pieces so far are events, then {type:"stopped"}; the call ends with true and no error; nothing comes after', async () => {
  const ctl = new AbortController(), events = [];
  const fetchFn = (url, init) => Promise.resolve(okResponse([gText('so far'), () => new Promise(() => {})], init.signal, null));
  const p = chatAgent({ provider: gemini, key: KEY, workspaceId: null, callMaster: true, messages: [u('hi')], onEvent: (e) => events.push(e), fetch: fetchFn, signal: ctl.signal });
  p.catch(() => {}); // a failing flow must fail this check, not end the script
  await new Promise((res) => setTimeout(res, 20));
  ctl.abort();
  const result = await p;
  await new Promise((res) => setTimeout(res, 20));
  return result === true && same(events, [{ type: 'text', text: 'so far' }, { type: 'stopped' }]);
});
check('the signal is passed to fetch, so Stop also ends a call that has not answered yet', async () => {
  const ctl = new AbortController(), events = [];
  let seen = null;
  const fetchFn = (url, init) => { seen = init.signal; return new Promise((res, rej) => init.signal.addEventListener('abort', () => rej(abortError()), { once: true })); };
  const p = chatAgent({ provider: gemini, key: KEY, workspaceId: null, callMaster: true, messages: [u('hi')], onEvent: (e) => events.push(e), fetch: fetchFn, signal: ctl.signal });
  p.catch(() => {}); // a failing flow must fail this check, not end the script
  await new Promise((res) => setTimeout(res, 20));
  ctl.abort();
  return (await p) === true && seen.aborted === true && same(events, [{ type: 'stopped' }]);
});
check('Stop pressed before anything is sent: stopped, no call at all', async () => {
  const ctl = new AbortController(); ctl.abort();
  const r = await run([okResponse([gText('x'), gEnd])], { signal: ctl.signal });
  return r.result === true && r.calls.length === 0 && same(r.events, [{ type: 'stopped' }]) && r.error === null;
});
check('Stop during the wait after a 429 does not start the next model', async () => {
  const ctl = new AbortController();
  const r = await run([(url, init) => { ctl.abort(); return failResponse(429, 'slow'); }, okResponse([gText('never'), gEnd])], { signal: ctl.signal });
  return r.result === true && r.calls.length === 1 && same(r.events, [{ type: 'stopped' }]);
});

// ---------- answers the provider ended early (p149a) ----------
const gFinish = (reason) => 'data: ' + JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: reason }] }) + '\n\ndata: [DONE]\n\n';
const cFinish = (reason) => cEvent('message_delta', { delta: { stop_reason: reason } }) + cEvent('message_stop', {});
const BLOCKED = ' stopped the answer for safety reasons, so it is not complete.';
check('an answer the content filter stopped is a failure, not a finished answer (the text already shown stays)', async () => {
  const r = await run([okResponse([gText('half'), gFinish('content_filter')])]);
  return r.error === gemini.label + BLOCKED && same(r.events, [{ type: 'text', text: 'half' }]) && r.calls.length === 1;
});
check('a Claude refusal in the middle of an answer is a failure, not a finished answer', async () => {
  const r = await run([okResponse([cText('half'), cFinish('refusal')])], { provider: claude });
  return r.error === claude.label + BLOCKED && same(r.events, [{ type: 'text', text: 'half' }]);
});
check('a Claude refusal with no text says it was stopped, not that the answer was empty', async () => {
  const r = await run([okResponse([cFinish('refusal')])], { provider: claude });
  return r.error === claude.label + BLOCKED;
});
check('a Claude answer that filled the context window is reported as cut off', async () => {
  const r = await run([okResponse([cText('half'), cFinish('model_context_window_exceeded')])], { provider: claude });
  return r.error === claude.label + ' cut the answer off at its length limit.';
});

// ---------- a provider that repeats the key, and Stop during a refusal (p149b) ----------
const echo = (text) => JSON.stringify({ error: { message: text } });
check('a refusal that repeats the key is shown without it', async () => {
  const r = await run([failResponse(400, echo('bad header Bearer ' + KEY + ' and again ' + KEY))], { provider: claude });
  return r.error !== null && !r.error.includes(KEY) && r.error.endsWith('bad header Bearer [key] and again [key]');
});
check('a refusal that is not JSON and repeats the key is shown without it', async () => {
  const r = await run([failResponse(400, 'proxy saw x-api-key ' + KEY)], { provider: claude });
  return r.error !== null && !r.error.includes(KEY) && r.error.endsWith('proxy saw x-api-key [key]');
});
check('no piece of the key is left when the 200 character cut would fall inside it', async () => {
  const r = await run([failResponse(400, echo('x'.repeat(193) + KEY + ' tail'))], { provider: claude });
  return r.error !== null && !r.error.includes(KEY.slice(0, 6));
});
check('an error inside the stream that repeats the key is shown without it, also at the 200 character cut', async () => {
  const bad = (text) => 'data: ' + JSON.stringify({ error: { message: text } }) + '\n\n';
  const near = await run([() => okResponse([bad('key ' + KEY + ' refused')])]);
  const far = await run([() => okResponse([bad('x'.repeat(193) + KEY + ' tail')])]);
  return near.error === gemini.label + ' stopped the answer part way: key [key] refused' && far.error !== null && !far.error.includes(KEY.slice(0, 6));
});
check('Stop while the text of a refusal is still arriving ends the run as stopped, not with that error', async () => {
  const ctl = new AbortController();
  const slow = { ok: false, status: 401, body: null, text: async () => { ctl.abort(); throw abortError(); } };
  const r = await run([slow], { signal: ctl.signal });
  return r.result === true && r.error === null && same(r.events, [{ type: 'stopped' }]) && r.calls.length === 1;
});

// ---------- P187: a reply that ends early says what the service sent ----------
check('a stream that ends early with other text says it, without the key, and keeps the pieces', async () => {
  const r = await run([(url, init, log) => okResponse([gText('half'), 'upstream connect error for ' + KEY + '\n'], init.signal, log)]);
  return same(texts(r.events), ['half']) && r.log.cancelled === true &&
    r.error === 'Google Gemini stopped sending the answer before it was complete. Try again. The service also sent: upstream connect error for [key]';
});
check('an error body where a stream was expected is shown in the provider\'s own words', async () => {
  const r = await run([okResponse(['{\n "error": {\n  "message": "Quota exceeded for ' + KEY + '"\n }\n}'])], { provider: claude });
  return r.error === claude.label + ' stopped the answer part way: Quota exceeded for [key]' && r.events.length === 0;
});

// ---------- P193: a reply that is lost before any text is shown is asked of the next model (the desktop app's rule, P192) ----------
const gError = 'data: {"error":{"code":503,"message":"overloaded"}}\n\n';
const good = () => okResponse([gText('fine'), gEnd]);
const two = ['gemini-flash-lite-latest', 'gemma-4-26b-a4b-it'];
check('a reply that ends early with no text goes to the next model, and the lost connection is let go', async () => {
  const r = await run([(url, init, log) => okResponse([], init.signal, log), good()]);
  return r.error === null && r.result === false && same(sentModels(r.calls), two) && same(texts(r.events), ['fine']) && r.log.cancelled === true;
});
check('an error inside the stream or a plain error body, with no text, goes to the next model', async () => {
  for (const lost of [gError, '{"error":{"message":"quota"}}', gError + 'data: [DONE]\n\n']) {
    const r = await run([okResponse([lost]), good()]);
    if (r.error !== null || !same(sentModels(r.calls), two) || !same(texts(r.events), ['fine'])) return false;
  }
  return true;
});
check('when the last model loses its reply too, its sentence is the answer', async () => {
  const r = await run([okResponse([gError]), okResponse(['data: {"error":{"message":"still"}}\n\n'])]);
  return r.calls.length === 2 && r.error === gemini.label + ' stopped the answer part way: still';
});
check('once any text is shown, no other model is asked', async () => {
  for (const after of [[gError], []]) {
    const r = await run([okResponse([gText('part'), ...after]), good()]);
    if (r.calls.length !== 1 || r.error === null || !same(texts(r.events), ['part'])) return false;
  }
  return true;
});
check('a length limit or a safety stop with no text is not asked again, with or without an error beside it', async () => {
  for (const chunks of [[gFinish('length')], [gFinish('content_filter')], [gError, gFinish('length')], [gError, gFinish('content_filter')]]) {
    const r = await run([okResponse(chunks), good()]);
    if (r.calls.length !== 1 || r.error === null) return false;
  }
  return true;
});
check('a finished reply with no text, and a connection that breaks while reading, end the run as on the desktop', async () => {
  const empty = await run([okResponse([gEnd]), good()]);
  const broken = await run([okResponse([() => Promise.reject(new TypeError('network error'))]), good()]);
  return empty.calls.length === 1 && /no text/.test(empty.error) && broken.calls.length === 1 && /before it was complete/.test(broken.error);
});
check('Stop pressed as a lost reply ends does not start the next model', async () => {
  const ctl = new AbortController();
  const lost = { ok: true, status: 200, body: { getReader: () => ({ read: async () => { ctl.abort(); return { done: true }; }, cancel: async () => {} }) } };
  const r = await run([lost, good()], { signal: ctl.signal });
  return r.calls.length === 1 && r.result === true && r.error === null && same(r.events, [{ type: 'stopped' }]);
});

// ---------- hygiene ----------
check('the key never appears in an event or an error', async () => {
  const runs = await Promise.all([
    run([okResponse([gText('hi'), gEnd])]), run([failResponse(401, 'bad key ' + 'x')]), run([failResponse(400, '{"error":{"message":"fine"}}')]),
    run([new TypeError('Failed to fetch')]), run([okResponse([gText('part'), 'data: {"error":{"message":"boom"}}\n\n'])])
  ]);
  const meaning = [(r) => r.error === null && texts(r.events).length === 1, (r) => /rejected the API key/.test(r.error), (r) => /refused the request/.test(r.error), (r) => /^Could not reach/.test(r.error), (r) => /stopped the answer part way/.test(r.error)];
  return runs.every((r, i) => meaning[i](r) && !JSON.stringify(r.events).includes(KEY) && !(r.error || '').includes(KEY));
});
check('the messages given in are not changed', async () => {
  const msgs = [u('hello'), a('hi'), u('and now')], before = JSON.stringify(msgs);
  const r = await run([okResponse([gText('x'), gEnd])], { messages: msgs });
  return r.error === null && r.calls.length === 1 && JSON.stringify(msgs) === before;
});

// ---------- P182: a network that goes silent does not leave the page waiting for ever (the desktop app's MODEL_WAITS) ----------
const WAIT = 40;
const orHung = (p) => Promise.race([p, new Promise((res) => setTimeout(() => res('hung'), 1500))]);
function start(script) {
  const signals = [], events = [], log = { cancelled: false };
  const fetchFn = (url, init) => { signals.push(init.signal); const s = script[Math.min(signals.length - 1, script.length - 1)]; return s(url, init, log); };
  const done = chatAgent({ provider: gemini, key: KEY, workspaceId: null, callMaster: true, messages: [u('hi')], onEvent: (e) => events.push(e), fetch: fetchFn, signal: new AbortController().signal, waitMs: WAIT })
    .then((stopped) => ({ stopped, error: null }), (e) => ({ error: String(e.message || e) }));
  return { done: orHung(done), signals, events, log };
}
const silent = () => new Promise(() => {});
check('the wait is the desktop app\'s 60 seconds', async () => mod.SILENCE_MS === 60000);
check('a server that never answers: every model is tried, each call is given up and the person is told', async () => {
  const r = start([silent]); const out = await r.done;
  return out !== 'hung' && out.error.includes('Gemini did not answer in time') && r.signals.length === modelsFor(gemini, [u('hi')]).length && r.signals.every((x) => x.aborted) && r.events.length === 0;
});
check('a model that never answers is followed by the next one', async () => {
  const r = start([silent, (url, init) => Promise.resolve(okResponse([gText('here'), gEnd], init.signal, null))]); const out = await r.done;
  return out !== 'hung' && out.error === null && out.stopped === false && same(texts(r.events), ['here']);
});
check('an answer that stops arriving half way ends with a sentence, keeps what came and lets the connection go', async () => {
  const r = start([(url, init, log) => Promise.resolve(okResponse([gText('so far'), () => new Promise(() => {})], init.signal, log))]); const out = await r.done;
  return out !== 'hung' && out.error !== null && out.error.includes('Gemini stopped answering while its reply was arriving') && same(texts(r.events), ['so far']) && r.log.cancelled && r.signals[0].aborted;
});
check('a slow answer that keeps arriving is not cut off, however long it takes in all', async () => {
  const later = (t) => () => new Promise((res) => setTimeout(() => res(t), 15));
  const r = start([(url, init) => Promise.resolve(okResponse([later(gText('a')), later(gText('b')), later(gText('c')), later(gText('d')), later(gEnd)], init.signal, null))]); const out = await r.done;
  return out !== 'hung' && out.error === null && same(texts(r.events), ['a', 'b', 'c', 'd']);
});

await Promise.all(pending);
let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' of ' + checks.length + ' checks FAILED' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
