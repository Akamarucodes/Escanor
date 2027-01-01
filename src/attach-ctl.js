/* Attach controller (P68): the Attach button, the file picker and the tray of chosen files, kept out of main.js so it can be tested.
   Files also come in by being dropped on the window or pasted into the message box (P240). The same limits hold, and like the button
   neither works while an answer is being made (the tray says so for a few seconds). A paste that carries its own text (spreadsheet
   cells come with a picture of themselves) stays a text paste; but a picture whose only text is its web address (a browser's Copy
   Image, P253) is attached. A picture dragged from inside the page is not attached again.
   The Attach button opens the picker (not while an answer is being made). Each chosen file is read one after the other (text through
   readAttachment, a picture through loadImage), checked against the limits of attach.js and shown in the tray as a chip with a
   remove button (and a thumbnail for a picture); a file that cannot be used, or that is not UTF-8, gets a note under the chips. send() on the page asks
   ready(), takes the files with take() and the tray empties.
   Each chat has its own tray (P244): switchTo(id) shows the files of that chat, and a file still being read lands in the chat where it was chosen.
   A message is not sent while a chosen file is still being read: ready() says false and the tray says so (before, the file was left out of
   that message and then rode along with the NEXT one). The reading lock is always released, also when a file fails in an unexpected way.
   Everything it needs comes in as an argument:
     doc          the page's createElement owner
     tray, fileInput, button   the #attachTray block, the hidden file input and the Attach button
     busy()       true while an answer is being made (the Attach button then does nothing)
     focusInput() puts the cursor in the message box (after a chip is removed)
     loadImage(file)  shrinks a picture (see image.js); log(message, error) reports an unexpected failure
     page, input  where files are dropped and pasted; zone  gets the class "dropping" while files are over the page
     blocked()    true while a dialog is open over the app (a drop then does nothing); show() brings the chat into view
     rename(file, name)  the file under another name (every pasted screenshot is called image.png)
     later(fn, ms), cancel(id)  timers
   It returns list() (a copy of the chosen files), take() (hands them over and empties the tray), ready(), loading() and switchTo(id). */

import { readAttachment, addPending, chipText, ACCEPT } from "./attach.js";

var READING = "Reading your files...";
var STILL_READING = "Still reading your files. Send again in a moment.";
var NOT_NOW = "Add files after this answer has finished.";
/* a browser may leave up to 550 ms between two dragover events, so the hint waits longer than that before it goes */
var HINT_MS = 700, NOTE_MS = 4000;
var PICTURE_ENDINGS = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" };

export function createAttach(o) {
  /* one tray per chat: the chosen files, how many picks are being read, their problems, and the problems not yet seen */
  function newTray() { return { list: [], reading: 0, notes: [], unseen: "" }; }
  var here = newTray(), trays = new Map(), chat = null, shownNote = "";
  var inside = false, hintTimer = null, noteTimer = null, pasted = 0;

  /* the note is the one asked for; while a file is being read and none is asked for, the "Reading" note */
  function render(note) {
    var tray = o.tray, mine = here; tray.textContent = "";
    mine.list.forEach(function (a) {
      var chip = o.doc.createElement("span"); chip.className = "att-chip";
      if (a.kind === "image") { var th = o.doc.createElement("img"); th.className = "att-thumb"; th.alt = ""; th.src = a.dataUrl; chip.appendChild(th); }
      var lab = o.doc.createElement("span"); lab.textContent = chipText(a); chip.appendChild(lab);
      var x = o.doc.createElement("button"); x.type = "button"; x.className = "att-x"; x.textContent = "×"; x.setAttribute("aria-label", "Remove " + a.name);
      x.addEventListener("click", function () { mine.list = mine.list.filter(function (p) { return p !== a; }); render(); o.focusInput(); });
      chip.appendChild(x); tray.appendChild(chip);
    });
    var shown = note || (mine.reading ? READING : "");
    shownNote = shown;
    if (shown) { var n = o.doc.createElement("div"); n.className = "attach-note"; n.textContent = shown; tray.appendChild(n); }
    tray.hidden = !mine.list.length && !shown;
  }

  function readOne(file, into) {
    return readAttachment(file, function (f) { return f.text(); }, o.loadImage).then(function (r) {
      if (!r.ok) { into.notes.push(r.error); return; }
      var added = addPending(into.list, r.att);
      if (added.error) { into.notes.push(added.error); return; }
      into.list = added.list;
      if (r.att.unreadable) into.notes.push(r.att.name + " has characters that could not be read. If they matter, save it as UTF-8 and attach it again.");
    });
  }

  function onPick() {
    var files = Array.prototype.slice.call(o.fileInput.files || []);
    o.fileInput.value = "";
    add(files);
  }

  function add(files) {
    if (!files.length) return;
    var into = here;
    if (!into.reading) into.notes = [];
    into.reading++; render();
    function finish() {
      into.reading--;
      var said = into.reading ? "" : into.notes.join(" ");
      if (into === here) render(said); else if (said) into.unseen = said;
    }
    files.reduce(function (chain, file) {
      return chain.then(function () { return readOne(file, into); });
    }, Promise.resolve()).then(finish, function (e) {
      o.log("reading the attached files failed", e);
      into.notes.push("Could not read the files.");
      finish();
    });
  }

  function switchTo(id) {
    if (id === chat) return;
    if (chat !== null) { trays.set(chat, here); here = trays.get(id) || newTray(); }
    chat = id;
    var said = here.unseen;
    here.unseen = "";
    render(said);
  }

  function hasFiles(data) { return !!data && Array.prototype.indexOf.call(data.types || [], "Files") >= 0; }
  function hint(on) {
    if (hintTimer !== null) { o.cancel(hintTimer); hintTimer = null; }
    if (!on) { o.zone.classList.remove("dropping"); return; }
    o.zone.classList.add("dropping");
    hintTimer = o.later(function () { hintTimer = null; hint(false); }, HINT_MS);
  }
  function refuse() {
    render(NOT_NOW);
    if (noteTimer !== null) o.cancel(noteTimer);
    noteTimer = o.later(function () { noteTimer = null; if (shownNote === NOT_NOW) render(); }, NOTE_MS);
  }

  function onDragOver(ev) {
    if (!hasFiles(ev.dataTransfer)) return;
    ev.preventDefault(); /* or the window opens the dropped file in place of the app */
    var no = inside || o.blocked();
    ev.dataTransfer.dropEffect = no ? "none" : "copy";
    if (!no) hint(true);
  }
  function onDrop(ev) {
    if (!hasFiles(ev.dataTransfer)) return;
    ev.preventDefault();
    hint(false);
    if (inside || o.blocked()) { inside = false; return; }
    o.show();
    if (o.busy()) { refuse(); return; }
    add(Array.prototype.slice.call(ev.dataTransfer.files || []));
    o.focusInput();
  }

  /* a browser's Copy Image: a picture, and as the only text one bare web address (P253). A spreadsheet cell that holds only an
     address also comes with a picture of itself, but as a table: that stays a text paste. */
  function isCopiedPicture(data, files, lines) {
    if (lines.length !== 1 || !/^https?:\/\/\S+$/i.test(lines[0].trim())) return false;
    if (!files.some(function (f) { return /^image\//.test(f.type); })) return false;
    return !/<table[\s>]/i.test(String(data.getData("text/html") || ""));
  }

  function onPaste(ev) {
    var data = ev.clipboardData, files = Array.prototype.slice.call((data && data.files) || []);
    if (!files.length) return;
    /* text that is more than the files' own names is what the person means to paste, except the address of a copied picture */
    var lines = String(data.getData("text/plain") || "").split(/\r\n?|\n/).filter(function (l) { return l.trim(); });
    if (lines.length && lines.join("\n") !== files.map(function (f) { return f.name; }).join("\n") && !isCopiedPicture(data, files, lines)) return;
    ev.preventDefault();
    if (o.busy()) { refuse(); return; }
    add(files.map(function (f) {
      var ending = PICTURE_ENDINGS[f.type];
      if (!ending || !/^(image\.\w+)?$/i.test(f.name)) return f;
      pasted++;
      return o.rename(f, "pasted-" + pasted + "." + ending);
    }));
  }

  o.page.addEventListener("dragstart", function () { inside = true; });
  o.page.addEventListener("dragend", function () { inside = false; });
  /* no mouse events arrive during a drag, so one means that the drag is over even if its end was never reported */
  o.page.addEventListener("mousemove", function () { inside = false; });
  o.page.addEventListener("dragover", onDragOver);
  o.page.addEventListener("drop", onDrop);
  o.input.addEventListener("paste", onPaste);
  o.fileInput.setAttribute("accept", ACCEPT);
  o.button.addEventListener("click", function () { if (!o.busy()) o.fileInput.click(); });
  o.fileInput.addEventListener("change", onPick);

  return {
    list: function () { return here.list.slice(); },
    take: function () { var out = here.list; here.list = []; render(); return out; },
    ready: function () { if (!here.reading) return true; render(STILL_READING); return false; },
    loading: function () { return here.reading > 0; },
    switchTo: switchTo
  };
}
