// Behaviour tests for hands-free conversation (src/handsfree-ctl.js): listen, send what was heard, listen again after the
// answer, and every way out of it.
let m = {};
try { m = await import('../src/handsfree-ctl.js'); } catch (e) { console.log('     cannot load src/handsfree-ctl.js: ' + e.message); }

const checks = [];
function check(name, fn) {
  let ok = false;
  try { ok = fn() === true; } catch (e) { console.log('     threw: ' + e.message); }
  checks.push([name, ok]);
}

function setup() {
  const w = { time: 1000, busy: false, quiet: true, blocked: false, mic: 'idle', text: '', chat: 1 };
  const log = { clicks: 0, cancels: 0, sent: [], stops: 0, rests: 0, status: [], pressed: [], timers: 0, cleared: 0 };
  let tickFn = null;
  const h = m.createHandsfree({
    timers: { setInterval: (fn, ms) => { log.every = ms; tickFn = fn; log.timers++; return log.timers; }, clearInterval: () => { tickFn = null; log.cleared++; } },
    now: () => w.time,
    button: { setPressed: (on) => log.pressed.push(on) },
    mic: { state: () => w.mic, click: () => { log.clicks++; w.mic = 'recording'; }, cancel: () => { log.cancels++; w.mic = 'idle'; } },
    busy: () => w.busy, quiet: () => w.quiet, blocked: () => w.blocked,
    composer: { read: () => w.text }, chatId: () => w.chat,
    send: (t) => { log.sent.push(t); if (!w.refuse) { w.text = ''; w.busy = true; } },
    stopAnswer: () => { log.stops++; },
    rest: () => { log.rests++; },
    setStatus: (t) => log.status.push(t),
  });
  const pass = (ms) => { for (let i = 0; i < ms / 250; i++) { w.time += 250; if (tickFn) tickFn(); } };
  const heard = (text) => { w.mic = 'idle'; w.text = text; h.outcome('text'); };
  const last = () => log.status[log.status.length - 1] || '';
  return { h, w, log, pass, heard, last, ticking: () => tickFn !== null };
}
/* on, and listening right away */
const on = () => { const s = setup(); s.h.toggle(); return s; };

check('it starts off: no timer, and a tap on the mic is not taken over', () => {
  const s = setup();
  s.w.busy = true;
  return s.h.isOn() === false && !s.ticking() && s.h.tap() === false && s.log.stops === 0;
});
check('turning it on presses the button and opens the mic at once', () => {
  const s = on();
  return s.h.isOn() === true && s.log.pressed.join() === 'true' && s.log.clicks === 1;
});
check('turned on while an answer is being made, it listens only after the answer has been quiet for half a second', () => {
  const s = setup();
  s.w.busy = true; s.h.toggle(); s.pass(2000);
  const early = s.log.clicks === 0;
  s.w.busy = false; s.pass(500);
  const notYet = s.log.clicks === 0;
  s.pass(250);
  return early && notYet && s.log.clicks === 1;
});
check('it does not listen while the answer is still being spoken, and speech that resumes starts the wait again', () => {
  const s = setup();
  s.w.quiet = false; s.h.toggle(); s.pass(2000);
  s.w.quiet = true; s.pass(500); s.w.quiet = false; s.pass(250); s.w.quiet = true; s.pass(500);
  const none = s.log.clicks === 0;
  s.pass(250);
  return none && s.log.clicks === 1;
});
check('it does not listen while Settings or the map is open, or the mic is already busy', () => {
  const a = setup(); a.w.blocked = true; a.h.toggle(); a.pass(2000);
  const b = setup(); b.w.mic = 'transcribing'; b.h.toggle(); b.pass(2000);
  return a.log.clicks === 0 && b.log.clicks === 0;
});
check('with text already in the message box it says to send or clear it, and listens once the box is empty', () => {
  const s = setup();
  s.w.text = 'half typed'; s.h.toggle(); s.pass(2000);
  const waited = s.log.clicks === 0 && /SEND OR CLEAR/.test(s.last());
  s.w.text = ''; s.pass(750);
  return waited && s.log.clicks === 1;
});
check('turning it off releases the button, stops the timer and throws an open take away', () => {
  const s = on();
  s.h.toggle();
  return s.h.isOn() === false && s.log.pressed.join() === 'true,false' && !s.ticking() && s.log.cancels === 1 && s.log.rests === 1;
});
check('turning it off with the mic idle cancels nothing', () => {
  const s = on();
  s.w.mic = 'idle'; s.h.toggle();
  return s.log.cancels === 0;
});
check('what was heard is not sent at once; it is sent after four seconds, once', () => {
  const s = on();
  s.heard('what is the time');
  const told = /SENDING SOON/.test(s.last());
  s.pass(3750);
  const early = s.log.sent.length === 0;
  s.pass(250); s.pass(3000);
  return told && early && s.log.sent.join('|') === 'what is the time';
});
check('after the answer to it, the mic opens again', () => {
  const s = on();
  s.heard('hello'); s.pass(4000);
  s.pass(2000);
  const whileBusy = s.log.clicks === 1;
  s.w.busy = false; s.w.quiet = true; s.pass(750);
  return whileBusy && s.log.clicks === 2;
});
check('touching the message box stops the send, says so, and keeps hands-free on without listening over the text', () => {
  const s = on();
  s.heard('helo'); s.h.hold(); s.pass(6000);
  const kept = s.log.sent.length === 0 && /NOT SENT/.test(s.last()) && s.h.isOn() && s.log.clicks === 1;
  s.w.text = ''; s.pass(750);
  return kept && s.log.clicks === 2;
});
check('touching the box when nothing is waiting to be sent says nothing', () => {
  const s = on();
  const n = s.log.status.length; s.h.hold();
  return s.log.status.length === n;
});
check('a box emptied by the person ends the wait without a status line about it', () => {
  const s = on();
  s.heard('helo'); s.w.text = ''; const n = s.log.status.length; s.h.hold();
  return s.log.status.length === n;
});
check('changed text, another chat, or Settings opening stops the send', () => {
  const a = on(); a.heard('one'); a.w.text = 'one two'; a.pass(6000);
  const b = on(); b.heard('one'); b.w.chat = 2; b.pass(6000);
  const c = on(); c.heard('one'); c.w.blocked = true; c.pass(6000); c.w.blocked = false; c.pass(6000);
  return a.log.sent.length === 0 && b.log.sent.length === 0 && c.log.sent.length === 0;
});
check('a take that finishes while another answer is being made is not sent by itself', () => {
  const s = on();
  s.w.busy = true; s.heard('late'); s.w.busy = false; s.pass(8000);
  return s.log.sent.length === 0;
});
check('a send the app did not take leaves the text, says to press Send, and is not tried again', () => {
  const s = on();
  s.w.refuse = true; s.heard('hello'); s.pass(12000);
  return s.log.sent.length === 1 && /PRESS SEND/.test(s.last());
});
check('a tap on the mic during the wait drops the send and lets the mic take more', () => {
  const s = on();
  s.heard('first part'); const handled = s.h.tap(); s.pass(6000);
  return handled === false && s.log.sent.length === 0;
});
check('a tap on the mic while an answer is being made stops the answer', () => {
  const s = on();
  s.w.mic = 'idle'; s.w.busy = true;
  return s.h.tap() === true && s.log.stops === 1;
});
check('a take with nothing in it, or a mic that failed, turns hands-free off and leaves the status line to the mic', () => ['nothing', 'failed'].every((kind) => {
  const s = on();
  s.w.mic = 'idle'; const n = s.log.status.length; s.h.outcome(kind); s.pass(3000);
  return s.h.isOn() === false && !s.ticking() && s.log.pressed.join() === 'true,false' && s.log.status.length === n && s.log.rests === 0 && s.log.clicks === 1;
}));
check('what a take heard changes nothing while hands-free is off', () => {
  const s = setup();
  s.w.text = 'typed by the mic'; s.h.outcome('text'); s.h.outcome('nothing'); s.pass(8000);
  return s.log.sent.length === 0 && s.log.pressed.length === 0;
});
check('what was said in one chat is not sent into another opened while it was being said', () => {
  const s = on(); s.w.chat = 2; s.heard('for chat one'); s.pass(10000);
  return s.log.sent.length === 0 && /NOT SENT/.test(s.last()) && s.h.isOn() === true;
});
check('the same for a take the person started with the mic button, and for one already open when hands-free came on', () => {
  const a = setup(); a.w.text = 'x'; a.h.toggle(); a.w.text = ''; a.h.tap(); a.w.mic = 'recording'; a.w.chat = 2; a.heard('said in one'); a.pass(10000);
  const b = setup(); b.w.mic = 'recording'; b.h.toggle(); b.w.chat = 2; b.heard('said in one'); b.pass(10000);
  const c = setup(); c.w.chat = 3; c.w.mic = 'recording'; c.h.toggle(); c.heard('said here'); c.pass(4000);
  return a.log.sent.length === 0 && b.log.sent.length === 0 && c.log.sent.join() === 'said here';
});
check('an answer that starts during the wait drops the send, so it does not go out after that answer', () => {
  const s = on(); s.heard('later'); s.w.busy = true; s.pass(500); s.w.busy = false; s.pass(8000);
  return s.log.sent.length === 0;
});
check('turning it off during the wait says the text was not sent, over the line that said it would be', () => {
  const s = on(); s.heard('later'); s.h.toggle();
  return s.last() === 'NOT SENT. EDIT IT AND PRESS SEND' && s.log.sent.length === 0;
});
check('words the recorder was not sure were speech are never sent by themselves, and hands-free stays on', () => {
  const s = on(); s.w.mic = 'idle'; s.w.text = 'thank you'; s.h.outcome('unsure'); s.pass(10000);
  const held = s.log.sent.length === 0 && s.log.clicks === 1 && s.h.isOn() === true && s.last() === 'NOT SENT. EDIT IT AND PRESS SEND';
  s.w.text = ''; s.pass(750);
  return held && s.log.clicks === 2;
});
check('it looks four times a second', () => on().log.every === 250);
check('with text in the box but nothing waiting, touching the box writes no status', () => {
  const s = on(); s.w.mic = 'idle'; s.w.text = 'typing my own'; const n = s.log.status.length; s.h.hold();
  return s.log.status.length === n;
});
check('after moving to another chat, what is said there is sent', () => {
  const s = on(); s.heard('first'); s.pass(4000); s.w.chat = 2; s.w.busy = false; s.pass(750); s.heard('second'); s.pass(4000);
  return s.log.sent.join() === 'first,second';
});
check('a take belongs to the chat it was started in by a tap, and a tap that ends it does not move it', () => {
  const a = setup(); a.w.text = 'x'; a.h.toggle(); a.w.text = ''; a.w.chat = 2; a.h.tap(); a.w.mic = 'recording'; a.heard('said in two'); a.pass(4000);
  const b = on(); b.w.chat = 2; b.h.tap(); b.heard('said in one'); b.pass(10000);
  return a.log.sent.join() === 'said in two' && b.log.sent.length === 0;
});
check('turned off and on again, it waits the half second again', () => {
  const s = setup(); s.w.blocked = true; s.h.toggle(); s.w.blocked = false; s.pass(250); s.h.toggle();
  s.w.time += 5000; s.w.blocked = true; s.h.toggle(); s.w.blocked = false; s.pass(250);
  return s.log.clicks === 0;
});
check('turning it off while the mic is still starting throws the take away', () => {
  const s = on(); s.w.mic = 'starting'; s.h.toggle();
  return s.log.cancels === 1;
});
check('turned on during an answer with an empty box, it writes no status', () => {
  const s = setup(); s.w.busy = true; s.h.toggle();
  return s.log.status.length === 0;
});
check('a take from another chat is never announced as about to be sent', () => {
  const s = on(); s.w.chat = 2; s.heard('for chat one');
  return s.log.status.join() === 'NOT SENT. EDIT IT AND PRESS SEND';
});
check('turning it off during the wait sends nothing, also after turning it on again', () => {
  const s = on();
  s.heard('old words'); s.h.toggle(); s.h.toggle(); s.pass(8000);
  return s.log.sent.length === 0;
});

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
