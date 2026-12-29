/* Following a reply as it arrives (P235): returns follow(force), which shows the end of `box`. No imports, so it can be tested alone. */
export function followScroll(box) {
  var follows = true, last = 0;
  /* Only the reader moves the place up, so that ends the following; new text grows the box and moves nothing. The bounce of a trackpad past
     the end also goes up, but stays at the end. It begins again near the end, when the reader went down there. */
  function look() {
    var top = box.scrollTop, gap = box.scrollHeight - top - box.clientHeight;
    if (gap < 1) follows = true; else if (top < last) follows = false; else if (top > last && gap < 40) follows = true;
    last = top;
  }
  box.addEventListener("scroll", look);
  return function (force) {
    look(); /* the reader may have moved and the scroll event not come yet */
    if (force) follows = true;
    if (!follows) return;
    box.scrollTop = box.scrollHeight;
    last = box.scrollTop;
  };
}
