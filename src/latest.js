/* Newest answer wins (P78). Several Settings panels ask the app for their data every time Settings is opened, and the answers can come back
   in a different order than they were asked for. Each ask calls start() and gets a function, fresh(), to call when its answer arrives:
   it says true when the answer may be used and false when a newer ask has already been answered, so an older, slower answer never
   replaces a newer one. An older answer that arrives while no newer one has been answered yet is still used (so a newer ask that failed
   does not leave the panel empty). One ask may call fresh() several times (a chain of commands): it stays true until a newer ask is answered. */

export function createLatest() {
  var issued = 0;
  var applied = 0;
  return {
    start: function () {
      var mine = ++issued;
      return function fresh() {
        if (mine < applied) return false;
        applied = mine;
        return true;
      };
    }
  };
}
