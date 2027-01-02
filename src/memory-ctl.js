/* "What Escanor remembers" in Settings (P276): the saved facts and forgetting one.
   createMemory({ invoke, render, log }):
     invoke(command, args)  talks to the app: list_memories answers [{ id, text, created_ms }], delete_memory({ id }) removes one
     render(data)           draws { facts, error }; facts is null when nothing could be read yet
     log(message, error)    reports a failure
   What it hands back: load() (Settings was opened) and forget(id). The list is read again after every delete, also a failed one, so the
   screen shows what is stored. An older, slower answer never replaces a newer one (latest.js). */

import { createLatest } from "./latest.js";

export function createMemory(o) {
  var latest = createLatest();
  var shown = null, problem = "";

  function why(e) { return String((e && e.message) || e); }
  function ask(command, args) { return new Promise(function (resolve) { resolve(o.invoke(command, args)); }); }

  function refresh() {
    var fresh = latest.start();
    return ask("list_memories").then(function (facts) {
      if (!fresh()) return;
      shown = facts;
      o.render({ facts: shown, error: problem });
    }, function (e) {
      o.log("list_memories failed", e);
      if (!fresh()) return;
      o.render({ facts: shown, error: "Could not read what Escanor remembers: " + why(e) });
    });
  }

  function load() { problem = ""; return refresh(); }

  function forget(id) {
    problem = "";
    return ask("delete_memory", { id: id }).catch(function (e) {
      o.log("delete_memory failed", e);
      problem = "Could not forget that: " + why(e);
    }).then(refresh);
  }

  return { load: load, forget: forget };
}
