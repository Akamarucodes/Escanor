/* Line diff for the Allow card of a write over an existing file (p108). Not written yet: the red commit only has the shape.
   diffLines(oldText, newText, opts) answers { changed, tooLarge, added, removed, rows }. */

export var MAX_CELLS = 4000000;
export var MAX_ROWS = 2000;
export var CONTEXT = 3;

export function diffLines(oldText, newText, opts) {
  return { changed: true, tooLarge: false, added: 0, removed: 0, rows: [] };
}
