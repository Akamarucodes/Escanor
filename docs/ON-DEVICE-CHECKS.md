# On-device checks: what only your Mac and your browser can test

This is a list of checks that Claude cannot run, because they need your Mac, your microphone, your speakers or your browser. Each one says what to do, what we hope to see, and what to paste back to Claude. Nothing here has been run yet, so there are no results in this file: do not expect a particular outcome, and report what you really see, including "nothing happened".

## Rules for every check

- Never paste your API key anywhere. Before you paste any text, look for a long unbroken string of letters and digits that could be a key, and delete it.
- If something looks wrong, stop and tell Claude what you saw. None of these checks changes the Escanor code or your files: the Live checks add a few messages to a chat and use your Gemini key for a few minutes, the probe (check 4) writes its test speech to a temporary folder and deletes it afterwards, and check 5 keeps a key in your browser until its last step removes it.
- Paste back exact text where it says so (copy and paste, do not retype). Where it asks for a count or a yes or no, a plain answer is enough.
- Do one check at a time. If a check cannot be done (for example the status line goes away too fast), say so and how many times you tried.

## Which app each check needs

| Check | What it is about | Needs |
|---|---|---|
| 1. Live restart | Live starts one conversation, also after a cancel | The desktop app built from `main` and installed with `install-app.sh` (the fix p132 changes the desktop app; the app installed before 2026-12-21 is the older 0.3.4 build and does not have it) |
| 2. Talk over the end | The voice stops when you speak at the end of a long answer | Any desktop app with Live |
| 3. Speaker test | Escanor does not hear itself through your speakers | Any desktop app with Live |
| 4. Probe | What Google's Live service sends when you interrupt | Terminal on your Mac, Node 22 or newer |
| 5. GitHub Pages | The web version works from its public address | Chrome. Done once on 2026-12-21, see check 5 |
| 6. Case of a path | The web build refuses to write into the repository when the folder is spelled in other letters | Terminal on your Mac (a disk that ignores case, the macOS default) |

How the desktop app is installed (added by Claude A, 2026-12-21): `install-app.sh`, a script that is not in the repository (Claude A publishes it on its own branch and gives you the paste command with its checksum). It needs your escanor folder on `main` with no unsaved change to the app code, builds the universal app when there is no build newer than the last app-code change, saves the old app (a zip it opens and compares) and the database, installs through a temporary copy, opens the app, and prints a PROOF SUMMARY that names the commit it installed (`main = ...`), the version and the checksums, ending with `ALL STEPS PASSED`. It also prints how to put the old app back. To tell which build is installed later, look for that PROOF SUMMARY: the version number alone does not change between commits.

## What you need for checks 1 to 3 (desktop Live)

- A Gemini key saved in Settings > API key (Live uses the Gemini key; in the Provider drop-down it shows as "Google Gemini - key saved").
- macOS allowed to use the microphone for Escanor. The first time, macOS asks.
- An open chat (Live needs one) and no answer being written.
- Headphones for check 1 and check 2 (they keep Escanor's voice out of the microphone, so they test one thing at a time). No headphones for check 3.
- The Live button is the one with five vertical bars, at the right of the message box, next to the microphone and the headphones (hands-free) buttons. When Live is on, the button looks pressed.
- The status line (the small text near the orb) tells you what Live is doing. The texts to look for are `CONNECTING...`, `LIVE. JUST TALK, EVEN OVER ME. TAP LIVE TO END`, and anything starting with `LIVE ENDED` or `LIVE ERROR`.

## Check 1: click Live, cancel while it connects, click Live again (review finding R1)

Why: before the fix, a cancelled start could send a late "stop" that ended the next conversation. The fix (p132) makes starts go one at a time. A computer test shows the fix works in code; only your Mac shows it in the real app.

Steps:
1. Open Escanor and an open chat. Put on headphones.
2. Click Live. The status line says `CONNECTING...`.
3. While it still says `CONNECTING...`, click Live again. Live should switch off (the button is not pressed).
4. Click Live a third time and wait. Do not touch anything for 15 seconds.
5. If it says `LIVE. JUST TALK, EVEN OVER ME. TAP LIVE TO END`, say "Hello, can you hear me?" and listen.
6. Click Live to end.

The connecting step is short. If `CONNECTING...` is gone before you can click, that attempt does not count: do it again, clicking faster. Try up to 5 times.

We hope to see: after step 4, Live comes up and stays on for the whole 15 seconds, and Escanor answers in step 5.

Report these as problems: Live ends by itself within a few seconds of the third click; the button un-presses by itself; any `LIVE ENDED` or `LIVE ERROR` text.

Paste back, for each attempt: did you catch `CONNECTING...` in step 3 (yes or no); the exact status line text 15 seconds after step 4; did Escanor answer in step 5 (yes or no). If you saw an error text, copy it exactly.

## Check 2: talk over the end of a long answer (review finding R2)

Why: Google sends the voice faster than it plays. When Google has finished writing the answer, Escanor may still have seconds of voice waiting to be played. Nobody has measured what happens if you speak then: does the voice stop, and is your new question answered?

Steps:
1. Open an open chat, put on headphones, click Live and wait for `LIVE. JUST TALK, EVEN OVER ME. TAP LIVE TO END`.
2. Say: "Tell me a long story about a lighthouse keeper. Take at least one minute."
3. Listen. As the story comes near its end (roughly the last 10 seconds), say clearly: "Stop. What is two plus three?"
4. Note: does the voice stop, about how many seconds after you spoke, and does Escanor answer your question.
5. Click Live to end. Look at the chat and count the messages from you and from Escanor.
6. Repeat from step 1 two more times, but speak in step 3 at the start of the story, and then in the middle. These two are the comparison: they show what normal talking over does.

We hope to see: in every case the voice stops within about a second and Escanor answers "five" (or says it in other words).

Report as the thing we are looking for: the voice keeps going to the end of the story after you spoke (write how many seconds); or your question is not answered; or an old part of the story is spoken after the answer.

Paste back, for the three tries (start, middle, end): did the voice stop (yes or no) and after how many seconds; was your question answered (yes or no). For the end try, also the chat afterwards: how many messages from you, how many from Escanor, and the first ten words of each.

## Check 3: speaker test, 15 seconds of silence (review finding R4)

Why: while Escanor talks, the microphone keeps listening. Headphones hide this. Through speakers the microphone may hear Escanor's own voice. macOS may remove most of that echo, but this has not been measured, so we measure it.

Steps:
1. Take off headphones (turn Bluetooth headphones off too). Use your Mac's speakers at the volume you normally use. Sit where you normally sit.
2. Click Live and wait for `LIVE. JUST TALK, EVEN OVER ME. TAP LIVE TO END`.
3. Say: "Tell me a story about a lighthouse keeper. Take your time."
4. Now say nothing for 15 seconds while the story plays (look at a clock).
5. After the 15 seconds, click Live to end. Look at the chat.

We hope to see: exactly one message from you (your request), one message from Escanor (the story), and the voice never cut off or restarted during the 15 seconds.

Report as problems: more than one message from you, especially one that contains a piece of the story (Escanor heard itself); the voice stopping or starting again while you were silent; Escanor answering by itself.

Paste back: how many messages from you and from Escanor; the first ten words of each message from you; whether the voice was cut at any time and at about which second; what Mac you used, the volume (for example "half") and the room (quiet or not).

## Check 4: the probe, what Google's Live service really sends (review finding R5)

Why: when you interrupt, Google sends an `interrupted` signal. The page code assumes an order for the signals around it. Only a real conversation with your key shows the order, and the probe makes one without your microphone (it makes the test voices with the macOS `say` command into a file, so nothing is played through your speakers).

What it needs: Terminal, Node 22 or newer, the macOS `say` command, and your Gemini key saved in Escanor. It reads the key from the private key file that Escanor keeps for the Gemini key (the README, "The API keys", says where) and never prints it. It opens real Live sessions with your key, so it counts against that key's quota: run it once.

Steps (in Terminal, inside the Escanor folder, the one that has `package.json`):
1. `node --version` should say v22 or higher.
2. `node scripts/probes/probe-live.mjs --check-key` should say `key ok:` and a number of characters. It also prints where it read the key from; you can cut that part before pasting.
3. `node scripts/probes/probe-live.mjs --dry` should say `say available (needed for the speech tests): yes`. No network call is made.
4. `node scripts/probes/probe-live.mjs` is the real run. It takes a few minutes and prints progress lines. At the end it prints a block that starts with `PROBE SUMMARY (nothing here contains the key)`.

Paste back: the whole block from `PROBE SUMMARY` to the end, and any line that starts with `FAIL`.

How to read it (for Claude): the line "speaking over the model" says whether Google sent `interrupted` and how many seconds of speech had arrived before it. The probe does not print the order of the signals (for example whether `interrupted` comes before or after the transcription of what you said), so this run alone does not answer the order question of R5. That needs a trace line added to the probe, which is not part of this task: Claude A decides.

## Check 5: the web version on GitHub Pages

Status: done once. On 2026-12-21 Sahil turned Pages on, ran the workflow and reported that the page at https://akamarucodes.github.io/Escanor/ is live and works with his Gemini key. Not recorded: the browser and version, the exact answer, and whether the key was removed afterwards (step 8 below). The measured answer to Google's browser question (the CORS preflight) is in `merge-p127.sh`'s output of the same day: Google allowed the origin `https://akamarucodes.github.io`. Repeat the steps only after a change to `web/` or to the workflow.

Why: the only browser test so far was from `http://localhost:8080` in Chrome, and a real Gemini answer streamed in. A public GitHub Pages address is a different origin, and nobody has tried it. The page can only work there if Google allows it, so this is the real test.

Before you start (once): in the repository on GitHub open Settings > Pages > Build and deployment, and set Source to GitHub Actions. The workflow is on `main` since `merge-p127.sh`, which GitHub needs before it shows the Run workflow button.

Steps:
1. In the repository open the Actions tab, pick "Web version on GitHub Pages" in the list on the left, press Run workflow, keep the branch `main`, press the green Run workflow button.
2. Wait until the run shows two jobs, `build` and `deploy`, both with a green tick. If one is red, open it, find the step with the red mark and copy the last 20 lines of its log. Stop there and paste them back.
3. On the run page, the `deploy` job has a link named `github-pages`: that is the address of the page. Open it in Chrome.
4. The start text should say "This is the browser version of Escanor: a chat with Gemini or Claude." and there should be no microphone, hands-free or Live button.
5. Open Settings (the button named Settings in the left bar) and find the API key section. In the Provider drop-down choose Google Gemini, paste your Gemini key into the box that says "Paste your key here" and press Save key.
6. Close Settings, type "Say hello in one short sentence." and send.
7. If an error shows, open the browser console (Chrome: Cmd+Option+J) and copy the red lines.
8. When you are done: Settings > API key > Remove key. On a `github.io` address, browser storage is shared by every page the same GitHub account publishes, so do not leave the key there.

We hope to see: an answer that streams in, like on `localhost:8080`.

Paste back: the address of the page (it has no secret in it), your browser and its version (Chrome > About Google Chrome), and either the answer you got or the exact error text from the page and the red console lines. If `merge-p127.sh` printed `preflight` lines on your Mac, paste those too.

## Check 6: a folder spelled in other letters (review finding F5 of docs/review-p135.md)

Why: `web/build.mjs` refuses to build into the repository, except into `dist-web`, but it compares the two paths as text. Claude B read the code and thinks that on a disk that ignores case, which is the macOS default, the same folder written in capital letters is not seen as the repository and the build writes into it. Nobody could run it: Claude's machine has no such disk. If this is true, the fix is small (Claude A would write it test first); if it is not true, nothing changes.

Steps (Terminal, inside the Escanor folder, the one that has `package.json`):
1. Run: `node web/build.mjs "$(pwd | tr 'a-z' 'A-Z')/src/zz-case-check"`
2. Read what it printed, then run `git status --short`.

We hope to see: a line that starts with `Refusing to build into`, and `git status --short` showing nothing new.

Report as the problem we are looking for: the build prints a list of files or no error, and `git status --short` shows `?? src/zz-case-check/`. If that happens do not delete anything: paste both outputs and Claude tells you what to remove.

If it says `EACCES`, `EROFS`, `permission denied` or `read-only file system` (it tried to make a folder `/USERS` at the top of the disk), your disk tells the two spellings apart, so the finding does not apply to your Mac: say so.

Paste back: the exact text the build printed and the output of `git status --short`.

## Not on this list

- Whether Live costs money on your Gemini key (free-tier billing is not verified). Sahil: add how you look at your usage and what you saw.
- Live with your own voice, which is known to be poor; your decision is to leave it, so there is no check for it.
- The Intel half of the desktop app: it needs an Intel Mac.
- The Claude provider in the browser: it needs a Claude key and costs money, so it is dropped.
