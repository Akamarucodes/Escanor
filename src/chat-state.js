/* Pure list logic for deleting a chat. No DOM, no Tauri: main.js passes in the current state and applies the result.
   Rules: the chat leaves the history and the open tabs; if it was the active chat, the tab on its left becomes active
   (the new first tab when it was the first one); if no tab is left, the remaining chat that pick(rest) returns opens
   (the newest one without pick); if no chat is left at all, needNew tells the caller to create an empty one. An id that is not in the list changes nothing.
   The input arrays and chat objects are never modified. */

export function afterDelete(chats, open, active, id, pick) {
  var known = chats.some(function (c) { return c.id === id; });
  if (!known) {
    return { chats: chats.slice(), open: open.slice(), active: active, needNew: false };
  }
  var rest = chats.filter(function (c) { return c.id !== id; });
  var idx = open.indexOf(id);
  var tabs = open.filter(function (t) { return t !== id; });
  var next = active;
  if (active === id) {
    next = tabs.length ? tabs[Math.max(0, idx - 1)] : null;
  }
  if (!tabs.length && rest.length) {
    next = (pick ? pick(rest) : rest[0]).id;
    tabs = [next];
  }
  if (!rest.length) {
    return { chats: [], open: [], active: null, needNew: true };
  }
  return { chats: rest, open: tabs, active: next, needNew: false };
}

/* History by day (P234): the heading a chat last written in at `at` (milliseconds) stands under, when it is `now`. */
export function dayLabel(at, now) {
  if (!(typeof at === "number" && at > 0)) return "Older";
  function midnight(back) { var d = new Date(now); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - back); return d.getTime(); }
  if (at >= midnight(0)) return "Today";
  if (at >= midnight(1)) return "Yesterday";
  if (at >= midnight(7)) return "Previous 7 days";
  if (at >= midnight(30)) return "Previous 30 days";
  return "Older";
}
