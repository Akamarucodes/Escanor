import { readFileSync } from 'node:fs';

let m;
try {
  m = await import('../src/tools-ui.js'); // a file URL, not a copy of the text: tools-ui.js imports ./diff.js since p108
} catch (e) {
  console.log('FAIL could not load src/tools-ui.js: ' + e.message);
  process.exit(1);
}

const A = 'analyze_javascript_application';
const main = readFileSync('src/main.js', 'utf8');
const mapCtl = readFileSync('src/map-ctl.js', 'utf8'); // the map code moved here in P70
const t = (f) => { try { return f(); } catch (e) { return false; } };
const sum = (o) => o;
const checks = [
  ['label: analyze shows the folder name', m.toolLabel(A, '/Applications/X/media-preview') === A + ' · media-preview'],
  ['label: write_file shows the sandbox path', m.toolLabel('write_file', 'src/a.js') === 'write_file · src/a.js'],
  ['label: run_tests has no path', m.toolLabel('run_tests', '') === 'run_tests'],
  ['label: unknown tool without path is just its name', m.toolLabel('mystery', '') === 'mystery'],
  ['status: analyze', m.statusFor(A) === 'ANALYZING...'],
  ['status: write_file', m.statusFor('write_file') === 'WRITING FILE...'],
  ['status: run_tests', m.statusFor('run_tests') === 'RUNNING TESTS...'],
  ['status: unknown', m.statusFor('mystery') === 'WORKING...'],
  ['approval: a write to a path with nothing at it says it makes a new file and shows the full content', (() => {
    const v = m.approvalView({ name: 'write_file', path: 'src/a.js', content: 'line1\nline2' });
    return v.content === 'line1\nline2' && v.path === 'src/a.js' && /write/i.test(v.title) && !/replace/i.test(v.title) && /new file/i.test(v.note) && !/will be replaced/.test(v.note) && v.diff === null && v.replacesNote === '';
  })()],
  ['approval: a write over a file that is there now says it replaces it and shows what changes line by line (red removed, green added)', t(() => {
    const v = m.approvalView({ name: 'write_file', path: 'a.js', content: 'one\nTWO\nthree\n', replaces: { text: 'one\ntwo\nthree\n' } });
    const rows = v.diff.rows.map((r) => r.kind + ':' + r.text).join('|');
    return /replace/i.test(v.title) && /this chat's sandbox folder/.test(v.title) && /already at this path/i.test(v.note) && /will be replaced/.test(v.note) && /red/i.test(v.note) && /green/i.test(v.note)
      && rows === 'same:one|del:two|add:TWO|same:three' && v.content === 'one\nTWO\nthree\n' && v.replacesNote === '';
  })],
  ['approval: a replaced file that is empty is shown as every line added', t(() => {
    const v = m.approvalView({ name: 'write_file', path: 'a.js', content: 'x\n', replaces: { text: '' } });
    return /replace/i.test(v.title) && v.diff.rows.length === 1 && v.diff.rows[0].kind === 'add' && v.diff.added === 1;
  })],
  ['approval: a write of the same text the file holds says nothing changes and has no diff', t(() => {
    const v = m.approvalView({ name: 'write_file', path: 'a.js', content: 'same\n', replaces: { text: 'same\n' } });
    return /replace/i.test(v.title) && v.diff === null && /same text/i.test(v.replacesNote) && /changes nothing/i.test(v.replacesNote) && v.content === 'same\n';
  })],
  ['approval: a replaced file that is not shown says why and shows only the new content', t(() => {
    const v = m.approvalView({ name: 'write_file', path: 'a.js', content: 'new\n', replaces: { note: 'a.js is not a UTF-8 text file, so it is not read' } });
    return /replace/i.test(v.title) && v.diff === null && /not shown/i.test(v.replacesNote) && /not a UTF-8 text file/.test(v.replacesNote) && /will be replaced/.test(v.note) && v.content === 'new\n';
  })],
  ['approval: texts too large to compare line by line say so and fall back to the new content', t(() => {
    const old = Array.from({ length: 3000 }, (_, i) => 'old ' + i + '\n').join(''), neu = Array.from({ length: 3000 }, (_, i) => 'new ' + i + '\n').join('');
    const v = m.approvalView({ name: 'write_file', path: 'a.js', content: neu, replaces: { text: old } });
    return /replace/i.test(v.title) && v.diff === null && /too (large|long|big)/i.test(v.replacesNote) && v.content === neu;
  })],
  ['approval: a replaces that is not understood still says the file is replaced and never calls the write new', t(() => ['x', 5, true, {}, { text: 5 }, { note: 7 }, []].every((r) => {
    const v = m.approvalView({ name: 'write_file', path: 'a.js', content: 'n\n', replaces: r });
    return /replace/i.test(v.title) && v.diff === null && /not shown/i.test(v.replacesNote) && !/new file/i.test(v.note);
  }))],
  ['approval: no replaces (missing, null, false, 0 or an empty string) is a new file', t(() => [undefined, null, false, 0, ''].every((r) => {
    const v = m.approvalView({ name: 'write_file', path: 'a.js', content: 'n\n', replaces: r });
    return !/replace/i.test(v.title) && /new file/i.test(v.note) && v.diff === null && v.replacesNote === '';
  }))],
  ['approval: replaces matters only for write_file (the other cards ignore it and carry no diff)', t(() => ['analyze_javascript_application', 'run_tests', 'remember', 'forget', 'read_file', 'read_evidence'].every((n) => {
    const a = m.approvalView({ name: n, path: 'x', content: 'c', replaces: { text: 'old' } }), b = m.approvalView({ name: n, path: 'x', content: 'c' });
    return JSON.stringify(a) === JSON.stringify(b) && !a.diff;
  }))],
  ['approval: the outside-text warning still comes with a diff card', t(() => /did not write/.test(m.approvalView({ name: 'write_file', path: 'a.js', content: 'n\n', replaces: { text: 'o\n' }, outside: true }).outside))],
  ['approval: write_file with empty content still shows a content box', m.approvalView({ name: 'write_file', path: 'a.js', content: '' }).content === ''],
  ['approval: run_tests shows the files that will run and says the network, the home folder and other programs are off limits', (() => {
    const list = 'a.test.js (3 bytes)\nsrc/b.test.js (5 bytes)';
    const v = m.approvalView({ name: 'run_tests', path: '', content: list });
    return v.content === list && v.path === '' && /test/i.test(v.title)
      && /cannot use the network/i.test(v.note) && !/can still use the network/i.test(v.note)
      && /only the files listed|exactly the files listed/i.test(v.note)
      && /home folder/i.test(v.note) && /(other programs|other processes)/i.test(v.note);
  })()],
  ['approval: run_tests says the card shows the text of each file, every line starting with "| ", that card lines about cut-off or missing text are not part of the file, and that files the tests import are not shown', (() => {
    const v = m.approvalView({ name: 'run_tests', path: '', content: 'x' });
    return /text of each (test )?file/i.test(v.note) && /starts? with `\| `/.test(v.note) && /cut off|not shown/i.test(v.note) && /(import|imports)/i.test(v.note) && /not (listed or )?shown/i.test(v.note);
  })()],
  ['approval: run_tests without a file list shows no content box', (() => {
    const v = m.approvalView({ name: 'run_tests', path: '' });
    return v.content === null && v.path === '';
  })()],
  ['approval: run_tests with an empty file list shows no content box', m.approvalView({ name: 'run_tests', path: '', content: '' }).content === null],
  ['approval: analyze keeps the REA authorisation wording', (() => {
    const v = m.approvalView({ name: A, path: '/x' });
    return v.content === null && v.path === '/x' && /authorised/.test(v.note) && /REA/.test(v.title);
  })()],
  ['approval: the analyze card says there is no time limit and that Stop ends the analysis, and keeps the other wording', t(() => { const n = m.approvalView({ name: A, path: '/x' }).note; return /no time limit/i.test(n) && /Stop/.test(n) && /authorised/.test(n) && /many minutes/.test(n); })],
  ['approval: unknown tool still gets a title', /mystery/.test(m.approvalView({ name: 'mystery', path: '' }).title)],
  ['done: write_file created', m.doneLabel('write_file', 'a.js', sum({ overwrote: false })) === 'write_file · a.js · created'],
  ['done: write_file overwrote', m.doneLabel('write_file', 'a.js', sum({ overwrote: true })) === 'write_file · a.js · overwrote'],
  ['done: a write says which chat folder the file went into', m.doneLabel('write_file', 'a.js', sum({ overwrote: false, folder: '~/Projects/escanor-sandbox/chat-7' })) === 'write_file · a.js · created in chat-7' && m.doneLabel('write_file', 'a.js', sum({ overwrote: true, folder: '~/Projects/escanor-sandbox/chat-12' })) === 'write_file · a.js · overwrote in chat-12'],
  ['approval: the write and run-tests cards say the folder belongs to this chat', /this chat's sandbox folder/.test(m.approvalView({ name: 'write_file', path: 'a.js', content: '' }).title) && /this chat's sandbox folder/.test(m.approvalView({ name: 'run_tests', path: '' }).title) && /only inside this chat's folder/.test(m.approvalView({ name: 'run_tests', path: '' }).note)],
  ['approval: a request that says the chat holds outside text gets a warning line on every tool, a request without it gets none', t(() => ['analyze_javascript_application', 'write_file', 'run_tests', 'remember', 'forget'].every((n) => /did not write/.test(m.approvalView({ name: n, path: 'x', content: 'c', outside: true }).outside) && m.approvalView({ name: n, path: 'x', content: 'c' }).outside === '' && m.approvalView({ name: n, path: 'x', content: 'c', outside: false }).outside === ''))],
  ['approval: the warning names what counts as outside text (an attached file or image, an analysis or a test output) and tells you to check the request', t(() => { const w = m.approvalView({ name: 'write_file', path: 'a.js', content: '', outside: true }).outside; return /attached file/i.test(w) && /analysis/i.test(w) && /test/i.test(w) && /before you allow/i.test(w); })],
  ['approval: only the boolean true counts as outside text (a string, a number or a missing flag does not)', t(() => ['true', 'yes', 1, 'outside', null, undefined, {}].every((v) => m.approvalView({ name: 'write_file', path: 'a.js', content: '', outside: v }).outside === ''))],
  ['approval: the note itself does not change when the chat has outside text', t(() => ['analyze_javascript_application', 'write_file', 'run_tests', 'remember', 'forget'].every((n) => m.approvalView({ name: n, path: 'x', content: 'c', outside: true }).note === m.approvalView({ name: n, path: 'x', content: 'c' }).note))],
  ['approval: an unknown tool can carry the warning too', t(() => /did not write/.test(m.approvalView({ name: 'mystery', path: '', outside: true }).outside))],
  ['styles.css styles the outside-text line of the card', /\.approval-outside\s*\{/.test(readFileSync('src/styles.css', 'utf8'))],
  ['done: run_tests passed', m.doneLabel('run_tests', '', sum({ passed: true })) === 'run_tests · passed'],
  ['done: run_tests failed', m.doneLabel('run_tests', '', sum({ passed: false })) === 'run_tests · failed'],
  ['done: analyze label unchanged', m.doneLabel(A, '/a/b', sum({ rows: [] })) === A + ' · b'],
  ['testView: failure shows exit code and output', (() => {
    const v = m.testView({ passed: false, exit_code: 1, output: '2 !== 3', truncated: false });
    return v.ok === false && /failed/i.test(v.headline) && /exit code 1/.test(v.headline) && v.output === '2 !== 3' && v.note === '';
  })()],
  ['testView: pass', (() => {
    const v = m.testView({ passed: true, exit_code: 0, output: 'ok', truncated: false });
    return v.ok === true && /passed/i.test(v.headline);
  })()],
  ['testView: truncated output is flagged', /cut off/.test(m.testView({ passed: true, exit_code: 0, output: 'x', truncated: true }).note)],
  ['mapTree: no analyses gives no nodes', t(() => m.mapTree([]).length === 0 && m.mapTree(undefined).length === 0)],
  ['mapTree: each analysis becomes a saved-analysis node, in order, carrying its record', t(() => {
    const a1 = { id: 2, name: 'new', folder: '/n' }, a2 = { id: 1, name: 'old', folder: '/o' };
    const r = m.mapTree([a1, a2]);
    return r.length === 2 && r[0].n === 'new' && r[1].n === 'old' && r[0].k === 'pkg' && r[0].a === a1;
  })],
  ['mapTree: duplicate names get the id so labels differ', t(() => {
    const r = m.mapTree([{ id: 5, name: 'x' }, { id: 3, name: 'x' }, { id: 2, name: 'y' }]);
    return r[0].n === 'x #5' && r[1].n === 'x #3' && r[2].n === 'y';
  })],
  ['mapTree: only the newest 12 are kept by default', t(() => {
    const list = Array.from({ length: 15 }, (_, i) => ({ id: 15 - i, name: 'a' + (15 - i) }));
    const r = m.mapTree(list);
    return r.length === 12 && r[0].n === 'a15' && r[11].n === 'a4';
  })],
  ['analysisDetail: REA rows, confidence, coverage and folder in REA wording', t(() => {
    const d = m.analysisDetail({ id: 1, name: 'media-preview', folder: '/x/media-preview', card: {
      rows: [['Relevant files', '6'], ['Findings', '23']], confidence: 'derived', coverage: 'complete-within-view: 12 of 12 examined' } });
    return d.kind === 'Saved analysis' && d.title === 'media-preview' && JSON.stringify(d.lines) === JSON.stringify([
      'Relevant files: 6', 'Findings: 23', 'REA confidence: derived', 'Coverage: complete-within-view: 12 of 12 examined', 'Folder: /x/media-preview']);
  })],
  ['analysisDetail: a record without a card still shows its folder', t(() => {
    const d = m.analysisDetail({ id: 1, name: 'n', folder: '/f', card: null });
    return d.kind === 'Saved analysis' && d.title === 'n' && JSON.stringify(d.lines) === JSON.stringify(['Folder: /f']);
  })],
  ['analysisDetail: no record does not crash', t(() => { const d = m.analysisDetail(null); return d.title === 'analysis' && d.lines.length === 0; })],
  ['main.js: the hardcoded sample TREE is gone', !main.includes('var TREE')],
  ['main.js: no "Sample." node descriptions are left', !main.includes('Sample.')],
  ['map-ctl.js: the map loads saved analyses', mapCtl.includes('load_analyses')],
  ['map-ctl.js: map nodes come from mapTree', mapCtl.includes('mapTree(')],
  ['map-ctl.js: node details come from analysisDetail', mapCtl.includes('analysisDetail(')],
  ['analysisDetail: the title uses the node label when one is given', t(() => m.analysisDetail({ id: 2, name: 'x', folder: '/f' }, 'x #2').title === 'x #2')],
  ['analysisDetail: a saved time shows as Saved: YYYY-MM-DD HH:MM', t(() => {
    const d = m.analysisDetail({ id: 1, name: 'x', folder: '/f', created_ms: 1793347671466 });
    return d.lines.some((l) => /^Saved: \d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(l));
  })],
  ['analysisDetail: the Saved line comes right before the Folder line', t(() => {
    const d = m.analysisDetail({ id: 1, name: 'x', folder: '/f', created_ms: 1793347671466 });
    const n = d.lines.length;
    return n >= 2 && d.lines[n - 1] === 'Folder: /f' && /^Saved: /.test(d.lines[n - 2]);
  })],
  ['map-ctl.js: the detail panel passes the node label', mapCtl.includes('analysisDetail(nd.a, nd.label)')],
  ['remember: the label is just the tool name', m.toolLabel('remember', '') === 'remember'],
  ['remember: status', m.statusFor('remember') === 'SAVING TO MEMORY...'],
  ['remember: the approval card shows the exact text and says nothing is saved before Allow', t(() => {
    const v = m.approvalView({ name: 'remember', path: '', content: 'likes tea' });
    return v.content === 'likes tea' && v.path === '' && /remember/i.test(v.title) && /future chats/.test(v.note) && /until you allow/.test(v.note);
  })],
  ['remember: a missing text still gets a content box', t(() => m.approvalView({ name: 'remember', path: '' }).content === '')],
  ['remember: done label says saved', m.doneLabel('remember', '', sum({ saved: true })) === 'remember · saved'],
  ['forget: the label is just the tool name', m.toolLabel('forget', '') === 'forget'],
  ['forget: status', m.statusFor('forget') === 'REMOVING FROM MEMORY...'],
  ['forget: the approval card shows the exact text and says nothing is removed before Allow', t(() => {
    const v = m.approvalView({ name: 'forget', path: '', content: 'likes tea' });
    return v.content === 'likes tea' && v.path === '' && /forget/i.test(v.title) && /future chats/.test(v.note) && /until you allow/.test(v.note);
  })],
  ['forget: a missing text still gets a content box', t(() => m.approvalView({ name: 'forget', path: '' }).content === '')],
  ['forget: done label says forgotten when a fact was removed', m.doneLabel('forget', '', sum({ forgotten: true })) === 'forget · forgotten'],
  ['forget: done label says not found when nothing matched', m.doneLabel('forget', '', sum({ forgotten: false })) === 'forget · not found'],
  ['forget: the done label stays plain without a summary', m.doneLabel('forget', '', undefined) === 'forget'],
  ['forget: the tool name constant is exported', m.FORGET === 'forget'],
  ['read_file: the tool name constant is exported', m.READ_FILE === 'read_file'],
  ['read_file: the label names the file and the status says it is reading', m.toolLabel('read_file', 'src/add.js') === 'read_file · src/add.js' && m.statusFor('read_file') === 'READING FILE...'],
  ['read_file: the card shows the path and the size line, says the text goes to the model and that nothing is read before Allow', t(() => {
    const v = m.approvalView({ name: 'read_file', path: 'src/add.js', content: '11 bytes in the file' });
    return v.path === 'src/add.js' && v.content === '11 bytes in the file' && /read/i.test(v.title) && /this chat's sandbox folder/.test(v.title) && /sent to the model/.test(v.note) && /until you allow/.test(v.note);
  })],
  ['read_file: done label says read', m.doneLabel('read_file', 'a.js', sum({ text: 'x' })) === 'read_file · a.js · read'],
  ['the outside-text note also names a file that was read', /a file Escanor read/.test(m.OUTSIDE_NOTE)],
  ['read_evidence: the tool name constant is exported', m.READ_EVIDENCE === 'read_evidence'],
  ['read_evidence: the label names the analysis and the status says it is reading', m.toolLabel('read_evidence', 'analysis 5') === 'read_evidence · analysis 5' && m.statusFor('read_evidence') === 'READING EVIDENCE...'],
  ['read_evidence: the card shows the analysis and what the app knows about it, says the text goes to the model and that nothing is read before Allow', t(() => {
    const v = m.approvalView({ name: 'read_evidence', path: 'analysis 5', content: 'Analysed folder: /w' });
    return v.path === 'analysis 5' && v.content === 'Analysed folder: /w' && /saved evidence/i.test(v.title) && /sent to the model/.test(v.note) && /until you allow/.test(v.note);
  })],
  ['read_evidence: done label says read, or not found', m.doneLabel('read_evidence', 'analysis 5', sum({ text: 'x' })) === 'read_evidence · analysis 5 · read' && m.doneLabel('read_evidence', 'analysis 5', sum({ found: false })) === 'read_evidence · analysis 5 · not found'],
  // p155: hidden characters must be seen on the card (the run-tests card already shows them as <U+XXXX>); the file is written as it is
  ['p155 approval: a write card shows invisible and direction-changing characters as <U+XXXX>, keeps tabs and line breaks, and says so', t(() => {
    const v = m.approvalView({ name: 'write_file', path: 'a.js', content: 'if (admin\u202e) {\n\tgo\u200b()\u{e0041}\u0007\n}' });
    return v.content === 'if (admin<U+202E>) {\n\tgo<U+200B>()<U+E0041><U+0007>\n}' && /cannot be seen/.test(v.note) && /written as it is/.test(v.note);
  })],
  ['p155 approval: the comparison shows a line that differs only by a hidden character as different', t(() => {
    const v = m.approvalView({ name: 'write_file', path: 'a.js', content: 'a\nsa\u200bfe\n', replaces: { text: 'a\nsafe\n' } });
    const by = (k) => v.diff.rows.filter((r) => r.kind === k).map((r) => r.text).join('|');
    return by('del') === 'safe' && by('add') === 'sa<U+200B>fe' && /cannot be seen/.test(v.note);
  })],
  ['p155 approval: Windows line endings are line breaks, a lone carriage return is shown', t(() => {
    const whole = m.approvalView({ name: 'write_file', path: 'a', content: 'a\r\nb\rc\r\n' });
    const kept = m.approvalView({ name: 'write_file', path: 'a', content: 'x\r\nB\r\n', replaces: { text: 'x\r\nb\r\n' } });
    return whole.content === 'a\nb<U+000D>c\n' && kept.diff.rows.map((r) => r.text).join('|') === 'x|b|B' && !/cannot be seen/.test(kept.note);
  })],
  ['p155 approval: a change of line endings is visible in the comparison', t(() => {
    const v = m.approvalView({ name: 'write_file', path: 'a', content: 'x\r\n', replaces: { text: 'x\n' } });
    return v.diff.rows.map((r) => r.kind + ':' + r.text).join('|') === 'del:x|add:x<U+000D>';
  })],
  ['p155 approval: the text of a fact to remember or forget shows hidden characters too', t(() => {
    return ['remember', 'forget'].every((name) => m.approvalView({ name, content: 'likes tea\u{e0041}' }).content === 'likes tea<U+E0041>');
  })],
  ['p155 approval: text with nothing hidden is shown exactly, with no extra note', t(() => {
    const text = 'héllo नमस्ते 🙂\n\tconst a = "<U+200B>";\n';
    const v = m.approvalView({ name: 'write_file', path: 'a', content: text });
    return v.content === text && !/cannot be seen/.test(v.note);
  })],
  ['p155 approval: the card marks exactly the characters the app treats as hidden (sandbox.rs is_invisible_or_direction, plus control characters)', t(() => {
    const rust = readFileSync('src-tauri/src/sandbox.rs', 'utf8');
    const body = rust.slice(rust.indexOf('fn is_invisible_or_direction'), rust.indexOf('\n}\n', rust.indexOf('fn is_invisible_or_direction')));
    const ranges = [...body.matchAll(/'\\u\{([0-9A-F]+)\}'(?:\.\.='\\u\{([0-9A-F]+)\}')?/g)].map((x) => [parseInt(x[1], 16), parseInt(x[2] || x[1], 16)]);
    if (ranges.length < 15) return false;
    let all = '', want = '';
    for (let c = 0; c <= 0x10ffff; c++) {
      if (c === 10 || (c >= 0xd800 && c <= 0xdfff)) continue;
      const ch = String.fromCodePoint(c);
      const hidden = (c !== 9 && (c <= 0x1f || (c >= 0x7f && c <= 0x9f))) || ranges.some(([a, b]) => c >= a && c <= b);
      all += ch; want += hidden ? '<U+' + c.toString(16).toUpperCase().padStart(4, '0') + '>' : ch;
    }
    return m.approvalView({ name: 'write_file', path: 'a', content: all }).content === want;
  })],
];

let failed = 0;
for (const [name, ok] of checks) {
  console.log((ok ? 'PASS ' : 'FAIL ') + name);
  if (!ok) failed++;
}
process.exit(failed ? 1 : 0);
