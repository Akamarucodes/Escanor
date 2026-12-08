// The Copy button next to a link in a reply (markdown.js draws it). createLinkCopy returns the function the chat's click
// handler calls with the clicked element; it answers true when that was a Copy button.
//   o = { clipboard, setTimeout(fn, ms), clearTimeout(id) }
var SHOW_MS = 2000;

export function createLinkCopy(o) {
  var waits = new WeakMap();
  function say(button, word) {
    button.textContent = word;
    o.clearTimeout(waits.get(button));
    waits.set(button, o.setTimeout(function () { button.textContent = "Copy"; }, SHOW_MS));
  }
  return function (target) {
    var button = target && target.closest ? target.closest("button.md-copy") : null;
    if (!button) return false;
    var written;
    // writeText must be called inside the click itself, or the browser refuses it
    try { written = o.clipboard.writeText(button.getAttribute("data-url")); }
    catch (e) { written = Promise.reject(e); }
    Promise.resolve(written).then(function () { say(button, "Copied"); }, function () { say(button, "Copy failed"); });
    return true;
  };
}
