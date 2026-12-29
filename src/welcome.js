/* The opening line of an empty chat (P218, made plain in P222): "Good morning", "Good afternoon" or "Good evening" at the top of a new chat. The words are
   written here: nothing is asked from a model, so it works offline and costs no request. A name typed in Settings is added to the line; with no name, the
   "Address me as master" switch gives "master". The name is kept in the page's local storage and is not sent anywhere.
   createWelcome({ el, storage, now, master }):
     el        the heading that shows the line          storage   local storage, or null (also one that throws)
     now()     the time, a Date                         master()  true when the stored switch is on
   What it hands back: show() writes the line for the time it is now, name() is the saved name, setName(text) saves it and rewrites the line shown. */

export const MAX_NAME = 40;
const NAME_KEY = "escanor.name";

export function lineFor(date) {
  var hour = date.getHours();
  return hour >= 5 && hour < 12 ? "Good morning" : hour >= 12 && hour < 17 ? "Good afternoon" : "Good evening";
}

/* One line of plain text: hidden and control characters out, spaces folded, at most MAX_NAME characters. The two joiners (U+200C, U+200D) that Hindi,
   Persian and emoji are written with stay (P229); at the ends, where they join nothing, they are dropped. */
export function cleanName(value) {
  if (typeof value !== "string") return "";
  var ends = /^[\s\u200C\u200D]+|[\s\u200C\u200D]+$/g;
  var text = value.replace(/\s+/g, " ").replace(/(?![\u200C\u200D])[\p{Cc}\p{Cf}]/gu, "").replace(ends, "");
  return Array.from(text).slice(0, MAX_NAME).join("").replace(ends, "");
}

export function createWelcome(o) {
  var line = null, name = cleanName(read(NAME_KEY));

  function read(key) { try { return o.storage.getItem(key); } catch (e) { return null; } }
  function write(key, value) { try { if (value) o.storage.setItem(key, value); else o.storage.removeItem(key); } catch (e) { /* kept for this launch only */ } }

  function render() {
    if (line === null) return;
    var who = name || (o.master() ? "master" : "");
    o.el.textContent = who ? line + ", " + who : line;
  }

  return {
    show: function () { line = lineFor(o.now()); render(); },
    name: function () { return name; },
    setName: function (value) { name = cleanName(value); write(NAME_KEY, name); render(); }
  };
}
