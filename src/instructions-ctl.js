/* "How should Escanor answer you?" in Settings (P274): the box and what the app has saved for it.
   createInstructions({ invoke, box, tell, log, later, cancel }):
     invoke(command, args)   talks to the app: get_instructions answers the saved text, set_instructions({ text }) saves it
     box                     the text box ({ value })
     tell(text, bad)         writes the line under the box ("" takes it away); bad: it is a failure
     log(message, error)     reports a failure
     later(fn, ms), cancel(id)  the page's timer
   What it hands back: load() (Settings was opened), edited() (the person typed: saved after a short pause) and flush() (the box was left:
   saved at once). Saves go one at a time and the newest text wins. A stored text that arrives after the person typed is thrown away, and
   opening Settings again never puts an older text over one that is still to be saved. */

export var SAVE_AFTER_MS = 600;

export function createInstructions(o) {
  var stored = ""; /* what the app has saved, as far as the page knows */
  var wish = null; /* a text that still has to be sent (null: none) */
  var saving = false, timer = null, edits = 0, loads = 0;

  function why(e) { return String((e && e.message) || e); }
  function stopTimer() { if (timer !== null) o.cancel(timer); timer = null; }

  function pump() {
    if (saving || wish === null) return;
    var want = wish; wish = null;
    if (want === stored) return;
    saving = true;
    new Promise(function (resolve) { resolve(o.invoke("set_instructions", { text: want })); }).then(function () {
      stored = want;
      if (wish === null && timer === null) o.tell("Saved", false);
    }, function (e) {
      o.log("set_instructions failed", e);
      o.tell("Could not save that: " + why(e), true);
    }).then(function () { saving = false; pump(); });
  }

  function flush() {
    if (timer === null) return; /* nothing was typed since the last save */
    stopTimer();
    wish = o.box.value;
    pump();
  }

  function edited() {
    edits++;
    o.tell("", false);
    stopTimer();
    timer = o.later(flush, SAVE_AFTER_MS);
  }

  function load() {
    if (timer !== null || wish !== null || saving) return Promise.resolve();
    var mine = ++loads, seen = edits;
    o.tell("", false);
    return new Promise(function (resolve) { resolve(o.invoke("get_instructions")); }).then(function (text) {
      if (mine !== loads || seen !== edits) return;
      stored = typeof text === "string" ? text : "";
      o.box.value = stored;
    }, function (e) {
      o.log("get_instructions failed", e);
      o.tell("Could not read your saved instructions: " + why(e), true);
    });
  }

  return { load: load, edited: edited, flush: flush };
}
