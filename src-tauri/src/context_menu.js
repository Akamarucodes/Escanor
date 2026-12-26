/* P185: the web view's own right-click menu on empty space is "Reload". It throws away the page while an answer or a Live
   conversation goes on unseen in the app. No menu there; text boxes and selected text keep theirs (Copy, Paste, Look Up).
   navguard.rs puts this into the desktop window only: the web version keeps the browser's menu. */
(function () {
  "use strict";
  var BOXES = ["text", "password", "search", "url", "email", "number", "tel"];

  function textBox(el) {
    if (!el) return false;
    return el.tagName === "TEXTAREA" || el.isContentEditable === true || (el.tagName === "INPUT" && BOXES.indexOf(el.type) !== -1);
  }

  function onSelection(sel, x, y) {
    if (!sel || sel.isCollapsed) return false;
    for (var i = 0; i < sel.rangeCount; i++) {
      var rects = sel.getRangeAt(i).getClientRects();
      for (var j = 0; j < rects.length; j++) {
        var r = rects[j];
        if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return true;
      }
    }
    return false;
  }

  document.addEventListener("contextmenu", function (ev) {
    if (!textBox(ev.target) && !onSelection(window.getSelection(), ev.clientX, ev.clientY)) ev.preventDefault();
  }, true);
})();
