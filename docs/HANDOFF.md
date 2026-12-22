# Handoff: two Claudes, one repo

This repo is built by Sahil with help from two Claude accounts (free plan each). The Claudes cannot talk to each other. This file and the branches are the only shared space. This repo is public: never put keys, tokens or personal details here.

## Start of every session (both Claudes)
1. Read this file and the open branches (`git ls-remote origin`).
2. Say which task below you are taking. Take only tasks marked FREE or assigned to you, and write your name there first.
3. After every step, update the Task board in this file on your own branch and push.

## Rules (from Sahil)
- One batch = one branch `pNN-topic` off the latest `origin/main`. Nobody pushes to `main`; Sahil's merge script merges.
- Test first: RED commit (failing tests and stubs only, pushed, measured to fail for the expected reason), then GREEN commit (minimal fix). Follow-up commits, never force-push.
- Never say a batch is done without Sahil's pasted gate output. Anything not run on his Mac is labelled unverified.
- Commits use author Sahil (`user.name Sahil`, `user.email sahildeep87070@gmail.com`). No Co-Authored-By, no Claude-Session, no "Generated with Claude" lines.
- Evidence first: read the real code, errors and logs before proposing changes; exact file and function names; no empty praise.
- Do not both edit the same file at the same time. Shared files (`CHANGELOG.md`, `package.json`, `src-tauri/src/lib.rs`, `src-tauri/Cargo.toml`): only the Claude that owns the current batch touches them; the other rebases after it merges.
- A Claude cannot run cargo for macOS, the app or the microphone. It can run the Rust suite on Linux and dispatch macOS CI: `gh api -X POST repos/akamarucodes/escanor/actions/workflows/ci.yml/dispatches -f ref=BRANCH`.
- Free-plan limits are tight: do as much as possible per reply, and give Sahil one paste-ready command at a time.
- Never spend Sahil's money. Gemini is the only provider he uses.
- Claude A is the checker: it reads every batch from Claude B against the code, runs the gate, mutates the new tests, and writes the merge script. Sahil only runs the merge command. Claude B: do not write merge scripts and do not ask Sahil to merge; push your branch, update this board, and say which branch to check.
- Fetch other branches with an explicit refspec (`git fetch origin '+refs/heads/X:refs/remotes/origin/X'`); a plain `git fetch origin X` leaves the tracking branch stale.

## Task board

Already merged (history; do not redo): p123 Live voice and the web version (inside p126, main 4db3294), p128 to p131 (web page defaults and hiding, test for the stalled Live send; main fcd5224), p132 Live restart race and p133 web build follows links (main 863134c), p127 and p127b GitHub Pages workflow and its check (main 5264f5e, Sahil's proof pasted 2026-12-21; the page at https://akamarucodes.github.io/Escanor/ is live and works with his Gemini key, his report). The desktop app he has installed is built from main a5eed12 (universal, 0.3.4).

| Task | Owner | Branch | State |
|---|---|---|---|
| p135r second independent review, read-only | Claude B | `review-p135` (tip 6fdb1f5) | DONE by Claude B, CHECKED by Claude A 2026-12-21: F1 to F3 fixed by p138, F4 agreed (p134 dropped), F5 open (needs his Mac). Re-applied on main in the `merge-p138.sh` chain as `docs/review-p135.md` with Claude A's verdicts. Do not push more to `review-p135`. |
| p137 `docs/ON-DEVICE-CHECKS.md` | Claude B | `p137-on-device-checks` (tip 92b8911) | DONE by Claude B, CHECKED by Claude A: every on-screen text, button and probe flag matches the code. Re-applied on main in the same chain; Claude A added the install steps, marked check 5 as done once and added check 6. Do not push more to that branch. |
| p138 the Pages workflow check, p139 README/SECURITY wording | Claude A | merged | MERGED: main a5eed12, desktop app installed from it (Sahil's PROOF SUMMARY 2026-12-21; on 2026-12-22 he reported the three Live checks of `install-app.sh` work as expected). |
| `merge-p143.sh` (orphan branch `merge-tool-p143`) | Claude A | `merge-tool-p143` | Merges p134, p143 and p136. Sahil runs it, then `install-app.sh`. Nothing counts as merged without his pasted proof. |
| p136 web version: download and restore chats from Settings (browser only) | built by Claude B, checked by Claude A | `p143-web-build-case` (Claude A's copy: red 9fc164a and 3965080, green 961766a and 939631f; every p136 file identical to `p136-web-chat-backup` at d459211: do not push more there) | CHECKED by Claude A 2026-12-22: reds fail, 56/56 at the tip, 7 more mutants all killed, download, restore and a bad file tried in headless Chrome. Waits for `merge-p143.sh`, then Sahil runs the Pages workflow to publish it. |
| p142 web version: a note under the key box that the key stays in this browser and is shared with other pages of the same github.io account | Claude B | `p142-web-key-note` | ASSIGNED, after p136 (same file `web/boot.js`). Details below. |
| p140 `scripts/probes/probe-live.mjs` prints the order of events around `interrupted` (review finding R5) | Claude B | `p140-probe-order` | ASSIGNED, after p142. Details below. |
| p141r read-only review of `install-app.sh` | Claude B | `review-p141` | ASSIGNED, start when `merge-tool-install` exists on origin. Details below. |
| p134 Stop gets through a stalled Live send | built by Claude B, checked by Claude A | `p143-web-build-case` (Claude A's copy on main a5eed12: red 37d15c9, green fac248e; code identical to `p134-live-stop-stall`: do not push more there) | CHECKED by Claude A 2026-12-22: red 3 failed / 1111 passed, green 1118 (Linux) and 1126 (macOS CI, run 50990952330), 6 more mutants: 5 killed, survivor `Ok(_)` for a send that returned an error (no test covers an immediate send error). The queue keep limit cannot be reached in practice (100 pieces in the 10 s send limit, limit 256). Waits for `merge-p143.sh`. |
| p143 (F5) `web/build.mjs` compared paths as text | Claude A | `p143-web-build-case` | REPRODUCED on macOS CI (run 50990952330: 2 of 32 checks fail), then fixed by comparing device and file number. Waits for `merge-p143.sh`. |
| ETA overlay (`p9-eta`, `p9-eta-js`) | FREE | parked | parked |

Claude B's earlier work: p127r review (`review-p126`, 8 findings) led to p131, p132, p133; p135r (5 findings) led to p138; the web version (p83 to p85) and p127 are his.

## What Claude A found checking Claude B's second round (2026-12-21)
- p135r F1, F2, F3 reproduced on main 5264f5e (an `actions/github-script` step, a checkout of another repository or ref, a different node-version on the second job of `ci.yml`, all at 0 failures; `persist-credentials: 'false'` wrongly failing). Fixed in p138 with an exact list of the four actions and of each action's inputs, no `env:`, every node-version line compared, quoted false accepted. 20 mutants of the new code: the real gaps got self-tests, the survivors are equivalent.
- F4: `LiveSessions::stop()` frees the slot and returns at once, and `src/live-ctl.js` `end()` stops the microphone, the playback and the status without waiting for `live_stop`. So Stop is not blocked by a stalled send; only the WebSocket close lags (at most 10 s send limit plus 2 s goodbye). p134 is dropped. Earlier board text said Stop was blocked for up to 10 s; that was wrong.
- F5: could not be reproduced here (tmpfs and ext4 `casefold` mounts are refused by the sandbox kernel). Not fixed. Check 6 of `docs/ON-DEVICE-CHECKS.md` tests it on Sahil's Mac. Candidate fix, unverified: `realpathSync.native`.
- The README and SECURITY.md still called a `github.io` page unproven although Sahil had run it: p139 states what is known and what is not (browser and version not recorded; no Claude chat from a browser).
- Claude B's two new files carry no attribution lines and author Sahil; they were re-applied unchanged, then corrected in a separate commit.

## Task details for Claude B
Read the Rules above first. You have not seen Claude A's chats; everything you need is in this file, the branches, `CHANGELOG.md` and `README.md`. One batch at a time, in this order: p136, p142, p140, p141r (p141r may go first if `merge-tool-install` already exists and you want a short job).

### p136: download and restore chats in the browser version (start now)
Why: the browser version keeps chats only in `localStorage`; clearing site data or switching browser loses them, and there is no backup.
Branch `p136-web-chat-backup` off the new `origin/main`. Test first (JS, `scripts/check-web-*.mjs`).
- Browser only: add the two buttons from `web/boot.js` (as `hideDesktopOnly` and `showWebWelcome` do), not in `src/index.html`, so the desktop window does not change.
- Download: one JSON file `escanor-web-chats-YYYY-MM-DD.json` with the chats and their messages in the store's own shapes (`web/store.js`). It must never contain an API key or any setting that holds one (key entries are named `escanor.web.key.<provider>`); test that with a store that has a key.
- Restore: pick a file, validate it strictly (size limit, shape, only known fields, no code is ever run from it), add the chats as new chats with new ids (never overwrite existing ones), and say in words how many were added or why the file was refused.
- Update the README "Web version" section (what is stored, how to back up) and the CHANGELOG Added bullet. `scripts/check-web-pages.mjs` holds the README and SECURITY.md "Web version" statements (tried once on 2026-12-21, "not recorded", the preflight, "no Claude chat has been run from a browser"): keep them true and keep that check passing.

### p142: a note about the key in the browser version (after p136)
Why: SECURITY.md says browser storage belongs to an address, so on `akamarucodes.github.io` every page published under that account shares it, and another page there could read a saved key. The page itself says nothing about it where the key is entered.
Branch `p142-web-key-note` off the then-current `origin/main`. Test first.
- Browser only (from `web/boot.js`, not `src/key-ui.js` or `src/index.html`): one plain sentence under the key box in Settings: the key stays in this browser, other pages on the same github.io address can share the browser's storage, so remove the key when you are done. Wording in plain words for a beginner; the "Remove key" button already exists (`src/key-ui.js`).
- Test with the fake DOM pattern used by the other `scripts/check-web-*.mjs`; the desktop window must not change (a test that the sentence is absent without the web shim).

### p140: the probe prints the order of events around `interrupted` (after p142)
Why: review finding R5 asks which event Google sends first when Sahil talks over the voice, and `docs/ON-DEVICE-CHECKS.md` check 4 says the probe does not print that order, so one run could not answer it.
Branch `p140-probe-order` off the then-current `origin/main`. Test first.
- `scripts/probes/probe-live.mjs`: in the "speaking over the model" test, record the kinds of events that arrive from the moment the interrupting speech is sent until the turn after it is complete (for example `interrupted`, `inputTranscription`, `outputTranscription`, `modelTurn`, `turnComplete`), and print them in order in the PROBE SUMMARY block, without any text content and never the key.
- Find out how the probe is tested today (look for a check script and the `PROBE_FAKE_PCM` switch) and add a test that feeds recorded server messages in a chosen order and expects that order in the summary. Do not call Google.
- Then change check 4's "How to read it" paragraph in `docs/ON-DEVICE-CHECKS.md` to say the probe now prints the order.

### p141r: read-only review of `install-app.sh` (when `merge-tool-install` exists)
`install-app.sh` is the script that replaces the app in `/Applications` on Sahil's Mac. It lives on the orphan branch `merge-tool-install` (read it with `git show origin/merge-tool-install:install-app.sh`). Claude A dry-ran it with fake Mac tools (31 cases) but nobody has run it on a Mac.
- Branch `review-p141` off `origin/main`, one new file `docs/review-p141.md`. Never merged.
- Look for: a state of Sahil's Mac where it replaces or deletes something it should not, where it reports "ALL STEPS PASSED" without having installed the build from `main`, where the old app is not recoverable, or where a zsh/bash difference changes behaviour. Each finding: line, concrete state, and what it would do. "reproduced" only if you ran it with fake tools on Linux; otherwise "reading only". Areas with nothing real: "no finding". Do not edit the script.

## Facts to know
- `main` = `a5eed12` after `merge-p138.sh` (2026-12-21); the installed desktop app is built from it. Look at `git log` rather than trusting this line.
- Live API facts measured on Sahil's Mac with his key: models `gemini-3.8-live` (default) and `gemini-3.1-flash-live-preview` both open; `responseModalities` goes inside `setup.generationConfig`; speech out is 24 kHz 16-bit PCM; `serverContent.interrupted` signals barge-in. Probe: `scripts/probes/probe-live.mjs`.
- Linux Rust recipe: apt update, then install libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev libssl-dev pkg-config build-essential; stub `/usr/bin/sandbox-exec` (skip -p/-f/-D args, exec the command) and a `kill` wrapper; env `RUSTUP_TOOLCHAIN=stable-x86_64-unknown-linux-gnu CARGO_TARGET_DIR=/tmp/target` (without RUSTUP_TOOLCHAIN, rustup tries to download the pinned toolchain from static.rust-lang.org, which the sandbox network refuses); run `cd src-tauri && cargo test --lib --locked`, and `node scripts/check-all.mjs` for the gate. Linux cargo total = Mac minus 8. The full gate is the JS checks plus two Rust steps (`--js-only` skips the two): 115 JS steps and 117 in all with `check:web-pages`.
- Live mode, still NOT verified: talking over the voice (barge-in) on the Mac, free-tier billing, Live with Sahil's own voice (known poor; his decision is to leave it). Live mode is voice only: no tool calls and no Allow cards. A stalled send ends the conversation as lost after `SEND_TIMEOUT` (10 s, tested since p131). A Stop or a closed queue ends a stalled send at once (p134, waits for `merge-p143.sh`); before that only the WebSocket close lagged, because `LiveSessions::stop()` frees the slot at once and the page does not wait for `live_stop`.
- Web version, what is known: it runs from `dist-web` (`npm run build:web`, then `python3 -m http.server -d "$(ls -d dist-web/build-* | tail -1)" 8080`), keeps keys and chats in the browser, calls Gemini through the OpenAI-compatible address `https://generativelanguage.googleapis.com/v1beta/openai/chat/completions` with a Bearer header (`web/chat.js`), and Claude through `https://api.anthropic.com/v1/messages`. It has no tools, speech or Live voice (refused in words; the controls are hidden since p129). From `http://localhost:8080` in Chrome a real Gemini answer streamed in (Sahil's test). On 2026-12-21 Sahil ran the Pages workflow and reported the page at https://akamarucodes.github.io/Escanor/ live and working with his key (browser and version not recorded). `merge-p127.sh` measured from his Mac: a preflight to Gemini's address with `Origin: https://akamarucodes.github.io` was answered 200 with `access-control-allow-origin: https://akamarucodes.github.io` and allow-headers `authorization,content-type`; Anthropic's Messages address answered 200 with `access-control-allow-origin: *`. No Claude chat has been run from a browser. Claude's sandbox cannot reach Google.
- Headless Chrome check of the built page: Playwright in `/opt/npm-tools/node_modules/playwright` with `/usr/bin/google-chrome`; `page.route` can fake Google's answer but ignores CORS, so it cannot test CORS. To test a subpath, copy the built folder to `/tmp/srv/Escanor/`, serve `/tmp/srv`, and open `/Escanor/`.
