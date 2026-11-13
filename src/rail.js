/* Sidebar shrink/grow effect. On a wide window a click on the ESCANOR logo at the top of the rail shrinks it to a slim
   icon strip and grows it back; the choice is remembered in localStorage. On a narrow window the rail is a slide-over
   panel and the same click closes it, while the tab bar button (shown only there) opens it (class "open"). The class "rail-anim" is added only by a click, so
   restoring the saved state at start never plays an animation. */

export var STORAGE_KEY = "escanor.railCollapsed";

/* storage: anything with getItem (localStorage). Blocked or missing storage means "not collapsed". */
export function readCollapsed(storage) {
  try { return !!storage && storage.getItem(STORAGE_KEY) === "1"; } catch (e) { return false; }
}

export function applyRail(app, button, collapsed) {
  if (app && app.classList) {
    if (collapsed) app.classList.add("rail-collapsed"); else app.classList.remove("rail-collapsed");
  }
  if (button && typeof button.setAttribute === "function") {
    button.setAttribute("aria-expanded", collapsed ? "false" : "true");
    button.setAttribute("aria-label", collapsed ? "Expand sidebar" : "Collapse sidebar");
  }
}

/* Returns the new collapsed state on a wide window; on a narrow window it only flips "open" and returns the
   unchanged collapsed state. */
export function toggleRail(app, button, storage, narrow) {
  if (!app || !app.classList) return false;
  if (narrow) {
    app.classList.toggle("open");
    return app.classList.contains("rail-collapsed");
  }
  var next = !app.classList.contains("rail-collapsed");
  app.classList.add("rail-anim");
  applyRail(app, button, next);
  try { if (storage) storage.setItem(STORAGE_KEY, next ? "1" : "0"); } catch (e) { /* the rail still moves, it is just not remembered */ }
  return next;
}
