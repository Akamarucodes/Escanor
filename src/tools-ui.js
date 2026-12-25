import { diffLines } from "./diff.js";

export const ANALYZE = "analyze_javascript_application";
export const WRITE_FILE = "write_file";
export const RUN_TESTS = "run_tests";
export const REMEMBER = "remember";
export const FORGET = "forget";
export const READ_FILE = "read_file";
export const READ_EVIDENCE = "read_evidence";

export function toolLabel(name, path) {
  if (name === RUN_TESTS) return RUN_TESTS;
  if (name === WRITE_FILE || name === READ_FILE) return name + " · " + String(path || "");
  var parts = String(path || "").split("/").filter(Boolean);
  var last = parts.length ? parts[parts.length - 1] : "";
  return last ? name + " · " + last : String(name || "");
}

export function statusFor(name) {
  if (name === ANALYZE) return "ANALYZING...";
  if (name === WRITE_FILE) return "WRITING FILE...";
  if (name === READ_FILE) return "READING FILE...";
  if (name === READ_EVIDENCE) return "READING EVIDENCE...";
  if (name === RUN_TESTS) return "RUNNING TESTS...";
  if (name === REMEMBER) return "SAVING TO MEMORY...";
  if (name === FORGET) return "REMOVING FROM MEMORY...";
  return "WORKING...";
}

/* The line an Allow card shows when its chat holds text the user did not write (the app marks the request with outside: true). */
export const OUTSIDE_NOTE = "This chat contains text that you did not write: an attached file or image, an analysis, a test output or a file Escanor read. Look at what is asked here before you allow it, because that text can steer what Escanor asks for.";

/* p155: what is on a card must be what is asked. A control character (other than a tab or a line break) and an invisible or direction-changing one is
   shown as <U+XXXX>, as the run-tests card does; only the card changes. The list is sandbox.rs is_invisible_or_direction, and a check compares the two. */
var HIDDEN = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u034f\u061c\u115f\u1160\u180b-\u180f\u200b-\u200f\u2028-\u202e\u2060-\u2064\u2066-\u206f\u3164\ufeff\uffa0\ufff9-\ufffb\u{1d173}-\u{1d17a}\u{e0000}-\u{e007f}\u{e0100}-\u{e01ef}]/gu;
function visible(s) {
  return s.replace(HIDDEN, function (c) { return "<U+" + c.codePointAt(0).toString(16).toUpperCase().padStart(4, "0") + ">"; });
}
/* true when every line break of the text is the two-character Windows one */
function onlyCrlf(s) { return !/(^|[^\r])\n/.test(s); }

/* Marks what is drawn: the path, and the comparison when there is one, otherwise the text. A line ending of two characters is one line break, except in a
   comparison of texts that do not both use it, where the carriage return is part of what changes and is shown. */
function markHidden(view, req) {
  var found = false;
  function mark(s) { var out = visible(s); if (out !== s) found = true; return out; }
  view.path = mark(String(view.path));
  if (view.diff) {
    var crlf = onlyCrlf(req.replaces.text) && onlyCrlf(req.content || "");
    view.diff = Object.assign({}, view.diff, { rows: view.diff.rows.map(function (r) {
      if (r.kind === "gap") return r;
      return Object.assign({}, r, { text: mark(crlf && !r.noEol ? r.text.replace(/\r$/, "") : r.text) });
    }) });
  } else if (view.content !== null) view.content = mark(view.content.replace(/\r\n/g, "\n"));
  if (found) view.note += " Characters that cannot be seen are marked <U+XXXX> on this card; " + (req.name === WRITE_FILE ? "the file is written as it is." : "the text itself is not changed.");
}

export function approvalView(req) {
  var view = approvalBody(req);
  markHidden(view, req || {});
  view.outside = req && req.outside === true ? OUTSIDE_NOTE : "";
  return view;
}

/* The card of a write_file call. req.replaces (p108) is what the app found at the path: missing means nothing is there (a new file),
   { text } is the text of the file that is there now, { note } is why that text is not shown (too large, not text, ...).
   Anything else that is not empty still means a file is there, so the card never calls the write new by mistake. */
var REPLACE_TITLE = "Escanor wants to replace this file in this chat's sandbox folder";
var NEW_NOTE = "Nothing is at this path now, so this makes a new file. The full content is shown below; nothing is written until you allow it.";
var DIFF_NOTE = "A file is already at this path and will be replaced. Lines in red are removed and lines in green are added; unchanged lines are folded. Nothing is written until you allow it.";
var FULL_NOTE = "A file is already at this path and will be replaced by the full content shown below. Nothing is written until you allow it.";

function writeView(req, path) {
  var content = typeof req.content === "string" ? req.content : "";
  var rep = req.replaces;
  if (!rep) {
    return { title: "Escanor wants to write this file in this chat's sandbox folder", path: path, content: content, note: NEW_NOTE, diff: null, replacesNote: "" };
  }
  var known = typeof rep === "object" && typeof rep.text === "string";
  if (known) {
    var d = diffLines(rep.text, content);
    if (d.tooLarge) {
      return { title: REPLACE_TITLE, path: path, content: content, note: FULL_NOTE, diff: null,
        replacesNote: "The file that is there now and the new text are too large to compare line by line, so only the new text is shown." };
    }
    if (!d.changed) {
      return { title: REPLACE_TITLE, path: path, content: content, note: FULL_NOTE, diff: null,
        replacesNote: "This is the same text the file holds now, so allowing it changes nothing." };
    }
    return { title: REPLACE_TITLE, path: path, content: content, note: DIFF_NOTE, diff: d, replacesNote: "" };
  }
  var why = typeof rep === "object" && typeof rep.note === "string" && rep.note ? rep.note : "the app did not say why";
  return { title: REPLACE_TITLE, path: path, content: content, note: FULL_NOTE, diff: null,
    replacesNote: "The text of the file that is there now is not shown (" + why + ")." };
}

function approvalBody(req) {
  var name = req && req.name;
  var path = (req && req.path) || "";
  if (name === ANALYZE) {
    return { title: "Escanor wants to analyse this folder with REA", path: path, content: null,
      note: "Only allow this for software you own or are authorised to analyse. Large folders can take many minutes. There is no time limit: press Stop to end it." };
  }
  if (name === WRITE_FILE) return writeView(req, path);
  if (name === READ_FILE) {
    return { title: "Escanor wants to read this file in this chat's sandbox folder", path: path,
      content: req && typeof req.content === "string" && req.content ? req.content : null,
      note: "The text of the file is sent to the model so it can use it. Only files in this chat's folder can be read. Nothing is read until you allow it." };
  }
  if (name === READ_EVIDENCE) {
    return { title: "Escanor wants to read the saved evidence of an analysis", path: path,
      content: req && typeof req.content === "string" && req.content ? req.content : null,
      note: "Part of the evidence REA saved is sent to the model so it can use it. It can come from an analysis made in another chat, so look at the folder below. Nothing is read until you allow it." };
  }
  if (name === RUN_TESTS) {
    return { title: "Escanor wants to run the tests in this chat's sandbox folder", path: "",
      content: req && typeof req.content === "string" && req.content ? req.content : null,
      note: "Runs node --test on exactly the files listed below, nothing else. Below is the text of each file, and every line of a file's text starts with `| `: a line without it was written by Escanor, such as a note that text is cut off or not shown, so read those. Files that these tests import are not listed or shown. They can write only inside this chat's folder, cannot read your home folder or external drives, cannot use the network and cannot signal other programs (macOS enforces this). Nothing runs until you allow it." };
  }
  if (name === REMEMBER) {
    return { title: "Escanor wants to remember this", path: "",
      content: typeof req.content === "string" ? req.content : "",
      note: "This exact text is saved so Escanor can use it in future chats. Nothing is saved until you allow it." };
  }
  if (name === FORGET) {
    return { title: "Escanor wants to forget this", path: "",
      content: typeof req.content === "string" ? req.content : "",
      note: "The saved fact with this text is removed, so Escanor stops using it in future chats. Nothing is removed until you allow it." };
  }
  return { title: "Escanor wants to run " + String(name || "a tool"), path: path, content: null, note: "" };
}

/* " in chat-7" for the folder a write went into, "" when the result names none */
function inFolder(folder) {
  var last = typeof folder === "string" ? folder.split("/").filter(Boolean).pop() : "";
  return last ? " in " + last : "";
}

export function doneLabel(name, path, summary) {
  var base = toolLabel(name, path);
  if (name === WRITE_FILE && summary && typeof summary.overwrote === "boolean") return base + (summary.overwrote ? " · overwrote" : " · created") + inFolder(summary.folder);
  if (name === READ_EVIDENCE && summary && summary.found === false) return base + " · not found";
  if ((name === READ_FILE || name === READ_EVIDENCE) && summary && typeof summary.text === "string") return base + " · read";
  if (name === RUN_TESTS && summary && typeof summary.passed === "boolean") return base + (summary.passed ? " · passed" : " · failed");
  if (name === REMEMBER && summary && summary.saved === true) return base + " · saved";
  if (name === FORGET && summary && typeof summary.forgotten === "boolean") return base + (summary.forgotten ? " · forgotten" : " · not found");
  return base;
}

/* What is saved in a bot message's `ev` field: the REA evidence, the test results of this answer, or both. */
export function savedEvidence(evidence, testViews, cut) {
  var tests = Array.isArray(testViews) ? testViews : [];
  if (!tests.length && !cut) return evidence || null;
  var out = {};
  if (evidence) Object.keys(evidence).forEach(function (k) { out[k] = evidence[k]; });
  if (tests.length) out.tests = tests;
  if (cut) out.cut = cut;
  return out;
}

/* why a saved reply stopped before it finished (the `cut` mark in `ev`), as the chat shows it under that reply */
var CUT_NOTES = { failed: "Incomplete reply: the run stopped with an error.", stopped: "Incomplete reply: you stopped it." };

/* Reads a saved `ev` back: the evidence card data (only when it has rows), the list of test results, and the note for a
   reply that was cut off ("" for a finished one). */
export function messageParts(ev) {
  var has = ev && typeof ev === "object";
  var cut = has && typeof ev.cut === "string" && Object.prototype.hasOwnProperty.call(CUT_NOTES, ev.cut) ? ev.cut : "";
  return {
    evidence: has && ev.rows ? ev : null,
    tests: has && Array.isArray(ev.tests) ? ev.tests : [],
    note: cut ? CUT_NOTES[cut] : ""
  };
}

export function testView(summary) {
  var s = summary || {};
  var ok = s.passed === true;
  var headline = ok ? "Tests passed" : "Tests failed";
  if (!ok && s.exit_code !== null && s.exit_code !== undefined) headline += " (exit code " + s.exit_code + ")";
  return { ok: ok, headline: headline, output: String(s.output || ""), note: s.truncated ? "Output was cut off." : "" };
}

/* Skills map: one "Saved analysis" node per saved analysis (newest first, as the database lists them). */
export function mapTree(analyses, limit) {
  var max = limit || 12;
  var list = Array.isArray(analyses) ? analyses.slice(0, max) : [];
  var counts = {};
  list.forEach(function (a) { counts[a.name] = (counts[a.name] || 0) + 1; });
  return list.map(function (a) {
    return { n: counts[a.name] > 1 ? a.name + " #" + a.id : a.name, k: "pkg", a: a };
  });
}

/* Detail panel for a saved analysis: only what REA's saved card says, in REA's own wording. */
function savedAt(ms) {
  var d = new Date(ms);
  function p(n) { return (n < 10 ? "0" : "") + n; }
  return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + " " + p(d.getHours()) + ":" + p(d.getMinutes());
}

export function analysisDetail(a, label) {
  var card = (a && a.card) || {};
  var lines = [];
  (card.rows || []).forEach(function (r) { if (r && r.length >= 2) lines.push(r[0] + ": " + r[1]); });
  if (card.confidence) lines.push("REA confidence: " + card.confidence);
  if (card.coverage) lines.push("Coverage: " + card.coverage);
  if (a && typeof a.created_ms === "number" && isFinite(a.created_ms)) lines.push("Saved: " + savedAt(a.created_ms));
  if (a && a.folder) lines.push("Folder: " + a.folder);
  return { kind: "Saved analysis", title: label || (a && a.name ? a.name : "analysis"), lines: lines };
}
