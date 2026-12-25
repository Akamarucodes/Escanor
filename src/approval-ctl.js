/* Allow / Deny card (P71): the card that asks you before Escanor analyses a folder, writes a file, runs tests, remembers or forgets something.
   It was inside main.js; it is here so it can be tested. createApprovalCard({ req, doc, invoke, focusInput }) returns the card for one request:
     req       the request the app sent ({ id, name, path, content, scopes, outside, replaces }); approvalView() in tools-ui.js decides what the card says.
               replaces (p108, write_file only) is what is at the path now: its text becomes a line diff (red removed, green added) in place of the full content,
               or the reason it is not shown becomes a line under the note
               outside: true (P99) adds a line under the note: the chat holds text you did not write
               scopes lists the extra decisions the app allows for this call: "chat" (P97) adds the button Allow for this chat, "always" (P100) adds Always allow this folder
     doc       the page's createElement owner, also to see which element has the cursor
     focusInput  puts the cursor in the message box
     invoke    talks to the app: invoke("approve_tool", { id, allow }) (with scope: "chat" for Allow for this chat, "always" for Always allow this folder) answers with true (the answer was delivered), false (nothing was waiting
               under that id, for example after a time-out) or fails (the app could not be reached)
   Pressing a button disables both and shows the choice at once. If the app could not be reached the buttons come back with the reason, so you can
   press Allow or Deny again (before P71 they stayed disabled and the tool call waited until it timed out). If nothing was waiting they stay
   disabled: asking again would change nothing.
   P172: a greyed-out button loses the keyboard cursor and the card is removed soon after, so a button pressed while it has the cursor hands the cursor
   to the message box first. The card never puts the cursor on a button itself. Nothing is kept between cards and the text is always set with textContent. */

import { approvalView } from "./tools-ui.js";

/* What a write over an existing file changes (p108): one row per line, set as text only. Removed lines start with a minus, added lines with a plus
   and unchanged lines with two spaces, so the colours are not the only sign. A folded stretch is one row that says how many lines it holds. */
function diffBox(doc, diff) {
  var MARK = { same: "  ", del: "- ", add: "+ " };
  var ROW_CLASS = { same: "diff-same", del: "diff-del", add: "diff-add" };
  var box = doc.createElement("div"); box.className = "approval-diff";
  diff.rows.forEach(function (r) {
    var line = doc.createElement("div");
    if (r.kind === "gap") { line.className = "diff-gap"; line.textContent = r.count + " unchanged lines"; }
    else { line.className = ROW_CLASS[r.kind]; line.textContent = MARK[r.kind] + r.text + (r.noEol ? "  (no newline at end of file)" : ""); }
    box.appendChild(line);
  });
  return box;
}

export function createApprovalCard(o) {
  var req = o.req;
  var view = approvalView(req);
  var d = o.doc.createElement("div"); d.className = "approval";
  var t = o.doc.createElement("div"); t.className = "approval-title"; t.textContent = view.title;
  var pa = o.doc.createElement("code"); pa.className = "approval-path"; pa.textContent = view.path;
  var n = o.doc.createElement("div"); n.className = "approval-note"; n.textContent = view.note;
  var rn = null;
  if (view.replacesNote) { rn = o.doc.createElement("div"); rn.className = "approval-replaces"; rn.textContent = view.replacesNote; }
  var out = null;
  if (view.outside) { out = o.doc.createElement("div"); out.className = "approval-outside"; out.textContent = view.outside; }
  var body = null;
  if (view.diff) body = diffBox(o.doc, view.diff);
  else if (view.content !== null) { body = o.doc.createElement("pre"); body.className = "approval-content"; body.textContent = view.content; }
  var row = o.doc.createElement("div"); row.className = "approval-actions";
  var allow = o.doc.createElement("button"); allow.type = "button"; allow.className = "approval-allow"; allow.textContent = "Allow";
  var offersChat = Array.isArray(req.scopes) && req.scopes.indexOf("chat") !== -1;
  var chat = null;
  if (offersChat) { chat = o.doc.createElement("button"); chat.type = "button"; chat.className = "approval-allow-chat"; chat.textContent = "Allow for this chat"; }
  var offersAlways = Array.isArray(req.scopes) && req.scopes.indexOf("always") !== -1;
  var always = null;
  if (offersAlways) { always = o.doc.createElement("button"); always.type = "button"; always.className = "approval-allow-always"; always.textContent = "Always allow this folder"; }
  var deny = o.doc.createElement("button"); deny.type = "button"; deny.className = "approval-deny"; deny.textContent = "Deny";
  var state = o.doc.createElement("span"); state.className = "approval-state";
  var sending = false, finished = false;

  function lock(on) { allow.disabled = on; deny.disabled = on; if (chat) chat.disabled = on; if (always) always.disabled = on; }
  function answer(ok, scope) {
    if (sending || finished) return;
    var cursor = o.doc.activeElement;
    if (cursor && [allow, chat, always, deny].indexOf(cursor) !== -1) o.focusInput();
    sending = true; lock(true);
    state.textContent = ok ? (scope === "chat" ? "Allowed for this chat." : scope === "always" ? "Always allowed for this folder." : "Allowed.") : "Denied.";
    var args = scope ? { id: req.id, allow: ok, scope: scope } : { id: req.id, allow: ok };
    new Promise(function (resolve) { resolve(o.invoke("approve_tool", args)); }).then(function (found) {
      sending = false; finished = true;
      if (!found) state.textContent = "Nothing is waiting for this answer any more (it may have timed out).";
    }, function (e) {
      sending = false; lock(false);
      state.textContent = "Could not send your answer (" + e + "). Press Allow or Deny to try again.";
    });
  }
  allow.addEventListener("click", function () { answer(true); });
  if (chat) chat.addEventListener("click", function () { answer(true, "chat"); });
  if (always) always.addEventListener("click", function () { answer(true, "always"); });
  deny.addEventListener("click", function () { answer(false); });
  row.appendChild(allow); if (chat) row.appendChild(chat); if (always) row.appendChild(always); row.appendChild(deny); row.appendChild(state);
  d.appendChild(t); if (view.path) d.appendChild(pa); d.appendChild(n); if (rn) d.appendChild(rn); if (out) d.appendChild(out); if (body) d.appendChild(body); d.appendChild(row);
  return d;
}
