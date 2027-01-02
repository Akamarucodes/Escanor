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
     - rows that start with no pipe are read as they arrive, and turned into words when their line ends: ordinary text waits
       for nothing, and a line with a pipe only for the start of the next one (P268);
     - at most 1200 characters are handed out for one reply, or options.limit when one is given (P207: a reply read on
       request is read whole).
   A formula the screen shows as symbols is said in words (P271); it is read whole, so it is waited for.
   flush() hands out what is left. What a chunk says is cleaned up (markdown, links) by the app when the audio is made. */

import { splitRow, mathOpen, mathSpan } from "./markdown.js";
import { mathWords } from "./mathspeech.js";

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
/* a line that ends a table even though it has a pipe in it, as the screen decides it */
var NEW_BLOCK = /^(```|#{1,6}\s|[-*+]\s|\d{1,9}[.)]\s)/;

/* Whether the line under a heading is the rule that makes the two a table, as the screen decides it (src/markdown.js). */
function isRuleUnder(under, heading) {
  var rule = under.replace(MARKS, "");
  var cells = rule.indexOf("|") < 0 ? [] : splitRow(rule);
  return cells.length > 0 && cells.every(function (c) { return RULE_CELL.test(c); }) && cells.length === splitRow(heading).length;
}

/* A "$" is waited on to close only this far, unless what has come so far has something only a formula has: prices are not
   to hold speech back. MATH_REACH is the longest formula the screen takes. */
var MATH_SHORT = 60, MATH_SIGN = /[\\^_=]/, MATH_REACH = 1000;
/* What ends a longer formula before its closing mark, as the screen has it: an empty line or code, and, unless the opening
   mark stands on a line of its own, a line that starts a table, a heading or a list. */
var ENDS_DISPLAY = /`|\n[ \t>]*\n/, ENDS_INLINE = /`|\n[ \t>]*(?=\n|\||#{1,6}\s|[-*+]\s|\d{1,9}[.)]\s)/;

/* What stands at s[p], where a formula may start. Answers null (ordinary text), { wait: true } (more text must come first),
   or { end, words } with what is said in place of s[p...end). `all` says nothing more is coming for now. */
function formulaAt(s, p, all, before) {
  if (p + 1 >= s.length) return all ? null : { wait: true };
  var open = mathOpen(s, p);
  if (!open) return null;
  var rest, close, end;
  if (open === "$") {
    rest = s.slice(p + 1, p + 2 + MATH_REACH);
    close = rest.indexOf("$");
    end = rest.indexOf("\n");
    if (end >= 0 && (close < 0 || end < close)) return null;
    var body = close < 0 ? rest : rest.slice(0, close);
    if (body.indexOf("`") >= 0 || (body.length > MATH_SHORT && !MATH_SIGN.test(body.slice(0, MATH_SHORT)))) return null;
    if (close < 0) return !all && rest.length <= MATH_REACH ? { wait: true } : null;
    if (!all && p + close + 2 >= s.length) return { wait: true }; /* the character after the closing mark decides */
  } else {
    rest = s.slice(p + 2, p + 4 + MATH_REACH);
    close = rest.indexOf(open === "$$" ? "$$" : open === "\\(" ? "\\)" : "\\]");
    var alone = /^[ \t>]*$/.test(before) && /^[ \t]*(\n|$)/.test(s.slice(p + 2));
    end = rest.search(alone ? ENDS_DISPLAY : ENDS_INLINE);
    if (end >= 0 && (close < 0 || end < close)) close = -1;
    else if (close < 0 && !all && rest.length < MATH_REACH + 2) return { wait: true };
  }
  var span = close < 0 ? null : mathSpan(s, p);
  /* the two signs of "$$" are one thing: the second opens nothing by itself */
  if (!span) return open === "$$" ? { end: p + 2, words: "$$" } : null;
  var inside = s.slice(p + span.open.length, span.end - span.open.length);
  if (/^[ \t]*>/.test(before)) inside = inside.replace(/\n[ \t]*>+[ \t]?/g, "\n").replace(/^\s*>+|\n[ \t>]*$/g, "");
  return { end: span.end, words: mathWords(inside.trim()) };
}

/* Follows the backticks of a line: answers a function that takes the next character and says whether it is inside code. */
function codeWatch() {
  var run = 0, open = 0;
  return function (ch) {
    if (ch === "`") { run++; return true; }
    if (run) { if (!open) open = run; else if (open === run) open = 0; run = 0; }
    return open > 0;
  };
}

/* The formulas in one cell of a table, in words. */
function sayMath(cell) {
  var out = "", inCode = codeWatch();
  for (var i = 0; i < cell.length; i++) {
    var ch = cell[i];
    var found = !inCode(ch) && (ch === "$" || ch === "\\") ? formulaAt(cell, i, true, "") : null;
    if (found) { out += found.words; i = found.end - 1; } else out += ch;
  }
  return out;
}

/* A table row as it is said, or "" for the rule line. "\|" and a pipe inside code belong to their cell. */
function rowWords(line) {
  var cells = splitRow(line).filter(Boolean);
  if (cells.every(function (c) { return RULE_CELL.test(c); })) return "";
  var said = cells.map(sayMath).join(", ");
  return said + (/[.!?:;,][)\]"'*_`]*$/.test(said) ? "" : ".") + "\n";
}

export function createSpeechSplitter(options) {
  var limit = options && options.limit ? options.limit : TOTAL;
  var pending = "";           /* arrived, not looked at yet */
  var text = "";              /* looked at, not handed out yet */
  var out = [], handed = 0, full = false;
  var lineStart = true, skipLine = false;
  var fence = 0, quotedFence = false; /* the backticks that opened the code we are in (0 outside), and whether in a quote */
  var inTable = false;                /* a rule line has been seen: a line with a pipe is a row */
  /* the line being read character by character: what it holds, where its words start in `text`, whether anything has been
     handed out since, and whether it has a pipe */
  var line = "", from = 0, cut = false, piped = false, inCode = codeWatch();

  /* hands out the first n characters that are waiting */
  function emit(n) {
    cut = true;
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
    if (inTable && piped) return; /* a row is turned into words whole, so it is not cut before its end */
    if (/\s/.test(ch) && endsHere(ch)) { emit(text.length); return; }
    /* too long: cut at the last space, else right here (but not between the two halves of an emoji) */
    if (text.length >= MAX && !/[\uD800-\uDBFF]$/.test(text)) {
      var space = Math.max(text.lastIndexOf(" "), text.lastIndexOf("\n"));
      emit(space > 0 ? space : text.length);
    }
  }

  function say(words) { for (var k = 0; k < words.length; k++) add(words[k]); }

  function startReading() { line = ""; from = text.length; cut = false; piped = false; inCode = codeWatch(); }

  /* Says the line just read as a table row, in place of its words. What was already handed out of it (a sentence that ended
     before the first pipe) stays; the rest of the line is turned into cells. */
  function asRow() {
    var start = cut ? 0 : from; /* after a hand-out, `text` holds only what is left of this line */
    var words = rowWords(text.slice(start).replace(MARKS, ""));
    text = text.slice(0, start);
    startReading();
    say(words);
    return !!words;
  }

  /* The line break at pending[i] ends a line with a pipe. Answers where to go on from, or -1 to wait: in a table the line
     is a row, and otherwise the line under it tells whether it is the heading of one. */
  function endPipeLine(i, all) {
    var row = line.replace(MARKS, ""), said = false;
    if (inTable) {
      if (NEW_BLOCK.test(row)) inTable = false;
      else said = asRow();
    } else {
      var next = i + 1, stop = lineEnd(next);
      var under = pending.slice(next, stop < 0 ? pending.length : stop);
      if (stop < 0 && !all && MAY_BE_RULE.test(under)) return -1;
      if (isRuleUnder(under, row)) {
        asRow();
        inTable = true;
        piped = false;
        return stop < 0 ? pending.length : stop + 1;
      }
    }
    piped = false;
    if (!said) add("\n"); /* the words of a row end with their own line break */
    return i + 1;
  }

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
    startReading();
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
    if (!closed && !rule && !inTable) { startReading(); lineStart = false; return i; }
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
      var ch = pending[i];
      if (ch === "\n") {
        if (piped) {
          var after = endPipeLine(i, all);
          if (after < 0) break;
          i = after;
        } else {
          inTable = false; /* a line with no pipe ends a table */
          add(ch);
          i++;
        }
        lineStart = true;
        continue;
      }
      var code = inCode(ch);
      if (!code && (ch === "$" || ch === "\\")) {
        /* the formula may close far off: only as much as a formula can be is looked at */
        var prior = line.slice(-1), near = prior + pending.slice(i, i + MATH_REACH + 8);
        var found = formulaAt(near, prior.length, all, line);
        if (found && found.wait) break;
        if (found) {
          var taken = found.end - prior.length;
          line += pending.slice(i, i + taken);
          say(found.words);
          i += taken;
          continue;
        }
      }
      line += ch;
      if (ch === "|") piped = true;
      add(ch);
      i++;
    }
    pending = pending.slice(i);
  }

  function take() { var ready = out; out = []; return ready; }

  return {
    push: function (more) { pending += String(more); read(false); return take(); },
    flush: function () {
      read(true);
      if (!lineStart && inTable && piped) asRow(); /* the last row, with no line break after it */
      piped = false;
      emit(text.length);
      return take();
    }
  };
}
