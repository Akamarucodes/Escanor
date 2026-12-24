/* Send flow for the web version (P84c): the browser's copy of the desktop chat_agent command. chatAgent(o) makes one answer and reports it with the events
   the window already understands: {type:"text", text} for each piece as it arrives and {type:"stopped"} when Stop was pressed. It resolves to true when the
   run was stopped and false when it finished; anything else is a rejection whose message is a plain sentence for the person.
     provider, key, workspaceId   the provider in use (web/providers.js), its key and the optional Claude workspace ID
     messages                     the chat so far as { role, content } (src/attach.js buildHistory), the newest last
     callMaster                   the Settings switch (false drops the form of address "master")
     onEvent(event)               receives the events
     fetch, signal                the network and the Stop switch (an AbortSignal); fetch defaults to the page's own
   The models of the provider are tried in order: the next one for 429, 5xx, 400 and 404, never for a rejected key (web/chat.js). A reply that fails part
   way keeps the pieces already given as events; the window saves them marked incomplete. Nothing here has been run against a real provider from a
   browser: scripts/check-web-agent.mjs uses a pretend fetch. */

import { cleanKey, missingKeyMessage } from "./providers.js";
import { buildRequest, modelsFor, trimHistory, hasImage, promptForPersona, WEB_SYSTEM_PROMPT, PICTURES_REFUSAL, HISTORY_BUDGET_BYTES, shouldTryNextModel, describeFailure } from "./chat.js";
import { createStreamReader } from "./stream.js";

function isAbort(e) { return !!e && e.name === "AbortError"; }

/* Lets the connection go. Never throws. */
function release(reader) {
  try {
    var p = reader.cancel();
    if (p && typeof p.catch === "function") p.catch(function () {});
  } catch (e) { /* nothing to let go */ }
}

export async function chatAgent(o) {
  var signal = o.signal, label = o.provider.label;
  var send = o.fetch || function (url, init) { return globalThis.fetch(url, init); };
  function stopped() { o.onEvent({ type: "stopped" }); return true; }
  function wasStopped() { return !!signal && signal.aborted === true; }

  if (hasImage(o.messages)) throw new Error(PICTURES_REFUSAL);
  var key;
  try { key = cleanKey(o.key); } catch (e) { throw new Error(missingKeyMessage(label, e.message)); }
  if (wasStopped()) return stopped();

  var history = trimHistory(o.messages, HISTORY_BUDGET_BYTES);
  var prompt = promptForPersona(WEB_SYSTEM_PROMPT, o.callMaster === true);
  var models = modelsFor(o.provider, history);

  for (var i = 0; i < models.length; i++) {
    var model = models[i];
    var request = buildRequest({ provider: o.provider, model: model, history: history, prompt: prompt, key: key, workspaceId: o.workspaceId });
    request.init.signal = signal;
    var response;
    try {
      response = await send(request.url, request.init);
    } catch (e) {
      if (isAbort(e) || wasStopped()) return stopped();
      throw new Error("Could not reach " + label + " from this browser (model " + model + "). Check your internet connection. If it is fine, the provider may be refusing calls made from a web page; the browser blocks those without saying why.");
    }
    if (wasStopped()) return stopped();
    if (!response.ok) {
      var text = "";
      try { text = await response.text(); } catch (e) { text = ""; }
      if (wasStopped()) return stopped();
      /* a provider or a proxy can repeat what was sent to it: the key is taken out before the text is cut and shown */
      var failure = describeFailure(label, model, response.status, text.split(key).join("[key]"));
      if (shouldTryNextModel(response.status) && i < models.length - 1) continue;
      throw new Error(failure);
    }
    return readAnswer(o, response, label, key);
  }
  throw new Error(label + " has no model to try.");
}

/* Reads one streamed answer to its end. Returns true when it was stopped, false when it finished; throws a sentence when it did not finish well. */
async function readAnswer(o, response, label, key) {
  var signal = o.signal, reader = createStreamReader(o.provider.id, key), body = response.body.getReader(), any = false;
  function give(pieces) { pieces.forEach(function (t) { any = true; o.onEvent({ type: "text", text: t }); }); }
  try {
    for (;;) {
      var step = await body.read();
      if (step.done) break;
      give(reader.push(step.value));
    }
    give(reader.end());
  } catch (e) {
    release(body);
    if (isAbort(e) || (signal && signal.aborted === true)) { o.onEvent({ type: "stopped" }); return true; }
    throw new Error(label + " stopped sending the answer before it was complete. Try again.");
  }
  var failure = reader.failure(), problem = null;
  if (failure !== null) problem = label + " stopped the answer part way: " + failure;
  else if (reader.cutShort()) problem = label + " cut the answer off at its length limit.";
  else if (reader.blocked()) problem = label + " stopped the answer for safety reasons, so it is not complete.";
  else if (!reader.done()) problem = label + " stopped sending the answer before it was complete. Try again.";
  else if (!any) problem = label + " sent an answer with no text in it. Try again.";
  if (problem !== null) { release(body); throw new Error(problem); }
  return false;
}
