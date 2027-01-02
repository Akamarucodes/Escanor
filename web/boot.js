/* Boot for the web version (P85a). The page loads this before src/main.js: it makes the store over the browser's localStorage and installs the shim, so
   the window code finds "the app" at window.__TAURI__ when it starts. When the browser refuses localStorage the shim is installed anyway, over a storage that
   fails with the browser's own reason, so every chat command says why in words and nothing is saved or lost silently. A real __TAURI__ (the desktop app
   loading this file by mistake) is left alone. */

import { createWebStore } from "./store.js";
import { createShim, installShim } from "./shim.js";
import { MAX_BACKUP_BYTES, backupFileName, makeBackup, parseBackup, addedMessage, countWords, tooLarge } from "./backup.js";

function blockedStorage(e) {
  var why = e && typeof e.message === "string" && e.message !== "" ? e.message : String(e);
  function fail() { throw new Error(why); }
  return { getItem: fail, setItem: fail, removeItem: fail };
}

/* What only the desktop app can do: voice in and out, Live, tool permissions and the activity log of tools. In the browser version these answer with a refusal
   (web/shim.js) or have nothing to show, so they are hidden instead of left to fail. A heading is hidden together with the box under it. */
export var DESKTOP_ONLY_BUTTONS = ["mic", "live"];
export var DESKTOP_ONLY_BOXES = ["voiceBox", "memoryBox", "permBox", "setupBox", "actionLog", "chatBackupBox"];

export function hideDesktopOnly(doc) {
  function hide(el) { if (el && el.style) el.style.display = "none"; }
  DESKTOP_ONLY_BUTTONS.forEach(function (id) { hide(doc.getElementById(id)); });
  DESKTOP_ONLY_BOXES.forEach(function (id) {
    var box = doc.getElementById(id);
    if (!box) return;
    var heading = box.previousElementSibling;
    if (heading && heading.tagName === "H3") hide(heading);
    hide(box);
  });
}

/* The start screen of the desktop page offers analysing an app with REA and running a test. The browser version can only chat (see WEB_SYSTEM_PROMPT in
   web/chat.js), so its start screen says so and its three chips are things a chat can do. A chip sends its own text when clicked, so changing the text changes
   what it sends. */
export var WEB_WELCOME = {
  text: "This is the browser version of Escanor: a chat with Gemini or Claude. Analyzing apps, running tests, tools, voice and Live need the desktop app.",
  chips: ["What can you do in this browser version?", "Explain how source code becomes a running app", "Help me plan a small project"]
};

export function showWebWelcome(doc) {
  var paragraph = typeof doc.querySelector === "function" ? doc.querySelector(".hero p") : null;
  if (paragraph) paragraph.textContent = WEB_WELCOME.text;
  var chips = typeof doc.querySelectorAll === "function" ? doc.querySelectorAll("#chips .chip") : [];
  for (var i = 0; i < chips.length && i < WEB_WELCOME.chips.length; i++) chips[i].textContent = WEB_WELCOME.chips[i];
}

/* Hands `text` to the browser as a file to download. */
export function downloadFile(doc, win, name, text, type) {
  var url = win.URL.createObjectURL(new win.Blob([text], { type: type })), link = doc.createElement("a");
  link.setAttribute("href", url);
  link.setAttribute("download", name);
  doc.body.appendChild(link);
  link.click();
  link.remove();
  win.setTimeout(function () { win.URL.revokeObjectURL(url); }, 10000);
}

/* Chat backup (p136): the browser keeps the chats only in its own storage, so Settings gets a box to download them as a file and to restore such a file as
   new chats. It is added here and not in src/index.html, so the desktop window does not change. Nothing from a file is ever shown as HTML or run. */
export function addBackupBox(doc, win, store, opts) {
  var card = typeof doc.querySelector === "function" ? doc.querySelector(".settings-card") : null;
  if (!card) return null;
  var existing = doc.getElementById("backupBox");
  if (existing) return existing;
  var now = (opts && opts.now) || function () { return new Date(); };

  function node(tag, cls, content) {
    var n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (content !== undefined) n.textContent = content;
    return n;
  }
  function button(cls, label) { var b = node("button", cls, label); b.setAttribute("type", "button"); return b; }
  function why(e) {
    var words = e && typeof e.message === "string" && e.message !== "" ? e.message : String(e);
    return /[.!?]$/.test(words) ? words : words + ".";
  }

  var box = node("div", "keypanel");
  box.setAttribute("id", "backupBox");
  var row = node("div", "kp-row"), download = button("kp-save", "Download chats"), restore = button("kp-remove", "Restore chats");
  var input = node("input"), status = node("div", "kp-hint"), reload = null;
  input.setAttribute("type", "file");
  input.setAttribute("accept", ".json,application/json");
  input.style.display = "none";
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  row.appendChild(download);
  row.appendChild(restore);
  box.appendChild(node("div", "kp-hint", "Your chats are saved only in this browser. Download them to keep a copy."));
  box.appendChild(row);
  box.appendChild(input);
  box.appendChild(status);
  card.appendChild(node("h3", "", "Chat backup"));
  card.appendChild(box);

  function say(words) {
    if (reload) { reload.remove(); reload = null; }
    status.textContent = words;
  }

  download.addEventListener("click", function () {
    try {
      var chats = store.exportChats();
      if (chats.length === 0) { say("There are no chats to download yet."); return; }
      var text = makeBackup(chats);
      /* a file that Restore would refuse is not a backup, so it is read back before it is offered */
      try { parseBackup(text); } catch (e) { throw new Error("Restore would refuse this file. " + why(e)); }
      var name = backupFileName(now());
      downloadFile(doc, win, name, text, "application/json");
      say("Download started: " + name + " (" + countWords(chats) + ").");
    } catch (e) { say("No backup was made: " + why(e)); }
  });

  restore.addEventListener("click", function () { input.click(); });

  input.addEventListener("change", async function () {
    var file = input.files && input.files[0];
    if (!file) return;
    input.value = ""; /* so that choosing the same file again is a change again */
    try {
      if (file.size > MAX_BACKUP_BYTES) throw new Error(tooLarge());
      var added = store.addChats(parseBackup(await file.text()).chats);
      say(addedMessage(added));
      if (added.chats > 0) {
        reload = button("kp-save", "Reload page");
        reload.addEventListener("click", function () { win.location.reload(); });
        box.appendChild(reload);
      }
    } catch (e) { say("Not restored: " + why(e) + " Nothing was changed."); }
  });

  return box;
}

/* A github.io address is shared by every page of one account, and so is the browser storage that holds the key (see SECURITY.md), so the page says so
   where the key is typed (p142). It goes after #keyBox, not into it: src/key-ui.js empties that box each time it draws the panel. */
export var KEY_NOTE = "Your key stays in this browser, but other pages on the same github.io address can share the browser's storage, so click Remove key when you are done.";

export function addKeyNote(doc) {
  var box = doc.getElementById("keyBox");
  if (!box || !box.parentNode) return null;
  var existing = doc.getElementById("keyNote");
  if (existing) return existing;
  var note = doc.createElement("div");
  note.className = "kp-hint";
  note.setAttribute("id", "keyNote");
  note.textContent = KEY_NOTE;
  box.parentNode.insertBefore(note, box.nextSibling);
  return note;
}

function adaptPage(doc, win, store) { hideDesktopOnly(doc); showWebWelcome(doc); addKeyNote(doc); addBackupBox(doc, win, store); }

function hideWhenReady(doc, win, store) {
  if (!doc || typeof doc.getElementById !== "function") return;
  if (doc.readyState === "loading" && typeof doc.addEventListener === "function") doc.addEventListener("DOMContentLoaded", function () { adaptPage(doc, win, store); });
  else adaptPage(doc, win, store);
}

export function boot(win) {
  if (win.__TAURI__ !== undefined && win.__TAURI__ !== null) return false;
  var storage;
  try {
    storage = win.localStorage;
    if (!storage) throw new Error("this browser has no local storage");
  } catch (e) { storage = blockedStorage(e); }
  var store = createWebStore({ storage: storage });
  hideWhenReady(win.document, win, store);
  return installShim(win, createShim({ store: store, download: function (name, text) { downloadFile(win.document, win, name, text, "text/markdown;charset=utf-8"); } }));
}

if (typeof window !== "undefined") boot(window);
