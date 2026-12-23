import { readFileSync } from 'node:fs';

let m;
try {
  const src = readFileSync('src/markdown.js', 'utf8');
  m = await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'));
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
  ['a long run of unmatched stars parses in under 1.5 seconds (the reply is re-rendered on every streamed chunk)', t(() => { const t0 = Date.now(); P('*a '.repeat(20000)); P('**a '.repeat(20000)); return Date.now() - t0 < 1500; })],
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
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
