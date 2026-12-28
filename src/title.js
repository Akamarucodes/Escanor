/* Chat titles (P219). A chat is named twice: at once from its first message, with the polite words before the request taken off (draftTitle), and after the
   first reply with a short title a model suggests (cleanTitle checks what it said; an answer instead of a title is refused). No imports, so it can be
   tested alone. */

export const TITLE_TEXT_CHARS = 400; /* what is sent for a title: under the length that counts as a hard task */
var DRAFT_MAX = 30, SUGGESTED_MAX = 40, REFUSE_CHARS = 60, REFUSE_WORDS = 8;

/* cut at a space when there is one in the second half, so a word is not split */
function cut(text, max) {
  if (text.length <= max) return text;
  var head = text.slice(0, max + 1), space = head.lastIndexOf(" ");
  return (space >= max / 2 ? head.slice(0, space) : text.slice(0, max)) + "…";
}

function visible(line) { return line.replace(/\s+/g, " ").replace(/[\p{Cc}\p{Cf}]/gu, "").trim(); }
function firstLine(text) { return String(text).split("\n").map(visible).filter(Boolean)[0] || ""; }

var BEFORE_REQUEST = [
  /^(hey|hi|hello|ok|okay|so|escanor)[,!.:]\s*/i,
  /^(please|pls)[,]?\s+/i,
  /^(can|could|would|will) (you|u) (please |pls )?/i,
  /^(i want|i need|i would like|i'd like) (you |u )?to\s+/i,
  /^(help me( to)?)\s+(?=\S+\s)/i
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
