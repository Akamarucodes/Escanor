import { readFileSync } from 'node:fs';
import { createDrafts } from '../src/drafts.js';

// Behaviour tests for P244 (src/drafts.js): what is typed in the message box, and the files chosen for it, stay with their own chat.
// The files are kept by the attach controller (tested in check-attach-ctl.mjs); here it is only asked to switch.
const checks = [];
const check = (name, fn) => { try { checks.push([name, fn() === true]); } catch (e) { console.log('     threw: ' + e.message); checks.push([name, false]); } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function setup(typed = '', gone = []) {
  const input = { value: typed }, asked = [], sized = [];
  const d = createDrafts({ input, attach: { switchTo: (id) => asked.push(id) }, resize: () => sized.push(input.value), has: (id) => !gone.includes(id) });
  return { d, input, asked, sized, gone };
}

check('the first chat shown keeps what is already in the box', () => { const s = setup('early words'); s.d.show(1); return s.input.value === 'early words'; });
check('another chat starts with an empty box', () => { const s = setup(); s.d.show(1); s.input.value = 'for one'; s.d.show(2); return s.input.value === ''; });
check('coming back brings the words back, and each chat keeps its own', () => {
  const s = setup(); s.d.show(1); s.input.value = 'for one'; s.d.show(2); s.input.value = 'for two'; s.d.show(1);
  const one = s.input.value; s.d.show(2); return one === 'for one' && s.input.value === 'for two';
});
check('showing the same chat again (every redraw does) changes nothing', () => { const s = setup(); s.d.show(1); s.input.value = 'typing'; s.d.show(1); return s.input.value === 'typing' && same(s.sized, []); });
check('words that were sent or erased do not come back', () => { const s = setup(); s.d.show(1); s.input.value = 'draft'; s.d.show(2); s.d.show(1); s.input.value = ''; s.d.show(2); s.d.show(1); return s.input.value === ''; });
check('the box is sized again after its words are swapped', () => { const s = setup(); s.d.show(1); s.input.value = 'a\nb'; s.d.show(2); s.d.show(1); return same(s.sized, ['', 'a\nb']); });
check('the files are switched with the words, once for each change of chat', () => { const s = setup(); s.d.show(1); s.d.show(1); s.d.show(2); s.d.show(1); return same(s.asked, [1, 2, 1]); });

// P245: a voice take is turned into text a few seconds after it was spoken. It belongs to the chat that was on screen when it began.
const more = (old) => (old ? old + ' ' : '') + 'spoken';
check('voice text for a chat that is no longer on screen waits there, and the box on screen is not touched', () => {
  const s = setup(); s.d.show(1); s.input.value = 'typed'; const h = s.d.hold(); s.d.show(2); s.input.value = 'two';
  const kept = h.keep(more); const onTwo = s.input.value; s.d.show(1);
  return kept === true && onTwo === 'two' && s.input.value === 'typed spoken';
});
check('with its chat on screen (again) the box is meant', () => {
  const s = setup(); s.d.show(1); const h = s.d.hold(); const here = h.keep(more); s.d.show(2); s.d.show(1);
  return here === false && h.keep(more) === false && s.input.value === '';
});
check('when its chat was deleted the box is meant, so what was said is not lost', () => {
  const s = setup(); s.d.show(1); const h = s.d.hold(); s.gone.push(1); s.d.show(2); return h.keep(more) === false;
});
check('a take that began before any chat was on screen goes to the box', () => { const s = setup(); const h = s.d.hold(); s.d.show(1); return h.keep(more) === false; });

const main = readFileSync('src/main.js', 'utf8');
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
check('main.js builds it from the message box and the attach controller', () => /import \{ createDrafts \} from "\.\/drafts\.js";/.test(main) && /var drafts = createDrafts\(\{ input: \$\("input"\), attach: attachCtl, resize: sizeInput, /.test(main));
check('main.js tells it which chat is on screen where the messages are drawn', () => /tools: msgTools \}\);\s*drafts\.show\(c\.id\);\s*\$\("viewChat"\)/.test(main));
check('a box in the hidden chat view is not sized to nothing', () => /function sizeInput\(\) \{[^}]*"auto";\s*if \(i\.value && i\.scrollHeight\)/.test(main));
check('main.js gives the drafts the chats there are, and the mic its place', () => /var drafts = createDrafts\(\{[^\n]*has: function \(id\) \{ return chatsCtl\.state\(\)\.chats\.some\(function \(c\) \{ return c\.id === id; \}\); \} \}\);/.test(main) && /hold: function \(\) \{ return drafts\.hold\(\); \},/.test(main));
check('the box is sized again when the chat view is shown (a chat that changed behind the Skills map was measured while hidden)', () => /function setView\(v\) \{[\s\S]{0,400}if \(v === "chat"\) sizeInput\(\);/.test(main));
check('package.json lists check:drafts', () => pkg.scripts['check:drafts'] === 'node scripts/check-drafts.mjs');

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
