/* Settings > Permissions view: the folders the user allowed for good (each with a Revoke button) and one "Blocked" switch per tool.
   The rows are plain data computed from what the `load_permissions` command returns; the panel is built with createElement and
   textContent only (no HTML strings are ever parsed), so a folder name can never become markup. Loading and the two actions are
   wired in main.js through perm-ctl.js. */

var TOOL_LABELS = {
  analyze_javascript_application: "Analyze app",
  write_file: "Write file",
  read_file: "Read file",
  read_evidence: "Read evidence",
  run_tests: "Run tests",
  remember: "Remember",
  forget: "Forget"
};
var MAX_TOOL = 40;

function p2(n) { return (n < 10 ? "0" : "") + n; }

function stamp(ms) {
  if (typeof ms !== "number" || !isFinite(ms)) return "";
  var d = new Date(ms);
  return d.getFullYear() + "-" + p2(d.getMonth() + 1) + "-" + p2(d.getDate()) + " " + p2(d.getHours()) + ":" + p2(d.getMinutes());
}

function labelOf(tool) {
  return Object.prototype.hasOwnProperty.call(TOOL_LABELS, tool) ? TOOL_LABELS[tool] : tool.slice(0, MAX_TOOL);
}

export function permissionView(data) {
  var view = { grants: [], tools: [] };
  if (typeof data !== "object" || data === null) return view;
  if (Array.isArray(data.grants)) {
    data.grants.forEach(function (g) {
      if (typeof g !== "object" || g === null) return;
      if (typeof g.id !== "number" || !isFinite(g.id)) return;
      if (typeof g.tool !== "string" || g.tool === "") return;
      if (typeof g.folder !== "string" || g.folder === "") return;
      view.grants.push({ id: g.id, tool: labelOf(g.tool), folder: g.folder, when: stamp(g.created_ms) });
    });
  }
  if (Array.isArray(data.tools)) {
    data.tools.forEach(function (x) {
      if (typeof x !== "object" || x === null) return;
      if (typeof x.tool !== "string" || x.tool === "") return;
      view.tools.push({ tool: x.tool, label: labelOf(x.tool), blocked: x.blocked === true });
    });
  }
  if (typeof data.error === "string" && data.error !== "") view.error = data.error;
  return view;
}

export function renderPermissions(box, view, on, doc) {
  var d = doc || document;
  var handlers = on || {};
  function node(tag, cls, content) {
    var n = d.createElement(tag);
    if (cls) n.className = cls;
    if (content !== undefined) n.textContent = content;
    return n;
  }
  box.textContent = "";
  box.className = "permbox";
  if (view.error) {
    var why = node("div", "kp-error", view.error);
    why.setAttribute("role", "alert");
    box.appendChild(why);
  }
  if (!view.grants.length && (!view.error || view.tools.length)) {
    box.appendChild(node("div", "perm-empty", "No folders are saved for Always allow."));
  }
  view.grants.forEach(function (g) {
    var row = node("div", "perm-grant");
    var head = node("div", "perm-head");
    head.appendChild(node("span", "perm-name", g.tool));
    head.appendChild(node("span", "perm-when", g.when));
    var revoke = node("button", "perm-revoke", "Revoke");
    revoke.type = "button";
    revoke.setAttribute("aria-label", "Revoke Always allow for " + g.folder);
    revoke.addEventListener("click", function () { if (typeof handlers.revoke === "function") handlers.revoke(g.id); });
    head.appendChild(revoke);
    row.appendChild(head);
    row.appendChild(node("div", "perm-folder", g.folder));
    box.appendChild(row);
  });
  view.tools.forEach(function (t) {
    var row = node("label", "perm-tool");
    var check = node("input", "perm-block");
    check.type = "checkbox";
    check.checked = t.blocked;
    check.setAttribute("aria-label", "Blocked: " + t.label);
    check.addEventListener("change", function (ev) {
      if (typeof handlers.block === "function") handlers.block(t.tool, ev.target.checked === true);
    });
    row.appendChild(check);
    row.appendChild(node("span", "perm-label", t.label));
    row.appendChild(node("span", "perm-state", "Blocked"));
    box.appendChild(row);
  });
  return box;
}
