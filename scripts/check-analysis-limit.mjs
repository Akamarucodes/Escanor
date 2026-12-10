import { readFileSync } from 'node:fs';

// No time limit on an analysis (p109). The rules are tested where they live: watch_child with no limit (stop.rs), a run with no limit and the REA command line with
// REA's own limit at its largest value (rea.rs), ANALYSIS_LIMIT (backend.rs). This check keeps the pieces connected and the documents telling the same story:
// the analyze call uses ANALYSIS_LIMIT, the 30-minute constant is gone, the card says Stop ends an analysis, and nothing else that has a limit lost it.
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const backend = read('src-tauri/src/backend.rs');
const rea = read('src-tauri/src/rea.rs');
const stop = read('src-tauri/src/stop.rs');
const sandbox = read('src-tauri/src/sandbox.rs');
const toolsUi = read('src/tools-ui.js');
const readme = read('README.md');
const security = read('SECURITY.md');
const log = read('CHANGELOG.md');
const pkg = read('package.json');

const beforeTests = (text) => text.split(/\n#\[cfg\(test\)\]\nmod /)[0]; // the code above the first test module (a `#[cfg(test)] use` can come earlier)
const code = beforeTests(backend);
const unreleased = (log.split('\n## Unreleased')[1] || '').split('\n## ')[0];
const changed = (unreleased.split('### Changed')[1] || '').split('### ')[0];
const entry = changed.split('\n').find((l) => /time limit/i.test(l) && /analy/i.test(l)) || '';
const known = (readme.split('## Known limits')[1] || '').split('\n## ')[0];
const knownLine = known.split('\n').find((l) => /analys/i.test(l) && /time limit/i.test(l)) || '';
const secLines = security.split('\n').filter((l) => /time limit/i.test(l) && /analy/i.test(l)).join('\n');
const analyze = (toolsUi.split('if (name === ANALYZE) {')[1] || '').split('\n  }')[0];

const checks = [
  ['backend.rs: ANALYSIS_LIMIT is None (an analysis has no time limit of its own)', /pub const ANALYSIS_LIMIT: Option<Duration> = None;/.test(code)],
  ['backend.rs: the analyze call passes ANALYSIS_LIMIT to run_analysis', /run_analysis\(path, &out, ANALYSIS_LIMIT, &self\.stop, on_progress\)/.test(code)],
  ['backend.rs: the old 30-minute constant is gone', !/ANALYSIS_TIMEOUT/.test(code) && !/from_secs\(1800\)/.test(code)],
  ['backend.rs: the Allow card wait (10 minutes) and the test-run limit (60 seconds) are still there', /const APPROVAL_WAIT: Duration = Duration::from_secs\(600\);/.test(code) && /const TEST_TIMEOUT: Duration = Duration::from_secs\(60\);/.test(code)],
  ['stop.rs: watch_child takes the limit as an Option', /pub fn watch_child\(child: &mut Child, timeout: Option<Duration>,/.test(stop)],
  ['sandbox.rs: a test run still passes a limit to watch_child', /watch_child\(&mut child, Some\(timeout\),/.test(sandbox)],
  ['rea.rs: run_analysis takes the limit as an Option', /pub fn run_analysis\(\s*path: &str,\s*evidence_out: &std::path::Path,\s*timeout: Option<std::time::Duration>,/.test(rea)],
  ['rea.rs: rea_args sets --analysis-timeout-ms to 2147483647 (REA\'s own limit, 300000 by default, at its largest accepted value)', /"--analysis-timeout-ms",\s*"2147483647",/.test(beforeTests(rea))],
  ['tools-ui.js: the analyze card says there is no time limit and that Stop ends the analysis, and keeps the authorisation wording', /no time limit/i.test(analyze) && /Stop/.test(analyze) && /authorised/.test(analyze) && /many minutes/.test(analyze)],
  ['README.md (Known limits): no longer says large analyses can hit REA\'s time limit', !/can hit REA's own time limit/.test(readme)],
  ['README.md (Known limits): says an analysis has no time limit, that Stop ends it, and that REA keeps its memory limit (1,024 MiB by default)', /no time limit/i.test(knownLine) && /Stop/.test(knownLine) && /1,024 MiB/.test(knownLine) && /memory/i.test(knownLine)],
  ['SECURITY.md: says an analysis has no time limit and that Stop ends it', /no time limit/i.test(secLines) && /Stop/.test(secLines)],
  ['CHANGELOG.md (Unreleased, Changed): says the 30-minute limit of Escanor and REA\'s 5-minute limit per source file are gone, and that Stop ends an analysis', /30[- ]minute/i.test(entry) && /5[- ]minute/i.test(entry) && /Stop/.test(entry)],
  ['package.json lists this check as check:analysis-limit', /"check:analysis-limit":\s*"node scripts\/check-analysis-limit\.mjs"/.test(pkg)],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
