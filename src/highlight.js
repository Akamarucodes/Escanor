// Colours a code block (p266). It only cuts the code into parts and names what each one is; markdown.js draws them as text.
// Joined, the parts are always the code itself, so the screen cannot show something other than what Copy takes.
// It knows comments, strings, numbers and keywords, not grammar: a rare odd construction may get the wrong colour.
// One pass over the code: every search either takes what it scanned or is remembered, so hostile input stays quick.

// A longer block stays plain: the reply is drawn again for every piece that arrives.
export var MAX_COLOR = 20000;

function words(list) { return new Set(list.split(" ")); }

var JS = "break case catch class const continue default delete do else export extends false finally for from function if import in instanceof let new null of return static super switch this throw true try typeof undefined var void while with yield async await";
var C_LIKE = { slash: true, block: true, quotes: "\"'", charOnly: true };
// In JavaScript a "/" starts a regular expression when no value stands before it: after nothing, one of these, or such a word.
var BEFORE_REGEX = "(,=:[!&|?{};+-*%>^~}";
var LONGEST_REGEX = 300;
var REGEX_WORDS = words("return typeof instanceof in of new delete void throw case do else yield await");
var KINDS = {
  js: { slash: true, block: true, regex: true, quotes: "\"'`", multi: "`", words: words(JS) },
  ts: { slash: true, block: true, regex: true, quotes: "\"'`", multi: "`", words: words(JS + " interface type enum implements private public protected readonly declare namespace abstract") },
  py: { hash: true, anyHash: true, triple: true, quotes: "\"'", words: words("and as assert async await break class continue def del elif else except False finally for from global if import in is lambda None nonlocal not or pass raise return True try while with yield") },
  ruby: { hash: true, anyHash: true, quotes: "\"'", words: words("begin class def do else elsif end ensure false for if in module nil require rescue return self true unless until while yield") },
  sh: { hash: true, bare: true, quotes: "\"'", rawSingle: true, words: words("case do done elif else esac export fi for function if in local readonly declare return then until while") },
  c: Object.assign({ triple: true, at: true, words: words("auto bool break case catch char class const continue default delete do double else enum extern false final float for goto if implements import int interface long namespace new null nullptr package private protected public return short signed sizeof static string struct switch template this throw throws true try typedef typename union unsigned using var virtual void volatile while func fun val let guard defer extension protocol when object nil self") }, C_LIKE),
  rust: Object.assign({ multi: "\"", rawHash: true, words: words("as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while") }, C_LIKE),
  go: Object.assign({}, C_LIKE, { quotes: "\"'`", multi: "`", words: words("break case chan const continue default defer else fallthrough false for func go goto if import interface map nil package range return select struct switch true type var") }),
  php: { slash: true, block: true, hash: true, quotes: "\"'", words: words("abstract array as break case catch class const continue default do echo else elseif extends false final finally for foreach function if implements interface namespace new null private protected public return static switch throw trait true try use var while") },
  sql: { dash: true, block: true, quotes: "\"'", anyCase: true, words: words("select from where and or not insert into values update set delete create table drop alter join left right inner outer on group by order having limit offset as distinct null is in like between union all index view primary key foreign references default") },
  json: { quotes: "\"", words: words("true false null") },
  yaml: { hash: true, quotes: "\"'", rawSingle: true, wordQuote: true, words: words("true false null yes no") },
  toml: { hash: true, quotes: "\"'", rawSingle: true, triple: true, words: words("true false") }
};

// The names a fence may use. An object with no prototype: a fence named "constructor" is not a language.
var NAMES = Object.create(null);
[["js", "javascript jsx mjs cjs node"], ["ts", "typescript tsx"], ["py", "python python3"], ["ruby", "rb"], ["sh", "bash zsh shell console"],
  ["c", "h cpp c++ cc hpp cs c# csharp java kotlin kt swift"], ["rust", "rs"], ["go", "golang"], ["php", ""], ["sql", ""], ["json", "jsonc"],
  ["yaml", "yml"], ["toml", ""]].forEach(function (row) {
  (row[0] + " " + row[1]).trim().split(" ").forEach(function (name) { NAMES[name] = KINDS[row[0]]; });
});

var WORD = /[A-Za-z_$\u0080-\uffff][A-Za-z0-9_$\u0080-\uffff]*/y;
var NUMBER = /[0-9](?:\.?\w)*/y;
// One character between single quotes. Anything else starting with ' (a Rust lifetime) is not a string in these languages.
var CHAR = /'(?:\\(?:u\{[0-9a-fA-F]{1,6}\}|x[0-9a-fA-F]{2}|.)|[^\\'\n])'/uy;

// The parts of `code` as [{ k, v }], k being "" (plain), "c", "s", "n" or "k"; null when it is to stay plain.
export function highlight(code, lang) {
  var how = NAMES[String(lang || "").toLowerCase()];
  if (!how || code.length > MAX_COLOR) return null;
  var parts = [], plain = 0, i = 0, n = code.length;
  var noPartner = { "\"": 0, "'": 0 }; // before this place, a quote of this kind is known to have no partner
  var before = ""; // what stood before, as far as a "/" cares: "" nothing, "v" a value, else the last mark

  function take(kind, end) {
    if (plain < i) parts.push({ k: "", v: code.slice(plain, i) });
    parts.push({ k: kind, v: code.slice(i, end) });
    i = plain = end;
  }
  function lineEnd() { var at = code.indexOf("\n", i); return at < 0 ? n : at; }
  function until(mark, from) { var at = code.indexOf(mark, from); return at < 0 ? n : at + mark.length; }

  // Where the regular expression that opens here ends, or -1 when no "/" on the line closes it.
  function regexEnd() {
    var inSet = false;
    // no further than a real one is long, so a line full of slashes is not read over again for each of them
    for (var j = i + 1; j < n && j - i < LONGEST_REGEX && code[j] !== "\n"; j++) {
      var c = code[j];
      if (c === "\\") j++;
      else if (c === "[") inSet = true;
      else if (c === "]") inSet = false;
      else if (c === "/" && !inSet) return j + 1;
    }
    return -1;
  }

  // Where a string ends that takes no backslash escapes and may run over lines: C#'s @"..." (two quotes are one) and Rust's
  // r#"..."#. -1 when the quote here opens neither.
  function rawEnd(q) {
    if (q !== "\"") return -1;
    if (how.at && (code[i - 1] === "@" || (code[i - 1] === "$" && code[i - 2] === "@"))) {
      for (var j = i + 1; j < n; j++) if (code[j] === q) { if (code[j + 1] !== q) return j + 1; j++; }
      return n;
    }
    if (!how.rawHash) return -1;
    var hashes = 0;
    while (code[i - 1 - hashes] === "#") hashes++;
    return code[i - 1 - hashes] === "r" ? until(q + "#".repeat(hashes), i + 1) : -1;
  }

  // Where the string that opens here ends, or -1 when its quote has no partner on the line.
  function stringEnd(q) {
    var runsOn = (how.multi || "").indexOf(q) >= 0;
    if (!runsOn && i < noPartner[q]) return -1;
    var escapes = !(how.rawSingle && q === "'"), j;
    for (j = i + 1; j < n; j++) {
      var c = code[j];
      if (c === "\\" && escapes) { j++; continue; }
      if (c === q) return j + 1;
      if (c === "\n" && !runsOn) break;
    }
    if (runsOn) return n;
    noPartner[q] = j;
    return -1;
  }

  while (i < n) {
    var ch = code[i];
    if (ch === "#" && how.hash && (how.anyHash || i === 0 || /\s/.test(code[i - 1]))) { take("c", lineEnd()); continue; }
    if (ch === "/" && how.slash && code[i + 1] === "/") { take("c", lineEnd()); continue; }
    if (ch === "-" && how.dash && code[i + 1] === "-") { take("c", lineEnd()); continue; }
    if (ch === "/" && how.block && code[i + 1] === "*") { take("c", until("*/", i + 2)); continue; }
    if (ch === "/" && how.regex && code[i + 1] !== ">" && (!before || BEFORE_REGEX.indexOf(before) >= 0)) { // "/>" ends a tag
      var closed = regexEnd();
      if (closed > 0) { i = closed; before = "v"; continue; } // left plain; what is inside opens no string and no comment
    }
    if (ch === "\\" && how.bare) { i += 2; continue; }
    if (how.quotes.indexOf(ch) >= 0) {
      before = "v";
      var raw = rawEnd(ch);
      if (raw > 0) { take("s", raw); continue; }
      if (how.triple && code[i + 1] === ch && code[i + 2] === ch) { take("s", until(ch + ch + ch, i + 3)); continue; }
      if (how.charOnly && ch === "'") {
        CHAR.lastIndex = i;
        var one = CHAR.exec(code);
        if (one) take("s", i + one[0].length); else i++;
        continue;
      }
      // in YAML the apostrophe of "don't" opens nothing
      var end = how.wordQuote && /\w/.test(code[i - 1] || "") ? -1 : stringEnd(ch);
      if (end < 0) i++; else take("s", end);
      continue;
    }
    WORD.lastIndex = i;
    var word = WORD.exec(code);
    if (word) {
      var after = i + word[0].length;
      before = REGEX_WORDS.has(word[0]) ? "(" : "v";
      if (code[i - 1] !== "." && how.words.has(how.anyCase ? word[0].toLowerCase() : word[0])) take("k", after); else i = after;
      continue;
    }
    NUMBER.lastIndex = i;
    var number = NUMBER.exec(code);
    if (number) { take("n", i + number[0].length); before = "v"; continue; }
    // "++" and "--" follow a value
    if (!/\s/.test(ch)) before = ch === ")" || ch === "]" || ((ch === "+" || ch === "-") && code[i - 1] === ch) ? "v" : ch;
    i++;
  }
  if (plain < n) parts.push({ k: "", v: code.slice(plain) });
  return parts;
}
