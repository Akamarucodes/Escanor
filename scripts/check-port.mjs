import { readFileSync } from "node:fs";

const files = ["src/index.html", "src/styles.css", "src/main.js", "src/orb-engine.js", "src/map-engine.js"];
const contents = Object.fromEntries(files.map((file) => [file, readFileSync(file, "utf8")]));
const ids = ["app", "brandOrb", "newChat", "navChat", "navMap", "history", "tabbar", "viewChat", "viewMap", "orb", "status", "scroll", "msgs", "form", "input", "mic", "mapwrap", "mapCanvas", "detail"];
const missing = ids.filter((id) => !contents["src/index.html"].includes(`id="${id}"`));
const required = [["src/styles.css", "--void: #05080c"], ["src/orb-engine.js", "drawToolDiamond"], ["src/main.js", "mapFrame"], ["src/map-engine.js", "stepPhysics"]];
for (const [file, needle] of required) if (!contents[file].includes(needle)) missing.push(`${file}:${needle}`);
const forbidden = files.filter((file) => contents[file].includes("greet"));
if (missing.length || forbidden.length) {
  if (missing.length) console.error(`check:port failed: missing ${missing.join(", ")}`);
  if (forbidden.length) console.error(`check:port failed: forbidden greet in ${forbidden.join(", ")}`);
  process.exit(1);
}
console.log("check:port passed: approved design markers are present");
