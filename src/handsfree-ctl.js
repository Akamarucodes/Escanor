/* Hands-free conversation (P122): while it is on, the mic opens by itself, what was heard is sent after a short wait, and
   once the answer has been written and spoken the mic opens again. createHandsfree(o) returns
   { toggle(), tap(), outcome(kind), hold(), isOn() }. It is off at every start of the app.
     Only an outcome of "text" is sent by itself; "unsure" words stay in the box for the person.
     o.button { setPressed(on) }     the Hands-free button
     o.mic { state(), click(), cancel() }  the mic controller; it reports every take with outcome("text" | "unsure" | "nothing" | "failed")
     o.busy()      an answer is being made
     o.quiet()     nothing is being spoken
     o.blocked()   not the moment to listen (Settings is open, or the chat is not on screen)
     o.composer { read() }, o.chatId(), o.send(text)
     o.stopAnswer()  what the Stop button does
     o.rest()      puts the orb and status line at rest; o.setStatus(text)
     o.timers { setInterval, clearInterval }, o.now() in milliseconds
   Nothing is sent while the person is looking it over: touching the message box, changing it, changing chat or opening
   Settings keeps the text there unsent. A take with nothing in it (ten seconds of silence) turns hands-free off, so the
   mic is never left open with nobody talking. */

var TICK_MS = 250;
var SETTLE_MS = 500;      /* quiet this long before the mic opens, so it does not hear the end of the answer */
var SEND_AFTER_MS = 4000; /* time to read what was heard and stop the send */

export function createHandsfree(o) {
  var on = false, timer = null, quietSince = null;
  var waiting = null; /* { text, chat, at }: heard and not sent yet */
  var heardIn = null; /* the chat that was open when the take began: what was said there is not sent anywhere else */

  function listen() { heardIn = o.chatId(); o.mic.click(); }

  function free() { return !o.busy() && o.quiet() && !o.blocked() && o.mic.state() === "idle" && !o.composer.read().trim(); }

  function notSent() { o.setStatus("NOT SENT. EDIT IT AND PRESS SEND"); }

  function hold() {
    if (!waiting) return;
    waiting = null;
    if (o.composer.read().trim()) notSent();
  }

  function tick() {
    if (waiting) {
      if (o.composer.read() !== waiting.text || o.chatId() !== waiting.chat || o.blocked() || o.busy()) { hold(); return; }
      if (o.now() < waiting.at) return;
      var text = waiting.text;
      waiting = null;
      o.send(text);
      if (o.composer.read() === text) o.setStatus("NOT SENT. PRESS SEND");
      return;
    }
    if (!free()) { quietSince = null; return; }
    if (quietSince === null) quietSince = o.now();
    else if (o.now() - quietSince >= SETTLE_MS) listen();
  }

  function turnOff() {
    on = false; quietSince = null;
    o.timers.clearInterval(timer);
    o.button.setPressed(false);
  }

  return {
    toggle: function () {
      if (on) {
        hold(); /* something waiting to be sent: say it will not be */
        turnOff();
        var state = o.mic.state();
        if (state === "recording" || state === "starting") { o.mic.cancel(); o.rest(); }
        return;
      }
      on = true;
      o.button.setPressed(true);
      heardIn = o.chatId(); /* a take may be open already */
      timer = o.timers.setInterval(tick, TICK_MS);
      if (free()) listen();
      else if (o.composer.read().trim()) o.setStatus("HANDS-FREE ON. SEND OR CLEAR THE TEXT FIRST");
    },
    /* a tap on the mic; true when it was used up here */
    tap: function () {
      if (!on) return false;
      if (o.busy()) { o.stopAnswer(); return true; } /* interrupt: the loop listens once the answer has ended */
      waiting = null; /* the mic takes more, and it is added to what is in the box */
      if (o.mic.state() === "idle") heardIn = o.chatId();
      return false;
    },
    outcome: function (kind) {
      if (!on) return;
      if (kind === "nothing" || kind === "failed") { turnOff(); return; } /* the status line keeps what the mic said */
      if (o.busy()) return;
      if (kind === "unsure" || o.chatId() !== heardIn) { notSent(); return; }
      waiting = { text: o.composer.read(), chat: heardIn, at: o.now() + SEND_AFTER_MS };
      o.setStatus("SENDING SOON. TAP THE TEXT TO EDIT");
    },
    hold: hold,
    isOn: function () { return on; }
  };
}
