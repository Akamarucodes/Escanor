/* Drafts (P244): what is typed in the message box, and the files chosen for it, belong to one chat. Before, they stayed on the page when another
   chat was opened and could be sent to the wrong one. main.js calls show(id) wherever it draws the messages; a redraw of the same chat does
   nothing. Held in memory only: quitting forgets them. A chat's id is never used again, so what a deleted chat leaves here is never shown.
   The files are kept by the attach controller (attach-ctl.js switchTo). resize() fits the box to its words.
   P245: hold() remembers the chat on screen, for words that arrive later (a voice take). Its keep(change) changes what waits in that chat and
   answers true; it answers false when the words are meant for the box: that chat is on screen, or has(id) says it no longer exists. */
export function createDrafts(o) {
  var texts = new Map(), shown = null;
  return {
    show: function (id) {
      if (id === shown) return;
      if (shown !== null) {
        texts.set(shown, o.input.value);
        o.input.value = texts.get(id) || "";
        o.resize();
      }
      shown = id;
      o.attach.switchTo(id);
    },
    hold: function () {
      var id = shown;
      return {
        keep: function (change) {
          if (id === null || id === shown || !o.has(id)) return false;
          texts.set(id, change(texts.get(id) || ""));
          return true;
        }
      };
    }
  };
}
