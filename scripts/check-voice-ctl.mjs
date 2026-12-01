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

const ALBA = { id: 'alba', name: 'Alba', installed: true, selected: true, credit: 'Alba by X' };
const JENNY = { id: 'jenny', name: 'Jenny', installed: true, selected: false, credit: 'Jenny by Y' };

// A fake app: `script` maps a command name to a value, or to a function (args) => value; an Error value is a failure.
function setup(script, o = {}) {
  const calls = [], logs = [], renders = [], credits = [], speakErrors = [], writes = [];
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
    master: () => o.master === true
  });
  const last = () => renders[renders.length - 1];
  const names = () => calls.map((c) => c[0]);
  return { ctl, calls, logs, renders, credits, speakErrors, writes, last, names };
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

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
