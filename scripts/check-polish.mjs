import { readFileSync } from 'node:fs';

const main = readFileSync('src/main.js', 'utf8');
const html = readFileSync('src/index.html', 'utf8');
const css = readFileSync('src/styles.css', 'utf8');
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const lib = readFileSync('src-tauri/src/lib.rs', 'utf8');
const store = readFileSync('src-tauri/src/store.rs', 'utf8');
const rail = html.slice(html.indexOf('<aside'), html.indexOf('</aside>'));

const checks = [
  ['index.html: a Settings button in the rail', /<button[^>]*id="navSettings"/.test(rail)],
  ['index.html: the Settings dialog is hidden at start, is a modal dialog and has a title', /<div[^>]*id="settings"[^>]*role="dialog"[^>]*aria-modal="true"[^>]*hidden|<div[^>]*id="settings"[^>]*hidden[^>]*role="dialog"[^>]*aria-modal="true"/.test(html) && /id="settingsTitle"/.test(html)],
  ['index.html: the dialog has a Close button', /<button[^>]*id="settingsClose"/.test(html)],
  ['index.html: the rail no longer holds the voice panel', !rail.includes('id="voiceBox"') && !rail.includes('voicebox')],
  ['index.html: the dialog names its Voice section', /<h3[^>]*>Voice<\/h3>/.test(html)],
  ['main.js: opening the dialog and closing it go through the Settings modal (src/modal.js shows or hides it)', /function openSettings\(\) \{ settingsModal\.open\(\)/.test(main) && /function closeSettings\(\) \{ settingsModal\.close\(\)/.test(main)],
  ['main.js: the Settings button, the Close button, the backdrop and Escape all close or open it', /\$\("navSettings"\)\.addEventListener\("click"[\s\S]{0,120}openSettings\(\)/.test(main) && /\$\("settingsClose"\)\.addEventListener\("click"[\s\S]{0,120}closeSettings\(\)/.test(main) && /createModal\(\{ dialog: \$\("settings"\)[^}]*onBackdrop: closeSettings \}\)/.test(main) && /ev\.key === "Escape"[\s\S]{0,200}closeSettings\(\)/.test(main)],
  ['main.js: opening Settings does not stop a voice preview, closing it does not either (only the panel moves)', !/function closeSettings\(\)[^}]*stopSpeech/.test(main)],
  ['the chat list (the history rows with their ask-first delete, the tabs) is made by createChats from ./chats-ctl.js, which imports the chat-state helper afterDelete; what it does is tested by running it in check-chats-ctl.mjs', /import\s*\{[^}]*\bcreateChats\b[^}]*\}\s*from\s*"\.\/chats-ctl\.js"/.test(main) && /import\s*\{[^}]*\bafterDelete\b[^}]*\}\s*from\s*"\.\/chat-state\.js"/.test((() => { try { return readFileSync('src/chats-ctl.js', 'utf8'); } catch (e) { return ''; } })())],
  ['main.js: still no innerHTML, outerHTML or insertAdjacentHTML', !/innerHTML|outerHTML|insertAdjacentHTML/.test(main)],
  ['styles.css: settings dialog, backdrop, card and close button', ['.settings {', '.settings-card {', '.settings-close {'].every((s) => css.includes(s))],
  ['styles.css: the hidden attribute really hides the dialog', /\.settings\[hidden\] \{\s*display: none/.test(css)],
  ['styles.css: history row delete button and confirm row', ['.hist-row {', '.hist-del {', '.hist-confirm {'].every((s) => css.includes(s))],
  ['store.rs: delete_chat exists as a method and as a Tauri command', /pub fn delete_chat\(&self, id: i64\) -> R<bool>/.test(store) && /#\[tauri::command\]\s*pub fn delete_chat\(/.test(store)],
  ['lib.rs: the delete_chat command is registered', lib.includes('store::delete_chat')],
  ['package.json: check:polish and check:chat-state scripts', pkg.scripts['check:polish'] === 'node scripts/check-polish.mjs' && pkg.scripts['check:chat-state'] === 'node scripts/check-chat-state.mjs'],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
