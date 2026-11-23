/* Map keys (P51): which Skills map node a key press selects, so the map can be used without a mouse. No imports, no page access,
   so it can be tested alone.

   Arrow Right/Down go to the next node and Arrow Left/Up to the previous one (both wrap around), Home goes to the first node
   (the Escanor core) and End to the last. Any other key returns null (select nothing). A current index outside the range is
   clamped first; one that is not a number counts as 0. The count is the number of nodes: at least 1, because the core is always there. */
export function nextNode(count, current, key) {
  if (typeof count !== "number" || !Number.isInteger(count) || count < 1) return null;
  var cur = typeof current === "number" && Number.isFinite(current) ? Math.min(Math.max(Math.trunc(current), 0), count - 1) : 0;
  switch (key) {
    case "ArrowRight": case "ArrowDown": return (cur + 1) % count;
    case "ArrowLeft": case "ArrowUp": return (cur - 1 + count) % count;
    case "Home": return 0;
    case "End": return count - 1;
    default: return null;
  }
}
