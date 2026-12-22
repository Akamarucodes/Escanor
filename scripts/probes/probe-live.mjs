// Probe: does the Gemini Live API (speech in, speech out over a WebSocket) work with this Gemini key, and how does it behave?
// Reads the key from Escanor's private key file (never printed) and opens real Live sessions. It answers, for each model:
//   1. which setup shape is accepted (responseModalities at the top of "setup", or inside "generationConfig"),
//   2. does a text turn come back as spoken audio (24 kHz 16-bit PCM) and how fast,
//   3. does a spoken question (made with the macOS `say` command, 16 kHz PCM) get understood (inputTranscription) and answered,
//   4. does speaking while the model is talking interrupt it (serverContent.interrupted),
//   5. in which order the signals arrive from the moment that interrupting speech starts (kinds of message only, never their text).
// Usage: node scripts/probes/probe-live.mjs [--check-key | --dry] [model ...]
//   `--check-key` only reads the key file and says how many characters it has (no network).
//   `--dry` prints what would be tried and whether `say` exists (no network).
//   Default models: gemini-3.8-live, gemini-3.1-flash-live-preview.
// Needs Node 22 or newer (global WebSocket). Test-only overrides: LIVE_URL=ws://127.0.0.1:PORT/ (a local fake server) and
// PROBE_FAKE_PCM=1 (a tone instead of `say`).
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir, homedir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2);
const keyFile = join(homedir(), 'Library', 'Application Support', 'com.vivekkumar.escanor', 'keys', 'com.vivekkumar.escanor__gemini-api-key.key');
function readKey() {
  let k = '';
  try { k = readFileSync(keyFile, 'utf8').trim(); } catch {}
  if (!k) { console.log('FAIL No Gemini key in ' + keyFile + '. Open Escanor Settings and paste the key there.'); process.exit(1); }
  return k;
}
if (args[0] === '--check-key') { console.log('key ok: ' + readKey().length + ' characters read from ' + keyFile); process.exit(0); }
const dry = args[0] === '--dry';
if (dry) args.shift();
const models = args.length ? args : ['gemini-3.8-live', 'gemini-3.1-flash-live-preview'];

const BASE = process.env.LIVE_URL || 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';
const SYSTEM = 'You are a voice assistant. Keep every answer short and spoken.';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fakePcm = process.env.PROBE_FAKE_PCM === '1';

function haveSay() { if (fakePcm) return true; try { execFileSync('say', ['-v', '?'], { stdio: 'ignore' }); return true; } catch { return false; } }

console.log('models: ' + models.join(', '));
console.log('say available (needed for the speech tests): ' + (haveSay() ? 'yes' : 'no'));
if (dry) { console.log('dry run: no network call made'); process.exit(0); }
if (typeof WebSocket === 'undefined') { console.log('FAIL This Node has no WebSocket. Node 22 or newer is needed (node --version).'); process.exit(1); }

// 16 kHz mono 16-bit PCM of `text`, spoken by macOS `say`.
function pcmFor(text) {
  if (fakePcm) { const n = 16000 * 2; const b = Buffer.alloc(n * 2); for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(8000 * Math.sin(i * 0.05)), i * 2); return b; }
  const dir = mkdtempSync(join(tmpdir(), 'probe-live-'));
  try {
    const f = join(dir, 's.wav');
    execFileSync('say', ['-o', f, '--file-format=WAVE', '--data-format=LEI16@16000', text]);
    const b = readFileSync(f);
    let pos = 12, rate = 0, bits = 0, ch = 0;
    while (pos + 8 <= b.length) {
      const id = b.toString('ascii', pos, pos + 4), size = b.readUInt32LE(pos + 4);
      if (id === 'fmt ') { ch = b.readUInt16LE(pos + 10); rate = b.readUInt32LE(pos + 12); bits = b.readUInt16LE(pos + 22); }
      if (id === 'data') {
        if (rate !== 16000 || bits !== 16 || ch !== 1) throw new Error('say made ' + rate + ' Hz, ' + bits + ' bit, ' + ch + ' channel(s), not 16000/16/1');
        return b.subarray(pos + 8, Math.min(b.length, pos + 8 + size));
      }
      pos += 8 + size + (size % 2);
    }
    throw new Error('no data chunk in the say output');
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

function makeSession(ws) {
  const s = { handlers: new Set(), closed: null, shapes: new Set(), t0: Date.now() };
  let chain = Promise.resolve();
  ws.addEventListener('message', (ev) => {
    chain = chain.then(async () => {
      let t = ev.data;
      if (typeof t !== 'string') t = t instanceof Blob ? await t.text() : new TextDecoder().decode(t);
      let m; try { m = JSON.parse(t); } catch { return; }
      const sc = m.serverContent;
      s.shapes.add(Object.keys(m).join('+') + (sc ? ' > ' + Object.keys(sc).join('+') : ''));
      for (const h of [...s.handlers]) h(m);
    });
  });
  ws.addEventListener('close', (ev) => { s.closed = { code: ev.code, reason: String(ev.reason || '').slice(0, 200) }; for (const h of [...s.handlers]) h({ __closed: true }); });
  ws.addEventListener('error', () => {});
  return s;
}

function waitFor(s, pred, ms) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (done) return; done = true; s.handlers.delete(h); clearTimeout(timer); resolve(v); };
    const h = (m) => { if (m.__closed) finish(false); else if (pred(m)) finish(true); };
    const timer = setTimeout(() => finish(false), ms);
    s.handlers.add(h);
  });
}

// The kinds of one message, never its content: the keys of serverContent (those that arrived together joined with +), or the message's own keys.
// Only plain names are printed, so nothing else from the server can get into the summary.
function kindsOf(m) {
  if (m.__closed) return 'connection closed';
  const sc = m.serverContent;
  const names = Object.keys(m).filter((k) => k !== 'serverContent').concat(Object.keys(sc || {}).filter((k) => sc[k] !== false));
  return names.map((n) => (/^[A-Za-z]{1,40}$/.test(n) ? n : 'other')).sort().join('+') || 'empty message';
}

// Records the kinds in the order they arrive. `quiet(ms)` says that a turn has finished since the interruption and nothing new has come for `ms`:
// that, and not the first turnComplete (which ends the turn that was cut off), is when the answer to the interrupting speech is over.
function makeTrace() {
  const runs = [];
  let cutSeen = false, turnEnded = false, last = 0;
  return {
    add(m) {
      const kind = kindsOf(m), sc = m.serverContent || {};
      if (sc.interrupted) cutSeen = true;
      if (cutSeen && sc.turnComplete) turnEnded = true;
      last = Date.now();
      if (runs.length && runs[runs.length - 1].kind === kind) runs[runs.length - 1].count++;
      else runs.push({ kind, count: 1 });
    },
    quiet: (ms) => turnEnded && Date.now() - last >= ms,
    text: () => runs.map((r) => r.kind + (r.count > 1 ? ' x' + r.count : '')).join(' -> ') || '(nothing arrived)',
  };
}
const QUIET_MS = 5000;

// Collects what comes back while `during()` runs and until `until(stats)` is true or `ms` passes.
async function phase(s, during, until, ms) {
  const st = { audioBytes: 0, firstAudioMs: null, mime: null, out: '', inn: '', interrupted: false, interruptedAtBytes: null, turnComplete: false, start: Date.now() };
  const h = (m) => {
    const sc = m.serverContent; if (!sc) return;
    for (const p of (sc.modelTurn && sc.modelTurn.parts) || []) {
      const d = p.inlineData;
      if (d && d.data) { st.audioBytes += Buffer.from(d.data, 'base64').length; st.mime = st.mime || d.mimeType; if (st.firstAudioMs === null) st.firstAudioMs = Date.now() - st.start; }
    }
    if (sc.outputTranscription && sc.outputTranscription.text) st.out += sc.outputTranscription.text;
    if (sc.inputTranscription && sc.inputTranscription.text) st.inn += sc.inputTranscription.text;
    if (sc.interrupted) { st.interrupted = true; if (st.interruptedAtBytes === null) st.interruptedAtBytes = st.audioBytes; }
    if (sc.turnComplete) st.turnComplete = true;
  };
  s.handlers.add(h);
  try {
    const run = Promise.resolve().then(during);
    const deadline = Date.now() + ms;
    await run;
    while (Date.now() < deadline && !until(st)) { if (s.closed) break; await sleep(100); }
  } finally { s.handlers.delete(h); }
  return st;
}

// Sends PCM at about real time (100 ms pieces), then 1.5 s of silence so the server's speech detector hears the end.
async function sendPcm(ws, pcm) {
  const piece = 3200;
  const silence = Buffer.alloc(48000);
  for (const buf of [pcm, silence]) {
    for (let i = 0; i < buf.length; i += piece) {
      if (ws.readyState !== 1) return;
      ws.send(JSON.stringify({ realtimeInput: { audio: { data: buf.subarray(i, i + piece).toString('base64'), mimeType: 'audio/pcm;rate=16000' } } }));
      await sleep(100);
    }
  }
}

function setupMessage(model, form) {
  const setup = { model: 'models/' + model, systemInstruction: { parts: [{ text: SYSTEM }] }, inputAudioTranscription: {}, outputAudioTranscription: {} };
  if (form === 'top') setup.responseModalities = ['AUDIO'];
  else setup.generationConfig = { responseModalities: ['AUDIO'] };
  return { setup };
}

async function openSession(model, form, key) {
  const ws = new WebSocket(BASE + '?key=' + encodeURIComponent(key));
  const s = makeSession(ws);
  const opened = await new Promise((resolve) => {
    const t = setTimeout(() => resolve(false), 15000);
    ws.addEventListener('open', () => { clearTimeout(t); resolve(true); });
    ws.addEventListener('close', () => { clearTimeout(t); resolve(false); });
  });
  if (!opened) return { ws, s, ok: false, why: 'could not open the WebSocket' + (s.closed ? ' (closed ' + s.closed.code + ' ' + s.closed.reason + ')' : '') };
  const ready = waitFor(s, (m) => m.setupComplete !== undefined, 15000);
  ws.send(JSON.stringify(setupMessage(model, form)));
  const ok = await ready;
  if (!ok) return { ws, s, ok: false, why: s.closed ? 'closed ' + s.closed.code + ': ' + (s.closed.reason || '(no reason)') : 'no setupComplete within 15 s' };
  return { ws, s, ok: true };
}

const key = readKey();
const summary = [];
const sayOk = haveSay();

for (const model of models) {
  const line = { model, form: null, setup: 'no', text: '-', speech: '-', interrupt: '-', order: '-', shapes: [] };
  summary.push(line);
  let sess = null;
  for (const form of ['top', 'generationConfig']) {
    console.log('[' + model + '] opening a session, responseModalities in ' + (form === 'top' ? 'setup' : 'setup.generationConfig') + ' ...');
    const r = await openSession(model, form, key);
    if (r.ok) { sess = r; line.form = form; line.setup = 'yes'; break; }
    console.log('[' + model + '] not accepted: ' + r.why);
    line.setup = r.why;
    try { r.ws.close(); } catch {}
  }
  if (!sess) continue;
  const { ws, s } = sess;
  try {
    // A: a text turn must come back as audio.
    const a = await phase(s, () => ws.send(JSON.stringify({ realtimeInput: { text: 'Say hello in one short sentence.' } })), (st) => st.turnComplete, 25000);
    line.text = a.audioBytes > 0
      ? 'audio back: ' + a.audioBytes + ' bytes (' + (a.audioBytes / 48000).toFixed(1) + ' s at 24 kHz), mime ' + a.mime + ', first audio after ' + a.firstAudioMs + ' ms, turnComplete ' + (a.turnComplete ? 'yes' : 'no') + ', said: "' + a.out.trim().slice(0, 120) + '"'
      : 'NO AUDIO within 25 s' + (s.closed ? ' (closed ' + s.closed.code + ': ' + s.closed.reason + ')' : '');
    if (sayOk && !s.closed) {
      // B: a spoken question.
      const q = pcmFor('What is two plus three? Answer in one short sentence.');
      const b = await phase(s, () => sendPcm(ws, q), (st) => st.turnComplete && st.audioBytes > 0, 40000);
      line.speech = b.audioBytes > 0
        ? 'heard: "' + b.inn.trim().slice(0, 120) + '"; audio back ' + b.audioBytes + ' bytes, first audio ' + b.firstAudioMs + ' ms after the question began, said: "' + b.out.trim().slice(0, 120) + '"'
        : 'NO ANSWER AUDIO within 40 s; heard: "' + b.inn.trim().slice(0, 120) + '"' + (s.closed ? ' (closed ' + s.closed.code + ': ' + s.closed.reason + ')' : '');
      // C: speak while the model is talking.
      if (!s.closed) {
        const long = pcmFor('Please count out loud slowly from one to twenty, one number per sentence.');
        const stop = pcmFor('Stop. Say only the word yes.');
        let c0 = null, trace = null, record = null;
        const c = await phase(s, async () => {
          const talking = waitFor(s, (m) => { const sc = m.serverContent; return !!(sc && sc.modelTurn && sc.modelTurn.parts && sc.modelTurn.parts.some((p) => p.inlineData && p.inlineData.data)); }, 40000);
          const sent = sendPcm(ws, long);
          const began = await talking;
          await sent;
          if (!began) return;
          await sleep(2500); // let the model talk for a while
          c0 = Date.now();
          trace = makeTrace();
          record = (m) => trace.add(m);
          s.handlers.add(record);
          await sendPcm(ws, stop);
        }, () => trace !== null && trace.quiet(QUIET_MS), 60000);
        if (record) s.handlers.delete(record);
        if (trace) {
          const why = trace.quiet(QUIET_MS) ? 'after ' + QUIET_MS / 1000 + ' s with no new message' : s.closed ? 'because the connection closed' : 'at the time limit';
          line.order = trace.text() + '  (recording stopped ' + why + ')';
        }
        line.interrupt = c.interrupted
          ? 'interrupted=true seen after ' + c.interruptedAtBytes + ' audio bytes had arrived (' + (c.interruptedAtBytes / 48000).toFixed(1) + ' s of speech); heard: "' + c.inn.trim().slice(0, 160) + '"'
          : 'NO interrupted flag seen' + (c.audioBytes ? ' (the model kept sending audio: ' + c.audioBytes + ' bytes)' : ' (no audio at all)') + '; heard: "' + c.inn.trim().slice(0, 160) + '"';
      }
    } else if (!sayOk) {
      line.speech = line.interrupt = 'skipped: the macOS `say` command is not available here';
    }
  } catch (e) {
    console.log('[' + model + '] probe error: ' + (e && e.message ? e.message : e));
    line.interrupt = line.interrupt === '-' ? 'stopped by an error: ' + (e && e.message ? e.message : e) : line.interrupt;
  }
  line.shapes = [...s.shapes];
  try { ws.close(); } catch {}
  await sleep(500);
}

console.log('\nPROBE SUMMARY (nothing here contains the key)');
for (const l of summary) {
  console.log('model ' + l.model);
  console.log('  setup accepted: ' + l.setup + (l.form ? ' (responseModalities in ' + (l.form === 'top' ? 'setup' : 'setup.generationConfig') + ')' : ''));
  console.log('  text turn -> speech: ' + l.text);
  console.log('  spoken question: ' + l.speech);
  console.log('  speaking over the model: ' + l.interrupt);
  console.log('  order after the interrupting speech began: ' + l.order);
  console.log('  message shapes seen: ' + (l.shapes.length ? l.shapes.join(' | ') : '(none)'));
}
process.exit(0);
