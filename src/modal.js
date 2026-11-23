/* Modal (P48): keeps keyboard focus and screen readers inside a dialog while it is open. No imports, so it can be tested alone.

   While the dialog is open the page behind it is made inert (the standard `inert` attribute), so Tab cannot reach it. The order
   matters: the dialog is shown before focus moves into it, and the page is made live again before focus goes back to it
   (focus() on an inert element does nothing). Where `inert` is not supported the attribute is simply ignored and the
   dialog behaves as before.

   parts.returnFocus is the element to refocus on close, or a function that returns it. A function is asked at close time, so
   the caller can choose a button that is on screen right now (in a narrow window the sidebar, with its Settings button,
   is slid out of view). */
export function createModal(parts) {
  var dialog = parts.dialog, background = parts.background;
  function focus(el) { if (el && typeof el.focus === "function") el.focus(); }
  function returnTarget() { return typeof parts.returnFocus === "function" ? parts.returnFocus() : parts.returnFocus; }
  return {
    open: function () { dialog.hidden = false; background.inert = true; focus(parts.firstFocus); },
    close: function () { dialog.hidden = true; background.inert = false; focus(returnTarget()); },
    isOpen: function () { return !dialog.hidden; }
  };
}
