/* Voice controller (P9, P44): the logic behind Settings > Voice, kept out of main.js so it can be tested.
   It asks the app for the voice list, saves the chosen voice, keeps the "Speak replies" switch, previews the selected
   voice, speaks replies and stops speech. Everything it needs comes in as an argument: invoke(command, args) talks to
   the app, render(state) draws the panel, store.read() / store.write(on) keep the switch between runs (either may
   throw), master() says whether the persona calls the user master, showCredit(host, text) shows the voice credit under
   a reply, onSpeakError(message) reports a speak failure and log(message, error) records a failure. */

import { panelState } from "./voice-ui.js";
import { createLatest } from "./latest.js";

export function createVoiceController(opts) {
  var invoke = opts.invoke;
  var voiceList = [];
  var latest = createLatest();
  var speakOn = false;
  try { speakOn = opts.store.read() === true; } catch (e) { speakOn = false; }

  function draw() { opts.render(panelState(voiceList, { speakOn: speakOn, speaking: false })); }
  function load() {
    var fresh = latest.start();
    return invoke("list_voices").then(function (list) { if (!fresh()) return; voiceList = list; draw(); }).catch(function (e) { opts.log("list_voices failed", e); });
  }
  function stop() { return invoke("stop_speaking").catch(function (e) { opts.log("stop_speaking failed", e); }); }
  function speak(text, host) {
    return invoke("speak", { text: text }).then(function (r) {
      if (r && r.spoken && host) opts.showCredit(host, r.credit);
    }).catch(function (e) {
      opts.log("speak failed", e);
      opts.onSpeakError(String(e).slice(0, 80));
    });
  }
  function choose(id) {
    return invoke("set_voice_choice", { id: id }).then(function () { return load(); }).catch(function (e) { opts.log("set_voice_choice failed", e); return load(); });
  }
  function setAuto(checked) {
    speakOn = checked === true;
    try { opts.store.write(speakOn); } catch (e) { /* the switch still works until the app restarts */ }
    if (!speakOn) stop();
    draw();
  }
  function preview() {
    var sel = voiceList.filter(function (v) { return v.selected; })[0];
    if (sel) speak((opts.master() ? "Greetings, master. This is " : "Hello. This is ") + sel.name + ".", null);
  }
  function isOn() { return speakOn; }

  return { load: load, stop: stop, speak: speak, choose: choose, setAuto: setAuto, preview: preview, isOn: isOn };
}
