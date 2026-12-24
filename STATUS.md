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

## p149 READY (two branches; p149b is stacked on p149a, so merge p149a first)

### p149a: an answer the provider ended early was shown as finished
branch: p149a-web-review   tip: 93f0979d8d3ea8862d3b3a0821272df17b8942c5
red: 54c8dd181c53bf8ed4608c81f55f211c5173a8fb    green: 93f0979d8d3ea8862d3b3a0821272df17b8942c5
at red:   node scripts/check-web-stream.mjs -> 3 of 30 checks FAILED
          node scripts/check-web-agent.mjs -> 4 of 31 checks FAILED
at green: node scripts/check-web-stream.mjs -> all 30 checks passed
          node scripts/check-web-agent.mjs -> all 31 checks passed
gate: GATE PASSED: 117 steps (--js-only, Linux)   macOS CI: not needed: no Rust change
changelog: In the browser version, an answer that was stopped for safety reasons, refused, or filled the context window is now marked incomplete instead of looking finished.
not verified: whether Google's OpenAI-compatible address sends finish_reason content_filter (it is the OpenAI format's value; other gateways map Gemini's SAFETY to it).
Claude's refusal and model_context_window_exceeded are in Anthropic's stop-reason documentation. No real provider was called.

### p149b: key repeated in an error text; backup refusal; Stop lost to a late refusal
branch: p149b-web-key-and-stop   tip: a0edc89ae1ca6cd384cc85a3ddf704e07b3137f6
red: 69fd7f5e04816256ac78809ce715e395ced6feaa    green: a0edc89ae1ca6cd384cc85a3ddf704e07b3137f6
at red:   node scripts/check-web-backup.mjs -> 1 check(s) failed
          node scripts/check-web-agent.mjs -> 5 of 36 checks FAILED
at green: node scripts/check-web-backup.mjs -> all 57 checks passed
          node scripts/check-web-agent.mjs -> all 36 checks passed
gate: GATE PASSED: 117 steps (--js-only, Linux)   macOS CI: not needed: no Rust change
changelog: In the browser version, the API key is removed from a provider's error text, and Stop now wins over an error that is still arriving.
not verified: no real provider has been seen to repeat a key (this is a guard, as src-tauri/src/live.rs already does for Live). Not run on a Mac.

Both endings and the key echo were also run in headless Chrome on the page built from the p149b tip (provider answers faked): the safety message and the
incomplete mark show, the key shows as [key] and is nowhere on the page, no page errors.

### p149 findings NOT fixed, for Claude A (outside my files)
1. TWO TABS MIX TWO CONVERSATIONS IN ONE CHAT (web). Reproduced in headless Chrome on main ab7513e. Steps: open the page (tab A), open it again (tab B)
   before typing; send in A, then in B, then in A. Result: one chat holds both conversations interleaved, B's title replaced A's, and each request carried
   only its own tab's history. Cause: src/chats-ctl.js startFresh reuses the newest empty chat, and autoTitle trusts the title in memory. Ideas (unverified):
   let the web store say not to reuse an empty chat, or reload the chat before sending when its stored messages differ from the ones in memory.
2. DESKTOP STREAM END IS NOT CHECKED (from reading only, not run). src-tauri/src/backend.rs (the StreamDecoder loop) returns Ok when the byte stream ends,
   without looking for [DONE] or finish_reason, and src-tauri/src/sse.rs never reads finish_reason. A reply cut at the length limit, stopped by a filter, or
   ended by a clean early close would look complete. Worth its own task with a failing Rust test.
3. A KEY THAT WAS REMOVED CAN LEAVE IN A BACKUP (from reading only): exportChats compares chats with the keys saved now, so a chat holding a key that has
   since been removed is exported. The store cannot know the old key; a line in SECURITY.md may be the honest answer.

What else I read for p149 with no finding: web/store.js (refused and damaged writes), web/backup.js (restore of a bad file), web/shim.js, web/boot.js,
web/providers.js. A refused write leaves stored data unchanged (existing store tests; not re-run in Chrome with a full store).
