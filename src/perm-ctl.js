/* Permissions controller: the logic behind Settings > Permissions, kept out of main.js so it can be tested.
   load() asks the app for the saved Always allow folders and the Blocked state of every tool and hands them to render(data).
   revoke(id) takes one folder back and setBlocked(tool, blocked) blocks or unblocks a tool; each reloads the list afterwards,
   even when it failed, so the screen always shows what is really stored. The answers can come back in a different order than they
   were asked for, so an older, slower answer never replaces a newer one (see latest.js). Everything it needs comes in as an
   argument: invoke(command, args) talks to the app, render(data) draws the panel and log(message, error) records a failure.
   A failure is also shown (P184): data then carries `error`, a sentence, next to what was loaded last. A save's reason stays until the next change or
   load; a load's is shown when the newest load failed and no other is on its way. */

import { createLatest } from "./latest.js";

export function createPermissions(opts) {
  var latest = createLatest();
  var issued = 0, waiting = 0, shown = null, problem = "";

  function reason(e) { return String((e && e.message) || e); }
  function withError(data, error) { return { grants: data && data.grants, tools: data && data.tools, error: error }; }

  function refresh() {
    var fresh = latest.start(), mine = ++issued;
    waiting++;
    return opts.invoke("load_permissions").then(function (data) {
      waiting--;
      if (!fresh()) return;
      shown = data;
      opts.render(problem ? withError(data, problem) : data);
    }, function (e) {
      waiting--;
      opts.log("load_permissions failed", e);
      if (mine === issued && waiting === 0) opts.render(withError(shown, "Could not load the permissions: " + reason(e)));
    }).catch(function (e) { opts.log("load_permissions failed", e); });
  }

  function load() { problem = ""; return refresh(); }

  function change(name, args) {
    problem = "";
    return opts.invoke(name, args).catch(function (e) { opts.log(name + " failed", e); problem = "Could not save that change: " + reason(e); }).then(refresh);
  }

  function revoke(id) { return change("revoke_always_grant", { id: id }); }
  function setBlocked(tool, blocked) { return change("set_tool_blocked", { tool: tool, blocked: !!blocked }); }

  return { load: load, revoke: revoke, setBlocked: setBlocked };
}
