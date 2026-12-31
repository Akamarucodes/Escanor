/* Message cards (P72): the tool chip, the test result box and the REA evidence card that are drawn inside a reply. They were inside main.js; they are here
   so they can be tested. Each one takes the page's document (the owner of createElement) first and returns one element. Everything is set with textContent.
   The saved evidence of a chat comes back from the database when a chat is drawn, and a chat is drawn at startup, so these builders must never throw
   on damaged data (a row that is not a pair, a list that is not a list, a size that is not a number): before P72 one such value in any saved chat
   made the whole app fail with "load_state failed" and show no chat. Damaged parts are skipped or shown as empty text; normal data is drawn as before. */

/* p243: a restored backup keeps a card as the file has it, and String() throws for a value such as {"toString":1}: it is shown empty */
function str(x) { try { return String(x); } catch (e) { return ""; } }
function text(x) { return x === null || x === undefined ? "" : str(x); }
function el(doc, tag, className, content) {
  var e = doc.createElement(tag);
  if (className) e.className = className;
  if (content !== undefined) e.textContent = content;
  return e;
}

export function chipCard(doc, label, done) {
  var d = el(doc, "div", "tool" + (done ? " done" : ""));
  var dot = el(doc, "span", "dot"); var b = el(doc, "b"); b.textContent = label;
  d.appendChild(dot); d.appendChild(b); return d;
}

/* A note that arrives under a reply after the reply is finished (the voice credit comes back once the speech is made). The
   chat follows it only when it was already at the end, so a reader who has scrolled up is left where they are. Whether the
   view is at the end is measured before the note is added. */
export function addReplyNote(doc, scroller, host, content) {
  var atEnd = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 8;
  var note = el(doc, "div", "voice-note", content);
  host.appendChild(note);
  if (atEnd) scroller.scrollTop = scroller.scrollHeight;
  return note;
}

export function testResultCard(doc, v) {
  v = v && typeof v === "object" ? v : {};
  var d = el(doc, "div", "test-result " + (v.ok ? "pass" : "fail"));
  d.appendChild(el(doc, "div", "test-head", text(v.headline)));
  if (v.output) d.appendChild(el(doc, "pre", "test-output", text(v.output)));
  if (v.note) d.appendChild(el(doc, "div", "test-note", text(v.note)));
  return d;
}

export function evidenceCard(doc, ev) {
  ev = ev && typeof ev === "object" ? ev : {};
  var box = el(doc, "div", "evidence");
  var h = el(doc, "header");
  var name = ev.subject && typeof ev.subject === "object" && typeof ev.subject.name === "string" ? ev.subject.name : "";
  h.appendChild(el(doc, "span", "", "Evidence" + (name ? " · " + name : "")));
  h.appendChild(el(doc, "span", "", "REA" + (ev.confidence ? " · " + text(ev.confidence) : "")));
  box.appendChild(h);
  (Array.isArray(ev.rows) ? ev.rows : []).forEach(function (r) {
    if (!Array.isArray(r)) return;
    var row = el(doc, "div", "ev-row");
    row.appendChild(el(doc, "span", "k", text(r[0]))); row.appendChild(el(doc, "span", "v", text(r[1])));
    box.appendChild(row);
  });
  var parts = [];
  if (ev.coverage) parts.push("Coverage: " + text(ev.coverage));
  if (ev.authority) parts.push("Authority: " + text(ev.authority));
  if (parts.length) box.appendChild(el(doc, "div", "ev-meta", parts.join(" · ")));
  [["Limitations", ev.limitations], ["Unknowns", ev.unknowns]].forEach(function (g) {
    var list = g[1]; if (!Array.isArray(list) || !list.length) return;
    var d = el(doc, "details", "ev-details");
    d.appendChild(el(doc, "summary", "", g[0] + " (" + list.length + ")"));
    var ul = el(doc, "ul");
    list.forEach(function (t) { ul.appendChild(el(doc, "li", "", str(t))); });
    d.appendChild(ul); box.appendChild(d);
  });
  if (ev.bundle && typeof ev.bundle === "object" && ev.bundle.path) {
    var f = el(doc, "footer"); var note = el(doc, "span");
    var bytes = ev.bundle.bytes;
    note.style.cssText = "flex-basis:100%;font-size:12px;color:var(--ink-dim);word-break:break-all";
    note.textContent = "Full evidence file: " + text(ev.bundle.path) + (typeof bytes === "number" && bytes > 0 ? " (" + (bytes / 1048576).toFixed(1) + " MB)" : "");
    f.appendChild(note); box.appendChild(f);
  }
  return box;
}
