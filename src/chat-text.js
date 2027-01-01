// Settings > This chat: the chat you are in as a Markdown file (p251). The text is made here; the desktop app writes it into Downloads
// (save_chat_text in src-tauri/src/backup.rs) and the browser version downloads it (web/shim.js). Both refuse a text that holds a saved key.
// What was said is written as it is, so code blocks stay as written. Pictures and attached files are only named. Step chips and cards are left out.
import { splitMessage } from './attach.js';

// The fence of a code block that is still open at the end of `text`, or ''. Without it a cut-off reply would take the next speakers into its code.
function openFence(text) {
  let open = '';
  for (const line of text.split('\n')) {
    const found = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line.replace(/\r$/, ''));
    if (!found) continue;
    const [, fence, rest] = found;
    if (!open) { if (fence[0] === '~' || !rest.includes('`')) open = fence; }
    else if (fence[0] === open[0] && fence.length >= open.length && !rest.trim()) open = '';
  }
  return open;
}

function messageToMarkdown(m) {
  const yours = m.r === 'u';
  const said = yours ? splitMessage(m.t) : { text: m.t, images: [], files: [] };
  const parts = [yours ? '## You' : '## Escanor'];
  const fence = openFence(said.text);
  if (said.text) parts.push(fence ? said.text.replace(/\n$/, '') + '\n' + fence : said.text);
  said.images.forEach((i) => parts.push('> Picture: ' + i.name + ' (not in this file)'));
  said.files.forEach((f) => parts.push('> Attached file: ' + f.name + ' (not in this file)'));
  if (parts.length === 1) parts.push('> No text in this reply.');
  if (!yours && m.ev && m.ev.cut) parts.push('> This reply is incomplete: it was cut off before it finished.');
  return parts.join('\n\n');
}

export function chatToMarkdown(chat) {
  const title = String(chat.title || '').replace(/[\r\n]+/g, ' ').trim() || 'Untitled chat';
  return ['# ' + title].concat(chat.msgs.map(messageToMarkdown)).join('\n\n') + '\n';
}

const two = (n) => (n < 10 ? '0' : '') + n;

export function createChatTextController({ button, status, invoke, chat, busy, now, log }) {
  const say = (text) => { status.textContent = text; };
  button.addEventListener('click', async () => {
    if (button.disabled) return;
    if (busy()) { say('Wait for the reply to finish, then save.'); return; }
    const current = chat();
    if (!current || !current.msgs.length) { say('There is nothing in this chat to save yet.'); return; }
    button.disabled = true;
    try {
      say('Saving...');
      const d = now();
      const date = d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate());
      const saved = await invoke('save_chat_text', { date, text: chatToMarkdown(current) });
      say(saved.download ? 'Download started: ' + saved.download + '.' : 'Saved to ' + saved.path + '.');
    } catch (e) {
      say('Not saved: ' + String((e && e.message) || e));
      log('save chat', e);
    } finally { button.disabled = false; }
  });
  /* what an earlier save said is about the chat that was open then (P262); a save that is running keeps its word */
  return { clear: () => { if (!button.disabled) say(''); } };
}
