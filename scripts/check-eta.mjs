import { readFileSync } from 'node:fs';

let m;
try {
  const src = readFileSync('src/eta.js', 'utf8');
  m = await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'));
} catch (e) {
  console.log('FAIL could not load src/eta.js: ' + e.message);
  process.exit(1);
}

const t = (f) => { try { return f(); } catch (e) { return false; } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// 6000 ms is the one real duration seen so far (the in-app success run showed 0:06 for media-preview).
const F = '/Users/vivekkumar/Projects/_reference/vscode/extensions/media-preview';
const OTHER = '/Users/vivekkumar/Projects/other-app';

const checks = [
  ['no history gives no estimate', t(() => m.estimateFor([], F) === null)],
  ['history for another folder gives no estimate (cross-folder guessing is not allowed)', t(() => m.estimateFor([{ folder: OTHER, durationMs: 6000 }], F) === null)],
  ['one earlier run of the folder: median, min and max are that run, runs is 1', t(() => same(m.estimateFor([{ folder: F, durationMs: 6000 }], F), { runs: 1, medianMs: 6000, minMs: 6000, maxMs: 6000 }))],
  ['three runs: median is the middle value', t(() => m.estimateFor([{ folder: F, durationMs: 9000 }, { folder: F, durationMs: 6000 }, { folder: F, durationMs: 7000 }], F).medianMs === 7000)],
  ['four runs: median is the mean of the two middle values', t(() => m.estimateFor([6000, 8000, 10000, 20000].map((d) => ({ folder: F, durationMs: d })), F).medianMs === 9000)],
  ['min and max cover all runs of the folder', t(() => { const e = m.estimateFor([6000, 8000, 10000, 20000].map((d) => ({ folder: F, durationMs: d })), F); return e.minMs === 6000 && e.maxMs === 20000 && e.runs === 4; })],
  ['runs of other folders are ignored when mixed in', t(() => { const e = m.estimateFor([{ folder: OTHER, durationMs: 500000 }, { folder: F, durationMs: 6000 }], F); return e.runs === 1 && e.maxMs === 6000; })],
  ['invalid durations are ignored (0, negative, NaN, Infinity, string, missing)', t(() => { const e = m.estimateFor([0, -5, NaN, Infinity, '7000', undefined].map((d) => ({ folder: F, durationMs: d })).concat([{ folder: F }, null, 'x', { folder: F, durationMs: 6000 }]), F); return e.runs === 1 && e.medianMs === 6000; })],
  ['only invalid durations gives no estimate', t(() => m.estimateFor([{ folder: F, durationMs: 0 }, { folder: F, durationMs: NaN }], F) === null)],
  ['history that is not an array gives no estimate', t(() => m.estimateFor(undefined, F) === null && m.estimateFor('x', F) === null)],
  ['the folder must match exactly (a trailing slash is a different string, so it is normalised)', t(() => m.estimateFor([{ folder: F + '/', durationMs: 6000 }], F).runs === 1)],

  ['no estimate: status kind is none', t(() => same(m.etaStatus(null, 3000), { kind: 'none' }))],
  ['before the median: kind left, remaining = median - elapsed', t(() => same(m.etaStatus({ runs: 3, medianMs: 7000, minMs: 6000, maxMs: 9000 }, 2000), { kind: 'left', remainingMs: 5000, typicalMs: 7000, runs: 3 }))],
  ['exactly at the median: kind left with remaining 0', t(() => { const s = m.etaStatus({ runs: 3, medianMs: 7000, minMs: 6000, maxMs: 9000 }, 7000); return s.kind === 'left' && s.remainingMs === 0; })],
  ['past the median but within the longest run: kind past_typical with maxMs', t(() => same(m.etaStatus({ runs: 3, medianMs: 7000, minMs: 6000, maxMs: 9000 }, 8000), { kind: 'past_typical', maxMs: 9000, runs: 3 }))],
  ['past the longest earlier run: kind past_longest with maxMs', t(() => same(m.etaStatus({ runs: 3, medianMs: 7000, minMs: 6000, maxMs: 9000 }, 9001), { kind: 'past_longest', maxMs: 9000, runs: 3 }))],
  ['exactly at the longest run is still past_typical, not past_longest', t(() => m.etaStatus({ runs: 3, medianMs: 7000, minMs: 6000, maxMs: 9000 }, 9000).kind === 'past_typical')],
  ['single run estimate past that run: past_longest (median equals max)', t(() => m.etaStatus({ runs: 1, medianMs: 6000, minMs: 6000, maxMs: 6000 }, 6500).kind === 'past_longest')],
  ['bad elapsed values are treated as 0', t(() => m.etaStatus({ runs: 1, medianMs: 6000, minMs: 6000, maxMs: 6000 }, -1).remainingMs === 6000 && m.etaStatus({ runs: 1, medianMs: 6000, minMs: 6000, maxMs: 6000 }, NaN).remainingMs === 6000)],
  ['eta.js source: pure data, no DOM, no innerHTML', !/innerHTML|outerHTML|document\.|window\./.test(readFileSync('src/eta.js', 'utf8'))],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
