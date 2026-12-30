// Behaviour tests for the chat backup of the web version (p136). The browser version keeps its chats only in localStorage, so clearing site data or switching
// browser loses them. Settings gets two buttons, added by web/boot.js (not in src/index.html, so the desktop window does not change): Download chats writes one
// JSON file of the chats, Restore chats reads such a file back as NEW chats. The file never holds an API key or any setting; a restore is strict (size limit,
// shape, known fields only), never runs anything from the file, never overwrites a chat, and says in words what it did or why it refused.
// web/backup.js is the pure part (file name, file text, strict reading), web/store.js adds exportChats and addChats, web/boot.js adds the Settings part.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(new URL('..', import.meta.url).pathname);
let backup, storeMod, bootMod;
try {
  backup = await import('../web/backup.js');
  storeMod = await import('../web/store.js');
  bootMod = await import('../web/boot.js');
} catch (e) {
  console.log('FAIL could not load web/backup.js, web/store.js and web/boot.js: ' + e.message);
  process.exit(1);
}
const { BACKUP_APP, BACKUP_VERSION, MAX_BACKUP_BYTES, LIMITS, backupFileName, makeBackup, parseBackup, addedMessage } = backup;
const { createWebStore, DATA_KEY, keyStorageKey } = storeMod;
const { boot, addBackupBox } = bootMod;

const checks = [];
function check(name, fn) {
  let ok = false;
  try { ok = fn() === true; } catch (e) { console.log('     threw: ' + (e && e.message || e)); }
  checks.push([name, ok]);
}
async function checkAsync(name, fn) {
  let ok = false;
  try { ok = (await fn()) === true; } catch (e) { console.log('     threw: ' + (e && e.message || e)); }
  checks.push([name, ok]);
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const message = (fn) => { try { fn(); return null; } catch (e) { return String(e && e.message !== undefined ? e.message : e); } };

const KEY = 'AIzaSyFAKE_backup_test_key_0123456789';
const WORKSPACE = 'wrk_fake_workspace_id_77';

function makeStorage() {
  const m = new Map();
  const s = {
    m, failSet: null, writes: 0,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem(k, v) { if (s.failSet) throw s.failSet; s.writes++; m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); }
  };
  return s;
}
const user = (t) => ({ r: 'u', t, steps: [], ev: null });
const bot = (t, ev) => ({ r: 'b', t, steps: ['Searched'], ev: ev === undefined ? null : ev });
const fresh = () => { const storage = makeStorage(); return { storage, store: createWebStore({ storage }) }; };
/* a store with three chats (the newest has no messages), open tabs, a saved key for each provider and a workspace ID */
function seeded() {
  const { storage, store } = fresh();
  const a = store.createChat('First'); store.addMessage(a, user('hello')); store.addMessage(a, bot('hi there', { cut: 'stopped' }));
  const b = store.createChat('Second'); store.addMessage(b, user('a question'));
  store.createChat('Third');
  store.setTabs([a, b], b);
  store.saveKey('gemini', KEY); store.saveKey('claude', 'sk-ant-FAKE-backup-test-key-0123456789'); store.setProvider('claude'); store.setWorkspaceId(WORKSPACE);
  return { storage, store };
}
const CHATS = [
  { id: 3, title: 'Third', msgs: [] },
  { id: 2, title: 'Second', msgs: [user('a question')] },
  { id: 1, title: 'First', msgs: [user('hello'), bot('hi there', { cut: 'stopped' })] }
];
/* a file written by hand, so the refusal checks do not depend on makeBackup */
const file = (chats, extra) => JSON.stringify({ app: 'escanor-web-chats', version: 1, chats, ...(extra || {}) });
const refusal = (text) => message(() => parseBackup(text));
const oneChat = (c) => file([{ title: 'T', msgs: [], ...c }]);
const oneMsg = (m) => file([{ title: 'T', msgs: [{ r: 'u', t: 'x', steps: [], ev: null, ...m }] }]);

// ---------- the file name and the file text ----------
check('the file is named escanor-web-chats-YYYY-MM-DD.json with the local date, month and day padded', () =>
  backupFileName(new Date(2026, 11, 21, 9, 30)) === 'escanor-web-chats-2026-12-21.json' && backupFileName(new Date(2026, 0, 5, 23, 59)) === 'escanor-web-chats-2026-01-05.json');
check('the file text has exactly app, version and chats at the top, and the chats in the store\'s own shape', () => {
  const o = JSON.parse(makeBackup(CHATS));
  return same(Object.keys(o).sort(), ['app', 'chats', 'version']) && o.app === BACKUP_APP && o.version === BACKUP_VERSION && same(o.chats, CHATS);
});
check('the constants are what the README will say: app escanor-web-chats, version 1, at most 32 MB, 10,000 chats and 20,000 messages in a chat', () => BACKUP_APP === 'escanor-web-chats' && BACKUP_VERSION === 1 && MAX_BACKUP_BYTES === 32 * 1024 * 1024 && LIMITS.chats === 10000 && LIMITS.msgsPerChat === 20000);
check('reading what makeBackup wrote gives the chats back without their numbers, newest first, with ev null and ev cut kept', () => {
  const got = parseBackup(makeBackup(CHATS)).chats;
  return same(got, CHATS.map((c) => ({ title: c.title, msgs: c.msgs })));
});
check('the words for what was added: plural, singular and an empty file', () =>
  addedMessage({ chats: 2, messages: 3 }) === 'Added 2 chats (3 messages). Reload this page to see them.' &&
  addedMessage({ chats: 1, messages: 1 }) === 'Added 1 chat (1 message). Reload this page to see them.' &&
  addedMessage({ chats: 0, messages: 0 }) === 'The file has no chats, so nothing was added.');

// ---------- a strict reading: every refusal says why ----------
check('a file that is not JSON is refused in words', () => /not JSON text/.test(refusal('this is {not json') || ''));
check('JSON that is not an object, or not this app\'s file, is refused as not an Escanor browser backup', () =>
  ['[]', '5', 'null', '"x"', JSON.stringify({ app: 'something-else', version: 1, chats: [] }), JSON.stringify({ version: 1, chats: [] })].every((t) => /not an Escanor browser backup/.test(refusal(t) || '')));
check('a newer backup version is refused as made by a newer version of Escanor, an unknown one as unknown', () =>
  /newer version of Escanor \(backup version 2; this page reads version 1\)/.test(refusal(JSON.stringify({ app: BACKUP_APP, version: 2, chats: [] })) || '') &&
  ['0', '"1"', 'null', '1.5'].every((v) => /unknown version/.test(refusal('{"app":"escanor-web-chats","version":' + v + ',"chats":[]}') || '')));
check('a field this page does not know is refused and named, at the top, in a chat and in a message', () =>
  /does not know: "extra"/.test(refusal(file([], { extra: 1 })) || '') &&
  /does not know: "color" in chat 1/.test(refusal(oneChat({ color: 'red' })) || '') &&
  /does not know: "apiKey" in message 1 of chat 1/.test(refusal(oneMsg({ apiKey: 'x' })) || ''));
check('settings and keys cannot ride along: meta, provider, workspace_id, key and nextId are refused wherever they are put', () =>
  ['meta', 'provider', 'workspace_id', 'key', 'nextId', 'keys'].every((f) => /does not know/.test(refusal(file([], { [f]: 'x' })) || '') && /does not know/.test(refusal(oneChat({ [f]: 'x' })) || '') && /does not know/.test(refusal(oneMsg({ [f]: 'x' })) || '')));
check('a field name in a refusal is cut short and the file\'s text is never repeated', () => {
  const m = refusal(file([], { ['k'.repeat(500)]: 'SECRET-VALUE' })) || '';
  return /does not know/.test(m) && m.length < 300 && !m.includes('SECRET-VALUE');
});
check('a __proto__ field is refused like any unknown field and nothing is polluted', () => {
  const m = refusal('{"app":"escanor-web-chats","version":1,"chats":[],"__proto__":{"polluted":true}}');
  return /does not know: "__proto__"/.test(m || '') && ({}).polluted === undefined;
});
check('the chats must be a list, each chat an object with a text title and a list of messages, and a number (when given) a whole number', () =>
  /no list of chats/.test(refusal(JSON.stringify({ app: BACKUP_APP, version: 1 })) || '') &&
  /no list of chats/.test(refusal(file({})) || '') &&
  /Chat 1 is damaged: it is not an object/.test(refusal(file(['x'])) || '') &&
  /Chat 1 is damaged: it has no title/.test(refusal(file([{ msgs: [] }])) || '') &&
  /Chat 1 is damaged: it has no title/.test(refusal(oneChat({ title: 5 })) || '') &&
  /Chat 1 is damaged: it has no list of messages/.test(refusal(file([{ title: 'T' }])) || '') &&
  /Chat 1 is damaged: its number is not a whole number/.test(refusal(oneChat({ id: '1' })) || '') &&
  parseBackup(oneChat({ id: 7 })).chats.length === 1);
check('a message must be an object with role u or b, text, a list of text steps, and ev that is null or an object', () =>
  /Message 1 of chat 1 is damaged: it is not an object/.test(refusal(file([{ title: 'T', msgs: [5] }])) || '') &&
  /Message 1 of chat 1 is damaged: its role is not u or b/.test(refusal(oneMsg({ r: 'x' })) || '') &&
  /Message 1 of chat 1 is damaged: it has no text/.test(refusal(oneMsg({ t: 5 })) || '') &&
  /Message 1 of chat 1 is damaged: its steps are not a list of text/.test(refusal(oneMsg({ steps: 'x' })) || '') &&
  /Message 1 of chat 1 is damaged: its steps are not a list of text/.test(refusal(oneMsg({ steps: [1] })) || '') &&
  /Message 1 of chat 1 is damaged: its ev field is not one this page saves/.test(refusal(oneMsg({ ev: 'x' })) || '') &&
  /ev field is not one this page saves/.test(refusal(oneMsg({ ev: [] })) || '') &&
  /ev field is not one this page saves/.test(refusal(oneMsg({ ev: 5 })) || ''));
check('p231: the card of a desktop backup (tests, an analysis) is left out and only a cut mark is kept, so nothing else from the file is stored', () => {
  const read = (ev) => parseBackup(oneMsg({ r: 'b', ev })).chats[0].msgs[0].ev;
  return same(read({ cut: 'failed', rows: [1], tests: [{}] }), { cut: 'failed' }) && read({ rows: [1], bundle: { path: '/x' } }) === null && read({ cut: 'weird' }) === null && read({ __proto__x: 1 }) === null;
});
check('a message with ev missing, null, or a cut of failed or stopped is accepted; ev missing reads as null', () => {
  const read = (m) => parseBackup(file([{ title: 'T', msgs: [m] }])).chats[0].msgs[0];
  return same(read({ r: 'u', t: 'a', steps: [] }), { r: 'u', t: 'a', steps: [], ev: null }) && read({ r: 'b', t: 'a', steps: [], ev: { cut: 'failed' } }).ev.cut === 'failed' && read({ r: 'b', t: 'a', steps: [], ev: { cut: 'stopped' } }).ev.cut === 'stopped';
});
check('the limits are refused in words: file size, chats, messages in a chat, a long title, steps and a long step', () =>
  /larger than 32 MB/.test(refusal('x'.repeat(MAX_BACKUP_BYTES + 1)) || '') &&
  /too many chats \(more than 10000\)/.test(refusal(file(Array.from({ length: LIMITS.chats + 1 }, () => ({ title: 'T', msgs: [] })))) || '') &&
  /Chat 1 has too many messages \(more than 20000\)/.test(refusal(file([{ title: 'T', msgs: Array.from({ length: LIMITS.msgsPerChat + 1 }, () => user('x')) }])) || '') &&
  /Chat 1 has a title that is too long \(more than 300 characters\)/.test(refusal(oneChat({ title: 'x'.repeat(LIMITS.titleChars + 1) })) || '') &&
  /Message 1 of chat 1 has too many steps \(more than 100\)/.test(refusal(oneMsg({ steps: Array.from({ length: LIMITS.steps + 1 }, () => 's') })) || '') &&
  /Message 1 of chat 1 has a step that is too long \(more than 1000 characters\)/.test(refusal(oneMsg({ steps: ['s'.repeat(LIMITS.stepChars + 1)] })) || ''));
check('the size limit counts bytes: a text under it in characters but over it in bytes is refused', () =>
  /larger than 32 MB/.test(refusal(file([{ title: 'T', msgs: [user('\u0915'.repeat(Math.ceil(MAX_BACKUP_BYTES / 3) + 1))] }])) || ''));
check('what is read is built fresh from the known fields: nothing from the file\'s own objects is kept', () => {
  const text = file([{ id: 4, title: 'T', msgs: [{ r: 'b', t: 'a', steps: ['s'], ev: { cut: 'failed' } }] }]);
  const a = parseBackup(text), b = parseBackup(text);
  return a.chats[0] !== b.chats[0] && a.chats[0].msgs[0].steps !== b.chats[0].msgs[0].steps && same(Object.keys(a.chats[0]), ['title', 'msgs']) && same(Object.keys(a.chats[0].msgs[0]), ['r', 't', 'steps', 'ev']);
});

// ---------- the store: exportChats and addChats ----------
check('exportChats gives the chats as loadState gives them: newest first, with their numbers and messages', () => {
  const { store } = seeded();
  return same(store.exportChats(), store.loadState().chats) && store.exportChats().map((c) => c.title).join() === 'Third,Second,First';
});
check('what exportChats gives holds no key, no setting and no workspace ID, with keys saved for both providers', () => {
  const { store } = seeded();
  const text = makeBackup(store.exportChats());
  return !text.includes(KEY) && !text.includes('sk-ant-FAKE') && !text.includes(WORKSPACE) && !/meta|provider|workspace|call_master|nextId|"key"/.test(text);
});
check('a chat that contains a saved key is not exported: the answer names the chat, not the key, and writes nothing', () => {
  const { store, storage } = seeded();
  const id = store.loadState().chats[2].id;
  store.addMessage(id, user('my key is ' + KEY));
  const before = storage.writes, m = message(() => store.exportChats());
  return m !== null && /contains the API key/.test(m) && m.includes('"First"') && !m.includes(KEY) && storage.writes === before;
});
check('a chat named after a pasted key is not quoted: no part of the key shows in the refusal', () => {
  const { store } = seeded();
  const id = store.createChat(KEY.slice(0, 30) + '\u2026'); store.addMessage(id, user(KEY));
  const m = message(() => store.exportChats());
  return m !== null && /contains the API key/.test(m) && !m.includes(KEY.slice(0, 8)) && !m.includes(KEY.slice(20, 30));
});
check('a chat named after the other saved key is not quoted either: no part of either key shows in the refusal (p149b)', () => {
  const { store } = seeded();
  const OTHER = 'sk-ant-FAKE_other_provider_key_ABCDEFGHIJ';
  store.saveKey('claude', OTHER);
  const id = store.createChat(OTHER.slice(0, 30) + '\u2026'); store.addMessage(id, user(OTHER + ' and ' + KEY));
  const m = message(() => store.exportChats());
  return m !== null && /contains the API key/.test(m) && !m.includes(OTHER.slice(0, 12)) && !m.includes(KEY.slice(0, 8));
});
check('a saved key in a chat title or a step is found too', () => {
  const t = fresh(); t.store.saveKey('gemini', KEY); t.store.createChat('x ' + KEY);
  const u = fresh(); u.store.saveKey('gemini', KEY); u.store.addMessage(u.store.createChat('S'), { r: 'b', t: 'a', steps: ['read ' + KEY], ev: null });
  return /contains the API key/.test(message(() => t.store.exportChats()) || '') && /contains the API key/.test(message(() => u.store.exportChats()) || '');
});
check('a message that merely looks like a key, with no key saved, is exported', () => {
  const { store } = fresh(); const id = store.createChat('Notes'); store.addMessage(id, user('AIzaSyNOT_A_SAVED_KEY_0123456789'));
  return store.exportChats().length === 1;
});
check('addChats adds the chats as new chats with new numbers, newest first as given, and says how many chats and messages', () => {
  const { store } = fresh();
  const one = store.createChat('Old'); const two = store.createChat('Old two'); store.deleteChat(two);
  const got = store.addChats([{ title: 'B', msgs: [user('b1'), bot('b2')] }, { title: 'A', msgs: [user('a1')] }]);
  const chats = store.loadState().chats;
  return same(got, { chats: 2, messages: 3 }) && chats.map((c) => c.title).join() === 'B,A,Old' && chats.map((c) => c.id).join() === '4,3,' + one && chats[0].msgs.length === 2;
});
check('addChats never overwrites or changes an existing chat, the open tabs, the settings or the keys, and writes once', () => {
  const { store, storage } = seeded();
  const before = store.loadState(), keysBefore = ['gemini', 'claude'].map((p) => storage.m.get(keyStorageKey(p))), writes = storage.writes;
  store.addChats(CHATS.map((c) => ({ title: c.title, msgs: c.msgs })));
  const after = store.loadState();
  return storage.writes === writes + 1 && same(after.chats.slice(3), before.chats) && after.chats.length === 6 && same(after.open, before.open) && after.active === before.active &&
    same(['gemini', 'claude'].map((p) => storage.m.get(keyStorageKey(p))), keysBefore) && store.selectedProviderId() === 'claude' && store.workspaceIdFor('claude') === WORKSPACE;
});
check('adding the same chats twice adds them twice: a restore never decides two chats are the same', () => {
  const { store } = fresh(); const chats = [{ title: 'Same', msgs: [user('x')] }];
  store.addChats(chats); store.addChats(chats);
  return store.loadState().chats.length === 2;
});
check('a failed write changes nothing and says the browser could not save; an empty list writes nothing', () => {
  const { store, storage } = seeded();
  const raw = storage.m.get(DATA_KEY); storage.failSet = new Error('quota full');
  const m = message(() => store.addChats([{ title: 'X', msgs: [] }]));
  storage.failSet = null; const writes = storage.writes;
  return /could not save/.test(m || '') && storage.m.get(DATA_KEY) === raw && same(store.addChats([]), { chats: 0, messages: 0 }) && storage.writes === writes;
});
check('damaged saved data is refused and left exactly as it is', () => {
  const { store, storage } = fresh(); storage.m.set(DATA_KEY, 'not json at all');
  const m = message(() => store.addChats([{ title: 'X', msgs: [] }]));
  return /could not be read/.test(m || '') && storage.m.get(DATA_KEY) === 'not json at all' && storage.writes === 0;
});
check('addChats refuses input that is not a list of chats with a title and messages, and writes nothing', () => {
  const { store, storage } = fresh();
  const bad = ['x', null, [{ msgs: [] }], [{ title: 5, msgs: [] }], [{ title: 'T' }], [{ title: 'T', msgs: [{ r: 'u' }] }], [{ title: 'T', msgs: [{ r: 'u', t: 'x', steps: [1] }] }]];
  return bad.every((b) => message(() => store.addChats(b)) !== null && !/not built yet/.test(message(() => store.addChats(b)))) && storage.writes === 0 && store.loadState().chats.length === 0;
});

// ---------- Settings: the two buttons ----------
/* A pretend page: just enough elements for the box. Handlers may return promises; fire() waits for them. */
class El {
  constructor(tag) { this.tagName = tag.toUpperCase(); this.children = []; this.attrs = {}; this.listeners = {}; this.style = {}; this.className = ''; this._text = ''; this.parent = null; this.value = ''; this.files = []; this.clicks = 0; this.disabled = false; this.hidden = false; }
  set textContent(v) { this._text = String(v); this.children = []; }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }
  set innerHTML(v) { throw new Error('innerHTML was used'); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  appendChild(c) { c.parent = this; this.children.push(c); return c; }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter((x) => x !== this); this.parent = null; }
  addEventListener(t, fn) { (this.listeners[t] = this.listeners[t] || []).push(fn); }
  async fire(t) { for (const fn of this.listeners[t] || []) await fn({ target: this, preventDefault() {} }); }
  click() { this.clicks++; return this.fire('click'); }
  find(pred) { for (const c of this.children) { if (pred(c)) return c; const r = c.find(pred); if (r) return r; } return null; }
  all(pred) { return this.children.flatMap((c) => [...(pred(c) ? [c] : []), ...c.all(pred)]); }
}
function page(opts) {
  const o = opts || {}, card = new El('div'), made = [], listeners = [];
  const doc = { readyState: o.readyState || 'complete', body: new El('body'), getElementById: (id) => card.find((e) => e.getAttribute('id') === id), querySelectorAll: () => [], querySelector: (sel) => (sel === '.settings-card' && !o.noCard ? card : null),
    createElement: (t) => { const e = new El(t); made.push(e); return e; }, addEventListener: (type, fn) => listeners.push([type, fn]) };
  return { doc, card, made, listeners };
}
function setup(o) {
  const opts = o || {}, p = page(opts), created = [], revoked = [], timers = [], reloads = [];
  const { storage, store } = opts.empty ? fresh() : seeded();
  const win = { document: p.doc, localStorage: storage, Blob, setTimeout: (fn) => { timers.push(fn); return timers.length; }, location: { reload: () => reloads.push(1) },
    URL: { createObjectURL: (b) => { created.push(b); return 'blob:fake/' + created.length; }, revokeObjectURL: (u) => revoked.push(u) } };
  const box = addBackupBox(p.doc, win, store, { now: () => new Date(2026, 11, 21, 9, 30) });
  const btn = (label) => p.card.find((e) => e.tagName === 'BUTTON' && e.textContent === label);
  const input = p.card.find((e) => e.tagName === 'INPUT' && e.getAttribute('type') === 'file');
  const status = p.card.find((e) => e.getAttribute('role') === 'status');
  return { ...p, win, store, storage, box, created, revoked, timers, reloads, btn, input, status };
}
const fakeFile = (text, size) => { const f = { name: 'chats.json', size: size === undefined ? Buffer.byteLength(text) : size, read: false, text: async () => { f.read = true; return text; } }; return f; };
async function restore(s, text, size) { const f = fakeFile(text, size); s.input.files = [f]; s.input.value = 'C:\\fakepath\\chats.json'; await s.input.fire('change'); return f; }

check('Settings gets a Chat backup heading and box with Download chats, Restore chats, a status line and a file input for JSON, at the end of the settings card', () => {
  const s = setup();
  const heading = s.card.children.find((e) => e.tagName === 'H3');
  return s.box !== null && heading !== undefined && heading.textContent === 'Chat backup' && s.card.children.indexOf(heading) === s.card.children.length - 2 && s.card.children[s.card.children.length - 1] === s.box &&
    s.btn('Download chats') !== null && s.btn('Restore chats') !== null && s.input !== null && /json/i.test(s.input.getAttribute('accept') || '') && s.status !== null && s.status.getAttribute('aria-live') === 'polite' && s.input.style.display === 'none';
});
check('nothing is added to a page that has no settings card, and calling it twice adds the box once', () => {
  const none = page({ noCard: true });
  const s = setup();
  addBackupBox(s.doc, s.win, s.store);
  return addBackupBox(none.doc, {}, fresh().store) === null && s.card.all((e) => e.tagName === 'H3').length === 1;
});
await checkAsync('Download chats starts a download of the chats with the file name of the day, then lets go of the address later', async () => {
  const s = setup();
  await s.btn('Download chats').click();
  const a = s.made.find((e) => e.tagName === 'A'), blob = s.created[0];
  const text = blob ? await blob.text() : '';
  if (s.revoked.length !== 0) return false; /* the browser is still reading the address when click() returns */
  s.timers.forEach((fn) => fn());
  return s.created.length === 1 && a && a.getAttribute('download') === 'escanor-web-chats-2026-12-21.json' && a.getAttribute('href') === 'blob:fake/1' && a.clicks === 1 && /json/.test(blob.type) &&
    same(JSON.parse(text).chats, s.store.exportChats()) && s.revoked.join() === 'blob:fake/1' && /Download started: escanor-web-chats-2026-12-21\.json \(3 chats, 3 messages\)\./.test(s.status.textContent);
});
await checkAsync('the downloaded file holds no key, no setting and no workspace ID', async () => {
  const s = setup();
  await s.btn('Download chats').click();
  const text = s.created[0] ? await s.created[0].text() : 'none';
  return text !== 'none' && !text.includes(KEY) && !text.includes('sk-ant-FAKE') && !text.includes(WORKSPACE) && !/meta|provider|workspace|call_master|nextId/.test(text);
});
await checkAsync('with no chats nothing is downloaded and the status says so', async () => {
  const s = setup({ empty: true });
  await s.btn('Download chats').click();
  return s.created.length === 0 && /no chats to download/i.test(s.status.textContent);
});
await checkAsync('with a saved key inside a chat nothing is downloaded and the status says no backup was made, without the key', async () => {
  const s = setup();
  s.store.addMessage(s.store.loadState().chats[2].id, user('here: ' + KEY));
  await s.btn('Download chats').click();
  return s.created.length === 0 && /^No backup was made: /.test(s.status.textContent) && /contains the API key/.test(s.status.textContent) && !s.status.textContent.includes(KEY);
});
await checkAsync('a large Hindi chat that fits in a browser store downloads and restores', async () => {
  const s = setup({ empty: true });
  const hindi = '\u0915'.repeat(5 * 1024 * 1024);
  s.store.addMessage(s.store.createChat('Hindi'), user(hindi));
  await s.btn('Download chats').click();
  if (s.created.length !== 1) return false;
  const text = await s.created[0].text();
  await restore(s, text);
  return /^Added 1 chat \(1 message\)\./.test(s.status.textContent) && s.store.loadState().chats[0].msgs[0].t === hindi;
});
await checkAsync('nothing is downloaded that Restore would refuse: the status says no backup was made and why', async () => {
  const s = setup({ empty: true });
  s.store.createChat('x'.repeat(LIMITS.titleChars + 1));
  await s.btn('Download chats').click();
  return s.created.length === 0 && /^No backup was made: Restore would refuse this file\. Chat 1 has a title that is too long/.test(s.status.textContent);
});
await checkAsync('Restore chats opens the file picker', async () => {
  const s = setup();
  await s.btn('Restore chats').click();
  return s.input.clicks === 1;
});
await checkAsync('restoring a good file adds its chats as new chats, leaves the old ones alone, says how many and offers to reload', async () => {
  const s = setup();
  const before = s.store.loadState();
  const text = makeBackup(CHATS);
  await restore(s, text);
  const after = s.store.loadState();
  const reload = s.btn('Reload page');
  const shown = reload !== null;
  if (shown) await reload.click();
  return after.chats.length === 6 && same(after.chats.slice(3), before.chats) && same(after.chats.slice(0, 3).map((c) => [c.title, c.msgs]), CHATS.map((c) => [c.title, c.msgs])) && after.chats.slice(0, 3).every((c) => before.chats.every((o) => o.id !== c.id)) &&
    s.status.textContent.startsWith('Added 3 chats (3 messages). Reload this page to see them.') && shown && s.reloads.length === 1 && s.input.value === '';
});
await checkAsync('a file with no chats adds nothing and says so', async () => {
  const s = setup();
  const writes = s.storage.writes;
  await restore(s, file([]));
  return s.status.textContent.startsWith('The file has no chats, so nothing was added.') && s.storage.writes === writes && s.btn('Reload page') === null;
});
await checkAsync('a refused file changes nothing and the status says Not restored, the reason and that nothing was changed', async () => {
  const s = setup();
  const raw = s.storage.m.get(DATA_KEY), writes = s.storage.writes;
  await restore(s, file([], { apiKey: 'x' }));
  const t = s.status.textContent;
  return /^Not restored: .*does not know: "apiKey"\. Nothing was changed\.$/.test(t) && s.storage.m.get(DATA_KEY) === raw && s.storage.writes === writes && s.input.value === '' && s.btn('Reload page') === null;
});
await checkAsync('there is never more than one Reload page button, and none after a later refusal', async () => {
  const s = setup();
  const buttons = () => s.card.all((e) => e.tagName === 'BUTTON' && e.textContent === 'Reload page').length;
  await restore(s, makeBackup(CHATS)); await restore(s, makeBackup(CHATS));
  const twice = buttons();
  await restore(s, 'not json');
  return twice === 1 && buttons() === 0;
});
await checkAsync('a file over the size limit is refused before it is read', async () => {
  const s = setup();
  const f = await restore(s, 'x', MAX_BACKUP_BYTES + 1);
  return f.read === false && /^Not restored: The file is larger than 32 MB\. Nothing was changed\.$/.test(s.status.textContent);
});
await checkAsync('a file that is not JSON is refused in words and a second good file can still be restored after it', async () => {
  const s = setup({ empty: true });
  await restore(s, 'not json');
  const first = s.status.textContent;
  await restore(s, file([{ title: 'Late', msgs: [] }]));
  return /^Not restored: .*not JSON text\. Nothing was changed\.$/.test(first) && s.store.loadState().chats.length === 1 && /^Added 1 chat \(0 messages\)\./.test(s.status.textContent);
});
await checkAsync('when the browser cannot save, the status says Not restored with the browser\'s reason and nothing changes', async () => {
  const s = setup();
  const raw = s.storage.m.get(DATA_KEY); s.storage.failSet = new Error('quota full');
  await restore(s, makeBackup(CHATS));
  s.storage.failSet = null;
  return /^Not restored: This browser could not save: quota full\. Nothing was changed\.$/.test(s.status.textContent) && s.storage.m.get(DATA_KEY) === raw;
});
await checkAsync('damaged saved data is not overwritten by a restore', async () => {
  const s = setup({ empty: true });
  s.storage.m.set(DATA_KEY, 'broken');
  await restore(s, makeBackup(CHATS));
  return s.storage.m.get(DATA_KEY) === 'broken' && /^Not restored: .*could not be read/.test(s.status.textContent);
});
await checkAsync('a restore adds no key and changes no setting', async () => {
  const s = setup();
  await restore(s, makeBackup(CHATS));
  return s.store.keySaved('gemini') && s.store.keySaved('claude') && s.store.selectedProviderId() === 'claude' && s.store.workspaceIdFor('claude') === WORKSPACE;
});

// ---------- boot ----------
check('boot adds the box to the page when it is ready, and only in the browser version', () => {
  const p = page(), win = { document: p.doc, localStorage: makeStorage() };
  const ok = boot(win);
  const real = page(), win2 = { __TAURI__: { core: {} }, document: real.doc, localStorage: makeStorage() };
  return ok === true && p.card.find((e) => e.tagName === 'BUTTON' && e.textContent === 'Download chats') !== null && boot(win2) === false && real.card.children.length === 0;
});
check('boot on a page that is still loading adds the box when the page is ready, not before', () => {
  const p = page({ readyState: 'loading' }), win = { document: p.doc, localStorage: makeStorage() };
  boot(win);
  const before = p.card.children.length;
  p.listeners.filter(([t]) => t === 'DOMContentLoaded').forEach(([, fn]) => fn());
  return before === 0 && p.card.find((e) => e.tagName === 'BUTTON' && e.textContent === 'Restore chats') !== null;
});
check('boot on a page without a settings card still works', () => {
  const p = page({ noCard: true }), win = { document: p.doc, localStorage: makeStorage() };
  return boot(win) === true && p.card.children.length === 0;
});
check('the backup box is built without innerHTML, eval or anything that runs text', () => {
  const src = ['web/backup.js', 'web/boot.js'].map((f) => readFileSync(resolve(root, f), 'utf8')).join('\n');
  return src.includes('createElement') && !/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\s*\(|new Function|\bimport\s*\(/.test(src);
});

// ---------- what is written down ----------
const readme = readFileSync(resolve(root, 'README.md'), 'utf8');
const webSection = (readme.split('\n## Web version')[1] || '').split('\n## ')[0];
const changelog = readFileSync(resolve(root, 'CHANGELOG.md'), 'utf8');
const released = (changelog.split('\n## 0.4.0 - ')[1] || '').split('\n## ')[0];
check('the README Web version section explains the backup: where the chats live, both buttons, the file name, that no key is in it, that a restore adds new chats, and the limits', () =>
  /only in this browser/.test(webSection) && /Download chats/.test(webSection) && /Restore chats/.test(webSection) && /escanor-web-chats-YYYY-MM-DD\.json/.test(webSection) &&
  /never holds an API key/.test(webSection) && /new chats/.test(webSection) && /never replaces a chat/.test(webSection) && /32 MB/.test(webSection) && /a key you pasted into a chat/.test(webSection));
check('the CHANGELOG 0.4.0 section has an Added bullet for the backup', () => /^- .*Download chats.*Restore chats/m.test(released));
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
check('package.json lists this check as check:web-backup', () => pkg.scripts['check:web-backup'] === 'node scripts/check-web-backup.mjs');

// ---------- P208: pictures in the backup ----------
const shot = (name, chars) => ({ name, dataUrl: 'data:image/jpeg;base64,' + 'A'.repeat(chars || 4) });
const withShots = (t, ...imgs) => ({ r: 'u', t, steps: [], ev: null, imgs });
const keptIn = (store) => store.loadState().chats.flatMap((c) => c.msgs).flatMap((m) => (m.imgs || []).map((p) => p.name)).sort().join();
check('P208: a backup holds the pictures and a restore brings them back', () => {
  const from = fresh().store; const id = from.createChat('c'); from.addMessage(id, withShots('look', shot('a.jpg')));
  const text = makeBackup(from.exportChats()), to = fresh().store;
  to.addChats(parseBackup(text).chats);
  return same(to.loadState().chats[0].msgs, [withShots('look', shot('a.jpg'))]);
});
check('P208: a backup file of chats without pictures has no picture field', () => {
  const from = fresh().store; const id = from.createChat('c'); from.addMessage(id, user('hi'));
  return !/imgs/.test(makeBackup(from.exportChats()));
});
check('P208: a picture in a file that is not one is refused: a web address, another kind of data, a reply, three of them, another field, a long name', () => {
  const good = shot('a.jpg');
  const bad = [
    { imgs: [{ name: 'a', dataUrl: 'https://example.com/a.png' }] }, { imgs: [{ name: 'a', dataUrl: 'data:text/html;base64,AAAA' }] },
    { imgs: [{ name: 'a', dataUrl: 'data:image/svg+xml;base64,AAAA' }] }, { imgs: [shot('big', 700000)] }, { r: 'b', imgs: [good] }, { imgs: [good, good, good] },
    { imgs: [{ ...good, extra: 1 }] }, { imgs: [{ name: 'n'.repeat(301), dataUrl: good.dataUrl }] }, { imgs: 'x' }, { imgs: [null] }
  ];
  return bad.every((m) => /picture|does not know/.test(refusal(oneMsg(m)) || '')) && refusal(oneMsg({ imgs: [good] })) === null;
});
check('P208: a restore with little room adds every message, leaves the pictures already there alone, and says how many did not fit', () => {
  const { store } = fresh(); const id = store.createChat('mine');
  store.addMessage(id, withShots('m1', shot('mine1.jpg', 600000))); store.addMessage(id, withShots('m2', shot('mine2.jpg', 600000)));
  const added = store.addChats([{ title: 'in', msgs: [withShots('i1', shot('in1.jpg', 600000)), withShots('i2', shot('in2.jpg', 600000))] }]);
  return same(added, { chats: 1, messages: 2, left: 1 }) && keptIn(store) === 'in2.jpg,mine1.jpg,mine2.jpg' && /1 picture did not fit/.test(addedMessage(added));
});
check('P208: a restore into a nearly full browser still adds the text', () => {
  const storage = makeStorage(); const set = storage.setItem.bind(storage);
  storage.setItem = (k, v) => { if (String(v).length > 3000) throw new Error('QuotaExceededError'); set(k, v); };
  const store = createWebStore({ storage });
  const added = store.addChats([{ title: 'in', msgs: [withShots('i1', shot('in1.jpg', 5000))] }]);
  return same(added, { chats: 1, messages: 1, left: 1 }) && store.loadState().chats[0].msgs[0].t === 'i1' && keptIn(store) === '';
});
check('P208: a picture name holding the saved key stops the download', () => {
  const { store } = fresh(); store.saveKey('gemini', KEY); const id = store.createChat('c');
  store.addMessage(id, withShots('look', shot(KEY + '.jpg')));
  return /contains the API key/.test(message(() => store.exportChats()) || '');
});

check('p234: a backup keeps when each chat was last used, and a restore gives it back', () => {
  const from = createWebStore({ storage: makeStorage(), now: () => 1234567 });
  from.createChat('timed');
  const to = createWebStore({ storage: makeStorage(), now: () => 9999999 });
  to.addChats(parseBackup(makeBackup(from.exportChats())).chats);
  return to.loadState().chats[0].at === 1234567;
});
check('p234: a chat of a file without a time stays without one; a time that is no time is refused', () => {
  const to = createWebStore({ storage: makeStorage(), now: () => 9999999 });
  to.addChats(parseBackup(file([{ title: 'T', msgs: [] }])).chats);
  return !('at' in to.loadState().chats[0]) && [0, -1, 1.5, '5', null].every((at) => /Chat 1 is damaged: its time is not a time/.test(refusal(file([{ title: 'T', msgs: [], at }])) || ''));
});

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
