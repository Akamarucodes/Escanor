/* The opening line of an empty chat (P218): the line at the top of a new chat. It changes with the time of day and the weekday, the next new chat does not get
   the line the last one had, also after a restart, and the same empty chat keeps its line while it is drawn again. The lines are written here: nothing is
   asked from a model, so it works offline and costs no request. A name typed in Settings is used in the line; with no name, the "Address me as master"
   switch gives "master". The name is kept in the page's local storage and is not sent anywhere.
   createWelcome({ el, storage, now, random, master }):
     el        the heading that shows the line          storage   local storage, or null (also one that throws)
     now()     the time, a Date                         random()  0 up to 1, picks the line
     master()  true when the stored switch is on
   What it hands back: show(chatId) writes the line for that empty chat, name() is the saved name, setName(text) saves it and rewrites the line shown. */

export const MAX_NAME = 40;
const NAME_KEY = "escanor.name";
const LAST_KEY = "escanor.welcome.last";

const LINES = {
  morning: ["Good morning{n}", "Morning{n}. What are we building?", "A fresh start{n}. What is first?", "Good morning{n}. What shall we take apart?"],
  afternoon: ["Good afternoon{n}", "Afternoon{n}. What is next?", "Back at it{n}?", "Good afternoon{n}. What shall we figure out?"],
  evening: ["Good evening{n}", "Evening{n}. One more idea to try?", "Evening{n}. What shall we take apart?", "Good evening{n}. What did you find today?"],
  night: ["Working late{n}?", "Quiet hours{n}. Good for deep work.", "Still curious{n}?", "Late night{n}. What is on your mind?"]
};
const DAYS = { 1: "A new week{n}. Where do we start?", 5: "Friday{n}. One more good build?", 6: "Weekend project{n}?", 0: "Weekend project{n}?" };

function part(hour) { return hour >= 5 && hour < 12 ? "morning" : hour >= 12 && hour < 17 ? "afternoon" : hour >= 17 && hour < 22 ? "evening" : "night"; }

export function linesFor(date) {
  var day = DAYS[date.getDay()];
  return LINES[part(date.getHours())].concat(day ? [day] : []);
}

/* One line of plain text: hidden and control characters out, spaces folded, at most MAX_NAME characters. */
export function cleanName(value) {
  if (typeof value !== "string") return "";
  var text = value.replace(/\s+/g, " ").replace(/[\p{Cc}\p{Cf}]/gu, "").trim();
  return Array.from(text).slice(0, MAX_NAME).join("").trim();
}

export function createWelcome(o) {
  var line = null, shownFor = null, name = cleanName(read(NAME_KEY));

  function read(key) { try { return o.storage.getItem(key); } catch (e) { return null; } }
  function write(key, value) { try { if (value) o.storage.setItem(key, value); else o.storage.removeItem(key); } catch (e) { /* kept for this launch only */ } }

  function render() {
    if (line === null) return;
    var who = name || (o.master() ? "master" : "");
    o.el.textContent = line.replace("{n}", function () { return who ? ", " + who : ""; });
  }

  function show(chatId) {
    var date = o.now(), key = chatId + " " + date.toDateString() + " " + part(date.getHours());
    if (key !== shownFor) {
      var last = line === null ? read(LAST_KEY) : line;
      var lines = linesFor(date).filter(function (l) { return l !== last; });
      line = lines[Math.min(lines.length - 1, Math.floor(o.random() * lines.length))];
      shownFor = key;
      write(LAST_KEY, line);
    }
    render();
  }

  return {
    show: show,
    name: function () { return name; },
    setName: function (value) { name = cleanName(value); write(NAME_KEY, name); render(); }
  };
}

export function lineFor() { return ""; }
