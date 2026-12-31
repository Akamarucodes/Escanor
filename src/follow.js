/* Following a reply as it arrives (P235): returns follow(force), which shows the end of `box`. With `jump` (p249) that button is shown while the reader
   is well above the end and takes them back; after a key press focusInput() is called, as the button goes away. No imports, so it can be tested alone.
   p250: while the box is hidden (the Skills map is shown) it has no size and cannot be scrolled: follow leaves the reader's place as it was, and
   follow(true) shows the end once the box is back. A mouse press on the button does not take the cursor from where it is. */
export function followScroll(box, jump, focusInput) {
  var follows = true, last = 0, due = false; /* due: the end is to be shown once the box has a size again */
  function mark() { if (jump) jump.hidden = box.scrollHeight - box.scrollTop - box.clientHeight < 80; }
  /* Only the reader moves the place up, so that ends the following; new text grows the box and moves nothing. The bounce of a trackpad past
     the end also goes up, but stays at the end. It begins again near the end, when the reader went down there. */
  function look() {
    var top = box.scrollTop, gap = box.scrollHeight - top - box.clientHeight;
    if (gap < 1) follows = true; else if (top < last) follows = false; else if (top > last && gap < 40) follows = true;
    last = top;
  }
  box.addEventListener("scroll", function () { look(); mark(); });
  function follow(force) {
    if (!box.clientHeight && !box.scrollHeight) { if (force) due = true; return; }
    look(); /* the reader may have moved and the scroll event not come yet */
    if (force) follows = true;
    if (follows) {
      box.scrollTop = box.scrollHeight;
      last = box.scrollTop;
    }
    mark();
  }
  function sized() { if (due && box.clientHeight) { due = false; follow(true); } else mark(); }
  if (jump) {
    jump.addEventListener("mousedown", function (ev) { ev.preventDefault(); });
    jump.addEventListener("click", function (ev) { follow(true); if (ev.detail === 0 && focusInput) focusInput(); });
    /* these change how far away the end is without any scrolling: an opened card, a loaded picture, a window or an orb that changed size */
    box.addEventListener("toggle", mark, true);
    box.addEventListener("load", mark, true);
    if (typeof ResizeObserver !== "undefined") new ResizeObserver(sized).observe(box);
  }
  return follow;
}
