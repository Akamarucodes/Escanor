/* "Address me as master" switch (P73): the checkbox in Settings and what the app has stored for it. It was inside main.js; it is here so it can be tested.
   createPersona({ invoke, box, log, tell }):
     invoke(command, args)  talks to the app: get_call_master answers true or false (anything but true counts as off), set_call_master({ on }) stores it
     box { get(), set(on) } the checkbox: get() reads it, set(on) ticks or unticks it
     log(message, error)    reports a failure
     tell(text)             shows a sentence under the checkbox ("" takes it away)
   What it hands back: load() (asks the app what is stored and shows it), change(want) (the user clicked the box), master() (what the app has stored, used for the greeting).
   Saves go one at a time and the newest click wins: while a save is on its way later clicks only remember the newest wish, which is sent afterwards if it differs
   from what is stored. A failed save puts the box back to the stored value only when no newer click is waiting. A stored value that arrives after the user clicked
   is thrown away. Before P73 every click was sent at once and a failure put the box back to the old value even when later clicks had asked for something else,
   so the box could show "on" while the app had stored "off".
   P188: when a failed save puts the box back, tell() says why; the next click or load takes the sentence away. */

export function createPersona(o) {
  var stored = false; /* what the app has stored; master(). Off until the app says it is on (the default since P106) */
  var wish = null; /* the newest value the user asked for that is not sent yet (null: none) */
  var saving = false;
  var clicks = 0; /* counts clicks, so a load that started before a click can be told from one that started after */
  var loads = 0;

  function load() {
    var mine = ++loads, seen = clicks;
    o.tell("");
    return new Promise(function (resolve) { resolve(o.invoke("get_call_master")); }).then(function (on) {
      if (mine !== loads || seen !== clicks) return;
      stored = on === true; o.box.set(stored);
    }, function (e) { o.log("get_call_master failed", e); });
  }

  function pump() {
    if (saving || wish === null) return;
    var want = wish; wish = null; saving = true;
    var failed = false, why = "";
    new Promise(function (resolve) { resolve(o.invoke("set_call_master", { on: want })); }).then(function () {
      stored = want;
    }, function (e) { failed = true; why = String((e && e.message) || e); o.log("set_call_master failed", e); }).then(function () {
      saving = false;
      if (wish !== null && wish === stored) wish = null;
      if (wish !== null) { pump(); return; }
      if (failed && o.box.get() !== stored) { o.box.set(stored); o.tell("Could not save that change: " + why); }
    });
  }

  function change(want) { clicks++; wish = want === true; o.tell(""); pump(); }

  return { load: load, change: change, master: function () { return stored; } };
}
