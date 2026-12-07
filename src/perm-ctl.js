/* Permissions controller: the logic behind Settings > Permissions, kept out of main.js so it can be tested.
   load() asks the app for the saved Always allow folders and the Blocked state of every tool and hands them to render(data).
   revoke(id) takes one folder back and setBlocked(tool, blocked) blocks or unblocks a tool; each reloads the list afterwards,
   even when it failed, so the screen always shows what is really stored. The answers can come back in a different order than they
   were asked for, so an older, slower answer never replaces a newer one (see latest.js). Everything it needs comes in as an
   argument: invoke(command, args) talks to the app, render(data) draws the panel and log(message, error) records a failure. */

import { createLatest } from "./latest.js";

export function createPermissions(opts) {
  var latest = createLatest();

  function load() {
    var fresh = latest.start();
    return opts.invoke("load_permissions").then(function (data) {
      if (!fresh()) return;
      opts.render(data);
    }).catch(function (e) { opts.log("load_permissions failed", e); });
  }

  function change(name, args) {
    return opts.invoke(name, args).catch(function (e) { opts.log(name + " failed", e); }).then(load);
  }

  function revoke(id) { return change("revoke_always_grant", { id: id }); }
  function setBlocked(tool, blocked) { return change("set_tool_blocked", { tool: tool, blocked: !!blocked }); }

  return { load: load, revoke: revoke, setBlocked: setBlocked };
}
