/* Drawing the chat's messages (P116), kept out of main.js so it can be tested. drawMessages(o) empties the message list and draws each
   message of the open chat, in order:
     a user message ("u") is one div (msg user). With no attachments it holds the text. With attachments it holds the typed text (att-text,
     only when there is some), the pictures that were sent in this session (img msg-img; pictures are not kept across a restart, so a restored
     message shows its chip only), and one row of chips (att-chip), pictures first, then files.
     any other message is a reply (msg bot): its step chips, its saved test results, the answer written by renderMarkdown (div md), the
     evidence card when the saved record has rows, and the note under a reply that was cut off (div cut-note).
   Everything a message says is put on the page as text (textContent or renderMarkdown), never as markup. What it needs comes in as an argument:
     doc, box, msgs        the page's element maker, the message list's element, the open chat's messages
     chipEl(label, done)   a step chip       testResultEl(view)   a test result box       evidenceEl(ev)   the evidence card
     renderMarkdown(el, text)   writes an answer's markdown into el
     actions                    { retry(), edit() }, or null: with them, a row of two buttons (Retry, Edit message) follows the last
                                message of a chat that has a question (P181); Retry is left out when more than one reply follows
                                the last question, as it would delete them all (P195)
     tools                      { copy(text) -> promise (false when it could not), retry(), edit() }, or nothing: with them, a row
                                of icon buttons follows each message and shows when the mouse or the keyboard is on it (P199):
                                Copy everywhere, and Edit message and Retry under the last question. The row with actions
                                above then has a Copy too, for the last reply, which gets no row of its own
   actions and tools may also have read(msg, replyBox) and reading() -> msg or null (P202): Read aloud then stands
   beside Copy under each reply with text, pressed on the one being read; actions.lastReply() names the reply for a row
   made without msgs. markReading(root, msg) moves the pressed state without redrawing.
   openEditor({ doc, box, msgs, isSendKey, send(text), cancel(), stale() }) turns the last question of the drawn list into a box holding
   its typed text, with Send and Cancel; Enter sends and Escape cancels. Attached files and pictures are not in the box; they are kept.
   drawMessages with keepEditor: true (a line saved by Live, P196) draws the list around an open box without taking it off the page,
   so its text and the cursor stay; if a newer question has come by then, Send calls stale() instead of send(), as an edit always
   changes the last question.
   A redraw keeps the elements of what has not changed where they are (P232), so that one more message does not build and lay out the whole
   chat again. A bubble is kept while its message is the same object with the same text, steps, card and pictures; a row of buttons while it
   would get the same buttons for the same text and functions. Anything else on the list, an open edit box's bubble when it is not to be
   kept included, is taken off.
   Scrolling and the "chatting" class stay with the caller. */

import { splitMessage, chipText } from "./attach.js";
import { messageParts } from "./tools-ui.js";

/* the text Copy gives for a message: a reply as written; for your own, the typed text without the attached files */
function copyableText(m) {
  if (m.r !== "u") return m.t;
  var parts = splitMessage(m.t);
  return parts.files.length || parts.images.length ? parts.text : m.t;
}

export function drawMessages(o) {
  var doc = o.doc, box = o.box, bubbles = new Map(), rows = new Map(), kept = null, want = [];
  /* what the last draw left on the page, by the message it was made from */
  Array.prototype.forEach.call(box.children, function (c) {
    if (c.editing) { if (o.keepEditor && o.msgs.indexOf(c.editing) >= 0) kept = c; }
    else if (c.bubbleOf) bubbles.set(c.bubbleOf.msg, c);
    else if (c.toolsOf) rows.set(c.toolsOf.msg, c);
  });
  var actions = o.actions && o.msgs.some(function (m) { return m.r === "u"; }) ? o.actions : null;
  var asked = lastQuestion(o.msgs), single = o.msgs.length - asked <= 2;
  o.msgs.forEach(function (m, i) {
    if (kept && m === kept.editing) { want.push(kept); return; }
    var old = bubbles.get(m);
    want.push(old && sameMessage(old.bubbleOf, m) ? old : bubble(o, m));
    /* the last reply has its actions in the row below, which is always shown */
    if (!o.tools || (actions && m.r !== "u" && i === o.msgs.length - 1)) return;
    /* everything a row of buttons depends on: the buttons it gets, the text Copy gives and whose functions it calls */
    var key = [m.r === "u" && i === asked, single, copyableText(m), !!o.tools.read].join("\n");
    var row = rows.get(m);
    if (row && row.toolsOf.key === key && row.toolsOf.tools === o.tools) markRow(row, o.tools);
    else {
      row = toolsRow(doc, o.tools, o.msgs, i);
      if (row) row.toolsOf = { msg: m, key: key, tools: o.tools };
    }
    if (row) want.push(row);
  });
  if (actions) want.push(actionRow(doc, actions, o.msgs));
  show(box, want);
}

/* one message as an element, with a note of what it was made from */
function bubble(o, m) {
  var doc = o.doc, el = doc.createElement("div");
  if (m.r === "u") {
    el.className = "msg user";
    var parts = splitMessage(m.t);
    if (!parts.files.length && !parts.images.length) el.textContent = m.t;
    else {
      if (parts.text) { var tx = doc.createElement("div"); tx.className = "att-text"; tx.textContent = parts.text; el.appendChild(tx); }
      (m.imgs || []).forEach(function (im) { var pic = doc.createElement("img"); pic.className = "msg-img"; pic.alt = im.name; pic.src = im.dataUrl; el.appendChild(pic); });
      var row = doc.createElement("div");
      parts.images.concat(parts.files).forEach(function (f) { var chip = doc.createElement("span"); chip.className = "att-chip"; var lab = doc.createElement("span"); lab.textContent = chipText(f) + (f.kind === "image" && !(m.imgs && m.imgs.length) ? " · not saved" : ""); chip.appendChild(lab); row.appendChild(chip); });
      el.appendChild(row);
    }
  }
  else {
    el.className = "msg bot";
    (m.steps || []).forEach(function (s) { el.appendChild(o.chipEl(s, true)); });
    var bits = messageParts(m.ev);
    bits.tests.forEach(function (tv) { el.appendChild(o.testResultEl(tv)); });
    var p = doc.createElement("div"); p.className = "md"; o.renderMarkdown(p, m.t); el.appendChild(p);
    if (bits.evidence) el.appendChild(o.evidenceEl(bits.evidence));
    if (bits.note) { var cn = doc.createElement("div"); cn.className = "cut-note"; cn.textContent = bits.note; el.appendChild(cn); }
  }
  el.bubbleOf = { msg: m, r: m.r, t: m.t, ev: m.ev, imgs: (m.imgs || []).length, steps: (m.steps || []).join("\n") };
  return el;
}

/* whether a message still says what its element was made from */
function sameMessage(made, m) {
  return made.r === m.r && made.t === m.t && made.ev === m.ev && made.imgs === (m.imgs || []).length && made.steps === (m.steps || []).join("\n");
}

function markRow(row, tools) {
  Array.prototype.forEach.call(row.children, function (b) { if (b.reply) markReadButton(b, tools.reading ? tools.reading() : null); });
}

/* Makes `want` the box's children. An element that is in its place already is not touched, so the page does not lay it out again. */
function show(box, want) {
  var stays = new Set(want), here = Array.prototype.slice.call(box.children);
  if (!here.some(function (c) { return stays.has(c); })) box.textContent = "";
  else here.forEach(function (c) { if (!stays.has(c)) box.removeChild(c); });
  want.forEach(function (el, i) {
    if (box.children[i] === el) return;
    if (box.children[i]) box.insertBefore(el, box.children[i]); else box.appendChild(el);
  });
}

/* a row of buttons; #msgs is a live region, and the buttons are not news when the chat is drawn (P203) */
function buttonRow(doc, className) {
  var row = doc.createElement("div"); row.className = className; row.setAttribute("aria-live", "off");
  return row;
}

/* the buttons that are drawn as icons; the label stays their name, for the screen reader and the tooltip */
var ICONS = { "Retry": "t-retry", "Edit message": "t-edit", "Copy": "t-copy", "Read aloud": "t-read" };

function button(doc, label, onClick) {
  var b = doc.createElement("button"); b.type = "button"; b.textContent = label; b.addEventListener("click", onClick);
  if (ICONS[label]) { b.className = ICONS[label]; b.title = label; }
  return b;
}

/* copy() answers false when nothing was copied; otherwise the button shows a tick for a moment */
function copyButton(doc, copy) {
  var b = button(doc, "Copy", function () {
    Promise.resolve(copy()).then(function (ok) {
      if (ok === false) return;
      b.className = "t-copy done"; b.title = "Copied";
      setTimeout(function () { b.className = "t-copy"; b.title = "Copy"; }, 1500);
    });
  });
  return b;
}

/* the reply a row of buttons belongs to: the box the row is in, or the nearest one before it */
function replyBoxOf(row) {
  var n = row && row.parentNode && /(^| )msg bot( |$)/.test(row.parentNode.className) ? row.parentNode : row;
  while (n && !/(^| )msg bot( |$)/.test(n.className)) n = n.previousElementSibling;
  return n || null;
}

/* Read aloud for one reply; the button's name stays, pressed says that it is being read */
function markReadButton(b, reading) {
  var on = !!reading && b.reply === reading;
  b.setAttribute("aria-pressed", on ? "true" : "false");
  b.title = on ? "Stop reading" : "Read aloud";
}

function readButton(doc, from, reply) {
  var b = button(doc, "Read aloud", function () { from.read(reply, replyBoxOf(b.parentNode)); });
  b.reply = reply;
  markReadButton(b, from.reading ? from.reading() : null);
  return b;
}

/* puts the pressed state on the button of the reply being read (none when reading is null) */
export function markReading(root, reading) {
  Array.prototype.forEach.call(root.querySelectorAll(".t-read"), function (b) { markReadButton(b, reading); });
}

/* the row under message i; null when there is nothing to offer. Retry and Edit message act on the last question, so only
   its row has them. */
function toolsRow(doc, tools, msgs, i) {
  var m = msgs[i], mine = m.r === "u", text = copyableText(m);
  var row = buttonRow(doc, mine ? "msg-tools mine" : "msg-tools");
  if (mine && i === lastQuestion(msgs)) {
    if (oneReplyAtMost(msgs)) row.appendChild(button(doc, "Retry", function () { tools.retry(); }));
    row.appendChild(button(doc, "Edit message", function () { tools.edit(); }));
  }
  if (text) row.appendChild(copyButton(doc, function () { return tools.copy(text); }));
  if (text && !mine && tools.read) row.appendChild(readButton(doc, tools, m));
  return row.children.length ? row : null;
}

/* whether a new answer would take the place of one reply at most */
function oneReplyAtMost(msgs) { return msgs.length - lastQuestion(msgs) <= 2; }

/* where the last question is, -1 when there is none */
function lastQuestion(msgs) {
  var i = msgs.length - 1;
  while (i >= 0 && msgs[i].r !== "u") i--;
  return i;
}

/* msgs: the chat the row is for; without it Retry and Edit message are both there (a reply that has just been made is the only
   one). Copy is there when actions can copy and the chat ends with a reply that has text. */
export function actionRow(doc, actions, msgs) {
  var row = buttonRow(doc, "msg-actions"), last = msgs && msgs[msgs.length - 1];
  /* a reply that was stopped before any text has nothing to copy: copying it would empty the clipboard (P203) */
  if (actions.copy && (!msgs || (last.r !== "u" && last.t))) {
    row.appendChild(copyButton(doc, function () { return actions.copy(); }));
    if (actions.read) row.appendChild(readButton(doc, actions, last || actions.lastReply()));
  }
  if (!msgs || oneReplyAtMost(msgs)) row.appendChild(button(doc, "Retry", function () { actions.retry(); }));
  row.appendChild(button(doc, "Edit message", function () { actions.edit(); }));
  return row;
}

export function openEditor(o) {
  var doc = o.doc, question = o.msgs[lastQuestion(o.msgs)], bubble = null, i;
  for (i = o.box.children.length - 1; i >= 0 && !bubble; i--) if (o.box.children[i].className === "msg user") bubble = o.box.children[i];
  if (!question || !bubble) return;
  var parts = splitMessage(question.t), attached = parts.files.length + parts.images.length > 0;
  var input = doc.createElement("textarea"); input.className = "edit-box"; input.value = attached ? parts.text : question.t;
  input.rows = Math.min(8, input.value.split("\n").length + 1);
  function send() {
    if (o.msgs[lastQuestion(o.msgs)] !== question) { o.stale(); return; }
    o.send(input.value);
  }
  input.addEventListener("keydown", function (ev) {
    /* an Escape that only drops a half typed word of an input method (Hindi, Japanese, Chinese) keeps the editor and its text */
    if (ev.key === "Escape") { if (!ev.isComposing && ev.keyCode !== 229) o.cancel(); }
    else if (o.isSendKey(ev)) { ev.preventDefault(); send(); }
  });
  var row = doc.createElement("div"); row.className = "edit-row";
  row.appendChild(button(doc, "Cancel", function () { o.cancel(); }));
  row.appendChild(button(doc, "Send", send));
  bubble.editing = question;
  bubble.textContent = "";
  bubble.appendChild(input);
  if (attached) { var note = doc.createElement("div"); note.className = "edit-note"; note.textContent = "Attached files and pictures are kept."; bubble.appendChild(note); }
  bubble.appendChild(row);
  input.focus();
}
