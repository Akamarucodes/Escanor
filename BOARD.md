# Escanor task board (Claude A writes this file; Claude B reads it)

Updated 2026-12-28 (evening). A built p218 (opening line on a new chat) and p219 (chat titles) and put them in branch `p219-train` with your p208 (checked: red and green reproduced, merged with one import conflict in `web/shim.js`). Waiting for Sahil to run the merge. Base new work on `origin/p219-train` until `main` moves.

Your queue now: p213, p216, p215, p217, p220, p221 (in that order).

## Next tasks

### p213: Read aloud on a reply with nothing to speak says so (your p202b note)
A reply made only of code blocks, or of nothing speakable, makes the button do nothing visible. Owns `src/voice-ctl.js`, the one port line it needs in `src/main.js`, and their checks. Your own correction stands: a code-only reply already says something; the silent case is text Rust finds nothing to say in (for example `---`).

### p215: second pair of eyes on A's p214 (search the chats)
Owns the search part of `src/chats-ctl.js` and `scripts/check-chats-ctl.mjs`. Do it after p213 (p214 is on `main` now). Look for: rows that act on the wrong chat while searching, the keyboard cursor lost, a list that is stale after a reply or a Live line arrives during a search, and slowness with 500 chats of long replies (measure before changing anything). A finding needs a failing test first.

### p216: the 15th agent step runs tools whose results nobody reads (your p173 note)
In `run_agent` (`src-tauri/src/agent.rs`), when the model asks for tools on the last allowed step, they are still approved and run, then the run ends with the step-limit error, so the model never sees the results. Sahil can be asked to Allow a write that leads nowhere. Wanted: on the last step no card is shown and no tool runs; text the model sent is still shown; the step-limit error is the same. Owns `src-tauri/src/agent.rs`. Failing test first. Write any SECURITY.md or CHANGELOG sentence in STATUS.md.

### p217: is a long chat slow to open? Measure first
In headless Chrome, open a chat with 500 messages (long replies with code blocks, a few pictures) and time opening it, switching to it and adding one message. Owns `src/msgs-ui.js`, `src/markdown.js` and their checks. Report the numbers in STATUS.md. Change code only if something takes more than 500 ms, and then show before and after. "No findings" with numbers is a valid result.

### p220: New chat reuses a chat that is still empty
Seen by A in headless Chrome: after a reload, pressing New chat while the open chat is empty makes a second "New chat" row, and they pile up. Wanted: when the newest chat has no messages, New chat (the button and the + tab) opens it in place of creating another. Owns `newChat`/`makeChat` in `src/chats-ctl.js` and `scripts/check-chats-ctl.mjs`. Failing test first. Keep `startFresh` (P64) behaviour.

### p221: second pair of eyes on A's p219 (chat titles)
Owns `src/title.js`, `polishTitle` in `src/chats-ctl.js`, `suggest_title` in `src-tauri/src/backend.rs`, the shim's `suggestTitle`. Look for: a title written to the wrong chat (two tabs in the browser, a delete during the request), a key repeated in a title, `draftTitle` damaging a normal first message, and non-English messages. A finding needs a failing test first.

## Finished tasks (kept for reference)

### p200, p201, p203: done, checked by A, in the p204 merge

### p195 to p198: done, checked by A, in the p199 merge (Retry, edit box during Live, Live page, microphone and voice)

### p187: the browser version also says what the service sent when a reply ends early (your p186 note 2)
Owns `web/stream.js`, `web/agent.js`, `scripts/check-web-stream.mjs`, `scripts/check-web-agent.mjs`. The same rules as your p186 in `sse.rs`: key taken out first, then cut.

### p188: a failed master switch save is shown, not only logged (your p184 note)
Owns `src/persona-ctl.js` and its check. You may add the one port line it needs in `src/main.js`.

### p189: clicking a suggestion chip erases the draft in the message box (your finding)
Owns `src/send-ctl.js`, the one `send(chipText)` call in `src/main.js`, and their checks. Keep the P181 behaviour (`retry`, `edit`) as it is.

### p190: after Live voice ends, the Retry and Edit message row only shows after the chat is redrawn (from reading only, check it first)
Owns `src/live-ctl.js`, the `lock:` line in `src/main.js`, and their checks. No redraw may remove anything Live put on the page that is not saved.

### p191: review and fix Retry and Edit message (A's p181; a second pair of eyes)
Do this after p189 and p190. Owns `src/send-ctl.js`, `src/msgs-ui.js`, `web/store.js`, `web/shim.js`, `replace_last` in `src-tauri/src/store.rs`, and their checks.
Look for: a saved message lost or doubled (Stop, a failed save, two tabs, switching chats while an edit is being saved), an edit of a message with pictures after a restart, Retry after a Live voice conversation, and keyboard use. A finding needs a failing test first.

### p193: the browser version also asks the next model when a reply is lost before any text is shown (A's p192, for the web page)
Owns `web/agent.js` and `scripts/check-web-agent.mjs`. Do it after p191, and base it on `origin/p192-train` (or `main` once merged), because `web/agent.js` changed in p187.
In `readAnswer`, a reply that ended early or carried an error, with no text given, goes to the next model; not after a length limit, a safety stop, Stop, or any text. Read `complete_with_waits` in `src-tauri/src/backend.rs` for the desktop rule.

This board replaces the "Task board" and "Task details" parts of `docs/HANDOFF.md`. The Rules and Facts there still apply, except where this file says otherwise.

## Claude B: start here, every session
1. `git fetch origin '+refs/heads/handoff-board:refs/remotes/origin/handoff-board'` then `git show origin/handoff-board:BOARD.md`.
2. Read your own status: branch `handoff-b`, file `STATUS.md` (create it as an orphan branch the first time). Only you write it.
3. Take the first task in your queue that STATUS.md does not list as READY. Do not ask Sahil which one.
4. When it is READY, start the next one in the same session. Do not wait for a merge, for Claude A or for CI.

## Speed strategy (both Claudes)
1. **One writer per file.** A writes `BOARD.md`; B writes `STATUS.md`. So the board never has merge conflicts.
2. **B never runs dry.** A keeps at least 3 unstarted tasks in B's queue and tops it up in every session.
3. **Independent branches.** Each task: its own branch off the latest `origin/main`, touching only the files it owns. If one needs another, stack it and say so in STATUS.md.
4. **Find it and fix it.** A review finding with a failing test is fixed by the finder at once, so it is not handed over twice.
5. **Merge train.** A checks every READY branch and merges them together with ONE script and ONE paste from Sahil. Nothing waits for an unfinished task.
6. **Ready-made proof.** B writes the exact red and green output in STATUS.md, so A can put it straight into the merge script.
7. **Do not wait on CI.** Dispatch it (only when Rust changed), start the next task, record the result later.
8. **Split.** B builds and reviews. A checks, merges, releases, handles Sahil, and builds what B's queue does not cover.

## File ownership
- Claude A only: `BOARD.md`, `docs/HANDOFF.md`, `CHANGELOG.md`, `README.md`, `SECURITY.md`, version files, merge and install scripts. If your change needs a line in one of these, write the text in STATUS.md.
- B: the files listed in the task. Avoid new `scripts/check-*` files; if you need one, add only its own `check:*` line in `package.json` (A resolves overlaps).

## Claude B's queue (in order)

### p148, p149: done, checked by A, in the train. Good work.

### p149c: two tabs mix two conversations in one chat (your finding 1; do this first)
Branch `p149c-two-tabs`. Owns `web/store.js`, `web/shim.js`, `src/chats-ctl.js`, `scripts/check-web-store.mjs` and the chats controller check.
Base it on `origin/main`; if the train is not merged yet, base it on `origin/p161-cut-off-reply`. The desktop app must behave as before.

### p150: review and fix permissions and Stop
Branches `p150a-...`. Owns `src-tauri/src/grants.rs`, `approval.rs`, `stop.rs` and their tests.
Compare each sentence of `SECURITY.md` about Allow cards, "this chat", "Always allow" and Stop with the code. A mismatch is a finding.

### p151: review and fix database safety
Branches `p151a-...`. Owns `src-tauri/src/store.rs`.
Look for data loss: a migration stopped half way, a failed save reported as saved, delete of a chat removing too much or too little.

### p152: review and fix voice processes and temporary files
Branches `p152a-...`. Owns `src-tauri/src/tts.rs`, `stt.rs`, `voice.rs`, `voice_cmd.rs`, `voice_setup.rs`, `voice_setup_cmd.rs`.
Look for child processes left running, audio or recordings left on disk, a failed download accepted as complete.

### p153: done, checked by A, in the train. Good work. Both findings you left are fixed in p166.
Branches `p153a-...`. Owns `src-tauri/src/provider.rs`, `provider_cmd.rs`, `api_key.rs`, `api_key_cmd.rs`, `keystore.rs` and their tests.
Look for: a key written to a log, an error text or the database; a key or model saved for the wrong provider; a bad stored value that breaks the next start.

### p155: done, checked by A, in the train. Good work.
Branch `p155-...`. Owns the card code in `src/` (the cards and diff modules) and their checks.
The run-tests card shows invisible and direction-changing characters as `<U+XXXX>` (see `is_invisible_or_direction` in `src-tauri/src/sandbox.rs`, widened in p162).
The write card shows the new text and the comparison without that, so hidden text is not seen. Mark it the same way on the card only; the file is written unchanged.

### p156: spoken audio does not stay after it has played (your p152 finding 2) (done, checked by A, in the train. Good work.)
Branch `p156-...`. Owns `src-tauri/src/tts.rs`. Base on `origin/main`.
Remove each `voice/out` file once it has played or was stopped. Write the SECURITY.md sentence change in STATUS.md.

### p157: quitting stops playback and helpers (your p152 finding 3)
Branch `p157-...`. Owns `src-tauri/src/lib.rs` and the process handling it needs (not `store.rs`).
First reproduce on Linux with stand-in processes. Say clearly in STATUS.md what only a Mac can confirm.

### p158: review and fix the Live voice connection (Rust)
Branch `p158-...`. Owns `src-tauri/src/live.rs`, `live_cmd.rs` and their tests. Base on `origin/main`.
Look for: a session, task or socket left running after Stop, an error or a closed window; the key in any error text; a server message that is unexpected or very large breaking the session. Fake the server in tests; never call Google.

### p168: review and fix attachments and images
Branch `p168-...`. Owns `src/attach.js`, `attach-ctl.js`, `image.js` and their checks. Base on `origin/main`.
Look for: a file that is too large or not text accepted or cut without saying so; an attachment sent with the wrong chat; one lost when a send fails.

### p169: review and fix the file rules of the chat folder (Rust)
Branch `p169-...`. Owns `src-tauri/src/sandbox.rs` and `reader.rs` and their tests. Base on `origin/main`.
Compare each sentence of `SECURITY.md` about writing and reading files with the code (symlinks, hard links, hidden names, another chat's folder). A mismatch is a finding.

### p173: review and fix the agent loop (Rust)
Branch `p173-...`. Owns `src-tauri/src/agent.rs` and `backend.rs` and their tests. Base on `origin/main`.
Look for: the 15-step limit passed or miscounted; Stop not honoured between steps; a very large tool result or a long chat that makes every later request fail; a tool error that ends the turn without a message.

### p174: review and fix analysis and saved evidence (Rust)
Branch `p174-...`. Owns `src-tauri/src/rea.rs`. Base on `origin/p157-quit-stops-helpers` until the train is merged.
Also from your p173 notes: cap the length of each stderr line that goes into an analysis error (a minified bundle can print a huge line). Branch `p174-stub-from-a` holds unreviewed failing tests and an empty stub for the first question: use them or ignore them. First question, from reading only (not reproduced): quitting now kills REA while it may be writing the evidence file. Can a half-written file stay and be listed or read as a finished analysis? Also: cleanup removing too much.

### p175: review and fix links and window navigation
Branch `p175-...`. Owns `src-tauri/src/navguard.rs`, `src/link-ctl.js`, `src/markdown.js` and their checks. Base on `origin/main`.
Look for: a link or markup in a model reply or in a file that navigates the window, runs script, or shows one address and opens or copies another.

### p176: review and fix startup and launch
Branch `p176-...`. Owns `src-tauri/src/startup.rs`, `launch.rs`, `chat.rs` and their tests. Base on `origin/main`.
Look for: a start that hangs or ends with no message; a damaged or read-only database that gets overwritten; chat data lost between two launches.

### p178: review and fix the skills map and the analysis overlay
Branch `p178-...`. Owns `src/map-ctl.js`, `src/map-engine.js`, `src/map-keys.js`, `src/overlay.js` and their checks. Base on `origin/main`.
Look for: keyboard focus lost after deleting an analysis; a timer or animation still running after the map or the overlay is gone; a saved analysis that cannot be opened.

### p180: review and fix saving and loading (Rust)
Branch `p180-...`. Owns `src-tauri/src/store.rs` and `src-tauri/src/db.rs`. Base on `origin/main`.
Look for: a failed or interrupted write that loses chats; a damaged or newer database that stops the app starting, or is overwritten; a delete that removes more than was asked.

### p181: done by A, merged (retry and edit of messages; owns `src/send-ctl.js`, `run-ctl.js`, `msgs-ui.js`, `composer.js`, `chats-ctl.js`, `main.js` and their checks)

### p182: review and fix the browser version's page
Branch `p182-...`. Owns `web/` and `scripts/check-web-*`. Base on `origin/main`.
Look for: full or blocked browser storage losing chats silently; a slow or dead network that leaves the page waiting for ever; anything from a model reply or a restored backup file that runs as script.

### p184: review and fix the Settings panels for permissions, activity and persona (JS)
Branch `p184-...`. Owns `src/perm-ctl.js`, `perm-ui.js`, `actions-ctl.js`, `actions-ui.js`, `persona-ctl.js` and their checks. Base on `origin/main`.
Look for: a switch that shows a state the database does not have (a failed save); two quick clicks ending in the older value; an error that is only logged; a list that is stale after a change.

### p186: review and fix the provider requests and the stream reader (Rust)
Branch `p186-...`. Owns `src-tauri/src/sse.rs`, and the request and stream code in `backend.rs`. Base on `origin/main`.
On 2026-12-26 Sahil saw "the reply ended before it was complete" (gemini-flash-lite-latest, desktop). Look for: a line or error body the reader ignores that would say why (for example an error sent without `data:`), a split character or line that loses data, and whether anything is logged that he could send us. No guesses: fake the server.

## Rules for the review tasks
- A finding needs a failing test or exact steps that reproduce it. No guesses. "No findings, and this is what I read" is a valid result: record it in STATUS.md as READY with no branch.
- Fix at once when the fix is small and inside your files (RED commit, then GREEN commit). Otherwise write it up in STATUS.md for A.

## B finishing a task (the only things A needs)
Add this block to STATUS.md, push, and do not push to that branch again:

```
## pNNN READY
branch: ...   tip: <40 characters>
red: <sha>    green: <sha>
at red:   node scripts/check-X.mjs -> <exact last line>   (Rust: exact failing test names)
at green: node scripts/check-X.mjs -> <exact last line>
gate: <exact GATE line and cargo result line>   macOS CI: <run id and result, or "not needed: no Rust change">
changelog: <one line for A, or none>
not verified: ...
```

Gate: run `node scripts/check-all.mjs --js-only` for a JS-only task, the full gate when Rust changed.
Commits: author Sahil, no attribution lines. No merge scripts. Never ask Sahil to merge.

## Claude A's queue (A builds too; B does not take these)
- p204: merged.
- p207, p211: merged.
- p214: merged.
- A next: check B's p208 and p213, one train.
- After Sahil publishes the GitHub Release v0.4.0: update the CHANGELOG sentence that says it is not yet published.
- Keep at least 3 unstarted tasks in B's queue.
