/* Live voice lines in the chat (P123c): what was said in a Live conversation, and what Escanor answered, is put into the chat as
   ordinary messages, kept out of main.js so it can be tested. createLiveChat(o) returns { add(chatId, msg) }. add puts
   { r: "u" | "b", t } at the end of that chat's list (a user message with no pictures, a reply with no steps or evidence), redraws the
   list when that chat is on screen and asks the app to keep it (add_message). It returns false when there is no such chat.
   A save that fails is logged and shown on the status line; the line stays in the chat. What it needs:
     o.chats { state() -> { chats }, current() }   the chat list controller
     o.invoke(command, args)   talks to the app          o.render()   redraws the open chat's messages
     o.setStatus(text)         writes the status line    o.log(text, error)   records a failure */

import { failureReason } from "./failure.js";

var STATUS_REASON_MAX = 80;

export function createLiveChat(o) {
  function failed(e) {
    o.log("add_message failed", e);
    o.setStatus("COULD NOT SAVE WHAT WAS SAID: " + failureReason(e).slice(0, STATUS_REASON_MAX));
  }
  return {
    add: function (chatId, msg) {
      var chat = o.chats.state().chats.filter(function (c) { return c.id === chatId; })[0];
      if (!chat) return false;
      chat.msgs.push({ r: msg.r, t: msg.t, imgs: [], steps: [], ev: null });
      if (o.chats.current() === chat) o.render();
      try { Promise.resolve(o.invoke("add_message", { chatId: chatId, msg: { r: msg.r, t: msg.t, steps: [], ev: null } })).catch(failed); } catch (e) { failed(e); }
      return true;
    }
  };
}
