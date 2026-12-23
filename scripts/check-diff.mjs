// Behaviour tests for src/diff.js (p108): the line diff the Allow card shows when a write would replace a file that already exists.
// diffLines(oldText, newText, { context }) answers { changed, tooLarge, added, removed, rows }; a row is { kind: 'same' | 'del' | 'add', text, noEol? }
// or { kind: 'gap', count } (a run of unchanged lines that is folded away, with `context` lines (3 by default) kept on both sides).
// Besides fixed cases, a seeded random run checks two things that must hold for any input: the same and deleted rows join back to the old text, the same and
// added rows join back to the new text (so the diff loses and invents nothing), and the number of unchanged rows is the longest common subsequence (so it is minimal).
import { readFileSync } from 'node:fs';

let d;
try {
  d = await import('../src/diff.js');
} catch (e) {
  console.log('FAIL could not load src/diff.js: ' + e.message);
  process.exit(1);
}
const { diffLines } = d;
const lines = (n, prefix = 'line') => Array.from({ length: n }, (_, i) => prefix + ' ' + i);
const text = (arr) => arr.map((l) => l + '\n').join('');
const kinds = (r) => r.rows.map((x) => x.kind).join(',');
const show = (r) => r.rows.map((x) => (x.kind === 'gap' ? 'gap' + x.count : x.kind[0] + ':' + x.text)).join('|');
const ALL = { context: Infinity };
const rebuild = (rows, keep) => rows.filter((r) => keep.includes(r.kind)).map((r) => r.text + (r.noEol ? '' : '\n')).join('');
const lcs = (a, b) => {
  const m = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) m[i][j] = a[i] === b[j] ? m[i + 1][j + 1] + 1 : Math.max(m[i + 1][j], m[i][j + 1]);
  return m[0][0];
};
// the lines of a text as the diff sees them: the last one is told apart when the text does not end with a newline
const keyed = (s) => { if (s === '') return []; const p = s.split('\n'); const eol = p[p.length - 1] === ''; if (eol) p.pop(); return p.map((l, i) => (i === p.length - 1 && !eol ? l + '\u0001' : l)); };
let seed = 12345;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };

const checks = [];
const check = (name, ok) => checks.push([name, ok === true]);
const t = (fn) => { try { return fn(); } catch (e) { console.log('     threw: ' + (e && e.stack || e)); return false; } };
// How long a slow input may take: the fastest of three runs, in processor time of this process. Wall time on a busy
// machine also counts the wait for a free core, which made such a guard fail on a loaded Linux box (p145, p148).
const cpuMs = () => { const u = process.cpuUsage(); return (u.user + u.system) / 1000; };
const fastest = (run, clock = cpuMs) => Math.min(...[1, 2, 3].map(() => { const t0 = clock(); run(); return clock() - t0; }));
// A pretend clock and a run that takes the next of the given times, so the guard itself can be tested without waiting.
const pretend = (times) => { let now = 0, n = 0; return { run: () => { now += times[n++]; }, clock: () => now, runs: () => n }; };

check('the timing guard takes the fastest of three runs, so one interrupted run does not fail it', t(() => { const f = pretend([4000, 900, 800]); return fastest(f.run, f.clock) === 800 && f.runs() === 3; }));
check('the timing guard still reports code that is slow on every run', t(() => { const f = pretend([4000, 3000, 5000]); return fastest(f.run, f.clock) >= 3000; }));
check('the timing guard counts processor time, not time spent waiting for a turn', t(() => { const cell = new Int32Array(new SharedArrayBuffer(4)); return fastest(() => Atomics.wait(cell, 0, 0, 200)) < 100; }));
check('the timing guard counts the time the code itself spends computing', t(() => fastest(() => { const end = Date.now() + 300; let x = 0; while (Date.now() < end) for (let i = 0; i < 1e6; i++) x = (x + i) % 7; }) >= 50));
check('no timing guard in this file reads the wall clock around a run', !/Date\.now\(\)\s*-/.test(readFileSync(new URL(import.meta.url), 'utf8')));

check('diffLines is exported, with the limits it works within', typeof diffLines === 'function' && d.MAX_CELLS === 4000000 && d.MAX_ROWS === 2000 && d.CONTEXT === 3);
check('the same text is not a change: no rows, nothing added or removed', t(() => { const r = diffLines('a\nb\n', 'a\nb\n'); return r.changed === false && r.tooLarge === false && r.rows.length === 0 && r.added === 0 && r.removed === 0; }));
check('two empty texts are the same text', t(() => { const r = diffLines('', ''); return r.changed === false && r.rows.length === 0; }));
check('a line added at the end: the old lines are the same, the new one is added', t(() => { const r = diffLines('a\nb\n', 'a\nb\nc\n'); return r.changed && show(r) === 's:a|s:b|a:c' && r.added === 1 && r.removed === 0; }));
check('a line added at the start', t(() => show(diffLines('b\n', 'a\nb\n', ALL)) === 'a:a|s:b'));
check('a line deleted from the middle', t(() => { const r = diffLines('a\nb\nc\n', 'a\nc\n'); return show(r) === 's:a|d:b|s:c' && r.removed === 1 && r.added === 0; }));
check('a changed line is shown as the old line removed, then the new line added', t(() => { const r = diffLines('a\nold\nc\n', 'a\nnew\nc\n'); return show(r) === 's:a|d:old|a:new|s:c' && r.added === 1 && r.removed === 1; }));
check('several removed lines come before the several lines that replace them', t(() => show(diffLines('a\nb\n', 'c\nd\n')) === 'd:a|d:b|a:c|a:d'));
check('the diff is minimal: [a b c d] to [a c d e] removes b and adds e, nothing else', t(() => show(diffLines('a\nb\nc\nd\n', 'a\nc\nd\ne\n')) === 's:a|d:b|s:c|s:d|a:e'));
check('an empty old text: every new line is added', t(() => { const r = diffLines('', 'a\nb\n'); return show(r) === 'a:a|a:b' && r.added === 2 && r.removed === 0; }));
check('an empty new text: every old line is removed', t(() => { const r = diffLines('a\nb\n', ''); return show(r) === 'd:a|d:b' && r.added === 0 && r.removed === 2; }));
check('a text that is only a newline is one empty line, not nothing', t(() => show(diffLines('', '\n')) === 'a:' && show(diffLines('\n', '')) === 'd:'));
check('an empty line in the middle is a line like any other', t(() => show(diffLines('a\n\nb\n', 'a\nb\n')) === 's:a|d:|s:b'));
check('adding the newline at the end of the file is a change, and the rows say which side has none', t(() => {
  const r = diffLines('a\nb', 'a\nb\n'); const del = r.rows.find((x) => x.kind === 'del'); const add = r.rows.find((x) => x.kind === 'add');
  return r.changed && show(r) === 's:a|d:b|a:b' && del.noEol === true && add.noEol !== true;
}));
check('removing the newline at the end of the file is a change too', t(() => { const r = diffLines('a\nb\n', 'a\nb'); const add = r.rows.find((x) => x.kind === 'add'); return r.changed && show(r) === 's:a|d:b|a:b' && add.noEol === true; }));
check('two texts that both lack the final newline and agree are the same text', t(() => diffLines('a\nb', 'a\nb').changed === false));
check('a line with a carriage return is not the same line as one without (Windows line ends are a change)', t(() => { const r = diffLines('a\r\nb\r\n', 'a\nb\n'); return r.changed && r.added === 2 && r.removed === 2; }));
check('text with markup, tabs and non-Latin letters is kept exactly as it is', t(() => { const r = diffLines('<b>x</b>\n\ttab\n', '<b>x</b>\n\tTab é€ 日本\n'); return show(r) === 's:<b>x</b>|d:\ttab|a:\tTab é€ 日本'; }));
check('a repeated line is not mixed up: the rows still join back to both texts and as many lines as possible stay unchanged', t(() => { const r = diffLines('x\nx\ny\n', 'x\ny\ny\n', ALL); return rebuild(r.rows, ['same', 'del']) === 'x\nx\ny\n' && rebuild(r.rows, ['same', 'add']) === 'x\ny\ny\n' && r.rows.filter((x) => x.kind === 'same').length === 2 && r.added === 1 && r.removed === 1; }));
check('a long unchanged run before the first change is folded to a gap, keeping the 3 lines next to the change', t(() => {
  const mid = lines(20, 'same'); const old = ['top', ...mid, 'end'], neu = ['top', ...mid, 'END']; const r = diffLines(text(old), text(neu));
  return kinds(r) === 'gap,same,same,same,del,add' && r.rows[0].count === 18 && r.rows[1].text === 'same 17';
}));
check('a long unchanged run after the last change is folded to a gap, keeping the 3 lines next to the change', t(() => {
  const r = diffLines(text(['a', ...lines(20)]), text(['A', ...lines(20)]));
  return kinds(r) === 'del,add,same,same,same,gap' && r.rows[2].text === 'line 0' && r.rows[5].count === 17;
}));
check('texts of 30,000 lines with nothing in common are refused at once, not compared (the limit keeps the table small)', t(() => {
  const a = text(lines(30000, 'old')), b = text(lines(30000, 'new')); let r; const ms = fastest(() => { r = diffLines(a, b); });
  return r.tooLarge === true && r.changed === true && r.rows.length === 0 && ms < 2000;
}));
check('a gap sits in the middle too: 3 lines of context after the first change, the gap, 3 lines before the next', t(() => {
  const old = ['a', ...lines(30), 'z'], neu = ['A', ...lines(30), 'Z']; const r = diffLines(text(old), text(neu));
  return kinds(r) === 'del,add,same,same,same,gap,same,same,same,del,add' && r.rows[5].count === 24;
}));
check('a run of two unchanged lines is folded only when it saves lines: a run that would hide fewer than 2 lines stays', t(() => {
  const r = diffLines(text(['a', ...lines(7), 'z']), text(['A', ...lines(7), 'Z'])); // 7 same lines: 3 + 3 kept, 1 hidden -> not folded
  return kinds(r) === 'del,add,same,same,same,same,same,same,same,del,add';
}));
check('a run that hides exactly 2 lines is folded', t(() => {
  const r = diffLines(text(['a', ...lines(8), 'z']), text(['A', ...lines(8), 'Z']));
  return kinds(r) === 'del,add,same,same,same,gap,same,same,same,del,add' && r.rows[5].count === 2;
}));
check('context: Infinity folds nothing', t(() => { const r = diffLines(text(['a', ...lines(40), 'z']), text(['A', ...lines(40), 'Z']), ALL); return r.rows.every((x) => x.kind !== 'gap') && r.rows.length === 44; }));
check('context: 0 keeps no unchanged line around a change', t(() => { const r = diffLines(text(['a', ...lines(10), 'z']), text(['A', ...lines(10), 'Z']), { context: 0 }); return kinds(r) === 'del,add,gap,del,add' && r.rows[2].count === 10; }));
check('the counts of added and removed lines are the rows of that kind, not the folded ones', t(() => { const r = diffLines(text(['a', 'b', ...lines(30)]), text(['x', 'y', 'z', ...lines(30)])); return r.removed === 2 && r.added === 3; }));
check('a big file with one changed line is compared quickly and in full (the same start and end cost nothing)', t(() => {
  const big = lines(50000); const neu = big.slice(); neu[25000] = 'changed';
  const a = text(big), b = text(neu); let r; const ms = fastest(() => { r = diffLines(a, b); });
  return r.tooLarge === false && r.changed && r.added === 1 && r.removed === 1 && ms < 3000;
}));
check('two long texts with nothing in common are too large to compare: no rows, but still a change', t(() => { const r = diffLines(text(lines(3000, 'old')), text(lines(3000, 'new'))); return r.tooLarge === true && r.changed === true && r.rows.length === 0; }));
check('two texts of 1000 lines with nothing in common still compare (2000 rows, the most that is shown)', t(() => { const r = diffLines(text(lines(1000, 'old')), text(lines(1000, 'new'))); return r.tooLarge === false && r.added === 1000 && r.removed === 1000 && r.rows.length === 2000; }));
check('a result with more than MAX_ROWS rows is too large to show', t(() => { const r = diffLines('', text(lines(2500))); return r.tooLarge === true && r.changed === true && r.rows.length === 0; }));
check('a result of exactly MAX_ROWS rows is shown', t(() => { const r = diffLines('', text(lines(2000))); return r.tooLarge === false && r.rows.length === 2000 && r.added === 2000; }));
check('text that is not a string counts as empty text', t(() => show(diffLines(null, 'a\n')) === 'a:a' && show(diffLines('a\n', undefined)) === 'd:a' && diffLines(5, {}).changed === false));
check('the rows are plain data: a row has only a kind and text (and noEol, or a count for a gap)', t(() => diffLines('a\nb', 'a\nc\n', ALL).rows.every((x) => x.kind === 'gap' ? Object.keys(x).sort().join() === 'count,kind' : /^(kind,text|kind,noEol,text)$/.test(Object.keys(x).sort().join()))));
check('random texts: the rows join back to the old and the new text, and the unchanged rows are the longest common subsequence', t(() => {
  const words = ['a', 'b', 'c', 'd', '', 'e'];
  for (let n = 0; n < 600; n++) {
    const mk = () => { let s = ''; const k = rnd(9); for (let i = 0; i < k; i++) s += words[rnd(words.length)] + (i === k - 1 && rnd(3) === 0 ? '' : '\n'); return s; };
    const a = mk(), b = mk(); const r = diffLines(a, b, ALL);
    if (a === b) { if (r.changed || r.rows.length) return false; continue; }
    if (rebuild(r.rows, ['same', 'del']) !== a || rebuild(r.rows, ['same', 'add']) !== b) { console.log('     rebuild failed for ' + JSON.stringify([a, b])); return false; }
    const same = r.rows.filter((x) => x.kind === 'same').length;
    if (same !== lcs(keyed(a), keyed(b))) { console.log('     not minimal for ' + JSON.stringify([a, b]) + ': ' + same + ' vs ' + lcs(keyed(a), keyed(b))); return false; }
    if (r.changed !== (a !== b) || r.added !== r.rows.filter((x) => x.kind === 'add').length || r.removed !== r.rows.filter((x) => x.kind === 'del').length) { console.log('     counts failed for ' + JSON.stringify([a, b])); return false; }
  }
  return true;
}));
check('random texts with folding: every unfolded row is kept and the folded counts add up', t(() => {
  for (let n = 0; n < 300; n++) {
    const a = text(lines(rnd(40))), b = text(lines(rnd(40)).map((l, i) => (rnd(8) === 0 ? 'x' + i : l)));
    const full = diffLines(a, b, ALL), fold = diffLines(a, b);
    if (a !== b && full.rows.length === 0) return false;
    const flat = fold.rows.reduce((acc, r) => acc + (r.kind === 'gap' ? r.count : 1), 0);
    if (flat !== full.rows.length || fold.added !== full.added || fold.removed !== full.removed) return false;
    if (fold.rows.some((r) => r.kind === 'gap' && r.count < 2)) return false;
  }
  return true;
}));

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
