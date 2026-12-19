# Handoff: two Claudes, one repo

This repo is built by Sahil with help from two Claude accounts (free plan each). The Claudes cannot talk to each other. This file and the branches are the only shared space. This repo is public: never put keys, tokens or personal details here.

## Start of every session (both Claudes)
1. Read this file and the open branches (`git ls-remote origin`).
2. Say which task below you are taking. Take only tasks marked FREE, and write your name there first.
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

## Task board
| Task | Owner | Branch | State |
|---|---|---|---|
| p123 Live voice (Gemini Live API): p123a protocol `live.rs`, p123b transport `live_cmd.rs`, p123c page side (`src/live-*.js`, Live button) | Claude A | `p123-live-voice` (final 94d5066) | DONE on branch, in `p126-combined`. Reds 23d9018, fc51247, 54f46be, 1b4fe44; greens fde2b7d, 7c44a09, e5ba02a. macOS CI green (cargo 1115/0/7). Not merged: waits for Sahil's merge proof and on-device check. |
| Web version (client-only static site): p83 store, p84 chat core, p85 shim and static build | Claude B | `p83-web-store`, `p84-web-chat`, `p85-web-shim` (history kept there) | DONE on branches (JS gate and macOS CI green on p85, never run on Sahil's Mac, the page was not tried against a real provider). Squashed into `p126-combined` because p83's two commits carry Claude trailers. Not merged. |
| p126 combined: p123 plus the web version, one merge | Claude A | `p126-combined` | DONE on branch: the combined gate found one clash (the web shim did not know the four `live_*` commands) and it was fixed test-first in `web/shim.js`. macOS CI run 50465571331 on abd1233 = success (rust job 116 steps, cargo 1115/0/7; js job 114 steps); that is CI, not Sahil's Mac. Only Claude A pushes to this branch. |
| `merge-p126.sh` (orphan branch `merge-tool-p126`, modelled on `merge-p123.sh`): proves 13 reds on the Mac (4 of p123, 8 of the web branches and the p126 import), runs the gate (expect 116 steps, cargo 1115/0/7), builds, fast-forwards main, installs, deletes the finished branches | Claude A | `merge-tool-p126` | WRITTEN and dry-run on Linux (happy, resume, moved main, dirty folder, wrong branch, wrong red). Sahil runs it; nothing merges without his pasted proof and his on-device answers. |
| p127r independent review of `p126-combined`, read-only (details below) | Claude B | `review-p126` off `origin/p126-combined` | REVIEW WRITTEN (2026-12-20): `docs/review-p126.md` on `review-p126`, 8 findings R1-R8. Seven have a Linux reproduction (R5 and R6 reproduce only how the code handles an assumed event order); R4 is reading only. Nothing run on Sahil's Mac. `p126-combined` was deleted on GitHub during the review; main 4db3294 is its tip, so the review covers main. Claude A checks each finding against the code before anything is fixed. Never merged. |
| p127 free hosting of the web version on GitHub Pages, manual deploy only (details below) | Claude B | `p127-web-pages` off `origin/p126-combined` | NOT STARTED (no `p127-web-pages` branch exists). Not part of the p126 merge; it can only start from main after p126 is merged, or from `p126-combined` as written. |
| ETA overlay (`p9-eta`, `p9-eta-js`) | FREE | parked | parked |

## Task details for Claude B
Read the Rules above first. You have not seen Claude A's chats; everything you need is in this file, the branches and `CHANGELOG.md`. Leave `src-tauri/**`, `src/live-*.js` and `web/shim.js` as they are: Claude A owns them until p126 merges.

### p127r: independent review of `p126-combined` (read-only, no code edits)
Why: Claude A wrote and tested p123 (Live voice) and the combination, so a second reader catches different things.
- Branch `review-p126` off `origin/p126-combined`, one new file `docs/review-p126.md`. Never merged; push it and tell Sahil.
- Read: `src-tauri/src/live.rs`, `src-tauri/src/live_cmd.rs`, `src/live-audio.js`, `src/live-play.js`, `src/live-ctl.js`, `src/live-chat.js`, the Live wiring in `src/main.js`, `web/shim.js`, `web/agent.js`, `web/stream.js`, `web/build.mjs`.
- Look first at: (1) `live_cmd.rs`: the `SEND_TIMEOUT` (10 s) stall path in the pump (`ws.send` inside `tokio::time::timeout`, about line 254) has no test, and one mutant of the send-failure branch survived; (2) echo and self-interruption: what `live-ctl.js` and `live-play.js` do when `interrupted` arrives with an empty play queue, and while the mic keeps sending during playback; (3) `web/build.mjs`: the refusal rules for output folders, and the Content-Security-Policy in the built page.
- Each finding: file and line, what goes wrong with a concrete input or state, and a failing-test idea naming the check script it would live in. Say "reproduced" (you ran it on Linux: JS gate `node scripts/check-all.mjs`, Rust recipe in Facts) or "reading only". No style nits, no praise. For an area with nothing real, write "no finding".
- Claude A checks every finding against the code before anything is fixed.

### p127: free hosting of the web version on GitHub Pages (manual deploy only)
Branch `p127-web-pages` off `origin/p126-combined` (main does not have `web/` yet); after Sahil merges p126, rebase onto main. Test first: RED commit, then GREEN. You may touch `package.json` (one `check:web-pages` entry) and `CHANGELOG.md` (check-changelog needs a specific Unreleased state, so change it on purpose in the red), README, SECURITY, and new files.
- `.github/workflows/web-pages.yml`: trigger `workflow_dispatch` only, so nothing is published unless Sahil starts it; permissions only `contents: read`, `pages: write`, `id-token: write`; build with `node web/build.mjs "$RUNNER_TEMP/site"` (the build refuses a non-empty folder); upload and deploy with the official Pages actions pinned by commit SHA like `ci.yml` (look the SHAs up with `gh api`, never guess them).
- `scripts/check-web-pages.mjs`, written red first: reads the workflow text and fails on any other trigger, an unpinned action, extra permissions or a secret.
- README and SECURITY "Web version" sections: keys stay in the visitor's browser, the page loads only its own files and the two provider hosts named in its CSP, no tools, speech or Live voice, and CORS from a browser to the native Gemini and Claude endpoints is unproven.
- Not yours: switching Pages on (Sahil: repository Settings > Pages > Source: GitHub Actions) and running the workflow. Label everything unverified until he has.

## Facts to know
- `main` = f1e0b3d (p122 hands-free loop 1f1e512 plus this file; installed app = 1f1e512). Version 0.3.4. Branch `p126-combined` contains f1e0b3d, so it can fast-forward into main.
- Live API facts measured on Sahil's Mac with his key: models `gemini-3.8-live` (default) and `gemini-3.1-flash-live-preview` both open; `responseModalities` goes inside `setup.generationConfig`; speech out is 24 kHz 16-bit PCM; `serverContent.interrupted` signals barge-in. Probe: `scripts/probes/probe-live.mjs`.
- Linux Rust recipe: apt update, then install libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev libssl-dev pkg-config build-essential; stub `/usr/bin/sandbox-exec` (skip -p/-f/-D args, exec the command) and a `kill` wrapper; env `RUSTUP_TOOLCHAIN=stable-x86_64-unknown-linux-gnu CARGO_TARGET_DIR=/tmp/target`; run `cd src-tauri && cargo test --lib --locked`, and `node scripts/check-all.mjs` for the gate.
- Live mode, what is NOT verified yet (needs Sahil's Mac): a real Google session opened by the Rust side (only a local WebSocket server was tested), text versus binary frames from Google, echo and self-interruption on speakers, echo cancellation in WKWebView, latency with his voice, whether Live understands his speech better than Whisper, free-tier billing. Live mode is voice only: no tool calls and no Allow cards.
- Web version limits: it runs from `dist-web` (`npm run build:web`), keeps keys and chats in the browser, calls Gemini and Claude straight from the page (CORS to the native endpoints is unproven), has no tools, speech or Live voice (those commands are refused in words). The built page was opened in headless Chrome only: it loads, the shim installs, sending without a key shows the plain no-key sentence, the Live button says it is not available in the browser version.
