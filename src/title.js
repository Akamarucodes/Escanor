/* Chat titles (P219). A chat is named twice: at once from its first message, with the polite words before the request taken off (draftTitle), and after the
   first reply with a short title a model suggests (cleanTitle checks what it said; an answer instead of a title is refused). No imports, so it can be
   tested alone. */

export const TITLE_TEXT_CHARS = 400; /* what is sent for a title: under the length that counts as a hard task */
var DRAFT_MAX = 30, SUGGESTED_MAX = 40, REFUSE_CHARS = 60, REFUSE_WORDS = 8;

/* the first `max` characters; counted as characters, so that an emoji is never cut in half */
export function firstChars(text, max) { return Array.from(String(text)).slice(0, max).join(""); }

/* cut at a space when there is one in the second half, so a word is not split */
function cut(text, max) {
  var head = firstChars(text, max + 1);
  if (head === text && Array.from(text).length <= max) return text;
  var space = head.lastIndexOf(" ");
  return (space >= max / 2 ? head.slice(0, space) : firstChars(text, max)) + "…";
}

/* hidden characters are taken out, but not the two joiners (U+200C, U+200D) that Persian, Hindi and emoji are written with; those are only
   dropped at the ends, where they join nothing */
function visible(line) {
  return line.replace(/\s+/g, " ").replace(/(?![\u200C\u200D])[\p{Cc}\p{Cf}]/gu, "").replace(/^[\s\u200C\u200D]+|[\s\u200C\u200D]+$/g, "");
}
function firstLine(text) { return String(text).split("\n").map(visible).filter(Boolean)[0] || ""; }

var BEFORE_REQUEST = [
  /^(hey|hi|hello|ok|okay|so|escanor)(?:[,!:]\s*|\.\s+)/i, /* a full stop needs a space after it: "hello.c" is a file */
  /^(please|pls)[,]?\s+/i,
  /^(can|could|would|will) (you|u) (please |pls )?/i,
  /^(i want|i need|i would like|i'd like) (you|u) to\s+/i, /* without "you" it is about the person: "I need to talk" */
  /^(help me( to)?)\s+(?!(with|out|on|in|at|for|about)\b)(?=\S+\s)/i
];

export function draftTitle(text) {
  var line = firstLine(text), rest = line, before;
  do {
    before = rest;
    BEFORE_REQUEST.forEach(function (words) { rest = rest.replace(words, ""); });
  } while (rest !== before);
  rest = rest.replace(/[\s.!?,:;]+$/, "") || line;
  /* a plain word before a space is raised; a file name or a single word keeps its letters */
  rest = rest.replace(/^[a-z]+(?=\s)/, function (word) { return word.charAt(0).toUpperCase() + word.slice(1); });
  return cut(rest, DRAFT_MAX);
}

export function cleanTitle(raw) {
  if (typeof raw !== "string") return "";
  var title = firstLine(raw).replace(/^#+\s*/, "").replace(/\*\*|`/g, "").replace(/^title\s*:\s*/i, ""), before;
  do {
    before = title;
    title = title.replace(/^["'“”‘’*\s]+|["'“”‘’*\s]+$/g, "").replace(/[.!:;,]+$/, "");
  } while (title !== before);
  if (title.length > REFUSE_CHARS || title.split(" ").length > REFUSE_WORDS) return "";
  return cut(title, SUGGESTED_MAX);
}

/* P223: greetings, thanks and one word noises name nothing, so a chat waits for a message that does */
export const SHORT_CHAT = "Short chat";
var NOISE = "(?:hi+|hey+|hello+|helo|hlo|yo|hola|namaste|ok|okay|hm+|test|testing|thanks|thank you|bye|good (?:morning|afternoon|evening|night)|how are you|what|whats up|what's up|whay|sup|qu[eé]|escanor|there|bro|sir)";
var SMALL_TALK = new RegExp("^" + NOISE + "(?: " + NOISE + ")*$");

export function isSmallTalk(text) {
  var words = String(text).toLowerCase().replace(/[^\p{L}\p{M}\p{N}']+/gu, " ").replace(/(^| )'+|'+(?= |$)/g, "$1").replace(/ +/g, " ").trim();
  return SMALL_TALK.test(words);
}

/* The new name for a chat whose name the app made from its first message, the old way (cut at 30 characters) or with draftTitle: from the first message
   that says something, or "Short chat". "" when the name stays: it is already right, or it is not one the app made from that message. */
export function tidyTitle(title, asked) {
  if (!asked.length) return "";
  var first = asked[0], oldCut = first.length > DRAFT_MAX ? first.slice(0, DRAFT_MAX) + "…" : first;
  if (title !== oldCut && title !== draftTitle(first)) return "";
  var real = asked.filter(function (t) { return firstLine(t) && !isSmallTalk(t); })[0];
  var next = real ? draftTitle(real) : SHORT_CHAT;
  return next === title ? "" : next;
}

/* one line of a name typed by hand */
export function oneLine(text) { return visible(String(text)); }
