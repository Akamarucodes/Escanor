// Behaviour tests for the web version's shim (web/shim.js and web/boot.js, P85a). The window code (src/main.js and its controllers) was written for the desktop app:
// it talks to the app through window.__TAURI__.core.invoke(command, args) and new window.__TAURI__.core.Channel(). In the browser there is no app, so the shim
// answers the same commands: chats, tabs and settings from the browser store (web/store.js), answers from chatAgent (web/agent.js), and a plain refusal in
// words for what only the desktop app can do (voice, tools, permissions). Every answer is a promise; a failure is a rejection with the message as text,
// as the desktop app's commands give it. The network is a pretend fetch: nothing here has touched a real provider.
let shimMod, bootMod;
try {
  shimMod = await import('../web/shim.js');
  bootMod = await import('../web/boot.js');
} catch (e) {
  console.log('FAIL could not load web/shim.js and web/boot.js: ' + e.message);
  process.exit(1);
}
const { createShim, installShim } = shimMod;
const { boot } = bootMod;
const { createWebStore, DATA_KEY } = await import('../web/store.js');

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
class Mem { constructor() { this.m = new Map(); } getItem(k) { return this.m.has(k) ? this.m.get(k) : null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } }
const settle = async (p) => { try { return { ok: true, value: await p }; } catch (e) { return { ok: false, error: e }; } };
const abortError = () => Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' });
const wait = (ms) => new Promise((res) => setTimeout(res, ms));

const gText = (t) => 'data: ' + JSON.stringify({ choices: [{ index: 0, delta: { content: t }, finish_reason: null }] }) + '\n\n';
const gEnd = 'data: ' + JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }) + '\n\ndata: [DONE]\n\n';
const cEvent = (type, data) => 'event: ' + type + '\ndata: ' + JSON.stringify(Object.assign({ type }, data)) + '\n\n';
const cText = (t) => cEvent('content_block_delta', { index: 0, delta: { type: 'text_delta', text: t } });
const cEnd = cEvent('message_delta', { delta: { stop_reason: 'end_turn' } }) + cEvent('message_stop', {});
function okResponse(chunks, signal) {
  let i = 0;
  return { ok: true, status: 200, text: async () => '', body: { getReader() { return {
    read() {
      if (signal && signal.aborted) return Promise.reject(abortError());
      if (i >= chunks.length) return Promise.resolve({ done: true });
      const c = chunks[i++];
      return new Promise((resolve, reject) => {
        if (signal) signal.addEventListener('abort', () => reject(abortError()), { once: true });
        Promise.resolve(typeof c === 'function' ? c() : c).then((v) => resolve({ done: false, value: typeof v === 'string' ? bytes(v) : v }), reject);
      });
    },
    cancel() { return Promise.resolve(); }
  }; } } };
}

/* A shim over a fresh in-memory store. `script` answers fetch call n (a response or a function (url, init) giving one). */
function setup(script) {
  const storage = new Mem(), store = createWebStore({ storage }), calls = [];
  const fetchFn = (url, init) => {
    calls.push({ url, init });
    const s = script ? script[Math.min(calls.length - 1, script.length - 1)] : null;
    return Promise.resolve(typeof s === 'function' ? s(url, init) : s);
  };
  const shim = createShim({ store, fetch: fetchFn });
  return { storage, store, calls, shim, invoke: (c, a) => (a === undefined ? shim.core.invoke(c) : shim.core.invoke(c, a)) };
}

// ---------- the shape ----------
check('the shim has core.invoke and core.Channel; a Channel has an onmessage that can be called and replaced', () => {
  const { shim } = setup();
  const ch = new shim.core.Channel();
  const seen = []; ch.onmessage = (m) => seen.push(m); ch.onmessage(1);
  return typeof shim.core.invoke === 'function' && typeof shim.core.Channel === 'function' && same(seen, [1]) && typeof new shim.core.Channel().onmessage === 'function';
});
check('invoke always gives back a promise and never throws at once, even for a command that fails', () => {
  const { shim } = setup();
  const p = shim.core.invoke('create_chat', {});
  p.catch(() => {});
  return p instanceof Promise;
});
check('an unknown command is rejected with its name (cut to 40 characters) and nothing else', async () => {
  const { invoke } = setup();
  const r = await settle(invoke('x'.repeat(100)));
  return !r.ok && r.error === 'unknown command: ' + 'x'.repeat(40);
});
check('a rejection is plain text, as the desktop commands give it (not an Error object)', async () => {
  const { invoke } = setup();
  const r = await settle(invoke('create_chat', { title: 5 }));
  return !r.ok && typeof r.error === 'string' && r.error === 'A chat title must be text.';
});

// ---------- chats, tabs, settings: the store's answers ----------
check('chats: create, rename, add a message, set the tabs, load, delete; the answers are the desktop shapes', async () => {
  const { invoke } = setup();
  const id = await invoke('create_chat', { title: 'New chat' });
  await invoke('rename_chat', { id, title: 'Renamed' });
  await invoke('add_message', { chatId: id, msg: { r: 'u', t: 'hello', steps: [], ev: null } });
  await invoke('set_tabs', { open: [id], active: id });
  const st = await invoke('load_state');
  const first = await invoke('delete_chat', { id }), second = await invoke('delete_chat', { id });
  return id === 1 && st.chats.length === 1 && st.chats[0].title === 'Renamed' && st.chats[0].msgs[0].t === 'hello' && same(st.open, [1]) && st.active === 1 && first === true && second === false && same((await invoke('load_state')).chats, []);
});
check('the master switch: off at first, set on and off again', async () => {
  const { invoke } = setup();
  const a = await invoke('get_call_master'); await invoke('set_call_master', { on: true });
  const b = await invoke('get_call_master'); await invoke('set_call_master', { on: false });
  return a === false && b === true && (await invoke('get_call_master')) === false;
});
check('providers: the list says which is selected and which has a key; choosing one changes it; a made-up one is refused in words', async () => {
  const { invoke } = setup();
  const first = await invoke('list_providers');
  await invoke('set_provider_choice', { id: 'claude' });
  const second = await invoke('list_providers');
  const bad = await settle(invoke('set_provider_choice', { id: 'nope' }));
  return same(first.map((p) => [p.id, p.selected, p.key_saved]), [['gemini', true, false], ['claude', false, false]]) && same(second.map((p) => p.selected), [false, true]) && !bad.ok && /unknown provider: nope/.test(bad.error);
});
check('the key of the chosen provider: status, save (checked), remove; the key is not in the chat data', async () => {
  const { invoke, storage } = setup();
  const before = await invoke('api_key_status');
  const bad = await settle(invoke('save_api_key', { key: 'has a space' }));
  await invoke('save_api_key', { key: '  SECRET-KEY-1  ' });
  const during = await invoke('api_key_status');
  const inData = (storage.getItem(DATA_KEY) || '').includes('SECRET-KEY-1');
  await invoke('remove_api_key');
  return before === false && !bad.ok && /no spaces/.test(bad.error) && during === true && inData === false && (await invoke('api_key_status')) === false;
});
check('the workspace ID: offered for Claude only; saved when valid; an invalid one is refused in words and not saved', async () => {
  const { invoke } = setup();
  const g = await invoke('get_workspace_id');
  await invoke('set_provider_choice', { id: 'claude' });
  await invoke('set_workspace_id', { value: ' ws_1 ' });
  const c = await invoke('get_workspace_id');
  const bad = await settle(invoke('set_workspace_id', { value: 'bad id' }));
  return g.offered === false && c.offered === true && c.value === 'ws_1' && !bad.ok && /only letters, digits, dashes and underscores/.test(bad.error) && (await invoke('get_workspace_id')).value === 'ws_1';
});

// ---------- what the browser version does not have ----------
check('no analyses, no actions, no folders allowed, no tools to block: empty, in the desktop shapes', async () => {
  const { invoke } = setup();
  return same(await invoke('load_analyses'), []) && same(await invoke('load_actions'), []) && same(await invoke('load_permissions'), { grants: [], tools: [] });
});
check('voice: no voices, nothing to install (empty parts, so no install button), stopping speech is harmless', async () => {
  const { invoke } = setup();
  return same(await invoke('list_voices'), []) && same(await invoke('voice_setup_status'), { complete: false, parts: [] }) && (await settle(invoke('stop_speaking'))).ok;
});
check('speaking, recording, voice setup and Live voice are refused with the command named and the reason', async () => {
  const { invoke } = setup();
  for (const c of ['speak', 'synthesize_chunk', 'play_chunk', 'transcribe_audio', 'run_voice_setup', 'set_voice_choice', 'live_start', 'live_audio', 'live_audio_end', 'live_stop']) {
    const r = await settle(invoke(c, {}));
    if (r.ok || r.error !== c + ' is not available in the browser version of Escanor.') return false;
  }
  return true;
});
check('tool cards and analyses: no Allow card ever waits (approve_tool and revoke_always_grant answer false), and the rest is refused', async () => {
  const { invoke } = setup();
  const a = await invoke('approve_tool', { id: 'x', allow: true }), b = await invoke('revoke_always_grant', { id: 1 });
  const c = await settle(invoke('set_tool_blocked', { tool: 'write_file', blocked: true })), d = await settle(invoke('delete_analysis', { id: 1 }));
  return a === false && b === false && !c.ok && !d.ok && /not available in the browser version/.test(c.error) && /not available in the browser version/.test(d.error);
});

// ---------- an answer ----------
check('chat_agent: the events go to the channel one by one in order, the call ends with false; the request uses the saved key and the chosen provider', async () => {
  const { invoke, shim, calls } = setup([okResponse([gText('Hello, '), gText('master.'), gEnd])]);
  await invoke('save_api_key', { key: 'KEY-G-1' });
  const ch = new shim.core.Channel(), got = []; ch.onmessage = (e) => got.push(e);
  const done = await invoke('chat_agent', { chatId: 1, messages: [{ role: 'user', content: 'hi' }], onEvent: ch });
  return done === false && same(got, [{ type: 'text', text: 'Hello, ' }, { type: 'text', text: 'master.' }]) && calls.length === 1 && calls[0].url.startsWith('https://generativelanguage.googleapis.com/') && calls[0].init.headers.Authorization === 'Bearer KEY-G-1';
});
check('chat_agent with Claude chosen: Anthropic\'s address, the Claude key and the saved workspace ID', async () => {
  const { invoke, shim, calls } = setup([okResponse([cText('ok'), cEnd])]);
  await invoke('set_provider_choice', { id: 'claude' });
  await invoke('save_api_key', { key: 'KEY-C-1' });
  await invoke('set_workspace_id', { value: 'ws_9' });
  const ch = new shim.core.Channel(); ch.onmessage = () => {};
  await invoke('chat_agent', { chatId: 1, messages: [{ role: 'user', content: 'hi' }], onEvent: ch });
  return calls[0].url === 'https://api.anthropic.com/v1/messages' && calls[0].init.headers['x-api-key'] === 'KEY-C-1' && calls[0].init.headers['anthropic-workspace-id'] === 'ws_9';
});
check('chat_agent follows the master switch: off, the prompt that is sent has no master in it', async () => {
  const { invoke, shim, calls } = setup([okResponse([gText('x'), gEnd])]);
  await invoke('save_api_key', { key: 'KEY-G-1' }); await invoke('set_call_master', { on: false });
  const ch = new shim.core.Channel(); ch.onmessage = () => {};
  await invoke('chat_agent', { chatId: 1, messages: [{ role: 'user', content: 'hi' }], onEvent: ch });
  return !/master/i.test(JSON.parse(calls[0].init.body).messages[0].content);
});
check('suggest_title (p219): one request with the title prompt and the first 400 characters; the answer is the text; a chat answer can still run', async () => {
  const { invoke, shim, calls } = setup([okResponse([gText('Weekly '), gText('plan'), gEnd]), okResponse([gText('ok'), gEnd])]);
  await invoke('save_api_key', { key: 'KEY-G-1' });
  const title = await invoke('suggest_title', { text: 'word '.repeat(200) });
  const sent = JSON.parse(calls[0].init.body);
  const ch = new shim.core.Channel(); ch.onmessage = () => {};
  await invoke('chat_agent', { chatId: 1, messages: [{ role: 'user', content: 'hi' }], onEvent: ch });
  return title === 'Weekly plan' && sent.messages.length === 2 && /title/i.test(sent.messages[0].content) && !/Escanor/.test(sent.messages[0].content) && sent.messages[1].content.length === 400 && calls.length === 2;
});
check('chat_agent with no key saved: the missing-key sentence from the store, nothing is sent', async () => {
  const { invoke, shim, calls } = setup([okResponse([gText('x'), gEnd])]);
  const ch = new shim.core.Channel(); ch.onmessage = () => {};
  const r = await settle(invoke('chat_agent', { chatId: 1, messages: [{ role: 'user', content: 'hi' }], onEvent: ch }));
  return !r.ok && r.error === 'No Google Gemini API key is available. Open Settings and add one under API key. (no key is saved in this browser)' && calls.length === 0;
});
check('chat_agent: a failure of the call is a rejection with the plain sentence (text), and the next answer can start', async () => {
  const { invoke, shim } = setup([{ ok: false, status: 401, text: async () => 'bad', body: null }, okResponse([gText('fine'), gEnd])]);
  await invoke('save_api_key', { key: 'KEY-G-1' });
  const ch = new shim.core.Channel(), got = []; ch.onmessage = (e) => got.push(e);
  const first = await settle(invoke('chat_agent', { chatId: 1, messages: [{ role: 'user', content: 'hi' }], onEvent: ch }));
  const second = await settle(invoke('chat_agent', { chatId: 1, messages: [{ role: 'user', content: 'hi' }], onEvent: ch }));
  return !first.ok && first.error === 'Google Gemini rejected the API key (HTTP 401, model gemini-flash-lite-latest). Open Settings and check the key under API key.' && second.ok && second.value === false && same(got, [{ type: 'text', text: 'fine' }]);
});
check('chat_agent without a channel is refused in words', async () => {
  const { invoke } = setup();
  await invoke('save_api_key', { key: 'KEY-G-1' });
  const r = await settle(invoke('chat_agent', { chatId: 1, messages: [{ role: 'user', content: 'hi' }] }));
  return !r.ok && r.error === 'chat_agent needs an event channel.';
});
check('chat_agent: the messages are the ones the window gives; the store is not asked for them', async () => {
  const { invoke, shim, calls } = setup([okResponse([gText('x'), gEnd])]);
  await invoke('save_api_key', { key: 'KEY-G-1' });
  const ch = new shim.core.Channel(); ch.onmessage = () => {};
  await invoke('chat_agent', { chatId: 7, messages: [{ role: 'user', content: 'one' }, { role: 'assistant', content: 'two' }, { role: 'user', content: 'three' }], onEvent: ch });
  const sent = JSON.parse(calls[0].init.body).messages.slice(1);
  return same(sent, [{ role: 'user', content: 'one' }, { role: 'assistant', content: 'two' }, { role: 'user', content: 'three' }]);
});

// ---------- Stop ----------
check('stop_run says false when no answer is being made', async () => { const { invoke } = setup(); return (await invoke('stop_run')) === false; });
check('stop_run during an answer says true; the answer ends with true and a {type:"stopped"} event; afterwards stop_run says false again', async () => {
  const { invoke, shim } = setup([(url, init) => okResponse([gText('so far'), () => new Promise(() => {})], init.signal)]);
  await invoke('save_api_key', { key: 'KEY-G-1' });
  const ch = new shim.core.Channel(), got = []; ch.onmessage = (e) => got.push(e);
  const run = invoke('chat_agent', { chatId: 1, messages: [{ role: 'user', content: 'hi' }], onEvent: ch });
  run.catch(() => {});
  await wait(30);
  const stopped = await invoke('stop_run');
  const done = await run;
  return stopped === true && done === true && same(got, [{ type: 'text', text: 'so far' }, { type: 'stopped' }]) && (await invoke('stop_run')) === false;
});
check('a second answer while one is being made is refused in words and does not disturb the first', async () => {
  let open;
  const gate = new Promise((res) => { open = res; });
  const { invoke, shim } = setup([() => okResponse([() => gate.then(() => gText('late') + gEnd)])]);
  await invoke('save_api_key', { key: 'KEY-G-1' });
  const ch = new shim.core.Channel(), got = []; ch.onmessage = (e) => got.push(e);
  const first = invoke('chat_agent', { chatId: 1, messages: [{ role: 'user', content: 'hi' }], onEvent: ch });
  first.catch(() => {});
  await wait(30);
  const second = await settle(invoke('chat_agent', { chatId: 1, messages: [{ role: 'user', content: 'hi' }], onEvent: ch }));
  open();
  const done = await first;
  return !second.ok && second.error === 'An answer is already being made.' && done === false && same(got, [{ type: 'text', text: 'late' }]);
});

// ---------- installing ----------
check('installShim puts the shim at window.__TAURI__ and says so; the object has core', () => {
  const { shim } = setup(); const win = {};
  return installShim(win, shim) === true && win.__TAURI__.core === shim.core;
});
check('installShim never replaces a real __TAURI__ (the desktop app): it leaves it alone and says false', () => {
  const { shim } = setup(); const real = { core: { invoke() {} } }, win = { __TAURI__: real };
  return installShim(win, shim) === false && win.__TAURI__ === real;
});
check('boot installs a shim over the browser\'s localStorage: a chat made through it is in that storage', async () => {
  const storage = new Mem(), win = { localStorage: storage };
  const ok = boot(win);
  const id = await win.__TAURI__.core.invoke('create_chat', { title: 'T' });
  return ok === true && id === 1 && (storage.getItem(DATA_KEY) || '').includes('"title":"T"');
});
check('boot leaves a real __TAURI__ alone', () => { const real = { core: {} }, win = { __TAURI__: real, localStorage: new Mem() }; return boot(win) === false && win.__TAURI__ === real; });
/* A pretend page for the "desktop only" controls: elements in page order, each with an id (or none, for a heading), a tag and an inline style, found by id. */
function fakePage(readyState) {
  const order = [['h3', 'api'], ['div', 'keyBox'], ['h3', 'voice'], ['div', 'voiceBox'], ['h3', 'persona'], ['div', 'personabox'], ['input', 'personaMaster'], ['h3', 'perm'], ['div', 'permBox'], ['h3', 'setup'], ['div', 'setupBox'], ['h3', 'activity'], ['div', 'actionLog'], ['button', 'mic'], ['button', 'live'], ['button', 'send'], ['textarea', 'input']];
  const els = order.map(([tag, id]) => ({ tagName: tag.toUpperCase(), id: tag === 'h3' ? '' : id, name: id, style: { display: '' }, previousElementSibling: null }));
  els.forEach((e, i) => { e.previousElementSibling = i > 0 ? els[i - 1] : null; });
  const listeners = [];
  const hero = { textContent: 'Point me at an app, a binary or a feature you like. I study it with REA, show the evidence, then build something similar.' };
  const chips = ['Analyze an app folder with REA', 'Write a tiny test and run it', 'What can you analyze for me?'].map((t) => ({ textContent: t }));
  const doc = { readyState: readyState || 'interactive', getElementById: (id) => els.find((e) => e.id === id && id !== '') || null, addEventListener: (type, fn) => listeners.push([type, fn]),
    querySelector: (sel) => (sel === '.hero p' ? hero : null), querySelectorAll: (sel) => (sel === '#chips .chip' ? chips : []) };
  return { doc, els, listeners, hero, chips, hidden: () => els.filter((e) => e.style.display === 'none').map((e) => e.name) };
}
const DESKTOP_ONLY = ['voice', 'voiceBox', 'perm', 'permBox', 'setup', 'setupBox', 'activity', 'actionLog', 'mic', 'live'];
check('boot hides what only the desktop app can do: the mic and Live buttons, and the Voice, Permissions, Voice setup and Activity boxes with their headings', () => {
  const page = fakePage(), win = { localStorage: new Mem(), document: page.doc };
  return boot(win) === true && same(page.hidden().sort(), DESKTOP_ONLY.slice().sort());
});
check('boot leaves everything else showing: Send, the message box, the API key and Personality parts', () => {
  const page = fakePage(), win = { localStorage: new Mem(), document: page.doc };
  boot(win);
  return ['send', 'input', 'api', 'keyBox', 'persona', 'personabox', 'personaMaster'].every((n) => page.els.find((e) => e.name === n).style.display === '');
});
check('boot hides nothing when a real __TAURI__ is there (the desktop app loading this file by mistake)', () => {
  const page = fakePage(), win = { __TAURI__: { core: {} }, localStorage: new Mem(), document: page.doc };
  return boot(win) === false && page.hidden().length === 0;
});
check('boot still installs the shim when the page lacks some of those parts or has no document at all', async () => {
  const bare = { getElementById: () => null, readyState: 'complete', addEventListener() {} };
  const a = { localStorage: new Mem(), document: bare }, b = { localStorage: new Mem() };
  return boot(a) === true && boot(b) === true && typeof a.__TAURI__.core.invoke === 'function';
});
check('boot hides them when the page has not finished loading, as soon as it has (DOMContentLoaded), and not before', () => {
  const page = fakePage('loading'), win = { localStorage: new Mem(), document: page.doc };
  boot(win);
  const before = page.hidden().length, fn = (page.listeners.find((l) => l[0] === 'DOMContentLoaded') || [])[1];
  if (typeof fn === 'function') fn();
  return before === 0 && typeof fn === 'function' && same(page.hidden().sort(), DESKTOP_ONLY.slice().sort());
});
const DESKTOP_WORDS = /\bREA\b|run it|analy[sz]e an app|analy[sz]e for me|take apart|study it|evidence/i;
check('boot puts a browser-version welcome on the start screen: the paragraph says it is chat only and what needs the desktop app, and no chip offers analysing an app or running a test', () => {
  const page = fakePage(), win = { localStorage: new Mem(), document: page.doc };
  boot(win);
  const text = page.hero.textContent, chipTexts = page.chips.map((c) => c.textContent);
  return /browser version/i.test(text) && /chat/i.test(text) && /desktop app/i.test(text) && !DESKTOP_WORDS.test(text)
    && chipTexts.length === 3 && chipTexts.every((t) => t.length > 5 && t.length <= 80 && !DESKTOP_WORDS.test(t)) && new Set(chipTexts).size === 3;
});
check('boot leaves the start screen as it is when a real __TAURI__ is there', () => {
  const page = fakePage(), before = JSON.stringify([page.hero, page.chips]), win = { __TAURI__: { core: {} }, localStorage: new Mem(), document: page.doc };
  return boot(win) === false && JSON.stringify([page.hero, page.chips]) === before;
});
check('boot changes the start screen when the page has not finished loading only after DOMContentLoaded', () => {
  const page = fakePage('loading'), before = page.hero.textContent, win = { localStorage: new Mem(), document: page.doc };
  boot(win);
  const same1 = page.hero.textContent === before, fn = (page.listeners.find((l) => l[0] === 'DOMContentLoaded') || [])[1];
  if (typeof fn === 'function') fn();
  return same1 && typeof fn === 'function' && /browser version/i.test(page.hero.textContent);
});
check('boot copes with a start screen that has no paragraph or fewer chips: the parts that exist are changed, nothing throws', () => {
  const page = fakePage(); page.doc.querySelector = () => null; page.doc.querySelectorAll = (sel) => (sel === '#chips .chip' ? page.chips.slice(0, 1) : []);
  const win = { localStorage: new Mem(), document: page.doc };
  return boot(win) === true && !DESKTOP_WORDS.test(page.chips[0].textContent) && /run it/.test(page.chips[1].textContent);
});
check('boot when the browser refuses its storage: still installs, and every chat command says why in words, nothing is lost silently', async () => {
  const win = {}; Object.defineProperty(win, 'localStorage', { get() { throw new Error('storage is blocked'); } });
  const ok = boot(win);
  const r = await settle(win.__TAURI__.core.invoke('load_state'));
  return ok === true && !r.ok && /storage is blocked/.test(r.error) && /Escanor/.test(r.error);
});

check('replace_last (Retry and Edit) is answered from the browser store', async () => {
  const { invoke } = setup();
  const id = await invoke('create_chat', { title: 'c' });
  await invoke('add_message', { chatId: id, msg: { r: 'u', t: 'q', steps: [], ev: null } });
  await invoke('add_message', { chatId: id, msg: { r: 'b', t: 'a', steps: [], ev: null } });
  await invoke('replace_last', { chatId: id, question: 'q', msg: { r: 'b', t: 'again', steps: [], ev: null } });
  await invoke('add_message', { chatId: id, msg: { r: 'u', t: 'next', steps: [], ev: null } });
  const st = await invoke('load_state');
  return st.chats.length === 1 && st.chats[0].msgs.map((x) => x.t).join('|') === 'q|again|next';
});

check('P195: the count the page sends with replace_last reaches the store: a mismatch is refused', async () => {
  const { invoke } = setup();
  const id = await invoke('create_chat', { title: 'c' });
  await invoke('add_message', { chatId: id, msg: { r: 'u', t: 'q', steps: [], ev: null } });
  await invoke('add_message', { chatId: id, msg: { r: 'b', t: 'a', steps: [], ev: null } });
  const r = await settle(invoke('replace_last', { chatId: id, question: 'q', msg: { r: 'b', t: 'again', steps: [], ev: null }, count: 4 }));
  await invoke('replace_last', { chatId: id, question: 'q', msg: { r: 'b', t: 'right', steps: [], ev: null }, count: 2 });
  const st = await invoke('load_state');
  return !r.ok && /does not match/.test(r.error) && st.chats[0].msgs.map((x) => x.t).join('|') === 'q|right';
});

check('after replace_last changed how many messages a chat has, the next save stays in that chat (no copy is made)', async () => {
  const { invoke } = setup();
  const id = await invoke('create_chat', { title: 'c' });
  await invoke('add_message', { chatId: id, msg: { r: 'u', t: 'q', steps: [], ev: null } });
  await invoke('replace_last', { chatId: id, question: 'q', msg: { r: 'b', t: 'a', steps: [], ev: null } });
  await invoke('add_message', { chatId: id, msg: { r: 'u', t: 'next', steps: [], ev: null } });
  const st = await invoke('load_state');
  return st.chats.length === 1 && st.chats[0].msgs.map((x) => x.t).join('|') === 'q|a|next';
});

await Promise.all(pending);
let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' of ' + checks.length + ' checks FAILED' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
