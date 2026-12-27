/* Mic input (P11): record from the microphone, turn the take into a 16 kHz mono WAV and hand it to the backend, which
   transcribes it with Whisper. This file holds the parts that can be tested without a window: resampling, WAV encoding,
   base64, the texts shown for errors, and the recorder (its browser pieces are passed in, so a check can fake them).
   The click handling and the commands are wired in main.js. Nothing here parses HTML. */

export var TARGET_RATE = 16000; /* what Whisper wants */
export var MAX_SECONDS = 60; /* a take is cut off here and transcribed anyway */
export var MIN_SECONDS = 0.4; /* shorter takes are a mis-click */
export var MIN_PEAK = 0.01; /* quieter than this is silence, not speech */

export var END_SILENCE_S = 1.4; /* this much quiet after speech ends the take by itself (Elfie's daemon uses 0.7 s; this is dictation, so pauses are longer) */
export var NO_SPEECH_S = 10; /* a take with no speech at all is dropped after this long */
export var SPEECH_MIN_S = 0.2; /* sound must last this long to count as speech, so a click or a cough does not */
export var NORMALIZE_TARGET = 0.8; /* quiet takes are raised to this peak before transcription */
export var NORMALIZE_MAX_GAIN = 20; /* ...but never by more than this, so a near-silent take is not blown up into noise */

var BLOCK = 4096; /* samples per processing callback */
var CHUNK = 0x8000; /* bytes per String.fromCharCode call, so a long take cannot overflow the call stack */

/* Resamples by averaging: each output sample is the mean of the input samples it covers (at least one). */
export function downsample(samples, fromRate, toRate) {
  var n = samples.length;
  if (fromRate === toRate) return Float32Array.from(samples);
  var outLen = Math.floor(n * toRate / fromRate);
  var out = new Float32Array(outLen);
  for (var i = 0; i < outLen; i++) {
    var a = Math.floor(i * fromRate / toRate);
    var b = Math.max(a + 1, Math.floor((i + 1) * fromRate / toRate));
    if (b > n) b = n;
    var sum = 0;
    for (var j = a; j < b; j++) sum += samples[j];
    out[i] = sum / (b - a);
  }
  return out;
}

export function peak(samples) {
  var p = 0;
  for (var i = 0; i < samples.length; i++) {
    var v = Math.abs(samples[i]);
    if (v > p) p = v;
  }
  return p;
}

/* Root mean square: the loudness of a block of samples. */
export function rms(samples) {
  var n = samples.length;
  if (!n) return 0;
  var sum = 0;
  for (var i = 0; i < n; i++) sum += samples[i] * samples[i];
  return Math.sqrt(sum / n);
}

/* Returns a new array with a quiet take raised to a peak of NORMALIZE_TARGET (gain capped at NORMALIZE_MAX_GAIN). A take
   that is silent or already at or above the target is copied unchanged. Whisper's voice filter drops quiet speech, so a
   soft voice or a far microphone needs this before the take is sent. */
export function normalizePeak(samples) {
  var out = Float32Array.from(samples);
  var p = peak(out);
  if (p === 0 || p >= NORMALIZE_TARGET) return out;
  var gain = Math.min(NORMALIZE_MAX_GAIN, NORMALIZE_TARGET / p);
  for (var i = 0; i < out.length; i++) out[i] = out[i] * gain;
  return out;
}

function clamp(x, lo, hi) { return x < lo ? lo : x > hi ? hi : x; }

/* Decides when a take has ended by itself (the idea comes from Elfie's daemon: measure the room, then call it speech when
   the sound rises clearly above it, and the end when it falls back for long enough). feed(level, seconds) takes the
   loudness (rms) of one block and how long the block lasts, and returns "silence" once speech has been heard and
   END_SILENCE_S of quiet followed, "no-speech" once NO_SPEECH_S passed without speech, otherwise null. It reports once. */
export function createEndpointer() {
  var floor, elapsed, speechRun, speechSeen, silentRun, done, maxLevel, threshold;
  function reset() { floor = null; elapsed = 0; speechRun = 0; speechSeen = false; silentRun = 0; done = false; maxLevel = 0; threshold = 0; }
  reset();
  return {
    get elapsed() { return elapsed; },
    get maxLevel() { return maxLevel; }, /* the loudest block fed so far */
    get floor() { return floor === null ? 0 : floor; }, /* the room level it measured */
    get threshold() { return threshold; }, /* the level a block must pass to count as speech */
    reset: reset,
    feed: function (level, seconds) {
      if (done) return null;
      elapsed += seconds;
      /* the room level: follows quiet down at once, rises only slowly, so speech cannot raise it much */
      if (floor === null || level < floor) floor = level; else floor += (level - floor) * Math.min(1, 0.1 * seconds);
      var startAt = clamp(floor * 3, 0.012, 0.05); /* above this is sound; the cap keeps a take that begins with speech from hiding it */
      threshold = startAt;
      if (level > maxLevel) maxLevel = level;
      var endAt = clamp(floor * 2, 0.008, 0.03); /* below this is quiet */
      if (!speechSeen) {
        /* sound adds to the run; a quiet block only takes half as much off, so the dips between syllables and words do not reset it, while a lone click still fades away */
        speechRun = level > startAt ? speechRun + seconds : Math.max(0, speechRun - seconds / 2);
        if (speechRun >= SPEECH_MIN_S - 1e-9) speechSeen = true;
      } else {
        silentRun = level < endAt ? silentRun + seconds : 0;
        if (silentRun >= END_SILENCE_S - 1e-9) { done = true; return "silence"; }
      }
      if (!speechSeen && elapsed >= NO_SPEECH_S - 1e-9) { done = true; return "no-speech"; }
      return null;
    }
  };
}

/* Is this 16 kHz take worth sending? `message` is what the status line shows when it is not. */
export function judgeTake(samples) {
  var seconds = samples.length / TARGET_RATE;
  if (seconds < MIN_SECONDS) return { ok: false, reason: "short", message: "TOO SHORT. CLICK THE MIC, SPEAK, THEN CLICK IT AGAIN" };
  if (peak(samples) < MIN_PEAK) return { ok: false, reason: "quiet", message: "I HEARD NO SOUND. CHECK THE MICROPHONE" };
  return { ok: true, seconds: seconds };
}

/* A short description of a 16 kHz take for the status line: its length and the loudest sample, before any normalizing.
   It tells a recording that was silent from one that held sound Whisper did not accept as speech. */
export function describeTake(samples) {
  return (samples.length / TARGET_RATE).toFixed(1) + " S, PEAK " + peak(samples).toFixed(3);
}

/* What the endpointer saw in a take, for the status line when it heard no speech: the loudest block, the room level and
   the level a block had to pass. If LOUDEST stays under NEEDS, the sound was too quiet to count as speech. */
export function describeLevels(levels) {
  var l = levels || {};
  function n(v) { return (typeof v === "number" && isFinite(v) ? v : 0).toFixed(3); }
  return "LOUDEST " + n(l.loudest) + ", ROOM " + n(l.floor) + ", NEEDS " + n(l.threshold);
}

/* 16-bit PCM mono WAV with the canonical 44 byte header. */
export function encodeWav(samples, rate) {
  var n = samples.length;
  var buf = new ArrayBuffer(44 + 2 * n);
  var v = new DataView(buf);
  function tag(o, s) { for (var i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); }
  tag(0, "RIFF"); v.setUint32(4, 36 + 2 * n, true); tag(8, "WAVE");
  tag(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  tag(36, "data"); v.setUint32(40, 2 * n, true);
  for (var i = 0; i < n; i++) {
    var s = samples[i];
    if (s !== s) s = 0; /* NaN */
    s = s > 1 ? 1 : s < -1 ? -1 : s;
    v.setInt16(44 + 2 * i, Math.round(s < 0 ? s * 32768 : s * 32767), true);
  }
  return new Uint8Array(buf);
}

export function bytesToBase64(bytes) {
  var parts = [];
  for (var i = 0; i < bytes.length; i += CHUNK) parts.push(String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK)));
  return btoa(parts.join(""));
}

/* The status line text for a microphone that could not be opened. */
export function explainMicError(err) {
  var name = err && err.name;
  var message = err && err.message;
  if (name === "NotAllowedError" || name === "SecurityError") return "MIC BLOCKED. ALLOW ESCANOR IN SYSTEM SETTINGS > PRIVACY & SECURITY > MICROPHONE";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "NO MICROPHONE FOUND";
  if (name === "NotReadableError" || name === "AbortError") return "THE MICROPHONE IS BUSY IN ANOTHER APP";
  if (message === "unsupported") return "NO MICROPHONE ACCESS IN THIS WINDOW";
  return "MIC ERROR: " + String(message || err).slice(0, 80);
}

/* The status line text for a transcription the backend could not do. */
export function explainTranscribeError(e) {
  return "VOICE INPUT ERROR: " + String(e && e.message ? e.message : e).slice(0, 120);
}

/* Adds the transcript after whatever is already in the composer, separated by one space. */
export function joinTranscript(existing, text) {
  var t = String(text === undefined || text === null ? "" : text).trim();
  var e = String(existing === undefined || existing === null ? "" : existing).replace(/\s+$/, "");
  if (!t) return String(existing === undefined || existing === null ? "" : existing);
  return e ? e + " " + t : t;
}

/* The recorder. `deps` brings the browser pieces: getUserMedia(constraints), the AudioContext constructor and an
   optional maxSeconds. `onLimit` is called once when a take reaches the limit; the caller decides what to do then.
   `onEnd(why)` is called when the take ended by itself: "silence" (speech, then a pause), "no-speech" or "lost" (the
   microphone stopped). */
export function createRecorder(deps, onLimit, onEnd) {
  var maxSeconds = deps && deps.maxSeconds ? deps.maxSeconds : MAX_SECONDS;
  var endpointer = createEndpointer();
  var ctx = null, stream = null, source = null, proc = null, gain = null;
  var chunks = [], total = 0, limited = false, recording = false, starting = false;

  function teardown() {
    recording = false;
    [proc, source, gain].forEach(function (node) { try { if (node) node.disconnect(); } catch (e) { /* already gone */ } });
    if (proc) proc.onaudioprocess = null;
    if (stream) { try { stream.getTracks().forEach(function (tr) { tr.stop(); }); } catch (e) { /* already stopped */ } }
    if (ctx && ctx.close) { try { var c = ctx.close(); if (c && c.catch) c.catch(function () {}); } catch (e) { /* already closed */ } }
  }

  var self = {
    get recording() { return recording; },
    /* What the endpointer saw in the latest take; it stays readable after cancel and starts over with the next take. */
    get levels() { return { loudest: endpointer.maxLevel, floor: endpointer.floor, threshold: endpointer.threshold }; },
    start: function () {
      if (recording || starting) return Promise.reject(new Error("already recording"));
      if (!deps || typeof deps.getUserMedia !== "function") return Promise.reject(new Error("unsupported"));
      starting = true;
      chunks = []; total = 0; limited = false; endpointer.reset();
      return Promise.resolve(deps.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } }))
        .then(function (s) {
          stream = s;
          /* unplugged, or the permission taken back: the take ends at once (closing it here does not fire this) */
          s.getTracks().forEach(function (tr) { tr.onended = function () { if (recording && stream === s && onEnd) onEnd("lost"); }; });
          ctx = new deps.AudioContext();
          return ctx.state === "suspended" ? ctx.resume() : null;
        })
        .then(function () {
          source = ctx.createMediaStreamSource(stream);
          proc = ctx.createScriptProcessor(BLOCK, 1, 1);
          gain = ctx.createGain(); gain.gain.value = 0; /* the processor only runs when connected on; muted so nothing is played back */
          proc.onaudioprocess = function (ev) {
            if (!recording || limited) return;
            var d = ev.inputBuffer.getChannelData(0);
            chunks.push(new Float32Array(d)); total += d.length;
            if (total >= maxSeconds * ctx.sampleRate) { limited = true; if (onLimit) onLimit(); return; }
            var why = endpointer.feed(rms(d), d.length / ctx.sampleRate);
            if (why && onEnd) onEnd(why);
          };
          source.connect(proc); proc.connect(gain); gain.connect(ctx.destination);
          recording = true; starting = false;
        })
        .catch(function (e) { starting = false; teardown(); throw e; });
    },
    /* Ends the take and resolves with its samples at 16 kHz, cut to the limit. */
    stop: function () {
      if (!recording) return Promise.reject(new Error("not recording"));
      var rate = ctx.sampleRate, all = new Float32Array(total), at = 0;
      chunks.forEach(function (c) { all.set(c, at); at += c.length; });
      chunks = []; total = 0;
      teardown();
      var out = downsample(all, rate, TARGET_RATE);
      var max = Math.floor(maxSeconds * TARGET_RATE);
      return Promise.resolve(out.length > max ? out.slice(0, max) : out);
    },
    /* Throws the take away. */
    cancel: function () {
      chunks = []; total = 0;
      teardown();
    }
  };
  return self;
}
