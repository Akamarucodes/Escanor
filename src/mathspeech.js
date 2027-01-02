/* P271: a LaTeX formula in words, the way a teacher would say it, for the spoken reply and Read aloud. mathWords(source)
   answers the words, or NOTE when the formula cannot be said faithfully: a wrong reading is worse than none. Only what
   mathtext.js can show is said, and words that mark where a part ends ("end fraction", "end root") are added when
   something follows, so that two different formulas do not sound the same. */

import { mathText } from "./mathtext.js";

export var NOTE = "a formula, shown on screen";

var CANNOT = {};
function no() { throw CANNOT; }

function table(pairs) {
  var out = Object.create(null);
  pairs.split("|").forEach(function (pair) { var at = pair.indexOf(" "); out[pair.slice(0, at)] = pair.slice(at + 1); });
  return out;
}
var SYMBOLS = table("alpha alpha|beta beta|gamma gamma|delta delta|epsilon epsilon|varepsilon epsilon|zeta zeta|eta eta|theta theta|vartheta theta|" +
  "iota iota|kappa kappa|lambda lambda|mu mu|nu nu|xi zai|pi pi|rho rho|sigma sigma|tau tau|upsilon upsilon|phi phi|varphi phi|chi chi|psi psi|" +
  "omega omega|Gamma capital gamma|Delta delta|Theta capital theta|Lambda capital lambda|Xi capital zai|Pi capital pi|Sigma capital sigma|" +
  "Phi capital phi|Psi capital psi|Omega capital omega|infty infinity|partial partial|nabla del|hbar h bar|ell l|angle angle|triangle triangle|" +
  "degree degrees|prime prime|ldots and so on|cdots and so on|dots and so on|forall for all|exists there exists|uparrow up arrow|" +
  "downarrow down arrow|langle open angle bracket|rangle close angle bracket|AA angstrom");
/* what joins two sides: an end of a part needs no saying before one of these */
var RELATIONS = table("le is less than or equal to|leq is less than or equal to|ge is greater than or equal to|geq is greater than or equal to|" +
  "ne is not equal to|neq is not equal to|approx is approximately|equiv is equivalent to|propto is proportional to|sim is similar to|" +
  "simeq is approximately equal to|ll is much less than|gg is much greater than|to goes to|rightarrow goes to|longrightarrow goes to|" +
  "leftarrow left arrow|leftrightarrow double arrow|Rightarrow which implies|Leftarrow is implied by|Leftrightarrow if and only if|" +
  "implies which implies|iff if and only if|mapsto maps to|rightleftharpoons in equilibrium with|in is in|notin is not in|" +
  "subset is a subset of|subseteq is a subset of|perp is perpendicular to|parallel is parallel to|therefore therefore|because because");
var OPERATORS = table("times times|cdot times|pm plus or minus|mp minus or plus|cup union|cap intersection|div divided by|ast star|circ composed with");
var FUNCTIONS = table("sin sine|cos cos|tan tan|cot cot|sec sec|csc cosec|arcsin arc sine|arccos arc cos|arctan arc tan|sinh hyperbolic sine|" +
  "cosh hyperbolic cos|tanh hyperbolic tan|log log|ln natural log|exp exp|max max|min min|det determinant of");
var BIG = table("int the integral|oint the closed integral|sum the sum|prod the product|lim the limit");
var ACCENTS = { vec: ["vector ", ""], hat: ["", " hat"], bar: ["", " bar"], overline: ["", " bar"], dot: ["", " dot"], ddot: ["", " double dot"], tilde: ["", " tilde"] };
var TYPED = {
  "×": ["op", "times"], "·": ["op", "times"], "÷": ["op", "divided by"], "−": ["op", "minus"], "±": ["op", "plus or minus"],
  "≤": ["rel", "is less than or equal to"], "≥": ["rel", "is greater than or equal to"], "≠": ["rel", "is not equal to"],
  "≈": ["rel", "is approximately"], "→": ["rel", "goes to"], "°": ["deg", "degrees"], "π": ["letter", "pi"], "Δ": ["letter", "delta"],
  "θ": ["letter", "theta"], "λ": ["letter", "lambda"], "μ": ["letter", "mu"], "²": ["two", ""], "³": ["three", ""]
};
var HALVES = { "1/2": "one half", "1/3": "one third", "2/3": "two thirds", "1/4": "one quarter", "3/4": "three quarters" };

function atom(k, w) { return { k: k, w: w, sup: null, sub: null }; }
/* a letter as it is said. The voice takes a lone "a" for the article ("uh"); with a hyphen it says the letter's name
   (checked with espeak-ng, which Piper uses to sound words out). */
function letter(ch) { var a = atom("letter", /^a$/i.test(ch) ? ch + "-" : ch); a.ch = ch; return a; }

/* reads what mathtext.js has accepted into a list of parts */
/* unit and label words that stand inside a longer \mathrm group */
var UNIT_WORD = /^(mol|rad|max|min|net|rms|atm|cal|avg|eff)(?![a-z])/;

function reader(src) {
  var at = 0, roman = 0;
  function spaces() { while (/[\s~]/.test(src[at] || "")) at++; }

  function argument() {
    spaces();
    if (src[at] === "{") { at++; return group(true); }
    if (at >= src.length || src[at] === "}") no();
    var list = [];
    if (src[at] === "\\") command(list);
    else character(list, true);
    return list;
  }

  function wordsOf() {
    spaces();
    var end = src.indexOf("}", at);
    if (src[at] !== "{" || end < 0) no();
    var body = src.slice(at + 1, end);
    at = end + 1;
    body = body.replace(/\\%/g, " percent ").replace(/\\_/g, " ").replace(/\\ /g, " ").trim();
    if (/[\\{$#&^_*`|]/.test(body)) no();
    return body.replace(/\//g, " per ");
  }

  function command(list) {
    at++;
    var m = /^[A-Za-z]+/.exec(src.slice(at, at + 24));
    var name = m ? m[0] : src[at] || "";
    at += name.length || 1;
    if (name === "circ") list.push(atom("ring", OPERATORS.circ));
    else if (name === "degree") list.push(atom("deg", "degrees"));
    else if (name === "prime") list.push(atom("prime", "prime"));
    else if (name === "Omega") list.push(atom(list.length && list[list.length - 1].k === "num" ? "word" : "letter", list.length && list[list.length - 1].k === "num" ? "ohm" : "capital omega"));
    else if (SYMBOLS[name] !== undefined) list.push(atom("letter", SYMBOLS[name]));
    else if (RELATIONS[name] !== undefined) list.push(atom("rel", RELATIONS[name]));
    else if (OPERATORS[name] !== undefined) { var op = atom("op", OPERATORS[name]); op.dot = name === "cdot"; list.push(op); }
    else if (FUNCTIONS[name] !== undefined) { var f = atom("fn", FUNCTIONS[name]); f.name = name; list.push(f); }
    else if (BIG[name] !== undefined) { var big = atom("big", BIG[name]); big.name = name; list.push(big); }
    else if (name === "frac" || name === "dfrac" || name === "tfrac") {
      var frac = atom("frac", "");
      frac.top = argument(); frac.bottom = argument();
      list.push(frac);
    } else if (name === "sqrt") {
      var root = atom("root", "square root");
      spaces();
      if (src[at] === "[") {
        var end = src.indexOf("]", at), n = src.slice(at + 1, end).trim();
        root.w = n === "3" ? "cube root" : n === "4" ? "fourth root" : n === "2" ? "square root" : no();
        at = end + 1;
      }
      root.body = argument();
      list.push(root);
    } else if (name === "text" || name === "textbf" || name === "textit" || name === "operatorname") {
      var said = wordsOf();
      if (said) list.push(atom("word", said));
    } else if (/^math(rm|bf|it|sf)$/.test(name)) {
      var word = /^\s*\{([a-z]{2,})\}/.exec(src.slice(at, at + 80));
      if (word) { at += word[0].length; list.push(atom("word", word[1])); }
      else { roman++; list.push.apply(list, argument()); roman--; }
    } else if (ACCENTS[name]) {
      var under = argument();
      if (under.length !== 1 || under[0].k !== "letter" || under[0].sup || under[0].sub) no();
      var marked = atom("letter", ACCENTS[name][0] + under[0].w + ACCENTS[name][1]);
      marked.vector = name === "vec";
      list.push(marked);
    } else if (name === "left" || name === "right") {
      spaces();
      if (src[at] === ".") at++;
      else if (src[at] === "\\") command(list);
      else character(list, true);
    } else if (name === "{") list.push(atom("open", "open brace"));
    else if (name === "}") list.push(atom("close", "close brace"));
    else if (name === "%") list.push(atom("punct", "percent"));
    else if (name === "," || name === ";" || name === ":" || name === " " || name === "!" || name === "quad" || name === "qquad") return;
    else no();
  }

  function character(list, one) {
    var rest = src.slice(at, at + 40);
    var number = !one && /^\d+((,\d{3}|\{,\}\d+))*(\.\d+)?/.exec(rest); /* "1{,}000" is how TeX writes 1,000 */
    var name = !number && !one && /^(sin|cos|tan|cot|sec|log|ln)(?![A-Za-z])/.exec(rest);
    if (name && !/[A-Za-z]/.test(src[at - 1] || "")) {
      at += name[0].length;
      var f = atom("fn", FUNCTIONS[name[0]]); f.name = name[0];
      list.push(f);
      return;
    }
    var unit = roman && !number && !one && UNIT_WORD.exec(rest);
    var ch = number ? number[0] : unit ? unit[0] : String.fromCodePoint(src.codePointAt(at));
    at += ch.length;
    if (unit) { list.push(atom("word", ch)); return; }
    if (number) ch = ch.replace(/\{,\}/g, ",");
    if (/^[\s~]$/.test(ch)) return;
    if (/^\d/.test(ch)) list.push(atom("num", ch));
    else if (/^[A-Za-z]$/.test(ch)) list.push(letter(ch));
    else if (TYPED[ch]) list.push(atom(TYPED[ch][0], TYPED[ch][1]));
    else if (ch === "=") list.push(atom("rel", "equals"));
    else if (ch === "<") list.push(atom("rel", "is less than"));
    else if (ch === ">") list.push(atom("rel", "is greater than"));
    else if (ch === "+") list.push(atom("op", "plus"));
    else if (ch === "-") list.push(atom("op", "minus"));
    else if (ch === "/") list.push(atom("slash", "over"));
    else if (ch === "(") list.push(atom("open", "open bracket"));
    else if (ch === ")") list.push(atom("close", "close bracket"));
    else if (ch === "[") list.push(atom("open", "open square bracket"));
    else if (ch === "]") list.push(atom("close", "close square bracket"));
    else if (ch === "|") list.push(atom("bar", ""));
    else if (ch === "," || ch === ";") list.push(atom("punct", ","));
    else if (ch === "." || ch === ":") list.push(atom("punct", ch));
    else if (ch === "!") list.push(atom("punct", "factorial"));
    else if (ch === "%") list.push(atom("punct", "percent"));
    else if (ch === "'") list.push(atom("prime", "prime"));
    else no();
  }

  function group(braced) {
    var list = [];
    while (at < src.length) {
      var ch = src[at];
      if (ch === "}") { at++; return list; }
      if (ch === "{") { at++; list.push.apply(list, group(true)); }
      else if (ch === "\\") command(list);
      else if (ch === "^" || ch === "_" || ch === "'") {
        at++;
        var last = list[list.length - 1];
        if (!last || last.k === "op" || last.k === "rel") no(); /* a script on nothing: an isotope, say */
        var script = ch === "'" ? [atom("prime", "prime")] : argument();
        if (!script.length) no();
        if (ch === "_") { if (last.sub) no(); last.sub = script; }
        else if (ch === "'" && last.sup && last.sup[0].k === "prime") last.sup.push(script[0]);
        else { if (last.sup) no(); last.sup = script; }
      } else character(list, false);
    }
    if (braced) no();
    return list;
  }

  return function () { return group(false); };
}

/* one number or letter, with nothing on it */
function bare(list) { return list.length === 1 && (list[0].k === "num" || list[0].k === "letter") && !list[0].sup && !list[0].sub; }
/* a product of numbers, letters and simple roots: "a over b c" cannot be heard another way */
function tight(list) {
  return list.length > 0 && list.every(function (a) {
    if (a.sub && !bare(a.sub) && !(a.sub.length === 1 && a.sub[0].k === "word")) return false;
    if (a.sup && !bare(a.sup)) return false;
    return a.k === "num" || a.k === "letter" || a.k === "word" || (a.k === "root" && bare(a.body) && !a.sup);
  });
}
var FACTORS = { num: 1, letter: 1, word: 1, frac: 1, root: 1, open: 1, fn: 1, big: 1, abs: 1 };
function isFactor(a) { return !!a && FACTORS[a.k] === 1; }

/* "|x|" is the modulus; any other use of the bar is not guessed at */
function pairBars(list) {
  var at = [];
  list.forEach(function (a, i) { if (a.k === "bar") at.push(i); });
  if (!at.length) return list;
  /* the one bar of "P(A|B)" */
  if (at.length === 1 && list[0].ch === "P" && list[1] && list[1].w === "open bracket" && list[list.length - 1].w === "close bracket") {
    return list.slice(0, at[0]).concat([atom("word", "given")], list.slice(at[0] + 1));
  }
  var first = list[at[0]], last = list[at[1]];
  if (at.length !== 2 || first.sup || first.sub || at[1] === at[0] + 1) no();
  var abs = atom("abs", "");
  abs.body = list.slice(at[0] + 1, at[1]); abs.sup = last.sup; abs.sub = last.sub;
  return list.slice(0, at[0]).concat([abs], list.slice(at[1] + 1));
}

function fraction(a, prev, next, followed) {
  var top = a.top, under = a.bottom, times = isFactor(next) ? ", times" : "";
  if (!top.length || !under.length) no();
  if (bare(top) && bare(under) && HALVES[top[0].w + "/" + under[0].w]) {
    if (!prev || (prev.k !== "fn" && prev.k !== "slash")) return HALVES[top[0].w + "/" + under[0].w] + (next && next.k === "num" ? " times" : "");
  }
  /* after a function or a "/", "a over b" would be heard as that thing of a, over b */
  var d = top.length === 2 && under.length === 2 && (top[0].w === "d" || top[0].w === "delta" || top[0].w === "partial") && under[0].w === top[0].w;
  if ((d || (tight(top) && tight(under))) && (!prev || (prev.k !== "fn" && prev.k !== "slash"))) {
    return speak(top, true) + " over " + speak(under, true) + times;
  }
  return "the fraction with numerator " + speak(top, true) + ", and denominator " + speak(under, followed) + (followed ? ", end fraction," : "");
}

function base(a, prev, next, followed) {
  if (a.k === "frac") return fraction(a, prev, next, followed);
  if (a.k === "root") {
    if (!a.body.length) no();
    if (bare(a.body)) return (a.w === "square root" ? "root " : "the " + a.w + " of ") + speak(a.body, false) + (isFactor(next) && !a.sup ? ", times" : "");
    return "the " + a.w + " of the quantity " + speak(a.body, followed) + (followed ? ", end root," : "");
  }
  if (a.k === "abs") return "the modulus of " + speak(a.body, true) + ", end modulus,";
  return a.w;
}

/* the words of a power, said after what it stands on */
function power(a, next, followed) {
  var sup = a.sup, one = sup.length === 1 ? sup[0] : null;
  if (one && !one.sup && !one.sub) {
    if (one.w === "2" && one.k === "num") return "squared";
    if (one.w === "3" && one.k === "num") return "cubed";
    if (one.k === "ring" || one.k === "deg") return "degrees";
  }
  if (sup.every(function (p) { return p.k === "prime"; })) return sup.length === 1 ? "prime" : sup.length === 2 ? "double prime" : no();
  var last = sup[sup.length - 1], sign = last.k === "op" && (last.w === "plus" || last.w === "minus") && !last.sup && !last.sub;
  /* a raised sign, "Na plus" or "0 plus": before a number or a letter it would be heard as adding or taking away */
  if (sign && sup.length === 1) return isFactor(next) ? "superscript " + last.w + "," : last.w;
  /* the charge of an ion: "S O 4, 2 minus" */
  if (sign && sup.length === 2 && sup[0].k === "num" && (a.k === "letter" || a.k === "word" || a.sub || a.k === "close")) {
    return ", " + sup[0].w + " " + last.w + (isFactor(next) ? "," : "");
  }
  var pause = isFactor(next) ? "," : "";
  if (bare(sup) || (sup.length === 2 && sup[0].w === "minus" && bare(sup.slice(1)))) return "to the " + speak(sup, false) + pause;
  /* only the named ones: "x to the n over 2" would be heard as "x to the n", over 2 */
  var half = one && one.k === "frac" && bare(one.top) && bare(one.bottom) && HALVES[one.top[0].w + "/" + one.bottom[0].w];
  if (half) return "to the " + half + pause;
  return "to the power of the quantity " + speak(sup, followed) + (followed ? ", end power," : "");
}

function subscript(a, followed) {
  var sub = a.sub;
  if (sub.length === 1 && sub[0].k === "num" && !sub[0].sup && !sub[0].sub) return sub[0].w;
  if (sub.length === 1 && sub[0].k === "word") return sub[0].w;
  if (sub.length > 1 && sub.every(function (p) { return p.k === "letter" && p.ch && !p.sup && !p.sub; })) {
    return sub.map(function (p) { return p.ch; }).join("");
  }
  if (bare(sub)) return "sub " + sub[0].w;
  return "sub the quantity " + speak(sub, followed) + (followed ? ", end subscript," : "");
}

/* followed: something comes after this list that is not one side of "equals" and the like */
function speak(parts, followed) {
  var list = pairBars(parts), out = [];
  for (var i = 0; i < list.length; i++) {
    var a = list[i], prev = list[i - 1], next = list[i + 1];
    var more = next ? next.k !== "rel" && next.k !== "punct" : followed;

    /* f(x) and g(t) are "f of x" */
    if (a.k === "letter" && /^[fg]$/.test(a.w) && !a.sub && next && next.w === "open bracket" && list[i + 2] && bare([list[i + 2]]) &&
        list[i + 3] && list[i + 3].w === "close bracket" && !list[i + 3].sup && !list[i + 3].sub) {
      out.push(a.w + (a.sup ? " " + power(a, null, false) : "") + " of " + list[i + 2].w);
      i += 3;
      continue;
    }
    if (a.k === "fn") {
      var name = a.w;
      if (a.sup) {
        var inverse = a.sup.length === 2 && a.sup[0].w === "minus" && a.sup[1].w === "1" && /^(sin|cos|tan|cot|sec|csc)$/.test(a.name);
        name = inverse ? "inverse " + name : name + " " + power(a, null, true);
      }
      if (a.sub) name += a.name === "log" ? " base " + speak(a.sub, true) + " of" : " " + subscript(a, true);
      out.push(name);
      continue;
    }
    if (a.k === "big") {
      var words = a.w;
      if (a.name === "lim") {
        if (a.sup) no();
        words += a.sub ? " as " + speak(a.sub, true) : "";
      } else if (a.sub && a.sup) words += " from " + speak(a.sub, true) + " to " + speak(a.sup, true);
      else if (a.sub) words += " over " + speak(a.sub, true);
      else if (a.sup) no();
      out.push(words + " of");
      continue;
    }

    var said = base(a, prev, next, more || (!!a.sup || !!a.sub));
    /* a power on a fraction or a root is on all of it */
    if ((a.sup || a.sub) && (a.k === "frac" || a.k === "root")) said = "open bracket " + base(a, prev, null, false) + " close bracket";
    /* "cdot" and "times" between vectors are the dot and the cross */
    if (a.k === "op" && a.w === "times" && ((prev && prev.vector) || (next && next.vector))) said = a.dot ? "dot" : "cross";
    /* the dot of a hydrate, "Cu S O 4 dot 5 H 2 O" */
    if (a.dot && a.w === "times" && prev && prev.sub && prev.sub.length === 1 && prev.sub[0].k === "num") said = "dot";
    if (a.sub) said += " " + subscript(a, more || !!a.sup);
    if (a.sup) said += " " + power(a, next, more);
    out.push(said);
  }
  return out.join(" ");
}

export function mathWords(source) {
  var src = String(source);
  if (mathText(src) === null) return NOTE; /* the screen shows it as written */
  try {
    var said = speak(reader(src)(), false)
      .replace(/ +([,.:])/g, "$1").replace(/,+(?=[,.:])/g, "").replace(/,+$/, "").replace(/ {2,}/g, " ").trim();
    return said || NOTE;
  } catch (e) {
    if (e === CANNOT) return NOTE;
    throw e;
  }
}
