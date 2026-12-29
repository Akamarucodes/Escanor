/* Chat run handler (P56): what happens on the page and in the chat while one answer is made, kept out of main.js so it can be
   tested. The app sends the events of an answer one by one (text, a tool asking for approval, a tool starting, its progress,
   finishing, being denied or failing, or the user having stopped the run); onEvent shows each of them, complete(wasStopped)
   or fail(err) ends the run. A run is stopped when the event or the command's own answer says so, whichever arrives. Everything it needs
   comes in as an argument:
     el, body  the reply box and the part of it where the markdown of the reply is drawn
     doc       the page's createElement owner (used to show a failure)
     now()     the time in milliseconds
     timers    { setInterval, clearInterval } as the page provides them: the elapsed-time redraw of the REA overlay
     world     the shared orb state ({ mode }); setStatus(text) writes the status line; orb { setTool(name, now), clearTool(now) }
     ui        { approvalEl(req), chipEl(label, done), testResultEl(view), evidenceEl(summary), overlayEl(),
                 drawOverlay(element, state, now), renderMarkdown(body, text), scrollToEnd() }
     speech    { begin(box) } returns { push(text), flush(), end(), cancel() }: the reply is spoken while it arrives
     save(msg) keeps the answer in the chat (a cut off one carries ev.cut); release() gives the chat back (it is busy while a
     run is going)
   All state lives inside one run, nothing is kept in the module, so two runs never mix. */

import { ANALYZE, toolLabel, doneLabel, statusFor, testView, savedEvidence, messageParts } from "./tools-ui.js";
import { overlayStart, overlayProgress, overlayDone, overlayFail } from "./overlay.js";
import { showRunFailure } from "./failure.js";

var NO_ANSWER = "(the model returned no answer)";

export function createRun(o) {
  var el = o.el, p = o.body, ui = o.ui, world = o.world;
  var reply = "", steps = [], items = {}, afterTool = false, evidence = null, evEl = null, testViews = [], stopped = false, ended = false;
  var ovState = null, ovEl = null, ovId = null, ovTimer = null;
  var voice = o.speech.begin(el);

  function drawOverlay() { if (ovEl && ovState) ui.drawOverlay(ovEl, ovState, o.now()); }
  function stopTimer() { if (ovTimer !== null) { o.timers.clearInterval(ovTimer); ovTimer = null; } }

  function onEvent(ev) {
    var mustShow = false;
    if (!ev || ended) return; /* ended: a stopped run takes no more events */
    if (ev.type === "stopped") {
      stopped = true;
      voice.cancel();
    } else if (ev.type === "text") {
      var more = (afterTool && reply ? "\n\n" : "") + ev.text;
      afterTool = false;
      if (world.mode !== "speaking") { world.mode = "speaking"; o.setStatus(""); }
      reply += more; ui.renderMarkdown(p, reply); voice.push(more);
    } else if (ev.type === "toolRequest") {
      /* a call that a chat grant allowed (ev.auto, P97) needs no card: nobody is asked and its chip appears at toolStart */
      voice.flush(); /* the words before a tool are said now, not after it */
      items[ev.id] = { name: ev.name, path: ev.path, card: ev.auto === true ? null : ui.approvalEl(ev), chip: null };
      afterTool = true;
      if (items[ev.id].card) { el.insertBefore(items[ev.id].card, p); world.mode = "processing"; o.setStatus("WAITING FOR YOUR APPROVAL..."); mustShow = true; } /* P235: the card waits for an answer, so it is shown */
    } else if (ev.type === "toolStart") {
      var st = items[ev.id]; if (!st) return;
      if (st.card) { st.card.remove(); st.card = null; }
      st.chip = ui.chipEl(toolLabel(st.name, st.path), false); el.insertBefore(st.chip, p);
      if (st.name === ANALYZE) {
        stopTimer(); ovId = ev.id; ovState = overlayStart(st.path, o.now()); ovEl = ui.overlayEl(); el.insertBefore(ovEl, p); drawOverlay();
        ovTimer = o.timers.setInterval(function () { drawOverlay(); }, 1000);
      }
      world.mode = "processing"; o.orb.setTool(st.name, o.now()); o.setStatus(statusFor(st.name));
    } else if (ev.type === "toolProgress") {
      if (ovState && ev.id === ovId) { ovState = overlayProgress(ovState, ev.progress); drawOverlay(); }
      var pr = ev.progress || {}, line = "ANALYZING";
      if (pr.total) line += " " + (pr.completed || 0) + "/" + pr.total;
      if (pr.message) line += " " + String(pr.message).slice(0, 48);
      o.setStatus(line.toUpperCase());
    } else if (ev.type === "toolDone") {
      var dn = items[ev.id];
      if (ovState && ev.id === ovId) { stopTimer(); ovState = overlayDone(ovState, ev.summary, o.now()); drawOverlay(); }
      if (dn && dn.chip) { var lbl = doneLabel(dn.name, dn.path, ev.summary); dn.chip.className = "tool done"; dn.chip.lastChild.textContent = lbl; steps.push(lbl); }
      if (ev.name === "run_tests") { var tv = testView(ev.summary); testViews.push(tv); el.insertBefore(ui.testResultEl(tv), p); }
      if (ev.summary && ev.summary.rows) { if (evEl) evEl.remove(); evidence = ev.summary; evEl = ui.evidenceEl(evidence); el.appendChild(evEl); }
      o.orb.clearTool(o.now()); o.setStatus("THINKING...");
    } else if (ev.type === "toolDenied") {
      var dd = items[ev.id];
      if (dd) {
        if (dd.card) { dd.card.remove(); dd.card = null; }
        dd.chip = ui.chipEl(toolLabel(dd.name, dd.path) + " · denied", false); el.insertBefore(dd.chip, p);
      }
      o.setStatus("THINKING...");
    } else if (ev.type === "toolFailed") {
      if (ovState && ev.id === ovId) { stopTimer(); ovState = overlayFail(ovState, ev.error, o.now()); drawOverlay(); }
      var ff = items[ev.id] || (items[ev.id] = { name: "", path: "", card: null, chip: null });
      if (ff.card) { ff.card.remove(); ff.card = null; }
      if (!ff.chip) { ff.chip = ui.chipEl("", false); el.insertBefore(ff.chip, p); }
      ff.chip.lastChild.textContent = (ff.name ? toolLabel(ff.name, ff.path) : "tool call") + " · failed: " + String(ev.error).slice(0, 200);
      o.orb.clearTool(o.now()); o.setStatus("THINKING..."); afterTool = true;
    }
    ui.scrollToEnd(mustShow);
  }

  /* The end of every run: a still-running overlay is closed as failed, the answer is kept, and the orb, the status line and
     the chat go back to rest. `cut` is "" for a finished run, which is kept when it has text or finished tool steps (P177: with the
     line the page shows in place of a missing text); the rest of the answer is then spoken.
     A run that was cut off is kept when it has text or finished tool steps, marked with `cut` (P92), and its speech stops. */
  function finish(cut) {
    stopTimer();
    if (ovState && ovState.status === "running") { ovState = overlayFail(ovState, "the run stopped before REA finished", o.now()); drawOverlay(); }
    var text = !cut && !reply && steps.length ? NO_ANSWER : reply;
    if (cut ? text.trim() || steps.length : text) o.save({ r: "b", steps: steps, ev: savedEvidence(evidence, testViews, cut), t: text });
    if (cut) voice.cancel();
    o.orb.clearTool(o.now());
    world.mode = "idle"; o.setStatus("");
    if (!cut) voice.end(); /* after the status line is cleared, so a voice error stays on it */
    o.release();
  }

  /* The end of a run the user stopped (P93): no card is left waiting, what had arrived is marked as incomplete on the page
     at once, and it is kept like any other cut off reply. */
  function finishStopped() {
    ended = true;
    Object.keys(items).forEach(function (id) { if (items[id].card) { items[id].card.remove(); items[id].card = null; } });
    var kept = reply.trim() || steps.length;
    if (!reply.trim()) p.textContent = kept ? "" : "(stopped before there was an answer)";
    if (kept) {
      var note = o.doc.createElement("div"); note.className = "cut-note"; note.textContent = messageParts({ cut: "stopped" }).note;
      el.appendChild(note);
    }
    finish("stopped");
    ui.scrollToEnd();
  }

  return {
    onEvent: onEvent,
    complete: function (wasStopped) {
      if (stopped || wasStopped === true) return finishStopped();
      if (!reply) p.textContent = NO_ANSWER;
      finish("");
    },
    fail: function (err) { showRunFailure(o.doc, el, p, reply, err); finish("failed"); },
    reply: function () { return reply; }
  };
}
