import { readFileSync } from 'node:fs';

let m, src;
try {
  src = readFileSync('src/markdown.js', 'utf8');
  m = await import('../src/markdown.js'); // by path: it imports other files of src/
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
      get lastChild() { return this.children[this.children.length - 1] || null; },
      removeChild(c) { this.children.splice(this.children.indexOf(c), 1); return c; },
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
  ['fenced code becomes pre > code with the exact text', t(() => { const pre = all(R(FENCE + 'js\nlet a = 1;\n\nlet b = 2;\n' + FENCE)).find((n) => n.tag === 'pre'); return !!pre && pre.children[0].tag === 'code' && pre.children[0].textContent === 'let a = 1;\n\nlet b = 2;'; })],
  ['raw html makes no script element and stays visible as text', t(() => { const s = '<script>alert(1)</script>'; const b = R(s); return !all(b).some((n) => n.tag === 'script') && b.textContent === s; })],
  ['an https link becomes an a with href and noopener', t(() => { const a = all(R('[a](https://x.com)')).find((n) => n.tag === 'a'); return !!a && a.attrs.href === 'https://x.com' && /noopener/.test(a.attrs.rel || '') && a.textContent === 'a'; })],
  ['a javascript: link makes no a element and stays visible as text', t(() => { const s = '[a](javascript:alert(1))'; const b = R(s); return !all(b).some((n) => n.tag === 'a') && b.textContent === s; })],
  ['p267: a finished block stays the same element while the reply grows, so a long reply is not laid out again', t(() => { const doc = makeDoc(), box = doc.createElement('div'), head = 'a\n\n' + FENCE + 'js\nlet x = 1;\n' + FENCE + '\n\nb';
    m.renderMarkdown(box, head, doc); const was = box.children.slice(); m.renderMarkdown(box, head + ' more\n\nc', doc);
    return box.children.length === 4 && box.children[0] === was[0] && box.children[1] === was[1] && box.children[2] !== was[2] && box.children[2].textContent === 'b more' && box.children[3].textContent === 'c'; })],
  ['p267: a block that changed is built again with all after it, and blocks that are gone are removed', t(() => { const doc = makeDoc(), box = doc.createElement('div');
    m.renderMarkdown(box, 'a\n\nb\n\nc', doc); const was = box.children.slice(); m.renderMarkdown(box, 'a\n\nB', doc);
    const two = box.children.length === 2 && box.children[0] === was[0] && box.textContent === 'aB'; m.renderMarkdown(box, 'z\n\nB', doc);
    return two && box.textContent === 'zB' && box.children.length === 2; })],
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
  // p230: a Copy button on every code block
  ['every code block gets a Copy button of its own, a real button with a name; inline code and an empty block get none', t(() => {
    const b = all(R('use `x`\n\n' + FENCE + 'js\na\n' + FENCE + '\n\n' + FENCE + '\nb\n' + FENCE + '\n\n' + FENCE + '\n' + FENCE)).filter((n) => n.tag === 'button');
    return b.length === 2 && b.every((n) => n.className === 'md-copy md-code-copy' && n.attrs.type === 'button' && n.textContent === 'Copy') && b[0].attrs['aria-label'] === 'Copy js code' && b[1].attrs['aria-label'] === 'Copy code';
  })],
  ['the button holds the code exactly: tabs, spaces at the ends of lines, blank lines, markup characters', t(() => {
    const code = '\tif (a < b && c > "d") {  \n\n    **not bold** [x](https://x.com)\n\t}  ';
    const box = R(FENCE + 'c\n' + code + '\n' + FENCE);
    return all(box).find((n) => n.tag === 'button').attrs['data-code'] === code && all(box).find((n) => n.tag === 'code').textContent === code && !all(box).some((n) => n.className === 'md-code-note');
  })],
  ['hidden and direction characters are marked on screen, a note says so, and the button still holds the original', t(() => {
    const code = 'if (x != "a\u202e\u2066// check\u2069\u2066") {\u200b}\u{e0041}\u0007';
    const box = R(FENCE + '\n' + code + '\n' + FENCE);
    const drawn = all(box).find((n) => n.tag === 'code').textContent, note = all(box).find((n) => n.className === 'md-code-note'), button = all(box).find((n) => n.tag === 'button');
    return drawn === 'if (x != "a<U+202E><U+2066>// check<U+2069><U+2066>") {<U+200B>}<U+E0041><U+0007>' && all(box).filter((n) => n.className === 'md-hidden').length === 7
      && !!note && /<U\+XXXX>/.test(note.textContent) && /Copy/.test(note.textContent) && button.attrs['data-code'] === code && /hidden characters/.test(button.attrs['aria-label']);
  })],
  ['tabs and line breaks are not marked', t(() => !all(R(FENCE + '\na\tb\nc\n' + FENCE)).some((n) => n.className === 'md-hidden'))],
  ['the characters marked are the ones the Allow cards mark (tools-ui.js HIDDEN, which is held to sandbox.rs)', t(() => {
    const line = (file) => readFileSync(file, 'utf8').split('\n').find((l) => l.startsWith('var HIDDEN = '));
    return !!line('src/tools-ui.js') && line('src/markdown.js') === line('src/tools-ui.js');
  })],
  ['p254: a table is drawn as a table in a box that can scroll sideways', t(() => { const w = R('|a|b|\n|-|-|\n|1|2|').children[0]; const tb = w.children[0]; return w.tag === 'div' && w.className === 'md-table' && tb.tag === 'table' && same(tags(tb), ['thead', 'tbody']) && same(tags(tb.children[0].children[0]), ['th', 'th']) && same(tags(tb.children[1].children[0]), ['td', 'td']) && tb.children[1].textContent === '12' && tb.children[0].children[0].children[0].attrs.scope === 'col'; })],
  ['p254: aligned columns carry a class on the heading and the cells', t(() => { const n = all(R('|a|b|c|\n|:-|:-:|-:|\n|1|2|3|')).filter((x) => x.tag === 'th' || x.tag === 'td'); return same(n.map((x) => x.className || ''), ['al-l', 'al-c', 'al-r', 'al-l', 'al-c', 'al-r']); })],
  ['p254: a table with no rows has no tbody', t(() => same(tags(R('|a|b|\n|-|-|').children[0].children[0]), ['thead']))],
  ['p254: markup in a cell stays text', t(() => { const b = R('|a|\n|-|\n|<img src=x>|'); return !all(b).some((n) => n.tag === 'img') && b.textContent.includes('<img src=x>'); })],
  ['p254: a quote is a blockquote holding its blocks', t(() => { const q = R('> a\n> - b').children[0]; return q.tag === 'blockquote' && same(tags(q), ['p', 'ul']); })],
  ['p254: a list inside an item is drawn inside that li', t(() => { const u = R('- a\n  - b\n- c').children[0]; return same(tags(u), ['li', 'li']) && same(tags(u.children[0]), ['#text', 'ul']) && u.children[0].children[1].textContent === 'b'; })],
  ['p258: the box around a table can be reached and scrolled with the keyboard, and has a name', t(() => { const w = R('|a|b|\n|-|-|\n|1|2|').children[0]; return w.attrs.tabindex === '0' && w.attrs.role === 'group' && w.attrs['aria-label'] === 'Table'; })],
  ['p254: the style sheet draws tables and quotes', t(() => { const css = readFileSync('src/styles.css', 'utf8'); return /\.md \.md-table \{[^}]*overflow-x: auto/.test(css) && /\.md blockquote \{[^}]*border-left:/.test(css) && /\.md \.al-r \{ text-align: right; \}/.test(css); })],
  ['p254: a wide table scrolls instead of breaking its words apart', t(() => /\.md th, \.md td \{[^}]*overflow-wrap: break-word/.test(readFileSync('src/styles.css', 'utf8')))],
  ['p263: struck text becomes del', t(() => { const p = R('a ~~b~~').children[0]; return same(tags(p), ['#text', 'del']) && p.children[1].textContent === 'b'; })],
  ['p263: a checklist item has its box in place of the bullet', t(() => { const u = R('- [ ] a\n- b\n\n1. [x] c'); return u.children[0].children[0].className === 'md-task' && (u.children[0].children[1].className || '') === '' && (u.children[1].children[0].className || '') === '' && /\.md ul > li\.md-task \{[^}]*list-style: none/.test(readFileSync('src/styles.css', 'utf8')); })],
  // p266: colour in code blocks
  ['p266: a code block with a language it knows has coloured parts, and the text and the Copy button are the code itself', t(() => {
    const code = 'const a = "<b>"; // x', box = R(FENCE + 'js\n' + code + '\n' + FENCE), c = all(box).find((n) => n.tag === 'code');
    const kinds = c.children.filter((n) => n.tag === 'span').map((n) => n.className);
    return same(kinds, ['tk-k', 'tk-s', 'tk-c']) && c.textContent === code && all(box).find((n) => n.tag === 'button').attrs['data-code'] === code && !all(box).some((n) => n.tag === 'b');
  })],
  ['p266: a code block with no language or an unknown one is plain', t(() => ['', 'text', 'mermaid'].every((l) => !all(R(FENCE + l + '\nconst a = 1\n' + FENCE)).some((n) => n.tag === 'span' && /^tk-/.test(n.className))))],
  ['p266: a block with hidden characters is not coloured, so its marks stay plain to see', t(() => { const n = all(R(FENCE + 'js\nconst a = "\u202e"\n' + FENCE)); return n.some((x) => x.className === 'md-hidden') && !n.some((x) => /^tk-/.test(x.className)); })],
  ['p266: a code block can be reached and scrolled with the keyboard, and has a name', t(() => { const p = all(R(FENCE + 'js\na\n' + FENCE + '\n' + FENCE + '\nb\n' + FENCE)).filter((n) => n.tag === 'pre'); return p.every((n) => n.attrs.tabindex === '0' && n.attrs.role === 'group') && same(p.map((n) => n.attrs['aria-label']), ['js code', 'Code']); })],
  ['p266: the style sheet colours the four kinds', t(() => { const css = readFileSync('src/styles.css', 'utf8'); return ['c', 's', 'n', 'k'].every((k) => new RegExp('\\.md \\.tk-' + k + ' \\{[^}]*color:').test(css)); })],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
