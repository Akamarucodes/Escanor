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
   openEditor({ doc, box, msgs, isSendKey, send(text), cancel(), stale() }) turns the last question of the drawn list into a box holding
   its typed text, with Send and Cancel; Enter sends and Escape cancels. Attached files and pictures are not in the box; they are kept.
   drawMessages with keepEditor: true (a line saved by Live, P196) draws the list around an open box without taking it off the page,
   so its text and the cursor stay; if a newer question has come by then, Send calls stale() instead of send(), as an edit always
   changes the last question.
   Scrolling and the "chatting" class stay with the caller. */

import { splitMessage, chipText } from "./attach.js";
import { messageParts } from "./tools-ui.js";

export function drawMessages(o) {
  var doc = o.doc, box = o.box, kept = null, passed = false;
  if (o.keepEditor) Array.prototype.forEach.call(box.children, function (c) { if (c.editing && o.msgs.indexOf(c.editing) >= 0) kept = c; });
  if (!kept) box.textContent = "";
  else Array.prototype.slice.call(box.children).forEach(function (c) { if (c !== kept) box.removeChild(c); });
  o.msgs.forEach(function (m) {
    if (kept && m === kept.editing) { passed = true; return; }
    var el = doc.createElement("div");
    if (m.r === "u") {
      el.className = "msg user";
      var parts = splitMessage(m.t);
      if (!parts.files.length && !parts.images.length) el.textContent = m.t;
      else {
        if (parts.text) { var tx = doc.createElement("div"); tx.className = "att-text"; tx.textContent = parts.text; el.appendChild(tx); }
        (m.imgs || []).forEach(function (im) { var pic = doc.createElement("img"); pic.className = "msg-img"; pic.alt = im.name; pic.src = im.dataUrl; el.appendChild(pic); });
        var row = doc.createElement("div");
        parts.images.concat(parts.files).forEach(function (f) { var chip = doc.createElement("span"); chip.className = "att-chip"; var lab = doc.createElement("span"); lab.textContent = chipText(f); chip.appendChild(lab); row.appendChild(chip); });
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
    if (kept && !passed) box.insertBefore(el, kept); else box.appendChild(el);
  });
  if (o.actions && o.msgs.some(function (m) { return m.r === "u"; })) box.appendChild(actionRow(doc, o.actions, o.msgs));
}

function button(doc, label, onClick) {
  var b = doc.createElement("button"); b.type = "button"; b.textContent = label; b.addEventListener("click", onClick);
  return b;
}

/* whether a new answer would take the place of one reply at most */
function oneReplyAtMost(msgs) { return msgs.length - lastQuestion(msgs) <= 2; }

/* where the last question is, -1 when there is none */
function lastQuestion(msgs) {
  var i = msgs.length - 1;
  while (i >= 0 && msgs[i].r !== "u") i--;
  return i;
}

/* msgs: the chat the row is for; without it both buttons are there (a reply that has just been made is the only one) */
export function actionRow(doc, actions, msgs) {
  var row = doc.createElement("div"); row.className = "msg-actions";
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
