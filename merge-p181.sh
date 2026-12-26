#!/bin/bash
# train-p181: A's p181 (Retry and Edit message), with B's p180 (one damaged stored value), p182 (web time limit),
# p184 (Settings shows load and save failures) and p186 (an unfinished reply says what the service sent), checked by Claude A.
TRAIN="p181-train"
MAIN_OLD="6137aa1b35c54ffd829f4deceb5fabd647363528"
TIP="a0b7923e8362f5377fe6e3c788978766fc2931ad"
COMMITS="12"
CONF_GATE_STEPS=120
CONF_CARGO_PASSED=1200   # Mac total: 1189 before, plus 3 from p180, 4 from p181 and 4 from p186
WEB_CHANGED=yes
B_CODE="p180-save-load 6aea1d13a6ea7a85440c28b19aa95a16a07f813c -
p182-web-page b2c01203969368fcd8059cbe118f9d30223f49f5 web/agent.js scripts/check-web-agent.mjs
p184-settings-panels f16dfda130bed2107bb2b428541b5ea31da48362 scripts/check-actions-ctl.mjs scripts/check-perm-ctl.mjs scripts/check-perm-ui.mjs src/actions-ctl.js src/actions-ui.js src/perm-ctl.js src/perm-ui.js
p186-stream-reader 048163be278407b542a3ab6fbd3e1a9d673055cd src-tauri/src/sse.rs"
PROOFS="rust-red|e8751f291c0e33e65df5005392e95895fddba741|one_unreadable_card unreadable_tab_values an_unreadable_analysis_card|test result: FAILED. 0 passed; 3 failed;
rust-red|1fae51b96c129a80d9a2beee80c16a258ce3fca7|a_retry_puts an_edit_puts nothing_changes_when_the_stored|test result: FAILED. 0 passed; 3 failed;
js-red|1fae51b96c129a80d9a2beee80c16a258ce3fca7|check-send-ctl.mjs|12 check(s) failed
js-red|1fae51b96c129a80d9a2beee80c16a258ce3fca7|check-msgs-ui.mjs|5 check(s) failed
js-red|1fae51b96c129a80d9a2beee80c16a258ce3fca7|check-attach.mjs|2 check(s) failed
js-red|1fae51b96c129a80d9a2beee80c16a258ce3fca7|check-web-store.mjs|1 check(s) failed
js-red|ff046b34559749b5c601cf6b49aecee4834e8b9d|check-web-agent.mjs|4 of 41 checks FAILED
js-pass|b2c01203969368fcd8059cbe118f9d30223f49f5|check-web-agent.mjs|all 41 checks passed
js-red|4727ca0b5c2dfd728f6a4b6bc886adfd5d38b48e|check-perm-ctl.mjs|4 check(s) failed
js-red|4727ca0b5c2dfd728f6a4b6bc886adfd5d38b48e|check-actions-ctl.mjs|3 check(s) failed
js-red|4727ca0b5c2dfd728f6a4b6bc886adfd5d38b48e|check-perm-ui.mjs|2 check(s) failed
js-pass|f16dfda130bed2107bb2b428541b5ea31da48362|check-perm-ctl.mjs|all 13 checks passed
js-pass|f16dfda130bed2107bb2b428541b5ea31da48362|check-actions-ctl.mjs|all 17 checks passed
js-pass|f16dfda130bed2107bb2b428541b5ea31da48362|check-perm-ui.mjs|all 19 checks passed
rust-red|cce7b7c4ad85041d21c4f2f8f261ad0eeef39433|an_error_sent_as_a_plain an_error_wrapped_in_a_list other_text_in_an_unfinished|test result: FAILED. 0 passed; 3 failed;"
BRANCHES="p181-train:a0b7923e8362f5377fe6e3c788978766fc2931ad p181-retry-edit:4a9d0baafefb1e611a999b6484e9f6cfe3ddcf05 p180-save-load:6aea1d13a6ea7a85440c28b19aa95a16a07f813c p182-web-page:b2c01203969368fcd8059cbe118f9d30223f49f5 p184-settings-panels:f16dfda130bed2107bb2b428541b5ea31da48362 p186-stream-reader:048163be278407b542a3ab6fbd3e1a9d673055cd"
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
