/* Sentence splitter (P121): a reply arrives in pieces, and it is handed to the voice sentence by sentence while it is still
   arriving. createSpeechSplitter() returns { push(text), flush() }, both answering the list of chunks that are now ready:
     - a chunk ends after . ! or ? followed by a space or a line break, or at a line break, once it is long enough (25
       characters for the first one, so speech starts soon, 60 after that), and never after a common abbreviation or the
       number of a list item;
     - text with no such place is cut at a space at 280 characters;
     - code blocks are not spoken: one short note takes their place;
     - a table row (a pipe at both ends, or a line starting with a pipe in a table: P258) is handed on as its cells with commas between them, and the rule line under the
       heading is left out. It is done here because a later piece of a long table arrives without that rule line, so the
       app could no longer tell that its pipes were a table's (P260);
     - at most 1200 characters are handed out for one reply, or options.limit when one is given (P207: a reply read on
       request is read whole).
   flush() hands out what is left. What a chunk says is cleaned up (markdown, links) by the app when the audio is made. */

import { splitRow } from "./markdown.js";

var FIRST_MIN = 25, NEXT_MIN = 60, MAX = 280, TOTAL = 1200;
var CODE_NOTE = "The code is shown on screen.\n";
/* the full stop of these is not the end of a sentence */
var SHORT_WORD = /(^|[\s("'*_])(e\.g|i\.e|[Ee]tc|vs|Dr|Mr|Mrs|Ms|Prof|St|No)\.$/;
var LIST_NUMBER = /(^|\n)[ \t]*\d+\.$/;
var SENTENCE_END = /[.!?][)\]"'*_`]*$/;

/* what may stand before a fence or a table row: spaces and quote marks. Inside code that is not quoted, ">" is code. */
var MARKS = /^[ \t>]*/;
var SPACES = /^[ \t]*/;
var TICKS = /^`*/;
var MAY_BE_RULE = /^[ \t>|:\r-]*$/;
var RULE_ROW = /^\|[ \t|:]*-[ \t|:-]*$/; /* "|---|:--" : nothing but what a rule line is made of */
var RULE_CELL = /^:?-+:?$/;

/* Whether the line under a heading is the rule that makes the two a table, as the screen decides it (src/markdown.js). */
function isRuleUnder(under, heading) {
  var rule = under.replace(MARKS, "");
  var cells = rule.indexOf("|") < 0 ? [] : splitRow(rule);
  return cells.length > 0 && cells.every(function (c) { return RULE_CELL.test(c); }) && cells.length === splitRow(heading).length;
}

/* A table row as it is said, or "" for the rule line. "\|" and a pipe inside code belong to their cell. */
function rowWords(line) {
  var cells = splitRow(line).filter(Boolean);
  if (cells.every(function (c) { return RULE_CELL.test(c); })) return "";
  var said = cells.join(", ");
  return said + (/[.!?:;,][)\]"'*_`]*$/.test(said) ? "" : ".") + "\n";
}

export function createSpeechSplitter(options) {
  var limit = options && options.limit ? options.limit : TOTAL;
  var pending = "";           /* arrived, not looked at yet */
  var text = "";              /* looked at, not handed out yet */
  var out = [], handed = 0, full = false;
  var lineStart = true, skipLine = false;
  var fence = 0, quotedFence = false; /* the backticks that opened the code we are in (0 outside), and whether in a quote */
  var inTable = false;                /* a rule line has been seen: a line starting with a pipe is a row */

  /* hands out the first n characters that are waiting */
  function emit(n) {
    var piece = text.slice(0, n).trim();
    text = text.slice(n).replace(/^\s+/, "");
    if (!piece || full) return;
    if (handed + piece.length > limit) { full = true; return; }
    handed += piece.length;
    out.push(piece);
  }

  function endsHere(ch) {
    if (text.trim().length < (handed ? NEXT_MIN : FIRST_MIN)) return false;
    if (ch === "\n") return true;
    var before = text.slice(0, -1);
    return SENTENCE_END.test(before) && !SHORT_WORD.test(before) && !LIST_NUMBER.test(before);
  }

  function add(ch) {
    text += ch;
    if (/\s/.test(ch) && endsHere(ch)) { emit(text.length); return; }
    /* too long: cut at the last space, else right here (but not between the two halves of an emoji) */
    if (text.length >= MAX && !/[\uD800-\uDBFF]$/.test(text)) {
      var space = Math.max(text.lastIndexOf(" "), text.lastIndexOf("\n"));
      emit(space > 0 ? space : text.length);
    }
  }

  function say(words) { for (var k = 0; k < words.length; k++) add(words[k]); }

  /* where the line that holds position `from` ends; -1 while its line break has not arrived */
  function lineEnd(from) { return pending.indexOf("\n", from); }

  /* Looks at the start of a line, at pending[i]. Answers where to go on from, or -1 to wait for more text. `all` says nothing
     more is coming for now, so what is there is all there is of the line. */
  function startLine(i, all) {
    var rest = pending.slice(i);
    var marks = (fence && !quotedFence ? SPACES : MARKS).exec(rest)[0];
    var ticks = TICKS.exec(rest.slice(marks.length))[0].length;
    var after = i + marks.length + ticks;
    if (!all && after === pending.length) return -1; /* it may still become a fence or a table row */
    if (fence && quotedFence && marks.indexOf(">") < 0) fence = 0; /* code in a quote ends with the quote */

    if (ticks >= 3) {
      var end = lineEnd(after);
      var tail = pending.slice(after, end < 0 ? pending.length : end);
      if (tail.indexOf("`") < 0) { /* with another backtick on the line it is text */
        if (end < 0 && !all) return -1;
        if (!fence) {
          fence = ticks; quotedFence = marks.indexOf(">") >= 0; inTable = false;
          say(CODE_NOTE);
        } else if (ticks >= fence && !tail.trim()) {
          fence = 0;
        }
        return end < 0 ? pending.length : end + 1;
      }
    }
    if (fence) { skipLine = true; lineStart = false; return i; }
    if (pending[i + marks.length] === "|") return pipeLine(i, marks, all);
    inTable = false;
    lineStart = false;
    return i;
  }

  /* a line that starts with a pipe: a table row is turned into words as a whole line */
  function pipeLine(i, marks, all) {
    var end = lineEnd(i);
    if (end < 0 && !all) return -1;
    var next = end < 0 ? pending.length : end + 1;
    var row = pending.slice(i + marks.length, end < 0 ? pending.length : end).trim();
    var closed = row.length > 1 && row[row.length - 1] === "|";
    var rule = RULE_ROW.test(row);
    if (!closed && !rule && !inTable && end >= 0) { /* a heading with no closing pipe: the line under it tells */
      var stop = lineEnd(next);
      var under = pending.slice(next, stop < 0 ? pending.length : stop);
      if (stop < 0 && !all && MAY_BE_RULE.test(under)) return -1;
      rule = isRuleUnder(under, row);
    }
    if (!closed && !rule && !inTable) { lineStart = false; return i; }
    if (rule) inTable = true;
    say(rowWords(row));
    return next;
  }

  /* looks at what has arrived */
  function read(all) {
    var i = 0;
    while (i < pending.length) {
      if (skipLine) { /* a line inside a code block */
        var end = lineEnd(i);
        if (end < 0) { i = pending.length; break; }
        skipLine = false; lineStart = true; i = end + 1;
        continue;
      }
      if (lineStart) {
        var from = startLine(i, all);
        if (from < 0) break;
        i = from;
        continue;
      }
      var ch = pending[i++];
      add(ch);
      if (ch === "\n") lineStart = true;
    }
    pending = pending.slice(i);
  }

  function take() { var ready = out; out = []; return ready; }

  return {
    push: function (more) { pending += String(more); read(false); return take(); },
    flush: function () { read(true); emit(text.length); return take(); }
  };
}
