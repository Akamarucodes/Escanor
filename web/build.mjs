/* Static build of the web version (P85b). `npm run build:web` (or `node web/build.mjs [folder]`) writes a folder of plain static files any web server can
   serve (a page of ES modules does not load from file://): the window code (src/), the web files (web/) and a changed index.html. It is not a check, so the
   gate does not run it; scripts/check-web-build.mjs builds into a temporary folder and tests the result.

   The page differs from src/index.html in two places only: a Content-Security-Policy meta that allows the page's own files and the two providers' hosts
   (taken from web/providers.js) and nothing else, and the boot script that installs the shim (web/boot.js) before src/main.js runs. The splash window of
   the desktop app is not copied.

   This build never deletes anything. It writes into a folder that does not exist yet or is empty, and refuses any other folder (a finished build included),
   so it can never remove what someone keeps there. Without a folder argument it makes a new one named after the time under dist-web/. It also refuses the
   repository, the folders that hold it, and anything inside it except dist-web, judged by where the path really leads (links are followed). */

import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync, copyFileSync, statSync, lstatSync, realpathSync } from "node:fs";
import { resolve, join, dirname, basename, relative, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { PROVIDERS } from "./providers.js";

function policy() {
  return [
    "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "font-src 'self'",
    "connect-src " + PROVIDERS.map(function (p) { return p.host; }).join(" "),
    "object-src 'none'", "base-uri 'none'", "form-action 'none'"
  ].join("; ");
}

function once(text, anchor) {
  var first = text.indexOf(anchor);
  if (first === -1 || text.indexOf(anchor, first + 1) !== -1) throw new Error("src/index.html must hold " + anchor + " exactly once; the web build cannot place its two additions.");
}

/* The desktop page with the policy meta after the charset meta and the boot script before main.js. */
export function webPage(original) {
  var charset = '<meta charset="UTF-8" />', main = '<script type="module" src="main.js"></script>';
  once(original, charset); once(original, main);
  return original
    .replace(charset, function () { return charset + '\n    <meta http-equiv="Content-Security-Policy" content="' + policy() + '" />'; })
    .replace(main, function () { return '<script type="module" src="web/boot.js"></script>\n    ' + main; });
}

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(function (d) { return d.isDirectory() ? walk(join(dir, d.name)) : [join(dir, d.name)]; });
}

function refuse(out, why) { return new Error("Refusing to build into " + out + ": " + why); }

/* The real place a path leads to: every link on it is followed, and the parts that do not exist yet are added as written. Without this a link
   inside a new folder's path (a folder that points into src/, say) would pass the checks below and then write into the repository. */
function real(p, asked) {
  var rest = [], cur = p;
  for (;;) {
    var found = true;
    try { lstatSync(cur); } catch (e) { found = false; }
    if (found) break;
    var up = dirname(cur);
    if (up === cur) break;
    rest.unshift(basename(cur)); cur = up;
  }
  var base;
  try { base = realpathSync(cur); } catch (e) { throw refuse(asked, "a link on its path points nowhere."); }
  return rest.length ? join.apply(null, [base].concat(rest)) : base;
}

/* Two paths are the same folder when the disk says so (same device and file number). Comparing their text is not enough: on a disk that ignores the
   case of letters (the macOS default) one folder has many spellings. */
function sameFolder(a, b) {
  try {
    var x = statSync(a, { bigint: true }), y = statSync(b, { bigint: true });
    return x.dev === y.dev && x.ino === y.ino;
  } catch (e) { return false; }
}

/* The path and every folder above it, the path itself first. */
function upwards(p) {
  var list = [p];
  while (dirname(p) !== p) { p = dirname(p); list.push(p); }
  return list;
}

function checkOutput(root, out) {
  var realRoot = real(root, out), realOut = real(out, out);
  if (upwards(realRoot).some(function (d) { return sameFolder(d, realOut); })) throw refuse(out, "that is the repository or a folder that holds it.");
  var repo = upwards(realOut).find(function (d) { return sameFolder(d, realRoot); });
  if (repo !== undefined) {
    var first = relative(repo, realOut).split(sep)[0];
    if (first !== "dist-web" && !sameFolder(join(repo, first), join(realRoot, "dist-web"))) throw refuse(out, "inside the repository only dist-web is allowed.");
  }
  if (existsSync(out)) {
    if (!statSync(out).isDirectory()) throw refuse(out, "it is a file.");
    if (readdirSync(out).length > 0) throw refuse(out, "it is not empty. The build never deletes anything: give a new or empty folder.");
  }
}

/* Writes the site into `out`. Returns { files }: every file written, as paths relative to out, sorted. */
export function buildWeb(o) {
  var root = resolve(o.root), out = resolve(o.out);
  checkOutput(root, out);
  var page = webPage(readFileSync(join(root, "src", "index.html"), "utf8"));

  var plan = [], fonts = join(root, "src", "fonts");
  readdirSync(join(root, "src"), { withFileTypes: true }).forEach(function (d) {
    if (d.isFile() && /\.js$/.test(d.name)) plan.push([join(root, "src", d.name), d.name]);
  });
  plan.push([join(root, "src", "styles.css"), "styles.css"], [join(root, "src", "fonts.css"), "fonts.css"]);
  walk(fonts).forEach(function (f) { plan.push([f, "fonts/" + f.slice(fonts.length + 1).split(sep).join("/")]); });
  readdirSync(join(root, "web")).forEach(function (n) { if (/\.js$/.test(n)) plan.push([join(root, "web", n), "web/" + n]); }); /* build.mjs is not .js, so the build script is not copied */

  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "index.html"), page);
  plan.forEach(function (pair) {
    var to = join(out, pair[1]);
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(pair[0], to);
  });
  return { files: ["index.html"].concat(plan.map(function (p) { return p[1]; })).sort() };
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  var root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  var stamp = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, "");
  var out = process.argv[2] ? resolve(process.argv[2]) : join(root, "dist-web", "build-" + stamp);
  try {
    var made = buildWeb({ root: root, out: out });
    console.log("Built " + made.files.length + " files into " + out + ".");
    console.log("Serve that folder with any static web server, for example: python3 -m http.server -d " + JSON.stringify(out) + " 8080");
  } catch (e) {
    console.error(e && e.message ? e.message : String(e));
    process.exit(1);
  }
}
