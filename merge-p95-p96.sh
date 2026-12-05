# Escanor p95-p96: prove the failing tests, run the full check, build, merge into main, install, clean up.
# Run with: bash merge-p95-p96.sh      (nothing is merged unless every check before the merge passes)
set -u
set -o pipefail

MAIN_OLD=73290ce0f09fa0eca658cc064b203bb55e7032a9
P95_RED=b2a7a430386e8a2ae7c07fa273f8f247486a36e2
P95_GREEN=83d563d3cb1f6d70624fe4aacc2267a3dbeea5a9
P96_RED=74867af507c728e4bf3b65fb202c5cfe01dd5dfd
FINAL=53fe38c3c5d360ec8524008ad9bec58eee5fec8c
VERSION=0.3.3
GATE_STEPS=81
CARGO_GREEN="811 passed; 0 failed; 7 ignored"

APP="${ESCANOR_APP:-/Applications/escanor.app}"
BACKUPS="${ESCANOR_BACKUPS:-$HOME/Projects/_app-backups}"
TOOL_SHA="${TOOL_SHA:-}"

LOGS="$(mktemp -d /tmp/escanor-p96.XXXXXX)" || exit 1
REPO=""
MOUNTED=""
DETACHED=""
STEP="starting"
RESULTS="$LOGS/results.txt"
: > "$RESULTS"

say() { STEP="$*"; printf '\n== %s\n' "$*"; }
note() { printf '%s\n' "$*" >> "$RESULTS"; }
fail() {
  printf '\n==================== PROOF SUMMARY ====================\n'
  cat "$RESULTS"
  printf 'STOPPED during: %s\n' "$STEP"
  printf 'reason: %s\n' "$*"
  printf 'logs: %s\n' "$LOGS"
  printf 'NOT ALL STEPS PASSED. Paste this block back to Claude.\n'
  exit 1
}
cleanup() {
  if [ -n "$MOUNTED" ]; then
    hdiutil detach "$MOUNTED" -quiet >/dev/null 2>&1 || hdiutil detach "$MOUNTED" -force >/dev/null 2>&1
    MOUNTED=""
  fi
  if [ -n "$DETACHED" ] && [ -n "$REPO" ]; then
    git -C "$REPO" checkout -q main >/dev/null 2>&1 || echo "note: could not switch the escanor folder back to main"
    DETACHED=""
  fi
}
trap cleanup EXIT

quit_app() {
  if pgrep -x escanor >/dev/null 2>&1; then
    echo "...  quitting Escanor"
    osascript -e 'tell application "escanor" to quit' >/dev/null 2>&1
    for i in 1 2 3 4 5 6 7 8 9 10; do pgrep -x escanor >/dev/null 2>&1 || break; sleep 1; done
    if pgrep -x escanor >/dev/null 2>&1; then fail "Escanor is still running. Quit it with Cmd+Q and run the same command again"; fi
  fi
}

say "1/8 Tools and the escanor folder"
if [ -f "$HOME/.cargo/env" ]; then . "$HOME/.cargo/env"; fi
for t in git node npm cargo hdiutil lipo plutil ditto shasum osascript pgrep open; do
  command -v "$t" >/dev/null 2>&1 || fail "tool not found: $t"
done
is_escanor() { [ -e "$1/.git" ] && [ -f "$1/src-tauri/tauri.conf.json" ] && grep -q '"com.vivekkumar.escanor"' "$1/src-tauri/tauri.conf.json"; }
if [ -n "${ESCANOR_REPO:-}" ]; then
  REPO="$ESCANOR_REPO"
else
  for d in "$HOME/Projects/escanor" "$HOME/escanor" "$HOME/Developer/escanor" "$HOME/Documents/escanor"; do
    if is_escanor "$d"; then REPO="$d"; break; fi
  done
  if [ -z "$REPO" ]; then
    find "$HOME" -maxdepth 4 -type d -name .git -not -path "$HOME/Library/*" > "$LOGS/gits.txt" 2>/dev/null
    while IFS= read -r g; do
      if is_escanor "${g%/.git}"; then REPO="${g%/.git}"; break; fi
    done < "$LOGS/gits.txt"
  fi
fi
if [ -z "$REPO" ] || ! is_escanor "$REPO"; then REPO=""; fail "could not find the escanor folder"; fi
cd "$REPO" || fail "cannot open $REPO"
echo "ok   folder: $REPO"
case "$APP" in */escanor.app) ;; *) fail "unexpected app path: $APP" ;; esac

say "2/8 Clean folder, GitHub state and the commit chain"
if [ -n "$(git status --porcelain)" ]; then git status --short | head -20; fail "the escanor folder has changes that are not committed"; fi
git fetch -q --prune origin || fail "git fetch failed (internet?)"
remote_tip() { git ls-remote origin "refs/heads/$1" | cut -f1; }
ORIGIN_MAIN="$(remote_tip main)" || fail "cannot read GitHub"
RESUME=0
if [ "$ORIGIN_MAIN" = "$FINAL" ]; then
  RESUME=1
  echo "note main on GitHub is already at the new code: only checking, building and installing"
elif [ "$ORIGIN_MAIN" != "$MAIN_OLD" ]; then
  fail "main on GitHub is $ORIGIN_MAIN, expected $MAIN_OLD"
else
  [ "$(remote_tip p96-analyze-own-data)" = "$FINAL" ] || fail "branch p96-analyze-own-data on GitHub is not $FINAL"
fi
prev=""
for c in $MAIN_OLD $P95_RED $P95_GREEN $P96_RED $FINAL; do
  git cat-file -e "$c^{commit}" 2>/dev/null || fail "commit missing: $c"
  if [ -n "$prev" ]; then [ "$(git rev-parse "$c^")" = "$prev" ] || fail "unexpected parent of $c"; fi
  prev="$c"
done
echo "ok   main ${MAIN_OLD:0:7} <- p95 <- p96 ${FINAL:0:7}"
note "chain: ok (${MAIN_OLD:0:7} to ${FINAL:0:7}, 4 commits)"
quit_app

checkout() { git checkout -q --detach "$1" || fail "cannot check out $1"; DETACHED=1; }
sorted() { printf '%s\n' "$@" | LC_ALL=C sort | tr '\n' ' '; }
# run_red NAME COMMIT js|full CHECK... : the commit with only the new tests must fail in exactly these checks
run_red() {
  name="$1"; sha="$2"; mode="$3"; shift 3
  checkout "$sha"
  log="$LOGS/$name.log"
  echo "...  $name: running its tests (they are supposed to fail)"
  if [ "$mode" = js ]; then npm run gate --silent -- --js-only > "$log" 2>&1; else npm run gate --silent > "$log" 2>&1; fi
  code=$?
  line="$(grep '^GATE FAILED: ' "$log" | tail -1)"
  if [ "$code" -eq 0 ] || [ -z "$line" ]; then tail -30 "$log"; fail "$name did not fail the way it should (exit $code)"; fi
  got="${line#GATE FAILED: }"; got="${got//,/}"
  if [ "$(sorted $got)" != "$(sorted "$@")" ]; then tail -40 "$log"; fail "$name failed in [$got], expected [$*]"; fi
  counts="$(grep '^test result:' "$log" | tail -1 | sed -e 's/^test result: [A-Za-z]*\. //' -e 's/; 0 measured.*//')"
  echo "ok   $name fails as expected: $got ${counts:+($counts)}"
  note "red $name: failed as expected: $got ${counts:+| cargo $counts}"
}

if [ "$RESUME" -eq 0 ]; then
  say "3/8 The new tests fail without the fixes (2 runs, a few minutes)"
  run_red p95 "$P95_RED" full check:tools check:run-wiring check:readme check:security-md check:changelog rust-warnings cargo-test
  run_red p96 "$P96_RED" full check:security-md check:changelog rust-warnings cargo-test
else
  say "3/8 Skipped (already merged)"
fi

say "4/8 Full check on the finished code"
checkout "$FINAL"
npm run gate --silent 2>&1 | tee "$LOGS/final.log"
code=$?
[ "$code" -eq 0 ] || fail "the full check failed"
grep -q "^GATE PASSED: $GATE_STEPS steps" "$LOGS/final.log" || fail "expected GATE PASSED: $GATE_STEPS steps"
counts="$(grep '^test result:' "$LOGS/final.log" | tail -1 | sed -e 's/^test result: [A-Za-z]*\. //' -e 's/; 0 measured.*//')"
case "$counts" in
  "$CARGO_GREEN") ;;
  *) echo "WARNING: cargo counts are [$counts], expected [$CARGO_GREEN]" ;;
esac
note "full check: GATE PASSED: $GATE_STEPS steps | cargo $counts (expected $CARGO_GREEN)"

say "5/8 Build the app (several minutes, no output is normal)"
: > "$LOGS/before-build"
sleep 1
if ! CI=true npm run build:universal -- --bundles dmg > "$LOGS/build.log" 2>&1; then tail -40 "$LOGS/build.log"; fail "the build failed"; fi
DMG="$REPO/src-tauri/target/universal-apple-darwin/release/bundle/dmg/escanor_${VERSION}_universal.dmg"
[ -f "$DMG" ] || fail "the build made no dmg at $DMG"
[ "$DMG" -nt "$LOGS/before-build" ] || fail "the dmg is older than this build"
mkdir -p "$LOGS/mnt"
if ! hdiutil attach "$DMG" -nobrowse -readonly -noautoopen -mountpoint "$LOGS/mnt" > "$LOGS/attach.log" 2>&1; then cat "$LOGS/attach.log"; fail "could not open the dmg (if it says Resource busy, eject the escanor disk in Finder and run again)"; fi
MOUNTED="$LOGS/mnt"
NEW_APP="$LOGS/mnt/escanor.app"
[ -f "$NEW_APP/Contents/MacOS/escanor" ] || fail "no escanor.app inside the dmg"
ARCHS="$(lipo -archs "$NEW_APP/Contents/MacOS/escanor")" || fail "lipo failed"
case " $ARCHS " in *" x86_64 "*) ;; *) fail "the app is not universal: $ARCHS" ;; esac
case " $ARCHS " in *" arm64 "*) ;; *) fail "the app is not universal: $ARCHS" ;; esac
GOT_VERSION="$(plutil -extract CFBundleShortVersionString raw "$NEW_APP/Contents/Info.plist")" || fail "cannot read the app version"
[ "$GOT_VERSION" = "$VERSION" ] || fail "app version is $GOT_VERSION, expected $VERSION"
DMG_SHA="$(shasum -a 256 "$NEW_APP/Contents/MacOS/escanor" | cut -d' ' -f1)"
echo "ok   version $GOT_VERSION, $ARCHS"
note "app: version $GOT_VERSION, archs $ARCHS"
note "dmg binary sha256: $DMG_SHA"

say "6/8 Merge into main"
git checkout -q main || fail "cannot switch to main"
DETACHED=""
git merge --ff-only -q "$FINAL" || fail "your local main cannot be moved forward to the new code"
[ "$(git rev-parse HEAD)" = "$FINAL" ] || fail "local main is not at $FINAL (it has other commits)"
if [ "$RESUME" -eq 0 ]; then git push -q origin main || fail "git push failed"; fi
[ "$(remote_tip main)" = "$FINAL" ] || fail "main on GitHub is not at $FINAL after the push"
echo "ok   main on GitHub is ${FINAL:0:7}"
note "origin/main: $FINAL"

say "7/8 Back up the old app and install the new one"
quit_app
mkdir -p "$BACKUPS" || fail "cannot create $BACKUPS"
if [ -d "$APP" ]; then
  OLD_SHA="$(shasum -a 256 "$APP/Contents/MacOS/escanor" | cut -d' ' -f1)"
  BACKUP="$BACKUPS/escanor-before-p96-$(date +%m%d-%H%M%S).zip"
  ditto -c -k --keepParent "$APP" "$BACKUP" || fail "backup failed"
  mkdir -p "$LOGS/unzip"
  ditto -x -k "$BACKUP" "$LOGS/unzip" || fail "the backup zip cannot be opened"
  [ "$(shasum -a 256 "$LOGS/unzip/escanor.app/Contents/MacOS/escanor" | cut -d' ' -f1)" = "$OLD_SHA" ] || fail "the backup does not match the old app"
  rm -rf "$LOGS/unzip"
  echo "ok   old app saved and checked: $BACKUP"
  note "backup: $BACKUP (old binary sha256 $OLD_SHA)"
else
  note "backup: no old app at $APP"
fi
rm -rf "$APP.new" "$APP.old"
ditto "$NEW_APP" "$APP.new" || fail "copying the new app failed; the old app is untouched"
if [ -d "$APP" ]; then mv "$APP" "$APP.old" || fail "cannot move the old app aside"; fi
if ! mv "$APP.new" "$APP"; then
  if [ -d "$APP.old" ]; then mv "$APP.old" "$APP"; fi
  fail "install failed; the old app was put back"
fi
rm -rf "$APP.old"
APP_SHA="$(shasum -a 256 "$APP/Contents/MacOS/escanor" | cut -d' ' -f1)"
[ "$APP_SHA" = "$DMG_SHA" ] || fail "installed app differs from the dmg"
echo "ok   installed $APP"
note "installed binary sha256: $APP_SHA (same as dmg)"
cleanup

say "8/8 Delete the finished branches on GitHub"
DELETED=""
LEFT_BEHIND=""
drop() {
  found="$(git ls-remote origin "refs/heads/$1")" || { LEFT_BEHIND="$LEFT_BEHIND $1(could-not-read)"; return 0; }
  tip="$(printf '%s' "$found" | cut -f1)"
  if [ -z "$tip" ]; then return 0; fi
  if [ "$tip" != "$2" ]; then LEFT_BEHIND="$LEFT_BEHIND $1(has-new-commits)"; return 0; fi
  if git push -q origin --delete "$1" >/dev/null 2>&1; then DELETED="$DELETED $1"; else LEFT_BEHIND="$LEFT_BEHIND $1(delete-failed)"; fi
}
drop p95-chat-folders "$P95_GREEN"
drop p95-red-check "$P95_RED"
drop p96-analyze-own-data "$FINAL"
drop p96-red-check "$P96_RED"
if [ -n "$TOOL_SHA" ]; then drop merge-tool-p96 "$TOOL_SHA"; fi
note "deleted branches:${DELETED:- none}"
if [ -n "$LEFT_BEHIND" ]; then note "WARNING not deleted:$LEFT_BEHIND"; fi
note "branches on GitHub now: $(git ls-remote --heads origin | sed 's#.*refs/heads/##' | tr '\n' ' ')"

open "$APP" || true
printf '\n==================== PROOF SUMMARY ====================\n'
cat "$RESULTS"
printf 'ALL STEPS PASSED\n'
printf '\nNow try in Escanor, and tell Claude what you see:\n'
printf '1. New chat: write hello.test.js with one passing test, then run the tests. Allow both cards.\n'
printf '   The write chip should end with: created in chat-<number>, and the tests should pass.\n'
printf '2. Another new chat: run the tests. It should say this chat has no test files.\n'
printf '3. Ask: analyze the folder /Users\n'
printf '   It should be refused with no Allow card, because that folder contains Escanor data.\n'
