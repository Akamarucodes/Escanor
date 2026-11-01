import { readFileSync } from 'node:fs';

let m;
try {
  const src = readFileSync('src/overlay.js', 'utf8');
  m = await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'));
} catch (e) {
  console.log('FAIL could not load src/overlay.js: ' + e.message);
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
  return { createElement: el };
}

const t = (f) => { try { return f(); } catch (e) { return false; } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const walk = (n, f) => { f(n); n.children.forEach((c) => walk(c, f)); };
const find = (n, cls) => { const out = []; walk(n, (x) => { if ((' ' + x.className + ' ').includes(' ' + cls + ' ')) out.push(x); }); return out; };

// Real lines REA printed (copied from the P4 progress tests in src-tauri/src/rea.rs).
const P1 = { phase: 'parse_javascript_sources', completed: 0, total: 1, message: 'Processing 6191 selected application files', sequence: 3 };
const P2 = { phase: 'analyze_javascript_application', completed: 1, total: 1, message: 'Application graph and Electron boundaries reconstructed', terminal: true, sequence: 39 };
const START = () => m.overlayStart('/Users/me/app one', 1000);
const render = (state, now) => { const doc = makeDoc(); const box = doc.createElement('div'); m.renderOverlay(box, state, now, doc); return box; };

const checks = [
  ['overlayStart, overlayProgress, overlayDone, overlayFail, overlayView, renderOverlay, elapsedLabel, progressLine are exported',
    ['overlayStart', 'overlayProgress', 'overlayDone', 'overlayFail', 'overlayView', 'renderOverlay', 'elapsedLabel', 'progressLine'].every((n) => typeof m[n] === 'function')],

  ['elapsedLabel: 0 ms is 0:00', m.elapsedLabel(0) === '0:00'],
  ['elapsedLabel: 5 s is 0:05', m.elapsedLabel(5000) === '0:05'],
  ['elapsedLabel: 125 s is 2:05', m.elapsedLabel(125000) === '2:05'],
  ['elapsedLabel: 1 h 2 min 3 s is 1:02:03', m.elapsedLabel(3723000) === '1:02:03'],
  ['elapsedLabel: negative or non-number is 0:00', m.elapsedLabel(-5) === '0:00' && m.elapsedLabel(NaN) === '0:00' && m.elapsedLabel('x') === '0:00'],

  ['progressLine: phase uppercased with spaces, counts, message', m.progressLine(P1) === 'PARSE JAVASCRIPT SOURCES 0/1 · Processing 6191 selected application files'],
  ['progressLine: no counts when total is 0', m.progressLine({ phase: 'scan', completed: 0, total: 0, message: 'x', sequence: 1 }) === 'SCAN · x'],
  ['progressLine: no message part when the message is empty', m.progressLine({ phase: 'scan', completed: 2, total: 5, message: '', sequence: 1 }) === 'SCAN 2/5'],
  ['progressLine: long messages are cut to 80 characters', t(() => { const l = m.progressLine({ phase: 'a', completed: 0, total: 0, message: 'y'.repeat(200), sequence: 1 }); return l === 'A · ' + 'y'.repeat(80); })],
  ['progressLine: missing phase becomes WORKING', m.progressLine({ message: 'hi' }) === 'WORKING · hi'],

  ['overlayStart: running state with the folder, no lines, no events', t(() => { const s = START(); return s.status === 'running' && s.folder === '/Users/me/app one' && same(s.lines, []) && s.events === 0 && s.startedMs === 1000; })],
  ['overlayProgress: adds one line and counts the event', t(() => { const s = m.overlayProgress(START(), P1); return same(s.lines, [m.progressLine(P1)]) && s.events === 1; })],
  ['overlayProgress: does not change the state it was given', t(() => { const a = START(); m.overlayProgress(a, P1); return same(a.lines, []) && a.events === 0; })],
  ['overlayProgress: an event with the same or a lower sequence is ignored', t(() => { const a = m.overlayProgress(START(), P2); return m.overlayProgress(a, P1) === a && m.overlayProgress(a, P2) === a; })],
  ['overlayProgress: keeps only the last 6 lines but counts every event', t(() => {
    let s = START();
    for (let i = 1; i <= 9; i++) s = m.overlayProgress(s, { phase: 'p' + i, completed: 0, total: 0, message: '', sequence: i });
    return s.lines.length === 6 && s.lines[0] === 'P4' && s.lines[5] === 'P9' && s.events === 9;
  })],
  ['overlayProgress: remembers that REA sent its terminal event', t(() => m.overlayProgress(START(), P2).terminal === true && m.overlayProgress(START(), P1).terminal === false)],
  ['overlayProgress: garbage input leaves the state as it was', t(() => { const a = START(); return m.overlayProgress(a, null) === a && m.overlayProgress(a, 'x') === a && m.overlayProgress(a, undefined) === a; })],

  ['overlayDone: status done, end time recorded, evidence flag from summary.rows', t(() => { const s = m.overlayDone(m.overlayProgress(START(), P1), { rows: [['Files', '6191']] }, 9000); return s.status === 'done' && s.endedMs === 9000 && s.hasEvidence === true; })],
  ['overlayDone: no evidence flag without rows', t(() => m.overlayDone(START(), {}, 2000).hasEvidence === false && m.overlayDone(START(), null, 2000).hasEvidence === false)],
  ['overlayFail: status failed, error kept (cut to 200 characters), last progress line kept', t(() => {
    const s = m.overlayFail(m.overlayProgress(START(), P1), 'z'.repeat(500), 4000);
    return s.status === 'failed' && s.error === 'z'.repeat(200) && s.lastLine === m.progressLine(P1) && s.endedMs === 4000;
  })],
  ['overlayFail: a missing error becomes "unknown error"', m.overlayFail(START(), undefined, 2000).error === 'unknown error'],
  ['a finished overlay cannot change again (done stays done, failed stays failed, no more progress)', t(() => {
    const d = m.overlayDone(START(), { rows: [] }, 2000);
    const f = m.overlayFail(START(), 'e', 2000);
    return m.overlayFail(d, 'late', 3000) === d && m.overlayDone(f, {}, 3000) === f && m.overlayProgress(d, P1) === d && m.overlayProgress(f, P1) === f;
  })],

  ['overlayView running: tone running, headline, subject is the last folder name, live elapsed', t(() => {
    const v = m.overlayView(m.overlayProgress(START(), P1), 66000);
    return v.tone === 'running' && v.headline === 'ANALYZING WITH REA' && v.subject === 'app one' && v.elapsed === '1:05' && same(v.lines, [m.progressLine(P1)]);
  })],
  ['overlayView done: tone ok, headline, elapsed frozen at the end time, evidence note only with evidence', t(() => {
    const withEv = m.overlayView(m.overlayDone(START(), { rows: [['a', 'b']] }, 11000), 999999);
    const noEv = m.overlayView(m.overlayDone(START(), {}, 11000), 999999);
    return withEv.tone === 'ok' && withEv.headline === 'ANALYSIS FINISHED' && withEv.elapsed === '0:10' &&
      withEv.notes.includes("REA's evidence is shown below.") && !noEv.notes.includes("REA's evidence is shown below.");
  })],
  ['overlayView done: reports how many progress events REA sent', t(() => {
    let s = m.overlayProgress(m.overlayProgress(START(), P1), P2);
    return m.overlayView(m.overlayDone(s, {}, 2000), 0).notes.includes('2 progress events from REA');
  })],
  ['overlayView done: singular "1 progress event from REA"', t(() => m.overlayView(m.overlayDone(m.overlayProgress(START(), P1), {}, 2000), 0).notes.includes('1 progress event from REA'))],
  ['overlayView failed: tone fail, headline, error and last step in the notes', t(() => {
    const v = m.overlayView(m.overlayFail(m.overlayProgress(START(), P1), 'REA timed out', 5000), 0);
    return v.tone === 'fail' && v.headline === 'ANALYSIS FAILED' && v.notes.includes('Error: REA timed out') && v.notes.includes('Last step: ' + m.progressLine(P1));
  })],
  ['overlayView failed with no progress: no "Last step" note', t(() => !m.overlayView(m.overlayFail(START(), 'boom', 5000), 0).notes.some((n) => n.startsWith('Last step'))) ],
  ['overlayView: a path ending in a slash or an empty path still gives a subject string', t(() => typeof m.overlayView(m.overlayStart('/a/b/', 0), 0).subject === 'string' && m.overlayView(m.overlayStart('', 0), 0).subject === '' && m.overlayView(m.overlayStart(undefined, 0), 0).subject === '')],

  ['renderOverlay running: class "overlay running", title, subject, a progress element without a value, one li per line', t(() => {
    const b = render(m.overlayProgress(START(), P1), 3000);
    const bar = find(b, 'ov-bar');
    return b.className === 'overlay running' && find(b, 'ov-title')[0].textContent === 'ANALYZING WITH REA' && find(b, 'ov-subject')[0].textContent === 'app one' &&
      find(b, 'ov-time')[0].textContent === '0:02' && bar.length === 1 && bar[0].tag === 'progress' && !('value' in bar[0].attrs) && find(b, 'ov-line').length === 1 && find(b, 'ov-line')[0].tag === 'li';
  })],
  ['renderOverlay done: class "overlay ok", no progress bar', t(() => { const b = render(m.overlayDone(START(), { rows: [['a', 'b']] }, 2000), 0); return b.className === 'overlay ok' && find(b, 'ov-bar').length === 0 && find(b, 'ov-title')[0].textContent === 'ANALYSIS FINISHED'; })],
  ['renderOverlay failed: class "overlay fail", error shown as text', t(() => { const b = render(m.overlayFail(START(), 'REA timed out', 2000), 0); return b.className === 'overlay fail' && find(b, 'ov-note').some((n) => n.textContent === 'Error: REA timed out'); })],
  ['renderOverlay: calling it again replaces the old content (no duplicated lines)', t(() => {
    const doc = makeDoc(); const box = doc.createElement('div');
    let s = m.overlayProgress(START(), P1);
    m.renderOverlay(box, s, 1000, doc);
    s = m.overlayProgress(s, P2);
    m.renderOverlay(box, s, 2000, doc);
    return find(box, 'ov-line').length === 2 && find(box, 'ov-title').length === 1;
  })],
  ['renderOverlay: REA text is set as text only (markup in a message stays literal text, no html property used)', t(() => {
    const b = render(m.overlayProgress(START(), { phase: 'x', completed: 0, total: 0, message: '<img src=x onerror=alert(1)>', sequence: 1 }), 0);
    let ok = true; walk(b, (n) => { if ('innerHTML' in n) ok = false; });
    return ok && find(b, 'ov-line')[0].textContent === 'X · <img src=x onerror=alert(1)>';
  })],
  ['overlay.js source: no innerHTML, outerHTML or insertAdjacentHTML', !/innerHTML|outerHTML|insertAdjacentHTML/.test(readFileSync('src/overlay.js', 'utf8'))],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
