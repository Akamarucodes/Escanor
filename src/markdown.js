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
      if (close > i + 1) {
        var end = s.indexOf(")", close + 2);
        if (end > close + 2) {
          var href = s.slice(close + 2, end);
          if (/^https?:\/\/\S+$/i.test(href)) {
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
    } else textWithBreaks(parent, n.v, d);
  });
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
    el = d.createElement("pre");
    var code = d.createElement("code");
    if (b.lang) code.setAttribute("data-lang", b.lang);
    code.textContent = b.text;
    el.appendChild(code);
  } else { el = d.createElement("p"); inlineInto(el, b.inline, d); }
  return el;
}

// Rebuilds `container` from the text. Safe to call again on every streamed chunk.
export function renderMarkdown(container, text, doc) {
  var d = doc || document;
  container.textContent = "";
  parseMarkdown(text).forEach(function (b) { container.appendChild(blockEl(b, d)); });
}
