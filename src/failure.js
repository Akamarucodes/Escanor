/* Failure display (P46): what the chat shows when a run fails, and what the status line says when the chat database cannot
   be used. Plain functions with no imports: the text rules return strings, and showRunFailure takes the page's document and
   elements as arguments, so all of it can be tested without the app. Text from an error is only ever set with textContent,
   never parsed as markup.

   The point of it: a reply that stopped half way keeps the text that already arrived (before, the error replaced it), with
   the error and a short note under it. That half answer is saved in the chat marked as incomplete (run-ctl.js, P92), so the
   note says so. */

var NO_DETAILS = "no details were given";
var STATUS_REASON_MAX = 80;

/* The reason of a failure as one trimmed line of text: a string as it is, an Error's message, other objects as JSON. */
export function failureReason(err) {
  var s = "";
  if (typeof err === "string") s = err;
  else if (err && typeof err.message === "string") s = err.message;
  else if (err !== null && err !== undefined) {
    try { s = JSON.stringify(err); } catch (e) { s = ""; }
  }
  s = typeof s === "string" ? s.trim() : "";
  return s || NO_DETAILS;
}

/* What to show for a failed run. `kept` is true when some reply text had already arrived. */
export function runFailure(reply, err) {
  var kept = typeof reply === "string" && reply.trim() !== "";
  return {
    kept: kept,
    text: "Error: " + failureReason(err),
    hint: kept ? "The answer above is incomplete. It is saved in this chat, marked as incomplete." : ""
  };
}

/* Shows it in the chat. `box` is the reply's element, `body` the part where the reply text is drawn. With no reply text the
   error takes the place of the body text; with some, the body is left alone and a note is added after everything else. */
export function showRunFailure(doc, box, body, reply, err) {
  var f = runFailure(reply, err);
  if (!f.kept) { body.textContent = f.text; return f; }
  var note = doc.createElement("div"); note.className = "run-error";
  var text = doc.createElement("div"); text.className = "run-error-text"; text.textContent = f.text;
  var hint = doc.createElement("div"); hint.className = "run-error-hint"; hint.textContent = f.hint;
  note.appendChild(text); note.appendChild(hint); box.appendChild(note);
  return f;
}

/* Save failure (P75): what the chat shows when the chat database refuses to keep a message or a reply. The message or reply is
   still on screen, but it is not saved, so it would be missing the next time the chat is loaded. `what` says which one:
   "your message" or "this reply". */
export function saveFailure(what, err) {
  return {
    text: "Could not save " + what + ": " + failureReason(err),
    hint: "It is shown here, but it is not saved in this chat."
  };
}

/* Shows it in the chat: one note added after everything the reply box already holds (the reply text is not touched). */
export function showSaveFailure(doc, box, what, err) {
  var f = saveFailure(what, err);
  var note = doc.createElement("div"); note.className = "run-error";
  var text = doc.createElement("div"); text.className = "run-error-text"; text.textContent = f.text;
  var hint = doc.createElement("div"); hint.className = "run-error-hint"; hint.textContent = f.hint;
  note.appendChild(text); note.appendChild(hint); box.appendChild(note);
  return f;
}

/* Status-line texts for when there is no usable chat. */
export function noChatMessage() { return "NO CHAT IS OPEN. CLICK + TO START ONE"; }
export function startupFailure(err) { return "COULD NOT READ YOUR SAVED CHATS: " + failureReason(err).slice(0, STATUS_REASON_MAX); }
export function newChatFailure(err) { return "COULD NOT START A NEW CHAT: " + failureReason(err).slice(0, STATUS_REASON_MAX); }
