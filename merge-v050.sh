#!/bin/bash
# train-v050: version 0.5.0. A's p222-p228 (plain words, chat names, rename, shortcuts, quieter CI, Release button, the version) with Claude B's p213, p215b, p216, p220b, p221, p228 and p229.
TRAIN="v050-train"
MAIN_OLD="2042af29ab0e19fc1a8146019a78e128354013ba"
TIP="4cab9d0bf0deb5ea3d67b735343f74fe0c4ad47b"
COMMITS="30"
CONF_GATE_STEPS=126
CONF_CARGO_PASSED=1220   # Linux measured 1212; the Mac has 8 more
WEB_CHANGED=yes
B_CODE="p213-nothing-to-read 1ced3334837b03de0171a7c0621ca21320219bd5 scripts/check-voice-ctl.mjs scripts/check-voice-wiring.mjs src/voice-ctl.js
p216-last-step 9dfccf4874861b4e6a16284f6f76c7550f480e2c src-tauri/src/agent.rs
p220b-reuse-empty eb0885e75a49bb12c4ea6d7209052a0ae8e7aa9b scripts/check-live-wiring.mjs scripts/check-send-wiring.mjs
p221-title-review 149276141a6d7abb7d29a059ef0f7d06e55bb9fe -
p228-rename-review b37e3271c2d4065f05d1db8d2c6fd4cef4dd2a07 scripts/check-chats-ctl.mjs src/chats-ctl.js src/styles.css
p229-shortcuts-review 7c351f34d3b1245e950bbac2e29eb6e4e4771b6f scripts/check-shortcuts.mjs scripts/check-welcome.mjs src/main.js src/shortcuts.js src/welcome.js"
PROOFS="js-red|a955d69547e1793c54883b14b0f7c317cf3bf57c|check-welcome.mjs|7 of 11 checks FAILED
js-red|a955d69547e1793c54883b14b0f7c317cf3bf57c|check-ui-cleanup.mjs|4 check(s) failed
js-red|a955d69547e1793c54883b14b0f7c317cf3bf57c|check-title.mjs|7 of 25 checks FAILED
js-red|a955d69547e1793c54883b14b0f7c317cf3bf57c|check-chats-ctl.mjs|10 check(s) failed
js-red|a955d69547e1793c54883b14b0f7c317cf3bf57c|check-shortcuts.mjs|3 of 6 checks FAILED
js-pass|61ec0937fbd6909bcc7efc07fb37da128f518571|check-welcome.mjs|all 11 checks passed
js-pass|61ec0937fbd6909bcc7efc07fb37da128f518571|check-title.mjs|all 25 checks passed
js-pass|61ec0937fbd6909bcc7efc07fb37da128f518571|check-chats-ctl.mjs|all 150 checks passed
js-pass|61ec0937fbd6909bcc7efc07fb37da128f518571|check-shortcuts.mjs|all 6 checks passed
js-red|a231e81f8e51414fd3c1dce3333f435e395709e3|check-ci.mjs|12/13 checks passed
js-red|a231e81f8e51414fd3c1dce3333f435e395709e3|check-release.mjs|8 of 9 checks FAILED
js-pass|f9785a615c7f5e96ffd56f5675c09dc3290a8c6c|check-ci.mjs|13/13 checks passed
js-pass|f9785a615c7f5e96ffd56f5675c09dc3290a8c6c|check-release.mjs|all 9 checks passed
js-red|57c50b9f675d24edea9f6692e482018c4931331a|check-changelog.mjs|2 check(s) failed
js-red|57c50b9f675d24edea9f6692e482018c4931331a|check-cargo-metadata.mjs|1 check(s) failed
js-pass|31dde34945a993b075cae11dbdb81e8da6c9ba6d|check-changelog.mjs|all 53 checks passed
js-pass|31dde34945a993b075cae11dbdb81e8da6c9ba6d|check-cargo-metadata.mjs|all 12 checks passed
js-red|5a96af74f2d0bf35b56980b45fabb0468cc49032|check-voice-ctl.mjs|2 check(s) failed
js-red|5a96af74f2d0bf35b56980b45fabb0468cc49032|check-voice-wiring.mjs|1 check(s) failed
js-pass|1ced3334837b03de0171a7c0621ca21320219bd5|check-voice-ctl.mjs|all 59 checks passed
js-pass|1ced3334837b03de0171a7c0621ca21320219bd5|check-voice-wiring.mjs|all 28 checks passed
js-red|abcafc3b828a3fb0c756426371a3de83773dbdf9|check-chats-ctl.mjs|7 check(s) failed
js-pass|307ff554166255d00cb3df6626d23dfec07ed5c6|check-chats-ctl.mjs|all 122 checks passed
js-red|ef2d6bb08b892e1dac32365352e3a037bcfb95e1|check-chats-ctl.mjs|1 check(s) failed
js-pass|0fed16b90147806215e0ae7ed1b80695d3da8db6|check-chats-ctl.mjs|all 129 checks passed
js-red|abdfd992ba937aea7738439d682aeabb92022fc7|check-chats-ctl.mjs|6 check(s) failed
js-pass|dfa7bd090dcfe9a026bf1ef6c30436106b7df62f|check-chats-ctl.mjs|all 127 checks passed
js-red|d0f4a12e49f84787c25e67c456ef917ce30f3167|check-title.mjs|5 of 18 checks FAILED
js-red|d0f4a12e49f84787c25e67c456ef917ce30f3167|check-chats-ctl.mjs|1 check(s) failed
js-pass|149276141a6d7abb7d29a059ef0f7d06e55bb9fe|check-title.mjs|all 18 checks passed
js-pass|149276141a6d7abb7d29a059ef0f7d06e55bb9fe|check-chats-ctl.mjs|all 120 checks passed
js-red|79087959894ce5c16588102eb6590930a8e88096|check-chats-ctl.mjs|4 check(s) failed
js-pass|b37e3271c2d4065f05d1db8d2c6fd4cef4dd2a07|check-chats-ctl.mjs|all 154 checks passed
js-red|aa2c4347da19cafccd46ed4776432b09ae17b474|check-shortcuts.mjs|2 of 9 checks FAILED
js-red|aa2c4347da19cafccd46ed4776432b09ae17b474|check-welcome.mjs|1 of 12 checks FAILED
js-pass|7c351f34d3b1245e950bbac2e29eb6e4e4771b6f|check-shortcuts.mjs|all 9 checks passed
js-pass|7c351f34d3b1245e950bbac2e29eb6e4e4771b6f|check-welcome.mjs|all 12 checks passed
rust-red|bd8b2ce4a43ab2d1a26a41ded6915e42b5c67d25|agent::stop_tests::the_last_allowed_step_asks_for_nothing_and_runs_nothing agent::stop_tests::the_steps_before_the_last_one_still_run_their_tools|test result: FAILED. 0 passed; 2 failed"
BRANCHES="p213-nothing-to-read:1ced3334837b03de0171a7c0621ca21320219bd5 p215-search-review:307ff554166255d00cb3df6626d23dfec07ed5c6 p215b-search-review:0fed16b90147806215e0ae7ed1b80695d3da8db6 p216-last-step:9dfccf4874861b4e6a16284f6f76c7550f480e2c p220-reuse-empty:dfa7bd090dcfe9a026bf1ef6c30436106b7df62f p220b-reuse-empty:eb0885e75a49bb12c4ea6d7209052a0ae8e7aa9b p221-title-review:149276141a6d7abb7d29a059ef0f7d06e55bb9fe p222-v050:31dde34945a993b075cae11dbdb81e8da6c9ba6d v050-train:4cab9d0bf0deb5ea3d67b735343f74fe0c4ad47b p228-rename-review:b37e3271c2d4065f05d1db8d2c6fd4cef4dd2a07 p229-shortcuts-review:7c351f34d3b1245e950bbac2e29eb6e4e4771b6f"
# merge-train.sh: the part that is the same for every merge. The block above it (the conf) says what this train carries.
# It proves the train, fast-forwards main over it, pushes, rebuilds the web page and deletes the merged branches. It does not touch the installed app.
# Overrides for a dry run only: ESCANOR_REPO, GATE_CMD, GATE_STEPS, CARGO_PASSED, RUST_CMD.
set -u
REPO="${ESCANOR_REPO:-$HOME/Projects/escanor}"
GATE_STEPS="${GATE_STEPS:-$CONF_GATE_STEPS}"
CARGO_PASSED="${CARGO_PASSED:-$CONF_CARGO_PASSED}"
export PATH="$HOME/.cargo/bin:$PATH"
GATE_CMD="${GATE_CMD:-node scripts/check-all.mjs}"
RUST_CMD="${RUST_CMD:-cd src-tauri && cargo test --lib --locked --}"
LOG="$(mktemp -d)"
SUMMARY=""

say() { printf '\n== %s\n' "$1"; }
note() { SUMMARY="${SUMMARY}
  $1"; }
stop() {
  # only undo this script's own detached checkout; never move the person off a branch they were on
  if [ "$(git rev-parse --abbrev-ref HEAD 2>/dev/null)" = "HEAD" ]; then git checkout -q main >/dev/null 2>&1; fi
  printf '\nSTOPPED: %s\n' "$1"
  printf 'Nothing was merged unless a line above says MERGED. Paste everything above back to Claude.\n'
  exit 1
}

cd "$REPO" 2>/dev/null || stop "folder $REPO not found"

say "1. clean folder, on main"
[ -z "$(git status --porcelain)" ] || stop "the folder has uncommitted changes (git status shows them); this script will not touch them"
[ "$(git rev-parse --abbrev-ref HEAD)" = "main" ] || stop "not on branch main (git checkout main first)"
note "folder clean, on main"

# a conf may define precheck: something that can only be checked on the Mac itself, before anything is merged
if type precheck >/dev/null 2>&1; then
  say "1b. checks that only this Mac can make"
  precheck || stop "the check above failed (nothing was merged)"
  note "checks on this Mac passed"
fi

say "2. fetch and check the train"
git fetch -q origin '+refs/heads/main:refs/remotes/origin/main' || stop "cannot fetch from origin (check the network)"
REMOTE_MAIN="$(git ls-remote origin refs/heads/main | cut -f1)"
if [ "$REMOTE_MAIN" = "$TIP" ]; then
  say "already merged: origin/main is $TIP (resume)"
  git merge --ff-only origin/main 2>&1 | tail -1
  [ "$(git rev-parse main)" = "$TIP" ] || stop "local main is not $TIP"
  note "origin/main already = $TIP, nothing to merge"
else
  [ "$REMOTE_MAIN" = "$MAIN_OLD" ] || stop "origin/main is $REMOTE_MAIN, expected $MAIN_OLD (main moved; Claude must look at it first)"
  git fetch -q origin "+refs/heads/$TRAIN:refs/remotes/origin/$TRAIN" || stop "cannot fetch $TRAIN"
  [ "$(git rev-parse "origin/$TRAIN")" = "$TIP" ] || stop "origin/$TRAIN is not $TIP"
  # TIP is allowed: an earlier run that could not push leaves main already moved forward
  case "$(git rev-parse main)" in "$MAIN_OLD"|"$TIP") ;; *) stop "local main is not $MAIN_OLD (git merge --ff-only origin/main first)" ;; esac
  git merge-base --is-ancestor "$MAIN_OLD" "$TIP" || stop "$TIP does not sit on top of main"
  [ "$(git rev-list --count "$MAIN_OLD..$TIP")" = "$COMMITS" ] || stop "the train does not have the expected $COMMITS commits"
  note "train ok: main $MAIN_OLD + $COMMITS commits up to $TIP"

  say "3. no attribution lines, author Sahil, Claude B's code unchanged"
  if git log "$MAIN_OLD..$TIP" --format=%B | grep -iE 'co-authored-by|claude-session|generated with' >/dev/null; then stop "a commit message carries an attribution line"; fi
  BAD="$(git log "$MAIN_OLD..$TIP" --format='%an' | grep -vx 'Sahil' | head -1)"
  [ -z "$BAD" ] || stop "a commit has author $BAD, expected Sahil"
  while read -r branch commit paths; do
    [ -n "$branch" ] || continue
    git fetch -q origin "+refs/heads/$branch:refs/remotes/origin/$branch" || stop "cannot fetch Claude B's branch $branch"
    [ "$(git rev-parse "origin/$branch")" = "$commit" ] || stop "Claude B's branch $branch is not at ${commit:0:7} (he pushed again; Claude must look first)"
    # "-" as the path: the file this branch changes was also changed by another branch in the train, so only the branch tip is checked
    # (TIP itself pins the merged content)
    if [ "$paths" = "-" ]; then echo "ok   $branch still at ${commit:0:7} (its file also carries another branch's change)"; continue; fi
    # shellcheck disable=SC2086
    git diff --quiet "$commit" "$TIP" -- $paths || stop "the code of $branch in the train is not the one Claude B pushed"
    echo "ok   $branch identical in the train: $paths"
  done <<< "$B_CODE"
  note "no attribution lines, author Sahil; Claude B's branches unmoved, his unshared files identical to what he pushed"

  say "4. the red commits must FAIL, the green commits must pass"
  # kind commit script-or-filter expected : js lines compare the whole last line, rust lines compare the start of the result line
  while IFS='|' read -r kind commit what want; do
    [ -n "$kind" ] || continue
    git checkout -q --detach "$commit" || stop "cannot check out $commit"
    out="$LOG/$kind-$commit.txt"
    case "$kind" in
      js-red|js-pass)
        node "scripts/$what" > "$out" 2>&1; code=$?
        got="$(tail -1 "$out")"
        [ "$got" = "$want" ] || stop "at ${commit:0:7} $what ended with '$got', expected '$want' (see $out)" ;;
      rust-red)
        # the filter is a list of words for cargo, so it is split on purpose
        bash -c "$RUST_CMD $what" > "$out" 2>&1; code=$?
        got="$(grep '^test result' "$out" | tail -1)"
        case "$got" in "$want"*) ;; *) tail -20 "$out"; stop "at ${commit:0:7} cargo test $what reported '$got', expected '$want' (see $out)" ;; esac ;;
      *) stop "unknown proof kind $kind" ;;
    esac
    case "$kind" in
      *-red) [ "$code" -ne 0 ] || stop "at the red commit ${commit:0:7} $what PASSED, it should fail" ; echo "red   ${commit:0:7}: $what fails as expected ($want)" ;;
      *) [ "$code" -eq 0 ] || stop "at ${commit:0:7} $what failed (see $out)"; echo "green ${commit:0:7}: $what passes ($want)" ;;
    esac
  done <<< "$PROOFS"
  note "every red commit failed exactly as listed, every green one passed"

  say "5. the full gate at the tip (JS checks, Rust warnings, cargo test)"
  git checkout -q --detach "$TIP" || stop "cannot check out the tip"
  bash -c "$GATE_CMD" < /dev/null > "$LOG/gate.txt" 2>&1
  GATE_EXIT=$?
  grep -E '^test result:|GATE (PASSED|FAILED)' "$LOG/gate.txt"
  if [ "$GATE_EXIT" -ne 0 ] || ! grep -q '^GATE PASSED' "$LOG/gate.txt"; then
    grep -E '^FAIL' "$LOG/gate.txt" | head -20; tail -40 "$LOG/gate.txt"; stop "the gate did not pass at the tip (full log: $LOG/gate.txt)"
  fi
  grep -q "^GATE PASSED: $GATE_STEPS steps" "$LOG/gate.txt" || stop "the gate passed but not with '$GATE_STEPS steps' (see $LOG/gate.txt)"
  grep -q "^test result: ok. $CARGO_PASSED passed; 0 failed; 7 ignored" "$LOG/gate.txt" || stop "the gate passed but cargo did not report '$CARGO_PASSED passed; 0 failed; 7 ignored' (see $LOG/gate.txt)"
  [ -z "$(git status --porcelain)" ] || stop "the gate left files behind: $(git status --porcelain | head -5 | tr '\n' ' ')"
  note "tip $TIP: $(grep '^GATE PASSED' "$LOG/gate.txt") $(grep -m1 '^test result:' "$LOG/gate.txt" | cut -c1-80)"

  say "6. merge into main (fast-forward only) and push"
  git checkout -q main || stop "cannot go back to main"
  git merge --ff-only "$TIP" 2>&1 | tail -2
  [ "$(git rev-parse main)" = "$TIP" ] || stop "main is not $TIP after the merge"
  git push origin main 2>&1 | tail -2
  [ "$(git ls-remote origin refs/heads/main | cut -f1)" = "$TIP" ] || stop "origin/main is not $TIP after the push (check the push output above)"
  echo "MERGED: origin/main = $TIP"
  note "MERGED: origin/main = $TIP"
fi
git checkout -q main 2>/dev/null
say "7. rebuild the web page"
if npm run build:web < /dev/null > "$LOG/build.txt" 2>&1; then
  tail -3 "$LOG/build.txt"
  note "web page built here: $(ls -d dist-web/build-* 2>/dev/null | tail -1)"
else
  tail -10 "$LOG/build.txt"
  note "web build FAILED (the merge is done; see above)"
fi

say "8. delete the merged branches (only where the tip is the one proved)"
for pair in $BRANCHES; do
  name="${pair%%:*}"; tip="${pair##*:}"
  if [ "$(git ls-remote origin "refs/heads/$name" | cut -f1)" = "$tip" ]; then
    if git push -q origin --delete "$name" >/dev/null 2>&1; then note "deleted remote branch $name"; else note "could not delete remote branch $name (the merge is done)"; fi
  else
    note "remote branch $name not deleted (missing or not at ${tip:0:7})"
  fi
  git branch -D "$name" >/dev/null 2>&1
done

printf '\n=========== PROOF SUMMARY ===========%s\n' "$SUMMARY"
if [ "$WEB_CHANGED" = "yes" ]; then
  printf '\nThe web version changed. To publish it: github.com/Akamarucodes/Escanor > Actions > "Web version on GitHub Pages" > Run workflow (branch main).\n'
else
  printf '\nThe web page did not change, so there is nothing to publish.\n'
fi
printf 'ALL STEPS PASSED\n'
exit 0
