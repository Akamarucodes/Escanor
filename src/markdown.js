// Turns model text into a plain data tree. It never builds HTML, so the caller can render it
// with createElement and textContent only, never by parsing model text as HTML.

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

export function parseInline(s) {
  var out = [];
  var buf = "";
  var i = 0;
  function flush() { if (buf) { out.push({ t: "text", v: buf }); buf = ""; } }
  while (i < s.length) {
    var ch = s[i];
    if (ch === "`") {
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

export function parseMarkdown(text) {
  var lines = String(text == null ? "" : text).replace(/\r\n?/g, "\n").split("\n");
  var blocks = [];
  var para = [];
  var i = 0;
  function endPara() {
    if (para.length) { blocks.push({ type: "p", inline: parseInline(para.join("\n")) }); para = []; }
  }
  while (i < lines.length) {
    var line = lines[i];
    var m = /^```\s*([A-Za-z0-9_+-]*)\s*$/.exec(line);
    if (m) {
      endPara();
      var body = [];
      i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i])) { body.push(lines[i]); i++; }
      i++;
      blocks.push({ type: "code", lang: m[1], text: body.join("\n") });
      continue;
    }
    if (/^\s*$/.test(line)) { endPara(); i++; continue; }
    m = /^(#{1,6})\s+(.*)$/.exec(line);
    if (m) {
      endPara();
      blocks.push({ type: "h", level: m[1].length, inline: parseInline(m[2].trim()) });
      i++;
      continue;
    }
    if (/^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line)) { endPara(); blocks.push({ type: "hr" }); i++; continue; }
    if (/^\s*[-*]\s+\S/.test(line)) {
      endPara();
      var items = [];
      var mu;
      while (i < lines.length && (mu = /^\s*[-*]\s+(\S.*)$/.exec(lines[i]))) { items.push(parseInline(mu[1])); i++; }
      blocks.push({ type: "ul", items: items });
      continue;
    }
    if (/^\s*\d+[.)]\s+\S/.test(line)) {
      endPara();
      var nums = [];
      var mo;
      var first = Math.min(parseInt(/^\s*(\d+)/.exec(line)[1], 10), 1000000);
      while (i < lines.length && (mo = /^\s*\d+[.)]\s+(\S.*)$/.exec(lines[i]))) { nums.push(parseInline(mo[1])); i++; }
      blocks.push({ type: "ol", items: nums, start: first });
      continue;
    }
    para.push(line);
    i++;
  }
  endPara();
  // A numbered list, bullets, then another numbered list is one list with notes under its items: keep counting.
  for (var n = 2; n < blocks.length; n++) {
    if (blocks[n].type === "ol" && blocks[n - 1].type === "ul" && blocks[n - 2].type === "ol") {
      blocks[n].start = blocks[n - 2].start + blocks[n - 2].items.length;
    }
  }
  return blocks;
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
    else if (n.t === "code") { var c = d.createElement("code"); c.textContent = n.v; parent.appendChild(c); }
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
  if (hidden) markedInto(code, b.text, d); else code.textContent = b.text;
  pre.appendChild(code);
  var box = d.createElement("div");
  box.className = "md-code";
  if (b.text) {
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

function blockEl(b, d) {
  var el;
  if (b.type === "h") { el = d.createElement(b.level <= 2 ? "h3" : "h4"); inlineInto(el, b.inline, d); }
  else if (b.type === "ul" || b.type === "ol") {
    el = d.createElement(b.type);
    if (b.type === "ol" && b.start && b.start !== 1) el.setAttribute("start", String(b.start));
    b.items.forEach(function (item) { var li = d.createElement("li"); inlineInto(li, item, d); el.appendChild(li); });
  } else if (b.type === "hr") {
    el = d.createElement("hr");
  } else if (b.type === "code") {
    el = codeBlockEl(b, d);
  } else { el = d.createElement("p"); inlineInto(el, b.inline, d); }
  return el;
}

// Rebuilds `container` from the text. Safe to call again on every streamed chunk.
export function renderMarkdown(container, text, doc) {
  var d = doc || document;
  container.textContent = "";
  parseMarkdown(text).forEach(function (b) { container.appendChild(blockEl(b, d)); });
}
