import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

let m;
try {
  const src = readFileSync('src/markdown.js', 'utf8');
  m = await import('../src/markdown.js'); // by path: it imports other files of src/
} catch (e) {
  console.log('FAIL could not load src/markdown.js: ' + e.message);
  process.exit(1);
}

const t = (f) => { try { return f(); } catch (e) { return false; } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const P = m.parseMarkdown;
const tx = (v) => ({ t: 'text', v });
// How long the slow link inputs may take: the fastest of three runs, in processor time of this process. Wall time on a
// busy machine also counts the wait for a free core, which made the 1.5 second guard fail on a loaded Linux box (p145).
const cpuMs = () => { const u = process.cpuUsage(); return (u.user + u.system) / 1000; };
const fastest = (run, clock = cpuMs) => Math.min(...[1, 2, 3].map(() => { const t0 = clock(); run(); return clock() - t0; }));
// Parses in its own process, so a parser that never returns fails its check instead of hanging the whole run.
const parsedApart = (text) => {
  const code = "import(require('node:url').pathToFileURL('src/markdown.js').href).then((m) => process.stdout.write(JSON.stringify(m.parseMarkdown(JSON.parse(process.argv[1])))));";
  const r = spawnSync(process.execPath, ['--max-old-space-size=128', '-e', code, JSON.stringify(text)], { timeout: 10000, encoding: 'utf8' });
  return r.status === 0 ? JSON.parse(r.stdout) : null;
};
// A pretend clock and a run that takes the next of the given times, so the guard itself can be tested without waiting.
const pretend = (times) => { let now = 0, n = 0; return { run: () => { now += times[n++]; }, clock: () => now, runs: () => n }; };
const checks = [
  ['the timing guard takes the fastest of three runs, so one interrupted run does not fail it', t(() => { const f = pretend([4000, 900, 800]); return fastest(f.run, f.clock) === 800 && f.runs() === 3; })],
  ['the timing guard still reports a parser that is slow on every run', t(() => { const f = pretend([4000, 3000, 5000]); return fastest(f.run, f.clock) >= 1500; })],
  ['the timing guard counts processor time, not time spent waiting for a turn', t(() => { const cell = new Int32Array(new SharedArrayBuffer(4)); return fastest(() => Atomics.wait(cell, 0, 0, 200)) < 100; })],
  ['the timing guard counts the time the code itself spends computing', t(() => fastest(() => { const end = Date.now() + 300; let x = 0; while (Date.now() < end) for (let i = 0; i < 1e6; i++) x = (x + i) % 7; }) >= 50)],
  ['no timing guard in this file reads the wall clock around a run', !/Date\.now\(\)\s*-/.test(readFileSync(new URL(import.meta.url), 'utf8'))],
  ['empty input gives no blocks', t(() => P('').length === 0)],
  ['plain text is one paragraph', t(() => same(P('hello'), [{ type: 'p', inline: [tx('hello')] }]))],
  ['a blank line splits paragraphs', t(() => { const b = P('a\n\nb'); return b.length === 2 && b[0].type === 'p' && b[1].type === 'p'; })],
  ['bold keeps its content as children', t(() => same(P('x **y** z')[0].inline, [tx('x '), { t: 'b', kids: [tx('y')] }, tx(' z')]))],
  ['italic with single asterisks', t(() => same(P('*Mechanism:* EDRs')[0].inline, [{ t: 'i', kids: [tx('Mechanism:')] }, tx(' EDRs')]))],
  ['code inside bold is code, not literal backticks', t(() => same(P('**User-mode `ntdll.dll` Inline Hooks**')[0].inline, [{ t: 'b', kids: [tx('User-mode '), { t: 'code', v: 'ntdll.dll' }, tx(' Inline Hooks')] }]))],
  ['italic inside bold', t(() => same(P('**a *b* c**')[0].inline, [{ t: 'b', kids: [tx('a '), { t: 'i', kids: [tx('b')] }, tx(' c')] }]))],
  ['asterisks with spaces around them stay text', t(() => same(P('2 * 3 * 4')[0].inline, [tx('2 * 3 * 4')]))],
  ['an unclosed single asterisk stays literal (streaming)', t(() => same(P('*Mech')[0].inline, [tx('*Mech')]) && same(P('a *b')[0].inline, [tx('a *b')]))],
  ['a star glued to letters or digits is not italic (2*3*4, a*b*c stay text)', t(() => same(P('2*3*4')[0].inline, [tx('2*3*4')]) && same(P('a*b*c')[0].inline, [tx('a*b*c')]))],
  ['a long run of unmatched stars parses in under 1.5 seconds (the reply is re-rendered on every streamed chunk)', t(() => fastest(() => { P('*a '.repeat(20000)); P('**a '.repeat(20000)); }) < 1500)],
  ['underscores are not italic (snake_case_name stays text)', t(() => same(P('snake_case_name')[0].inline, [tx('snake_case_name')]))],
  ['a bullet line whose text starts with italic is a list item with an italic label', t(() => { const b = P('* *Mechanism:* EDRs'); return b.length === 1 && b[0].type === 'ul' && same(b[0].items[0], [{ t: 'i', kids: [tx('Mechanism:')] }, tx(' EDRs')]); })],
  ['--- is a horizontal rule', t(() => same(P('---'), [{ type: 'hr' }]))],
  ['*** and ___ are horizontal rules too', t(() => same(P('***'), [{ type: 'hr' }]) && same(P('___'), [{ type: 'hr' }]))],
  ['a rule between paragraphs splits them into p, hr, p', t(() => same(P('a\n\n---\n\nb').map((b) => b.type), ['p', 'hr', 'p']))],
  ['a rule right under a paragraph line ends the paragraph', t(() => same(P('a\n---').map((b) => b.type), ['p', 'hr']))],
  ['two dashes are not a rule', t(() => same(P('--').map((b) => b.type), ['p']))],
  ['an ordered list remembers the number it starts at', t(() => P('2. a\n3. b')[0].start === 2 && P('1. a')[0].start === 1)],
  ['numbering continues across bullets between numbered items (1,2,3 source)', t(() => { const b = P('1. A\n* x\n2. B\n* y\n3. C'); return same(b.map((x) => x.type), ['ol', 'ul', 'ol', 'ul', 'ol']) && same(b.filter((x) => x.type === 'ol').map((x) => x.start), [1, 2, 3]); })],
  ['numbering continues even when every source line says 1.', t(() => { const b = P('1. A\n* x\n1. B\n* y\n1. C'); return same(b.filter((x) => x.type === 'ol').map((x) => x.start), [1, 2, 3]); })],
  ['a numbered list after a paragraph starts again at its own number', t(() => { const b = P('1. a\n\ntext\n\n1. b'); return same(b.filter((x) => x.type === 'ol').map((x) => x.start), [1, 1]); })],
  ['inline code', t(() => same(P('use `npm test` now')[0].inline, [tx('use '), { t: 'code', v: 'npm test' }, tx(' now')]))],
  ['asterisks inside inline code are not bold', t(() => same(P('`**x**`')[0].inline, [{ t: 'code', v: '**x**' }]))],
  ['an unclosed ** stays literal text (streaming)', t(() => same(P('**abc')[0].inline, [tx('**abc')]))],
  ['heading', t(() => same(P('## Title'), [{ type: 'h', level: 2, inline: [tx('Title')] }]))],
  ['bullet list', t(() => { const b = P('- one\n- two'); return b.length === 1 && b[0].type === 'ul' && b[0].items.length === 2 && same(b[0].items[1], [tx('two')]); })],
  ['ordered list', t(() => { const b = P('1. a\n2. b'); return b.length === 1 && b[0].type === 'ol' && b[0].items.length === 2 && same(b[0].items[0], [tx('a')]); })],
  ['fenced code keeps its text exactly, including a blank line', t(() => same(P('```js\nlet a = 1;\n\nlet b = 2;\n```'), [{ type: 'code', lang: 'js', text: 'let a = 1;\n\nlet b = 2;' }]))],
  ['an unterminated fence (streaming) is still a code block', t(() => same(P('```\nabc'), [{ type: 'code', lang: '', text: 'abc' }]))],
  ['raw html stays plain text', t(() => same(P('<script>alert(1)</script>')[0].inline, [tx('<script>alert(1)</script>')]))],
  ['an https link becomes a link', t(() => same(P('[a](https://x.com)')[0].inline, [{ t: 'a', v: 'a', href: 'https://x.com' }]))],
  ['a javascript: link stays plain text', t(() => { const i = P('[a](javascript:alert(1))')[0].inline; return i.every((n) => n.t === 'text') && i.map((n) => n.v).join('') === '[a](javascript:alert(1))'; })],
  ['a link address with parentheses keeps its closing one (Wikipedia style)', t(() => same(P('[w](https://en.wikipedia.org/wiki/Rust_(language))')[0].inline, [{ t: 'a', v: 'w', href: 'https://en.wikipedia.org/wiki/Rust_(language)' }]))],
  ['nested parentheses in a link address are kept', t(() => P('[a](https://x.com/a_(b_(c)))')[0].inline[0].href === 'https://x.com/a_(b_(c))')],
  ['a link inside brackets of a sentence does not swallow the sentence bracket', t(() => same(P('(see [a](https://x.com))')[0].inline, [tx('(see '), { t: 'a', v: 'a', href: 'https://x.com' }, tx(')')]))],
  ['an address whose parenthesis never closes stays plain text', t(() => same(P('[a](https://x.com/a(b)')[0].inline, [tx('[a](https://x.com/a(b)')]))],
  ['a citation like [1] before a link stays text and is not part of the link label', t(() => same(P('see [1] and [docs](https://x.com)')[0].inline, [tx('see [1] and '), { t: 'a', v: 'docs', href: 'https://x.com' }]))],
  ['brackets that pair up inside a link label stay in the label', t(() => same(P('[arr[0] docs](https://x.com)')[0].inline, [{ t: 'a', v: 'arr[0] docs', href: 'https://x.com' }]))],
  ['a stray [ before a link stays text', t(() => same(P('a [b [c](https://x.com)')[0].inline, [tx('a [b '), { t: 'a', v: 'c', href: 'https://x.com' }]))],
  ['an address the browser cannot read stays plain text', t(() => same(P('[a](https://[)')[0].inline, [tx('[a](https://[)')]))],
  ['a long run of unfinished links parses in under 1.5 seconds', t(() => fastest(() => { P('[a]('.repeat(20000)); P('['.repeat(60000) + '](https://x.com)'); P('[a](https://x.com/' + '('.repeat(60000)); }) < 1500)],
  // p254: tables, quotes and lists inside lists
  ['p254: a table: a header row, a rule of dashes, then rows', t(() => same(P('| A | B |\n|---|---|\n| 1 | 2 |'), [{ type: 'table', align: ['', ''], head: [[tx('A')], [tx('B')]], rows: [[[tx('1')], [tx('2')]]] }]))],
  ['p254: the outer pipes may be left out', t(() => { const b = P('A | B\n--|--\n1 | 2\n3 | 4'); return b.length === 1 && b[0].type === 'table' && b[0].rows.length === 2; })],
  ['p254: colons in the rule line set the alignment', t(() => same(P('|a|b|c|d|\n|:--|:-:|--:|---|')[0].align, ['l', 'c', 'r', '']))],
  ['p254: cells keep their marks', t(() => { const r = P('|a|b|\n|-|-|\n|**x**|`y`|')[0].rows[0]; return same(r, [[{ t: 'b', kids: [tx('x')] }], [{ t: 'code', v: 'y' }]]); })],
  ['p254: an escaped pipe, and a pipe inside code, stay in their cell', t(() => { const r = P('|a|b|\n|-|-|\n|x \\| y|`p || q`|')[0].rows[0]; return same(r, [[tx('x | y')], [{ t: 'code', v: 'p || q' }]]); })],
  ['p254: a short row is filled with empty cells and a long one is cut', t(() => { const r = P('|a|b|\n|-|-|\n|1|\n|1|2|3|')[0].rows; return r[0].length === 2 && r[0][1].length === 0 && r[1].length === 2; })],
  ['p254: the table ends at a blank line or a line with no pipe', t(() => same(P('|a|b|\n|-|-|\n|1|2|\nafter').map((b) => b.type), ['table', 'p']) && same(P('|a|b|\n|-|-|\n\n|x|').map((b) => b.type), ['table', 'p']))],
  ['p254: a table right under a line of text ends that paragraph', t(() => same(P('Here:\n|a|b|\n|-|-|').map((b) => b.type), ['p', 'table']))],
  ['p254: a rule line with another number of cells is no table', t(() => same(P('|a|b|\n|---|').map((b) => b.type), ['p']))],
  ['p254: a header on its own (still streaming) is a paragraph', t(() => same(P('| A | B |').map((b) => b.type), ['p']))],
  ['p254: dashes without a pipe are still a rule, and a list item with pipes is still a list', t(() => same(P('a | b\n---').map((b) => b.type), ['p', 'hr']) && P('- a | b\n|---|---|')[0].type === 'ul')],
  ['p254: a table inside a code fence stays code', t(() => same(P('```\n|a|b|\n|-|-|\n```').map((b) => b.type), ['code']))],
  ['p254: a table wider than 50 columns stays text, so short rows cannot multiply the work', t(() => P('|a'.repeat(51) + '|\n' + '|-'.repeat(51) + '|')[0].type === 'p' && P('|a'.repeat(50) + '|\n' + '|-'.repeat(50) + '|')[0].type === 'table')],
  ['p254: huge tables, rule lines and unmatched backticks parse in under 1.5 seconds', t(() => fastest(() => { P('|a|b|\n|-|-|\n' + '|`x|\n'.repeat(20000)); P('a|b\n|-' + ' '.repeat(60000) + 'x'); P('|' + '`|'.repeat(30000) + '\n|-|'); P('|a'.repeat(50) + '|\n' + '|-'.repeat(50) + '|\n' + '|\n'.repeat(20000)); }) < 1500)],
  ['p254: lines that start with > are a quote, with blocks inside', t(() => same(P('> a\n> b'), [{ type: 'quote', blocks: [{ type: 'p', inline: [tx('a\nb')] }] }]) && same(P('>a\n>\n> - x\n\nz').map((b) => b.type), ['quote', 'p']) && same(P('> a\n> - x')[0].blocks.map((b) => b.type), ['p', 'ul']))],
  ['p254: a > in the middle of a line is no quote', t(() => same(P('a > b\n->').map((b) => b.type), ['p']))],
  ['p254: quotes inside quotes stop nesting after six and do not overflow', t(() => { let b = P('>'.repeat(100000) + ' x')[0], n = 0; while (b && b.type === 'quote') { n++; b = b.blocks[0]; } return n === 6 && b.type === 'p'; })],
  ['p254: indented items are a list inside the item above', t(() => { const b = P('- a\n  - b\n  - c\n- d'); return b.length === 1 && same(b[0].items, [[tx('a')], [tx('d')]]) && same(b[0].sub[0], [{ type: 'ul', items: [[tx('b')], [tx('c')]] }]) && !b[0].sub[1]; })],
  ['p254: bullets under a numbered item do not restart the numbers', t(() => { const b = P('1. First\n   * sub\n2. Second'); return b.length === 1 && b[0].type === 'ol' && b[0].items.length === 2 && b[0].sub[0][0].type === 'ul'; })],
  ['p254: numbers under a bullet keep their own start', t(() => { const s = P('- a\n  3. x\n  4. y')[0].sub[0][0]; return s.type === 'ol' && s.start === 3 && s.items.length === 2; })],
  ['p254: a third level nests again', t(() => P('- a\n  - b\n    - c')[0].sub[0][0].sub[0][0].items[0][0].v === 'c')],
  ['p254: one space of indent is the same list, and a flat list has no sub', t(() => { const b = P('- a\n - b')[0]; return b.items.length === 2 && b.sub === undefined; })],
  ['p254: a thousand levels stop nesting after six, keep every item and do not overflow', t(() => { const text = Array.from({ length: 1000 }, (_, i) => ' '.repeat(2 * i) + '- x' + i).join('\n'); let count = 0, depth = 0; const go = (b, d) => { depth = Math.max(depth, d); count += b.items.length; (b.sub || []).forEach((s) => (s || []).forEach((c) => go(c, d + 1))); }; P(text).forEach((b) => go(b, 1)); return count === 1000 && depth === 6; })],
  // p256: U+2028 and U+2029 are line ends to a regular expression's "." but not to the line split, so a list line that
  // held one was never taken and the parser went round for ever (the window froze, again on every reopening of the chat).
  ['p256: a bullet line holding U+2028 is parsed, with the character kept', t(() => same(parsedApart('- a\u2028b'), [{ type: 'ul', items: [[tx('a\u2028b')]] }]))],
  ['p256: a numbered line holding U+2029 is parsed, with the character kept', t(() => same(parsedApart('1. a\u2029b'), [{ type: 'ol', items: [[tx('a\u2029b')]], start: 1 }]))],
  ['p256: a heading holding U+2028 is still a heading', t(() => same(parsedApart('## a\u2028b'), [{ type: 'h', level: 2, inline: [tx('a\u2028b')] }]))],
  // p257: code under a list item is indented, and was shown as loose text with its backticks
  ['p257: an indented fence is a code block, and its indent is taken off the code', t(() => same(P('1. Run:\n   ```bash\n   npm i\n     -g x\n   ```\n2. Done').map((b) => b.type), ['ol', 'code', 'ol']) && same(P('1. Run:\n   ```bash\n   npm i\n     -g x\n   ```')[1], { type: 'code', lang: 'bash', text: 'npm i\n  -g x' }))],
  ['p257: a tab or a deeper indent works too, and the number goes on after it', t(() => same(P('- a\n\t```\n\tx\n\t```')[1], { type: 'code', lang: '', text: 'x' }) && P('1. a\n      ```\n      y\n      ```\n2. b')[2].start === 2)],
  ['p257: inside a fence at the margin, an indented fence is still part of the code', t(() => same(P('```\n  ```\nstill code\n```'), [{ type: 'code', lang: '', text: '  ```\nstill code' }]))],
  // p258: a fence as common Markdown reads it. Before, "```c#" stayed text and the words after the block became code.
  ['p258: "```c#" opens a code block, and the words after the block stay words', t(() => same(P('```c#\nvar a;\n```\nAfter.'), [{ type: 'code', lang: 'c#', text: 'var a;' }, { type: 'p', inline: [tx('After.')] }]))],
  ['p258: a fence with more than a language (a title, braces) is a code block, its first word the language', t(() => same(['```python title="a.py"', '```jsx {1,3}', '```jsx{1,3}', '``` {.py}'].map((f) => { const b = P(f + '\nx\n```\nAfter.'); return [b[0].type, b[0].lang, b[0].text, b.length]; }),
    [['code', 'python', 'x', 2], ['code', 'jsx', 'x', 2], ['code', 'jsx', 'x', 2], ['code', '', 'x', 2]]))],
  ['p258: a fence of four backticks holds blocks of three, and ends at four or more', t(() => same(P('````md\n```js\nf()\n```\n`````\nAfter.').map((b) => [b.type, b.lang, b.text]), [['code', 'md', '```js\nf()\n```'], ['p', null, null]].map((x) => x.map((v) => v ?? undefined))))],
  ['p258: backticks closed on the same line are inline text, not a fence', t(() => P('```npm i``` then run.\nMore.').map((b) => b.type).join() === 'p')],
  ['p258: a first word with other characters (here one that reorders text) is not shown as the language', t(() => same(P('```\u202Egpj.exe\nx\n```')[0], { type: 'code', lang: '', text: 'x' }))],
  ['p258: a very long run of backticks parses in under 1.5 seconds', t(() => fastest(() => P('`'.repeat(150000) + 'x`')) < 1500)],
  ['p256: a fence line with very many spaces and then other text parses in under 1.5 seconds', t(() => fastest(() => P('```' + ' '.repeat(150000) + '!')) < 1500)],
  ['p254: a list right under a table is a list, not one more row', t(() => same(P('|a|b|\n|-|-|\n- x | y').map((b) => b.type), ['table', 'ul']))],
  ['p254: a table stops at ten thousand cells and the rest stays text', t(() => { const b = P('|a|b|\n|-|-|\n' + '|1|2|\n'.repeat(6000)); return b[0].rows.length === 5000 && b[1].type === 'p'; })],
  ['p254: inside an item too, numbers go on after bullets', t(() => same(P('- a\n  1. x\n  - y\n  1. z')[0].sub[0].map((b) => [b.type, b.start]), [['ol', 1], ['ul', undefined], ['ol', 2]]))],
  ['p263: a plus starts a bullet too', t(() => same(P('+ a\n+ b'), [{ type: 'ul', items: [[tx('a')], [tx('b')]] }]))],
  ['p263: two tildes strike text through', t(() => same(P('~~old~~ new')[0].inline, [{ t: 's', kids: [tx('old')] }, tx(' new')]) && same(P('~~a **b**~~')[0].inline[0].kids[1].t, 'b'))],
  ['p263: lone, spaced, unclosed and long runs of tildes stay as typed', t(() => ['a ~ b', '~~ spaced ~~', 'open ~~x', '~~~', '~~~~', 'x ~~y ~~z', '~~~x~~', '~~ x~~'].every((s) => same(P(s)[0].inline, [tx(s)])))],
  ['p263: very many tildes parse in under 1.5 seconds', t(() => fastest(() => { P('~~a '.repeat(20000)); P('~'.repeat(60000)); P('~~a~ '.repeat(10000)); }) < 1500)],
  ['p263: a checklist item shows an empty or a ticked box', t(() => same(P('- [ ] a\n- [x] b\n- [X]\n1. c').map((b) => b.type), ['ul', 'ol']) && same(P('- [ ] a\n- [x] b\n- [X]')[0].items, [[tx('\u2610 a')], [tx('\u2611 b')], [tx('\u2611')]]))],
  ['p263: a link or a word in brackets at the start of an item is no box', t(() => same(P('- [x](https://a.co) y')[0].items[0][0].t, 'a') && same(P('- [xy] z')[0].items[0], [tx('[xy] z')]))],
  // p266: inline code between two or more backticks, as common Markdown reads it
  ['p266: code between two or three backticks is code, and may hold a backtick', t(() => same(P('a ```x``` b')[0].inline, [tx('a '), { t: 'code', v: 'x' }, tx(' b')]) && same(P('``a`b``')[0].inline, [{ t: 'code', v: 'a`b' }]) && same(P('`` ` ``')[0].inline, [{ t: 'code', v: '`' }]) && same(P('``a```b``')[0].inline, [{ t: 'code', v: 'a```b' }]) && same(P('a ``  ``')[0].inline[1], { t: 'code', v: '  ' }))],
  ['p266: a run of backticks with no equal run stays as typed, and single backticks work as before', t(() => same(P('x ``foo` y')[0].inline, [tx('x ``foo` y')]) && same(P('``')[0].inline, [tx('``')]) && same(P('b ````a')[0].inline, [tx('b ````a')]) && same(P('`a` `b`')[0].inline, [{ t: 'code', v: 'a' }, tx(' '), { t: 'code', v: 'b' }]))],
  ['p266: very many runs of backticks parse in under 1.5 seconds', t(() => fastest(() => { P('a``'.repeat(1) + 'b```c'.repeat(20000)); P('x``y'.repeat(1) + ' ```````` '.repeat(8000)); P('a' + '`'.repeat(100000)); }) < 1500)],
  // p273: the pipes of a formula belong to their cell
  ['p273: a formula with "|" stays in one table cell', t(() => same(m.splitRow('| $|x|$ | y |'), ['$|x|$', 'y']) && same(m.splitRow('| $P(A|B)$ | $P(A | B)$ |'), ['$P(A|B)$', '$P(A | B)$']) && same(m.splitRow('a | \\(|b|\\) | $$|c|$$'), ['a', '\\(|b|\\)', '$$|c|$$']))],
  ['p273: a heading with such a formula still makes a table, and the formula is shown', t(() => { const b = P('| $|x|$ | sign |\n|---|---|\n| $|-3|$ | + |')[0]; return b.type === 'table' && b.head.length === 2 && b.head[0][0].v === '|x|' && b.rows[0][0][0].v === '|-3|' && b.rows[0].length === 2; })],
  ['p273: money and names in cells are still cut at their pipes', t(() => same(m.splitRow('| $5 | $10 |'), ['$5', '$10']) && same(m.splitRow('| $5|$10 |'), ['$5', '$10']) && same(m.splitRow('| Price ($) | unit_price ($) |'), ['Price ($)', 'unit_price ($)']) && same(m.splitRow('| $HOME | $x_1 |'), ['$HOME', '$x_1']) && same(m.splitRow('| `$|` | b$ |'), ['`$|`', 'b$']))],
  ['p273: "($)" around a name with "_" is not a formula', t(() => same(P('total ($) and unit_price ($)')[0].inline, [tx('total ($) and unit_price ($)')]))],
  ['p273: an absolute value and a conditional probability are formulas, table or not', t(() => ['$|x|$', '$|-3|$', '$P(A|B)$', '$P(A | B)$'].every((s) => P('so ' + s + ' here')[0].inline[1].t === 'math') && ['$|$', '$|| and |$', 'a $(x|y)$ group'].every((s) => same(P(s)[0].inline, [tx(s)])))],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
