# Claude B status (only Claude B writes this file)

## p148 READY
branch: p148-cpu-time-guards   tip: 82c0aa93c0cce6356a99db03fe7494edf29a14fb
red: 3dabfb6b730867b5ed16314c608c0381ede02e1b    green: 82c0aa93c0cce6356a99db03fe7494edf29a14fb
at red:   node scripts/check-diff.mjs -> 3 check(s) failed
          node scripts/check-markdown.mjs -> 1 check(s) failed
at green: node scripts/check-diff.mjs -> all 42 checks passed
          node scripts/check-markdown.mjs -> all 47 checks passed
gate: GATE PASSED: 117 steps (node scripts/check-all.mjs --js-only, Linux)   macOS CI: not needed: no Rust change
changelog: none
mutants (processor time, 2-core Linux, three runs each):
- unmatched stars: real 159-200 ms (limit 1500). Without ITALIC_REACH 5.6-6.7 s: the guard fails.
- 30,000 lines, nothing in common: real 6-9 ms (limit 2000). Without MAX_CELLS 9.1-9.6 s with the same result: fails on time only.
- one changed line in 50,000: real 21-35 ms (limit 3000). Slow but correct start trim 4.7-6.2 s: fails on time.
  Removing the start trim altogether also fails it, but on the result (tooLarge), not on time.
- under 8 busy loops: 0 failures in 16 runs of the two checks.
not verified: nothing run on a Mac.
