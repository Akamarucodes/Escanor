// Behaviour tests for the audio side of Live voice (src/live-audio.js): turning microphone blocks into 100 ms pieces of
// 16 kHz 16-bit audio for Google, turning Google's 24 kHz audio back into samples, and opening the microphone for a live
// conversation (the browser pieces are passed in, so a fake stands in for them here).
let m = {};
try { m = await import('../src/live-audio.js'); } catch (e) { console.log('     cannot load src/live-audio.js: ' + e.message); }

const checks = [];
function check(name, fn) {
  let ok = false;
  try { ok = fn() === true; } catch (e) { console.log('     threw: ' + e.message); }
  checks.push([name, ok]);
}
async function checkAsync(name, fn) {
  let ok = false;
  try { ok = (await fn()) === true; } catch (e) { console.log('     threw: ' + e.message); }
  checks.push([name, ok]);
}

const bytesOf = (b64) => Uint8Array.from(Buffer.from(b64, 'base64'));
const int16Of = (b64) => { const b = bytesOf(b64); return Array.from(new Int16Array(b.buffer, b.byteOffset, b.length >> 1)); };
const b64Of = (ints) => Buffer.from(new Uint8Array(Int16Array.from(ints).buffer)).toString('base64');
const same = (a, b) => a.length === b.length && Array.from(a).every((v, i) => v === b[i]);
const near = (a, b, eps) => Math.abs(a - b) <= eps;
const block = (n, v) => new Float32Array(n).fill(v);

check('the rates and the piece size: 16 kHz up, 24 kHz down, 100 ms (1600 samples) a piece', () => m.INPUT_RATE === 16000 && m.OUTPUT_RATE === 24000 && m.PIECE_SAMPLES === 1600);

// ----- samples to base64 and back -----
check('samples become 16-bit little-endian PCM: silence, full scale both ways, half, clamped overs and NaN as silence', () => {
  const got = int16Of(m.floatToPcmBase64(Float32Array.from([0, 1, -1, 0.5, 2, -3, NaN])));
  return same(got, [0, 32767, -32768, 16384, 32767, -32768, 0]);
});
check('no samples give an empty string', () => m.floatToPcmBase64(new Float32Array(0)) === '');
check('Google\'s audio becomes samples between -1 and 1', () => {
  const got = m.pcmBase64ToFloat(b64Of([0, 16384, -32768, 32767]));
  return got instanceof Float32Array && got.length === 4 && got[0] === 0 && got[1] === 0.5 && got[2] === -1 && near(got[3], 32767 / 32768, 1e-7);
});
check('a stray last byte is dropped, nothing is read as half a sample', () => {
  const bytes = Buffer.concat([Buffer.from(new Uint8Array(Int16Array.from([100, 200]).buffer)), Buffer.from([7])]).toString('base64');
  return m.pcmBase64ToFloat(bytes).length === 2;
});
check('empty or broken base64 gives no samples and does not throw', () => m.pcmBase64ToFloat('').length === 0 && m.pcmBase64ToFloat('%%%not base64%%%').length === 0 && m.pcmBase64ToFloat(undefined).length === 0);
check('a round trip is within two steps of 16 bits (positive samples are scaled by 32767 and negative by 32768, like the WAV encoder of the mic)', () => {
  const src = Float32Array.from({ length: 500 }, (_, i) => Math.sin(i / 7) * 0.9);
  const back = m.pcmBase64ToFloat(m.floatToPcmBase64(src));
  return back.length === 500 && Array.from(src).every((v, i) => near(v, back[i], 2 / 32768));
});

// ----- resampling a stream -----
check('the same rate passes through unchanged', () => {
  const r = m.createResampler(16000, 16000);
  const src = Float32Array.from([0.1, -0.2, 0.3, 0.4]);
  return same(r.push(src), src);
});
check('48 kHz to 16 kHz takes the mean of each three samples', () => {
  const r = m.createResampler(48000, 16000);
  return same(r.push(Float32Array.from([0, 0, 0, 3, 3, 3])), [0, 3]);
});
check('a steady sound keeps its level and every block of 3n samples gives n samples', () => {
  const r = m.createResampler(48000, 16000);
  const a = r.push(block(2048 * 3, 0.5)), b = r.push(block(2048 * 3, 0.5));
  return a.length === 2048 && b.length === 2048 && Array.from(a).every((v) => v === 0.5) && Array.from(b).every((v) => v === 0.5);
});
check('44.1 kHz has no drift: the output length follows the input length to within one sample, however it is cut into blocks', () => {
  const total = 2048 * 100;
  const src = Float32Array.from({ length: total }, (_, i) => Math.sin(i / 31));
  const whole = m.createResampler(44100, 16000).push(src);
  const cut = (size) => {
    const r = m.createResampler(44100, 16000); const parts = [];
    for (let at = 0; at < total; at += size) parts.push(r.push(src.slice(at, Math.min(total, at + size))));
    const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  };
  const want = Math.floor(total * 16000 / 44100);
  const a = cut(2048), b = cut(777);
  return Math.abs(whole.length - want) <= 1 && same(whole, a) && same(whole, b);
});
check('a block too short to finish a sample waits for the next one and nothing is lost', () => {
  const r = m.createResampler(48000, 16000);
  const first = r.push(Float32Array.from([3, 3]));
  const second = r.push(Float32Array.from([3, 6, 6, 6]));
  return first.length === 0 && same(second, [3, 6]);
});

// ----- the uplink: blocks in, 100 ms pieces out -----
check('100 ms of microphone at 48 kHz gives one piece of 1600 samples', () => {
  const u = m.createUplink(48000);
  const pieces = u.push(block(4800, 0.25));
  return pieces.length === 1 && typeof pieces[0] === 'string' && int16Of(pieces[0]).length === 1600 && int16Of(pieces[0]).every((v) => v === 8192);
});
check('half a piece waits: 50 ms gives nothing, the next 50 ms gives the piece', () => {
  const u = m.createUplink(48000);
  const a = u.push(block(2400, 0.25)), b = u.push(block(2400, 0.25));
  return a.length === 0 && b.length === 1 && int16Of(b[0]).length === 1600;
});
check('a long block gives several pieces in order and keeps the rest', () => {
  const u = m.createUplink(16000);
  const src = Float32Array.from({ length: 4000 }, (_, i) => (i < 1600 ? 0.1 : i < 3200 ? 0.2 : 0.3));
  const pieces = u.push(src);
  const next = u.push(block(800, 0.3));
  return pieces.length === 2 && int16Of(pieces[0])[0] === Math.round(0.1 * 32767) && int16Of(pieces[1])[0] === Math.round(0.2 * 32767) && next.length === 1 && int16Of(next[0]).every((v) => v === Math.round(0.3 * 32767));
});
check('blocks of the usual 2048 samples at 44.1 kHz make a piece about every 100 ms and no piece is the wrong size', () => {
  const u = m.createUplink(44100); let n = 0, ok = true;
  for (let i = 0; i < 40; i++) for (const p of u.push(block(2048, 0.1))) { n++; if (int16Of(p).length !== 1600) ok = false; }
  return ok && n === Math.floor(Math.floor(2048 * 40 * 16000 / 44100) / 1600);
});

// ----- opening the microphone for a live conversation -----
function fakeBrowser(opts = {}) {
  const log = { constraints: null, tracksStopped: 0, resumed: 0, closed: 0, disconnects: 0, connects: [], ctxMade: 0 };
  const track = { stop: () => { log.tracksStopped++; } };
  log.track = track;
  const stream = { getTracks: () => [track] };
  const node = (name) => ({ name, connect: (to) => { log.connects.push(name + '>' + (to.name || 'destination')); }, disconnect: () => { log.disconnects++; } });
  class FakeContext {
    constructor() {
      if (opts.contextFails) throw new Error('no audio');
      log.ctxMade++; this.sampleRate = opts.rate || 48000; this.state = opts.suspended ? 'suspended' : 'running'; this.destination = { name: 'destination' }; log.ctx = this;
    }
    resume() { log.resumed++; this.state = 'running'; return Promise.resolve(); }
    createMediaStreamSource() { return node('source'); }
    createScriptProcessor(size, i, o) { const n = node('processor'); n.size = size; log.processor = n; return n; }
    createGain() { const n = node('gain'); n.gain = { value: 1 }; log.gain = n; return n; }
    close() { log.closed++; return Promise.resolve(); }
  }
  return {
    log,
    deps: {
      getUserMedia: (c) => { log.constraints = c; return opts.denied ? Promise.reject(Object.assign(new Error('x'), { name: 'NotAllowedError' })) : Promise.resolve(stream); },
      AudioContext: FakeContext,
    },
  };
}

await checkAsync('it asks for one channel with echo cancellation, noise suppression and automatic gain', async () => {
  const f = fakeBrowser();
  await m.openLiveAudio(f.deps, () => {});
  const a = f.log.constraints && f.log.constraints.audio;
  return !!a && a.channelCount === 1 && a.echoCancellation === true && a.noiseSuppression === true && a.autoGainControl === true;
});
await checkAsync('it resolves with the context and its sample rate, and wakes a suspended context', async () => {
  const f = fakeBrowser({ suspended: true, rate: 44100 });
  const a = await m.openLiveAudio(f.deps, () => {});
  return a.rate === 44100 && a.ctx === f.log.ctx && f.log.resumed === 1 && typeof a.close === 'function';
});
await checkAsync('the microphone feeds a processor that is joined to a muted gain so nothing is played back', async () => {
  const f = fakeBrowser();
  await m.openLiveAudio(f.deps, () => {});
  return f.log.connects.join() === 'source>processor,processor>gain,gain>destination' && f.log.gain.gain.value === 0 && f.log.processor.size === 2048;
});
await checkAsync('each block is passed on as a copy, so the browser reusing its buffer changes nothing', async () => {
  const f = fakeBrowser(); const got = [];
  await m.openLiveAudio(f.deps, (b) => got.push(b));
  const shared = Float32Array.from([0.1, 0.2, 0.3]);
  f.log.processor.onaudioprocess({ inputBuffer: { getChannelData: () => shared } });
  shared[0] = 9;
  return got.length === 1 && got[0] instanceof Float32Array && same(got[0], [Float32Array.of(0.1)[0], Float32Array.of(0.2)[0], Float32Array.of(0.3)[0]]);
});
await checkAsync('closing stops the microphone, disconnects the nodes and closes the context, and closing twice does it once', async () => {
  const f = fakeBrowser();
  const a = await m.openLiveAudio(f.deps, () => {});
  a.close(); a.close();
  return f.log.tracksStopped === 1 && f.log.closed === 1 && f.log.disconnects >= 3 && f.log.processor.onaudioprocess === null;
});
await checkAsync('after closing, a block that still arrives is ignored', async () => {
  const f = fakeBrowser(); let n = 0;
  const a = await m.openLiveAudio(f.deps, () => { n++; });
  const handler = f.log.processor.onaudioprocess;
  a.close();
  if (handler) handler({ inputBuffer: { getChannelData: () => block(4, 0.1) } });
  return n === 0;
});
await checkAsync('a refused microphone rejects with the browser\'s own error and opens no context', async () => {
  const f = fakeBrowser({ denied: true });
  try { await m.openLiveAudio(f.deps, () => {}); return false; } catch (e) { return e.name === 'NotAllowedError' && f.log.ctxMade === 0; }
});
await checkAsync('no microphone support rejects with "unsupported"', async () => {
  try { await m.openLiveAudio({ getUserMedia: null, AudioContext: function () {} }, () => {}); return false; } catch (e) { return e.message === 'unsupported'; }
});
await checkAsync('if the audio context cannot be made the microphone is let go again', async () => {
  const f = fakeBrowser({ contextFails: true });
  try { await m.openLiveAudio(f.deps, () => {}); return false; } catch (e) { return f.log.tracksStopped === 1; }
});
await checkAsync('a microphone that stops by itself (unplugged, or permission taken back) is reported', async () => {
  const f = fakeBrowser(); let lost = 0;
  await m.openLiveAudio(f.deps, () => {}, () => { lost++; });
  if (typeof f.log.track.onended !== 'function') return false;
  f.log.track.onended();
  return lost === 1;
});
await checkAsync('after closing, a track that ends is not reported', async () => {
  const f = fakeBrowser(); let lost = 0;
  const a = await m.openLiveAudio(f.deps, () => {}, () => { lost++; });
  const handler = f.log.track.onended;
  a.close();
  if (handler) handler();
  return !!handler && lost === 0;
});

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
