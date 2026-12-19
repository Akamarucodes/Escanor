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

function hideWhenReady(doc) {
  if (!doc || typeof doc.getElementById !== "function") return;
  if (doc.readyState === "loading" && typeof doc.addEventListener === "function") doc.addEventListener("DOMContentLoaded", function () { hideDesktopOnly(doc); });
  else hideDesktopOnly(doc);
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
