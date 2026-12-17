/* Mic input controller (P57): the click handling and the life of one take, kept out of main.js so it can be tested.
   A click on the mic starts a take (the orb is cleared and any speech stopped first, so the mic does not hear Escanor);
   a click while recording, the time limit, or a pause after speech ends it; the take is judged, sent to the transcribe_audio
   command as a 16 kHz WAV and the text is put in the composer for the person to read, change and send. Nothing is sent
   from here; hands-free (handsfree-ctl.js) sends it when that mode is on. Everything it needs comes in as an argument:
     makeRecorder(onLimit, onEnd)  builds the recorder (the page gives it its browser pieces) and hands it the two callbacks
     world        the shared orb state ({ mode }); busy() says whether a reply is being made; setStatus(text) writes the status line
                  (while a reply is being made the status line and the orb belong to the reply: the take still goes on and its text still
                  reaches the composer, but it writes neither, so a take that ends later cannot wipe the reply's THINKING...)
     clearActivity(), stopSpeech()  what a new take starts from
     invoke(command, args)  talks to the app; button { setPressed(on), setDisabled(off) } is the mic button
     composer { read(), put(text) }  put sets the text, resizes the box and focuses it; log(message, error) reports a failure
     taken(kind)  optional: told what became of a take (hands-free, P122): "text" (it is in the box), "unsure" (in the box, but the
                  recorder had heard no speech, so the words may come from noise), "nothing" or "failed"
   The recorder also has cancel() (throws a take away). cancel() on the controller is what the page calls when a message is sent: a take
   that is still recording or still opening is thrown away, so it cannot go on while the reply is made and spoken, hear Escanor and
   put that in the composer; a take that is already being transcribed is left alone (its text still reaches the composer).
   The state is one of idle, starting, recording, transcribing and is kept inside the controller. */

import { judgeTake, encodeWav, bytesToBase64, explainMicError, explainTranscribeError, joinTranscript, TARGET_RATE, normalizePeak, describeTake, describeLevels } from "./mic.js";

export function createMicController(o) {
  var world = o.world;
  var state = "idle"; /* idle | starting | recording | transcribing */
  var dropStart = false; /* cancel() came while the microphone was still opening: the take is thrown away when it is ready (every new take starts with it false) */
  var recorder = o.makeRecorder(onLimit, onEnd);

  /* the status line belongs to a reply while one is being made */
  function say(text) { if (!o.busy()) o.setStatus(text); }

  function report(kind) { if (o.taken) o.taken(kind); }

  function setState(next) {
    state = next;
    o.button.setPressed(next === "recording");
    o.button.setDisabled(next === "transcribing");
  }

  /* a take that reaches the time limit is ended like a click */
  function onLimit() { if (state === "recording") endTake(); }
  /* ended by itself (a pause after speech, or no speech found): transcribed like a click, since Whisper's voice filter
     decides if words are in it and a misjudged quiet take must not be thrown away unheard */
  function onEnd(why) {
    if (state !== "recording") return;
    endTake(why);
  }

  function startTake() {
    o.clearActivity(); o.stopSpeech();
    dropStart = false;
    setState("starting"); say("OPENING THE MICROPHONE...");
    recorder.start().then(function () {
      if (dropStart) { recorder.cancel(); setState("idle"); return; }
      setState("recording");
      if (!o.busy()) world.mode = "listening";
      say("LISTENING... PAUSE WHEN YOU ARE DONE, OR CLICK THE MIC");
    }).catch(function (err) {
      o.log("mic start failed", err);
      setState("idle"); if (!o.busy()) world.mode = "idle";
      say(explainMicError(err));
      report("failed");
    });
  }

  function endTake(why) {
    setState("transcribing"); say("TRANSCRIBING...");
    if (!o.busy()) world.mode = "processing";
    recorder.stop().then(function (samples) {
      var verdict = judgeTake(samples);
      if (!verdict.ok) { say(verdict.message); report("nothing"); return null; }
      return o.invoke("transcribe_audio", { wavBase64: bytesToBase64(encodeWav(normalizePeak(samples), TARGET_RATE)) }).then(function (text) {
        var said = String(text || "").trim();
        if (!said) { say("NO SPEECH HEARD (" + describeTake(samples) + "; " + describeLevels(recorder.levels) + "). TRY AGAIN"); report("nothing"); return; }
        o.composer.put(joinTranscript(o.composer.read(), said));
        say("");
        report(why === "no-speech" ? "unsure" : "text");
      });
    }).catch(function (err) {
      o.log("transcribe failed", err);
      say(explainTranscribeError(err));
      report("failed");
    }).then(function () { setState("idle"); if (!o.busy()) world.mode = "idle"; });
  }

  function click() {
    if (state === "transcribing" || state === "starting") return;
    if (state === "recording") { endTake(); return; }
    if (o.busy()) return;
    startTake();
  }

  /* a message is being sent: an open take is thrown away */
  function cancel() {
    if (state === "recording") { recorder.cancel(); setState("idle"); }
    else if (state === "starting") dropStart = true;
  }

  return { click: click, cancel: cancel, state: function () { return state; } };
}
