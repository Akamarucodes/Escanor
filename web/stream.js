/* Reply stream reader for the web version (P84b). A model's answer arrives as server-sent events in network chunks that can end anywhere, even inside a
   character. createStreamReader(providerId, secret) returns a reader for one answer (secret, when given, is the API key: it is replaced by [key] in failure()):
     push(chunk)   takes the next chunk (text, or bytes: a character split between two chunks is put together) and returns the new pieces of text to show
     end()         call it when the connection ends: a last line with no line end is read too; returns any piece that gave
     done()        true once the provider said the answer is complete ([DONE] for Gemini, message_stop for Claude); false means the stream was cut
     cutShort()    true when the provider said the answer hit its length limit (finish_reason length; stop_reason max_tokens or model_context_window_exceeded)
     blocked()     true when the provider said it stopped the answer for safety reasons (finish_reason content_filter, stop_reason refusal)
     failure()     the provider's own error message if one arrived, else null: inside the stream, or as a plain error body in a reply that did not
                   finish (cut to 200 characters)
     alsoSent()    for a reply that did not finish: what arrived that is not part of an event stream, on one line (cut to 200 characters), else null.
                   Call end() first. The key is replaced before anything is cut, as in src-tauri/src/sse.rs
   Gemini is read in the OpenAI-compatible chunk shape, as src-tauri/src/sse.rs openai_text_delta reads it: a chunk flagged as a thought is not shown, and
   only what follows a closing thought tag is. Claude is read in Anthropic's native stream: only text pieces are shown. There are no tool calls here.
   Broken data lines, comment lines and events this reader does not know are skipped without a throw. scripts/check-web-stream.mjs tests every case. */

import { providerById } from "./providers.js";

var ERROR_CHARS = 200;
/* what is said for an error that came with no message, the desktop app's words (src-tauri/src/sse.rs) */
var NO_MESSAGE = "the service reported an error";
/* how much of what is not an event stream is kept */
var UNREAD_CHARS = 4096;
/* the other lines an event stream may hold */
var BOOKKEEPING = [":", "event:", "id:", "retry:"];

function isObject(v) { return typeof v === "object" && v !== null && !Array.isArray(v); }

/* The error.message of a chunk or a body, else null. Gemini also sends the error inside a list. */
function errorMessage(value) {
  var holder = Array.isArray(value) ? value[0] : value;
  return isObject(holder) && isObject(holder.error) && typeof holder.error.message === "string" ? holder.error.message : null;
}

/* True when a piece of the stream carries an error at all, with or without a message. */
function hasError(value) {
  var holder = Array.isArray(value) ? value[0] : value;
  return isObject(holder) && holder.error !== undefined && holder.error !== null;
}

function cut(message) {
  var all = Array.from(String(message).trim());
  return all.length > ERROR_CHARS ? all.slice(0, ERROR_CHARS).join("") + "..." : all.join("");
}

export function createStreamReader(providerId, secret) {
  var kind = providerById(providerId).id;
  var decoder = new TextDecoder();
  var buffer = "", finished = false, cutShort = false, blocked = false, failure = null, unread = "";
  /* the key goes before any cut, so that no half of it is left at the end */
  function redact(text) { return secret ? text.split(secret).join("[key]") : text; }
  function shown(message) { return cut(redact(message)); }
  function reported(message) { return message === null || message.trim() === "" ? NO_MESSAGE : shown(message); }

  function keepUnread(text) {
    if (text.trim() === "" || BOOKKEEPING.some(function (start) { return text.indexOf(start) === 0; })) return;
    if (unread.length < UNREAD_CHARS) unread += redact(text).slice(0, UNREAD_CHARS - unread.length) + "\n";
  }

  /* an error body that is not on a data line counts only when the reply did not end in any other way */
  function unreadError() {
    if (finished || cutShort || blocked) return null;
    var body;
    try { body = JSON.parse(unread); } catch (e) { return null; }
    var message = errorMessage(body);
    return message === null || message.trim() === "" ? null : shown(message);
  }

  function geminiEvent(event, out) {
    var choice = Array.isArray(event.choices) ? event.choices[0] : undefined;
    if (!isObject(choice)) return;
    if (choice.finish_reason === "length") cutShort = true;
    if (choice.finish_reason === "content_filter") blocked = true;
    var delta = choice.delta;
    if (!isObject(delta) || typeof delta.content !== "string") return;
    var thought = isObject(delta.extra_content) && isObject(delta.extra_content.google) && delta.extra_content.google.thought === true;
    if (thought) return;
    var text = delta.content, close = text.indexOf("</thought>");
    if (close !== -1) text = text.slice(close + "</thought>".length);
    if (text !== "") out.push(text);
  }

  function claudeEvent(event, out) {
    if (event.type === "content_block_delta") {
      if (isObject(event.delta) && event.delta.type === "text_delta" && typeof event.delta.text === "string" && event.delta.text !== "") out.push(event.delta.text);
    } else if (event.type === "message_delta") {
      var why = isObject(event.delta) ? event.delta.stop_reason : null;
      if (why === "max_tokens" || why === "model_context_window_exceeded") cutShort = true;
      if (why === "refusal") blocked = true;
    } else if (event.type === "message_stop") {
      finished = true;
    } else if (event.type === "error") {
      failure = reported(errorMessage(event));
    }
  }

  function line(text, out) {
    if (text.indexOf("data:") !== 0) { keepUnread(text); return; }
    var json = text.slice(5).trim();
    if (json === "") return;
    if (json === "[DONE]") { if (kind === "gemini") finished = true; return; }
    var event;
    try { event = JSON.parse(json); } catch (e) { return; }
    /* Claude's own error events are read below; a list is how Gemini can wrap one */
    if (hasError(event) && (kind === "gemini" || Array.isArray(event))) failure = reported(errorMessage(event));
    if (!isObject(event)) return;
    if (kind === "gemini") geminiEvent(event, out); else claudeEvent(event, out);
  }

  function readLines(out, last) {
    var parts = buffer.split("\n");
    buffer = last ? "" : parts.pop();
    if (last && parts.length && parts[parts.length - 1] === "") parts.pop();
    parts.forEach(function (p) { line(p.charAt(p.length - 1) === "\r" ? p.slice(0, -1) : p, out); });
  }

  return {
    push: function (chunk) {
      buffer += typeof chunk === "string" ? chunk : decoder.decode(chunk, { stream: true });
      var out = [];
      readLines(out, false);
      return out;
    },
    end: function () {
      buffer += decoder.decode();
      var out = [];
      readLines(out, true);
      return out;
    },
    done: function () { return finished; },
    cutShort: function () { return cutShort; },
    blocked: function () { return blocked; },
    failure: function () { return failure !== null ? failure : unreadError(); },
    alsoSent: function () {
      var said = unread.replace(/\s+/g, " ").trim();
      return said === "" ? null : cut(said);
    }
  };
}
