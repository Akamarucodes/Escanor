/* Keeps keyboard focus on the same control when a Settings panel is built again (P164). No imports, so it can be tested alone.

   key-ui.js and perm-ui.js empty their panel and build it anew after every action, so the focused control is removed and focus falls
   back to the page body. createFocusKeeper(box, doc) gives a function that wraps one such build: it notes which control had focus (by
   class name and aria-label) and focuses the matching one afterwards. While that control is disabled (an action is running) the note is
   kept for the next build. A control that is gone is not replaced by another one (a second Revoke must not land under the Enter key),
   and focus the user has moved elsewhere in the meantime is left there. */
export function createFocusKeeper(box, doc) {
  var want = null;
  function matches(el) { return el.className === want.cls && el.getAttribute("aria-label") === want.label; }
  return function (build) {
    var active = doc.activeElement;
    if (active && active !== box && box.contains(active)) want = { cls: active.className, label: active.getAttribute("aria-label") };
    else if (active && active !== doc.body) want = null;
    build();
    if (!want) return;
    var found = Array.prototype.filter.call(box.querySelectorAll("button, input, select"), matches)[0];
    if (!found) { want = null; return; }
    if (found.disabled) return;
    found.focus();
    want = null;
  };
}
