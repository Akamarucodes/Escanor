// Turns model text into a plain data tree. It never builds HTML, so the caller can render it
// with createElement and textContent only, never by parsing model text as HTML.

import { highlight } from "./highlight.js";
import { mathText } from "./mathtext.js";

// An italic run longer than this is treated as literal stars. It keeps the scan short: the reply is parsed again
// for every streamed chunk, and a text full of unmatched stars would otherwise cost the square of its length.
var ITALIC_REACH = 800;
function isWordChar(c) { return !!c && /[A-Za-z0-9]/.test(c); }
function isSpace(c) { return !c || /\s/.test(c); }

// Single-asterisk italic: the opening star must be followed by a non-space and not glued to a letter or digit before it;
// the closing star must follow a non-space, not touch another star and not be glued to a letter or digit after it.
// Underscores are never italic, so snake_case_names stay text.
function findItalicEnd(s, i) {
  if (isSpace(s[i + 1]) || s[i + 1] === "*" || isWordChar(s[i - 1])) return -1;
  var limit = Math.min(s.length, i + ITALIC_REACH);
  for (var j = i + 2; j < limit; j++) {
    if (s[j] === "*" && s[j - 1] !== "*" && s[j + 1] !== "*" && !isSpace(s[j - 1]) && !isWordChar(s[j + 1])) return j;
  }
  return -1;
}

// How far a link label and a link address are scanned. Like ITALIC_REACH, this keeps unfinished links cheap while streaming.
var LABEL_REACH = 1000;
var ADDRESS_REACH = 2048;

// The label may hold brackets only in pairs, so "see [1] and [docs](...)" makes a link of "docs" alone.
function pairedBrackets(label) {
  var depth = 0;
  for (var j = 0; j < label.length; j++) {
    if (label[j] === "[") depth++;
    else if (label[j] === "]" && --depth < 0) return false;
  }
  return depth === 0;
}

// The address ends at the first ")" that does not close a "(" of its own, so Wikipedia style addresses stay whole.
function findAddressEnd(s, from) {
  var depth = 0;
  var limit = Math.min(s.length, from + ADDRESS_REACH);
  for (var j = from; j < limit; j++) {
    if (s[j] === "(") depth++;
    else if (s[j] === ")") { if (depth === 0) return j; depth--; }
    else if (isSpace(s[j])) return -1;
  }
  return -1;
}

// The address as the browser reads it: a look-alike host becomes punycode and hidden direction characters become %XX.
// This is what is shown and copied. null when the browser cannot read it.
function realAddress(href) {
  try { return new URL(href).href; } catch (e) { return null; }
}

// Inline code between two or more backticks ends at the next run of exactly as many, so it may hold a backtick itself.
// A longer run than this is text.
var MAX_TICKS = 8;
function sameRun(s, from, n) {
  for (var j = s.indexOf("`", from); j >= 0; j = s.indexOf("`", j)) {
    var k = j;
    while (s[k] === "`") k++;
    if (k - j === n) return j;
    j = k;
  }
  return -1;
}

// P270: a formula between $...$, $$...$$, \(...\) or \[...\] is shown as ordinary symbols. Money and shell names use "$" too, so what is between the
// marks must look like a formula, and a single "$" pair must also hug its text. A formula mathtext.js cannot show stays as written.
var MATH_REACH = 1000;
function looksLikeMath(body) {
  /* "|x|" and "P(A|B)" have none of the signs below, and are formulas all the same (P273) */
  if (/^-?\|-?[A-Za-z0-9](?:[A-Za-z0-9\\^_{}+\-\/ .()]{0,18}[A-Za-z0-9})])?\|$/.test(body) || /^P\([^()|$]{1,20}\|[^()|$]{1,20}\)$/.test(body)) return true;
  return /\\[A-Za-z]|[\^_=]/.test(body) || /^([A-Za-z]|-?\d+(\.\d+)?)$/.test(body) || /^\d*[A-Za-z](\s*[-+<>]\s*\d*[A-Za-z0-9])+$/.test(body);
}

// The mark that could open a formula at s[i], or "". A single "$" must hug what follows it. (Speech uses this too: P271.)
export function mathOpen(s, i) {
  var open = s[i] === "$" ? (s[i + 1] === "$" ? "$$" : "$") : s[i] === "\\" && s[i + 1] === "(" ? "\\(" : s[i] === "\\" && s[i + 1] === "[" ? "\\[" : "";
  if (open === "$" && (isSpace(s[i + 1]) || isWordChar(s[i - 1]) || s[i - 1] === "\\")) return "";
  return open;
}

// The formula that starts at s[i]: its opening mark, what is between the marks and where it ends; null when there is none.
export function mathSpan(s, i) {
  var open = mathOpen(s, i);
  if (!open) return null;
  var close = open === "\\(" ? "\\)" : open === "\\[" ? "\\]" : open;
  var from = i + open.length;
  var at = s.slice(from, from + MATH_REACH + close.length).indexOf(close);
  if (at < 1) return null;
  var body = s.slice(from, from + at), end = from + at + close.length;
  if (open === "$" && (isSpace(body[body.length - 1]) || /[\n`]/.test(body) || isWordChar(s[end]) || s[end] === "$")) return null;
  /* a shell or code name, not a formula: "$DIR/${x}", "$LOGS/$(date)", "$_SERVER/$_GET" */
  if (open === "$" && (s[end] === "_" || ((s[end] === "{" || s[end] === "(") && /[\/:.,=\-]$/.test(body)))) return null;
  /* the "($)" of two column names: a formula does not start by closing a bracket or end by opening one */
  if (open === "$" && (/^[)\]},.;:]/.test(body) || /[(\[{]$/.test(body))) return null;
  body = body.trim();
  if (!looksLikeMath(body) || (open === "\\[" && /^\d+$/.test(body))) return null; // "\[1\]" is an escaped footnote
  return { open: open, body: body, end: end };
}

function mathAt(s, i) {
  var span = mathSpan(s, i);
  if (!span) return null;
  var shown = mathText(span.body);
  return shown === null ? null : { node: { t: "math", v: shown, src: s.slice(i, span.end), block: span.open === "$$" || span.open === "\\[" }, end: span.end };
}

export function parseInline(s) {
  var out = [];
  var buf = "";
  var i = 0;
  function flush() { if (buf) { out.push({ t: "text", v: buf }); buf = ""; } }
  while (i < s.length) {
    var ch = s[i];
    if (ch === "$" || ch === "\\") {
      var math = mathAt(s, i);
      if (math) { flush(); out.push(math.node); i = math.end; continue; }
      if (ch === "$" && s[i + 1] === "$") { buf += "$$"; i += 2; continue; } // the second "$" of a pair opens nothing by itself
    }
    if (ch === "`" && s[i + 1] === "`") {
      var ticks = 2;
      while (s[i + ticks] === "`") ticks++;
      var stop = ticks <= MAX_TICKS ? sameRun(s, i + ticks, ticks) : -1; // no partner: no later run of this length either
      if (stop >= 0) {
        var held = s.slice(i + ticks, stop);
        // one space at each end sets the backticks apart from a backtick in the code
        if (held[0] === " " && held[held.length - 1] === " " && held.trim()) held = held.slice(1, -1);
        flush(); out.push({ t: "code", v: held }); i = stop + ticks;
      } else {
        buf += s.slice(i, i + ticks); i += ticks;
      }
      continue;
    } else if (ch === "`") {
      var j = s.indexOf("`", i + 1);
      if (j > i + 1) { flush(); out.push({ t: "code", v: s.slice(i + 1, j) }); i = j + 1; continue; }
    } else if (ch === "*" && s[i + 1] === "*") {
      var k = s.indexOf("**", i + 2);
      if (k > i + 2) { flush(); out.push({ t: "b", kids: parseInline(s.slice(i + 2, k)) }); i = k + 2; continue; }
      buf += "**"; // an unclosed ** (still streaming) stays literal, both stars together
      i += 2;
      continue;
    } else if (ch === "*") {
      var e = findItalicEnd(s, i);
      if (e > 0) { flush(); out.push({ t: "i", kids: parseInline(s.slice(i + 1, e)) }); i = e + 1; continue; }
    } else if (ch === "~" && s[i + 1] === "~") {
      if (s[i - 1] !== "~" && s[i + 2] !== "~" && !isSpace(s[i + 2])) {
        var q = s.indexOf("~~", i + 2);
        if (q > i + 2 && !isSpace(s[q - 1]) && s[q + 2] !== "~") { flush(); out.push({ t: "s", kids: parseInline(s.slice(i + 2, q)) }); i = q + 2; continue; }
      }
      buf += "~~";
      i += 2;
      continue;
    } else if (ch === "[") {
      var close = s.indexOf("](", i + 1);
      if (close > i + 1 && close - i <= LABEL_REACH && pairedBrackets(s.slice(i + 1, close))) {
        var end = findAddressEnd(s, close + 2);
        if (end > close + 2) {
          var href = s.slice(close + 2, end);
          if (/^https?:\/\/\S+$/i.test(href) && realAddress(href)) {
            flush();
            out.push({ t: "a", v: s.slice(i + 1, close), href: href });
            i = end + 1;
            continue;
          }
        }
      }
    }
    buf += ch;
    i++;
  }
  flush();
  return out;
}

// Quotes inside quotes and lists inside lists nest this far; deeper lines stay in the last level.
var MAX_DEPTH = 6;
// A wider or longer table than this stays text: short rows are filled out, so a few characters each could ask for many cells.
var MAX_COLUMNS = 50;
var MAX_CELLS = 10000;

var QUOTE = /^\s{0,3}>/;
// A fence is three or more backticks; anything without a backtick may follow (a language, a title), so "```x``` then" stays text.
// It ends at a line of nothing but backticks, at least as many as it began with, so a longer fence can hold shorter ones (P258).
var FENCE = /^(\s*)(`{3,})([^`]*)$/;
var FENCE_END = /^(\s*)(`{3,})\s*$/;
// The language shown on a code block: the first word after the fence, when it is a short plain name ("c#", "jsx", not "{.py}").
var LANG = /^\s*([A-Za-z0-9_+#.-]{1,32})(?![^\s{,])/;
var HEADING = /^(#{1,6})\s+([\s\S]*)$/;
var RULE = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/;
// The text of a line is taken with [\s\S] and not ".": "." stops at U+2028 and U+2029, which the line split does not.
var BULLET = /^(\s*)[-*+]\s+(\S[\s\S]*)$/;
var NUMBER = /^(\s*)(\d+)[.)]\s+(\S[\s\S]*)$/;

// The box of a checklist item, "[ ]" or "[x]", as a box that is empty or ticked. "[x](address)" is a link, not a box.
var BOX = /^\[([ xX])\](?=\s|$)/;
function boxed(text) { return text.replace(BOX, function (_, mark) { return mark === " " ? "\u2610" : "\u2611"; }); }

function width(indent) { return indent.replace(/\t/g, "    ").length; }

function listLine(line) {
  var m = BULLET.exec(line);
  if (m) return { type: "ul", indent: width(m[1]), text: m[2] };
  m = NUMBER.exec(line);
  if (m) return { type: "ol", indent: width(m[1]), number: Math.min(parseInt(m[2], 10), 1000000), text: m[3] };
  return null;
}

// The list that starts at lines[i]. Lines indented two or more past its first line are a list inside the item above them.
function listAt(lines, i, level) {
  var first = listLine(lines[i]);
  var block = { type: first.type, items: [] };
  if (first.type === "ol") block.start = first.number;
  var sub = [], m, n;
  while (i < lines.length && (m = listLine(lines[i]))) {
    if (level < MAX_DEPTH && block.items.length && m.indent >= first.indent + 2) {
      var j = i + 1;
      while (j < lines.length && (n = listLine(lines[j])) && n.indent >= first.indent + 2) j++;
      sub[block.items.length - 1] = listsIn(lines.slice(i, j), level + 1);
      i = j;
      continue;
    }
    if (m.type !== block.type) break;
    block.items.push(parseInline(boxed(m.text)));
    i++;
  }
  if (sub.length) block.sub = sub;
  return { block: block, next: i };
}

function listsIn(lines, level) {
  var out = [];
  for (var i = 0; i < lines.length;) {
    var list = listAt(lines, i, level);
    out.push(list.block);
    i = list.next;
  }
  return keepCounting(out);
}

// A numbered list, bullets, then another numbered list is one list with notes under its items: keep counting.
function keepCounting(blocks) {
  for (var n = 2; n < blocks.length; n++) {
    if (blocks[n].type === "ol" && blocks[n - 1].type === "ul" && blocks[n - 2].type === "ol") {
      blocks[n].start = blocks[n - 2].start + blocks[n - 2].items.length;
    }
  }
  return blocks;
}

// A table row cut at its pipes; "\|" and a pipe inside `code` belong to their cell. One pass over the line.
export function splitRow(line) {
  var s = line.trim();
  var cells = [], cell = "", cut = false;
  for (var i = 0; i < s.length; i++) {
    var ch = s[i];
    cut = false;
    /* a formula keeps its pipes, as code does (P273) */
    if (ch === "$" || (ch === "\\" && (s[i + 1] === "(" || s[i + 1] === "["))) {
      var span = mathSpan(s, i);
      if (span) { cell += s.slice(i, span.end).split("\\|").join("|"); i = span.end - 1; continue; }
      if (s[i + 1] === "$") { cell += "$$"; i++; continue; } // as in parseInline: the second "$" opens nothing by itself
    }
    if (ch === "\\" && s[i + 1] === "|") { cell += "|"; i++; continue; }
    if (ch === "`") {
      var j = s.indexOf("`", i + 1); // fails only for the last backtick of a line, so the line is not rescanned
      if (j > i) { cell += s.slice(i, j + 1).split("\\|").join("|"); i = j; continue; }
    }
    if (ch === "|") { cells.push(cell); cell = ""; cut = true; continue; }
    cell += ch;
  }
  if (!cut) cells.push(cell);
  if (s[0] === "|") cells.shift();
  return cells.map(function (c) { return c.trim(); });
}

// The table whose heading is lines[i], or null. The line under the heading must be dashes, one cell for each heading.
function tableAt(lines, i) {
  var line = lines[i], rule = lines[i + 1];
  if (rule === undefined || line.indexOf("|") < 0 || rule.indexOf("|") < 0) return null;
  var marks = splitRow(rule);
  if (!marks.length || marks.length > MAX_COLUMNS || !marks.every(function (c) { return /^:?-+:?$/.test(c); })) return null;
  var head = splitRow(line);
  if (head.length !== marks.length) return null;
  var align = marks.map(function (c) {
    var left = c[0] === ":", right = c[c.length - 1] === ":";
    return left && right ? "c" : right ? "r" : left ? "l" : "";
  });
  var rows = [], next = i + 2;
  while (next < lines.length && lines[next].indexOf("|") >= 0 && !startsBlock(lines[next]) && (rows.length + 1) * head.length <= MAX_CELLS) {
    var cells = splitRow(lines[next]);
    rows.push(head.map(function (_, k) { return parseInline(cells[k] || ""); }));
    next++;
  }
  return { block: { type: "table", align: align, head: head.map(parseInline), rows: rows }, next: next };
}

function startsBlock(line) { return FENCE.test(line) || HEADING.test(line) || QUOTE.test(line) || !!listLine(line); }

export function parseMarkdown(text) {
  return parseLines(String(text == null ? "" : text).replace(/\r\n?/g, "\n").split("\n"), 0);
}

// The line that closes the display formula opened on lines[i], or -1: the opener stands alone, and no blank line comes before the end.
var DISPLAY_LINES = 40;
function displayEnd(lines, i) {
  var m = /^\s*(\$\$|\\\[)\s*$/.exec(lines[i]);
  if (!m) return -1;
  var close = m[1] === "$$" ? "$$" : "\\]";
  for (var j = i + 1; j < lines.length && j <= i + DISPLAY_LINES && !/^\s*$/.test(lines[j]); j++) {
    if (FENCE.test(lines[j])) return -1; /* a block of code is never part of a formula */
    if (lines[j].indexOf(close) >= 0) return j;
  }
  return -1;
}

// depth: how many quotes these lines are inside.
function parseLines(lines, depth) {
  var blocks = [];
  var para = [];
  var i = 0;
  function endPara() {
    if (para.length) { blocks.push({ type: "p", inline: parseInline(para.join("\n")) }); para = []; }
  }
  while (i < lines.length) {
    var line = lines[i];
    var m = FENCE.exec(line);
    if (m) {
      endPara();
      // A fence at the margin ends only at the margin. An indented one (under a list item) ends about as deep as it began.
      var indent = width(m[1]), ticks = m[2].length, lang = LANG.exec(m[3]), body = [], end;
      i++;
      while (i < lines.length) {
        end = FENCE_END.exec(lines[i]);
        if (end && end[2].length >= ticks && (indent ? width(end[1]) <= indent + 3 : !end[1])) break;
        body.push(indent ? unindent(lines[i], indent) : lines[i]);
        i++;
      }
      i++;
      blocks.push({ type: "code", lang: lang ? lang[1] : "", text: body.join("\n") });
      continue;
    }
    if (/^\s*$/.test(line)) { endPara(); i++; continue; }
    // A display formula on lines of its own: they stay together, so a line starting with "-" or "=" is not read as a list.
    var formulaEnd = displayEnd(lines, i);
    if (formulaEnd > i) {
      while (i <= formulaEnd) para.push(lines[i++]);
      continue;
    }
    m = HEADING.exec(line);
    if (m) {
      endPara();
      blocks.push({ type: "h", level: m[1].length, inline: parseInline(m[2].trim()) });
      i++;
      continue;
    }
    if (RULE.test(line)) { endPara(); blocks.push({ type: "hr" }); i++; continue; }
    if (depth < MAX_DEPTH && QUOTE.test(line)) {
      endPara();
      var inner = [];
      while (i < lines.length && QUOTE.test(lines[i])) { inner.push(lines[i].replace(/^\s{0,3}> ?/, "")); i++; }
      blocks.push({ type: "quote", blocks: parseLines(inner, depth + 1) });
      continue;
    }
    if (listLine(line)) {
      endPara();
      var list = listAt(lines, i, 1);
      blocks.push(list.block);
      i = list.next;
      continue;
    }
    var table = tableAt(lines, i);
    if (table) {
      endPara();
      blocks.push(table.block);
      i = table.next;
      continue;
    }
    para.push(line);
    i++;
  }
  endPara();
  return keepCounting(blocks);
}

// Takes up to `by` columns of leading space off a line of code.
function unindent(line, by) {
  var at = 0;
  for (var col = 0; col < by && (line[at] === " " || line[at] === "\t"); at++) col += line[at] === "\t" ? 4 : 1;
  return line.slice(at);
}

function textWithBreaks(parent, s, d) {
  String(s).split("\n").forEach(function (part, i) {
    if (i > 0) parent.appendChild(d.createElement("br"));
    if (part) parent.appendChild(d.createTextNode(part));
  });
}

// The address a person reads must not be reordered by direction characters elsewhere in the reply. "unicode-bidi: isolate" is
// not enough (the engine ignores it past 125 nested ones); a box of its own is ordered afresh.
var OWN_BOX = "display: inline-block; max-width: 100%; overflow-wrap: anywhere";

// Links never open inside Escanor, so the address is written out (unless the label is exactly that) with a button to copy it.
// The click is handled once for the whole chat (link-ctl.js), because a streamed reply is redrawn on every chunk.
function addressInto(parent, n, link, d) {
  var address = realAddress(n.href);
  if (n.v !== address && n.v + "/" !== address) {
    var shown = d.createElement("span");
    shown.className = "md-url";
    shown.textContent = address;
    shown.setAttribute("style", OWN_BOX);
    parent.appendChild(shown);
  } else {
    link.setAttribute("style", OWN_BOX); // the label is the address
  }
  var copy = d.createElement("button");
  copy.className = "md-copy";
  copy.setAttribute("type", "button");
  copy.setAttribute("data-url", address);
  copy.setAttribute("aria-label", "Copy link address: " + address);
  copy.textContent = "Copy";
  parent.appendChild(copy);
}

function inlineInto(parent, nodes, d) {
  nodes.forEach(function (n) {
    if (n.t === "b") { var b = d.createElement("strong"); inlineInto(b, n.kids, d); parent.appendChild(b); }
    else if (n.t === "i") { var it = d.createElement("em"); inlineInto(it, n.kids, d); parent.appendChild(it); }
    else if (n.t === "s") { var del = d.createElement("del"); inlineInto(del, n.kids, d); parent.appendChild(del); }
    else if (n.t === "code") { var c = d.createElement("code"); c.textContent = n.v; parent.appendChild(c); }
    else if (n.t === "math") {
      var f = d.createElement("span");
      f.className = n.block ? "md-math md-math-block" : "md-math";
      f.setAttribute("title", n.src);
      f.textContent = n.v;
      parent.appendChild(f);
    }
    else if (n.t === "a") {
      var a = d.createElement("a");
      a.setAttribute("href", n.href);
      a.setAttribute("rel", "noopener noreferrer");
      a.textContent = n.v;
      parent.appendChild(a);
      addressInto(parent, n, a, d);
    } else textWithBreaks(parent, n.v, d);
  });
}

// A code block is copied exactly. So that the screen and the clipboard cannot differ without being seen, a character that is invisible or changes the
// direction of text is drawn as <U+XXXX>, as the Allow cards draw it (P230). The list is the one in tools-ui.js; a check compares the two.
var HIDDEN = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u034f\u061c\u115f\u1160\u180b-\u180f\u200b-\u200f\u2028-\u202e\u2060-\u2064\u2066-\u206f\u3164\ufeff\uffa0\ufff9-\ufffb\u{1d173}-\u{1d17a}\u{e0000}-\u{e007f}\u{e0100}-\u{e01ef}]/gu;

function markedInto(parent, text, d) {
  var at = 0, m;
  HIDDEN.lastIndex = 0;
  while ((m = HIDDEN.exec(text))) {
    if (m.index > at) parent.appendChild(d.createTextNode(text.slice(at, m.index)));
    var mark = d.createElement("span");
    mark.className = "md-hidden";
    mark.textContent = "<U+" + m[0].codePointAt(0).toString(16).toUpperCase().padStart(4, "0") + ">";
    parent.appendChild(mark);
    at = m.index + m[0].length;
  }
  if (at < text.length) parent.appendChild(d.createTextNode(text.slice(at)));
}

// The code with a bar above it: the language, when the fence named one, and the Copy button (link-ctl.js handles the click).
function codeBlockEl(b, d) {
  var pre = d.createElement("pre");
  var code = d.createElement("code");
  if (b.lang) code.setAttribute("data-lang", b.lang);
  HIDDEN.lastIndex = 0;
  var hidden = HIDDEN.test(b.text);
  var parts = hidden ? null : highlight(b.text, b.lang);
  if (hidden) markedInto(code, b.text, d);
  else if (parts) parts.forEach(function (part) {
    if (!part.k) { code.appendChild(d.createTextNode(part.v)); return; }
    var span = d.createElement("span");
    span.className = "tk-" + part.k;
    span.textContent = part.v;
    code.appendChild(span);
  });
  else code.textContent = b.text;
  pre.appendChild(code);
  var box = d.createElement("div");
  box.className = "md-code";
  if (b.text) {
    // a long line scrolls sideways; WebKit does not give a scrolling box the keyboard focus by itself
    pre.setAttribute("tabindex", "0");
    pre.setAttribute("role", "group");
    pre.setAttribute("aria-label", b.lang ? b.lang + " code" : "Code");
    var bar = d.createElement("div");
    bar.className = "md-code-bar";
    var lang = d.createElement("span");
    lang.textContent = b.lang;
    bar.appendChild(lang);
    var copy = d.createElement("button");
    copy.className = "md-copy md-code-copy";
    copy.setAttribute("type", "button");
    copy.setAttribute("data-code", b.text);
    copy.setAttribute("aria-label", "Copy " + (b.lang ? b.lang + " " : "") + "code" + (hidden ? ", with its hidden characters" : ""));
    copy.textContent = "Copy";
    bar.appendChild(copy);
    box.appendChild(bar);
  }
  box.appendChild(pre);
  if (hidden) {
    var note = d.createElement("div");
    note.className = "md-code-note";
    note.textContent = "Characters that cannot be seen are marked <U+XXXX>. Copy takes the code as it is, with them in it.";
    box.appendChild(note);
  }
  return box;
}

function rowEl(cells, tag, align, d) {
  var row = d.createElement("tr");
  cells.forEach(function (cell, k) {
    var el = d.createElement(tag);
    if (align[k]) el.className = "al-" + align[k];
    if (tag === "th") el.setAttribute("scope", "col");
    inlineInto(el, cell, d);
    row.appendChild(el);
  });
  return row;
}

// The box around the table is what scrolls sideways when the table is wider than the chat.
function tableEl(b, d) {
  var box = d.createElement("div");
  box.className = "md-table";
  // WebKit does not give a scrolling box the keyboard focus by itself, so a wide table could only be scrolled by pointer.
  box.setAttribute("tabindex", "0");
  box.setAttribute("role", "group");
  box.setAttribute("aria-label", "Table");
  var table = d.createElement("table");
  var head = d.createElement("thead");
  head.appendChild(rowEl(b.head, "th", b.align, d));
  table.appendChild(head);
  if (b.rows.length) {
    var body = d.createElement("tbody");
    b.rows.forEach(function (cells) { body.appendChild(rowEl(cells, "td", b.align, d)); });
    table.appendChild(body);
  }
  box.appendChild(table);
  return box;
}

function blockEl(b, d) {
  var el;
  if (b.type === "h") { el = d.createElement(b.level <= 2 ? "h3" : "h4"); inlineInto(el, b.inline, d); }
  else if (b.type === "ul" || b.type === "ol") {
    el = d.createElement(b.type);
    if (b.type === "ol" && b.start && b.start !== 1) el.setAttribute("start", String(b.start));
    b.items.forEach(function (item, k) {
      var li = d.createElement("li");
      if (b.type === "ul" && item[0] && item[0].t === "text" && /^[\u2610\u2611]/.test(item[0].v)) li.className = "md-task";
      inlineInto(li, item, d);
      if (b.sub && b.sub[k]) b.sub[k].forEach(function (child) { li.appendChild(blockEl(child, d)); });
      el.appendChild(li);
    });
  } else if (b.type === "quote") {
    el = d.createElement("blockquote");
    b.blocks.forEach(function (child) { el.appendChild(blockEl(child, d)); });
  } else if (b.type === "table") {
    el = tableEl(b, d);
  } else if (b.type === "hr") {
    el = d.createElement("hr");
  } else if (b.type === "code") {
    el = codeBlockEl(b, d);
  } else { el = d.createElement("p"); inlineInto(el, b.inline, d); }
  return el;
}

// Writes the text into `container`. Safe to call again on every streamed chunk: the blocks at the front that have not changed
// stay as they are (P267), so a long reply is not laid out again for each piece, and a selection or a sideways scroll in a
// finished block is kept. From the first block that differs on, all is built anew.
export function renderMarkdown(container, text, doc) {
  var d = doc || document;
  var blocks = parseMarkdown(text), keys = blocks.map(function (b) { return JSON.stringify(b); });
  var have = container.children, kept = 0;
  while (kept < keys.length && kept < have.length && have[kept].mdBlock === keys[kept]) kept++;
  if (!kept) container.textContent = "";
  else { var last = have[kept - 1]; while (container.lastChild !== last) container.removeChild(container.lastChild); }
  for (var i = kept; i < blocks.length; i++) {
    var el = blockEl(blocks[i], d);
    el.mdBlock = keys[i];
    container.appendChild(el);
  }
}
