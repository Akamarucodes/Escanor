import { readFileSync } from 'node:fs';

const main = readFileSync('src/main.js', 'utf8');
const html = readFileSync('src/index.html', 'utf8');
const css = readFileSync('src/styles.css', 'utf8');
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));

const checks = [
  ['main.js: imports panelState and renderVoicePanel from ./voice-ui.js', /import\s*\{[^}]*\bpanelState\b[^}]*\brenderVoicePanel\b[^}]*\}\s*from\s*"\.\/voice-ui\.js"/.test(main)],
  ['index.html: the #voiceBox lives inside the Settings dialog, not in the rail', html.includes('id="voiceBox"') && html.indexOf('id="voiceBox"') > html.indexOf('id="settings"') && html.indexOf('id="voiceBox"') > html.indexOf('</aside>')],
  ['main.js: drawVoice renders the panel from voiceList, speakOn and speaking', /function drawVoice\(\) \{[^}]*renderVoicePanel\(\$\("voiceBox"\), panelState\(voiceList, \{ speakOn: speakOn, speaking: speaking \}\), document\)/.test(main)],
  ['main.js: loadVoices asks list_voices, keeps the list and redraws', /function loadVoices\(\) \{[\s\S]{0,300}T\.invoke\("list_voices"\)[\s\S]{0,200}voiceList = [\s\S]{0,80}drawVoice\(\)/.test(main)],
  ['main.js: the voices are loaded at startup, next to load_state', /T\.invoke\("load_state"\)[\s\S]{0,900}loadVoices\(\)/.test(main) || /loadVoices\(\);\s*\n\s*T\.invoke\("load_state"\)/.test(main)],
  ['main.js: choosing a voice saves it with set_voice_choice and reloads the list', /T\.invoke\("set_voice_choice", \{ id: [^}]*\}\)[\s\S]{0,200}loadVoices\(\)/.test(main)],
  ['main.js: the Speak replies switch is kept in localStorage under escanor.speakReplies inside try/catch', /try \{[^}]*localStorage\.getItem\("escanor\.speakReplies"\)[^}]*\} catch/.test(main) && /try \{[^}]*localStorage\.setItem\("escanor\.speakReplies"[^}]*\} catch/.test(main)],
  ['main.js: automatic speaking starts off until the user turns it on', /var speakOn = readSpeakOn\(\)/.test(main) && /function readSpeakOn\(\) \{[\s\S]{0,200}=== "1"/.test(main)],
  ['main.js: turning the switch off stops speech that is playing', /speakOn = [^;]*checked[^;]*;[\s\S]{0,300}if \(!speakOn\) stopSpeech\(\)/.test(main)],
  ['main.js: Preview speaks a sentence with the selected voice name through speakReply', /speakReply\(\(callMaster \? "Greetings, master\. This is " : "Hello\. This is "\) \+ [a-z]+\.name \+ "\.", null\)/.test(main)],
  ['main.js: stopSpeech calls stop_speaking and logs a failure', /function stopSpeech\(\) \{[\s\S]{0,200}T\.invoke\("stop_speaking"\)[\s\S]{0,120}console\.error/.test(main)],
  ['main.js: a finished reply is spoken only when it did not fail, has text and the switch is on', /function finish\(failed\) \{[\s\S]{0,1500}if \(!failed && reply && speakOn\) speakReply\(reply, el\)/.test(main)],
  ['main.js: speakReply calls speak and shows the credit under the reply when it was spoken', /function speakReply\(text, host\) \{[\s\S]{0,700}T\.invoke\("speak", \{ text: text \}\)[\s\S]{0,400}r\.spoken[\s\S]{0,300}voice-note[\s\S]{0,200}r\.credit/.test(main)],
  ['main.js: sending a new message clears the orb and cuts off speech that is still playing', /busy = true; clearOrbActivity\(\); stopSpeech\(\);/.test(main)],
  ['main.js: a speak failure is logged and shown on the status line', /console\.error\("speak failed"[\s\S]{0,300}setStatus\("VOICE ERROR/.test(main)],
  ['main.js: the four voice commands are all used', ['list_voices', 'set_voice_choice', '"speak"', 'stop_speaking'].every((s) => main.includes(s))],
  ['main.js: markdown rendering of replies is still there', main.includes('renderMarkdown(p, reply)')],
  ['main.js: still no innerHTML, outerHTML or insertAdjacentHTML', !/innerHTML|outerHTML|insertAdjacentHTML/.test(main)],
  ['styles.css: the voice box and panel', ['.voicebox {', '.voicepanel {', '.vp-row {', '.vp-label {'].every((s) => css.includes(s))],
  ['styles.css: select, preview button, switch, credit line and the note under replies', ['.vp-select {', '.vp-preview {', '.vp-switch {', '.vp-credit {', '.voice-note {'].every((s) => css.includes(s))],
  ['package.json: check:voice-ui and check:voice-wiring scripts', pkg.scripts['check:voice-ui'] === 'node scripts/check-voice-ui.mjs' && pkg.scripts['check:voice-wiring'] === 'node scripts/check-voice-wiring.mjs'],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
