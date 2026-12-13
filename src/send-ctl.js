/* Sending a message (P115): everything between pressing Send and the start of the run, kept out of main.js so it can be tested.
   createSender(o) returns { send(text) }. send ignores a call while an answer is being made or a chosen file is still being read,
   and one with nothing to send; it switches to the chat view, finds the open chat (the status line says so when there is none),
   locks the chat, clears the orb and cuts off speech and a mic take, puts the message (typed text and files) in the chat and asks
   the app to keep it, adds the reply box, builds the run and starts chat_agent. Everything it needs comes in as an argument:
     busy(), setBusy(on)       the lock: a chat is busy from Send until the run ends
     attach                    the files tray { ready(), list(), take() }
     view(), setView(v)        which view is on screen ("chat" or "map")
     chats                     { current(), autoTitle(chat, title) }
     setStatus(text)           writes the status line
     clearActivity()           clears the orb's tool diamond and the status line
     stopSpeech(), cancelMic() cut off speech that is playing and a mic take that is open
     renderMessages()          draws the open chat's messages
     invoke(command, args)     talks to the app (here: add_message)
     composer                  { clear() } empties the message box and resets its height
     doc, msgs, world          the page's element maker, the message list's element, the shared orb state ({ mode })
     makeRun({ el, body, save, release })
                               builds the run for the reply box (run-ctl.js); it calls save(msg) with the finished reply and
                               release() when it ends
     channel()                 a new event channel with an onmessage property
     chatAgent({ chatId, messages, onEvent })
                               starts the model run; answers true when the run was stopped, false when it finished
     stop                      { show(), hide() }: Stop in the place of Send while a run is going
     log(text, error)          records a failure
   If something inside a send throws, the chat is given back and the status line says COULD NOT SEND with the reason (before, the
   lock stayed on and every later Send did nothing). */

import { formatMessage, titleSource, buildHistory } from "./attach.js";
import { failureReason, noChatMessage, showSaveFailure } from "./failure.js";

var STATUS_REASON_MAX = 80;

export function createSender(o) {
  /* asks the app to keep a message; a failure (also one thrown at once) is logged and shown in the reply box once there is one */
  function keep(chat, msg, box, what) {
    new Promise(function (resolve) { resolve(o.invoke("add_message", { chatId: chat.id, msg: msg })); }).catch(function (e) {
      o.log("add_message failed", e);
      var el = box();
      if (el) showSaveFailure(o.doc, el, what, e);
    });
  }

  function send(text) {
    text = (text || "").trim();
    if (o.busy() || !o.attach.ready()) return;
    var atts = o.attach.list();
    if (!text && !atts.length) return;
    if (o.view() !== "chat") o.setView("chat");
    var c = o.chats.current();
    if (!c) { o.setStatus(noChatMessage()); return; }
    o.setBusy(true);
    var el = null, run = null;
    function release() { o.setBusy(false); o.stop.hide(); }
    try {
      o.clearActivity(); o.stopSpeech(); o.cancelMic();
      var title = titleSource(text, atts); text = formatMessage(text, atts); o.attach.take();
      o.chats.autoTitle(c, title);
      c.msgs.push({ r: "u", t: text, imgs: atts.filter(function (a) { return a.kind === "image"; }).map(function (a) { return { name: a.name, dataUrl: a.dataUrl }; }) });
      o.renderMessages();
      keep(c, { r: "u", t: text, steps: [], ev: null }, function () { return el; }, "your message");
      o.composer.clear();
      var history = buildHistory(c.msgs);
      el = o.doc.createElement("div"); el.className = "msg bot"; o.msgs.appendChild(el);
      var body = o.doc.createElement("div"); body.className = "md"; el.appendChild(body);
      o.world.mode = "processing"; o.setStatus("THINKING...");
      run = o.makeRun({
        el: el, body: body,
        save: function (msg) {
          c.msgs.push(msg);
          keep(c, { r: "b", t: msg.t, steps: msg.steps, ev: msg.ev }, function () { return el; }, "this reply");
        },
        release: release
      });
      var channel = o.channel();
      channel.onmessage = run.onEvent;
      o.stop.show();
      new Promise(function (resolve) { resolve(o.chatAgent({ chatId: c.id, messages: history, onEvent: channel })); })
        .then(function (wasStopped) { run.complete(wasStopped); })
        .catch(function (err) { run.fail(err); });
    } catch (e) {
      o.log("send failed", e);
      if (run) run.fail(e); /* the run shows the failure in its reply box and gives the chat back */
      else {
        if (el && el.parentNode) el.parentNode.removeChild(el);
        o.world.mode = "idle"; release();
        o.setStatus("COULD NOT SEND: " + failureReason(e).slice(0, STATUS_REASON_MAX));
      }
    }
  }

  return { send: send };
}
