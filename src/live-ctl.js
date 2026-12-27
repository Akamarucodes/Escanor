/* Live voice conversation (P123c): talk with Google's Live API like a phone call, with no clicking between turns. While it is on,
   the microphone is streamed to Google in 100 ms pieces (through the app, which holds the key), Google's voice is played as it
   arrives, and speaking over Escanor cuts the voice off. What was said, and what Escanor answered, is saved into the chat as
   ordinary messages. createLive(o) returns { toggle(), isOn(), state() }; state() is "off", "starting" or "on". It is off at every
   start. The ports it needs:
     o.invoke(command, args)   talks to the app: live_start({ onEvent }), live_audio({ pcmBase64 }), live_stop()
     o.channel()               a new event channel with an onmessage property (the events of live_cmd.rs: ready, audio, input_text,
                               output_text, interrupted, turn_complete, go_away, error, closed)
     o.openAudio(onBlock, onLost)  opens the microphone; resolves { ctx, rate, close() }, calls onBlock(Float32Array) for every block and
                               onLost() if the microphone stops by itself
     o.makePlayer(ctx, { onStart, onIdle })   the voice player { push(base64), clear(), playing() }
     o.world                   the shared orb state ({ mode })       o.setStatus(text)    writes the status line
     o.button { setPressed(on) }    o.busy()   an answer is being made      o.lock(on)    locks the chat while live (as a reply does)
     o.chat()                  the open chat ({ id }) or undefined      o.addMessage(chatId, { r, t })   puts a message in the chat and keeps it
     o.autoTitle(chat, text)   names a new chat after the first thing said
     o.stopSpeech(), o.cancelMic()   what must not run at the same time
     o.log(text, error)
   A turn is saved when Google says it is complete, when it is cut off by the person speaking, and when the conversation ends.
   Nothing here touches the page, storage or timers. */

import { createUplink } from "./live-audio.js";
import { explainMicError } from "./mic.js";
import { noChatMessage } from "./failure.js";

var STATUS_MAX = 120;
var NOT_RUNNING = "Live voice is not running."; /* the text of live_cmd.rs NOT_RUNNING */

function reason(e) {
  var t = typeof e === "string" ? e : e && e.message ? e.message : String(e);
  return t.slice(0, STATUS_MAX);
}

export function createLive(o) {
  var state = "off";
  var run = null; /* the conversation in progress (or being opened) */
  var opening = Promise.resolve(); /* settles when the last live_start (and the stop of a session that opened too late) is done: starts go one at a time */
  var bare = null; /* the run that ended because the app said "not running": Google's close reason, if it follows, replaces that bare text */

  /* saves what has been said so far in this turn: first what the person said, then the answer */
  function flush(r) {
    var u = r.u.trim(), b = r.b.trim();
    r.u = ""; r.b = "";
    if (u) {
      if (!r.titled) { r.titled = true; o.autoTitle(r.chat, u); }
      o.addMessage(r.chat.id, { r: "u", t: u });
    }
    if (b) o.addMessage(r.chat.id, { r: "b", t: b });
  }

  /* ends the conversation: saves the turn in progress, lets go of the voice and the microphone and gives the chat back */
  function end(text, tellApp) {
    var r = run;
    if (!r) return;
    run = null; state = "off";
    /* the microphone, the voice and the connection go first: an error while saving must not leave them on (P197) */
    if (r.player) r.player.clear();
    if (r.audio) r.audio.close();
    if (tellApp) { try { Promise.resolve(o.invoke("live_stop")).catch(function (e) { o.log("live_stop failed", e); }); } catch (e) { o.log("live_stop failed", e); } }
    var notSaved = "";
    try { flush(r); } catch (e) { o.log("saving the last turn failed", e); notSaved = "COULD NOT SAVE WHAT WAS SAID: " + reason(e); }
    o.lock(false); o.button.setPressed(false); o.world.mode = "idle";
    o.setStatus(text || notSaved);
  }

  function sendBlock(r, block) {
    r.uplink.push(block).forEach(function (piece) {
      var sent;
      try { sent = o.invoke("live_audio", { pcmBase64: piece }); } catch (e) { sent = Promise.reject(e); }
      Promise.resolve(sent).catch(function (e) {
        if (run !== r) return;
        var why = reason(e);
        end("LIVE ENDED: " + why, true);
        if (why === NOT_RUNNING) bare = r; /* the app only knows the session is gone; Google's reason may still be on its way */
      });
    });
  }

  function onEvent(r, ev) {
    switch (ev.kind) {
      case "ready":
        if (state !== "starting") return;
        state = "on"; o.world.mode = "listening";
        o.setStatus("LIVE. JUST TALK, EVEN OVER ME. TAP LIVE TO END");
        return;
      case "audio": if (r.player) r.player.push(ev.data); return;
      case "interrupted": if (r.player) r.player.clear(); flush(r); return;
      case "input_text": r.u += ev.text; return;
      case "output_text": r.b += ev.text; return;
      case "turn_complete": flush(r); return;
      case "go_away": o.setStatus("LIVE WILL END SOON. START IT AGAIN THEN"); return;
      case "error": o.setStatus("LIVE ERROR: " + reason(ev.message)); return;
      case "closed": end("LIVE ENDED: " + ev.message, false); return;
    }
  }

  function start() {
    if (o.busy()) { o.setStatus("WAIT FOR THE ANSWER TO FINISH, THEN START LIVE"); return; }
    var chat = o.chat();
    if (!chat) { o.setStatus(noChatMessage()); return; }
    var r = { chat: chat, u: "", b: "", titled: false, audio: null, player: null, uplink: null };
    run = r; state = "starting"; bare = null;
    o.lock(true); o.stopSpeech(); o.cancelMic(); o.button.setPressed(true);
    o.world.mode = "processing"; o.setStatus("CONNECTING...");
    var channel = o.channel();
    channel.onmessage = function (ev) {
      if (run === r) { onEvent(r, ev); return; }
      if (bare === r && ev && ev.kind === "closed") { bare = null; o.setStatus("LIVE ENDED: " + ev.message); } /* the reason behind "not running" */
    };
    function onBlock(block) { if (run === r && state === "on") sendBlock(r, block); }
    /* without this a lost microphone left Live on, listening to nothing */
    function onLost() { if (run === r) end("LIVE ENDED: THE MICROPHONE STOPPED", true); }
    o.openAudio(onBlock, onLost).then(function (audio) {
      if (run !== r) { audio.close(); return null; } /* ended while the microphone was being opened */
      r.audio = audio; r.uplink = createUplink(audio.rate);
      r.player = o.makePlayer(audio.ctx, {
        onStart: function () { if (run === r && state === "on") o.world.mode = "speaking"; },
        onIdle: function () { if (run === r && state === "on") o.world.mode = "listening"; }
      });
      /* live_start calls go one at a time: a start (and the stop for a session that opened after its run ended) must be finished
         before the next run starts, or that stop would end the new conversation */
      var mine = opening.then(function () {
        if (run !== r) return null; /* ended while it waited for the earlier start: never connect */
        return Promise.resolve(o.invoke("live_start", { onEvent: channel })).then(function () {
          if (run !== r) { return Promise.resolve(o.invoke("live_stop")).catch(function (e) { o.log("live_stop failed", e); }); } /* ended while connecting: end the session that opened */
        }, function (e) { if (run === r) end("LIVE: " + reason(e), false); });
      });
      opening = mine.then(function () {}, function () {});
      return mine;
    }, function (e) { if (run === r) end(explainMicError(e), false); })
      .catch(function (e) { o.log("live start failed", e); if (run === r) end("LIVE ERROR: " + reason(e), true); });
  }

  return {
    toggle: function () { if (state === "off") start(); else end("", true); },
    isOn: function () { return state === "on"; },
    state: function () { return state; }
  };
}
