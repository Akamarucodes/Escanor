/* Activity log controller (P78): the logic behind Settings > Activity, kept out of main.js so it can be tested.
   It asks the app for the action log and hands the list to render(list). Settings asks again every time it is opened, and the
   answers can come back in a different order than they were asked for, so an older, slower answer never replaces a newer one
   (see latest.js). Everything it needs comes in as an argument: invoke(command) talks to the app, render(list) draws the log and
   log(message, error) records a failure. */

import { createLatest } from "./latest.js";

export function createActionLog(opts) {
  var latest = createLatest();

  function load() {
    var fresh = latest.start();
    return opts.invoke("load_actions").then(function (list) {
      if (!fresh()) return;
      opts.render(list);
    }).catch(function (e) { opts.log("load_actions failed", e); });
  }

  return { load: load };
}
