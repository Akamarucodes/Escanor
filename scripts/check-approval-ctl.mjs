// Behaviour tests for the Allow / Deny card (src/approval-ctl.js, P71): the card that asks you before Escanor analyses a folder, writes a file, runs tests,
// remembers or forgets something. It runs the real code against a small stand-in for the page (elements with real click handlers) and a scripted app, so
// what is checked is what ends up on the card, not what the source says. New in P71: if sending your answer to the app fails, the buttons come back so you
// can press Allow or Deny again. Before, both stayed greyed out for good and the tool call waited until it timed out.
let createApprovalCard;
try {
  ({ createApprovalCard } = await import('../src/approval-ctl.js'));
} catch (e) {
  console.log('FAIL could not load src/approval-ctl.js: ' + e.message);
  process.exit(1);
}

const checks = [];
function check(name, fn) {
  const done = (ok) => checks.push([name, ok === true]);
  return Promise.resolve().then(fn).then(done, (e) => { console.log('     threw: ' + (e && e.stack || e)); done(false); });
}
const tick = () => new Promise((r) => setTimeout(r, 0));
const settle = async () => { for (let i = 0; i < 12; i++) await tick(); };
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
// a failure that is created when the app is asked (a promise that is rejected before anyone listens would be reported by node as unhandled)
const rej = (reason) => () => Promise.reject(reason);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// A stand-in for page elements. textContent reads like the real one (own text plus the children's); writing replaces the children.
function node(tag) {
  const n = {
    tag, className: '', type: '', disabled: false, parent: null, children: [], listeners: {}, _text: '',
    get textContent() { return n._text + n.children.map((c) => c.textContent).join(''); },
    set textContent(v) { n.children.forEach((c) => { c.parent = null; }); n.children = []; n._text = String(v); },
    appendChild(c) { c.parent = n; n.children.push(c); return c; },
    addEventListener(type, fn) { (n.listeners[type] = n.listeners[type] || []).push(fn); },
  };
  return n;
}
// A click like the page's: nothing happens on a disabled button.
function click(target) { if (target.disabled) return; (target.listeners.click || []).slice().forEach((fn) => fn.call(target, { type: 'click', target })); }
const find = (root, cls) => { if (root.className === cls) return root; for (const c of root.children) { const f = find(c, cls); if (f) return f; } return null; };
const classes = (card) => card.children.map((c) => c.className);

const ANALYZE_REQ = { id: 'a1', name: 'analyze_javascript_application', path: '/work/app' };
const WRITE_REQ = { id: 'w1', name: 'write_file', path: 'notes/x.md', content: '# hi\n<b>not markup</b>' };

function setup(req = ANALYZE_REQ, opts = {}) {
  const calls = [];
  const answers = opts.answers || [];
  const ui = { activeEl: null }, focused = [];
  const doc = { createElement: (tag) => node(tag), get activeElement() { return ui.activeEl; } };
  const invoke = (cmd, args) => { calls.push([cmd, args]); if (!answers.length) return Promise.resolve(true); const a = answers.shift(); return typeof a === 'function' ? a() : a; };
  let card = null;
  // focusInput notes whether the buttons were already greyed out when the cursor was moved
  card = createApprovalCard({ req, doc, invoke, focusInput: () => focused.push(find(card, 'approval-allow').disabled) });
  return { card, ui, focused, calls, allow: find(card, 'approval-allow'), deny: find(card, 'approval-deny'), state: find(card, 'approval-state') };
}

// ---------- what the card shows ----------
await check('createApprovalCard is exported and returns one div with the class approval', async () => {
  const s = setup(); return typeof createApprovalCard === 'function' && s.card.tag === 'div' && s.card.className === 'approval';
});
await check('an analyse request shows the title, the folder path in a code element, the note, and the buttons row, in that order, and no content box', async () => {
  const s = setup(); const t = s.card.children;
  return same(classes(s.card), ['approval-title', 'approval-path', 'approval-note', 'approval-actions'])
    && t[0].textContent === 'Escanor wants to analyse this folder with REA' && t[1].tag === 'code' && t[1].textContent === '/work/app'
    && t[2].textContent.startsWith('Only allow this for software you own');
});
await check('a write request shows the full file content in a pre element and the path', async () => {
  const s = setup(WRITE_REQ); const pre = find(s.card, 'approval-content');
  return same(classes(s.card), ['approval-title', 'approval-path', 'approval-note', 'approval-content', 'approval-actions']) && pre.tag === 'pre' && pre.textContent === WRITE_REQ.content && find(s.card, 'approval-path').textContent === 'notes/x.md';
});
const REPLACE_REQ = { id: 'w2', name: 'write_file', path: 'src/a.js', content: 'one\nTWO\nthree\n', replaces: { text: 'one\ntwo\nthree\n' } };
const rowTexts = (card) => find(card, 'approval-diff').children.map((c) => c.textContent);
await check('a write over a file shows the diff in place of the full-content box: title, path, note, diff, buttons', async () => {
  const s = setup(REPLACE_REQ);
  return same(classes(s.card), ['approval-title', 'approval-path', 'approval-note', 'approval-diff', 'approval-actions']) && !find(s.card, 'approval-content')
    && /replace/i.test(find(s.card, 'approval-title').textContent) && /red/i.test(find(s.card, 'approval-note').textContent);
});
await check('the diff has a row per line: unchanged with two spaces, removed with a minus, added with a plus, each row in its own class', async () => {
  const s = setup(REPLACE_REQ); const rows = find(s.card, 'approval-diff').children;
  return same(rows.map((r) => r.className), ['diff-same', 'diff-del', 'diff-add', 'diff-same']) && same(rowTexts(s.card), ['  one', '- two', '+ TWO', '  three']) && rows.every((r) => r.tag === 'div');
});
await check('text with markup in a diff row stays text (it is set as text, no element is made from it)', async () => {
  const s = setup({ id: 'w3', name: 'write_file', path: 'a.html', content: '<img src=x onerror=alert(1)>\n', replaces: { text: '<b>old</b>\n' } });
  const rows = find(s.card, 'approval-diff').children;
  return same(rowTexts(s.card), ['- <b>old</b>', '+ <img src=x onerror=alert(1)>']) && rows.every((r) => r.children.length === 0);
});
await check('a long unchanged stretch is one row that says how many lines are folded', async () => {
  const mid = Array.from({ length: 30 }, (_, i) => 'same ' + i + '\n').join('');
  const s = setup({ id: 'w4', name: 'write_file', path: 'a.js', content: 'A\n' + mid + 'Z\n', replaces: { text: 'a\n' + mid + 'z\n' } });
  const gap = find(s.card, 'diff-gap');
  return !!gap && gap.textContent === '24 unchanged lines' && rowTexts(s.card).length === 11;
});
await check('a file that lacks the newline at its end says so on the row', async () => {
  const s = setup({ id: 'w5', name: 'write_file', path: 'a.txt', content: 'a\nb', replaces: { text: 'a\nb\n' } });
  const t = rowTexts(s.card); return t.length === 3 && t[0] === '  a' && t[1] === '- b' && t[2].startsWith('+ b') && /no newline at end of file/.test(t[2]) && !/no newline/.test(t[1]);
});
await check('a replaced file that is not shown: the reason sits under the note and the full new content is shown', async () => {
  const s = setup({ id: 'w6', name: 'write_file', path: 'big.txt', content: 'new\n', replaces: { note: 'the file is larger than 16000 bytes' } });
  return same(classes(s.card), ['approval-title', 'approval-path', 'approval-note', 'approval-replaces', 'approval-content', 'approval-actions'])
    && /larger than 16000 bytes/.test(find(s.card, 'approval-replaces').textContent) && find(s.card, 'approval-content').textContent === 'new\n' && !find(s.card, 'approval-diff');
});
await check('a write of the same text says nothing changes and still shows the content', async () => {
  const s = setup({ id: 'w7', name: 'write_file', path: 'a.js', content: 'x\n', replaces: { text: 'x\n' } });
  return same(classes(s.card), ['approval-title', 'approval-path', 'approval-note', 'approval-replaces', 'approval-content', 'approval-actions']) && /changes nothing/i.test(find(s.card, 'approval-replaces').textContent);
});
await check('texts too large to compare fall back to the full new content with a line that says so', async () => {
  const old = Array.from({ length: 3000 }, (_, i) => 'old ' + i + '\n').join(''), neu = Array.from({ length: 3000 }, (_, i) => 'new ' + i + '\n').join('');
  const s = setup({ id: 'w8', name: 'write_file', path: 'a.js', content: neu, replaces: { text: old } });
  return !find(s.card, 'approval-diff') && find(s.card, 'approval-content').textContent === neu && /too (large|long|big)/i.test(find(s.card, 'approval-replaces').textContent);
});
await check('a write to a new file has no diff and no replaces line', async () => {
  for (const replaces of [undefined, null]) { const s = setup({ ...WRITE_REQ, replaces }); if (find(s.card, 'approval-diff') || find(s.card, 'approval-replaces') || !find(s.card, 'approval-content')) return false; }
  return true;
});
await check('the outside-text warning comes after the note and before the diff', async () => {
  const s = setup({ ...REPLACE_REQ, outside: true });
  return same(classes(s.card), ['approval-title', 'approval-path', 'approval-note', 'approval-outside', 'approval-diff', 'approval-actions']);
});
await check('the outside-text warning comes after the replaces line when there is one', async () => {
  const s = setup({ id: 'w9', name: 'write_file', path: 'a.js', content: 'n\n', replaces: { note: 'not text' }, outside: true });
  return same(classes(s.card), ['approval-title', 'approval-path', 'approval-note', 'approval-replaces', 'approval-outside', 'approval-content', 'approval-actions']);
});
await check('Allow on a diff card answers like any card: one approve_tool call and both buttons locked', async () => {
  const s = setup(REPLACE_REQ); click(s.allow); await settle();
  return same(s.calls, [['approve_tool', { id: 'w2', allow: true }]]) && s.allow.disabled && s.deny.disabled && s.state.textContent === 'Allowed.';
});
await check('Deny on a diff card answers like any card', async () => {
  const s = setup(REPLACE_REQ); click(s.deny); await settle();
  return same(s.calls, [['approve_tool', { id: 'w2', allow: false }]]) && s.state.textContent === 'Denied.';
});
await check('a request with no path (remember) shows no path element but does show its content', async () => {
  const s = setup({ id: 'r1', name: 'remember', content: 'likes tea' });
  return same(classes(s.card), ['approval-title', 'approval-note', 'approval-content', 'approval-actions']) && find(s.card, 'approval-content').textContent === 'likes tea';
});
await check('a run_tests request without content shows no content box', async () => {
  const s = setup({ id: 't1', name: 'run_tests' }); return !find(s.card, 'approval-content') && !find(s.card, 'approval-path');
});
await check('an unknown tool still gets a card that names it', async () => {
  const s = setup({ id: 'u1', name: 'frobnicate', path: '/z' }); return find(s.card, 'approval-title').textContent === 'Escanor wants to run frobnicate';
});
await check('the buttons are type=button, labelled Allow and Deny, enabled, and the state text starts empty', async () => {
  const s = setup();
  return s.allow.tag === 'button' && s.deny.tag === 'button' && s.allow.type === 'button' && s.deny.type === 'button' && s.allow.textContent === 'Allow' && s.deny.textContent === 'Deny'
    && !s.allow.disabled && !s.deny.disabled && s.state.textContent === '' && same(s.card.children[s.card.children.length - 1].children.map((c) => c.className), ['approval-allow', 'approval-deny', 'approval-state']);
});
await check('a path and content with markup characters are shown as plain text and nothing is built with innerHTML', async () => {
  const s = setup({ id: 'm1', name: 'write_file', path: '<i>p</i>', content: '<script>x</script>' });
  const all = []; (function walk(n) { all.push(n); n.children.forEach(walk); })(s.card);
  return find(s.card, 'approval-path').textContent === '<i>p</i>' && find(s.card, 'approval-content').textContent === '<script>x</script>' && all.every((n) => !('innerHTML' in n));
});
await check('asking for the card does not talk to the app', async () => { const s = setup(); return s.calls.length === 0; });

// ---------- answering ----------
await check('Allow asks the app once: approve_tool with the request id and allow true; both buttons are disabled and the card says Allowed.', async () => {
  const s = setup(); click(s.allow); await settle();
  return same(s.calls, [['approve_tool', { id: 'a1', allow: true }]]) && s.allow.disabled && s.deny.disabled && s.state.textContent === 'Allowed.';
});
await check('Deny asks the app once: approve_tool with allow false; both buttons are disabled and the card says Denied.', async () => {
  const s = setup(); click(s.deny); await settle();
  return same(s.calls, [['approve_tool', { id: 'a1', allow: false }]]) && s.allow.disabled && s.deny.disabled && s.state.textContent === 'Denied.';
});
await check('the buttons are disabled and the answer is shown at once, before the app has replied', async () => {
  const d = deferred(); const s = setup(ANALYZE_REQ, { answers: [d.promise] }); click(s.allow);
  const during = s.allow.disabled && s.deny.disabled && s.state.textContent === 'Allowed.'; d.resolve(true); await settle(); return during;
});
await check('when the app says it was found, the card stays answered: Allowed. and both buttons disabled', async () => {
  const s = setup(ANALYZE_REQ, { answers: [Promise.resolve(true)] }); click(s.allow); await settle();
  return s.state.textContent === 'Allowed.' && s.allow.disabled && s.deny.disabled;
});
await check('when the app says nothing was waiting (false), the card says so and stays disabled: asking again would change nothing', async () => {
  const s = setup(ANALYZE_REQ, { answers: [Promise.resolve(false)] }); click(s.deny); await settle();
  return s.state.textContent === 'Nothing is waiting for this answer any more (it may have timed out).' && s.allow.disabled && s.deny.disabled && s.calls.length === 1;
});
await check('a second press while the first answer is still on its way does nothing (one call to the app)', async () => {
  const d = deferred(); const s = setup(ANALYZE_REQ, { answers: [d.promise] });
  click(s.allow); s.allow.listeners.click.forEach((fn) => fn()); s.deny.listeners.click.forEach((fn) => fn()); await settle();
  const one = s.calls.length === 1; d.resolve(true); await settle(); return one && s.calls.length === 1 && s.state.textContent === 'Allowed.';
});
await check('after a finished answer another press does nothing: no second call, the text stays', async () => {
  const s = setup(); click(s.allow); await settle(); s.deny.listeners.click.forEach((fn) => fn()); s.allow.listeners.click.forEach((fn) => fn()); await settle();
  return s.calls.length === 1 && s.state.textContent === 'Allowed.';
});

// ---------- NEW in P71: a failed send can be tried again ----------
await check('if sending the answer fails, the card says so with the reason and both buttons come back', async () => {
  const s = setup(ANALYZE_REQ, { answers: [rej('backend gone')] }); click(s.allow); await settle();
  return s.state.textContent === 'Could not send your answer (backend gone). Press Allow or Deny to try again.' && !s.allow.disabled && !s.deny.disabled;
});
await check('after a failed send, pressing Allow again asks the app again and a success ends as Allowed. with both buttons disabled', async () => {
  const s = setup(ANALYZE_REQ, { answers: [rej('backend gone'), Promise.resolve(true)] });
  click(s.allow); await settle(); click(s.allow); await settle();
  return same(s.calls, [['approve_tool', { id: 'a1', allow: true }], ['approve_tool', { id: 'a1', allow: true }]]) && s.state.textContent === 'Allowed.' && s.allow.disabled && s.deny.disabled;
});
await check('after a failed Allow, Deny can be chosen instead: the second call carries allow false and the card ends as Denied.', async () => {
  const s = setup(ANALYZE_REQ, { answers: [rej('x'), Promise.resolve(true)] });
  click(s.allow); await settle(); click(s.deny); await settle();
  return s.calls[1][1].allow === false && s.state.textContent === 'Denied.' && s.allow.disabled && s.deny.disabled;
});
await check('a failure after a failure is still retryable, and the message always shows the latest reason', async () => {
  const s = setup(ANALYZE_REQ, { answers: [rej('first'), rej('second'), Promise.resolve(true)] });
  click(s.deny); await settle(); click(s.deny); await settle();
  const second = s.state.textContent === 'Could not send your answer (second). Press Allow or Deny to try again.' && !s.allow.disabled && !s.deny.disabled;
  click(s.deny); await settle(); return second && s.calls.length === 3 && s.state.textContent === 'Denied.';
});
await check('a failed send followed by "nothing is waiting" ends disabled with that message', async () => {
  const s = setup(ANALYZE_REQ, { answers: [rej('x'), Promise.resolve(false)] });
  click(s.allow); await settle(); click(s.allow); await settle();
  return s.state.textContent === 'Nothing is waiting for this answer any more (it may have timed out).' && s.allow.disabled && s.deny.disabled;
});
await check('an Error object as the reason is shown as its text, and a failure that is thrown at once (not returned) is handled the same way', async () => {
  const s = setup(ANALYZE_REQ, { answers: [() => { throw new Error('boom'); }] }); click(s.allow); await settle();
  return s.state.textContent === 'Could not send your answer (Error: boom). Press Allow or Deny to try again.' && !s.allow.disabled && !s.deny.disabled;
});
await check('while a retry is on its way the buttons are disabled again and the card shows the new choice', async () => {
  const d = deferred(); const s = setup(ANALYZE_REQ, { answers: [rej('x'), d.promise] });
  click(s.allow); await settle(); click(s.deny);
  const during = s.allow.disabled && s.deny.disabled && s.state.textContent === 'Denied.'; d.resolve(true); await settle(); return during;
});

// ---------- Allow for this chat (p97) ----------
const CHAT_REQ = { id: 'w2', name: 'write_file', path: 'a.js', content: 'x', scopes: ['chat'] };
await check('a request that offers no scope has no Allow for this chat button', async () => {
  const s = setup(WRITE_REQ); return !find(s.card, 'approval-allow-chat') && same(s.card.children[s.card.children.length - 1].children.map((c) => c.className), ['approval-allow', 'approval-deny', 'approval-state']);
});
await check('a request that offers chat gets the button between Allow and Deny, labelled Allow for this chat, type=button and enabled', async () => {
  const s = setup(CHAT_REQ); const b = find(s.card, 'approval-allow-chat');
  return !!b && b.tag === 'button' && b.type === 'button' && b.textContent === 'Allow for this chat' && !b.disabled
    && same(s.card.children[s.card.children.length - 1].children.map((c) => c.className), ['approval-allow', 'approval-allow-chat', 'approval-deny', 'approval-state']);
});
await check('scopes that are not exactly chat (always, a string, null) add no button', async () => {
  return [['always'], 'chat', null, [], ['once'], [{ x: 1 }]].every((scopes) => !find(setup({ ...CHAT_REQ, scopes }).card, 'approval-allow-chat'));
});
await check('Allow for this chat answers once with the scope chat, disables all buttons and says so', async () => {
  const s = setup(CHAT_REQ); click(find(s.card, 'approval-allow-chat')); await settle();
  return same(s.calls, [['approve_tool', { id: 'w2', allow: true, scope: 'chat' }]]) && s.allow.disabled && s.deny.disabled && find(s.card, 'approval-allow-chat').disabled && s.state.textContent === 'Allowed for this chat.';
});
await check('plain Allow and Deny on a card that offers chat send no scope', async () => {
  const a = setup(CHAT_REQ); click(a.allow); await settle();
  const d = setup(CHAT_REQ); click(d.deny); await settle();
  return same(a.calls, [['approve_tool', { id: 'w2', allow: true }]]) && same(d.calls, [['approve_tool', { id: 'w2', allow: false }]]) && find(a.card, 'approval-allow-chat').disabled && find(d.card, 'approval-allow-chat').disabled;
});
await check('if sending Allow for this chat fails the buttons come back and the retry still carries the scope', async () => {
  const s = setup(CHAT_REQ, { answers: [rej('boom'), true] }); const b = find(s.card, 'approval-allow-chat');
  click(b); await settle();
  const back = !s.allow.disabled && !s.deny.disabled && !b.disabled && s.state.textContent.startsWith('Could not send your answer');
  click(b); await settle();
  return back && same(s.calls, [['approve_tool', { id: 'w2', allow: true, scope: 'chat' }], ['approve_tool', { id: 'w2', allow: true, scope: 'chat' }]]) && s.state.textContent === 'Allowed for this chat.';
});
await check('the card never takes focus by itself (no focus call on any button)', async () => {
  const s = setup(CHAT_REQ); let focused = 0; [s.allow, s.deny, find(s.card, 'approval-allow-chat')].forEach((b) => { b.focus = () => { focused++; }; });
  return focused === 0 && !/\.focus\(|autofocus/.test((await import('node:fs')).readFileSync('src/approval-ctl.js', 'utf8').replace(/\/\*[\s\S]*?\*\//g, ''));
});

// ---------- cards do not share anything ----------
await check('two cards are independent: answering one leaves the other untouched and each sends its own request id', async () => {
  const calls = []; const doc = { createElement: (tag) => node(tag) }; const invoke = (c, a) => { calls.push([c, a]); return Promise.resolve(true); };
  const c1 = createApprovalCard({ req: { id: 'one', name: 'run_tests' }, doc, invoke }); const c2 = createApprovalCard({ req: { id: 'two', name: 'run_tests' }, doc, invoke });
  click(find(c1, 'approval-allow')); await settle();
  return find(c2, 'approval-allow').disabled === false && find(c2, 'approval-state').textContent === '' && same(calls, [['approve_tool', { id: 'one', allow: true }]]);
});

// ---------- Always allow this folder (p100) ----------
const ALWAYS_REQ = { id: 'a2', name: 'analyze_javascript_application', path: '/work/app', scopes: ['chat', 'always'] };
const lastRow = (card) => card.children[card.children.length - 1].children.map((c) => c.className);
await check('a request that offers always gets the button after Allow for this chat and before Deny, labelled Always allow this folder, type=button and enabled', async () => {
  const s = setup(ALWAYS_REQ); const b = find(s.card, 'approval-allow-always');
  return !!b && b.tag === 'button' && b.type === 'button' && b.textContent === 'Always allow this folder' && !b.disabled
    && same(lastRow(s.card), ['approval-allow', 'approval-allow-chat', 'approval-allow-always', 'approval-deny', 'approval-state']);
});
await check('a request that offers only always shows Allow, Always allow this folder and Deny', async () => {
  const s = setup({ ...ALWAYS_REQ, scopes: ['always'] });
  return same(lastRow(s.card), ['approval-allow', 'approval-allow-always', 'approval-deny', 'approval-state']);
});
await check('a request that offers only chat, or nothing, has no always button', async () => {
  return !find(setup(ANALYZE_REQ).card, 'approval-allow-always') && !find(setup({ ...ALWAYS_REQ, scopes: ['chat'] }).card, 'approval-allow-always');
});
await check('scopes that are not exactly always (another case, a string, null) add no always button', async () => {
  return [['Always'], 'always', null, [], ['once'], [{ x: 1 }], ['always '], ['forever']].every((scopes) => !find(setup({ ...ALWAYS_REQ, scopes }).card, 'approval-allow-always'));
});
await check('Always allow this folder answers once with the scope always, disables every button and says so', async () => {
  const s = setup(ALWAYS_REQ); click(find(s.card, 'approval-allow-always')); await settle();
  return same(s.calls, [['approve_tool', { id: 'a2', allow: true, scope: 'always' }]]) && s.allow.disabled && s.deny.disabled && find(s.card, 'approval-allow-chat').disabled && find(s.card, 'approval-allow-always').disabled && s.state.textContent === 'Always allowed for this folder.';
});
await check('plain Allow, Allow for this chat and Deny on a card that offers always send their own answers and disable the always button too', async () => {
  const a = setup(ALWAYS_REQ); click(a.allow); await settle();
  const c = setup(ALWAYS_REQ); click(find(c.card, 'approval-allow-chat')); await settle();
  const d = setup(ALWAYS_REQ); click(d.deny); await settle();
  return same(a.calls, [['approve_tool', { id: 'a2', allow: true }]]) && same(c.calls, [['approve_tool', { id: 'a2', allow: true, scope: 'chat' }]]) && same(d.calls, [['approve_tool', { id: 'a2', allow: false }]])
    && [a, c, d].every((s) => find(s.card, 'approval-allow-always').disabled);
});
await check('if sending Always allow fails the buttons come back and the retry still carries the scope always', async () => {
  const s = setup(ALWAYS_REQ, { answers: [rej('boom'), true] }); const b = find(s.card, 'approval-allow-always');
  click(b); await settle();
  const back = !b.disabled && !s.allow.disabled && !s.deny.disabled && /boom/.test(s.state.textContent);
  click(b); await settle();
  return back && same(s.calls, [['approve_tool', { id: 'a2', allow: true, scope: 'always' }], ['approve_tool', { id: 'a2', allow: true, scope: 'always' }]]) && s.state.textContent === 'Always allowed for this folder.';
});
await check('no button of the card is focused by the card itself', async () => {
  const s = setup(ALWAYS_REQ); let focused = 0; [s.allow, s.deny, find(s.card, 'approval-allow-chat'), find(s.card, 'approval-allow-always')].forEach((b) => { b.focus = () => { focused++; }; });
  click(find(s.card, 'approval-allow-always')); await settle();
  return focused === 0;
});

// ---------- the line about outside text (p99) ----------
await check('a request marked outside shows one warning line between the note and the content, a request without the mark shows none', async () => {
  const withMark = setup({ ...WRITE_REQ, outside: true }); const without = setup(WRITE_REQ);
  return same(classes(withMark.card), ['approval-title', 'approval-path', 'approval-note', 'approval-outside', 'approval-content', 'approval-actions'])
    && same(classes(without.card), ['approval-title', 'approval-path', 'approval-note', 'approval-content', 'approval-actions']);
});
await check('the warning line says the chat holds text you did not write, as plain text, and the note stays what it was', async () => {
  const s = setup({ ...WRITE_REQ, content: '<b>x</b>', outside: true }); const plain = setup({ ...WRITE_REQ, content: '<b>x</b>' });
  const w = find(s.card, 'approval-outside');
  return !!w && w.tag === 'div' && /did not write/.test(w.textContent) && find(s.card, 'approval-note').textContent === find(plain.card, 'approval-note').textContent;
});
await check('the buttons of a card with the warning work as before: Allow and Deny send their answers', async () => {
  const s = setup({ ...ANALYZE_REQ, outside: true }); click(s.allow); await settle();
  const d = setup({ ...ANALYZE_REQ, outside: true }); click(d.deny); await settle();
  return same(s.calls, [['approve_tool', { id: 'a1', allow: true }]]) && same(d.calls, [['approve_tool', { id: 'a1', allow: false }]]) && s.state.textContent === 'Allowed.' && d.state.textContent === 'Denied.';
});
await check('an analyse card with the warning has no content box and the warning comes right after the note', async () => {
  const s = setup({ ...ANALYZE_REQ, outside: true });
  return same(classes(s.card), ['approval-title', 'approval-path', 'approval-note', 'approval-outside', 'approval-actions']);
});

// ---------- p172: the keyboard cursor when a button is pressed ----------
// a greyed-out button loses the cursor and the card is removed soon after, so without this it falls to the page
const SCOPED = { ...ANALYZE_REQ, scopes: ['chat', 'always'] };
for (const cls of ['approval-allow', 'approval-allow-chat', 'approval-allow-always', 'approval-deny']) {
  await check('p172: ' + cls + ' pressed with the cursor on it moves the cursor to the message box, before the buttons are greyed out', async () => {
    const s = setup(SCOPED); const b = find(s.card, cls);
    s.ui.activeEl = b; click(b); await settle();
    return same(s.focused, [false]) && s.calls.length === 1;
  });
}
await check('p172: with the cursor somewhere else a press leaves it there, also on a card with only Allow and Deny', async () => {
  const s = setup(); s.ui.activeEl = null; click(s.allow);
  const d = setup(); d.ui.activeEl = node('textarea'); click(d.deny); await settle();
  return s.focused.length === 0 && d.focused.length === 0 && s.calls.length === 1 && d.calls.length === 1;
});
await check('p172: when the answer cannot be sent the card moves the cursor no further (it is never put on an Allow button)', async () => {
  const s = setup(ANALYZE_REQ, { answers: [rej('app gone')] });
  s.ui.activeEl = s.allow; click(s.allow); await settle();
  return same(s.focused, [false]) && s.allow.disabled === false;
});

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
