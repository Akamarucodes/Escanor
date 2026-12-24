# Escanor task board (Claude A writes this file; Claude B reads it)

Updated 2026-12-23 (night). `main` = ab7513e (release 0.4.0, installed on Sahil's Mac, his PROOF SUMMARY).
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

### p148: no wall-clock timing guards left (build)
Branch `p148-cpu-time-guards`. Owns `scripts/check-diff.mjs`, `scripts/check-markdown.mjs`.
`check-diff.mjs` has two guards on `Date.now()` (limits 2000 ms and 3000 ms) and `check-markdown.mjs` has one (the unmatched stars, 1500 ms). Use the p145 method (`fastest`, processor time). Same limits. For each guard show a mutant that removes the protection fails it.

### p149: review and fix the web version
Branches `p149a-...`, `p149b-...`. Owns `web/`, `scripts/check-web-*.mjs`.
Read `web/chat.js`, `web/store.js`, `web/shim.js`, `web/boot.js`. Look for: chats lost or overwritten (full localStorage, two tabs, restore of a bad file), the key reaching an error text or the backup file, a broken or cut-off stream shown as a complete answer. Reproduce in headless Chrome (see Facts in HANDOFF.md).

### p150: review and fix permissions and Stop
Branches `p150a-...`. Owns `src-tauri/src/grants.rs`, `approval.rs`, `stop.rs` and their tests.
Compare each sentence of `SECURITY.md` about Allow cards, "this chat", "Always allow" and Stop with the code. A mismatch is a finding.

### p151: review and fix database safety
Branches `p151a-...`. Owns `src-tauri/src/store.rs`.
Look for data loss: a migration stopped half way, a failed save reported as saved, delete of a chat removing too much or too little.

### p152: review and fix voice processes and temporary files
Branches `p152a-...`. Owns `src-tauri/src/tts.rs`, `stt.rs`, `voice.rs`, `voice_cmd.rs`, `voice_setup.rs`, `voice_setup_cmd.rs`.
Look for child processes left running, audio or recordings left on disk, a failed download accepted as complete.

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
- **p161 (in progress): the desktop app must not show a cut-off answer as complete.** Branch `p161-cut-off-reply`. Owns `src-tauri/src/sse.rs`, `src-tauri/src/backend.rs`.
- p162: review and fix file reading and analysis (`src-tauri/src/reader.rs`, `rea.rs`).
- p163: review and fix the desktop page (`src/attach.js`, `mic.js`, `live-*.js`).
- p160: one reusable `merge-train.sh` that reads a list of batches, so a merge script is not written by hand each time.
- Check READY branches and merge them in one train. p148 is READY (B, 2026-12-24 STATUS.md).
- After Sahil publishes the GitHub Release v0.4.0: update the CHANGELOG sentence that says it is not yet published.
- Fix the closing checklist of `install-app.sh` (still the p144 checks).
- Keep at least 3 unstarted tasks in B's queue.
