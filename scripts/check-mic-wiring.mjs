import { readFileSync } from 'node:fs';

// Wiring checks for P57: src/main.js must hand the microphone to src/mic-ctl.js, and the module must stay free of the page.
// What the module does is tested by running it (check-mic-ctl.mjs); these checks only look at how the two are joined.
const main = readFileSync('src/main.js', 'utf8');
const sendCtl = (() => { try { return readFileSync('src/send-ctl.js', 'utf8'); } catch (e) { return ''; } })();
const ctl = (() => { try { return readFileSync('src/mic-ctl.js', 'utf8'); } catch (e) { return ''; } })();
const css = readFileSync('src/styles.css', 'utf8');
const html = readFileSync('src/index.html', 'utf8');
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));

// the mic code lives between its own banner comment and the Skills map banner
const start = main.indexOf('/* ================= Mic input (P11)');
const end = main.indexOf('/* ================= Skills map');
const mic = start >= 0 && end > start ? main.slice(start, end) : '';

const importLine = (src, from) => (src.match(new RegExp('import\\s*\\{([^}]*)\\}\\s*from\\s*"\\./' + from.replace('.', '\\.') + '"')) || [null, ''])[1];
const imports = (src, from, name) => new RegExp('\\b' + name + '\\b').test(importLine(src, from));
const helpers = ['judgeTake', 'encodeWav', 'bytesToBase64', 'explainMicError', 'explainTranscribeError', 'joinTranscript', 'TARGET_RATE', 'normalizePeak', 'describeTake', 'describeLevels'];
const gone = ['micState', 'startTake', 'endTake', 'setMic', 'idleIfFree', 'micOn', 'cancelTake', 'var recorder'];

const checks = [
  ['main.js imports createMicController from ./mic-ctl.js and createRecorder from ./mic.js', imports(main, 'mic-ctl.js', 'createMicController') && imports(main, 'mic.js', 'createRecorder')],
  ['main.js no longer imports what only the take handling used (' + helpers.join(', ') + ')', helpers.every((n) => !imports(main, 'mic.js', n))],
  ['mic-ctl.js imports those helpers from ./mic.js', helpers.every((n) => imports(ctl, 'mic.js', n))],
  ['mic-ctl.js does not create the recorder itself (the page builds it with its browser pieces and hands it over)', ctl.length > 0 && !/createRecorder/.test(ctl) && /makeRecorder/.test(ctl)],
  ['main.js: the mic code has its own banner section before the Skills map and builds the controller there', mic.length > 200 && /var micCtl = createMicController\(\{/.test(mic)],
  ['main.js: none of the old take code is left (' + gone.join(', ') + ')', gone.every((s) => !main.includes(s))],
  ['main.js: the recorder gets getUserMedia from navigator.mediaDevices only when it exists, and an AudioContext constructor, plus the two callbacks the controller gives it',
    /makeRecorder: function \(onLimit, onEnd\) \{\s*return createRecorder\(\{[\s\S]{0,400}navigator\.mediaDevices[\s\S]{0,300}AudioContext[\s\S]{0,200}\}, onLimit, onEnd\);/.test(mic) && /getUserMedia: [^,]*\? [^:]*: null/.test(mic)],
  ['main.js: the controller gets the shared orb state, the busy flag, the status line, clearOrbActivity and stopSpeech', /world: world,\s*busy: function \(\) \{ return busy; \},\s*setStatus: setStatus,\s*clearActivity: clearOrbActivity,\s*stopSpeech: stopSpeech,/.test(mic)],
  ['main.js: the controller calls the app through the Tauri invoke', /invoke: function \(c, a\) \{ return a === undefined \? T\.invoke\(c\) : T\.invoke\(c, a\); \}/.test(mic)],
  ['main.js: the mic button is pressed while recording (aria-pressed) and disabled while transcribing', /setPressed: function \(on\) \{ \$\("mic"\)\.setAttribute\("aria-pressed", on \? "true" : "false"\); \}/.test(mic) && /setDisabled: function \(off\) \{ \$\("mic"\)\.disabled = off; \}/.test(mic)],
  ['main.js: the transcript is put in the composer, the composer is resized (input event) and focused, in that order', /put: function \(text\) \{ \$\("input"\)\.value = text; \$\("input"\)\.dispatchEvent\(new Event\("input"\)\); \$\("input"\)\.focus\(\); \}/.test(mic) && /read: function \(\) \{ return \$\("input"\)\.value; \}/.test(mic)],
  ['main.js: the controller can ask to be called a little later, to show an error once a reply has ended (P201)', /later: function \(fn\) \{ setTimeout\(fn, 500\); \}/.test(mic)],
  ['main.js: a click on the mic goes to the controller', /\$\("mic"\)\.addEventListener\("click", function \(\) \{ micCtl\.click\(\); \}\);/.test(mic)],
  ['main.js: the controller can tell Live from an answer being made (P264)', /live: function \(\) \{ return liveCtl\.state\(\) !== "off"; \}/.test(mic)],
  ['main.js: the mic code never sends the message (no send( in the mic section)', !/\bsend\(/.test(mic)],
  ['mic-ctl.js does not touch the page: no document, window, navigator, performance, localStorage, $( or timers of its own', ctl.length > 0 && !/\b(document|window|navigator|performance|localStorage)\b/.test(ctl) && !/\$\(/.test(ctl) && !/\b(setTimeout|setInterval)\(/.test(ctl)],
  ['mic-ctl.js never sends the message, and throws a take away only when the page says so (cancel(), when a message is sent): exactly two recorder.cancel() calls, none for a take that ends by itself (that one goes to Whisper, which decides)', ctl.length > 0 && !/\bsend\(/.test(ctl) && (ctl.match(/recorder\.cancel\(/g) || []).length === 2 && /return \{[^}]*cancel: cancel/.test(ctl)],
  ['send-ctl.js: sending a message throws an open mic take away (cancelMic right after the orb clear and the speech stop; main.js wires it to micCtl.cancel(); the order is tested in check-send-ctl.mjs)', /o\.clearActivity\(\); o\.stopSpeech\(\); o\.cancelMic\(\);/.test(sendCtl) && /cancelMic: function \(\) \{ micCtl\.cancel\(\); \},/.test(main)],
  ['mic-ctl.js: the take is judged before it is normalized, so a silent take is still refused as silent', ctl.indexOf('judgeTake(samples)') > 0 && ctl.indexOf('judgeTake(samples)') < ctl.indexOf('normalizePeak(samples)')],
  ['mic-ctl.js: the Tauri command is called with its camelCase argument name (wavBase64), and wav_base64 is nowhere', /wavBase64/.test(ctl) && !/wav_base64/.test(main + ctl)],
  ['main.js and mic-ctl.js: still no innerHTML, outerHTML or insertAdjacentHTML', !/innerHTML|outerHTML|insertAdjacentHTML/.test(main + ctl)],
  ['styles.css: the mic button has a disabled look while transcribing', /\.icon-btn:disabled\s*\{/.test(css)],
  ['index.html: the mic button is still there with its Voice input label', /id="mic"[^>]*aria-label="Voice input"/.test(html)],
  ['package.json: the check:mic-wiring and check:mic-ctl scripts', pkg.scripts['check:mic-wiring'] === 'node scripts/check-mic-wiring.mjs' && pkg.scripts['check:mic-ctl'] === 'node scripts/check-mic-ctl.mjs'],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
