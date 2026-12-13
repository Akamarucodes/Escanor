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
   Scrolling and the "chatting" class stay with the caller. */

import { splitMessage, chipText } from "./attach.js";
import { messageParts } from "./tools-ui.js";

export function drawMessages(o) {
  var doc = o.doc, box = o.box;
  box.textContent = "";
  o.msgs.forEach(function (m) {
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
    box.appendChild(el);
  });
}
