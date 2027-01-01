/* Sending a message (P115): everything between pressing Send and the start of the run, kept out of main.js so it can be tested.
   createSender(o) returns { send(text, opts), retry(), edit(text) }. send sends nothing while an answer is being made (the status line says why, P252) or a chosen file is still being read,
   and one with nothing to send; it switches to the chat view, finds the open chat (the status line says so when there is none),
   locks the chat, clears the orb and cuts off speech and a mic take, puts the message (typed text and files) in the chat and asks
   the app to keep it, adds the reply box, builds the run and starts chat_agent. Everything it needs comes in as an argument:
     busy(), setBusy(on)       the lock: a chat is busy from Send until the run ends
     live()                    true while Live voice holds that lock
     attach                    the files tray { ready(), list(), take() }
     view(), setView(v)        which view is on screen ("chat" or "map")
     chats                     { current(), autoTitle(chat, title), polishTitle(chat) }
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
                               starts the model run; returns a promise of true when the run was stopped, false when it finished
     stop                      { show(), hide() }: Stop in the place of Send while a run is going
     log(text, error)          records a failure
   retry() and edit(text) (P181) change the end of the open chat: retry asks its last question again, edit puts new typed text
   in that question (pictures and files stay) and then asks it. Both use replace_last, which changes the saved chat in one step.
   A retry takes the earlier answer off the page, but the saved one is replaced only when a new answer arrives; when none does,
   or only half of one in the place of a whole one, the earlier answer is put back. Retry is refused when more than one reply
   follows the question (Live can leave several), so it never deletes more than one answer; replace_last is told how many
   messages the page knows of, and changes nothing when the saved chat holds another number (P195).
     addActions(el, saved)     puts Retry and Edit message under a finished reply; saved: there is a reply in the chat to copy
                               (an error shown in the place of an answer is not one, so it gets no Copy, P199)
   send empties the message box and the files tray; send(text, { keepDraft: true }) leaves both as they are, for text that did
   not come from the box (a suggestion chip, P189): the chosen files belong to what is being typed, not to it (P255).
   If something inside a send throws, the chat is given back and the status line says COULD NOT SEND with the reason (before, the
   lock stayed on and every later Send did nothing). */

import { formatMessage, titleSource, buildHistory, withTypedText } from "./attach.js";
import { failureReason, noChatMessage, showSaveFailure } from "./failure.js";

var STATUS_REASON_MAX = 80;

export function createSender(o) {
  /* asks the app to change the saved chat; a failure (also one thrown at once) is logged and shown in the reply box once there is one */
  function keep(command, args, box, what) {
    ask(command, args).catch(function (e) {
      o.log(command + " failed", e);
      var el = box();
      if (el) showSaveFailure(o.doc, el, what, e);
    });
  }
  function ask(command, args) {
    return new Promise(function (resolve) { resolve(o.invoke(command, args)); });
  }
  function stored(m) { return { r: m.r, t: m.t, steps: m.steps || [], ev: m.ev || null }; }
  /* the message as add_message and replace_last take it, with its pictures when it has any, so they are kept (P204) */
  function withPictures(msg, imgs) { if (imgs && imgs.length) msg.imgs = imgs; return msg; }
  function cut(m) { return !!(m && m.ev && m.ev.cut); }

  /* Locks the chat for one answer. old: the answers a retry took out of it; they come back when nothing took their place. */
  function lock(c) {
    o.setBusy(true);
    var job = { chat: c, el: null, run: null, old: [], saved: false, reason: "" };
    job.release = function () {
      o.setBusy(false);
      if (job.old.length && !job.saved) {
        c.msgs.push.apply(c.msgs, job.old);
        o.renderMessages();
        o.setStatus("NO NEW ANSWER, THE EARLIER ONE IS KEPT" + (job.reason ? ": " + job.reason.slice(0, STATUS_REASON_MAX) : ""));
      } else if (job.el) o.addActions(job.el, job.saved && job.copyable);
      o.stop.hide();
    };
    return job;
  }

  /* runs `work`; a throw inside it gives the chat back and is shown */
  function guard(job, failed, work) {
    try { work(); } catch (e) {
      o.log("send failed", e);
      job.reason = failureReason(e);
      if (job.run) job.run.fail(e); /* the run shows the failure in its reply box and gives the chat back */
      else {
        if (job.el && job.el.parentNode) job.el.parentNode.removeChild(job.el);
        job.el = null;
        o.world.mode = "idle";
        var kept = job.old.length > 0;
        job.release();
        if (!kept) o.setStatus(failed + job.reason.slice(0, STATUS_REASON_MAX));
      }
    }
  }

  /* adds the reply box, builds the run and starts the model on the chat as it is now; `question` is the text of the chat's last
     question when the answer takes the place of an earlier one */
  function answer(job, question) {
    var c = job.chat;
    var history = buildHistory(c.msgs);
    var el = job.el = o.doc.createElement("div"); el.className = "msg bot"; o.msgs.appendChild(el);
    var body = o.doc.createElement("div"); body.className = "md"; el.appendChild(body);
    o.world.mode = "processing"; o.setStatus("THINKING...");
    var run = job.run = o.makeRun({
      el: el, body: body,
      save: function (msg) {
        /* half an answer does not take the place of a whole one */
        if (job.old.length && cut(msg) && !cut(job.old[job.old.length - 1])) return;
        job.saved = true;
        if (!cut(msg)) job.whole = true;
        job.copyable = !!msg.t; /* stopped after a step, a reply is kept with no text (P203) */
        c.msgs.push(msg);
        var args = { chatId: c.id, msg: stored({ r: "b", t: msg.t, steps: msg.steps, ev: msg.ev }) };
        if (job.old.length) keep("replace_last", { chatId: c.id, question: question, msg: args.msg, count: job.count }, function () { return el; }, "this reply");
        else keep("add_message", args, function () { return el; }, "this reply");
      },
      release: job.release
    });
    var channel = o.channel();
    channel.onmessage = run.onEvent;
    o.stop.show();
    o.chatAgent({ chatId: c.id, messages: history, onEvent: channel })
      .then(function (wasStopped) { run.complete(wasStopped); })
      .catch(function (err) { job.reason = failureReason(err); run.fail(err); })
      .then(function () { if (job.whole) o.chats.polishTitle(c); }); /* P219: a short title, once, after the first answer that finished */
  }

  function send(text, opts) {
    text = (text || "").trim();
    if (o.busy() || !o.attach.ready()) return;
    var keepDraft = !!opts && opts.keepDraft === true;
    var atts = keepDraft ? [] : o.attach.list();
    if (!text && !atts.length) return;
    if (o.view() !== "chat") o.setView("chat");
    var c = o.chats.current();
    if (!c) { o.setStatus(noChatMessage()); return; }
    var job = lock(c);
    guard(job, "COULD NOT SEND: ", function () {
      o.clearActivity(); o.stopSpeech(); o.cancelMic();
      var title = titleSource(text, atts); text = formatMessage(text, atts); if (!keepDraft) o.attach.take();
      o.chats.autoTitle(c, title);
      var imgs = atts.filter(function (a) { return a.kind === "image"; }).map(function (a) { return { name: a.name, dataUrl: a.dataUrl }; });
      c.msgs.push({ r: "u", t: text, imgs: imgs });
      o.renderMessages();
      keep("add_message", { chatId: c.id, msg: withPictures({ r: "u", t: text, steps: [], ev: null }, imgs) }, function () { return job.el; }, "your message");
      if (!keepDraft) o.composer.clear();
      answer(job, text);
    });
  }

  /* the open chat and where its last question is, or null when there is nothing to change or an answer is being made */
  function lastQuestion() {
    if (o.busy()) return null;
    var c = o.chats.current();
    if (!c) return null;
    for (var i = c.msgs.length - 1; i >= 0; i--) if (c.msgs[i].r === "u") return { chat: c, at: i, msg: c.msgs[i] };
    return null;
  }

  function retry() {
    var last = lastQuestion();
    if (!last) return;
    if (last.chat.msgs.length - last.at > 2) { o.setStatus("NOT RETRIED: SEVERAL REPLIES FOLLOW THIS QUESTION"); return; }
    var job = lock(last.chat);
    guard(job, "COULD NOT RETRY: ", function () {
      o.clearActivity(); o.stopSpeech(); o.cancelMic();
      job.count = last.chat.msgs.length;
      job.old = last.chat.msgs.splice(last.at + 1);
      o.renderMessages();
      answer(job, last.msg.t);
    });
  }

  function edit(text) {
    var last = lastQuestion();
    if (!last) return;
    var t = withTypedText(last.msg.t, text);
    if (!t) return;
    var c = last.chat, job = lock(c);
    guard(job, "COULD NOT EDIT: ", function () {
      o.clearActivity(); o.stopSpeech(); o.cancelMic();
      ask("replace_last", { chatId: c.id, question: last.msg.t, msg: withPictures({ r: "u", t: t, steps: [], ev: null }, last.msg.imgs), count: c.msgs.length }).then(function () {
        guard(job, "COULD NOT SEND: ", function () {
          c.msgs.splice(last.at, c.msgs.length - last.at, { r: "u", t: t, imgs: last.msg.imgs });
          o.renderMessages();
          answer(job, t);
        });
      }, function (e) {
        o.log("replace_last failed", e);
        o.setBusy(false);
        o.setStatus("COULD NOT EDIT: " + failureReason(e).slice(0, STATUS_REASON_MAX));
      });
    });
  }

  /* Enter while an answer is being made or Live is on (P252): nothing is sent, now or later. The words stay in the box and the status line says why. */
  function sendOrSayWhy(text, opts) {
    if (o.busy() && (String(text || "").trim() || o.attach.list().length)) o.setStatus(o.live() ? "NOT SENT: END LIVE FIRST" : "NOT SENT: WAIT FOR THE ANSWER TO FINISH");
    send(text, opts);
  }

  return { send: sendOrSayWhy, retry: retry, edit: edit };
}
