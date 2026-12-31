// Behaviour tests for the message cards (src/cards-ui.js, P72): the tool chip, the test result box and the REA evidence card that are drawn inside a reply.
// They run the real code against a small stand-in for the page and compare the whole element tree, so what is checked is what ends up on the page.
// New in P72: an evidence card with a damaged row, a list that is not a list or a size that is not a number no longer throws. Before, the throw escaped from
// renderMsgs while a saved chat was drawn, and because the chat list is drawn at startup the whole app reported "load_state failed" and showed no chat.
let chipCard, testResultCard, evidenceCard, addReplyNote;
try {
  ({ chipCard, testResultCard, evidenceCard, addReplyNote } = await import('../src/cards-ui.js'));
} catch (e) {
  console.log('FAIL could not load src/cards-ui.js: ' + e.message);
  process.exit(1);
}

const checks = [];
function check(name, fn) {
  const done = (ok) => checks.push([name, ok === true]);
  return Promise.resolve().then(fn).then(done, (e) => { console.log('     threw: ' + (e && e.stack || e)); done(false); });
}
function node(tag) {
  const n = {
    tag, className: '', style: { cssText: '' }, children: [], _text: '',
    get textContent() { return n._text + n.children.map((c) => c.textContent).join(''); },
    set textContent(v) { n.children = []; n._text = String(v); },
    appendChild(c) { n.children.push(c); return c; },
  };
  return n;
}
const doc = { createElement: (tag) => node(tag) };
// tag.class style=... "own text" [children]
const tree = (n) => n.tag + (n.className ? '.' + n.className.split(' ').join('.') : '') + (n.style.cssText ? ' style=' + JSON.stringify(n.style.cssText) : '') + (n._text ? ' ' + JSON.stringify(n._text) : '') + (n.children.length ? ' [' + n.children.map(tree).join(', ') + ']' : '');
const all = (n) => [n].concat(...n.children.map(all));

// ---------- tool chip ----------
await check('chipCard(doc, label, false) is div.tool with an empty dot span and the label in a b element', async () => {
  return tree(chipCard(doc, 'run_tests', false)) === 'div.tool [span.dot, b "run_tests"]';
});
await check('chipCard(doc, label, true) is div.tool.done with the same children', async () => {
  return tree(chipCard(doc, 'run_tests · passed', true)) === 'div.tool.done [span.dot, b "run_tests · passed"]';
});
await check('the label is set as text only', async () => {
  const c = chipCard(doc, '<b>x</b>', true); return c.children[1].textContent === '<b>x</b>' && all(c).every((n) => !('innerHTML' in n));
});

// ---------- test result ----------
await check('a passed run shows div.test-result.pass with the headline, the output in a pre and the note', async () => {
  const v = { ok: true, headline: 'Tests passed', output: 'ok 1', note: 'Output was cut off.' };
  return tree(testResultCard(doc, v)) === 'div.test-result.pass [div.test-head "Tests passed", pre.test-output "ok 1", div.test-note "Output was cut off."]';
});
await check('a failed run is div.test-result.fail; no output means no pre, no note means no note element', async () => {
  return tree(testResultCard(doc, { ok: false, headline: 'Tests failed (exit code 1)', output: '', note: '' })) === 'div.test-result.fail [div.test-head "Tests failed (exit code 1)"]';
});

// ---------- evidence card, normal data ----------
const FULL = { subject: { name: 'sales.csv' }, confidence: 'high', rows: [['Rows', '120'], ['Mean', '4.5']], coverage: '100%', authority: 'A', limitations: ['l1', 'l2'], unknowns: ['u1'], bundle: { path: '/p/e.json', bytes: 2097152 } };
await check('a full evidence summary: header with subject and confidence, one row per pair, meta line, Limitations and Unknowns lists, the file footer with its size in MB', async () => {
  const want = 'div.evidence [header [span "Evidence · sales.csv", span "REA · high"], div.ev-row [span.k "Rows", span.v "120"], div.ev-row [span.k "Mean", span.v "4.5"], '
    + 'div.ev-meta "Coverage: 100% · Authority: A", details.ev-details [summary "Limitations (2)", ul [li "l1", li "l2"]], details.ev-details [summary "Unknowns (1)", ul [li "u1"]], '
    + 'footer [span style="flex-basis:100%;font-size:12px;color:var(--ink-dim);word-break:break-all" "Full evidence file: /p/e.json (2.0 MB)"]]';
  const got = tree(evidenceCard(doc, FULL)); if (got !== want) console.log('     got:  ' + got + '\n     want: ' + want); return got === want;
});
await check('a minimal summary (rows only) is the header "Evidence" / "REA" and the rows, nothing else', async () => {
  return tree(evidenceCard(doc, { rows: [['A', 'b']] })) === 'div.evidence [header [span "Evidence", span "REA"], div.ev-row [span.k "A", span.v "b"]]';
});
await check('coverage alone gives "Coverage: x", authority alone gives "Authority: y"', async () => {
  return tree(evidenceCard(doc, { rows: [], coverage: '9%' })).includes('div.ev-meta "Coverage: 9%"') && tree(evidenceCard(doc, { rows: [], authority: 'Z' })).includes('div.ev-meta "Authority: Z"');
});
await check('empty limitations and unknowns lists are not drawn; a footer without a size shows only the path', async () => {
  const t = tree(evidenceCard(doc, { rows: [], limitations: [], unknowns: [], bundle: { path: '/q' } }));
  return !t.includes('details') && t.includes('"Full evidence file: /q"');
});
await check('the input summary is not changed', async () => {
  const copy = JSON.parse(JSON.stringify(FULL)); evidenceCard(doc, FULL); return JSON.stringify(FULL) === JSON.stringify(copy);
});
await check('every value is set as text only (markup in rows, lists, names and paths stays text), no innerHTML', async () => {
  const c = evidenceCard(doc, { subject: { name: '<i>n</i>' }, rows: [['<b>k</b>', '<u>v</u>']], limitations: ['<s>l</s>'], bundle: { path: '<a>' } });
  return all(c).every((n) => !('innerHTML' in n)) && c.textContent.includes('<i>n</i>') && c.textContent.includes('<u>v</u>') && c.textContent.includes('<s>l</s>');
});

// ---------- NEW in P72: damaged data does not throw ----------
await check('a null row is skipped and the other rows are still drawn', async () => {
  const t = tree(evidenceCard(doc, { rows: [['Rows', '5'], null, ['Mean', '2']] }));
  return t.includes('span.k "Rows"') && t.includes('span.k "Mean"') && (t.match(/div\.ev-row/g) || []).length === 2;
});
await check('a row that is not a list (a string, a number, an object) is skipped', async () => {
  const t = tree(evidenceCard(doc, { rows: ['abc', 7, { 0: 'x' }, ['ok', '1']] })); return (t.match(/div\.ev-row/g) || []).length === 1 && t.includes('span.k "ok"');
});
await check('a row with only a key gets an empty value; an empty row gets an empty key and value; numbers are shown as text', async () => {
  const t = tree(evidenceCard(doc, { rows: [['Mean'], [], [1, 2.5], [null, undefined]] }));
  return t.includes('div.ev-row [span.k "Mean", span.v]') && (t.match(/div\.ev-row \[span\.k, span\.v\]/g) || []).length === 2 && t.includes('span.k "1", span.v "2.5"');
});
await check('a null value in a row is shown empty, not as the word null', async () => {
  const t = tree(evidenceCard(doc, { rows: [['a', null], [null, 'b']] })); return t.includes('span.k "a", span.v]') && t.includes('span.k, span.v "b"') && !t.includes('null');
});
await check('rows that are not a list at all (a string, an object, a number) draw no rows and do not throw', async () => {
  return ['abc', { a: 1 }, 5].every((r) => { const t = tree(evidenceCard(doc, { rows: r })); return t === 'div.evidence [header [span "Evidence", span "REA"]]'; });
});
await check('limitations or unknowns that are not a list (a string, an object) are ignored and do not throw', async () => {
  const t = tree(evidenceCard(doc, { rows: [], limitations: 'many', unknowns: { a: 1 } })); return t === 'div.evidence [header [span "Evidence", span "REA"]]';
});
await check('list items that are not strings are shown as text (null as "null", numbers as numbers)', async () => {
  const t = tree(evidenceCard(doc, { rows: [], unknowns: [null, 3, true] })); return t.includes('summary "Unknowns (3)"') && t.includes('li "null", li "3", li "true"');
});
await check('a size that is not a number, or is zero, is left out; a path that is not set draws no footer', async () => {
  const a = tree(evidenceCard(doc, { rows: [], bundle: { path: '/p', bytes: 'abc' } })); const b = tree(evidenceCard(doc, { rows: [], bundle: { path: '/p', bytes: 0 } }));
  const c = tree(evidenceCard(doc, { rows: [], bundle: { bytes: 100 } })); const d = tree(evidenceCard(doc, { rows: [], bundle: null }));
  return a.includes('"Full evidence file: /p"') && b.includes('"Full evidence file: /p"') && !c.includes('footer') && !d.includes('footer');
});
await check('a subject that is not an object or has no name, and an empty confidence, leave the header plain', async () => {
  return tree(evidenceCard(doc, { rows: [], subject: 'x', confidence: '' })) === 'div.evidence [header [span "Evidence", span "REA"]]' && tree(evidenceCard(doc, { rows: [], subject: { name: 5 }, confidence: 0 })).includes('span "Evidence"');
});
await check('a missing or null summary gives the plain header card instead of throwing', async () => {
  return tree(evidenceCard(doc, null)) === 'div.evidence [header [span "Evidence", span "REA"]]' && tree(evidenceCard(doc, undefined)) === 'div.evidence [header [span "Evidence", span "REA"]]';
});
await check('a test result with missing parts does not throw (undefined headline shown empty)', async () => {
  return tree(testResultCard(doc, {})) === 'div.test-result.fail [div.test-head]' && tree(testResultCard(doc, null)) === 'div.test-result.fail [div.test-head]';
});

// ---------- a note under a finished reply (P90): the voice credit arrives after the reply is done, so the view has to follow it ----------
// A scroll area 500 high over content that grows by 29 with every note put under the reply.
function view(scrollTop, base) {
  const host = node('div');
  const scroller = { scrollTop, clientHeight: 500, get scrollHeight() { return base + host.children.length * 29; } };
  return { host, scroller };
}
await check('addReplyNote(doc, scroller, host, text) puts one div.voice-note under the reply, the text set as text only', async () => {
  const { host, scroller } = view(0, 400); addReplyNote(doc, scroller, host, '<i>credit</i>');
  return host.children.length === 1 && tree(host.children[0]) === 'div.voice-note "<i>credit</i>"';
});
await check('a view that was at the end follows the note to the new end', async () => {
  const { host, scroller } = view(500, 1000); addReplyNote(doc, scroller, host, 'c'); return scroller.scrollTop === 1029;
});
await check('a view less than 8 pixels short of the end follows too', async () => {
  const { host, scroller } = view(493, 1000); addReplyNote(doc, scroller, host, 'c'); return scroller.scrollTop === 1029;
});
await check('a reader who scrolled up (8 pixels or more) is left where they are', async () => {
  return [492, 100, 0].every((at) => { const { host, scroller } = view(at, 1000); addReplyNote(doc, scroller, host, 'c'); return scroller.scrollTop === at && host.children.length === 1; });
});

// ---------- p243: a restored backup keeps a card as the file has it, and a file can hold a value that cannot be turned into text ----------
// JSON.parse gives an object whose own toString is a number: String() of it throws, and the throw left the whole chat undrawn.
const BAD = () => JSON.parse('{"toString":1}');
await check('p243: a Limitations or Unknowns item that cannot be turned into text is shown empty, the other items are drawn', async () => {
  const t = tree(evidenceCard(doc, { rows: [], limitations: ['a', BAD(), [BAD()]], unknowns: [BAD()] }));
  return t.includes('summary "Limitations (3)"') && t.includes('ul [li "a", li, li]') && t.includes('summary "Unknowns (1)"');
});
await check('p243: such a value in a row, the confidence, coverage, authority or file path does not throw and the rest of the card is drawn', async () => {
  const t = tree(evidenceCard(doc, { confidence: BAD(), rows: [[BAD(), 'v'], ['k', BAD()]], coverage: BAD(), authority: 'A', bundle: { path: BAD(), bytes: 5 } }));
  return t.includes('span.v "v"') && t.includes('span.k "k"') && t.includes('Authority: A') && t.includes('Full evidence file: ');
});
await check('p243: such a value in a saved test result does not throw', async () => {
  const t = tree(testResultCard(doc, { ok: true, headline: BAD(), output: BAD(), note: 'n' }));
  return t.includes('div.test-result.pass') && t.includes('div.test-note "n"');
});

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
