// Chat titles (P219): the tidy title a first message gives at once, the cleaning of the title a model suggests afterwards, and the wiring of that request
// in the desktop app and in the browser version.
import { readFileSync } from 'node:fs';
import { draftTitle, cleanTitle, TITLE_TEXT_CHARS, isSmallTalk, tidyTitle, SHORT_CHAT } from '../src/title.js';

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
check('draft: a file name that starts like a greeting keeps its name', () => all([['hello.c does not compile', 'hello.c does not compile'], ['so.1 library is missing', 'so.1 library is missing'], ['ok.js throws on start', 'ok.js throws on start'], ['Ok. Write the test', 'Write the test'], ['hi,fix this bug', 'Fix this bug']], draftTitle));
check('draft: "help me with ..." is not cut down to what is left of it', () => all([['help me with my resume', 'Help me with my resume'], ['Help me out with this bug', 'Help me out with this bug'], ['help me sort my week', 'Sort my week'], ['help me onboard a new user', 'Onboard a new user']], draftTitle));
check('draft: what the person says about themselves is not turned into an order', () => all([['I need to talk', 'I need to talk'], ['I want to learn Rust', 'I want to learn Rust'], ['I would like you to check this', 'Check this'], ['i need u to fix it now', 'Fix it now']], draftTitle));
check('draft and clean: the joiners that Persian, Hindi and emoji need stay; hidden direction marks still go', () => all([['می\u200cخواهم کتاب', 'می\u200cخواهم کتاب'], ['क्\u200dष कैसे लिखें', 'क्\u200dष कैसे लिखें'], ['family 👨\u200d👩\u200d👧 emoji', 'Family 👨\u200d👩\u200d👧 emoji'], ['\u200csafe\u202E name\u200d', 'Safe name']], draftTitle) && cleanTitle('می\u200cخواهم') === 'می\u200cخواهم' && cleanTitle('\u200d\u200c') === '');
check('draft and clean: a cut never leaves half a character', () => { const a = draftTitle('a'.repeat(29) + '😀 tail'), b = cleanTitle('x'.repeat(39) + '😀😀'); return a === 'a'.repeat(29) + '😀…' && b === 'x'.repeat(39) + '😀…'; });
check('draft: nothing gives nothing', () => draftTitle('') === '' && draftTitle('   ') === '');

check('clean: quotes, a Title: label, markdown and the full stop are taken off', () => all([
  ['"Fix Login Bug."', 'Fix Login Bug'], ['**Title:** Escanor build', 'Escanor build'], ['# DNS basics', 'DNS basics'], ['`write_file` tool help', 'write_file tool help'], ['“Chat titles”.', 'Chat titles'],
], cleanTitle));
check('clean: the first line only; hidden characters out', () => all([['\n  DNS basics\nHere is why', 'DNS basics'], ['Safe\u202E name', 'Safe name']], cleanTitle));
check('clean: an answer instead of a title is refused', () => cleanTitle('Sure, here is a long explanation of how the thing you asked about really works') === '' && cleanTitle('x'.repeat(61)) === '');
check('clean: a long title is cut to 40', () => { const t = cleanTitle('Understanding Asynchronous Programming Patterns Deeply'); return t.length <= 41 && t.endsWith('…'); });
check('clean: nothing, or something that is not text, gives nothing', () => ['', '  ', '""', null, undefined, 42, {}].every((v) => cleanTitle(v) === ''));
check('the text sent for a title stays under the length that counts as a hard task', () => TITLE_TEXT_CHARS === 400);

check('small talk names nothing: greetings, thanks and one word noises in any case and with any punctuation', () => SHORT_CHAT === 'Short chat' &&
  ['hello', "hello'", 'Hello.', 'hi!!', 'Hey there', 'hey Escanor', 'whay', '¿Qué?', 'ok', 'thanks', 'Thank you.', 'good morning', 'Hello, how are you?', 'test'].every((t) => isSmallTalk(t) === true));
check('small talk: a real request is not small talk, and neither is nothing at all', () =>
  ['hello.c does not compile', 'hi, fix my code', 'What character is this', 'help', 'git', 'how are you built', 'I am doing great, thanks for asking me', '', '   ', '...'].every((t) => isSmallTalk(t) === false));
check('tidy: a name made from a greeting is made again from the first real message', () => tidyTitle('Hello.', ['Hello.', 'write a small test file and run it']) === 'Write a small test file and…');
check('tidy: with nothing but small talk the chat is called "Short chat"', () => [["hello'", ["hello'"]], ['whay', ['whay']], ['¿Qué?', ['¿Qué?', 'ok']]].every(([t, asked]) => tidyTitle(t, asked) === 'Short chat'));
check('tidy: a name cut the old way is cut at a word', () => { const q = 'write a small test file and run it'; return tidyTitle(q.slice(0, 30) + '…', [q]) === 'Write a small test file and…'; });
check('tidy: a name the app did not make from the first message is left alone', () =>
  tidyTitle('Weekly Study Plan', ['make a study plan for this week']) === '' && tidyTitle('My notes', ['hello']) === '' && tidyTitle('Hello', ['what is DNS', 'Hello']) === '' && tidyTitle('New chat', []) === '');
check('tidy: a good name, and a second run over a tidied chat, change nothing', () => tidyTitle('What character is this', ['What character is this']) === '' && tidyTitle('Short chat', ['hello']) === '' && tidyTitle('Fix my code', ['hi', 'fix my code']) === '');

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
