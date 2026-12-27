// Behaviour tests for the Live conversation controller (src/live-ctl.js): starting and ending it, what the microphone sends,
// what Google's events do (voice, interruption, transcripts saved into the chat) and every way it can go wrong or end.
let m = {};
try { m = await import('../src/live-ctl.js'); } catch (e) { console.log('     cannot load src/live-ctl.js: ' + e.message); }

const checks = [];
async function check(name, fn) {
  let ok = false;
  try { ok = (await fn()) === true; } catch (e) { console.log('     threw: ' + e.message); }
  checks.push([name, ok]);
}
const settle = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r)); };
const int16Count = (b64) => Buffer.from(b64, 'base64').length / 2;

function setup(opts = {}) {
  const w = { busy: !!opts.busy, chat: opts.noChat ? undefined : { id: 7, title: 'New chat', msgs: [] }, world: { mode: 'idle' } };
  const log = { invokes: [], locks: [], status: [], pressed: [], saved: [], titles: [], stops: 0, cancels: 0, closed: 0, opened: 0, pushed: [], cleared: 0, order: [] };
  const hook = { micError: opts.micError || null, liveStart: opts.liveStart || (() => Promise.resolve('gemini-3.8-live')), invoke: opts.invoke || null };
  let blockFn = null, lostFn = null;
  const player = { push: (d) => { log.pushed.push(d); }, clear: () => { log.cleared++; }, playing: () => false };
  const live = m.createLive({
    invoke: (cmd, args) => {
      log.invokes.push([cmd, args]); log.order.push(cmd);
      if (hook.invoke) { const r = hook.invoke(cmd, args); if (r !== undefined) return r; }
      if (cmd === 'live_start') return hook.liveStart();
      return Promise.resolve(cmd === 'live_stop' ? true : undefined);
    },
    channel: () => { log.channel = { onmessage: null }; return log.channel; },
    openAudio: (onBlock, onLost) => {
      log.order.push('openAudio'); log.opened++; blockFn = onBlock; lostFn = onLost;
      return (opts.micGate || Promise.resolve()).then(() => (hook.micError ? Promise.reject(hook.micError) : { ctx: { name: 'ctx' }, rate: 48000, close: () => { log.closed++; } }));
    },
    makePlayer: (ctx, handlers) => { log.handlers = handlers; return player; },
    world: w.world,
    setStatus: (t) => log.status.push(t),
    button: { setPressed: (on) => log.pressed.push(on) },
    busy: () => w.busy,
    lock: (on) => { log.locks.push(on); w.busy = on; },
    chat: () => w.chat,
    addMessage: (id, msg) => { if (opts.saveError) throw new Error('redraw failed'); log.saved.push([id, msg]); },
    autoTitle: (chat, text) => { log.titles.push(text); },
    stopSpeech: () => { log.stops++; },
    cancelMic: () => { log.cancels++; },
    log: () => {},
  });
  const emit = (ev) => log.channel.onmessage(ev);
  const last = () => log.status[log.status.length - 1] || '';
  const mic = (n, v) => blockFn(new Float32Array(n).fill(v === undefined ? 0.2 : v));
  return { live, w, log, emit, last, mic, hook, lost: () => lostFn };
}
/* started and ready */
async function running(opts) {
  const s = setup(opts);
  s.live.toggle(); await settle();
  s.emit({ kind: 'ready', model: 'gemini-3.8-live', output_rate: 24000 }); await settle();
  return s;
}
const savedText = (s) => s.log.saved.map(([, msg]) => msg.r + ':' + msg.t).join(' | ');

await check('it starts off: nothing is open and nothing is locked', () => {
  const s = setup();
  return s.live.isOn() === false && s.live.state() === 'off' && s.log.locks.length === 0 && s.log.opened === 0;
});
await check('while an answer is being made it does not start and says to wait', async () => {
  const s = setup({ busy: true });
  s.live.toggle(); await settle();
  return s.log.opened === 0 && s.log.invokes.length === 0 && /ANSWER/.test(s.last()) && s.live.state() === 'off';
});
await check('with no chat open it does not start and says so', async () => {
  const s = setup({ noChat: true });
  s.live.toggle(); await settle();
  return s.log.opened === 0 && s.log.invokes.length === 0 && /CHAT/.test(s.last());
});
await check('starting locks the chat, stops speech and a mic take, presses the button and says it is connecting', async () => {
  const s = setup();
  s.live.toggle();
  const at = { locks: s.log.locks.join(), stops: s.log.stops, cancels: s.log.cancels, pressed: s.log.pressed.join(), state: s.live.state(), status: s.last() };
  await settle();
  return at.locks === 'true' && at.stops === 1 && at.cancels === 1 && at.pressed === 'true' && at.state === 'starting' && /CONNECTING/.test(at.status);
});
await check('the microphone is opened first and live_start is called with the event channel', async () => {
  const s = setup();
  s.live.toggle(); await settle();
  const start = s.log.invokes.find(([c]) => c === 'live_start');
  return s.log.order.join() === 'openAudio,live_start' && !!start && start[1].onEvent === s.log.channel;
});
await check('ready makes it live: on, the orb listens and the status line says to talk', async () => {
  const s = await running();
  return s.live.isOn() === true && s.live.state() === 'on' && s.log.status.some((t) => /LIVE/.test(t) && /TALK|SPEAK/.test(t)) && s.w.world.mode === 'listening';
});
await check('microphone blocks before ready are not sent', async () => {
  const s = setup();
  s.live.toggle(); await settle();
  s.mic(4800);
  return s.log.invokes.filter(([c]) => c === 'live_audio').length === 0;
});
await check('once live, 100 ms of microphone is sent as one live_audio piece of 1600 samples', async () => {
  const s = await running();
  s.mic(2400); s.mic(2400);
  const sent = s.log.invokes.filter(([c]) => c === 'live_audio');
  return sent.length === 1 && typeof sent[0][1].pcmBase64 === 'string' && int16Count(sent[0][1].pcmBase64) === 1600;
});
await check('Google\'s voice goes to the player, and the orb speaks while it plays and listens again when it is done', async () => {
  const s = await running();
  s.emit({ kind: 'audio', data: 'QUJD' });
  s.log.handlers.onStart();
  const speaking = s.w.world.mode === 'speaking';
  s.log.handlers.onIdle();
  return s.log.pushed.join() === 'QUJD' && speaking && s.w.world.mode === 'listening';
});
await check('an interruption cuts the voice off at once', async () => {
  const s = await running();
  s.emit({ kind: 'audio', data: 'QUJD' }); s.emit({ kind: 'interrupted' });
  return s.log.cleared === 1;
});
await check('a finished turn is saved into the chat: what was said, then the answer, with the fragments joined and trimmed', async () => {
  const s = await running();
  s.emit({ kind: 'input_text', text: 'Hello' }); s.emit({ kind: 'input_text', text: ' there ' });
  s.emit({ kind: 'output_text', text: 'Hi' }); s.emit({ kind: 'output_text', text: '! How can I help?' });
  const early = s.log.saved.length;
  s.emit({ kind: 'turn_complete' });
  return early === 0 && savedText(s) === 'u:Hello there | b:Hi! How can I help?' && s.log.saved.every(([id]) => id === 7);
});
await check('the first thing said names the chat; a second turn does not rename it', async () => {
  const s = await running();
  s.emit({ kind: 'input_text', text: 'Hello there' }); s.emit({ kind: 'output_text', text: 'Hi' }); s.emit({ kind: 'turn_complete' });
  s.emit({ kind: 'input_text', text: 'Next' }); s.emit({ kind: 'output_text', text: 'Ok' }); s.emit({ kind: 'turn_complete' });
  return s.log.titles.join('|') === 'Hello there';
});
await check('a turn with nothing said saves nothing', async () => {
  const s = await running();
  s.emit({ kind: 'turn_complete' }); s.emit({ kind: 'input_text', text: '   ' }); s.emit({ kind: 'turn_complete' });
  return s.log.saved.length === 0;
});
await check('speaking again before the old answer was completed saves the old turn first and starts a new one', async () => {
  const s = await running();
  s.emit({ kind: 'input_text', text: 'Tell me a story' }); s.emit({ kind: 'output_text', text: 'Once upon' });
  s.emit({ kind: 'interrupted' });
  s.emit({ kind: 'input_text', text: 'Stop' }); s.emit({ kind: 'output_text', text: 'Okay' }); s.emit({ kind: 'turn_complete' });
  return savedText(s) === 'u:Tell me a story | b:Once upon | u:Stop | b:Okay';
});
await check('only an answer with no question saves just the answer; only a question saves just the question', async () => {
  const s = await running();
  s.emit({ kind: 'output_text', text: 'Hello!' }); s.emit({ kind: 'turn_complete' });
  s.emit({ kind: 'input_text', text: 'Anyone?' }); s.emit({ kind: 'turn_complete' });
  return savedText(s) === 'b:Hello! | u:Anyone?';
});
await check('the person ending it saves the turn in progress, tells the app, lets go of the microphone and the voice and unlocks the chat', async () => {
  const s = await running();
  s.emit({ kind: 'input_text', text: 'Half a thought' }); s.emit({ kind: 'output_text', text: 'Half an' });
  s.live.toggle(); await settle();
  return savedText(s) === 'u:Half a thought | b:Half an' && s.log.invokes.some(([c]) => c === 'live_stop') && s.log.closed === 1 && s.log.cleared >= 1
    && s.log.locks[s.log.locks.length - 1] === false && s.log.pressed[s.log.pressed.length - 1] === false && s.w.world.mode === 'idle' && s.live.state() === 'off' && s.live.isOn() === false;
});
await check('events that arrive after the person ended it change nothing: no second save, no status, no voice', async () => {
  const s = await running();
  s.live.toggle(); await settle();
  const status = s.log.status.length, saved = s.log.saved.length, pushed = s.log.pushed.length;
  s.emit({ kind: 'audio', data: 'QUJD' }); s.emit({ kind: 'output_text', text: 'late' }); s.emit({ kind: 'turn_complete' }); s.emit({ kind: 'closed', message: 'The live conversation ended.' });
  return s.log.status.length === status && s.log.saved.length === saved && s.log.pushed.length === pushed;
});
await check('the microphone no longer sends after it was ended', async () => {
  const s = await running();
  s.live.toggle(); await settle();
  const before = s.log.invokes.filter(([c]) => c === 'live_audio').length;
  s.mic(4800);
  return s.log.invokes.filter(([c]) => c === 'live_audio').length === before;
});
await check('Google ending it saves the turn in progress, says why, frees everything and does not call live_stop', async () => {
  const s = await running();
  s.emit({ kind: 'input_text', text: 'Hello' });
  s.emit({ kind: 'closed', message: 'Google refused the connection (code 1008). Check the key.' }); await settle();
  return savedText(s) === 'u:Hello' && /LIVE ENDED/.test(s.last()) && /refused/.test(s.last()) && !s.log.invokes.some(([c]) => c === 'live_stop')
    && s.log.closed === 1 && s.log.locks[s.log.locks.length - 1] === false && s.live.state() === 'off';
});
await check('a refused microphone says why, never connects and gives everything back', async () => {
  const s = setup({ micError: Object.assign(new Error('x'), { name: 'NotAllowedError' }) });
  s.live.toggle(); await settle();
  return /MIC BLOCKED/.test(s.last()) && !s.log.invokes.some(([c]) => c === 'live_start') && s.log.locks.join() === 'true,false' && s.log.pressed[s.log.pressed.length - 1] === false && s.live.state() === 'off';
});
await check('a connection that fails says why, lets go of the microphone and gives everything back', async () => {
  const s = setup({ liveStart: () => Promise.reject('No Gemini API key is saved. Live voice uses the Gemini key: add it in Settings first.') });
  s.live.toggle(); await settle();
  return /LIVE/.test(s.last()) && /Gemini API key/.test(s.last()) && s.log.closed === 1 && s.log.locks.join() === 'true,false' && s.live.state() === 'off' && !s.log.invokes.some(([c]) => c === 'live_stop');
});
await check('pressing it again while it is still connecting cancels it, and the session that opens late is ended', async () => {
  let release;
  const s = setup({ liveStart: () => new Promise((r) => { release = r; }) });
  s.live.toggle(); await settle();
  s.live.toggle(); await settle();
  const cancelled = s.live.state() === 'off' && s.log.closed === 1 && s.log.locks[s.log.locks.length - 1] === false;
  const stopsBefore = s.log.invokes.filter(([c]) => c === 'live_stop').length;
  release('gemini-3.8-live'); await settle();
  return cancelled && s.log.invokes.filter(([c]) => c === 'live_stop').length === stopsBefore + 1 && s.live.state() === 'off';
});
await check('pressing it again before the microphone has opened cancels it: when the microphone arrives it is closed at once and nothing connects', async () => {
  let open;
  const s = setup({ micGate: new Promise((r) => { open = r; }) });
  s.live.toggle(); await settle();
  s.live.toggle(); await settle();
  const off = s.live.state() === 'off' && s.log.locks[s.log.locks.length - 1] === false;
  open(); await settle();
  return off && s.log.closed === 1 && !s.log.invokes.some(([c]) => c === 'live_start') && s.live.state() === 'off';
});
await check('a piece the app refuses ends the conversation once, with a status and live_stop', async () => {
  const s = await running({ invoke: (cmd) => (cmd === 'live_audio' ? Promise.reject('The live connection is too slow to take more audio.') : undefined) });
  s.mic(4800); s.mic(4800); await settle();
  return s.log.invokes.filter(([c]) => c === 'live_stop').length === 1 && /LIVE ENDED|LIVE ERROR/.test(s.last()) && /too slow/.test(s.last()) && s.live.state() === 'off' && s.log.closed === 1;
});
await check('a late failure of an old conversation does not end a new one', async () => {
  let failOld = null;
  const s = await running({ invoke: (cmd) => (cmd === 'live_audio' && !failOld ? new Promise((_, rej) => { failOld = rej; }) : undefined) });
  s.mic(4800);
  s.live.toggle(); await settle();
  s.live.toggle(); await settle();
  s.emit({ kind: 'ready', model: 'm', output_rate: 24000 }); await settle();
  failOld('too slow'); await settle();
  return s.live.isOn() === true && s.log.invokes.filter(([c]) => c === 'live_stop').length === 1;
});
await check('an error event is shown and the conversation goes on; a go-away warns that it will end soon', async () => {
  const s = await running();
  s.emit({ kind: 'error', message: 'Bad frame' });
  const afterError = /LIVE ERROR/.test(s.last()) && /Bad frame/.test(s.last()) && s.live.isOn();
  s.emit({ kind: 'go_away' });
  return afterError && /END SOON|ENDING SOON/.test(s.last()) && s.live.isOn();
});
await check('a second ready while it is already live changes nothing: no new status, the orb keeps speaking', async () => {
  const s = await running();
  s.emit({ kind: 'error', message: 'Bad frame' });
  s.w.world.mode = 'speaking';
  const lines = s.log.status.length;
  s.emit({ kind: 'ready', model: 'm', output_rate: 24000 });
  return s.log.status.length === lines && /LIVE ERROR/.test(s.last()) && s.w.world.mode === 'speaking' && s.live.isOn();
});
await check('it can be started again after it ended, with a fresh turn and no leftovers', async () => {
  const s = await running();
  s.emit({ kind: 'input_text', text: 'old' });
  s.live.toggle(); await settle();
  const before = s.log.saved.length;
  s.live.toggle(); await settle();
  s.emit({ kind: 'ready', model: 'm', output_rate: 24000 }); await settle();
  s.emit({ kind: 'input_text', text: 'new' }); s.emit({ kind: 'turn_complete' });
  return s.live.isOn() && s.log.saved.length === before + 1 && savedText(s).endsWith('u:new') && s.log.invokes.filter(([c]) => c === 'live_start').length === 2;
});

/* ---- review findings R1 and R6 (docs/review-p126.md, verified by Claude A) ---- */
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function deferred() { let res, rej; const promise = new Promise((a, b) => { res = a; rej = b; }); return { promise, res, rej }; }
const callsOf = (s, ...names) => s.log.invokes.map(([c]) => c).filter((c) => names.includes(c));

await check('R1: Live on, off and on again while the first start is still connecting: the second live_start waits until the first has settled', async () => {
  const d1 = deferred(), d2 = deferred(), queue = [d1, d2];
  const s = setup({ liveStart: () => queue.shift().promise });
  s.live.toggle(); await settle(); s.live.toggle(); await settle(); s.live.toggle(); await settle();
  const startsWhileFirstPending = callsOf(s, 'live_start').length;
  d1.res('gemini-3.8-live'); await settle();
  return startsWhileFirstPending === 1 && callsOf(s, 'live_start').length === 2;
});
await check('R1: the stop for the first (stale) session is sent before the second live_start, and nothing stops the second conversation', async () => {
  const d1 = deferred(), d2 = deferred(), queue = [d1, d2];
  const s = setup({ liveStart: () => queue.shift().promise });
  s.live.toggle(); await settle(); s.live.toggle(); await settle(); s.live.toggle(); await settle();
  d1.res('gemini-3.8-live'); await settle();
  d2.res('gemini-3.8-live'); await settle();
  s.emit({ kind: 'ready', model: 'm', output_rate: 24000 }); await settle();
  /* start, the stop from toggling it off, the stale session's stop, start; and no stop after the last start */
  return same(callsOf(s, 'live_start', 'live_stop'), ['live_start', 'live_stop', 'live_stop', 'live_start']) && s.live.state() === 'on';
});
await check('R1: a first start that fails does not hold the second one back', async () => {
  const d1 = deferred(), d2 = deferred(), queue = [d1, d2];
  const s = setup({ liveStart: () => queue.shift().promise });
  s.live.toggle(); await settle(); s.live.toggle(); await settle(); s.live.toggle(); await settle();
  d1.rej('no connection'); await settle();
  return callsOf(s, 'live_start').length === 2 && s.live.state() === 'starting';
});
await check('R1: a start that is ended again while it waits for the earlier one never calls live_start at all', async () => {
  const d1 = deferred(), queue = [d1, deferred()];
  const s = setup({ liveStart: () => queue.shift().promise });
  s.live.toggle(); await settle(); s.live.toggle(); await settle(); s.live.toggle(); await settle(); s.live.toggle(); await settle();
  d1.res('gemini-3.8-live'); await settle();
  return callsOf(s, 'live_start').length === 1 && s.live.state() === 'off';
});
await check('R1: one plain start and end is as before: one live_start, one live_stop (ended while connecting)', async () => {
  const d1 = deferred(), s = setup({ liveStart: () => d1.promise });
  s.live.toggle(); await settle(); s.live.toggle(); await settle();
  d1.res('gemini-3.8-live'); await settle();
  return same(callsOf(s, 'live_start', 'live_stop'), ['live_start', 'live_stop', 'live_stop']) && s.live.state() === 'off';
});

const NOT_RUNNING = 'Live voice is not running.';
await check('R6: a mic piece answered "not running" ends the run, and Google\'s close reason that arrives just after replaces that bare text', async () => {
  const s = await running({ invoke: (cmd) => (cmd === 'live_audio' ? Promise.reject(NOT_RUNNING) : undefined) });
  s.mic(4800); await settle();
  const first = s.last(), stateAfter = s.live.state();
  s.emit({ kind: 'closed', message: 'Check the Gemini API key and its limits.' }); await settle();
  return /not running/.test(first) && stateAfter === 'off' && s.last() === 'LIVE ENDED: Check the Gemini API key and its limits.';
});
await check('R6: if no close reason ever comes, the "not running" text stays and live_stop was sent once', async () => {
  const s = await running({ invoke: (cmd) => (cmd === 'live_audio' ? Promise.reject(NOT_RUNNING) : undefined) });
  s.mic(4800); await settle();
  return /not running/.test(s.last()) && callsOf(s, 'live_stop').length === 1 && s.live.state() === 'off';
});
await check('R6: another failure of a mic piece keeps its own text; a later close does not replace it', async () => {
  const s = await running({ invoke: (cmd) => (cmd === 'live_audio' ? Promise.reject('The live connection is too slow to take more audio.') : undefined) });
  s.mic(4800); await settle();
  s.emit({ kind: 'closed', message: 'The live conversation ended.' }); await settle();
  return /too slow/.test(s.last()) && !/conversation ended/.test(s.last());
});
await check('R6: when the person ends Live, a late close from the app does not write into the status line', async () => {
  const s = await running();
  s.live.toggle(); await settle();
  const before = s.log.status.length;
  s.emit({ kind: 'closed', message: 'The live conversation ended.' }); await settle();
  return s.log.status.length === before && s.last() === '';
});
await check('R6: a close for an old run does not touch a newer run', async () => {
  const s = await running({ invoke: (cmd) => (cmd === 'live_audio' ? Promise.reject(NOT_RUNNING) : undefined) });
  const oldChannel = s.log.channel;
  s.mic(4800); await settle();
  s.live.toggle(); await settle(); /* a new run starts and is ready */
  s.emit({ kind: 'ready', model: 'm', output_rate: 24000 }); await settle();
  const status = s.last();
  oldChannel.onmessage({ kind: 'closed', message: 'Check the Gemini API key and its limits.' }); await settle();
  return s.last() === status && s.live.state() === 'on';
});

await check('R1: the second live_start also waits for the stop of the stale session to be answered, not only for it to be sent', async () => {
  const d1 = deferred(), d2 = deferred(), queue = [d1, d2], stop2 = deferred();
  let stops = 0;
  const s = setup({ liveStart: () => queue.shift().promise, invoke: (cmd) => { if (cmd === 'live_stop') { stops++; if (stops === 2) return stop2.promise; } return undefined; } });
  s.live.toggle(); await settle(); s.live.toggle(); await settle(); s.live.toggle(); await settle();
  d1.res('gemini-3.8-live'); await settle();
  const before = callsOf(s, 'live_start').length; /* the stale stop has been sent but not answered */
  stop2.res(true); await settle();
  return before === 1 && stops === 2 && callsOf(s, 'live_start').length === 2;
});
await check('R6: a close that arrives after the next run was started and ended again does not write into the status line', async () => {
  const s = await running({ invoke: (cmd) => (cmd === 'live_audio' ? Promise.reject(NOT_RUNNING) : undefined) });
  const oldChannel = s.log.channel;
  s.mic(4800); await settle();
  s.live.toggle(); await settle(); /* run 2 starts */
  s.live.toggle(); await settle(); /* and the person ends it */
  const before = s.log.status.length;
  oldChannel.onmessage({ kind: 'closed', message: 'Check the Gemini API key and its limits.' }); await settle();
  return s.log.status.length === before && s.last() === '';
});
await check('R6: Google\'s close reason replaces the bare text once: a second close changes nothing', async () => {
  const s = await running({ invoke: (cmd) => (cmd === 'live_audio' ? Promise.reject(NOT_RUNNING) : undefined) });
  s.mic(4800); await settle();
  s.emit({ kind: 'closed', message: 'Check the Gemini API key and its limits.' }); await settle();
  const before = s.log.status.length;
  s.emit({ kind: 'closed', message: 'The live conversation ended.' }); await settle();
  return s.log.status.length === before && s.last() === 'LIVE ENDED: Check the Gemini API key and its limits.';
});
await check('a microphone that stops by itself ends Live, says why and lets the chat go', async () => {
  const s = await running();
  const lost = s.lost();
  if (typeof lost !== 'function') return false;
  lost(); await settle();
  return s.live.state() === 'off' && /MICROPHONE/.test(s.last()) && s.log.closed === 1 && s.log.invokes.some(([c]) => c === 'live_stop') && s.w.busy === false;
});
await check('a microphone lost by an earlier run does nothing to the next one', async () => {
  const s = await running();
  const earlier = s.lost();
  if (typeof earlier !== 'function') return false;
  s.live.toggle(); await settle(); s.live.toggle(); await settle();
  earlier(); await settle();
  return s.live.state() === 'starting';
});
/* P197: saving the last turn runs inside the ending: an error there must not leave the microphone open */
async function endWithFailingSave(how) {
  const s = await running({ saveError: true });
  s.emit({ kind: 'input_text', text: 'hello' });
  try { how(s); } catch (e) { console.log('     threw: ' + e.message); }
  await settle();
  return s;
}
const letGo = (s) => s.live.state() === 'off' && s.log.closed === 1 && s.log.cleared === 1 && s.w.busy === false && s.log.pressed[s.log.pressed.length - 1] === false;
await check('P197: an error while saving what was said still lets go of the microphone, the voice and the chat when LIVE is tapped', async () => {
  const s = await endWithFailingSave((s) => s.live.toggle());
  return letGo(s) && s.log.invokes.some(([c]) => c === 'live_stop') && /COULD NOT SAVE/.test(s.last());
});
await check('P197: the same when the microphone is lost: its own reason stays on the status line', async () => {
  const s = await endWithFailingSave((s) => s.lost()());
  return letGo(s) && /MICROPHONE/.test(s.last());
});

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
