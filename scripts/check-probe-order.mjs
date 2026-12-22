// p140 (review finding R5): when the person talks over the voice, which signal does Google send first? The probe's PROBE SUMMARY now says the order of
// the kinds of messages from the moment the interrupting speech starts until the answer to it is done. These checks run the real probe against a small
// local stand-in for the Live service (LIVE_URL, PROBE_FAKE_PCM=1) that replays messages in a chosen order. Nothing here calls Google.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(new URL('..', import.meta.url).pathname);
const KEY = 'AIzaSy-probe-order-test-key';
const WORDS = 'SPOKEN-WORDS-MARKER';
const PIECES = 35; /* what the probe sends for one spoken text in PROBE_FAKE_PCM mode: 2 s of tone and 1.5 s of silence, in 100 ms pieces */

function frame(opcode, data) {
  const n = data.length;
  const head = n < 126 ? Buffer.from([0x80 | opcode, n]) : n < 65536 ? Buffer.from([0x80 | opcode, 126, n >> 8, n & 255]) : null;
  if (!head) throw new Error('frame too long for this stand-in');
  return Buffer.concat([head, data]);
}
/* calls onText for every text message a client sends (masked frames, as a WebSocket client must send them) */
function reader(socket, onText) {
  let buf = Buffer.alloc(0);
  socket.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    for (;;) {
      if (buf.length < 2) return;
      let len = buf[1] & 127, at = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); at = 4; }
      else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); at = 10; }
      if (buf.length < at + 4 + len) return;
      const mask = buf.subarray(at, at + 4), body = Buffer.from(buf.subarray(at + 4, at + 4 + len)), opcode = buf[0] & 15;
      for (let i = 0; i < body.length; i++) body[i] ^= mask[i % 4];
      buf = buf.subarray(at + 4 + len);
      if (opcode === 1) onText(body.toString('utf8'));
      if (opcode === 8) { socket.end(frame(8, body)); return; }
    }
  });
}

const audio = { modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: Buffer.alloc(480).toString('base64') } }] } };
const said = { outputTranscription: { text: WORDS } };
const heard = { inputTranscription: { text: WORDS } };
const cut = { interrupted: true };
const end = { turnComplete: true };

/* script: the steps sent when the interrupting speech begins. A step is a serverContent object, a number (wait that many ms) or 'close'. */
function liveStandIn(script) {
  const server = createServer();
  const sockets = new Set();
  server.on('upgrade', (req, socket) => {
    sockets.add(socket);
    socket.on('error', () => {});
    const accept = createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
    const send = (o) => { if (!socket.writableEnded && !socket.destroyed) socket.write(frame(1, Buffer.from(JSON.stringify(o)))); };
    const content = (sc) => send({ serverContent: sc });
    let pieces = 0;
    reader(socket, (text) => {
      const m = JSON.parse(text);
      if (m.setup) return send({ setupComplete: {} });
      if (m.realtimeInput.text) { content(audio); return content(end); }
      pieces++;
      if (pieces === PIECES) { content(audio); content(end); } /* the spoken question is answered */
      if (pieces === 2 * PIECES) content(audio); /* the long answer begins and is still going */
      if (pieces === 2 * PIECES + 1) (async () => {
        for (const step of script) {
          if (typeof step === 'number') await new Promise((r) => setTimeout(r, step));
          else if (step === 'close') socket.end(frame(8, Buffer.from([3, 232])));
          else content(step);
        }
      })();
    });
  });
  return new Promise((done) => server.listen(0, '127.0.0.1', () => done({ url: 'ws://127.0.0.1:' + server.address().port + '/', stop: () => { sockets.forEach((s) => s.destroy()); server.close(); } })));
}

async function probe(script) {
  const stand = await liveStandIn(script);
  const home = mkdtempSync(join(tmpdir(), 'probe-order-'));
  const folder = join(home, 'Library', 'Application Support', 'com.vivekkumar.escanor', 'keys');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'com.vivekkumar.escanor__gemini-api-key.key'), KEY + '\n', { mode: 0o600 });
  try {
    return await new Promise((done) => {
      const child = spawn(process.execPath, ['scripts/probes/probe-live.mjs', 'fake-model'], { cwd: root, env: { HOME: home, PATH: process.env.PATH, LIVE_URL: stand.url, PROBE_FAKE_PCM: '1' } });
      let out = '';
      child.stdout.on('data', (d) => { out += d; });
      child.stderr.on('data', (d) => { out += d; });
      const timer = setTimeout(() => child.kill('SIGKILL'), 50000);
      child.on('close', (status) => { clearTimeout(timer); done({ status, out }); });
    });
  } finally { stand.stop(); rmSync(home, { recursive: true, force: true }); }
}

const orderLine = (r) => ((r.out.split('PROBE SUMMARY')[1] || '').match(/^ {2}order after the interrupting speech began: (.*)$/m) || [])[1] || '';

/* four recorded orders, run side by side. The waits are longer than the gaps inside an answer and shorter than the probe's quiet time. */
const [first, second, closed, early] = await Promise.all([
  probe([heard, 200, cut, end, 200, heard, audio, audio, { ...said, ...audio }, end]),
  probe([cut, end, 4300, heard, said, audio, end, 200, { generationComplete: true }]),
  probe([cut, { 'odd name': WORDS }, { interrupted: false, ...said }, 200, 'close']),
  probe([end, 5600, cut, end]), /* a turn that ends before interrupted, and a long wait, must not stop the recording */
]);

const checks = [];
const check = (name, ok, r) => checks.push([name, ok, r ? orderLine(r) || r.out.trim().slice(-600) : '']);
check('the summary gives the order in which the signals arrived, what was heard before interrupted included', orderLine(first).startsWith('inputTranscription -> interrupted -> turnComplete -> inputTranscription -> modelTurn x2 -> modelTurn+outputTranscription -> turnComplete'), first);
check('a different order is printed differently, and the answer that starts 4.3 s after the cut turn ends, later than the 3.5 s the speech takes to send, is still recorded', orderLine(second).startsWith('interrupted -> turnComplete -> inputTranscription -> outputTranscription -> modelTurn -> turnComplete -> generationComplete'), second);
check('it says why recording stopped: no new signal for a while after a finished turn', /\(recording stopped after 5 s with no new message\)$/.test(orderLine(first)), first);
check('a connection that closes is shown in the order and as the reason', /^interrupted -> .*-> connection closed  \(recording stopped because the connection closed\)$/.test(orderLine(closed)), closed);
check('only plain names are printed, and a signal sent as false is not listed', /^interrupted -> other -> outputTranscription -> connection closed/.test(orderLine(closed)), closed);
check('a turn that finished before interrupted does not stop the recording, however long the wait after it', orderLine(early).startsWith('turnComplete -> interrupted -> turnComplete'), early);
check('the order line holds kinds only, no spoken or heard text', [first, second, closed, early].every((r) => orderLine(r) !== '' && !orderLine(r).includes(WORDS)), first);
check('the probe ends normally and never prints the key', [first, second, closed, early].every((r) => r.status === 0 && !r.out.includes('AIzaSy')), first);
const doc = readFileSync(join(root, 'docs', 'ON-DEVICE-CHECKS.md'), 'utf8');
const four = (doc.split('\n## Check 4')[1] || '').split('\n## ')[0];
check('check 4 in docs/ON-DEVICE-CHECKS.md says the probe prints the order, and names the line', /order after the interrupting speech began/.test(four) && !/does not print the order/.test(four));

let failed = 0;
for (const [n, ok, detail] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + n + (!ok && detail ? '\n       ' + detail.replace(/\n/g, '\n       ') : '')); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
