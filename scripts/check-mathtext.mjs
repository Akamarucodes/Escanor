// P270: formulas written as LaTeX are shown as ordinary symbols. A formula that cannot be shown faithfully stays as it was written.
import { spawnSync } from 'node:child_process';

let m, md;
try {
  m = await import('../src/mathtext.js');
  md = await import('../src/markdown.js');
} catch (e) {
  console.log('FAIL could not load the modules: ' + e.message);
  process.exit(1);
}

const t = (f) => { try { return f(); } catch (e) { return false; } };
const conv = (src, want) => [`${JSON.stringify(src)} reads ${JSON.stringify(want)}`, t(() => m.mathText(src) === want)];
const kept = (src) => [`${JSON.stringify(src)} is left as written`, t(() => m.mathText(src) === null)];
const inline = (s) => md.parseMarkdown(s)[0].inline;
const maths = (nodes) => nodes.flatMap((n) => (n.t === 'math' ? [n.v] : n.kids ? maths(n.kids) : []));
const shows = (s, ...want) => [`in a reply, ${JSON.stringify(s)} shows ${JSON.stringify(want)}`, t(() => JSON.stringify(maths(inline(s))) === JSON.stringify(want))];
const asText = (s) => [`in a reply, ${JSON.stringify(s)} stays text`, t(() => JSON.stringify(inline(s)) === JSON.stringify([{ t: 'text', v: s }]))];
// Runs apart, so an input that never returns fails its check instead of hanging the run.
const quick = (name, expr) => {
  const code = `import('./src/markdown.js').then((md) => { md.parseMarkdown(${expr}); process.stdout.write('done'); });`;
  const r = spawnSync(process.execPath, ['--max-old-space-size=128', '-e', code], { timeout: 8000, encoding: 'utf8' });
  return [name, r.stdout === 'done'];
};

class El {
  constructor(tag) { this.tag = tag; this.kids = []; this.attrs = {}; this.className = ''; this._text = ''; }
  appendChild(k) { this.kids.push(k); return k; }
  setAttribute(k, v) { this.attrs[k] = v; }
  removeChild(k) { this.kids.splice(this.kids.indexOf(k), 1); return k; }
  get children() { return this.kids.filter((k) => k instanceof El); }
  get lastChild() { return this.kids[this.kids.length - 1] || null; }
  set textContent(v) { this._text = String(v); this.kids = []; }
  get textContent() { return this._text + this.kids.map((k) => k.textContent).join(''); }
}
const doc = { createElement: (tag) => new El(tag), createTextNode: (v) => ({ tag: '#text', textContent: v }) };
const drawn = (s) => { const box = new El('div'); md.renderMarkdown(box, s, doc); return box; };
const find = (el, cls) => [...(String(el.className).split(' ').includes(cls) ? [el] : []), ...(el.kids || []).flatMap((k) => find(k, cls))];

const checks = [
  conv('E = mc^2', 'E = mc²'),
  conv('\\frac{1}{2}mv^2', '(1/2)mv²'),
  conv('v = \\frac{d}{t}', 'v = d/t'),
  conv('\\frac{a+b}{2a}', '(a+b)/(2a)'),
  conv('\\frac{1}{2a}', '1/(2a)'),
  conv('T = 2\\pi\\sqrt{\\frac{l}{g}}', 'T = 2π√(l/g)'),
  conv('x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}', 'x = (-b ± √(b² - 4ac))/(2a)'),
  conv('\\sqrt{2}', '√2'),
  conv('\\sqrt[3]{x}', '∛x'),
  conv('H_2SO_4', 'H₂SO₄'),
  conv('SO_4^{2-}', 'SO₄²⁻'),
  conv('10^{-19} \\text{ C}', '10⁻¹⁹ C'),
  conv('v_{max}', 'vₘₐₓ'),
  conv('E_{K}', 'E_K'),
  conv('e^{i\\theta}', 'e^(iθ)'),
  conv('90^\\circ', '90°'),
  conv('a \\times b \\cdot c \\le d', 'a × b · c ≤ d'),
  conv('N_2 + 3H_2 \\rightleftharpoons 2NH_3', 'N₂ + 3H₂ ⇌ 2NH₃'),
  conv('\\Delta H \\rightarrow 0', 'ΔH → 0'),
  conv('\\sin^2\\theta + \\cos^2 x = 1', 'sin²θ + cos² x = 1'),
  conv('\\vec{F} = m\\vec{a}', 'F⃗ = ma⃗'),
  conv('\\left( \\frac{x}{y} \\right)^2', '(x/y)²'),
  conv('\\mathrm{NaCl}', 'NaCl'),
  conv('50\\%', '50%'),
  conv('\\frac{dy}{dx}', 'dy/dx'),
  conv('\\frac{d^2y}{dx^2}', 'd²y/dx²'),
  conv('a = \\frac{\\Delta v}{\\Delta t}', 'a = Δv/Δt'),
  conv('\\frac{1}{\\sqrt{2}}', '1/√2'),
  conv('\\sqrt{2}x', '√(2)x'),
  conv('\\sqrt{x}^2', '(√x)²'),
  conv('\\frac{a}{b}^2', '(a/b)²'),
  conv('a \\div \\frac{b}{c}', 'a ÷ (b/c)'),
  conv('a/\\frac{b}{c}', 'a/(b/c)'),
  kept('2\\frac{1}{3}'),
  kept('12 \\frac{1}{3}'),
  conv('f \\circ g', 'f ∘ g'),
  conv('f^\\prime(x)', 'f′(x)'),
  conv('\\lim_{x \\to 0} f(x)', 'lim_(x → 0) f(x)'),
  conv('\\log_2 8 = 3', 'log₂ 8 = 3'),
  conv('\\Delta G^\\circ = -nFE^\\circ', 'ΔG° = -nFE°'),
  kept('\\left'),
  kept('x \\right'),
  kept('\\left\\circ }\\}\\left'),
  conv('ab\\sin\\theta', 'ab sin θ'),
  conv('2\\sin\\theta\\cos\\theta', '2 sin θ cos θ'),
  conv('\\int_0^\\infty e^{-x} dx', '∫₀^∞ e⁻ˣ dx'),
  conv('x^\\theta y', 'x^θ y'),
  conv('\\mathrm{C_6H_{12}O_6} + 6O_2', 'C₆H₁₂O₆ + 6O₂'),
  conv('9.8 \\mathrm{m/s}^2', '9.8 m/s²'),
  conv('\\frac{1}{\\mathrm{m\\,s}}', '1/(m s)'),
  conv('2{\\frac{a}{b}}x', '2(a/b)x'),
  conv('\\mathbf{\\frac{a}{b}}x', '(a/b)x'),
  conv('{\\sqrt{2}}x', '√(2)x'),
  kept('\\mathbb{R}'),
  kept('a \\\\ b'),
  kept('\\begin{matrix} a & b \\end{matrix}'),
  kept('\\unknowncommand{x}'),
  kept('\\frac{1}{'),
  kept('a & b'),
  kept('{'.repeat(200) + '}'.repeat(200)),
  kept('{'.repeat(200) + 'x' + '}'.repeat(200)),
  kept('x'.repeat(5000)),
  shows('Energy $E = mc^2$ here', 'E = mc²'),
  shows('so $$F = ma$$ holds', 'F = ma'),
  shows('so \\(v_0\\) is', 'v₀'),
  shows('\\[\nE = h\\nu\n\\]', 'E = hν'),
  shows('$$\n\\frac{a}{b}\n$$', 'a/b'),
  shows('**Mass $m$** and $2$', 'm', '2'),
  ['a display formula whose line starts with a sign is not read as a list', t(() => { const b = md.parseMarkdown('$$\n\\Delta G = \\Delta H\n- T\\Delta S\n$$'); return b.length === 1 && b[0].type === 'p' && maths(b[0].inline)[0] === 'ΔG = ΔH - TΔS'; })],
  ['a formula in a list item and in a table cell is shown', t(() => { const b = md.parseMarkdown('- $x^2$\n\n| a |\n|---|\n| $y^2$ |'); return maths(b[0].items[0])[0] === 'x²' && maths(b[1].rows[0][0])[0] === 'y²'; })],
  asText('It costs $5 and $10 today'),
  asText('I paid $5, now x=$y'),
  asText('set $HOME and $PATH first'),
  asText('the $USD$ column'),
  asText('tag a$x^2$ here'),
  asText('press $ x^2$ now'),
  asText('echo $a_b/$c'),
  asText('a $\\unknowncommand$ b'),
  asText('see \\[1\\] below'),
  asText('still arriving $\\frac{1}{2'),
  ['a formula inside code stays code', t(() => inline('`$x^2$`')[0].t === 'code' && md.parseMarkdown('```\n$x^2$\n```')[0].text === '$x^2$')],
  ['the formula is drawn as text, with what was written as its tooltip', t(() => { const s = find(drawn('$x^2$'), 'md-math')[0]; return s.textContent === 'x²' && s.attrs.title === '$x^2$'; })],
  ['a display formula is drawn on its own line', t(() => find(drawn('$$x^2$$'), 'md-math-block').length === 1 && find(drawn('$x^2$'), 'md-math-block').length === 0)],
  ['a formula that arrives in pieces is raw until it is whole, then shown', t(() => { const box = new El('div'), text = 'Energy\n\n$$E = mc^2$$'; const seen = []; for (let n = 1; n <= text.length; n++) { md.renderMarkdown(box, text.slice(0, n), doc); seen.push(find(box, 'md-math').length); } return seen.slice(0, -1).every((k) => k === 0) && seen[seen.length - 1] === 1 && box.textContent === 'EnergyE = mc²'; })],
  /* p272: a typed sign in a fraction needs its brackets as a written one does */
  conv('\\frac{a−b}{c}', '(a−b)/c'),
  conv('\\frac{a×b}{c}', '(a×b)/c'),
  conv('\\frac{x}{\\mathrm{a−b}}', 'x/(a−b)'),
  /* p272: shell and code names that are not formulas */
  asText('Use $HOME_DIR/${USER} here.'),
  asText('Run $BUILD_DIR/$(uname) now.'),
  asText('In $_SERVER/$_GET arrays'),
  shows('the term $x_1$(see below)', 'x₁'),
  ['a stray "$$" line does not take in the code block under it', t(() => { const b = md.parseMarkdown('$$\n```bash\necho $$\n```\nafter'); return b.some((x) => x.type === 'code' && x.text === 'echo $$') && b[b.length - 1].type === 'p'; })],
  quick('many dollar signs do not slow the parser', "'$a '.repeat(100000)"),
  quick('many unfinished display formulas do not slow the parser', "'$$\\n'.repeat(50000)"),
  quick('many unfinished brackets do not slow the parser', "'\\\\[ x^2 '.repeat(50000)"),
  quick('deeply nested braces do not break the parser', "'$' + '\\\\frac{'.repeat(5000) + '$'"),
];

let failed = 0;
for (const [name, ok] of checks) { if (!ok) { failed++; console.log('FAIL ' + name); } }
console.log(failed ? `${failed} of ${checks.length} checks FAILED` : `all ${checks.length} checks passed`);
process.exit(failed ? 1 : 0);
