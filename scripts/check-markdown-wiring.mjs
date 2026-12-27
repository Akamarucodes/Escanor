import { readFileSync } from 'node:fs';

const main = readFileSync('src/main.js', 'utf8');
const msgsUi = (() => { try { return readFileSync('src/msgs-ui.js', 'utf8'); } catch (e) { return ''; } })();
const sendCtl = (() => { try { return readFileSync('src/send-ctl.js', 'utf8'); } catch (e) { return ''; } })();
const css = readFileSync('src/styles.css', 'utf8');

const checks = [
  ['main.js: imports renderMarkdown from ./markdown.js', /import\s*\{[^}]*renderMarkdown[^}]*\}\s*from\s*"\.\/markdown\.js"/.test(main)],
  ['msgs-ui.js: saved bot messages render into a div.md with renderMarkdown(p, m.t) (main.js hands drawMessages renderMarkdown)', msgsUi.includes('var p = doc.createElement("div"); p.className = "md"; o.renderMarkdown(p, m.t); el.appendChild(p);') && /renderMarkdown: renderMarkdown, actions: busy \? null : msgActions, keepEditor: keepEditor === true, tools: msgTools \}\);/.test(main)],
  ['send-ctl.js: the live reply container is a div.md', /var body = o\.doc\.createElement\("div"\); body\.className = "md"; el\.appendChild\(body\);/.test(sendCtl)],
  ['main.js: the run re-renders the streaming reply with renderMarkdown (the whole reply is redrawn on each chunk: check-run-ctl.mjs)', /renderMarkdown: renderMarkdown,/.test(main)],
  ['main.js: the old streaming textContent line is gone', !main.includes('reply += ev.text; p.textContent = reply;')],
  ['send-ctl.js: a failed run goes through run.fail, which shows the error as plain text and keeps a half answer (src/failure.js)', sendCtl.includes('run.fail(err)') && !main.includes('p.textContent = "Error: "') && !sendCtl.includes('textContent = "Error: "')],
  ['main.js: no innerHTML, outerHTML or insertAdjacentHTML', !/innerHTML|outerHTML|insertAdjacentHTML/.test(main)],
  ['main.js: a click on a link inside #msgs is prevented (the app window cannot navigate)', /\$\("msgs"\)\.addEventListener\("click"[\s\S]{0,300}preventDefault\(\)/.test(main)],
  ['styles.css: spacing between blocks (.md > * + *)', css.includes('.md > * + * {')],
  ['styles.css: code blocks (.md pre)', css.includes('.md pre {')],
  ['styles.css: inline code (.md code)', css.includes('.md code {')],
  ['styles.css: lists (.md ul, .md ol)', css.includes('.md ul, .md ol {')],
  ['styles.css: headings (.md h3, .md h4)', css.includes('.md h3, .md h4 {')],
  ['styles.css: links (.md a)', css.includes('.md a {')],
  ['styles.css: horizontal rules (.md hr)', css.includes('.md hr {')],
  ['styles.css: the old .msg.bot p margin rule is gone', !css.includes('.msg.bot p { margin: 0; }')],
  ['main.js: builds the copy handler from src/link-ctl.js with the real clipboard and timers', /import\s*\{\s*createLinkCopy\s*\}\s*from\s*"\.\/link-ctl\.js"/.test(main) && /createLinkCopy\(\{\s*clipboard:\s*navigator\.clipboard,\s*setTimeout:[\s\S]{0,120}clearTimeout:/.test(main)],
  ['main.js: a click inside #msgs is handed to the copy handler', /\$\("msgs"\)\.addEventListener\("click"[\s\S]{0,300}copyLink\(e\.target\)/.test(main)],
  ['styles.css: the shown address is styled and read left to right on its own', /\.md \.md-url \{[^}]*direction: ltr;[^}]*unicode-bidi: isolate;/.test(css)],
  ['styles.css: a link label cannot reorder the address after it', /\.md a \{[^}]*unicode-bidi: isolate;/.test(css)],
  ['styles.css: the Copy button is styled and left out of text selection', /\.md \.md-copy \{[^}]*user-select: none;/.test(css)],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
