/* Activity log controller (P78): the logic behind Settings > Activity, kept out of main.js so it can be tested.
   It asks the app for the action log and hands the list to render(list). Settings asks again every time it is opened, and the
   answers can come back in a different order than they were asked for, so an older, slower answer never replaces a newer one
   (see latest.js). Everything it needs comes in as an argument: invoke(command) talks to the app, render(list) draws the log and
   log(message, error) records a failure. When the newest load fails and no other is on its way, render gets { failed: a sentence, list: the last list }
   (P184), so the panel says so. */

import { createLatest } from "./latest.js";

export function createActionLog(opts) {
  var latest = createLatest();
  var issued = 0, waiting = 0, shown = null;

  function load() {
    var fresh = latest.start(), mine = ++issued;
    waiting++;
    return opts.invoke("load_actions").then(function (list) {
      waiting--;
      if (!fresh()) return;
      shown = list;
      opts.render(list);
    }, function (e) {
      waiting--;
      opts.log("load_actions failed", e);
      if (mine === issued && waiting === 0) opts.render({ failed: "Could not load the activity log: " + String((e && e.message) || e), list: shown });
    }).catch(function (e) { opts.log("load_actions failed", e); });
  }

  return { load: load };
}
