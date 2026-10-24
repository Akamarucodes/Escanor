import { existsSync, readFileSync } from "node:fs";

const orbPath = new URL("../src/orb.js", import.meta.url);
const required = [
  "export function createOrb(",
  "export const ORB_STATES",
  "idle",
  "listening",
  "working",
  "speaking",
  "PHI",
  "drawToolDiamond",
];

if (!existsSync(orbPath)) {
  console.error("check:orb failed: src/orb.js is missing");
  process.exit(1);
}

const orb = readFileSync(orbPath, "utf8");
const missing = required.filter((needle) => !orb.includes(needle));
const prohibited = [/kanji/i, /220,\s*255,\s*235/].filter((pattern) => pattern.test(orb));

if (missing.length || prohibited.length) {
  if (missing.length) console.error(`check:orb failed: missing ${missing.join(", ")}`);
  if (prohibited.length) console.error(`check:orb failed: prohibited ${prohibited.join(", ")}`);
  process.exit(1);
}

console.log("check:orb passed: orb module exports and palette checks are present");
