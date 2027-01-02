/* P270: a LaTeX formula as ordinary symbols, for the screen. mathText(source) answers the symbols, or null when the formula holds anything
   that cannot be shown faithfully (an unknown command, a matrix, unbalanced braces): the caller then leaves it as it was written.
   A wrong formula is worse than a raw one, so brackets are added wherever dropping the two-level fraction or root bar could change the meaning. */

var REACH = 1000, DEEPEST = 20;

function table(text) {
  var out = Object.create(null), all = text.split(" ");
  for (var i = 0; i + 1 < all.length; i += 2) out[all[i]] = all[i + 1];
  return out;
}
var SYMBOLS = table("alpha α beta β gamma γ delta δ epsilon ε varepsilon ε zeta ζ eta η theta θ vartheta ϑ iota ι kappa κ lambda λ mu μ nu ν xi ξ pi π rho ρ " +
  "sigma σ tau τ upsilon υ phi φ varphi φ chi χ psi ψ omega ω Gamma Γ Delta Δ Theta Θ Lambda Λ Xi Ξ Pi Π Sigma Σ Phi Φ Psi Ψ Omega Ω " +
  "infty ∞ partial ∂ nabla ∇ hbar ℏ ell ℓ angle ∠ triangle △ degree ° prime ′ ldots … cdots … dots … int ∫ oint ∮ sum ∑ prod ∏ forall ∀ exists ∃ " +
  "uparrow ↑ downarrow ↓ langle ⟨ rangle ⟩ AA Å");
/* operators that stand with a space on each side when something is on their left */
var OPERATORS = table("times × cdot · pm ± mp ∓ le ≤ leq ≤ ge ≥ geq ≥ ne ≠ neq ≠ approx ≈ equiv ≡ propto ∝ sim ∼ simeq ≃ ll ≪ gg ≫ to → rightarrow → " +
  "longrightarrow ⟶ leftarrow ← leftrightarrow ↔ Rightarrow ⇒ Leftarrow ⇐ Leftrightarrow ⇔ implies ⇒ iff ⇔ mapsto ↦ rightleftharpoons ⇌ in ∈ notin ∉ " +
  "subset ⊂ subseteq ⊆ cup ∪ cap ∩ perp ⊥ parallel ∥ therefore ∴ because ∵ div ÷ ast ∗ circ ∘");
var FUNCTIONS = table("sin sin cos cos tan tan cot cot sec sec csc csc arcsin arcsin arccos arccos arctan arctan sinh sinh cosh cosh tanh tanh " +
  "log log ln ln exp exp lim lim max max min min det det");
var PLAIN = { "{": "{", "}": "}", "%": "%", "$": "$", "&": "&", "#": "#", "_": "_", "|": "‖" };
var GAPS = { ",": " ", ";": " ", ":": " ", " ": " ", quad: " ", qquad: " ", "!": "" };
var ACCENTS = { vec: "\u20d7", hat: "\u0302", bar: "\u0304", overline: "\u0304", dot: "\u0307", ddot: "\u0308", tilde: "\u0303" };
var WORDS = { text: 1, textbf: 1, textit: 1, operatorname: 1 };
var STYLES = { mathrm: 1, mathbf: 1, mathit: 1, mathsf: 1 };

var SUP = table("0 ⁰ 1 ¹ 2 ² 3 ³ 4 ⁴ 5 ⁵ 6 ⁶ 7 ⁷ 8 ⁸ 9 ⁹ + ⁺ - ⁻ = ⁼ ( ⁽ ) ⁾ a ᵃ b ᵇ c ᶜ d ᵈ e ᵉ i ⁱ k ᵏ m ᵐ n ⁿ t ᵗ x ˣ y ʸ");
var SUB = table("0 ₀ 1 ₁ 2 ₂ 3 ₃ 4 ₄ 5 ₅ 6 ₆ 7 ₇ 8 ₈ 9 ₉ + ₊ - ₋ = ₌ ( ₍ ) ₎ a ₐ e ₑ h ₕ i ᵢ j ⱼ k ₖ l ₗ m ₘ n ₙ o ₒ p ₚ r ᵣ s ₛ t ₜ u ᵤ v ᵥ x ₓ");

/* what makes the top or the bottom of a fraction more than one thing, typed as a sign or written as a command */
var JOINS = /[\s\/+=<>\-−–×·⋅÷±∓≤≥≠≈∗]/;

var CANNOT = {};
function no() { throw CANNOT; }

/* a piece of the formula: k is what it is (sym, fn, frac, root, op, slash, open, close, space) and s how it reads */
function piece(k, s) { return { k: k, s: s }; }
function isFactor(p) { return !!p && (p.k === "sym" || p.k === "fn" || p.k === "frac" || p.k === "root" || p.k === "open"); }
function endsValue(p) { return !!p && (p.k === "sym" || p.k === "close" || p.k === "frac" || p.k === "root"); }

function beside(list, i, step) {
  for (var j = i + step; j >= 0 && j < list.length; j += step) if (list[j].k !== "space") return list[j];
  return null;
}

/* the text of the pieces: where a fraction or a root would run into its neighbours it gets brackets */
function join(list) {
  var out = "", glued = false;
  list.forEach(function (p, i) {
    var prev = beside(list, i, -1), next = beside(list, i, 1), s = p.s;
    if (p.k === "space") { if (!glued) out += " "; return; }
    glued = false;
    if (p.k === "fn" && endsValue(list[i - 1])) s = " " + s;
    if (p.open && isFactor(list[i + 1]) && list[i + 1].k !== "open") s += " ";
    if (p.k === "frac") {
      var free = (!prev || prev.k === "op" || prev.k === "open") && (!next || next.k === "op" || next.k === "close");
      if (!free) s = "(" + s + ")";
    } else if (p.k === "root" && p.bare && isFactor(next)) {
      s = p.sign + "(" + p.bare + ")";
    } else if (p.spaced) {
      if (endsValue(prev)) s = " " + s + " ";
      else glued = true;
    } else if (p.k === "fn" && !p.powered && isFactor(list[i + 1]) && list[i + 1].k !== "open") {
      s += " ";
    }
    out += s;
  });
  return out.replace(/ {2,}/g, " ").trim();
}

function script(text, map, mark) {
  var tight = text.replace(/ /g, ""), out = "";
  for (var ch of tight) {
    if (map[ch] === undefined) return mark + (Array.from(tight).length === 1 || /^\d+$/.test(tight) ? tight : "(" + text + ")");
    out += map[ch];
  }
  return out || no();
}

function reader(src) {
  var at = 0;

  function spaces() { while (/\s/.test(src[at] || "")) at++; }

  /* the next argument of a command: a {group}, a command or one character */
  function argument(depth) {
    spaces();
    if (src[at] === "{") { at++; return group(depth + 1, true); }
    if (at >= src.length || src[at] === "}") no();
    var list = [];
    if (src[at] === "\\") command(list, depth + 1, true);
    else character(list, true);
    return list;
  }

  /* the words of \text{...}: taken as they are, with no commands inside */
  function words() {
    spaces();
    if (src[at] !== "{") no();
    var end = src.indexOf("}", at + 1);
    if (end < 0) no();
    var body = src.slice(at + 1, end).replace(/\\([%$&#_ ])/g, "$1");
    if (/[\\{$]/.test(body)) no();
    at = end + 1;
    return body;
  }

  function addWords(list, text) {
    if (/^ /.test(text)) list.push(piece("space", " "));
    if (text.trim()) list.push(piece("sym", text.trim()));
    if (/ $/.test(text)) list.push(piece("space", " "));
  }

  function fraction(depth) {
    var top = argument(depth), under = argument(depth);
    var a = join(top), b = join(under);
    if (!a || !b) no();
    var loose = top.some(function (p) { return p.k === "op" || p.k === "slash" || p.k === "space" || p.k === "frac"; }) || JOINS.test(a);
    var alone = under.filter(function (p) { return p.k !== "space"; });
    var single = alone.length === 1 && (alone[0].k === "root" || (alone[0].k === "sym" && !JOINS.test(alone[0].base || alone[0].s)));
    /* dy/dx and Δv/Δt are read as they are */
    var head = /^([d∂Δ])[²³ⁿ]?\p{L}?$/u.exec(a);
    if (head && new RegExp("^" + head[1] + "\\p{L}[²³ⁿ]?$", "u").test(b)) single = true;
    return piece("frac", (loose ? "(" + a + ")" : a) + "/" + (single ? b : "(" + b + ")"));
  }

  function root(depth) {
    var sign = "√";
    spaces();
    if (src[at] === "[") {
      var end = src.indexOf("]", at);
      var n = end < 0 ? "" : src.slice(at + 1, end).trim();
      sign = n === "3" ? "∛" : n === "4" ? "∜" : n === "2" ? "√" : no();
      at = end + 1;
    }
    var inner = join(argument(depth));
    if (!inner) no();
    var bare = /^(\d+(\.\d+)?|\p{L})$/u.test(inner) ? inner : "";
    var p = piece("root", bare ? sign + inner : sign + "(" + inner + ")");
    p.bare = bare; p.sign = sign;
    return p;
  }

  function command(list, depth, alone) {
    at++; /* the backslash */
    var m = /^[A-Za-z]+/.exec(src.slice(at, at + 24));
    var name = m ? m[0] : src[at] || "";
    at += name.length || 1;
    if (SYMBOLS[name] !== undefined) {
      list.push(piece("sym", SYMBOLS[name]));
      var gap = /^\s+(?=[A-Za-z0-9]|\\([A-Za-z]+))/.exec(src.slice(at, at + 40)); /* "\Delta H" is ΔH, as TeX sets it */
      if (!alone && gap && !(gap[1] && OPERATORS[gap[1]])) at += gap[0].length;
    } else if (OPERATORS[name] !== undefined) {
      var op = piece(name === "div" ? "slash" : "op", OPERATORS[name]);
      op.spaced = true;
      list.push(op);
    } else if (FUNCTIONS[name] !== undefined) list.push(piece("fn", name));
    else if (name === "frac" || name === "dfrac" || name === "tfrac") {
      var before = beside(list, list.length, -1), part = fraction(depth);
      if (before && /^\d+$/.test(before.s) && /^\d+\/\d+$/.test(part.s)) no(); /* "2\frac{1}{3}" is a mixed number, not a product */
      list.push(part);
    }
    else if (name === "sqrt") list.push(root(depth));
    else if (WORDS[name]) addWords(list, words());
    else if (STYLES[name]) {
      var inner = argument(depth);
      if (inner.some(function (p) { return p.k === "frac" || p.k === "root"; })) list.push.apply(list, inner);
      else list.push(piece("sym", join(inner) || no()));
    }
    else if (ACCENTS[name]) {
      var letter = join(argument(depth));
      if (!/^\p{L}$/u.test(letter)) no();
      list.push(piece("sym", letter + ACCENTS[name]));
    } else if (name === "left" || name === "right") {
      spaces();
      if (name === "right") while (list.length && list[list.length - 1].k === "space") list.pop();
      if (src[at] === ".") at++;
      else {
        if (src[at] === "\\") command(list, depth);
        else character(list, false);
        var edge = list[list.length - 1];
        if (edge) edge.k = name === "left" ? "open" : "close";
      }
      if (name === "left") spaces();
    } else if (GAPS[name] !== undefined) list.push(piece("space", GAPS[name]));
    else if (PLAIN[name] !== undefined) list.push(piece("sym", PLAIN[name]));
    else no();
  }

  function character(list, one) {
    var rest = src.slice(at, at + 40);
    var number = !one && /^\d+(\.\d+)?/.exec(rest);
    if (at >= src.length) no();
    var ch = number ? number[0] : String.fromCodePoint(src.codePointAt(at));
    at += ch.length;
    if (/^[&#$`]$/.test(ch)) no();
    if (/^\s$/.test(ch) || ch === "~") { list.push(piece("space", " ")); return; }
    if (ch === "'") { list.push(piece("sym", "′")); return; }
    var kind = /^[=+\-<>,;:.]$/.test(ch) ? "op" : ch === "/" ? "slash" : ch === "(" || ch === "[" ? "open" : ch === ")" || ch === "]" ? "close" : "sym";
    list.push(piece(kind, ch));
  }

  function attach(list, map, mark, text) {
    while (list.length && list[list.length - 1].k === "space") list.pop();
    var last = list[list.length - 1];
    if (!last) { list.push(piece("sym", "")); last = list[0]; }
    if (last.k === "frac" || last.k === "root") last = list[list.length - 1] = piece("sym", "(" + last.s + ")");
    if (last.base === undefined) last.base = last.s;
    /* ^\circ is the degree sign and ^\prime the prime: both are raised already */
    var added = mark === "^" && (text === "∘" || text === "°") ? "°" : mark === "^" && text === "′" ? "′" : script(text, map, mark);
    last.s += added;
    last.open = added.charAt(0) === mark && added.charAt(added.length - 1) !== ")"; /* written as "^x": its end must show */
    if (last.k === "fn") last.powered = true;
  }

  function group(depth, braced) {
    if (depth > DEEPEST) no();
    var list = [];
    while (at < src.length) {
      var ch = src[at];
      if (ch === "}") {
        if (!braced) no();
        at++;
        return list;
      }
      if (ch === "{") { at++; list.push.apply(list, group(depth + 1, true)); } /* the braces are not seen, and what is inside meets its neighbours */
      else if (ch === "\\") command(list, depth);
      else if (ch === "^" || ch === "_") { at++; attach(list, ch === "^" ? SUP : SUB, ch, join(argument(depth))); }
      else character(list, false);
    }
    if (braced) no();
    return list;
  }

  return function () { return join(group(0, false)); };
}

export function mathText(source) {
  var src = String(source);
  if (src.length > REACH) return null;
  try { return reader(src)() || null; } catch (e) {
    if (e === CANNOT) return null;
    throw e;
  }
}
