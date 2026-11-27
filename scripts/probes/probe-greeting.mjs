// Probe: does a model greet a second time after a tool result?
// Rebuilds the real history shape: system prompt, user request, assistant text + tool call (from a real
// gemini-flash-lite-latest call, so its extra_content/thought_signature is kept verbatim), tool result.
// Reads the system prompt from src-tauri/src/chat.rs (or PROMPT_FILE=path to test another prompt) and the key
// from Escanor's private key file (never printed). Usage: node scripts/probes/probe-greeting.mjs [--dry] [runs] [model ...]
// `node scripts/probes/probe-greeting.mjs --check-key` only reads the key file and says how many characters it has (no network).
// REAL=1 runs REA on PROBE_PATH (default: the VS Code media-preview folder) and sends the same condensed summary the app
// sends as the tool message (same fields as condense_summary in src-tauri/src/rea.rs, keys sorted like serde_json).
// STEP1_ONLY=1 STEP1_RUNS=8 only counts how often gemini-flash-lite-latest asks for a tool (no REA run, no second call).
// WANT_FIRST=greeted keeps only first replies that greeted. [runs] = number of fresh conversations.
// PACE_MS=13000 spaces the calls out to stay under gemini-3.5-flash's 5 requests per minute.
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir, homedir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2);
const keyFile = join(homedir(), 'Library', 'Application Support', 'com.vivekkumar.escanor', 'keys', 'com.vivekkumar.escanor__gemini-api-key.key');
function readKey() {
  let k = '';
  try { k = readFileSync(keyFile, 'utf8').trim(); } catch {}
  if (!k) { console.log('FAIL No Gemini key in ' + keyFile + '. Open Escanor Settings and paste the key there.'); process.exit(1); }
  return k;
}
if (args[0] === '--check-key') { console.log('key ok: ' + readKey().length + ' characters read from ' + keyFile); process.exit(0); }
const dry = args[0] === '--dry';
if (dry) args.shift();
const runs = /^\d+$/.test(args[0] || '') ? Number(args.shift()) : 3;
const models = args.length ? args : ['gemini-flash-lite-latest', 'gemini-3.5-flash'];

const prompt = process.env.PROMPT_FILE
  ? readFileSync(process.env.PROMPT_FILE, 'utf8').trim()
  : (readFileSync('src-tauri/src/chat.rs', 'utf8').match(/SYSTEM_PROMPT: &str = r#"([\s\S]*?)"#;/) || [])[1];
if (!prompt) { console.log('FAIL could not read the system prompt'); process.exit(1); }

const GREETING = 'Greetings, master';
const folder = process.env.PROBE_PATH || '/Applications/Visual Studio Code.app/Contents/Resources/app/extensions/media-preview';
const real = process.env.REAL === '1';
const pace = Number(process.env.PACE_MS || 1500);
const tool = { type: 'function', function: { name: 'analyze_javascript_application', description: "Statically analyse a local JavaScript/Electron application folder or .asar file with REA and return a summary (file counts, Electron windows, preload scripts, IPC) together with REA's stated limitations. The complete evidence is saved to disk. Only use this on software the user owns or is authorized to analyse.", parameters: { type: 'object', properties: { path: { type: 'string', description: 'Absolute path to an extracted JavaScript/Electron application folder or an .asar file' } }, required: ['path'] } } };
const writeFile = { type: 'function', function: { name: 'write_file', description: 'Write a text file inside the Escanor sandbox project folder (creating parent folders). The path must be relative to the sandbox, for example "src/add.js" or "add.test.js". Absolute paths, ".." and symlinks are refused. The user sees the full content and must approve every write. Writing to an existing file replaces it.', parameters: { type: 'object', properties: { path: { type: 'string', description: 'Path relative to the sandbox folder, for example src/add.js' }, content: { type: 'string', description: 'The complete new content of the file' } }, required: ['path', 'content'] } } };
const runTests = { type: 'function', function: { name: 'run_tests', description: 'Run the tests in the sandbox project folder with `node --test`. Test files are named *.test.js and use the built-in node:test and node:assert modules (no npm packages are available). The user must approve each run. Returns whether the tests passed, the exit code and the test output. The tests can only read and write inside the sandbox, have no environment variables and are stopped after a time limit.', parameters: { type: 'object', properties: {} } } };
const remember = { type: 'function', function: { name: 'remember', description: 'Save one short fact about the user so it is available in future chats. Call it only when the user asks you to remember something. The user sees the exact text and must approve every save.', parameters: { type: 'object', properties: { text: { type: 'string', description: 'The fact to remember, one short sentence of at most 300 characters' } }, required: ['text'] } } };
const forget = { type: 'function', function: { name: 'forget', description: 'Remove one saved fact about the user so it is no longer used in future chats. Call it only when the user asks you to forget something. Give the text of the fact as it is listed in what you were told to remember. The user sees the exact text and must approve every removal.', parameters: { type: 'object', properties: { text: { type: 'string', description: 'The text of the saved fact to remove' } }, required: ['text'] } } };
// The app sends all five tools (tool_definitions in src-tauri/src/backend.rs); TOOLS=one sends only the analyze tool.
const tools = process.env.TOOLS === 'one' ? [tool] : [tool, writeFile, runTests, remember, forget];
const sorted = (v) => Array.isArray(v) ? v.map(sorted) : (v && typeof v === 'object') ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v;
function condense(stdout) { // same fields as condense_summary in src-tauri/src/rea.rs
  const d = JSON.parse(stdout);
  if (d.error !== undefined) throw new Error('REA error ' + d.code + ': ' + d.message);
  const s = d.summary, nr = s.normalized_result, inner = nr.summary;
  const lim = nr.limitations || [];
  const unk = (nr.unknowns || []).filter((u) => !lim.some((l) => JSON.stringify(l) === JSON.stringify(u)));
  return sorted({ subject: { name: s.subject.name, path: s.subject.local_path }, statistics: inner.statistics, electron: inner.electron, coverage: nr.coverage, confidence: s.confidence, authority: s.authority, limitations: lim, unknowns: unk, evidence_bundle: d.evidence_bundle });
}
let toolResult = JSON.stringify({ files_examined: 12, parsed_javascript_files: 4, findings: 23, modules: 1, confidence: 'derived' });
const base = [{ role: 'system', content: prompt }, { role: 'user', content: 'analyze ' + folder }];
console.log('tools sent: ' + tools.map((t) => t.function.name).join(', '));
console.log('tool message: ' + (real ? 'real REA run on ' + folder : 'made-up 5-field summary') + ', pace ' + pace + ' ms');
console.log('prompt: ' + prompt.length + ' characters, mentions greeting rule: ' + prompt.includes(GREETING));
if (dry) { console.log('dry run: ' + base.length + ' base messages, models ' + models.join(', ') + ', runs ' + runs); process.exit(0); }

const key = readKey();
const URL = 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function call(model, messages, tools, extra) {
  const r = await fetch(URL, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key }, body: JSON.stringify({ model, messages, ...(tools ? { tools } : {}), ...(extra || {}) }) });
  const text = await r.text();
  let j = null; try { j = JSON.parse(text); } catch {}
  return { status: r.status, msg: j && j.choices && j.choices[0] && j.choices[0].message, raw: text.slice(0, 200) };
}

if (process.env.STEP1_ONLY === '1') { // only measure how often flash-lite asks for the tool at all
  const n = Number(process.env.STEP1_RUNS || 8);
  let withTool = 0, greeted = 0;
  for (let a = 1; a <= n; a++) {
    const r = await call('gemini-flash-lite-latest', base, tools);
    const names = r.msg && r.msg.tool_calls ? r.msg.tool_calls.map((c) => c.function.name) : [];
    if (names.length) withTool++;
    if (r.msg && String(r.msg.content || '').includes(GREETING)) greeted++;
    console.log('attempt ' + a + ': HTTP ' + r.status + ', tool calls: [' + names.join(', ') + '] ' + (r.msg ? JSON.stringify(String(r.msg.content || '(no text before the tool call)').slice(0, 110)) : 'NO MESSAGE: ' + r.raw));
    await sleep(pace);
  }
  console.log('summary: ' + withTool + ' of ' + n + ' attempts asked for a tool; ' + greeted + ' of ' + n + ' started with the greeting');
  process.exit(0);
}
if (real) {
  const out = join(tmpdir(), 'probe-evidence-' + Date.now() + '.json');
  const stdout = execFileSync('npx', ['-y', 'rea-agents@6.8.0', 'analyze-javascript-application', folder, '--detail', 'summary', '--evidence_output', out, '--json'], { maxBuffer: 64 * 1024 * 1024, timeout: 600000, stdio: ['ignore', 'pipe', 'ignore'] }).toString();
  toolResult = JSON.stringify(condense(stdout));
  console.log('real REA summary for the model: ' + toolResult.length + ' characters');
}
// Full run: every run is a fresh conversation. Step 1: flash-lite asks for the tool. Step 2: each model writes the final answer.
// Counts the greetings in the whole conversation (text before the tool call + final answer); the wanted number is exactly 1.
// WANT_FIRST=greeted keeps only first replies that greeted (the branch that doubled in the app).
const wantGreeted = process.env.WANT_FIRST === 'greeted';
const tally = {};
let noToolReplies = 0;
for (let i = 1; i <= runs; i++) {
  let first = null;
  for (let a = 1; a <= 6 && !first; a++) {
    const r = await call('gemini-flash-lite-latest', base, tools);
    await sleep(pace);
    const hasTool = r.status === 200 && r.msg && r.msg.tool_calls && r.msg.tool_calls.length;
    if (!hasTool) { noToolReplies++; continue; }
    if (wantGreeted && !String(r.msg.content || '').includes(GREETING)) continue;
    first = r;
  }
  if (!first) { console.log('run ' + i + ': no usable first reply in 6 attempts'); continue; }
  const firstGreeted = String(first.msg.content || '').includes(GREETING);
  const history = [...base, first.msg, { role: 'tool', tool_call_id: first.msg.tool_calls[0].id, content: toolResult }];
  for (const spec of models) {
    // A model can carry a request option: "gemini-3.5-flash@low" sends reasoning_effort "low" (timing and numbers are printed for every call).
    const [name, effort] = spec.split('@');
    const model = spec;
    const t0 = Date.now();
    const r = await call(name, history, tools, effort ? { reasoning_effort: effort } : undefined);
    const ms = Date.now() - t0;
    await sleep(pace);
    if (r.status !== 200 || !r.msg) { console.log('run ' + i + ' ' + model + ': HTTP ' + r.status + ' ' + r.raw.replace(/\s+/g, ' ')); continue; }
    const text = String(r.msg.content || '');
    const toolNames = r.msg.tool_calls ? r.msg.tool_calls.map((c) => c.function.name) : [];
    const known = new Set(toolResult.match(/\d+(?:\.\d+)?/g) || []);
    const said = [...new Set(text.match(/\d+(?:\.\d+)?/g) || [])];
    const invented = said.filter((n) => !known.has(n));
    console.log('run ' + i + ' ' + model + ': ' + (ms / 1000).toFixed(1) + ' s, ' + text.length + ' chars, tool calls [' + toolNames.join(', ') + '], numbers in answer ' + JSON.stringify(said) + ', NOT in the REA summary ' + JSON.stringify(invented));
    console.log('   answer: ' + JSON.stringify(text.slice(0, 600)));
    const finalGreeted = text.includes(GREETING);
    const total = (firstGreeted ? 1 : 0) + (finalGreeted ? 1 : 0);
    tally[model] = tally[model] || { 0: 0, 1: 0, 2: 0 };
    tally[model][total]++;
    console.log('run ' + i + ' ' + model + ': first reply greeted = ' + firstGreeted + ', final answer greeted = ' + finalGreeted + ' -> ' + total + ' greeting(s) | ' + JSON.stringify(text.slice(0, 70)));
  }
}
console.log('first replies from flash-lite without a tool call (not used): ' + noToolReplies);
for (const model of Object.keys(tally)) {
  const t = tally[model];
  console.log('summary ' + model + ': 0 greetings in ' + t[0] + ' runs, exactly 1 in ' + t[1] + ' runs, 2 (doubled) in ' + t[2] + ' runs');
}
