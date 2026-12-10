/* Line diff for the Allow card of a write over an existing file (p108). Plain functions, nothing is drawn here.
   diffLines(oldText, newText, opts) answers { changed, tooLarge, added, removed, rows }.
     rows       the lines in order: { kind: "same" | "del" | "add", text } (plus noEol: true for the last line of a text that does not end with a newline),
                or { kind: "gap", count }: a run of unchanged lines that is folded away, with opts.context (3 by default) lines kept next to each change.
                opts.context: Infinity folds nothing. A run is folded only when that hides at least 2 lines.
     changed    false when the two texts are the same text (then there are no rows)
     tooLarge   true when the texts are too large to compare here (more than MAX_CELLS line pairs, or more than MAX_ROWS rows to show): no rows, changed is true
   Lines are compared as they are: a line with a carriage return is another line, and a last line without a newline is another line than the same text with one.
   The unchanged rows are a longest common subsequence of the two texts, so the diff is as small as it can be. A removed line comes before the line that replaces it. */

export var MAX_CELLS = 4000000;
export var MAX_ROWS = 2000;
export var CONTEXT = 3;

function split(s) {
  if (typeof s !== "string" || s === "") return [];
  var parts = s.split("\n");
  var eol = parts[parts.length - 1] === "";
  if (eol) parts.pop();
  return parts.map(function (text, i) { return { text: text, noEol: !eol && i === parts.length - 1 }; });
}

function same(a, b) { return a.text === b.text && a.noEol === b.noEol; }

function row(kind, line) {
  var r = { kind: kind, text: line.text };
  if (line.noEol) r.noEol = true;
  return r;
}

function fold(rows, context) {
  var out = [];
  var i = 0;
  while (i < rows.length) {
    if (rows[i].kind !== "same") { out.push(rows[i]); i++; continue; }
    var j = i;
    while (j < rows.length && rows[j].kind === "same") j++;
    var head = i === 0 ? 0 : context, tail = j === rows.length ? 0 : context;
    var hidden = (j - i) - head - tail;
    if (hidden >= 2) {
      for (var k = 0; k < head; k++) out.push(rows[i + k]);
      out.push({ kind: "gap", count: hidden });
      for (var m = j - tail; m < j; m++) out.push(rows[m]);
    } else {
      for (var q = i; q < j; q++) out.push(rows[q]);
    }
    i = j;
  }
  return out;
}

export function diffLines(oldText, newText, opts) {
  var context = opts && typeof opts.context === "number" && opts.context >= 0 ? opts.context : CONTEXT;
  var a = split(oldText), b = split(newText);
  var start = 0;
  while (start < a.length && start < b.length && same(a[start], b[start])) start++;
  var endA = a.length, endB = b.length;
  while (endA > start && endB > start && same(a[endA - 1], b[endB - 1])) { endA--; endB--; }
  var n = endA - start, m = endB - start;
  if (n === 0 && m === 0) return { changed: false, tooLarge: false, added: 0, removed: 0, rows: [] };
  var tooLarge = { changed: true, tooLarge: true, added: 0, removed: 0, rows: [] };
  if (n * m > MAX_CELLS) return tooLarge;

  // table[i][j] = the length of the longest common subsequence of a[start + i ..] and b[start + j ..] (a flat array, one row per i)
  var w = m + 1;
  var table = new Uint16Array((n + 1) * w);
  for (var i = n - 1; i >= 0; i--) {
    for (var j = m - 1; j >= 0; j--) {
      table[i * w + j] = same(a[start + i], b[start + j]) ? table[(i + 1) * w + j + 1] + 1 : Math.max(table[(i + 1) * w + j], table[i * w + j + 1]);
    }
  }

  var rows = [], added = 0, removed = 0;
  for (var p = 0; p < start; p++) rows.push(row("same", a[p]));
  var x = 0, y = 0;
  while (x < n && y < m) {
    if (same(a[start + x], b[start + y])) { rows.push(row("same", a[start + x])); x++; y++; }
    else if (table[(x + 1) * w + y] >= table[x * w + y + 1]) { rows.push(row("del", a[start + x])); x++; removed++; }
    else { rows.push(row("add", b[start + y])); y++; added++; }
  }
  while (x < n) { rows.push(row("del", a[start + x])); x++; removed++; }
  while (y < m) { rows.push(row("add", b[start + y])); y++; added++; }
  for (var s = endA; s < a.length; s++) rows.push(row("same", a[s]));

  var shown = fold(rows, context);
  if (shown.length > MAX_ROWS) return tooLarge;
  return { changed: true, tooLarge: false, added: added, removed: removed, rows: shown };
}
