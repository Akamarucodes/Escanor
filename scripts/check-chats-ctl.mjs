import { createChats } from '../src/chats-ctl.js';
import { formatMessage } from '../src/attach.js';
import { readFileSync } from 'node:fs';

// Behaviour tests for the chat list controller (src/chats-ctl.js, P60): the saved chats and tabs at start, the history list on the
// left (open, ask before deleting, delete), the tab bar on top (open, close, new), the new-chat lock, and the name a first message gives.
// It runs the real code against a small stand-in for the page (with real event bubbling) and a scripted app, so what is checked is
// what ends up on the page and what is sent to the app, not what the source says.
const checks = [];
function check(name, fn) {
  const done = (ok) => checks.push([name, ok === true]);
  return Promise.resolve().then(fn).then(done, (e) => { console.log('     threw: ' + (e && e.stack || e)); done(false); });
}
const tick = () => new Promise((r) => setTimeout(r, 0));
const settle = async () => { for (let i = 0; i < 12; i++) await tick(); };
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// A stand-in for page elements. textContent reads like the real one (own text plus the children's); writing replaces the children.
function node(tag, focusLog) {
  const n = {
    tag, className: '', type: '', tabIndex: -1, parent: null, children: [], attrs: {}, listeners: {}, _text: '',
    get textContent() { return n._text + n.children.map((c) => c.textContent).join(''); },
    set textContent(v) { n.children.forEach((c) => { c.parent = null; }); n.children = []; n._text = String(v); },
    appendChild(c) { if (c.parent) c.remove(); c.parent = n; n.children.push(c); return c; },
    remove() { if (n.parent) { n.parent.children.splice(n.parent.children.indexOf(n), 1); n.parent = null; } },
    focus() { if (focusLog) focusLog.push(n); },
    setAttribute(k, v) { n.attrs[k] = String(v); },
    getAttribute(k) { return k in n.attrs ? n.attrs[k] : null; },
    addEventListener(type, fn) { (n.listeners[type] = n.listeners[type] || []).push(fn); },
    querySelectorAll(sel) {
      const wanted = sel.split(',').map((s) => s.trim().replace(/^\./, ''));
      const out = [];
      (function walk(x) { x.children.forEach((c) => { if (wanted.some((w) => c.className.split(/\s+/).includes(w))) out.push(c); walk(c); }); })(n);
      return out;
    },
  };
  return n;
}
// An event that bubbles from the target up through its parents, like the real thing (stopPropagation ends it after the current node).
function fire(target, type, init = {}) {
  const ev = Object.assign({ type, target, defaultPrevented: false, stopped: false }, init);
  ev.preventDefault = () => { ev.defaultPrevented = true; };
  ev.stopPropagation = () => { ev.stopped = true; };
  for (let n = target; n; n = n.parent) {
    (n.listeners[type] || []).slice().forEach((fn) => fn.call(n, ev));
    if (ev.stopped) break;
  }
  return ev;
}

const chat = (id, title, msgs = [{ r: 'u', t: 'hi' }]) => ({ id, title: title || ('Chat ' + id), msgs });
const threeChats = () => ({ chats: [chat(3, 'Third chat'), chat(2, 'Second chat'), chat(1, 'First chat')], open: [1, 2, 3], active: 2 });

function setup(opts = {}) {
  const calls = [], effects = [], status = [], logs = [], focusLog = [];
  const ui = { busy: !!opts.busy, view: opts.view || 'chat', activeEl: opts.activeEl || null, stops: 0 };
  let nextId = opts.nextId || 100;
  const fail = Object.assign({}, opts.fail);     // command -> reason: the next call of that command is rejected
  const hold = Object.assign({}, opts.hold);     // command -> true: the next call stays pending until held[command].resolve(...)
  const held = {};
  const history = node('ul');
  const body = node('body');
  const tabbar = node('div');
  const railToggle = node('button'); railToggle.className = 'rail-toggle'; tabbar.appendChild(railToggle);
  const invoke = (cmd, args) => {
    calls.push([cmd, args === undefined ? null : JSON.parse(JSON.stringify(args))]);
    if (cmd in fail) { const r = fail[cmd]; delete fail[cmd]; return Promise.reject(r); }
    if (hold[cmd]) { delete hold[cmd]; held[cmd] = deferred(); return held[cmd].promise; }
    if (cmd === 'load_state') return Promise.resolve(opts.state || { chats: [], open: [], active: null });
    if (cmd === 'create_chat') return Promise.resolve(nextId++);
    if (cmd === 'delete_chat') return Promise.resolve(true);
    return Promise.resolve(null);
  };
  const search = node('input', focusLog); search.value = '';
  let ctl = null;
  ctl = createChats({
    search,
    now: opts.now,
    invoke, doc: { createElement: (tag) => node(tag, focusLog), get activeElement() { return ui.activeEl; }, body, defaultView: opts.win }, history, tabbar,
    busy: () => ui.busy, setBusy: (on) => { ui.busy = on; effects.push('busy:' + on); },
    // like the page's setView: it switches the view and redraws the list and the tabs (they mark the current chat only in the chat view)
    view: () => ui.view, setView: (v) => { ui.view = v; effects.push('setView:' + v); ctl.renderRail(); ctl.renderTabs(); },
    renderMessages: () => { const c = ctl.current(); effects.push('renderMessages:' + (c ? c.id : null)); },
    closeRail: () => effects.push('closeRail'), focusInput: () => effects.push('focusInput'),
    setStatus: (t) => status.push(t), log: (...a) => logs.push(a),
    stopSpeech: () => { ui.stops++; },
  });
  const rows = () => history.children.map((li) => {
    const first = li.children[0];
    if (!first) return { title: li.textContent }; // the "No chats match" line
    if (first && first.className === 'hist-confirm') return { confirm: true, text: first.children[0].textContent, buttons: first.children.slice(1).map((b) => b.textContent) };
    return { title: first.textContent, current: first.getAttribute('aria-current'), del: li.children[1] ? li.children[1].getAttribute('aria-label') : null };
  });
  const titles = () => rows().map((r) => r.title);
  const tabs = () => tabbar.children.filter((c) => c.className === 'tab').map((t) => ({ title: t.children[0].textContent, selected: t.getAttribute('aria-selected'), role: t.getAttribute('role'), tabIndex: t.tabIndex, close: t.children[1].getAttribute('aria-label'), x: t.children[1].textContent }));
  const tabTitles = () => tabs().map((t) => t.title);
  const tabEl = (i) => tabbar.children.filter((c) => c.className === 'tab')[i];
  const plusEl = () => tabbar.children.filter((c) => c.className === 'plus')[0];
  const rowEl = (i) => history.children[i];
  const clickRow = (i) => fire(rowEl(i).children[0], 'click');
  const clickDel = (i) => fire(rowEl(i).children[1], 'click');
  const confirmBtn = (kind) => history.children.map((li) => li.children[0]).find((c) => c && c.className === 'hist-confirm').children.find((b) => b.className === 'hist-confirm-' + kind);
  const clickX = (i) => fire(tabEl(i).children[1], 'click');
  const clickTab = (i) => fire(tabEl(i), 'click');
  const keyOnTab = (i, key) => fire(tabEl(i), 'keydown', { key });
  const focused = () => focusLog[focusLog.length - 1] || null;   // the last element that was given the cursor by focus()
  const callsOf = (c) => calls.filter((x) => x[0] === c);
  const lastTabs = () => { const t = callsOf('set_tabs'); return t.length ? t[t.length - 1][1] : null; };
  const loaded = async (state) => { opts.state = state || opts.state || threeChats(); const p = ctl.load(); await settle(); await p; ui.stops = 0; calls.length = 0; effects.length = 0; status.length = 0; logs.length = 0; };
  return { ctl, ui, calls, effects, status, logs, history, tabbar, railToggle, held, fail, hold, rows, titles, tabs, tabTitles, tabEl, plusEl, rowEl, clickRow, clickDel, confirmBtn, clickX, clickTab, keyOnTab, callsOf, lastTabs, focusLog, focused, body, loaded, opts, search, nextIdNow: () => nextId };
}

// ---------------------------------------------------------------- start
await check('creating the controller changes nothing on the page and talks to nobody', async () => {
  const t = setup();
  return t.calls.length === 0 && t.effects.length === 0 && t.history.children.length === 0 && t.tabbar.children.length === 1 && t.ctl.current() === undefined;
});
await check('load() asks the app for the saved state, draws the chats in the order given and the open tabs, and shows the active chat', async () => {
  const t = setup({ state: threeChats() });
  await t.ctl.load(); await settle();
  return t.calls[0][0] === 'load_state'
    && same(t.titles(), ['Third chat', 'Second chat', 'First chat'])
    && same(t.tabTitles(), ['First chat', 'Second chat', 'Third chat'])
    && t.effects.includes('renderMessages:2') && t.ctl.current().id === 2;
});
await check('load() remembers the tabs it ended up with (set_tabs with the open ids and the active id)', async () => {
  const t = setup({ state: threeChats() });
  await t.ctl.load(); await settle();
  return same(t.callsOf('set_tabs'), [['set_tabs', { open: [1, 2, 3], active: 2 }]]);
});
await check('load() marks only the active chat as current in the history list, and selects only its tab', async () => {
  const t = setup({ state: threeChats() }); await t.ctl.load(); await settle();
  return same(t.rows().map((r) => r.current), [null, 'true', null]) && same(t.tabs().map((x) => x.selected), ['false', 'true', 'false']);
});
await check('every tab is a role=tab that Tab can reach and carries a Close button named after its chat; a + button comes last', async () => {
  const t = setup({ state: threeChats() }); await t.ctl.load(); await settle();
  const last = t.tabbar.children[t.tabbar.children.length - 1];
  return t.tabs().every((x) => x.role === 'tab' && x.tabIndex === 0 && x.x === '×') && same(t.tabs().map((x) => x.close), ['Close First chat', 'Close Second chat', 'Close Third chat'])
    && last.className === 'plus' && last.getAttribute('aria-label') === 'New tab' && last.textContent === '+';
});
await check('every history row has a × button named "Delete <title>"', async () => {
  const t = setup({ state: threeChats() }); await t.ctl.load(); await settle();
  return same(t.rows().map((r) => r.del), ['Delete Third chat', 'Delete Second chat', 'Delete First chat']);
});
await check('a redraw replaces the tabs and never duplicates them, and the button that opens the sidebar stays in the tab bar', async () => {
  const t = setup({ state: threeChats() }); await t.ctl.load(); await settle();
  t.ctl.renderTabs(); t.ctl.renderTabs(); t.ctl.renderRail(); t.ctl.renderRail();
  return t.tabs().length === 3 && t.tabbar.querySelectorAll('.plus').length === 1 && t.history.children.length === 3 && t.tabbar.children[0] === t.railToggle;
});
await check('load(): an open tab that is not a chat any more is dropped; an active id that is not a chat falls back to the last open tab', async () => {
  const t = setup({ state: { chats: [chat(5, 'Only'), chat(4, 'Older')], open: [4, 77, 5], active: 77 } }); await t.ctl.load(); await settle();
  return same(t.lastTabs(), { open: [4, 5], active: 5 }) && same(t.tabTitles(), ['Older', 'Only']) && t.ctl.current().id === 5;
});
await check('load(): with no open tabs the first chat of the list opens and is active', async () => {
  const t = setup({ state: { chats: [chat(5, 'Newest'), chat(4, 'Older')], open: [], active: 9 } }); await t.ctl.load(); await settle();
  return same(t.lastTabs(), { open: [5], active: 5 }) && same(t.tabTitles(), ['Newest']) && t.effects.includes('renderMessages:5');
});
await check('load(): with no chat at all a new one is made and opened (and nothing is remembered before it exists)', async () => {
  const t = setup({ state: { chats: [], open: [], active: null } }); await t.ctl.load(); await settle();
  return same(t.calls.map((c) => c[0]), ['load_state', 'create_chat', 'set_tabs']) && same(t.callsOf('create_chat')[0][1], { title: 'New chat' })
    && same(t.lastTabs(), { open: [100], active: 100 }) && same(t.titles(), ['New chat']) && t.effects.includes('focusInput');
});
await check('load(): when the app cannot read the chats the failure is logged and the status line says so, with the reason cut to 80 characters', async () => {
  const t = setup({ fail: { load_state: 'x'.repeat(200) } }); await t.ctl.load(); await settle();
  return t.logs.length === 1 && t.logs[0][0] === 'load_state failed' && same(t.status, ['COULD NOT READ YOUR SAVED CHATS: ' + 'x'.repeat(80)]) && t.history.children.length === 0 && t.ctl.current() === undefined;
});
// P63: every launch starts in a new, empty chat (like a normal AI app): startFresh() runs once after load(). The old chats stay in the
// history list. A newest chat that is still empty is reused, so empty chats do not pile up.
// P64: like ChatGPT and Claude, the app then shows only that one chat: the tabs that were open at the last quit are closed (the chats
// themselves stay in the history list), so tabs do not pile up from one launch to the next. Tabs opened after the start stay.
await check('startFresh(): when the newest chat has messages a new chat is made and becomes the active one; only the new chat has a tab: set_tabs is remembered once, with just the new id', async () => {
  const t = setup(); await t.loaded();
  await t.ctl.startFresh(); await settle();
  return same(t.calls.map((c) => c[0]), ['create_chat', 'set_tabs'])
    && same(t.callsOf('create_chat')[0][1], { title: 'New chat' })
    && same(t.lastTabs(), { open: [100], active: 100 })
    && t.ctl.current().id === 100 && t.ctl.current().msgs.length === 0
    && t.effects.includes('renderMessages:100') && t.effects.includes('focusInput');
});
await check('startFresh(): the old chats stay in the history list (the new one on top and the only one marked current) and only the new chat has a tab (the restored tabs are closed, the chats are not)', async () => {
  const t = setup(); await t.loaded();
  await t.ctl.startFresh(); await settle();
  return same(t.titles(), ['New chat', 'Third chat', 'Second chat', 'First chat'])
    && same(t.rows().map((r) => r.current), ['true', null, null, null])
    && same(t.tabTitles(), ['New chat'])
    && same(t.tabs().map((x) => x.selected), ['true']);
});
await check('startFresh(): nothing is deleted or renamed', async () => {
  const t = setup(); await t.loaded();
  await t.ctl.startFresh(); await settle();
  return t.callsOf('delete_chat').length === 0 && t.callsOf('rename_chat').length === 0 && t.ctl.state().chats.length === 4;
});
await check('startFresh(): a newest chat that is still empty is reused (no create_chat); it becomes active and is the only open tab', async () => {
  const t = setup(); await t.loaded({ chats: [chat(5, 'New chat', []), chat(4, 'Older'), chat(3, 'Oldest')], open: [3, 4], active: 4 });
  await t.ctl.startFresh(); await settle();
  return t.callsOf('create_chat').length === 0 && same(t.lastTabs(), { open: [5], active: 5 })
    && t.ctl.current().id === 5 && same(t.titles(), ['New chat', 'Older', 'Oldest']) && same(t.tabTitles(), ['New chat'])
    && t.effects.includes('renderMessages:5') && t.effects.includes('focusInput') && same(t.rows().map((r) => r.current), ['true', null, null]);
});
await check('startFresh(): an empty newest chat that already has its tab is reused and its tab is the only one left', async () => {
  const t = setup(); await t.loaded({ chats: [chat(5, 'New chat', []), chat(4, 'Older')], open: [4, 5], active: 4 });
  await t.ctl.startFresh(); await settle();
  return same(t.lastTabs(), { open: [5], active: 5 }) && t.tabs().length === 1 && t.callsOf('create_chat').length === 0;
});
await check('startFresh(): when the empty newest chat is already the active one nothing is asked of the app and nothing is redrawn; the cursor still goes to the message box', async () => {
  const t = setup(); await t.loaded({ chats: [chat(5, 'New chat', []), chat(4, 'Older')], open: [5], active: 5 });
  const before = t.history.children[0];
  await t.ctl.startFresh(); await settle();
  return t.calls.length === 0 && same(t.effects, ['focusInput']) && t.history.children[0] === before;
});
await check('startFresh(): the promise it returns stays pending until the app has made the new chat, then the chat exists (main.js can rely on it)', async () => {
  const t = setup({ hold: { create_chat: true } }); await t.loaded();
  const p = t.ctl.startFresh(); let done = false; Promise.resolve(p).then(() => { done = true; });
  await settle();
  const pendingOk = done === false && t.ctl.current().id === 2 && t.ui.busy === true;
  t.held.create_chat.resolve(100); await p;
  return pendingOk && t.ctl.current().id === 100 && t.ui.busy === false && t.callsOf('set_tabs').length === 1;
});
await check('startFresh(): an empty newest chat that is the active one but has no tab (the saved tabs did not list it) still gets its tab, the only one', async () => {
  const t = setup(); await t.loaded({ chats: [chat(5, 'New chat', []), chat(4, 'Older')], open: [4], active: 5 });
  await t.ctl.startFresh(); await settle();
  return same(t.lastTabs(), { open: [5], active: 5 }) && same(t.tabTitles(), ['New chat']) && t.callsOf('create_chat').length === 0;
});
await check('startFresh(): right after load() made the first chat (no chats before) no second chat is made', async () => {
  const t = setup({ state: { chats: [], open: [], active: null } });
  await t.ctl.load(); await settle(); t.calls.length = 0;
  await t.ctl.startFresh(); await settle();
  return t.calls.length === 0 && t.ctl.state().chats.length === 1 && t.ctl.current().id === 100;
});
await check('startFresh(): only the newest chat counts; an empty older chat does not stop a new chat from being made', async () => {
  const t = setup(); await t.loaded({ chats: [chat(6, 'Busy chat'), chat(5, 'New chat', [])], open: [6], active: 6 });
  await t.ctl.startFresh(); await settle();
  return t.callsOf('create_chat').length === 1 && t.ctl.current().id === 100 && same(t.titles(), ['New chat', 'Busy chat', 'New chat']) && same(t.lastTabs(), { open: [100], active: 100 });
});
await check('startFresh(): with no open tabs after load() the newest chat was opened by load(); a new chat is made and is the only open tab', async () => {
  const t = setup(); await t.loaded({ chats: [chat(5, 'Newest'), chat(4, 'Older')], open: [], active: 9 });
  await t.ctl.startFresh(); await settle();
  return same(t.lastTabs(), { open: [100], active: 100 }) && same(t.titles(), ['New chat', 'Newest', 'Older']);
});
await check('startFresh(): if load() could not read the chats nothing is made (no create_chat, the failure message stays)', async () => {
  const t = setup({ fail: { load_state: 'broken' } });
  await t.ctl.load(); await settle(); const status = t.status.slice(); t.calls.length = 0;
  await t.ctl.startFresh(); await settle();
  return t.calls.length === 0 && same(t.status, status) && status.length === 1 && t.history.children.length === 0 && t.ctl.current() === undefined;
});
await check('startFresh(): if the new chat cannot be made the failure is logged and shown, and the restored chats, tabs and active chat are left as they were', async () => {
  const t = setup(); await t.loaded(); t.fail.create_chat = 'disk full';
  await t.ctl.startFresh(); await settle();
  return t.logs.length === 1 && t.logs[0][0] === 'create_chat failed' && same(t.status, ['COULD NOT START A NEW CHAT: disk full'])
    && t.callsOf('set_tabs').length === 0 && t.ctl.current().id === 2 && t.ctl.state().chats.length === 3
    && same(t.tabTitles(), ['First chat', 'Second chat', 'Third chat']) && t.ui.busy === false;
});
await check('startFresh(): the busy lock is taken for the new chat and released after it, so a message can be sent right away', async () => {
  const t = setup(); await t.loaded();
  await t.ctl.startFresh(); await settle();
  return t.ui.busy === false && t.effects.filter((e) => e.startsWith('busy:')).join() === 'busy:true,busy:false';
});
await check('startFresh(): while the app is busy it does nothing', async () => {
  const t = setup(); await t.loaded(); t.ui.busy = true;
  await t.ctl.startFresh(); await settle();
  return t.calls.length === 0 && t.ctl.current().id === 2;
});
await check('startFresh(): while the app is busy an empty newest chat is not opened either (no tabs closed, nothing asked of the app)', async () => {
  const t = setup(); await t.loaded({ chats: [chat(5, 'New chat', []), chat(4, 'Older')], open: [4], active: 4 }); t.ui.busy = true;
  await t.ctl.startFresh(); await settle();
  return t.calls.length === 0 && t.ctl.current().id === 4 && same(t.tabTitles(), ['Older']);
});
await check('after startFresh() the + button and the history list still add tabs next to the one tab (only the start closes tabs)', async () => {
  const t = setup(); await t.loaded();
  await t.ctl.startFresh(); await settle();
  t.ctl.current().msgs.push({ r: 'u', t: 'hello' }); /* an empty chat would be opened again in place of a new one (P220) */
  fire(t.plusEl(), 'click'); await settle();
  const afterPlus = same(t.lastTabs(), { open: [100, 101], active: 101 });
  t.clickRow(3); await settle(); // rows are now: New chat 101, New chat 100, Third chat, Second chat, First chat
  return afterPlus && same(t.lastTabs(), { open: [100, 101, 2], active: 2 }) && same(t.tabTitles(), ['New chat', 'New chat', 'Second chat']);
});
await check('startFresh(): an empty newest chat that is already the active one but is not the only tab closes the other tabs', async () => {
  const t = setup(); await t.loaded({ chats: [chat(5, 'New chat', []), chat(4, 'Older')], open: [4, 5], active: 5 });
  await t.ctl.startFresh(); await settle();
  return same(t.lastTabs(), { open: [5], active: 5 }) && same(t.tabTitles(), ['New chat']) && t.callsOf('create_chat').length === 0 && t.effects.includes('focusInput');
});
await check('startFresh(): an empty newest chat that is the only tab but not the active chat becomes the active chat', async () => {
  const t = setup(); await t.loaded({ chats: [chat(5, 'New chat', []), chat(4, 'Older')], open: [5], active: 4 });
  await t.ctl.startFresh(); await settle();
  return same(t.lastTabs(), { open: [5], active: 5 }) && t.ctl.current().id === 5 && t.effects.includes('renderMessages:5') && t.callsOf('create_chat').length === 0;
});
await check('current() is the active chat object itself (the page adds messages to it)', async () => {
  const t = setup({ state: threeChats() }); await t.ctl.load(); await settle();
  return t.ctl.current() === t.ctl.state().chats.find((c) => c.id === 2) && t.ctl.state().active === 2;
});

// ---------------------------------------------------------------- history list
await check('clicking a history row opens that chat: its tab is added when it was not open, the tabs are remembered, the chat view and its messages are shown, then the sidebar closes', async () => {
  const t = setup(); await t.loaded({ chats: [chat(3, 'Third chat'), chat(1, 'First chat')], open: [1], active: 1 });
  t.clickRow(0); await settle();
  return same(t.lastTabs(), { open: [1, 3], active: 3 }) && same(t.effects, ['setView:chat', 'renderMessages:3', 'closeRail']) && same(t.tabTitles(), ['First chat', 'Third chat']);
});
await check('clicking the row of a chat that is already open only changes which chat is active', async () => {
  const t = setup(); await t.loaded();
  t.clickRow(2); await settle();
  return same(t.lastTabs(), { open: [1, 2, 3], active: 1 }) && t.ctl.current().id === 1;
});
await check('a row of a chat that is open elsewhere in the list is marked current only in the chat view (not in the Skills map)', async () => {
  const t = setup(); await t.loaded();
  t.ui.view = 'map'; t.ctl.renderRail(); t.ctl.renderTabs();
  return t.rows().every((r) => r.current === null) && t.tabs().every((x) => x.selected === 'false');
});
await check('the × on a row does not delete: it turns that row into the question "Delete this chat?" with Delete and Cancel, the other rows stay as they were', async () => {
  const t = setup(); await t.loaded();
  t.clickDel(1);
  const r = t.rows();
  return t.calls.length === 0 && r[1].confirm === true && r[1].text === 'Delete this chat?' && same(r[1].buttons, ['Delete', 'Cancel']) && r[0].title === 'Third chat' && r[2].title === 'First chat';
});
await check('Cancel puts the row back and deletes nothing', async () => {
  const t = setup(); await t.loaded();
  t.clickDel(1); fire(t.confirmBtn('no'), 'click');
  return t.calls.length === 0 && same(t.titles(), ['Third chat', 'Second chat', 'First chat']) && t.ctl.isConfirming() === false;
});
await check('only one row asks at a time: pressing × on another row moves the question to it', async () => {
  const t = setup(); await t.loaded();
  t.clickDel(0); t.clickDel(2);
  const r = t.rows();
  return r[0].title === 'Third chat' && r[1].title === 'Second chat' && r[2].confirm === true;
});
await check('isConfirming() says whether a row is asking, and cancelConfirm() (the Escape key) puts it back', async () => {
  const t = setup(); await t.loaded();
  const before = t.ctl.isConfirming();
  t.clickDel(0);
  const asking = t.ctl.isConfirming();
  t.ctl.cancelConfirm();
  return before === false && asking === true && t.ctl.isConfirming() === false && same(t.titles(), ['Third chat', 'Second chat', 'First chat']) && t.calls.length === 0;
});
await check('Delete sends delete_chat with that chat id, takes the chat out of the history and the tabs, and remembers the tabs', async () => {
  const t = setup(); await t.loaded();
  t.clickDel(0); fire(t.confirmBtn('yes'), 'click'); await settle();
  return same(t.callsOf('delete_chat'), [['delete_chat', { id: 3 }]]) && same(t.titles(), ['Second chat', 'First chat']) && same(t.tabTitles(), ['First chat', 'Second chat']) && same(t.lastTabs(), { open: [1, 2], active: 2 }) && t.ctl.isConfirming() === false;
});
await check('deleting the active chat moves to the tab on its left and shows that chat', async () => {
  const t = setup(); await t.loaded();
  t.clickDel(1); fire(t.confirmBtn('yes'), 'click'); await settle();
  return t.ctl.current().id === 1 && same(t.lastTabs(), { open: [1, 3], active: 1 }) && t.effects.includes('renderMessages:1') && same(t.tabs().map((x) => x.selected), ['true', 'false']);
});
await check('deleting the very last chat makes a new one, after delete_chat, and opens it', async () => {
  const t = setup(); await t.loaded({ chats: [chat(1, 'Only chat')], open: [1], active: 1 });
  t.clickDel(0); fire(t.confirmBtn('yes'), 'click'); await settle();
  return same(t.calls.map((c) => c[0]), ['delete_chat', 'create_chat', 'set_tabs']) && same(t.titles(), ['New chat']) && same(t.lastTabs(), { open: [100], active: 100 }) && t.ctl.current().id === 100;
});
await check('a delete the app refuses is logged, nothing changes and the row is drawn normally again', async () => {
  const t = setup(); await t.loaded();
  t.fail.delete_chat = 'database is locked';
  t.clickDel(0); fire(t.confirmBtn('yes'), 'click'); await settle();
  return t.logs.length === 1 && t.logs[0][0] === 'delete_chat failed' && t.logs[0][1] === 'database is locked' && same(t.titles(), ['Third chat', 'Second chat', 'First chat']) && t.rows().every((r) => !r.confirm) && t.callsOf('set_tabs').length === 0 && t.ctl.state().chats.length === 3;
});
await check('the × does nothing while a reply is being made (no question appears)', async () => {
  const t = setup(); await t.loaded(); t.ui.busy = true;
  t.clickDel(0);
  return t.rows().every((r) => !r.confirm) && t.ctl.isConfirming() === false && t.calls.length === 0;
});
await check('Delete pressed while a reply is being made (the question was asked before it started) deletes nothing and does not ask the app', async () => {
  const t = setup(); await t.loaded();
  t.clickDel(0); t.ui.busy = true;
  fire(t.confirmBtn('yes'), 'click'); await settle();
  return t.callsOf('delete_chat').length === 0 && t.ctl.state().chats.length === 3 && same(t.ctl.state().open, [1, 2, 3]) && t.logs.length === 0;
});
await check('Delete pressed while a reply is being made drops the question: the row is drawn normally again, nothing is deleted, and the question can be asked again afterwards', async () => {
  const t = setup(); await t.loaded();
  t.clickDel(0); t.ui.busy = true;
  fire(t.confirmBtn('yes'), 'click'); await settle();
  const back = t.rows().every((r) => !r.confirm) && same(t.titles(), ['Third chat', 'Second chat', 'First chat']) && t.ctl.isConfirming() === false;
  t.ui.busy = false;
  t.clickDel(0); const again = t.rows()[0].confirm === true; fire(t.confirmBtn('yes'), 'click'); await settle();
  return back && again && same(t.callsOf('delete_chat'), [['delete_chat', { id: 3 }]]) && same(t.titles(), ['Second chat', 'First chat']);
});
await check('the page keeps the class names, button types and × signs its stylesheet and layout rely on', async () => {
  const t = setup(); await t.loaded(); t.clickDel(0);
  const row = t.rowEl(1);
  const confirm = t.rowEl(0).children[0];
  const buttons = [row.children[0], row.children[1], confirm.children[1], confirm.children[2], t.tabEl(0).children[1], t.plusEl()];
  return t.rowEl(0).className === 'hist-row' && row.className === 'hist-row' && row.children[1].className === 'hist-del' && row.children[1].textContent === '×'
    && confirm.className === 'hist-confirm' && confirm.children[1].className === 'hist-confirm-yes' && confirm.children[2].className === 'hist-confirm-no'
    && t.tabEl(0).className === 'tab' && t.tabEl(0).children[0].className === 't' && t.tabEl(0).children[1].className === 'x' && t.plusEl().className === 'plus'
    && buttons.every((b) => b.type === 'button');
});

// ---------------------------------------------------------------- tabs
await check('clicking a tab opens that chat: remembered, chat view, its messages', async () => {
  const t = setup(); await t.loaded();
  t.clickTab(2); await settle();
  return same(t.lastTabs(), { open: [1, 2, 3], active: 3 }) && same(t.effects, ['setView:chat', 'renderMessages:3']) && same(t.tabs().map((x) => x.selected), ['false', 'false', 'true']);
});
await check('Enter or Space on a tab opens it and the key does not do anything else (default action prevented)', async () => {
  const t = setup(); await t.loaded();
  const e1 = t.keyOnTab(0, 'Enter'); await settle();
  const a1 = t.ctl.current().id;
  const e2 = t.keyOnTab(2, ' '); await settle();
  return e1.defaultPrevented === true && a1 === 1 && e2.defaultPrevented === true && t.ctl.current().id === 3;
});
await check('other keys on a tab do nothing', async () => {
  const t = setup(); await t.loaded();
  const evs = ['a', 'Tab', 'Escape', 'ArrowRight'].map((k) => t.keyOnTab(0, k)); await settle();
  return evs.every((e) => e.defaultPrevented === false) && t.calls.length === 0 && t.ctl.current().id === 2;
});
await check('Enter or Space pressed on the x inside a tab is left alone (the tab does not open its chat and does not swallow the key), so the button can close the tab from the keyboard', async () => {
  const t = setup(); await t.loaded();
  const x = t.tabEl(2).children[1];
  const evs = ['Enter', ' '].map((k) => fire(x, 'keydown', { key: k })); await settle();
  return evs.every((e) => e.defaultPrevented === false) && t.calls.length === 0 && t.ctl.current().id === 2 && same(t.ctl.state().open, [1, 2, 3]) && t.effects.length === 0;
});
await check('the × on a tab closes that tab (a tab that is not active leaves the active chat alone) and does not also open the chat it closes', async () => {
  const t = setup(); await t.loaded();
  t.clickX(2); await settle();
  return same(t.lastTabs(), { open: [1, 2], active: 2 }) && same(t.tabTitles(), ['First chat', 'Second chat']) && t.callsOf('set_tabs').length === 1 && t.ctl.state().chats.length === 3 && same(t.titles(), ['Third chat', 'Second chat', 'First chat']);
});
await check('closing a tab that is not the active one never changes which chat is active, even when another chat is on its left', async () => {
  const t = setup(); await t.loaded({ chats: threeChats().chats, open: [1, 2, 3], active: 1 });
  t.clickX(2); await settle();
  return same(t.lastTabs(), { open: [1, 2], active: 1 }) && t.ctl.current().id === 1 && same(t.tabs().map((x) => x.selected), ['true', 'false']);
});
await check('closing the active tab makes the tab on its left active', async () => {
  const t = setup(); await t.loaded();
  t.clickX(1); await settle();
  return same(t.lastTabs(), { open: [1, 3], active: 1 }) && t.effects.includes('renderMessages:1');
});
await check('closing the active first tab makes the new first tab active', async () => {
  const t = setup(); await t.loaded({ chats: threeChats().chats, open: [1, 2, 3], active: 1 });
  t.clickX(0); await settle();
  return same(t.lastTabs(), { open: [2, 3], active: 2 });
});
await check('closing the last open tab makes a new chat; the closed chat stays in the history list', async () => {
  const t = setup(); await t.loaded({ chats: [chat(1, 'Only chat')], open: [1], active: 1 });
  t.clickX(0); await settle();
  return same(t.callsOf('create_chat'), [['create_chat', { title: 'New chat' }]]) && same(t.lastTabs(), { open: [100], active: 100 }) && same(t.titles(), ['New chat', 'Only chat']) && same(t.tabTitles(), ['New chat']);
});
await check('closing a tab does nothing while a reply is being made', async () => {
  const t = setup(); await t.loaded(); t.ui.busy = true;
  t.clickX(0); await settle();
  return t.calls.length === 0 && same(t.tabTitles(), ['First chat', 'Second chat', 'Third chat']) && same(t.ctl.state().open, [1, 2, 3]);
});
// P65: the × button that was used is removed with its tab, so the keyboard cursor would fall to the page; it must land on a tab instead
await check('closing the active tab with its × puts the cursor on the tab of the chat that is now showing (the one on its left)', async () => {
  const t = setup(); await t.loaded();
  t.clickX(1); await settle();
  return t.ctl.current().id === 1 && t.focused() === t.tabEl(0) && t.focused().parent === t.tabbar && t.focused().children[0].textContent === 'First chat';
});
await check('closing the active first tab puts the cursor on the new first tab, which is now the active one', async () => {
  const t = setup(); await t.loaded({ chats: threeChats().chats, open: [1, 2, 3], active: 1 });
  t.clickX(0); await settle();
  return t.ctl.current().id === 2 && t.focused() === t.tabEl(0) && t.focused().children[0].textContent === 'Second chat';
});
await check('closing a tab that is not active puts the cursor on the tab that took its place, and the active chat does not change', async () => {
  const t = setup(); await t.loaded({ chats: threeChats().chats, open: [1, 2, 3], active: 1 });
  t.clickX(1); await settle();
  return t.ctl.current().id === 1 && t.focused() === t.tabEl(1) && t.focused().children[0].textContent === 'Third chat';
});
await check('closing the last tab in the bar when it is not active puts the cursor on the new last tab', async () => {
  const t = setup(); await t.loaded({ chats: threeChats().chats, open: [1, 2, 3], active: 1 });
  t.clickX(2); await settle();
  return t.ctl.current().id === 1 && t.focused() === t.tabEl(1) && t.focused().children[0].textContent === 'Second chat';
});
await check('closing a tab does not move the cursor while a reply is being made', async () => {
  const t = setup(); await t.loaded(); t.ui.busy = true;
  t.clickX(0); await settle();
  return t.focusLog.length === 0;
});
await check('closing the last open tab leaves the cursor to the new chat (the message box), not to a tab', async () => {
  const t = setup(); await t.loaded({ chats: [chat(1, 'Only chat')], open: [1], active: 1 });
  t.clickX(0); await settle();
  return t.focusLog.length === 0 && t.effects.filter((e) => e === 'focusInput').length === 1;
});
await check('closing a tab puts the cursor on a tab only, never in the message box, and moves it exactly once', async () => {
  const t = setup(); await t.loaded();
  t.clickX(1); await settle();
  return t.focusLog.length === 1 && !t.effects.includes('focusInput');
});
await check('a tab that is not closed keeps its element: only the cursor moves, the other tabs are those drawn by the close', async () => {
  const t = setup(); await t.loaded();
  t.clickX(0); await settle();
  return same(t.tabTitles(), ['Second chat', 'Third chat']) && t.focusLog.length === 1 && t.tabbar.children.includes(t.focused()) && t.focused().children[0].textContent === 'Second chat';
});
// P66: in the history list the button that was used is removed when its row changes, so the keyboard cursor would fall to the page
await check('the × of a history row asks "Delete this chat?" and puts the cursor on Cancel (the safe button)', async () => {
  const t = setup(); await t.loaded();
  t.clickDel(1); await settle();
  return t.rows()[1].confirm === true && t.focused() === t.confirmBtn('no') && t.focused().textContent === 'Cancel';
});
await check('Cancel puts the cursor back on the × of the same row', async () => {
  const t = setup(); await t.loaded();
  t.clickDel(1); fire(t.confirmBtn('no'), 'click'); await settle();
  return t.rows()[1].confirm !== true && t.focused() === t.rowEl(1).children[1] && t.focused().getAttribute('aria-label') === 'Delete Second chat';
});
await check('deleting a chat puts the cursor on the history row that took its place', async () => {
  const t = setup(); await t.loaded();
  t.clickDel(1); fire(t.confirmBtn('yes'), 'click'); await settle();
  return same(t.titles(), ['Third chat', 'First chat']) && t.focused() === t.rowEl(1).children[0] && t.focused().textContent === 'First chat';
});
await check('deleting the last row of the list puts the cursor on the new last row', async () => {
  const t = setup(); await t.loaded();
  t.clickDel(2); fire(t.confirmBtn('yes'), 'click'); await settle();
  return same(t.titles(), ['Third chat', 'Second chat']) && t.focused() === t.rowEl(1).children[0] && t.focused().textContent === 'Second chat';
});
await check('Delete pressed while a reply is being made redraws the row and puts the cursor on its ×', async () => {
  const t = setup(); await t.loaded();
  t.clickDel(1); t.ui.busy = true; fire(t.confirmBtn('yes'), 'click'); await settle();
  return t.callsOf('delete_chat').length === 0 && t.rows()[1].confirm !== true && t.focused() === t.rowEl(1).children[1];
});
await check('a delete the app refuses leaves the chat in the list and puts the cursor on its ×', async () => {
  const t = setup(); await t.loaded(); t.fail.delete_chat = 'database is locked';
  t.clickDel(1); fire(t.confirmBtn('yes'), 'click'); await settle();
  return same(t.titles(), ['Third chat', 'Second chat', 'First chat']) && t.focused() === t.rowEl(1).children[1];
});
await check('deleting the only chat leaves the cursor to the new chat (the message box), not to a history row', async () => {
  const t = setup(); await t.loaded({ chats: [chat(1, 'Only chat')], open: [1], active: 1 });
  t.clickDel(0); fire(t.confirmBtn('yes'), 'click'); await settle();
  return t.effects.filter((e) => e === 'focusInput').length === 1 && t.focusLog.length === 1 && t.focusLog[0].textContent === 'Cancel';
});
await check('the cursor is not moved when it is somewhere else (the message box, say): asking, cancelling and deleting leave it alone', async () => {
  const t = setup({ activeEl: { id: 'input' } }); await t.loaded();
  t.clickDel(1); fire(t.confirmBtn('no'), 'click'); t.clickDel(1); fire(t.confirmBtn('yes'), 'click'); await settle();
  return t.focusLog.length === 0 && same(t.titles(), ['Third chat', 'First chat']);
});
await check('a delete that ends after the cursor was moved elsewhere does not take it back', async () => {
  const t = setup({ hold: { delete_chat: true } }); await t.loaded();
  t.clickDel(1); fire(t.confirmBtn('yes'), 'click'); await settle();
  t.ui.activeEl = { id: 'input' }; t.focusLog.length = 0;
  t.held.delete_chat.resolve(true); await settle();
  return same(t.titles(), ['Third chat', 'First chat']) && t.focusLog.length === 0;
});
await check('the cursor moves exactly once per step: asking, cancelling, deleting', async () => {
  const t = setup(); await t.loaded();
  t.clickDel(1); const a = t.focusLog.length; fire(t.confirmBtn('no'), 'click'); const b = t.focusLog.length;
  t.clickDel(0); fire(t.confirmBtn('yes'), 'click'); await settle();
  return a === 1 && b === 2 && t.focusLog.length === 4;
});
await check('when the page itself has the cursor (the used button is gone), the cursor is moved into the list', async () => {
  const t = setup(); await t.loaded(); t.ui.activeEl = t.body;
  t.clickDel(1); await settle();
  return t.focused() === t.confirmBtn('no');
});
await check('opening a chat (tab, row or key) does nothing while a reply is being made', async () => {
  const t = setup(); await t.loaded(); t.ui.busy = true;
  t.clickTab(0); t.keyOnTab(2, 'Enter'); t.clickRow(0); await settle();
  return t.calls.length === 0 && t.ctl.current().id === 2 && t.effects.every((e) => e === 'closeRail');
});
await check('a set_tabs the app refuses is logged and the page carries on', async () => {
  const t = setup(); await t.loaded(); t.fail.set_tabs = 'no space left';
  t.clickTab(0); await settle();
  return t.logs.length === 1 && t.logs[0][0] === 'set_tabs failed' && t.logs[0][1] === 'no space left' && t.ctl.current().id === 1 && t.effects.includes('renderMessages:1');
});

// ---------------------------------------------------------------- new chat
await check('the + button and newChat() make a chat: it goes to the top of the history, becomes the last tab and the active chat, is remembered, and the message box gets the cursor', async () => {
  const t = setup(); await t.loaded();
  fire(t.plusEl(), 'click'); await settle();
  return same(t.callsOf('create_chat'), [['create_chat', { title: 'New chat' }]]) && same(t.titles(), ['New chat', 'Third chat', 'Second chat', 'First chat'])
    && same(t.tabTitles(), ['First chat', 'Second chat', 'Third chat', 'New chat']) && same(t.lastTabs(), { open: [1, 2, 3, 100], active: 100 })
    && same(t.effects, ['busy:true', 'busy:false', 'setView:chat', 'renderMessages:100', 'focusInput']) && t.ctl.current().title === 'New chat' && same(t.ctl.current().msgs, []);
});
await check('while the app makes the chat the lock is held (so nothing else starts), and it is given back afterwards', async () => {
  const t = setup({ hold: {} }); await t.loaded(); t.hold.create_chat = true;
  const p = t.ctl.newChat(); await settle();
  const during = t.ui.busy;
  t.held.create_chat.resolve(55); await p; await settle();
  return during === true && t.ui.busy === false && t.ctl.current().id === 55;
});
await check('a second newChat() while one is being made does nothing (one create_chat only)', async () => {
  const t = setup(); await t.loaded(); t.hold.create_chat = true;
  const p = t.ctl.newChat(); t.ctl.newChat(); t.ctl.newChat(); await settle();
  t.held.create_chat.resolve(55); await p; await settle();
  return t.callsOf('create_chat').length === 1 && t.ctl.state().chats.length === 4;
});
await check('newChat() does nothing while a reply is being made', async () => {
  const t = setup(); await t.loaded(); t.ui.busy = true;
  const r = t.ctl.newChat(); await settle();
  return r === undefined && t.calls.length === 0 && t.ctl.state().chats.length === 3;
});
await check('a chat the app cannot create: the lock is given back, the failure is logged, the status line says so (reason cut to 80 characters), the lists are as they were', async () => {
  const t = setup(); await t.loaded(); t.fail.create_chat = 'y'.repeat(200);
  await t.ctl.newChat(); await settle();
  return t.ui.busy === false && t.logs.length === 1 && t.logs[0][0] === 'create_chat failed' && same(t.status, ['COULD NOT START A NEW CHAT: ' + 'y'.repeat(80)])
    && t.ctl.state().chats.length === 3 && same(t.ctl.state().open, [1, 2, 3]) && t.ctl.current().id === 2 && t.callsOf('set_tabs').length === 0;
});

// ---------------------------------------------------------------- the name a first message gives
await check('autoTitle(): a chat still called "New chat" is named after its first message; the list and the tabs are redrawn and the app is told', async () => {
  const t = setup(); await t.loaded({ chats: [chat(7, 'New chat')], open: [7], active: 7 });
  const c = t.ctl.current();
  t.ctl.autoTitle(c, 'Explain this binary'); await settle();
  return c.title === 'Explain this binary' && same(t.titles(), ['Explain this binary']) && same(t.tabTitles(), ['Explain this binary']) && same(t.callsOf('rename_chat'), [['rename_chat', { id: 7, title: 'Explain this binary' }]]);
});
await check('autoTitle(): a name longer than 30 characters is cut to 30 with an ellipsis; exactly 30 is kept whole', async () => {
  const t = setup(); await t.loaded({ chats: [chat(7, 'New chat'), chat(8, 'New chat')], open: [7, 8], active: 7 });
  const [c7, c8] = [t.ctl.state().chats[0], t.ctl.state().chats[1]];
  t.ctl.autoTitle(c7, 'a'.repeat(31)); t.ctl.autoTitle(c8, 'b'.repeat(30)); await settle();
  return c7.title === 'a'.repeat(30) + '…' && c8.title === 'b'.repeat(30) && same(t.callsOf('rename_chat').map((x) => x[1].title), ['a'.repeat(30) + '…', 'b'.repeat(30)]);
});
await check('autoTitle(): a chat that already has a name keeps it (no rename, no redraw)', async () => {
  const t = setup(); await t.loaded();
  const c = t.ctl.current(); const before = t.history.children[0];
  t.ctl.autoTitle(c, 'something else'); await settle();
  return c.title === 'Second chat' && t.calls.length === 0 && t.history.children[0] === before;
});
await check('autoTitle(): a rename the app refuses is logged; the name still shows on the page', async () => {
  const t = setup(); await t.loaded({ chats: [chat(7, 'New chat')], open: [7], active: 7 }); t.fail.rename_chat = 'read only';
  t.ctl.autoTitle(t.ctl.current(), 'budget'); await settle();
  return t.logs.length === 1 && t.logs[0][0] === 'rename_chat failed' && same(t.titles(), ['budget']);
});

// ---------------------------------------------------------------- p219: the title a model suggests after the first reply
async function polished(reply, opts = {}) {
  const t = setup({ hold: { suggest_title: true } }); await t.loaded({ chats: [chat(7, 'New chat'), chat(2, 'Second chat')], open: [7, 2], active: 7 });
  const c = t.ctl.current();
  t.ctl.autoTitle(c, opts.text || 'can you help me sort out my week'); await settle();
  t.ctl.polishTitle(c); await settle();
  const row = t.history.children[0]; /* the row as it stands while the title is being made */
  if (opts.between) await opts.between(t, c);
  if (t.held.suggest_title) { if (opts.fail) t.held.suggest_title.reject(opts.fail); else t.held.suggest_title.resolve(reply); }
  await settle();
  return { t, c, row, renames: t.callsOf('rename_chat').map((x) => x[1].title), asks: t.callsOf('suggest_title') };
}
await check('polishTitle(): asks for a title for the first message and renames the chat, list and tab, without drawing the row again', async () => {
  const r = await polished('"Weekly Plan."');
  return r.c.title === 'Weekly Plan' && same(r.asks, [['suggest_title', { text: 'can you help me sort out my week' }]]) && same(r.renames, ['Sort out my week', 'Weekly Plan'])
    && same(r.t.titles(), ['Weekly Plan', 'Second chat']) && same(r.t.tabTitles(), ['Weekly Plan', 'Second chat']) && r.t.history.children[0] === r.row;
});
await check('polishTitle(): asks only once, and not at all for a chat that was already named', async () => {
  const r = await polished('Weekly Plan');
  r.t.ctl.polishTitle(r.c); r.t.ctl.polishTitle(r.t.ctl.state().chats[1]); await settle();
  return r.t.callsOf('suggest_title').length === 1;
});
await check('polishTitle(): an unusable answer keeps the first title', async () => {
  const r = await polished('   ');
  return r.c.title === 'Sort out my week' && same(r.renames, ['Sort out my week']);
});
await check('polishTitle(): a failed request is logged and keeps the first title', async () => {
  const r = await polished(null, { fail: 'rate limited' });
  return r.c.title === 'Sort out my week' && r.t.logs.length === 1 && r.t.logs[0][0] === 'suggest_title failed';
});
await check('polishTitle(): a chat deleted while the title was being made is not renamed', async () => {
  const r = await polished('Weekly Plan', { between: async (t) => { fire(t.rowEl(0).children[1], 'click'); await settle(); fire(t.history.children[0].children[0].children[1], 'click'); await settle(); } });
  return r.t.ctl.state().chats.every((c) => c.id !== 7) && same(r.renames, ['Sort out my week']);
});
await check('polishTitle(): a long first message is sent cut to 400 characters', async () => {
  const r = await polished('Weekly Plan', { text: 'word '.repeat(200) });
  return r.asks[0][1].text.length === 400;
});
await check('polishTitle(): the 400 characters sent never end in half a character', async () => {
  const r = await polished('Weekly Plan', { text: 'a'.repeat(399) + '😀 and more' });
  return r.asks[0][1].text === 'a'.repeat(399) + '😀';
});

// ---------------------------------------------------------------- p170: the keyboard cursor after a chat is picked or the question is put away
await check('p170: a chat picked from the history with the keyboard puts the cursor in the message box', async () => {
  const t = setup(); await t.loaded();
  fire(t.rowEl(0).children[0], 'click', { detail: 0 });
  return t.ctl.current().id === 3 && t.effects.filter((e) => e === 'focusInput').length === 1 && t.effects.indexOf('renderMessages:3') < t.effects.indexOf('focusInput');
});
await check('p170: a chat picked with the mouse or a finger does not move the cursor (no on-screen keyboard appears)', async () => {
  const t = setup(); await t.loaded();
  fire(t.rowEl(0).children[0], 'click', { detail: 1 });
  return t.ctl.current().id === 3 && !t.effects.includes('focusInput');
});
await check('p170: while an answer is being made a row picked with the keyboard changes nothing and the cursor stays', async () => {
  const t = setup(); await t.loaded(); t.ui.busy = true;
  fire(t.rowEl(0).children[0], 'click', { detail: 0 });
  return t.ctl.current().id === 2 && !t.effects.includes('focusInput');
});
for (const key of ['Enter', ' ']) {
  await check('p170: ' + (key === ' ' ? 'Space' : key) + ' on a tab opens that chat and the cursor stays on its tab', async () => {
    const t = setup(); await t.loaded();
    const old = t.tabEl(2);
    t.keyOnTab(2, key);
    return t.ctl.current().id === 3 && t.tabEl(2) !== old && t.focused() === t.tabEl(2);
  });
}
await check('p170: a mouse click on a tab moves the cursor nowhere', async () => {
  const t = setup(); await t.loaded();
  const before = t.focusLog.length;
  t.clickTab(2);
  return t.ctl.current().id === 3 && t.focusLog.length === before;
});
await check('p170: Escape on "Delete this chat?" puts the cursor on that row\'s ×', async () => {
  const t = setup(); await t.loaded();
  t.clickDel(1);
  t.ctl.cancelConfirm();
  return t.focused() === t.rowEl(1).children[1];
});
await check('p170: Escape does not take the cursor from somewhere else, and with nothing asked it does nothing', async () => {
  const t = setup(); await t.loaded();
  const before = t.focusLog.length;
  t.ctl.cancelConfirm();
  const idle = t.focusLog.length === before;
  t.ui.activeEl = node('textarea');
  t.clickDel(1);
  t.ctl.cancelConfirm();
  return idle && t.focusLog.length === before && t.ctl.isConfirming() === false;
});

// ---------------------------------------------------------------- P200: a reply is not read aloud over another chat
/* three chats, Second chat (id 2) on screen; the history rows are 3, 2, 1 and the tabs 1, 2, 3 */
const spoken = async (opts) => { const t = setup(opts); await t.loaded(); return t; };
await check('P200: opening another chat from the history stops speech', async () => {
  const t = await spoken(); t.clickRow(0); await settle();
  return t.ui.stops === 1;
});
await check('P200: opening another chat from its tab, by click or by Enter, stops speech', async () => {
  const click = await spoken(); click.clickTab(0); await settle();
  const key = await spoken(); key.keyOnTab(2, 'Enter'); await settle();
  return click.ui.stops === 1 && key.ui.stops === 1;
});
await check('P200: picking the chat that is already on screen does not cut it, from the history, the tab or the map', async () => {
  const t = await spoken(); t.clickRow(1); t.clickTab(1); await settle();
  const map = await spoken({ view: 'map' }); map.clickTab(1); await settle();
  return t.ui.stops === 0 && map.ui.stops === 0;
});
await check('P200: closing the tab on screen stops speech, closing another tab does not', async () => {
  const on = await spoken(); on.clickX(1); await settle();
  const off = await spoken(); off.clickX(0); await settle();
  return on.ui.stops === 1 && off.ui.stops === 0;
});
await check('P200: closing the only tab (a new chat takes its place) stops speech', async () => {
  const t = await spoken({ state: { chats: [chat(1, 'First chat')], open: [1], active: 1 } }); t.clickX(0); await settle();
  return t.ui.stops >= 1;
});
await check('P200: a new chat stops speech once it is there, and a new chat that could not be made does not', async () => {
  const made = await spoken(); await made.ctl.newChat(); await settle();
  const not = await spoken(); not.fail.create_chat = 'disk full'; await not.ctl.newChat(); await settle();
  return made.ui.stops === 1 && not.ui.stops === 0;
});
await check('P200: deleting the chat on screen stops speech; deleting another chat, or a delete that fails, does not', async () => {
  const on = await spoken(); on.clickDel(1); fire(on.confirmBtn('yes'), 'click'); await settle();
  const off = await spoken(); off.clickDel(0); fire(off.confirmBtn('yes'), 'click'); await settle();
  const not = await spoken(); not.fail.delete_chat = 'locked'; not.clickDel(1); fire(not.confirmBtn('yes'), 'click'); await settle();
  return on.ui.stops === 1 && off.ui.stops === 0 && not.ui.stops === 0 && on.callsOf('delete_chat').length === 1;
});
await check('P200: redrawing the list and the tabs, or a chat getting its name, does not cut speech', async () => {
  const t = await spoken({ state: { chats: [chat(1, 'New chat')], open: [1], active: 1 } });
  t.ctl.autoTitle(t.ctl.current(), 'hello there'); t.ctl.renderRail(); t.ctl.renderTabs(); await settle();
  return t.ui.stops === 0;
});

// ---- P214: search the chats in the history list
const found = () => ({ chats: [
  chat(3, 'Holiday plans', [{ r: 'u', t: 'where should we go' }, { r: 'b', t: 'Try the Western Ghats.' }]),
  chat(2, 'Rust borrow error', [{ r: 'u', t: 'why does this MOVE fail\n\n[Attached image "shot.png"]' }]),
  chat(1, 'Notes', [{ r: 'u', t: formatMessage('read this', [{ kind: 'text', name: 'a.txt', text: 'SECRETWORDS', chars: 11 }]) }]),
], open: [3], active: 3 });
const ALL = ['Holiday plans', 'Rust borrow error', 'Notes'];
async function searching(q) {
  const t = setup(); await t.loaded(found()); t.search.value = q; fire(t.search, 'input'); return t;
}
await check('P214: typing shows only the chats whose title holds the words, in any case', async () => {
  const t = await searching('HOLIDAY'); return same(t.titles(), ['Holiday plans']);
});
await check('P214: what was said counts too, in your message and in the reply', async () => {
  const mine = await searching('move fail'), theirs = await searching('western ghats');
  return same(mine.titles(), ['Rust borrow error']) && same(theirs.titles(), ['Holiday plans']);
});
await check('P214: the text inside an attached file is not searched, and neither are the markers around it', async () => {
  const inside = await searching('secretwords'), marker = await searching('attached'), typed = await searching('read this');
  return inside.titles().every((x) => !ALL.includes(x)) && marker.titles().every((x) => !ALL.includes(x)) && same(typed.titles(), ['Notes']);
});
await check('P214: nothing found says so, and emptying the box shows every chat again', async () => {
  const t = await searching('zebra');
  const none = t.history.children.length === 1 && t.history.children[0].textContent === 'No chats match' && t.history.children[0].children.length === 0;
  t.search.value = '  '; fire(t.search, 'input');
  return none && same(t.titles(), ALL);
});
await check('P214: Escape empties the box, shows every chat and goes no further; with an empty box it is left alone', async () => {
  const t = await searching('notes');
  const first = fire(t.search, 'keydown', { key: 'Escape' });
  const cleared = t.search.value === '' && same(t.titles(), ALL);
  const second = fire(t.search, 'keydown', { key: 'Escape' });
  return cleared && first.stopped && first.defaultPrevented && !second.stopped && !second.defaultPrevented;
});
await check('P214: the Escape that drops a half typed word of an input method keeps the search', async () => {
  const t = await searching('notes'); const ev = fire(t.search, 'keydown', { key: 'Escape', isComposing: true });
  return t.search.value === 'notes' && same(t.titles(), ['Notes']) && !ev.defaultPrevented;
});
await check('P214: deleting a chat that the search found deletes that one, and the search stays', async () => {
  const t = await searching('notes'); t.clickDel(0); fire(t.confirmBtn('yes'), 'click'); await settle();
  return same(t.callsOf('delete_chat'), [['delete_chat', { id: 1 }]]) && t.search.value === 'notes' && t.history.children[0].textContent === 'No chats match';
});
await check('P214: Cancel on a found chat puts the keyboard cursor back on its row', async () => {
  const t = await searching('notes'); t.clickDel(0); fire(t.confirmBtn('no'), 'click');
  return t.focused() === t.rowEl(0).children[1];
});
await check('P214: with several chats found, the cursor stays on the found row, not on its place among all the chats', async () => {
  const t = await searching('this');
  const both = same(t.titles(), ['Rust borrow error', 'Notes']);
  t.clickDel(0); const asked = t.focused() === t.confirmBtn('no');
  fire(t.confirmBtn('no'), 'click'); const back = t.focused() === t.rowEl(0).children[1];
  t.clickDel(0); t.ctl.cancelConfirm(); const escaped = t.focused() === t.rowEl(0).children[1];
  return both && asked && back && escaped;
});
await check('P214: a changed search drops the "Delete this chat?" question', async () => {
  const t = await searching('notes'); t.clickDel(0); t.search.value = 'note'; fire(t.search, 'input');
  return t.ctl.isConfirming() === false && same(t.titles(), ['Notes']);
});
await check('P214: a new chat empties the search, so that the new chat is in the list', async () => {
  const t = await searching('notes'); await t.ctl.newChat(); await settle();
  return t.search.value === '' && same(t.titles(), ['New chat'].concat(ALL));
});

// ---- P220: New chat opens the newest chat again while it is still empty
const emptyNewest = () => ({ chats: [chat(5, 'New chat', []), chat(4, 'Older')], open: [4], active: 4 });
await check('P220: New chat opens the newest chat again while it is empty: no new one, it gets a tab, the screen and the cursor', async () => {
  const t = setup(); await t.loaded(emptyNewest()); t.ui.view = 'map';
  await t.ctl.newChat(); await settle();
  return t.callsOf('create_chat').length === 0 && t.ctl.current().id === 5 && t.ui.view === 'chat' && same(t.lastTabs(), { open: [4, 5], active: 5 })
    && same(t.titles(), ['New chat', 'Older']) && t.effects.includes('renderMessages:5') && t.effects.includes('focusInput') && t.ui.stops === 1;
});
await check('P220: pressing the + tab again and again adds no rows and no tabs', async () => {
  const t = setup(); await t.loaded();
  fire(t.plusEl(), 'click'); await settle(); fire(t.plusEl(), 'click'); await settle(); await t.ctl.newChat(); await settle();
  return t.callsOf('create_chat').length === 1 && t.titles().length === 4 && same(t.lastTabs(), { open: [1, 2, 3, 100], active: 100 });
});
await check('P220: New chat on the empty chat that is showing does not stop speech', async () => {
  const t = setup(); await t.loaded({ chats: [chat(5, 'New chat', []), chat(4, 'Older')], open: [5], active: 5 });
  await t.ctl.newChat(); await settle();
  return t.ui.stops === 0 && t.callsOf('create_chat').length === 0 && same(t.lastTabs(), { open: [5], active: 5 }) && t.effects.includes('focusInput');
});
await check('P220: once the newest chat has a message, New chat makes another', async () => {
  const t = setup(); await t.loaded(emptyNewest()); await t.ctl.newChat(); await settle();
  t.ctl.current().msgs.push({ r: 'u', t: 'hello' });
  await t.ctl.newChat(); await settle();
  return t.callsOf('create_chat').length === 1 && t.ctl.current().id === 100;
});
await check('P220: an empty chat that is not the newest is left alone, and New chat makes one', async () => {
  const t = setup(); await t.loaded({ chats: [chat(6, 'Busy chat'), chat(5, 'New chat', [])], open: [6], active: 6 });
  await t.ctl.newChat(); await settle();
  return t.callsOf('create_chat').length === 1 && t.ctl.current().id === 100;
});
await check('P220: during an answer New chat does nothing, also with an empty chat to go to', async () => {
  const t = setup(); await t.loaded(emptyNewest()); t.ui.busy = true;
  await t.ctl.newChat(); await settle();
  return t.ctl.current().id === 4 && t.calls.length === 0 && t.effects.length === 0;
});
await check('P220: going to the empty chat empties the search, so that it is in the list', async () => {
  const t = setup(); await t.loaded(emptyNewest()); t.search.value = 'older'; fire(t.search, 'input');
  await t.ctl.newChat(); await settle();
  return t.search.value === '' && same(t.titles(), ['New chat', 'Older']);
});
await check('P220: closing the only tab goes to the empty chat there already is', async () => {
  const t = setup(); await t.loaded(emptyNewest());
  t.clickX(0); await settle();
  return t.callsOf('create_chat').length === 0 && same(t.lastTabs(), { open: [5], active: 5 }) && t.ui.stops === 1 && same(t.tabTitles(), ['New chat']);
});

// ---- P215: a search that is on while messages arrive or go, and the keyboard cursor when nothing is left
const msgsOf = (t, id) => t.ctl.state().chats.find((c) => c.id === id).msgs;
await check('P215: a reply that arrives during a search brings its chat into the list', async () => {
  const t = await searching('monsoon');
  const before = t.titles(); msgsOf(t, 3).push({ r: 'b', t: 'Best after the monsoon.' }); t.ctl.searchAgain();
  return same(before, ['No chats match']) && same(t.titles(), ['Holiday plans']);
});
await check('P215: a chat that no longer holds the words leaves the list', async () => {
  const t = await searching('western'); msgsOf(t, 3).splice(1, 1, { r: 'b', t: 'Try the coast.' }); t.ctl.searchAgain();
  return same(t.titles(), ['No chats match']);
});
await check('P215: with the same chats still matching, or with no search, the rows are left alone', async () => {
  /* P234: the first message written moves chat 1 to the top, under Today; the next one changes nothing on the list */
  const t = await searching('notes'); msgsOf(t, 1).push({ r: 'b', t: 'more' }); t.ctl.searchAgain(); const row = t.rowEl(0); msgsOf(t, 1).push({ r: 'b', t: 'and more' }); t.ctl.searchAgain();
  const same1 = t.rowEl(0) === row;
  const plain = setup(); await plain.loaded(found()); const first = plain.rowEl(0); plain.ctl.searchAgain();
  return same1 && plain.rowEl(0) === first;
});
await check('P215: the keyboard cursor stays on its chat when rows are added above it, on the button it was on', async () => {
  const t = await searching('monsoon');
  msgsOf(t, 1).push({ r: 'b', t: 'monsoon' }); t.ctl.searchAgain();
  t.ui.activeEl = t.rowEl(0).children[1]; msgsOf(t, 3).push({ r: 'b', t: 'monsoon' }); t.ctl.searchAgain();
  return same(t.titles(), ['Holiday plans', 'Notes']) && t.focused() === t.rowEl(1).children[1];
});
await check('P215: a "Delete this chat?" that stays in the list keeps its question and the cursor on Cancel', async () => {
  const t = await searching('notes'); t.clickDel(0); t.ui.activeEl = t.confirmBtn('no');
  msgsOf(t, 3).push({ r: 'b', t: 'see my notes' }); t.ctl.searchAgain();
  return t.ctl.isConfirming() === true && t.focused() === t.confirmBtn('no') && t.titles().length === 2;
});
await check('P215: when the row under the cursor or under the question leaves the list, the cursor goes to the search box', async () => {
  const t = await searching('western'); t.clickDel(0); t.ui.activeEl = t.confirmBtn('no');
  msgsOf(t, 3).splice(1, 1); t.ctl.searchAgain();
  return t.ctl.isConfirming() === false && t.focused() === t.search;
});
await check('P215: a cursor that is somewhere else is not taken', async () => {
  const t = await searching('monsoon'); const n = t.focusLog.length; msgsOf(t, 3).push({ r: 'b', t: 'monsoon' }); t.ctl.searchAgain();
  return t.focusLog.length === n;
});
await check('P215: deleting the only chat found puts the keyboard cursor in the search box', async () => {
  const t = await searching('notes'); t.clickDel(0); fire(t.confirmBtn('yes'), 'click'); await settle();
  return same(t.titles(), ['No chats match']) && t.focused() === t.search;
});
await check('P215: main.js searches again when a message is added or taken back, by a send or by Live', async () => {
  const main = readFileSync('src/main.js', 'utf8');
  return main.includes('setBusy: function (on) { busy = on; if (!on) chatsCtl.searchAgain(); },')
    && main.includes('renderMessages: function () { renderMsgs(); chatsCtl.searchAgain(); },')
    && main.includes('addMessage: function (chatId, msg) { liveChat.add(chatId, msg); chatsCtl.searchAgain(); },');
});

// ---- P215 with P219: a title that arrives while a search is on
await check('P215: a suggested title that matches the search brings its chat into the list', async () => {
  const t = setup({ hold: { suggest_title: true } }); await t.loaded({ chats: [chat(7, 'New chat'), chat(2, 'Second chat')], open: [7, 2], active: 7 });
  const c = t.ctl.state().chats[0];
  t.ctl.autoTitle(c, 'can you help me sort out my week');
  t.search.value = 'planner'; fire(t.search, 'input');
  const before = t.titles();
  t.ctl.polishTitle(c); await settle(); t.held.suggest_title.resolve('Planner'); await settle();
  return same(before, ['No chats match']) && same(t.titles(), ['Planner']);
});

// ---- P223: a greeting names nothing, and old names made from one are made again at start
await check('P223: a greeting as the first message gives "Short chat" and asks no model for a title', async () => {
  const t = setup(); await t.loaded({ chats: [chat(7, 'New chat', [])], open: [7], active: 7 });
  const c = t.ctl.state().chats[0];
  t.ctl.autoTitle(c, 'Hello.'); t.ctl.polishTitle(c); await settle();
  return c.title === 'Short chat' && t.callsOf('suggest_title').length === 0 && same(t.callsOf('rename_chat'), [['rename_chat', { id: 7, title: 'Short chat' }]]);
});
await check('P223: the first real message after a greeting names the chat, and only then the model is asked', async () => {
  const t = setup(); await t.loaded({ chats: [chat(7, 'New chat', [])], open: [7], active: 7 });
  const c = t.ctl.state().chats[0];
  t.ctl.autoTitle(c, 'hi'); t.ctl.autoTitle(c, 'ok'); t.ctl.autoTitle(c, 'can you fix my code'); t.ctl.polishTitle(c); await settle();
  return c.title === 'Fix my code' && t.callsOf('rename_chat').length === 2 && same(t.callsOf('suggest_title'), [['suggest_title', { text: 'can you fix my code' }]]);
});
await check('P223: load() renames a chat that was named after a greeting, saves it, and leaves the others alone', async () => {
  const t = setup({ state: { chats: [chat(3, 'Hello.', [{ r: 'u', t: 'Hello.' }, { r: 'b', t: 'Hi' }, { r: 'u', t: 'what is DNS' }]), chat(2, 'whay', [{ r: 'u', t: 'whay' }]), chat(1, 'My notes')], open: [1], active: 1 } });
  await t.ctl.load(); await settle();
  return same(t.titles(), ['What is DNS', 'Short chat', 'My notes']) && same(t.callsOf('rename_chat'), [['rename_chat', { id: 3, title: 'What is DNS' }], ['rename_chat', { id: 2, title: 'Short chat' }]]);
});

// ---- P224: rename a chat
const clock = () => { let t = 1000; const f = () => t; f.go = (ms) => { t += ms; }; return f; };
const renaming = async (opts) => { const t = setup(Object.assign({ now: clock() }, opts)); await t.loaded(); return t; };
const box = (t, i) => t.rowEl(i).children[0];
const typeName = (t, i, value) => { const f = box(t, i); f.value = value; fire(f, 'input'); return f; };
const twice = (t, i) => { t.clickRow(i); t.clickRow(i); };
await check('P224: a second click on a row within half a second turns it into a box that holds the name', async () => {
  const t = await renaming(); twice(t, 0);
  return box(t, 0).tag === 'input' && box(t, 0).value === 'Third chat' && box(t, 0).getAttribute('aria-label') === 'Chat name' && t.focused() === box(t, 0);
});
await check('P224: two slow clicks, or two different rows, only open the chats', async () => {
  const now = clock(); const t = setup({ now }); await t.loaded();
  t.clickRow(0); now.go(600); t.clickRow(0); t.clickRow(1); t.clickRow(2);
  return [0, 1, 2].every((i) => box(t, i).tag === 'button');
});
await check('P224: two key presses on a row do not start a rename; F2 does', async () => {
  const t = await renaming();
  fire(box(t, 0), 'click', { detail: 0 }); fire(box(t, 0), 'click', { detail: 0 });
  const before = box(t, 0).tag; const ev = fire(box(t, 1), 'keydown', { key: 'F2' });
  return before === 'button' && ev.defaultPrevented && box(t, 1).tag === 'input' && box(t, 1).value === 'Second chat';
});
await check('P224: Enter saves the new name on the row, on its tab and in the app', async () => {
  const t = await renaming(); twice(t, 0); fire(typeName(t, 0, '  Trip   to Goa '), 'keydown', { key: 'Enter' }); await settle();
  return same(t.titles(), ['Trip to Goa', 'Second chat', 'First chat']) && t.tabTitles().includes('Trip to Goa') && same(t.callsOf('rename_chat'), [['rename_chat', { id: 3, title: 'Trip to Goa', byHand: true }]]);
});
// ---- P233: a typed name says it was typed; a narrow window gets a button for renaming
await check('P233: a name typed by hand is sent as typed by hand, one made by the app is not', async () => {
  const t = await renaming(); twice(t, 0); fire(typeName(t, 0, 'Mine'), 'keydown', { key: 'Enter' }); await settle();
  const c = chat(9, 'New chat'); const u = setup(); await u.loaded({ chats: [c], open: [9], active: 9 }); u.ctl.autoTitle(u.ctl.state().chats[0], 'budget'); await settle();
  return t.callsOf('rename_chat')[0][1].byHand === true && u.callsOf('rename_chat').length === 1 && !('byHand' in u.callsOf('rename_chat')[0][1]);
});
const pen = (t, i) => t.rowEl(i).children[2];
await check('P233: every row has a rename button after the chat and its x, named for the chat', async () => {
  const t = await renaming();
  return [['Third chat', 0], ['Second chat', 1], ['First chat', 2]].every(([name, i]) => !!pen(t, i) && pen(t, i).className === 'hist-ren' && pen(t, i).type === 'button' && pen(t, i).getAttribute('aria-label') === 'Rename ' + name)
    && t.rowEl(0).children[1].className === 'hist-del';
});
await check('P233: the rename button turns the row into the name box without opening the chat or closing the sidebar', async () => {
  const t = await renaming(); const before = t.ctl.state().active, closes = t.effects.filter((e) => e[0] === 'closeRail').length;
  const ev = fire(pen(t, 1), 'click', { detail: 1 });
  return ev.stopped && box(t, 1).tag === 'input' && box(t, 1).value === 'Second chat' && t.focused() === box(t, 1) && t.ctl.state().active === before
    && t.effects.filter((e) => e[0] === 'closeRail').length === closes;
});
await check('P233: after Enter the cursor is on the chat, and the new button carries the new name', async () => {
  const t = await renaming(); fire(pen(t, 0), 'click', { detail: 1 }); fire(typeName(t, 0, 'Goa'), 'keydown', { key: 'Enter' }); await settle();
  return t.focused() === box(t, 0) && box(t, 0).tag === 'button' && pen(t, 0).getAttribute('aria-label') === 'Rename Goa';
});
await check('P233: a suggested title also renames the button', async () => {
  const t = setup({ hold: { suggest_title: true } }); await t.loaded({ chats: [chat(7, 'New chat')], open: [7], active: 7 });
  const mine = t.ctl.state().chats[0]; t.ctl.autoTitle(mine, 'sort out my week'); t.ctl.polishTitle(mine); await settle(); t.held.suggest_title.resolve('Weekly Plan'); await settle();
  return mine.title === 'Weekly Plan' && pen(t, 0).getAttribute('aria-label') === 'Rename Weekly Plan' && t.rowEl(0).children[1].getAttribute('aria-label') === 'Delete Weekly Plan';
});
const styles = (await import('node:fs')).readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
await check('P233: the rename button is only on screen in a narrow window, where the x is then visible too', () => {
  const at = styles.indexOf('.history .hist-ren { display: none; }'), narrow = /@media \(max-width: 760px\) \{\s*\.history \.hist-ren \{[^}]*display: block[^}]*\}\s*\.history \.hist-del \{[^}]*opacity: 1/.exec(styles);
  return at > -1 && !!narrow && narrow.index > at;
});
await check('P224: Escape keeps the old name and does not reach the page', async () => {
  const t = await renaming(); twice(t, 0); const ev = fire(typeName(t, 0, 'Other'), 'keydown', { key: 'Escape' });
  return ev.stopped && same(t.titles(), ['Third chat', 'Second chat', 'First chat']) && t.callsOf('rename_chat').length === 0;
});
await check('P224: leaving the box saves; an empty name saves nothing', async () => {
  const t = await renaming(); twice(t, 0); fire(typeName(t, 0, 'Goa'), 'blur'); await settle();
  twice(t, 1); fire(typeName(t, 1, '   '), 'blur'); await settle();
  return same(t.titles(), ['Goa', 'Second chat', 'First chat']) && t.callsOf('rename_chat').length === 1;
});
await check('P224: leaving the box changes only that row, so the row that was clicked next is still there', async () => {
  const t = await renaming(); twice(t, 0); const other = t.rowEl(1); fire(typeName(t, 0, 'Goa'), 'blur');
  return t.rowEl(1) === other;
});
await check('P224: the list being drawn again keeps the box and what was typed', async () => {
  const t = await renaming(); twice(t, 0); typeName(t, 0, 'Half typ'); t.ctl.renderRail();
  return box(t, 0).tag === 'input' && box(t, 0).value === 'Half typ' && t.callsOf('rename_chat').length === 0;
});
await check('P224: a suggested title that arrives later does not replace a name typed by hand', async () => {
  const t = setup({ now: clock(), hold: { suggest_title: true } }); await t.loaded({ chats: [chat(7, 'New chat', [])], open: [7], active: 7 });
  const c = t.ctl.state().chats[0];
  t.ctl.autoTitle(c, 'plan my week'); t.ctl.polishTitle(c); await settle();
  twice(t, 0); fire(typeName(t, 0, 'Mine'), 'keydown', { key: 'Enter' }); t.held.suggest_title.resolve('Week Plan'); await settle();
  return c.title === 'Mine';
});

// ---- P228: second pair of eyes on P224
await check('P228: the Enter or Escape that ends an IME composition in WebKit (keyCode 229, isComposing false) does not end the rename', async () => {
  const t = await renaming(); twice(t, 0); const f = typeName(t, 0, 'Nihon');
  fire(f, 'keydown', { key: 'Enter', keyCode: 229, isComposing: false }); fire(f, 'keydown', { key: 'Escape', keyCode: 229, isComposing: false }); await settle();
  return box(t, 0) === f && t.callsOf('rename_chat').length === 0;
});
await check('P228: the same Escape does not empty the search box', async () => {
  const t = await renaming(); t.search.value = 'third'; fire(t.search, 'input'); fire(t.search, 'keydown', { key: 'Escape', keyCode: 229, isComposing: false });
  return t.search.value === 'third';
});
await check('P228: a name box that was not typed in does not put the old name back over a title that arrived meanwhile', async () => {
  for (const leave of [(f) => fire(f, 'blur'), (f) => fire(f, 'keydown', { key: 'Enter' })]) {
    const t = setup({ now: clock(), hold: { suggest_title: true } }); await t.loaded({ chats: [chat(7, 'New chat', [])], open: [7], active: 7 });
    const c = t.ctl.state().chats[0];
    t.ctl.autoTitle(c, 'plan my week'); t.ctl.polishTitle(c); await settle();
    twice(t, 0); t.held.suggest_title.resolve('Week Plan'); await settle(); leave(box(t, 0)); await settle();
    if (c.title !== 'Week Plan' || !same(t.titles(), ['Week Plan']) || t.callsOf('rename_chat').some((x, i, all) => i === all.length - 1 && x[1].title !== 'Week Plan')) return false;
  }
  return true;
});
await check('P228: in a narrow window the sidebar that is sliding away takes no clicks, so the second click of a double click cannot open an unseen name box or ask to delete', async () => {
  const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
  const narrow = css.slice(css.indexOf('@media (max-width: 760px)'), css.indexOf('@media (prefers-reduced-motion: reduce) { .orbzone'));
  return /\.app:not\(\.open\) \.rail \{ pointer-events: none; \}/.test(narrow);
});

// ---------------------------------------------------------------- history by day (P234)
const DAY = (day, hour = 12) => new Date(2026, 11, day, hour).getTime();
const stamped = (id, title, at) => Object.assign(chat(id, title), at === undefined ? {} : { at });
const dayState = () => ({ chats: [stamped(4, 'Made last, used long ago', DAY(1)), stamped(3, 'No time'), stamped(2, 'Used today', DAY(29, 9)), stamped(1, 'Used yesterday', DAY(28))], open: [1], active: 1 });
const headings = (t) => t.history.children.map((li) => li.getAttribute('data-day') || '');
const dayClock = () => { let v = DAY(29, 17); const f = () => v; f.set = (x) => { v = x; }; return f; };
const daySetup = async (state) => { const t = setup({ now: dayClock() }); await t.loaded(state || dayState()); return t; };
await check('p234: the history list is in order of last use, a chat with no saved time last', async () => {
  const t = await daySetup();
  return same(t.titles(), ['Used today', 'Used yesterday', 'Made last, used long ago', 'No time']);
});
await check('p234: the first row of each day carries its heading', async () => {
  const t = await daySetup();
  return same(headings(t), ['Today', 'Yesterday', 'Previous 30 days', 'Older']);
});
await check('p234: rows of the same day share one heading', async () => {
  const t = await daySetup({ chats: [stamped(2, 'b', DAY(29, 10)), stamped(1, 'a', DAY(29, 9))], open: [1], active: 1 });
  return same(headings(t), ['Today', '']);
});
await check('p234: an empty chat counts as today, however old it is', async () => {
  const t = await daySetup({ chats: [Object.assign(chat(2, 'New chat', []), { at: DAY(1) }), stamped(1, 'Used yesterday', DAY(28))], open: [2], active: 2 });
  return same(t.titles(), ['New chat', 'Used yesterday']) && same(headings(t), ['Today', 'Yesterday']);
});
await check('p234: a message added to a chat moves it under Today, and the cursor stays on its row', async () => {
  const t = await daySetup();
  const old = t.ctl.state().chats.find((c) => c.id === 4);
  const button = t.history.children[2].children[0];
  t.ui.activeEl = button; t.focusLog.length = 0;
  old.msgs.push({ r: 'u', t: 'again' }); t.ctl.searchAgain();
  return same(t.titles(), ['Made last, used long ago', 'Used today', 'Used yesterday', 'No time']) && same(headings(t), ['Today', '', 'Yesterday', 'Older']) && t.focused() === t.history.children[0].children[0];
});
await check('p234: nothing is drawn again when neither the order nor a heading changed', async () => {
  const t = await daySetup();
  const first = t.history.children[0];
  t.ctl.searchAgain(); t.ctl.searchAgain();
  return t.history.children[0] === first && same(headings(t), ['Today', 'Yesterday', 'Previous 30 days', 'Older']);
});
await check('p234: after midnight the headings are drawn again', async () => {
  const now = dayClock(); const u = setup({ now }); await u.loaded(dayState());
  now.set(DAY(30, 8)); u.ctl.searchAgain();
  return same(headings(u), ['Yesterday', 'Previous 7 days', 'Previous 30 days', 'Older']);
});
await check('p234: with the list sorted, a row opens and deletes its own chat', async () => {
  const t = await daySetup();
  t.clickRow(0); await settle();
  const opened = t.ctl.current().id;
  t.clickDel(2); fire(t.confirmBtn('yes'), 'click'); await settle();
  return opened === 2 && same(t.callsOf('delete_chat').map((c) => c[1]), [{ id: 4 }]) && same(t.titles(), ['Used today', 'Used yesterday', 'No time']);
});
await check('p234: a chat renamed by hand keeps its day', async () => {
  const t = await daySetup();
  fire(t.history.children[2].children[0], 'keydown', { key: 'F2' });
  const box = t.history.children[2].children[0];
  box.value = 'Renamed'; fire(box, 'input'); fire(box, 'keydown', { key: 'Enter' });
  t.ctl.searchAgain();
  return same(t.titles(), ['Used today', 'Used yesterday', 'Renamed', 'No time']) && same(headings(t), ['Today', 'Yesterday', 'Previous 30 days', 'Older']);
});
// ---- P236: review of history by day
const oldChat = () => ({ chats: [stamped(2, 'Used today', DAY(29, 9)), Object.assign(chat(1, 'Old talk', [{ r: 'u', t: 'q' }, { r: 'b', t: 'a' }]), { at: DAY(1) })], open: [1], active: 1 });
await check('P236: a Retry that fails takes the reply away and brings it back: the chat stays on its old day, as the saved one does', async () => {
  const t = await daySetup(oldChat()); const c = t.ctl.state().chats.find((x) => x.id === 1);
  const old = c.msgs.splice(1); t.ctl.searchAgain(); const during = c.at;
  c.msgs.push(...old); t.ctl.searchAgain();
  return during === DAY(1) && c.at === DAY(1) && same(t.titles(), ['Used today', 'Old talk']) && same(headings(t), ['Today', 'Previous 30 days']);
});
await check('P236: the new reply of a Retry that works, and an edited question, move the chat under Today', async () => {
  const t = await daySetup(oldChat()); const c = t.ctl.state().chats.find((x) => x.id === 1);
  c.msgs.splice(1); t.ctl.searchAgain(); c.msgs.push({ r: 'b', t: 'better' }); t.ctl.searchAgain();
  const u = await daySetup(oldChat()); const d = u.ctl.state().chats.find((x) => x.id === 1);
  d.msgs.splice(0, 2, { r: 'u', t: 'q2' }); u.ctl.searchAgain();
  return same(t.titles(), ['Old talk', 'Used today']) && same(u.titles(), ['Old talk', 'Used today']);
});
await check('P236: several lines added between two looks count, and are not counted again', async () => {
  const t = await daySetup(oldChat()); const c = t.ctl.state().chats.find((x) => x.id === 1);
  c.msgs.push({ r: 'u', t: 'x' }, { r: 'b', t: 'y' }); t.ctl.searchAgain(); const moved = c.at;
  c.at = 5; const old = c.msgs.splice(2); c.msgs.push(...old.slice(0, 1)); t.ctl.searchAgain();
  return moved === DAY(29, 17) && c.at === 5;
});
await check('P236: coming back to the window after midnight draws the headings again', async () => {
  const back = []; const now = dayClock();
  const t = setup({ now, win: { addEventListener: (type, fn) => { if (type === 'focus') back.push(fn); } } }); await t.loaded(dayState());
  now.set(DAY(30, 8)); back.forEach((fn) => fn());
  return back.length === 1 && same(headings(t), ['Yesterday', 'Previous 7 days', 'Previous 30 days', 'Older']);
});
await check('p234: the headings are drawn by the style sheet from data-day, and the x stays level with its row under one', async () => {
  const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
  return /\.history li\[data-day\]::before \{[^}]*content: attr\(data-day\)/.test(css) && /\.history li\[data-day\] \.hist-del \{[^}]*top:/.test(css);
});

// ---------------------------------------------------------------- p247: deleting the last open chat lands on the chat used last
const lastOpen = () => ({ chats: [stamped(3, 'On screen', DAY(29, 10)), stamped(2, 'Used long ago', DAY(1)), stamped(1, 'Used today', DAY(29, 9))], open: [3], active: 3 });
const del = async (t, row) => { t.clickDel(row); fire(t.confirmBtn('yes'), 'click'); await settle(); };
await check('p247: deleting the only open chat opens the chat used last, the one History lists first', async () => {
  const t = await daySetup(lastOpen());
  await del(t, 0);
  return same(t.titles(), ['Used today', 'Used long ago']) && t.ctl.current().id === 1 && same(t.lastTabs(), { open: [1], active: 1 })
    && same(t.ctl.state().chats.map((c) => c.id), [2, 1]); // the order the chats were made in is kept
});
await check('p247: a newest chat that is still empty is listed first after the delete, so it is the one that opens', async () => {
  const t = await daySetup({ chats: [stamped(3, 'On screen', DAY(29, 10)), Object.assign(chat(2, 'New chat', []), { at: DAY(1) }), stamped(1, 'Used today', DAY(29, 9))], open: [3], active: 3 });
  await del(t, 0);
  return t.titles()[0] === 'New chat' && t.ctl.current().id === 2 && same(t.lastTabs(), { open: [2], active: 2 });
});
await check('p247: with words in Search chats, the chat that opens is still the one used last of all chats', async () => {
  const t = await daySetup(lastOpen());
  t.search.value = 'screen'; fire(t.search, 'input');
  await del(t, 0);
  return t.ctl.current().id === 1;
});

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
