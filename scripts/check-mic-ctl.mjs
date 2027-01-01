import { createMicController } from '../src/mic-ctl.js';
import { TARGET_RATE } from '../src/mic.js';

// Behaviour tests for the mic input controller (src/mic-ctl.js): the click handling and the take from "starting" to "idle".
// It runs the real code with a scripted recorder and a scripted app, so what is checked is what happens, not what the source says.
const checks = [];
function check(name, fn) {
  const done = (ok) => checks.push([name, ok === true]);
  return Promise.resolve().then(fn).then(done, (e) => { console.log('     threw: ' + (e && e.stack || e)); done(false); });
}
const tick = () => new Promise((r) => setTimeout(r, 0));
const settle = async () => { for (let i = 0; i < 12; i++) await tick(); };
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
// A 16 kHz take of `seconds` seconds whose samples alternate between +level and -level (its peak is `level`).
const tone = (seconds, level) => { const a = new Float32Array(Math.round(seconds * TARGET_RATE)); for (let i = 0; i < a.length; i++) a[i] = i % 2 ? level : -level; return a; };
const micError = (name, message) => Object.assign(new Error(message || name), { name });

function setup(opts = {}) {
  const events = [];
  const status = [];
  const logs = [];
  const invokes = [];
  const world = { mode: opts.mode || 'idle' };
  const state = { busy: !!opts.busy };
  const button = { pressed: false, disabled: false, history: [] };
  const composer = { text: opts.composerText === undefined ? '' : opts.composerText, puts: [] };
  const rec = { starts: 0, stops: 0, cancels: 0, madeBy: 0, levels: opts.levels || { loudest: 0.05, floor: 0.004, threshold: 0.012 }, startD: null, stopD: null };
  let onLimit = null, onEnd = null;
  const timers = []; /* what the controller asked to be called later */
  const makeRecorder = (limit, end) => {
    rec.madeBy++; onLimit = limit; onEnd = end;
    return {
      start() { rec.starts++; rec.startD = deferred(); events.push('recorder.start'); return rec.startD.promise; },
      stop() { rec.stops++; rec.stopD = deferred(); events.push('recorder.stop'); return rec.stopD.promise; },
      cancel() { rec.cancels++; events.push('recorder.cancel'); },
      get levels() { return rec.levels; },
    };
  };
  const ctl = createMicController({
    makeRecorder,
    world,
    busy: () => state.busy,
    live: () => !!opts.live,
    setStatus: (t) => { status.push(t); events.push('status:' + t); },
    clearActivity: () => events.push('clearActivity'),
    stopSpeech: () => events.push('stopSpeech'),
    invoke: (cmd, args) => { invokes.push([cmd, args]); return opts.invoke ? opts.invoke(cmd, args) : Promise.resolve('hello world'); },
    button: {
      setPressed: (v) => { button.pressed = v; button.history.push('pressed:' + v); },
      setDisabled: (v) => { button.disabled = v; button.history.push('disabled:' + v); },
    },
    composer: { read: () => composer.text, put: (t) => { composer.puts.push(t); composer.text = t; events.push('composer.put'); } },
    log: (...a) => logs.push(a),
    later: (fn) => timers.push(fn),
    hold: opts.hold,
  });
  const lastStatus = () => status[status.length - 1];
  // Click, let the recorder start, click again, give the recorder's samples, wait for everything to finish.
  const fullTake = async (samples) => {
    ctl.click(); rec.startD.resolve(); await settle();
    ctl.click(); rec.stopD.resolve(samples); await settle();
  };
  return { ctl, world, state, button, composer, rec, events, status, logs, invokes, lastStatus, fullTake, limit: () => onLimit(), end: (why) => onEnd(why), timers, tick: () => timers.splice(0).forEach((fn) => fn()) };
}
const goodTake = () => tone(1, 0.1);

await check('creating the controller makes exactly one recorder and does nothing to the page', async () => {
  const t = setup();
  return t.rec.madeBy === 1 && t.events.length === 0 && t.status.length === 0 && t.button.history.length === 0 && t.ctl.state() === 'idle' && t.world.mode === 'idle';
});
await check('a click on an idle mic starts a take: the orb is cleared first, then speech is stopped (so the mic does not hear Escanor), then the recorder starts', async () => {
  const t = setup(); t.ctl.click();
  return t.events.slice(0, 3).join() === 'clearActivity,stopSpeech,status:OPENING THE MICROPHONE...' && t.events[3] === 'recorder.start' && t.rec.starts === 1;
});
await check('while the microphone opens the state is "starting" and the button is neither pressed nor disabled', async () => {
  const t = setup(); t.ctl.click();
  return t.ctl.state() === 'starting' && t.button.pressed === false && t.button.disabled === false;
});
await check('when the recorder is ready the state is "recording", the button is pressed, the orb listens and the status says a pause ends the take', async () => {
  const t = setup(); t.ctl.click(); t.rec.startD.resolve(); await settle();
  return t.ctl.state() === 'recording' && t.button.pressed === true && t.world.mode === 'listening' && /^LISTENING/.test(t.lastStatus()) && /PAUSE/.test(t.lastStatus());
});
await check('a blocked microphone puts the state back to idle, the orb to idle, and shows the "MIC BLOCKED" text; the error is logged', async () => {
  const t = setup(); t.ctl.click(); t.rec.startD.reject(micError('NotAllowedError')); await settle();
  return t.ctl.state() === 'idle' && t.world.mode === 'idle' && /^MIC BLOCKED/.test(t.lastStatus()) && t.button.pressed === false && t.logs.length === 1 && t.logs[0][0] === 'mic start failed';
});
await check('a window without microphone access shows "NO MICROPHONE ACCESS IN THIS WINDOW"', async () => {
  const t = setup(); t.ctl.click(); t.rec.startD.reject(new Error('unsupported')); await settle();
  return t.lastStatus() === 'NO MICROPHONE ACCESS IN THIS WINDOW' && t.ctl.state() === 'idle';
});
await check('after a failed start the next click starts a take again', async () => {
  const t = setup(); t.ctl.click(); t.rec.startD.reject(micError('NotFoundError')); await settle();
  t.ctl.click();
  return t.rec.starts === 2 && t.ctl.state() === 'starting';
});
await check('P264: a click while a reply is being made starts nothing and the status line says why', async () => {
  const t = setup({ busy: true }); t.ctl.click(); await settle();
  return t.rec.starts === 0 && t.events.length === 1 && t.lastStatus() === 'MIC NOT STARTED: WAIT FOR THE ANSWER TO FINISH' && t.ctl.state() === 'idle';
});
await check('P264: while Live holds the chat it says to end Live', async () => {
  const t = setup({ busy: true, live: true }); t.ctl.click(); await settle();
  return t.rec.starts === 0 && t.events.length === 1 && t.lastStatus() === 'MIC NOT STARTED: END LIVE FIRST';
});
await check('P264: nothing is started later, when the reply has ended', async () => {
  const t = setup({ busy: true }); t.ctl.click(); t.state.busy = false; t.tick(); await settle();
  return t.rec.starts === 0 && t.ctl.state() === 'idle';
});
await check('a click while the microphone is opening is ignored (the recorder is started once)', async () => {
  const t = setup(); t.ctl.click(); t.ctl.click(); t.ctl.click();
  return t.rec.starts === 1 && t.rec.stops === 0 && t.ctl.state() === 'starting';
});
await check('a click while recording ends the take: the recorder stops once, the state is "transcribing", the button is released and disabled, the status says so', async () => {
  const t = setup(); t.ctl.click(); t.rec.startD.resolve(); await settle(); t.ctl.click();
  return t.rec.stops === 1 && t.ctl.state() === 'transcribing' && t.button.pressed === false && t.button.disabled === true && t.lastStatus() === 'TRANSCRIBING...';
});
await check('a click while recording works even when a reply is being made (the person can always stop the mic)', async () => {
  const t = setup(); t.ctl.click(); t.rec.startD.resolve(); await settle(); t.state.busy = true; t.ctl.click();
  return t.rec.stops === 1 && t.ctl.state() === 'transcribing';
});
await check('clicks while transcribing are ignored (one stop, one transcription, no new take is started)', async () => {
  const t = setup(); t.ctl.click(); t.rec.startD.resolve(); await settle(); t.ctl.click(); t.ctl.click(); t.ctl.click();
  const during = t.ctl.state(); t.rec.stopD.resolve(goodTake()); await settle();
  return t.rec.stops === 1 && t.rec.starts === 1 && during === 'transcribing' && t.invokes.length === 1;
});
await check('while transcribing with no reply being made the orb shows processing', async () => {
  const t = setup(); t.ctl.click(); t.rec.startD.resolve(); await settle(); t.ctl.click();
  return t.world.mode === 'processing';
});
await check('while transcribing with a reply being made the orb is left alone, also when the transcription is done', async () => {
  const t = setup(); t.ctl.click(); t.rec.startD.resolve(); await settle(); t.state.busy = true; t.world.mode = 'speaking'; t.ctl.click();
  const during = t.world.mode; t.rec.stopD.resolve(goodTake()); await settle();
  return during === 'speaking' && t.world.mode === 'speaking';
});
await check('a take shorter than 0.4 s is refused with the "TOO SHORT" text: nothing is sent, the composer is untouched, the mic is idle again', async () => {
  const t = setup(); await t.fullTake(tone(0.2, 0.3));
  return /^TOO SHORT/.test(t.lastStatus()) && t.invokes.length === 0 && t.composer.puts.length === 0 && t.ctl.state() === 'idle' && t.button.disabled === false && t.world.mode === 'idle';
});
await check('a silent take (peak under 0.01) is refused with "I HEARD NO SOUND" and is not normalized into noise and sent', async () => {
  const t = setup(); await t.fullTake(tone(1, 0.005));
  return t.lastStatus() === 'I HEARD NO SOUND. CHECK THE MICROPHONE' && t.invokes.length === 0 && t.ctl.state() === 'idle';
});
await check('a good take is sent once as transcribe_audio with a camelCase wavBase64 that holds a 16 kHz mono WAV of the whole take', async () => {
  const t = setup(); await t.fullTake(goodTake());
  if (t.invokes.length !== 1 || t.invokes[0][0] !== 'transcribe_audio') return false;
  const args = t.invokes[0][1];
  if (Object.keys(args).join() !== 'wavBase64' || typeof args.wavBase64 !== 'string') return false;
  const wav = Buffer.from(args.wavBase64, 'base64'); const view = new DataView(wav.buffer, wav.byteOffset, wav.length);
  return wav.toString('latin1', 0, 4) === 'RIFF' && wav.toString('latin1', 8, 12) === 'WAVE' && view.getUint32(24, true) === 16000 && view.getUint16(22, true) === 1 && view.getUint32(40, true) === 2 * TARGET_RATE && wav.length === 44 + 2 * TARGET_RATE;
});
await check('the take is normalized after it was judged: a quiet but audible take (peak 0.1) reaches the backend raised to a peak of 0.8', async () => {
  const t = setup(); await t.fullTake(goodTake());
  const wav = Buffer.from(t.invokes[0][1].wavBase64, 'base64'); const view = new DataView(wav.buffer, wav.byteOffset, wav.length);
  let max = 0; for (let i = 44; i + 1 < wav.length; i += 2) max = Math.max(max, Math.abs(view.getInt16(i, true)));
  return max >= 26200 && max <= 26230;
});
await check('the transcript is put after what is already in the composer, separated by one space, and the status line is cleared', async () => {
  const t = setup({ composerText: 'Please say  ' }); await t.fullTake(goodTake());
  return t.composer.puts.length === 1 && t.composer.puts[0] === 'Please say hello world' && t.lastStatus() === '' && t.ctl.state() === 'idle' && t.world.mode === 'idle' && t.button.disabled === false;
});
await check('the transcript goes into an empty composer as it is, trimmed', async () => {
  const t = setup({ invoke: () => Promise.resolve('  good morning \n') }); await t.fullTake(goodTake());
  return t.composer.puts.length === 1 && t.composer.puts[0] === 'good morning';
});
await check('the transcript is never sent: the only command the controller calls is transcribe_audio', async () => {
  const t = setup(); await t.fullTake(goodTake());
  return t.invokes.every((c) => c[0] === 'transcribe_audio') && t.invokes.length === 1;
});
await check('an empty transcript says NO SPEECH HEARD with the length and peak of the take and the levels the recorder saw, and leaves the composer alone', async () => {
  const t = setup({ invoke: () => Promise.resolve('   ') }); await t.fullTake(goodTake());
  return t.lastStatus() === 'NO SPEECH HEARD (1.0 S, PEAK 0.100; LOUDEST 0.050, ROOM 0.004, NEEDS 0.012). TRY AGAIN' && t.composer.puts.length === 0 && t.ctl.state() === 'idle' && t.world.mode === 'idle';
});
await check('a missing transcript (null) is also NO SPEECH HEARD', async () => {
  const t = setup({ invoke: () => Promise.resolve(null) }); await t.fullTake(goodTake());
  return /^NO SPEECH HEARD \(1\.0 S, PEAK 0\.100; /.test(t.lastStatus()) && t.composer.puts.length === 0;
});
await check('a failed transcription is logged and shown as VOICE INPUT ERROR with its message; the composer is untouched and the mic is idle again', async () => {
  const t = setup({ invoke: () => Promise.reject(new Error('the voice model is missing')) }); await t.fullTake(goodTake());
  return t.lastStatus() === 'VOICE INPUT ERROR: the voice model is missing' && t.composer.puts.length === 0 && t.logs.length === 1 && t.logs[0][0] === 'transcribe failed' && t.ctl.state() === 'idle' && t.button.disabled === false;
});
await check('a recorder that cannot stop is reported like a failed transcription and the mic is idle again', async () => {
  const t = setup(); t.ctl.click(); t.rec.startD.resolve(); await settle(); t.ctl.click(); t.rec.stopD.reject(new Error('not recording')); await settle();
  return t.lastStatus() === 'VOICE INPUT ERROR: not recording' && t.ctl.state() === 'idle' && t.invokes.length === 0 && t.logs[0][0] === 'transcribe failed';
});
await check('the mic can be used again after every way a take can end (sent, refused, no speech, error)', async () => {
  const t = setup(); await t.fullTake(goodTake()); await t.fullTake(tone(0.1, 0.3));
  const refusedOk = t.rec.starts === 2 && t.ctl.state() === 'idle';
  const t2 = setup({ invoke: () => Promise.reject(new Error('x')) }); await t2.fullTake(goodTake()); await t2.fullTake(goodTake());
  return refusedOk && t2.rec.starts === 2 && t2.invokes.length === 2 && t2.ctl.state() === 'idle';
});
await check('a take that reaches the time limit is ended like a click', async () => {
  const t = setup(); t.ctl.click(); t.rec.startD.resolve(); await settle(); t.limit();
  return t.rec.stops === 1 && t.ctl.state() === 'transcribing';
});
await check('the time limit firing when no take is recording is ignored (idle, starting, transcribing)', async () => {
  const t = setup(); t.limit(); const idle = t.rec.stops === 0;
  t.ctl.click(); t.limit(); const starting = t.rec.stops === 0;
  t.rec.startD.resolve(); await settle(); t.ctl.click(); t.limit();
  return idle && starting && t.rec.stops === 1;
});
await check('a take that ends by itself after speech and a pause is transcribed like a click', async () => {
  const t = setup(); t.ctl.click(); t.rec.startD.resolve(); await settle(); t.end('silence'); t.rec.stopD.resolve(goodTake()); await settle();
  return t.rec.stops === 1 && t.invokes.length === 1 && t.composer.puts[0] === 'hello world' && t.ctl.state() === 'idle';
});
await check('a take that ends by itself with no speech found is still transcribed, never thrown away unheard (Whisper decides)', async () => {
  const t = setup(); t.ctl.click(); t.rec.startD.resolve(); await settle(); t.end('no-speech'); t.rec.stopD.resolve(goodTake()); await settle();
  return t.rec.stops === 1 && t.invokes.length === 1 && t.ctl.state() === 'idle';
});
await check('the recorder ending a take when none is recording is ignored (idle, starting, transcribing)', async () => {
  const t = setup(); t.end('silence'); const idle = t.rec.stops === 0;
  t.ctl.click(); t.end('silence'); const starting = t.rec.stops === 0;
  t.rec.startD.resolve(); await settle(); t.ctl.click(); t.end('silence');
  return idle && starting && t.rec.stops === 1;
});
await check('the state goes idle, starting, recording, transcribing, idle and the button follows (pressed only while recording, disabled only while transcribing)', async () => {
  const t = setup(); const seen = [t.ctl.state()];
  t.ctl.click(); seen.push(t.ctl.state()); t.rec.startD.resolve(); await settle(); seen.push(t.ctl.state());
  t.ctl.click(); seen.push(t.ctl.state()); t.rec.stopD.resolve(goodTake()); await settle(); seen.push(t.ctl.state());
  return seen.join() === 'idle,starting,recording,transcribing,idle' && t.button.history.join() === 'pressed:false,disabled:false,pressed:true,disabled:false,pressed:false,disabled:true,pressed:false,disabled:false';
});
await check('the controller keeps no state between controllers: a second controller starts idle and has its own recorder', async () => {
  const a = setup(); a.ctl.click(); const b = setup();
  return a.ctl.state() === 'starting' && b.ctl.state() === 'idle' && b.rec.madeBy === 1;
});

// P58: while a reply is being made the status line and the orb belong to the reply (its "THINKING..." must not be wiped by a take
// that finishes later). The take itself still goes on: its text is still put in the composer and its errors are still logged.
// `ending` starts a take and clicks it to its end, so the recorder's samples are the only thing still pending.
const ending = async (t) => { t.ctl.click(); t.rec.startD.resolve(); await settle(); t.ctl.click(); };
const replyStarts = (t) => { t.state.busy = true; t.world.mode = 'processing'; return t.status.length; };
await check('a transcript that arrives while a reply is being made is still put in the composer, but the status line is not cleared', async () => {
  const t = setup(); await ending(t); const n = replyStarts(t); t.rec.stopD.resolve(goodTake()); await settle();
  return t.composer.puts.length === 1 && t.composer.puts[0] === 'hello world' && t.status.length === n && t.ctl.state() === 'idle' && t.button.disabled === false && t.world.mode === 'processing';
});
await check('a take refused as too short while a reply is being made leaves the status line alone', async () => {
  const t = setup(); await ending(t); const n = replyStarts(t); t.rec.stopD.resolve(tone(0.2, 0.3)); await settle();
  return t.status.length === n && t.invokes.length === 0 && t.ctl.state() === 'idle';
});
await check('a silent take while a reply is being made leaves the status line alone', async () => {
  const t = setup(); await ending(t); const n = replyStarts(t); t.rec.stopD.resolve(tone(1, 0.005)); await settle();
  return t.status.length === n && t.invokes.length === 0 && t.ctl.state() === 'idle';
});
await check('an empty transcript while a reply is being made leaves the status line alone', async () => {
  const t = setup({ invoke: () => Promise.resolve('') }); await ending(t); const n = replyStarts(t); t.rec.stopD.resolve(goodTake()); await settle();
  return t.status.length === n && t.composer.puts.length === 0 && t.ctl.state() === 'idle';
});
await check('a failed transcription while a reply is being made is still logged and the mic is idle again, but the status line is left alone', async () => {
  const t = setup({ invoke: () => Promise.reject(new Error('the voice model is missing')) }); await ending(t); const n = replyStarts(t); t.rec.stopD.resolve(goodTake()); await settle();
  return t.status.length === n && t.logs.length === 1 && t.logs[0][0] === 'transcribe failed' && t.ctl.state() === 'idle' && t.button.disabled === false && t.composer.puts.length === 0;
});
await check('a recorder that cannot stop, while a reply is being made, is logged and leaves the status line alone', async () => {
  const t = setup(); await ending(t); const n = replyStarts(t); t.rec.stopD.reject(new Error('not recording')); await settle();
  return t.status.length === n && t.logs.length === 1 && t.ctl.state() === 'idle';
});
await check('ending a take with a click while a reply is being made does not write TRANSCRIBING... over the reply status (and the orb is left alone)', async () => {
  const t = setup(); t.ctl.click(); t.rec.startD.resolve(); await settle(); const n = replyStarts(t); t.ctl.click();
  return t.status.length === n && t.rec.stops === 1 && t.ctl.state() === 'transcribing' && t.world.mode === 'processing';
});
await check('a microphone that finishes opening while a reply is being made does not write LISTENING over the reply status or take over the orb, and the take can still be ended', async () => {
  const t = setup(); t.ctl.click(); const n = replyStarts(t); t.world.mode = 'speaking'; t.rec.startD.resolve(); await settle();
  const quiet = t.status.length === n && t.world.mode === 'speaking' && t.ctl.state() === 'recording' && t.button.pressed === true;
  t.ctl.click();
  return quiet && t.rec.stops === 1 && t.ctl.state() === 'transcribing';
});
await check('a microphone that fails to open while a reply is being made is logged and the mic is idle again, but the status line and the orb are left alone', async () => {
  const t = setup(); t.ctl.click(); const n = replyStarts(t); t.world.mode = 'speaking'; t.rec.startD.reject(micError('NotAllowedError')); await settle();
  return t.status.length === n && t.world.mode === 'speaking' && t.ctl.state() === 'idle' && t.logs.length === 1 && t.logs[0][0] === 'mic start failed' && t.button.pressed === false;
});
await check('when the reply is over before the transcription is, the status line is written again: the transcript clears it, an error shows', async () => {
  const t = setup(); await ending(t); replyStarts(t); t.state.busy = false; t.rec.stopD.resolve(goodTake()); await settle();
  const ok = t.composer.puts.length === 1 && t.lastStatus() === '';
  const u = setup({ invoke: () => Promise.reject(new Error('boom')) }); await ending(u); replyStarts(u); u.state.busy = false; u.rec.stopD.resolve(goodTake()); await settle();
  return ok && u.lastStatus() === 'VOICE INPUT ERROR: boom';
});
await check('with no reply being made nothing changed: LISTENING, TRANSCRIBING... and the end texts are all written', async () => {
  const t = setup(); t.ctl.click(); t.rec.startD.resolve(); await settle(); t.ctl.click(); t.rec.stopD.resolve(goodTake()); await settle();
  return t.status.join('|') === 'OPENING THE MICROPHONE...|LISTENING... PAUSE WHEN YOU ARE DONE, OR CLICK THE MIC|TRANSCRIBING...|';
});

// P59: sending a message throws an open take away. A take that is still recording (or still opening) when a reply starts would
// otherwise go on while the reply is made and spoken, hear Escanor, end by itself and put what it heard in the composer.
// cancel() is what the page calls when a message is sent; a take that is already being transcribed is not touched.
await check('cancel() with no take open does nothing at all', async () => {
  const t = setup(); t.ctl.cancel();
  return t.events.length === 0 && t.rec.cancels === 0 && t.ctl.state() === 'idle' && t.button.history.length === 0;
});
await check('cancel() while recording throws the take away: the recorder is cancelled once (not stopped), nothing is transcribed, the mic is idle and released', async () => {
  const t = setup(); t.ctl.click(); t.rec.startD.resolve(); await settle(); t.state.busy = true; t.ctl.cancel(); await settle();
  return t.rec.cancels === 1 && t.rec.stops === 0 && t.invokes.length === 0 && t.composer.puts.length === 0 && t.ctl.state() === 'idle' && t.button.pressed === false && t.button.disabled === false;
});
await check('cancel() while recording leaves the status line and the orb to the reply', async () => {
  const t = setup(); t.ctl.click(); t.rec.startD.resolve(); await settle(); const n = replyStarts(t); t.ctl.cancel(); await settle();
  return t.status.length === n && t.world.mode === 'processing';
});
await check('after cancel() the recorder ending the take by itself (pause or time limit) is ignored: nothing is stopped or sent', async () => {
  const t = setup(); t.ctl.click(); t.rec.startD.resolve(); await settle(); t.state.busy = true; t.ctl.cancel();
  t.end('silence'); t.limit(); await settle();
  return t.rec.stops === 0 && t.invokes.length === 0 && t.ctl.state() === 'idle';
});
await check('after cancel() the mic works again as soon as the reply is over: the next click starts a new take', async () => {
  const t = setup(); t.ctl.click(); t.rec.startD.resolve(); await settle(); t.state.busy = true; t.ctl.cancel(); t.state.busy = false;
  t.ctl.click();
  return t.rec.starts === 2 && t.ctl.state() === 'starting';
});
await check('cancel() while the microphone is still opening: the take is thrown away the moment it is ready (the recorder is cancelled, never LISTENING, never pressed)', async () => {
  const t = setup(); t.ctl.click(); const n = replyStarts(t); t.world.mode = 'speaking'; t.ctl.cancel();
  const during = t.ctl.state() === 'starting' && t.rec.cancels === 0;
  t.rec.startD.resolve(); await settle();
  return during && t.rec.cancels === 1 && t.rec.stops === 0 && t.ctl.state() === 'idle' && t.button.pressed === false && t.status.length === n && t.world.mode === 'speaking' && t.invokes.length === 0;
});
await check('a click while the microphone is still opening after cancel() is still ignored (the recorder is started once)', async () => {
  const t = setup(); t.ctl.click(); t.state.busy = true; t.ctl.cancel(); t.ctl.click();
  return t.rec.starts === 1 && t.ctl.state() === 'starting';
});
await check('cancel() while the microphone is opening and then fails to open: logged, idle, and the next take is NOT thrown away', async () => {
  const t = setup(); t.ctl.click(); t.state.busy = true; t.ctl.cancel(); t.rec.startD.reject(micError('NotAllowedError')); await settle();
  const idle = t.ctl.state() === 'idle' && t.logs.length === 1 && t.rec.cancels === 0;
  t.state.busy = false; t.ctl.click(); t.rec.startD.resolve(); await settle();
  return idle && t.ctl.state() === 'recording' && t.rec.cancels === 0 && t.button.pressed === true;
});
await check('the take after a take that was cancelled while opening is a normal take (it is not thrown away)', async () => {
  const t = setup(); t.ctl.click(); t.state.busy = true; t.ctl.cancel(); t.rec.startD.resolve(); await settle(); t.state.busy = false;
  t.ctl.click(); t.rec.startD.resolve(); await settle();
  return t.rec.cancels === 1 && t.ctl.state() === 'recording' && t.button.pressed === true;
});
await check('cancel() while transcribing does not touch the take: its text still reaches the composer', async () => {
  const t = setup(); await ending(t); t.state.busy = true; t.ctl.cancel(); t.rec.stopD.resolve(goodTake()); await settle();
  return t.rec.cancels === 0 && t.composer.puts.length === 1 && t.composer.puts[0] === 'hello world' && t.ctl.state() === 'idle';
});
await check('cancel() twice does nothing the second time', async () => {
  const t = setup(); t.ctl.click(); t.rec.startD.resolve(); await settle(); t.state.busy = true; t.ctl.cancel(); t.ctl.cancel();
  return t.rec.cancels === 1 && t.ctl.state() === 'idle';
});

// ---- a take the recorder heard no speech in ----
await check('words found in a take the recorder heard no speech in are still put in the box', async () => {
  const t = setup(); t.ctl.click(); t.rec.startD.resolve(); await settle(); t.end('no-speech'); t.rec.stopD.resolve(goodTake()); await settle();
  return t.composer.puts.length === 1 && t.composer.puts[0] === 'hello world' && t.ctl.state() === 'idle';
});

/* P198: a lost microphone ends the take and says so */
async function lostTake(samples, opts) {
  const t = setup(opts); t.ctl.click(); t.rec.startD.resolve(); await settle();
  t.end('lost'); if (t.rec.stopD) t.rec.stopD.resolve(samples); await settle();
  return t;
}
await check('P198: a lost microphone ends the take, puts what was heard in the composer and says the microphone stopped', async () => {
  const t = await lostTake(goodTake());
  return t.rec.stops === 1 && t.composer.puts[0] === 'hello world' && /MICROPHONE STOPPED/.test(t.lastStatus()) && t.button.pressed === false && t.ctl.state() === 'idle';
});
await check('P198: with nothing usable heard it says the microphone stopped, not "too short" or "no speech"', async () => {
  const short = await lostTake(new Float32Array(100));
  const none = await lostTake(goodTake(), { invoke: () => Promise.resolve('') });
  return /MICROPHONE STOPPED/.test(short.lastStatus()) && /MICROPHONE STOPPED/.test(none.lastStatus()) && short.invokes.length === 0;
});
await check('P198: the next take after a lost microphone says nothing about it', async () => {
  const t = await lostTake(goodTake());
  t.ctl.click(); t.rec.startD.resolve(); await settle(); t.ctl.click(); t.rec.stopD.resolve(goodTake()); await settle();
  return t.composer.puts.length === 2 && t.lastStatus() === '';
});

/* P201: a transcription that fails while a reply is being made is shown when the reply has ended */
async function failedDuringReply() {
  const t = setup({ invoke: () => Promise.reject(new Error('boom')) }); await ending(t); const n = replyStarts(t);
  t.rec.stopD.resolve(goodTake()); await settle();
  return { t, n };
}
await check('P201: a failed transcription during a reply is shown once the reply has ended, and not before', async () => {
  const { t, n } = await failedDuringReply();
  const atOnce = t.status.length === n;
  t.tick(); t.tick(); const during = t.status.length === n && t.timers.length === 1;
  t.state.busy = false; t.tick();
  return atOnce && during && t.status.length === n + 1 && t.lastStatus() === 'VOICE INPUT ERROR: boom' && t.timers.length === 0;
});
await check('P201: with no reply being made the error is shown at once and nothing is left waiting', async () => {
  const t = setup({ invoke: () => Promise.reject(new Error('boom')) }); await ending(t); t.rec.stopD.resolve(goodTake()); await settle();
  return t.lastStatus() === 'VOICE INPUT ERROR: boom' && t.timers.length === 0;
});
await check('P201: a new take started before it was shown drops it: it does not land on top of the new take', async () => {
  const { t } = await failedDuringReply();
  t.state.busy = false; t.ctl.click(); const n = t.status.length; t.tick();
  return t.status.length === n && t.timers.length === 0;
});

// P245: the text of a take belongs to the chat that was on screen when the take began.
const place = () => { const p = { taken: 0, away: false, kept: '' }; p.hold = () => { p.taken++; return { keep: (change) => { if (!p.away) return false; p.kept = change(p.kept); return true; } }; }; return p; };
await check('the place for the text is taken when the take starts, not when it ends', async () => {
  const p = place(); const t = setup({ hold: p.hold }); t.ctl.click(); const atStart = p.taken; t.rec.startD.resolve(); await settle(); t.ctl.click(); t.rec.stopD.resolve(goodTake()); await settle();
  return atStart === 1 && p.taken === 1 && t.composer.text === 'hello world';
});
await check('after a chat change the text goes to the chat the take began in, the box is left alone and the status line says so', async () => {
  const p = place(); const t = setup({ hold: p.hold, composerText: 'other chat' }); t.ctl.click(); t.rec.startD.resolve(); await settle(); p.away = true; t.ctl.click(); t.rec.stopD.resolve(goodTake()); await settle();
  return p.kept === 'hello world' && t.composer.puts.length === 0 && /chat where you started/i.test(t.lastStatus()) && t.ctl.state() === 'idle';
});
await check('if a reply is being made by then, that is said after it', async () => {
  const p = place(); const t = setup({ hold: p.hold }); t.ctl.click(); t.rec.startD.resolve(); await settle(); p.away = true; t.ctl.click(); t.state.busy = true; t.rec.stopD.resolve(goodTake()); await settle();
  const during = t.status.some((s) => /chat where you started/i.test(s)); t.state.busy = false; t.tick();
  return during === false && /chat where you started/i.test(t.lastStatus());
});

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
