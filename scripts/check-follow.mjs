import { followScroll } from '../src/follow.js';
import { readFileSync } from 'node:fs';

// Following a reply as it arrives (src/follow.js, P235): the chat shows the end only while the reader is there.
const checks = [];
function check(name, fn) { let ok = false; try { ok = fn() === true; } catch (e) { console.log('     threw: ' + e.message); } checks.push([name, ok]); }

// ---------------------------------------------------------------- following a reply (P235)
// a scrolling box as the page's: scrollTop is held between 0 and the furthest it can go; a scroll event comes later, when the test says
function scroller() {
  let top = 0, height = 1000; const on = [];
  const box = {
    clientHeight: 400,
    get scrollHeight() { return height; },
    get scrollTop() { return top; },
    set scrollTop(v) { top = Math.max(0, Math.min(v, height - 400)); },
    addEventListener(type, fn) { if (type === 'scroll') on.push(fn); },
  };
  const event = () => on.forEach((f) => f());
  return { box, grow: (by) => { height += by; }, scrollTo: (v) => { box.scrollTop = v; event(); }, quietly: (v) => { box.scrollTop = v; }, bounce: (v) => { top = v; event(); }, event, atEnd: () => top === height - 400 };
}
const following = () => { const s = scroller(); s.follow = followScroll(s.box); s.follow(); s.event(); return s; };
check('p235: at the end, new text is followed', () => { const s = following(); s.grow(200); s.follow(); s.event(); s.grow(300); s.follow(); return s.atEnd(); });
check('p235: scrolled up, even a little, the place is kept while text arrives', () => {
  const s = following(); s.scrollTo(590); s.grow(200); s.follow(); s.grow(200); s.follow(); return s.box.scrollTop === 590;
});
check('p235: scrolled up and the next text is there before the scroll event: the place is still kept', () => {
  const s = following(); s.quietly(300); s.grow(200); s.follow(); return s.box.scrollTop === 300;
});
check('p235: a scroll event that comes after more text has arrived does not end the following', () => {
  const s = following(); s.grow(200); s.follow(); s.grow(200); s.event(); s.follow(); return s.atEnd();
});
check('p235: back near the end, it follows again', () => {
  const s = following(); s.scrollTo(100); s.grow(200); s.follow(); s.scrollTo(770); s.grow(100); s.follow(); return s.atEnd();
});
check('p235: scrolling down but not yet near the end does not', () => {
  const s = following(); s.scrollTo(100); s.grow(1000); s.scrollTo(500); s.follow(); return s.box.scrollTop === 500;
});
check('p235: the bounce of a trackpad past the end does not end the following', () => {
  const s = following(); s.bounce(640); s.bounce(600); s.grow(200); s.follow(); return s.atEnd();
});
check('p235: force shows the end wherever the reader is, and following goes on from there', () => {
  const s = following(); s.scrollTo(100); s.follow(true); const shown = s.atEnd(); s.grow(200); s.follow(); return shown && s.atEnd();
});
check('p235: the page follows a reply through followScroll, and passes force on', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  return /followScroll\(\$\("scroll"\)[,)]/.test(main) && /scrollToEnd: function \(force\) \{ follow\(force === true\); \}/.test(main);
});

check('p235: the icons added under a finished reply are shown to a reader who is at the end', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  return /addActions: function \(el, saved\) \{ el\.appendChild\([^\n]*\); follow\(false\); \},/.test(main);
});

// ---------------------------------------------------------------- P236: a line saved by Live redraws the list
// main.js's own renderMsgs, run against the scrolling box; drawing a list makes it taller
function drawing() {
  const s = scroller(); const follow = followScroll(s.box);
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const source = /function renderMsgs\(keepEditor\) \{[\s\S]*?\n  \}/.exec(main)[0];
  const chat = { id: 1, msgs: [{ r: 'u', t: 'q' }] };
  const parts = { scroll: s.box, msgs: {}, viewChat: { classList: { toggle() {} } } };
  let more = 0;
  const draw = new Function('chatsCtl', '$', 'drawMessages', 'follow', 'document', 'chipEl', 'testResultEl', 'evidenceEl', 'renderMarkdown', 'busy', 'msgActions', 'msgTools', 'welcome', 'drafts', source + '; return renderMsgs;')(
    { current: () => chat }, (id) => parts[id], () => { s.grow(more); }, follow, {}, null, null, null, null, false, {}, {}, { show() {} }, { show() {} });
  return Object.assign(s, { draw: (by, keepEditor) => { more = by; draw(keepEditor); s.event(); } });
}
check('P236: a line saved by Live does not take a reader who scrolled up back to the end', () => {
  const s = drawing(); s.draw(0); s.scrollTo(200); s.draw(100, true); s.draw(100, true); return s.box.scrollTop === 200;
});
check('P236: a line saved by Live is followed by a reader who is at the end', () => {
  const s = drawing(); s.draw(0); s.draw(100, true); s.draw(100, true); return s.atEnd();
});
check('P236: any other redraw shows the end, and Live lines are followed from there again', () => {
  const s = drawing(); s.draw(0); s.scrollTo(200); s.draw(100); const shown = s.atEnd(); s.draw(100, true); return shown && s.atEnd();
});

// ---------------------------------------------------------------- p249: a button back to the latest message
function jumping() {
  let top = 0, height = 1000, focused = 0; const on = {}, press = [];
  const box = {
    clientHeight: 400,
    get scrollHeight() { return height; },
    get scrollTop() { return top; },
    set scrollTop(v) { top = Math.max(0, Math.min(v, height - 400)); },
    /* a card's toggle and a picture's load do not bubble: only a listener on the way down hears them */
    addEventListener(type, fn, capture) { if ((type === 'toggle' || type === 'load') && capture !== true) return; (on[type] = on[type] || []).push(fn); },
  };
  const button = { hidden: true, addEventListener(type, fn) { if (type === 'click') press.push(fn); } };
  const event = (type) => (on[type] || []).forEach((f) => f());
  const follow = followScroll(box, button, () => { focused++; });
  follow(); event('scroll');
  return { box, button, follow, event, grow: (by) => { height += by; }, scrollTo: (v) => { box.scrollTop = v; event('scroll'); },
    click: (detail) => press.forEach((f) => f({ detail })), atEnd: () => top === height - 400, focused: () => focused };
}
check('p249: at the end there is no button', () => jumping().button.hidden === true);
check('p249: a reader well above the end gets the button, and loses it on the way back down', () => {
  const s = jumping(); s.scrollTo(100); const up = s.button.hidden === false; s.scrollTo(600); return up && s.button.hidden === true;
});
check('p249: a few lines up is not enough for the button; it comes when the reply has grown past that', () => {
  const s = jumping(); s.scrollTo(560); const near = s.button.hidden === true; s.grow(100); s.follow(); return near && s.button.hidden === false && s.box.scrollTop === 560;
});
check('p249: pressing it shows the end, hides it, and the reply is followed again', () => {
  const s = jumping(); s.scrollTo(100); s.click(1); const there = s.atEnd() && s.button.hidden === true; s.grow(300); s.follow(); return there && s.atEnd();
});
check('p249: after a key press the cursor goes to the message box; after a mouse click or a tap it is left alone', () => {
  const s = jumping(); s.scrollTo(100); s.click(1); const byMouse = s.focused(); s.scrollTo(100); s.click(0); return byMouse === 0 && s.focused() === 1;
});
check('p249: a short chat drawn in place of a long one hides it, though no scroll event comes', () => {
  const s = jumping(); s.scrollTo(0); s.grow(-600); s.follow(true); return s.button.hidden === true;
});
check('p249: a card opened or a picture loaded makes the chat longer without a scroll: the button is looked at again', () => {
  return ['toggle', 'load'].every((type) => { const s = jumping(); s.grow(500); s.event(type); return s.button.hidden === false; });
});
check('p249: a change of the size of the chat area is looked at too', () => {
  const seen = []; let watched = null;
  globalThis.ResizeObserver = class { constructor(fn) { seen.push(fn); } observe(el) { watched = el; } };
  try { const s = jumping(); s.grow(500); seen.forEach((fn) => fn()); return watched === s.box && s.button.hidden === false; } finally { delete globalThis.ResizeObserver; }
});
check('p249: the page has the button, hidden, named, above the message box, and gives it to followScroll', () => {
  const read = (p) => readFileSync(new URL('../src/' + p, import.meta.url), 'utf8');
  const html = read('index.html'), main = read('main.js'), css = read('styles.css');
  return /<div class="composer-wrap">\s*<button class="to-end" id="toEnd" type="button" aria-label="Go to the latest message" title="Go to the latest message" hidden>/.test(html)
    && /followScroll\(\$\("scroll"\), \$\("toEnd"\), function \(\) \{ \$\("input"\)\.focus\(\); \}\)/.test(main)
    && /else follow\(true\);/.test(main)
    && /\.composer-wrap \{ position: relative;/.test(css) && /\.to-end\[hidden\] \{ display: none; \}/.test(css);
});

// ---- p250: review of p249
// the page's box while the Skills map is shown has no size, and writing scrollTop does nothing; shown again it has its old scrollTop
function hideable() {
  let top = 0, height = 1000, shown = true, resized = null; const on = [];
  const box = {
    get clientHeight() { return shown ? 400 : 0; }, get scrollHeight() { return shown ? height : 0; },
    get scrollTop() { return shown ? top : 0; }, set scrollTop(v) { if (shown) top = Math.max(0, Math.min(v, height - 400)); },
    addEventListener(type, fn) { if (type === 'scroll') on.push(fn); },
  };
  const button = { hidden: true, addEventListener() {} };
  globalThis.ResizeObserver = class { constructor(fn) { resized = fn; } observe() {} };
  let follow; try { follow = followScroll(box, button, () => {}); } finally { delete globalThis.ResizeObserver; }
  follow(); on.forEach((f) => f());
  return { button, follow, hide: () => { shown = false; resized(); }, show: () => { shown = true; on.forEach((f) => f()); resized(); }, scrollTo: (v) => { box.scrollTop = v; on.forEach((f) => f()); }, grow: (by) => { height += by; }, top: () => top, atEnd: () => top === height - 400 };
}
check('p250: a chat drawn while the chat view was hidden shows its end when the view comes back', () => {
  const s = hideable(); s.scrollTo(100); s.hide(); s.grow(500); s.follow(true); s.show(); return s.atEnd() && s.button.hidden === true;
});
check('p250: that happens once: a later change of size leaves a reader who scrolled up alone', () => {
  const s = hideable(); s.hide(); s.follow(true); s.show(); s.scrollTo(100); s.hide(); s.show(); return s.top() === 100;
});
check('p250: text that arrives while the view is hidden does not take a reader who had scrolled up back to the end', () => {
  const s = hideable(); s.scrollTo(100); s.hide(); s.grow(200); s.follow(); s.show(); s.grow(200); s.follow(); return s.top() === 100 && s.button.hidden === false;
});
check('p250: pressing the button with a mouse leaves the cursor where it was (the message box), as it goes away', () => {
  const on = {}; const button = { hidden: true, addEventListener: (type, fn) => { on[type] = fn; } };
  followScroll({ clientHeight: 400, scrollHeight: 400, scrollTop: 0, addEventListener() {} }, button, () => {});
  let prevented = false; if (on.mousedown) on.mousedown({ preventDefault: () => { prevented = true; } });
  return prevented;
});
check('p250: an empty chat has no latest message, so no button, however short the window', () => {
  return /#viewChat:not\(\.chatting\) \.to-end \{ display: none; \}/.test(readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8'));
});

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
