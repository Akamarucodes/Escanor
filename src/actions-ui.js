/* Action log view: every tool call, newest first, with how it was decided (answered on an Allow card, or allowed by an Allow for this chat).
   The rows are plain data computed from what the `load_actions` command returns; the list is built with
   createElement and textContent only (no HTML strings are ever parsed), so a path, a remembered fact or an
   error message can never become markup. Loading and refreshing are wired in main.js. */

var TOOL_LABELS = {
  analyze_javascript_application: "Analyze app",
  write_file: "Write file",
  read_file: "Read file",
  read_evidence: "Read evidence",
  run_tests: "Run tests",
  remember: "Remember",
  forget: "Forget"
};
var OUTCOME_LABELS = { ran: "Allowed, ran", failed: "Allowed, failed", denied: "Denied" };
var MAX_TOOL = 40;

function p2(n) { return (n < 10 ? "0" : "") + n; }

function stamp(ms) {
  if (typeof ms !== "number" || !isFinite(ms)) return "";
  var d = new Date(ms);
  return d.getFullYear() + "-" + p2(d.getMonth() + 1) + "-" + p2(d.getDate()) + " " + p2(d.getHours()) + ":" + p2(d.getMinutes());
}

/* `list` is what load_actions answered, or actions-ctl.js's { failed, list } when it could not be loaded: the rows then carry `failed`. */
export function actionRows(list) {
  if (list && typeof list.failed === "string") {
    var kept = actionRows(list.list);
    kept.failed = list.failed;
    return kept;
  }
  var rows = [];
  if (!Array.isArray(list)) return rows;
  list.forEach(function (a) {
    if (typeof a !== "object" || a === null) return;
    if (typeof a.tool !== "string" || a.tool === "") return;
    if (!Object.prototype.hasOwnProperty.call(OUTCOME_LABELS, a.outcome)) return;
    rows.push({
      time: stamp(a.created_ms),
      tool: Object.prototype.hasOwnProperty.call(TOOL_LABELS, a.tool) ? TOOL_LABELS[a.tool] : a.tool.slice(0, MAX_TOOL),
      outcome: OUTCOME_LABELS[a.outcome],
      kind: a.outcome,
      how: a.decision === "grant" ? "Allowed by a chat grant" : a.decision === "always" ? "Allowed by Always allow" : "",
      detail: typeof a.detail === "string" ? a.detail : "",
      error: typeof a.error === "string" ? a.error : ""
    });
  });
  return rows;
}

export function renderActions(box, rows, doc) {
  var d = doc || document;
  function node(tag, cls, content) {
    var n = d.createElement(tag);
    if (cls) n.className = cls;
    if (content !== undefined) n.textContent = content;
    return n;
  }
  box.textContent = "";
  box.className = "actionlog";
  if (rows.failed) {
    var why = node("div", "al-error", rows.failed);
    why.setAttribute("role", "alert");
    box.appendChild(why);
  }
  if (!rows.length) {
    if (!rows.failed) box.appendChild(node("div", "al-empty", "Nothing has run yet."));
    return box;
  }
  rows.forEach(function (r) {
    var row = node("div", "al-row al-" + r.kind);
    var head = node("div", "al-head");
    head.appendChild(node("span", "al-tool", r.tool));
    head.appendChild(node("span", "al-outcome", r.outcome));
    if (r.how) head.appendChild(node("span", "al-how", r.how));
    head.appendChild(node("span", "al-time", r.time));
    row.appendChild(head);
    if (r.detail) row.appendChild(node("div", "al-detail", r.detail));
    if (r.error) row.appendChild(node("div", "al-error", r.error));
    box.appendChild(row);
  });
  return box;
}
