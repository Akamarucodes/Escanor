import { readFileSync } from 'node:fs';

let m;
try {
  const src = readFileSync('src/tools-ui.js', 'utf8');
  m = await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'));
} catch (e) {
  console.log('FAIL could not load src/tools-ui.js: ' + e.message);
  process.exit(1);
}

const A = 'analyze_javascript_application';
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
  ['approval: write_file shows full content and the replace warning', (() => {
    const v = m.approvalView({ name: 'write_file', path: 'src/a.js', content: 'line1\nline2' });
    return v.content === 'line1\nline2' && v.path === 'src/a.js' && /write/i.test(v.title) && /replaced/.test(v.note);
  })()],
  ['approval: write_file with empty content still shows a content box', m.approvalView({ name: 'write_file', path: 'a.js', content: '' }).content === ''],
  ['approval: run_tests has no path or content and warns about the network', (() => {
    const v = m.approvalView({ name: 'run_tests', path: '' });
    return v.content === null && v.path === '' && /network/i.test(v.note) && /test/i.test(v.title);
  })()],
  ['approval: analyze keeps the REA authorisation wording', (() => {
    const v = m.approvalView({ name: A, path: '/x' });
    return v.content === null && v.path === '/x' && /authorised/.test(v.note) && /REA/.test(v.title);
  })()],
  ['approval: unknown tool still gets a title', /mystery/.test(m.approvalView({ name: 'mystery', path: '' }).title)],
  ['done: write_file created', m.doneLabel('write_file', 'a.js', sum({ overwrote: false })) === 'write_file · a.js · created'],
  ['done: write_file overwrote', m.doneLabel('write_file', 'a.js', sum({ overwrote: true })) === 'write_file · a.js · overwrote'],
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
];

let failed = 0;
for (const [name, ok] of checks) {
  console.log((ok ? 'PASS ' : 'FAIL ') + name);
  if (!ok) failed++;
}
process.exit(failed ? 1 : 0);
