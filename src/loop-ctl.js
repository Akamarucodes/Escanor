// The animation loop (P117). The screen asks for a frame about 60 times a second; each frame draws the orb (or the Skills map when that view is
// open), types the status line out and draws the small brand orb. Everything the loop touches comes in through ports, so it is tested by
// running it with pretend ports (scripts/check-loop-ctl.mjs).
//
// One part of a frame that fails (a canvas error, a bad link in the map graph) is logged and skipped. Before, the exception left the frame
// function before it asked for the next frame, so the whole animation, the status typing included, stopped until Escanor was restarted.
//
//   o.now()                        the clock in milliseconds (performance.now)
//   o.raf(fn)                      ask the screen to call fn(now) before its next frame (requestAnimationFrame)
//   o.view()                       "chat" or "map"
//   o.orbFrame(dt, now)            draw the orb; mapFrame(dt, now) draws the map; brandFrame(dt, now) draws the brand orb
//   o.status.read()                { text, t0 }: the status text and the time it was set
//   o.status.shown() / show(text)  what #status shows now / write what #status shows
//   o.log(text, error)             where a failed part is reported
export const CHARS_PER_SECOND = 22;
export const MAX_STEP = 0.05;

// The part of `text` that has been typed out `nowMs - startedMs` milliseconds after it was set.
export function typedStatus(text, startedMs, nowMs) {
  if (!text) return "";
  var n = Math.floor((nowMs - startedMs) / 1000 * CHARS_PER_SECOND);
  return text.slice(0, Math.max(0, n));
}

export function createLoop(o) {
  var last = o.now(), started = false, failing = {};

  // Runs one part of a frame. A part that throws is logged once for as long as it keeps failing with the same words, then logged again if
  // it fails with other words or fails again after a good frame, so a broken canvas does not write to the log 60 times a second.
  function guard(name, fn) {
    try { fn(); delete failing[name]; }
    catch (e) {
      var words = e && e.message !== undefined ? String(e.message) : String(e);
      if (failing[name] === words) return;
      failing[name] = words;
      try { o.log("animation frame failed (" + name + ")", e); } catch (e2) { /* a broken log must not stop the animation */ }
    }
  }

  function typeStatus(now) {
    var st = o.status.read();
    if (!st.text) return;
    var typed = typedStatus(st.text, st.t0, now);
    if (o.status.shown() !== typed) o.status.show(typed);
  }

  function tick(now) {
    guard("frame", function () {
      var dt = Math.min(MAX_STEP, (now - last) / 1000); last = now;
      if (o.view() === "chat") {
        guard("orb", function () { o.orbFrame(dt, now); });
        guard("status", function () { typeStatus(now); });
      } else guard("map", function () { o.mapFrame(dt, now); });
      guard("brand", function () { o.brandFrame(dt, now); });
    });
    o.raf(tick);
  }

  return {
    start: function () { if (started) return; started = true; o.raf(tick); }
  };
}
