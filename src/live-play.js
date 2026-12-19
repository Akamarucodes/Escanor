/* Live voice, playback part (P123c): plays Google's voice. Each piece of 24 kHz audio is put on the audio context's clock right
   after the one before it, so the pieces sound as one voice, and clear() cuts everything off at once (the person spoke over
   Escanor). createPlayer(o) returns { push(base64), clear(), playing() }. It needs:
     o.ctx       the audio context { currentTime, destination, createBuffer, createBufferSource }
     o.rate      the sample rate of the pieces (24000)
     o.lead      seconds between now and the start of a run of pieces, so the first piece is not cut at its start
     o.onStart() a run of pieces begins (nothing was playing)      o.onIdle() the last piece has ended or clear() cut it off
   Nothing here touches the page. */

import { pcmBase64ToFloat } from "./live-audio.js";

export function createPlayer(o) {
  var list = [];  /* the pieces that are scheduled or playing */
  var next = 0;   /* the context time at which the next piece starts */
  var lead = o.lead === undefined ? 0.06 : o.lead;

  function push(b64) {
    var samples = pcmBase64ToFloat(b64);
    if (!samples.length) return;
    var buffer = o.ctx.createBuffer(1, samples.length, o.rate);
    buffer.getChannelData(0).set(samples);
    var src = o.ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(o.ctx.destination);
    var wasIdle = list.length === 0;
    var at = Math.max(next, o.ctx.currentTime + lead);
    src.onended = function () {
      var i = list.indexOf(src);
      if (i < 0) return; /* cut off by clear() already */
      list.splice(i, 1);
      if (!list.length) { next = 0; if (o.onIdle) o.onIdle(); }
    };
    list.push(src);
    src.start(at);
    next = at + samples.length / o.rate;
    if (wasIdle && o.onStart) o.onStart();
  }

  function clear() {
    var had = list.length > 0, cut = list;
    list = []; next = 0;
    cut.forEach(function (src) {
      src.onended = null;
      try { src.stop(); } catch (e) { /* already stopped */ }
      try { src.disconnect(); } catch (e) { /* already gone */ }
    });
    if (had && o.onIdle) o.onIdle();
  }

  return { push: push, clear: clear, playing: function () { return list.length > 0; } };
}
