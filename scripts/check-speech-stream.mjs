// Behaviour tests for the sentence splitter (src/speech-stream.js): the reply arrives in pieces and is handed to the voice
// sentence by sentence while it is still arriving.
let m = {};
try { m = await import('../src/speech-stream.js'); } catch (e) { console.log('     cannot load src/speech-stream.js: ' + e.message); }

const checks = [];
function check(name, fn) {
  let ok = false;
  try { ok = fn() === true; } catch (e) { console.log('     threw: ' + e.message); }
  checks.push([name, ok]);
}
const make = () => m.createSpeechSplitter();
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const all = (parts) => { const s = make(); const out = []; for (const p of parts) out.push(...s.push(p)); out.push(...s.flush()); return out; };
const S1 = 'The analysis finished without errors.';
const S2 = 'It found three functions that read files and one that opens a socket.';
const LONG = 'This sentence is deliberately long enough to pass the later minimum length.';

check('nothing is handed out while the first sentence is unfinished; flush hands it out', () => {
  const s = make();
  return same(s.push('Short start'), []) && same(s.flush(), ['Short start']) && same(s.flush(), []);
});
check('the first sentence goes out once the space after its full stop has arrived, not before', () => {
  const s = make();
  return same(s.push(S1), []) && same(s.push(' Next'), [S1]) && same(s.flush(), ['Next']);
});
check('question and exclamation marks end a sentence too', () => same(all(['Did the analysis finish cleanly? Yes it did! ']), ['Did the analysis finish cleanly?', 'Yes it did!']));
check('a first sentence under 25 characters waits for the next one', () => same(all(['All done. ', 'Nothing else was changed at all. ']), ['All done. Nothing else was changed at all.']));
check('later chunks need 60 characters, so short sentences are joined', () => same(all([S1 + ' ', 'Yes. ', 'Good. ', LONG + ' ']), [S1, 'Yes. Good. ' + LONG]));
check('a later sentence of 25 to 59 characters also waits', () => same(all([S1 + ' ', 'Nothing else was changed at all. ', 'Ok then. ']), [S1, 'Nothing else was changed at all. Ok then.']));
check('no split inside a number, or after e.g., i.e., etc., vs., Dr., Mr., Mrs., Ms., Prof., St., No.', () => ['3.5 seconds', 'e.g. this', 'i.e. this', 'etc. and', 'vs. that', 'Dr. Rao', 'Mr. Rao', 'Mrs. Rao', 'Ms. Rao', 'Prof. Rao', 'St. John', 'No. 4'].every((bit) => {
  const text = 'Here is a long enough sentence start with ' + bit + ' and then the end.';
  const got = all([text + ' ']);
  if (!same(got, [text])) console.log('     split at ' + bit + ': ' + JSON.stringify(got));
  return same(got, [text]);
}));
check('the number of a list item is not a sentence end', () => same(all(['1. Open the settings and pick the voice you like\n2. Close it\n']), ['1. Open the settings and pick the voice you like', '2. Close it']));
check('the number of a list item does not end a chunk that is long enough with it', () => same(all(['Please do these things.\n10. Open the voice settings. ']), ['Please do these things.\n10. Open the voice settings.']));
check('bold or a bracket after the full stop still ends the sentence', () => same(all(['**The analysis finished without errors.** Next ']), ['**The analysis finished without errors.**', 'Next']));
check('a line break ends a chunk that is long enough, with no punctuation needed', () => same(all(['- reads every file in the folder\n- writes a report of what it found']), ['- reads every file in the folder', '- writes a report of what it found']));
check('text with no sentence end is cut at a space at 280 characters or less, and no word is lost', () => {
  const words = 'abcdefgh '.repeat(120);
  const got = all([words]);
  return got.length > 1 && got.every((c) => c.length <= 280 && c.split(' ').every((w) => w === 'abcdefgh')) && got.join(' ') === words.trim();
});
check('text with no space at all is cut hard at 280, never between the halves of an emoji', () => {
  const got = all(['a'.repeat(279) + '\u{1F600}' + 'b'.repeat(10)]);
  return got.length === 2 && got[0] === 'a'.repeat(279) + '\u{1F600}' && got[1] === 'b'.repeat(10);
});
check('a code block is not spoken; one note says it is on screen', () => {
  const got = all(['Here is the code:\n```js\nconst secret = 1;\n```\nThat is all of it. ']).join(' ');
  return got.includes('Here is the code:') && got.split('The code is shown on screen.').length === 2 && got.includes('That is all of it.') && !/secret|```|const|\bjs\b/.test(got);
});
check('a code fence that arrives in two pieces is still a fence', () => {
  const got = all(['Here:\n`', '`', '`js\nconst secret = 1;\n', '``', '`\nDone. ']).join(' ');
  return !/secret|`/.test(got) && got.includes('Done.');
});
check('code in a block that is never closed is not spoken', () => !/secret/.test(all(['Start.\n```\nconst secret = 1;']).join(' ')));
check('two backticks left at the end of a reply are ordinary text, not lost', () => same(all(['Two ticks follow\n``']), ['Two ticks follow\n``']));
check('inline backticks at the start of a line are kept', () => same(all(['`run_tests` passed.']), ['`run_tests` passed.']));
check('one character at a time gives the same chunks as all at once', () => {
  const text = S1 + ' ' + S2 + '\n```\ncode\n```\n1. one thing that is here\nDr. Rao said 3.5 is fine. ' + LONG + ' The end.';
  return same(all([...text]), all([text])) && all([text]).length >= 3;
});
check('no more than 1200 characters are handed out for one reply', () => {
  const got = all([(LONG + ' ').repeat(40)]);
  const total = got.join('').length;
  return total <= 1200 && total > 900 && got.every((c) => c.startsWith('This sentence'));
});
check('once the limit is reached nothing later is handed out, even a sentence that would still fit', () => {
  const big = 'x'.repeat(199) + '. ';
  const got = all([(LONG + ' ').repeat(15), big, LONG + ' ']);
  return got.length === 15 && got.every((c) => c === LONG);
});
check('P207: a splitter made with no limit hands out the whole of a long reply', () => {
  const s = m.createSpeechSplitter({ limit: Infinity });
  const whole = (LONG + ' ').repeat(40);
  const got = [...s.push(whole), ...s.flush()];
  return got.join(' ') === whole.trim() && got.every((c) => c.length <= 280);
});
check('blank text gives nothing', () => same(all(['  \n\n  ']), []) && same(all(['']), []));

// p260: a long reply is spoken piece by piece, so a row far below the rule line reached the voice with its pipes in it.
const TABLE = 'Here is how the three plans compare for you.\n\n| Plan | Monthly price | What you get |\n|------|---------------|--------------|\n| Free | 0 | Chat and read aloud |\n| Pro | 20 | Everything in Free, and longer chats |\n| Team | 30 | Everything in Pro, and shared folders |\n\nPick Free to start.';
check('p260: no piece of a table holds a pipe or the dashes of its rule', () => { const got = all([TABLE]).join('\n'); return !/\||---/.test(got); });
check('p260: a row is said as its cells with commas between them', () => { const got = all([TABLE]).join('\n'); return got.includes('Team, 30, Everything in Pro, and shared folders.'); });
check('p260: one character at a time gives the same pieces for a table', () => same(all([...TABLE]), all([TABLE])) && !/\|/.test(all([...TABLE]).join('')));
check('p260: a quoted table and a last row with no line break after it are rows too', () => !/\|/.test(all(['> | Name of the thing | Its age in years |\n> |---|---|\n> | The first thing here | 31 |']).join('')));
check('p260: a quote mark that arrives on its own does not hide the row after it', () => same(all([...'> | a | b |']), ['a, b.']));
check('p260: an escaped pipe and a pipe inside code stay in their cell', () => all(['| a \\| b | `p || q` |']).join('') === 'a | b, `p || q`.');
check('p260: a line that only starts with a pipe is ordinary text', () => same(all(['|x| is the size of x, always.']), ['|x| is the size of x, always.']));
check('p260: a table inside a code block is still not spoken', () => !/Free/.test(all(['```\n| Free | 0 |\n```\nDone now.']).join('')));

// p258: quoted and longer code blocks, and table rows, as the screen draws them. The app cleans each chunk on its own, so a
// fence inside a quote is not known to the later ones.
const said = (parts) => all(parts).join('\n');
const note = 'The code is shown on screen.';
check('p258: code inside a quote is not spoken and the words after it are', () => {
  const got = said(['Run this:\n> ```bash\n> rm secret\n> ```\nThat is all. ']);
  return got.split(note).length === 2 && got.includes('That is all.') && !/secret|bash|`/.test(got);
});
check('p258: code left open inside a quote ends with the quote', () => {
  const got = said(['> ```\n> secret\nThat is all. ']);
  return got.includes('That is all.') && !got.includes('secret');
});
check('p258: a quoted fence inside code does not end the code', () => {
  const got = said(['```md\n> ```\nsecret\n```\nThat is all. ']);
  return got.includes('That is all.') && !/secret|`/.test(got);
});
check('p258: four backticks hold a block with three, and none of it is spoken', () => {
  const got = said(['````md\n```js\nsecret()\n```\nsecret too\n````\nThat is all. ']);
  return got.split(note).length === 2 && got.includes('That is all.') && !/secret|`/.test(got);
});
check('p258: a fence with a language does not end the block it is in', () => {
  const got = said(['```\nshown\n```js\nsecret\n```\nThat is all. ']);
  return got.includes('That is all.') && !/shown\n|secret|`/.test(got);
});
check('p258: backticks closed on the same line are not a fence, and nothing after them is lost', () => {
  const got = said(['```npm i``` installs the packages.\nThat is all. ']);
  return got.includes('installs the packages.') && got.includes('That is all.') && !got.includes(note);
});
check('p258: code blocks give the same pieces one character at a time', () => {
  const text = 'Run this:\n> ```bash\n> rm secret\n> ```\n````md\n```\nsecret\n````\n```a``` is inline.\n| a | b\n|---|---\n| 1 | 2\nThat is all. ';
  return same(all([...text]), all([text]));
});
const OPEN_ENDED = '| Name | Age\n|---|---\n| Asha | 31\n| Bo | 4\nThen text.\n';
check('p258: rows with no closing pipe are words too, as the screen draws them as a table', () => {
  const got = said([OPEN_ENDED]);
  return got === 'Name, Age.\nAsha, 31.\nBo, 4.\nThen text.' && said([...OPEN_ENDED]) === got;
});
check('p258: a lone backtick in a cell does not join the cells around it', () => said(['| it`s | fine |\n']) === 'it`s, fine.');
check('p258: a cell that already ends a sentence gets no second full stop', () => said(['| Build | **Done.** |\n']) === 'Build, **Done.**');

// p268: a table whose rows do not start with a pipe is a table on screen too.
const OPEN = 'Name | Age\n---|---\nAsha | 31\nBo | 4\n\nThen text.\n';
const words = 'Name, Age.\nAsha, 31.\nBo, 4.\nThen text.';
const spoken = (parts) => all(parts).join('\n').replace(/\n+/g, '\n');
check('p268: a table whose rows start with no pipe is handed out as words', () => {
  const got = spoken([OPEN]);
  if (got !== words) console.log('     got ' + JSON.stringify(got));
  return got === words;
});
check('p268: the same one character at a time', () => spoken([...OPEN]) === words);
check('p268: with colons, without spaces, and inside a quote', () =>
  spoken(['Name|Age\n:--|--:\nAsha|31\n\nThen text.\n']) === 'Name, Age.\nAsha, 31.\nThen text.' &&
  spoken(['> Name | Age\n> ---|---\n> Asha | 31\n\nThen text.\n']) === 'Name, Age.\nAsha, 31.\nThen text.');
check('p268: a sentence inside a cell leaves no pipe behind, and the last row needs no line break', () => {
  const got = spoken(['Task | State\n---|---\nBuild it for the whole team today. | done and dusted']);
  return !got.includes('|') && got === 'Task, State.\nBuild it for the whole team today.\ndone and dusted.';
});
check('p268: a sentence in a line with a pipe is spoken as soon as it ends, with no table', () => {
  const s = make();
  return same(s.push('Use a | b to send one command into the other. '), ['Use a | b to send one command into the other.']);
});
check('p268: a line with a pipe waits only for the start of the next line', () => {
  const s = make();
  const first = s.push('Then run the command ls | grep report\n'), next = s.push('N');
  return same(first, []) && same(next, ['Then run the command ls | grep report']);
});
check('p268: words right after a table, with no empty line, are spoken as they arrive', () => {
  const s = make();
  s.push('A | B\n---|---\n1 | 2\n');
  return s.push('That is the end of the table, and this sentence is long enough. ').join(' ').includes('long enough.');
});

// p271: a formula is said in words, not as raw LaTeX; one that cannot be said faithfully is only named.
const NOTE = 'a formula, shown on screen';
const heard = (parts) => all(parts).join(' ').replace(/\n+/g, ' ');
function says(input, want, parts) {
  const got = heard(parts || [input]);
  if (got !== want) console.log('     ' + JSON.stringify(input) + ' -> ' + JSON.stringify(got) + ', wanted ' + JSON.stringify(want));
  return got === want;
}
const table = (pairs) => pairs.map(([i, w]) => says(i, w)).every(Boolean);
check('p271: the two formulas of the task', () => table([
  ['It is $\\frac{1}{2}mv^2$.', 'It is one half m v squared.'],
  ['Water is $\\mathrm{H_2O}$.', 'Water is H 2 O.'],
  ['Water is \\(H_2O\\).', 'Water is H 2 O.'],
]));
check('p271: equations, powers, roots, Greek and units', () => table([
  ['So $E = mc^2$.', 'So E equals m c squared.'],
  ['So $v = u + at$.', 'So v equals u plus a- t.'],
  ['Use $\\theta = 30^\\circ$.', 'Use theta equals 30 degrees.'],
  ['Then $x^3 - 5 \\times 10^{-19}$.', 'Then x cubed minus 5 times 10 to the minus 19.'],
  ['Take $\\sqrt{2}$.', 'Take root 2.'],
  ['Here $g = 9.8\\,\\text{m/s}^2$.', 'Here g equals 9.8 m per s squared.'],
  ['$F = ma$', 'F equals m a-'],
  ['$\\Delta H = -286$', 'delta H equals minus 286'],
  ['$\\vec{F} = m\\vec{a}$', 'vector F equals m vector a-'],
  ['$\\sin^2\\theta + \\cos^2\\theta = 1$', 'sine squared theta plus cos squared theta equals 1'],
  ['$\\int_0^1 x^2 \\, dx = \\frac{1}{3}$', 'the integral from 0 to 1 of x squared d x equals one third'],
  ['$\\lim_{x \\to 0} f(x)$', 'the limit as x goes to 0 of f of x'],
  ['$C_6H_{12}O_6$', 'C 6 H 12 O 6'],
  ['$2H_2 + O_2 \\to 2H_2O$', '2 H 2 plus O 2 goes to 2 H 2 O'],
  ['$\\mathrm{Na^+}$', 'N a- plus'],
  ['$\\xi = F_{max}$', 'zai equals F max'],
  ['$x^{+} f$', 'x superscript plus, f'],
  ['$x \\to 0^+$', 'x goes to 0 plus'],
  ['$Na^+ + Cl^-$', 'N a- plus plus C l minus'],
  ['$x^{\\frac{n}{2}}$', 'x to the power of the quantity n over 2'],
  ['$\\frac{x^n}{2}$', 'x to the n over 2'],
  ['$x^{\\frac{1}{2}}$', 'x to the one half'],
  ['$N = 1{,}000$', 'N equals 1,000'],
  ['$\\mathrm{J\\,mol^{-1}}$', 'J mol to the minus 1'],
  ['$\\mathrm{CuSO_4 \\cdot 5H_2O}$', 'C u S O 4 dot 5 H 2 O'],
]));
check('p271: brackets, fractions and roots keep their meaning', () => table([
  ['$(x+1)^2$', 'open bracket x plus 1 close bracket squared'],
  ['$\\frac{dy}{dx} = 2x$', 'd y over d x equals 2 x'],
  ['$\\frac{a}{b}c$', 'a- over b, times c'],
  ['$\\frac{a}{bc}$', 'a- over b c'],
  ['$\\frac{a+b}{c} + d$', 'the fraction with numerator a- plus b, and denominator c, end fraction, plus d'],
  ['$\\frac{a+b}{c+d}$', 'the fraction with numerator a- plus b, and denominator c plus d'],
  ['$\\sin\\frac{x}{2}$', 'sine the fraction with numerator x, and denominator 2'],
  ['$\\sqrt{a+b} + c$', 'the square root of the quantity a- plus b, end root, plus c'],
  ['$\\sqrt{x^2}$', 'the square root of the quantity x squared'],
  ['$\\sqrt{x}^2$', 'open bracket root x close bracket squared'],
  ['$\\sqrt{2}x$', 'root 2, times x'],
  ['$e^{a+b} + c$', 'e to the power of the quantity a- plus b, end power, plus c'],
  ['$e^{-x^2}$', 'e to the power of the quantity minus x squared'],
  ['$a_{n+1} + 1$', 'a- sub the quantity n plus 1, end subscript, plus 1'],
  ['$a_n + v_0$', 'a- sub n plus v 0'],
  ['$|x| = 3$', 'the modulus of x, end modulus, equals 3'],
]));
check('p271: a formula that cannot be said faithfully is only named', () => table([
  ['The matrix $\\begin{matrix} a \\end{matrix}$ here.', 'The matrix ' + NOTE + ' here.'],
  ['The value $2\\frac{1}{3}$ here.', 'The value ' + NOTE + ' here.'],
  ['The value $\\unknownthing{x}$ here.', 'The value ' + NOTE + ' here.'],
  ['The norm $\\|v\\| = 1$ here.', 'The norm ' + NOTE + ' here.'],
  ['The isotope $^{235}U$ here.', 'The isotope ' + NOTE + ' here.'],
]));
check('p271: money, shell names and code with "$" are said as before', () => [
  'It costs $5 and then $10 more.', 'It costs $5.', 'Set $HOME and $PATH first.', 'Run `echo $x = 1$` now.',
  'Prices: US$5, $1,000 or $2.50 each.', 'A footnote \\[1\\] stays.', 'Type $$ to see the process number.',
  'An amount of $100 is what you would pay for the whole of the year, not more, and $x$ is said.',
].map((t) => says(t, t.replace('and $x$ is said', 'and x is said'))).every(Boolean));
check('p271: a display formula over several lines, also inside a quote', () =>
  says('$$\nE = mc^2\n$$\nDone.', 'E equals m c squared Done.') &&
  says('\\[\n  F = ma\n\\]\nDone.', 'F equals m a- Done.') &&
  says('> $$\n> F = ma\n> $$\nDone.', '> F equals m a- Done.'));
check('p271: formulas in table rows, with and without a leading pipe', () =>
  says('| Name | Formula |\n|---|---|\n| Energy | $mc^2$ |\n', 'Name, Formula. Energy, m c squared.') &&
  says('Name | Formula\n---|---\nEnergy | $mc^2$\n\n', 'Name, Formula. Energy, m c squared.'));
check('p271: pieces of any size give the same speech as the whole text', () => {
  const texts = ['So $E = mc^2$ holds. It costs $5 today and the rest is free for everyone who asks. $x$',
    'Then \\(a+b\\) and $$c^2$$ follow.\n$$\n\\frac{1}{2}mv^2\n$$\nEnd.', 'A `$x$` span and $y^2$.'];
  return texts.every((t) => [1, 2, 3, 7].every((n) => {
    const parts = t.match(new RegExp('[\\s\\S]{1,' + n + '}', 'g'));
    const a = heard(parts), b = heard([t]);
    if (a !== b) console.log('     size ' + n + ': ' + JSON.stringify(a) + ' / ' + JSON.stringify(b));
    return a === b && !/\\|\^/.test(b);
  }));
});
check('p271: a money sign does not hold speech back for long', () => {
  const s = make();
  return s.push('It costs $5 a month to keep the whole thing running for you. Then it stays. ').length === 1;
});
check('p271: a stray "$$" does not take in the code block or the table after it', () => {
  const code = heard(['Price $$ high = yes\n```js\nlet secret = $$x;\n```\nDone.']);
  const table = heard(['Now $$ a = 1\n| A | B |\n|---|---|\n| 3 | 4 |\n$$ end.']);
  const list = heard(['Now \\[ a = 1\n- first\n- second \\] end.']);
  const ok = code.includes('The code is shown on screen.') && code.includes('Done.') && !code.includes('secret') &&
    table.includes('A, B.') && table.includes('3, 4.') && !table.includes(NOTE) && list.includes('- second') && !list.includes(NOTE);
  if (!ok) console.log('     ' + JSON.stringify([code, table, list]));
  return ok;
});
check('p273: a formula with "|" in a table cell is said whole', () => {
  const got = heard(['| A | B |\n|---|---|\n| $|x|$ | 2 |\n']);
  if (got !== 'A, B. the modulus of x, end modulus, 2.') console.log('     got ' + JSON.stringify(got));
  return got === 'A, B. the modulus of x, end modulus, 2.';
});
check('p273: a conditional probability is said with "given"', () => says('So $P(A|B)$.', 'So P open bracket A- given B close bracket.'));

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
