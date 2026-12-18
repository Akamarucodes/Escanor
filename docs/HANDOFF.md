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
| p123b Rust WebSocket transport `live_cmd.rs` (new deps tokio, tokio-tungstenite) | Claude A | `p123-live-voice` | NEXT |
| p123c page side: mic capture, Web Audio playback, barge-in, Live button | Claude A | `p123-live-voice` | after p123b |
| Web version (client-only static site): p84 chat core, p85 shim/build | Claude B | p85 on `p85-web-shim` (off `p84-web-chat`, so it contains p83 and p84); p84 on `p84-web-chat` (off main, takes p83 `p83-web-store` red cfa7dd9, green fafbb8c, unmerged, by merge) | p84a GREEN pushed (`web/chat.js`: models, failure words, history trim, prompt, request; 54 checks in `scripts/check-web-chat.mjs`; JS gate 105 steps passed on Linux, not run on the Mac). p84b GREEN pushed (`web/stream.js`: Gemini and Claude stream reader, split-anywhere safe; 27 checks in `scripts/check-web-stream.mjs`; JS gate passed on Linux, not run on the Mac). p84c GREEN pushed (`web/agent.js`: `chatAgent`, model ladder, streaming events, Stop, failure sentences; 26 checks in `scripts/check-web-agent.mjs`; two quick mutations were caught). JS gate 107 steps passed on Linux, NOT run on the Mac; macOS CI dispatched on `p84-web-chat` (run 50288089286, result not yet read). WARNING for Sahil before merging: the two p83 commits cfa7dd9 and fafbb8c carry `Co-Authored-By` and `Claude-Session` lines, against the rule above; they arrive on `main` with this branch unless rewritten first (nobody force-pushes, so that is Sahil's call). p84 is code-complete pending the changelog line and Sahil's Mac gate; next batch p85 (shim `web/shim.js` + static build) starts only after that. p85a GREEN pushed (`web/shim.js`, `web/boot.js`; 28 checks in `scripts/check-web-shim.mjs`; JS gate passed on Linux). p85b GREEN pushed (`web/build.mjs`, `npm run build:web`, `.gitignore` dist-web; 22 checks in `scripts/check-web-build.mjs`; JS gate 109 steps passed on Linux; the build never deletes, as Sahil chose). macOS CI dispatched on `p85-web-shim` (run 50290905947, result not yet read); p85 is code-complete pending Sahil's Mac gate; the page has NOT been opened in a real browser and no provider has been called from one. p85 CLAIMED 2026-12-18 17:30 IST: p85a shim (`web/shim.js`, `web/boot.js`: the window's 30 Tauri commands onto the web store and `chatAgent`, desktop-only ones refused in words), p85b static build (`scripts/build-web.mjs` into `dist-web/`). p84 macOS CI run 50288089286 = success (not Sahil's Mac). CLAIMED 2026-12-18. p83 is on an old base and conflicts with main in `CHANGELOG.md` and `scripts/check-changelog.mjs`; Claude B resolves that in the merge. This batch touches `CHANGELOG.md` and `package.json` (web check scripts) only; no `lib.rs`, no `Cargo.toml`, nothing of p123. |
| ETA overlay (`p9-eta`, `p9-eta-js`) | FREE | parked | parked |

## Facts to know
- `main` = 1f1e512 (p122 hands-free loop, installed). Version 0.3.4.
- Live API facts measured on Sahil's Mac with his key: models `gemini-3.8-live` (default) and `gemini-3.1-flash-live-preview` both open; `responseModalities` goes inside `setup.generationConfig`; speech out is 24 kHz 16-bit PCM; `serverContent.interrupted` signals barge-in. Probe: `scripts/probes/probe-live.mjs`.
- Linux Rust recipe: apt update, then install libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev libssl-dev pkg-config build-essential; stub `/usr/bin/sandbox-exec` (skip -p/-f/-D args, exec the command) and a `kill` wrapper; env `RUSTUP_TOOLCHAIN=stable-x86_64-unknown-linux-gnu CARGO_TARGET_DIR=/tmp/target`; run `cd src-tauri && cargo test --lib --locked`, and `node scripts/check-all.mjs` for the gate.
