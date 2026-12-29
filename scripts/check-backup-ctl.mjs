// Chat backup in the desktop app (P231): the Settings controller (src/backup-ctl.js), its wiring, and that the desktop and browser versions read each
// other's files. Behaviour tests with pretend elements and a scripted app.
import { readFileSync } from 'node:fs';
import { createBackupController, MAX_FILE_BYTES } from '../src/backup-ctl.js';
import { parseBackup, makeBackup } from '../web/backup.js';
import { DESKTOP_ONLY_BOXES } from '../web/boot.js';

const checks = [];
async function check(name, fn) {
  let ok = false;
  try { ok = (await fn()) === true; } catch (e) { console.log('     threw: ' + (e && e.message || e)); }
  checks.push([name, ok]);
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const tick = () => new Promise((r) => setTimeout(r, 0));
const el = () => ({ textContent: '', disabled: false, value: '', files: null, clicks: 0, listeners: {},
  addEventListener(t, f) { this.listeners[t] = f; }, click() { this.clicks++; } });
function setup(o = {}) {
  const ui = { busy: false }, calls = [], reloads = [], logs = [];
  const parts = { download: el(), restore: el(), input: el(), status: el() };
  createBackupController && createBackupController(Object.assign({}, parts, {
    invoke: (c, a) => { calls.push([c, a]); return o.invoke ? o.invoke(c, a, ui) : Promise.resolve(c === 'backup_chats' ? { path: '/Users/s/Downloads/escanor-chats-2026-03-05.json', chats: 2, messages: 5, tooLargeForWeb: false } : { chats: 1, messages: 3 }); },
    busy: () => ui.busy, reload: () => { reloads.push(1); return Promise.resolve(); }, now: () => new Date(2026, 2, 5, 23, 30), log: (...a) => logs.push(a),
  }));
  const press = async (e, type = 'click') => { e.listeners[type]({ target: e }); for (let i = 0; i < 8; i++) await tick(); };
  const choose = async (file) => { parts.input.files = [file]; await press(parts.input, 'change'); };
  return { ...parts, ui, calls, reloads, logs, press, choose };
}
const file = (text, size) => ({ size: size === undefined ? text.length : size, text: () => Promise.resolve(text) });

await check('Download sends the local date and says how much was saved and where', async () => {
  const t = setup(); await t.press(t.download);
  return same(t.calls, [['backup_chats', { date: '2026-03-05' }]]) && t.status.textContent === 'Saved 2 chats (5 messages) to /Users/s/Downloads/escanor-chats-2026-03-05.json.' && t.download.disabled === false;
});
await check('Download says when the file is too large for the browser version', async () => {
  const t = setup({ invoke: () => Promise.resolve({ path: '/p', chats: 1, messages: 1, tooLargeForWeb: true }) }); await t.press(t.download);
  return /Saved 1 chat \(1 message\) to \/p\..*browser version/.test(t.status.textContent);
});
await check('a failed download says why', async () => {
  const t = setup({ invoke: () => Promise.reject('The chat "x" contains the API key you saved.') }); await t.press(t.download);
  return t.status.textContent === 'No backup was made: The chat "x" contains the API key you saved.' && t.download.disabled === false && t.logs.length === 1;
});
await check('while one is running a second press does nothing', async () => {
  let done; const t = setup({ invoke: () => new Promise((r) => { done = r; }) });
  await t.press(t.download); await t.press(t.download); await t.press(t.restore);
  const ok = t.calls.length === 1 && t.download.disabled === true && t.restore.disabled === true && t.input.clicks === 0;
  done({ path: '/p', chats: 1, messages: 1 }); await tick(); await tick();
  return ok && t.download.disabled === false;
});
await check('Restore opens the file chooser, sends the text of the file, and loads the chats again', async () => {
  const t = setup(); await t.press(t.restore); t.input.value = 'C:\\x'; await t.choose(file('{"a":1}'));
  return t.input.clicks === 1 && same(t.calls, [['restore_chats', { text: '{"a":1}' }]]) && t.reloads.length === 1 && t.input.value === '' && t.status.textContent === 'Added 1 chat (3 messages).';
});
await check('a file with no chats adds nothing and reloads nothing', async () => {
  const t = setup({ invoke: () => Promise.resolve({ chats: 0, messages: 0 }) }); await t.choose(file('{}'));
  return t.reloads.length === 0 && t.status.textContent === 'The file has no chats, so nothing was added.';
});
await check('a refused file says why and that nothing changed', async () => {
  const t = setup({ invoke: () => Promise.reject('The file is not JSON text.') }); await t.choose(file('zz'));
  return t.status.textContent === 'Not restored: The file is not JSON text. Nothing was changed.' && t.reloads.length === 0;
});
await check('a file over the size limit is not read', async () => {
  let read = 0; const t = setup(); await t.choose({ size: MAX_FILE_BYTES + 1, text: () => { read++; return Promise.resolve(''); } });
  return read === 0 && t.calls.length === 0 && /larger than 256 MB/.test(t.status.textContent);
});
await check('nothing is restored while a reply is being made', async () => {
  const t = setup(); t.ui.busy = true; await t.press(t.restore); await t.choose(file('{}'));
  return t.input.clicks === 0 && t.calls.length === 0 && /Wait for the reply/.test(t.status.textContent);
});
await check('a reply that starts during the restore is not redrawn over: the chats show at the next start', async () => {
  const t = setup({ invoke: (c, a, ui) => { ui.busy = true; return Promise.resolve({ chats: 2, messages: 2 }); } }); await t.choose(file('{}'));
  return t.reloads.length === 0 && t.status.textContent === 'Added 2 chats (2 messages). They show the next time you open Escanor.';
});

const rust = readFileSync(new URL('../src-tauri/src/backup.rs', import.meta.url), 'utf8');
const fixture = (name) => rust.match(new RegExp('const ' + name + ': &str = r#"(.*)"#;'))[1];
await check('the browser version restores the file the desktop app writes, pictures and all, keeping only the cut mark of a card', () => {
  const chats = parseBackup(fixture('DESKTOP_FILE')).chats;
  return chats.length === 2 && chats[0].msgs[0].imgs[0].dataUrl === 'data:image/png;base64,AAAA' && same(chats[0].msgs[1].ev, { cut: 'stopped' }) &&
    chats[0].at === 1767000000000 && !('at' in chats[1]);
});
await check('the desktop test file for the browser format is exactly what the browser version writes', () => {
  const text = fixture('WEB_FILE'), data = JSON.parse(text);
  return makeBackup(data.chats) === text && parseBackup(text).chats.length === 1;
});

const html = readFileSync(new URL('../src/index.html', import.meta.url), 'utf8');
const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const lib = readFileSync(new URL('../src-tauri/src/lib.rs', import.meta.url), 'utf8');
await check('index.html has the Settings box with its two buttons, a hidden file input and a status that is read out', () =>
  /<h3>Chat backup<\/h3>\s*<div class="keypanel" id="chatBackupBox">/.test(html) && /<button[^>]*id="chatBackupSave"[^>]*>Download chats<\/button>/.test(html) &&
  /<button[^>]*id="chatBackupRestore"[^>]*>Restore chats<\/button>/.test(html) && /<input[^>]*id="chatBackupFile"[^>]*type="file"[^>]*hidden/.test(html) && /id="chatBackupStatus"[^>]*role="status"/.test(html));
await check('the browser version hides this box (it adds its own)', () => DESKTOP_ONLY_BOXES.includes('chatBackupBox'));
await check('main.js wires the box, and reloads the chats through the chat list', () =>
  /createBackupController\(\{[\s\S]{0,500}chatBackupSave[\s\S]{0,500}reload: function \(\) \{ return chatsCtl\.load\(\); \}/.test(main));
await check('lib.rs registers the two commands', () => /backup::backup_chats,/.test(lib) && /backup::restore_chats,/.test(lib));

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
