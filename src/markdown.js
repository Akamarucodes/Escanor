// Turns model text into a plain data tree. It never builds HTML, so the caller can render it
// with createElement and textContent only, never by parsing model text as HTML.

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
      if (k > i + 2) { flush(); out.push({ t: "b", v: s.slice(i + 2, k) }); i = k + 2; continue; }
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
      while (i < lines.length && (mo = /^\s*\d+[.)]\s+(\S.*)$/.exec(lines[i]))) { nums.push(parseInline(mo[1])); i++; }
      blocks.push({ type: "ol", items: nums });
      continue;
    }
    para.push(line);
    i++;
  }
  endPara();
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
    if (n.t === "b") { var b = d.createElement("strong"); b.textContent = n.v; parent.appendChild(b); }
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
    b.items.forEach(function (item) { var li = d.createElement("li"); inlineInto(li, item, d); el.appendChild(li); });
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
