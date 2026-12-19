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
| p126 combined: p123 plus the web version, one merge | Claude A | `p126-combined` | DONE on branch: the combined gate found one clash (the web shim did not know the four `live_*` commands) and it was fixed test-first in `web/shim.js`. Merged only by `merge-p126.sh` with Sahil's proof. |
| ETA overlay (`p9-eta`, `p9-eta-js`) | FREE | parked | parked |

## Facts to know
- `main` = f1e0b3d (p122 hands-free loop 1f1e512 plus this file; installed app = 1f1e512). Version 0.3.4. Branch `p126-combined` contains f1e0b3d, so it can fast-forward into main.
- Live API facts measured on Sahil's Mac with his key: models `gemini-3.8-live` (default) and `gemini-3.1-flash-live-preview` both open; `responseModalities` goes inside `setup.generationConfig`; speech out is 24 kHz 16-bit PCM; `serverContent.interrupted` signals barge-in. Probe: `scripts/probes/probe-live.mjs`.
- Linux Rust recipe: apt update, then install libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev libssl-dev pkg-config build-essential; stub `/usr/bin/sandbox-exec` (skip -p/-f/-D args, exec the command) and a `kill` wrapper; env `RUSTUP_TOOLCHAIN=stable-x86_64-unknown-linux-gnu CARGO_TARGET_DIR=/tmp/target`; run `cd src-tauri && cargo test --lib --locked`, and `node scripts/check-all.mjs` for the gate.
- Live mode, what is NOT verified yet (needs Sahil's Mac): a real Google session opened by the Rust side (only a local WebSocket server was tested), text versus binary frames from Google, echo and self-interruption on speakers, echo cancellation in WKWebView, latency with his voice, whether Live understands his speech better than Whisper, free-tier billing. Live mode is voice only: no tool calls and no Allow cards.
- Web version limits: it runs from `dist-web` (`npm run build:web`), keeps keys and chats in the browser, calls Gemini and Claude straight from the page (CORS to the native endpoints is unproven), has no tools, speech or Live voice (those commands are refused in words). The built page was opened in headless Chrome only: it loads, the shim installs, sending without a key shows the plain no-key sentence, the Live button says it is not available in the browser version.
