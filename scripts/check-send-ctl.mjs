// Behaviour tests for sending a message (src/send-ctl.js, P115): which sends are ignored, the order of everything a send does,
// what is saved and what is asked of the app, and what happens when something inside a send fails. Everything the sender needs is
// a fake here, so the whole path runs without the app.
let m;
try {
  m = await import('../src/send-ctl.js');
} catch (e) {
  console.log('FAIL could not load src/send-ctl.js: ' + e.message);
  process.exit(1);
}
const attach = await import('../src/attach.js');

let unhandled = 0;
process.on('unhandledRejection', () => { unhandled++; });

const checks = [];
async function check(name, fn) {
  let ok = false;
  try { ok = (await fn()) === true; } catch (e) { console.log('     threw: ' + (e && e.message)); }
  checks.push([name, ok]);
}
const settle = () => new Promise((r) => setTimeout(r, 0));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function node(tag) {
  const n = {
    tag, className: '', textContent: '', children: [], parentNode: null,
    appendChild(c) { c.parentNode = n; n.children.push(c); return c; },
    removeChild(c) { n.children = n.children.filter((x) => x !== c); c.parentNode = null; return c; },
  };
  return n;
}

const IMAGE = { kind: 'image', name: 'a.png', dataUrl: 'data:image/png;base64,AAAA' };
const FILE = { kind: 'text', name: 'n.txt', text: 'hello', truncated: false };

function setup(over = {}) {
  const log = [], status = [], errors = [], invokes = [], titles = [];
  const state = { busy: over.busy === true, view: over.view || 'chat' };
  const chat = over.noChat ? null : { id: 7, msgs: over.msgs || [] };
  const atts = over.atts || [];
  const doc = { createElement: node };
  const msgs = node('div');
  const world = { mode: 'idle' };
  const channel = { onmessage: null };
  const run = {
    onEvent() {},
    complete(w) { log.push('run.complete:' + w); },
    fail(e) { log.push('run.fail:' + (e && e.message)); },
  };
  const agent = {};
  const seen = { run: null, agentArgs: null };
  const ctl = m.createSender({
    busy: () => state.busy,
    setBusy: (on) => { state.busy = on; log.push('busy:' + on); },
    attach: { ready: () => over.ready !== false, list: () => atts, take: () => { log.push('take'); return atts; } },
    view: () => state.view,
    setView: (v) => { state.view = v; log.push('setView:' + v); },
    chats: { current: () => chat, autoTitle: (c, t) => { log.push('autoTitle'); titles.push([c, t]); } },
    setStatus: (s) => { status.push(s); log.push('status:' + s); },
    clearActivity: () => log.push('clearActivity'),
    stopSpeech: () => log.push('stopSpeech'),
    cancelMic: () => log.push('cancelMic'),
    renderMessages: () => { log.push('render'); if (over.render) over.render(); },
    invoke: (cmd, args) => {
      log.push(cmd); invokes.push([cmd, args]);
      if (over.invoke) return over.invoke(cmd, args);
      return Promise.resolve(true);
    },
    composer: { clear: () => { log.push('composer.clear'); if (over.composerClear) over.composerClear(); } },
    doc, msgs, world,
    makeRun: (r) => { log.push('makeRun'); seen.run = r; return over.makeRun ? over.makeRun(r) : run; },
    channel: () => { log.push('channel'); return over.channel ? over.channel() : channel; },
    chatAgent: (args) => {
      log.push('chat_agent'); seen.agentArgs = args;
      if (over.chatAgent) return over.chatAgent(args);
      return new Promise((resolve, reject) => { agent.resolve = resolve; agent.reject = reject; });
    },
    stop: { show: () => log.push('stop.show'), hide: () => log.push('stop.hide') },
    log: (text, e) => errors.push([text, e]),
  });
  return { send: ctl.send, log, status, errors, invokes, titles, state, chat, msgs, world, channel, run, agent, seen };
}

const NORMAL_ORDER = ['busy:true', 'clearActivity', 'stopSpeech', 'cancelMic', 'take', 'autoTitle', 'render', 'add_message',
  'composer.clear', 'status:THINKING...', 'makeRun', 'channel', 'stop.show', 'chat_agent'];

// ---- sends that do nothing
await check('a send while an answer is being made does nothing at all', () => {
  const s = setup({ busy: true }); s.send('hello');
  return s.log.length === 0 && s.chat.msgs.length === 0;
});
await check('a send while a chosen file is still being read does nothing at all', () => {
  const s = setup({ ready: false }); s.send('hello');
  return s.log.length === 0 && s.chat.msgs.length === 0;
});
await check('an empty or blank message with no files does nothing, and so does a missing text', () => {
  const s = setup(); s.send(''); s.send('   \n '); s.send(undefined); s.send(null);
  return s.log.length === 0 && s.chat.msgs.length === 0;
});
await check('files with no typed text are sent, and the chat is titled after the first file', () => {
  const s = setup({ atts: [FILE] }); s.send('  ');
  return s.log.join() === NORMAL_ORDER.join() && s.titles.length === 1 && s.titles[0][1] === 'File: n.txt';
});

// ---- no chat, other view
await check('with no chat open the status line says so, and nothing else happens (no lock, no message, no call)', () => {
  const s = setup({ noChat: true }); s.send('hello');
  return same(s.log, ['status:NO CHAT IS OPEN. CLICK + TO START ONE']) && s.state.busy === false && s.msgs.children.length === 0;
});
await check('a send from the map view switches to the chat view before looking for the chat; from the chat view it does not', () => {
  const a = setup({ view: 'map', noChat: true }); a.send('hello');
  const b = setup({ view: 'chat' }); b.send('hello');
  return a.log[0] === 'setView:chat' && a.log[1].startsWith('status:NO CHAT') && !b.log.some((x) => x.startsWith('setView'));
});

// ---- the order of a normal send
await check('a normal send does these things in this order: lock, clear the orb, stop speech, cancel the mic take, take the files, title, draw, save, clear the box, THINKING, run, channel, Stop, chat_agent', () => {
  const s = setup(); s.send('hello');
  return s.log.join() === NORMAL_ORDER.join();
});
await check('the chat is titled from the typed text as typed (trimmed), not from the formatted message', () => {
  const s = setup({ atts: [FILE] }); s.send('  question ');
  return s.titles.length === 1 && s.titles[0][0] === s.chat && s.titles[0][1] === 'question';
});

// ---- what is kept and sent
await check('the typed text is trimmed and put in the chat as a user message with no pictures', () => {
  const s = setup(); s.send('  hello  ');
  return same(s.chat.msgs, [{ r: 'u', t: 'hello', imgs: [] }]);
});
await check('files are put in the message text by formatMessage, and only pictures are kept in the message as { name, dataUrl }', () => {
  const atts = [IMAGE, FILE];
  const s = setup({ atts }); s.send('look');
  const want = attach.formatMessage('look', atts);
  return s.chat.msgs.length === 1 && s.chat.msgs[0].t === want && want.includes('Attached file "n.txt"')
    && same(s.chat.msgs[0].imgs, [{ name: 'a.png', dataUrl: 'data:image/png;base64,AAAA' }]);
});
await check('the user message is saved with add_message: chat number, r u, the formatted text, no steps, no evidence', () => {
  const s = setup(); s.send('hello');
  return s.invokes.length === 1 && s.invokes[0][0] === 'add_message'
    && same(s.invokes[0][1], { chatId: 7, msg: { r: 'u', t: 'hello', steps: [], ev: null } });
});
await check('the message box is emptied and its height reset', () => {
  const s = setup(); s.send('hello');
  return s.log.filter((x) => x === 'composer.clear').length === 1;
});
await check('chat_agent gets the chat number, the history (with the new message) and the channel, and the channel hands events to the run', () => {
  const prior = [{ r: 'u', t: 'before', imgs: [] }, { r: 'b', t: 'earlier answer', steps: [], ev: null }];
  const s = setup({ msgs: prior.slice() }); s.send('hello');
  const a = s.seen.agentArgs;
  return a && a.chatId === 7 && a.onEvent === s.channel && s.channel.onmessage === s.run.onEvent
    && same(a.messages, [{ role: 'user', content: 'before' }, { role: 'assistant', content: 'earlier answer' }, { role: 'user', content: 'hello' }]);
});
await check('a reply box (class msg bot, holding a md part) is added to the message list, and the run is built on it', () => {
  const s = setup(); s.send('hello');
  const box = s.msgs.children[0];
  return s.msgs.children.length === 1 && box.className === 'msg bot' && box.children.length === 1 && box.children[0].className === 'md'
    && s.seen.run.el === box && s.seen.run.body === box.children[0];
});
await check('the orb goes to processing and the status line says THINKING...', () => {
  const s = setup(); s.send('hello');
  return s.world.mode === 'processing' && s.status[s.status.length - 1] === 'THINKING...';
});

// ---- the end of a run
await check('when chat_agent answers false the run is completed with false; with true, with true', async () => {
  const a = setup(); a.send('x'); a.agent.resolve(false); await settle();
  const b = setup(); b.send('x'); b.agent.resolve(true); await settle();
  return a.log[a.log.length - 1] === 'run.complete:false' && b.log[b.log.length - 1] === 'run.complete:true';
});
await check('when chat_agent fails the run fails with that error, once, and is not completed', async () => {
  const s = setup(); s.send('x'); s.agent.reject(new Error('down')); await settle();
  return s.log.filter((x) => x.startsWith('run.')).join() === 'run.fail:down';
});
await check('release gives the chat back (not busy) and brings Send back', () => {
  const s = setup(); s.send('x'); s.seen.run.release();
  return s.state.busy === false && s.log[s.log.length - 1] === 'stop.hide';
});
await check('save keeps the reply in the chat and saves it with add_message: chat number, r b, text, steps and evidence', () => {
  const s = setup(); s.send('x');
  const msg = { r: 'b', t: 'the answer', steps: ['one'], ev: { x: 1 } };
  s.seen.run.save(msg);
  const last = s.invokes[s.invokes.length - 1];
  return s.chat.msgs[s.chat.msgs.length - 1] === msg && last[0] === 'add_message'
    && same(last[1], { chatId: 7, msg: { r: 'b', t: 'the answer', steps: ['one'], ev: { x: 1 } } });
});

// ---- saves that fail
await check('when the user message cannot be saved the reply box shows why, the failure is logged, and the send goes on', async () => {
  const s = setup({ invoke: () => Promise.reject(new Error('disk full')) }); s.send('x'); await settle();
  const note = s.msgs.children[0].children[1];
  return s.log.includes('chat_agent') && note && note.className === 'run-error'
    && note.children[0].textContent === 'Could not save your message: disk full'
    && s.errors.length === 1 && s.errors[0][0] === 'add_message failed';
});
await check('a save that throws at once (not a rejected promise) is shown the same way and the send goes on', async () => {
  const s = setup({ invoke: () => { throw new Error('no app'); } }); s.send('x'); await settle();
  const note = s.msgs.children[0].children[1];
  return s.log.includes('chat_agent') && note && note.children[0].textContent === 'Could not save your message: no app';
});
await check('when the reply cannot be saved the reply box shows why, and the failure is logged', async () => {
  let n = 0;
  const s = setup({ invoke: () => (++n === 1 ? Promise.resolve(true) : Promise.reject(new Error('locked'))) }); s.send('x'); await settle();
  s.seen.run.save({ r: 'b', t: 'a', steps: [], ev: null }); await settle();
  const note = s.msgs.children[0].children[1];
  return note && note.children[0].textContent === 'Could not save this reply: locked' && s.errors.length === 1 && s.errors[0][0] === 'add_message failed';
});

// ---- something inside a send fails (before, a throw left the chat locked and every later send did nothing)
await check('when drawing the message throws, the chat is given back, the status line says so, the failure is logged, and the next send works', () => {
  let throwOnce = true;
  const s = setup({ render: () => { if (throwOnce) { throwOnce = false; throw new Error('boom'); } } });
  s.send('first');
  const afterFail = { busy: s.state.busy, status: s.status[s.status.length - 1], logged: s.errors.length, agent: s.log.includes('chat_agent'), mode: s.world.mode };
  s.send('second');
  return afterFail.busy === false && afterFail.status === 'COULD NOT SEND: boom' && afterFail.logged === 1 && s.errors[0][0] === 'send failed'
    && afterFail.agent === false && afterFail.mode === 'idle' && s.log.includes('chat_agent');
});
await check('when the run cannot be built, the empty reply box is taken away again and the chat is given back', () => {
  const s = setup({ makeRun: () => { throw new Error('no run'); } }); s.send('x');
  return s.msgs.children.length === 0 && s.state.busy === false && s.status[s.status.length - 1] === 'COULD NOT SEND: no run'
    && !s.log.includes('chat_agent') && s.world.mode === 'idle';
});
await check('when the channel cannot be made, the run fails with that error (it gives the chat back itself) and chat_agent is not called', () => {
  const s = setup({ channel: () => { throw new Error('no channel'); } }); s.send('x');
  return s.log.filter((x) => x.startsWith('run.')).join() === 'run.fail:no channel' && !s.log.includes('chat_agent') && !s.log.includes('stop.show');
});
await check('when chat_agent throws at once (not a rejected promise) the run fails with that error, once, and the failure is logged', async () => {
  const s = setup({ chatAgent: () => { throw new Error('gone'); } }); s.send('x'); await settle();
  return s.log.filter((x) => x.startsWith('run.')).join() === 'run.fail:gone' && s.errors.length === 1 && s.errors[0][0] === 'send failed';
});
await check('a failed save of the user message after the send itself failed (no reply box yet) is only logged: nothing is shown, nothing is left unhandled', async () => {
  const before = unhandled;
  const s = setup({ invoke: () => Promise.reject(new Error('disk full')), composerClear: () => { throw new Error('boom'); } });
  s.send('x'); await settle(); await settle();
  return s.status[s.status.length - 1] === 'COULD NOT SEND: boom' && s.state.busy === false && s.msgs.children.length === 0
    && s.errors.map((e) => e[0]).sort().join() === 'add_message failed,send failed' && unhandled === before;
});
await check('the reason on the status line is cut to 80 characters', () => {
  const s = setup({ render: () => { throw new Error('x'.repeat(200)); } }); s.send('x');
  return s.status[s.status.length - 1] === 'COULD NOT SEND: ' + 'x'.repeat(80);
});
await check('a failure that gives no details still gives the chat back and says so', () => {
  const s = setup({ render: () => { throw undefined; } }); s.send('x');
  return s.state.busy === false && s.status[s.status.length - 1] === 'COULD NOT SEND: no details were given';
});

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
