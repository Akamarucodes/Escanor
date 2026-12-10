import { readFileSync } from 'node:fs';

// The overwrite card (p108). The rules are tested where they live: the line diff in check-diff.mjs, what the card says in check-tools-ui.mjs and
// check-approval-ctl.mjs, what the app sends (replaces) in Rust (reader.rs existing_for_write, backend.rs replaces_backend_tests, agent.rs). This check keeps the
// pieces connected and the documents telling the same story: the app asks the backend only for a card that is shown, the page imports the diff, the styles exist.
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const agent = read('src-tauri/src/agent.rs');
const backend = read('src-tauri/src/backend.rs');
const reader = read('src-tauri/src/reader.rs');
const toolsUi = read('src/tools-ui.js');
const ctl = read('src/approval-ctl.js');
const css = read('src/styles.css');
const readme = read('README.md');
const security = read('SECURITY.md');
const log = read('CHANGELOG.md');
const pkg = read('package.json');

const handle = (agent.split('fn handle_call(')[1] || '').split('\n/// What the UI is shown')[0];
const realImpl = (backend.split('impl Backend for RealBackend')[1] || '').split('\n}\n')[0];
const unreleased = (log.split('\n## Unreleased')[1] || '').split('\n## ')[0];
const changed = (unreleased.split('### Changed')[1] || '').split('### ')[0];
const entry = changed.split('\n').find((l) => /replac/i.test(l) && /(diff|compar|what (it|the write) replaces|what changes)/i.test(l)) || '';
const row = readme.split('\n').find((l) => l.startsWith('| Allow cards')) || '';
const secLine = security.split('\n').find((l) => l.startsWith('- **A tool call waits for your Allow')) || '';

const checks = [
  ['agent.rs: the request event carries an optional replaces that is left out of the JSON when there is none', /pub struct Replaces/.test(agent) && /replaces: Option<Replaces>/.test(agent)],
  ['agent.rs: handle_call asks the backend what a write replaces only for a call that shows a card (a granted call is not looked at)', /let replaces = if auto \{ None \} else \{ backend\.replaces\(&call\) \}/.test(handle) && /replaces \}\)/.test(handle)],
  ['agent.rs: the Backend trait has replaces with None as the default', /fn replaces\(&mut self, _call: &ToolCall\) -> Option<Replaces> \{\s*None\s*\}/.test(agent)],
  ['backend.rs: RealBackend answers replaces for a write_file call from reader::existing_for_write in this chat\'s folder', /fn replaces\(&mut self, call: &ToolCall\)/.test(realImpl) && /reader::existing_for_write\(&self\.sandbox_root/.test(realImpl)],
  ['reader.rs defines pub fn existing_for_write and the Existing answer', /pub fn existing_for_write\(/.test(reader) && /pub enum Existing/.test(reader)],
  ['tools-ui.js imports diffLines from ./diff.js', /import \{[^}]*\bdiffLines\b[^}]*\} from "\.\/diff\.js"/.test(toolsUi)],
  ['approval-ctl.js draws the diff and the replaces line with the classes the styles know', /approval-diff/.test(ctl) && /approval-replaces/.test(ctl) && /diff-add/.test(ctl) && /diff-del/.test(ctl) && /diff-same/.test(ctl) && /diff-gap/.test(ctl)],
  ['styles.css styles the diff box, its added, removed, unchanged and folded rows and the replaces line', ['.approval-diff', '.diff-add', '.diff-del', '.diff-same', '.diff-gap', '.approval-replaces'].every((c) => css.includes(c + ' {') || css.includes(c + ','))],
  ['styles.css: the diff box scrolls like the content box (max-height and overflow)', /\.approval-diff\s*\{[^}]*max-height[^}]*overflow/.test(css)],
  ['README.md: the Allow cards row says a write over an existing file shows what it replaces, line by line', /over a file that (already )?exists[^|]*(shows|says)[^|]*(replaces|changes)/i.test(row) && /red/i.test(row) && /green/i.test(row)],
  ['README.md: says a file that is large, not text or linked is not shown', /(larger than|more than) 16,000 bytes/.test(row) && /not text/i.test(row)],
  ['SECURITY.md: the Allow line says the card of a replacing write shows the old text, that the old text goes to the card only and never to the model', /replac[^.]*shows?[^.]*(text|comparison|diff)/i.test(secLine) && /never to the model|not to the model|not sent to the model/i.test(secLine)],
  ['SECURITY.md: says what is not shown (larger than 16,000 bytes, not text, a second name on disk) and that the card says why', /16,000 bytes/.test(secLine) && /second name|hard link/.test(secLine) && /says why/.test(secLine)],
  ['CHANGELOG.md (Unreleased, Changed): says the card of a write over an existing file shows what it replaces, in red and green', entry !== '' && /red/i.test(entry) && /green/i.test(entry)],
  ['CHANGELOG.md: the entry says a file that cannot be compared is not shown and the card says why', /not shown/i.test(entry) && /(why|reason)/i.test(entry)],
  ['package.json lists check:diff and check:overwrite-diff', /"check:diff":\s*"node scripts\/check-diff\.mjs"/.test(pkg) && /"check:overwrite-diff":\s*"node scripts\/check-overwrite-diff\.mjs"/.test(pkg)],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
