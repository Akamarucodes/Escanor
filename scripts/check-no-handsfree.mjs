import { existsSync, readFileSync, readdirSync } from 'node:fs';

// The hands-free (headphones) button was removed in P144: Live mode covers talking without clicks. Nothing of it may stay
// in the window, the code, the documents or the package scripts. The mic button, Live and Send stay where they were.
const at = (p) => new URL('../' + p, import.meta.url);
const read = (p) => readFileSync(at(p), 'utf8');
const html = read('src/index.html');
const composer = (html.match(/<form class="composer"[\s\S]*?<\/form>/) || [''])[0];
const code = ['src', 'web'].flatMap((dir) => readdirSync(at(dir)).filter((n) => /\.(js|mjs|html|css)$/.test(n)).map((n) => dir + '/' + n));
const naming = code.filter((f) => /hands.?free/i.test(read(f)));
const documents = ['README.md', 'SECURITY.md', 'docs/ON-DEVICE-CHECKS.md'].filter((f) => /hands.?free|headphones button|\(hands/i.test(read(f)));
const unreleased = (read('CHANGELOG.md').split(/^## /m).find((s) => s.startsWith('Unreleased')) || '');
const released = (read('CHANGELOG.md').split(/^## /m).find((s) => s.startsWith('0.4.0 - ')) || '');
const scripts = Object.keys(JSON.parse(read('package.json')).scripts);
const order = ['id="attach"', 'id="input"', 'id="mic"', 'id="live"', 'id="stop"', 'id="send"'].map((id) => composer.indexOf(id));

const checks = [
  ['src/handsfree-ctl.js is gone', !existsSync(at('src/handsfree-ctl.js'))],
  ['index.html has no hands-free button', composer.length > 0 && !/id="handsfree"/.test(html) && !/hands.?free/i.test(html)],
  ['the composer still holds attach, the message box, mic, Live, Stop and Send, in that order', order.every((n, i) => n >= 0 && (i === 0 || n > order[i - 1]))],
  ['no file of the window or of the browser version names hands-free', code.length > 20 && naming.length === 0, naming.join(', ')],
  ['what only hands-free used is gone too: the mic controller no longer reports takes and the voice controller has no isQuiet', !/\btaken\b\s*[:(]|o\.taken/.test(read('src/mic-ctl.js')) && !/isQuiet|\.quiet\b/.test(read('src/voice-ctl.js'))],
  ['README, SECURITY.md and docs/ON-DEVICE-CHECKS.md no longer describe it', documents.length === 0, documents.join(', ')],
  ['CHANGELOG does not list it, in Unreleased or in 0.4.0: it was added and removed between two releases', unreleased.length > 0 && released.length > 0 && !/hands.?free/i.test(unreleased + released)],
  ['package.json runs this check and no hands-free check', scripts.includes('check:no-handsfree') && !scripts.some((s) => /^check:handsfree/.test(s))],
];

let failed = 0;
for (const [name, ok, extra] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name + (!ok && extra ? ' (' + extra + ')' : '')); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
