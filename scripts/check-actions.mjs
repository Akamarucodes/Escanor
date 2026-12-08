import { readFileSync } from 'node:fs';

let m;
let source = '';
try {
  source = readFileSync('src/actions-ui.js', 'utf8');
  m = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
} catch (e) {
  console.log('FAIL could not load src/actions-ui.js: ' + e.message);
  process.exit(1);
}

const main = readFileSync('src/main.js', 'utf8');
const html = readFileSync('src/index.html', 'utf8');
const css = readFileSync('src/styles.css', 'utf8');
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const lib = readFileSync('src-tauri/src/lib.rs', 'utf8');
const store = readFileSync('src-tauri/src/store.rs', 'utf8');
const backend = readFileSync('src-tauri/src/backend.rs', 'utf8');
const settings = html.slice(html.indexOf('id="settings"'));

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
const render = (list) => { const box = makeDoc().createElement('div'); m.renderActions(box, m.actionRows(list), makeDoc()); return box; };

const T0 = new Date(2026, 10, 3, 12, 5).getTime(); // local time, so the check holds in any time zone
const LIST = [
  { id: 3, tool: 'write_file', detail: 'src/a.js (3 bytes)', outcome: 'ran', error: null, created_ms: T0 },
  { id: 2, tool: 'forget', detail: 'The master likes tea.', outcome: 'denied', error: null, created_ms: T0 - 60000 },
  { id: 1, tool: 'run_tests', detail: '', outcome: 'failed', error: 'tests timed out', created_ms: T0 - 120000 },
];

const checks = [
  ['rows keep the order and use readable tool and outcome labels', t(() => { const r = m.actionRows(LIST); return same(r.map((x) => x.tool), ['Write file', 'Forget', 'Run tests']) && same(r.map((x) => x.outcome), ['Allowed, ran', 'Denied', 'Allowed, failed']) && same(r.map((x) => x.kind), ['ran', 'denied', 'failed']); })],
  ['the time is local, as YYYY-MM-DD HH:MM', t(() => m.actionRows(LIST)[0].time === '2026-11-03 12:05')],
  ['every tool Escanor has gets a label, an unknown tool shows its own name', t(() => same(['analyze_javascript_application', 'read_file', 'read_evidence', 'remember', 'mystery_tool'].map((n) => m.actionRows([{ tool: n, outcome: 'ran', created_ms: T0 }])[0].tool), ['Analyze app', 'Read file', 'Read evidence', 'Remember', 'mystery_tool']))],
  ['entries that are not objects, have no tool or an unknown outcome are skipped', t(() => m.actionRows([null, 5, { outcome: 'ran' }, { tool: 'run_tests', outcome: 'maybe' }, LIST[0]]).length === 1)],
  ['anything that is not an array gives no rows', t(() => m.actionRows(undefined).length === 0 && m.actionRows({}).length === 0 && m.actionRows('x').length === 0)],
  ['an empty log says nothing has run and no longer claims that every tool asks first', t(() => { const b = render([]); return find(b, 'al-empty').length === 1 && /Nothing has run yet/.test(b.textContent) && !/every tool/i.test(b.textContent) && b.className === 'actionlog'; })],
  ['one row per entry, marked with its outcome', t(() => { const b = render(LIST); return find(b, 'al-row').length === 3 && find(b, 'al-ran').length === 1 && find(b, 'al-denied').length === 1 && find(b, 'al-failed').length === 1; })],
  ['the detail and the error appear only when the entry has them', t(() => { const b = render(LIST); return find(b, 'al-detail').length === 2 && find(b, 'al-error').length === 1 && find(b, 'al-error')[0].textContent === 'tests timed out'; })],
  ['a call that a chat grant allowed gets a plain marker, a call that was asked or has no decision gets none', t(() => { const r = m.actionRows([{ ...LIST[0], decision: 'grant' }, { ...LIST[1], decision: 'asked' }, LIST[2]]); return r[0].how === 'Allowed by a chat grant' && r[1].how === '' && r[2].how === ''; })],
  ['a decision that is not grant or always (any other text) adds no marker', t(() => ['maybe', '', null, 5, 'GRANT', 'ALWAYS', 'Always', 'chat', 'asked'].every((d) => m.actionRows([{ ...LIST[0], decision: d }])[0].how === ''))],
  ['a call that a saved Always allow covered gets its own marker, different from the chat grant marker', t(() => { const r = m.actionRows([{ ...LIST[0], decision: 'always' }, { ...LIST[1], decision: 'grant' }]); return r[0].how === 'Allowed by Always allow' && r[1].how === 'Allowed by a chat grant' && r[0].how !== r[1].how; })],
  ['the always marker is drawn in the head of its row, once', t(() => { const b = render([{ ...LIST[0], decision: 'always' }, LIST[1]]); const how = find(b, 'al-how'); return how.length === 1 && how[0].textContent === 'Allowed by Always allow' && find(b, 'al-head')[0].children.includes(how[0]); })],
  ['the marker is drawn in the head of its row, once, only for granted rows', t(() => { const b = render([{ ...LIST[0], decision: 'grant' }, LIST[1]]); const how = find(b, 'al-how'); return how.length === 1 && how[0].textContent === 'Allowed by a chat grant' && find(b, 'al-head')[0].children.includes(how[0]); })],
  ['styles.css styles the marker', /\.al-how\s*\{/.test(css)],
  ['markup in a detail stays plain text', t(() => { const evil = '<img src=x onerror=alert(1)>'; const b = render([{ tool: 'remember', detail: evil, outcome: 'ran', created_ms: T0 }]); return find(b, 'al-detail')[0].textContent === evil; })],
  ['rendering again replaces the old rows', t(() => { const box = makeDoc().createElement('div'); m.renderActions(box, m.actionRows(LIST), makeDoc()); m.renderActions(box, m.actionRows([LIST[0]]), makeDoc()); return find(box, 'al-row').length === 1; })],
  ['actions-ui.js builds nodes without innerHTML, outerHTML or insertAdjacentHTML', !/innerHTML|outerHTML|insertAdjacentHTML/.test(source)],
  ['index.html: the Settings dialog has an Activity section with #actionLog after the voice box', /<h3[^>]*>Activity<\/h3>/.test(settings) && settings.includes('id="actionLog"') && settings.indexOf('id="actionLog"') > settings.indexOf('id="voiceBox"')],
  ['main.js: imports actionRows and renderActions from ./actions-ui.js', /import\s*\{[^}]*\bactionRows\b[^}]*\brenderActions\b[^}]*\}\s*from\s*"\.\/actions-ui\.js"/.test(main)],
  ['main.js: loadActions asks the controller in actions-ctl.js, which draws into #actionLog with renderActions(actionRows(list))', /function loadActions\(\) \{ return actionsCtl\.load\(\); \}/.test(main) && /render: function \(list\) \{ renderActions\(\$\("actionLog"\), actionRows\(list\), document\); \}/.test(main) && /invoke\("load_actions"\)/.test(readFileSync('src/actions-ctl.js', 'utf8'))],
  ['actions-ctl.js: a failed load is logged', /opts\.log\("load_actions failed"/.test(readFileSync('src/actions-ctl.js', 'utf8'))],
  ['main.js: opening Settings reloads the log', /function openSettings\(\)[\s\S]{0,300}loadActions\(\)/.test(main)],
  ['main.js: still no innerHTML, outerHTML or insertAdjacentHTML', !/innerHTML|outerHTML|insertAdjacentHTML/.test(main)],
  ['styles.css: the log box, rows, outcome colours, detail and error', ['.actionlog {', '.al-row {', '.al-denied', '.al-failed', '.al-detail {', '.al-error {', '.al-empty {'].every((s) => css.includes(s))],
  ['store.rs: add_action, list_actions and the load_actions command', /pub fn add_action\(/.test(store) && /pub fn list_actions\(/.test(store) && /#\[tauri::command\]\s*pub fn load_actions\(/.test(store)],
  ['lib.rs: load_actions is registered', lib.includes('store::load_actions')],
  ['backend.rs: chat_agent logs every event through log_action', /fn log_action\(/.test(backend) && /log_action\(&mut actions, store\.inner\(\), &shown, now_ms\)/.test(backend)],
  ['package.json: check:actions script', pkg.scripts['check:actions'] === 'node scripts/check-actions.mjs'],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
