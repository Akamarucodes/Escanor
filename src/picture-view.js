/* A picture in the chat, seen large (P206): click it, or press Enter or Space on it; click anywhere or press Escape to close.
   createPictureView(o) watches the message list and makes every picture in it (img.msg-img) a button that can be focused, then
   shows the pressed one over the whole window. The picture is the one already on the page: nothing is fetched or sent.
     o.doc        the page's element maker (createElement, body)    o.box        the message list
     o.background made inert while the view is open (the app)       o.fallback   focused on close when the picture is gone
     o.Observer   MutationObserver: the list is redrawn often, so pictures are marked as they appear */

import { createModal } from "./modal.js";

export function createPictureView(o) {
  var doc = o.doc, opener = null, openerSrc = "";

  function pictures() { return Array.prototype.slice.call(o.box.querySelectorAll("img.msg-img")); }
  function mark() {
    pictures().forEach(function (pic) {
      if (pic.getAttribute("tabindex") !== null) return;
      pic.setAttribute("tabindex", "0");
      pic.setAttribute("role", "button");
      pic.setAttribute("aria-label", "View picture " + pic.alt);
    });
  }

  var view = doc.createElement("div"); view.className = "picture-view"; view.hidden = true;
  view.setAttribute("role", "dialog"); view.setAttribute("aria-modal", "true"); view.setAttribute("aria-label", "Picture");
  var close = doc.createElement("button"); close.type = "button"; close.textContent = "×"; close.setAttribute("aria-label", "Close picture");
  var big = doc.createElement("img");
  view.appendChild(close); view.appendChild(big);
  doc.body.appendChild(view);

  /* the chat can be redrawn while the view is open: then it is the same picture's new element, or the message box */
  function returnTarget() {
    if (opener && opener.isConnected) return opener;
    return pictures().filter(function (pic) { return pic.src === openerSrc; })[0] || o.fallback;
  }
  var modal = createModal({ dialog: view, background: o.background, firstFocus: close, returnFocus: returnTarget });

  function hide() { modal.close(); big.src = ""; opener = null; }
  function show(pic) {
    opener = pic; openerSrc = pic.src;
    big.src = pic.src; big.alt = pic.alt;
    modal.open();
  }
  function pressed(target) { return target && target.tagName === "IMG" && target.className === "msg-img" ? target : null; }

  o.box.addEventListener("click", function (ev) { var pic = pressed(ev.target); if (pic) show(pic); });
  o.box.addEventListener("keydown", function (ev) {
    var pic = pressed(ev.target);
    if (!pic || ev.repeat || (ev.key !== "Enter" && ev.key !== " ")) return;
    ev.preventDefault(); /* Space would scroll the chat */
    show(pic);
  });
  view.addEventListener("click", function () { hide(); });
  view.addEventListener("keydown", function (ev) {
    if (ev.key !== "Escape") return;
    ev.stopPropagation(); /* the page's own Escape (a delete that waits to be confirmed) is not meant */
    hide();
  });

  mark();
  new o.Observer(mark).observe(o.box, { childList: true, subtree: true });
  return { isOpen: modal.isOpen };
}
