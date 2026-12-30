/* Backup and restore of the chats of the web version (p136): the pure part, with no page and no storage. The file is
   { app: "escanor-web-chats", version: 1, chats: [{ id, title, at?, msgs: [{ r, t, steps, ev, imgs? }] }] } and holds nothing else; at (P234) is when the chat was last written in; imgs (P208) is only on a
   message of yours that has pictures, each { name, dataUrl }. Reading it is strict: a size
   limit, known fields only at every level, and every value built fresh, so nothing else from the file reaches the store. A refusal says where and why and
   never repeats what the file holds (an unknown field's name is shown, cut short). The desktop app reads and writes the same file (src-tauri/src/backup.rs).
   web/store.js exports and adds the chats, web/boot.js has the buttons. */

export const BACKUP_APP = "escanor-web-chats";
export const BACKUP_VERSION = 1;
export const MAX_BACKUP_BYTES = 32 * 1024 * 1024;
export const LIMITS = { chats: 10000, msgsPerChat: 20000, steps: 100, stepChars: 1000, titleChars: 300 };

const TOP_FIELDS = ["app", "version", "chats"];
const CHAT_FIELDS = ["id", "title", "msgs", "at"];
const MSG_FIELDS = ["r", "t", "steps", "ev", "imgs"];
const PICTURE_FIELDS = ["name", "dataUrl"];
const CUTS = ["failed", "stopped"];

function isObject(v) { return typeof v === "object" && v !== null && !Array.isArray(v); }
function two(n) { return (n < 10 ? "0" : "") + n; }
function plural(n, word) { return n + " " + word + (n === 1 ? "" : "s"); }

/* A picture as the page makes one (src/attach.js): the data itself, never an address to fetch, of a picture type, and not too big. */
export const MAX_PICTURES = 2, MAX_PICTURE_CHARS = 700000, MAX_PICTURE_NAME_CHARS = 300;
const PICTURE_DATA = /^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+\/]*={0,2}$/;
function isPicture(p) { return isObject(p) && typeof p.name === "string" && typeof p.dataUrl === "string" && p.dataUrl.length <= MAX_PICTURE_CHARS && PICTURE_DATA.test(p.dataUrl); }

/* Gives `out` the pictures of message `m` that may be kept; no imgs field when there are none, so a message without pictures looks as before. */
export function withPictures(out, m) {
  if (m.r !== "u" || !Array.isArray(m.imgs)) return out;
  var list = m.imgs.filter(isPicture).slice(0, MAX_PICTURES).map(function (p) { return { name: p.name.slice(0, MAX_PICTURE_NAME_CHARS), dataUrl: p.dataUrl }; });
  if (list.length) out.imgs = list;
  return out;
}

export function backupFileName(date) {
  return "escanor-web-chats-" + date.getFullYear() + "-" + two(date.getMonth() + 1) + "-" + two(date.getDate()) + ".json";
}

export function makeBackup(chats) { return JSON.stringify({ app: BACKUP_APP, version: BACKUP_VERSION, chats: chats }); }

export function tooLarge() { return "The file is larger than " + MAX_BACKUP_BYTES / (1024 * 1024) + " MB."; }

function knownFields(object, allowed, where) {
  Object.keys(object).forEach(function (name) {
    if (allowed.indexOf(name) === -1) throw new Error("The file has a field this page does not know: " + JSON.stringify(name.slice(0, 40)) + where + ".");
  });
}

/* The only `ev` the browser version saves is the mark of a reply that was cut off. A desktop backup also carries its cards (tests, an analysis): the page
   cannot show them, so they are left out and only the mark is kept (P231). */
function readEv(ev, damaged) {
  if (ev === undefined || ev === null) return null;
  if (!isObject(ev)) throw new Error(damaged + "its ev field is not one this page saves.");
  return CUTS.indexOf(ev.cut) === -1 ? null : { cut: ev.cut };
}

function readMessage(m, number, chatNumber) {
  var name = "Message " + number + " of chat " + chatNumber, damaged = name + " is damaged: ";
  if (!isObject(m)) throw new Error(damaged + "it is not an object.");
  knownFields(m, MSG_FIELDS, " in message " + number + " of chat " + chatNumber);
  if (m.r !== "u" && m.r !== "b") throw new Error(damaged + "its role is not u or b.");
  if (typeof m.t !== "string") throw new Error(damaged + "it has no text.");
  if (!Array.isArray(m.steps) || !m.steps.every(function (s) { return typeof s === "string"; })) throw new Error(damaged + "its steps are not a list of text.");
  if (m.steps.length > LIMITS.steps) throw new Error(name + " has too many steps (more than " + LIMITS.steps + ").");
  if (m.steps.some(function (s) { return s.length > LIMITS.stepChars; })) throw new Error(name + " has a step that is too long (more than " + LIMITS.stepChars + " characters).");
  var out = { r: m.r, t: m.t, steps: m.steps.slice(), ev: readEv(m.ev, damaged) };
  if (m.imgs === undefined) return out;
  if (m.r !== "u" || !Array.isArray(m.imgs) || m.imgs.length > MAX_PICTURES) throw new Error(damaged + "its pictures are not ones this page saves.");
  m.imgs.forEach(function (p) {
    if (isObject(p)) knownFields(p, PICTURE_FIELDS, " in a picture of message " + number + " of chat " + chatNumber);
    if (!isPicture(p) || p.name.length > MAX_PICTURE_NAME_CHARS) throw new Error(damaged + "it has a picture this page does not save.");
  });
  return withPictures(out, m);
}

function readChat(c, number) {
  var damaged = "Chat " + number + " is damaged: ";
  if (!isObject(c)) throw new Error(damaged + "it is not an object.");
  knownFields(c, CHAT_FIELDS, " in chat " + number);
  if (c.id !== undefined && !Number.isInteger(c.id)) throw new Error(damaged + "its number is not a whole number.");
  if (typeof c.title !== "string") throw new Error(damaged + "it has no title.");
  if (c.title.length > LIMITS.titleChars) throw new Error("Chat " + number + " has a title that is too long (more than " + LIMITS.titleChars + " characters).");
  if (!Array.isArray(c.msgs)) throw new Error(damaged + "it has no list of messages.");
  if (c.msgs.length > LIMITS.msgsPerChat) throw new Error("Chat " + number + " has too many messages (more than " + LIMITS.msgsPerChat + ").");
  if (c.at !== undefined && !(Number.isSafeInteger(c.at) && c.at > 0)) throw new Error(damaged + "its time is not a time.");
  var chat = { title: c.title, msgs: c.msgs.map(function (m, i) { return readMessage(m, i + 1, number); }) };
  if (c.at !== undefined) chat.at = c.at;
  return chat;
}

/* The chats of a backup file, in its order and without their numbers (a restore gives new ones). Throws a sentence when the file is not acceptable. */
export function parseBackup(text) {
  /* a text is never more characters than bytes, so the first test spares encoding a text that is far too large */
  if (text.length > MAX_BACKUP_BYTES || new TextEncoder().encode(text).length > MAX_BACKUP_BYTES) throw new Error(tooLarge());
  var data;
  try { data = JSON.parse(text); } catch (e) { throw new Error("The file is not JSON text."); }
  if (!isObject(data) || data.app !== BACKUP_APP) throw new Error("The file is not an Escanor browser backup.");
  if (Number.isInteger(data.version) && data.version > BACKUP_VERSION) {
    throw new Error("The file was made by a newer version of Escanor (backup version " + data.version + "; this page reads version " + BACKUP_VERSION + ").");
  }
  if (data.version !== BACKUP_VERSION) throw new Error("The file has an unknown version.");
  knownFields(data, TOP_FIELDS, "");
  if (!Array.isArray(data.chats)) throw new Error("The file has no list of chats.");
  if (data.chats.length > LIMITS.chats) throw new Error("The file has too many chats (more than " + LIMITS.chats + ").");
  return { chats: data.chats.map(function (c, i) { return readChat(c, i + 1); }) };
}

export function addedMessage(added) {
  if (added.chats === 0) return "The file has no chats, so nothing was added.";
  var left = added.left ? " " + plural(added.left, "picture") + " did not fit in this browser and " + (added.left === 1 ? "was" : "were") + " left out." : "";
  return "Added " + plural(added.chats, "chat") + " (" + plural(added.messages, "message") + ")." + left + " Reload this page to see them.";
}

export function countWords(chats) {
  return plural(chats.length, "chat") + ", " + plural(chats.reduce(function (sum, c) { return sum + c.msgs.length; }, 0), "message");
}
