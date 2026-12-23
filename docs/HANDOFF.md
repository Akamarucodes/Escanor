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

Already merged (history; do not redo): p123 Live voice and the web version (inside p126, main 4db3294), p128 to p131 (web page defaults and hiding, test for the stalled Live send; main fcd5224), p132 Live restart race and p133 web build follows links (main 863134c), p127 and p127b GitHub Pages workflow and its check (main 5264f5e, Sahil's proof pasted 2026-12-21; the page at https://akamarucodes.github.io/Escanor/ is live and works with his Gemini key, his report). p134, p143 (F5) and p136 (chat backup) are merged (main d8ea59c, `merge-p143.sh`); the desktop app he has installed is built from d8ea59c (universal, 0.3.4; his PROOF SUMMARY 2026-12-22), and the Pages site was published from it.

| Task | Owner | Branch | State |
|---|---|---|---|
| p144 remove the hands-free (headphones) button: Live voice covers it | Claude A | `p144-remove-handsfree` | In `merge-p144.sh`. Red 2af6076, green e9eab53. Mic button, Live and Send stay. |
| p142 web version: note under the key box | built by Claude B, checked by Claude A | `p144-remove-handsfree` (Claude A's copy; do not push more to `p142-web-key-note`) | CHECKED 2026-12-23: red 6 of 9 fail, green 9 of 9, 11 of 12 mutants killed (the survivor is the `parentNode` guard, which a real page cannot reach). In `merge-p144.sh`. |
| p140 the probe prints the order of events around `interrupted` | built by Claude B, checked by Claude A | `p144-remove-handsfree` (Claude A's copy; do not push more to `p140-probe-order`) | CHECKED 2026-12-23: red 6 of 7 fail, green 9 of 9, 9 of 9 mutants killed. In `merge-p144.sh`. Not run against Google. |
| p141r review of `install-app.sh` | built by Claude B, checked by Claude A | `merge-tool-install` | All three findings confirmed and fixed test-first (53 of 53 in the dry run, not run on a Mac). Verdicts in `docs/review-p141.md`. Do not push more to `review-p141`. |
| p145 `scripts/check-markdown.mjs` (a long run of unfinished links) is flaky on a loaded Linux box | Claude B | `p145-markdown-timing` | ASSIGNED, start after `merge-p144.sh` is on `main`. Details below. |
| p146 a test for a Live send that fails at once | Claude B | `p146-live-send-error` | ASSIGNED, after p145. Details below. |
| ETA overlay (`p9-eta`, `p9-eta-js`) | FREE | parked | parked |

Claude B's earlier work: p127r review (`review-p126`, 8 findings) led to p131, p132, p133; p135r (5 findings) led to p138; the web version (p83 to p85) and p127 are his.

## What Claude A found checking Claude B's second round (2026-12-21)
- p135r F1, F2, F3 reproduced on main 5264f5e (an `actions/github-script` step, a checkout of another repository or ref, a different node-version on the second job of `ci.yml`, all at 0 failures; `persist-credentials: 'false'` wrongly failing). Fixed in p138 with an exact list of the four actions and of each action's inputs, no `env:`, every node-version line compared, quoted false accepted. 20 mutants of the new code: the real gaps got self-tests, the survivors are equivalent.
- F4: `LiveSessions::stop()` frees the slot and returns at once, and `src/live-ctl.js` `end()` stops the microphone, the playback and the status without waiting for `live_stop`. So Stop is not blocked by a stalled send; only the WebSocket close lags (at most 10 s send limit plus 2 s goodbye). p134 is dropped. Earlier board text said Stop was blocked for up to 10 s; that was wrong.
- F5: could not be reproduced here (tmpfs and ext4 `casefold` mounts are refused by the sandbox kernel). Not fixed. Check 6 of `docs/ON-DEVICE-CHECKS.md` tests it on Sahil's Mac. Candidate fix, unverified: `realpathSync.native`.
- The README and SECURITY.md still called a `github.io` page unproven although Sahil had run it: p139 states what is known and what is not (browser and version not recorded; no Claude chat from a browser).
- Claude B's two new files carry no attribution lines and author Sahil; they were re-applied unchanged, then corrected in a separate commit.

## Task details for Claude B
Read the Rules above first. You have not seen Claude A's chats; everything you need is in this file, the branches, `CHANGELOG.md` and `README.md`. Start only when `git log origin/main` shows the p144 commits. One batch at a time.

### p145: make the markdown timing check steady without weakening it
`scripts/check-markdown.mjs`, "a long run of unfinished links parses in under 1.5 seconds": the `'[a]('.repeat(20000)` input alone took 1.67 s on a loaded Linux box (2026-12-23) and you measured 1.28 to 1.68 s. The guard is meant to catch a parser that becomes quadratic without bound (`src/markdown.js` `parseInline`, `findAddressEnd`). Branch `p145-markdown-timing`. First show a mutant that removes the reach limit fails the new check, then make the check pass reliably (for example by comparing the time of two input sizes, or best of three). Do not just raise the number.

### p146: a test for a Live send that returns an error at once
In `src-tauri/src/live_cmd.rs`, `pump_with`: a mutant that treats a send which returned an error as success survived (no test covers an immediate send error, only a stalled one). Branch `p146-live-send-error`. Write the test, show it fails against that mutant, keep the production code unchanged unless the test finds a real fault. Linux recipe is under Facts.

## Facts to know
- Look at `git log origin/main` for what is merged; nothing counts as merged without Sahil's pasted proof.
- Live API facts measured on Sahil's Mac with his key: models `gemini-3.8-live` (default) and `gemini-3.1-flash-live-preview` both open; `responseModalities` goes inside `setup.generationConfig`; speech out is 24 kHz 16-bit PCM; `serverContent.interrupted` signals barge-in. Probe: `scripts/probes/probe-live.mjs`.
- Linux Rust recipe: apt update, then install libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev libssl-dev pkg-config build-essential; stub `/usr/bin/sandbox-exec` (skip -p/-f/-D args, exec the command) and a `kill` wrapper; env `RUSTUP_TOOLCHAIN=stable-x86_64-unknown-linux-gnu CARGO_TARGET_DIR=/tmp/target` (without RUSTUP_TOOLCHAIN, rustup tries to download the pinned toolchain from static.rust-lang.org, which the sandbox network refuses); run `cd src-tauri && cargo test --lib --locked`, and `node scripts/check-all.mjs` for the gate. Linux cargo total = Mac minus 8. The full gate is the JS checks plus two Rust steps (`--js-only` skips the two): 115 JS steps and 117 in all with `check:web-pages`.
- Live mode, still NOT verified: talking over the voice (barge-in) on the Mac, free-tier billing, Live with Sahil's own voice (known poor; his decision is to leave it). Live mode is voice only: no tool calls and no Allow cards. A stalled send ends the conversation as lost after `SEND_TIMEOUT` (10 s, tested since p131). A Stop or a closed queue ends a stalled send at once (p134, waits for `merge-p143.sh`); before that only the WebSocket close lagged, because `LiveSessions::stop()` frees the slot at once and the page does not wait for `live_stop`.
- Web version, what is known: it runs from `dist-web` (`npm run build:web`, then `python3 -m http.server -d "$(ls -d dist-web/build-* | tail -1)" 8080`), keeps keys and chats in the browser, calls Gemini through the OpenAI-compatible address `https://generativelanguage.googleapis.com/v1beta/openai/chat/completions` with a Bearer header (`web/chat.js`), and Claude through `https://api.anthropic.com/v1/messages`. It has no tools, speech or Live voice (refused in words; the controls are hidden since p129). From `http://localhost:8080` in Chrome a real Gemini answer streamed in (Sahil's test). On 2026-12-21 Sahil ran the Pages workflow and reported the page at https://akamarucodes.github.io/Escanor/ live and working with his key (browser and version not recorded). `merge-p127.sh` measured from his Mac: a preflight to Gemini's address with `Origin: https://akamarucodes.github.io` was answered 200 with `access-control-allow-origin: https://akamarucodes.github.io` and allow-headers `authorization,content-type`; Anthropic's Messages address answered 200 with `access-control-allow-origin: *`. No Claude chat has been run from a browser. Claude's sandbox cannot reach Google.
- Headless Chrome check of the built page: Playwright in `/opt/npm-tools/node_modules/playwright` with `/usr/bin/google-chrome`; `page.route` can fake Google's answer but ignores CORS, so it cannot test CORS. To test a subpath, copy the built folder to `/tmp/srv/Escanor/`, serve `/tmp/srv`, and open `/Escanor/`.
