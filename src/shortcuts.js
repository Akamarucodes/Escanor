/* Keyboard shortcuts (P225): Command+N starts a new chat and Command+K goes to "Search chats"; away from a Mac the key is Ctrl. On a Mac, Ctrl+N and
   Ctrl+K keep their meaning in a text box. No imports, so it can be tested alone.
   P237: Escape stops the answer that is being made, as the Stop button does, unless the key is meant for something else.
   bindShortcuts({ doc, mac, blocked(), newChat(), search(), escapeTaken(), stop() }): blocked() is true while a dialog is open; escapeTaken() is true
   while something on the page waits for Escape or for an answer; stop() presses Stop and answers false when there is nothing to stop. In a web browser Command+N belongs to the
   browser (it opens a window) and never reaches the page. A Latin layout is read by its letter (Dvorak), another alphabet by the key's place. */

/* a text box other than the message box: its Escape is its own (empty the search, leave the name box, cancel the edit) */
function otherTextBox(el) { return !!el && el.id !== "input" && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable === true); }

export function bindShortcuts(o) {
  /* seen on the way down, so the page's own handlers have not yet closed what the key was meant for */
  o.doc.addEventListener("keydown", function (ev) {
    if (ev.key !== "Escape" || ev.repeat || ev.defaultPrevented || ev.metaKey || ev.ctrlKey || ev.altKey || ev.shiftKey) return;
    if (ev.isComposing || ev.keyCode === 229) return; /* it ends a half typed word of an input method (see composer.js) */
    if (o.blocked() || otherTextBox(ev.target) || o.escapeTaken()) return;
    if (o.stop()) ev.preventDefault(); /* used up: it must not also leave a full screen window */
  }, true);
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
