// Chat titles (P219): the tidy title a first message gives at once, the cleaning of the title a model suggests afterwards, and the wiring of that request
// in the desktop app and in the browser version.
import { readFileSync } from 'node:fs';
import { draftTitle, cleanTitle, TITLE_TEXT_CHARS } from '../src/title.js';

let failed = 0, ran = 0;
function check(name, fn) {
  ran++;
  let ok = false;
  try { ok = fn() === true; } catch (e) { console.log('  threw: ' + e.message); }
  if (!ok) { failed++; console.log('FAIL ' + name); }
}
const all = (pairs, f) => pairs.every(([input, want]) => { const got = f(input); if (got !== want) console.log('  ' + JSON.stringify(input) + ' gave ' + JSON.stringify(got)); return got === want; });

check('draft: the polite words before a request are dropped and the first letter is raised', () => all([
  ['can you help me fix the login bug in my app', 'Fix the login bug in my app'],
  ['hey, could you please explain how DNS works?', 'Explain how DNS works'],
  ['i want you to review this plan.', 'Review this plan'],
  ['Please write a tiny test', 'Write a tiny test'],
], draftTitle));
check('draft: a greeting on its own stays, and a file name or code keeps its letters', () => all([['hi', 'hi'], ['main.js is broken', 'main.js is broken'], ['history of Rome', 'History of Rome']], draftTitle));
check('draft: only the first line, spaces folded', () => all([['\n\n  fix   this   thing \nand more text', 'Fix this thing']], draftTitle));
check('draft: at most 30 characters, cut between words when it can be', () => all([
  ['explain the difference between processes and threads', 'Explain the difference between…'],
  ['a'.repeat(31), 'a'.repeat(30) + '…'],
], draftTitle));
check('draft: nothing gives nothing', () => draftTitle('') === '' && draftTitle('   ') === '');

check('clean: quotes, a Title: label, markdown and the full stop are taken off', () => all([
  ['"Fix Login Bug."', 'Fix Login Bug'], ['**Title:** Escanor build', 'Escanor build'], ['# DNS basics', 'DNS basics'], ['`write_file` tool help', 'write_file tool help'], ['“Chat titles”.', 'Chat titles'],
], cleanTitle));
check('clean: the first line only; hidden characters out', () => all([['\n  DNS basics\nHere is why', 'DNS basics'], ['Safe\u202E name', 'Safe name']], cleanTitle));
check('clean: an answer instead of a title is refused', () => cleanTitle('Sure, here is a long explanation of how the thing you asked about really works') === '' && cleanTitle('x'.repeat(61)) === '');
check('clean: a long title is cut to 40', () => { const t = cleanTitle('Understanding Asynchronous Programming Patterns Deeply'); return t.length <= 41 && t.endsWith('…'); });
check('clean: nothing, or something that is not text, gives nothing', () => ['', '  ', '""', null, undefined, 42, {}].every((v) => cleanTitle(v) === ''));
check('the text sent for a title stays under the length that counts as a hard task', () => TITLE_TEXT_CHARS === 400);

const rust = readFileSync(new URL('../src-tauri/src/backend.rs', import.meta.url), 'utf8');
const lib = readFileSync(new URL('../src-tauri/src/lib.rs', import.meta.url), 'utf8');
const web = readFileSync(new URL('../web/chat.js', import.meta.url), 'utf8');
check('lib.rs registers suggest_title', () => /backend::suggest_title,/.test(lib));
check('the browser version asks with the same words as the desktop app', () => {
  const a = rust.match(/const TITLE_PROMPT: &str = "([^"\\]+)";/), b = web.match(/export const TITLE_PROMPT = "([^"\\]+)";/);
  return !!a && !!b && a[1] === b[1];
});

console.log(failed ? `${failed} of ${ran} checks FAILED` : `all ${ran} checks passed`);
process.exit(failed ? 1 : 0);
