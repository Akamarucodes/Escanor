// Behaviour tests for putting what was said in a Live conversation into the chat (src/live-chat.js): the message joins the
// chat's list, the list is redrawn when that chat is on screen, and the message is kept by the app (add_message).
let m = {};
try { m = await import('../src/live-chat.js'); } catch (e) { console.log('     cannot load src/live-chat.js: ' + e.message); }

const checks = [];
async function check(name, fn) {
  let ok = false;
  try { ok = (await fn()) === true; } catch (e) { console.log('     threw: ' + e.message); }
  checks.push([name, ok]);
}
const settle = async () => { for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r)); };

function setup(opts = {}) {
  const chatA = { id: 1, title: 'A', msgs: [{ r: 'u', t: 'old' }] }, chatB = { id: 2, title: 'B', msgs: [] };
  const w = { current: chatA };
  const log = { invokes: [], renders: 0, status: [], logged: [] };
  const lc = m.createLiveChat({
    chats: { state: () => ({ chats: [chatA, chatB] }), current: () => w.current },
    invoke: (cmd, args) => { log.invokes.push([cmd, args]); if (opts.throws) throw new Error('boom'); return opts.rejects ? Promise.reject(opts.rejects) : Promise.resolve(); },
    render: () => { log.renders++; },
    setStatus: (t) => log.status.push(t),
    log: (t, e) => log.logged.push(t),
  });
  return { lc, chatA, chatB, w, log };
}

await check('a said line joins the chat as a user message with no pictures, and an answer as a reply with no steps', () => {
  const s = setup();
  const a = s.lc.add(1, { r: 'u', t: 'Hello' }), b = s.lc.add(1, { r: 'b', t: 'Hi' });
  return a === true && b === true && JSON.stringify(s.chatA.msgs.slice(1)) === JSON.stringify([{ r: 'u', t: 'Hello', imgs: [], steps: [], ev: null }, { r: 'b', t: 'Hi', imgs: [], steps: [], ev: null }]);
});
await check('it goes into the chat it was said in, not the one on screen', () => {
  const s = setup();
  s.lc.add(2, { r: 'u', t: 'Hello' });
  return s.chatB.msgs.length === 1 && s.chatA.msgs.length === 1;
});
await check('the list is redrawn only when that chat is the one on screen', () => {
  const s = setup();
  s.lc.add(1, { r: 'u', t: 'x' });
  const shown = s.log.renders === 1;
  s.lc.add(2, { r: 'u', t: 'y' });
  return shown && s.log.renders === 1;
});
await check('the app is asked to keep it: add_message with the chat id and the message with its steps and evidence empty', () => {
  const s = setup();
  s.lc.add(1, { r: 'b', t: 'Hi' });
  return s.log.invokes.length === 1 && s.log.invokes[0][0] === 'add_message' && JSON.stringify(s.log.invokes[0][1]) === JSON.stringify({ chatId: 1, msg: { r: 'b', t: 'Hi', steps: [], ev: null } });
});
await check('two lines are kept in the order they were added', () => {
  const s = setup();
  s.lc.add(1, { r: 'u', t: 'first' }); s.lc.add(1, { r: 'b', t: 'second' });
  return s.log.invokes.map(([, a]) => a.msg.t).join() === 'first,second';
});
await check('a chat that does not exist is ignored: nothing kept, nothing drawn, false returned', () => {
  const s = setup();
  const r = s.lc.add(99, { r: 'u', t: 'x' });
  return r === false && s.log.invokes.length === 0 && s.log.renders === 0;
});
await check('a save that fails is reported on the status line and logged, and the line stays in the chat', async () => {
  const s = setup({ rejects: 'disk full' });
  s.lc.add(1, { r: 'u', t: 'x' }); await settle();
  return /COULD NOT SAVE/.test(s.log.status[0] || '') && /disk full/.test(s.log.status[0] || '') && s.log.logged.length === 1 && s.chatA.msgs.length === 2;
});
await check('a save that throws at once is handled the same way', async () => {
  const s = setup({ throws: true });
  const r = s.lc.add(1, { r: 'u', t: 'x' }); await settle();
  return r === true && /COULD NOT SAVE/.test(s.log.status[0] || '') && /boom/.test(s.log.status[0] || '');
});

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
