/* Pure list logic for deleting a chat. No DOM, no Tauri: main.js passes in the current state and applies the result.
   Rules: the chat leaves the history and the open tabs; if it was the active chat, the tab on its left becomes active
   (the new first tab when it was the first one); if no tab is left, the newest remaining chat opens; if no chat is
   left at all, needNew tells the caller to create an empty one. An id that is not in the list changes nothing.
   The input arrays and chat objects are never modified. */

export function afterDelete(chats, open, active, id) {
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
    tabs = [rest[0].id];
    next = rest[0].id;
  }
  if (!rest.length) {
    return { chats: [], open: [], active: null, needNew: true };
  }
  return { chats: rest, open: tabs, active: next, needNew: false };
}

/* Following a reply as it arrives (P235): returns follow(force), which shows the end of `box`. */
export function followScroll(box) {
  var follows = true, last = 0;
  /* Only the reader moves the place up, so that ends the following; new text grows the box and moves nothing. The bounce of a trackpad past
     the end also goes up, but stays at the end. It begins again near the end, when the reader went down there. */
  function look() {
    var top = box.scrollTop, gap = box.scrollHeight - top - box.clientHeight;
    if (gap < 1) follows = true; else if (top < last) follows = false; else if (top > last && gap < 40) follows = true;
    last = top;
  }
  box.addEventListener("scroll", look);
  return function (force) {
    look(); /* the reader may have moved and the scroll event not come yet */
    if (force) follows = true;
    if (!follows) return;
    box.scrollTop = box.scrollHeight;
    last = box.scrollTop;
  };
}
