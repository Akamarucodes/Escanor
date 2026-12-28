/* Voice controller (P9, P44): the logic behind Settings > Voice, kept out of main.js so it can be tested.
   It asks the app for the voice list, saves the chosen voice, keeps the "Speak replies" switch, previews the selected
   voice, speaks replies and stops speech. A reply is spoken while it arrives (P121): begin(host) returns
   { push(text), flush(), end(), cancel() } for one reply; it is split into sentences (speech-stream.js), the app makes one
   chunk of audio at a time, at most three wait to be played, and they play in order. stop(), a new begin() and Preview
   drop it for good. readAloud(key, text, host) reads one reply on request (P202), with or without "Speak replies"; a
   second call with the same key stops it, and reading() is the key of the reply being read, null when none is. A
   reading that ends on its own without a single piece spoken is told to onNothingToRead() (P213).
   Everything it needs comes in as an argument: invoke(command, args) talks to
   the app, render(state) draws the panel, store.read() / store.write(on) keep the switch between runs (either may
   throw), master() says whether the persona calls the user master, showCredit(host, text) shows the voice credit under
   a reply, onSpeakError(message) reports a speak failure and log(message, error) records a failure. Optional:
   onReading() says reading() has changed, onCanSpeak(yes) whether the chosen voice is installed, onNothingToRead(). */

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

  function draw() {
    var state = panelState(voiceList, { speakOn: speakOn, speaking: false });
    opts.render(state);
    if (opts.onCanSpeak) opts.onCanSpeak(state.canPreview);
  }
  function load() {
    var fresh = latest.start();
    return invoke("list_voices").then(function (list) { if (!fresh()) return; voiceList = list; draw(); }).catch(function (e) { opts.log("list_voices failed", e); });
  }
  var current = null, nextChunk = 0; /* the reply being spoken; chunk numbers are never used twice */

  var reading = null, readToken = null; /* the reply being read on request (P202) */
  function setReading(key) { if (reading === key) return; reading = key; if (opts.onReading) opts.onReading(); }
  /* a session tells its owner once that it is over: played to the end, stopped, taken over or failed */
  function finished(session) { var done = session.done; session.done = null; if (done) done(); }

  /* the reply being spoken makes and plays nothing more */
  function drop() { var was = current; current = null; if (was) { was.dead = true; finished(was); } }
  function silence() { return invoke("stop_speaking").catch(function (e) { opts.log("stop_speaking failed", e); }); }
  function stop() { drop(); return silence(); }

  /* asked: a reading on request, spoken whatever the switch says; done() is called when it is over */
  function begin(host, asked) {
    drop();
    /* asked for by the person, with a button to stop it: all of the reply, not only the first part */
    var splitter = createSpeechSplitter(asked ? { limit: Infinity } : undefined);
    var me = { dead: false, done: asked ? asked.done : null };
    var texts = [], ready = [], making = false, playing = false, started = false, credited = false, ended = false, spoke = false, failure = null;
    current = me;

    /* a failure is shown when the reply has ended, so the reply's own status line does not wipe it */
    function report() { if (failure !== null && ended) { var message = failure; failure = null; opts.onSpeakError(message); } }
    function fail(what, e) {
      if (me.dead) return;
      me.dead = true;
      opts.log(what, e);
      failure = String(e).slice(0, 80);
      report();
      finished(me);
    }

    function make() {
      var id = nextChunk++;
      making = true; started = true;
      invoke("synthesize_chunk", { id: id, text: texts.shift() }).then(function (r) {
        making = false;
        if (r && r.spoken) { spoke = true; ready.push({ id: id, turn: r.turn, credit: r.credit }); }
        pump();
      }).catch(function (e) { fail("synthesize_chunk failed", e); });
    }

    function play() {
      var chunk = ready.shift();
      playing = true;
      if (!credited && host) { credited = true; opts.showCredit(host, chunk.credit); }
      invoke("play_chunk", { id: chunk.id, turn: chunk.turn }).then(function (ok) {
        playing = false;
        if (ok === false) { me.dead = true; finished(me); } /* the app stopped speech */
        pump();
      }).catch(function (e) { fail("play_chunk failed", e); });
    }

    function pump() {
      if (me.dead || (!speakOn && !asked)) return;
      if (!making && texts.length && ready.length + (playing ? 1 : 0) < AHEAD) make();
      if (!playing && ready.length) play();
      if (ended && !making && !playing && !texts.length && !ready.length) {
        /* me.done is still there only the first time, for a reading on request */
        if (me.done && !spoke && opts.onNothingToRead) opts.onNothingToRead();
        finished(me);
      }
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

  function readAloud(key, text, host) {
    if (!key || !text) return Promise.resolve();
    if (reading === key) return stop();
    var token = {};
    var session = begin(host, { done: function () { if (readToken === token) { readToken = null; setReading(null); } } });
    readToken = token;
    setReading(key);
    /* what is being said now is cut off before the first piece of this is made */
    return silence().then(function () { session.push(text); session.end(); });
  }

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
    return invoke("set_voice_choice", { id: id }).then(function () { return load(); }).catch(function (e) {
      opts.log("set_voice_choice failed", e);
      opts.onSpeakError(String(e).slice(0, 80));
      return load();
    });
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

  return { load: load, stop: stop, speak: speak, begin: begin, readAloud: readAloud, reading: function () { return reading; }, choose: choose, setAuto: setAuto, preview: preview, isOn: isOn };
}
