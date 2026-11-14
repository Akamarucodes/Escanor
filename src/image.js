/* Shrinks a picked image in the page: decode it, draw it on a white canvas (so transparent PNGs do not turn black in a
   JPEG), and return a JPEG data URL with the longest side at most 1024 px. If the result is still over the size limit
   it tries 768 px and then 512 px at lower quality. The first frame of an animated GIF is used. Nothing is saved or
   sent from here; src/attach.js checks the result and src/main.js keeps it in memory. */
import { fitWithin, IMAGE_MAX_SIDE, MAX_IMAGE_DATAURL_CHARS } from "./attach.js";

var STEPS = [[IMAGE_MAX_SIDE, 0.85], [768, 0.75], [512, 0.7]];

function viaImageElement(file) {
  return new Promise(function (resolve, reject) {
    var url = URL.createObjectURL(file), el = new Image();
    el.onload = function () { URL.revokeObjectURL(url); resolve(el); };
    el.onerror = function () { URL.revokeObjectURL(url); reject(new Error("the picture could not be decoded")); };
    el.src = url;
  });
}

function decode(file) {
  if (typeof createImageBitmap === "function") {
    return createImageBitmap(file).catch(function () { return viaImageElement(file); });
  }
  return viaImageElement(file);
}

export function loadImage(file) {
  return decode(file).then(function (src) {
    var sw = src.naturalWidth || src.width, sh = src.naturalHeight || src.height;
    var url = "", w = 0, h = 0;
    for (var i = 0; i < STEPS.length; i++) {
      var fit = fitWithin(sw, sh, STEPS[i][0]);
      var canvas = document.createElement("canvas");
      canvas.width = fit.width; canvas.height = fit.height;
      var ctx = canvas.getContext("2d");
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, fit.width, fit.height);
      ctx.drawImage(src, 0, 0, fit.width, fit.height);
      url = canvas.toDataURL("image/jpeg", STEPS[i][1]); w = fit.width; h = fit.height;
      if (url.length <= MAX_IMAGE_DATAURL_CHARS) break;
    }
    if (typeof src.close === "function") src.close();
    return { dataUrl: url, width: w, height: h };
  });
}
