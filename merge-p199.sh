#!/bin/bash
# train-p199: A's p199 (actions under each message, shown on hover) and p194 (web: an error with no message), with
# B's p195 to p198, all checked by Claude A.
TRAIN="p199-hover-actions"
MAIN_OLD="8da5e560f22d4a6582ed4fbfc35098370b7f161c"
TIP="d19b86f5eaa008f0414d71509293cefb6ec58f70"
COMMITS="14"
CONF_GATE_STEPS=121
CONF_CARGO_PASSED=1208   # Mac total: 1206 before, plus 2 from p195
WEB_CHANGED=yes
B_CODE="p195-retry-only-the-answer d4d306e8d0fe15d41cccfcbeece4cab106ea85e4 scripts/check-web-shim.mjs scripts/check-web-store.mjs src-tauri/src/store.rs web/shim.js web/store.js
p196-live-keeps-editor fc8e51734cd49633a8e42a2e06e79a9c2b9c4328 scripts/check-chats-wiring.mjs scripts/check-live-wiring.mjs scripts/check-web-shim.mjs scripts/check-web-store.mjs src-tauri/src/store.rs web/shim.js web/store.js
p197-live-page cdbc6edb8f288edabad7fab89eb15ce6da8c50dd scripts/check-live-ctl.mjs src/live-ctl.js
p198-voice-mic c931a87d0b2ae83558ce4f4744555a58560e8898 scripts/check-mic-ctl.mjs scripts/check-mic.mjs scripts/check-voice-ctl.mjs src/mic-ctl.js src/mic.js src/voice-ctl.js"
PROOFS="js-red|6c66632c6a3197ff61a5c672e4288cf7cc0bd9fd|check-web-stream.mjs|3 of 44 checks FAILED
js-pass|47b0e516d566c2e9b154b3f903490063343cc274|check-web-stream.mjs|all 44 checks passed
rust-red|063f1bd5724c776a240135ab46e3707233901282|a_retry_is_refused_when_more_than_one_reply nothing_changes_when_the_page_knows|test result: FAILED. 0 passed; 2 failed;
js-red|063f1bd5724c776a240135ab46e3707233901282|check-live-wiring.mjs|1 check(s) failed
js-red|063f1bd5724c776a240135ab46e3707233901282|check-msgs-ui.mjs|1 check(s) failed
js-red|063f1bd5724c776a240135ab46e3707233901282|check-send-ctl.mjs|3 check(s) failed
js-red|063f1bd5724c776a240135ab46e3707233901282|check-web-shim.mjs|1 of 40 checks FAILED
js-red|063f1bd5724c776a240135ab46e3707233901282|check-web-store.mjs|2 check(s) failed
js-pass|6f431634b5ce0cdf985d0662c082fd566abe254e|check-live-wiring.mjs|all 21 checks passed
js-pass|6f431634b5ce0cdf985d0662c082fd566abe254e|check-msgs-ui.mjs|all 27 checks passed
js-pass|6f431634b5ce0cdf985d0662c082fd566abe254e|check-send-ctl.mjs|all 45 checks passed
js-pass|6f431634b5ce0cdf985d0662c082fd566abe254e|check-web-shim.mjs|all 40 checks passed
js-pass|6f431634b5ce0cdf985d0662c082fd566abe254e|check-web-store.mjs|all 68 checks passed
js-red|0a1aa32035427cfd812360fbeb0cbd797770aaa0|check-chats-wiring.mjs|1 check(s) failed
js-red|0a1aa32035427cfd812360fbeb0cbd797770aaa0|check-live-wiring.mjs|1 check(s) failed
js-red|0a1aa32035427cfd812360fbeb0cbd797770aaa0|check-msgs-ui.mjs|2 check(s) failed
js-red|0a1aa32035427cfd812360fbeb0cbd797770aaa0|check-msgs-wiring.mjs|3 check(s) failed
js-pass|e29fbc5a94e2b4b303410b771d2511220a253688|check-chats-wiring.mjs|all 17 checks passed
js-pass|e29fbc5a94e2b4b303410b771d2511220a253688|check-live-wiring.mjs|all 21 checks passed
js-pass|e29fbc5a94e2b4b303410b771d2511220a253688|check-markdown-wiring.mjs|all 21 checks passed
js-pass|e29fbc5a94e2b4b303410b771d2511220a253688|check-msgs-ui.mjs|all 31 checks passed
js-pass|e29fbc5a94e2b4b303410b771d2511220a253688|check-msgs-wiring.mjs|all 10 checks passed
js-red|3fc2fb8aae6d86c3021bd55676dd7c8b618ff0b2|check-live-ctl.mjs|2 check(s) failed
js-pass|14fe5a54f110763c13c7f8e2f57c34dc688bd65a|check-live-ctl.mjs|all 45 checks passed
js-red|2fe916dbe4e1670e8379b8e52173b9a9b1854a61|check-mic-ctl.mjs|2 check(s) failed
js-red|2fe916dbe4e1670e8379b8e52173b9a9b1854a61|check-mic.mjs|2 check(s) failed
js-red|2fe916dbe4e1670e8379b8e52173b9a9b1854a61|check-voice-ctl.mjs|1 check(s) failed
js-pass|fc329777e31b38a373c5dbed10c0e03a39bd50b2|check-mic-ctl.mjs|all 59 checks passed
js-pass|fc329777e31b38a373c5dbed10c0e03a39bd50b2|check-mic.mjs|all 85 checks passed
js-pass|fc329777e31b38a373c5dbed10c0e03a39bd50b2|check-voice-ctl.mjs|all 43 checks passed
js-red|0d0c8d784f36bcd9a6faadc38ae55810963837f9|check-markdown-wiring.mjs|1 check(s) failed
js-red|0d0c8d784f36bcd9a6faadc38ae55810963837f9|check-msgs-ui.mjs|8 check(s) failed
js-red|0d0c8d784f36bcd9a6faadc38ae55810963837f9|check-msgs-wiring.mjs|3 check(s) failed
js-red|0d0c8d784f36bcd9a6faadc38ae55810963837f9|check-send-ctl.mjs|1 check(s) failed
js-red|0d0c8d784f36bcd9a6faadc38ae55810963837f9|check-send-wiring.mjs|1 check(s) failed
js-pass|fdac8317905c6c75119c9f6ea91b74c627132628|check-markdown-wiring.mjs|all 21 checks passed
js-pass|fdac8317905c6c75119c9f6ea91b74c627132628|check-msgs-ui.mjs|all 40 checks passed
js-pass|fdac8317905c6c75119c9f6ea91b74c627132628|check-msgs-wiring.mjs|all 12 checks passed
js-pass|fdac8317905c6c75119c9f6ea91b74c627132628|check-send-ctl.mjs|all 46 checks passed
js-pass|fdac8317905c6c75119c9f6ea91b74c627132628|check-send-wiring.mjs|all 18 checks passed"
BRANCHES="p199-hover-actions:d19b86f5eaa008f0414d71509293cefb6ec58f70 p194-web-error-without-message:814e43df10e1b39706bdf5a0bf48da2f5cadb81f p195-retry-only-the-answer:d4d306e8d0fe15d41cccfcbeece4cab106ea85e4 p196-live-keeps-editor:fc8e51734cd49633a8e42a2e06e79a9c2b9c4328 p197-live-page:cdbc6edb8f288edabad7fab89eb15ce6da8c50dd p198-voice-mic:c931a87d0b2ae83558ce4f4744555a58560e8898"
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
