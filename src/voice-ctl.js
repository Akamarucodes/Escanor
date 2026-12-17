/* Voice controller (P9, P44): the logic behind Settings > Voice, kept out of main.js so it can be tested.
   It asks the app for the voice list, saves the chosen voice, keeps the "Speak replies" switch, previews the selected
   voice, speaks replies and stops speech. A reply is spoken while it arrives (P121): begin(host) returns
   { push(text), flush(), end(), cancel() } for one reply (and isQuiet() says whether anything is still being said); it is split into sentences (speech-stream.js), the app makes one
   chunk of audio at a time, at most three wait to be played, and they play in order. stop(), a new begin() and Preview
   drop it for good. Everything it needs comes in as an argument: invoke(command, args) talks to
   the app, render(state) draws the panel, store.read() / store.write(on) keep the switch between runs (either may
   throw), master() says whether the persona calls the user master, showCredit(host, text) shows the voice credit under
   a reply, onSpeakError(message) reports a speak failure and log(message, error) records a failure. */

import { panelState } from "./voice-ui.js";
import { createLatest } from "./latest.js";
import { createSpeechSplitter } from "./speech-stream.js";

var AHEAD = 3; /* chunks made and not yet played to the end */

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
  var current = null, nextChunk = 0; /* the reply being spoken; chunk numbers are never used twice */

  /* the reply being spoken makes and plays nothing more */
  function drop() { if (current) current.dead = true; current = null; }
  function silence() { return invoke("stop_speaking").catch(function (e) { opts.log("stop_speaking failed", e); }); }
  function stop() { drop(); return silence(); }

  function begin(host) {
    drop();
    var splitter = createSpeechSplitter();
    var me = { dead: false, quiet: null };
    var texts = [], ready = [], making = false, playing = false, started = false, credited = false, ended = false, failure = null;
    current = me;
    me.quiet = function () { return !playing && (me.dead || !speakOn || (ended && !making && !texts.length && !ready.length)); };

    /* a failure is shown when the reply has ended, so the reply's own status line does not wipe it */
    function report() { if (failure !== null && ended) { var message = failure; failure = null; opts.onSpeakError(message); } }
    function fail(what, e) {
      if (me.dead) return;
      me.dead = true;
      opts.log(what, e);
      failure = String(e).slice(0, 80);
      report();
    }

    function make() {
      var id = nextChunk++;
      making = true; started = true;
      invoke("synthesize_chunk", { id: id, text: texts.shift() }).then(function (r) {
        making = false;
        if (r && r.spoken) ready.push({ id: id, turn: r.turn, credit: r.credit });
        pump();
      }).catch(function (e) { fail("synthesize_chunk failed", e); });
    }

    function play() {
      var chunk = ready.shift();
      playing = true;
      if (!credited && host) { credited = true; opts.showCredit(host, chunk.credit); }
      invoke("play_chunk", { id: chunk.id, turn: chunk.turn }).then(function (finished) {
        playing = false;
        if (finished === false) me.dead = true; /* the app stopped speech */
        pump();
      }).catch(function (e) { fail("play_chunk failed", e); });
    }

    function pump() {
      if (me.dead || !speakOn) return;
      if (!making && texts.length && ready.length + (playing ? 1 : 0) < AHEAD) make();
      if (!playing && ready.length) play();
    }

    function take(chunks) { texts.push.apply(texts, chunks); pump(); }

    return {
      push: function (text) { if (!me.dead) take(splitter.push(text)); },
      flush: function () { if (!me.dead) take(splitter.flush()); },
      end: function () {
        ended = true;
        if (!me.dead) take(splitter.flush());
        else if (current === me) report();
      },
      /* the reply was cut off: what is being said stops too, unless a newer reply owns the speaker by now */
      cancel: function () {
        var mine = current === me;
        me.dead = true; failure = null;
        if (!mine) return;
        current = null;
        if (started) silence();
      }
    };
  }

  function isQuiet() { return !current || current.quiet(); }

  function speak(text, host) {
    drop();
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

  return { load: load, stop: stop, speak: speak, begin: begin, isQuiet: isQuiet, choose: choose, setAuto: setAuto, preview: preview, isOn: isOn };
}
