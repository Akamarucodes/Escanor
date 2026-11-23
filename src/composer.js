/* Composer (P47): which key press in the message box sends the message. No imports, no page access, so it can be tested alone.

   Enter sends, Shift+Enter makes a new line. The Enter that only confirms an IME composition (Hindi, Japanese, Chinese or
   Korean keyboards) must not send: it arrives with isComposing true, and in Safari/WebKit (what Tauri uses on macOS) it can
   come just after compositionend with isComposing false and keyCode 229. Both are treated as "still composing". */
export function isSendKey(ev) {
  if (!ev || ev.key !== "Enter" || ev.shiftKey) return false;
  if (ev.isComposing === true || ev.keyCode === 229) return false;
  return true;
}
