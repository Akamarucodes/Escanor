import { readFileSync, existsSync } from 'node:fs';

// Checks the macOS bundle settings that a packaged app needs and `tauri dev` hides:
// the microphone permission text (without it macOS refuses the microphone to a packaged app).
const checks = [];
const add = (name, ok) => checks.push([name, !!ok]);
const read = (p) => { try { return readFileSync(p, 'utf8'); } catch (e) { return ''; } };

const plistPath = 'src-tauri/Info.plist';
const plist = read(plistPath);
const key = plist.match(/<key>NSMicrophoneUsageDescription<\/key>\s*<string>([^<]*)<\/string>/);
const text = key ? key[1].trim() : '';
const conf = (() => { try { return JSON.parse(read('src-tauri/tauri.conf.json')); } catch (e) { return null; } })();
const pkg = JSON.parse(read('package.json') || '{}');

add('src-tauri/Info.plist exists (Tauri merges it into the app bundle)', existsSync(plistPath));
add('Info.plist is an XML property list with a top-level dict', /^<\?xml[^>]*\?>\s*<!DOCTYPE plist[^>]*>\s*<plist version="1\.0">\s*<dict>[\s\S]*<\/dict>\s*<\/plist>\s*$/.test(plist));
add('Info.plist has NSMicrophoneUsageDescription with a string value', key !== null);
add('the microphone text is a full sentence of at least 40 characters', text.length >= 40 && /[.!]$/.test(text));
add('the microphone text says it is used for turning speech into text', /microphone/i.test(text) && /text/i.test(text));
add('the microphone text says it is used when the mic button is clicked, not in the background', /click|button|only when/i.test(text));
add('the microphone text does not use characters that break the XML (& < >)', !/[&<>]/.test(text));
add('tauri.conf.json is valid JSON and keeps the app identifier com.vivekkumar.escanor', conf && conf.identifier === 'com.vivekkumar.escanor');
add('package.json: the check:bundle script', pkg.scripts && pkg.scripts['check:bundle'] === 'node scripts/check-bundle-config.mjs');

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
