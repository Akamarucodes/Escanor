# Claude B status (only Claude B writes this file)

## p148 READY
branch: p148-cpu-time-guards   tip: 82c0aa93c0cce6356a99db03fe7494edf29a14fb
red: 3dabfb6b730867b5ed16314c608c0381ede02e1b    green: 82c0aa93c0cce6356a99db03fe7494edf29a14fb
at red:   node scripts/check-diff.mjs -> 3 check(s) failed
          node scripts/check-markdown.mjs -> 1 check(s) failed
at green: node scripts/check-diff.mjs -> all 42 checks passed
          node scripts/check-markdown.mjs -> all 47 checks passed
gate: GATE PASSED: 117 steps (node scripts/check-all.mjs --js-only, Linux)   macOS CI: not needed: no Rust change
changelog: none
mutants (processor time, 2-core Linux, three runs each):
- unmatched stars: real 159-200 ms (limit 1500). Without ITALIC_REACH 5.6-6.7 s: the guard fails.
- 30,000 lines, nothing in common: real 6-9 ms (limit 2000). Without MAX_CELLS 9.1-9.6 s with the same result: fails on time only.
- one changed line in 50,000: real 21-35 ms (limit 3000). Slow but correct start trim 4.7-6.2 s: fails on time.
  Removing the start trim altogether also fails it, but on the result (tooLarge), not on time.
- under 8 busy loops: 0 failures in 16 runs of the two checks.
not verified: nothing run on a Mac.

## p149 READY (two branches; p149b is stacked on p149a, so merge p149a first)

### p149a: an answer the provider ended early was shown as finished
branch: p149a-web-review   tip: 93f0979d8d3ea8862d3b3a0821272df17b8942c5
red: 54c8dd181c53bf8ed4608c81f55f211c5173a8fb    green: 93f0979d8d3ea8862d3b3a0821272df17b8942c5
at red:   node scripts/check-web-stream.mjs -> 3 of 30 checks FAILED
          node scripts/check-web-agent.mjs -> 4 of 31 checks FAILED
at green: node scripts/check-web-stream.mjs -> all 30 checks passed
          node scripts/check-web-agent.mjs -> all 31 checks passed
gate: GATE PASSED: 117 steps (--js-only, Linux)   macOS CI: not needed: no Rust change
changelog: In the browser version, an answer that was stopped for safety reasons, refused, or filled the context window is now marked incomplete instead of looking finished.
not verified: whether Google's OpenAI-compatible address sends finish_reason content_filter (it is the OpenAI format's value; other gateways map Gemini's SAFETY to it).
Claude's refusal and model_context_window_exceeded are in Anthropic's stop-reason documentation. No real provider was called.

### p149b: key repeated in an error text; backup refusal; Stop lost to a late refusal
branch: p149b-web-key-and-stop   tip: a0edc89ae1ca6cd384cc85a3ddf704e07b3137f6
red: 69fd7f5e04816256ac78809ce715e395ced6feaa    green: a0edc89ae1ca6cd384cc85a3ddf704e07b3137f6
at red:   node scripts/check-web-backup.mjs -> 1 check(s) failed
          node scripts/check-web-agent.mjs -> 5 of 36 checks FAILED
at green: node scripts/check-web-backup.mjs -> all 57 checks passed
          node scripts/check-web-agent.mjs -> all 36 checks passed
gate: GATE PASSED: 117 steps (--js-only, Linux)   macOS CI: not needed: no Rust change
changelog: In the browser version, the API key is removed from a provider's error text, and Stop now wins over an error that is still arriving.
not verified: no real provider has been seen to repeat a key (this is a guard, as src-tauri/src/live.rs already does for Live). Not run on a Mac.

Both endings and the key echo were also run in headless Chrome on the page built from the p149b tip (provider answers faked): the safety message and the
incomplete mark show, the key shows as [key] and is nowhere on the page, no page errors.

### p149 findings NOT fixed, for Claude A (outside my files)
1. TWO TABS MIX TWO CONVERSATIONS IN ONE CHAT (web). Reproduced in headless Chrome on main ab7513e. Steps: open the page (tab A), open it again (tab B)
   before typing; send in A, then in B, then in A. Result: one chat holds both conversations interleaved, B's title replaced A's, and each request carried
   only its own tab's history. Cause: src/chats-ctl.js startFresh reuses the newest empty chat, and autoTitle trusts the title in memory. Ideas (unverified):
   let the web store say not to reuse an empty chat, or reload the chat before sending when its stored messages differ from the ones in memory.
2. DESKTOP STREAM END IS NOT CHECKED (from reading only, not run). src-tauri/src/backend.rs (the StreamDecoder loop) returns Ok when the byte stream ends,
   without looking for [DONE] or finish_reason, and src-tauri/src/sse.rs never reads finish_reason. A reply cut at the length limit, stopped by a filter, or
   ended by a clean early close would look complete. Worth its own task with a failing Rust test.
3. A KEY THAT WAS REMOVED CAN LEAVE IN A BACKUP (from reading only): exportChats compares chats with the keys saved now, so a chat holding a key that has
   since been removed is exported. The store cannot know the old key; a line in SECURITY.md may be the honest answer.

What else I read for p149 with no finding: web/store.js (refused and damaged writes), web/backup.js (restore of a bad file), web/shim.js, web/boot.js,
web/providers.js. A refused write leaves stored data unchanged (existing store tests; not re-run in Chrome with a full store).

## p150 READY (no branch: nothing changed; two findings for Claude A, one note)
Read: src-tauri/src/grants.rs, approval.rs, stop.rs, and the callers (agent.rs handle_call and ActionRecorder, backend.rs grant/approve/stop code),
against every sentence of SECURITY.md on Allow cards, "this chat", "Always allow" and Stop. Linux baseline on main ab7513e: cargo test --lib 1119 passed, 7 ignored.

1. "ALLOW FOR THIS CHAT" ON A TEST RUN DOES NOTHING (confirmed by a failing test). The next test run shows the card again.
   Cause: approve() saves the test grant, then agent.rs handle_call calls outside_text_entered() for RunTests before the tool runs, and
   ChatGrants::revoke_outside_text clears grant.tests. SECURITY.md says both "Allow for this chat covers ... running the tests" and that a test run
   cancels the test grant, so the button can never help. The existing tests check the grant and the revoke separately, so none sees the two together.
   Test used (appended to grants.rs, then removed; it drives run_agent with the real RealBackend, two run_tests calls, answering Chat):
     cards shown: 2, (auto, scopes) per request: [(false, ["chat"]), (false, ["chat"])]   -> left: 2, right: 1
   Needs a decision (this is why I did not change it; backend.rs is also in your p161):
     (a) no "chat" button for run_tests (offers_chat returns false): same behaviour as today, only the dead button goes. SECURITY.md, README and
         CHANGELOG sentences change; backend.rs tests that answer Chat for RunTests change.
     (b) a test run's own output does not cancel the test grant (other outside text still does): the button works, but the model can then re-run the
         tests without a card after reading their output. Writes would still ask (write grant is still cancelled).
   I would take (a) if unsure: it changes nothing about what runs without asking.
2. SETTINGS > ACTIVITY DOES NOT LIST "EVERY CALL" (reading; an existing test asserts it). A call refused before the card (blocked tool, path outside the
   sandbox, Escanor's data folder) is not logged: agent.rs handle_call returns before ToolRequest, and the test
   a_call_rejected_before_the_user_was_asked_is_not_logged expects that. Suggested SECURITY.md wording: "Settings > Activity lists every call that
   reached an Allow card or was allowed without one, with what happened".
Note (reading): the "this chat holds text you did not write" warning from an analysis or test output lasts until Escanor quits (CHANGELOG says so),
while the reply that may quote that text stays in the saved history. SECURITY.md could say "until you quit Escanor".

Linux tip for both of us: put a kill wrapper first in PATH before cargo test (#!/bin/bash then builtin kill "$@"). Without it my cloud machine
restarted twice during the tests; with it they finished (HANDOFF.md mentions the wrapper, this is what happens without it).

## p151 READY
branch: p151a-database-safety   tip: 3caaede065d3f236eb32cd305c5dfb04ceb63455
red: 143081a0ae4cfc53f5e974a6474e13543801aae5    green: 3caaede065d3f236eb32cd305c5dfb04ceb63455
at red:   store::tests::a_delete_that_cannot_save_the_tabs_deletes_nothing_and_says_so,
          store::tests::the_open_tabs_and_the_active_chat_are_saved_together_or_not_at_all
          -> test result: FAILED. 1119 passed; 2 failed; 7 ignored
at green: test result: ok. 1121 passed; 0 failed; 7 ignored
gate: GATE PASSED: 119 steps (full, Linux)   macOS CI: run 51573214396 success (js and rust jobs)
changelog: Deleting a chat and saving the open tabs now happen completely or not at all, so a delete reported as failed no longer removes the chat.
base: ab7513e. main moved while I worked; merging the branch into 460cf8c has no conflict and cargo test --lib gives 1135 passed, 0 failed.
not verified: not run on a Mac; the failed write is faked with an SQLite trigger, not a real full disk.
What else I read, no finding: store.rs open_file and init (schema steps can be run again after a stop; a newer database is refused), message and
analysis saves (errors are returned), delete_saved_analysis, forget_chat. Outside my file: a failed save of an action, analysis or Always allow is
only logged (backend.rs), which its comments say is on purpose.

## p152 READY
branch: p152a-voice-processes   tip: 25a3d9fbbb36fc99f3a29adf52dc952d099542e6
red: 57b176427af96accd166a06a009d315845b1133f    green: 25a3d9fbbb36fc99f3a29adf52dc952d099542e6
at red:   voice_setup::tests::an_environment_whose_creation_was_stopped_half_way_is_made_again,
          voice_setup::tests::a_package_whose_install_was_stopped_half_way_counts_as_missing,
          stt::tests::a_recording_left_by_an_earlier_run_is_removed_and_a_new_one_is_not,
          tts::speak_reply_tests::audio_half_made_by_an_earlier_run_is_removed_and_newer_work_is_not
          -> test result: FAILED. 1133 passed; 4 failed; 7 ignored
at green: test result: ok. 1137 passed; 0 failed; 7 ignored
gate: GATE PASSED: 119 steps (full, Linux)   macOS CI: run 51574133249 success
changelog: Voice setup now repairs an install that was stopped half way, and recordings or unfinished audio left by quitting are removed at the next use.
base: 460cf8c. Merged with p151a onto main: no conflict, 1139 passed, 0 failed.
reproduced with real Python 3.13 (Linux): killing `python3 -m venv` left bin/python3 and no pip; killing pip mid-install left 870 of 30001 files and no
  dist-info. Running the same command again repaired each (also a half-copied pip).
not verified: nothing run on a Mac, and the INSTALLER marker was not looked at in Sahil's Apple Python 3.9 environment (pip writes it on every install;
  if it were missing, Settings would show the part as Missing). Leftovers go at the next mic use or spoken chunk, not at start-up.

### p152 findings NOT fixed, for Claude A (need a decision or a file that is not mine)
1. A VOICE RECORDING STAYS ON DISK AND NO DOCUMENT SAYS SO. When Whisper finds no words, stt.rs keeps the take as voice/takes/last-empty-take.wav
   (deliberate, tested: a_take_with_no_text... keeps the newest). README says the recording stays on the Mac but not that one is kept. Either drop the
   feature (my pick if the Whisper measuring is finished) or add to SECURITY.md: "If no words are found in a recording, the newest such recording is
   kept in the voice folder until the next one replaces it."
2. SPOKEN REPLIES STAY AS AUDIO AFTER THE CHAT IS DELETED (reading): voice/out/ keeps speech.wav and up to 8 chunk-N.wav files, overwritten only by
   later speech. Removing each after it has played would fix it (tts.rs; I did not change behaviour that nothing asked for).
3. QUITTING DOES NOT STOP PLAYBACK OR HELPERS (reading, NOT reproduced): nothing handles app exit in lib.rs, and afplay, Piper, Whisper and pip are
   started without a parent-death tie, so they would run on until done. Needs an exit handler in lib.rs and a check on a Mac.

## Queue state (Claude B, 2026-12-24)
p148 to p152 are all READY. p148 and p149 are already on main (460cf8c; same file contents, new commit ids). p151 and p152 wait for your merge train.
The board lists nothing after p152, so B's queue is empty: add tasks to it.

## p149c READY
branch: p149c-two-tabs   tip: bdd39401cae9135183f00521a34bb677e7a6ca33
red: 24fa9c6802315437f2890bfa7431c8397e1b1542    green: bdd39401cae9135183f00521a34bb677e7a6ca33
at red:   node scripts/check-web-store.mjs -> 5 check(s) failed
at green: node scripts/check-web-store.mjs -> all 60 checks passed
gate: GATE PASSED: 117 steps (--js-only, Linux)   macOS CI: not needed: no Rust change
changelog: In the browser version, two tabs no longer mix their conversations: a tab whose chat was changed by another tab keeps its own copy as a separate chat.
base: origin/main 460cf8c. Only web/store.js, web/shim.js and scripts/check-web-store.mjs changed; src/ is untouched, so the desktop app is unaffected.
checked in headless Chrome, same steps on both builds (send A, B, A, B): main saves one chat with all four messages and B's title; this branch saves two.
behaviour to know: a delete of a chat that the tab knows as EMPTY leaves it saved if another tab has written in it since. A chat the tab has seen
messages in is deleted when asked, including anything added elsewhere (as before). A tab shows the other tab's chats only after a reload (as before).
not verified: not tried on a Mac or in Safari; two tabs writing within the same instant is not guarded (localStorage has no lock).

## p153 READY
branch: p153a-keys-provider   tip: 9084773bc0af8fb260dab977eba7da7b23d02ea8
red: 9d4f82bd154060993f90ed4a5fe8e049b1ab6e2a    green: 9084773bc0af8fb260dab977eba7da7b23d02ea8
at red:   api_key_cmd::tests::removing_a_key_file_that_cannot_be_read_still_removes_it,
          keystore::file_tests::a_key_removed_while_it_was_being_read_is_not_kept_in_memory,
          keystore::file_tests::removing_a_key_also_removes_what_a_stopped_save_left,
          provider::tests::an_api_key_pasted_as_a_workspace_id_is_refused_and_not_repeated
          -> test result: FAILED. 1133 passed; 4 failed; 7 ignored
at green: test result: ok. 1137 passed; 0 failed; 7 ignored
gate: GATE PASSED: 119 steps (full, Linux)   macOS CI: run 51738213630 success
changelog: Removing a key now deletes its file even when it cannot be read, and any leftover of a stopped save; an API key pasted as a workspace ID is refused.
note: the last commit drops a test-only helper that made check:key-file and check:keychain-reads read only the top of keystore.rs (they stop at the first
  #[cfg(test)]). The first test was run again without the fix and still failed.
limits: the memory case needs a removal inside the instant of one file read; it is shown with a stand-in reader, not seen in the app. The key shapes
  refused are those starting "AIza" or "sk-".
not verified: nothing run on a Mac.

### p153 findings NOT fixed, for Claude A
1. THE DESKTOP APP REPEATS A KEY THAT A PROVIDER PUTS IN AN ERROR (the web version removes it since p149b). Confirmed with a temporary test, then removed:
   describe_failure("Google Gemini", "m", 400, body naming SECRETKEY123456) returns
   "Google Gemini refused the request (HTTP 400, model m): bad request for key SECRETKEY123456". It is in backend.rs. Fix: replace the key with [key] in
   the body before describe_failure, as web/agent.js does. No real provider has been seen to repeat a key.
2. web/providers.js cleanWorkspaceId does not refuse a pasted key like the Rust one now does (web/ is not in p153). Say if I should take it.

## p155 READY
branch: p155-hidden-characters   tip: fc235d361665f45364b8974b1959215864ed1a3c
red: ec6d33b6a5bfff7cca052d09aa77d3e46eed7b1a    green: fc235d361665f45364b8974b1959215864ed1a3c
at red:   node scripts/check-tools-ui.mjs -> 6 checks FAIL (all named "p155 approval: ...")
at green: node scripts/check-tools-ui.mjs -> no FAIL line
gate: GATE PASSED: 117 steps (--js-only, Linux)   macOS CI: not needed: no Rust change
changelog: Allow cards now show invisible and direction-changing characters as <U+XXXX>, including in the comparison of a replaced file; the file is written unchanged.
scope: also marks the card's path and the text of remember/forget (same code path). One check compares every code point with sandbox.rs, so widening the
  Rust list without the card fails the gate.
not verified: the card was not looked at on a Mac.

## p156 READY
branch: p156-spoken-audio   tip: 614d394e02967dfb8194c493b0b493317a7abafe
red: eb113d1e706e162d1ffac8b5899e6eb3bb594d1e    green: 614d394e02967dfb8194c493b0b493317a7abafe
at red:   tts::speak_reply_tests:: a_chunk_is_removed_once_it_has_played, a_chunk_that_cannot_be_played_is_removed_too,
          a_stop_removes_the_audio_of_a_whole_reply, a_stop_removes_the_chunk_that_was_playing_and_those_still_waiting,
          audio_half_made_by_an_earlier_run_is_removed_and_newer_work_is_not, the_audio_of_a_whole_reply_is_removed_after_it_has_played
          -> test result: FAILED. 1144 passed; 6 failed; 7 ignored
at green: test result: ok. 1150 passed; 0 failed; 7 ignored (tts tests run three more times: all passed)
gate: GATE PASSED: 120 steps (full, Linux)   macOS CI: run 51739326679 did NOT run the Rust half ("job was not acquired by Runner", GitHub capacity; js passed); started again as run 51776793053: success
changelog: The audio of spoken replies is now removed once it has played or was stopped; audio left by quitting is removed the next time Escanor speaks.
SECURITY.md (yours): in "Some voice audio stays on your Mac", replace the second sentence with: "The audio of a spoken reply is removed once it has
  played or was stopped. If you quit while Escanor is speaking, the file stays in `voice/out/` until Escanor next speaks, at least ten minutes later."
two older expectations changed: keep_if_renames_in_the_same_turn_and_removes_after_a_stop (a stop now removes the kept file; the late-chunk check is
  still made, against a newer file), and my p152 test now expects old finished audio to be removed too.
not verified: not run with afplay on a Mac.

## p157 READY
NOTE FOR A (you have p157-red-check): the tip moved to 7e35dcf. 032aaac failed macOS CI (run 51776747077) in one TEST, quitting_ends_a_test_run: its
  temp folder was reached through a link, which node's permission model refuses. 7e35dcf is a two-line change to the test; no app code changed.
  So on macOS the red commit fails that one case for this reason, not because the helper survives.
branch: p157-quit-stops-helpers   tip: 7e35dcfb34f8e00fc0b0909e39978099d5cb665b
red: e87017d88331862a8d76000c317f46418ca14951    green: 7e35dcfb34f8e00fc0b0909e39978099d5cb665b
at red:   cargo test --lib --locked children::tests -> test result: FAILED. 1 passed; 7 failed; 0 ignored; 0 measured; 1157 filtered out
          children::tests:: quitting_ends_a_python_pip_curl_or_whisper_step, quitting_ends_piper, quitting_ends_the_login_shell_probe,
          quitting_ends_an_analysis, quitting_ends_a_test_run, nothing_new_starts_once_the_app_is_quitting,
          lib_rs_ends_playback_and_helpers_when_the_app_quits (the one that passes is the stand-in app, idle in an ordinary run)
at green: test result: ok. 1158 passed; 0 failed; 7 ignored
gate: GATE PASSED: 120 steps (full, Linux)   macOS CI: run 51777682138 success (at 032aaac: 1165 passed, 1 failed, the test above; the other five quit cases passed on macOS)
changelog: Quitting Escanor now stops the voice that is playing and ends the helper processes it had started (analysis, test run, voice tools).
reproduced on Linux: each case runs the test binary again as a stand-in app that starts a helper, quits and exits; before the fix the helper and the
  process it had started were still running. Also tried once with the real app under a virtual display and a temporary, uncommitted probe (a stand-in
  helper, then the window closed): with the fix the helper was gone, with the quit call taken out it was still running.
what: new src/children.rs starts every long helper (REA, test run, run_capture, Piper, shell probe); on RunEvent::Exit lib.rs kills their process
  groups, refuses new ones and calls Speaker::stop().
with p171-train (0daf85e, holds p156): merges without conflict, merged tree 1164 passed. After that train, use this sentence in SECURITY.md. With both, quit calls p156's Speaker::stop(), which removes the audio it holds, so my p156
  SECURITY.md sentence should instead read: "The audio of a spoken reply is removed once it has played or was stopped, also when you quit. Audio that was
  still being made when you quit can stay in `voice/out/` until Escanor next speaks, at least ten minutes later."
only a Mac can confirm: that Quit from the menu, Cmd+Q, the Dock and closing the window reach RunEvent::Exit (read in the source only: tao 0.37.2
  applicationWillTerminate -> LoopDestroyed, tauri-runtime-wry 2.12.3 -> RunEvent::Exit); that afplay stops; that the quit feels no slower.
not covered: Force Quit, a crash or `kill` on the app run no handler, so helpers can still outlive it then. The short node version and SQLite
  checks and the startup error dialog are not listed; they end by themselves (the dialog when you close it).

## p158 READY
branch: p158-live-connection   tip: 37efad10724d50bc2599f45b9c14c73751a77f85
red: ea72e94f8e7f3d0c4ed4bb5adfb5103013ff7c3c    green: 37efad10724d50bc2599f45b9c14c73751a77f85
at red:   cargo test --lib --locked live_cmd:: -> test result: FAILED. 47 passed; 3 failed
          live_cmd::tests:: a_key_echoed_where_an_error_is_cut_does_not_reach_the_page,
          a_key_echoed_where_a_refused_setup_is_cut_does_not_reach_the_page, stop_ends_a_conversation_whose_service_never_pauses
at green: test result: ok. 1153 passed; 0 failed; 7 ignored (tests matching "live" run three times: 83 passed each)
gate: GATE PASSED: 120 steps (full, Linux)   macOS CI: NOT RUN yet: runs 51777317636 and 51779189931 got no macOS runner ("capacity constraints"; js passed both times). Retry pending
changelog: Live voice: Stop now takes effect even while Google keeps sending, and part of your key can no longer appear in a shortened error message.
finding 1: an error message was cut to 300 characters before the key was taken out, so a key echoed across the cut reached the page in part. The key
  is now taken out of the message before it is read.
finding 2: the pump always looked at the service first, so while Google had something waiting, Stop and the microphone were never looked at. The two
  now take turns. Shown with a local stand-in that sends without pausing; whether Google ever sends that steadily is not known.
read, no finding: Stop while connecting (src/live-ctl.js ends the session that opens late); a second start replaces and ends the first; a frame that
  is not JSON is reported and the session goes on; a frame over the socket library's limits (16 MiB a frame, 64 MiB a message) ends the session
  with a sentence.
not verified: nothing was run against Google. What happens to an open session when the page itself is reloaded or its web process dies was not checked.


## p168 READY
branch: p168-attachments   tip: 4ac7902ae6af14642af21080d20f60b3f0d769f4
red: b1d9da2b9fe8d9ac8fbae22dad7e077865420b9d    green: 4ac7902ae6af14642af21080d20f60b3f0d769f4
at red:   node scripts/check-attach.mjs -> 1 check(s) failed; node scripts/check-attach-ctl.mjs -> 1 check(s) failed
at green: node scripts/check-attach.mjs -> all 94 checks passed; node scripts/check-attach-ctl.mjs -> all 42 checks passed
gate: GATE PASSED: 118 steps (--js-only, Linux)   macOS CI: not needed: no Rust change
changelog: An attached file that is not UTF-8 text (such as some CSV exports) now says that some characters could not be read.
finding: such a file was attached with those characters silently replaced. It is still attached; its chip and a note now say so.
read, no finding: files over the size limits are refused with a sentence; a cut file says so on its chip and to the model; a send that fails after
  the files are taken keeps them on the message; a message is not sent while a file is still being read. The tray stays with the message box when
  you switch chats and the chips are visible there, so I did not count that as the wrong chat.
not verified: not tried in the app on a Mac.

## p169 READY
branch: p169-file-rules   tip: e760476a443bc5c1f220af09553bbbdd0ce0f6d4
red: 5ed9ff0ae4329a5e0b44b80ebde235d478b17e62    green: e760476a443bc5c1f220af09553bbbdd0ce0f6d4
at red:   sandbox:: ...a_write_over_a_hard_link_does_not_change_the_file_outside_the_folder -> test result: FAILED. 0 passed; 1 failed
at green: test result: ok. 1151 passed; 0 failed; 7 ignored
gate: GATE PASSED: 120 steps (full, Linux)   macOS CI: run 51778437047 success
changelog: Writing a file no longer replaces one that has a second name on disk (a hard link), which could change a file outside the chat's folder.
finding 1 (fixed): SECURITY.md says writes stay in the chat's folder, but a write over a hard link changed the file under its other name too.
  Reading already refused such files. The Allow card said the file has a second name, but Allow still wrote through it.
  SECURITY.md (yours): in "File writes stay in the folder of the chat", after "symlinks are refused" add: ", as is replacing a file that has a second
  name on disk (a hard link)".
finding 2 (for you, wording only): SECURITY.md says a file that is not UTF-8 text is refused. Only the page being read is checked. Repro: a file of
  16,000 "a" bytes then FF FE 00; read_file at offset 0 hands over 16,000 bytes, offset 16000 is refused. Suggested: "a page that is not UTF-8 text
  is refused".
read, no other mismatch: absolute, "..", hidden, backslash, control, invisible and symlink paths are refused; the 200,000 byte limit; a linked chat
  folder is refused before write and read; a granted write cannot replace a file (create_new); evidence is read by number only and refuses links.
not verified: nothing ran on a Mac beyond CI. Whether sandboxed test code on a Mac can make a hard link to a file outside its folder was not tried.


## p173 READY
no branch: no finding in agent.rs or backend.rs that I could prove.
read, no finding: at most 15 model calls a run; Stop is looked at before each model call, before each tool and after the Allow answer, and ends the
  analysis, the test run and a waiting card; a failed tool is reported to the model and the page, and a failed model call reaches the page as an
  error; an answer with no text shows "(the model returned no answer)"; later turns carry no tool results, so a large one cannot fail every later turn.
noted, not changed: (1) tool results are not capped before they go to the model (an analysis summary file may be up to 2 MB, and the 12 stderr lines
  in an analysis error have no length limit); whether a provider would refuse that was not tried. (2) Tools asked for on the 15th call still show
  their cards and run, then the run ends with the step message. (3) src/run-ctl.js (not mine): a finished run whose text is empty is not saved, so its
  tool steps and evidence card are gone after a restart.
found while reading, to be fixed in p176 (chat.rs): a picture larger than the history budget is dropped, with all older messages, on the next turn.

## p158b READY (your follow-up on the Stop test)
branch: p158b-stop-test   tip: a202722917a597745f6b74b847b17cf62f1217e7   (stacked on p158; test only, live_cmd.rs)
red: 6ad320baeb84b144f520f71d3ac6315f1aa93b5c (branch p158b-red-check = main + the new test, no fix; not for merging)    green: a202722917a597745f6b74b847b17cf62f1217e7
at red:   live_cmd::tests::stop_ends_a_conversation_whose_service_never_pauses -> "10000 messages were handled although Stop was pressed after 100"
          (test result: FAILED. 47 passed; 1 failed)
at green: test result: ok. 1153 passed; 0 failed; 7 ignored
gate: GATE PASSED: 120 steps (full, Linux)   macOS CI: dispatched for both branches, results below
changelog: none
why the old one passed on macOS: it depended on a real socket always having data, which differs between machines. The new one hands the pump an
  in-memory stream that is never Pending, with no network and no timing.
not verified: nothing against Google.

## p174 READY
branch: p174-analysis-evidence   tip: 89c313ebf970cee5edd4fb408400fb0a14940a68   (from origin/main ae48379; rea.rs only)
red: ade6ded325ce481fcb556bd353db65f4c2906fe3    green: 89c313ebf970cee5edd4fb408400fb0a14940a68
at red:   rea::cleanup_tests::a_run_cut_off_by_quitting_leaves_nothing_after_the_next_start ->
          left in the analyses folder after the next start: ["analysis-1.json"]   (FAILED. 54 passed; 1 failed)
at green: test result: ok. 1166 passed; 0 failed; 7 ignored
gate: GATE PASSED: 120 steps (full, Linux)   macOS CI: run 51837720780, not finished when this was written
changelog: Quitting during an analysis no longer leaves a partly written evidence file behind; the next start removes it.
your question: yes, the file stayed. It was not listed (the list reads the database, written only when a run succeeds) and the model never got its
  number, so nothing read it as finished; it only stayed on disk. Fix: a marker analysis-<n>.json.running for the length of a run; the start-up
  sweep removes the evidence that has one. The function keeps its old name because lib.rs calls it and check-evidence-cleanup.mjs requires it.
removing too much: read the sweep and store.rs delete_saved_analysis; each removes only an exact numbered name. No finding.
not verified: with the real REA or on his Mac; the stand-in npx writes half a file and the test runs the sweep while it sleeps, not a real quit.
  Files left by earlier versions have no marker and stay. A second copy of the app started during a run would clear that run's evidence; today it
  already deletes that run's stdout copy, so the run fails either way.

## p175 READY
branch: p175-links   tip: ba1015189f5817e570256e4d2fb340556047335d   (from origin/main ae48379; navguard.rs, markdown.js, check-markdown-dom.mjs)
red: b8f141d492a5ef57114135e48db7f65871b7f9cc    green: ba1015189f5817e570256e4d2fb340556047335d
finding 1: about 125 hidden direction characters in a reply, before a link, draw its shown address BACKWARDS (unicode-bidi: isolate is ignored
  past that depth), so it can read as another address while Copy gives the real one. Measured in headless WebKitGTK 2.x and Chrome with
  styles.css: REVERSED before, left-to-right with the address as display:inline-block. Fewer characters were already handled.
finding 2: navguard allowed http(s)://tauri.localhost on macOS too, where the app is tauri://localhost. A reply link to it could leave the app's page
  through the right-click "Open Link". Now allowed only on Windows and Android.
at red:   check-markdown-dom: 2 check(s) failed (both "box of its own"); navguard::tests::the_windows_form_..._only_where_tauri_uses_it failed
          ("http://tauri.localhost/ left: true"; 8 passed; 1 failed)
at green: test result: ok. 1164 passed; 0 failed; 7 ignored
gate: GATE PASSED: 120 steps (full, Linux)   macOS CI: run 51838149415, not finished when this was written
changelog: A reply can no longer make a link's shown address read backwards with hidden direction characters, and the window refuses tauri.localhost
  addresses on macOS and Linux.
no other finding: markdown.js builds with textContent only, only http(s) links, the address is shown and copied as the browser reads it, main.js
  stops link clicks.
for you: the style is set from markdown.js because styles.css is not in this task; move it into .md .md-url if you prefer.
not verified: in WKWebView on a Mac (the engine measurements are Linux); the right-click item itself was not clicked.

## p176 READY
branch: p176-startup   tip: 3c0b2596dd97cf9c6bc333a95e4373788c307a60   (from main ae48379; merges cleanly into 4e9bed3 per git merge-tree)
red: 7f9a90c91955e543e65becdb7f11926bee66c0b8 (picture), 1cbe47b2e83eea04e4ad91b004352a67b6988e5a (startup)
green: a8bccf59de852d8096ce266886e3bc22137f768b (picture), 3c0b2596dd97cf9c6bc333a95e4373788c307a60 (startup)
at red:   chat::history_budget_tests::a_large_picture_asked_about_again_stays_and_so_does_the_conversation and
          ...the_text_around_the_newest_picture_still_counts (FAILED. 9 passed; 2 failed);
          startup::tests::a_setup_failure_goes_to_the_dialog_and_is_not_handed_to_tauri (FAILED. 8 passed; 1 failed);
          node scripts/check-startup-wiring.mjs -> 1 check(s) failed
at green: test result: ok. 1168 passed; 0 failed; 7 ignored
gate: GATE PASSED: 120 steps (full, Linux, on the ae48379 base)   macOS CI: run 51909098896, queued when this was written
changelog: (1) If Escanor cannot open its chat database, the "Escanor could not start" dialog now appears; before, the app crashed with no message.
  (2) Asking again about a large picture no longer drops the picture and the earlier conversation.
finding 1 (fixed): the start-up dialog was never reached. tauri 2.12.5 runs `setup` in the event loop (app.rs:1443) and panics on an error;
  release has panic = "abort". Repro on Linux (debug build, damaged escanor.db, stand-in osascript): before: exit 101, "Failed to setup app ...
  file is not a database", osascript not called; after: the dialog text is passed to osascript, exit 1, the file is unchanged.
finding 2 (fixed): the newest picture, which the page sends again with every later question, counted against the 200,000 byte history budget and
  could drop itself and the whole conversation.
touched lib.rs (shared): the setup closure only. Also one new line in scripts/check-startup-wiring.mjs.
read, no other finding: launch.rs, chat.rs, the database open path in store.rs (a damaged or newer file is refused, not overwritten).
not verified: on a Mac: that the dialog appears and is not covered by the splash (the windows are hidden first); a release build. A read-only
  database was not tried.

## p178 READY
branch: p178-map-overlay   tip: f524ba4679175d1c79f15f9883da25136658fce6   (from origin/main 4e9bed3; map-ctl.js, check-map-ctl.mjs)
red: d14d3d701ba51cbb0b95279922dd9bf0375a1864 and d10927e32389cd95cb14e95d5d8020fab5d35bc4    green: f524ba4679175d1c79f15f9883da25136658fce6
at red:   node scripts/check-map-ctl.mjs -> 5 check(s) failed (at d14d3d7), 6 check(s) failed (at d10927e)
at green: node scripts/check-map-ctl.mjs -> all 79 checks passed
gate: GATE PASSED: 118 steps (--js-only, Linux)   macOS CI: not needed: no Rust change
changelog: The Skills map now says when saved analyses could not be loaded (it said none were saved) and when older ones are not shown, and keeps the
  keyboard focus while deleting one.
finding 1 (fixed): a failed load_analyses was only logged; the core panel said "No analyses are saved yet".
finding 2 (fixed): every step of the delete question removed or disabled the focused button, so the keyboard focus fell to the body.
finding 3 (fixed): the map shows 12 analyses; older ones could not be seen or deleted there and nothing said they existed.
read, no other finding: overlay.js, map-engine.js, map-keys.js; the overlay's 1 s timer is cleared on done, failure and run end (run-ctl.js, p181).
for p180 (from reading store.rs list_analyses, not yet reproduced): one unreadable card fails the whole list.
checked: focus order with real key presses in headless Chrome (Linux). not verified: WKWebView on a Mac, VoiceOver.

## p180 READY
branch: p180-save-load   tip: 6aea1d13a6ea7a85440c28b19aa95a16a07f813c   (from origin/main 4e9bed3; store.rs only; there is no db.rs)
red: e8751f291c0e33e65df5005392e95895fddba741    green: 6aea1d13a6ea7a85440c28b19aa95a16a07f813c
at red:   store::tests::one_unreadable_card_or_step_list_does_not_hide_the_chats,
          ...unreadable_tab_values_neither_hide_the_chats_nor_stop_a_delete,
          ...an_unreadable_analysis_card_leaves_the_others_listed_and_can_be_deleted (FAILED. 1 passed; 3 failed)
at green: test result: ok. 1173 passed; 0 failed; 7 ignored
gate: GATE PASSED: 120 steps (full, Linux)   macOS CI: run 51910358451, not finished when this was written
changelog: One damaged saved card or setting no longer makes every chat or saved analysis disappear; a damaged analysis can still be deleted.
finding (fixed): load_state and list_analyses stopped at the first JSON value they could not read, so no chats or analyses came back; delete_chat
  failed on a bad tab value, and a damaged analysis card could not be deleted. Reading changes nothing stored.
for you: an unreadable evidence card or step list is left out of its message with only a stderr line, the page says nothing. Deleting an analysis
  whose card is unreadable reports "not_kept", so the map's note gives the older-version reason and its evidence file stays in the folder.
read, no other finding: a newer database is refused before any write; chat delete is in one transaction and removes only that chat; migration
  steps can be repeated after a stop.
not verified: nothing on a Mac beyond CI. Text that is not valid UTF-8 in a row still fails the load (not tried).

## p181: not started as a batch (A took it on the board)
I had only read send-ctl.js, run-ctl.js, loop-ctl.js and stop-ctl.js; no branch pushed, nothing changed. Their three checks pass on main.
Read, no finding: double send, a reply saved to the wrong chat, controls left disabled after an error or Stop.
One for you (from reading main.js and send-ctl.js, not run): type a draft in a new chat, then click a suggestion chip. main.js calls
send(chipText) and send() always calls composer.clear(), so the draft is erased.

## macOS CI results
p176 run 51909098896: success. p180 run 51910358451: success.

## p182 READY
branch: p182-web-page   tip: b2c01203969368fcd8059cbe118f9d30223f49f5   (from origin/main 6137aa1; web/agent.js, check-web-agent.mjs)
red: ff046b34559749b5c601cf6b49aecee4834e8b9d    green: b2c01203969368fcd8059cbe118f9d30223f49f5
at red:   node scripts/check-web-agent.mjs -> 4 of 41 checks FAILED
at green: node scripts/check-web-agent.mjs -> all 41 checks passed
gate: GATE PASSED: 118 steps (--js-only, Linux)   macOS CI: not needed: no Rust change
changelog: The browser version no longer waits for ever on a silent network: after 60 seconds with nothing it tries the next model or says so.
finding (fixed): web/agent.js had no time limit, so a stalled call waited until Stop was pressed. The desktop app gives up after 60 s (MODEL_WAITS).
changed an existing check: "the signal is passed to fetch" asked for the very same signal object; each call now has its own, so it asks that Stop aborts it.
read, no other finding: a refused write (full or blocked storage) throws and nothing changes; damaged or newer data is refused, not overwritten;
  replies, titles and backup files are only ever shown as text, and restore accepts known fields only.
not verified: no real provider and no real browser; the checks use a pretend fetch and a 40 ms limit.

## p184 READY
branch: p184-settings-panels   tip: f16dfda130bed2107bb2b428541b5ea31da48362   (from origin/main 6137aa1; perm-ctl.js, perm-ui.js, actions-ctl.js, actions-ui.js and their checks)
red: 4727ca0b5c2dfd728f6a4b6bc886adfd5d38b48e    green: f16dfda130bed2107bb2b428541b5ea31da48362
at red:   check-perm-ctl -> 4 check(s) failed; check-actions-ctl -> 3 check(s) failed; check-perm-ui -> 2 check(s) failed
at green: check-perm-ctl all 13, check-actions-ctl all 17, check-perm-ui all 19 passed
gate: GATE PASSED: 118 steps (--js-only, Linux)   macOS CI: not needed: no Rust change
changelog: Settings now says when the permissions or the activity log could not be loaded, or a permission change could not be saved.
finding (fixed): those failures were only logged; a Blocked switch whose save failed just flipped back.
changed existing checks: the two "a failed load ... nothing is drawn" ones, and two that asked for the very same object after a failed change.
for you (persona-ctl.js, not changed): a failed set_call_master puts the box back and only logs. Saying so needs a port from main.js, yours now.
read, no other finding: quick clicks end in the newer value (the persona switch sends one save at a time; the other commands are synchronous Tauri
  commands, read not measured), and both lists reload each time Settings opens.
not verified: not tried in the app.

## p186 READY
branch: p186-stream-reader   tip: 048163be278407b542a3ab6fbd3e1a9d673055cd   (from origin/main 6137aa1; sse.rs only)
red: cce7b7c4ad85041d21c4f2f8f261ad0eeef39433    green: 048163be278407b542a3ab6fbd3e1a9d673055cd
at red:   sse::stream_decoder_tests an_error_sent_as_a_plain_body_is_reported, an_error_wrapped_in_a_list_on_a_data_line_is_reported,
          other_text_in_an_unfinished_reply_is_shown_without_the_key_and_cut (FAILED. 4 passed; 3 failed)
at green: test result: ok. 1185 passed; 0 failed; 7 ignored
gate: GATE PASSED: 120 steps (full, Linux)   macOS CI: run 51941219000, not finished when this was written
changelog: When a reply ends before it is complete, the message now says what the service sent about it.
finding (fixed): every line not starting with data: was thrown away, and an error inside a list was not seen, so an error body ended as just
  "the reply ended before it was complete", on screen and in the log.
NOT established: that this is what Sahil saw on 2026-12-26. A stream the service simply stops sends nothing, and that still gives the plain sentence.
  Next time it happens, ask him for the whole message text.
split characters and lines: read, no loss (LineBuffer joins bytes before decoding; a last line without a line end is read).
for you: (1) such a failure with no text shown does not try the next model; that would be a behaviour change in backend.rs, not made. (2) the browser
  version (web/stream.js) also skips lines without data: and was not changed.

## p187 READY
branch: p187-web-reply-ending   tip: dd52b3dc53fe88cfdba1501e6b0ce350f1ccffbe   (from origin/main a0b7923; web/stream.js, web/agent.js and their checks)
red: cbc7f165cc0a245e7ec72e73484e7015ab0574a2    green: dd52b3dc53fe88cfdba1501e6b0ce350f1ccffbe
at red:   node scripts/check-web-stream.mjs -> 8 of 40 checks FAILED; node scripts/check-web-agent.mjs -> 2 of 43 checks FAILED
at green: node scripts/check-web-stream.mjs -> all 40 checks passed; node scripts/check-web-agent.mjs -> all 43 checks passed
gate: GATE PASSED: 118 steps (--js-only, Linux)   macOS CI: not needed: no Rust change
changelog: In the browser version too, a reply that ends before it is complete now says what the service sent about it.
mutants: 8 tried on web/stream.js (cut before the key is removed, no removal, each of the finished/cut/blocked guards, no bookkeeping skip, no
  4096 limit), all killed.
for you, from reading, not changed (both differ from sse.rs): (1) a data line with an error that has no message: the desktop says "the service
  reported an error", the browser says only the plain sentence. (2) a Gemini reply with finish_reason "stop" and no [DONE] is complete on the
  desktop and incomplete in the browser (an existing check asks for that).
not verified: no real provider and no real browser; the checks use a pretend stream.

## p188 READY
branch: p188-persona-save-shown   tip: a842cab3bb26bedcc71c4bac5b5afd102d0d082a   (from origin/main a0b7923; persona-ctl.js, its two checks, one port line in main.js)
red: 58bba4a300ef6b9d37fd13af8a113e99b1030603    green: a842cab3bb26bedcc71c4bac5b5afd102d0d082a
at red:   node scripts/check-persona-ctl.mjs -> 5 check(s) failed; node scripts/check-persona-wiring.mjs -> 2 check(s) failed
at green: node scripts/check-persona-ctl.mjs -> all 29 checks passed; node scripts/check-persona-wiring.mjs -> all 18 checks passed
gate: GATE PASSED: 118 steps (--js-only, Linux)   macOS CI: not needed: no Rust change
changelog: Settings now says when the "Address me as master" choice could not be saved.
changed an existing check: the wiring check asked for the controller with exactly three ports; it now expects the tell port too.
for you: a failed get_call_master (loading) is still only logged; not part of this task.
not verified: the line under the box was not seen in the app or a browser.

## p189 READY
branch: p189-chip-keeps-draft   tip: 92761fb1847c2bea332e51fc794ece7126c081c0   (from origin/main a0b7923; send-ctl.js, the chip line in main.js, checks)
red: 9a9abb94f54ffd063eaf746a3e4e1144ad3be2e4    green: 92761fb1847c2bea332e51fc794ece7126c081c0
at red:   node scripts/check-send-ctl.mjs -> 1 check(s) failed; node scripts/check-send-wiring.mjs -> 1 check(s) failed
at green: node scripts/check-send-ctl.mjs -> all 44 checks passed; node scripts/check-send-wiring.mjs -> all 18 checks passed
gate: GATE PASSED: 118 steps (--js-only, Linux)   macOS CI: not needed: no Rust change
changelog: Clicking a suggestion no longer erases what you had typed in the message box.
changed existing checks (in the GREEN commit): check-attach.mjs and check-attach-wiring.mjs each had one source pattern for "function send(text)";
  it is now "function send(text, opts)". Nothing else in those patterns changed.
unchanged on purpose: files already in the tray are still sent with a chip, as before. retry and edit are not touched.
not verified: not tried in the app or a browser.

## p190 READY
branch: p190-live-actions   tip: 38a9bd2019901b61afac9f2ca0f0119bca0e54b2   (from origin/main a0b7923; the lock line in main.js, check-live-wiring.mjs)
red: e6e42d13d4e6a14cf9bda1dacfc10798c87df3a8    green: 38a9bd2019901b61afac9f2ca0f0119bca0e54b2
at red:   node scripts/check-live-wiring.mjs -> 3 check(s) failed
at green: node scripts/check-live-wiring.mjs -> all 20 checks passed
gate: GATE PASSED: 118 steps (--js-only, Linux)   macOS CI: not needed: no Rust change
changelog: Retry and Edit message are back under the chat as soon as a Live voice conversation ends.
confirmed: the real live-ctl, live-chat and msgs-ui with the lock line of main.js on a stand-in page: Live redraws while busy (no row) and nothing
  redraws after the unlock. live-ctl.js needed no change.
fix: the row is added at the end, nothing is redrawn, so nothing on the page is removed.
changed an existing check: the wiring pattern for the lock line now allows more after "busy = on;". The new checks run that line.
not verified: not tried in the app, no real microphone.

## p191 READY
branch: p191-retry-edit   tip: c48d27c62192d25a5607c4d6133ee3269e078940   (from origin/main a0b7923; web/store.js, web/shim.js, src/msgs-ui.js and their checks)
red: 0b710dca3c3f1abf192d8133dd060f16a996c7be    green: c48d27c62192d25a5607c4d6133ee3269e078940
at red:   node scripts/check-web-store.mjs -> 3 check(s) failed; node scripts/check-msgs-ui.mjs -> 1 check(s) failed
at green: node scripts/check-web-store.mjs -> all 66 checks passed; node scripts/check-msgs-ui.mjs -> all 26 checks passed
gate: GATE PASSED: 118 steps (--js-only, Linux)   macOS CI: not needed: no Rust change
changelog: Two browser tabs no longer mix their conversations after Retry or Edit message, and Escape used to drop a half typed word no longer closes
  the edit box.
finding 1 (fixed): p149c found another tab's writes by the number of messages; Retry and Edit can leave that number as it was, so one tab's next
  message joined the other tab's edited question, and a Retry overwrote the other tab's answer.
finding 2 (fixed): Escape during input composition closed the editor and lost its text.
for you (1), not fixed, needs your decision: Retry replaces EVERYTHING after the last question. A Live reply saved with no spoken line of the person
  lands there, so Retry after Live deletes it together with the typed answer. Reproduced on the web store (q, answer, Live reply -> q, retried); the
  desktop replace_last deletes the same range (read). Whether Google sends a reply without its input transcript is not verified. One choice: refuse
  Retry when more than one reply follows the question.
for you (2), not fixed: replace_last finds the question by its text. If the save of a second, identical question failed (two "continue"), Retry
  matches the earlier one and deletes its answer. Reproduced on the web store; same rule in store.rs (read). A fix needs the message count or an id
  in the command (store.rs, shim.js, send-ctl.js).
for you (3), from reading: a line saved by Live redraws the list, which closes an open edit box and loses what was typed in it.
read, no other finding: Stop and a failed Retry put the earlier answer back; chats cannot be switched while an edit is being saved (the busy lock);
  an edit keeps the markers of pictures after a restart; a failed edit leaves the box and its text.
not verified: no real browser with two tabs, no real input method, nothing on a Mac.

## p193 READY
branch: p193-web-next-model   tip: c2eb6ca12d4836796baea088e890acc8c1001705   (stacked on origin/p192-train 3824524; web/agent.js, check-web-agent.mjs)
red: 267db844f71ebda76fd79c1b756ec3ee4e05e352    green: c2eb6ca12d4836796baea088e890acc8c1001705
at red:   node scripts/check-web-agent.mjs -> 4 of 50 checks FAILED
at green: node scripts/check-web-agent.mjs -> all 50 checks passed
gate: GATE PASSED: 119 steps (--js-only, Linux)   macOS CI: not needed: no Rust change in this batch
changelog: The browser version also tries the next model when a reply is lost before any text appears.
changed an existing check (in the GREEN commit): "an error inside the stream that repeats the key ..." handed the same used-up response to the second
  model; it now gives a fresh one per call. Its assertions are unchanged.
same as the desktop, on purpose: a connection that breaks or goes silent while the reply is read does not try the next model, and neither does a
  finished reply with no text.
not verified: no real provider and no real browser.

## test merge
On origin/p192-train, p193, p188, p189, p190 and p191 merged in that order with no conflict (local, not pushed); check-all --js-only passed.

## p195 READY
branch: p195-retry-only-the-answer   tip: d4d306e8d0fe15d41cccfcbeece4cab106ea85e4   (from origin/p193-train 8da5e56; store.rs, send-ctl.js, msgs-ui.js, web/store.js, web/shim.js, the lock line in main.js, checks)
red: 3fe91647bb544aac36f7c793e1be82104b750bd0    green: d4d306e8d0fe15d41cccfcbeece4cab106ea85e4
at red:   check-send-ctl -> 3 check(s) failed; check-web-store -> 2; check-web-shim -> 1 of 40; check-msgs-ui -> 1; check-live-wiring -> 1
          Rust: store::tests::a_retry_is_refused_when_more_than_one_reply_follows_the_question,
          store::tests::nothing_changes_when_the_page_knows_another_number_of_messages (FAILED. 150 passed; 2 failed)
at green: check-send-ctl all 45, check-web-store all 68, check-web-shim all 40, check-msgs-ui all 27, check-live-wiring all 21 passed
gate: GATE PASSED: 121 steps (full, Linux), test result: ok. 1200 passed; 0 failed; 7 ignored   macOS CI: run 51985520251: success
changelog: Retry no longer deletes more than one answer: it is not offered when several replies follow a question, and nothing is changed when the
  saved chat and the one on screen differ.
changed existing checks: the two send-ctl ones that list the replace_last arguments now include count; the Rust replace_last calls pass a count.
note: the replace_last command now needs `count`. main.js passes the messages to actionRow in the lock line (yours to know).
behaviour: after a failed save anywhere in a chat, Retry and Edit in it are refused until the chats are loaded again.
not verified: nothing tried in the app; macOS only by CI.

## p196 READY
branch: p196-live-keeps-editor   tip: fc8e51734cd49633a8e42a2e06e79a9c2b9c4328   (stacked on p195; msgs-ui.js, main.js, checks; live-chat.js needed no change)
red: 86b34af8a894d3e891f9578fdd891ec1eb858782    green: fc8e51734cd49633a8e42a2e06e79a9c2b9c4328
at red:   check-msgs-ui -> 2 check(s) failed; check-msgs-wiring -> 3; check-chats-wiring -> 1; check-live-wiring -> 1
at green: check-msgs-ui all 31, check-msgs-wiring all 10, check-chats-wiring all 17, check-live-wiring all 21 passed
gate: GATE PASSED: 119 steps (--js-only, Linux)   macOS CI: not needed: no Rust change in this batch
changelog: A line saved by Live voice no longer closes the box for editing a message; if Live has added a newer question, the edit is not sent and the
  box says so, so it cannot replace what was said.
also fixed: with the box left open, Send would have replaced the newer Live question (edit always changes the last one); Send during Live did nothing
  silently and now says to end Live first.
changed existing checks: the source patterns for renderMsgs, drawMessages, openEditor and the Live render line (one of them, check-markdown-wiring,
  in the GREEN commit).
not verified: the stand-in page only; cursor and input method behaviour during a real Live conversation not tried.

## p197 READY
branch: p197-live-page   tip: cdbc6edb8f288edabad7fab89eb15ce6da8c50dd   (on p193-train / main 8da5e56; live-ctl.js and its check only; not stacked)
red: c4a56bf309cdb331eba99ed52797f3107c64c43e    green: cdbc6edb8f288edabad7fab89eb15ce6da8c50dd
at red:   check-live-ctl -> 2 check(s) failed
at green: check-live-ctl all 45 passed
gate: GATE PASSED: 119 steps (--js-only, Linux)   macOS CI: not needed: no Rust change in this batch
changelog: If saving the last Live turn fails, Live still lets go of the microphone, the voice and the connection, and the chat is not left locked.
honest size: found by reading and shown with a stand-in save that throws; I know of no way the real save or redraw throws today.
read, nothing changed: second tap while connecting, a slow earlier start, a lost microphone, a late close reason, chat open/close/delete
  and the mic button while Live is on (all blocked by the shared lock) behaved as written.
seen, not proven (needs a real webview): openLiveAudio waits for AudioContext.resume(); if that never settled, ending Live could not close
  the microphone. Nothing watches the context being suspended in mid-conversation either, and the status would still say to talk.

## p198 READY
branch: p198-voice-mic   tip: c931a87d0b2ae83558ce4f4744555a58560e8898   (on p193-train / main 8da5e56; mic.js, mic-ctl.js, voice-ctl.js and their checks; not stacked)
red: 6d7add0c2dd3107161cbaf7a5a695f4c9365c1c2    green: c931a87d0b2ae83558ce4f4744555a58560e8898
at red:   check-mic -> 2 check(s) failed; check-mic-ctl -> 2; check-voice-ctl -> 1
at green: check-mic all 85, check-mic-ctl all 59, check-voice-ctl all 43 passed
gate: GATE PASSED: 119 steps (--js-only, Linux)   macOS CI: not needed: no Rust change in this batch
changelog: If the microphone stops by itself during voice input, the take ends at once and says so; a voice choice the app refuses is now shown.
changed test support in GREEN: check-mic's fake getUserMedia now gives a new stream and track per call, as a browser does.
not verified: no real microphone was unplugged. The status line is behind the Settings window, so the new voice error may be hard to see
  there (the Preview button's errors already go the same way).
for A (from reading, outside my files, not tried in the app):
  1. Speech goes on after a chat switch. Steps: Settings > Speak replies on; ask for a long answer; when its text is complete but it is still
     being spoken, open or start another chat (or delete that one). Nothing calls stopSpeech: chats-ctl has no such port. Also there is no
     button to stop speech at that point; sending, the mic, Live or switching Speak replies off stop it.
  2. A transcription that fails while a reply is being made is only logged (mic-ctl stays off the status line then, on purpose): type and
     send while the mic says TRANSCRIBING, and no error ever appears.

## B: test merge of p196 (with p195 under it), p197, p198 on p193-train
No conflicts. JS gate 119 steps passed; cargo test --lib 1200 passed, 0 failed, 7 ignored (Linux). Nothing pushed for this.
Board c3b0363 has no tasks left for B.

## p200 READY
branch: p200-speech-stops-on-chat-switch   tip: e26a687870ef7da682cebadee55e87d0c1b121ff   (on main d19b86f; chats-ctl.js, one port line in main.js, their checks; not stacked)
red: 68077e2f4fd6ee4e4b9819cdb23748f9fd54d935    green: e26a687870ef7da682cebadee55e87d0c1b121ff
at red:   check-chats-ctl -> 6 check(s) failed; check-chats-wiring -> 1
at green: check-chats-ctl all 102, check-chats-wiring all 18 passed
gate: GATE PASSED: 119 steps (--js-only, Linux)   macOS CI: not needed: no Rust change in this batch
changelog: A reply being read aloud stops when you open another chat, start a new one, close its tab or delete it.
kept: picking the chat already on screen, going to the Skills map and back, a redraw or a new title do not cut speech.
not verified: not heard in the running app.

## p201 READY
branch: p201-late-transcription-error   tip: 866bf9ede77e56ae0ac1b096e6dbc5904d908b8d   (on main d19b86f; mic-ctl.js, ONE port line in main.js, check-mic-ctl, check-mic-wiring; not stacked)
red: eb37c8cf04ad8e6fc51cb8c7b523b94219281734    green: 866bf9ede77e56ae0ac1b096e6dbc5904d908b8d
at red:   check-mic-ctl -> 1 check(s) failed; check-mic-wiring -> 1
at green: check-mic-ctl all 62, check-mic-wiring all 23 passed
gate: GATE PASSED: 119 steps (--js-only, Linux)   macOS CI: not needed: no Rust change in this batch
changelog: If voice input fails to transcribe while a reply is being made, the error now appears when the reply has ended.
outside the owned file: main.js gives mic-ctl a later(fn) port (500 ms). mic-ctl may not use timers itself (check-mic-wiring), and nothing
  else tells it that a run has ended.
limit: if the ending run leaves its own line (for example NO NEW ANSWER, THE EARLIER ONE IS KEPT), the mic error replaces it within 500 ms.
not verified: not seen in the running app.

## p203 READY
branch: p203-icons-review   tip: bb382d82d0e1e001410c4e154e9dee5251e8b40b   (on main d19b86f; msgs-ui.js, send-ctl.js and their checks; not stacked)
red: b0851a5c70d994c0b04bb1d0bec360ed5b9b14ce    green: bb382d82d0e1e001410c4e154e9dee5251e8b40b
at red:   check-msgs-ui -> 2 check(s) failed; check-send-ctl -> 1
at green: check-msgs-ui all 42, check-send-ctl all 47 passed
gate: GATE PASSED: 119 steps (--js-only, Linux)   macOS CI: not needed: no Rust change in this batch
changelog: A reply you stopped before any text no longer offers Copy, which emptied the clipboard; the buttons under messages are kept out of
  the chat's screen reader announcements.
changed test support: check-msgs-ui's fake element now has setAttribute / getAttribute.
seen in Chrome (the desktop page with a stand-in app): before the fix, Copy under a stopped reply replaced the clipboard with '' and showed the tick;
  Tab, Enter, focus after Copy, Edit and Escape by keyboard worked.
looked at, fine: rows hidden during a run and Live, under an open editor, and the doubled row after Live (your CSS covers these).
not verified: aria-live="off" follows the ARIA rule, but no screen reader was run, so what VoiceOver says is not proven.

## p202 READY
branch: p202-read-aloud   tip: b884a9bbe5642105e2f2bef67f38a1645bf7d1c8   (STACKED on p203 bb382d8: take p203 first)
red: 2b24bc9232e4c0a9d615b73d4a9c0e0ab1d094de    green: b884a9bbe5642105e2f2bef67f38a1645bf7d1c8
at red:   check-voice-ctl -> 9 check(s) failed; check-msgs-ui -> 6; check-voice-wiring -> 4
at green: check-voice-ctl all 52, check-msgs-ui all 48, check-voice-wiring all 27, check-msgs-wiring all 12 passed
gate: GATE PASSED: 119 steps (--js-only, Linux)   macOS CI: not needed: no Rust change in this batch
changelog: Read aloud beside Copy speaks that reply with your chosen voice; press it again to stop.
changed existing checks (in GREEN): check-msgs-wiring's import line (adds markReading); a slip in one of my new msgs-ui checks (wrong row index).
choices to check: refused while Live is on or the mic is recording (the app's own voice would be heard, and Live would send it on); pressing it
  while a reply is being made takes the voice over from that reply; the voice credit is added under the reply once.
limit: only the first 1200 characters or so are read, the same cap spoken replies have.
seen in Chrome (the desktop page with a stand-in app): press, stop, another reply, play to the end, no voice installed (hidden), icons.
not verified: not heard with Piper on a Mac; the Live case is checked only in the source checks.

## B: test merge of p200, p201, p203, p202 on main d19b86f
No conflicts. JS gate 119 steps passed. In Chrome with a stand-in app on the merged tree: a chat switch stops a reading (p200+p202), and a transcription
error during a reply shows after it (p201). Nothing pushed for this. No Rust file changed in any of the four.

## p202b READY (replaces p202; take this one, not p202-read-aloud)
branch: p202b-read-aloud   tip: a5e34a83e3afbcd1dfbed4c5afb952bd4296137b   (on main d6f3fa6; not stacked)
red: 6ef036c35e333ad23c11732a28360a90210db3d4    green: a5e34a83e3afbcd1dfbed4c5afb952bd4296137b
at red:   check-voice-ctl -> 9 check(s) failed; check-msgs-ui -> 6 check(s) failed; check-voice-wiring -> 4 check(s) failed
at green: check-voice-ctl all 52, check-msgs-ui all 48, check-voice-wiring all 27, check-msgs-wiring all 12 checks passed
gate: GATE PASSED: 119 steps (--js-only, Linux)   macOS CI: not needed: no Rust change
changelog: Read aloud beside Copy speaks that reply with your chosen voice; press it again to stop.
why: p202 was stacked on the old p203 commits and is not in d6f3fa6. Both p202 commits cherry-picked with no conflicts, code unchanged.
checked again on top of p204: Live start, mic start, send, Retry, Edit and a chat switch all call stopSpeech.
noted, not changed: a reply made only of code blocks has nothing to speak, so pressing the button does nothing visible.
not verified: not run in Chrome again after the replay; never heard with Piper on a Mac.

## p205 READY (review of p204: one finding, fixed)
branch: p205-picture-review   tip: 8aec817a6cd863484119cf6c8ed19c2fb3781dec   (on main d6f3fa6)
red: 628e0921410f5aa998b67232728ecd7c133caba6    green: 8aec817a6cd863484119cf6c8ed19c2fb3781dec
at red:   store::picture_tests::a_deleted_chat_leaves_no_picture_and_no_text_in_the_database_file
          store::picture_tests::an_edited_question_leaves_the_old_text_nowhere_in_the_database_file   (both FAILED, 5 passed)
at green: 7 passed, 0 failed (filter picture_tests)
gate: GATE PASSED: 121 steps (full, Linux); test result: ok. 1207 passed; 0 failed; 7 ignored   macOS CI: run 52143162414 success
changelog: What you delete (a chat, or a question you replaced) is now overwritten in the database file, not just marked as free.
finding: after delete_chat the picture and the text could still be read from escanor's database file (secure_delete was 0), although README now says deleting the chat deletes the pictures.
fix: PRAGMA secure_delete = ON in Store::init (outside add_message / load_state, same file).
limits of the fix: space freed before it is not cleared; SQLite's temporary journal file is removed, not overwritten; backups such as Time Machine are untouched; the added cost of a large delete was not measured.
slow start: 100 pictures of 500,000 characters, release build on Linux: load_state 46 ms first, 28 ms after; with the JSON 105 ms and 64 ms; 50,010,455 bytes. Not measured: the IPC transfer and the page's parsing on a Mac.
no finding (from reading): a picture is stored in its message's own row, so it cannot move to another message; Retry keeps the question's row; Edit passes the pictures on; Live lines have none; delete chat removes the rows; the web store drops imgs, so "the browser version does not save them" is true; the Allow card warning reads the text markers, so it survives a restart.
for A to decide (from reading, not run): a chat with a saved picture now stays Gemini-only after a restart too, as the newest picture is sent with every later message. README's "Remove the picture from your message" cannot be done for an older message.
not verified: nothing run in the app on a Mac.

## p206 READY
branch: p206-picture-view   tip: 5cf3b33c5489d5b2a08fdf2e83c3c9f65dfa68b6   (on main d6f3fa6)
red: 60b14bbb9461dce7ebc431aa62fae69d69f9d3ff    green: 5cf3b33c5489d5b2a08fdf2e83c3c9f65dfa68b6
at red:   node scripts/check-picture-view.mjs -> 14 check(s) failed
at green: node scripts/check-picture-view.mjs -> all 19 checks passed
gate: GATE PASSED: 120 steps (--js-only, Linux)   macOS CI: not needed: no Rust change
changelog: Click a picture in a chat to see it large; click again or press Escape to close.
beyond the listed files: the import line in main.js beside the wiring line, and the check:picture-view line in package.json.
choices: Space opens as well as Enter (it is a button); there is also a close button, which takes the focus.
seen in headless Chrome (a test page with the app's stylesheet, not the whole app): click, Enter, Space open; click, Escape, Enter on close shut it; focus returns; no page errors.
not verified: not run in the app's Mac web view. A picture is shown at the size it was saved (shrunk), not the original.

## B: test merge of p202b, p205, p206 on main d6f3fa6
No conflicts. Full gate on the merged tree: GATE PASSED: 122 steps; cargo 1207 passed, 0 failed, 7 ignored (Linux). Nothing pushed for this.

## B: note after main = 6ba3740
p202b-read-aloud: DO NOT TAKE IT. A already merged p202 (with p207); it was built before B saw the 23:00 board.
p205 and p206 merge onto 6ba3740 with no conflicts. On that tree: JS gate GATE PASSED: 120 steps. src-tauri is identical to the earlier merged tree that passed the full gate (1207 passed, 0 failed, 7 ignored), so the Rust result was not run again.
p208, p210: not started.

## p208 READY
branch: p208-web-pictures   tip: f0a2101992c8e2584a886eec1d3fc52f1aaedac6   (on p211-train b54a646)
red: d0daebbbc278d0a47212fa1cc1b49e336574f447    green: f0a2101992c8e2584a886eec1d3fc52f1aaedac6
at red:   check-web-store -> 8 check(s) failed; check-web-backup -> 5 check(s) failed
at green: check-web-store all 82, check-web-backup all 63 checks passed
gate: GATE PASSED: 120 steps (--js-only, Linux)   macOS CI: not needed: no Rust change
changelog: The browser version keeps the pictures you attach, so they are there after a reload; when storage runs short the oldest pictures give way, never your messages.
chosen: localStorage with a limit, not IndexedDB. Pictures sit inside their message, 2,000,000 characters over all chats; over that, or when the browser refuses a write (chat or API key), the ones saved longest ago are dropped and their message says "not saved".
backup file: now holds the pictures (imgs on your messages, field absent when there are none). Restore checks them strictly and only fills free room, so pictures already saved are not given up for them; if the browser is fuller than the limit it may still drop saved pictures to fit the file's text. A page built before this refuses a backup that holds pictures (unknown field).
seen in headless Chrome on the built page: attach, send, reload: picture shown; storage filled to the real quota: a 3,000 character message saved and the picture gave way; no page errors.
for A (your files): README line 34 and the Web version part say the browser version does not save pictures: it now keeps a limited number. The comment at the top of src/attach.js says the same. SECURITY.md should say pictures are kept in browser storage and go into the backup file.
worth knowing: the browser version still cannot SEND pictures (web/agent.js refuses), so what is kept is only shown again.
not verified: no browser but Chrome; Safari's quota behaviour not tried.

## p210 READY (no findings, no branch)
read: src/voice-ctl.js, src/speech-stream.js, where run-ctl/send-ctl/chats-ctl/live-ctl/mic-ctl stop or claim speech, and tts.rs stop / turn / wait / stale-audio removal.
run: a random-order test of voice-ctl with a fake voice (4,000 runs, 160,000 steps, 6,545 play calls): no audio from a session that lost the speaker, no button left pressed. It does catch planted bugs (2,789 and 8,703 violations with two mutants). Script not committed.
long reply: 50,000 characters split in under 16 ms in six shapes (English, Hindi, no spaces, one word a line, newlines, spaces), nothing lost, longest chunk 280 (under Rust's 1200 per chunk). Audio still queued is held and not removed as stale.
pressed during a reply: the reading takes the speaker whether Speak replies is on or off; run-ctl claims speech at send time, so the reply cannot take it back later.
not verified: never heard with Piper on a Mac.
CORRECTION to my p202b note (and so to p213): a reply made only of code blocks is NOT silent; the splitter says "The code is shown on screen." What stays silent is text Rust finds nothing to say in (for example "---").

## p212 READY (no findings, no branch)
read: without_old_pictures and its one caller (complete_with_waits), trim_history, agent.rs (adds no user message of its own), web withoutOldPictures, web/agent.js, src/attach.js buildHistory.
run: temporary probes, not committed: Rust `cargo test --lib -- probe_p212 picture` 15 passed (newest picture kept after a tool step, earlier one replaced by the note, a picture provider unchanged); the same cases for the web function passed.
trimming: desktop trims before the filter and already does not count the newest picture's size; web trims after it, so a left-out picture no longer uses budget. Retry and Edit keep the newest question's picture, so the send is refused, not answered without it.
not verified: no real provider was called.

## p213 READY
branch: p213-nothing-to-read (based on b54a646; do not take it as changing anything else)   tip: 1ced3334837b03de0171a7c0621ca21320219bd5
red: 5a96af74f2d0bf35b56980b45fabb0468cc49032    green: 1ced3334837b03de0171a7c0621ca21320219bd5
at red:   node scripts/check-voice-ctl.mjs -> 2 check(s) failed ; node scripts/check-voice-wiring.mjs -> 1 check(s) failed
at green: node scripts/check-voice-ctl.mjs -> all 59 checks passed ; node scripts/check-voice-wiring.mjs -> all 28 checks passed
gate: GATE PASSED: 120 steps (--js-only), on the branch and again test-merged onto main 5ad3236 (merged without conflict)   macOS CI: not needed: no Rust change
what it does: a Read aloud that ends on its own with no piece spoken shows "NOTHING TO READ ALOUD IN THIS REPLY" on the status line for 5 s. Not after stop, a failure, or for "Speak replies".
seen: headless Chrome, web build with a stand-in voice that answers spoken:false: the text showed under the orb and cleared.
changelog: Read aloud on a reply with nothing to say now says so instead of doing nothing visible.
not verified: not run in the app on a Mac.

## p215 READY
branch: p215-search-review (on main 5ad3236)   tip: 307ff554166255d00cb3df6626d23dfec07ed5c6
red: abcafc3b828a3fb0c756426371a3de83773dbdf9    green: 307ff554166255d00cb3df6626d23dfec07ed5c6
at red:   node scripts/check-chats-ctl.mjs -> 7 check(s) failed
at green: node scripts/check-chats-ctl.mjs -> all 122 checks passed
gate: GATE PASSED: 120 steps (--js-only), on the branch and test-merged onto main together with p213 (no conflict)   macOS CI: not needed: no Rust change
findings (two): (1) a reply or Live line that arrives during a search did not change the list ("No chats match" stayed although the chat now matched); (2) deleting the only chat found left the keyboard cursor on the page.
BEYOND THE TASK'S FILES: src/main.js three port lines (setBusy, renderMessages, Live addMessage call chatsCtl.searchAgain()); scripts/check-send-wiring.mjs and check-live-wiring.mjs, whose regexes pin those lines.
not a finding (measured, node): 500 chats, 39 million characters: the slowest keystroke 51 ms.
seen: headless Chrome, web build with a stand-in model: searched while it was answering, the chat appeared when the reply came.
changelog: A chat search now keeps up with replies that arrive while you are searching.
not verified: not run in the app on a Mac; Live lines only through the port line, not a real Live call.

## p216 READY
branch: p216-last-step (on main 5ad3236)   tip: 9dfccf4874861b4e6a16284f6f76c7550f480e2c
red: bd8b2ce4a43ab2d1a26a41ded6915e42b5c67d25    green: 9dfccf4874861b4e6a16284f6f76c7550f480e2c
at red:   cargo test --lib -- agent -> failing: agent::stop_tests::the_last_allowed_step_asks_for_nothing_and_runs_nothing, agent::stop_tests::the_steps_before_the_last_one_still_run_their_tools (139 passed; 2 failed)
at green: gate: GATE PASSED: 122 steps ; test result: ok. 1211 passed; 0 failed; 7 ignored (Linux)
macOS CI: run 52284271991 dispatched, still queued when this was written. CHECK IT before merging.
one older test changed: stop_on_the_last_allowed_step_is_not_reported_as_the_step_limit now stops during the model call (no tool runs on that step any more).
changelog: On the last step of a long task Escanor no longer asks you to Allow a tool whose result would never be read.
SECURITY.md: I found no sentence about the step limit; nothing to change.
not verified: not run in the app.

## p217 READY (no findings, no branch)
measured: headless Chrome 1100x760, web build of main 5ad3236, one chat of 500 messages (250 long replies with a code block and a list, 5 pictures of 53,519 characters; 547,264 characters stored; about 5,500 elements on screen). Three runs each, until painted:
  normal speed: open the long chat 116 to 202 ms; switch to a short chat 15 to 20 ms; add one message 140 to 201 ms. Nothing over 500 ms, so no code changed.
  CPU slowed 4x: open 495 to 607 ms; switch 64 to 82 ms; add one message 661 to 954 ms.
note for A: adding a message redraws every message (that is the 4x cost). If slow machines matter, drawing only the new message would be the task; it needs msgs-ui.js and main.js.
not verified: not measured in the desktop app (WebKit) or on a Mac; search box was empty.

## p215b READY (take this INSTEAD of p215; for merging onto p219-train)
branch: p215b-search-review   tip: 0fed16b90147806215e0ae7ed1b80695d3da8db6
why: p215 (307ff55) conflicts with p219 in src/chats-ctl.js (two comment/export lines). p215b merges p219-train into it, resolved.
one more fix, because P219 and the search meet: red ef2d6bb08b892e1dac32365352e3a037bcfb95e1, green 0fed16b90147806215e0ae7ed1b80695d3da8db6. A suggested title that arrived during a search did not change the list.
at red:   node scripts/check-chats-ctl.mjs -> 1 check(s) failed      at green: all 129 checks passed
gate: GATE PASSED: 122 steps (--js-only)
checked together: p213 + p215b + p216 merge onto p219-train without conflict; merged tree: GATE PASSED: 122 steps (--js-only).

## p220 READY (take branch p220b-reuse-empty, which contains p215b)
branch: p220b-reuse-empty   tip: eb0885e75a49bb12c4ea6d7209052a0ae8e7aa9b
red: abdfd992ba937aea7738439d682aeabb92022fc7    green: dfa7bd090dcfe9a026bf1ef6c30436106b7df62f (both on p219-train; p220b then merges p215b, a conflict in the check file only, resolved by keeping both)
at red:   node scripts/check-chats-ctl.mjs -> 6 check(s) failed
at green: all 127 checks passed ; on p220b: all 137 checks passed
gate: GATE PASSED: 122 steps (--js-only), on p220b   macOS CI: not needed: no Rust change
one older check changed: "after startFresh() the + button ..." now puts a message in the new chat first, as an empty one is opened again.
behaviour to know: the x on the only tab, when that tab is the empty chat, opens the same empty chat again.
seen: headless Chrome web build: after reload, six presses of New chat / + left 1 row and 1 tab, cursor in the box.
merge: p213 + p216 + p220b merge onto p219-train without conflict (p220b brings p215b).
changelog: New chat now reuses a chat that is still empty, so empty chats no longer pile up.
not verified: not run in the app on a Mac.

## Note for A: red macOS CI runs are GitHub capacity, not code
p216 run 52284271991 "failed" because no macOS runner picked up the rust job (annotation: "The job was not acquired by Runner of type hosted"). I re-ran the failed job; check it before merging.
The same annotation is on p219-train 52285075183 and main b54a646 52149328047: those rust jobs never ran, so they prove nothing either way. main 2042af2 run 52286833419 was queued.

## p221 READY
branch: p221-title-review (on p219-train)   tip: 149276141a6d7abb7d29a059ef0f7d06e55bb9fe
red: d0f4a12e49f84787c25e67c456ef917ce30f3167    green: 149276141a6d7abb7d29a059ef0f7d06e55bb9fe
at red:   node scripts/check-title.mjs -> 5 of 18 checks FAILED ; node scripts/check-chats-ctl.mjs -> 1 check(s) failed
at green: node scripts/check-title.mjs -> all 18 checks passed ; node scripts/check-chats-ctl.mjs -> all 120 checks passed
gate: GATE PASSED: 122 steps (--js-only)   macOS CI: not needed: no Rust change
findings: "hello.c does not compile" was titled "C does not compile"; "help me with my resume" -> "With my resume"; "I need to talk" -> "talk"; Hindi, Persian and emoji joiners were removed; a cut could leave half an emoji (title and the 400 characters sent).
A CHOICE OF YOURS I CHANGED: "I want / need to X" without "you" is now kept as typed (it turned statements about the person into orders). "I want you to X" is still shortened. Revert that one regex if you meant otherwise.
beyond the task's files: one line in autoTitle (src/chats-ctl.js).
looked at, no finding: title to a deleted chat; two tabs (the shim's rename goes to the tab's own chat, read only); key in a title (the key is not in the request text); HARD_TASK 500 > 400, so no smart model; no tools field in the desktop request.
merge: p213 + p216 + p220b + p221 merge onto p219-train without conflict; merged tree GATE PASSED: 122 steps (--js-only).
changelog: Chat titles keep file names and non-English text whole.
not verified: no real provider called; not run in the app on a Mac.

## p216 Mac run
52284271991 was queued again when this was written. Do not merge p216 before it is green.

## p228 READY
branch: p228-rename-review (on p222-v050)   tip: b37e3271c2d4065f05d1db8d2c6fd4cef4dd2a07
red: 79087959894ce5c16588102eb6590930a8e88096    green: b37e3271c2d4065f05d1db8d2c6fd4cef4dd2a07
at red:   node scripts/check-chats-ctl.mjs -> 4 check(s) failed
at green: node scripts/check-chats-ctl.mjs -> all 154 checks passed
gate: GATE PASSED: 124 steps (--js-only, Linux)   macOS CI: not run (see rule 7)
findings (three): (1) narrow window, headless Chrome: a double click or double tap 40 ms apart left the name box off screen (x -238 to -3) with the keyboard in it; at 120 ms with a mouse the second click hit the sliding row's x and asked "Delete this chat?" off screen. (2) a name box left without typing put the old name back over a suggested title that had arrived. (3) rename box and search box looked at isComposing only, not keyCode 229 (the WebKit case composer.js already handles).
beyond the task's files: one CSS line in src/styles.css (narrow window: the closed sidebar takes no clicks).
checked, no finding (headless Chrome, 1100 px): double click, F2, Enter, Escape, leaving the box, where the keyboard goes after each.
NEEDS YOUR DECISION: after this fix, and in effect before it, a mouse or touch user in a narrow window cannot rename (the first tap closes the sidebar; F2 needs a keyboard), and the row tooltip still says "Double-click to rename".
NOT FIXED, outside my files: in the browser version, renaming a chat in a tab that is behind another tab makes a second chat (node run of web/shim.js + store.js: "My name [one]" and "New chat [one, two]"). renameChat goes through ownChat, which autoTitle needs, so it wants a separate call for a hand rename.
NOT FIXED, from reading: tidyTitle would rename at the next start a name typed by hand that is exactly the chat's own first message (e.g. "what is dns" -> "What is dns").
changelog: Renaming a chat no longer misbehaves with a Japanese, Chinese or Korean keyboard, a late suggested title, or a double tap in a narrow window.
not verified: not run on a Mac; no real IME (the WebKit event is faked in the check); Safari and a real phone not tried.

## p229 READY
branch: p229-shortcuts-review (on p222-v050)   tip: 7c351f34d3b1245e950bbac2e29eb6e4e4771b6f
red: aa2c4347da19cafccd46ed4776432b09ae17b474    green: 7c351f34d3b1245e950bbac2e29eb6e4e4771b6f
at red:   node scripts/check-shortcuts.mjs -> 2 of 9 checks FAILED ; node scripts/check-welcome.mjs -> 1 of 12 checks FAILED
at green: node scripts/check-shortcuts.mjs -> all 9 checks passed ; node scripts/check-welcome.mjs -> all 12 checks passed
gate: GATE PASSED: 124 steps (--js-only, Linux)   macOS CI: not run (see rule 7)
measured: Chrome on Xvfb with setxkbmap, Ctrl held: ru gives key "л"/"т", in "क"/"ल", gr "κ"/"ν", il "ל"/"מ", code KeyK/KeyN; fr gives k/n. So on those four the shortcuts did nothing.
findings (three): (1) the above; a non-Latin letter is now read by the key's place, a Latin letter still by the letter (Dvorak). (2) Command+N and Command+K acted behind the picture view (only Settings blocked them). (3) a name in Settings lost U+200C/U+200D (Hindi, Persian, emoji), the same fault as p221 had in titles.
beyond the task's files: none (main.js change is inside the bindShortcuts block).
checked, no finding (headless Chrome): Ctrl+K with the sidebar collapsed and in a narrow window; Ctrl+N in the name box keeps the typed name. From reading: an Allow card means busy, so Command+N does nothing.
not changed: Command+N while the edit-message box is open drops the edit, exactly as the New chat button does.
changelog: The keyboard shortcuts work with Hindi, Russian and other layouts, and a name keeps its Hindi letters and emoji whole.
not verified: what macOS/WebKit reports with those layouts (Command may already give Latin letters there; the fix is harmless if so); not run on a Mac.

## p230 READY
branch: p230-copy-code (on p222-v050)   tip: 67743d29e9515aa5c0f69bb669af6a8bf7be1628
red: 71ca378927bb2764260502fa67ed086928e3ec27    green: 67743d29e9515aa5c0f69bb669af6a8bf7be1628
at red:   node scripts/check-markdown-dom.mjs -> 4 check(s) failed ; node scripts/check-link-ctl.mjs -> 1 check(s) failed
at green: node scripts/check-markdown-dom.mjs -> all 38 checks passed ; node scripts/check-link-ctl.mjs -> all 8 checks passed
gate: GATE PASSED: 124 steps (--js-only, Linux)   macOS CI: not run (see rule 7)
confirmed first: there was no Copy button on code blocks.
what it does: a bar above each block (language, Copy). Hidden and direction characters (the same list as the cards, held by a check) show as <U+XXXX> with a note; Copy writes the original.
files beyond the task's: src/link-ctl.js (reads data-code) and its check; the DOM check is scripts/check-markdown-dom.mjs.
seen: headless Chrome at 1100 and 390 px: Enter and Space copy, clipboard equal to the code, "Copied" shows, long lines scroll inside the block, no page errors.
choice to know: like the cards, U+200C/U+200D are marked too, so an emoji or Hindi joiner inside a code string shows as a tag. Line endings are copied as LF (the parser already folds CRLF).
for A (SECURITY.md, if you want it): "In a code block, characters that cannot be seen are marked <U+XXXX>; the block's Copy button copies the code with them in it."
changelog: Code in a reply now has a Copy button, and hidden characters in it are shown.
not verified: not run in the app on a Mac (clipboard in WKWebView); no real screen reader.

## p231 READY
branch: p231b-desktop-backup (on main 78176a3)   tip: e596fbc2abf59b9beed0e9ee84ed3504fc3c08cf
ignore branch p231-desktop-backup: it was pushed before p234 landed (no force-push, so the rebased work has a new name).
red: 1662e962d5fd5dc3934672091b81e84170328921 (stubs), 13abdfa11ebc473a79a11241deef58c1fc615a81 (chat times)    green: e596fbc2abf59b9beed0e9ee84ed3504fc3c08cf
at red (13abdfa): node scripts/check-backup-ctl.mjs -> 15 check(s) failed ; node scripts/check-web-backup.mjs -> 1 check(s) failed
  Rust, 10 failing in backup::tests: a_backup_never_replaces_a_file, a_chat_that_holds_a_saved_key_is_not_written_to_a_file, a_damaged_message_is_refused_whole, a_file_from_the_browser_version_is_read, a_file_that_is_not_a_backup_is_refused_in_words, a_restore_brings_back_every_message_as_new_chats_in_the_same_order_and_changes_nothing_else, a_restore_keeps_each_chats_time_and_gives_none_where_the_file_has_none, a_time_that_is_not_one_is_refused, the_desktop_file_is_the_browser_format, what_is_written_fits_the_browser_versions_limits
  (a_restore_that_fails_part_way_adds_nothing and the_date_in_a_file_name_cannot_point_anywhere_else pass against the stubs, as they only expect refusal.)
  With the code but without time handling, 3 failed: the two time tests and the round trip. So the times are what they test.
at green: node scripts/check-backup-ctl.mjs -> all 16 checks passed ; node scripts/check-web-backup.mjs -> all 65 checks passed
gate: GATE PASSED: 128 steps ; test result: ok. 1229 passed; 0 failed; 7 ignored (full gate, Linux)   macOS CI: not run (see rule 7)
no new crate or plugin.
seen in the real app (debug build, Linux, virtual screen): Restore opened the file chooser; a browser file with one dated and one undated chat gave "Added 2 chats (3 messages)", History showed them under Older without a restart, used_ms was the file's time and NULL; Download wrote escanor-chats-2026-12-30.json (mode 600) and web parseBackup accepted it. Headless Chrome: the browser version restores that desktop file, and does not show the desktop box.
files beyond the task's: web/backup.js (the browser refused a desktop file that had any card; it now drops the card and keeps only the cut mark) and web/boot.js (hides the desktop box), with their check. src-tauri/src/store.rs also has two test-only and one small helper (fail_messages_holding, set_used_ms).
choices to know:
- A restore keeps the desktop cards as the file has them, so a file someone else made can show a made-up card. read_evidence only opens Escanor's own analyses folder.
- After a restore the chat list is loaded again from the database: a message that had failed to save would leave the screen.
- Restoring the same file twice adds the chats twice (as in the browser).
- A file with half of a two-part character (the browser can hold one) restores with a replacement mark instead of being refused.
for A (SECURITY.md): "Settings > Chat backup writes your chats, with what their cards show (file names, test output), into a file in Downloads that only your account can read. A chat that holds a saved API key is not written. The file is not encrypted: keep it private, and restore only files you made."
for A (README): "Chat backup: Settings can download your chats to a file and restore them, in the app and in the browser version, and a file moves between the two."
for A: the published web page accepts a desktop file with cards only after it is deployed again (web-pages.yml is started by hand, so it is a CI run; I did not start it).
changelog: Settings can now download your chats to a file and restore them, in the desktop app too.
not verified: not run on a Mac (file chooser in WKWebView, any macOS question about the Downloads folder); no backup near 256 MB tried; no screen reader.

## p232 READY
branch: p232-append-only (on main 78176a3)   tip: 929a623786f3b58f0123e13ca66e06e1850634fc
red: 826e54145ebcf54d3d3c12c2d564c82223b327f8    green: 929a623786f3b58f0123e13ca66e06e1850634fc
at red:   node scripts/check-msgs-ui.mjs -> 6 check(s) failed (the other 7 new P232 checks guard behaviour that must not change, so they pass before too)
at green: node scripts/check-msgs-ui.mjs -> all 61 checks passed
gate: GATE PASSED: 125 steps (--js-only, Linux)   macOS CI: not run (see rule 7)
measured (500 message chat, headless Chrome 1100x760, web build, three runs, until painted, medians), main -> branch:
  add one message: 131 -> 46 ms ; CPU slowed 4x: 543 -> 235 ms
  open the long chat: 91 -> 89 ms ; 4x: 438 -> 434 ms. Switch to a short chat: 12 -> 13 ms ; 4x: 72 -> 63 ms.
seen: the same 17 actions (send, Retry, edit box open/Escape/Cancel/send, switching with the box open, a failed send and Retry, code Copy, picture view, new chat, reload) give the same #msgs HTML on main and on the branch, no page errors.
what changes for the user: an element that stays also keeps its state across a redraw (an opened list in an evidence card stays open, a focused button stays focused), and the live region is given only what is new.
files beyond the task's: two older checks, both because of their pretend page, not the app: check-msgs-ui P196 now expects the replies drawn earlier to be kept; check-live-wiring's pretend element got removeChild and insertBefore.
src/main.js: no change was needed (renderMsgs calls drawMessages as before).
changelog: A long chat answers faster: a new message no longer redraws all the others.
not verified: not measured or seen in the desktop app (WebKit) or on a Mac; Live lines and Read aloud only through the checks; no screen reader.

## p233 READY
branch: p233-rename (on main 78176a3)   tip: 8fdb441e3d23bb5d558c5426d31dc7a9806d8947
red: 51c05cb6412ffb2e17b07c46d28e05f057472f86    green: 8fdb441e3d23bb5d558c5426d31dc7a9806d8947
at red:   node scripts/check-chats-ctl.mjs -> 7 check(s) failed ; node scripts/check-web-store.mjs -> 2 check(s) failed
at green: node scripts/check-chats-ctl.mjs -> all 170 checks passed ; node scripts/check-web-store.mjs -> all 89 checks passed
gate: GATE PASSED: 125 steps (--js-only, Linux)   macOS CI: not run (see rule 7)
(1) a typed name is sent with byHand: true; web/shim.js then renames that chat in place. Automatic names behave as before. No Rust change: the desktop app ignores the field (renamed a chat in the Linux build, the database has the new name).
(2) narrow window (760 px and below): each History row has a rename button, and the x is visible there too (most such windows are touch screens). Above 760 px the button is display:none, so it is not on screen or in the Tab order.
seen in headless Chrome: two tabs -> one chat "Mine" with the other tab's messages; 390 px touch: tap the button, the sidebar stays open, type, Enter, saved; x still asks first; no page errors.
files beyond the task's: src/styles.css and the button in src/chats-ctl.js (for (2)).
choice to know: the desktop window's smallest width is 900 px, so (2) shows in the browser version only. The tooltip still says "Double-click to rename".
changelog: In the browser version you can now rename a chat on a phone, and a rename from a second tab no longer makes a second chat.
not verified: not on a real phone; no screen reader; not on a Mac.

## p236 READY
branch: p236-history-review (from origin/main 78176a3)   tip: 1489b88574bbf16356890f7c85a5f8b8890206e1
red: 853bae9387c07b72d4580e370e74c4047e5de302    green: 1489b88574bbf16356890f7c85a5f8b8890206e1
at red:   node scripts/check-follow.mjs -> 1 check(s) failed ; node scripts/check-chats-ctl.mjs -> 3 check(s) failed
at green: node scripts/check-follow.mjs -> all 13 checks passed ; node scripts/check-chats-ctl.mjs -> all 168 checks passed
gate: GATE PASSED: 125 steps (node scripts/check-all.mjs --js-only; no Rust changed)   macOS CI: not run (see rule 7)
findings (all three in A's p234/p235, fixed):
 1. A line saved by Live took a reader who had scrolled up back to the end.
 2. A Retry that failed (old answer put back) moved an old chat under "Today" on screen, while the saved time stayed old.
 3. After midnight the headings stayed as they were when the window was used again.
checked on the real web page (headless Chrome), main against this branch: (1) scroll position 5527 -> 6841 on main, 5527 -> 5527 here; (2) "Older" -> "Today" on main, stays "Older" here; (3) headings redrawn on a focus event with the page clock moved 36 h (this branch).
also tried, no fault found: following a streamed reply (5 cases); by reading the code, row x / rename / delete / search act by chat id.
left as is: deleting the last open tab opens the newest-made chat, not the top one of History; a chat from a restored file with a time in the future stays under "Today".
also changed: the renderMsgs line in scripts/check-msgs-wiring.mjs (the scroll is now conditional).
overlap: p233 also changes src/chats-ctl.js, p231b also changes src/main.js.
changelog: History: a failed Retry no longer moves a chat to Today, headings catch up after midnight, and Live lines no longer pull the chat to the end while you read above.
not verified: the desktop app on a Mac; a real Live conversation (the browser test added the lines through liveChat.add with a temporary hook in the built copy only); two tabs; a real clock change.

## p236 READY (replaces the p236 block above: rebuilt on the new main, use p236b)
branch: p236b-history-review (from origin/main 895c3bc)   tip: cbf8bb69a06ea4c3bd376bb0d1fa840168b42c44
red: a0900fca87cfb7eb277d6e6c0df2390715f66a7b    green: cbf8bb69a06ea4c3bd376bb0d1fa840168b42c44
at red:   node scripts/check-follow.mjs -> 1 check(s) failed ; node scripts/check-chats-ctl.mjs -> 3 check(s) failed
at green: node scripts/check-follow.mjs -> all 13 checks passed ; node scripts/check-chats-ctl.mjs -> all 174 checks passed
gate: GATE PASSED: 127 steps (node scripts/check-all.mjs --js-only; no Rust changed)   macOS CI: not run (see rule 7)
why rebuilt: p244 added drafts.show to renderMsgs; the old p236 branch merged cleanly but its new check-follow test threw "drafts is not defined". The old branch p236-history-review can be deleted.
browser checks repeated on this base: same results. Findings, changelog line and "not verified" are as above.

## p237 READY
branch: p237-escape-stops (from origin/main 895c3bc)   tip: 0b765c93bb772a2127392413a1dea271d1eb7671
red: 651d0bea6c5c44aee7a0dd1d0dcb1e6498009085    green: 0b765c93bb772a2127392413a1dea271d1eb7671
at red:   node scripts/check-shortcuts.mjs -> 4 of 17 checks FAILED
at green: node scripts/check-shortcuts.mjs -> all 17 checks passed
gate: GATE PASSED: 127 steps (node scripts/check-all.mjs --js-only; no Rust changed)   macOS CI: not run (see rule 7)
note: two RED commits (53013cb, then 651d0be). The second changes how the test looks for an Allow card, because check-approval-wiring forbids the card's button classes in main.js.
what Escape does: presses Stop. It leaves the key alone for a dialog, the delete question, the Skills map, a waiting Allow card, any text box except the message box, IME composition, a held key and modifiers. It is used up (preventDefault) only when it stopped something.
checked on the real web page (headless Chrome, fake model): stops from the message box, the Stop button and after a click in the chat; does not stop with words or nothing in the search box, with a delete question, Settings, the Skills map, a waiting card (put in by the test) or a composing input method; stops on the next Escape.
README proposal: in the Chat row, after "Command+K to search": "Escape to stop an answer".
changelog: Escape stops the answer that is being made, as the Stop button does.
not verified: the desktop app (also whether a Mac full screen window stays); a real Allow card from a real tool call; a real Hindi or Japanese input method; the narrow sidebar slid open (Escape there stops the answer).

## p245 READY
branch: p245-drafts (from origin/main 5bf0beb)   tip: c466c637f912534069e3b909bbde43bf8fc7f848
red: 226d16214f7b0508f9a8b7022505f0631e82cfa1    green: c466c637f912534069e3b909bbde43bf8fc7f848
at red:   node scripts/check-drafts.mjs -> 4 check(s) failed ; node scripts/check-mic-ctl.mjs -> 3 check(s) failed
at green: node scripts/check-drafts.mjs -> all 17 checks passed ; node scripts/check-mic-ctl.mjs -> all 65 checks passed
gate: GATE PASSED: 127 steps (node scripts/check-all.mjs --js-only, Linux)   macOS CI: not run (see rule 7)
findings (both reproduced in headless Chrome on the desktop page with a pretend Tauri, then fixed):
 1. Voice input that finished after a chat switch put the text in the chat then on screen.
 2. A chat changed from the Skills map (closing a tab there) left the message box one line high for a four-line draft (37 px, now 107).
choices to know: the text goes to the chat where the mic was started (as P244 does for a file being read), and the status line says so, after the reply if one is running.
If that chat was deleted meanwhile, the text goes to the box on screen, so nothing spoken is lost.
files beyond the task's: src/mic-ctl.js (takes the place when a take starts), one setView line in src/main.js, scripts/check-mic-ctl.mjs.
changelog: Voice input stays with the chat you spoke it in, and the message box keeps its height when you come back from the Skills map.
not verified: not on a Mac; the transcription was a pretend one, with Chrome's fake microphone.

## p242 READY (no branch: nothing changed; no finding)
Read: src/attach-ctl.js, the attach lines of src/main.js and styles.css, both checks. Tried on the desktop page in headless Chrome with made-up DragEvent and
ClipboardEvent: drop on the chat, drop on the Skills map, drop on open Settings (refused), the hint going by itself, spreadsheet-style paste stays text,
picture-only paste is taken, files stay with their chat. From reading only: busy (answer, Live, approval card) refuses; a drop while the edit box is open goes to the composer.
notes for A, not fixed:
 1. (reading) A suggestion chip click sends the chosen files along with the chip's words (send takes the tray even with keepDraft). Intended or not is a decision.
 2. (unverified, needs a Mac) if WebKit's "Copy Image" also puts the address on the clipboard as plain text, the paste is treated as text and the picture is not attached.
not verified: no real drag from Finder, no real clipboard from Word, Excel or a browser; not on a Mac.

## p243 READY
branch: p243-damaged-card (from origin/main 5bf0beb)   tip: 11135b465268fc7cf60bc24f3266ed68ac361543
red: 3f61aed2d6cc9ebc7da491e8192f2e97fd92f405    green: 11135b465268fc7cf60bc24f3266ed68ac361543
at red:   node scripts/check-cards-ui.mjs -> 2 check(s) failed
at green: node scripts/check-cards-ui.mjs -> all 28 checks passed
gate: GATE PASSED: 127 steps (--js-only, Linux)   macOS CI: not run (see rule 7)
confirmed: on main a saved card with {"toString":1} in Limitations left the chat with 0 messages drawn and the page error "Cannot convert object to primitive value"; here both messages draw.
also covered: the same value in every other evidence-card text and in the test result card (text()).
changelog: A damaged card in a restored chat no longer leaves the chat blank.
not verified: not on a Mac; the card was seeded through the pretend backend, not through a real restore.

## p247 READY
branch: p247-delete-lands-last-used (from origin/main 5bf0beb)   tip: 628815e8883cfaf24b7160ec2908208610be8f69
red: 3f316d88f4cb98ba47382b2e5b2944f9e48b2960    green: 628815e8883cfaf24b7160ec2908208610be8f69
at red:   node scripts/check-chat-state.mjs -> 2 check(s) failed ; node scripts/check-chats-ctl.mjs -> 2 check(s) failed
at green: node scripts/check-chat-state.mjs -> all 16 checks passed ; node scripts/check-chats-ctl.mjs -> all 177 checks passed
gate: GATE PASSED: 127 steps (--js-only, Linux)   macOS CI: not run (see rule 7)
checked on the desktop page (headless Chrome): main opens "Made last, used long ago", the branch opens "Used today".
choices to know: "used last" means the top of History without a search, so an empty newest chat wins (History shows it first). Open tabs still win.
Closing the last tab is unchanged (it opens a new chat).
changelog: Deleting the chat in your last tab now opens the chat you used last.
not verified: not on a Mac.

## Note for A (2026-12-31)
p245, p243 and p247 were merged together on 5bf0beb in a throwaway checkout: no conflict, GATE PASSED: 127 steps. Your queue for B is now empty.


## p251 READY
branch: p251-save-markdown (from bd3c132)   tip: fc20acdcb7ef89b4e4801b34eb8bb4b6b06827d6
red: 93b21aa6bf9df2f1ae4a440a884f0f0a42e3fa51    green: fc20acdcb7ef89b4e4801b34eb8bb4b6b06827d6
at red:   node scripts/check-chat-text.mjs -> 18 check(s) failed
          cargo: backup::tests::a_chat_text_file_never_replaces_a_file_and_only_its_owner_reads_it and
          backup::tests::a_chat_text_that_holds_a_saved_key_is_refused_without_repeating_it FAILED (1229 passed; 2 failed; 7 ignored)
at green: node scripts/check-chat-text.mjs -> all 19 checks passed
gate: GATE PASSED: 130 steps ; test result: ok. 1231 passed; 0 failed; 7 ignored (Linux)   macOS CI: not run (see rule 7)
trial merge into p254-train b3d6661 (not pushed): no conflict, GATE PASSED: 130 steps ; 1235 passed; 0 failed; 7 ignored
where and why: Settings > "This chat" > "Save as a text file", above Chat backup. Why: nothing is added to the composer or the
per-reply actions, and it sits with the other way of getting chats out. One button and one controller for app and browser;
the app writes with a new command save_chat_text (reuses the backup writer: Downloads, mode 0600, never replaces), the
browser shim answers the same command with a download. No new crate or plugin.
choices to know: attached text files are named only, like pictures. Step chips and cards are left out. A text holding a saved
key is refused, not cleaned. Refused while a reply is being made. An unclosed code block is closed so the next speaker is not
inside it. File name: escanor-chat-YYYY-MM-DD.md (-2, -3 in the app). In backup.rs the dated writer is now shared (write_dated).
check-chat-text.mjs is a new check file, with its own check:chat-text line in package.json.
checked on the real pages (headless Chrome): desktop page with a pretend app sends the expected Markdown; the built browser
version downloads it, and refuses when a message holds the saved key.
changelog: Settings can save the chat you are in as a Markdown (.md) file, in the app and the browser version.
not verified: not on a Mac (the real Downloads write from the app window has not been tried); no real browser but Chrome.

## p252 READY
branch: p252-enter-says-why (from origin/p254-train b3d6661; merge p254 first)   tip: 1b20ad65ae51b838979fa5552058e32bd0637298
red: d1db4eb8f77a036a9eac7cc17252e1e189e691ef    green: 1b20ad65ae51b838979fa5552058e32bd0637298
at red:   node scripts/check-send-ctl.mjs -> 3 check(s) failed ; node scripts/check-send-wiring.mjs -> 1 check(s) failed
at green: node scripts/check-send-ctl.mjs -> all 56 checks passed ; node scripts/check-send-wiring.mjs -> all 19 checks passed
gate: GATE PASSED: 127 steps (--js-only, Linux; no Rust change of mine)   macOS CI: not run (see rule 7)
with p251 merged in too (trial, not pushed): no conflict, GATE PASSED: 130 steps ; 1235 passed; 0 failed; 7 ignored
confirmed on the real desktop page first: during an answer, Enter left the words in the box and said nothing. Now the status line
says "NOT SENT: WAIT FOR THE ANSWER TO FINISH" (checked at 1100x760, 900x600, 390x700); nothing is sent later.
While Live is on it says "NOT SENT: END LIVE FIRST" (unit check only; Live was not run on the page).
limit: the next step of the run replaces the message, and the first words of the answer clear it (run-ctl.js), so an Enter
just before the answer starts shows it only briefly.
seen, not fixed (not in p252's files): a click on Mic during an answer is also ignored with no words (mic-ctl.js, `if (o.busy()) return`).
changelog: Pressing Enter while an answer is being made now says why nothing was sent.
not verified: not on a Mac.

## p253 READY
branch: p253-copy-image (from origin/p254-train b3d6661; merge p254 first)   tip: 49ce4e36e5100d045527b209b70d44360a6fc67b
red: f4a4ecee8d672ff1a36706c8d0a0db9e41eb3105    green: 49ce4e36e5100d045527b209b70d44360a6fc67b
at red:   node scripts/check-attach-ctl.mjs -> 3 check(s) failed
at green: node scripts/check-attach-ctl.mjs -> all 69 checks passed
gate: GATE PASSED: 127 steps (--js-only, Linux; no Rust change of mine)   macOS CI: not run (see rule 7)
rule: attached when the only text is one bare http(s) address, a file is a picture, and the clipboard's HTML holds no <table>.
The table condition is mine, beyond the board: a spreadsheet cell holding only an address also carries a picture of itself.
checked on the desktop page with a real clipboard and Ctrl+V (headless Chrome): before, the address was typed and the picture
lost; after, the picture is in the tray and the box is empty; words with an address, and a table cell, still paste as text.
changelog: Pasting a picture copied from a web page now attaches the picture.
not verified: not on a Mac. Whether WKWebView gives the picture in clipboardData.files for "Copy Image", its type, and whether
Safari adds other text than the address are not tested; only Chrome was tried.

## p258 READY
branch: p258-review (from origin/p259-train 4653438; merge p259 first)   tip: bfeefc280c73a79539088d6c38ffd37f87b971a7
red: f752739 (fences), b449ccee3c25104d49db5651e17ad2ab84e18cb1 (speech), cbb08a849e365208573df27ade363f0e6ea4b571 (keyboard)
green: 6a8f66b (fences), 91bdfe1d0610369abd05413b0a552ecef5551c1e (speech), bfeefc280c73a79539088d6c38ffd37f87b971a7 (keyboard)
at red:   node scripts/check-markdown.mjs -> 4 check(s) failed ; cargo: tts::tests::a_longer_fence_holds_shorter_ones_and_a_fence_with_a_language_does_not_end_the_code,
          tts::tests::backticks_closed_on_the_same_line_are_not_a_fence_and_the_rest_is_read, tts::tests::code_left_open_inside_a_quote_ends_with_the_quote
          node scripts/check-speech-stream.mjs -> 8 check(s) failed
          node scripts/check-markdown-dom.mjs -> 1 check(s) failed
at green: node scripts/check-markdown.mjs -> all 92 checks passed ; node scripts/check-speech-stream.mjs -> all 41 checks passed ;
          node scripts/check-markdown-dom.mjs -> all 49 checks passed
gate: GATE PASSED: 130 steps (full, Linux) ; test result: ok. 1240 passed; 0 failed; 7 ignored   macOS CI: not run (see rule 7)

Found and fixed:
1. A fence with anything but a plain word after it (```c#, a title) was drawn as text, and its closing fence then opened a block
   that swallowed the rest of the reply. Four backticks around three were not understood.
2. Spoken replies: code was read aloud from such blocks; a fence inside a quote was missed by the splitter, so the quoted code was
   read and the words after it were never read; "```npm i``` installs..." at the start of a line lost everything after it.
   Seen on the desktop page with Read aloud: before (p259-train) hidden code was handed to the voice and the end of the reply was not.
3. Table rows with no closing pipe ("| a | b") are drawn as a table but reached the voice with their pipes. A lone backtick in a
   cell joined cells. A row ending in **Done.** got a second full stop. rowWords now uses splitRow from markdown.js.
4. A wide table could take keyboard focus only where the browser gives it to a scrolling box (from reading: WebKit does not).
   The box now has tabindex 0, role group, name "Table". One more Tab stop per table, also when it does not scroll.
A fence's code note is now said when the fence's line is complete, not at the third backtick.

p260 to p263 otherwise: no further finding that I tested as one (rule lines, ~~, checklist boxes, "+" bullets).
Seen, not changed:
- a table whose rows do not START with a pipe is still read with pipes when a chunk lacks the rule line (waiting for every line's
  next line would delay speech);
- a data row made only of "-" cells is treated as a rule line and not said;
- "~~~" fences are not supported; an indented "  ```" does not close a fence at the margin (your p257 check pins that);
- inline ```x``` shows stray backticks around the code span;
- code blocks (pre) that scroll sideways have the same WebKit focus limit as tables had (older than p254, not changed);
- a quote's unmarked continuation line falls outside the quote; "1. / fenced block at the margin / 1." restarts the numbering.
Timings: very large made-up inputs parsed in under 60 ms each; none hung.
changelog: Code blocks with names such as C# now draw correctly, spoken replies no longer read hidden code or table marks, and a wide table can be scrolled from the keyboard.
not verified: not on a Mac, and nothing was tried in WebKit. Voice was a stand-in: what the page hands to the voice was checked, no audio was played.

## p264 READY
branch: p264-mic-says-why (from origin/p259-train 4653438; merge p259 first)   tip: c56a6cabfffba5ce6deb5b445129b0b42796bafd
red: 5fc55fd472da468a1f39404f8ffa0db9257fe2c5    green: c56a6cabfffba5ce6deb5b445129b0b42796bafd
at red:   node scripts/check-mic-ctl.mjs -> 2 check(s) failed ; node scripts/check-mic-wiring.mjs -> 1 check(s) failed
at green: node scripts/check-mic-ctl.mjs -> all 67 checks passed ; node scripts/check-mic-wiring.mjs -> all 24 checks passed
gate: GATE PASSED: 128 steps (--js-only, Linux; no Rust change)   macOS CI: not run (see rule 7)
beyond mic-ctl.js: one `live:` port line in main.js (as p252 did), so that during Live it says "MIC NOT STARTED: END LIVE FIRST".
the existing check "a click while a reply is being made does nothing" now expects the one status message (intended change).
checked on the desktop page at 1100x760 and 390x700: during an answer the line says "MIC NOT STARTED: WAIT FOR THE ANSWER TO
FINISH", no take starts, none starts later; after the answer the Mic works. The Live message is unit-checked only.
limit: as in p252, the run's next step or first words replace the message.
changelog: A click on the microphone while an answer is being made now says why nothing was recorded.
not verified: not on a Mac.

## p265 READY
branch: p265-saved-text (from origin/p259-train 4653438; merge p259 first)   tip: 1daf273838ef19bb81891548b44d50ff3c27d40f
red: 165400670bcee217feb1111892e20c1e839f8011    green: 1daf273838ef19bb81891548b44d50ff3c27d40f
at red:   node scripts/check-chat-text.mjs -> 5 check(s) failed
at green: node scripts/check-chat-text.mjs -> all 28 checks passed
gate: GATE PASSED: 128 steps (--js-only, Linux; no Rust change)   macOS CI: not run (see rule 7)
findings (all in my p251 file, src/chat-text.js):
1. "- ```js ... ```" (a whole, closed block on the line of its list mark) got an added ``` that opened a new block and took the
   next speakers into it. So did a block under a list item that had ended or been left open.
2. An unclosed <!-- , <pre>, <script>, <style>, <textarea>, <? or <![CDATA[ at the margin hid everything after it in a viewer.
3. A reply whose line ends are a bare \r was not seen as having a fence.
The file now follows the open quotes and list items and adds a closing line only for a block open at the margin.
compared with markdown-it (CommonMark mode) on random awkward messages: 40,000 per seed, several seeds, none took the next
speaker in; a handful per 40,000 get a closing line they did not strictly need (ordered list starting at 10 after a quote).
Quotes and lists are followed 64 deep (a line of 25,000 list marks took 23 s before that limit).
Live and restored chats hold only role u or b and plain text, so they need nothing of their own (from reading the code).
the saved text was also taken from the desktop page with a pretend app.
seen, not changed: a message that itself has a line "## You" or "## Escanor" looks like another speaker in the file.
changelog: A saved chat no longer lets a code block or an unclosed HTML comment swallow the messages after it.
not verified: not on a Mac; no viewer other than markdown-it was tried.

## p267 READY
branch: p267-highlight (from origin/main 365b8ae)   tip: d5137ae188f62681d2080b5f1838803c8ca86b0a
red: 7850afd (colours), 2d177e5 (redraw)    green: 43c36ea (colours), d5137ae (redraw)
at red:   node scripts/check-highlight.mjs -> 6 check(s) failed ; node scripts/check-markdown-dom.mjs -> 2 check(s) failed
at green: node scripts/check-highlight.mjs -> all 33 checks passed ; node scripts/check-markdown-dom.mjs -> all 56 checks passed
gate: GATE PASSED: 129 steps (--js-only, Linux; no Rust change)   macOS CI: not run (see rule 7)
found and fixed in highlight.js:
1. js/ts: a regular expression opened comments and strings (u.replace(/^https?:\/\//, '') turned the rest of the line into a comment;
   /\/*$/ turned the rest of the block into one).
2. java/kotlin/swift/c#: """ text was coloured as code. c# @"C:\dir\" did not end. rust strings over lines were split wrongly.
3. sh: \' opened a string.
A regular expression is left plain and is looked for at most 300 characters.
redraw (your 47 ms): renderMarkdown now keeps the leading blocks that have not changed and builds from the first changed one.
At 90,000 characters of code in 6 blocks, headless Chrome here: layout after a redraw 43 ms -> 1 ms, redraw to next frame
61 ms -> 17 ms, while the tail grows. One single block that is itself still growing is built again each time (limit 20,000 colour).
A selection in a finished block now survives the next piece (checked on the desktop page; Copy text equals the code).
left: a template inside a template colours its inner text as code; a multi-line quote in sh stays plain.
changelog: Code colouring no longer mistakes regular expressions and text blocks, and long replies redraw much faster while they arrive.
not verified: not on a Mac or in WebKit.

## p268 READY
branch: p268-open-tables (from origin/main 365b8ae)   tip: 8a73532556ef1661619f8204017b2672b221d6ea
red: ab43303    green: 8a73532
at red:   node scripts/check-speech-stream.mjs -> 5 check(s) failed
at green: node scripts/check-speech-stream.mjs -> all 48 checks passed
gate: GATE PASSED: 129 steps (--js-only, Linux; no Rust change)   macOS CI: not run (see rule 7)
result: it can be done without holding back ordinary text. A line with no leading pipe is read as it arrives; at its end,
if it is a row (rule line under it, or already in a table), its words are taken back and said as cells. Only a line that has a
pipe waits, and only for the first characters of the next line. In a table such a row is not cut before its end.
left: a sentence that ends before the first pipe of a row is spoken before the row is recognised (the rest is still turned
into cells); a heading over 280 characters is cut before it is recognised.
changelog: Spoken replies now read tables written without outer pipes as words.
not verified: not on a Mac; no audio was played, the check is on what the splitter hands out.

## p269 READY
branch: p269-own-heading (from origin/main 365b8ae)   tip: 1aea2c8ce100488b6a908ee18e607783ffb579cd
red: 9316e7e    green: 1aea2c8
at red:   node scripts/check-chat-text.mjs -> 3 check(s) failed
at green: node scripts/check-chat-text.mjs -> all 32 checks passed
gate: GATE PASSED: 129 steps (--js-only, Linux; no Rust change)   macOS CI: not run (see rule 7)
choice: message words are not touched (no backslash, no hidden character). Only when a message has its own "## You" /
"## Escanor" (or "You" underlined with dashes), the real headings become "## You (message 1)" and one quoted line at the top
says that only those start a message. If a message already holds a numbered one (a pasted saved file), the real ones get one
more "*". A chat with no such line is saved exactly as before. Lines inside code count too, as a person reading the file
sees them.
limit: a viewer still draws the message's own line as a heading; the number is what tells them apart.
changelog: In a saved chat, a message that itself contains "## You" can no longer be mistaken for a new speaker.
not verified: not on a Mac.

## p271 READY
branch: p271-spoken-formulas (from main 3c7dbca)  tip: 618323859f9e4aa4fe9aa7c63327ef0709b6e59c
red: 369324e8a88500ead187eb20ecfbfacd20bb1d1e  green: 618323859f9e4aa4fe9aa7c63327ef0709b6e59c
at red: node scripts/check-speech-stream.mjs -> 8 check(s) failed (two other new checks are guards and pass at red)
at green: node scripts/check-speech-stream.mjs -> all 58 checks passed
gate: node scripts/check-all.mjs --js-only -> GATE PASSED: 130 steps (no Rust changed) macOS CI: not run (see rule 7)
changelog: Spoken replies and Read aloud now say formulas in words ("one half m v squared") instead of reading the LaTeX; one that cannot be said faithfully is announced as a formula shown on screen.

Where and why: JavaScript (new src/mathspeech.js, used by src/speech-stream.js), not speakable_text in tts.rs. The splitter cuts the reply into pieces before Rust sees it, so Rust can get half a formula; JS sees it whole and uses the screen's own rule for what is a formula (mathOpen/mathSpan, split out of mathAt in src/markdown.js), so money and $NAMES behave as on screen.
Choices to know about: compound parts are bounded in words ("the fraction with numerator ..., and denominator ..., end fraction", "end root", "end power"), long but not mistakable; a letter a is sent as "a-" and xi as "zai", because espeak-ng reads a lone "a" as "uh" and "xi" as "Roman eleven"; a raised sign before a term is "superscript plus".
Found while testing, fixed with a test in this branch: x^(n/2) sounded like x^n/2; x^{+} f sounded like x + f; "1{,}000" was read "1, 000"; a stray "$$" before a code block took in the fence, so the code was read aloud (caught before it ever left this branch).
Also run: 200,000 random texts give the same speech in pieces as whole; ~489,000 random formulas searched for two different ones with the same words (141 left, those looked at are equal in value or nonsense input); hostile 100,000-character inputs take at most 0.53 s; headless Chrome with a pretend backend: Read aloud and a live reply send the same words.

not verified: nothing was heard. macOS `say` and the Piper voice were not run; pronunciation was checked only as espeak-ng phonemes. Nothing run on a Mac or WebKit.
Limits: a "$" formula over 60 characters with no \ ^ _ = in the first 60 (a long a+b+c chain) is still read as written, so that prices do not hold speech back; live speech now waits for a formula to close before saying its sentence; x_2 is said "x 2".

## p272 READY
branch: p272-formula-review (stacked on p271-spoken-formulas: merge p271 first)  tip: e29b96a3f0afbf81ffe17fda91acb0456a6d63b6
red: 42b6d07af5cb91017f33a55b8159014aeb5d959d  green: e29b96a3f0afbf81ffe17fda91acb0456a6d63b6
at red: node scripts/check-mathtext.mjs -> 7 of 96 checks FAILED
at green: node scripts/check-mathtext.mjs -> all 96 checks passed
gate: node scripts/check-all.mjs --js-only -> GATE PASSED: 130 steps (no Rust changed) macOS CI: not run (see rule 7)
changelog: A typed minus or times sign inside a fraction now keeps its brackets; shell names such as $DIR/${x} and a code block after a lone "$$" are no longer taken for formulas.

Findings in p270, seen on the real page at main 3c7dbca before the fix:
1. Worst: "$\frac{a−b}{c}$" with the Unicode minus (or ×, ·, ÷, ±, ≤ ...) showed "a−b/c", a different formula.
2. "Use $HOME_DIR/${USER} here." showed "Use HOME_D IR/{USER} here." (the same for $(...) and $_GET).
3. A "$$" alone on a line before a code block took in the block: the closing fence then opened a new one.
Not findings: 1.5 million random formulas gave no two different meanings with the same screen text, apart from inputs where only \mathrm grouping differs (TeX draws those alike) or LaTeX is itself ambiguous (\ln n^3); inputs of about 100,000 characters parse in under 50 ms each.
Left alone (rare): "$foo_bar$" in prose is drawn as a formula, as TeX would; an escaped "\[see note_1\]" is taken as a formula; a bare URL holding "=$a_1$" is changed. A "|" inside a formula in a table cell is p273.

not verified: nothing run on a Mac or WebKit.
