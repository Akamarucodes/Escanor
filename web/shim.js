/* Shim for the web version (P85a). The window code (src/main.js and its controllers) was written for the desktop app: it talks to the app through
   window.__TAURI__.core.invoke(command, args) and new window.__TAURI__.core.Channel(). In the browser there is no app, so createShim({ store, fetch })
   answers the same commands:
   - chats, tabs, settings and keys come from the browser store (web/store.js), in the shapes the desktop commands give;
   - chat_agent runs chatAgent (web/agent.js) with the provider, key, workspace ID and master switch the store holds, and sends its events to the channel;
   - stop_run stops that answer; there is never an Allow card waiting, so approve_tool and revoke_always_grant answer false;
   - what only the desktop app can do (speaking, recording, voice setup, Live voice, blocking tools, deleting analyses) is refused with the command named.
   Every answer is a promise, and a failure is a rejection with the message as text, as the desktop commands give it (Rust's Err(String)); invoke never
   throws at once. Nothing here touches a real provider: scripts/check-web-shim.mjs uses a pretend fetch. installShim never replaces a real __TAURI__. */

import { chatAgent } from "./agent.js";
import { providerById } from "./providers.js";

function unavailable(name) { return name + " is not available in the browser version of Escanor."; }

function text(e) {
  if (typeof e === "string") return e;
  if (e && typeof e.message === "string" && e.message !== "") return e.message;
  return String(e);
}

function Channel() { this.onmessage = function () {}; }

export function createShim(o) {
  var store = o.store, running = null;

  function refused(name) { return function () { throw unavailable(name); }; }

  function chatAgentCommand(a) {
    var channel = a.onEvent;
    if (typeof channel !== "object" || channel === null) throw "chat_agent needs an event channel.";
    if (!Array.isArray(a.messages)) throw "chat_agent needs the messages of the chat.";
    if (running !== null) throw "An answer is already being made.";
    var providerId = store.selectedProviderId();
    var inputs = { provider: providerById(providerId), key: store.loadKey(providerId), workspaceId: store.workspaceIdFor(providerId), callMaster: store.getCallMaster() };
    var control = new AbortController();
    running = control;
    return chatAgent({
      provider: inputs.provider, key: inputs.key, workspaceId: inputs.workspaceId, callMaster: inputs.callMaster, messages: a.messages,
      onEvent: function (event) { if (typeof channel.onmessage === "function") channel.onmessage(event); },
      fetch: o.fetch, signal: control.signal
    }).then(function (stopped) { running = null; return stopped; }, function (e) { running = null; throw e; });
  }

  var handlers = {
    load_state: function () { return store.loadState(); },
    create_chat: function (a) { return store.createChat(a.title); },
    rename_chat: function (a) { store.renameChat(a.id, a.title); },
    add_message: function (a) { store.addMessage(a.chatId, a.msg); },
    delete_chat: function (a) { return store.deleteChat(a.id); },
    set_tabs: function (a) { store.setTabs(a.open, a.active); },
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
    chat_agent: chatAgentCommand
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
