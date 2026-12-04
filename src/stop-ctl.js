/* Stop button (P93): while an answer is being made, Stop takes the place of Send. Pressing it asks the app to end the run
   (stop_run); the run then ends the way any run does and run-ctl.js keeps what had arrived. createStopButton(o) returns
   { show(), hide() }, called when a run starts and ends.
     stop, send   the two buttons
     doc          the page, to see which element has focus
     invoke       talks to the app: invoke("stop_run") answers true (a run was told to stop), false (none was found, for
                  example when Stop beats the run's start) or fails (the app could not be reached)
     setStatus    writes the status line
     focusInput   puts focus in the message box
     log          records a failure
   Focus never stays on a button that is about to be hidden or disabled. */

import { failureReason } from "./failure.js";

export function createStopButton(o) {
  var running = false, turn = 0;

  /* swaps the two buttons; focus on the one that goes away moves to the message box */
  function swap(away, back) {
    var held = o.doc.activeElement === away;
    away.hidden = true; back.hidden = false;
    if (held) o.focusInput();
  }

  function again(message) {
    o.stop.disabled = false;
    o.setStatus(message);
  }

  o.stop.addEventListener("click", function () {
    if (!running || o.stop.disabled) return;
    var mine = turn;
    o.focusInput();
    o.stop.disabled = true;
    o.setStatus("STOPPING...");
    new Promise(function (resolve) { resolve(o.invoke("stop_run")); }).then(function (found) {
      if (mine !== turn) return; /* that run has ended meanwhile */
      if (!found) again("NOTHING TO STOP YET. PRESS STOP AGAIN");
    }, function (e) {
      if (mine !== turn) return;
      o.log("stop_run failed", e);
      again("COULD NOT STOP: " + failureReason(e).slice(0, 80));
    });
  });

  return {
    show: function () { running = true; turn++; o.stop.disabled = false; swap(o.send, o.stop); },
    hide: function () { running = false; turn++; swap(o.stop, o.send); }
  };
}
