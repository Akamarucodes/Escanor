// Behaviour tests for the colouring of code blocks (src/highlight.js). It only splits the code into parts: joined, the parts
// must always be the code itself, so what is read on screen is what Copy takes (p266).
let m = {};
try { m = await import('../src/highlight.js'); } catch (e) { console.log('     cannot load src/highlight.js: ' + e.message); }

const checks = [];
function check(name, fn) {
  let ok = false;
  try { ok = fn() === true; } catch (e) { console.log('     threw: ' + e.message); }
  checks.push([name, ok]);
}
const H = (code, lang) => m.highlight(code, lang);
const join = (parts) => parts.map((p) => p.v).join('');
/* the parts of one kind: c comment, s string, n number, k keyword */
const of = (code, lang, kind) => H(code, lang).filter((p) => p.k === kind).map((p) => p.v);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

check('a language it does not know, and no language, give null', () => H('x = 1', 'brainfuck') === null && H('x = 1', '') === null && H('x = 1') === null);
check('a fence named like a property of every object is no language', () => ['__proto__', 'constructor', 'toString', 'hasOwnProperty'].every((l) => H('a', l) === null));
check('the name of a language is read in any case', () => same(of('const a = 1', 'JS', 'k'), ['const']) && same(of('def f():', 'Python', 'k'), ['def']));
check('the parts joined are the code', () => {
  const code = 'const a = "x"; // y\n/* z\n */ `t\n${a}` 0x1f \'q\\\'r\'\n\t  end';
  return ['js', 'ts', 'py', 'rust', 'sh', 'json', 'sql', 'c', 'java', 'go', 'yaml'].every((l) => join(H(code, l)) === code);
});
check('plain text next to plain text is one part', () => H('a b c . ( ) d', 'js').length === 1);
check('js: keywords, strings, numbers and comments', () => {
  const code = 'const n = 42; return "hi" + \'yo\'; // done';
  return same(of(code, 'js', 'k'), ['const', 'return']) && same(of(code, 'js', 'n'), ['42']) && same(of(code, 'js', 's'), ['"hi"', "'yo'"]) && same(of(code, 'js', 'c'), ['// done']);
});
check('a keyword after a dot or inside a longer word is a name', () => same(of('a.default + returned + $if + if_ + x2', 'js', 'k'), []) && same(of('x2 = y10', 'js', 'n'), []));
check('comment marks inside a string are part of the string, and quotes inside a comment part of the comment', () =>
  same(of('"// no" + 1', 'js', 'c'), []) && same(of('// it\'s "x"', 'js', 's'), []) && same(of('// it\'s "x"', 'js', 'c'), ['// it\'s "x"']));
check('an escaped quote does not end a string', () => same(of('"a\\"b" + 1', 'js', 's'), ['"a\\"b"']));
check('a quote with no partner on its line is plain, and the next line is read as usual', () => {
  const code = "don't\nconst a = 'b';";
  return same(of(code, 'js', 's'), ["'b'"]) && same(of(code, 'js', 'k'), ['const']);
});
check('a template and a block comment run over lines; left open they run to the end', () =>
  same(of('`a\nb` + 1', 'js', 's'), ['`a\nb`']) && same(of('/* a\nb */ x', 'js', 'c'), ['/* a\nb */']) && same(of('/* a\nb', 'js', 'c'), ['/* a\nb']) && same(of('`a\nb', 'js', 's'), ['`a\nb']));
check('python: # is a comment, // is not, and three quotes run over lines', () => {
  const code = 'a = 7 // 2  # half\ns = """x\n# y\n""" + f"z"';
  return same(of(code, 'py', 'c'), ['# half']) && same(of(code, 'py', 's'), ['"""x\n# y\n"""', '"z"']) && same(of(code, 'py', 'n'), ['7', '2']);
});
check('shell: # starts a comment only after a space or at the start, and single quotes take no escapes', () =>
  same(of('echo ${#x} a#b # c', 'bash', 'c'), ['# c']) && same(of('# top\nls', 'sh', 'c'), ['# top']) && same(of("echo 'a\\' b 'c'", 'sh', 's'), ["'a\\'", "'c'"]));
check('rust: a lifetime is not a string, a character is one', () =>
  same(of("fn f<'a>(x: &'a str) { let c = 'x'; let n = '\\n'; }", 'rust', 's'), ["'x'", "'\\n'"]) && same(of("fn f<'a>(x: &'a str) {}", 'rs', 'k'), ['fn']));
check('json: strings, numbers and the three words', () => {
  const code = '{"a": [1.5e3, true, null], "b": "c"}';
  return same(of(code, 'json', 's'), ['"a"', '"b"', '"c"']) && same(of(code, 'json', 'n'), ['1.5e3']) && same(of(code, 'json', 'k'), ['true', 'null']);
});
check('yaml: an apostrophe inside a word opens nothing', () => same(of("a: don't stop, it's 'ok'", 'yaml', 's'), ["'ok'"]));
check('sql: -- is a comment and keywords count in any case', () => same(of("select * FROM t -- all", 'sql', 'k'), ['select', 'FROM']) && same(of("select * from t -- all", 'sql', 'c'), ['-- all']));
check('code longer than the limit is left plain, so a long reply is not slowed down', () => H('a'.repeat(m.MAX_COLOR + 1), 'js') === null && H('a'.repeat(m.MAX_COLOR), 'js') !== null);

const cpuMs = () => { const u = process.cpuUsage(); return (u.user + u.system) / 1000; };
check('the worst code up to the limit is still coloured quickly', () => {
  const t0 = cpuMs();
  for (const bit of ['"', '\\"', "'", "'\\", '/*', '*', '`', '#', '"""', "'''", '<', 'a.', '1.', '\\', '$', ' #']) {
    for (const lang of ['js', 'py', 'sh', 'rust', 'yaml', 'sql']) {
      const code = bit.repeat(Math.floor(m.MAX_COLOR / bit.length));
      if (join(H(code, lang)) !== code) return false;
    }
  }
  const ms = cpuMs() - t0;
  if (ms >= 4000) console.log('     took ' + ms + ' ms');
  return ms < 4000;
});
check('python: a # right after a word is a comment too', () => same(of('a = 1#c', 'py', 'c'), ['#c']));
check('one minus is not a comment in sql', () => same(of('a - b', 'sql', 'c'), []));
check('"/*/" does not close a block comment', () => same(of('/*/ a */ b', 'js', 'c'), ['/*/ a */']));
check('very many quotes with no partner are not looked through again and again', () => {
  const code = '\\"'.repeat(m.MAX_COLOR / 2), t0 = cpuMs();
  for (let k = 0; k < 20; k++) if (H(code, 'js') === null) return false;
  const ms = cpuMs() - t0;
  if (ms >= 1000) console.log('     took ' + ms + ' ms');
  return ms < 1000;
});
check('random code is never changed', () => {
  const bits = ['a', 'if', ' ', '\n', '"', "'", '`', '\\', '/', '*', '#', '-', '.', '1', '=', '(', ')', '[', ']', '@', '<', '>', '$', '{', '}', '\u2028', '\t', '\r', '\u{1F600}'];
  let seed = 5; const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 2147483648 * n); };
  for (let c = 0; c < 4000; c++) {
    let code = ''; for (let k = rnd(50); k > 0; k--) code += bits[rnd(bits.length)];
    for (const lang of ['js', 'py', 'sh', 'rust', 'yaml', 'sql', 'json', 'c']) {
      const parts = H(code, lang);
      if (join(parts) !== code || parts.some((p) => !p.v)) { console.log('     changed: ' + JSON.stringify(code) + ' ' + lang); return false; }
    }
  }
  return true;
});

// p267: everyday code where the colour said the wrong thing.
check('js: comment marks inside a regular expression open no comment', () => {
  const a = "u.replace(/^https?:\\/\\//, ''); let x = 1;", b = 'const re = /\\/*$/;\nconst y = 2;', c = 's.split(/[/*]+/); return 3;';
  return same(of(a, 'js', 'c'), []) && same(of(a, 'js', 'k'), ['let']) && same(of(b, 'js', 'c'), []) && same(of(b, 'js', 'k'), ['const', 'const']) &&
    same(of(c, 'ts', 'c'), []) && same(of(c, 'ts', 'k'), ['return']);
});
check('js: a quote inside a regular expression opens no string', () => {
  const code = 's.replace(/"/g, \'&quot;\').replace(/\'/g, "x"); return /[\'"]/.test(s);';
  return same(of(code, 'js', 's'), ["'&quot;'", '"x"']);
});
check('js: a slash that divides, and a closing tag, are not taken for a regular expression', () =>
  same(of('a = b / 2; // half', 'js', 'c'), ['// half']) && same(of('(a) / (b) // c', 'js', 'c'), ['// c']) && same(of("x = y[0] / n + 'z' / 1 // d", 'js', 'c'), ['// d']) &&
  same(of('return <p>{a}</p>; // e', 'jsx', 'c'), ['// e']) && same(of('<A v={1} /><B w="q" />', 'jsx', 's'), ['"q"']) && same(of('i++ / 2 // f', 'js', 'c'), ['// f']));
check('java, kotlin, swift and c#: three quotes hold text over lines', () => {
  const code = 'String q = """\n  see http://x // "here"\n  """;\nint n = 1;';
  return ['java', 'kotlin', 'swift', 'cs'].every((l) => same(of(code, l, 'c'), []) && same(of(code, l, 's'), ['"""\n  see http://x // "here"\n  """']));
});
check('c#: a backslash ends nothing in an @ string, and two quotes are one', () =>
  same(of('var p = @"C:\\temp\\"; var s = "x";', 'cs', 's'), ['"C:\\temp\\"', '"x"']) && same(of('a = @"say ""hi"" // now";', 'c#', 'c'), []));
check('rust: a string runs over lines', () => {
  const code = 'let q = "SELECT *\n  FROM t"; f(q, "a");';
  return same(of(code, 'rust', 's'), ['"SELECT *\n  FROM t"', '"a"']);
});
check('shell: a quote behind a backslash opens no string', () => same(of("echo it\\'s done # ok 'x'", 'sh', 's'), []) && same(of("echo \\\"a # b", 'bash', 'c'), ['# b']));
check('rust: a raw string ends at its own quote and hashes', () => {
  const code = 'let s = r#"say "hi\\"#; let n = 1; // c';
  return same(of(code, 'rust', 's'), ['"say "hi\\"#']) && same(of(code, 'rust', 'c'), ['// c']);
});
check('p267: lines full of slashes are still coloured quickly', () => {
  const t0 = cpuMs();
  for (const bit of ['=/[', '(/\\', '=/', '/ ', '(/a', ',/[\\']) {
    const code = bit.repeat(Math.floor(m.MAX_COLOR / bit.length));
    if (join(H(code, 'js')) !== code) return false;
  }
  return cpuMs() - t0 < 2000;
});

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
