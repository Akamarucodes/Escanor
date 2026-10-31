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
const checks = [
  ['empty input gives no blocks', t(() => P('').length === 0)],
  ['plain text is one paragraph', t(() => same(P('hello'), [{ type: 'p', inline: [tx('hello')] }]))],
  ['a blank line splits paragraphs', t(() => { const b = P('a\n\nb'); return b.length === 2 && b[0].type === 'p' && b[1].type === 'p'; })],
  ['bold', t(() => same(P('x **y** z')[0].inline, [tx('x '), { t: 'b', v: 'y' }, tx(' z')]))],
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
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
