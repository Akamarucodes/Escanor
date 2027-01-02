/* Shim for the web version (P85a). The window code (src/main.js and its controllers) was written for the desktop app: it talks to the app through
   window.__TAURI__.core.invoke(command, args) and new window.__TAURI__.core.Channel(). In the browser there is no app, so createShim({ store, fetch })
   answers the same commands:
   - chats, tabs, settings and keys come from the browser store (web/store.js), in the shapes the desktop commands give;
   - chat_agent runs chatAgent (web/agent.js) with the provider, key, workspace ID and master switch the store holds, and sends its events to the channel;
   - save_chat_text downloads the Markdown the window made, with createShim's download(name, text);
   - stop_run stops that answer; there is never an Allow card waiting, so approve_tool and revoke_always_grant answer false;
   - what only the desktop app can do (speaking, recording, voice setup, Live voice, blocking tools, deleting analyses) is refused with the command named.
   Every answer is a promise, and a failure is a rejection with the message as text, as the desktop commands give it (Rust's Err(String)); invoke never
   throws at once. Nothing here touches a real provider: scripts/check-web-shim.mjs uses a pretend fetch. installShim never replaces a real __TAURI__. */

import { chatAgent } from "./agent.js";
import { providerById } from "./providers.js";
import { TITLE_PROMPT } from "./chat.js";
import { withPictures } from "./backup.js";

function unavailable(name) { return name + " is not available in the browser version of Escanor."; }

function text(e) {
  if (typeof e === "string") return e;
  if (e && typeof e.message === "string" && e.message !== "") return e.message;
  return String(e);
}

function Channel() { this.onmessage = function () {}; }

export function createShim(o) {
  var store = o.store, running = null;
  /* For two tabs of the page (p149c): the messages this tab has seen in each chat (a list of its own, P191), and the chat its writes moved to when the
     store had to keep them apart (the window code goes on using the old number). Both start again at load_state. */
  var seen = new Map(), moved = new Map();
  function real(id) { return moved.has(id) ? moved.get(id) : id; }
  function noteMove(asked, from, to) {
    if (to === from) return;
    moved.set(asked, to);
    if (seen.has(from)) seen.set(to, seen.get(from).slice());
  }
  function asSaved(m) { return withPictures({ r: m.r, t: m.t, steps: m.steps.slice(), ev: m.ev === undefined ? null : m.ev }, m); }

  function refused(name) { return function () { throw unavailable(name); }; }

  function chatAgentCommand(a) {
    var channel = a.onEvent;
    if (typeof channel !== "object" || channel === null) throw "chat_agent needs an event channel.";
    if (!Array.isArray(a.messages)) throw "chat_agent needs the messages of the chat.";
    if (running !== null) throw "An answer is already being made.";
    var providerId = store.selectedProviderId();
    var inputs = { provider: providerById(providerId), key: store.loadKey(providerId), workspaceId: store.workspaceIdFor(providerId), callMaster: store.getCallMaster(), instructions: store.getInstructions() };
    var control = new AbortController();
    running = control;
    return chatAgent({
      provider: inputs.provider, key: inputs.key, workspaceId: inputs.workspaceId, callMaster: inputs.callMaster, instructions: inputs.instructions, messages: a.messages,
      onEvent: function (event) { if (typeof channel.onmessage === "function") channel.onmessage(event); },
      fetch: o.fetch, signal: control.signal
    }).then(function (stopped) { running = null; return stopped; }, function (e) { running = null; throw e; });
  }

  /* A short title for a chat (P219): one request of its own, so it neither blocks an answer nor is ended by Stop. */
  function suggestTitle(a) {
    var providerId = store.selectedProviderId(), said = "";
    return chatAgent({
      provider: providerById(providerId), key: store.loadKey(providerId), workspaceId: store.workspaceIdFor(providerId), prompt: TITLE_PROMPT,
      messages: [{ role: "user", content: Array.from(String(a.text)).slice(0, 400).join("") }],
      onEvent: function (event) { if (event.type === "text") said += event.text; },
      fetch: o.fetch
    }).then(function () { return said; });
  }

  /* One chat as a Markdown file (p251): the window makes the text; here it is downloaded, unless it holds a saved key. */
  function saveChatText(a) {
    if (typeof o.download !== "function") throw unavailable("save_chat_text");
    if (typeof a.text !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(String(a.date))) throw "save_chat_text needs a date and the text.";
    if (store.holdsKey(a.text)) throw "This chat contains the API key you saved, so it was not put into a file.";
    var name = "escanor-chat-" + a.date + ".md";
    o.download(name, a.text);
    return { download: name };
  }

  var handlers = {
    save_chat_text: saveChatText,
    load_state: function () {
      var state = store.loadState();
      moved.clear();
      seen = new Map(state.chats.map(function (c) { return [c.id, c.msgs.slice()]; }));
      return state;
    },
    create_chat: function (a) { var id = store.createChat(a.title); seen.set(id, []); return id; },
    /* P233: a name the person typed is for the chat on their screen: that chat is renamed. A name the page made itself keeps to what this tab has seen (p149c). */
    rename_chat: function (a) {
      var from = real(a.id);
      noteMove(a.id, from, store.renameChat(from, a.title, a.byHand === true ? undefined : seen.get(from)));
    },
    add_message: function (a) {
      var from = real(a.chatId), to = store.addMessage(from, a.msg, seen.get(from));
      noteMove(a.chatId, from, to);
      if (seen.has(to)) seen.get(to).push(asSaved(a.msg));
    },
    replace_last: function (a) {
      var from = real(a.chatId), done = store.replaceLast(from, a.question, a.msg, seen.get(from), a.count);
      noteMove(a.chatId, from, done.id);
      var list = seen.get(done.id);
      if (!list) return;
      list.length = done.count - 1;
      list.push(asSaved(a.msg));
    },
    delete_chat: function (a) {
      var id = real(a.id), found = store.deleteChat(id, seen.get(id));
      moved.delete(a.id);
      return found;
    },
    set_tabs: function (a) { store.setTabs(Array.isArray(a.open) ? a.open.map(real) : a.open, real(a.active)); },
    get_instructions: function () { return store.getInstructions(); },
    set_instructions: function (a) { store.setInstructions(a.text); },
    list_memories: function () { return []; },
    delete_memory: refused("delete_memory"),
    get_call_master: function () { return store.getCallMaster(); },
    set_call_master: function (a) { store.setCallMaster(a.on); },
    list_providers: function () { return store.listProviders(); },
    set_provider_choice: function (a) { store.setProvider(a.id); },
    get_workspace_id: function () { return store.getWorkspace(); },
    set_workspace_id: function (a) { store.setWorkspaceId(a.value); },
    api_key_status: function () { return store.keyStatus(); },
    save_api_key: function (a) { store.saveSelectedKey(a.key); },
    remove_api_key: function () { store.removeSelectedKey(); },
    load_analyses: function () { return store.listAnalyses(); },
    load_actions: function () { return store.listActions(); },
    load_permissions: function () { return { grants: [], tools: [] }; },
    revoke_always_grant: function () { return false; },
    approve_tool: function () { return false; },
    set_tool_blocked: refused("set_tool_blocked"),
    delete_analysis: refused("delete_analysis"),
    list_voices: function () { return []; },
    voice_setup_status: function () { return { complete: false, parts: [] }; },
    stop_speaking: function () { return null; },
    speak: refused("speak"),
    synthesize_chunk: refused("synthesize_chunk"),
    play_chunk: refused("play_chunk"),
    transcribe_audio: refused("transcribe_audio"),
    run_voice_setup: refused("run_voice_setup"),
    set_voice_choice: refused("set_voice_choice"),
    live_start: refused("live_start"),
    live_audio: refused("live_audio"),
    live_audio_end: refused("live_audio_end"),
    live_stop: refused("live_stop"),
    stop_run: function () {
      if (running === null) return false;
      running.abort();
      return true;
    },
    chat_agent: chatAgentCommand,
    suggest_title: suggestTitle
  };

  function invoke(command, args) {
    return new Promise(function (resolve) {
      if (typeof command !== "string" || !Object.prototype.hasOwnProperty.call(handlers, command)) throw "unknown command: " + Array.from(String(command)).slice(0, 40).join("");
      resolve(handlers[command](args === undefined || args === null ? {} : args));
    }).catch(function (e) { throw text(e); });
  }

  return { core: { invoke: invoke, Channel: Channel } };
}

/* Puts the shim where the window code looks for the app. A real __TAURI__ (the desktop app) is never replaced: false then, true when installed. */
export function installShim(win, shim) {
  if (win.__TAURI__ !== undefined && win.__TAURI__ !== null) return false;
  win.__TAURI__ = { core: shim.core };
  return true;
}
