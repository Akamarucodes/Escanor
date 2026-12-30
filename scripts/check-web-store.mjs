// Behaviour tests for the web version's store (web/store.js, P83). In the desktop app the chats, the open tabs and the settings live in SQLite behind
// src-tauri/src/store.rs; in the browser they live in localStorage. The window code (src/*.js) was written against the Rust answers, so this store must
// give the same shapes: chats newest first with their messages oldest first, ids that are never reused, a deleted chat dropped from the open tabs, "master"
// on unless switched off. It also has to be safe in a browser: two tabs share the data (so nothing is cached), a failed write changes nothing, and
// damaged or newer data is refused instead of being overwritten.
let mod;
try {
  mod = await import('../web/store.js');
} catch (e) {
  console.log('FAIL could not load web/store.js: ' + e.message);
  process.exit(1);
}
const { createWebStore, DATA_KEY, keyStorageKey } = mod;

const checks = [];
function check(name, fn) {
  let ok = false;
  try { ok = fn() === true; } catch (e) { console.log('     threw: ' + (e && e.stack || e)); }
  checks.push([name, ok]);
}
const msg = (fn) => { try { fn(); return null; } catch (e) { return String(e && e.message !== undefined ? e.message : e); } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// A stand-in for localStorage: the same three methods, with a switch that makes writes fail like a full or blocked browser store.
function makeStorage(initial) {
  const m = new Map(Object.entries(initial || {}));
  const s = {
    m, failSet: null, writes: 0,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem(k, v) { if (s.failSet) throw s.failSet; s.writes++; m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); }
  };
  return s;
}
const fresh = () => { const storage = makeStorage(); return { storage, store: createWebStore({ storage }) }; };
const user = (t) => ({ r: 'u', t, steps: [], ev: null });
const bot = (t, extra) => ({ r: 'b', t, steps: ['Analyzed x'], ev: { rows: [1] }, ...(extra || {}) });

// ---------- chats ----------
check('an empty store loads as no chats, no open tabs, no active chat', () => same(fresh().store.loadState(), { chats: [], open: [], active: null }));
check('createChat gives 1, 2, 3 and the chats load newest first', () => {
  const { store } = fresh();
  const a = store.createChat('first'), b = store.createChat('second'), c = store.createChat('third');
  return a === 1 && b === 2 && c === 3 && same(store.loadState().chats.map((x) => x.title), ['third', 'second', 'first']);
});
check('an id is never used again, even after the newest chat is deleted', () => {
  const { store } = fresh();
  store.createChat('a'); const b = store.createChat('b'); store.deleteChat(b);
  return store.createChat('c') === 3;
});
check('messages load oldest first inside their chat, with the fields r, t, steps and ev', () => {
  const { store } = fresh(); const id = store.createChat('chat');
  store.addMessage(id, user('hello')); store.addMessage(id, bot('hi master'));
  const m = store.loadState().chats[0].msgs;
  return same(m, [user('hello'), bot('hi master')]);
});
check('a message saved without ev loads with ev null, and ev round-trips deep', () => {
  const { store } = fresh(); const id = store.createChat('c');
  store.addMessage(id, { r: 'u', t: 'x', steps: [] });
  store.addMessage(id, { r: 'b', t: 'y', steps: ['s'], ev: { a: { b: [1, 2, { c: null }] } } });
  const m = store.loadState().chats[0].msgs;
  return m[0].ev === null && same(m[1].ev, { a: { b: [1, 2, { c: null }] } });
});
check('messages of different chats stay apart', () => {
  const { store } = fresh(); const a = store.createChat('a'), b = store.createChat('b');
  store.addMessage(a, user('in a')); store.addMessage(b, user('in b1')); store.addMessage(b, user('in b2'));
  const s = store.loadState();
  return s.chats.find((c) => c.id === a).msgs.length === 1 && s.chats.find((c) => c.id === b).msgs.length === 2;
});
check('a message for a chat that does not exist is refused and nothing is saved', () => {
  const { store, storage } = fresh(); store.createChat('a'); const before = storage.m.get(DATA_KEY);
  const m = msg(() => store.addMessage(7, user('lost')));
  return m !== null && /chat/i.test(m) && storage.m.get(DATA_KEY) === before;
});
check('a malformed message is refused (not an object, r or t not text, steps not a list of text)', () => {
  const { store } = fresh(); const id = store.createChat('a');
  const bad = [null, 'x', 5, { r: 1, t: 'x', steps: [] }, { r: 'u', t: 5, steps: [] }, { r: 'u', t: 'x', steps: 'no' }, { r: 'u', t: 'x', steps: [1] }];
  return bad.every((b) => msg(() => store.addMessage(id, b)) !== null) && store.loadState().chats[0].msgs.length === 0;
});
check('renameChat changes the title; renaming a chat that does not exist is not an error', () => {
  const { store } = fresh(); const id = store.createChat('old');
  store.renameChat(id, 'new');
  return store.loadState().chats[0].title === 'new' && msg(() => store.renameChat(99, 'x')) === null;
});
check('a title must be text', () => { const { store } = fresh(); return msg(() => store.createChat(5)) !== null && msg(() => store.renameChat(1, null)) !== null; });
check('deleteChat returns true and removes the chat with its messages; an unknown id returns false', () => {
  const { store } = fresh(); const a = store.createChat('a'); store.addMessage(a, user('x'));
  return store.deleteChat(a) === true && same(store.loadState().chats, []) && store.deleteChat(a) === false && store.deleteChat(42) === false;
});

// ---------- tabs ----------
check('setTabs is remembered: open list and active chat', () => {
  const { store } = fresh(); const a = store.createChat('a'), b = store.createChat('b');
  store.setTabs([a, b], b);
  const s = store.loadState(); return same(s.open, [a, b]) && s.active === b;
});
check('setTabs accepts no active chat (null) and refuses ids that are not whole numbers', () => {
  const { store } = fresh();
  store.setTabs([1], null);
  return store.loadState().active === null && msg(() => store.setTabs(['1'], null)) !== null && msg(() => store.setTabs([1.5], null)) !== null && msg(() => store.setTabs('x', null)) !== null && msg(() => store.setTabs([1], 'a')) !== null;
});
check('deleting a chat removes it from the open tabs and clears active when it was the active one', () => {
  const { store } = fresh(); const a = store.createChat('a'), b = store.createChat('b');
  store.setTabs([a, b], b); store.deleteChat(b);
  const s = store.loadState(); return same(s.open, [a]) && s.active === null;
});
check('deleting a chat that is not active keeps the active chat', () => {
  const { store } = fresh(); const a = store.createChat('a'), b = store.createChat('b');
  store.setTabs([a, b], a); store.deleteChat(b);
  const s = store.loadState(); return same(s.open, [a]) && s.active === a;
});
check('deleting a chat before any tabs were saved leaves tabs empty and does not invent any', () => {
  const { store } = fresh(); const a = store.createChat('a'); store.deleteChat(a);
  return same(store.loadState(), { chats: [], open: [], active: null });
});

// ---------- settings ----------
check('"master" is off until it is switched on (as in the desktop app), and the choice is kept either way', () => {
  const { store } = fresh();
  const first = store.getCallMaster(); store.setCallMaster(true); const on = store.getCallMaster(); store.setCallMaster(false);
  return first === false && on === true && store.getCallMaster() === false;
});
check('setCallMaster takes a boolean only', () => msg(() => fresh().store.setCallMaster('yes')) !== null);
check('the provider is Gemini until another is chosen; the choice is kept', () => {
  const { store } = fresh(); const first = store.selectedProviderId(); store.setProvider('claude');
  return first === 'gemini' && store.selectedProviderId() === 'claude';
});
check('an unknown provider is refused and the old choice stays; a stale saved choice (openai) falls back to Gemini', () => {
  const { store, storage } = fresh(); store.setProvider('claude');
  const m = msg(() => store.setProvider('openai'));
  const data = JSON.parse(storage.m.get(DATA_KEY)); data.meta.provider = 'openai'; storage.m.set(DATA_KEY, JSON.stringify(data));
  return m === 'unknown provider: openai' && store.selectedProviderId() === 'gemini';
});
check('the workspace ID is kept for Claude only and cleaned like the desktop app; blank clears it', () => {
  const { store } = fresh();
  const none = store.getWorkspace();
  store.setProvider('claude'); store.setWorkspaceId('  wrk_1 ');
  const on = store.getWorkspace(); const bad = msg(() => store.setWorkspaceId('a b'));
  store.setWorkspaceId('   ');
  const cleared = store.getWorkspace();
  store.setProvider('gemini'); store.setWorkspaceId('wrk_2');
  return same(none, { offered: false, value: '' }) && same(on, { offered: true, value: 'wrk_1' }) && bad !== null && same(cleared, { offered: true, value: '' }) && same(store.getWorkspace(), { offered: false, value: '' });
});
check('workspaceIdFor gives the saved ID only for Claude and null otherwise', () => {
  const { store } = fresh(); store.setWorkspaceId('wrk_9');
  return store.workspaceIdFor('claude') === 'wrk_9' && store.workspaceIdFor('gemini') === null;
});

// ---------- keys ----------
check('a key is saved per provider, trimmed, and reported as saved; the other provider has none', () => {
  const { store } = fresh();
  const before = store.keySaved('gemini'); store.saveKey('gemini', '  AIzaTestKey123\n');
  return before === false && store.keySaved('gemini') === true && store.keySaved('claude') === false && store.loadKey('gemini') === 'AIzaTestKey123';
});
check('listProviders reports key_saved for each provider and marks the selected one', () => {
  const { store } = fresh(); store.saveKey('claude', 'sk-ant-test'); store.setProvider('claude');
  const v = store.listProviders();
  return v.length === 2 && v[0].id === 'gemini' && v[0].key_saved === false && v[0].selected === false && v[1].id === 'claude' && v[1].key_saved === true && v[1].selected === true;
});
check('keyStatus, saveSelectedKey and removeSelectedKey work on the chosen provider', () => {
  const { store } = fresh(); store.setProvider('claude');
  const a = store.keyStatus(); store.saveSelectedKey('sk-ant-x'); const b = store.keyStatus(); const gemini = store.keySaved('gemini');
  store.removeSelectedKey();
  return a === false && b === true && gemini === false && store.keyStatus() === false;
});
check('a refused key saves nothing and the message never repeats it', () => {
  const { store, storage } = fresh();
  const m = msg(() => store.saveKey('gemini', 'LEAK ME PLEASE'));
  return m !== null && !m.includes('LEAK') && store.keySaved('gemini') === false && storage.m.size === 0;
});
check('saveKey for an unknown provider is refused', () => msg(() => fresh().store.saveKey('openai', 'abc')) === 'unknown provider: openai');
check('removing a key that is not there is not an error, and removing clears it', () => {
  const { store } = fresh();
  const ok1 = msg(() => store.removeKey('gemini')) === null; store.saveKey('gemini', 'abc'); store.removeKey('gemini');
  return ok1 && store.keySaved('gemini') === false;
});
check('loadKey without a saved key says which provider needs one and where to add it', () => {
  const m = msg(() => fresh().store.loadKey('claude'));
  return m !== null && m.includes('No Anthropic Claude API key is available.') && m.includes('Settings') && !m.includes('Gemini');
});
check('keys live under their own storage entries and never inside the chat data', () => {
  const { store, storage } = fresh(); const id = store.createChat('c'); store.addMessage(id, user('hello'));
  store.saveKey('gemini', 'AIzaSECRETVALUE'); store.saveKey('claude', 'sk-ant-SECRETVALUE');
  return !storage.m.get(DATA_KEY).includes('SECRETVALUE') && storage.m.get(keyStorageKey('gemini')) === 'AIzaSECRETVALUE' && storage.m.get(keyStorageKey('claude')) === 'sk-ant-SECRETVALUE' && keyStorageKey('gemini') !== keyStorageKey('claude');
});
check('the key is never part of loadState, listProviders or the workspace answer', () => {
  const { store } = fresh(); store.saveKey('gemini', 'AIzaSECRETVALUE'); store.createChat('c');
  return !JSON.stringify([store.loadState(), store.listProviders(), store.getWorkspace(), store.keyStatus()]).includes('SECRETVALUE');
});

// ---------- the desktop-only lists ----------
check('there are no saved analyses and no activity log in the browser: both lists are empty', () => { const { store } = fresh(); return same(store.listAnalyses(), []) && same(store.listActions(), []); });

// ---------- the browser store itself ----------
check('a second store over the same storage sees the same data (two tabs share it, nothing is cached)', () => {
  const storage = makeStorage(); const one = createWebStore({ storage }), two = createWebStore({ storage });
  const id = one.createChat('from one'); two.addMessage(id, user('from two')); const id2 = two.createChat('two again');
  return id === 1 && id2 === 2 && one.loadState().chats.length === 2 && one.loadState().chats.find((c) => c.id === 1).msgs.length === 1;
});
check('a write the browser refuses (storage full) throws a readable message and changes nothing', () => {
  const { store, storage } = fresh(); store.createChat('kept'); const before = storage.m.get(DATA_KEY);
  const e = new Error('The quota has been exceeded.'); e.name = 'QuotaExceededError'; storage.failSet = e;
  const m = msg(() => store.createChat('lost'));
  storage.failSet = null;
  return m !== null && /could not save/i.test(m) && m.includes('quota') && storage.m.get(DATA_KEY) === before && same(store.loadState().chats.map((c) => c.title), ['kept']);
});
check('a refused write of a key throws and the key is not reported as saved', () => {
  const { store, storage } = fresh(); storage.failSet = new Error('blocked');
  const m = msg(() => store.saveKey('gemini', 'abc')); storage.failSet = null;
  return m !== null && /could not save/i.test(m) && store.keySaved('gemini') === false;
});
check('storage that throws when read is reported, not hidden', () => {
  const storage = { getItem() { throw new Error('denied'); }, setItem() {}, removeItem() {} };
  const m = msg(() => createWebStore({ storage }).loadState());
  return m !== null && m.includes('denied');
});
check('damaged saved data is refused with a readable message and is NOT overwritten', () => {
  const storage = makeStorage({ [DATA_KEY]: '{"version":1,"chats":[' });
  const store = createWebStore({ storage });
  const read = msg(() => store.loadState()); const write = msg(() => store.createChat('x'));
  return read !== null && /could not be read/i.test(read) && write !== null && storage.m.get(DATA_KEY) === '{"version":1,"chats":[';
});
check('data of the wrong shape is refused the same way (not an object, chats not a list)', () => {
  return ['[]', '5', 'null', '{"version":1,"chats":{}}', '{"version":1,"chats":[],"nextId":"x"}'].every((raw) => {
    const storage = makeStorage({ [DATA_KEY]: raw }); const m = msg(() => createWebStore({ storage }).loadState());
    return m !== null && /could not be read/i.test(m) && storage.m.get(DATA_KEY) === raw;
  });
});
check('data written by a newer version is refused (and kept) with the same sentence the desktop app uses', () => {
  const raw = JSON.stringify({ version: 2, nextId: 1, chats: [], meta: {} }); const storage = makeStorage({ [DATA_KEY]: raw });
  const m = msg(() => createWebStore({ storage }).loadState());
  return m !== null && m.includes('newer version of Escanor') && m.includes('update') && storage.m.get(DATA_KEY) === raw;
});
check('the first write stamps the data with version 1', () => { const { store, storage } = fresh(); store.createChat('a'); return JSON.parse(storage.m.get(DATA_KEY)).version === 1; });
check('reading never writes: loading an empty or a filled store leaves the storage as it was', () => {
  const { store, storage } = fresh(); store.loadState(); store.getCallMaster(); store.selectedProviderId(); store.listProviders(); store.keyStatus();
  const empty = storage.writes === 0; store.createChat('a'); const w = storage.writes; store.loadState(); store.listProviders();
  return empty && storage.writes === w;
});
check('createWebStore needs a storage with getItem, setItem and removeItem', () => msg(() => createWebStore({})) !== null && msg(() => createWebStore()) !== null && msg(() => createWebStore({ storage: { getItem() {} } })) !== null);

// ---------- hardening found by the mutation run (added with the green commit) ----------
const rawBlob = (o) => JSON.stringify(Object.assign({ version: 1, nextId: 3, chats: [], meta: {} }, o));
const refusedAndKept = (raw) => { const storage = makeStorage({ [DATA_KEY]: raw }); const m = msg(() => createWebStore({ storage }).loadState()); return m !== null && /could not be read/i.test(m) && storage.m.get(DATA_KEY) === raw; };
check('data with a missing, zero or text version is refused and kept', () => [{ version: undefined }, { version: 0 }, { version: '1' }, { version: 1.5 }].every((o) => refusedAndKept(rawBlob(o))));
check('data with chats missing or a bad settings entry is refused and kept', () => refusedAndKept(JSON.stringify({ version: 1, nextId: 1, meta: {} })) && refusedAndKept(rawBlob({ meta: 5 })) && refusedAndKept(rawBlob({ meta: [] })) && refusedAndKept(rawBlob({ nextId: 0 })));
check('a damaged chat is refused and kept, whichever field is wrong (id, title, msgs, or the chat itself)', () =>
  [[5], [{ id: '1', title: 't', msgs: [] }], [{ id: 1, title: 5, msgs: [] }], [{ id: 1, title: 't', msgs: {} }], [{ id: 1.5, title: 't', msgs: [] }], [{ title: 't', msgs: [] }]].every((chats) => refusedAndKept(rawBlob({ chats }))));
check('a damaged message is refused and kept, whichever field is wrong (r, t, steps, a step, or the message itself)', () => {
  const chat = (m) => ({ id: 1, title: 't', msgs: [m] });
  return [5, { r: 1, t: 'x', steps: [] }, { r: 'u', t: 1, steps: [] }, { r: 'u', t: 'x', steps: 'no' }, { r: 'u', t: 'x', steps: ['ok', 2] }, { r: 'u', steps: [] }].every((m) => refusedAndKept(rawBlob({ chats: [chat(m)] })));
});
check('a newer-version refusal names both versions', () => {
  const storage = makeStorage({ [DATA_KEY]: JSON.stringify({ version: 2, nextId: 1, chats: [], meta: {} }) });
  const m = msg(() => createWebStore({ storage }).loadState()); return m !== null && m.includes('data version 2') && m.includes('knows 1');
});
check('createWebStore refuses a storage that lacks any one of the three methods', () => {
  const full = { getItem() { return null; }, setItem() {}, removeItem() {} };
  return ['getItem', 'setItem', 'removeItem'].every((k) => { const s = { ...full, [k]: 5 }; return msg(() => createWebStore({ storage: s })) !== null; });
});
check('a browser error that is not an Error (a plain string) or has no message still shows up in the sentence', () => {
  const { store, storage } = fresh(); storage.failSet = 'boom-string'; const a = msg(() => store.createChat('x'));
  storage.failSet = new Error(''); const b = msg(() => store.createChat('x')); storage.failSet = null;
  return a !== null && a.includes('boom-string') && b !== null && /could not save/i.test(b);
});
check('a browser that refuses to remove a key says so and the key stays reported as saved', () => {
  const { store, storage } = fresh(); store.saveKey('gemini', 'abc'); storage.removeItem = () => { throw new Error('no-remove'); };
  const m = msg(() => store.removeKey('gemini')); return m !== null && m.includes('no-remove') && store.keySaved('gemini') === true;
});
check('a message for a missing chat repeats at most 40 characters of a strange id', () => {
  const { store } = fresh(); const m = msg(() => store.addMessage('y'.repeat(100), user('x'))); return m !== null && m.includes('y'.repeat(40)) && !m.includes('y'.repeat(41));
});
check('a saved workspace ID that is not valid any more is not sent: workspaceIdFor gives exactly null', () => {
  const { store, storage } = fresh(); store.setWorkspaceId('wrk_ok');
  const data = JSON.parse(storage.m.get(DATA_KEY)); data.meta.workspace_id = 'bad id!'; storage.m.set(DATA_KEY, JSON.stringify(data));
  return store.workspaceIdFor('claude') === null;
});
check('a blank saved workspace ID gives exactly null for Claude', () => { const { store } = fresh(); store.setWorkspaceId('x'); store.setWorkspaceId(''); return store.workspaceIdFor('claude') === null; });

// ---------- two tabs of the page (p149c) ----------
// Each tab has its own shim over the one storage, and keeps its own picture of the chats from when it loaded.
const { createShim } = await import('../web/shim.js');
async function checkTabs(name, fn) {
  let ok = false;
  try {
    const storage = makeStorage(), store = createWebStore({ storage });
    const tab = () => { const s = createShim({ store: createWebStore({ storage }) }); return (command, args) => s.core.invoke(command, args); };
    ok = (await fn({ store, tab })) === true;
  } catch (e) { console.log('     threw: ' + (e && e.stack || e)); }
  checks.push([name, ok]);
}
// what the window code does on Send: name a chat that has the default name, then save the message
const send = async (tab, id, text, first) => { if (first) await tab('rename_chat', { id, title: text }); await tab('add_message', { chatId: id, msg: user(text) }); };
const reply = (tab, id, text) => tab('add_message', { chatId: id, msg: bot(text) });
const saved = (store) => store.loadState().chats.map((c) => c.title + ': ' + c.msgs.map((m) => m.t).join(' / ')).sort();
// two tabs opened before anything was typed: both start in the same empty chat
async function sameEmptyChat({ store, tab }) {
  const id = store.createChat('New chat');
  const a = tab(), b = tab();
  await a('load_state'); await b('load_state');
  return { id, a, b };
}

await checkTabs('two tabs that started in the same empty chat keep two conversations, each with its own title', async (t) => {
  const { id, a, b } = await sameEmptyChat(t);
  await send(a, id, 'from A', true); await reply(a, id, 'answer A');
  await send(b, id, 'from B', true); await reply(b, id, 'answer B');
  await send(a, id, 'more A'); await send(b, id, 'more B');
  return same(saved(t.store), ['from A: from A / answer A / more A', 'from B: from B / answer B / more B']);
});
// P233: a name the person typed is for the chat they see; only a name the page made itself is kept to the tab's own copy
await checkTabs('P233: a name typed in a tab that is behind renames the chat where it is: no second chat', async (t) => {
  const id = t.store.createChat('Notes'); t.store.addMessage(id, user('one'));
  const a = t.tab(), b = t.tab(); await a('load_state'); await b('load_state');
  await send(a, id, 'two A');
  await b('rename_chat', { id, title: 'Mine', byHand: true });
  return same(saved(t.store), ['Mine: one / two A']);
});
await checkTabs('P233: after such a rename the tab that is behind still writes its own messages to a copy, under the new name', async (t) => {
  const id = t.store.createChat('Notes'); t.store.addMessage(id, user('one'));
  const a = t.tab(), b = t.tab(); await a('load_state'); await b('load_state');
  await send(a, id, 'two A');
  await b('rename_chat', { id, title: 'Mine', byHand: true });
  await send(b, id, 'two B'); await send(a, id, 'three A');
  return same(saved(t.store), ['Mine: one / two A / three A', 'Mine: one / two B']);
});
await checkTabs('a chat with messages opened in two tabs: the second to write gets its own copy of what it had seen', async (t) => {
  const id = t.store.createChat('Notes'); t.store.addMessage(id, user('one'));
  const a = t.tab(), b = t.tab(); await a('load_state'); await b('load_state');
  await send(a, id, 'two A'); await send(b, id, 'two B');
  return same(saved(t.store), ['Notes: one / two A', 'Notes: one / two B']);
});
await checkTabs('while a reply is being made in one tab, a message from another tab does not end up inside it', async (t) => {
  const { id, a, b } = await sameEmptyChat(t);
  await send(a, id, 'question A', true); await send(b, id, 'question B', true); await reply(a, id, 'answer A'); await reply(b, id, 'answer B');
  return same(saved(t.store), ['question A: question A / answer A', 'question B: question B / answer B']);
});
await checkTabs('a tab that was given its own chat keeps its tabs and its delete on that chat, not on the other one', async (t) => {
  const { id, a, b } = await sameEmptyChat(t);
  await send(a, id, 'from A', true); await send(b, id, 'from B', true);
  await b('set_tabs', { open: [id], active: id });
  const own = t.store.loadState().chats.find((c) => c.title === 'from B');
  if (!own || own.id === id || !same(t.store.loadState().open, [own.id]) || t.store.loadState().active !== own.id) return false;
  const found = await b('delete_chat', { id });
  return found === true && same(saved(t.store), ['from A: from A']);
});
await checkTabs('deleting a chat that looks empty in this tab does not delete what another tab wrote in it', async (t) => {
  const { id, a, b } = await sameEmptyChat(t);
  await send(a, id, 'keep me', true);
  const found = await b('delete_chat', { id });
  return found === false && same(saved(t.store), ['keep me: keep me']);
});
await checkTabs('a chat this tab has seen messages in is deleted when asked', async (t) => {
  const id = t.store.createChat('Old'); t.store.addMessage(id, user('x'));
  const a = t.tab(), b = t.tab(); await a('load_state'); await b('load_state');
  await send(a, id, 'y');
  return (await b('delete_chat', { id })) === true && same(saved(t.store), []);
});
await checkTabs('one tab alone never gets a second chat: its own messages are counted', async (t) => {
  const a = t.tab(); await a('load_state'); const id = await a('create_chat', { title: 'New chat' });
  await send(a, id, 'first', true); await reply(a, id, 'answer'); await send(a, id, 'second'); await reply(a, id, 'answer 2');
  await a('load_state'); await send(a, id, 'third');
  return same(saved(t.store), ['first: first / answer / second / answer 2 / third']);
});

// ---- P191: Retry and Edit change a chat without changing how many messages it has, so a count does not show that another tab changed it
async function bothOpen({ store, tab }) {
  const id = store.createChat('Notes'); store.addMessage(id, user('q')); store.addMessage(id, bot('a'));
  const a = tab(), b = tab(); await a('load_state'); await b('load_state');
  return { id, a, b };
}
await checkTabs('after one tab edits the question, the other tab\'s next message does not join that conversation', async (t) => {
  const { id, a, b } = await bothOpen(t);
  await b('replace_last', { chatId: id, question: 'q', msg: user('q edited') }); await reply(b, id, 'new a');
  await send(a, id, 'more A'); await reply(a, id, 'answer A');
  return same(saved(t.store), ['Notes: q / a / more A / answer A', 'Notes: q edited / new a']);
});
await checkTabs('a Retry in one tab does not overwrite the answer another tab got by its own Retry', async (t) => {
  const { id, a, b } = await bothOpen(t);
  await b('replace_last', { chatId: id, question: 'q', msg: bot('answer B') });
  await a('replace_last', { chatId: id, question: 'q', msg: bot('answer A') });
  return same(saved(t.store), ['Notes: q / answer A', 'Notes: q / answer B']);
});
await checkTabs('the copy a tab gets keeps the steps and the evidence of its messages', async (t) => {
  const { id, a, b } = await bothOpen(t);
  await b('replace_last', { chatId: id, question: 'q', msg: bot('answer B') });
  await send(a, id, 'more A');
  const copy = t.store.loadState().chats.find((c) => c.msgs.length === 3);
  return !!copy && same(copy.msgs[1], bot('a'));
});
await checkTabs('one tab that retries and edits never gets a second chat', async (t) => {
  const { id, a } = await bothOpen(t);
  await a('replace_last', { chatId: id, question: 'q', msg: bot('again') });
  await a('replace_last', { chatId: id, question: 'q', msg: user('q2') }); await reply(a, id, 'a2');
  await a('replace_last', { chatId: id, question: 'q2', msg: bot('a3') }); await send(a, id, 'next');
  return same(saved(t.store), ['Notes: q2 / a3 / next']);
});

// ---- P181: Retry and Edit
check('replaceLast puts a new answer, or a new question, in the place of the end of a chat and nothing else', () => {
  const { store } = fresh(); const id = store.createChat('c');
  store.addMessage(id, user('q1')); store.addMessage(id, bot('a1')); store.addMessage(id, user('q2')); store.addMessage(id, bot('a2'));
  const texts = () => store.loadState().chats[0].msgs.map((x) => x.t).join('|');
  const one = store.replaceLast(id, 'q2', bot('again'));
  const afterRetry = texts();
  store.replaceLast(id, 'q2', user('q2 better'));
  return one.id === id && one.count === 4 && afterRetry === 'q1|a1|q2|again' && texts() === 'q1|a1|q2 better';
});
check('P195: a Retry is refused when more than one reply follows the question; an Edit is not', () => {
  const { store } = fresh(); const id = store.createChat('c');
  store.addMessage(id, user('q')); store.addMessage(id, bot('a')); store.addMessage(id, bot('said in Live'));
  const texts = () => store.loadState().chats[0].msgs.map((x) => x.t).join('|');
  const why = msg(() => store.replaceLast(id, 'q', bot('new'), 3, 3)), after = texts();
  store.replaceLast(id, 'q', user('q better'), 3, 3);
  return /more than one reply/.test(why) && after === 'q|a|said in Live' && texts() === 'q better';
});
check('P195: replaceLast changes nothing when the caller knows another number of messages', () => {
  const { store } = fresh(); const id = store.createChat('c');
  store.addMessage(id, user('continue')); store.addMessage(id, bot('a1'));
  /* the caller's second "continue" was not saved: it knows of 4 messages, the chat holds 2 */
  const why = [bot('a3'), user('continue!')].map((m) => msg(() => store.replaceLast(id, 'continue', m, 2, 4)));
  return why.every((w) => /does not match/.test(w)) && store.loadState().chats[0].msgs.map((x) => x.t).join('|') === 'continue|a1';
});
check('replaceLast changes nothing when the chat ends with another question', () => {
  const { store } = fresh(); const id = store.createChat('c'); store.addMessage(id, user('q'));
  return msg(() => store.replaceLast(id, 'other', bot('x'))) !== null && store.loadState().chats[0].msgs.length === 1;
});

// ---------- P208: pictures are kept in the browser too, and never at the cost of a chat ----------
const shot = (name, chars, mark) => ({ name, dataUrl: 'data:image/jpeg;base64,' + (mark || '') + 'A'.repeat(chars || 4) });
const withShots = (t, ...imgs) => ({ r: 'u', t, steps: [], ev: null, imgs });
const kept = (store) => store.loadState().chats.flatMap((c) => c.msgs).flatMap((m) => (m.imgs || []).map((p) => p.name)).sort().join();
const texts = (store) => store.loadState().chats.flatMap((c) => c.msgs.map((m) => m.t)).sort().join();
// a browser with room for `limit` characters over all entries together
function smallStorage(limit) {
  const s = makeStorage();
  s.setItem = (k, v) => {
    let size = String(v).length;
    for (const [key, value] of s.m) if (key !== k) size += value.length;
    if (size > limit) throw new Error('QuotaExceededError');
    s.writes++; s.m.set(k, String(v));
  };
  return s;
}
const small = (limit) => { const storage = smallStorage(limit); return { storage, store: createWebStore({ storage }) }; };

check('P208: a picture on your message is kept and is there after a reload', () => {
  const { store, storage } = fresh(); const id = store.createChat('c');
  store.addMessage(id, withShots('look', shot('a.jpg')));
  return same(createWebStore({ storage }).loadState().chats[0].msgs, [withShots('look', shot('a.jpg'))]);
});
check('P208: a message without pictures looks as it did before', () => {
  const { store } = fresh(); const id = store.createChat('c');
  store.addMessage(id, withShots('one', shot('a.jpg'))); store.addMessage(id, { ...user('two'), imgs: [] });
  const msgs = store.loadState().chats[0].msgs;
  return msgs[0].imgs.length === 1 && same(msgs[1], user('two'));
});
check('P208: only real pictures of your own messages are kept, two at most', () => {
  const { store } = fresh(); const id = store.createChat('c');
  const url = (u) => ({ name: 'x', dataUrl: u });
  store.addMessage(id, withShots('q', url('https://example.com/a.png'), url('data:text/html;base64,AAAA'), url('data:image/svg+xml;base64,AAAA'), url('data:image/png;base64,AA"onerror=1'),
    shot('huge.jpg', 700000), { name: 7, dataUrl: shot('n').dataUrl }, shot('one.jpg'), shot('two.jpg'), shot('three.jpg')));
  store.addMessage(id, { ...bot('a'), imgs: [shot('reply.jpg')] });
  return kept(store) === 'one.jpg,two.jpg';
});
check('P208: over the limit of 2,000,000 characters the pictures saved longest ago go first, whatever chat they are in; every message stays', () => {
  const { store } = fresh(); const older = store.createChat('older'), newer = store.createChat('newer');
  store.addMessage(newer, withShots('first', shot('first.jpg', 600000)));
  store.addMessage(newer, withShots('second', shot('second.jpg', 600000)));
  store.addMessage(newer, withShots('third', shot('third.jpg', 600000)));
  store.addMessage(older, withShots('fourth', shot('fourth.jpg', 600000)));
  return kept(store) === 'fourth.jpg,second.jpg,third.jpg' && texts(store) === 'first,fourth,second,third';
});
check('P208: when the browser is full, the message is still saved and old pictures make the room', () => {
  const { store } = small(5000); const id = store.createChat('c');
  store.addMessage(id, withShots('p1', shot('one.jpg', 2000))); store.addMessage(id, withShots('p2', shot('two.jpg', 2000)));
  store.addMessage(id, user('t'.repeat(1500)));
  return store.loadState().chats[0].msgs.length === 3 && kept(store) === 'two.jpg';
});
check('P208: a picture that does not fit at all is left out, and its message is saved', () => {
  const { store } = small(3000); const id = store.createChat('c');
  store.addMessage(id, withShots('look', shot('big.jpg', 9000)));
  return texts(store) === 'look' && kept(store) === '';
});
check('P208: a new picture that can never fit does not cost the older ones', () => {
  const { store } = small(3000); const id = store.createChat('c');
  store.addMessage(id, withShots('p1', shot('one.jpg', 1000))); store.addMessage(id, withShots('p2', shot('big.jpg', 9000)));
  return texts(store) === 'p1,p2' && kept(store) === 'one.jpg';
});
check('P208: pictures never stop an API key from being saved', () => {
  const { store } = small(2800); const id = store.createChat('c');
  store.addMessage(id, withShots('look', shot('a.jpg', 2500)));
  store.saveKey('gemini', 'AIzaSy' + 'k'.repeat(250));
  return store.keySaved('gemini') && texts(store) === 'look' && kept(store) === '';
});
check('P208: when the text alone does not fit, the call throws and nothing has changed, pictures included', () => {
  const { store, storage } = small(3000); const id = store.createChat('c');
  store.addMessage(id, withShots('look', shot('a.jpg', 1000)));
  const before = storage.m.get(DATA_KEY), m = msg(() => store.addMessage(id, user('t'.repeat(5000))));
  return /could not save/.test(m || '') && storage.m.get(DATA_KEY) === before;
});
check('P208: a browser that refuses every write keeps what it had', () => {
  const { store, storage } = fresh(); const id = store.createChat('c');
  store.addMessage(id, withShots('look', shot('a.jpg')));
  const before = storage.m.get(DATA_KEY); storage.failSet = 'blocked';
  const m = msg(() => store.addMessage(id, user('more')));
  return /could not save/.test(m || '') && storage.m.get(DATA_KEY) === before;
});
check('P208: deleting a chat removes its pictures from storage', () => {
  const { store, storage } = fresh(); const id = store.createChat('c');
  store.addMessage(id, withShots('look', shot('a.jpg', 100, 'GONEPICTURE'))); store.deleteChat(id);
  return !storage.m.get(DATA_KEY).includes('GONEPICTURE');
});
check('P208: a Retry keeps the question\'s picture and an Edit that passes it on keeps it', () => {
  const { store } = fresh(); const id = store.createChat('c');
  store.addMessage(id, withShots('q', shot('a.jpg'))); store.addMessage(id, bot('a1'));
  store.replaceLast(id, 'q', bot('a2'));
  const afterRetry = kept(store);
  store.replaceLast(id, 'q', withShots('q better', shot('a.jpg')));
  return afterRetry === 'a.jpg' && same(store.loadState().chats[0].msgs, [withShots('q better', shot('a.jpg'))]);
});
check('P208: a damaged picture in storage is left out and the chats still load', () => {
  const { store, storage } = fresh(); const id = store.createChat('c');
  store.addMessage(id, withShots('look', shot('a.jpg')));
  const data = JSON.parse(storage.m.get(DATA_KEY)); data.chats[0].msgs[0].imgs = 'broken'; storage.m.set(DATA_KEY, JSON.stringify(data));
  return same(store.loadState().chats[0].msgs, [user('look')]);
});
await checkTabs('P208: a chat kept apart for a second tab keeps its picture, and the page gets it back', async ({ store, tab }) => {
  const a = tab(), b = tab(); await a('load_state'); await b('load_state');
  const id = await a('create_chat', { title: 'New chat' });
  await a('add_message', { chatId: id, msg: withShots('from a', shot('a.jpg')) });
  await b('load_state');
  await b('add_message', { chatId: id, msg: bot('from b') });
  await a('add_message', { chatId: id, msg: bot('a answers') });
  const pics = store.loadState().chats.map((c) => (c.msgs[0].imgs || []).length);
  const page = (await a('load_state')).chats;
  return same(pics, [1, 1]) && page.every((c) => c.msgs[0].imgs && c.msgs[0].imgs[0].name === 'a.jpg');
});

// ---------- when a chat was last written in (P234) ----------
const clocked = () => { const storage = makeStorage(); let v = 1000; const store = createWebStore({ storage, now: () => v }); return { storage, store, set: (x) => { v = x; } }; };
const times = (store) => store.loadState().chats.map((c) => [c.title, c.at]);
check('p234: a new chat has the time it was made, a message moves it, a new name does not', () => {
  const { store, set } = clocked();
  const a = store.createChat('a'); set(2000); store.createChat('b'); set(3000); store.addMessage(a, user('hi')); set(4000); store.renameChat(a, 'A');
  return same(times(store), [['b', 2000], ['A', 3000]]);
});
check('p234: Retry and Edit move the chat', () => {
  const { store, set } = clocked();
  const a = store.createChat('a'); store.addMessage(a, user('q')); set(5000); store.replaceLast(a, 'q', user('q2'), undefined, 1);
  return same(times(store), [['a', 5000]]);
});
check('p234: the chat kept apart for a second tab has the time of the write, the other keeps its own', () => {
  const { store, set } = clocked();
  const a = store.createChat('a'); store.addMessage(a, user('one')); set(9000); store.addMessage(a, user('two'), 0);
  return same(times(store), [['a', 9000], ['a', 1000]]);
});
check('p234: a chat saved before this has no time, and a damaged one is left out, not refused', () => {
  const storage = makeStorage({ [DATA_KEY]: JSON.stringify({ version: 1, nextId: 4, chats: [{ id: 1, title: 'old', msgs: [] }, { id: 2, title: 'bad', msgs: [], at: 'x' }, { id: 3, title: 'neg', msgs: [], at: -1 }], meta: {} }) });
  return createWebStore({ storage }).loadState().chats.every((c) => !('at' in c));
});
check('p234: without a clock of its own the store uses the real one', () => {
  const before = Date.now(), { store } = fresh(); store.createChat('a');
  const at = store.loadState().chats[0].at;
  return at >= before && at <= Date.now();
});

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
