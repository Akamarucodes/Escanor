/* API key controller (P11, P13, P40): the logic behind Settings > API key, kept out of main.js so it can be tested.
   It asks the app for the key status, the provider list and the workspace ID, sends the pasted key, the chosen provider
   and the workspace ID, and keeps the busy / error / notice state the panel shows. Everything it needs comes in as an
   argument: invoke(command, args) talks to the app, box() returns the panel element, render(state) draws the panel and
   log(message, error) reports a failure. The key itself is only read from the input when Save is clicked and is sent
   to save_api_key; it is never logged, stored or put into the state. */

import { keyState } from "./key-ui.js";
import { createLatest } from "./latest.js";

export function createKeyController(opts) {
  var invoke = opts.invoke;
  var saved = false;
  var providers = [];
  var workspace = { offered: false, value: "" };
  var run = { busy: false, error: "", notice: "" };
  var latest = createLatest(); /* P78: Settings reloads the status every time it opens; only the newest answer may be used */

  function draw() { opts.render(keyState(saved, run, providers, workspace)); }
  function idle(error, notice) { run = { busy: false, error: error, notice: notice }; }
  function busy() { run = { busy: true, error: "", notice: "" }; draw(); }
  function field(selector) {
    var el = opts.box().querySelector(selector);
    return el ? el.value : "";
  }

  function loadProviders(fresh) {
    return invoke("list_providers").then(function (list) {
      if (!fresh()) return;
      providers = Array.isArray(list) ? list : [];
      draw();
    }).catch(function (e) { opts.log("list_providers failed", e); });
  }
  function loadWorkspace(fresh) {
    return invoke("get_workspace_id").then(function (w) {
      if (!fresh()) return;
      workspace = typeof w === "object" && w !== null ? w : { offered: false, value: "" };
      draw();
    }).catch(function (e) { opts.log("get_workspace_id failed", e); });
  }
  function load() {
    var fresh = latest.start();
    return invoke("api_key_status").then(function (s) {
      if (!fresh()) return;
      saved = s === true;
      draw();
      return loadProviders(fresh).then(function () { return loadWorkspace(fresh); });
    }).catch(function (e) { opts.log("api_key_status failed", e); });
  }
  function choose(id) {
    if (run.busy) return;
    busy();
    invoke("set_provider_choice", { id: id }).then(function () {
      idle("", "");
      return load();
    }).catch(function (e) {
      opts.log("set_provider_choice failed", e);
      idle(String(e), "");
      return load();
    });
  }
  function save() {
    if (run.busy) return;
    var pasted = field(".kp-input");
    busy();
    invoke("save_api_key", { key: pasted }).then(function () {
      idle("", "Key saved.");
      return load();
    }).catch(function (e) {
      opts.log("save_api_key failed", e);
      idle(String(e), "");
      draw();
    });
  }
  function saveWorkspace() {
    if (run.busy) return;
    var typed = field(".kp-workspace");
    busy();
    invoke("set_workspace_id", { value: typed }).then(function () {
      idle("", typed.trim() === "" ? "Workspace ID cleared." : "Workspace ID saved.");
      return load();
    }).catch(function (e) {
      opts.log("set_workspace_id failed", e);
      idle(String(e), "");
      return load();
    });
  }
  function remove() {
    if (run.busy) return;
    busy();
    invoke("remove_api_key").then(function () {
      idle("", "Key removed.");
      return load();
    }).catch(function (e) {
      opts.log("remove_api_key failed", e);
      idle(String(e), "");
      draw();
    });
  }

  return { load: load, choose: choose, save: save, saveWorkspace: saveWorkspace, remove: remove };
}
