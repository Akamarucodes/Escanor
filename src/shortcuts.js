/* Keyboard shortcuts (P225): Command+N starts a new chat and Command+K goes to "Search chats"; away from a Mac the key is Ctrl. On a Mac, Ctrl+N and
   Ctrl+K keep their meaning in a text box. No imports, so it can be tested alone.
   bindShortcuts({ doc, mac, blocked(), newChat(), search() }): blocked() is true while a dialog is open. In a web browser Command+N belongs to the
   browser (it opens a window) and never reaches the page. A Latin layout is read by its letter (Dvorak), another alphabet by the key's place. */

export function bindShortcuts(o) {
  o.doc.addEventListener("keydown", function (ev) {
    var main = o.mac ? ev.metaKey && !ev.ctrlKey : ev.ctrlKey && !ev.metaKey;
    if (!main || ev.shiftKey || ev.altKey || ev.repeat || ev.isComposing || ev.defaultPrevented || o.blocked()) return;
    var key = String(ev.key).toLowerCase();
    /* P229: a layout with another alphabet (Russian, Hindi, Greek, Hebrew ...) types its own letter here, so the key is told by its place */
    if (/^[\p{L}\p{M}]$/u.test(key) && !/\p{Script=Latin}/u.test(key)) key = ev.code === "KeyN" ? "n" : ev.code === "KeyK" ? "k" : key;
    if (key !== "n" && key !== "k") return;
    ev.preventDefault();
    if (key === "n") o.newChat(); else o.search();
  });
}
