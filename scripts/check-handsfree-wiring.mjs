import { readFileSync } from 'node:fs';

// Wiring checks for P122: how src/main.js and index.html join src/handsfree-ctl.js to the page. What it does is tested by
// running it (check-handsfree-ctl.mjs).
const main = readFileSync('src/main.js', 'utf8');
const html = readFileSync('src/index.html', 'utf8');
const ctl = (() => { try { return readFileSync('src/handsfree-ctl.js', 'utf8'); } catch (e) { return ''; } })();
const code = ctl.replace(/\/\*[\s\S]*?\*\//g, '');
const start = main.indexOf('var handsfree = createHandsfree({');
const block = start >= 0 ? main.slice(start, main.indexOf('\n  });', start)) : '';
const composer = (html.match(/<form class="composer"[\s\S]*?<\/form>/) || [''])[0];

const checks = [
  ['index.html: a Hands-free button in the composer after the mic, not a submit button, off at first, with a label and a title', /<button[^>]*id="handsfree"[^>]*type="button"[^>]*aria-pressed="false"[^>]*aria-label="Hands-free conversation"[^>]*title="[^"]+"/.test(composer) && composer.indexOf('id="handsfree"') > composer.indexOf('id="mic"')],
  ['main.js imports createHandsfree from ./handsfree-ctl.js and builds it', /import \{ createHandsfree \} from "\.\/handsfree-ctl\.js";/.test(main) && block.length > 0],
  ['main.js: it gets the mic (state, click, cancel), the busy flag and whether the voice is quiet', /state: function \(\) \{ return micCtl\.state\(\); \}, click: function \(\) \{ micCtl\.click\(\); \}, cancel: function \(\) \{ micCtl\.cancel\(\); \}/.test(block) && /busy: function \(\) \{ return busy; \},/.test(block) && /quiet: function \(\) \{ return voiceCtl\.isQuiet\(\); \},/.test(block)],
  ['main.js: it is blocked while Settings is open or the chat is not on screen', /blocked: function \(\) \{ return view !== "chat" \|\| settingsModal\.isOpen\(\); \},/.test(block)],
  ['main.js: it reads the box, the current chat, sends through send() and stops with the Stop button', /composer: \{ read: function \(\) \{ return \$\("input"\)\.value; \} \},/.test(block) && /chatId: function \(\) \{ var c = chatsCtl\.current\(\); return c \? c\.id : null; \},/.test(block) && /send: function \(text\) \{ send\(text\); \},/.test(block) && /stopAnswer: function \(\) \{ \$\("stop"\)\.click\(\); \},/.test(block)],
  ['main.js: resting puts the orb and status line back only when no answer is being made', /rest: function \(\) \{ if \(!busy\) \{ world\.mode = "idle"; setStatus\(""\); \} \},/.test(block) && /setStatus: function \(text\) \{ if \(!busy\) setStatus\(text\); \}/.test(block)],
  ['main.js: the mic reports each take to it, and a tap on the mic is offered to it first', /taken: function \(kind\) \{ handsfree\.outcome\(kind\); \},/.test(main) && /\$\("mic"\)\.addEventListener\("click", function \(\) \{ if \(!handsfree\.tap\(\)\) micCtl\.click\(\); \}\);/.test(main)],
  ['main.js: the button toggles it, and a key press or a pointer in the message box holds the send (after the send key handler)', /\$\("handsfree"\)\.addEventListener\("click", function \(\) \{ handsfree\.toggle\(\); \}\);/.test(main) && ['keydown', 'pointerdown'].every((e) => main.indexOf('$("input").addEventListener("' + e + '", function () { handsfree.hold(); });') > main.indexOf('if (isSendKey(e))'))],
  ['handsfree-ctl.js does not touch the page, storage or timers of its own, so it is off at every start', ctl.length > 0 && !/\b(document|window|navigator|performance|localStorage)\b/.test(code) && !/(^|[^.\w])(setTimeout|setInterval|clearInterval)\(/.test(code)],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
