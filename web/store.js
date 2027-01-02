/* Store for the web version (P83): the chats, the open tabs and the settings of the browser build, kept in localStorage. The desktop app keeps them in
   SQLite (src-tauri/src/store.rs); the window code was written against those answers, so this store gives the same shapes:
     loadState()  { chats: newest first, each { id, title, msgs: oldest first, each { r, t, steps, ev, imgs? } }, open: [ids], active: id | null }
     ids are whole numbers that are never used again, a deleted chat leaves the open tabs, "master" is off until it is switched on (as in the desktop app).
   What a browser needs on top of that:
   - Nothing is cached. Every call reads the data again, so two tabs of the page share one set of chats.
   - A change is made on a fresh copy and written once; if the browser refuses the write (storage full, blocked) the call throws and nothing has changed.
   - Damaged data, or data written by a newer version, is refused and left exactly as it is: it is never overwritten by an empty store.
   - API keys live under their own storage entries (one per provider), never inside the chat data.
   - Attached pictures are kept inside their message (P208), at most PICTURE_BUDGET_CHARS over all chats, and they give way to everything else: over that
     limit, or when the browser refuses a write, the pictures saved longest ago are dropped (their messages stay, and the window says "not saved").
     localStorage is kept and not IndexedDB: the browser version cannot send pictures, so they are only shown again, and one synchronous write stays.
   createWebStore({ storage, now }): now() is optional (the time in ms; a chat keeps when it was last written in, as at, P234). storage has getItem, setItem and removeItem like window.localStorage. Every method is synchronous and throws an Error with a
   readable message on failure; web/shim.js turns that into the rejected promise the window code expects. */

import { withPictures } from "./backup.js";
import { cleanInstructions } from "./chat.js";
import { PROVIDERS, providerById, providerOrDefault, workspaceIdOffered, cleanWorkspaceId, cleanKey, missingKeyMessage, providerViews, workspaceView, DEFAULT_PROVIDER_ID } from "./providers.js";

export const DATA_KEY = "escanor.web.data";
export const SCHEMA_VERSION = 1;
/* about 2 of the roughly 5 million characters a browser gives a site; more than the two largest pictures of one message (700,000 each) */
export const PICTURE_BUDGET_CHARS = 2000000;
export function keyStorageKey(providerId) { return "escanor.web.key." + providerId; }

function reason(e) { return e && typeof e.message === "string" && e.message !== "" ? e.message : String(e); }
function isId(v) { return typeof v === "number" && Number.isInteger(v); }
function isText(v) { return typeof v === "string"; }
function isObject(v) { return typeof v === "object" && v !== null && !Array.isArray(v); }

function isMessage(m) { return isObject(m) && isText(m.r) && isText(m.t) && Array.isArray(m.steps) && m.steps.every(isText); }
function savedMessage(m) { return withPictures({ r: m.r, t: m.t, steps: m.steps.slice(), ev: m.ev === undefined ? null : m.ev }, m); }
/* numbers the pictures in the order they were saved (picNo), so that the oldest can be told apart across chats */
function stamp(data, m) {
  if (m.imgs) { data.meta.pictures = (isId(data.meta.pictures) ? data.meta.pictures : 0) + 1; m.picNo = data.meta.pictures; }
  return m;
}
function pictureChars(m) { return Array.isArray(m.imgs) ? m.imgs.reduce(function (sum, p) { return sum + (p && isText(p.dataUrl) ? p.dataUrl.length : 0); }, 0) : 0; }
/* the messages that hold pictures, the ones saved longest ago first */
function pictured(data) {
  var list = [];
  data.chats.forEach(function (c) { c.msgs.forEach(function (m) { if (Array.isArray(m.imgs)) list.push(m); }); });
  return list.sort(function (a, b) { return (isId(a.picNo) ? a.picNo : 0) - (isId(b.picNo) ? b.picNo : 0); });
}
function totalPictureChars(data) { return pictured(data).reduce(function (sum, m) { return sum + pictureChars(m); }, 0); }
function dropPictures(m) { delete m.imgs; delete m.picNo; }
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

/* when a chat was last written in (P234): a whole number of ms; anything else is left out */
function isTime(v) { return Number.isSafeInteger(v) && v > 0; }
function withTime(out, c) { if (isTime(c.at)) out.at = c.at; return out; }

function emptyData() { return { version: SCHEMA_VERSION, nextId: 1, chats: [], meta: {} }; }

export function createWebStore(opts) {
  var storage = opts && opts.storage;
  if (!storage || typeof storage.getItem !== "function" || typeof storage.setItem !== "function" || typeof storage.removeItem !== "function") {
    throw new Error("createWebStore needs a storage with getItem, setItem and removeItem");
  }

  var now = opts.now || function () { return Date.now(); };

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
  function writeData(data) { writeRaw(DATA_KEY, JSON.stringify(data)); }
  function fits(data) { try { writeData(data); return true; } catch (e) { return false; } }
  /* Writes the chats, giving up pictures (oldest first) when they are over the limit or the browser refuses the write. When it cannot be written even
     without any picture, it throws and the stored data is as it was: each write is all or nothing. */
  function write(data) {
    var list = pictured(data), total = totalPictureChars(data);
    while (total > PICTURE_BUDGET_CHARS && list.length) { var old = list.shift(); total -= pictureChars(old); dropPictures(old); }
    var dropped = [];
    for (;;) {
      try { writeData(data); break; } catch (e) {
        var m = list.shift();
        if (!m) throw e;
        dropped.push({ m: m, imgs: m.imgs, picNo: m.picNo });
        dropPictures(m);
      }
    }
    /* A picture too large to fit at all has cost the older ones by now: they are put back, newest first, wherever they still fit. */
    for (var i = dropped.length - 2; i >= 0; i--) {
      var d = dropped[i];
      d.m.imgs = d.imgs; d.m.picNo = d.picNo;
      if (!fits(data)) dropPictures(d.m);
    }
  }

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
      return withTime({ id: c.id, title: c.title, msgs: c.msgs.map(function (m) { return savedMessage(m); }) }, c);
    });
    return { chats: chats, open: t.open.slice(), active: t.active };
  }
  function createChat(title) {
    if (!isText(title)) throw new Error("A chat title must be text.");
    var data = read(), id = data.nextId;
    data.nextId = id + 1;
    data.chats.push({ id: id, title: title, msgs: [], at: now() });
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
    var copy = { id: data.nextId, title: chat.title, msgs: (known === null ? chat.msgs.slice(0, seen) : known).map(function (m) { return stamp(data, savedMessage(m)); }) };
    withTime(copy, chat);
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
    chat.msgs.push(stamp(data, savedMessage(msg)));
    chat.at = now();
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
    chat.msgs.push(stamp(data, savedMessage(msg)));
    chat.at = now();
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
      c.msgs.forEach(function (m) { texts.push.apply(texts, [m.t].concat(m.steps, (m.imgs || []).map(function (p) { return p.name; }))); });
      keys.forEach(function (key) {
        if (!texts.some(function (t) { return t.indexOf(key) !== -1; })) return;
        /* against every saved key: a title can hold part of another one than the key that was found */
        var name = keys.some(function (k) { return sharesPiece(c.title, k); }) ? "A chat" : "The chat \"" + c.title + "\"";
        throw new Error(name + " contains the API key you saved. Delete that chat, then download again.");
      });
    });
    return chats;
  }
  /* Whether `text` holds one of the saved keys (p251: a chat saved as text must hold none). */
  function holdsKey(text) {
    return PROVIDERS.some(function (p) { var k = readRaw(keyStorageKey(p.id)); return isText(k) && k !== "" && text.indexOf(k) !== -1; });
  }
  /* Adds the chats as new chats with new numbers, so nothing saved is changed. The first of the list gets the highest number (loadState shows newest first). */
  function addChats(list) {
    if (!Array.isArray(list)) throw new Error("The chats to add must be a list.");
    var chats = list.map(function (c) {
      if (!isObject(c) || !isText(c.title) || !Array.isArray(c.msgs) || !c.msgs.every(isMessage)) throw new Error("A chat to add is damaged.");
      return withTime({ title: c.title, msgs: c.msgs.map(savedMessage) }, c);
    });
    if (chats.length === 0) return { chats: 0, messages: 0 };
    var data = read(), messages = 0, left = 0, taken = [];
    /* pictures of the file only take the room that is free, the newest first: what is saved already is not given up for them */
    var room = PICTURE_BUDGET_CHARS - totalPictureChars(data);
    chats.forEach(function (c) {
      for (var j = c.msgs.length - 1; j >= 0; j--) {
        var m = c.msgs[j], size = pictureChars(m);
        if (size > room) { left += m.imgs.length; dropPictures(m); }
        else if (size) { room -= size; taken.push(m); }
      }
    });
    for (var i = chats.length - 1; i >= 0; i--) {
      data.chats.push(withTime({ id: data.nextId, title: chats[i].title, msgs: chats[i].msgs.map(function (m) { return stamp(data, m); }) }, chats[i]));
      data.nextId += 1;
      messages += chats[i].msgs.length;
    }
    /* a browser with less room than the limit: the file's pictures go before any that were there */
    if (!taken.length || !fits(data)) {
      taken.forEach(function (m) { left += m.imgs.length; dropPictures(m); });
      write(data);
    }
    var added = { chats: chats.length, messages: messages };
    if (left) added.left = left;
    return added;
  }

  /* ---- settings ---- */
  function getCallMaster() { return read().meta.call_master === true; }
  function setCallMaster(on) {
    if (typeof on !== "boolean") throw new Error("The master switch must be on or off.");
    var data = read(); data.meta.call_master = on; write(data);
  }
  /* How the person asked to be answered (P274). It is a setting, so it is not part of a chat backup. */
  function getInstructions() { return cleanInstructions(read().meta.instructions); }
  function setInstructions(raw) {
    var data = read(); data.meta.instructions = cleanInstructions(raw); write(data);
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
    for (;;) {
      try { writeRaw(keyStorageKey(id), key); return; } catch (e) { if (!dropOldestPicture()) throw e; }
    }
  }
  /* makes room for something that is not a chat: false when there is no picture to give up, or nothing can be written */
  function dropOldestPicture() {
    var data;
    try { data = read(); } catch (e) { return false; }
    var oldest = pictured(data)[0];
    if (!oldest) return false;
    dropPictures(oldest);
    return fits(data);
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
    getCallMaster: getCallMaster, setCallMaster: setCallMaster, getInstructions: getInstructions, setInstructions: setInstructions,
    selectedProviderId: selectedProviderId, setProvider: setProvider, listProviders: listProviders,
    getWorkspace: getWorkspace, setWorkspaceId: setWorkspaceId, workspaceIdFor: workspaceIdFor,
    keySaved: keySaved, saveKey: saveKey, removeKey: removeKey, loadKey: loadKey,
    keyStatus: keyStatus, saveSelectedKey: saveSelectedKey, removeSelectedKey: removeSelectedKey,
    exportChats: exportChats, addChats: addChats, holdsKey: holdsKey,
    /* the browser build runs no tools, so these two lists of the desktop app are always empty */
    listAnalyses: function () { return []; }, listActions: function () { return []; },
    defaultProviderId: DEFAULT_PROVIDER_ID
  };
}
