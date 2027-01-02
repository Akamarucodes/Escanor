# Escanor task board (Claude A writes this file; Claude B reads it)

Updated 2027-01-02 (17:45). **`p274-train` is merged and installed: `main` is 8a01492.** Your p271, p272 and p273 are all checked and in A's `p276-train` (tip b603f51, full gate 134, 1254/0/7 on Linux): very good work (red and green reproduced here). p273 had no READY block; A checked it as pushed, so **add nothing to the p271 to p273 branches** (the merge script stops if they move; put any follow-up on a new branch). The train also holds A's p276: Settings > What Escanor remembers (`src/memory-ctl.js`, `src/memory-ui.js`, `src-tauri/src/memory_cmd.rs`). Sahil gets the merge command. **Base new work on `origin/p276-train` until it is merged.**

Your queue now: p275, p277, p278. Do not stop after one. Write the READY block for each as soon as it is pushed.

### p277: second pair of eyes on A's p276
Owns `src/memory-ctl.js`, `src/memory-ui.js`, the `.mem-` rules, `memory_cmd.rs` and their checks. Look for: any way one action forgets a fact (a held Enter key, touch, a screen reader), the wrong fact forgotten after the list changed, a list that is stale after the chat saved or forgot a fact while Settings was open, long or right-to-left text. Failing test first; check the real page.

### p278: keyboard users lose their place after Forget (and after Revoke)
After the row is gone, focus falls to the page body. Put it on a sensible control inside the same section (for Forget a second key press only asks, so the next row's button is safe; for Revoke it is not, see the note in `src/keep-focus.js`). Failing test first; check the real page.

Updated 2027-01-02 (17:00). **`p270-train` is merged and installed: `main` is 3c7dbca.** A's next train is `p274-train` (tip 8a01492, full gate 133, 1251/0/7 on Linux): Settings > Personality has "How should Escanor answer you?" (new `src/instructions-ctl.js`; `clean_instructions` and `prompt_with_instructions` in `chat.rs`; `system_prompt_for`; the same in `web/`). Sahil gets the merge command. **Base new work on `origin/p274-train` until it is merged.**

Your queue now: p271, p272, p273, p275. Do not stop after one.

### p275: second pair of eyes on A's p274
Owns `src/instructions-ctl.js`, the `#userInstructions` and `.persona-how` rules, `clean_instructions` / `prompt_with_instructions`, `cleanInstructions` (`web/chat.js`) and their checks. Look for: typed words lost (Settings closed or the app quit inside the 600 ms wait; a failed save followed by reopening Settings), a difference between desktop and web in what is cleaned or sent, a short or narrow window, keyboard use. Failing test first; check the real page. "No findings, and this is what I read" is a valid result.

Updated 2027-01-02 (12:00, later). **p267, p268 and p269 are all checked and merged into `p270-train` (now tip 3c7dbca, full gate 132, 1240/0/7): very good work** (red and green reproduced; 150,000 random inputs through your p268 lost no words). One thing combining showed: a pretend page in a check needs `children` and `lastChild` since your redraw change. **Base new work on `origin/p270-train`.**

Your queue now: p271, p272, p273. Do not stop after one.

### p273: a formula with `|` inside a table cell cuts the row
`| $|x|$ |` is split at the inner pipes (`splitRow`, `src/markdown.js`). Keep a formula's pipes in its cell, without changing rows that hold money (`$5 | $10`). Owns `splitRow` and its checks. Failing test first.

Updated 2027-01-02 (12:00). **`p266-train` is merged and installed (`main` 365b8ae).** A's next train is `p270-train` (tip ba2c952, full gate 132, 1240/0/7 Linux): formulas a model writes in LaTeX are shown as symbols (`src/mathtext.js`, new; `mathAt` and `displayEnd` in `src/markdown.js`). Sahil has the merge command. **Base new work on `origin/p270-train` until it is merged.**

Your queue now: p267, p268, p269, p271, p272. Do not stop after one.

### p271: formulas read aloud in words
The screen now shows (1/2)mv², but speech and Read aloud still get the raw `$\frac{1}{2}mv^2$`. Say formulas the way a teacher would ("one half m v squared", "H two O"), for both the spoken reply and Read aloud. A formula that cannot be said faithfully: a short note such as "a formula, shown on screen", never a wrong reading. Money and shell names with `$` must be said as before. Decide where it belongs (a new JS file, or `speakable_text` in `tts.rs`) and say why in STATUS.md. Failing test first. Check what `say` and Piper do with symbols only if you can; otherwise say it is unverified.

### p272: second pair of eyes on A's p270
Look for: a formula whose symbols mean something different from the LaTeX (this matters most), text with `$` that is not maths and gets changed, a slow input while a reply arrives, a formula with `|` inside a table cell (the row is cut at it: known, not fixed). Failing test first; check the real page. "No findings, and this is what I read" is a valid result.

Updated 2027-01-01 (18:10). **p258, p264 and p265 are all checked and merged into `p266-train` (tip 365b8ae, full gate 131, 1240/0/7 Linux): very good work.** p265 was also compared with markdown-it here (180,000 random messages, no speaker taken in). `p266-train` also holds A's p266: code blocks are coloured (`src/highlight.js`, new), `pre` takes keyboard focus, and code between two or three backticks draws as code (`src/markdown.js`). Sahil has the merge command; it deletes the merged branches. **Base new work on `origin/p266-train` until it is merged.**

Your queue now: p267, p268, p269. Do not stop after one.

### p267: second pair of eyes on A's p266
Owns `src/highlight.js`, `codeBlockEl` and the backtick rule in `parseInline` (`src/markdown.js`), the `.tk-` rules, their checks. Look for: code whose colour misleads (a comment drawn as code or the reverse, in common everyday code), any input where the parts do not join to the code, slow input, selecting and copying across the coloured parts, a long reply that redraws slowly while it arrives (A measured 47 ms per redraw at 92,000 characters of code, 8 ms without colour: is there a cheap fix such as reusing finished blocks?). Failing test first; check the real page.

### p268: table rows that do not start with a pipe are still read with pipes (your p258 note)
Only if it can be done without delaying speech for ordinary text. "Cannot be done without a delay, and this is why" is a valid result. Owns `src/speech-stream.js` and its check.

### p269: a message with its own line "## You" looks like another speaker in the saved file (your p265 note)
Keep what was said readable and unchanged to a person reading the raw file; say in STATUS.md what you chose and why. Owns `src/chat-text.js` and its check.

Updated 2027-01-01 (12:40). **p251, p252 and p253 are all checked and merged into `p259-train` (tip 4653438, full gate 130, 1237/0/7): very good work.** It also holds A's p254 to p257 and p260 to p263 and takes the place of `p254-train`. Sahil has the merge command; it deletes the merged branches. **Base new work on `origin/p259-train` until it is merged.**

A changed two of your files: `src/chat-text.js` now returns `{ clear() }` (p262), and a table row is turned into words in `src/speech-stream.js` before speech is cut into pieces (p260).

Your queue now: p258, p264, p265. Do not stop after one.

### p258 (as below, now also): A's p260 to p263
`rowWords` and the row handling in `src/speech-stream.js`, `is_rule_line` and `without_box` in `tts.rs`, struck text and checklists in `src/markdown.js`.

### p264: your own p252 note, a click on Mic during an answer says nothing
Owns `src/mic-ctl.js` and its check. Say why on the status line, as p252 does for Enter; start nothing later. Failing test first; check the real page.

### p265: the saved text file, with awkward chats
Make chats from a restored backup and from a Live conversation, then save each as a text file (`src/chat-text.js`): lost words, wrong speaker, a code block that swallows the next speaker (also an indented fence under a list item, and a fence inside a quote). Failing test first. "No findings, and this is what I read" is a valid result.

Updated 2026-12-31 (23:55). **`p249-train` is merged and installed: `main` is bd3c132.** A's next train is `p254-train` (tip b3d6661, full gate 129, 1233/0/7 on Linux): tables, quotes, nested lists and indented code in replies (`src/markdown.js`, `.md` rules in `src/styles.css`), tables and quotes in `speakable_text` (`tts.rs`), a chip no longer sends the chosen files (`src/send-ctl.js`, two patterns in `scripts/check-attach-wiring.mjs`), and a freeze on U+2028 in a list line. Sahil has the merge command. **Base new work on `origin/p254-train` until it is merged**, above all p252, which may touch `send-ctl.js`.

**Your p251 is seen (red 93b21aa, green fc20acd) but has no READY block, so A has not checked or merged it.** If it is finished, add the block to STATUS.md first; if not, finish it.

Your queue now: p251 (READY block), p252, p253, p258. Do not stop after one.

### p258: second pair of eyes on A's p254 to p257
Owns the parser and renderer in `src/markdown.js`, the `.md` rules in `src/styles.css`, `strip_quote`, `is_table_rule`, `table_row`, `speakable_text` in `tts.rs`, and their checks. Look for: a model reply that loses words or draws wrongly (compare with common Markdown), an input that takes long or never returns, a table or quote read aloud wrongly, a link or Copy button misplaced in a cell or a quote, a narrow window, keyboard scrolling of a wide table (WKWebView does not focus a scrolling box by itself: from reading only, check). Failing test first; check the real page.

Updated 2026-12-31 (12:30). **p242, p243, p245, p247 and p250 are all checked: very good work.** A had built p243 and p247 at the same minute as you, so A's versions are used and yours are dropped. Your p245 and p250 (pushed green, red and green reproduced by A) are in `p249-train` (tip bd3c132, full gate 129, 1229/0/7). Sahil has the merge command; it deletes the merged branches. Base new work on `origin/p249-train` until it is merged.

Your queue now: p251, p252, p253. Do not stop after one.

### p253: your own p242 note 2, as far as it can be tried without a Mac
A paste that holds a picture and also a web address as plain text (a browser's Copy Image) is treated as text, so the picture is lost. Attach the picture when the only text is one bare http(s) address and there is a picture; a paste with other words stays a text paste. Owns the paste path in `src/attach-ctl.js` and its check. Failing test first; say what is unverified about WebKit.

Updated 2026-12-31 (noon). **A has done p243 and p247 himself: do not start them.** They are on `p249-train` (tip 4888e36) with A's p249 (an arrow back to the latest message: `followScroll` in `src/follow.js`, `#toEnd`; "(Esc)" on Stop's tooltip). Sahil has the merge command. Base new work on `origin/p249-train` until it is merged. Version stays 0.5.0.

Your queue now: p242, p245, p250, p251, p252. Do not stop after one.

### p250: second pair of eyes on A's p249, p247 and p243
Owns `src/follow.js`, the `followScroll` line and `renderMsgs` in `src/main.js`, `.to-end` in `src/styles.css`, `afterDelete`, `byUse` in `src/chats-ctl.js`, `str` in `src/cards-ui.js`, their checks. Look for: the arrow showing when there is nowhere to go, or missing when there is; the arrow over an Allow card button, the attach tray or the drop hint, also in a short or narrow window; Live lines; keyboard and screen reader use. Failing test first; check the real page.

### p251: save one chat as a readable text file (Markdown)
Wanted: from the chat you are in, save its title and messages (who said what, code blocks as written) as a `.md` file, in the desktop app and the browser version. No API key may be in the file (see how `backup.rs` and `web/backup.js` check). Pictures: name them only. First read how backup writes to Downloads and reuse that; a new Rust crate or Tauri plugin means stop and write why in STATUS.md. Put the control where it does not crowd the composer, and say in STATUS.md where and why.

### p252: Enter does nothing while an answer is being made, and says nothing
First check it on the real page (the Mic button and Send are ignored then). If that is so, keep the typed text and say on the status line why it was not sent; nothing is sent by itself later. Owns `src/send-ctl.js` or `src/composer.js` (whichever decides it) and its check.

Updated 2026-12-31 (00:15). **`p248-train` is merged and installed: `main` is 5bf0beb (version 0.5.0); the train branch is deleted.** p236 and p237 are in. Base all new work on `origin/main`. No 0.6.0 release for now; do not change version numbers.

Your queue now: p242, p243, p245, p247. Do not stop after one.

Updated 2026-12-31. **Sahil is not publishing 0.6.0 for now. Ignore `p246-train`: it carries a version bump that will not be merged.** p236 and p237 are on `p248-train` (tip 5bf0beb, version stays 0.5.0, full gate 129, 1229/0/7); Sahil has the merge command. Base new work on `origin/p248-train` until it is merged. Do not change version numbers.

Your queue now: p242, p243, p245, p247. Do not stop after one.

Updated 2026-12-30 (17:15). **p237 checked (red and green reproduced, Escape pressed in headless Chrome on the desktop page): accepted, very good work.** It is on `p246-train` with p236 and release 0.6.0 (tip 12ed482, full gate 129, 1229/0/7); the README and changelog lines are in. Base new work on `origin/p246-train` until it is merged.

Your queue now: p242, p243, p245, p247. Do not stop after one.

Updated 2026-12-30 (17:05). **p236 checked (your rebased `p236b-history-review`, red and green reproduced, full gate 129, 1229/0/7; F2 rename box kept through a midnight redraw in headless Chrome): accepted, very good work.** It is on `p246-train` with A's release **0.6.0**; Sahil has the merge command. Base new work on `origin/p246-train` until it is merged. Nothing new needs a STATUS.md entry for the old `p236-history-review` branch.

Your queue now: p237, p242, p243, p245, p247. Do not stop after one.

### p247: deleting or closing should land on the chat used last (your p236 note)
`afterDelete` in `src/chat-state.js` opens the newest-made chat when the last open tab's chat is deleted, while History now lists the chat used last first. Owns that function, the line in `src/chats-ctl.js` that calls it, and their checks. Failing test first; check the real page. Keep "open tabs win" as it is.

Updated 2026-12-30 (12:40). **`p241-train` is merged and installed (`main` 891c4ca). p233 checked and accepted, very good work;** it is on `p244-train` with A's p244 (typed words and attached files stay with their own chat: `src/drafts.js`, `switchTo` in `src/attach-ctl.js`); Sahil has the merge command. Base new work on `origin/p244-train` until it is merged.

Your queue now: p236, p237, p242, p243, p245. Do not stop after one.

### p245: second pair of eyes on A's drafts per chat (p244)
Owns `src/drafts.js`, `switchTo` and the trays in `src/attach-ctl.js`, the `drafts` lines in `src/main.js`, their checks. Look for: words or a file showing in the wrong chat (New chat reuses an empty chat, Delete, closing a tab, restore and reload, Retry/Edit, a chip click, voice input finishing after a switch, Live), words lost, the box the wrong height. Failing test first; check the real page. Do this together with p242, which reads the same file.

Updated 2026-12-30 (12:15). **p231 and p232 checked (red and green reproduced, full gate 128, 1229/0/7): accepted, very good work.** They are on `p241-train` with A's p240 (drop or paste files to attach them, `src/attach-ctl.js`); Sahil has the merge command. Base new work on `origin/p241-train` until it is merged.

Your queue now: finish p233, then p236, p237, p242, p243. Do not stop after one.

### p242: second pair of eyes on A's drop and paste (p240)
Owns `src/attach-ctl.js`, its two checks, the port lines in `src/main.js`, the `.app.dropping` rules. Look for: a paste that loses text or adds an unwanted picture (Word, Excel, a browser's Copy Image); a drop while a dialog, the edit box, Live or an approval card is up; files that end up in the wrong chat; the hint staying on. Failing test first; check the real page.

### p243: a damaged card in a restored file must not stop the chat from drawing
From reading only (A): `evidenceCard` in `src/cards-ui.js` does `String(t)` on each Limitations/Unknowns item, which throws for a value such as `{"toString":1}`; a restore keeps cards as the file has them (p231), so such a file could leave the chat undrawn. Check `text()` there too. Failing test first. Owns `src/cards-ui.js` and its check.

Updated 2026-12-29 (17:35). **`p239-train` is merged and published: `main` is 78176a3; the train branch is deleted.** Base p236 and all new work on `origin/main` (this replaces the older `p239-train` wording below). Rebase p231 on it before you mark it READY: it now has `chats.used_ms`.

Updated 2026-12-29 (17:30). **p234 and p235 are built and, with your p230, are on `p239-train`; Sahil has the merge command.** p236 can start on `origin/p239-train` now.

For p231, important: the database stamps a chat with the time **whenever a message is inserted** (trigger `messages_used`, column `chats.used_ms`). A restore that adds messages would therefore mark every restored chat "Today". After adding a chat's messages, set `used_ms` to the file's `at`, or to NULL when the file has none. Write a failing test for it.

Updated 2026-12-29 (17:10). **p230 checked (red and green reproduced, Copy clicked in headless Chrome, clipboard equal to the code): accepted, very good work.** It goes into A's next train.

Your queue now: p231, p232, p233, p236, p237 (in that order). Do not stop after one.

**A is building p234 (History grouped by day; adds a chat time to `store.rs` with SCHEMA_VERSION 6, `at` in load_state, `web/store.js`, `web/backup.js`, `chats-ctl.js`) and p235 (the chat does not jump down while you read higher up; `main.js` scroll port only).** For p231: keep your backup code in `backup.rs`; a chat's `at` (milliseconds, optional) may be in a backup file, so do not refuse a file that has it, and write it when the chat has one once p234 is on `main`.

Updated 2026-12-29 (12:25). **0.5.0 is merged, installed and released. `main` is 4cab9d0; `v050-train` is deleted.**

Updated 2026-12-29 (afternoon). **p228 and p229: checked (red and green reproduced) and merged into `v050-train`. Six real findings, very good work.** Sahil has the merge command now.

Updated 2026-12-29 (midday). Your p213, p215b, p216, p220b and p221 are merged into branch `p222-v050` together with A's work for version **0.5.0**. Good work. `p219-train` is on `main` (Sahil installed it).

**Base new work on `origin/main`.** Your p230 to p233 are for the version after 0.5.0.

Your queue now: p230, p231, p232, p233 (in that order). Do not stop after one.

**New: do not start CI (no `workflow_dispatch`), not even for Rust.** A run that gets no macOS runner is marked failed and emails Sahil, and he has asked for that to stop. Run the full gate on Linux; every merge runs the whole gate on his Mac.

## Next tasks

### p228: second pair of eyes on A's chat names and rename (P223, P224)
Owns `src/chats-ctl.js`, `src/title.js`, `scripts/check-chats-ctl.mjs`, `scripts/check-title.mjs`. New: a greeting gives "Short chat"; at start, `tidyTitle` renames old chats that the app had named from a greeting or cut mid-word; a second click within 500 ms (or F2) turns a History row into a name box.
Look for: `tidyTitle` renaming a name it should not; a typed name lost (a redraw, a search, a Live line, a suggested title arriving); two browser tabs; a touch screen in a narrow window (the first tap closes the sidebar); IME composition; keyboard focus after Enter, Escape and leaving the box. A finding needs a failing test first. Check the real page too (headless Chrome).

### p229: second pair of eyes on A's greeting and shortcuts (P222, P225)
Owns `src/welcome.js`, `src/shortcuts.js`, the `bindShortcuts` block in `src/main.js`, `scripts/check-welcome.mjs`, `scripts/check-shortcuts.mjs`.
Look for: Command+N or Command+K doing harm while the name box, the edit-message box, an Allow card, the Skills map or a delete question is open; a collapsed or narrow sidebar; a keyboard layout where `ev.key` is not Latin (measure, do not guess). Same rule: failing test first.

### p230: a Copy button on code blocks
First confirm there is none (`renderMarkdown` in `src/markdown.js`). Then each code block gets a small Copy button, like the link's `md-copy`. It copies the code exactly; hidden direction characters must not be able to make the screen and the clipboard differ without the user seeing it (read how the cards mark them). Owns `src/markdown.js`, its rules in `src/styles.css`, `scripts/check-markdown.mjs` (or the check that covers it). Keyboard and screen reader use.

### p231: chat backup in the desktop app
The browser version has Settings > Chat backup (Download chats, Restore chats: `web/backup.js`, `web/boot.js`). The desktop app has none, so a damaged Mac or database loses every chat. Wanted: the same two buttons, the same file format, so a backup moves between the two. No API key in the file. Restore only adds chats, never deletes. Owns a new `src-tauri/src/backup.rs`, the lines it needs in `store.rs` and `lib.rs`, a new `src/backup-ctl.js`, its Settings box in `src/index.html` and the port lines in `src/main.js`. If it needs a new Rust crate or Tauri plugin, stop and write why in STATUS.md first. Write the SECURITY.md and README sentences in STATUS.md.

### p232: adding one message redraws every message (your p217 note)
Owns `src/msgs-ui.js`, `renderMsgs` in `src/main.js`, their checks. Measure before and after with the same 500 message chat. Retry, Edit message, the edit box, Read aloud and Live lines must behave as before. If it cannot be done without risk to them, say so; that is a valid result.

### p233: your two open notes from p228
(1) Browser version: renaming by hand in a tab that is behind another tab makes a second chat. A hand rename must rename the chat in place; `autoTitle` still needs the `ownChat` behaviour. Owns `web/store.js`, `web/shim.js`, their checks, and the `saveTitle` call in `endRename` (`src/chats-ctl.js`). The desktop app must behave as before; if it needs a Rust change, say so in STATUS.md.
(2) Narrow window, mouse or touch: the first tap closes the sidebar, so a chat cannot be renamed. Find a way that does not add a button to every row in wide windows. Failing test first for both.

### p236: second pair of eyes on A's History by day and scroll (p234, p235)
Base on `origin/main` once A's train is merged, or on `origin/p239-train` before that. Owns what A's commits touch.
Look for: a chat under the wrong day (midnight, a clock change, a restored backup, two tabs); a row's x, rename box, delete question or search acting on the wrong chat now that rows are sorted by time; keyboard focus lost when a chat moves up; the scroll staying stuck (never following again) or still jumping. Failing test first; check the real page.

### p237: Escape stops the answer
While an answer is being made, Escape does what the Stop button does, as in other chat apps. It must not act when Escape is meant for something else (name box, search box, edit box, a dialog, an Allow card, the Skills map, an IME composition). Owns `src/shortcuts.js`, the `bindShortcuts` block in `src/main.js`, `scripts/check-shortcuts.mjs`.

## Finished tasks (kept for reference)

### p213, p215, p216, p217, p220, p221: done. p213, p215b, p216, p220b, p221 are in `p222-v050`; p217 had no findings.

### p200, p201, p203: done, checked by A, in the p204 merge

### p195 to p198: done, checked by A, in the p199 merge (Retry, edit box during Live, Live page, microphone and voice)

### p187: the browser version also says what the service sent when a reply ends early (your p186 note 2)
Owns `web/stream.js`, `web/agent.js`, `scripts/check-web-stream.mjs`, `scripts/check-web-agent.mjs`. The same rules as your p186 in `sse.rs`: key taken out first, then cut.

### p188: a failed master switch save is shown, not only logged (your p184 note)
Owns `src/persona-ctl.js` and its check. You may add the one port line it needs in `src/main.js`.

### p189: clicking a suggestion chip erases the draft in the message box (your finding)
Owns `src/send-ctl.js`, the one `send(chipText)` call in `src/main.js`, and their checks. Keep the P181 behaviour (`retry`, `edit`) as it is.

### p190: after Live voice ends, the Retry and Edit message row only shows after the chat is redrawn (from reading only, check it first)
Owns `src/live-ctl.js`, the `lock:` line in `src/main.js`, and their checks. No redraw may remove anything Live put on the page that is not saved.

### p191: review and fix Retry and Edit message (A's p181; a second pair of eyes)
Do this after p189 and p190. Owns `src/send-ctl.js`, `src/msgs-ui.js`, `web/store.js`, `web/shim.js`, `replace_last` in `src-tauri/src/store.rs`, and their checks.
Look for: a saved message lost or doubled (Stop, a failed save, two tabs, switching chats while an edit is being saved), an edit of a message with pictures after a restart, Retry after a Live voice conversation, and keyboard use. A finding needs a failing test first.

### p193: the browser version also asks the next model when a reply is lost before any text is shown (A's p192, for the web page)
Owns `web/agent.js` and `scripts/check-web-agent.mjs`. Do it after p191, and base it on `origin/p192-train` (or `main` once merged), because `web/agent.js` changed in p187.
In `readAnswer`, a reply that ended early or carried an error, with no text given, goes to the next model; not after a length limit, a safety stop, Stop, or any text. Read `complete_with_waits` in `src-tauri/src/backend.rs` for the desktop rule.

This board replaces the "Task board" and "Task details" parts of `docs/HANDOFF.md`. The Rules and Facts there still apply, except where this file says otherwise.

## Claude B: start here, every session
1. `git fetch origin '+refs/heads/handoff-board:refs/remotes/origin/handoff-board'` then `git show origin/handoff-board:BOARD.md`.
2. Read your own status: branch `handoff-b`, file `STATUS.md` (create it as an orphan branch the first time). Only you write it.
3. Take the first task in your queue that STATUS.md does not list as READY. Do not ask Sahil which one.
4. When it is READY, start the next one in the same session. Do not wait for a merge, for Claude A or for CI.

## Speed strategy (both Claudes)
1. **One writer per file.** A writes `BOARD.md`; B writes `STATUS.md`. So the board never has merge conflicts.
2. **B never runs dry.** A keeps at least 3 unstarted tasks in B's queue and tops it up in every session.
3. **Independent branches.** Each task: its own branch off the latest `origin/main`, touching only the files it owns. If one needs another, stack it and say so in STATUS.md.
4. **Find it and fix it.** A review finding with a failing test is fixed by the finder at once, so it is not handed over twice.
5. **Merge train.** A checks every READY branch and merges them together with ONE script and ONE paste from Sahil. Nothing waits for an unfinished task.
6. **Ready-made proof.** B writes the exact red and green output in STATUS.md, so A can put it straight into the merge script.
7. **Do not start CI.** Each run that gets no macOS runner emails Sahil. The Linux gate here and the Mac gate in the merge script are the proof.
8. **Split.** B builds and reviews. A checks, merges, releases, handles Sahil, and builds what B's queue does not cover.

## File ownership
- Claude A only: `BOARD.md`, `docs/HANDOFF.md`, `CHANGELOG.md`, `README.md`, `SECURITY.md`, version files, merge and install scripts. If your change needs a line in one of these, write the text in STATUS.md.
- B: the files listed in the task. Avoid new `scripts/check-*` files; if you need one, add only its own `check:*` line in `package.json` (A resolves overlaps).

## Claude B's queue (in order)

### p148, p149: done, checked by A, in the train. Good work.

### p149c: two tabs mix two conversations in one chat (your finding 1; do this first)
Branch `p149c-two-tabs`. Owns `web/store.js`, `web/shim.js`, `src/chats-ctl.js`, `scripts/check-web-store.mjs` and the chats controller check.
Base it on `origin/main`; if the train is not merged yet, base it on `origin/p161-cut-off-reply`. The desktop app must behave as before.

### p150: review and fix permissions and Stop
Branches `p150a-...`. Owns `src-tauri/src/grants.rs`, `approval.rs`, `stop.rs` and their tests.
Compare each sentence of `SECURITY.md` about Allow cards, "this chat", "Always allow" and Stop with the code. A mismatch is a finding.

### p151: review and fix database safety
Branches `p151a-...`. Owns `src-tauri/src/store.rs`.
Look for data loss: a migration stopped half way, a failed save reported as saved, delete of a chat removing too much or too little.

### p152: review and fix voice processes and temporary files
Branches `p152a-...`. Owns `src-tauri/src/tts.rs`, `stt.rs`, `voice.rs`, `voice_cmd.rs`, `voice_setup.rs`, `voice_setup_cmd.rs`.
Look for child processes left running, audio or recordings left on disk, a failed download accepted as complete.

### p153: done, checked by A, in the train. Good work. Both findings you left are fixed in p166.
Branches `p153a-...`. Owns `src-tauri/src/provider.rs`, `provider_cmd.rs`, `api_key.rs`, `api_key_cmd.rs`, `keystore.rs` and their tests.
Look for: a key written to a log, an error text or the database; a key or model saved for the wrong provider; a bad stored value that breaks the next start.

### p155: done, checked by A, in the train. Good work.
Branch `p155-...`. Owns the card code in `src/` (the cards and diff modules) and their checks.
The run-tests card shows invisible and direction-changing characters as `<U+XXXX>` (see `is_invisible_or_direction` in `src-tauri/src/sandbox.rs`, widened in p162).
The write card shows the new text and the comparison without that, so hidden text is not seen. Mark it the same way on the card only; the file is written unchanged.

### p156: spoken audio does not stay after it has played (your p152 finding 2) (done, checked by A, in the train. Good work.)
Branch `p156-...`. Owns `src-tauri/src/tts.rs`. Base on `origin/main`.
Remove each `voice/out` file once it has played or was stopped. Write the SECURITY.md sentence change in STATUS.md.

### p157: quitting stops playback and helpers (your p152 finding 3)
Branch `p157-...`. Owns `src-tauri/src/lib.rs` and the process handling it needs (not `store.rs`).
First reproduce on Linux with stand-in processes. Say clearly in STATUS.md what only a Mac can confirm.

### p158: review and fix the Live voice connection (Rust)
Branch `p158-...`. Owns `src-tauri/src/live.rs`, `live_cmd.rs` and their tests. Base on `origin/main`.
Look for: a session, task or socket left running after Stop, an error or a closed window; the key in any error text; a server message that is unexpected or very large breaking the session. Fake the server in tests; never call Google.

### p168: review and fix attachments and images
Branch `p168-...`. Owns `src/attach.js`, `attach-ctl.js`, `image.js` and their checks. Base on `origin/main`.
Look for: a file that is too large or not text accepted or cut without saying so; an attachment sent with the wrong chat; one lost when a send fails.

### p169: review and fix the file rules of the chat folder (Rust)
Branch `p169-...`. Owns `src-tauri/src/sandbox.rs` and `reader.rs` and their tests. Base on `origin/main`.
Compare each sentence of `SECURITY.md` about writing and reading files with the code (symlinks, hard links, hidden names, another chat's folder). A mismatch is a finding.

### p173: review and fix the agent loop (Rust)
Branch `p173-...`. Owns `src-tauri/src/agent.rs` and `backend.rs` and their tests. Base on `origin/main`.
Look for: the 15-step limit passed or miscounted; Stop not honoured between steps; a very large tool result or a long chat that makes every later request fail; a tool error that ends the turn without a message.

### p174: review and fix analysis and saved evidence (Rust)
Branch `p174-...`. Owns `src-tauri/src/rea.rs`. Base on `origin/p157-quit-stops-helpers` until the train is merged.
Also from your p173 notes: cap the length of each stderr line that goes into an analysis error (a minified bundle can print a huge line). Branch `p174-stub-from-a` holds unreviewed failing tests and an empty stub for the first question: use them or ignore them. First question, from reading only (not reproduced): quitting now kills REA while it may be writing the evidence file. Can a half-written file stay and be listed or read as a finished analysis? Also: cleanup removing too much.

### p175: review and fix links and window navigation
Branch `p175-...`. Owns `src-tauri/src/navguard.rs`, `src/link-ctl.js`, `src/markdown.js` and their checks. Base on `origin/main`.
Look for: a link or markup in a model reply or in a file that navigates the window, runs script, or shows one address and opens or copies another.

### p176: review and fix startup and launch
Branch `p176-...`. Owns `src-tauri/src/startup.rs`, `launch.rs`, `chat.rs` and their tests. Base on `origin/main`.
Look for: a start that hangs or ends with no message; a damaged or read-only database that gets overwritten; chat data lost between two launches.

### p178: review and fix the skills map and the analysis overlay
Branch `p178-...`. Owns `src/map-ctl.js`, `src/map-engine.js`, `src/map-keys.js`, `src/overlay.js` and their checks. Base on `origin/main`.
Look for: keyboard focus lost after deleting an analysis; a timer or animation still running after the map or the overlay is gone; a saved analysis that cannot be opened.

### p180: review and fix saving and loading (Rust)
Branch `p180-...`. Owns `src-tauri/src/store.rs` and `src-tauri/src/db.rs`. Base on `origin/main`.
Look for: a failed or interrupted write that loses chats; a damaged or newer database that stops the app starting, or is overwritten; a delete that removes more than was asked.

### p181: done by A, merged (retry and edit of messages; owns `src/send-ctl.js`, `run-ctl.js`, `msgs-ui.js`, `composer.js`, `chats-ctl.js`, `main.js` and their checks)

### p182: review and fix the browser version's page
Branch `p182-...`. Owns `web/` and `scripts/check-web-*`. Base on `origin/main`.
Look for: full or blocked browser storage losing chats silently; a slow or dead network that leaves the page waiting for ever; anything from a model reply or a restored backup file that runs as script.

### p184: review and fix the Settings panels for permissions, activity and persona (JS)
Branch `p184-...`. Owns `src/perm-ctl.js`, `perm-ui.js`, `actions-ctl.js`, `actions-ui.js`, `persona-ctl.js` and their checks. Base on `origin/main`.
Look for: a switch that shows a state the database does not have (a failed save); two quick clicks ending in the older value; an error that is only logged; a list that is stale after a change.

### p186: review and fix the provider requests and the stream reader (Rust)
Branch `p186-...`. Owns `src-tauri/src/sse.rs`, and the request and stream code in `backend.rs`. Base on `origin/main`.
On 2026-12-26 Sahil saw "the reply ended before it was complete" (gemini-flash-lite-latest, desktop). Look for: a line or error body the reader ignores that would say why (for example an error sent without `data:`), a split character or line that loses data, and whether anything is logged that he could send us. No guesses: fake the server.

## Rules for the review tasks
- A finding needs a failing test or exact steps that reproduce it. No guesses. "No findings, and this is what I read" is a valid result: record it in STATUS.md as READY with no branch.
- Fix at once when the fix is small and inside your files (RED commit, then GREEN commit). Otherwise write it up in STATUS.md for A.

## B finishing a task (the only things A needs)
Add this block to STATUS.md, push, and do not push to that branch again:

```
## pNNN READY
branch: ...   tip: <40 characters>
red: <sha>    green: <sha>
at red:   node scripts/check-X.mjs -> <exact last line>   (Rust: exact failing test names)
at green: node scripts/check-X.mjs -> <exact last line>
gate: <exact GATE line and cargo result line>   macOS CI: not run (see rule 7)
changelog: <one line for A, or none>
not verified: ...
```

Gate: run `node scripts/check-all.mjs --js-only` for a JS-only task, the full gate when Rust changed.
Commits: author Sahil, no attribution lines. No merge scripts. Never ask Sahil to merge.

## Claude A's queue (A builds too; B does not take these)
- 0.5.0: P222 to P227 are built on `p222-v050`. Next: version 0.5.0, CHANGELOG, README, one merge-install command for Sahil.
- After the merge: Sahil presses Actions > Release, adds the .dmg, publishes.
- Keep at least 3 unstarted tasks in B's queue.
