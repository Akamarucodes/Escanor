import { readFileSync } from 'node:fs';

let m;
try {
  const source = readFileSync('src/mic.js', 'utf8');
  m = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
} catch (e) {
  console.log('FAIL could not load src/mic.js: ' + e.message);
  process.exit(1);
}

const t = (f) => { try { return f(); } catch (e) { return false; } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const f32 = (a) => Float32Array.from(a);

// ---- fakes for the recorder: a context, a processor node, a stream
function makeEnv(opts) {
  const o = opts || {};
  const log = { ctxMade: 0, tracksStopped: 0, closed: 0, disconnected: 0, resumed: 0, constraints: null };
  let proc = null;
  class FakeContext {
    constructor() {
      log.ctxMade++;
      this.sampleRate = o.rate || 48000;
      this.state = o.suspended ? 'suspended' : 'running';
      this.destination = { kind: 'destination' };
    }
    resume() { log.resumed++; this.state = 'running'; return Promise.resolve(); }
    createMediaStreamSource() { return { connect() {}, disconnect() { log.disconnected++; } }; }
    createScriptProcessor() { proc = { connect() {}, disconnect() { log.disconnected++; }, onaudioprocess: null }; return proc; }
    createGain() { return { gain: { value: 1 }, connect() {}, disconnect() { log.disconnected++; } }; }
    close() { log.closed++; return Promise.resolve(); }
  }
  const tracks = []; /* one per take, so an earlier take's track can be ended late */
  const stream = { getTracks() { if (!stream.track) { stream.track = { stop() { log.tracksStopped++; }, onended: null }; tracks.push(stream.track); } return [stream.track]; } };
  const getUserMedia = (c) => { log.constraints = c; stream.track = null; return o.deny ? Promise.reject(Object.assign(new Error('denied'), { name: 'NotAllowedError' })) : Promise.resolve(stream); };
  const feed = (n) => proc.onaudioprocess({ inputBuffer: { getChannelData: () => new Float32Array(n).fill(0.25) } });
  const lose = (i) => { const tr = tracks[i === undefined ? tracks.length - 1 : i]; if (tr.onended) tr.onended(); };
  return { deps: { getUserMedia, AudioContext: FakeContext, maxSeconds: o.maxSeconds }, log, feed, lose, proc: () => proc };
}

const checks = [];
const add = (name, ok) => checks.push([name, ok]);

// ---- constants
add('constants: 16000 Hz target, 60 s limit, 0.4 s minimum, peak floor 0.01', m.TARGET_RATE === 16000 && m.MAX_SECONDS === 60 && m.MIN_SECONDS === 0.4 && m.MIN_PEAK === 0.01);

// ---- downsample
add('downsample: 48000 to 16000 averages groups of three', t(() => same(Array.from(m.downsample(f32([0, 0.3, 0.6, 0.9, 0.9, 0.9]), 48000, 16000)).map((x) => Math.round(x * 100) / 100), [0.3, 0.9])));
add('downsample: output length is floor(n * to / from) for 44100 Hz', t(() => m.downsample(new Float32Array(44100), 44100, 16000).length === Math.floor(44100 * 16000 / 44100)));
add('downsample: the same rate returns the same values', t(() => same(Array.from(m.downsample(f32([0.1, -0.2, 0.3]), 16000, 16000)), Array.from(f32([0.1, -0.2, 0.3])))));
add('downsample: empty input gives empty output', t(() => m.downsample(new Float32Array(0), 48000, 16000).length === 0));
add('downsample: a lower source rate still gives the right length without crashing', t(() => m.downsample(new Float32Array(8000), 8000, 16000).length === 16000));
add('downsample: a result is a Float32Array', t(() => m.downsample(new Float32Array(9), 48000, 16000) instanceof Float32Array));

// ---- peak and judgeTake
add('peak: largest absolute value', t(() => m.peak(f32([0.1, -0.7, 0.3])) === Math.fround(0.7)));
add('peak: empty is 0', t(() => m.peak(new Float32Array(0)) === 0));
add('judgeTake: under 0.4 s is too short', t(() => { const r = m.judgeTake(new Float32Array(6000).fill(0.5)); return r.ok === false && r.reason === 'short' && typeof r.message === 'string' && r.message.length > 0; }));
add('judgeTake: silence is reported as no sound', t(() => { const r = m.judgeTake(new Float32Array(32000)); return r.ok === false && r.reason === 'quiet' && r.message.length > 0; }));
add('judgeTake: normal audio passes with its length in seconds', t(() => { const r = m.judgeTake(new Float32Array(32000).fill(0.2)); return r.ok === true && r.seconds === 2; }));
add('judgeTake: a take just over the minimum passes', t(() => m.judgeTake(new Float32Array(6500).fill(0.2)).ok === true));
add('describeTake: 2 s at a peak of 0.2 reads "2.0 S, PEAK 0.200"', t(() => m.describeTake(new Float32Array(32000).fill(0.2)) === '2.0 S, PEAK 0.200'));
add('describeTake: an empty take reads "0.0 S, PEAK 0.000"', t(() => m.describeTake(new Float32Array(0)) === '0.0 S, PEAK 0.000'));
add('describeTake: the peak is of the raw samples and uses the absolute value (negative -0.05 reads 0.050)', t(() => m.describeTake(new Float32Array(16000).fill(-0.05)) === '1.0 S, PEAK 0.050'));
add('describeTake: 3.94 s rounds to one decimal and a 0.0123 peak to three', t(() => { const a = new Float32Array(63040); a[10] = 0.0123; return m.describeTake(a) === '3.9 S, PEAK 0.012'; }));

// ---- encodeWav
add('encodeWav: 44 byte header plus 2 bytes per sample', t(() => m.encodeWav(f32([0, 0.5, -0.5]), 16000).length === 44 + 6));
add('encodeWav: RIFF, WAVE, fmt and data tags', t(() => { const b = m.encodeWav(f32([0]), 16000); const s = (o, n) => String.fromCharCode(...b.slice(o, o + n)); return s(0, 4) === 'RIFF' && s(8, 4) === 'WAVE' && s(12, 4) === 'fmt ' && s(36, 4) === 'data'; }));
add('encodeWav: PCM, mono, 16000 Hz, 32000 bytes per second, 16 bits', t(() => { const b = m.encodeWav(f32([0, 0]), 16000); const v = new DataView(b.buffer, b.byteOffset, b.byteLength); return v.getUint16(20, true) === 1 && v.getUint16(22, true) === 1 && v.getUint32(24, true) === 16000 && v.getUint32(28, true) === 32000 && v.getUint16(32, true) === 2 && v.getUint16(34, true) === 16; }));
add('encodeWav: chunk sizes match the data length', t(() => { const b = m.encodeWav(new Float32Array(100), 16000); const v = new DataView(b.buffer, b.byteOffset, b.byteLength); return v.getUint32(4, true) === 36 + 200 && v.getUint32(40, true) === 200; }));
add('encodeWav: full scale, zero and clipping map to 16 bit values', t(() => { const b = m.encodeWav(f32([1, -1, 0, 2, -2]), 16000); const v = new DataView(b.buffer, b.byteOffset, b.byteLength); const at = (i) => v.getInt16(44 + 2 * i, true); return at(0) === 32767 && at(1) === -32768 && at(2) === 0 && at(3) === 32767 && at(4) === -32768; }));
add('encodeWav: NaN becomes silence', t(() => { const b = m.encodeWav(f32([NaN]), 16000); return new DataView(b.buffer, b.byteOffset, b.byteLength).getInt16(44, true) === 0; }));
add('encodeWav: a result is a Uint8Array', t(() => m.encodeWav(f32([0]), 16000) instanceof Uint8Array));

// ---- bytesToBase64
add('bytesToBase64: empty', t(() => m.bytesToBase64(new Uint8Array(0)) === ''));
add('bytesToBase64: lengths 1, 2, 3 and 4 match Buffer', t(() => [1, 2, 3, 4].every((n) => { const u = Uint8Array.from({ length: n }, (_, i) => 250 - i); return m.bytesToBase64(u) === Buffer.from(u).toString('base64'); })));
add('bytesToBase64: 200001 bytes (many chunks) match Buffer', t(() => { const u = Uint8Array.from({ length: 200001 }, (_, i) => (i * 31) & 255); return m.bytesToBase64(u) === Buffer.from(u).toString('base64'); }));

// ---- explainMicError
add('explainMicError: permission denied points to System Settings', t(() => /MICROPHONE/.test(m.explainMicError({ name: 'NotAllowedError' })) && /SETTINGS/.test(m.explainMicError({ name: 'NotAllowedError' }))));
add('explainMicError: no device', t(() => /NO MICROPHONE/.test(m.explainMicError({ name: 'NotFoundError' }))));
add('explainMicError: device busy', t(() => /BUSY/.test(m.explainMicError({ name: 'NotReadableError' }))));
add('explainMicError: unsupported window', t(() => /NO MICROPHONE ACCESS/.test(m.explainMicError(new Error('unsupported')))));
add('explainMicError: anything else is shown, capped at 80 characters of the message', t(() => { const s = m.explainMicError(new Error('x'.repeat(300))); return s.startsWith('MIC ERROR: ') && s.length <= 'MIC ERROR: '.length + 80; }));
add('explainMicError: survives null and strings', t(() => typeof m.explainMicError(null) === 'string' && typeof m.explainMicError('boom') === 'string'));

// ---- explainTranscribeError
add('explainTranscribeError: prefixes and caps the backend message', t(() => { const s = m.explainTranscribeError('x'.repeat(500)); return s.startsWith('VOICE INPUT ERROR: ') && s.length <= 'VOICE INPUT ERROR: '.length + 120; }));

// ---- joinTranscript
add('joinTranscript: empty composer takes the text trimmed', t(() => m.joinTranscript('', '  open the settings  ') === 'open the settings'));
add('joinTranscript: appends with one space after existing text', t(() => m.joinTranscript('hello', 'there') === 'hello there'));
add('joinTranscript: trailing whitespace and newlines in the composer collapse to one space', t(() => m.joinTranscript('hello \n', 'there') === 'hello there'));
add('joinTranscript: blank transcript leaves the composer alone', t(() => m.joinTranscript('hello', '   ') === 'hello'));
add('joinTranscript: undefined arguments do not crash', t(() => m.joinTranscript(undefined, 'hi') === 'hi' && m.joinTranscript('a', undefined) === 'a'));

// ---- recorder
const rec = {};
add('recorder: start asks for one channel with echo cancellation and noise suppression', t(() => { const e = makeEnv(); const r = m.createRecorder(e.deps); return r.start().then(() => { rec.c = e.log.constraints; r.cancel(); return rec.c && rec.c.audio && rec.c.audio.channelCount === 1 && rec.c.audio.echoCancellation === true && rec.c.audio.noiseSuppression === true; }); }));
add('recorder: a denied microphone rejects start and never creates an audio context', t(() => { const e = makeEnv({ deny: true }); const r = m.createRecorder(e.deps); return r.start().then(() => false, (err) => err.name === 'NotAllowedError' && e.log.ctxMade === 0 && r.recording === false); }));
add('recorder: a suspended context is resumed', t(() => { const e = makeEnv({ suspended: true }); const r = m.createRecorder(e.deps); return r.start().then(() => { const ok = e.log.resumed === 1; r.cancel(); return ok; }); }));
add('recorder: recording flag follows start and stop', t(() => { const e = makeEnv(); const r = m.createRecorder(e.deps); const before = r.recording; return r.start().then(() => { const during = r.recording; return r.stop().then(() => before === false && during === true && r.recording === false); }); }));
add('recorder: stop returns 16 kHz samples (one second of 48 kHz audio is 16000 samples)', t(() => { const e = makeEnv(); const r = m.createRecorder(e.deps); return r.start().then(() => { for (let i = 0; i < 12; i++) e.feed(4000); return r.stop(); }).then((s) => s instanceof Float32Array && s.length === 16000 && Math.abs(s[100] - 0.25) < 1e-6); }));
add('recorder: stop releases the tracks, closes the context and disconnects nodes', t(() => { const e = makeEnv(); const r = m.createRecorder(e.deps); return r.start().then(() => { e.feed(4096); return r.stop(); }).then(() => e.log.tracksStopped === 1 && e.log.closed === 1 && e.log.disconnected >= 3); }));
add('recorder: cancel releases everything and returns nothing', t(() => { const e = makeEnv(); const r = m.createRecorder(e.deps); return r.start().then(() => { e.feed(4096); const out = r.cancel(); return out === undefined && e.log.tracksStopped === 1 && e.log.closed === 1 && r.recording === false; }); }));
add('recorder: starting twice rejects', t(() => { const e = makeEnv(); const r = m.createRecorder(e.deps); return r.start().then(() => r.start().then(() => false, () => true)).then((ok) => { r.cancel(); return ok; }); }));
add('recorder: reaching the limit calls onLimit once, and stop returns at most the limit', t(() => { const e = makeEnv({ maxSeconds: 1 }); let hits = 0; const r = m.createRecorder(e.deps, () => { hits++; }); return r.start().then(() => { for (let i = 0; i < 20; i++) e.feed(4096); return r.stop(); }).then((s) => hits === 1 && s.length <= 16000 && s.length >= 15990); }));
add('recorder: stop without start rejects instead of returning garbage', t(() => { const e = makeEnv(); const r = m.createRecorder(e.deps); return r.stop().then(() => false, () => true); }));
add('recorder: audio fed after cancel is ignored and does not throw', t(() => { const e = makeEnv(); const r = m.createRecorder(e.deps); return r.start().then(() => { const p = e.proc(); r.cancel(); p.onaudioprocess && p.onaudioprocess({ inputBuffer: { getChannelData: () => new Float32Array(10) } }); return true; }); }));
add('recorder: a second recording after the first works', t(() => { const e = makeEnv(); const r = m.createRecorder(e.deps); return r.start().then(() => { e.feed(48000); return r.stop(); }).then(() => r.start()).then(() => { e.feed(48000); return r.stop(); }).then((s) => s.length === 16000); }));

// ---- rms
add('rms: root mean square of a block', t(() => Math.abs(m.rms(f32([0.5, -0.5, 0.5, -0.5])) - 0.5) < 1e-6));
add('rms: empty block is 0', t(() => m.rms(new Float32Array(0)) === 0));

// ---- normalizePeak
add('normalizePeak: a quiet take is raised to a peak of 0.8', t(() => { const o = m.normalizePeak(f32([0.05, -0.025, 0.0])); return Math.abs(m.peak(o) - 0.8) < 1e-4; }));
add('normalizePeak: the gain is capped at 20 so a near-silent take is not blown up', t(() => { const o = m.normalizePeak(f32([0.01, -0.005])); return Math.abs(m.peak(o) - 0.2) < 1e-4; }));
add('normalizePeak: a take already at or above 0.8 is left unchanged', t(() => same(Array.from(m.normalizePeak(f32([0.9, -0.3]))), Array.from(f32([0.9, -0.3])))));
add('normalizePeak: silence stays silence', t(() => m.peak(m.normalizePeak(new Float32Array(100))) === 0));
add('normalizePeak: the input is not modified and a new array is returned', t(() => { const i = f32([0.05, -0.02]); const o = m.normalizePeak(i); return o !== i && i[0] === Math.fround(0.05) && o instanceof Float32Array; }));
add('normalizePeak: the shape of the wave is kept (ratios between samples)', t(() => { const o = m.normalizePeak(f32([0.04, 0.02, -0.01])); return Math.abs(o[1] / o[0] - 0.5) < 1e-4 && Math.abs(o[2] / o[0] + 0.25) < 1e-4; }));
add('normalizePeak: empty input gives empty output', t(() => m.normalizePeak(new Float32Array(0)).length === 0));

// ---- endpointer: decides when a take has ended by itself
const run = (e, seq) => { let out = null; for (const [level, secs, n] of seq) { for (let i = 0; i < (n || 1); i++) { const r = e.feed(level, secs); if (r && !out) out = { r, at: e.elapsed }; } } return out; };
const B = 0.1; /* seconds per block in these checks */
add('endpointer: constants are 1.4 s of silence to end, 10 s without speech, 0.2 s of sound counts as speech', t(() => m.END_SILENCE_S === 1.4 && m.NO_SPEECH_S === 10 && m.SPEECH_MIN_S === 0.2));
add('endpointer: speech then 1.4 s of silence ends the take with "silence"', t(() => { const e = m.createEndpointer(); const o = run(e, [[0.003, B, 10], [0.1, B, 10], [0.003, B, 20]]); return o && o.r === 'silence' && o.at >= 2.0 + 1.4 - 1e-6 && o.at <= 2.0 + 1.4 + 0.2; }));
add('endpointer: a 0.8 s pause inside a sentence does not end the take', t(() => { const e = m.createEndpointer(); return run(e, [[0.003, B, 5], [0.1, B, 10], [0.003, B, 8], [0.1, B, 10]]) === null; }));
add('endpointer: speech from the very first block is still recognised as speech', t(() => { const e = m.createEndpointer(); const o = run(e, [[0.12, B, 10], [0.003, B, 20]]); return o && o.r === 'silence'; }));
add('endpointer: a click shorter than 0.2 s is not speech, so silence after it does not end the take', t(() => { const e = m.createEndpointer(); return run(e, [[0.003, B, 5], [0.2, B, 1], [0.003, B, 50]]) === null; }));
add('endpointer: no speech for 10 s ends the take with "no-speech", and not earlier', t(() => { const e = m.createEndpointer(); const early = run(e, [[0.003, B, 98]]); const late = e.feed(0.003, B) || e.feed(0.003, B) || e.feed(0.003, B); return early === null && late === 'no-speech'; }));
add('endpointer: steady loud room noise of 0.04 is not taken for speech', t(() => { const e = m.createEndpointer(); const o = run(e, [[0.04, B, 100]]); return o && o.r === 'no-speech'; }));
add('endpointer: it reports once and then stays quiet', t(() => { const e = m.createEndpointer(); let n = 0; for (let i = 0; i < 10; i++) if (e.feed(0.1, B)) n++; for (let i = 0; i < 60; i++) if (e.feed(0.003, B)) n++; return n === 1; }));
add('endpointer: quiet speech (0.02) is heard as speech', t(() => { const e = m.createEndpointer(); const o = run(e, [[0.002, B, 5], [0.02, B, 10], [0.002, B, 20]]); return o && o.r === 'silence'; }));
add('endpointer: reset starts a new take from zero', t(() => { const e = m.createEndpointer(); run(e, [[0.1, B, 10], [0.003, B, 20]]); e.reset(); return e.elapsed === 0 && run(e, [[0.1, B, 10], [0.003, B, 20]]).r === 'silence'; }));

// ---- speech with short dips (the real block is 4096 samples at 48 kHz = 85 ms, so 3 blocks in a row are needed to reach 0.2 s)
const RB = 4096 / 48000;
add('endpointer: speech that dips below the threshold between syllables (2 loud blocks, 1 quiet, repeated) is still recognised and the take then ends by itself', t(() => { const e = m.createEndpointer(); const seq = []; for (let i = 0; i < 12; i++) seq.push([0.03, RB, 2], [0.004, RB, 1]); seq.push([0.003, RB, 40]); const o = run(e, seq); return o && o.r === 'silence'; }));
add('endpointer: one loud block (a click) every second is never taken for speech', t(() => { const e = m.createEndpointer(); const seq = []; for (let i = 0; i < 8; i++) seq.push([0.1, RB, 1], [0.003, RB, 11]); const o = run(e, seq); return o === null || o.r === 'no-speech'; }));
add('endpointer: a single 2-block burst (0.17 s) followed by silence is still not speech', t(() => { const e = m.createEndpointer(); return run(e, [[0.003, RB, 10], [0.1, RB, 2], [0.003, RB, 60]]) === null; }));

// ---- recorder + endpointer: the recorder tells the caller when the take ended by itself
const feedV = (e, n, v) => e.proc().onaudioprocess({ inputBuffer: { getChannelData: () => new Float32Array(n).fill(v) } });

// ---- what the endpointer saw: the loudest block, the room level, the level that counts as speech
add('endpointer: maxLevel is the loudest block fed so far', t(() => { const e = m.createEndpointer(); e.feed(0.002, B); e.feed(0.015, B); e.feed(0.004, B); return e.maxLevel === 0.015; }));
add('endpointer: reset puts maxLevel, floor and threshold back to 0', t(() => { const e = m.createEndpointer(); e.feed(0.05, B); e.reset(); return e.maxLevel === 0 && e.floor === 0 && e.threshold === 0; }));
add('endpointer: in a quiet room (0.002) the threshold is the 0.012 minimum', t(() => { const e = m.createEndpointer(); for (let i = 0; i < 5; i++) e.feed(0.002, B); return e.floor === 0.002 && e.threshold === 0.012; }));
add('endpointer: in a louder room (0.01) the threshold is 3 times the room level (0.03)', t(() => { const e = m.createEndpointer(); for (let i = 0; i < 5; i++) e.feed(0.01, B); return e.floor === 0.01 && Math.abs(e.threshold - 0.03) < 1e-9; }));
add('describeLevels: reads "LOUDEST 0.025, ROOM 0.004, NEEDS 0.012" with three decimals', t(() => m.describeLevels({ loudest: 0.0254, floor: 0.0041, threshold: 0.0123 }) === 'LOUDEST 0.025, ROOM 0.004, NEEDS 0.012'));
add('describeLevels: missing values read as zero', t(() => m.describeLevels(null) === 'LOUDEST 0.000, ROOM 0.000, NEEDS 0.000' && m.describeLevels({}) === 'LOUDEST 0.000, ROOM 0.000, NEEDS 0.000'));
add('recorder: levels reports the loudest block of the take, also after cancel, and starts again from 0 on the next take', t(() => { const e = makeEnv(); const r = m.createRecorder(e.deps, null, null); return r.start().then(() => { for (let i = 0; i < 6; i++) feedV(e, 4096, 0.002); for (let i = 0; i < 6; i++) feedV(e, 4096, 0.12); const during = r.levels; r.cancel(); const after = r.levels; return r.start().then(() => { const fresh = r.levels; r.cancel(); return during.loudest.toFixed(3) === '0.120' && after.loudest.toFixed(3) === '0.120' && during.floor > 0 && during.threshold >= 0.012 && fresh.loudest === 0; }); }); }));
add('recorder: onEnd is called once with "silence" after speech then 1.4 s of quiet (48 kHz blocks of 4096)', t(() => { const e = makeEnv(); const calls = []; const r = m.createRecorder(e.deps, null, (why) => calls.push(why)); return r.start().then(() => { for (let i = 0; i < 24; i++) feedV(e, 4096, 0.002); for (let i = 0; i < 24; i++) feedV(e, 4096, 0.12); for (let i = 0; i < 40; i++) feedV(e, 4096, 0.002); r.cancel(); return calls.length === 1 && calls[0] === 'silence'; }); }));
add('recorder: onEnd is not called while the person is still speaking', t(() => { const e = makeEnv(); const calls = []; const r = m.createRecorder(e.deps, null, (why) => calls.push(why)); return r.start().then(() => { for (let i = 0; i < 100; i++) feedV(e, 4096, 0.12); r.cancel(); return calls.length === 0; }); }));
add('recorder: a new take after the first starts with a fresh endpointer', t(() => { const e = makeEnv(); const calls = []; const r = m.createRecorder(e.deps, null, (why) => calls.push(why)); return r.start().then(() => { for (let i = 0; i < 24; i++) feedV(e, 4096, 0.12); for (let i = 0; i < 40; i++) feedV(e, 4096, 0.002); return r.stop(); }).then(() => r.start()).then(() => { for (let i = 0; i < 24; i++) feedV(e, 4096, 0.12); for (let i = 0; i < 40; i++) feedV(e, 4096, 0.002); r.cancel(); return calls.length === 2; }); }));

// ---- P198: the microphone stops by itself (unplugged, or the permission taken back)
add('P198: a microphone that stops by itself during a take calls onEnd once with "lost"', t(() => { const e = makeEnv(); const calls = []; const r = m.createRecorder(e.deps, null, (why) => calls.push(why)); return r.start().then(() => { e.feed(4096); e.lose(); r.cancel(); return calls.join() === 'lost'; }); }));
add('P198: a microphone lost by an earlier take does nothing to the next one', t(() => { const e = makeEnv(); const calls = []; const r = m.createRecorder(e.deps, null, (why) => calls.push(why)); return r.start().then(() => { r.cancel(); return r.start(); }).then(() => { e.lose(0); const early = calls.length; e.lose(1); r.cancel(); return early === 0 && calls.join() === 'lost'; }); }));

let failed = 0;
for (const [name, ok0] of checks) {
  const ok = await Promise.resolve(ok0).catch(() => false);
  console.log((ok ? 'ok   ' : 'FAIL ') + name);
  if (!ok) failed++;
}
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
