/* Stub (P164 red): builds the panel and does nothing about focus yet. */
export function createFocusKeeper(box, doc) {
  return function (build) { build(); };
}
