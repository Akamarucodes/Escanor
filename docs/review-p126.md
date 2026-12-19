# Review of p126 (task p127r), by Claude B, 2026-12-20

Read-only review: no code was changed. Nothing here was run on Sahil's Mac, so every item that depends on Google, WKWebView or the microphone is labelled.

**What was reviewed.** `p126-combined` was deleted from GitHub while this review was open, and `main` was fast-forwarded to `4db3294`, the commit `p126-combined` ended on. `review-p126` is `main` plus one HANDOFF row, so the code below is `main`. Line numbers are for that commit.

**What I ran (Linux).** `node scripts/check-all.mjs --js-only`: GATE PASSED, 114 steps. `cargo test --lib --locked` with the Linux recipe from HANDOFF (a `sandbox-exec` stand-in; I did not need the `kill` wrapper): 1107 passed, 0 failed, 7 ignored. Without the stand-in, 18 sandbox tests fail only because `/usr/bin/sandbox-exec` does not exist. The macOS CI figure in HANDOFF is 1115 passed; I did not try to explain the difference of 8. My scratch tests and scripts lived outside the repo (and in a temporary edit of `live_cmd.rs` that I restored byte for byte), so the snippets below are what to re-create.

**Evidence labels.** "reproduced" = I ran it on Linux. "reading only" = from the code, not run. Where the code handling is reproduced but what Google actually sends is not measured, I say both.

## Where your three starting points landed

| You asked about | Result |
|---|---|
| (1) `SEND_TIMEOUT` stall path and the surviving mutant | R3, reproduced |
| (2) `interrupted` with an empty queue; mic keeps sending during playback | Empty queue: no finding in `live-play.js`, one in `live-ctl.js` (R5). Mic during playback: R4 (reading only, needs the Mac). R2 is a related barge-in gap. |
| (3) `web/build.mjs` refusal rules and the CSP | Refusal rules: R7, reproduced. CSP: no finding (notes at the end). |

## Summary

| Id | Where | One line | Evidence | Weight |
|---|---|---|---|---|
| R1 | `live-ctl.js:102-104`, `live_cmd.rs:117-148` | Cancel then restart while connecting can end the new session | JS reproduced; Rust half reproduced; full interleaving reading only | medium |
| R2 | `live-ctl.js:74-78`, `live-play.js:26-48` | After `turn_complete`, buffered speech cannot be cut off | JS reproduced; Google behaviour unmeasured | medium |
| R3 | `live_cmd.rs:254-257` | Send-failure and stall branch untested; mutant survives | reproduced | medium |
| R4 | `live-ctl.js:95`, `live-audio.js:104` | Mic streams during playback, only AEC protects against echo | reading only | unknown until measured |
| R5 | `live-ctl.js:36-44,75-77` | `interrupted` splits or glues turns depending on Google's event order | handling reproduced; order unmeasured | low-medium |
| R6 | `live-ctl.js:63,81` | A "not running" answer can hide Google's close reason | handling reproduced; order unmeasured | low |
| R7 | `web/build.mjs:46-58` | Output-folder refusal compares strings, not real paths | reproduced (symlink); case-insensitive macOS reading only | low |
| R8 | `live-ctl.js:95,102`, `web/shim.js:77` | The web Live button asks for the microphone, then is refused | reproduced with the real shim and a fake mic | low |

## R1. Cancel then restart while connecting can end the new session (medium)

**Code.** `live-ctl.js:102-104`: when `live_start` answers and `run !== r`, it sends `live_stop`. `live_stop` has no id: `LiveSessions::stop()` (`live_cmd.rs:144-148`) takes whatever slot is active. `begin()` (`live_cmd.rs:117-122`, called at `:296` after the connection is open) replaces the active slot and closes its pump (this is intended, test at `:447`).

**State.** Click Live (run 1, `live_start` #1 connecting; in the worst case the open takes about 45 s: 15 s connect for the first model, then 15 s connect and 15 s setup for the second). Click again: `end()` runs and `live_stop` finds no slot. Click again: run 2, `live_start` #2. If #2 finishes opening first, run 2 shows LIVE. Then #1 finishes and one of two things happens: its `begin()` replaces run 2's slot (run 2's pump gets a dropped sender, closes, and the page shows "LIVE ENDED: The live conversation ended."), or #1's `begin()` came earlier and the stale answer's `live_stop` at line 103 stops the newest slot, which is run 2. Either way run 2 ends moments after it started.

**Reproduced (JS).** With a fake `invoke` holding `live_start` open, toggling three times, resolving #2 and `ready`, then #1: the calls are `live_start`, `live_stop`, `live_start`, `live_stop (controller state: on)`. The last `live_stop` is the stray one. **Reproduced (Rust half).** `let (_, mut rx1) = s.begin(); let (_, mut rx2) = s.begin(); s.stop();` gives `rx1.try_recv() == Err(Disconnected)` and `rx2.try_recv() == Ok(Stop)`: a stop meant for the older conversation reaches the newer one. **Reading only:** the exact Rust/IPC timing in the real app.

**Failing-test ideas.**
- `scripts/check-live-ctl.mjs`: toggle, toggle, toggle with `live_start` deferreds. Assert (a) no `live_stop` is sent while `live.state() === "on"`, and (b) `live_start` for run 2 is not invoked until run 1's `live_start` has settled (today it is invoked immediately, which is what lets the two overlap).
- `live_cmd.rs` tests (run by `cargo test --lib`): after `begin()` twice, a stop for the first id must leave the second running (needs `stop` to take the id).

## R2. After `turn_complete`, buffered speech cannot be cut off (medium; real-world size unmeasured)

**Code.** The only things that call `player.clear()` are the `interrupted` event (`live-ctl.js:75`) and `end()` (`:52`). `live-play.js:26,35` schedules every piece on the context clock with no limit on how far ahead. `turn_complete` (`:78`) saves the turn at once.

**State.** If Google streams an answer faster than real time (not measured), `turn_complete` arrives while seconds of speech are still scheduled. The person talks over it. Google has no generation to interrupt, so it probably sends no `interrupted` (not measured), and the voice plays to the end of the buffer.

**Reproduced (JS).** Real `createLive` + `createPlayer` over a fake context: six 1 s pieces, `turn_complete`, one second passes, then `input_text "wait, stop"`: `player.playing()` is still true and 0 of 6 sources are stopped. An explicit `interrupted` then stops all 6.

**Failing-test idea.** `scripts/check-live-ctl.mjs`: "speech heard while the voice is still playing cuts the voice off, also after turn_complete" (trigger on `input_text` while `player.playing()`). It trades off against R4: an echo transcript would then also cut the voice.

**Mac measurement.** Log `next - ctx.currentTime` in the player at `turn_complete`, then talk over the tail of a long answer and note whether `interrupted` arrives.

## R3. The send-failure and stall branch is untested, and a mutant survives (medium)

**Code.** `live_cmd.rs:254-257`: `tokio::time::timeout(SEND_TIMEOUT, ws.send(...))`, and `_ => break LOST` for both a send error and the timeout. Test names (`live_cmd.rs:703-890`) show no test that queues an outgoing message and then has a dead or stalled socket. `a_connection_that_just_drops_is_reported_as_lost` (`:882`) queues nothing, so the loss is found by the read branch at `:241`, never by the send branch.

**Reproduced (mutant).** Changing line 256 to `_ => {}` (ignore a failed or timed-out send): all 68 tests matching `live` still pass. **Reproduced (behaviour).** Over `tokio::io::duplex(1024)` that nobody reads, one 64 KB message: the pump gives up after 10.001 s with `Closed "The live connection was lost."`. A `Stop` queued behind that message ends the pump after 10.0 s with the same "lost" text, because the stalled send blocks the loop from seeing `Stop`.

**Impact.** The old Google connection stays open for up to 10 s after the page already ended; starting Live again inside that window is how R1 gets worse.

**Failing test** (`live_cmd.rs` tests, run by `cargo test --lib`; green today, red on the mutant). Either make `pump` take the send timeout as an argument so the test does not wait 10 s, or accept the 10 s:

```rust
use tokio_tungstenite::tungstenite::protocol::Role;
#[test]
fn a_stalled_send_ends_the_conversation_as_lost() {
    run(async {
        let (client, _server) = tokio::io::duplex(1024); // nobody reads _server, so a big write stalls
        let ws = WebSocketStream::from_raw_socket(client, Role::Client, None).await;
        let (tx, rx) = mpsc::channel(QUEUE_LEN);
        tx.send(Outgoing::Text("x".repeat(64 * 1024))).await.unwrap();
        let mut views = Vec::new();
        let done = tokio::time::timeout(Duration::from_secs(15), pump(ws, rx, KEY, &mut |v| views.push(v))).await;
        assert!(done.is_ok(), "the pump never gave up on a stalled send");
        assert!(matches!(views.last(), Some(LiveView::Closed { message }) if message.contains("lost")), "{views:?}");
    });
}
```

## R4. The mic streams while Escanor talks; only echo cancellation protects against self-interruption (reading only)

**Code.** `live-ctl.js:95`: `if (run === r && state === "on") sendBlock(...)`. Nothing looks at `r.player.playing()`. The only defence is the constraints in `live-audio.js:104` (`echoCancellation`, `noiseSuppression`, `autoGainControl`). The voice is played on the same `ctx` the mic runs on (`live-ctl.js:98`), which is the best case for a browser's canceller, but WKWebView behaviour is listed as unmeasured in HANDOFF.

**If it leaks.** Google hears Escanor and sends `interrupted` (`:75`: clear and flush, so the voice cuts mid-sentence), and its own words arrive as `input_text` (`:76`) and are saved as a user message (`:41`). The chat fills with Escanor's words as user turns.

**On-device check (no code).** Live on speakers at normal volume; ask one question; stay silent for 15 s while Escanor answers. Expected chat: one user message, one reply, voice never cut. Failure signs: a second user message in Escanor's words, or the voice cut off by itself.

**Failing-test idea** (only if a half-duplex gate is chosen): `scripts/check-live-ctl.mjs`: while `player.playing()`, mic blocks below an energy threshold are not sent and loud ones are.

## R5. `interrupted`: no finding in the player; the controller splits or glues turns depending on Google's order (low-medium)

**Empty play queue, player side: no finding.** `live-play.js:39-48`: with nothing scheduled `clear()` empties two variables, `had` is false so it does not call `onIdle`, and the orb mode is already "listening". Nothing wrong happens.

**Controller side.** `interrupted` still runs `flush(r)` (`live-ctl.js:75`), and fragments are appended with no separator (`:76-77`). If a fragment arrives on the other side of `interrupted` from where the code assumes, turns are split or glued. **Reproduced (handling, JS)** with the events in this order, which is an assumption: `input_text "what is rust"`, `output_text "Rust is a sys"`, `input_text "wait stop"`, `interrupted`, `output_text "tems language"`, `input_text " tell me about go"`, `output_text "Go is"`, `turn_complete`. Saved: `u: "what is rustwait stop"`, `b: "Rust is a sys"`, `u: "tell me about go"`, `b: "tems languageGo is"`. With the tail `output_text` after `interrupted` and no second utterance before it, the tail still ends up at the front of the next answer. **Reading only:** whether Google sends transcript fragments in that order. `scripts/probes/probe-live.mjs:95-105` adds them into strings, so the order has never been recorded.

**Failing-test idea.** `scripts/check-live-ctl.mjs`: for the two orders above, define what must be saved (the cut-off answer ends at `interrupted`; the second utterance is its own user message) and assert it. **Mac measurement:** make the probe print the event kinds in order with timestamps around the interruption.

## R6. A "not running" answer to a mic piece can hide Google's close reason (low)

**Code.** `live-ctl.js:63`: a rejected `live_audio` ends the run with its own text. When Google closes, `live_cmd.rs:265` emits `Closed`, `pump` returns and drops `rx`, and from then on `live_audio` answers "Live voice is not running." (`:130`). The mic sends a piece every 100 ms. If that answer is handled before the `closed` event (`:81`), the status shows "LIVE ENDED: Live voice is not running." and `closed` is dropped by the guard at `:94`, so the actionable text from `live.rs` `close_explanation` (for example "Check the Gemini API key and its limits") is never shown.

**Reproduced (handling, JS):** a `live_audio` rejection "Live voice is not running." followed by `closed` with the 1008 text: the status ends as "LIVE ENDED: Live voice is not running.". **Reading only:** I did not check whether Tauri can deliver a command answer before an earlier Channel message.

**Failing-test idea.** `scripts/check-live-ctl.mjs`: a not-running rejection followed by `closed`: the final status must contain the `closed` text.

## R7. The build's output-folder refusal compares strings, not real paths (low)

**Code.** `web/build.mjs:46-54` uses `out.startsWith(root + sep)` and `root.startsWith(out + sep)` on `resolve()`d paths (`:58`), which does not follow symlinks and is case-sensitive. The header (`:9-11`) promises to refuse "anything inside [the repository] except dist-web".

**Reproduced (Linux).** Copy of the repo in `/tmp/rc`, symlink `/tmp/rc-links/into-src -> /tmp/rc/src`. `buildWeb({ root: "/tmp/rc", out: "/tmp/rc/src/site" })` is refused ("inside the repository only dist-web is allowed"), but `out: "/tmp/rc-links/into-src/site"` built 66 files into `/tmp/rc/src/site`. **Reading only:** on macOS's default case-insensitive volume, typing the repo path with different case (`/Users/x/Escanor/src/site`) takes the same hole.

**Impact.** The build still never deletes or overwrites (the folder must be new or empty), but it can create files inside the repository, against its own rule.

**Failing-test idea.** `scripts/check-web-build.mjs`: temporary repo copy plus a symlinked parent into `src/`; expect the refusal sentence. The fix would compare the `realpathSync` of the deepest existing ancestor of `out` (and fold case on macOS).

**Other rules checked, no finding (reproduced):** `/` (refused, by the not-empty rule), the repo's parent, `dist-web/../src/x`, `.` from the repo, an empty folder inside the repo, are all refused; a sibling with the same prefix and `dist-web/new` are built.

## R8. The web Live button asks for the microphone, then is refused (low)

**Code.** `live-ctl.js:95` opens the microphone first and only then `:102` calls `live_start`, which the shim refuses (`web/shim.js:77`, via `refused()` at `:27`).

**Reproduced (real `createShim`, fake mic).** Order: `MICROPHONE REQUESTED (getUserMedia)`, `invoke live_start`, `microphone released`, status "LIVE: live_start is not available in the browser version of Escanor.". In a real browser the first line is the permission prompt (platform behaviour; I did not run a real browser). **Reading only:** the mic button has the same order (`mic-ctl.js:52` records, `:71` calls `transcribe_audio`, which the shim refuses); not run.

**Impact.** A visitor to the hosted page (p127) is asked for the microphone for a feature the page cannot provide.

**Failing-test idea.** `scripts/check-live-ctl.mjs`: a new `o.available()` port; when it returns false, `openAudio` is never called and the status says why. `scripts/check-web-shim.mjs`: the shim reports Live as unavailable so main.js can wire the port.

## No finding

- **CSP in the built page** (`web/build.mjs:18-24`): every directive has a use. The only inline style in `src/index.html` is the `style=` at line 69, which is what `style-src 'unsafe-inline'` allows; scripts are `'self'` only; `connect-src` is exactly the two provider hosts. One limit, reading only (per the CSP spec; not tested in a browser): `frame-ancestors`, `sandbox` and `report-uri` are ignored in a `<meta>` policy, and GitHub Pages cannot send headers, so the page can be framed by another site. A framing site cannot read its storage, so this is for SECURITY.md in p127, not a code change.
- **`src-tauri/src/live.rs`:** no finding.
- **`src/live-audio.js`, `src/live-chat.js`, the Live wiring in `src/main.js` (lines 298-323):** no finding beyond R4.
- **`web/agent.js`, `web/stream.js`:** no finding. The thought handling in `stream.js` matches `sse.rs:23-36` and its tests (`:168-190`).
- **`web/shim.js`:** no finding beyond R8. A scan of every `invoke("...")` name in `src/*.js` found 34 commands and none without a handler.

## Measurements for Sahil's Mac, in order of value

1. R4: the speakers test above.
2. R2: `next - currentTime` at `turn_complete`, then talk over the tail.
3. R5: the probe printing event order around `interrupted`.
4. R1: Live, cancel while "CONNECTING...", Live again; note whether it ends by itself.
