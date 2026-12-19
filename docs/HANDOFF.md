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
| p123 live voice (Gemini Live API): p123a protocol `src-tauri/src/live.rs` | Claude A | `p123-live-voice` | DONE on branch: red 23d9018, green fde2b7d, macOS CI green (1080 tests). Not merged. |
| p123b Rust WebSocket transport `src-tauri/src/live_cmd.rs` (new deps tokio, tokio-tungstenite) | Claude A | `p123-live-voice` | DONE on branch: red fc51247, green 7c44a09 (Linux cargo 1107/0/7, 17 of 18 mutants killed); macOS CI run 50288658762 success (cargo 1115/0/7). Not merged. |
| p123c page side: `src/live-audio.js`, `live-play.js`, `live-ctl.js`, `live-chat.js`, Live button | Claude A | `p123-live-voice` | DONE on branch: red 54f46be, red 2 1b4fe44, green e5ba02a; Linux JS gate 107 steps; macOS CI run 50453579515 success (gate 109 steps, cargo 1115/0/7); JS mutants 34 of 35 killed, 1 equivalent; real page in headless Chrome with fake mic. Waiting for Sahil's merge script proof and on-device check. Not merged. |
| Web version (client-only static site): p84 chat core, p85 shim/build | FREE | from `p83-web-store` (p83 red cfa7dd9, green fafbb8c, unmerged) | not started |
| ETA overlay (`p9-eta`, `p9-eta-js`) | FREE | parked | parked |

## Facts to know
- `main` = f1e0b3d (p122 hands-free loop 1f1e512 plus this file; installed app = 1f1e512). Version 0.3.4. Branch `p123-live-voice` already contains f1e0b3d, so it can fast-forward into main.
- Live API facts measured on Sahil's Mac with his key: models `gemini-3.8-live` (default) and `gemini-3.1-flash-live-preview` both open; `responseModalities` goes inside `setup.generationConfig`; speech out is 24 kHz 16-bit PCM; `serverContent.interrupted` signals barge-in. Probe: `scripts/probes/probe-live.mjs`.
- Linux Rust recipe: apt update, then install libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev libssl-dev pkg-config build-essential; stub `/usr/bin/sandbox-exec` (skip -p/-f/-D args, exec the command) and a `kill` wrapper; env `RUSTUP_TOOLCHAIN=stable-x86_64-unknown-linux-gnu CARGO_TARGET_DIR=/tmp/target`; run `cd src-tauri && cargo test --lib --locked`, and `node scripts/check-all.mjs` for the gate.
- Live mode, what is NOT verified yet (needs Sahil's Mac): a real Google session opened by the Rust side (only a local WebSocket server was tested), text versus binary frames from Google, echo and self-interruption on speakers, echo cancellation in WKWebView, latency with his voice, whether Live understands his speech better than Whisper, free-tier billing. Live mode is voice only: no tool calls and no Allow cards.
