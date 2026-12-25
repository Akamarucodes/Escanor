import { readFileSync } from 'node:fs';

let m, src;
try {
  src = readFileSync('src/markdown.js', 'utf8');
  m = await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'));
} catch (e) {
  console.log('FAIL could not load src/markdown.js: ' + e.message);
  process.exit(1);
}

function makeDoc() {
  function el(tag) {
    return {
      tag, children: [], attrs: {}, className: '', _text: '',
      get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); },
      set textContent(v) { this._text = String(v); this.children = []; },
      appendChild(c) { this.children.push(c); return c; },
      setAttribute(k, v) { this.attrs[k] = String(v); },
    };
  }
  return { createElement: el, createTextNode: (s) => ({ tag: '#text', children: [], textContent: String(s) }) };
}

const FENCE = '`'.repeat(3);
const t = (f) => { try { return f(); } catch (e) { return false; } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const tags = (n) => n.children.map((c) => c.tag);
const walk = (n, f) => { f(n); n.children.forEach((c) => walk(c, f)); };
const R = (text) => { const doc = makeDoc(); const box = doc.createElement('div'); m.renderMarkdown(box, text, doc); return box; };
const all = (box) => { const out = []; walk(box, (n) => out.push(n)); return out; };

const checks = [
  ['renderMarkdown is exported', typeof m.renderMarkdown === 'function'],
  ['a paragraph becomes a p', t(() => { const b = R('hello'); return same(tags(b), ['p']) && b.textContent === 'hello'; })],
  ['bold becomes strong', t(() => { const p = R('x **y** z').children[0]; return same(tags(p), ['#text', 'strong', '#text']) && p.children[1].textContent === 'y'; })],
  ['italic becomes em', t(() => { const p = R('x *y* z').children[0]; return same(tags(p), ['#text', 'em', '#text']) && p.children[1].textContent === 'y'; })],
  ['code inside bold becomes strong > code', t(() => { const s = R('**a `b` c**').children[0].children[0]; return s.tag === 'strong' && same(tags(s), ['#text', 'code', '#text']) && s.children[1].textContent === 'b'; })],
  ['--- becomes an hr with no children', t(() => { const b = R('a\n\n---\n\nb'); return same(tags(b), ['p', 'hr', 'p']) && b.children[1].children.length === 0; })],
  ['an ordered list that starts at 3 gets start="3"', t(() => R('3. a\n4. b').children[0].attrs.start === '3')],
  ['an ordered list that starts at 1 has no start attribute', t(() => R('1. a\n2. b').children[0].attrs.start === undefined)],
  ['a second numbered list after bullets continues the numbers (start="2")', t(() => { const b = R('1. A\n* x\n1. B'); return same(tags(b), ['ol', 'ul', 'ol']) && b.children[2].attrs.start === '2'; })],
  ['asterisks in italic text never make an element from the text itself', t(() => { const b = R('*<b>x</b>*'); return !all(b).some((n) => n.tag === 'b') && b.textContent === '<b>x</b>'; })],
  ['inline code becomes code', t(() => { const p = R('use `a` now').children[0]; return same(tags(p), ['#text', 'code', '#text']) && p.children[1].textContent === 'a'; })],
  ['a newline inside a paragraph becomes br', t(() => same(tags(R('a\nb').children[0]), ['#text', 'br', '#text']))],
  ['heading level 2 becomes h3', t(() => same(tags(R('## T')), ['h3']))],
  ['heading level 4 becomes h4', t(() => same(tags(R('#### T')), ['h4']))],
  ['bullet list becomes ul with li items', t(() => { const u = R('- one\n- two').children[0]; return u.tag === 'ul' && same(tags(u), ['li', 'li']) && u.children[1].textContent === 'two'; })],
  ['ordered list becomes ol with li items', t(() => { const o = R('1. a\n2. b').children[0]; return o.tag === 'ol' && same(tags(o), ['li', 'li']) && o.children[0].textContent === 'a'; })],
  ['fenced code becomes pre > code with the exact text', t(() => { const pre = R(FENCE + 'js\nlet a = 1;\n\nlet b = 2;\n' + FENCE).children[0]; return pre.tag === 'pre' && pre.children[0].tag === 'code' && pre.children[0].textContent === 'let a = 1;\n\nlet b = 2;'; })],
  ['raw html makes no script element and stays visible as text', t(() => { const s = '<script>alert(1)</script>'; const b = R(s); return !all(b).some((n) => n.tag === 'script') && b.textContent === s; })],
  ['an https link becomes an a with href and noopener', t(() => { const a = all(R('[a](https://x.com)')).find((n) => n.tag === 'a'); return !!a && a.attrs.href === 'https://x.com' && /noopener/.test(a.attrs.rel || '') && a.textContent === 'a'; })],
  ['a javascript: link makes no a element and stays visible as text', t(() => { const s = '[a](javascript:alert(1))'; const b = R(s); return !all(b).some((n) => n.tag === 'a') && b.textContent === s; })],
  ['rendering twice replaces the old content', t(() => { const doc = makeDoc(); const box = doc.createElement('div'); m.renderMarkdown(box, 'first', doc); m.renderMarkdown(box, 'second', doc); return box.children.length === 1 && box.textContent === 'second'; })],
  ['markdown.js never uses innerHTML, outerHTML or insertAdjacentHTML', !/innerHTML|outerHTML|insertAdjacentHTML/.test(src)],
  ['a link shows its real address after the label', t(() => { const p = R('[docs](https://x.com/a)').children[0]; const u = p.children.find((n) => n.className === 'md-url'); return p.children[0].tag === 'a' && p.children[0].textContent === 'docs' && !!u && u.textContent === 'https://x.com/a' && p.children.indexOf(u) === 1; })],
  ['a link gets a Copy button that holds the address', t(() => { const b = all(R('[docs](https://x.com/a)')).find((n) => n.tag === 'button'); return !!b && b.className === 'md-copy' && b.attrs.type === 'button' && b.attrs['data-url'] === 'https://x.com/a' && b.textContent === 'Copy' && /https:\/\/x\.com\/a/.test(b.attrs['aria-label'] || ''); })],
  ['a label that pretends to be another address still shows where the link goes', t(() => all(R('[https://apple.com](https://evil.example/)')).some((n) => n.className === 'md-url' && n.textContent === 'https://evil.example/'))],
  ['a look-alike host is shown and copied in its punycode form', t(() => { const n = all(R('[a](https://аpple.com)')); return n.some((x) => x.className === 'md-url' && x.textContent === 'https://xn--pple-43d.com/') && n.some((x) => x.tag === 'button' && x.attrs['data-url'] === 'https://xn--pple-43d.com/'); })],
  ['a look-alike address used as its own label still shows the punycode form', t(() => all(R('[https://аpple.com](https://аpple.com)')).some((x) => x.className === 'md-url' && x.textContent === 'https://xn--pple-43d.com/'))],
  ['direction-override characters in an address are shown encoded', t(() => { const u = all(R('[a](https://x.com/‮gpj.exe)')).find((x) => x.className === 'md-url'); return !!u && u.textContent === 'https://x.com/%E2%80%AEgpj.exe'; })],
  ['a label that is already the address is not repeated, and still has Copy', t(() => ['[https://x.com/a](https://x.com/a)', '[https://x.com](https://x.com)'].every((s) => { const n = all(R(s)); return !n.some((x) => x.className === 'md-url') && n.filter((x) => x.tag === 'button').length === 1; }))],
  // unicode-bidi isolate is not enough: past 125 nested direction characters the engine ignores it. A box of its own is ordered afresh.
  ['the shown address is drawn as a box of its own, so direction characters before it cannot reorder it', t(() => { const u = all(R('‮[docs](https://x.com/a)')).find((x) => x.className === 'md-url'); return !!u && /display:\s*inline-block/.test(u.attrs.style || '') && /max-width:\s*100%/.test(u.attrs.style || ''); })],
  ['a label that is the address is drawn as a box of its own too', t(() => { const a = all(R('‮[https://x.com/a](https://x.com/a)')).find((x) => x.tag === 'a'); return !!a && /display:\s*inline-block/.test(a.attrs.style || '') && /overflow-wrap:\s*anywhere/.test(a.attrs.style || ''); })],
  ['any other label stays in the flow of the text', t(() => all(R('[docs](https://x.com/a)')).find((x) => x.tag === 'a').attrs.style === undefined)],
  ['a javascript: link gets no Copy button', t(() => !all(R('[a](javascript:alert(1))')).some((n) => n.tag === 'button'))],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
