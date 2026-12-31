/* Chat list controller (P60): the chats, the tabs that are open, the one that is active, the history list on the left and the
   tab bar on top, kept out of main.js so it can be tested. It remembers which history row is asking "Delete this chat?" and it
   talks to the app to load, create, delete, rename and remember the open tabs. How a chat's messages are drawn stays in main.js
   (renderMessages), and so does the choice between the chat view and the Skills map (setView). Everything it needs comes in as
   an argument:
     invoke(command, args)  talks to the app; log(message, error) reports a failure; setStatus(text) writes the status line
     doc, history, tabbar   the page's document, the history list (#history) and the tab bar (#tabbar)
     busy(), setBusy(on)    the shared lock: while a reply (or a new chat) is being made, chats cannot be opened, closed, created or deleted
     view()                 "chat" or "map": only in the chat view is a chat marked as the current one
     setView(name)          shows the chat view or the Skills map and redraws the history list and the tabs with renderRail() and renderTabs()
                            (openChat and newChat rely on that redraw); renderMessages() draws the active chat's messages
     closeRail()            closes the sidebar in a narrow window once a history row has been picked
     focusInput()           puts the cursor in the message box after a new chat
     stopSpeech()           stops a reply being read aloud: called when another chat takes the screen, or the one on it is deleted (P200)
     now()                  optional: the time in ms, used to tell a double click (P224: it renames the chat, and so does F2 on its row)
     search                 optional: the "Search chats" box. While it holds words the history list shows only the chats whose title, typed messages
                            or replies hold them (P214); the text inside attached files is not searched. Escape empties it, and so does a new chat.
   What it hands back: load(), startFresh() (P63/P64: called once after load(), the app starts in a new empty chat and only its tab is open), current() (the active chat
   or undefined), openChat(id), closeTab(id), newChat(), autoTitle(chat, text), polishTitle(chat), renderRail(), renderTabs(), isConfirming(), cancelConfirm()
   searchAgain() (P215: call it when messages were added or taken back) and state() (the live lists, for tests: read only). */

import { afterDelete, dayLabel } from "./chat-state.js";
import { startupFailure, newChatFailure } from "./failure.js";
import { splitMessage } from "./attach.js";
import { draftTitle, cleanTitle, firstChars, isSmallTalk, tidyTitle, oneLine, SHORT_CHAT, TITLE_TEXT_CHARS } from "./title.js";

export function createChats(o) {
  var chats = [];
  var open = [];
  var active = null;
  var confirming = null; /* id of the chat whose history row currently asks "Delete this chat?" */
  var editing = null, typed = "", opened = ""; /* id of the chat whose history row is a name box, what is in it, and what was in it when it opened */
  var drawing = false; /* the list is being drawn: the box loses the cursor because it is replaced, not because the person left it */
  var picked = { id: null, at: 0 }; /* the last mouse click on a row */
  var now = o.now || function () { return Date.now(); };

  var query = ""; /* what is searched for, lower case; "" shows every chat */
  var drawn = [], drawnDays = []; /* the chats the history rows stand for, in row order, and the day headings on those rows */
  var looked = new WeakSet(), seen = new WeakSet(); /* the chats and the messages that were here at an earlier look (P234, P236) */

  function holds(text) { return String(text || "").toLowerCase().indexOf(query) >= 0; }
  function matches(c) { return holds(c.title) || c.msgs.some(function (m) { return holds(m.r === "u" ? splitMessage(m.t).text : m.t); }); }
  /* P234: a chat that gained a message since it was last looked at was written in now; the app keeps the same time when it saves the message.
     P236: messages taken out, or put back as they were when a Retry fails, are not new: the app saved nothing and kept the old time */
  function note(c) {
    var added = false;
    for (var i = c.msgs.length - 1; i >= 0 && !seen.has(c.msgs[i]); i--) { seen.add(c.msgs[i]); added = true; }
    var again = looked.has(c);
    looked.add(c);
    return added && again;
  }
  function stamp() { chats.forEach(function (c) { if (note(c)) c.at = now(); }); }
  /* the newest chat, while empty, is the one being started (New chat and the start of the app open it again), so it counts as today */
  function usedAt(c, time, newest) { return !c.msgs.length && c === (newest || chats[0]) ? time : c.at || 0; }
  /* list, sorted in place with the chat used last first; newest is the chat made last (of all chats unless another is named) */
  function byUse(list, newest) {
    stamp();
    var time = now();
    return list.sort(function (a, b) { return usedAt(b, time, newest) - usedAt(a, time, newest); });
  }
  /* the chats the history list shows, the one used last first: its rows are numbered by this list, not by all the chats (chats keeps the order they were made in) */
  function shown() { return byUse(query ? chats.filter(matches) : chats.slice()); }
  /* for each row the heading it opens, or "" when it is of the same day as the row above */
  function dayMarks(list) {
    var time = now(), last = "";
    return list.map(function (c) { var day = dayLabel(usedAt(c, time), time); if (day === last) return ""; last = day; return day; });
  }
  function clearSearch() { query = ""; if (o.search) o.search.value = ""; }

  if (o.search) {
    clearSearch(); /* a page that was loaded again may still show the old words */
    o.search.addEventListener("input", function () {
      query = o.search.value.trim().toLowerCase();
      confirming = null; /* its row may be gone from the list */
      renderRail();
    });
    o.search.addEventListener("keydown", function (ev) {
      if (ev.key !== "Escape" || composing(ev) || !o.search.value) return;
      ev.preventDefault();
      ev.stopPropagation(); /* the page's own Escape is not meant */
      clearSearch(); renderRail();
    });
  }

  /* WebKit can send the Enter or Escape that ends an IME composition after it has ended: isComposing false, keyCode 229 (see composer.js) */
  function composing(ev) { return ev.isComposing === true || ev.keyCode === 229; }

  function byId(id) { for (var i = 0; i < chats.length; i++) if (chats[i].id === id) return chats[i]; }
  function current() { return byId(active); }
  function persistTabs() { o.invoke("set_tabs", { open: open, active: active }).catch(function (e) { o.log("set_tabs failed", e); }); }

  function renderRail() {
    var ul = o.history, box = null;
    var list = shown();
    drawn = list.slice();
    drawnDays = dayMarks(list);
    if (editing !== null && !list.some(function (c) { return c.id === editing; })) editing = null;
    drawing = true;
    ul.textContent = "";
    if (query && !list.length) {
      var none = o.doc.createElement("li"); none.className = "hist-none"; none.textContent = "No chats match"; ul.appendChild(none);
      drawing = false;
      return;
    }
    list.forEach(function (c, i) {
      var li = o.doc.createElement("li"); li.className = "hist-row";
      if (drawnDays[i]) li.setAttribute("data-day", drawnDays[i]);
      if (confirming === c.id) {
        var q = o.doc.createElement("div"); q.className = "hist-confirm";
        var msg = o.doc.createElement("span"); msg.textContent = "Delete this chat?";
        var yes = o.doc.createElement("button"); yes.type = "button"; yes.className = "hist-confirm-yes"; yes.textContent = "Delete";
        var no = o.doc.createElement("button"); no.type = "button"; no.className = "hist-confirm-no"; no.textContent = "Cancel";
        yes.addEventListener("click", function () { confirming = null; deleteChat(c.id); });
        no.addEventListener("click", function () { confirming = null; renderRail(); focusRow(list.indexOf(c), "del"); });
        q.appendChild(msg); q.appendChild(yes); q.appendChild(no); li.appendChild(q); ul.appendChild(li);
        return;
      }
      if (editing === c.id) { box = nameBox(li, c); li.appendChild(box); ul.appendChild(li); return; }
      fillRow(li, c); ul.appendChild(li);
    });
    drawing = false;
    if (box) box.focus();
  }

  function fillRow(li, c) {
    var b = o.doc.createElement("button");
    b.type = "button"; b.textContent = c.title; b.title = "Double-click to rename"; if (c.id === active && o.view() === "chat") b.setAttribute("aria-current", "true");
    /* P170: the row is redrawn when its chat opens, so after Enter or Space (a click with detail 0) the cursor would fall to the page. It goes to the
       message box. A mouse click or a tap leaves it alone, so that no on-screen keyboard appears.
       P224: the double click is told here from the time between two clicks, because opening the chat replaces the row between them. */
    b.addEventListener("click", function (ev) {
      if (ev.detail !== 0) {
        var at = now();
        if (picked.id === c.id && at - picked.at < 500) { picked = { id: null, at: 0 }; startRename(c.id); return; }
        picked = { id: c.id, at: at };
      }
      openChat(c.id); o.closeRail(); if (ev.detail === 0 && !o.busy()) o.focusInput();
    });
    b.addEventListener("keydown", function (ev) { if (ev.key === "F2") { ev.preventDefault(); startRename(c.id); } });
    var d = o.doc.createElement("button"); d.type = "button"; d.className = "hist-del"; d.textContent = "×";
    d.setAttribute("aria-label", "Delete " + c.title);
    d.addEventListener("click", function (ev) { ev.stopPropagation(); if (o.busy()) return; confirming = c.id; renderRail(); focusRow(shown().indexOf(c), "no"); });
    /* P233: in a narrow window the first tap closes the sidebar, so a second click cannot be made: this button renames there (styles.css shows it only then) */
    var r = o.doc.createElement("button"); r.type = "button"; r.className = "hist-ren"; r.textContent = "✎";
    r.setAttribute("aria-label", "Rename " + c.title);
    r.addEventListener("click", function (ev) { ev.stopPropagation(); startRename(c.id); });
    li.chatId = c.id; li.appendChild(b); li.appendChild(d); li.appendChild(r);
  }

  /* P224: the name box of a row. Enter or leaving it saves, Escape does not. */
  function nameBox(li, c) {
    var f = o.doc.createElement("input"); f.type = "text"; f.className = "hist-rename"; f.value = typed; f.maxLength = 60;
    f.setAttribute("aria-label", "Chat name");
    f.addEventListener("input", function () { typed = f.value; });
    f.addEventListener("keydown", function (ev) {
      if (composing(ev) || (ev.key !== "Enter" && ev.key !== "Escape")) return;
      ev.preventDefault();
      ev.stopPropagation(); /* the page's own Escape is not meant */
      endRename(li, c, ev.key === "Enter", true);
    });
    f.addEventListener("blur", function () { if (!drawing) endRename(li, c, true, false); });
    return f;
  }

  function startRename(id) {
    confirming = null; editing = id; typed = opened = byId(id).title;
    renderRail();
    var row = o.history.children[shown().indexOf(byId(id))], f = row && row.children[0];
    if (f && f.select) f.select();
  }

  /* only this row is drawn again: the click that took the cursor away from the box still finds the row it was made on */
  function endRename(li, c, save, byKey) {
    if (editing !== c.id) return;
    editing = null;
    var name = oneLine(typed);
    /* a box that was not changed saves nothing: a suggested title may have arrived while it was open (P228) */
    if (save && typed !== opened && name && name !== c.title && byId(c.id) === c) {
      c.title = name; delete c.ask;
      retitle(o.tabbar.querySelectorAll(".tab"), c);
      saveTitle(c, true);
    }
    li.textContent = ""; fillRow(li, c);
    if (byKey && li.children[0].focus) li.children[0].focus();
  }

  /* the buttons of a row: the chat, its x and its rename button, or Delete and Cancel while it asks */
  function rowButtons(li) { return li.children[0].className === "hist-confirm" ? [li.children[0].children[1], li.children[0].children[2]] : [li.children[0], li.children[1], li.children[2]]; }

  /* P215: called when messages were added or taken back. The list is drawn again only when it would look different: other chats match the search, the chat
     written in moves up (P234), or a heading changed (the day turned over). The keyboard cursor stays on the button it was on, or goes to the search box
     when that chat left the list. */
  function searchAgain() {
    var list = shown(), days = dayMarks(list);
    if (list.length === drawn.length && list.every(function (c, i) { return c === drawn[i] && days[i] === drawnDays[i]; })) return;
    var a = o.doc.activeElement, held = null, which = -1;
    drawn.forEach(function (c, i) { var k = rowButtons(o.history.children[i]).indexOf(a); if (k >= 0) { held = c; which = k; } });
    if (confirming !== null && list.indexOf(byId(confirming)) < 0) confirming = null;
    renderRail();
    if (!held) return;
    var at = drawn.indexOf(held);
    var el = at < 0 ? o.search : rowButtons(o.history.children[at])[which];
    if (el && el.focus) el.focus();
  }

  function deleteChat(id) {
    /* nothing is deleted while a reply is being made; the row that asked is drawn normally again so that its Delete button does not look dead */
    var at = shown().indexOf(byId(id));
    if (o.busy()) { renderRail(); focusRow(at, "del"); return; }
    o.invoke("delete_chat", { id: id }).then(function (found) {
      if (id === active) o.stopSpeech();
      /* p247: with no tab left, the chat that History will list first opens (a search does not narrow the choice) */
      var r = afterDelete(chats, open, active, id, function (rest) { return byUse(rest.slice(), rest[0])[0]; });
      chats = r.chats; open = r.open; active = r.active;
      if (r.needNew) { renderRail(); renderTabs(); return newChat(); }
      refresh(); persistTabs(); focusRow(at, "row");
    }).catch(function (e) { o.log("delete_chat failed", e); renderRail(); focusRow(at, "del"); });
  }

  /* P66: the button that was used in a history row (the x, Delete or Cancel) is removed when the row is redrawn, so the keyboard cursor would fall to
     the page. It goes to Cancel when the row asks "Delete this chat?", to the row's x after Cancel, a refused delete or a delete during an answer, and to
     the row that took the deleted one's place (the new last row if it was the last). It only moves when the cursor really was lost, so it never takes
     the cursor from the message box or anywhere else the person has moved it to meanwhile. */
  function focusRow(index, which) {
    var a = o.doc.activeElement;
    if (a && a !== o.doc.body) return;
    if (query && !drawn.length) { o.search.focus(); return; } /* P215: no row is left to take the cursor */
    var li = o.history.children[Math.max(0, Math.min(index, o.history.children.length - 1))];
    var el = !li ? null : which === "no" ? li.children[0].children[2] : which === "del" ? li.children[1] : li.children[0];
    if (el && el.focus) el.focus();
  }

  function renderTabs() {
    var bar = o.tabbar;
    Array.prototype.slice.call(bar.querySelectorAll(".tab,.plus")).forEach(function (n) { n.remove(); });
    open.forEach(function (id) {
      var c = byId(id), tab = o.doc.createElement("div");
      tab.className = "tab"; tab.setAttribute("role", "tab"); tab.tabIndex = 0;
      tab.setAttribute("aria-selected", id === active && o.view() === "chat" ? "true" : "false");
      var s = o.doc.createElement("span"); s.className = "t"; s.textContent = c.title;
      var x = o.doc.createElement("button"); x.className = "x"; x.type = "button"; x.setAttribute("aria-label", "Close " + c.title); x.textContent = "×";
      x.addEventListener("click", function (ev) { ev.stopPropagation(); closeTab(id); });
      tab.chatId = id; tab.appendChild(s); tab.appendChild(x);
      tab.addEventListener("click", function () { openChat(id); });
      /* only a key pressed on the tab itself opens it; a key pressed on the x inside it is left to the button, which closes the tab */
      tab.addEventListener("keydown", function (ev) { if (ev.target !== tab) return; if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); openChat(id); focusTab(open.indexOf(id)); } });
      bar.appendChild(tab);
    });
    var p = o.doc.createElement("button"); p.className = "plus"; p.type = "button"; p.setAttribute("aria-label", "New tab"); p.textContent = "+";
    p.addEventListener("click", newChat); bar.appendChild(p);
  }

  function refresh() { renderRail(); renderTabs(); o.renderMessages(); }

  function openChat(id) { if (o.busy()) return; if (id !== active) o.stopSpeech(); if (open.indexOf(id) < 0) open.push(id); active = id; persistTabs(); o.setView("chat"); o.renderMessages(); }

  function closeTab(id) {
    if (o.busy()) return;
    var i = open.indexOf(id); open.splice(i, 1);
    if (!open.length) { newChat(); return; }
    var activeClosed = active === id;
    if (activeClosed) { o.stopSpeech(); active = open[Math.max(0, i - 1)]; }
    refresh(); persistTabs();
    focusTab(activeClosed ? open.indexOf(active) : Math.min(i, open.length - 1));
  }

  /* The tabs are drawn again after one is opened or closed, so the keyboard cursor would fall to the page.
     P65: after closing, it goes to the tab of the chat that is now showing when the active tab was closed, otherwise to the tab that took the
     closed one's place (the new last tab if it was the last). P170: after Enter or Space on a tab, it stays on that chat's tab. */
  function focusTab(index) {
    var el = o.tabbar.querySelectorAll(".tab")[index];
    if (el) el.focus();
  }

  /* onlyTab (P64, used by startFresh only): the new chat's tab is the only open one, instead of one more next to the others */
  function makeChat(onlyTab) {
    if (o.busy()) return;
    o.setBusy(true);
    return o.invoke("create_chat", { title: "New chat" }).then(function (id) {
      o.stopSpeech();
      var c = { id: id, title: "New chat", msgs: [] }; note(c); chats.unshift(c); if (onlyTab) open = [c.id]; else open.push(c.id); active = c.id;
      o.setBusy(false); clearSearch(); persistTabs(); o.setView("chat"); o.renderMessages(); o.focusInput();
    }).catch(function (e) { o.setBusy(false); o.log("create_chat failed", e); o.setStatus(newChatFailure(e)); });
  }
  /* New chat: the + tab and the button. P220: while the newest chat is still empty it is opened again, so empty chats do not pile up. The + button
     passes its click event: it must not be taken for onlyTab. */
  function newChat() {
    if (o.busy()) return;
    var newest = chats[0];
    if (!newest || newest.msgs.length) return makeChat(false);
    if (newest.id !== active) o.stopSpeech();
    if (open.indexOf(newest.id) < 0) open.push(newest.id);
    active = newest.id;
    clearSearch(); persistTabs(); o.setView("chat"); o.renderMessages(); o.focusInput();
  }

  /* byHand (P233): the person typed this name. The browser version then renames that very chat; a name the app made itself stays with what this tab
     has seen (web/shim.js). The desktop app takes no notice of it. */
  function saveTitle(c, byHand) {
    var args = { id: c.id, title: c.title };
    if (byHand) args.byHand = true;
    o.invoke("rename_chat", args).catch(function (e) { o.log("rename_chat failed", e); });
  }

  /* the first message that says something names a chat (title.js draftTitle); polishTitle may improve the name later. A greeting only gives "Short chat" (P223). */
  function autoTitle(c, text) {
    if (c.title !== "New chat" && c.title !== SHORT_CHAT) return;
    if (isSmallTalk(text)) {
      if (c.title === SHORT_CHAT) return;
      c.title = SHORT_CHAT; renderRail(); renderTabs(); saveTitle(c);
      return;
    }
    c.title = draftTitle(text) || text;
    c.ask = { text: firstChars(text, TITLE_TEXT_CHARS), was: c.title };
    renderRail(); renderTabs();
    saveTitle(c);
  }

  /* P219: after the first reply, asks the model once for a short title. The chat keeps its name when the request fails, the answer is no title, or the chat
     was deleted or renamed meanwhile. The row and the tab are changed where they stand, so a question being asked and the keyboard cursor stay. */
  function polishTitle(c) {
    var ask = c.ask;
    if (!ask) return;
    delete c.ask;
    new Promise(function (resolve) { resolve(o.invoke("suggest_title", { text: ask.text })); }).then(function (raw) {
      var title = cleanTitle(raw);
      if (!title || title === c.title || c.title !== ask.was || byId(c.id) !== c) return;
      c.title = title;
      retitle(o.history.children, c);
      retitle(o.tabbar.querySelectorAll(".tab"), c);
      searchAgain(); /* P215: the new title may match, or no longer match, what is searched for */
      saveTitle(c);
    }).catch(function (e) { o.log("suggest_title failed", e); });
  }

  /* writes the new title on the row or tab of chat c: its first child shows the title, its second closes or deletes */
  function retitle(items, c) {
    Array.prototype.forEach.call(items, function (item) {
      if (item.chatId !== c.id) return;
      var name = item.children[0], button = item.children[1];
      name.textContent = c.title;
      button.setAttribute("aria-label", button.getAttribute("aria-label").split(" ")[0] + " " + c.title);
      if (item.children[2]) item.children[2].setAttribute("aria-label", "Rename " + c.title); /* a history row; a tab has two parts */
    });
  }

  /* P223: names made from a greeting, or cut in the middle of a word, are made again from what was asked (title.js tidyTitle) */
  function tidyTitles() {
    chats.forEach(function (c) {
      var name = tidyTitle(c.title, c.msgs.filter(function (m) { return m.r === "u"; }).map(function (m) { return splitMessage(m.t).text; }));
      if (name) { c.title = name; saveTitle(c); }
    });
  }

  /* at start: the saved chats and tabs; with no chat at all a new one is made */
  function load() {
    return o.invoke("load_state").then(function (st) {
      chats = st.chats;
      chats.forEach(note);
      open = st.open.filter(function (id) { return !!byId(id); });
      active = st.active;
      if (!byId(active)) active = open.length ? open[open.length - 1] : null;
      if (!chats.length) return newChat();
      if (!open.length) { open.push(chats[0].id); active = chats[0].id; }
      tidyTitles(); persistTabs(); refresh();
    }).catch(function (e) { o.log("load_state failed", e); o.setStatus(startupFailure(e)); });
  }

  /* P63: the app starts in a new, empty chat, like a normal AI app. Called once after load(). P64: like ChatGPT and Claude it then shows only
     that chat: the tabs that load() restored are closed, the chats themselves stay in the history list, so tabs do not pile up from one
     launch to the next (tabs opened later stay). A newest chat that is still empty is reused instead of making another, so empty chats do
     not pile up; either way the cursor ends up in the message box. If the new chat cannot be made the restored state is left as it was and
     the failure is shown. */
  function startFresh() {
    if (o.busy() || !chats.length) return;
    var newest = chats[0];
    if (newest.msgs.length) return makeChat(true);
    if (active === newest.id && open.length === 1 && open[0] === newest.id) { o.focusInput(); return; }
    open = [newest.id]; active = newest.id; persistTabs(); o.setView("chat"); o.renderMessages(); o.focusInput();
  }

  /* P236: a day may have passed while the window was in the background: the headings are drawn again when it is used again */
  var win = o.doc.defaultView;
  if (win && win.addEventListener) win.addEventListener("focus", searchAgain);

  return {
    load: load, startFresh: startFresh, current: current, openChat: openChat, closeTab: closeTab, newChat: newChat, autoTitle: autoTitle, polishTitle: polishTitle,
    renderRail: renderRail, renderTabs: renderTabs, searchAgain: searchAgain,
    isConfirming: function () { return confirming !== null; },
    cancelConfirm: function () { var at = shown().indexOf(byId(confirming)); confirming = null; renderRail(); if (at >= 0) focusRow(at, "del"); },
    state: function () { return { chats: chats, open: open, active: active, confirming: confirming }; }
  };
}
