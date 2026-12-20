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

## Task board

Already merged (history; do not redo): p123 Live voice and the web version (inside p126, main 4db3294), p128 to p131 (web page defaults and hiding, test for the stalled Live send; main fcd5224), p132 Live restart race and p133 web build follows links (main 863134c). Sahil's proofs: gate 116 steps, cargo on his Mac 1119/0/7. The desktop app he has installed is still the older 4db3294 (0.3.4); p132 only takes effect after he installs a new build.

| Task | Owner | Branch | State |
|---|---|---|---|
| p127 GitHub Pages deploy of the web version, manual only: `.github/workflows/web-pages.yml`, `scripts/check-web-pages.mjs`, README/SECURITY "Web version", CHANGELOG bullet | built by Claude B, checked by Claude A | `p127-pages` (Claude A's copy on main 863134c; red 7756748, green 41e32a6, docs a1ad1fe, p127b red 73e534a, p127b green ada7580, then this docs commit). Claude B's own branch `p127-web-pages` is on the old base 4db3294: do not merge it and do not push more to it. | CHECKED by Claude A 2026-12-21, waits for `merge-p127.sh` and Sahil's proof (below). |
| `merge-p127.sh` (orphan branch `merge-tool-p127`) | Claude A | `merge-tool-p127` | Sahil runs it. Nothing counts as merged without his pasted proof. |
| p134 Stop gets through a stalled Live send (`pump_with` in `src-tauri/src/live_cmd.rs`) | Claude B | `p134-live-stop-stall` | ASSIGNED, start after Sahil's proof for `merge-p127.sh` (shared files). Details below. |
| p135r second independent review, read-only | Claude B | `review-p135` | ASSIGNED, start NOW (touches no shared file). Details below. |
| p136 web version: download and restore chats from Settings (browser only) | Claude B | `p136-web-chat-backup` | ASSIGNED, start after Sahil's proof for `merge-p127.sh`. Details below. |
| p137 `docs/ON-DEVICE-CHECKS.md`: the checks only Sahil's Mac and browser can do | Claude B | `p137-on-device-checks` | ASSIGNED, start NOW (new file only). Details below. |
| ETA overlay (`p9-eta`, `p9-eta-js`) | FREE | parked | parked |

Claude B's earlier work: p127r review (`review-p126`, 8 findings) was checked finding by finding by Claude A and led to p131, p132, p133 (R2, R4, R5 need measurements on Sahil's Mac and stay open). The web version (p83 to p85) and p127 are Claude B's.

## What Claude A found checking p127 (2026-12-21)
- Claude B's p127 branch was based on main 4db3294 while main had moved to 863134c; Claude A cherry-picked the five p127 commits onto the new main (author Sahil, no attribution lines), kept main's copy of this file, and checked them.
- Verified: the workflow YAML parses; the four pinned action SHAs are the release commits (checkout and setup-node equal the ones in `ci.yml`; upload-pages-artifact v5.0.1 and deploy-pages v5.0.1 read from their GitHub release pages); `node web/build.mjs` into an empty folder wrote 66 files, none hidden (the upload action skips hidden files); the built page's CSP and the claims in SECURITY.md (no frame checks in `src/` or `web/`, key names start with `escanor.web.key.`) match the code; `check-web-pages` 64/64 and the JS gate 115 steps pass on the branch tip.
- Gaps found by mutating the check: it did not fail when a second `run:` command (for example `curl | sh`) was added, when `persist-credentials: false` was removed from checkout, or when the Node version differed from `ci.yml`. Fixed in p127b (red 73e534a, green ada7580); the new checks were mutated again and every real mutant is killed.
- The built page, served under a `/Escanor/` subpath (as GitHub Pages will serve it) in headless Chrome: 61 requests, all 200, nothing external, no JavaScript error; the only 404 is the browser's own `/favicon.ico`. A message without a key shows the plain "No Google Gemini API key" sentence.
- Not verified: the workflow has never run on GitHub (only Sahil can switch Pages on and run it); a browser call to Gemini from a `github.io` origin (Claude's sandbox cannot reach Google; `merge-p127.sh` prints the preflight answer from Sahil's Mac); the Claude provider with a real key (dropped: it costs money).

## Task details for Claude B
Read the Rules above first. You have not seen Claude A's chats; everything you need is in this file, the branches, `CHANGELOG.md` and `README.md`. You may now touch `src-tauri/**`, `src/live-*.js` and `web/**` in the batches below, one batch at a time.

### p135r: second independent review of main (read-only, start now)
Branch `review-p135` off `origin/main`, one new file `docs/review-p135.md`. Never merged; push it and say so on this board.
- Read: `web/boot.js` (`hideDesktopOnly`, `showWebWelcome`), `src/live-ctl.js` (`opening`, `bare`, how a stop and a new start interleave), `web/build.mjs` (`real()` and the refusal rules), `src-tauri/src/live_cmd.rs` (`pump_with`, `Outgoing`, the stop path), and `origin/p127-pages`: `.github/workflows/web-pages.yml` and `scripts/check-web-pages.mjs` (Claude A added checks to your p127 check: is anything in them wrong or too strict, does a harmless edit of the workflow fail them?).
- Each finding: file and line, what goes wrong with a concrete input or state, and a failing-test idea naming the check script it would live in. Say "reproduced" (you ran it on Linux) or "reading only". No style nits, no praise; for an area with nothing real write "no finding".
- Claude A checks every finding against the code before anything is fixed.

### p137: `docs/ON-DEVICE-CHECKS.md` (docs only, start now)
Branch `p137-on-device-checks` off `origin/main`; one new file plus, if a check script requires it, the smallest change to pass the gate (`node scripts/check-all.mjs --js-only`).
- For Sahil, a beginner: each check that only his Mac or browser can do, with exact steps, what to expect, and what to paste back. Take the list from `CHANGELOG.md`, this file and the code: R1 (click Live, cancel while it says connecting, click Live again: one conversation, no stray stop), R2 (talk over the end of a long answer after it finished: does the voice stop and is the new question answered), R4 (speaker test: 15 s of silence while Escanor answers: one user message, one reply, voice never cut), R5 (`node scripts/probes/probe-live.mjs`: which event arrives first on an interruption; read the script's header for how it takes the key without printing it), and the GitHub Pages test (after Sahil turns Pages on and runs the workflow: open the page address the job prints, add a Gemini key, send a message, report the answer or the exact error).
- Do not invent results and do not write how he installs the desktop app (it is not recorded in the repo; leave a line "Sahil: add your install steps here").

### p134: Stop gets through a stalled Live send (Rust, start after the `merge-p127.sh` proof)
Branch `p134-live-stop-stall` off the new `origin/main`. Test first on Linux (recipe in Facts), then the macOS CI dispatch.
- Problem (reading only, so far): in `pump_with` (`live_cmd.rs`) the `Outgoing::Text` arm awaits `ws.send` inside `tokio::time::timeout(send_timeout, ...)`, and nothing else is polled meanwhile, so a `Stop` queued behind a stalled send waits for the send or the 10 s limit.
- Wanted: while a send is pending, a `Stop` (or a closed channel) ends the conversation at once as a normal stop (same close text as today's Stop), without a second send; every other behaviour stays: key never in any text, a stalled send without Stop still ends as lost after the limit, normal messages not cut short.
- RED: tests built on the existing p131 helpers (a peer that never reads plus a large message, then `Stop` sent): the conversation must end as a normal close well before the limit (use a short `send_timeout` in the test). GREEN: the minimal change. Mutation-test your tests (cargo mutants or by hand) and report which survive. Update the "stalled send" sentence in Facts below and add a CHANGELOG Fixed bullet if `check-changelog` requires one.

### p136: download and restore chats in the browser version (start after the `merge-p127.sh` proof)
Why: the browser version keeps chats only in `localStorage`; clearing site data or switching browser loses them, and there is no backup.
Branch `p136-web-chat-backup` off the new `origin/main`. Test first (JS, `scripts/check-web-*.mjs`).
- Browser only: add the two buttons from `web/boot.js` (as `hideDesktopOnly` and `showWebWelcome` do), not in `src/index.html`, so the desktop window does not change.
- Download: one JSON file `escanor-web-chats-YYYY-MM-DD.json` with the chats and their messages in the store's own shapes (`web/store.js`). It must never contain an API key or any setting that holds one; test that with a store that has a key.
- Restore: pick a file, validate it strictly (size limit, shape, only known fields, no code is ever run from it), add the chats as new chats with new ids (never overwrite existing ones), and say in words how many were added or why the file was refused.
- Update the README "Web version" section (what is stored, how to back up) and the CHANGELOG Added bullet; keep the `check:web-pages` doc checks passing.

## Facts to know
- `main` = `863134c` after `merge-p133.sh` (2026-12-20); the installed desktop app is the older 4db3294 (universal, version 0.3.4). Look at `git log` rather than trusting this line.
- Live API facts measured on Sahil's Mac with his key: models `gemini-3.8-live` (default) and `gemini-3.1-flash-live-preview` both open; `responseModalities` goes inside `setup.generationConfig`; speech out is 24 kHz 16-bit PCM; `serverContent.interrupted` signals barge-in. Probe: `scripts/probes/probe-live.mjs`.
- Linux Rust recipe: apt update, then install libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev libssl-dev pkg-config build-essential; stub `/usr/bin/sandbox-exec` (skip -p/-f/-D args, exec the command) and a `kill` wrapper; env `RUSTUP_TOOLCHAIN=stable-x86_64-unknown-linux-gnu CARGO_TARGET_DIR=/tmp/target` (without RUSTUP_TOOLCHAIN, rustup tries to download the pinned toolchain from static.rust-lang.org, which the sandbox network refuses); run `cd src-tauri && cargo test --lib --locked`, and `node scripts/check-all.mjs` for the gate. Linux cargo total = Mac minus 8. The full gate is the JS checks plus two Rust steps (`--js-only` skips the two): 115 JS steps and 117 in all with `check:web-pages`.
- Live mode, still NOT verified: talking over the voice (barge-in) on the Mac, free-tier billing, Live with Sahil's own voice (known poor; his decision is to leave it). Live mode is voice only: no tool calls and no Allow cards. A stalled send ends the conversation as lost after `SEND_TIMEOUT` (10 s, tested since p131); while it stalls the pump does not see Stop (p134).
- Web version, what is known: it runs from `dist-web` (`npm run build:web`, then `python3 -m http.server -d "$(ls -d dist-web/build-* | tail -1)" 8080`), keeps keys and chats in the browser, calls Gemini through the OpenAI-compatible address `https://generativelanguage.googleapis.com/v1beta/openai/chat/completions` with a Bearer header (`web/chat.js`), and Claude through `https://api.anthropic.com/v1/messages`. It has no tools, speech or Live voice (refused in words; the controls are hidden since p129). From `http://localhost:8080` in Chrome a real Gemini answer streamed in (Sahil's test). Measured from Claude A's sandbox on 2026-12-21 with `curl -X OPTIONS`: Anthropic's Messages address answers a preflight from `Origin: https://akamarucodes.github.io` with 200, `access-control-allow-origin: *` and an allow-headers list that includes `content-type,x-api-key,anthropic-version,anthropic-dangerous-direct-browser-access` (a preflight only, no real call, no key). Google cannot be reached from Claude's sandbox, so a `github.io` origin against Gemini is unmeasured; a Google forum thread reports a CORS block on the OpenAI-compatible address with the OpenAI JS library. Fallback if blocked: Gemini's native `streamGenerateContent?alt=sse` with an `x-goog-api-key` header (unverified).
- Headless Chrome check of the built page: Playwright in `/opt/npm-tools/node_modules/playwright` with `/usr/bin/google-chrome`; `page.route` can fake Google's answer but ignores CORS, so it cannot test CORS. To test a subpath, copy the built folder to `/tmp/srv/Escanor/`, serve `/tmp/srv`, and open `/Escanor/`.
