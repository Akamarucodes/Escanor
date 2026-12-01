/* Voice setup controller (P11, P44): the logic behind Settings > Voice setup, kept out of main.js so it can be tested.
   It asks the app what the voice still needs, runs the install while showing each progress line, and keeps the
   running / error state the panel shows. Everything it needs comes in as an argument: invoke(command, args) talks to
   the app, channel() makes a progress channel (an object whose onmessage receives { line }), render(state) draws the
   panel, log(message, error) records a failure and onInstalled() runs after a successful install and the status
   reload (main.js reloads the voice list there). */

import { setupState } from "./setup-ui.js";
import { createLatest } from "./latest.js";

export function createSetupController(opts) {
  var invoke = opts.invoke;
  var view = null;
  var run = { running: false, line: "", error: "" };
  var latest = createLatest(); /* P78: Settings reloads the status every time it opens; only the newest answer may be used */

  function draw() { opts.render(setupState(view, run)); }
  function load() {
    var fresh = latest.start();
    return invoke("voice_setup_status").then(function (v) {
      if (!fresh()) return;
      view = v; draw();
    }).catch(function (e) { opts.log("voice_setup_status failed", e); });
  }
  function start() {
    if (run.running) return;
    run = { running: true, line: "Starting...", error: "" };
    draw();
    var progress = opts.channel();
    progress.onmessage = function (p) { run.line = p.line; draw(); };
    invoke("run_voice_setup", { onProgress: progress }).then(function () {
      run = { running: false, line: "", error: "" };
      return load().then(function () { return opts.onInstalled(); });
    }).catch(function (e) {
      opts.log("run_voice_setup failed", e);
      run = { running: false, line: "", error: String(e) };
      draw();
      load();
    });
  }

  return { load: load, run: start };
}
