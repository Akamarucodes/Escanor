/* Time estimate for an REA analysis. Pure data in, plain data out: no DOM, nothing is formatted here.
   The estimate comes only from this app's own earlier successful runs of the SAME folder, because REA
   reports no whole-run total (its completed/total counts belong to one phase). A folder never analysed
   before gets no estimate, and nothing is guessed across different folders. */

function clean(folder) {
  var s = String(folder === undefined || folder === null ? "" : folder);
  while (s.length > 1 && s.charAt(s.length - 1) === "/") s = s.slice(0, -1);
  return s;
}

export function estimateFor(history, folder) {
  if (!Array.isArray(history)) return null;
  var want = clean(folder);
  var times = [];
  history.forEach(function (h) {
    if (typeof h !== "object" || h === null) return;
    if (clean(h.folder) !== want) return;
    var d = h.durationMs;
    if (typeof d !== "number" || !isFinite(d) || d <= 0) return;
    times.push(d);
  });
  if (times.length === 0) return null;
  times.sort(function (a, b) { return a - b; });
  var n = times.length, mid = Math.floor(n / 2);
  var median = n % 2 === 1 ? times[mid] : Math.round((times[mid - 1] + times[mid]) / 2);
  return { runs: n, medianMs: median, minMs: times[0], maxMs: times[n - 1] };
}

export function etaStatus(estimate, elapsedMs) {
  if (!estimate) return { kind: "none" };
  var e = typeof elapsedMs === "number" && isFinite(elapsedMs) && elapsedMs > 0 ? elapsedMs : 0;
  if (e <= estimate.medianMs) return { kind: "left", remainingMs: estimate.medianMs - e, typicalMs: estimate.medianMs, runs: estimate.runs };
  if (e <= estimate.maxMs) return { kind: "past_typical", maxMs: estimate.maxMs, runs: estimate.runs };
  return { kind: "past_longest", maxMs: estimate.maxMs, runs: estimate.runs };
}
