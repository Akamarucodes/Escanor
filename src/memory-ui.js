/* The view of "What Escanor remembers" (P276): one row for each saved fact with a Forget button. Built with createElement and textContent
   only, so a fact can never become markup. Forgetting cannot be undone, so the first click only asks ("Forget it?") and the second does
   it; the second half of a double click does not count, and asking about another row, or leaving the button, takes the question back. */

var EMPTY = "Nothing saved yet. Tell Escanor \u201cremember that \u2026\u201d and it shows an Allow card before it saves anything.";

function p2(n) { return (n < 10 ? "0" : "") + n; }

function day(ms) {
  if (typeof ms !== "number" || !isFinite(ms) || ms <= 0) return "";
  var d = new Date(ms);
  return d.getFullYear() + "-" + p2(d.getMonth() + 1) + "-" + p2(d.getDate());
}

export function memoryView(data) {
  var view = { facts: [], error: "", known: false };
  if (typeof data !== "object" || data === null) return view;
  if (Array.isArray(data.facts)) {
    view.known = true;
    data.facts.forEach(function (f) {
      if (typeof f !== "object" || f === null) return;
      if (typeof f.id !== "number" || !isFinite(f.id)) return;
      if (typeof f.text !== "string" || f.text.trim() === "") return;
      view.facts.push({ id: f.id, text: f.text, when: day(f.created_ms) });
    });
  }
  if (typeof data.error === "string") view.error = data.error;
  return view;
}

export function renderMemory(box, view, on, doc) {
  var d = doc || document;
  function node(tag, cls, content) {
    var n = d.createElement(tag);
    if (cls) n.className = cls;
    if (content !== undefined) n.textContent = content;
    return n;
  }
  box.textContent = "";
  box.className = "membox";
  if (view.error) {
    var why = node("div", "kp-error", view.error);
    why.setAttribute("role", "alert");
    box.appendChild(why);
  }
  if (view.known && !view.facts.length) box.appendChild(node("div", "perm-empty", EMPTY));

  var asking = null; /* puts the button that is asking back to "Forget" */
  view.facts.forEach(function (fact) {
    var row = node("div", "mem-row"), words = node("div", "mem-words");
    words.appendChild(node("div", "mem-text", fact.text));
    if (fact.when) words.appendChild(node("div", "perm-when", "Saved " + fact.when));
    var button = node("button", "mem-forget");
    button.setAttribute("type", "button");
    function rest() {
      button.textContent = "Forget";
      button.setAttribute("aria-label", "Forget: " + fact.text);
      button.removeAttribute("data-armed");
    }
    rest();
    button.addEventListener("click", function (ev) {
      if (ev && ev.detail > 1) return;
      if (button.getAttribute("data-armed") !== "yes") {
        if (asking) asking();
        asking = rest;
        button.textContent = "Forget it?";
        button.setAttribute("aria-label", "Confirm: forget " + fact.text);
        button.setAttribute("data-armed", "yes");
        return;
      }
      button.disabled = true;
      on.forget(fact.id);
    });
    button.addEventListener("blur", rest);
    row.appendChild(words);
    row.appendChild(button);
    box.appendChild(row);
  });
}
