#!/bin/bash
# train-p175 (replaces train-p177, which was never run): B's p174 (evidence cut off by a quit is removed at the next start) and p175
# (a shown link address cannot be drawn backwards; tauri.localhost refused on macOS), checked by Claude A, on everything of train-p177:
# A's p172 and p177, B's p158, p158b, p168, p169.
TRAIN="p175-train"
MAIN_OLD="ae4837956152cec449b689a015b2d2361ea69ddd"
TIP="4e9bed36c9b3ff8f0ca23685df20e76494c78efb"
COMMITS="18"
CONF_GATE_STEPS=120
CONF_CARGO_PASSED=1178   # Mac total: 1172 before, plus 3 from p158, 1 from p169 and 2 from p174 (p158b and p175 only rewrite one each)
WEB_CHANGED=yes
B_CODE="p158-live-connection 37efad10724d50bc2599f45b9c14c73751a77f85 -
p158b-stop-test a202722917a597745f6b74b847b17cf62f1217e7 src-tauri/src/live_cmd.rs
p168-attachments 4ac7902ae6af14642af21080d20f60b3f0d769f4 src/attach.js src/attach-ctl.js scripts/check-attach.mjs scripts/check-attach-ctl.mjs
p169-file-rules e760476a443bc5c1f220af09553bbbdd0ce0f6d4 -
p174-analysis-evidence 89c313ebf970cee5edd4fb408400fb0a14940a68 src-tauri/src/rea.rs
p175-links ba1015189f5817e570256e4d2fb340556047335d src-tauri/src/navguard.rs src/markdown.js scripts/check-markdown-dom.mjs"
PROOFS="js-red|7b38854f6a4ef026b73900b196a765c160051341|check-approval-ctl.mjs|5 check(s) failed
js-red|7b38854f6a4ef026b73900b196a765c160051341|check-approval-wiring.mjs|1 check(s) failed
js-pass|fe5fcc6fe27326d827baa1e5524cbb05a5318c07|check-approval-ctl.mjs|all 62 checks passed
js-pass|fe5fcc6fe27326d827baa1e5524cbb05a5318c07|check-approval-wiring.mjs|all 10 checks passed
js-red|a3ab38e7a1f99f575180f21d686f12aa98fdf984|check-run-ctl.mjs|1 check(s) failed
js-pass|57c67e03c72596bc3b55ad437faa963ee67cbaaa|check-run-ctl.mjs|all 51 checks passed
rust-red|e3bd9f58454e71571f901bb1e9921271ce2ad60b|a_key_echoed_where_an_error_is_cut a_key_echoed_where_a_refused_setup_is_cut|test result: FAILED. 0 passed; 2 failed;
js-red|a9d6ce0fc022fa8d42e5c4ea2157bf199ac2f973|check-attach.mjs|1 check(s) failed
js-red|a9d6ce0fc022fa8d42e5c4ea2157bf199ac2f973|check-attach-ctl.mjs|1 check(s) failed
rust-red|bdad28e1d12729dfc2fe5dd8efa993b0abd681c8|a_write_over_a_hard_link_does_not_change|test result: FAILED. 0 passed; 1 failed;
rust-red|94a299466bc3434c03784965c3e41b37fdf22e91|a_run_cut_off_by_quitting|test result: FAILED. 0 passed; 1 failed;
js-red|5f92c2e0658f433d2fcfbf67f2f12a1112412caf|check-markdown-dom.mjs|2 check(s) failed
js-pass|0e9e646731a01b4c784216a063ed3ce4effa7d8c|check-markdown-dom.mjs|all 33 checks passed
rust-red|5f92c2e0658f433d2fcfbf67f2f12a1112412caf|the_windows_form_of_the_apps_pages|test result: FAILED. 0 passed; 1 failed;"
BRANCHES="p177b-train:a03b2e132243ab4a262922dcb3237486021df953 p177b-silent-run:b9712badb62165d683f4381688cdc2dc92063426 p177-silent-run:4553464a24290947a0e926ace8596fee4fedff31 p177-train:e296cbb3e306932817b5e9d7bd279165c0069af5 p158b-stop-test:a202722917a597745f6b74b847b17cf62f1217e7 p158b-red-check:6ad320baeb84b144f520f71d3ac6315f1aa93b5c p172-train:5342eb64b2e4f97bedfd85dfe3a481c4460a2ee3 p172-card-focus:ad7a11dc0942ef642c9a882a2b972ebb045b768d p158-live-connection:37efad10724d50bc2599f45b9c14c73751a77f85 p168-attachments:4ac7902ae6af14642af21080d20f60b3f0d769f4 p169-file-rules:e760476a443bc5c1f220af09553bbbdd0ce0f6d4 p158-red-check:e3bd9f58454e71571f901bb1e9921271ce2ad60b p169-red-check:bdad28e1d12729dfc2fe5dd8efa993b0abd681c8 p175-train:4e9bed36c9b3ff8f0ca23685df20e76494c78efb p174-analysis-evidence:89c313ebf970cee5edd4fb408400fb0a14940a68 p175-links:ba1015189f5817e570256e4d2fb340556047335d p174-stub-from-a:7a1538547564f92a14df3b99edaa5faf7b02473d p174-red-check:94a299466bc3434c03784965c3e41b37fdf22e91 p175-red-check:5f92c2e0658f433d2fcfbf67f2f12a1112412caf"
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
