// P274: "How should Escanor answer you?" in Settings. The text is saved, sent with every chat message in the desktop app and the browser version,
// and never with the request for a chat title. This file holds the window and web checks; the desktop side is tested by cargo (instructions_tests).
import { readFileSync } from 'node:fs';

const read = (p) => { try { return readFileSync(p, 'utf8'); } catch (e) { return ''; } };
const checks = [];
const pending = [];
function check(name, fn) {
  const at = checks.push([name, false]) - 1;
  pending.push((async () => { try { checks[at][1] = (await fn()) === true; } catch (e) { console.log('     ' + name + ' threw: ' + (e && e.message || e)); } })());
}
const tick = () => new Promise((r) => setTimeout(r, 0));

const { createInstructions, SAVE_AFTER_MS } = await import('../src/instructions-ctl.js');

/* A controller over a pretend app and clock. answers.get / answers.set decide what the app says. */
function setup(answers = {}) {
  const calls = [], said = [], timers = new Map();
  let n = 0;
  const box = { value: '' };
  const ctl = createInstructions({
    invoke: (command, args) => { calls.push([command, args]); const f = command === 'get_instructions' ? answers.get : answers.set; return f ? f(args) : Promise.resolve(command === 'get_instructions' ? '' : null); },
    box, tell: (text, bad) => said.push([text, !!bad]), log: () => {},
    later: (fn, ms) => { timers.set(++n, { fn, ms }); return n; }, cancel: (id) => timers.delete(id)
  });
  const run = async () => { for (const [id, t] of [...timers]) { timers.delete(id); t.fn(); } await tick(); };
  const saves = () => calls.filter((c) => c[0] === 'set_instructions').map((c) => c[1].text);
  const type = (text) => { box.value = text; ctl.edited(); };
  return { ctl, box, calls, said, timers, run, saves, type, last: () => said[said.length - 1] };
}

check('load puts the saved text in the box', async () => { const s = setup({ get: () => Promise.resolve('Be brief.') }); await s.ctl.load(); return s.box.value === 'Be brief.'; });
check('typing saves nothing at once, and saves the newest text after a pause', async () => {
  const s = setup(); s.type('Be'); s.type('Be brief'); const before = s.saves().length; const waits = [...s.timers.values()].map((t) => t.ms);
  await s.run();
  return before === 0 && JSON.stringify(waits) === JSON.stringify([SAVE_AFTER_MS]) && JSON.stringify(s.saves()) === JSON.stringify(['Be brief']);
});
check('a save that worked says Saved', async () => { const s = setup(); s.type('x'); await s.run(); return s.last()[0] === 'Saved' && s.last()[1] === false; });
check('leaving the box saves at once, and once', async () => { const s = setup(); s.type('x'); s.ctl.flush(); await tick(); await s.run(); return JSON.stringify(s.saves()) === JSON.stringify(['x']); });
check('an unchanged text is not saved again', async () => { const s = setup({ get: () => Promise.resolve('same') }); await s.ctl.load(); s.type('same'); await s.run(); s.ctl.flush(); await tick(); return s.saves().length === 0; });
check('a save that failed says why', async () => {
  const s = setup({ set: () => Promise.reject('disk full') }); s.type('x'); await s.run();
  return s.last()[1] === true && s.last()[0].includes('disk full');
});
check('saves go one at a time and the newest text is the last one sent', async () => {
  let release; const s = setup({ set: () => new Promise((r) => { release = r; }) });
  s.type('one'); await s.run(); s.type('two'); await s.run(); s.type('three'); await s.run();
  const during = s.saves().length; release(); await tick(); release(); await tick();
  return during === 1 && JSON.stringify(s.saves()) === JSON.stringify(['one', 'three']);
});
check('a stored text that arrives after the person typed does not replace what they typed', async () => {
  let give; const s = setup({ get: () => new Promise((r) => { give = r; }) });
  const loading = s.ctl.load(); s.type('new words'); give('old words'); await loading; return s.box.value === 'new words';
});
check('opening Settings again before an edit is saved keeps the edit', async () => {
  const s = setup({ get: () => Promise.resolve('old') }); await s.ctl.load(); s.type('newer'); await s.ctl.load(); return s.box.value === 'newer';
});
check('a load that failed says so and saves nothing', async () => { const s = setup({ get: () => Promise.reject('locked') }); await s.ctl.load(); await s.run(); return s.last()[1] === true && s.saves().length === 0; });

/* ---- the page ---- */
const html = read('src/index.html'), main = read('src/main.js'), css = read('src/styles.css');
check('index.html: a labelled multi-line box in the Personality section, with the same limit as the app', () => {
  const m = html.match(/<textarea[^>]*id="userInstructions"[^>]*>/), at = html.indexOf('id="userInstructions"');
  const rust = read('src-tauri/src/chat.rs').match(/MAX_INSTRUCTION_CHARS: usize = (\d+);/);
  return !!m && !!rust && m[0].includes('maxlength="' + rust[1] + '"') && at > html.indexOf('<h3>Personality</h3>') && at < html.indexOf('<h3>Permissions</h3>') && /How should Escanor answer you\?/.test(html);
});
check('index.html: the hint says the text is sent with every message', () => /sent to your model provider with every message/i.test(html));
check('index.html: a status line that screen readers hear', () => /id="instructionsStatus"[^>]*role="status"/.test(html));
check('main.js: the controller is built, fed by typing and leaving the box, and loaded when Settings opens', () =>
  /createInstructions\(\{/.test(main) && /\$\("userInstructions"\)\.addEventListener\("input", instructionsCtl\.edited\)/.test(main) &&
  /\$\("userInstructions"\)\.addEventListener\("change", instructionsCtl\.flush\)/.test(main) && /function openSettings\(\) \{[^}]*instructionsCtl\.load\(\)/.test(main));
check('styles.css: the box has a rule', () => /#userInstructions\s*\{/.test(css));

/* ---- the browser version ---- */
const chat = await import('../web/chat.js');
const { createWebStore } = await import('../web/store.js');
const { createShim } = await import('../web/shim.js');
class Mem { constructor() { this.m = new Map(); } getItem(k) { return this.m.has(k) ? this.m.get(k) : null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } }

check('web: the words above the instructions are the desktop ones', () => {
  const rust = read('src-tauri/src/chat.rs').match(/INSTRUCTIONS_HEADER: &str = "([^"]*)";/);
  return !!rust && chat.promptWithInstructions('BASE', 'Be brief.') === 'BASE\n\n' + rust[1] + '\nBe brief.';
});
check('web: empty instructions leave the prompt alone', () => chat.promptWithInstructions('BASE', '  \n ') === 'BASE' && chat.promptWithInstructions('BASE', undefined) === 'BASE');
check('web: the store keeps the cleaned text across a reload', () => {
  const storage = new Mem(); createWebStore({ storage }).setInstructions('  Be\u0000 brief.\r\nUse points.  ');
  return createWebStore({ storage }).getInstructions() === 'Be brief.\nUse points.';
});
check('web: nothing saved is empty, and empty clears', () => {
  const s = createWebStore({ storage: new Mem() }); const first = s.getInstructions(); s.setInstructions('a'); s.setInstructions(''); return first === '' && s.getInstructions() === '';
});
check('web: a long text is cut at 1500 characters, not halving an emoji', () => {
  const s = createWebStore({ storage: new Mem() }); s.setInstructions('😀'.repeat(2000)); return Array.from(s.getInstructions()).length === 1500 && s.getInstructions() === '😀'.repeat(1500);
});

async function asked(command, args) {
  const storage = new Mem(), store = createWebStore({ storage }), bodies = [];
  store.saveKey('gemini', 'k-test-1234567890');
  const end = 'data: {"choices":[{"index":0,"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n';
  const fetchFn = (url, init) => { bodies.push(JSON.parse(init.body)); let sent = false; return Promise.resolve({ ok: true, status: 200, text: async () => '', body: { getReader: () => ({ read: () => Promise.resolve(sent ? { done: true } : (sent = true, { done: false, value: new TextEncoder().encode(end) })), cancel: () => Promise.resolve() }) } }); };
  const shim = createShim({ store, fetch: fetchFn });
  const Channel = shim.core.Channel;
  if (args.onEvent) args = { ...args, onEvent: new Channel() };
  await shim.core.invoke('set_instructions', { text: 'ANSWER-IN-VERSE' });
  const back = await shim.core.invoke('get_instructions');
  await shim.core.invoke(command, args);
  return { back, system: bodies[0].messages[0] };
}
check('web: a chat message is sent with the instructions in the system prompt', async () => {
  const r = await asked('chat_agent', { chatId: 1, messages: [{ role: 'user', content: 'hi' }], onEvent: { onmessage: () => {} } });
  return r.back === 'ANSWER-IN-VERSE' && r.system.role === 'system' && r.system.content.endsWith('\nANSWER-IN-VERSE');
});
check('web: the request for a chat title does not carry them', async () => {
  const r = await asked('suggest_title', { text: 'hi' });
  return r.back === 'ANSWER-IN-VERSE' && r.system.content === chat.TITLE_PROMPT;
});

await Promise.all(pending);
let failed = 0;
for (const [name, ok] of checks) if (!ok) { failed++; console.log('FAIL ' + name); }
console.log(failed ? `${failed} of ${checks.length} checks FAILED` : `all ${checks.length} checks passed`);
process.exit(failed ? 1 : 0);
