// Settings > This chat: the chat you are in as a Markdown file (p251). The text is made here; the desktop app writes it into Downloads
// (save_chat_text in src-tauri/src/backup.rs) and the browser version downloads it (web/shim.js). Both refuse a text that holds a saved key.
// What was said is written as it is, so code blocks stay as written. Pictures and attached files are only named. Step chips and cards are left out.
import { splitMessage } from './attach.js';

// The HTML that hides or swallows what follows it until its own end is met (CommonMark's first five kinds), and that end.
const HTML = [
  [/^<(script|pre|style|textarea)(?=[\s>]|$)/i, /<\/(script|pre|style|textarea)>/i, (found) => '</' + found[1].toLowerCase() + '>'],
  [/^<!--/, /-->/, () => '-->'], [/^<\?/, /\?>/, () => '?>'], [/^<!\[CDATA\[/, /\]\]>/, () => ']]>'], [/^<![A-Za-z]/, />/, () => '>'],
];
// The other two kinds of HTML end at a blank line, which stands between messages anyway; what is inside them is no fence.
const TAG_BLOCK = /^<\/?(address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)(\s|\/?>|$)/i;
const LONE_TAG = /^(<[A-Za-z][A-Za-z0-9-]*(\s+[^\s"'=<>`]+(\s*=\s*("[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*\s*\/?>|<\/[A-Za-z][A-Za-z0-9-]*\s*>)\s*$/;
const RULE = /^([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const MARK = /^([-+*]|(\d{1,9})[.)])( +|$)/;
// Whether a line ends a paragraph. A tag on its own (the last kind of HTML) does not, and list marks are looked at apart.
const interrupts = (body) => /^(`{3}|~{3}|#{1,6}(\s|$)|>)/.test(body) || RULE.test(body) || TAG_BLOCK.test(body) || HTML.some(([begins]) => begins.test(body));

// Quotes and lists inside one another are followed only this deep, so that a line of marks is not read over for each of them.
const DEEPEST = 64;

// Where a tab stands for spaces up to the next fourth column, as in the indentation of a list.
const spread = (line) => line.replace(/^[ \t>*+\-.)\d]*/, (lead) => { let out = ''; for (const c of lead) out += c === '\t' ? ' '.repeat(4 - (out.length % 4)) : c; return out; });
const indentOf = (line) => line.length - line.replace(/^ +/, '').length;

// What must be written after `text` so that what follows is not taken into a block it left open, or ''. Only a block at the
// margin needs it: one under a list item or inside a quote ends where its item or quote does, and the heading of the next
// speaker ends both. A closing line added for one of those would open a new block (P265).
function closing(text) {
  let inside = [];  // the quotes and list items that are open, outermost first: { quote: true } or { width }
  let leaf = null;  // the block of code or HTML that is open: { close, ends(body, indent) }
  let para = false; // the line above was a paragraph's
  for (const raw of text.split(/\r\n?|\n/)) {
    let rest = spread(raw), kept = 0;
    for (; kept < inside.length; kept++) {
      const indent = indentOf(rest);
      if (inside[kept].quote) {
        if (indent > 3 || rest[indent] !== '>') break;
        rest = rest.slice(indent + 1).replace(/^ /, '');
      } else if (indent === rest.length) rest = '';
      else if (indent >= inside[kept].width) rest = rest.slice(inside[kept].width);
      else break;
    }
    let indent = indentOf(rest), body = rest.slice(indent);
    if (kept < inside.length) {
      const sibling = inside.slice(kept).some((c) => !c.quote), mark = MARK.exec(body);
      const starts = indent < 4 && (interrupts(body) || (mark && (sibling || (body.length > mark[0].length && (!mark[2] || mark[2] === '1')))));
      if (para && !leaf && body && !starts) continue; // a paragraph goes on without its quote marks or indentation
      inside = inside.slice(0, kept);
      leaf = null;
      para = false;
    }
    if (leaf) { if (leaf.ends(body, indent)) leaf = null; continue; }
    while (indent < 4 && inside.length < DEEPEST) { // new quotes and list items
      const mark = !RULE.test(body) && MARK.exec(body);
      if (body[0] === '>') rest = body.slice(1).replace(/^ /, '');
      else if (mark) {
        const after = body.slice(mark[0].length);
        if (para && (!after || (mark[2] && mark[2] !== '1'))) break; // only a list that starts at 1 can break into a paragraph
        const gap = after && mark[3].length <= 4 ? mark[3].length : 1;
        inside.push({ width: indent + mark[1].length + gap });
        rest = mark[3].length > 4 ? '    ' + after : after; // with more spaces than four, what follows is indented code
      } else break;
      if (body[0] === '>') inside.push({ quote: true });
      indent = indentOf(rest);
      body = rest.slice(indent);
      para = false;
    }
    if (!body) { para = false; continue; }
    if (indent >= 4) continue; // indented code, or more of a paragraph
    const fence = /^(`{3,}|~{3,})(.*)$/.exec(body);
    if (fence && (fence[1][0] === '~' || !fence[2].includes('`'))) {
      const mark = fence[1];
      leaf = { close: mark, ends: (line, at) => at <= 3 && line.startsWith(mark) && !line.slice(mark.length).replace(new RegExp('^\\' + mark[0] + '*'), '').trim() };
      para = false;
      continue;
    }
    const html = HTML.find(([begins]) => begins.test(body));
    if (html) {
      const [begins, end, close] = html;
      if (!end.test(body.slice(2))) leaf = { close: close(begins.exec(body)), ends: (line) => end.test(line) };
      para = false;
      continue;
    }
    if (TAG_BLOCK.test(body) || (!para && LONE_TAG.test(body))) { leaf = { close: '', ends: (line) => !line }; para = false; continue; }
    para = !RULE.test(body) && !/^#{1,6}(\s|$)/.test(body) && !(para && /^(=+|-+)\s*$/.test(body));
  }
  return leaf && !inside.length ? leaf.close : '';
}

// A message's own line that reads like the heading of a speaker (P269): "## You", or "You" underlined with dashes. Its words are
// not touched. Instead the real headings of such a chat are numbered, and a line at the top says so.
const LOOKS_LIKE = /^ {0,3}##[ \t]+(you|escanor)([ \t]+#*)?[ \t]*$/i;
const NUMBERED = /^ {0,3}##[ \t]+(you|escanor) \(message \d+\)((?: \*+)?)[ \t]*$/i;
const UNDERLINED = /^ {0,3}(you|escanor)[ \t]*\n {0,3}-+[ \t]*$/im;

// null when no message has such a line; else what to put after "(message N)" so that no message has the same heading.
function headingMark(texts) {
  let found = false, mark = '';
  for (const text of texts) {
    const lines = String(text).split(/\r\n?|\n/);
    if (UNDERLINED.test(lines.join('\n'))) found = true;
    for (const line of lines) {
      const numbered = NUMBERED.exec(line);
      if (numbered) { found = true; if (numbered[2].length >= mark.length) mark = ' ' + '*'.repeat(Math.max(1, numbered[2].trim().length + 1)); }
      else if (LOOKS_LIKE.test(line)) found = true;
    }
  }
  return found ? mark : null;
}

const saidIn = (m) => (m.r === 'u' ? splitMessage(m.t) : { text: m.t, images: [], files: [] });

function messageToMarkdown(m, said, number) {
  const yours = m.r === 'u';
  const parts = [(yours ? '## You' : '## Escanor') + number];
  const close = closing(said.text);
  if (said.text) parts.push(close ? said.text.replace(/[\r\n]$/, '') + '\n' + close : said.text);
  said.images.forEach((i) => parts.push('> Picture: ' + i.name + ' (not in this file)'));
  said.files.forEach((f) => parts.push('> Attached file: ' + f.name + ' (not in this file)'));
  if (parts.length === 1) parts.push('> No text in this reply.');
  if (!yours && m.ev && m.ev.cut) parts.push('> This reply is incomplete: it was cut off before it finished.');
  return parts.join('\n\n');
}

export function chatToMarkdown(chat) {
  const title = String(chat.title || '').replace(/[\r\n]+/g, ' ').trim() || 'Untitled chat';
  const said = chat.msgs.map(saidIn);
  const mark = headingMark(said.map((s) => s.text));
  const note = mark === null ? [] : ['> A message below has a line that reads like a speaker heading. Only a heading that ends in (message N)' + mark + ' starts a new message.'];
  const parts = chat.msgs.map((m, i) => messageToMarkdown(m, said[i], mark === null ? '' : ' (message ' + (i + 1) + ')' + mark));
  return ['# ' + title].concat(note, parts).join('\n\n') + '\n';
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
