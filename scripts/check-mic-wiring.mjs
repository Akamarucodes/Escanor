import { readFileSync } from 'node:fs';

const main = readFileSync('src/main.js', 'utf8');
const css = readFileSync('src/styles.css', 'utf8');
const html = readFileSync('src/index.html', 'utf8');
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));

// the mic code lives between its own banner comment and the Skills map banner
const start = main.indexOf('/* ================= Mic input (P11)');
const end = main.indexOf('/* ================= Skills map');
const mic = start >= 0 && end > start ? main.slice(start, end) : '';
const onEndBody = (mic.match(/function \(why\) \{[\s\S]*?\n  \}\);/) || [''])[0];
const setPreview = (main.match(/function setPreview\(p\) \{[\s\S]*?\n  \}\n/) || [''])[0];

const importLine = (main.match(/import\s*\{([^}]*)\}\s*from\s*"\.\/mic\.js"/) || [null, ''])[1];
const imported = (name) => new RegExp('\\b' + name + '\\b').test(importLine);

const checks = [
  ['main.js: imports the mic helpers from ./mic.js', ['createRecorder', 'judgeTake', 'encodeWav', 'bytesToBase64', 'explainMicError', 'explainTranscribeError', 'joinTranscript', 'TARGET_RATE', 'normalizePeak', 'describeTake', 'describeLevels'].every(imported)],
  ['main.js: the mic code has its own banner section before the Skills map', mic.length > 200],
  ['main.js: the old stub (micOn) is gone', !/\bmicOn\b/.test(main)],
  ['mic: the recorder gets getUserMedia from navigator.mediaDevices only when it exists, and an AudioContext constructor', /createRecorder\(\{[\s\S]{0,400}navigator\.mediaDevices[\s\S]{0,300}AudioContext/.test(mic) && /getUserMedia: [^,]*\? [^:]*: null/.test(mic)],
  ['mic: four states idle, starting, recording and transcribing are kept in micState', ['"idle"', '"starting"', '"recording"', '"transcribing"'].every((s) => mic.includes(s)) && /var micState = "idle"/.test(mic)],
  ['mic: a click while transcribing or starting does nothing', /micState === "transcribing"[^)]*\|\|[^)]*micState === "starting"\) return|micState === "starting"[^)]*\|\|[^)]*micState === "transcribing"\) return/.test(mic)],
  ['mic: a click while recording ends the take', /micState === "recording"\) \{ endTake\(\); return; \}/.test(mic)],
  ['mic: starting a take is refused while a reply is being made', /if \(busy\) return;\s*\n?\s*startTake\(\)/.test(mic)],
  ['mic: starting a take stops the preview and any speech first, so the mic does not hear Escanor', /function startTake\(\) \{[\s\S]{0,300}stopPreview\(\);[\s\S]{0,100}stopSpeech\(\)/.test(mic)],
  ['mic: starting calls recorder.start and shows the error text of explainMicError when it fails', /recorder\.start\(\)[\s\S]{0,500}setStatus\(explainMicError\(err\)\)/.test(mic) && /console\.error\("mic start failed"/.test(mic)],
  ['mic: while recording the orb listens and the mic button is pressed', /setMic\("recording"\);[\s\S]{0,120}world\.mode = "listening"/.test(mic) && /setAttribute\("aria-pressed", state === "recording" \? "true" : "false"\)/.test(mic)],
  ['mic: ending a take stops the recorder and judges the samples before anything is sent', /function endTake\(\) \{[\s\S]{0,400}recorder\.stop\(\)[\s\S]{0,300}judgeTake\(samples\)/.test(mic)],
  ['mic: a rejected take (too short or silent) shows its message and is not transcribed', /!verdict\.ok[\s\S]{0,200}setStatus\(verdict\.message\)/.test(mic)],
  ['mic: the take goes to transcribe_audio as base64 of a 16 kHz WAV', /T\.invoke\("transcribe_audio", \{ wavBase64: bytesToBase64\(encodeWav\(normalizePeak\(samples\), TARGET_RATE\)\) \}\)/.test(mic)],
  ['mic: the transcript is added to the composer and the composer is resized and focused', /joinTranscript\(\$\("input"\)\.value, [a-z]+\)/.test(mic) && /dispatchEvent\(new Event\("input"\)\)/.test(mic) && /\$\("input"\)\.focus\(\)/.test(mic)],
  ['mic: the transcript is never sent automatically', !/\bsend\(/.test(mic)],
  ['mic: no speech found says so on the status line', /NO SPEECH HEARD/.test(mic)],
  ['mic: an empty transcript says so with the length and peak of the take AND the levels the endpointer saw, so a silent recording can be told from a missed word', /if \(!said\) \{ setStatus\("NO SPEECH HEARD \(" \+ describeTake\(samples\) \+ "; " \+ describeLevels\(recorder\.levels\) \+ "\)\. TRY AGAIN"\); return; \}/.test(mic)],
  ['mic: a transcription failure is logged and shown with explainTranscribeError', /console\.error\("transcribe failed"/.test(mic) && /setStatus\(explainTranscribeError\(err\)\)/.test(mic)],
  ['mic: after transcribing the mic goes back to idle in every case', /\.then\(function \(\) \{ setMic\("idle"\);/.test(mic) || /finally\(function \(\) \{ setMic\("idle"\);/.test(mic)],
  ['mic: the orb and status line are only reset when no reply is being made', /function idleIfFree\(\) \{ if \(!busy\) \{ world\.mode = "idle"; setStatus\(""\); \} \}/.test(mic)],
  ['mic: a take that reaches the 60 s limit is ended like a click', /createRecorder\([\s\S]{0,600}function \(\) \{ if \(micState === "recording"\) endTake\(\); \}[,)]/.test(mic)],
  ['mic: cancelTake throws a running take away', /function cancelTake\(\) \{[\s\S]{0,200}micState === "recording"[\s\S]{0,100}recorder\.cancel\(\)/.test(mic)],
  ['main.js: the orb preview buttons cancel a running take instead of using the old flag', /cancelTake\(\)/.test(setPreview)],
  ['mic: the recorder gets a third callback that ends the take by itself after speech and a pause', /createRecorder\([\s\S]{0,900}function \(why\) \{[\s\S]{0,400}endTake\(\)/.test(mic)],
  ['mic: that callback ignores a call when no take is running', /function \(why\) \{\s*if \(micState !== "recording"\) return;/.test(mic)],
  ['mic: a take that ends by itself, after a pause OR after no speech was found, goes through endTake and never through cancelTake, so Whisper (with its own voice filter) decides and a misjudged quiet take is not thrown away unheard', onEndBody.length > 50 && /endTake\(\)/.test(onEndBody) && !/cancelTake/.test(onEndBody) && !/"no-speech"/.test(onEndBody)],
  ['mic: the listening status line tells the person that a pause ends the take', /setStatus\("LISTENING[^"]*PAUSE[^"]*"\)/.test(mic)],
  ['mic: the take is normalized only after judgeTake, so a silent take is still rejected as silent', mic.indexOf('judgeTake(samples)') > 0 && mic.indexOf('judgeTake(samples)') < mic.indexOf('normalizePeak(samples)')],
  ['main.js: still no innerHTML, outerHTML or insertAdjacentHTML', !/innerHTML|outerHTML|insertAdjacentHTML/.test(main)],
  ['main.js: the Tauri command is called with its camelCase argument name', /wavBase64/.test(main) && !/wav_base64/.test(main)],
  ['styles.css: the mic button has a disabled look while transcribing', /\.icon-btn:disabled\s*\{/.test(css)],
  ['index.html: the mic button is still there with its Voice input label', /id="mic"[^>]*aria-label="Voice input"/.test(html)],
  ['package.json: the check:mic-wiring script', pkg.scripts['check:mic-wiring'] === 'node scripts/check-mic-wiring.mjs'],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
