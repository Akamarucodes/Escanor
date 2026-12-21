/* Boot for the web version (P85a). The page loads this before src/main.js: it makes the store over the browser's localStorage and installs the shim, so
   the window code finds "the app" at window.__TAURI__ when it starts. When the browser refuses localStorage the shim is installed anyway, over a storage that
   fails with the browser's own reason, so every chat command says why in words and nothing is saved or lost silently. A real __TAURI__ (the desktop app
   loading this file by mistake) is left alone. */

import { createWebStore } from "./store.js";
import { createShim, installShim } from "./shim.js";

function blockedStorage(e) {
  var why = e && typeof e.message === "string" && e.message !== "" ? e.message : String(e);
  function fail() { throw new Error(why); }
  return { getItem: fail, setItem: fail, removeItem: fail };
}

/* What only the desktop app can do: voice in and out, Live, tool permissions and the activity log of tools. In the browser version these answer with a refusal
   (web/shim.js) or have nothing to show, so they are hidden instead of left to fail. A heading is hidden together with the box under it. */
export var DESKTOP_ONLY_BUTTONS = ["mic", "handsfree", "live"];
export var DESKTOP_ONLY_BOXES = ["voiceBox", "permBox", "setupBox", "actionLog"];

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

/* p136, RED stage: not built yet. */
export function addBackupBox() { return null; }

function adaptPage(doc) { hideDesktopOnly(doc); showWebWelcome(doc); }

function hideWhenReady(doc) {
  if (!doc || typeof doc.getElementById !== "function") return;
  if (doc.readyState === "loading" && typeof doc.addEventListener === "function") doc.addEventListener("DOMContentLoaded", function () { adaptPage(doc); });
  else adaptPage(doc);
}

export function boot(win) {
  if (win.__TAURI__ !== undefined && win.__TAURI__ !== null) return false;
  hideWhenReady(win.document);
  var storage;
  try {
    storage = win.localStorage;
    if (!storage) throw new Error("this browser has no local storage");
  } catch (e) { storage = blockedStorage(e); }
  return installShim(win, createShim({ store: createWebStore({ storage: storage }) }));
}

if (typeof window !== "undefined") boot(window);
