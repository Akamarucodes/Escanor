/* Send flow for the web version (P84c): the browser's copy of the desktop chat_agent command. chatAgent(o) makes one answer and reports it with the events
   the window already understands: {type:"text", text} for each piece as it arrives and {type:"stopped"} when Stop was pressed. It resolves to true when the
   run was stopped and false when it finished; anything else is a rejection whose message is a plain sentence for the person.
     provider, key, workspaceId   the provider in use (web/providers.js), its key and the optional Claude workspace ID
     messages                     the chat so far as { role, content } (src/attach.js buildHistory), the newest last
     callMaster                   the Settings switch (false drops the form of address "master")
     instructions                 optional: how the person asked to be answered (Settings), added to Escanor's own prompt
     prompt                       optional: what the model is told instead of Escanor's own prompt (a chat title)
     onEvent(event)               receives the events
     fetch, signal                the network and the Stop switch (an AbortSignal); fetch defaults to the page's own
   The models of the provider are tried in order: the next one for 429, 5xx, 400 and 404, never for a rejected key (web/chat.js). The next model is also
   asked when a reply ends early or carries an error before any text was given, as in the desktop app; not after a length limit or a safety stop, and not
   when the connection breaks while it is read. A reply that fails part
   way keeps the pieces already given as events; the window saves them marked incomplete. As in the desktop app, nothing is waited for longer than
   SILENCE_MS: the answer's start (then the next model is tried) and each piece of it (waitMs changes the limit). Nothing here has been run against a real provider from a
   browser: scripts/check-web-agent.mjs uses a pretend fetch. */

import { cleanKey, missingKeyMessage } from "./providers.js";
import { buildRequest, modelsFor, trimHistory, hasImage, withoutOldPictures, promptForPersona, promptWithInstructions, WEB_SYSTEM_PROMPT, PICTURES_REFUSAL, HISTORY_BUDGET_BYTES, shouldTryNextModel, describeFailure } from "./chat.js";
import { createStreamReader } from "./stream.js";

function isAbort(e) { return !!e && e.name === "AbortError"; }

/* The longest wait for anything from the provider: before the answer starts and between two pieces of it. The desktop app's read wait (MODEL_WAITS in
   src-tauri/src/backend.rs). It is not a limit on the whole answer. */
export const SILENCE_MS = 60000;
var SILENT = {};
/* readAnswer's answer when the reply was lost before any text and another model is left */
var AGAIN = {};
function within(promise, ms) {
  var timer;
  var late = new Promise(function (_, reject) { timer = setTimeout(function () { reject(SILENT); }, ms); });
  return Promise.race([promise, late]).finally(function () { clearTimeout(timer); });
}

/* Lets the connection go. Never throws. */
function release(reader) {
  try {
    var p = reader.cancel();
    if (p && typeof p.catch === "function") p.catch(function () {});
  } catch (e) { /* nothing to let go */ }
}

export async function chatAgent(o) {
  var signal = o.signal, label = o.provider.label, waitMs = o.waitMs || SILENCE_MS;
  var send = o.fetch || function (url, init) { return globalThis.fetch(url, init); };
  function stopped() { o.onEvent({ type: "stopped" }); return true; }
  function wasStopped() { return !!signal && signal.aborted === true; }

  var messages = withoutOldPictures(o.messages);
  if (hasImage(messages)) throw new Error(PICTURES_REFUSAL);
  var key;
  try { key = cleanKey(o.key); } catch (e) { throw new Error(missingKeyMessage(label, e.message)); }
  if (wasStopped()) return stopped();

  var history = trimHistory(messages, HISTORY_BUDGET_BYTES);
  var prompt = o.prompt || promptWithInstructions(promptForPersona(WEB_SYSTEM_PROMPT, o.callMaster === true), o.instructions);
  var models = modelsFor(o.provider, history);

  for (var i = 0; i < models.length; i++) {
    var model = models[i];
    var request = buildRequest({ provider: o.provider, model: model, history: history, prompt: prompt, key: key, workspaceId: o.workspaceId });
    /* each call has its own switch, so a silent one can be given up without ending the run; Stop still ends it */
    var call = new AbortController();
    if (signal) signal.addEventListener("abort", call.abort.bind(call), { once: true });
    request.init.signal = call.signal;
    var response;
    try {
      response = await within(send(request.url, request.init), waitMs);
    } catch (e) {
      if (wasStopped()) return stopped();
      if (e === SILENT) {
        call.abort();
        if (i < models.length - 1) continue;
        throw new Error(label + " did not answer in time (model " + model + "). Check your internet connection and try again.");
      }
      if (isAbort(e)) return stopped();
      throw new Error("Could not reach " + label + " from this browser (model " + model + "). Check your internet connection. If it is fine, the provider may be refusing calls made from a web page; the browser blocks those without saying why.");
    }
    if (wasStopped()) return stopped();
    if (!response.ok) {
      var text = "";
      try { text = await within(response.text(), waitMs); } catch (e) { text = ""; call.abort(); }
      if (wasStopped()) return stopped();
      /* a provider or a proxy can repeat what was sent to it: the key is taken out before the text is cut and shown */
      var failure = describeFailure(label, model, response.status, text.split(key).join("[key]"));
      if (shouldTryNextModel(response.status) && i < models.length - 1) continue;
      throw new Error(failure);
    }
    var outcome = await readAnswer(o, response, label, key, call, waitMs, i < models.length - 1);
    if (outcome !== AGAIN) return outcome;
    if (wasStopped()) return stopped();
  }
  throw new Error(label + " has no model to try.");
}

/* Reads one streamed answer to its end. Returns true when it was stopped, false when it finished, AGAIN when `more` models are left and this reply was lost
   before any text; otherwise throws a sentence when it did not finish well. */
async function readAnswer(o, response, label, key, call, waitMs, more) {
  var signal = o.signal, reader = createStreamReader(o.provider.id, key), body = response.body.getReader(), any = false;
  function give(pieces) { pieces.forEach(function (t) { any = true; o.onEvent({ type: "text", text: t }); }); }
  try {
    for (;;) {
      var step = await within(body.read(), waitMs);
      if (step.done) break;
      give(reader.push(step.value));
    }
    give(reader.end());
  } catch (e) {
    release(body);
    if (e === SILENT) call.abort();
    if ((signal && signal.aborted === true) || isAbort(e)) { o.onEvent({ type: "stopped" }); return true; }
    if (e === SILENT) throw new Error(label + " stopped answering while its reply was arriving. Try again.");
    throw new Error(label + " stopped sending the answer before it was complete. Try again.");
  }
  var failure = reader.failure(), problem = null;
  if (failure !== null) problem = label + " stopped the answer part way: " + failure;
  else if (reader.cutShort()) problem = label + " cut the answer off at its length limit.";
  else if (reader.blocked()) problem = label + " stopped the answer for safety reasons, so it is not complete.";
  else if (!reader.done()) {
    var also = reader.alsoSent();
    problem = label + " stopped sending the answer before it was complete. Try again." + (also === null ? "" : " The service also sent: " + also);
  }
  else if (!any) problem = label + " sent an answer with no text in it. Try again.";
  if (problem !== null) {
    release(body);
    var lost = !reader.cutShort() && !reader.blocked() && (failure !== null || !reader.done());
    if (more && !any && lost) return AGAIN;
    throw new Error(problem);
  }
  return false;
}
