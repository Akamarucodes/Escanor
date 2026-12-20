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
| p123 Live voice (Gemini Live API): p123a protocol `live.rs`, p123b transport `live_cmd.rs`, p123c page side (`src/live-*.js`, Live button) | Claude A | was `p123-live-voice` | MERGED into main inside p126 (2026-12-19) and installed. Sahil's Mac gate: cargo 1115/0/7, 116 steps. On-device: Live and ChatGPT Live held a conversation with each other; first reply after about 1-2 s; no echo or self-interruption noticed; lines are saved in the chat after quit and reopen. Not verified: talking over the voice (his answer was ambiguous). Live does not understand Sahil's own voice well; his decision is to leave it, so nobody works on it unless he reopens it. |
| Web version (client-only static site): p83 store, p84 chat core, p85 shim and static build | Claude B | was `p83-web-store`, `p84-web-chat`, `p85-web-shim` (history kept there) | MERGED into main inside p126 (squashed, because p83's two commits carry Claude trailers). Tested by Sahil in Chrome from `http://localhost:8080` (built with `npm run build:web`) with his real Gemini key: a real answer streamed in. Not tested: any other origin (GitHub Pages), Claude (Anthropic) provider. |
| p126 combined: p123 plus the web version, one merge | Claude A | was `p126-combined` | MERGED, main = `4db3294`. |
| `merge-p126.sh` | Claude A | `merge-tool-p126` | DONE: Sahil ran it, ALL STEPS PASSED. |
| p128 the web version's "Address me as master" is off until switched on (as in the desktop app) | Claude A | `p128-web-master-off` (red fe3e070, green 3e45b0e) | DONE on branch; waits for `merge-p130.sh` (below). Found by Sahil's first web test. |
| p129 the browser version hides what only the desktop app can do (mic, hands-free, Live, Voice, Permissions, Voice setup, Activity) | Claude A | `p129-web-desktop-only` (red fab67fe, green 63d6152) | DONE on branch, stacked on p128; waits for `merge-p130.sh`. |
| p130 the browser version's start screen says it is chat only; chips offer chat-sized prompts | Claude A | `p130-web-welcome` (red 8c17128, test fix cb39d75, green b4f14a4, then this docs commit) | DONE on branch, stacked on p129; waits for `merge-p130.sh`. |
| p131 test for the stalled-send path of Live voice (`live_cmd.rs`: `pump_with` takes the send limit as an argument, `pump` passes `SEND_TIMEOUT`; no behaviour change) | Claude A | `p131-live-send-stall` (red d01bc49, green dd6f760) | DONE on branch, stacked on p130. Linux: full gate 116 steps, cargo 1111/0/7 (Mac expected 1119/0/7); 5 of 5 mutants killed. This is finding 1 of the p127r brief, so Claude B can skip it. |
| `merge-p131.sh` (orphan branch `merge-tool-p131`): proves all reds (the web checks and the p131 cargo red), runs the full gate, fast-forwards main over p128, p129, p130, p131 and the docs commits, rebuilds the web page, deletes the branches. Replaces `merge-p128.sh` and `merge-p130.sh` (do not run those) | Claude A | `merge-tool-p131` | Sahil runs it; nothing counts as merged without his pasted proof. |
| p127r independent review of main (the p126 merge), read-only (details below) | Claude B | `review-p126` | IN PROGRESS: taken by Claude B (2026-12-19), review file `docs/review-p126.md` on this branch. Not part of the p126 merge; optional. |
| p127 free hosting of the web version on GitHub Pages, manual deploy only (details below) | Claude B | `p127-web-pages` off `origin/main` | NOT STARTED (no `p127-web-pages` branch exists). Now that p126 is merged it starts from main, not from `p126-combined`. Read the web facts below first: the one browser test so far ran from `localhost:8080`; a `github.io` origin is untested. |
| ETA overlay (`p9-eta`, `p9-eta-js`) | FREE | parked | parked |

## Task details for Claude B
Read the Rules above first. You have not seen Claude A's chats; everything you need is in this file, the branches and `CHANGELOG.md`. Leave `src-tauri/**`, `src/live-*.js` and `web/shim.js` as they are: Claude A owns them until p126 merges.

### p127r: independent review of `p126-combined` (read-only, no code edits)
Why: Claude A wrote and tested p123 (Live voice) and the combination, so a second reader catches different things.
- Branch `review-p126` off `origin/p126-combined`, one new file `docs/review-p126.md`. Never merged; push it and tell Sahil.
- Read: `src-tauri/src/live.rs`, `src-tauri/src/live_cmd.rs`, `src/live-audio.js`, `src/live-play.js`, `src/live-ctl.js`, `src/live-chat.js`, the Live wiring in `src/main.js`, `web/shim.js`, `web/agent.js`, `web/stream.js`, `web/build.mjs`.
- Look first at: (1) `live_cmd.rs`: the `SEND_TIMEOUT` (10 s) stall path in the pump now has tests (p131); the remaining question is whether a stalled send should let Stop through sooner (it does not today: the pump waits for the send or the limit); (2) echo and self-interruption: what `live-ctl.js` and `live-play.js` do when `interrupted` arrives with an empty play queue, and while the mic keeps sending during playback; (3) `web/build.mjs`: the refusal rules for output folders, and the Content-Security-Policy in the built page.
- Each finding: file and line, what goes wrong with a concrete input or state, and a failing-test idea naming the check script it would live in. Say "reproduced" (you ran it on Linux: JS gate `node scripts/check-all.mjs`, Rust recipe in Facts) or "reading only". No style nits, no praise. For an area with nothing real, write "no finding".
- Claude A checks every finding against the code before anything is fixed.

### p127: free hosting of the web version on GitHub Pages (manual deploy only)
Branch `p127-web-pages` off the latest `origin/main` (it has `web/` since p126). Test first: RED commit, then GREEN. You may touch `package.json` (one `check:web-pages` entry) and `CHANGELOG.md` (check-changelog needs a specific Unreleased state, so change it on purpose in the red), README, SECURITY, and new files.
- `.github/workflows/web-pages.yml`: trigger `workflow_dispatch` only, so nothing is published unless Sahil starts it; permissions only `contents: read`, `pages: write`, `id-token: write`; build with `node web/build.mjs "$RUNNER_TEMP/site"` (the build refuses a non-empty folder); upload and deploy with the official Pages actions pinned by commit SHA like `ci.yml` (look the SHAs up with `gh api`, never guess them).
- `scripts/check-web-pages.mjs`, written red first: reads the workflow text and fails on any other trigger, an unpinned action, extra permissions or a secret.
- README and SECURITY "Web version" sections: keys stay in the visitor's browser, the page loads only its own files and the two provider hosts named in its CSP, no tools, speech or Live voice, and say exactly what was tested: a browser call to Gemini's OpenAI-compatible address works from `http://localhost:8080` in Chrome (Sahil's test); no other origin and not the Claude provider have been tried, so a `github.io` page is unproven until Sahil has run the deployed page.
- Not yours: switching Pages on (Sahil: repository Settings > Pages > Source: GitHub Actions) and running the workflow. Label everything unverified until he has.

## Facts to know
- `main` = `4db3294` before the p128-p130 merge (p126 merged: p123 Live voice plus the web version; installed desktop app = 4db3294, universal, version 0.3.4). After `merge-p131.sh`, main is the tip of `p131-live-send-stall`: look at `git log` rather than trusting this line.
- Live API facts measured on Sahil's Mac with his key: models `gemini-3.8-live` (default) and `gemini-3.1-flash-live-preview` both open; `responseModalities` goes inside `setup.generationConfig`; speech out is 24 kHz 16-bit PCM; `serverContent.interrupted` signals barge-in. Probe: `scripts/probes/probe-live.mjs`.
- Linux Rust recipe: apt update, then install libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev libssl-dev pkg-config build-essential; stub `/usr/bin/sandbox-exec` (skip -p/-f/-D args, exec the command) and a `kill` wrapper; env `RUSTUP_TOOLCHAIN=stable-x86_64-unknown-linux-gnu CARGO_TARGET_DIR=/tmp/target` (without RUSTUP_TOOLCHAIN, rustup tries to download the pinned toolchain from static.rust-lang.org, which the sandbox network refuses); run `cd src-tauri && cargo test --lib --locked`, and `node scripts/check-all.mjs` for the gate. Linux cargo total = Mac minus 8.
- Live mode, still NOT verified: talking over the voice (barge-in) on the Mac, free-tier billing, Live with Sahil's own voice (known poor, left as is). Live mode is voice only: no tool calls and no Allow cards. The `SEND_TIMEOUT` stall path in `live_cmd.rs` is tested since p131 (a stalled send ends the conversation as lost; while it stalls, up to the send limit, the pump does not read and does not see Stop, which is how it was before).
- Web version, what is known: it runs from `dist-web` (`npm run build:web`, then `python3 -m http.server -d "$(ls -d dist-web/build-* | tail -1)" 8080`), keeps keys and chats in the browser, and calls Gemini through the OpenAI-compatible address `https://generativelanguage.googleapis.com/v1beta/openai/chat/completions` with a Bearer header (`web/chat.js`), and Claude through `https://api.anthropic.com/v1/messages` (never tried from a browser). It has no tools, speech or Live voice: those commands are refused in words and, since p129, the controls for them are hidden (`web/boot.js`). From `localhost:8080` in Chrome a real Gemini answer streamed in. A Google forum thread reports a browser CORS block on that address with the OpenAI JS library; Sahil's test shows plain `fetch` from localhost works, other origins are unproven. Fallback if another origin is blocked: Gemini's native `streamGenerateContent?alt=sse` with an `x-goog-api-key` header (unverified).
- Headless Chrome check of the built page: Playwright in `/opt/npm-tools/node_modules/playwright` with `/usr/bin/google-chrome`; `page.route` can fake Google's answer but it ignores CORS, so it cannot test CORS.
