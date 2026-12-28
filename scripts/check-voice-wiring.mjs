import { readFileSync } from 'node:fs';

const main = readFileSync('src/main.js', 'utf8');
const sendCtl = (() => { try { return readFileSync('src/send-ctl.js', 'utf8'); } catch (e) { return ''; } })();
const ctl = readFileSync('src/voice-ctl.js', 'utf8');
const html = readFileSync('src/index.html', 'utf8');
const css = readFileSync('src/styles.css', 'utf8');
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));

const checks = [
  ['main.js: imports renderVoicePanel from ./voice-ui.js and createVoiceController from ./voice-ctl.js', /import\s*\{[^}]*\brenderVoicePanel\b[^}]*\}\s*from\s*"\.\/voice-ui\.js"/.test(main) && /import\s*\{[^}]*\bcreateVoiceController\b[^}]*\}\s*from\s*"\.\/voice-ctl\.js"/.test(main)],
  ['voice-ctl.js: imports panelState from ./voice-ui.js and draws the panel from the list, speakOn and speaking', /import\s*\{[^}]*\bpanelState\b[^}]*\}\s*from\s*"\.\/voice-ui\.js"/.test(ctl) && /panelState\(voiceList, \{ speakOn: speakOn, speaking: false \}\)/.test(ctl)],
  ['index.html: the #voiceBox lives inside the Settings dialog, not in the rail', html.includes('id="voiceBox"') && html.indexOf('id="voiceBox"') > html.indexOf('id="settings"') && html.indexOf('id="voiceBox"') > html.indexOf('</aside>')],
  ['main.js: createVoiceController gets the app invoke, the panel renderer, the storage, the master switch and the credit and error hooks', /var voiceCtl = createVoiceController\(\{[\s\S]{0,1400}invoke:[\s\S]{0,1400}render: function \(state\) \{ voiceFocus\(function \(\) \{ renderVoicePanel\(\$\("voiceBox"\), state, document\); \}\); \}[\s\S]{0,1400}store: \{ read: readSpeakOn, write: saveSpeakOn \}[\s\S]{0,1400}master: function \(\) \{ return personaCtl\.master\(\); \}[\s\S]{0,1400}showCredit:[\s\S]{0,1400}onSpeakError:/.test(main)],
  ['main.js: the voices are loaded at startup, next to the chat load', /loadVoices\(\);\s*\n\s*chatsCtl\.load\(\)/.test(main)],
  ['main.js: loadVoices and stopSpeech hand over to the controller', /function loadVoices\(\) \{ return voiceCtl\.load\(\); \}/.test(main) && /function stopSpeech\(\) \{ voiceCtl\.stop\(\); \}/.test(main)],
  ['main.js: the voice box clicks and changes go to voiceCtl.choose, voiceCtl.setAuto and voiceCtl.preview', /vp-select"\) voiceCtl\.choose\(t\.value\)/.test(main) && /vp-auto"\) voiceCtl\.setAuto\(t\.checked\)/.test(main) && /ev\.target\.className !== "vp-preview"\) return;\s*voiceCtl\.preview\(\)/.test(main)],
  ['main.js: the credit under a spoken reply is added by addReplyNote in the chat scroll area', /showCredit: function \(host, text\) \{ addReplyNote\(document, \$\("scroll"\), host, text\); \},/.test(main)],
  ['main.js (P202): Read aloud is refused while Live is on or the mic is recording, so the voice is not heard by them', /function readAloud\(m, host\) \{[\s\S]{0,200}liveCtl\.state\(\) !== "off"[\s\S]{0,200}micCtl\.state\(\) === "starting" \|\| micCtl\.state\(\) === "recording"[\s\S]{0,300}voiceCtl\.readAloud\(m, m\.t,/.test(main)],
  ['main.js (P202): the rows under a reply get Read aloud, and the pressed button follows the reading', /msgTools\.read = readAloud/.test(main) && /msgActions\.read = readAloud/.test(main) && /onReading: function \(\) \{ markReading\(\$\("msgs"\), voiceCtl\.reading\(\)\); \}/.test(main)],
  ['main.js (P202): the page knows whether speaking is possible', /onCanSpeak: function \(yes\) \{ document\.body\.classList\.toggle\("can-speak", yes\); \}/.test(main)],
  ['styles.css (P202): Read aloud is hidden where speaking is not possible and while Live is on, shows a stop icon when pressed, and its row stays in sight', /body:not\(\.can-speak\) \.msg-tools \.t-read, body:not\(\.can-speak\) \.msg-actions \.t-read[^{]*\{ display: none; \}/.test(css) && /body:has\(#live\[aria-pressed="true"\]\) \.msg-tools \.t-read/.test(css) && /\.t-read\[aria-pressed="true"\] \{ --icon:/.test(css) && /\.msg-tools:has\(\[aria-pressed="true"\]\) \{ opacity: 1; \}/.test(css)],
  ['CHANGELOG.md (changes since 0.3.0): Fixed says the voice credit under a reply is no longer added out of view', /### Fixed[\s\S]*voice credit[^\n]*out of view/i.test(readFileSync('CHANGELOG.md', 'utf8').split(/\n## 0\.3\.0 - /)[0])],
  ['main.js: a speak failure is shown on the status line as VOICE ERROR and cleared after 5 seconds when idle', /onSpeakError: function \(m\) \{[\s\S]{0,200}setStatus\("VOICE ERROR: " \+ m\)[\s\S]{0,200}5000/.test(main)],
  ['main.js: the Speak replies switch is kept in localStorage under escanor.speakReplies inside try/catch', /try \{[^}]*localStorage\.getItem\("escanor\.speakReplies"\)[^}]*\} catch/.test(main) && /try \{[^}]*localStorage\.setItem\("escanor\.speakReplies"[^}]*\} catch/.test(main)],
  ['main.js: automatic speaking is read from storage and is on only for the stored "1"', /function readSpeakOn\(\) \{[\s\S]{0,200}=== "1"/.test(main)],
  ['main.js: the run speaks its reply through voiceCtl.begin (what it sends is tested in check-run-ctl.mjs and check-voice-ctl.mjs)', /speech: \{ begin: function \(host\) \{ return voiceCtl\.begin\(host\); \} \}/.test(main)],
  ['send-ctl.js: sending a new message clears the orb and cuts off speech that is still playing (main.js wires clearActivity and stopSpeech; the order is tested in check-send-ctl.mjs)', /o\.clearActivity\(\); o\.stopSpeech\(\);/.test(sendCtl) && /clearActivity: clearOrbActivity,/.test(main) && /stopSpeech: stopSpeech,/.test(main)],
  ['main.js and voice-ctl.js: the six voice commands are all used', ['list_voices', 'set_voice_choice', '"speak"', 'stop_speaking', '"synthesize_chunk"', '"play_chunk"'].every((s) => (main + ctl).includes(s))],
  ['voice-ctl.js: splits the reply with createSpeechSplitter from ./speech-stream.js', /import\s*\{\s*createSpeechSplitter\s*\}\s*from\s*"\.\/speech-stream\.js"/.test(ctl)],
  ['lib.rs: the two chunk commands are registered', ['voice_cmd::synthesize_chunk,', 'voice_cmd::play_chunk,'].every((s) => readFileSync('src-tauri/src/lib.rs', 'utf8').includes(s))],
  ['voice-ctl.js: still no innerHTML, outerHTML or insertAdjacentHTML', !/innerHTML|outerHTML|insertAdjacentHTML/.test(ctl)],
  ['main.js: markdown rendering of replies is still there', /renderMarkdown: renderMarkdown,/.test(main)],
  ['main.js (P213): a Read aloud with nothing to say is told on the status line, which clears again', /onNothingToRead: function \(\) \{ setStatus\("NOTHING TO READ ALOUD IN THIS REPLY"\); setTimeout\(function \(\) \{ if \(!busy\) setStatus\(""\); \}, 5000\); \},/.test(main)],
  ['main.js: still no innerHTML, outerHTML or insertAdjacentHTML', !/innerHTML|outerHTML|insertAdjacentHTML/.test(main)],
  ['styles.css: the voice box and panel', ['.voicebox {', '.voicepanel {', '.vp-row {', '.vp-label {'].every((s) => css.includes(s))],
  ['styles.css: select, preview button, switch, credit line and the note under replies', ['.vp-select {', '.vp-preview {', '.vp-switch {', '.vp-credit {', '.voice-note {'].every((s) => css.includes(s))],
  ['package.json: check:voice-ui and check:voice-wiring scripts', pkg.scripts['check:voice-ui'] === 'node scripts/check-voice-ui.mjs' && pkg.scripts['check:voice-wiring'] === 'node scripts/check-voice-wiring.mjs'],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
