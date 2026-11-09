/* Opening (P11): the app starts in its own hidden window. Rust shows an animation-only window first, then shows this
   window and sends the event "main-shown". Until then the page is see-through (class "waiting"); when the event
   arrives the class is removed and CSS fades the app in. If the event never comes (lost, or no Tauri), a failsafe
   removes the class after 4 s, so the app can never stay invisible. Without an event system nothing is hidden at all. */

export var FAILSAFE_MS = 4000;

/* env: { setTimeout, clearTimeout, listen } (passed in so it can be tested). Returns a function that reveals at once. */
export function armReveal(body, env) {
  var e = env || {};
  if (!body || typeof e.listen !== "function" || typeof e.setTimeout !== "function") return function () {};
  var done = false;
  var timer = null;
  var unlisten = null;

  function stopListening() {
    if (typeof unlisten === "function") {
      var u = unlisten;
      unlisten = null;
      try { u(); } catch (err) { /* nothing to undo */ }
    }
  }

  function reveal() {
    if (done) return;
    done = true;
    body.classList.remove("waiting");
    if (e.clearTimeout) e.clearTimeout(timer);
    stopListening();
  }

  body.classList.add("waiting");
  timer = e.setTimeout(reveal, FAILSAFE_MS);
  try {
    Promise.resolve(e.listen("main-shown", reveal)).then(function (u) { unlisten = u; if (done) stopListening(); }, function () { /* the failsafe covers it */ });
  } catch (err) { /* the failsafe covers it */ }
  return reveal;
}
