/* Sentence splitter (P121): a reply arrives in pieces, and it is handed to the voice sentence by sentence while it is still
   arriving. createSpeechSplitter() returns { push(text), flush() }, both answering the list of chunks that are now ready:
     - a chunk ends after . ! or ? followed by a space or a line break, or at a line break, once it is long enough (25
       characters for the first one, so speech starts soon, 60 after that), and never after a common abbreviation or the
       number of a list item;
     - text with no such place is cut at a space at 280 characters;
     - code blocks are not spoken: one short note takes their place;
     - a table row (a pipe at both ends) is handed on as its cells with commas between them, and the rule line under the
       heading is left out. It is done here because a later piece of a long table arrives without that rule line, so the
       app could no longer tell that its pipes were a table's (P260);
     - at most 1200 characters are handed out for one reply, or options.limit when one is given (P207: a reply read on
       request is read whole).
   flush() hands out what is left. What a chunk says is cleaned up (markdown, links) by the app when the audio is made. */

var FIRST_MIN = 25, NEXT_MIN = 60, MAX = 280, TOTAL = 1200;
var CODE_NOTE = "The code is shown on screen.\n";
/* the full stop of these is not the end of a sentence */
var SHORT_WORD = /(^|[\s("'*_])(e\.g|i\.e|[Ee]tc|vs|Dr|Mr|Mrs|Ms|Prof|St|No)\.$/;
var LIST_NUMBER = /(^|\n)[ \t]*\d+\.$/;
var SENTENCE_END = /[.!?][)\]"'*_`]*$/;

/* A table row as it is said, or "" for the rule line. "\|" and a pipe inside code belong to their cell. */
function rowWords(line) {
  var cells = [], cell = "", code = false;
  for (var j = 0; j < line.length; j++) {
    var ch = line[j];
    if (ch === "\\" && line[j + 1] === "|") { cell += "|"; j++; continue; }
    if (ch === "|" && !code) { cells.push(cell); cell = ""; continue; }
    if (ch === "`") code = !code;
    cell += ch;
  }
  cells.push(cell);
  cells = cells.map(function (c) { return c.trim(); }).filter(Boolean);
  if (cells.every(function (c) { return /^:?-+:?$/.test(c); })) return "";
  var said = cells.join(", ");
  return said + (/[.!?:;,]$/.test(said) ? "" : ".") + "\n";
}

export function createSpeechSplitter(options) {
  var limit = options && options.limit ? options.limit : TOTAL;
  var pending = "";           /* arrived, not looked at yet */
  var text = "";              /* looked at, not handed out yet */
  var out = [], handed = 0, full = false;
  var lineStart = true, skipLine = false, inCode = false;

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

  /* looks at what has arrived; `all` says nothing more is coming for now, so a half fence is ordinary text */
  function read(all) {
    var i = 0;
    while (i < pending.length) {
      if (skipLine) { /* the rest of a fence line, or a line inside a code block */
        var end = pending.indexOf("\n", i);
        if (end < 0) { i = pending.length; break; }
        skipLine = false; lineStart = true; i = end + 1;
        continue;
      }
      if (lineStart) {
        var head = /^[ \t]*`{0,3}/.exec(pending.slice(i))[0];
        if (/```$/.test(head)) {
          inCode = !inCode;
          if (inCode) for (var k = 0; k < CODE_NOTE.length; k++) add(CODE_NOTE[k]);
          skipLine = true; lineStart = false; i += head.length;
          continue;
        }
        if (!all && i + head.length === pending.length) break; /* it may still become a fence */
        if (inCode) { lineStart = false; skipLine = true; continue; }
        var lead = /^[ \t>]*/.exec(pending.slice(i))[0];
        if (!all && i + lead.length === pending.length) break; /* it may still become a table row */
        if (pending[i + lead.length] === "|") {
          var stop = pending.indexOf("\n", i);
          if (stop < 0 && !all) break; /* a row is turned into words as a whole line */
          var row = pending.slice(i + lead.length, stop < 0 ? pending.length : stop).trim();
          if (row.length > 1 && row[row.length - 1] === "|") {
            var said = rowWords(row);
            for (var c = 0; c < said.length; c++) add(said[c]);
            i = stop < 0 ? pending.length : stop + 1;
            continue; /* the next line starts here */
          }
        }
        lineStart = false;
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
