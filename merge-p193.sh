#!/bin/bash
# train-p193: A's p185 (no Reload on the right-click menu) and p192 (desktop: a reply lost before any text is asked of
# the next model), with B's p187 to p191 and p193, all checked by Claude A.
TRAIN="p193-train"
MAIN_OLD="a0b7923e8362f5377fe6e3c788978766fc2931ad"
TIP="8da5e560f22d4a6582ed4fbfc35098370b7f161c"
COMMITS="19"
CONF_GATE_STEPS=121
CONF_CARGO_PASSED=1206   # Mac total: 1200 before, plus 6 from p192
WEB_CHANGED=yes
B_CODE="p187-web-reply-ending dd52b3dc53fe88cfdba1501e6b0ce350f1ccffbe scripts/check-web-stream.mjs web/stream.js
p188-persona-save-shown a842cab3bb26bedcc71c4bac5b5afd102d0d082a scripts/check-persona-ctl.mjs scripts/check-persona-wiring.mjs src/persona-ctl.js
p189-chip-keeps-draft 92761fb1847c2bea332e51fc794ece7126c081c0 scripts/check-attach-wiring.mjs scripts/check-attach.mjs scripts/check-send-ctl.mjs scripts/check-send-wiring.mjs src/send-ctl.js
p190-live-actions 38a9bd2019901b61afac9f2ca0f0119bca0e54b2 scripts/check-live-wiring.mjs
p191-retry-edit c48d27c62192d25a5607c4d6133ee3269e078940 scripts/check-msgs-ui.mjs scripts/check-web-store.mjs src/msgs-ui.js web/shim.js web/store.js
p193-web-next-model c2eb6ca12d4836796baea088e890acc8c1001705 scripts/check-web-agent.mjs web/agent.js"
PROOFS="js-red|d51881a392645f9c15c9d546903cc1fb8abc141e|check-context-menu.mjs|6 check(s) failed
js-pass|c6923cdd397e17ebf908b4eafa8407d67a8862e3|check-context-menu.mjs|all 8 checks passed
js-red|26e93a4253fb136905aeab8f8a9392513c8ee7ba|check-web-stream.mjs|8 of 40 checks FAILED
js-red|26e93a4253fb136905aeab8f8a9392513c8ee7ba|check-web-agent.mjs|2 of 43 checks FAILED
js-pass|5ba306e30cfb1f8f82e32bc7d2e54eb8f80b717f|check-web-stream.mjs|all 40 checks passed
js-pass|5ba306e30cfb1f8f82e32bc7d2e54eb8f80b717f|check-web-agent.mjs|all 43 checks passed
rust-red|d4a936deebd3b9f9f0fa9d8fad0d857b6d01e929|a_reply_that_ends_before_anything an_error_inside_the_reply_before an_empty_piece_of_text a_tool_call_from_the_abandoned when_every_model_ends_early|test result: FAILED. 0 passed; 5 failed;
js-red|faa2fd3d1aa3b6371ddcb58ec62d4f6548481a22|check-persona-ctl.mjs|5 check(s) failed
js-red|faa2fd3d1aa3b6371ddcb58ec62d4f6548481a22|check-persona-wiring.mjs|2 check(s) failed
js-pass|b17013ae0fb973824f3a612f3fc4e9dd0f06db9e|check-persona-ctl.mjs|all 29 checks passed
js-pass|b17013ae0fb973824f3a612f3fc4e9dd0f06db9e|check-persona-wiring.mjs|all 18 checks passed
js-red|0af5a32f112f4ba6564f32fd4445e1e3d7c3c2c0|check-send-ctl.mjs|1 check(s) failed
js-red|0af5a32f112f4ba6564f32fd4445e1e3d7c3c2c0|check-send-wiring.mjs|1 check(s) failed
js-pass|8e4d41038f9a76f6df37b9eb9be9ac90af74bff2|check-send-ctl.mjs|all 44 checks passed
js-pass|8e4d41038f9a76f6df37b9eb9be9ac90af74bff2|check-send-wiring.mjs|all 18 checks passed
js-red|9f787cffbbcd39254c4161010e63c1e772bbfa70|check-live-wiring.mjs|3 check(s) failed
js-pass|04246ee63086aad901f2d0da38d70d82c3358589|check-live-wiring.mjs|all 20 checks passed
js-red|ca3b6f48aa245381d895f6b38f125ce4d52b5e80|check-web-store.mjs|3 check(s) failed
js-red|ca3b6f48aa245381d895f6b38f125ce4d52b5e80|check-msgs-ui.mjs|1 check(s) failed
js-pass|006ae45797ce6a3597f8ec45162ad580bccad38f|check-web-store.mjs|all 66 checks passed
js-pass|006ae45797ce6a3597f8ec45162ad580bccad38f|check-msgs-ui.mjs|all 26 checks passed
js-red|9085c6c663c488da616de23daa7b135295598b8c|check-web-agent.mjs|4 of 50 checks FAILED
js-pass|c54437d89034bf555c58f125b6246c60604a6e51|check-web-agent.mjs|all 50 checks passed"
BRANCHES="p193-train:8da5e560f22d4a6582ed4fbfc35098370b7f161c p192-train:3824524475ac7c4261e7558bc47fa06194d6176b p192-next-model-on-empty-reply:4fbea19976490a0db2e51b859fcdb1c97633b48c p185-reload-menu:dc879b313515e95a7cf47461f37fe8f4e95b00ef p187-web-reply-ending:dd52b3dc53fe88cfdba1501e6b0ce350f1ccffbe p188-persona-save-shown:a842cab3bb26bedcc71c4bac5b5afd102d0d082a p189-chip-keeps-draft:92761fb1847c2bea332e51fc794ece7126c081c0 p190-live-actions:38a9bd2019901b61afac9f2ca0f0119bca0e54b2 p191-retry-edit:c48d27c62192d25a5607c4d6133ee3269e078940 p193-web-next-model:c2eb6ca12d4836796baea088e890acc8c1001705"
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
