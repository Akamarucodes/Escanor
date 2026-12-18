// Behaviour tests for playing Google's voice in Live mode (src/live-play.js): pieces of 24 kHz audio are scheduled one after
// the other so they sound continuous, and clear() cuts everything off at once when the person speaks over Escanor.
let m = {};
try { m = await import('../src/live-play.js'); } catch (e) { console.log('     cannot load src/live-play.js: ' + e.message); }

const checks = [];
function check(name, fn) {
  let ok = false;
  try { ok = fn() === true; } catch (e) { console.log('     threw: ' + e.message); }
  checks.push([name, ok]);
}

const b64Of = (n) => Buffer.from(new Uint8Array(new Int16Array(n).fill(1000).buffer)).toString('base64');
const near = (a, b) => Math.abs(a - b) < 1e-9;

function setup(opts = {}) {
  const log = { buffers: [], sources: [], starts: 0, idles: 0 };
  const ctx = {
    currentTime: 10,
    destination: { name: 'destination' },
    createBuffer: (ch, len, rate) => { const b = { channels: ch, length: len, sampleRate: rate, duration: len / rate, data: new Float32Array(len), getChannelData() { return this.data; } }; log.buffers.push(b); return b; },
    createBufferSource: () => {
      const s = { buffer: null, started: null, stopped: 0, disconnected: 0, to: null, onended: null,
        connect(d) { this.to = d; }, start(t) { this.started = t; }, stop() { this.stopped++; if (opts.stopThrows) throw new Error('already stopped'); }, disconnect() { this.disconnected++; } };
      log.sources.push(s); return s;
    },
  };
  const p = m.createPlayer({ ctx, rate: 24000, lead: 0.05, onStart: () => { log.starts++; }, onIdle: () => { log.idles++; } });
  return { p, ctx, log };
}

check('a piece is played on the context\'s output at 24 kHz, starting a short lead after now', () => {
  const s = setup();
  s.p.push(b64Of(2400));
  const src = s.log.sources[0], buf = s.log.buffers[0];
  return s.log.sources.length === 1 && buf.channels === 1 && buf.length === 2400 && buf.sampleRate === 24000 && src.buffer === buf && src.to === s.ctx.destination && near(src.started, 10.05);
});
check('the samples reach the buffer scaled to between -1 and 1', () => {
  const s = setup();
  s.p.push(b64Of(10));
  return Math.abs(s.log.buffers[0].data[0] - 1000 / 32768) < 1e-6;
});
check('the next piece starts exactly where the one before ends, so there is no gap and no overlap', () => {
  const s = setup();
  s.p.push(b64Of(2400)); s.p.push(b64Of(4800)); s.p.push(b64Of(1200));
  const [a, b, c] = s.log.sources;
  return near(b.started, a.started + 0.1) && near(c.started, b.started + 0.2);
});
check('if playing has fallen behind, the next piece starts a lead after now instead of in the past', () => {
  const s = setup();
  s.p.push(b64Of(2400));
  s.ctx.currentTime = 20;
  s.p.push(b64Of(2400));
  return near(s.log.sources[1].started, 20.05);
});
check('onStart is called once for a run of pieces, and playing() is true meanwhile', () => {
  const s = setup();
  s.p.push(b64Of(100)); s.p.push(b64Of(100)); s.p.push(b64Of(100));
  return s.log.starts === 1 && s.p.playing() === true;
});
check('when the last piece has ended onIdle is called once and playing() is false; a piece that ends early does not do it', () => {
  const s = setup();
  s.p.push(b64Of(100)); s.p.push(b64Of(100));
  s.log.sources[0].onended();
  const mid = s.log.idles === 0 && s.p.playing() === true;
  s.log.sources[1].onended();
  return mid && s.log.idles === 1 && s.p.playing() === false;
});
check('after it went idle the next piece starts a new run: onStart again and the schedule from now', () => {
  const s = setup();
  s.p.push(b64Of(2400)); s.log.sources[0].onended();
  s.ctx.currentTime = 10.02;
  s.p.push(b64Of(2400));
  return s.log.starts === 2 && near(s.log.sources[1].started, 10.07);
});
check('clear() stops every piece at once, goes idle once and forgets the schedule', () => {
  const s = setup();
  s.p.push(b64Of(2400)); s.p.push(b64Of(2400)); s.p.push(b64Of(2400));
  s.p.clear();
  const stopped = s.log.sources.every((x) => x.stopped === 1 && x.disconnected === 1 && x.onended === null);
  s.ctx.currentTime = 10.5;
  s.p.push(b64Of(2400));
  return stopped && s.log.idles === 1 && s.p.playing() === true && near(s.log.sources[3].started, 10.55);
});
check('a piece that ends after clear() does not go idle a second time', () => {
  const s = setup();
  s.p.push(b64Of(2400));
  const first = s.log.sources[0], late = first.onended;
  s.p.clear();
  if (typeof late === 'function') late();
  return s.log.idles === 1;
});
check('clear() with nothing playing does nothing', () => {
  const s = setup();
  s.p.clear();
  return s.log.idles === 0 && s.log.starts === 0 && s.p.playing() === false;
});
check('a piece that cannot be stopped does not stop the others from being cut off', () => {
  const s = setup({ stopThrows: true });
  s.p.push(b64Of(2400)); s.p.push(b64Of(2400));
  s.p.clear();
  return s.log.sources.every((x) => x.stopped === 1) && s.p.playing() === false && s.log.idles === 1;
});
check('empty or broken audio schedules nothing and does not start a run', () => {
  const s = setup();
  s.p.push(''); s.p.push('%%%'); s.p.push(undefined);
  return s.log.sources.length === 0 && s.log.starts === 0 && s.p.playing() === false;
});

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
