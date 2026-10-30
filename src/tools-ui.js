export const ANALYZE = "analyze_javascript_application";
export const WRITE_FILE = "write_file";
export const RUN_TESTS = "run_tests";

export function toolLabel(name, path) {
  if (name === RUN_TESTS) return RUN_TESTS;
  if (name === WRITE_FILE) return WRITE_FILE + " · " + String(path || "");
  var parts = String(path || "").split("/").filter(Boolean);
  var last = parts.length ? parts[parts.length - 1] : "";
  return last ? name + " · " + last : String(name || "");
}

export function statusFor(name) {
  if (name === ANALYZE) return "ANALYZING...";
  if (name === WRITE_FILE) return "WRITING FILE...";
  if (name === RUN_TESTS) return "RUNNING TESTS...";
  return "WORKING...";
}

export function approvalView(req) {
  var name = req && req.name;
  var path = (req && req.path) || "";
  if (name === ANALYZE) {
    return { title: "Escanor wants to analyse this folder with REA", path: path, content: null,
      note: "Only allow this for software you own or are authorised to analyse. Large folders can take many minutes." };
  }
  if (name === WRITE_FILE) {
    return { title: "Escanor wants to write this file in its sandbox folder", path: path,
      content: typeof req.content === "string" ? req.content : "",
      note: "If a file already exists at this path it will be replaced. The full content is shown below; nothing is written until you allow it." };
  }
  if (name === RUN_TESTS) {
    return { title: "Escanor wants to run the tests in its sandbox folder", path: "", content: null,
      note: "Runs node --test on the files in the sandbox. Test files can read and write only inside the sandbox, but they can still use the network." };
  }
  return { title: "Escanor wants to run " + String(name || "a tool"), path: path, content: null, note: "" };
}

export function doneLabel(name, path, summary) {
  var base = toolLabel(name, path);
  if (name === WRITE_FILE && summary && typeof summary.overwrote === "boolean") return base + (summary.overwrote ? " · overwrote" : " · created");
  if (name === RUN_TESTS && summary && typeof summary.passed === "boolean") return base + (summary.passed ? " · passed" : " · failed");
  return base;
}

export function testView(summary) {
  var s = summary || {};
  var ok = s.passed === true;
  var headline = ok ? "Tests passed" : "Tests failed";
  if (!ok && s.exit_code !== null && s.exit_code !== undefined) headline += " (exit code " + s.exit_code + ")";
  return { ok: ok, headline: headline, output: String(s.output || ""), note: s.truncated ? "Output was cut off." : "" };
}
