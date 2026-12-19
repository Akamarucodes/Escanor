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

export function boot(win) {
  if (win.__TAURI__ !== undefined && win.__TAURI__ !== null) return false;
  var storage;
  try {
    storage = win.localStorage;
    if (!storage) throw new Error("this browser has no local storage");
  } catch (e) { storage = blockedStorage(e); }
  return installShim(win, createShim({ store: createWebStore({ storage: storage }) }));
}

if (typeof window !== "undefined") boot(window);
