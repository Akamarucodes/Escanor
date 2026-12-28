import { readFileSync } from 'node:fs';

// Two leftovers from the design mockup must not ship in the real app:
//  1. the "Explain what updater.exe does" starter chip (updater.exe is a Windows file, and Escanor's analysis tool only reads
//     JavaScript/Electron folders on this Mac), and
//  2. the Preview orb group (Idle / Working / Speaking / Tool): its Tool button showed made-up status lines such as
//     "INSPECTING Notes.app BUNDLE..." that no real tool call produced.
// The VOICE Preview button (class vp-preview, in Settings) is a different, real feature and stays.
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const html = read('src/index.html');
const main = read('src/main.js');
const css = read('src/styles.css');
const pkg = read('package.json');
const chips = [...html.matchAll(/<button class="chip" type="button">([^<]*)<\/button>/g)].map((m) => m[1]);

const checks = [
  ['index.html has no updater.exe suggestion', !/updater\.exe/i.test(html)],
  ['index.html still offers exactly three starter chips', chips.length === 3],
  ['index.html offers the chip "What can you do?"', chips.includes('What can you do?')],
  ['index.html no longer offers the made-up chips (Notes search, "a feature like it")', !chips.some((c) => /Notes search|feature like it/i.test(c))],
  ['index.html offers the chip "Analyze an app folder"', chips.includes('Analyze an app folder')],
  ['index.html offers the chip "Write and run a small test"', chips.includes('Write and run a small test')],
  ['index.html: the line under the greeting is one short plain sentence', html.includes('<p>Ask a question, attach a file, or give me an app to analyze.</p>')],
  ['index.html has no orb Preview group (id="preview")', !/id="preview"/.test(html)],
  ['index.html has no Idle/Working/Speaking/Tool orb buttons (data-p)', !/data-p=/.test(html)],
  ['index.html keeps the status line and the orb canvas', /id="status"/.test(html) && /id="orb"/.test(html)],
  ['main.js has no setPreview, stopPreview, previewTimer or toolCycle', !/setPreview|stopPreview|previewTimer|toolCycle/.test(main)],
  ['main.js does not look up #preview buttons', !/#preview/.test(main)],
  ['main.js has no made-up tool status lines (Notes.app BUNDLE)', !/Notes\.app BUNDLE/.test(main)],
  ['main.js has no cancelTake (only the orb Preview buttons used it)', !/cancelTake/.test(main)],
  ['send-ctl.js clears the orb tool and status when a message is sent (clearActivity, which main.js wires to clearOrbActivity; the order is tested in check-send-ctl.mjs)', /o\.clearActivity\(\); o\.stopSpeech\(\); o\.cancelMic\(\);/.test(read('src/send-ctl.js')) && /clearActivity: clearOrbActivity,/.test(main)],
  ['main.js hands the mic controller clearOrbActivity and stopSpeech (the controller clears the orb, then stops speech, when a take starts: check-mic-ctl.mjs)', /createMicController\(\{[\s\S]{0,1200}clearActivity: clearOrbActivity,\s*stopSpeech: stopSpeech,/.test(main)],
  ['main.js defines clearOrbActivity as orb.clearTool plus an empty status', /function clearOrbActivity\(\) \{\s*orb\.clearTool\(performance\.now\(\)\); setStatus\(""\);\s*\}/.test(main)],
  ['main.js hands the run the shared orb state, the status line and the orb (the run sets the speaking state for a streamed reply: check-run-ctl.mjs)', /world: world, setStatus: setStatus, orb: orb,/.test(main)],
  ['main.js keeps the voice Preview button handler (vp-preview)', /vp-preview/.test(main)],
  ['styles.css has no .preview group rules', !/(^|\n)\s*\.preview[\s{.\[]/.test(css)],
  ['styles.css keeps the voice .vp-preview rules', /\.vp-preview \{/.test(css)],
  ['package.json lists this check as check:ui-cleanup', /"check:ui-cleanup":\s*"node scripts\/check-ui-cleanup\.mjs"/.test(pkg)],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
