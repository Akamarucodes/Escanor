import { createVoiceController } from '../src/voice-ctl.js';

// Behaviour tests for the Settings > Voice controller (src/voice-ctl.js). It runs the real code with a scripted
// stand-in for the app's commands, so what is checked is what happens, not what the source text says.
const checks = [];
function check(name, fn) {
  const done = (ok) => checks.push([name, ok === true]);
  return Promise.resolve().then(fn).then(done, (e) => { console.log('     threw: ' + (e && e.message)); done(false); });
}
const tick = () => new Promise((r) => setTimeout(r, 0));
const settle = async () => { for (let i = 0; i < 12; i++) await tick(); };
const deferred = () => { let resolve; let reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const ALBA = { id: 'alba', name: 'Alba', installed: true, selected: true, credit: 'Alba by X' };
const JENNY = { id: 'jenny', name: 'Jenny', installed: true, selected: false, credit: 'Jenny by Y' };

// A fake app: `script` maps a command name to a value, or to a function (args) => value; an Error value is a failure.
function setup(script, o = {}) {
  const calls = [], logs = [], renders = [], credits = [], speakErrors = [], writes = [], readings = [], canSpeak = [], nothing = [];
  const invoke = (cmd, args) => {
    calls.push(args === undefined ? [cmd] : [cmd, args]);
    const s = script[cmd];
    try {
      const v = typeof s === 'function' ? s(args) : s;
      return v instanceof Error ? Promise.reject(v.message) : Promise.resolve(v);
    } catch (e) { return Promise.reject(e); }
  };
  const store = {
    read: () => { if (o.readThrows) throw new Error('no storage'); return o.stored === true; },
    write: (v) => { if (o.writeThrows) throw new Error('no storage'); writes.push(v); }
  };
  const ctl = createVoiceController({
    invoke, store,
    render: (state) => renders.push(state),
    log: (...a) => logs.push(a),
    showCredit: (host, text) => credits.push([host, text]),
    onSpeakError: (m) => speakErrors.push(m),
    onReading: () => readings.push(ctl.reading()),
    onCanSpeak: (yes) => canSpeak.push(yes),
    onNothingToRead: () => nothing.push(true),
    master: () => o.master === true
  });
  const last = () => renders[renders.length - 1];
  const names = () => calls.map((c) => c[0]);
  return { ctl, calls, logs, renders, credits, speakErrors, writes, readings, canSpeak, nothing, last, names };
}
const base = { list_voices: [ALBA, JENNY], stop_speaking: null, set_voice_choice: null, speak: { spoken: true, credit: 'Alba by X' } };

await check('load asks list_voices and draws the voices with the selected one and its credit', async () => {
  const t = setup(base); await t.ctl.load(); await settle();
  const s = t.last();
  return t.names().join() === 'list_voices' && s.voices.length === 2 && s.selectedId === 'alba' && s.credit === 'Alba by X' && s.canPreview === true;
});
await check('a failed list_voices is logged, nothing is drawn and nothing throws', async () => {
  const t = setup({ ...base, list_voices: new Error('boom') }); await t.ctl.load(); await settle();
  return t.logs.length === 1 && t.logs[0][0] === 'list_voices failed' && t.renders.length === 0;
});
await check('a voice list that is not a list draws no voices', async () => {
  const t = setup({ ...base, list_voices: 'x' }); await t.ctl.load(); await settle();
  return t.last().voices.length === 0 && t.last().canPreview === false;
});
await check('an older voice-list answer that arrives after a newer one is ignored, so the current selected voice stays visible', async () => {
  const slow = deferred(), fast = deferred(); let asks = 0;
  const t = setup({ ...base, list_voices: () => (++asks === 1 ? slow.promise : fast.promise) });
  const first = t.ctl.load(); const second = t.ctl.load();
  fast.resolve([{ ...ALBA, selected: false }, { ...JENNY, selected: true }]); await second;
  slow.resolve([ALBA, JENNY]); await first;
  return t.renders.length === 1 && t.last().selectedId === 'jenny';
});
await check('the speaking flag in the state is always false (playback is not tracked)', async () => {
  const t = setup(base); await t.ctl.load(); await settle();
  return t.last().speaking === false;
});
await check('Speak replies starts from the stored value: on only when it was stored on', async () => {
  const on = setup(base, { stored: true }); const off = setup(base, { stored: false });
  await on.ctl.load(); await off.ctl.load(); await settle();
  return on.ctl.isOn() === true && on.last().speakOn === true && off.ctl.isOn() === false && off.last().speakOn === false;
});
await check('a storage that throws on read means off; nothing throws', async () => {
  const t = setup(base, { readThrows: true }); await t.ctl.load(); await settle();
  return t.ctl.isOn() === false && t.last().speakOn === false;
});
await check('turning the switch on stores true, redraws it on and does not stop speech', async () => {
  const t = setup(base); await t.ctl.load(); t.ctl.setAuto(true); await settle();
  return t.ctl.isOn() === true && t.writes.join() === 'true' && t.last().speakOn === true && !t.names().includes('stop_speaking');
});
await check('turning the switch off stores false, stops speech that is playing and redraws it off', async () => {
  const t = setup(base, { stored: true }); await t.ctl.load(); t.ctl.setAuto(false); await settle();
  return t.ctl.isOn() === false && t.writes.join() === 'false' && t.names().includes('stop_speaking') && t.last().speakOn === false;
});
await check('only the boolean true turns the switch on', async () => {
  const t = setup(base); await t.ctl.load(); t.ctl.setAuto('yes'); await settle();
  return t.ctl.isOn() === false;
});
await check('a storage that throws on write still lets the switch work until restart', async () => {
  const t = setup(base, { writeThrows: true }); await t.ctl.load(); t.ctl.setAuto(true); await settle();
  return t.ctl.isOn() === true && t.last().speakOn === true;
});
await check('choose sends set_voice_choice with the id, then asks for the list again', async () => {
  const t = setup(base); t.ctl.choose('jenny'); await settle();
  const i = t.calls.findIndex((c) => c[0] === 'set_voice_choice');
  return i >= 0 && t.calls[i][1].id === 'jenny' && t.names().slice(i + 1).join() === 'list_voices';
});
await check('a refused choice is logged and the list is still reloaded', async () => {
  const t = setup({ ...base, set_voice_choice: new Error('no such voice') }); t.ctl.choose('x'); await settle();
  return t.logs.some((l) => l[0] === 'set_voice_choice failed') && t.names().join() === 'set_voice_choice,list_voices';
});
await check('P198: a refused choice is shown to the person, not only logged', async () => {
  const t = setup({ ...base, set_voice_choice: new Error('no such voice') }); t.ctl.choose('x'); await settle();
  return t.speakErrors.join() === 'no such voice';
});
await check('Preview speaks a plain hello with the selected voice name when master is off', async () => {
  const t = setup(base, { master: false }); await t.ctl.load(); t.ctl.preview(); await settle();
  const sp = t.calls.filter((c) => c[0] === 'speak');
  return sp.length === 1 && sp[0][1].text === 'Hello. This is Alba.';
});
await check('Preview greets with master while the master switch is on', async () => {
  const t = setup(base, { master: true }); await t.ctl.load(); t.ctl.preview(); await settle();
  return t.calls.filter((c) => c[0] === 'speak')[0][1].text === 'Greetings, master. This is Alba.';
});
await check('Preview uses the voice marked selected, not the first one', async () => {
  const t = setup({ ...base, list_voices: [{ ...ALBA, selected: false }, { ...JENNY, selected: true }] }); await t.ctl.load(); t.ctl.preview(); await settle();
  return t.calls.filter((c) => c[0] === 'speak')[0][1].text.endsWith('This is Jenny.');
});
await check('Preview does nothing when no voice is selected', async () => {
  const t = setup({ ...base, list_voices: [{ ...ALBA, selected: false }] }); await t.ctl.load(); t.ctl.preview(); await settle();
  return !t.names().includes('speak');
});
await check('a spoken reply shows the credit once under the given host', async () => {
  const t = setup(base); const host = { id: 'host' }; await t.ctl.speak('hi there', host); await settle();
  const sp = t.calls.filter((c) => c[0] === 'speak');
  return sp.length === 1 && sp[0][1].text === 'hi there' && t.credits.length === 1 && t.credits[0][0] === host && t.credits[0][1] === 'Alba by X';
});
await check('no credit is shown when nothing was spoken or there is no host', async () => {
  const a = setup({ ...base, speak: { spoken: false, credit: 'c' } }); await a.ctl.speak('x', {}); await settle();
  const b = setup(base); await b.ctl.speak('x', null); await settle();
  const c = setup({ ...base, speak: null }); await c.ctl.speak('x', {}); await settle();
  return a.credits.length === 0 && b.credits.length === 0 && c.credits.length === 0;
});
await check('a speak failure is logged, reported once, cut to 80 characters, and nothing throws', async () => {
  const t = setup({ ...base, speak: new Error('x'.repeat(200)) }); await t.ctl.speak('hi', {}); await settle();
  return t.logs.some((l) => l[0] === 'speak failed') && t.speakErrors.length === 1 && t.speakErrors[0].length === 80 && t.credits.length === 0;
});
await check('stop calls stop_speaking; a failure is logged and nothing throws', async () => {
  const ok = setup(base); ok.ctl.stop(); await settle();
  const bad = setup({ ...base, stop_speaking: new Error('nope') }); bad.ctl.stop(); await settle();
  return ok.names().join() === 'stop_speaking' && bad.logs.some((l) => l[0] === 'stop_speaking failed');
});

// ---- speaking while the reply streams (P121) ----
const A = 'The first sentence of the reply is this one here.';
const B = 'The second sentence is long enough to be a chunk of its own, yes.';
const C = 'The third sentence is long enough to be a chunk of its own, too.';
const D = 'The fourth sentence is long enough to be a chunk of its own, also.';
const E = 'The fifth sentence is long enough to be a chunk of its own as well.';
const reply = [A, B, C, D, E].join(' ') + ' ';
// Every synthesize_chunk and play_chunk waits until the test answers it.
function streaming(o = {}) {
  const synths = [], plays = [];
  const later = (list) => (args) => { const d = deferred(); list.push({ args, ...d }); return d.promise; };
  const t = setup({ ...base, synthesize_chunk: later(synths), play_chunk: later(plays) }, { stored: o.off !== true });
  const made = async (i, extra) => { synths[i].resolve({ spoken: true, turn: 7, credit: 'Alba by X', ...(extra || {}) }); await settle(); };
  const played = async (i, finished = true) => { plays[i].resolve(finished); await settle(); };
  const count = (name) => t.names().filter((n) => n === name).length;
  return { ...t, synths, plays, made, played, count };
}
await check('with the switch off nothing is made or played', async () => {
  const t = streaming({ off: true }); const v = t.ctl.begin({}); v.push(reply); v.end(); await settle();
  return t.synths.length === 0 && t.plays.length === 0 && t.credits.length === 0;
});
await check('the first sentence is made while the reply is still arriving', async () => {
  const t = streaming(); const v = t.ctl.begin({}); v.push(A + ' The sec'); await settle();
  return t.synths.length === 1 && t.synths[0].args.text === A && Number.isInteger(t.synths[0].args.id);
});
await check('one chunk is made at a time, and it is played with the id it was made with and the turn the app answered', async () => {
  const t = streaming(); const v = t.ctl.begin({}); v.push(reply); await settle();
  const one = t.synths.length === 1 && t.plays.length === 0;
  await t.made(0);
  return one && t.synths.length === 2 && t.synths[1].args.text === B && t.synths[1].args.id !== t.synths[0].args.id
    && t.plays.length === 1 && t.plays[0].args.id === t.synths[0].args.id && t.plays[0].args.turn === 7;
});
await check('text that arrives while a chunk is being made does not start a second one', async () => {
  const t = streaming(); const v = t.ctl.begin({}); v.push(A + ' '); v.push(B + ' '); v.push(C + ' '); await settle();
  return t.synths.length === 1;
});
await check('at most three chunks are made and not yet played', async () => {
  const t = streaming(); const v = t.ctl.begin({}); v.push(reply); await settle();
  await t.made(0); await t.made(1); await t.made(2);
  return t.synths.length === 3 && t.plays.length === 1;
});
await check('chunks play one after another in order until the whole reply is spoken', async () => {
  const t = streaming(); const v = t.ctl.begin({}); v.push(reply); v.end(); await settle();
  for (let i = 0; i < 5; i++) { if (t.synths[i]) await t.made(i); if (t.synths[i + 1]) await t.made(i + 1); await t.played(i); }
  return same(t.synths.map((s) => s.args.text), [A, B, C, D, E]) && same(t.plays.map((p) => p.args.id), t.synths.map((s) => s.args.id));
});
await check('end speaks what is left, also a last sentence with no space after it', async () => {
  const t = streaming(); const v = t.ctl.begin({}); v.push('Done now'); await settle();
  const none = t.synths.length === 0; v.end(); await settle();
  return none && t.synths.length === 1 && t.synths[0].args.text === 'Done now';
});
await check('flush speaks a short sentence at once, before a tool card', async () => {
  const t = streaming(); const v = t.ctl.begin({}); v.push('Let me check.'); v.flush(); await settle();
  return t.synths.length === 1 && t.synths[0].args.text === 'Let me check.';
});
await check('the credit is shown once, under the given host, when the first chunk starts playing', async () => {
  const t = streaming(); const host = { id: 'host' }; const v = t.ctl.begin(host); v.push(reply); v.end(); await settle();
  const before = t.credits.length;
  await t.made(0); await t.made(1); await t.played(0);
  return before === 0 && t.credits.length === 1 && t.credits[0][0] === host && t.credits[0][1] === 'Alba by X';
});
await check('a chunk with nothing to say is skipped and the next one still plays', async () => {
  const t = streaming(); const v = t.ctl.begin({}); v.push(reply); await settle();
  await t.made(0, { spoken: false }); await t.made(1);
  return t.plays.length === 1 && t.plays[0].args.id === t.synths[1].args.id;
});
await check('stop ends the streamed speech: nothing more is made or played, even when a pending chunk arrives later', async () => {
  const t = streaming(); const v = t.ctl.begin({}); v.push(reply); await settle(); await t.made(0);
  t.ctl.stop(); await t.made(1); await t.played(0); v.push(reply); v.end(); await settle();
  return t.synths.length === 2 && t.plays.length === 1 && t.count('stop_speaking') === 1 && t.speakErrors.length === 0;
});
await check('turning the switch off ends the streamed speech', async () => {
  const t = streaming(); const v = t.ctl.begin({}); v.push(reply); await settle(); t.ctl.setAuto(false); await t.made(0);
  return t.plays.length === 0 && t.synths.length === 1;
});
await check('cancel stops the audio once something was started, and not before', async () => {
  const t = streaming(); t.ctl.begin({}).cancel(); await settle();
  const quiet = t.count('stop_speaking') === 0;
  const v = t.ctl.begin({}); v.push(reply); await settle(); v.cancel(); await t.made(0);
  return quiet && t.count('stop_speaking') === 1 && t.plays.length === 0;
});
await check('a new reply drops the old one, and cancelling the old one does not silence the new one', async () => {
  const t = streaming(); const old = t.ctl.begin({}); old.push(A + ' '); await settle();
  const v = t.ctl.begin({}); v.push(B + ' '); await settle(); old.push(C + ' '); old.cancel(); await t.made(0); await t.made(1);
  return t.count('stop_speaking') === 0 && t.synths.length === 2 && t.plays.length === 1 && t.plays[0].args.id === t.synths[1].args.id;
});
await check('a new reply drops the one before even when nobody cancelled it', async () => {
  const t = streaming(); const old = t.ctl.begin({}); old.push(A + ' '); await settle(); t.ctl.begin({}); await t.made(0);
  return t.plays.length === 0;
});
await check('a failure of a chunk that was already stopped is not reported', async () => {
  const t = streaming(); const v = t.ctl.begin({}); v.push(A); v.end(); await settle(); await t.made(0);
  t.ctl.stop(); t.plays[0].reject('killed'); await settle();
  return t.speakErrors.length === 0 && t.logs.length === 0;
});
await check('Preview drops a streamed reply', async () => {
  const t = streaming(); await t.ctl.load(); const v = t.ctl.begin({}); v.push(reply); await settle(); t.ctl.preview(); await t.made(0);
  return t.plays.length === 0 && t.count('speak') === 1;
});
await check('a switch turned on while the reply arrives speaks it from the start', async () => {
  const t = streaming({ off: true }); const v = t.ctl.begin({}); v.push(A + ' '); t.ctl.setAuto(true); v.push(B + ' '); await settle();
  return t.synths.length === 1 && t.synths[0].args.text === A;
});
await check('a failed chunk is logged and reported once, at the end of the reply, cut to 80 characters, and nothing more is made', async () => {
  const t = streaming(); const v = t.ctl.begin({}); v.push(reply); await settle(); t.synths[0].reject('x'.repeat(200)); await settle();
  const held = t.speakErrors.length === 0; v.push(reply); v.end(); v.end(); await settle();
  return held && t.synths.length === 1 && t.speakErrors.length === 1 && t.speakErrors[0].length === 80 && t.logs.some((l) => l[0] === 'synthesize_chunk failed');
});
await check('a player failure after the reply ended is reported at once', async () => {
  const t = streaming(); const v = t.ctl.begin({}); v.push(A); v.end(); await settle(); await t.made(0); t.plays[0].reject('no audio device'); await settle();
  return t.speakErrors.length === 1 && t.speakErrors[0] === 'no audio device' && t.logs.some((l) => l[0] === 'play_chunk failed');
});
await check('a chunk the app refused to play (speech was stopped there) ends the streamed speech', async () => {
  const t = streaming(); const v = t.ctl.begin({}); v.push(reply); await settle(); await t.made(0); await t.made(1); await t.made(2); await t.played(0, false);
  return t.plays.length === 1 && t.synths.length === 3 && t.speakErrors.length === 0;
});

// ---- P202: Read aloud under a reply
const M1 = { r: 'b', t: A + ' ' + B }, M2 = { r: 'b', t: C };
await check('P202: Read aloud speaks that reply even with Speak replies off, and says which reply is being read', async () => {
  const t = streaming({ off: true }); const host = { id: 'host' }; t.ctl.readAloud(M1, M1.t, host); await settle();
  const first = t.ctl.reading() === M1 && t.synths.length === 1 && t.synths[0].args.text === A;
  await t.made(0); await t.made(1);
  return first && t.plays.length === 1 && t.credits.length === 1 && t.credits[0][0] === host;
});
await check('P202: it stops what was being said before it starts', async () => {
  const t = streaming(); t.ctl.readAloud(M1, M1.t, null); await settle();
  return t.names().indexOf('stop_speaking') >= 0 && t.names().indexOf('stop_speaking') < t.names().indexOf('synthesize_chunk');
});
await check('P202: when the last piece has been played nothing is being read any more', async () => {
  const t = streaming(); t.ctl.readAloud(M2, M2.t, null); await settle(); await t.made(0);
  const during = t.ctl.reading() === M2; await t.played(0);
  return during && t.ctl.reading() === null && same(t.readings, [M2, null]);
});
await check('P202: a second press on the same reply stops it', async () => {
  const t = streaming(); t.ctl.readAloud(M1, M1.t, null); await settle(); await t.made(0);
  const stops = t.count('stop_speaking'), synths = t.synths.length; t.ctl.readAloud(M1, M1.t, null); await settle();
  await t.made(1);
  return t.ctl.reading() === null && t.count('stop_speaking') === stops + 1 && t.synths.length === synths && t.plays.length === 1;
});
await check('P202: pressing another reply reads that one instead', async () => {
  const t = streaming(); t.ctl.readAloud(M1, M1.t, null); await settle(); t.ctl.readAloud(M2, M2.t, null); await settle();
  return t.ctl.reading() === M2 && t.synths[t.synths.length - 1].args.text === C;
});
await check('P202: stop (a chat switch, a send, the mic) and a new reply both end the reading', async () => {
  const stopped = streaming(); stopped.ctl.readAloud(M1, M1.t, null); await settle(); stopped.ctl.stop(); await settle();
  const taken = streaming(); taken.ctl.readAloud(M1, M1.t, null); await settle(); taken.ctl.begin({}); await settle();
  return stopped.ctl.reading() === null && taken.ctl.reading() === null;
});
await check('P202: speech the app stopped, a failure and a reply with nothing to say all end the reading', async () => {
  const cut = streaming(); cut.ctl.readAloud(M2, M2.t, null); await settle(); await cut.made(0); await cut.played(0, false);
  const none = streaming(); none.ctl.readAloud(M2, M2.t, null); await settle(); await none.made(0, { spoken: false });
  const bad = setup({ ...base, synthesize_chunk: new Error('no piper') }); bad.ctl.readAloud(M2, M2.t, null); await settle();
  return cut.ctl.reading() === null && none.ctl.reading() === null && bad.ctl.reading() === null && bad.speakErrors.join() === 'no piper';
});
await check('P202: a reply with no text is not read', async () => {
  const t = streaming(); t.ctl.readAloud({ r: 'b', t: '' }, '', null); await settle();
  return t.ctl.reading() === null && t.synths.length === 0 && t.calls.length === 0;
});
await check('P202: it says whether speaking is possible: only with the chosen voice installed', async () => {
  const yes = setup(base); await yes.ctl.load(); await settle();
  const no = setup({ ...base, list_voices: [{ ...ALBA, installed: false }, { ...JENNY, installed: true }] }); await no.ctl.load(); await settle();
  const none = setup({ ...base, list_voices: [] }); await none.ctl.load(); await settle();
  return yes.canSpeak.join() === 'true' && no.canSpeak.join() === 'false' && none.canSpeak.join() === 'false';
});

// ---- P207: Read aloud reads all of a long reply; "Speak replies" keeps its limit
const SENTENCE = 'This sentence is deliberately long enough to pass the later minimum length.';
const LONG_REPLY = Array.from({ length: 40 }, () => SENTENCE).join(' ');
/* makes and plays every piece until nothing more is asked for; answers what was handed to the voice */
async function playOut(t) {
  for (let i = 0; i < t.synths.length; i++) { await t.made(i); await t.played(i); }
  return t.synths.map((s) => s.args.text).join(' ');
}
await check('P207: Read aloud reads the whole of a long reply, not only the first 1200 characters', async () => {
  const t = streaming({ off: true }); const m = { r: 'b', t: LONG_REPLY }; t.ctl.readAloud(m, m.t, null); await settle();
  const said = await playOut(t);
  return said === LONG_REPLY && t.ctl.reading() === null;
});
await check('P207: a reply spoken by "Speak replies" still stops at 1200 characters', async () => {
  const t = streaming(); const v = t.ctl.begin({}); v.push(LONG_REPLY); v.end(); await settle();
  const said = await playOut(t);
  return said.length <= 1200 + t.synths.length && said.length > 900;
});

// ---- P213: a reading in which nothing is spoken says so
const RULE = { r: 'b', t: '---' };
await check('P213: Read aloud on a reply the voice finds nothing to say in says so, once', async () => {
  const t = streaming({ off: true }); t.ctl.readAloud(RULE, RULE.t, null); await settle(); await t.made(0, { spoken: false });
  return t.nothing.length === 1 && t.ctl.reading() === null && t.plays.length === 0 && t.speakErrors.length === 0;
});
await check('P213: a reply that gives no piece to hand to the voice at all says so too', async () => {
  const t = streaming({ off: true }); const m = { r: 'b', t: '\n\n' }; t.ctl.readAloud(m, m.t, null); await settle();
  return t.synths.length === 0 && t.nothing.length === 1 && t.ctl.reading() === null;
});
await check('P213: nothing is said about it when any piece of the reply was spoken', async () => {
  const t = streaming({ off: true }); t.ctl.readAloud(M1, M1.t, null); await settle(); await t.made(0); await t.made(1, { spoken: false }); await t.played(0);
  return t.synths.length === 2 && t.ctl.reading() === null && t.nothing.length === 0;
});
await check('P213: a reading that was stopped, replaced or failed does not say there was nothing to read', async () => {
  const stopped = streaming(); stopped.ctl.readAloud(RULE, RULE.t, null); await settle(); stopped.ctl.stop(); await settle(); await stopped.made(0, { spoken: false });
  const taken = streaming(); taken.ctl.readAloud(RULE, RULE.t, null); await settle(); taken.ctl.begin({}); await settle(); await taken.made(0, { spoken: false });
  const bad = setup({ ...base, synthesize_chunk: new Error('no piper') }); bad.ctl.readAloud(RULE, RULE.t, null); await settle();
  return stopped.nothing.length === 0 && taken.nothing.length === 0 && bad.nothing.length === 0;
});
await check('P213: a reply spoken by "Speak replies" says nothing about having nothing to read', async () => {
  const t = streaming(); const v = t.ctl.begin({}); v.push(RULE.t); v.end(); await settle(); await t.made(0, { spoken: false });
  return t.synths.length === 1 && t.nothing.length === 0;
});

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
