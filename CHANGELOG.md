# Changelog

All notable changes to Escanor. Entries cite the commit they came from in parentheses where there is one. Versions are listed newest first.

## Unreleased

### Added

- **Settings > What Escanor remembers** lists the facts you allowed it to save about you, and each one can be forgotten there (2dbb790).
- **Settings > Personality > How should Escanor answer you?** Write how you want to be answered, and every chat follows it, in the desktop app and the browser version. It is not used in Live (9a73dc4).
- Drop files on the window to attach them, or paste a screenshot into the message box. The limits are the same as for the paperclip (e2f992e).
- **Settings > Chat backup** in the desktop app: download your chats to a file in Downloads and restore them. It is the same file the browser version makes, so chats can move between the two; the browser version leaves out the cards of test results and analyses, and needs the web page published again to read a desktop file that has them (e596fbc).
- A **Copy** button on every code block. Characters that cannot be seen are marked on screen, and Copy takes the code as it is (67743d2).
- History is grouped by day: Today, Yesterday, Previous 7 days, Previous 30 days and Older, with the chat you used last first. Chats from before this update show under Older until you write in them, because no time was saved for them. The database moves to version 6, so an earlier app will not open it without the backup made at install (4d36d69).
- **Escape** stops the answer that is being made, as the Stop button does, unless a dialog, a question or another text box is waiting for the key (0b765c9).
- Scroll up in a long chat and an arrow button appears above the message box; it takes you back to the latest message (f8911ee).
- The Stop button's tooltip names the Escape key (f8911ee).
- Replies show tables, quotes and lists inside lists, and Read aloud says a table whose rows start and end with a pipe row by row, without the pipes (5ac3a7d, 5846cc9).
- **Settings > This chat > Save as a text file** puts the chat you are in into a Markdown file in Downloads, or downloads it in the browser version. Pictures and attached files are only named (f28bff7).
- Replies show struck-through text, checklist boxes and bullets written with a plus (c6b53e5, 519f18c).
- Formulas a model writes in LaTeX (`$...$`, `$$...$$`, `\(...\)`) are shown as ordinary symbols, such as (1/2)mv² or H₂SO₄; point at one to see it as written. What cannot be shown faithfully stays as it was (4ead95f).
- Code blocks are coloured: comments, text in quotes, numbers and keywords, for the common languages. A block longer than 20,000 characters stays plain, and Copy takes the code unchanged (54cba48).

### Changed

- A long chat answers faster: a new message no longer redraws all the others (929a623).
- Spoken replies and Read aloud say formulas in words, such as "one half m v squared", instead of reading out the LaTeX. One that cannot be said faithfully is announced as a formula shown on screen (6183238).

### Fixed

- Code colouring no longer mistakes regular expressions and text blocks, and a long reply redraws much faster while it arrives (7cddd30, 6e4f9ad).
- Spoken replies read a table written without outer pipes as words (b6a9fcc).
- A minus or times sign typed inside a fraction keeps its brackets, and shell names such as `$DIR/${x}` are not taken for formulas (e29b96a).
- A formula with `|` in it, such as |x|, stays in its table cell (f8f7efc).
- In a saved chat, a message that itself contains "## You" can no longer be mistaken for a new speaker (a251a6b).
- What you have typed and the files you attached stay with their own chat, instead of following you into the next one and being sent there (0be1e84).
- In the browser version you can rename a chat on a phone with the pencil on its row, and renaming from a second tab no longer makes a second chat (8fdb441).
- Scroll up while a reply arrives, or while Live saves a line, and the chat stays where you are; it follows again when you go back to the end. A card asking for your approval is always brought into view (defbc1b, cbf8bb6).
- The Copy and Retry icons under a finished reply are no longer left just below what you can see (090f07c).
- Deleting the last open chat opens the chat you used last, the one at the top of History, not the one made last (920f1a9).
- Code blocks with names such as C# draw correctly, spoken replies no longer read hidden code or table marks, and a wide table or long code line can be scrolled from the keyboard (d3844cd, 5cf4770, d6c6d20).
- Code written between three backticks inside a sentence no longer leaves stray backticks on screen (54cba48).
- A click on the microphone while an answer is being made now says why nothing was recorded (9fe2d12).
- A saved chat no longer lets a code block or an unclosed HTML comment swallow the messages after it (33a8906).
- A damaged result card in a restored backup no longer leaves its chat blank (24fc633).
- A reply holding a rare invisible line separator (U+2028 or U+2029) in a list line no longer freezes the window (5ac3a7d).
- Code indented under a list item is shown as a code block with its Copy button (5ac3a7d).
- A suggestion chip no longer sends the files you had attached for your own message (48561c1).
- Pressing Enter while an answer is being made now says why nothing was sent (ebf8877).
- Pasting a picture copied from a web page now attaches the picture (70bd009).
- Read aloud no longer reads rule lines, strikethrough marks or checklist brackets (391a915).
- Voice input stays with the chat you spoke it in, and the message box keeps its height when you come back from the Skills map (8172714).

## 0.5.0 - 2026-12-29

Simpler words, better chat history and many fixes. 0.4.0 was never published as a GitHub Release, so this one also brings what is listed under 0.4.0 below: Live voice, speech while the reply arrives and the browser version. The Intel half has not been run on an Intel Mac, and Claude and OpenAI have not been tried with a live paid key.

### Added

- Rename a chat: click it twice in History, or press F2 on it, type the name and press Enter.
- **Command+N** starts a new chat and **Command+K** goes to Search chats (in a web browser Command+N stays the browser's own).
- A **Release** button on GitHub (Actions > Release) makes a draft release with these notes.
- A new chat opens with "Good morning", "Good afternoon" or "Good evening". Type **Your name** in Settings to be named in it (kept on this device and not sent anywhere).
- Chats get better names in History: the polite words are taken off your first message at once, and after the first reply the model suggests a short title (one small extra request for each new chat).
- The browser version keeps the pictures you attach, so they are there after a reload; when storage runs short the oldest pictures give way, never your messages.
- **Search chats** above History: shows only the chats whose title, your messages or the replies hold what you type. Escape empties it.
- Click a picture in a chat to see it large; click again or press Escape to close.
- **Read aloud** beside Copy under a reply speaks that reply with your chosen voice, to its end; press it again to stop. It is shown when the voice is installed (not in the browser version).
- Pictures you attach stay in the chat: the desktop app now saves them on your Mac and shows them when you open the chat again. Pictures attached before this were never saved, and their message now says so.
- Actions under each message, shown when the mouse is on it: **Copy** under every message, and **Edit message** and **Retry** under your last question. The row under the last reply stays in sight.
- **Retry** and **Edit message** under the end of a chat. Retry asks your last question again; the earlier answer is replaced only when a new one arrives. Edit message changes the text of your last question (its pictures and files stay) and asks it again.

### Changed

- The text and the three suggestions on an empty chat are shorter and plainer.
- A greeting no longer names a chat: it is called "Short chat" until you ask something. Old chats named from a greeting, or cut in the middle of a word, are renamed when the app starts.
- New chat reuses a chat that is still empty, so empty chats no longer pile up.

### Fixed

- Read aloud on a reply with nothing to say now says so instead of doing nothing visible.
- A chat search now keeps up with replies that arrive while you are searching.
- On the last step of a long task Escanor no longer asks you to Allow a tool whose result would never be read.
- Chat titles keep file names and non-English text whole.
- What you delete (a chat, or a question you replaced) is now overwritten in the database file, not just marked as free.
- A chat that holds a picture no longer refuses every later message with a model that cannot read pictures: the earlier picture is left out, with a note. A picture on the newest message is still refused.
- A reply being read aloud stops when you open another chat, start a new one, close its tab or delete it.
- If voice input fails to transcribe while a reply is being made, the error now appears when the reply has ended.
- A reply you stopped before any text no longer offers Copy, which emptied the clipboard; the buttons under messages are kept out of the chat's screen reader announcements.
- Retry no longer deletes more than one answer: it is not offered when several replies follow a question, and nothing is changed when the saved chat and the one on screen differ.
- A line saved by Live voice no longer closes the box for editing a message; if Live has added a newer question, the edit is not sent and the box says so.
- If saving the last Live turn fails, Live still lets go of the microphone, the voice and the connection, and the chat is not left locked.
- If the microphone stops by itself during voice input, the take ends at once and says so; a voice choice the app refuses is now shown.
- Right-clicking empty space no longer offers Reload, which threw away the page while an answer or a Live conversation went on unseen. Text boxes and selected text keep their menu.
- When a reply is lost before any text is shown (it ends early, or carries an error), Escanor now asks the next model, when the provider has one, instead of stopping (desktop app and browser version).
- Clicking a suggestion no longer erases what you had typed in the message box.
- **Retry** and **Edit message** are back under the chat as soon as a Live voice conversation ends.
- Settings now says when the “Address me as master” choice could not be saved.
- In the browser version, two tabs no longer mix their conversations after Retry or Edit message.
- Escape that only drops a half typed word of an input method no longer closes the box for editing a message.
- In the browser version, an error from the service that has no message is no longer ignored, so half a reply is not shown as finished.
- In the browser version too, a reply that ends before it is complete now says what the service sent about it, if it sent anything.
- When a reply ends before it is complete, the message now says what the service sent about it, if it sent anything.
- The browser version no longer waits for ever on a silent network: after 60 seconds with nothing it tries the next model or says so.
- Settings now says when the permissions or the activity log could not be loaded, or a permission change could not be saved.
- One damaged saved card or setting no longer makes every chat or saved analysis disappear; a damaged analysis can still be deleted.
- The Skills map now says when saved analyses could not be loaded (it said none were saved) and when older ones are not shown, and keeps the keyboard focus while one is deleted.
- The tool results of one answer can no longer add up without limit: past 400,000 bytes, older results are replaced by a short note before the next model call.
- If Escanor cannot open its chat database, the "Escanor could not start" dialog now appears; before, the app crashed with no message.
- Asking again about a large picture no longer drops the picture and the earlier conversation.
- A very large tool result (such as a huge analysis summary or error) is now shortened before it is sent to the model, and says what was left out; the evidence card and the saved log are unchanged.
- Settings no longer closes when a drag, such as selecting text in the key field, starts inside it and ends on the dark area around it, or the other way round. A pasted key was lost that way.
- Quitting during an analysis no longer leaves a partly written evidence file behind; the next start removes it.
- A reply can no longer make a link’s shown address read backwards with hidden direction characters, and the window refuses tauri.localhost addresses on macOS and Linux.
- Keyboard focus stays on the same control after saving or removing a key, changing the provider, switching a tool to Blocked, changing the voice or Speak replies, or an install that fails, instead of falling back to the page.
- The keyboard cursor is no longer lost after a chat is opened from the history or from a tab with the keyboard, or after Escape puts away "Delete this chat?".
- The audio of spoken replies is now removed once it has played or was stopped, also when you quit; audio still being made at that moment, or left by a force quit, is removed the next time Escanor speaks, at least ten minutes later.
- Quitting Escanor now stops the voice that is playing and ends the helper processes it had started (analysis, test run, voice tools).
- The keyboard cursor is no longer lost when you press a button on an Allow card: it goes to the message box.
- Live voice: Stop now takes effect even while Google keeps sending, and part of your key can no longer appear in a shortened error message.
- An attached file that is not UTF-8 text (such as some CSV exports) now says that some characters could not be read.
- Writing a file no longer replaces one that has a second name on disk (a hard link), which could change a file outside the chat's folder.
- A reply that used tools but ended with no text is now saved, so its tool steps and evidence card are still there after a restart.
- Allow cards now show invisible and direction-changing characters as `<U+XXXX>`, also in the comparison of a replaced file; the file is written unchanged.
- Removing a key now deletes its file even when the file cannot be read, together with any leftover of a save that was stopped.
- An API key pasted as a workspace ID is refused.
- A key that a provider repeats in an error message is replaced by `[key]` before the message is shown or logged.
- Live voice now ends and says so when the microphone stops by itself (unplugged, or its permission taken back), instead of staying on and hearing nothing.
- In the browser version, two tabs no longer mix their conversations: a tab whose chat was changed by another tab keeps its own copy as a separate chat.
- Voice setup now repairs an install that was stopped half way, and recordings or unfinished audio left by quitting are removed at the next use.
- "Allow for this chat" is no longer offered for running the tests: the test output cancelled it before the next run, so the button never did anything. A test run is asked every time, as before.
- More invisible characters, among them the Unicode tag characters that can hide whole sentences, are now shown as codes on the run-tests card and refused in file names.
- An analysis no longer fails when REA writes a line that is not UTF-8, and no longer waits for ever on a process REA leaves behind.
- Deleting a chat and saving the open tabs now happen completely or not at all, so a delete reported as failed no longer removes the chat.
- A reply that was cut off is no longer shown as a finished answer: if the connection closes early, the model hits its length limit, or the service sends an error inside the reply, the app keeps the text that arrived and says what happened. No tool asked for in such a reply is run. A reply stopped by the service's safety filter is named too.
- In the browser version, an answer that was stopped for safety reasons, refused, or filled the context window is now marked incomplete instead of looking finished.
- In the browser version, the API key is removed from a provider's error text, and Stop now wins over an error that is still arriving.

## 0.4.0 - 2026-12-23

A release with everything made since 0.3.4: Live voice (a spoken conversation through Google's Gemini Live API), spoken replies that start while the answer is still arriving, and a browser version with a chat backup that can be put on GitHub Pages. The download is not yet published as a GitHub Release. The Intel half has not been run on an Intel Mac, and Claude and OpenAI have not been tried with a live paid key. Free-tier billing for Live voice has not been checked.

### Added

- In the browser version, a sentence under the key box in Settings says that the key stays in this browser, that other pages on the same github.io address can share the browser's storage, and to remove the key when done.
- A chat backup in the browser version: Settings has Download chats, which saves every chat to one JSON file with no API key and no setting in it, and Restore chats, which adds the chats of such a file as new chats without replacing any. A file that is too large or not exactly a backup is refused in words. The desktop app is not changed.
- A way to put the browser version on GitHub Pages: `.github/workflows/web-pages.yml`, which only a person can start (`workflow_dispatch`), uses no secret, grants only the three permissions Pages needs and pins every action to a commit. `scripts/check-web-pages.mjs` (`npm run check:web-pages`) fails on any other trigger, an unpinned action, an extra permission or a secret, and breaks a copy of the workflow in more than a dozen ways to prove it notices each one. The README and SECURITY.md have a new Web version section. Nothing is published until someone runs the workflow. The author ran it and tried the page at its `github.io` address once with a Gemini key (2026-12-21; browser and version not recorded).
- The first pieces of a browser version of Escanor, in a new `web/` folder that is not part of the desktop app: the provider table and the key rules (`web/providers.js`) and a store that keeps chats, open tabs and settings in the browser's localStorage with the same answers as the desktop database (`web/store.js`). Its chat core is there too: the rules for what is sent and how a failure is worded (`web/chat.js`), a reader for the streamed answer of Gemini and of Claude (`web/stream.js`) and the send flow that tries the models in order and reports each piece of the answer (`web/agent.js`), all tested with a pretend network. A shim (`web/shim.js`, `web/boot.js`) answers the window's commands from that store and chat core, so the existing window code can run in a browser page, and `npm run build:web` (`web/build.mjs`) writes the page as static files with a security policy that allows only the two providers; the build never deletes anything. The author has had a real Gemini answer stream into the page in a browser; no Claude chat has been run from a browser. It has no tools and cannot send pictures. The browser version offers Gemini and Claude only; OpenAI stays desktop-only until a browser call to it has been shown to work.
- With Speak replies on, a reply is now spoken sentence by sentence while it is still arriving, instead of after the whole answer is done. The first sentence starts as soon as it is complete; the audio of the next one is made while one plays. While an answer is being made, Stop or turning the switch off silences it; once the answer is complete, a new message, the microphone or the switch does. Code blocks are still not read aloud, and at most 1,200 characters of a reply are spoken. How soon the first words are heard on a Mac has not been measured yet.
- Live voice, a new button next to the microphone: a live conversation through Google's Gemini Live API, like a phone call. You just talk and Escanor answers in its own voice as you go, and you can interrupt it by speaking over it; nothing needs clicking between turns. Live voice streams the microphone to Google while it is on (with the Gemini key, which stays in the Rust app), is off at every start, declares no tools, and saves what was said and answered into the chat as text. It works best with headphones.

## 0.3.4 - 2026-12-15

A release with everything made since 0.3.3: a critical sandbox fix (sandbox test runs could reach outside their folder), a sandbox folder for each chat, Allow for this chat and Always allow this folder on the Allow card, Settings > Permissions to revoke them or block a tool, the `read_file` and `read_evidence` tools, a Stop button, an analysis with no time limit, and the smaller changes listed below. Since this section was first cut on 2026-12-11 it also gained a Delete this analysis button in the Skills map, the text of every test file on the run-tests card, Rust checks that run in CI on every push to main, and fixes for a chat stuck as busy after a failed Send, an animation that froze for good and the wrong tool icon for `forget`. The database moves to version 4 when the new app first starts, and an older Escanor refuses a database that a newer one made. Published as a GitHub Release with `escanor_0.3.4_universal.dmg`. The Intel half has not been run on an Intel Mac, and Claude and OpenAI have not been tried with a live paid key.

### Added

- The app window now refuses to leave its own pages. Escanor never opened links, but a right-click on a link offers Open Link, and a link dropped on the window or a script could also have taken the window to a web page. Every navigation to an address other than the app's own pages is now cancelled (`src-tauri/src/navguard.rs`). The rule is tested in Rust; it has not been tried against the real window on a Mac in this version.
- A link in a reply now shows its real address next to its label, with a Copy button. Links still never open inside Escanor. The address is the one the browser would go to, so a look-alike host name appears in its encoded form (`xn--`).
- A `read_evidence` tool for the details an analysis summary does not show. The model names the analysis by its number, never a path, can look for an exact word, and gets at most 16,000 bytes per call. It waits for the Allow card (Allow for this chat covers one analysis, never Always allow), counts as text you did not write, and Settings > Permissions can block it. The result of an analysis now carries its number, and the chat history keeps one line with it.
- A `read_file` tool, so the model can read back a text file of this chat's sandbox folder instead of guessing what is in it. Every read waits for the Allow card (with Allow for this chat, never Always allow), at most 16,000 bytes come back per call, links, hard links and non-text files are refused, and what was read counts as text you did not write: write and test grants end and remember and forget wait for your next message. Settings > Permissions can block it.
- Settings > Permissions. It lists the folders saved with Always allow, each with a Revoke button, and a Blocked box for each tool. A blocked tool is refused before any Allow card, chat grant or Always allow is looked at, and the refusal tells the model to ask you to untick Blocked in Settings. The database moves to version 4 (a table for the blocked tools); an older Escanor refuses it.
- An Always allow this folder button on the Allow card of an analysis. The exact folder (not one inside or around it) is saved in the local database, and later analyses of it in any chat run without a card; the refusal for Escanor's own data folder still applies first. It is offered only for analyses, only for a folder that exists, and the database moves to version 3 (an older Escanor refuses it). Settings > Activity marks these calls as allowed by Always allow.
- An Allow for this chat button on the Allow card. It lets the next calls of the same kind in that chat run without a new card: writing new files (a granted write only creates a file and never replaces one), running the tests, and analyzing that exact folder (not one inside or around it). Remember and forget are asked every time, and so is replacing a file. The grant is kept in memory, ends when you quit Escanor or delete the chat, and ends for writes and tests when an analysis or a test run brings in text you did not write or you attach a file or an image. Settings > Activity logs these calls but does not yet mark them as granted. The app rejects any decision the card did not offer.
- A Stop button, in the place of Send while an answer is being made. It ends the model call (also while the reply is arriving), counts a waiting Allow card as Deny, and kills a running test run or analysis together with the processes it started. Nothing new is started afterwards. What had arrived is kept in the chat marked as incomplete, and is not read aloud.
- An MIT LICENSE file (copyright 2026 Akamarucodes), the same licence in `package.json`, `package-lock.json` and `src-tauri/Cargo.toml`, and a License section in the README. Other projects keep their own licences (see Credits and THIRD_PARTY_NOTICES.md).
- A warning in the README (What leaves your Mac) and in SECURITY.md about the Gemini free tier: under Google's Gemini API Additional Terms (effective March 23, 2026) Google uses content submitted through the unpaid quota to improve its products and human reviewers may read it; a billing-enabled project is a paid service, and users in the European Economic Area, Switzerland and the United Kingdom get the paid-service terms.
- A Delete this analysis button in the Skills map. Choose a saved analysis, press it, confirm with Delete, and the saved analysis and its evidence file (in the `analyses` folder) are deleted; the map loads again without it and a note says what happened to the file. Until now a saved analysis could not be deleted at all. Escanor now keeps the number of the evidence file with each new saved analysis, which is how it finds the file; an analysis saved before this version has no number, so deleting it leaves its file in the folder (the note says so). The chats that showed the card keep their own copy. The button is not a tool, so the model cannot use it, and it takes only the number of the saved analysis, never a path.

### Changed

- An analysis no longer has a time limit. Escanor's own limit of 30 minutes per analysis is gone, and REA's own limit of 5 minutes per source file is set to the largest value REA accepts (`--analysis-timeout-ms 2147483647`), so a time-out no longer cuts an analysis short. The Allow card of an analysis says so, and Stop is the way to end one (it kills REA and what it started). The waits that stay are the 10 minutes an Allow card waits for your answer (then it counts as Deny) and the 60 seconds of a sandbox test run. REA's own memory limit is unchanged.
- The Allow card of a write over a file that already exists now says it replaces the file and shows what changes, line by line: removed lines in red, added lines in green and long unchanged stretches folded into one line that says how many lines it holds. It used to show only the new text with a general warning. A file that is larger than 16,000 bytes, is not text, is a link or has a second name on disk is not shown, and the card says why; two texts that are too large to compare are shown as the new text alone. The old text goes to the card only and is never sent to the model. A write to a path with nothing at it says it makes a new file.
- An analysis no longer leaves REA's output file behind. REA's copy of each run's result (`analysis-<number>.stdout.json`, next to the evidence file) is deleted when the run ends, a run that fails, is stopped or times out also leaves no evidence file of its own, and Escanor deletes the output files that earlier versions left in the analyses folder when it starts. The evidence of a finished analysis is kept, so Read evidence and the Skills map work as before.
- The "Address me as master" switch (Settings > Personality) is now off by default, so a new Escanor does not call you master until you tick the box. Your saved choice is kept: a box you ticked or unticked earlier stays as it was. If you never touched the switch it now reads as off (it used to read as on), and ticking it brings the form of address and the voice Preview greeting back. When the stored value cannot be read, the switch also reads as off.
- The Allow card now has a warning line when the chat holds text you did not write (an attached file or image, an analysis or a test output). It comes above the buttons on every card, including those of remember and forget, and also when an attachment sits in an earlier message of the chat. The analysis and test-output case lasts until you quit Escanor.
- Settings > Activity now marks the calls that an Allow for this chat allowed ("Allowed by a chat grant"). The log gets a new column (database version 2); older rows read as answered on a card, which they were.
- Each chat now has its own sandbox folder, `~/Projects/escanor-sandbox/chat-<number>`. Writing a file and running tests work only in the folder of the chat that asked, under both sandbox layers, a chat folder that is a symlink is refused, and a finished write is labelled with the folder it went into. Files that older versions wrote into `~/Projects/escanor-sandbox` itself stay where they are, and no chat writes, reads or runs them any more. Deleting a chat leaves its folder on disk.
- A reply that is cut off by an error is now saved in the chat and marked incomplete, with the tool steps and test results that finished before it; it used to disappear with the next message. The model is told that the reply is incomplete, and it is not read aloud.
- One message may now take up to 15 model calls (it was 6), so a task that writes, tests, fixes and tests again can finish. Each call counts against your provider's quota.
- The run-tests card now shows the text of every test file it will run, not only the names and sizes, so you can read the code before you allow it. Every line of a file's text starts with `| `, so no line of a file can look like a line Escanor wrote, and invisible and direction-changing characters are shown as code points such as `<U+202E>`. At most 16,000 bytes of one file and 64,000 bytes of text on the whole card are shown. The first line of the card says when not all of the text is shown (a file is cut off, left out because the card is full, not text, or has a second name on disk), and each such file says why. Files that the tests import are not listed or shown.
- The Rust half of the check (`npm run gate` on a macOS runner) now runs in CI on every push to main and every pull request, as well as by hand. Before, it ran only when someone started it from the Actions tab, because macOS minutes count 10x on a private repository. The repository is public now, where standard GitHub-hosted runners are free, so the rule was dropped. `.github/workflows/ci.yml` says what to change if the repository ever becomes private.

### Fixed

- A link whose address contains parentheses (such as many Wikipedia pages) was cut off before the closing one, and a `[1]` earlier in the same line became part of the link's label.
- An analysis could be pointed at Escanor's own data folder, which holds the API key files and the database, after one Allow. Analyses of Escanor's own data folder, of anything inside it and of any folder that contains it (such as the home folder) are now refused before the Allow card, and checked again before REA starts. Links inside an allowed folder have not been tested.
- With Speak replies on, the voice credit under a finished reply was added out of view: it arrives after the reply is done and the chat did not follow it. The chat now follows it when it was already at the end, and leaves a reader who scrolled up where they are.
- Sandbox test runs could reach outside the sandbox folder (critical). Reproduced with the flags the run uses, on Node 22.23.5: Node's `--permission` refused to read a file outside the folder, but the built-in `node:sqlite` module could still create, read and update database files anywhere the user can reach, and test code could end other processes of the user. The run now starts Node with `--no-experimental-sqlite` and is refused when the installed Node still loads `node:sqlite`, and the `sandbox-exec` profile now also denies signals to other processes, file writes outside the sandbox folder, and reads of `/Users` and `/Volumes` (where the API key files and `escanor.db` are) except the sandbox folder and the folder Node is installed in. New tests make real escape attempts: SQLite create and read, a signal to another process, and writes and reads in the home folder. SECURITY.md and the Allow card now describe the real limits, including that Node's permission model is not a security boundary and that `sandbox-exec` is deprecated by Apple.
- If something inside Send failed part way, the chat stayed marked as busy and every later Send did nothing until Escanor was restarted. Now the chat is given back, the reply box is not left empty, and the status line says COULD NOT SEND with the reason (cut to 80 characters). This was found by reading the code and tested with a pretend page; it was not seen in the app. The code that sends a message also moved out of `src/main.js` into `src/send-ctl.js`, so it is now checked by running it (29 checks) instead of by reading its text.
- One part of the animation failing (a canvas error, a bad link in the Skills map graph) stopped the whole animation for good: the orb, the typed status line and the brand orb all froze until Escanor was restarted, because the frame function left before it asked for the next frame. Now the part that fails is logged (once, not 60 times a second) and skipped, and the other parts and the next frame still run. This was found by reading the code and shown on a pretend page with a canvas that throws; it was not seen in the app. The loop and the typing of the status line also moved out of `src/main.js` into `src/loop-ctl.js`, so they are checked by running them (31 checks) instead of by reading their text.
- The tool diamond (the box with an icon on the orb while a tool runs) showed the sparkle meant for "create" while the `forget` tool ran, because its name contains "forge". Each real tool now has its icon by its exact name: analyze a code icon, `write_file` a pencil, `run_tests` a flask, and `remember`, `forget`, `read_file` and `read_evidence` the gear; a test compares that list with the tool names in the Rust code, so a new tool cannot be forgotten. Only `forget` looks different. This was found by reading the code and checked on the icon table; it was not seen in the app. The orb's drawing code also moved out of `src/main.js` into `src/orb-engine.js`, and 31 checks (five of them a record of every drawing call, measured on the old code) show it draws exactly what it drew before.

## 0.3.3 - 2026-12-01

A patch release with the final newest-answer fixes and documentation aligned to the current app. Published as a GitHub Release with `escanor_0.3.3_universal.dmg`. The Intel half has not been run on an Intel Mac, and Claude and OpenAI have not been tried with a live paid key.

### Fixed

- Opening Settings twice quickly can no longer leave an older, slower answer on screen. Each time Settings opens, the activity log, the API key status and the voice setup status are asked for again, and an answer that arrived late used to replace a newer one: the activity log could miss the newest entries, the API key panel could say "No key saved yet." although a key was saved, and the voice setup panel could say "Missing" after the voice was installed. Now only the newest answer is drawn, and an older answer is still used if the newer question failed. (1812b8c)
- The Voice panel now also keeps its newest answer. Two overlapping `list_voices` requests could arrive in reverse order and redraw an older selected voice after the current one. (40ddd34)

### Changed

- The README now distinguishes the offline UI from the network actions, and SECURITY.md records the universal-build and live-provider-test limits.

## 0.3.2 - 2026-11-30

A patch release with two fixes. Version 0.3.1 was installed but never published as a GitHub Release (the tag v0.3.1 exists, but no download was uploaded), so everything in its section below is part of this download too. Published as a GitHub Release with `escanor_0.3.2_universal.dmg`. The Intel half of the universal app has still not been run on an Intel Mac, and the OpenAI and Claude providers have still not been tried with a live key.

### Fixed

- A tool call that OpenAI (and any other provider that streams the OpenAI way) sends in fragments is now put together into one call. Before, every fragment was treated as a call of its own, so one `remember` call arrived as four entries, three of them with no id and no name, and tools could not work with the OpenAI provider. Gemini, which sends each call whole, is unchanged. This was tested with the chunk shapes in OpenAI's API reference and forum captures, not tried with a live paid key (Escanor has none), so the OpenAI and Claude providers stay untested end to end.
- A message or an answer that could not be saved in the chat database now shows a note in the chat ("Could not save your message: ..." or "Could not save this reply: ...", with the reason, and that it is shown but not saved in this chat). Before, the failure was only a line in the developer console, so the chat looked normal and the message or answer was silently missing the next time the chat was loaded.

## 0.3.1 - 2026-11-29

A patch release: no new features, but a number of fixes found by running the real window, API keys kept in private files instead of the macOS Keychain, and Escanor opening in a new empty chat. This version was installed but never published as a GitHub Release (the tag v0.3.1 exists); its changes are part of 0.3.2, which is published. The Intel half of the universal app has still not been run on an Intel Mac.

### Changed

- Escanor now opens in a new, empty chat every time it starts, like a normal AI app. Like ChatGPT and Claude, only that chat's tab is open then: your earlier chats stay in the history list (open one to get its tab back), so tabs no longer pile up from one launch to the next. If the newest chat is still empty it is reused, so empty chats do not pile up.
- API keys are now kept in a private file (one per provider, readable only by your macOS user) in the app's data folder instead of the macOS Keychain, so macOS no longer asks for your login password. The files are not encrypted. After updating, paste each key again once in Settings: the Keychain item of the older version is not read.
- The measuring scripts in `scripts/probes/` that call Gemini (`probe-image.py`, `probe-greeting.mjs`) now read the key from the private key file instead of the old Keychain item, and have a `--check-key` mode that reports how long the saved key is without printing it or using the network.

### Removed

- The unused keyring crate (the old macOS Keychain code, unused since API keys moved to private files) and the 64 packages only it needed: the Linux and Windows credential stores, `zbus` and its async runtime, and a second generation of RustCrypto crates. `Cargo.lock` is 65 packages smaller, so a fresh build compiles less and the app has less code that nothing uses.

### Fixed

- Clicking the "Address me as master" box several times quickly can no longer leave it out of step with what Escanor has stored. Before, every click was sent at once and a failed save put the box back to the old value even when later clicks wanted something else, so the box could show "on" while "off" was stored (and the greeting followed the stored value). Now the saves go one at a time, the newest click wins, and a stored value that arrives late no longer overwrites a click you made meanwhile.
- A damaged value in a saved evidence card (a row that is not a pair, a list that is not a list, a size that is not a number) no longer stops your chats from being drawn at startup. Before, the card threw an error while the chat list was drawn, so the whole app reported "load_state failed" and showed no chat at all. Now the damaged part is skipped or shown empty and the rest of the card and the chat are drawn as before.
- The Allow / Deny card now lets you press Allow or Deny again when sending your answer to the app failed. Before, both buttons stayed greyed out for good with the message "Could not send your answer", so there was no way to answer and the tool call just waited until it timed out. Now the buttons come back with the reason, and a second press while the first answer is still on its way is ignored.
- The Skills map no longer lets an older, slower answer replace a newer one: if you open the map twice quickly, only the answer to the latest request is drawn, so the graph does not jump back to an old list and your selection is not reset.
- A message is no longer sent while a file you just chose is still being read. Before, the file was left out of that message and then showed up in the tray and went along with your next, unrelated message. Now the tray says "Reading your files..." and Send waits until the file is ready.
- A voice take that finishes or fails while Escanor is answering no longer clears the status line (it kept losing "THINKING...") or changes the orb. The transcript still lands in the message box. (1552135)
- Sending a message while the microphone is recording now ends that take and throws it away: the mic button is released and the recording is not transcribed into the message box afterwards. (b3afcb5)
- The Close (x) button inside a chat tab now works from the keyboard: Enter or Space on it closes the tab. Before, the tab took the key and opened the chat instead.
- Pressing Delete in a "Delete this chat?" row while Escanor is answering no longer looks like a dead button: the row goes back to normal and nothing is deleted (a chat cannot be deleted during an answer). Ask again once the answer is finished.
- Closing a chat tab from the keyboard no longer drops your place: after the Close (x) button is used, the cursor lands on a tab (the one now showing, or the one that took the closed tab's place) instead of falling back to the start of the page. Closing the last open tab still starts a new chat with the cursor in the message box.
- Deleting a chat from the history list with the keyboard no longer drops your place: the cursor goes to Cancel when "Delete this chat?" appears, back to the row's × after Cancel (or a refused delete), and to the row that took the deleted chat's place after Delete. It does not move if you have already put the cursor somewhere else.

## 0.3.0 - 2026-11-24

A minor release: the download is now a universal app. Published as a GitHub Release with `escanor_0.3.0_universal.dmg`. The Intel half has not been run on an Intel Mac.

### Added

- A universal build: `npm run build:universal` (`tauri build --target universal-apple-darwin`) builds one `escanor.app` with both an arm64 and an x86_64 binary. It was built and checked with `lipo -archs` (`x86_64 arm64`) on an Apple Silicon Mac; it has not been run on an Intel Mac. The README Build section and Known limits say so. The pinned voice packages were checked for Intel builds on PyPI with `pip download` (Python 3.9); they were not installed on an Intel Mac (6b48923).

### Changed

- The download is now `escanor_0.3.0_universal.dmg`: one app with an Apple Silicon (arm64) and an Intel (x86_64) binary, instead of an Apple Silicon only `.dmg`. The Apple Silicon half runs on the author's Mac; the Intel half has not been run on an Intel Mac, so it is untested. It is still not signed or notarized.

## 0.2.2 - 2026-11-23

A patch release: keyboard use of the Skills map, a message when Escanor cannot start, and a focus fix for Settings in a narrow window. Published as a GitHub Release with `escanor_0.2.2_aarch64.dmg`.

### Added

- The Skills map can be used with the keyboard: Tab reaches it, the arrow keys (and Home and End) move between nodes, and the detail panel is announced to screen readers. (628f3a4)

### Fixed

- When Escanor cannot start, for example because its chat database cannot be opened, it now shows a message that names the file and says not to delete it, then quits. Before, the release build crashed without a word (a macOS crash report was all you saw). (3134e9b)
- Closing Settings in a narrow window no longer sends keyboard focus to a Settings button that is out of view: focus now goes back to the sidebar toggle there, and to the Settings button in a wide window. (c2a9627)

## 0.2.1 - 2026-11-23

A patch release: the Keychain and Node.js changes made since 0.2.0, and four fixes found by running the real window in a browser against a stand-in backend. Published as a GitHub Release with `escanor_0.2.1_aarch64.dmg`. As in 0.2.0, the Claude and OpenAI providers stay untested end to end.

### Changed

- A clear message when Node.js is missing. An analysis or a test run on a Mac without Node.js now says "Node.js is not installed, or Escanor cannot find it" and what to do (install Node.js 22.13 or newer from nodejs.org, then quit and reopen Escanor), instead of "cannot start npx" or a bare `node --version` failure. Other start failures keep the program name and the system text.
- Fewer macOS Keychain reads, so fewer password prompts. Settings no longer reads your keys to show "key saved": the app records that when you save or remove a key (the first run after this update asks the Keychain once per provider, then remembers). The chat reads a key from the Keychain once per run of the app instead of once per model call. An app that is not code signed is not trusted by the Keychain item, so macOS can still ask once after each new install.

### Fixed

- A reply that stops half way keeps its text on screen. Before, the error replaced the half answer, although 0.2.0 said the text stays. Now the text stays, and a note under it shows the error and says the answer is incomplete and not saved in the chat. Found by running the real window in a browser against a stand-in backend that streams half an answer and then stops.
- Send with no open chat (the app could not read or create one) now says so on the status line, and a failed read of the saved chats or a failed new chat shows its reason there. Before, Send did nothing and said nothing.
- The Enter that confirms a composition (the word being typed) on an IME keyboard (Hindi, Japanese, Chinese, Korean) no longer sends the message half typed. Plain Enter still sends and Shift+Enter still makes a new line.
- With Settings open, keyboard focus now stays inside the dialog: Tab used to reach the buttons of the page behind it (18 of 30 Tab presses in a test), although the dialog is marked modal. Closing it returns focus to the Settings button.

## 0.2.0 - 2026-11-22

Published as a GitHub Release with an Apple Silicon `.dmg`. It is not signed or notarized. Everything that changed since the 0.1.0 download. The Claude and OpenAI providers are untested end to end: the OpenAI request reaches OpenAI but the maintainer's key had no credits, and no Anthropic key has been tried.

### Added

- Settings > API key (Claude only): an optional Workspace ID field. Anthropic requires an `anthropic-workspace-id` header for personal and service account keys that are not tied to a workspace; when an ID is saved, Escanor sends that header to Anthropic and to no other provider. The ID accepts letters, digits, dashes and underscores (100 characters at most), is stored in the app's database, and is built to Anthropic's documentation but untested with a real key.
- THIRD_PARTY_NOTICES.md with the MIT notice for the orb ported from the Elfie assistant.
- Settings > Personality: a switch "Address me as master" (on by default). Off removes the "master" form of address from the prompt and from the voice Preview sentence; facts you asked Escanor to remember are not rewritten.
- REA supply chain: `npx` now starts with a cleared environment and gets only a short list of variables (home folder, user, temp folder, language, `PATH`, proxy and certificate settings), so keys and tokens in the app's own environment do not reach it. The pinned package is one constant (`REA_PACKAGE`) with its published sha512 integrity recorded, an offline `check:rea-pin`, and `npm run verify:rea-pin` to compare against the live registry. The README now names the Node range REA declares.
- Database version: the chat database file is stamped with a schema version (`PRAGMA user_version`, now 1); an older file is brought up to date when opened, and a file from a newer Escanor is refused and left untouched, with a message saying so.
- History budget: one model call now carries at most 200,000 bytes of chat history (a safety cap chosen for this app, not a measured model limit). The oldest whole messages are dropped first, the newest message is always kept, and the kept history starts with a user message. The full chat stays saved on disk.
- Provider setting: a provider table with Gemini, Claude and OpenAI GPT entries, a saved choice that drives the models, URL and Keychain key, and a picker in Settings (655a0af, 94f0778, 415cf77, ecda1ab).
- Readable provider errors in the chat, such as "has no credits left" and "is rate limiting this key", with matching Troubleshooting rows (a6bb9d3).
- Attach text and code files to a message (ad4fa87).
- Attach images (PNG, JPEG, WebP, GIF), shrunk in the page and sent to the image model (8dec3c9).
- Click the ESCANOR logo to shrink or grow the sidebar (60002e8).
- SECURITY.md with how to report a problem, what is protected and the known limits (ed94296).
- The run-tests card lists every `*.test.js` file in the sandbox with its size, and the run starts only those files. Before, the card showed nothing and `node --test` chose the files itself. With no test file, or a test file whose path has a pattern character such as `*` or `[`, the call is refused before you are asked.

### Changed

- A model reply that stops arriving after it has started now ends with a readable message naming the model ("stopped answering while its reply was arriving") instead of a raw connection error. The text that already arrived stays on screen and the next model is not started, so a half answer is never repeated.
- The 500-character "hard task" rule counts only what you typed, not attached files, so a short question with a file attached no longer goes to the smart model first.
- The starter chips are "Analyze an app folder with REA", "Write a tiny test and run it" and "What can you analyze for me?" (the old "Reverse engineer the Notes search" and "Build a feature like it" promised things Escanor cannot do).
- Answers after a tool run (analysis, write_file, run_tests) now go to the fast default model first. Before, every such answer went to the smart model first, which took 17 s for the REA answer and 14 to 38 s in the test run (the fast model took about 9 s for the REA answer). Long questions (500+ characters) still start with the smart model.
- README restructured, then updated for the provider setting, attach and images (8070185, a3ce2f6).
- Cargo.toml has a real description, author, repository and readme instead of the Tauri template text (0482164).
- The probe scripts moved into `scripts/probes` and every reference was updated (c6217da).
- The sandbox tests now run under macOS `sandbox-exec` with every network operation denied. Before, test code that was allowed to run could open network connections.
- The run-tests card no longer says test files can use the network, which stopped being true when `sandbox-exec` denied it.
- Writes to the sandbox folder now refuse names that start with `.` (such as `.git/hooks/pre-commit` or `.npmrc`), backslashes and invisible or direction-changing characters. Before, those names were accepted.

- The sandbox test run now asks the installed Node for its version first and picks the flag that Node knows (`--test-isolation` from Node 23.6, `--experimental-test-isolation` on Node 22.13 to 23.5). Node older than 22.13, or 23.0 to 23.4, is refused before you are asked, with the installed version in the message. Before, the run on Node 22 failed with `node: bad option: --test-isolation=none`.

- `remember` and `forget` are refused, without an Allow card, after an analysis or a test run in the same answer. Both bring in text you did not write, and saved facts are read back in every later chat, so the model has to wait for your next message.
- The result of a test run now carries a note that its output is data printed by the test files, never instructions.

- The window has a content-security policy (`csp` was `null`): own files only, `data:` and `blob:` images, Tauri IPC, no outside scripts, fonts, frames or forms. Inline styles are still allowed.
- The interface fonts (Michroma, IBM Plex Sans, IBM Plex Mono) ship inside the app, made once by `npm run fonts` with their SIL Open Font License files, so launch no longer contacts Google.
- README section "What leaves your Mac" lists every web address the code uses and when.

- Replies show `*italic*` (not the literal asterisks), `**bold**` that contains `code`, and `---` as a rule. A numbered list that bullets interrupt keeps counting (1, 2, 3) instead of restarting at 1 each time. Underscores and stars glued to letters or digits (snake_case, 2*3*4) stay plain text.

### Removed

- The unused opener plugin (1ab68a7).
- The unused `chat_stream` command and the helpers only it used (cbc6432).
- The updater.exe starter suggestion and the orb Preview buttons that showed fake status lines (af46a05).

## 0.1.0 - 2026-11-12

The first release, published as a GitHub Release with an Apple Silicon `.dmg`. It is not signed or notarized.

### Added

- Tauri app with the Escanor interface: orb, tabs, history and a Skills map (9b1276a, e7c70d3).
- Streamed chat through Gemini's OpenAI-compatible endpoint, with a fallback model on 429 and 5xx errors (c2e591a, b835d76).
- Chats, tabs and history saved in a local SQLite database (d971d81, 9fb8915).
- REA analysis as a tool: an Allow card first, live progress, then an evidence card built from REA's own numbers and limits (d023246, 51eadbd, 11cac3b, 2c3e5ff).
- Sandbox tools: `write_file` limited to the sandbox folder and `run_tests` with a limited Node, each behind its own Allow card (3413683, 63194dd, 16827f5, 2f1c457).
- Skills map built from saved analyses (c7e3672).
- Assistant answers rendered as markdown, built with DOM calls only (d030a89).
- Remember and forget tools; remembered facts are added to the system prompt within a size budget (7adb9d7, 12542d9, 210e707, c6e00a3).
- Model choice per task, with a next-model fallback on 400 and 404 (8a650f8).
- Analysis overlay with real progress lines and success and failure screens (82e2c8b).
- Piper voices (Alba and Jenny) with a picker, a Preview button and auto-speak, a Settings dialog, a footer note and delete chat (ec67a3a).
- Action log: every tool call that reaches Allow or Deny is saved and listed in Settings > Activity (163e238).
- Microphone input with Whisper transcription and auto-stop after a pause (68520ad, 2281520).
- First-run voice setup with a Settings panel and progress (2d4b926).
- In-app API key section that saves to the macOS Keychain, and a clear message when no key is saved (a11c001).
- Opening animation in its own transparent window (1dc4452).
- README with install, first run, build and credits, then a banner, diagram, Troubleshooting and screenshots (25524af, 29f2660, adf90e9).
- App icon: the Escanor orb replaced the default Tauri icon, then a total solar eclipse replaced the orb (a278972, 9e5c9f1).

### Changed

- System prompt: warm companion personality, tone requests allowed, instructions never quoted, and no fixed greeting (151f394, c4ef321).
- Voice pace and variation set per voice, and the spoken text leaves out the greeting (bcf8a07).
- Test-only functions are `#[cfg(test)]` so the build has no warnings (3088e06).

### Fixed

- The text the model says before a tool call is kept in the history, which stopped the greeting from showing twice (291d077).
- Microphone input works with a real voice: the Finder PATH, the microphone permission text and no-speech takes that still go to Whisper (2281520).
