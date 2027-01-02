# Escanor

![Escanor: study software, see the evidence, build something similar](docs/banner.svg)

Escanor is a desktop chat app for studying software. You point it at an app, a binary or a feature, it runs REA on it, shows the evidence REA found (with REA's own limits and confidence), and can write a small similar feature into a sandbox folder and run its tests. Every analysis, file write, file read, evidence read, test run, remember and forget waits for your Allow (or for the Allow for this chat that you gave earlier, which covers only new files, reads of this chat's files, the evidence of one saved analysis and one exact folder), and each one that reaches a card, or is allowed without one, is listed under Settings > Activity.

## At a glance

| | |
|---|---|
| Version | 0.5.0 |
| Platform | macOS on Apple Silicon (arm64); the download also holds an Intel build that has never been run |
| Built with | Tauri 2: a Rust core and a plain JavaScript window |
| AI | Gemini (the default), Anthropic Claude or OpenAI GPT, through your own API key; a free Gemini key is enough to start |
| Voice | Piper (speech out) and Whisper `small.en` (speech in), installed on first run |
| Safety | A tool call waits for your Allow, or for an Allow for this chat that you gave earlier (kept in memory only) |
| Offline UI | The window interface is bundled in the app. Chat, folder analysis and Voice setup use the network when you start them. |
| Status | Not signed or notarized, and tested on one Mac so far |

## Screenshots

These are real screenshots of the app, taken on a Mac. The chat history on the left, the open tabs and the Activity list (it shows file paths) are cropped out. In the Settings screenshot the "Address me as master" switch is unticked, which is also how it starts (it is off by default).

![The Escanor chat screen: the orb, the welcome text, three suggestions and the message box](docs/screenshots/chat.png)

![The Settings window: API key with the provider picker, Voice, Personality, and Voice setup with every part Installed](docs/screenshots/settings.png)

## What it is

| Feature | What you get |
|---|---|
| Chat | A new chat opens with a greeting (with your name, if you type one in Settings). History grouped by day and tabs, where a chat is named from your first real message and then by a short title the model suggests, or by you (click it twice to rename it; on a phone the browser version has a pencil button), Command+N for a new chat and Command+K to search, Escape to stop an answer, an arrow back to the latest message once you have scrolled up, a **Search chats** box that finds a chat by its title or by what was said (not by the text inside attached files), the Escanor orb, and a Skills map built from your saved analyses. Choose a node and press Delete this analysis to remove that saved analysis and its evidence file. |
| Providers | Settings > API key has a provider picker: Google Gemini (the default), Anthropic Claude and OpenAI GPT. Each provider has its own key. Claude also has an optional Workspace ID field, needed only for a personal or service account key that is not tied to a workspace. Claude and OpenAI have not been tried with a working chat yet. |
| Chat backup | Settings > Chat backup downloads your chats to a file in Downloads and restores them. Restore only adds chats. The file is the same as the browser version's, so it moves between the two. Saved analyses, settings and API keys are not in it. |
| Save a chat | Settings > This chat saves the chat you are in as a Markdown text file in Downloads. Pictures and attached files are named, not included. A chat that holds a saved API key is not written. |
| Attach | The paperclip attaches text or code files and pictures (PNG, JPEG, WebP or GIF) to a message. You can also drop files on the window, or paste a picture into the message box; a paste that carries text stays a text paste. Pictures are shrunk in the window and, in the desktop app, saved with the chat on your Mac, so they show again when you open it; deleting the chat deletes them. Click a picture to see it large. The browser version keeps a limited number of them in its storage, the oldest giving way first, but cannot send pictures. The newest picture in a chat is sent again with each later message in that chat. Only the Gemini picture model reads pictures. |
| Analyze | Point it at a JavaScript or Electron app folder. REA runs on it and the evidence comes back with REA's own limits and confidence. |
| Build | Writes a small similar feature into a sandbox folder and runs its tests without network access. |
| Stop | While an answer is being made, Send becomes Stop. It ends the model call, a waiting Allow card (counted as Deny) and a running test run or analysis. What had arrived is kept in the chat, marked as incomplete. |
| Allow cards | Analyze, write a file, read a file, read saved evidence, run the sandbox tests, remember a fact and forget a fact each wait for your Allow. Read a file reaches only text files in this chat's sandbox folder. The run-tests card shows the text of each test file, every line starting with a vertical bar, and says in its first line when not all of it is shown (more than 16,000 bytes of one file, or 64,000 on the card, is cut off; a file that is not text or has a second name on disk is not shown); files that the tests import are not shown. A write over a file that exists says so and shows what it replaces, line by line (removed lines in red, added lines in green, long unchanged stretches folded); a file that is larger than 16,000 bytes, is not text or has a second name on disk is not shown, and the card says why. The model can also read the saved evidence of an analysis, by its number and never by a path, 16,000 bytes at a time or around a word it looks for. The card also offers Allow for this chat for new files, file reads, the evidence of one saved analysis and one exact folder; it is kept in memory only, and the one for new files ends when an analysis, a test run, a file read or an attachment brings in text you did not write. A test run is asked every time. When the chat holds text you did not write (an attached file or image, an analysis, a test output or a file Escanor read), the card says so. An analysis card also offers Always allow this folder: that exact folder (never one inside or around it) is saved in the local database on your Mac, and later analyses of it in any chat run without a card. Settings > Permissions revokes that folder or blocks a tool. Settings > Activity lists every call that reached a card or was allowed without one. |
| Links | A web link in a reply never opens inside Escanor, and the app window itself refuses to leave its own pages, so even a right-click on a link cannot take it to a web page. The link shows its real address next to the label, with a Copy button, so you can check it and paste it into your browser. |
| Voice (optional) | Spoken replies (Piper voices Alba and Jenny) and voice input (Whisper `small.en`). The mic button puts what you said in the message box for you to send. The Live button starts a live conversation through Google's Gemini Live API: you talk, Escanor answers in its own voice, and you can speak over it to interrupt, with no clicking between turns. Live mode is off at every start, needs the Gemini key, and works best with headphones, so that Escanor does not hear itself. It streams your microphone audio to Google (see What leaves your Mac). |
| Opening animation | When you open the app, only the name ESCANOR is drawn on screen for about three seconds, with no window around it. Then the app window opens and fades in. The animation is `src/splash.html`; `src-tauri/src/launch.rs` opens the real window afterwards, even if the animation page fails. |

## How it works

```mermaid
flowchart LR
  W["Window<br/>chat, Skills map, Settings"] -->|commands| R["Rust core"]
  R -->|chat.rs| G["Model provider<br/>Gemini, Claude or OpenAI<br/>your own API key"]
  R -->|approval.rs| A["Allow card<br/>nothing runs before you click"]
  A -->|rea.rs| E["REA<br/>run with npx"]
  A -->|sandbox.rs| S["sandbox folder<br/>files and tests"]
  R -->|keystore.rs| K["private key file<br/>the API key"]
  R -->|store.rs| D["SQLite<br/>chats, facts, analyses"]
  R -->|tts.rs| P["Piper<br/>spoken replies"]
  R -->|stt.rs| H["Whisper<br/>voice input"]
```

The model decides which tool to call. The app then shows an Allow card, and the tool runs only after you click Allow (or Allow for this chat, which lets the next call of that kind in the same chat run without a card). Replies, tool results and your choices are saved in a local database on your Mac.

## Install

1. Open `escanor_0.5.0_universal.dmg` and drag `escanor.app` into Applications.
2. The download is universal: one app that holds an Apple Silicon (arm64) binary and an Intel (x86_64) binary. Only the Apple Silicon half has been run, on the author's Mac. The Intel half has not been run on an Intel Mac, so it is untested.
3. The app is not signed with an Apple Developer ID and is not notarized, so macOS may refuse to open it the first time. If that happens, allow it under System Settings > Privacy & Security. This has not been tested on another Mac yet; it was only run on the Mac it was built on.

## First run

Open Settings. It has these sections, in this order:

1. **API key.** Choose a provider (Google Gemini is the default; Anthropic Claude and OpenAI GPT are also listed), paste that provider's key and click Save key. A free Gemini key comes from aistudio.google.com/apikey. Claude and OpenAI bill API use separately, and those two entries have not been tried with a working chat yet. Without a key for the chosen provider, chat shows "No Google Gemini API key is available" (the name in the message is the chosen provider's). Use Replace key or Remove key to change it later. With Claude chosen, a Workspace ID field appears below the key: fill it only if Anthropic rejects your key because it is not tied to a workspace (a personal or service account key), and leave it empty otherwise. That field has been built to Anthropic's documentation but not tried with a real key.
2. **Voice.** Choose the voice and use Preview. "Speak replies" turns spoken answers on or off; it reads the first 1200 characters or so of each answer. **Read aloud** under a reply reads that reply to the end, and a second press stops it.
3. **Personality.** Your name for the opening line, whether to be called "master", and **How should Escanor answer you?**: a few lines such as "short answers, simple English, show the steps". It is saved as you type and sent with every chat message. Live does not use it.
4. **Voice setup.** Voice needs extra parts that are not inside the app. Each shows Installed or Missing. Click Install voice components to install what is missing. This needs an internet connection: it creates a Python environment, installs the speech packages with pip using `/usr/bin/python3` (the Python that comes with Apple's Command Line Tools), and downloads the two voices and the Whisper model. On the author's Mac this took about 3 minutes.
5. **What Escanor remembers.** The facts you allowed it to save about you, each with a Forget button (press it twice). A forgotten fact is no longer sent as something to remember; the chat where you said it still holds your words.
6. **Permissions.** The folders you chose Always allow for, each with a Revoke button that takes the permission back (the next analysis of that folder asks again), and one Blocked box per tool (Analyze app, Write file, Read file, Read evidence, Run tests, Remember, Forget). A blocked tool is refused before any Allow card is shown, even for a folder you allowed for good or a chat you allowed it in, until you untick the box.
7. **Activity.** The log of the tool calls that reached a card or were allowed without one, with what you chose and the result. Activity marks the calls that an Allow for this chat or an Always allow allowed, so you can tell them from the ones you answered on a card.

The first time you use the microphone, macOS asks for permission.

## What it needs

- macOS (Apple Silicon is the tested one; see Install for Intel), an internet connection, and an API key for the provider you choose (a free Gemini key is enough to start).
- Node.js for analyses (`npx` runs REA) and for the sandbox tests (`node`). Node.js is not bundled; install it yourself. The sandbox test run needs Node 22.13 or newer (23.0 to 23.4 are not supported); the author used Node 24. REA 6.8.0 itself declares the Node versions `^22.23.4 || ^24.22.1 || >=26.12.1` (from the npm registry); the app does not check that range, only the 22.13 minimum above.
- For voice: Apple's Command Line Tools (for `/usr/bin/python3`) and the Voice setup step above.

## Where things are kept

| What | Where |
|---|---|
| The API keys | One small file per provider in `~/Library/Application Support/com.vivekkumar.escanor/keys/` (`com.vivekkumar.escanor__gemini-api-key.key`, `com.vivekkumar.escanor__anthropic-api-key.key` and `com.vivekkumar.escanor__openai-api-key.key`), readable only by your macOS user. The files are not encrypted, and the app does not use the macOS Keychain, so macOS never asks for your login password for a key. A key is never shown again in the app. If you used an older version, which kept keys in the Keychain, paste your key again once; the old Keychain item is left alone. |
| The optional Claude Workspace ID | The app's database (`escanor.db`), not the key folder: it names a workspace and is not a secret. It is sent only to Anthropic, only when you saved one. |
| Chats, facts, saved analyses, the activity log | `~/Library/Application Support/com.vivekkumar.escanor/` (`escanor.db`, an `analyses` folder with the full evidence file of each finished analysis (Delete this analysis in the Skills map removes one), and the `voice` folder). REA's own output file for a run is deleted when the run ends, a run that fails or is stopped leaves no files, and output files that older versions left behind are deleted at start-up. |
| Files the agent writes | Only the folder of the chat that asked, `~/Projects/escanor-sandbox/chat-<number>`. The app creates the sandbox folder if it is missing, and a chat's folder when that chat first writes a file. Names that start with a dot (hidden files and folders) are refused. |

## Build it yourself

### Prerequisites

- Rust, installed with rustup.
- Node.js (the author used Node 24).
- Xcode Command Line Tools.

### 1. Run it

```
npm install
npm run tauri dev
```

### 2. Build the .dmg

```
npm run tauri build -- --bundles dmg
```

The `.dmg` ends up in `src-tauri/target/release/bundle/dmg/escanor_0.5.0_aarch64.dmg`. If the disk-image step fails with `Resource busy`, build with `CI=true npm run tauri build -- --bundles dmg`. That makes Tauri skip the Finder window layout step; on the author's Mac it fixed the failure.

To build one app that holds both an Apple Silicon (arm64) and an Intel (x86_64) binary:

```
rustup target add aarch64-apple-darwin x86_64-apple-darwin
npm run build:universal -- --bundles app
lipo -archs src-tauri/target/universal-apple-darwin/release/bundle/macos/escanor.app/Contents/MacOS/escanor
```

The app ends up in `src-tauri/target/universal-apple-darwin/release/bundle/macos/escanor.app`, and `lipo` prints `x86_64 arm64`. That is what was built and checked on the author's Apple Silicon Mac. The Intel half has not been run on an Intel Mac.

To make the universal disk image that the release uses, run `CI=true npm run build:universal -- --bundles dmg`. It ends up in `src-tauri/target/universal-apple-darwin/release/bundle/dmg/escanor_0.5.0_universal.dmg`.

### 3. Run the checks

```
cd src-tauri && cargo test --lib
npm run check:port
npm run check:readme
```

Every other `npm run check:*` script in `package.json` is a JavaScript check; the Rust build must also give no warnings (`bash scripts/check-rust-warnings.sh`).

## Web version

A browser version of Escanor lives in `web/`. It is a plain static site (`node web/build.mjs <new or empty folder>` writes it) and `.github/workflows/web-pages.yml` can put it on GitHub Pages. It is a smaller app than the desktop one: only Gemini and Claude are offered, and OpenAI stays desktop-only.

- **Your keys stay in your browser.** A key you type is kept in this browser's local storage on this device (not encrypted) and is sent only to the provider you chose.
- **The page loads only its own files and talks only to the two provider hosts named in its CSP.** The content-security policy (CSP) is a meta tag that `web/build.mjs` writes into the page. It allows the page's own files, `data:` and `blob:` images, and connections to `https://generativelanguage.googleapis.com` and `https://api.anthropic.com`, and nothing else.
- **No tools, no speech and no Live voice.** The model is given no tools, so there is no Allow card and no analysis, file or sandbox access. Speaking, the microphone, voice setup and Live voice are refused with the command named, and a message with a picture is refused; a picture on an earlier message is left out, with a note to the model.
- **Chats and backup.** Chats are saved only in this browser, so clearing the site's data loses them. Settings > This chat downloads the chat you are in as a Markdown text file. Settings > Chat backup has **Download chats**, which saves them as `escanor-web-chats-YYYY-MM-DD.json`, and **Restore chats**, which reads such a file back, including one made by the desktop app (its cards of test results and analyses are left out). The file holds the chats, including the text of files you attached and the pictures the browser still keeps, and never holds an API key from Settings or any setting. Download is refused when a chat contains a key saved in this browser; a key you pasted into a chat and did not save is not recognised, so check before you share the file. A restore adds the file's chats as new chats and never replaces a chat; restoring the same file twice adds them twice. A file over 32 MB, or one that is not an Escanor browser backup, is refused.
- **What has been tried.** A browser request to Gemini's OpenAI-compatible address worked from `http://localhost:8080` in Chrome (a test by the author). On 2026-12-21 the author ran the workflow and reported that the page at https://akamarucodes.github.io/Escanor/ worked with a saved Gemini key; the browser and its version were not recorded, and the answer text was not kept. The same day a browser preflight (the question a browser asks before it sends the request) to Gemini's address, sent from the author's Mac with the origin `https://akamarucodes.github.io`, was answered with that origin allowed. The Claude provider is a different matter: on 2026-12-02 a browser preflight to Claude's OpenAI-compatible layer was refused and one to Anthropic's own Messages address was accepted, which is the address the page uses, but no Claude chat has been run from a browser.

### Putting it on GitHub Pages

The workflow has one trigger, `workflow_dispatch`: nothing is published by a push or on a schedule, only when someone starts it by hand (the Actions tab, Web version on GitHub Pages, Run workflow). GitHub documents that button as present when the workflow file is on the default branch. Before the first run, set Settings > Pages > Build and deployment > Source to GitHub Actions.

The workflow builds with `node web/build.mjs`, uploads the folder and deploys it with the official Pages actions, each pinned to a commit. It uses no secret. The build job has `contents: read`; only the deploy job has `pages: write` and `id-token: write`. The deploy job shows the address of the site, which is not known in advance. `scripts/check-web-pages.mjs` (`npm run check:web-pages`) holds the workflow and this section to those rules.

As of 2026-12-20 the workflow has not been run on GitHub. Its build step was run on Linux with the pinned Node and wrote 66 files, none of them hidden; the upload and deploy steps are unverified until someone has run it.

## Project layout

| Folder | What it is |
|---|---|
| `src/` | The window: `index.html`, `main.js`, `styles.css`, and the opening animation (`splash.html`, `splash.css`, `reveal.js`). |
| `src-tauri/src/` | The Rust side: chat and tools (`chat.rs`, `agent.rs`), REA and the sandbox (`rea.rs`, `sandbox.rs`), the API key files and the database (`keystore.rs`, `store.rs`), and voice (`tts.rs`, `stt.rs`). |
| `scripts/` | The `check-*.mjs` check scripts, which `npm run check:*` runs, and `make-icons.py`, which builds the app icon. |
| `scripts/probes/` | Measuring and diagnosing scripts kept as evidence for the Whisper settings and the tool-calling wording (for example `probe-roundtrip.py`, `probe-greeting.mjs`). They need a Mac with the app's voice setup or a saved API key, and nothing in the build runs them. |
| `design/` | A design reference file for the interface, and the app icon (`icon.svg`, rendered to `icon-1024.png`). |
| `docs/` | The README banner and screenshots. |

## Troubleshooting

| Problem | What to do |
|---|---|
| macOS says the app is blocked or cannot be opened. | The app is not signed or notarized. Allow it under System Settings > Privacy & Security, then open it again. |
| Chat says "No Google Gemini API key is available". | Open Settings and add a key under API key. The name in the message is the chosen provider's. |
| Chat says "OpenAI GPT has no credits left on this key" (or the same with another provider's name). | The provider's account is out of credit (OpenAI answered HTTP 429 when tested). OpenAI and Claude bill API use separately, so add credit with that provider, or choose another provider in Settings. |
| Chat says "Google Gemini is rate limiting this key". | The provider answered HTTP 429: a rate limit or the free daily quota was reached. Wait a minute and try again, or choose another provider in Settings. |
| Chat says "Google Gemini rejected the API key". | The provider answered HTTP 401 or 403. Check the key in Settings under API key and replace it if needed. |
| Chat says "OpenAI GPT has no model that can read pictures" (or the same with Anthropic Claude). | Only Gemini reads pictures in this version. Remove the picture from your message, or choose Google Gemini in Settings. A picture on an earlier message does not cause this: it is left out, with a note to the model. |
| An analysis or a test run says "Node.js is not installed, or Escanor cannot find it". | Install Node.js (22.13 or newer) from nodejs.org, then quit and reopen Escanor. Node.js is not bundled with the app. |
| A dialog says "Escanor could not start" and the app quits. | The chat database could not be opened; the dialog names the file. Do not delete it, your chats are in it. If the message says it was made by a newer version, install the newest Escanor. Otherwise quit, copy the file somewhere safe and ask for help with the error shown. |
| Voice is silent, or Settings > Voice setup shows Missing. | Click Install voice components. This needs an internet connection and Apple's Command Line Tools. |
| The microphone button does nothing. | macOS asks for microphone permission the first time. If you answered No, allow escanor under System Settings > Privacy & Security > Microphone. |
| The opening animation shows the name in a plain font. | The fonts ship inside the app (`src/fonts`, made by `npm run fonts`). If they are missing from your build, run `npm run fonts` and build again. |

## Credits

- Voice Alba: Alba speech corpus by Valentini-Botinhao and Yamagishi, University of Edinburgh, 2019, licensed CC BY 4.0, used through Piper (`en_GB-alba-medium`). The credit is shown in the app wherever this voice is used.
- Voice Jenny: Jenny (Dioco), Piper `en_GB-jenny_dioco-medium`. Its dataset requires the attribution "Jenny (Dioco)" wherever its audio plays; the app shows it.
- Piper (text to speech), faster-whisper (speech to text) and REA (github.com/morluto/rea, the analysis tool) are separate projects with their own licences; see their pages.
- The orb is ported from the MIT-licensed Elfie assistant (github.com/izumiishikawa/elfie-assistant); its notice is in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## License

Escanor is released under the [MIT License](LICENSE). Other projects keep their own licences: the voices, Piper, faster-whisper and REA are listed under Credits above, and the notice of the Elfie assistant (the orb animation is ported from it) is in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## What leaves your Mac

Escanor's own code (the Rust app, the voice helper and the page) names only the web addresses below. It has no analytics or telemetry code of its own; the dependencies it pulls in were not audited for that.

| Address | When | What is sent |
| --- | --- | --- |
| generativelanguage.googleapis.com, api.openai.com or api.anthropic.com | Every chat message, only to the provider chosen in Settings | The conversation, attached files and images, saved facts, and your API key as the request's credential (for Claude, also the Workspace ID if you saved one) |
| The same provider | Once for each new typed chat, after the reply to the first message that is more than a greeting | The first 400 characters of that message and a fixed instruction, to get a short title for the chat; your API key as the credential |
| The npm registry (`npx -y rea-agents@6.8.0`) | When an analysis starts and the pinned REA version is not cached | The request to download the package; the analysed folder stays on your Mac |
| huggingface.co (Piper voices, Whisper model) and PyPI (`pip`) | Only when you click Install voice components in Settings | The download requests |
| generativelanguage.googleapis.com (a WebSocket), only while Live mode is on | From the moment you press Live until you press it again | Your microphone audio, streamed as you talk, with your Gemini API key as the credential; Google sends its voice and a text of both sides back |

**Gemini free tier.** Google's Gemini API Additional Terms (effective March 23, 2026, https://ai.google.dev/gemini-api/terms) say that when you use the unpaid quota (a key from Google AI Studio without an active billing account), Google uses the content you submit and the replies to improve its products, and human reviewers may read, annotate and process it. Do not send sensitive, confidential or personal content through such a key, including attached files and saved facts. The same terms say that a project with an active Cloud Billing account is a paid service, and that people in the European Economic Area, Switzerland or the United Kingdom get the paid-service data terms for all services. Escanor cannot see which tier a key is on, so read the current terms yourself.

Outside Live mode the recording itself stays on your Mac: Whisper turns it into text there.

**Live mode streams your voice to Google.** While the Live button is on, Escanor streams your microphone audio to Google's Gemini Live API, with the Gemini key you saved, as you talk, and Google sends its voice back. Escanor keeps no recording of it; what you and Escanor said is saved in the chat as text, from Google's transcript. Everything the microphone picks up while it is on leaves your Mac, including other people and a video in the room, and on the unpaid tier Google may use and read it (see Gemini free tier above). Live mode is off at every start, and Escanor gives Google no tools in it, so it cannot run anything. Use headphones: otherwise Escanor can hear its own voice and interrupt itself.

The interface fonts ship inside the app, so the window asks the web for nothing at launch. The window also carries a content-security policy that allows only the app's own files and Tauri's IPC.

## Known limits

- The download is universal (Apple Silicon and Intel), but the Intel half has not been run on an Intel Mac. The voice packages that Voice setup installs have Intel builds on PyPI (checked with `pip download` for Python 3.9), but they have not been installed or run on an Intel Mac. There is no Windows build; parts of the code use macOS-only programs.
- Chat does not work without a key for the chosen provider, and the free Gemini models have daily limits.
- Pictures are read by Gemini only; the Claude and OpenAI entries have no picture model.
- The Claude and OpenAI entries have not been tried with a working chat: the OpenAI request reaches OpenAI, but the key used for testing had no credit, and no Claude key was tried.
- An analysis has no time limit: Escanor sets none, and REA's own limit (5 minutes per source file by default) is set to the largest value REA accepts. Press Stop to end one. REA's analyzer keeps its own memory limit (1,024 MiB by default, per REA's help text), so a very large app may still fail for lack of memory.
- Voice setup was run for real only on one Mac, once.
