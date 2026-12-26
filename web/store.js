/* Store for the web version (P83): the chats, the open tabs and the settings of the browser build, kept in localStorage. The desktop app keeps them in
   SQLite (src-tauri/src/store.rs); the window code was written against those answers, so this store gives the same shapes:
     loadState()  { chats: newest first, each { id, title, msgs: oldest first, each { r, t, steps, ev } }, open: [ids], active: id | null }
     ids are whole numbers that are never used again, a deleted chat leaves the open tabs, "master" is off until it is switched on (as in the desktop app).
   What a browser needs on top of that:
   - Nothing is cached. Every call reads the data again, so two tabs of the page share one set of chats.
   - A change is made on a fresh copy and written once; if the browser refuses the write (storage full, blocked) the call throws and nothing has changed.
   - Damaged data, or data written by a newer version, is refused and left exactly as it is: it is never overwritten by an empty store.
   - API keys live under their own storage entries (one per provider), never inside the chat data.
   createWebStore({ storage }): storage has getItem, setItem and removeItem like window.localStorage. Every method is synchronous and throws an Error with a
   readable message on failure; web/shim.js turns that into the rejected promise the window code expects. */

import { PROVIDERS, providerById, providerOrDefault, workspaceIdOffered, cleanWorkspaceId, cleanKey, missingKeyMessage, providerViews, workspaceView, DEFAULT_PROVIDER_ID } from "./providers.js";

export const DATA_KEY = "escanor.web.data";
export const SCHEMA_VERSION = 1;
export function keyStorageKey(providerId) { return "escanor.web.key." + providerId; }

function reason(e) { return e && typeof e.message === "string" && e.message !== "" ? e.message : String(e); }
function isId(v) { return typeof v === "number" && Number.isInteger(v); }
function isText(v) { return typeof v === "string"; }
function isObject(v) { return typeof v === "object" && v !== null && !Array.isArray(v); }

function isMessage(m) { return isObject(m) && isText(m.r) && isText(m.t) && Array.isArray(m.steps) && m.steps.every(isText); }
function savedMessage(m) { return { r: m.r, t: m.t, steps: m.steps.slice(), ev: m.ev === undefined ? null : m.ev }; }
/* whether `text` holds any 8 characters in a row of `key` */
function sharesPiece(text, key) {
  for (var i = 0; i + 8 <= key.length; i++) if (text.indexOf(key.slice(i, i + 8)) !== -1) return true;
  return false;
}

function unreadable(why) { return new Error("Saved chats in this browser could not be read: " + why); }

/* Checks the shape of the saved data; anything else is "could not be read". */
function checkShape(data) {
  if (!isObject(data)) throw unreadable("the saved data is not an object");
  if (isId(data.version) && data.version > SCHEMA_VERSION) {
    throw new Error("These saved chats were made by a newer version of Escanor (data version " + data.version + ", this page knows " + SCHEMA_VERSION + "); update Escanor instead of opening them with this one.");
  }
  if (data.version !== SCHEMA_VERSION) throw unreadable("unknown data version");
  if (!Array.isArray(data.chats)) throw unreadable("the chat list is missing");
  if (!isId(data.nextId) || data.nextId < 1) throw unreadable("the next chat number is missing");
  if (data.meta === undefined) data.meta = {};
  if (!isObject(data.meta)) throw unreadable("the settings are missing");
  data.chats.forEach(function (c) {
    if (!isObject(c) || !isId(c.id) || !isText(c.title) || !Array.isArray(c.msgs)) throw unreadable("a chat is damaged");
    c.msgs.forEach(function (m) {
      if (!isObject(m) || !isText(m.r) || !isText(m.t) || !Array.isArray(m.steps) || !m.steps.every(isText)) throw unreadable("a message is damaged");
    });
  });
  return data;
}

function emptyData() { return { version: SCHEMA_VERSION, nextId: 1, chats: [], meta: {} }; }

export function createWebStore(opts) {
  var storage = opts && opts.storage;
  if (!storage || typeof storage.getItem !== "function" || typeof storage.setItem !== "function" || typeof storage.removeItem !== "function") {
    throw new Error("createWebStore needs a storage with getItem, setItem and removeItem");
  }

  function readRaw(key) {
    try { return storage.getItem(key); } catch (e) { throw new Error("This browser would not let Escanor read its saved data: " + reason(e)); }
  }
  function writeRaw(key, value) {
    try { storage.setItem(key, value); } catch (e) { throw new Error("This browser could not save: " + reason(e)); }
  }

  function read() {
    var raw = readRaw(DATA_KEY);
    if (raw === null || raw === undefined) return emptyData();
    var data;
    try { data = JSON.parse(raw); } catch (e) { throw unreadable(reason(e)); }
    return checkShape(data);
  }
  function write(data) { writeRaw(DATA_KEY, JSON.stringify(data)); }

  function chatOf(data, id) {
    return data.chats.filter(function (c) { return c.id === id; })[0];
  }
  function tabs(meta) {
    return { open: Array.isArray(meta.open) && meta.open.every(isId) ? meta.open : [], active: isId(meta.active) ? meta.active : null };
  }

  /* ---- chats ---- */
  function loadState() {
    var data = read(), t = tabs(data.meta);
    var chats = data.chats.slice().sort(function (a, b) { return b.id - a.id; }).map(function (c) {
      return { id: c.id, title: c.title, msgs: c.msgs.map(function (m) { return { r: m.r, t: m.t, steps: m.steps.slice(), ev: m.ev === undefined ? null : m.ev }; }) };
    });
    return { chats: chats, open: t.open.slice(), active: t.active };
  }
  function createChat(title) {
    if (!isText(title)) throw new Error("A chat title must be text.");
    var data = read(), id = data.nextId;
    data.nextId = id + 1;
    data.chats.push({ id: id, title: title, msgs: [] });
    write(data);
    return id;
  }
  /* Another tab of the page may have written to this chat since the caller read it (p149c). `seen` is what the caller knows of it: its messages, or
     only how many there are. When the chat holds something else, the caller's conversation is kept apart as a new chat (the same title), so two are
     never mixed. Only the messages show a Retry or an Edit made in another tab, which can leave the number as it was (P191). */
  function ownChat(data, chat, seen) {
    var known = Array.isArray(seen) ? seen : null;
    if (known === null && !isId(seen)) return chat;
    var same = known === null ? chat.msgs.length === seen
      : chat.msgs.length === known.length && known.every(function (m, i) { return chat.msgs[i].r === m.r && chat.msgs[i].t === m.t; });
    if (same) return chat;
    var copy = { id: data.nextId, title: chat.title, msgs: known === null ? chat.msgs.slice(0, seen) : known.map(savedMessage) };
    data.nextId += 1;
    data.chats.push(copy);
    return copy;
  }
  /* renameChat and addMessage answer with the number of the chat that was written, which is a new one when the caller's was kept apart */
  function renameChat(id, title, seen) {
    if (!isText(title)) throw new Error("A chat title must be text.");
    var data = read(), chat = chatOf(data, id);
    if (!chat) return id;
    chat = ownChat(data, chat, seen);
    chat.title = title;
    write(data);
    return chat.id;
  }
  function addMessage(chatId, msg, seen) {
    if (!isMessage(msg)) {
      throw new Error("That message cannot be saved: it needs r and t as text and steps as a list of text.");
    }
    var data = read(), chat = chatOf(data, chatId);
    if (!chat) throw new Error("There is no chat with id " + String(chatId).slice(0, 40) + " to save the message in.");
    chat = ownChat(data, chat, seen);
    chat.msgs.push(savedMessage(msg));
    write(data);
    return chat.id;
  }
  /* Retry and Edit (P181), as the desktop's replace_last: a reply takes the place of what follows the last question, a question the
     place of the last question and what follows. Nothing changes when the chat does not end with `question`, when it does not hold `count`
     messages (the number the page knows of, P195), or when a reply would take the place of more than one. */
  function replaceLast(chatId, question, msg, seen, count) {
    if (!isMessage(msg)) {
      throw new Error("That message cannot be saved: it needs r and t as text and steps as a list of text.");
    }
    var data = read(), chat = chatOf(data, chatId);
    if (chat) chat = ownChat(data, chat, seen);
    var at = chat ? chat.msgs.length - 1 : -1;
    while (at >= 0 && chat.msgs[at].r !== "u") at--;
    if (at < 0 || chat.msgs[at].t !== question) throw new Error("The saved chat does not end with this question, so nothing was changed.");
    if (count !== undefined && chat.msgs.length !== count) throw new Error("The saved chat does not match the one on screen, so nothing was changed.");
    if (msg.r !== "u" && chat.msgs.length - at > 2) throw new Error("There is more than one reply after this question, so nothing was changed.");
    chat.msgs.length = msg.r === "u" ? at : at + 1;
    chat.msgs.push(savedMessage(msg));
    write(data);
    return { id: chat.id, count: chat.msgs.length };
  }
  function deleteChat(id, seen) {
    var data = read(), at = data.chats.findIndex(function (c) { return c.id === id; });
    if (at === -1) return false;
    /* a chat the caller knows as empty, in which another tab has written since: that conversation was never on the caller's screen, so it stays */
    if ((Array.isArray(seen) ? seen.length : seen) === 0 && data.chats[at].msgs.length > 0) return false;
    data.chats.splice(at, 1);
    if (Array.isArray(data.meta.open)) {
      data.meta.open = data.meta.open.filter(function (t) { return t !== id; });
      if (data.meta.active === id) data.meta.active = null;
    }
    write(data);
    return true;
  }
  function setTabs(open, active) {
    if (!Array.isArray(open) || !open.every(isId)) throw new Error("The open tabs must be a list of chat numbers.");
    if (active !== null && active !== undefined && !isId(active)) throw new Error("The active tab must be a chat number or none.");
    var data = read();
    data.meta.open = open.slice();
    data.meta.active = active === undefined ? null : active;
    write(data);
  }

  /* ---- backup (p136) ---- */
  /* The chats and nothing else, as loadState gives them. A chat that holds one of the saved keys is not exported; the answer names the chat, unless its
     title (the start of the first message) shares a piece of that key. */
  function exportChats() {
    var keys = PROVIDERS.map(function (p) { return readRaw(keyStorageKey(p.id)); }).filter(function (k) { return isText(k) && k !== ""; });
    var chats = loadState().chats;
    chats.forEach(function (c) {
      var texts = [c.title];
      c.msgs.forEach(function (m) { texts.push.apply(texts, [m.t].concat(m.steps)); });
      keys.forEach(function (key) {
        if (!texts.some(function (t) { return t.indexOf(key) !== -1; })) return;
        /* against every saved key: a title can hold part of another one than the key that was found */
        var name = keys.some(function (k) { return sharesPiece(c.title, k); }) ? "A chat" : "The chat \"" + c.title + "\"";
        throw new Error(name + " contains the API key you saved. Delete that chat, then download again.");
      });
    });
    return chats;
  }
  /* Adds the chats as new chats with new numbers, so nothing saved is changed. The first of the list gets the highest number (loadState shows newest first). */
  function addChats(list) {
    if (!Array.isArray(list)) throw new Error("The chats to add must be a list.");
    var chats = list.map(function (c) {
      if (!isObject(c) || !isText(c.title) || !Array.isArray(c.msgs) || !c.msgs.every(isMessage)) throw new Error("A chat to add is damaged.");
      return { title: c.title, msgs: c.msgs.map(savedMessage) };
    });
    if (chats.length === 0) return { chats: 0, messages: 0 };
    var data = read(), messages = 0;
    for (var i = chats.length - 1; i >= 0; i--) {
      data.chats.push({ id: data.nextId, title: chats[i].title, msgs: chats[i].msgs });
      data.nextId += 1;
      messages += chats[i].msgs.length;
    }
    write(data);
    return { chats: chats.length, messages: messages };
  }

  /* ---- settings ---- */
  function getCallMaster() { return read().meta.call_master === true; }
  function setCallMaster(on) {
    if (typeof on !== "boolean") throw new Error("The master switch must be on or off.");
    var data = read(); data.meta.call_master = on; write(data);
  }
  function selectedProviderId() { return providerOrDefault(read().meta.provider).id; }
  function setProvider(id) {
    providerById(id);
    var data = read(); data.meta.provider = id; write(data);
  }
  function savedWorkspace(data) { return isText(data.meta.workspace_id) && data.meta.workspace_id !== "" ? data.meta.workspace_id : null; }
  function getWorkspace() {
    var data = read();
    return workspaceView(providerOrDefault(data.meta.provider), savedWorkspace(data));
  }
  function setWorkspaceId(raw) {
    var clean = cleanWorkspaceId(raw);
    var data = read(); data.meta.workspace_id = clean === null ? "" : clean; write(data);
  }
  /* The workspace ID to send to `providerId`: the saved one for Claude when it is valid, nothing for any other provider. */
  function workspaceIdFor(providerId) {
    if (!workspaceIdOffered(providerById(providerId))) return null;
    var saved = savedWorkspace(read());
    try { return saved === null ? null : cleanWorkspaceId(saved); } catch (e) { return null; }
  }

  /* ---- keys ---- */
  function keySaved(providerId) {
    var value = readRaw(keyStorageKey(providerById(providerId).id));
    return isText(value) && value !== "";
  }
  function saveKey(providerId, raw) {
    var id = providerById(providerId).id, key = cleanKey(raw);
    writeRaw(keyStorageKey(id), key);
  }
  function removeKey(providerId) {
    var id = providerById(providerId).id;
    try { storage.removeItem(keyStorageKey(id)); } catch (e) { throw new Error("This browser could not remove the key: " + reason(e)); }
  }
  function loadKey(providerId) {
    var p = providerById(providerId), value = readRaw(keyStorageKey(p.id));
    if (!isText(value) || value === "") throw new Error(missingKeyMessage(p.label, "no key is saved in this browser"));
    return value;
  }
  function listProviders() {
    var selected = providerOrDefault(read().meta.provider).id;
    return providerViews(selected, function (p) { return keySaved(p.id); });
  }
  function keyStatus() { return keySaved(selectedProviderId()); }
  function saveSelectedKey(raw) { saveKey(selectedProviderId(), raw); }
  function removeSelectedKey() { removeKey(selectedProviderId()); }

  return {
    loadState: loadState, createChat: createChat, renameChat: renameChat, addMessage: addMessage, replaceLast: replaceLast, deleteChat: deleteChat, setTabs: setTabs,
    getCallMaster: getCallMaster, setCallMaster: setCallMaster,
    selectedProviderId: selectedProviderId, setProvider: setProvider, listProviders: listProviders,
    getWorkspace: getWorkspace, setWorkspaceId: setWorkspaceId, workspaceIdFor: workspaceIdFor,
    keySaved: keySaved, saveKey: saveKey, removeKey: removeKey, loadKey: loadKey,
    keyStatus: keyStatus, saveSelectedKey: saveSelectedKey, removeSelectedKey: removeSelectedKey,
    exportChats: exportChats, addChats: addChats,
    /* the browser build runs no tools, so these two lists of the desktop app are always empty */
    listAnalyses: function () { return []; }, listActions: function () { return []; },
    defaultProviderId: DEFAULT_PROVIDER_ID
  };
}
