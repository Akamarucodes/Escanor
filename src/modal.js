/* Modal (P48): keeps keyboard focus and screen readers inside a dialog while it is open. No imports, so it can be tested alone.

   While the dialog is open the page behind it is made inert (the standard `inert` attribute), so Tab cannot reach it. The order
   matters: the dialog is shown before focus moves into it, and the page is made live again before focus goes back to it
   (focus() on an inert element does nothing). Where `inert` is not supported the attribute is simply ignored and the
   dialog behaves as before. */
export function createModal(parts) {
  var dialog = parts.dialog, background = parts.background;
  function focus(el) { if (el && typeof el.focus === "function") el.focus(); }
  return {
    open: function () { dialog.hidden = false; background.inert = true; focus(parts.firstFocus); },
    close: function () { dialog.hidden = true; background.inert = false; focus(parts.returnFocus); },
    isOpen: function () { return !dialog.hidden; }
  };
}
