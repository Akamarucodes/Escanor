/* Live voice, audio part (P123c): everything about sound that can be tested without a window. The microphone is cut into 100 ms
   pieces of 16 kHz 16-bit mono audio (what Google's Live API takes), Google's 24 kHz audio is turned back into samples, and
   openLiveAudio opens the microphone and an audio context for a live conversation. The browser pieces are passed in as
   `deps` ({ getUserMedia, AudioContext }), so a check can fake them. Nothing here touches the page. */

import { bytesToBase64 } from "./mic.js";

export var INPUT_RATE = 16000;  /* what the microphone is sent as */
export var OUTPUT_RATE = 24000; /* what Google's voice arrives as */
export var PIECE_SAMPLES = 1600; /* 100 ms of audio at INPUT_RATE */

var BLOCK = 2048; /* samples per microphone callback */

function concat(a, b) {
  var out = new Float32Array(a.length + b.length);
  out.set(a); out.set(b, a.length);
  return out;
}

/* Samples (-1 to 1) as base64 of 16-bit little-endian PCM. Values outside -1..1 are clamped, NaN is silence. */
export function floatToPcmBase64(samples) {
  var n = samples.length;
  if (!n) return "";
  var bytes = new Uint8Array(2 * n), view = new DataView(bytes.buffer);
  for (var i = 0; i < n; i++) {
    var s = samples[i];
    if (s !== s) s = 0;
    s = s > 1 ? 1 : s < -1 ? -1 : s;
    view.setInt16(2 * i, Math.round(s < 0 ? s * 32768 : s * 32767), true);
  }
  return bytesToBase64(bytes);
}

/* Base64 of 16-bit little-endian PCM as samples between -1 and 1. A stray last byte, empty or broken input give fewer samples
   or none; nothing throws. */
export function pcmBase64ToFloat(b64) {
  if (typeof b64 !== "string" || !b64) return new Float32Array(0);
  var raw;
  try { raw = atob(b64); } catch (e) { return new Float32Array(0); }
  var n = raw.length >> 1, out = new Float32Array(n);
  for (var i = 0; i < n; i++) {
    var v = raw.charCodeAt(2 * i) | (raw.charCodeAt(2 * i + 1) << 8);
    if (v & 0x8000) v -= 0x10000;
    out[i] = v / 32768;
  }
  return out;
}

/* Resamples a stream by averaging, block by block. Each output sample is the mean of the input samples it covers (at least one);
   the windows are fixed by the absolute position, so the result does not depend on how the input was cut into blocks and there is
   no drift. A block too short to finish a sample waits for the next one. */
export function createResampler(fromRate, toRate) {
  if (fromRate === toRate) return { push: function (samples) { return Float32Array.from(samples); } };
  var rest = new Float32Array(0), made = 0, base = 0; /* made: output samples so far; base: the input position of rest[0] */
  return {
    push: function (samples) {
      var all = concat(rest, samples), out = [];
      for (;;) {
        var a = Math.floor(made * fromRate / toRate);
        var b = Math.max(a + 1, Math.floor((made + 1) * fromRate / toRate));
        if (b - base > all.length) break;
        var sum = 0;
        for (var j = a - base; j < b - base; j++) sum += all[j];
        out.push(sum / (b - a));
        made++;
      }
      var drop = Math.floor(made * fromRate / toRate) - base;
      if (drop > 0) { all = all.slice(drop); base += drop; }
      rest = all;
      return Float32Array.from(out);
    }
  };
}

/* The microphone side: push(block) takes a block of samples at `rate` and returns the finished pieces (base64 strings, each
   PIECE_SAMPLES samples at INPUT_RATE), usually none or one. What is left over waits for the next block. */
export function createUplink(rate) {
  var resampler = createResampler(rate, INPUT_RATE), pending = new Float32Array(0);
  return {
    push: function (block) {
      var all = concat(pending, resampler.push(block)), pieces = [], at = 0;
      while (all.length - at >= PIECE_SAMPLES) { pieces.push(floatToPcmBase64(all.subarray(at, at + PIECE_SAMPLES))); at += PIECE_SAMPLES; }
      pending = all.slice(at);
      return pieces;
    }
  };
}

/* Opens the microphone (one channel, with echo cancellation, noise suppression and automatic gain, so Escanor hears itself as
   little as the browser can manage) and an audio context, and passes every block to onBlock as a copy. onLost() is called when the
   microphone stops by itself (unplugged, or the permission taken back); closing it here does not call it. Resolves with
   { ctx, rate, close }: the context (the voice is played on it too), its sample rate and close(), which lets everything go
   (twice is the same as once). Rejects with the browser's own error; nothing stays open after a failure. */
export function openLiveAudio(deps, onBlock, onLost) {
  if (!deps || typeof deps.getUserMedia !== "function") return Promise.reject(new Error("unsupported"));
  var stream = null, ctx = null, source = null, proc = null, gain = null, closed = false;
  function close() {
    if (closed) return;
    closed = true;
    if (proc) proc.onaudioprocess = null;
    [proc, source, gain].forEach(function (node) { try { if (node) node.disconnect(); } catch (e) { /* already gone */ } });
    if (stream) { try { stream.getTracks().forEach(function (tr) { tr.stop(); }); } catch (e) { /* already stopped */ } }
    if (ctx && ctx.close) { try { var c = ctx.close(); if (c && c.catch) c.catch(function () {}); } catch (e) { /* already closed */ } }
  }
  return Promise.resolve(deps.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } }))
    .then(function (s) {
      stream = s;
      stream.getTracks().forEach(function (tr) { tr.onended = function () { if (!closed && onLost) onLost(); }; });
      ctx = new deps.AudioContext();
      return ctx.state === "suspended" ? ctx.resume() : null;
    })
    .then(function () {
      source = ctx.createMediaStreamSource(stream);
      proc = ctx.createScriptProcessor(BLOCK, 1, 1);
      gain = ctx.createGain(); gain.gain.value = 0; /* the processor only runs when connected on; muted so nothing is played back */
      proc.onaudioprocess = function (ev) { if (closed) return; onBlock(new Float32Array(ev.inputBuffer.getChannelData(0))); };
      source.connect(proc); proc.connect(gain); gain.connect(ctx.destination);
      return { ctx: ctx, rate: ctx.sampleRate, close: close };
    })
    .catch(function (e) { close(); throw e; });
}
