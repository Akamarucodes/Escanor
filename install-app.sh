#!/bin/bash
# install-app.sh: puts the desktop app built from the main branch of your escanor folder into /Applications.
# Before it replaces anything it saves the old app (a zip it opens and compares) and the database. It builds the universal app first when there is no build
# or the build is older than the last change to the app code (a few minutes); otherwise it installs the build that is there. If the swap fails it puts the old app back.
# Overrides for a dry run only: ESCANOR_REPO, ESCANOR_APP (default /Applications/escanor.app), ESCANOR_BACKUPS, ESCANOR_DATA, ESCANOR_NEW_APP.
set -u
REPO="${ESCANOR_REPO:-$HOME/Projects/escanor}"
APP="${ESCANOR_APP:-/Applications/escanor.app}"
BACKUPS="${ESCANOR_BACKUPS:-$HOME/Projects/_app-backups}"
DATA_DIR="${ESCANOR_DATA:-$HOME/Library/Application Support/com.vivekkumar.escanor}"
LABEL="$(date +%m%d-%H%M%S)"
LOGS="$(mktemp -d /tmp/escanor-install.XXXXXX)" || exit 1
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
  printf 'NOT ALL STEPS PASSED. Nothing was replaced unless a line above says installed. Paste this block back to Claude.\n'
  exit 1
}
mtime() {
  local t
  t="$(stat -f %m "$1" 2>/dev/null)"
  case "$t" in ''|*[!0-9]*) t="$(stat -c %Y "$1" 2>/dev/null)" ;; esac
  printf '%s' "$t"
}
quit_app() {
  if pgrep -x escanor >/dev/null 2>&1; then
    echo "...  quitting Escanor"
    osascript -e 'tell application "escanor" to quit' >/dev/null 2>&1
    for i in 1 2 3 4 5 6 7 8 9 10; do pgrep -x escanor >/dev/null 2>&1 || break; sleep 1; done
    if pgrep -x escanor >/dev/null 2>&1; then fail "Escanor is still running. Quit it with Cmd+Q and run the same command again"; fi
  fi
}

say "1/6 Tools, the escanor folder and the target"
if [ -f "$HOME/.cargo/env" ]; then . "$HOME/.cargo/env"; fi
for t in git node shasum lipo plutil ditto osascript pgrep open stat; do
  command -v "$t" >/dev/null 2>&1 || fail "tool not found: $t (this script is for the Mac)"
done
case "$APP" in /?*) ;; *) fail "ESCANOR_APP must be a full path, got: $APP" ;; esac
[ "$(basename "$APP")" = "escanor.app" ] || fail "the app to replace must be called escanor.app, got: $APP"
if [ -e "$APP" ] && [ ! -d "$APP" ]; then fail "$APP exists but is not a folder"; fi
[ -e "$REPO/.git" ] && [ -f "$REPO/src-tauri/tauri.conf.json" ] && grep -q '"com.vivekkumar.escanor"' "$REPO/src-tauri/tauri.conf.json" || fail "$REPO is not the escanor folder (set ESCANOR_REPO)"
cd "$REPO" || fail "cannot enter $REPO"
note "escanor folder: $REPO; app to replace: $APP"

say "2/6 The folder must be on main with no unsaved change to the app code"
[ "$(git rev-parse --abbrev-ref HEAD)" = "main" ] || fail "the folder is not on branch main (git checkout main first): the app would not be what main contains"
DIRTY="$(git status --porcelain -- src src-tauri package.json package-lock.json | head -5 | tr '\n' ' ')"
[ -z "$DIRTY" ] || fail "the app code has uncommitted changes, so a build would not be what main contains: $DIRTY"
if git remote get-url origin >/dev/null 2>&1; then
  git fetch -q origin main 2>&1 | tail -2
  if git rev-parse -q --verify origin/main >/dev/null 2>&1 && [ "$(git rev-parse HEAD)" != "$(git rev-parse origin/main)" ]; then
    if git merge-base --is-ancestor HEAD origin/main; then
      git merge --ff-only -q origin/main || fail "cannot move your main forward to origin/main"
      echo "ok   moved your main forward to origin/main"
    else
      fail "your main has commits that origin/main does not have (or the two have split apart); look at git log before installing"
    fi
  fi
fi
HEAD_SHA="$(git rev-parse HEAD)"
note "main = $HEAD_SHA"
echo "ok   on main at ${HEAD_SHA:0:7}, app code clean"

say "3/6 The universal app: use the build that is there, or build one"
NEW_APP="${ESCANOR_NEW_APP:-$REPO/src-tauri/target/universal-apple-darwin/release/bundle/macos/escanor.app}"
BIN="$NEW_APP/Contents/MacOS/escanor"
CODE_TIME="$(git log -1 --format=%ct -- src src-tauri package.json package-lock.json)"
CODE_TIME="${CODE_TIME:-0}"
NEED_BUILD=0
REASON=""
if [ ! -f "$BIN" ]; then
  NEED_BUILD=1; REASON="there is no build yet"
else
  BIN_TIME="$(mtime "$BIN")"
  [ -n "$BIN_TIME" ] || fail "cannot read the time of the build at $BIN"
  if [ "$BIN_TIME" -lt "$CODE_TIME" ]; then NEED_BUILD=1; REASON="the build is older than the last change to the app code"; fi
fi
if [ "$NEED_BUILD" -eq 1 ]; then
  echo "...  building the universal app ($REASON); this takes a few minutes"
  note "build: made now because $REASON"
  command -v npm >/dev/null 2>&1 || fail "tool not found: npm"
  command -v cargo >/dev/null 2>&1 || fail "tool not found: cargo"
  touch "$LOGS/before-build"
  sleep 1
  if ! CI=true npm run build:universal > "$LOGS/build.log" 2>&1; then tail -40 "$LOGS/build.log"; fail "the build failed"; fi
  [ -f "$BIN" ] || fail "the build made no app at $NEW_APP"
  [ "$BIN" -nt "$LOGS/before-build" ] || fail "the app at $NEW_APP is older than this build"
else
  echo "ok   using the build that is there (newer than the last change to the app code)"
  note "build: existing build used (newer than the last change to the app code)"
fi
ARCHS="$(lipo -archs "$BIN")" || fail "lipo failed"
case " $ARCHS " in *" x86_64 "*) ;; *) fail "the app is not universal: $ARCHS" ;; esac
case " $ARCHS " in *" arm64 "*) ;; *) fail "the app is not universal: $ARCHS" ;; esac
WANT_VERSION="$(node -p "require('./package.json').version")" || fail "cannot read the version from package.json"
GOT_VERSION="$(plutil -extract CFBundleShortVersionString raw "$NEW_APP/Contents/Info.plist")" || fail "cannot read the app version"
[ "$GOT_VERSION" = "$WANT_VERSION" ] || fail "the app says version $GOT_VERSION but package.json says $WANT_VERSION"
NEW_SHA="$(shasum -a 256 "$BIN" | cut -d' ' -f1)"
echo "ok   version $GOT_VERSION, $ARCHS"
note "new app: version $GOT_VERSION, archs $ARCHS, binary sha256 $NEW_SHA"

say "4/6 Back up the database and the old app"
quit_app
mkdir -p "$BACKUPS" || fail "cannot create $BACKUPS"
EVIDENCE_NOW=0
if [ -d "$DATA_DIR/analyses" ]; then EVIDENCE_NOW="$(find "$DATA_DIR/analyses" -maxdepth 1 -type f -name 'analysis-*.json' ! -name '*.stdout.json' 2>/dev/null | wc -l | tr -d ' ')"; fi
if [ -f "$DATA_DIR/escanor.db" ]; then
  DB_BACKUP="$BACKUPS/escanor-db-before-install-$LABEL.db"
  cp -p "$DATA_DIR/escanor.db" "$DB_BACKUP" || fail "could not copy the database"
  [ "$(shasum -a 256 "$DB_BACKUP" | cut -d' ' -f1)" = "$(shasum -a 256 "$DATA_DIR/escanor.db" | cut -d' ' -f1)" ] || fail "the database copy differs from the original"
  for ext in wal shm; do if [ -f "$DATA_DIR/escanor.db-$ext" ]; then cp -p "$DATA_DIR/escanor.db-$ext" "$DB_BACKUP-$ext" || fail "could not copy the database $ext file"; fi; done
  echo "ok   database saved: $DB_BACKUP"
  note "database backup: $DB_BACKUP"
else
  note "database backup: no database file at $DATA_DIR"
fi
BACKUP=""
if [ -d "$APP" ]; then
  [ -f "$APP/Contents/MacOS/escanor" ] || fail "$APP has no Contents/MacOS/escanor, so it is not an Escanor app I know how to back up"
  OLD_SHA="$(shasum -a 256 "$APP/Contents/MacOS/escanor" | cut -d' ' -f1)"
  BACKUP="$BACKUPS/escanor-before-install-$LABEL.zip"
  ditto -c -k --keepParent "$APP" "$BACKUP" || fail "backup failed"
  mkdir -p "$LOGS/unzip"
  ditto -x -k "$BACKUP" "$LOGS/unzip" || fail "the backup zip cannot be opened"
  [ "$(shasum -a 256 "$LOGS/unzip/escanor.app/Contents/MacOS/escanor" | cut -d' ' -f1)" = "$OLD_SHA" ] || fail "the backup does not match the old app"
  rm -rf "$LOGS/unzip"
  echo "ok   old app saved and checked: $BACKUP"
  note "backup: $BACKUP (old binary sha256 $OLD_SHA)"
else
  note "backup: no old app at $APP (fresh install)"
fi

say "5/6 Install"
rm -rf "$APP.new" "$APP.old"
ditto "$NEW_APP" "$APP.new" || { rm -rf "$APP.new"; fail "copying the new app failed; the old app is untouched"; }
[ "$(shasum -a 256 "$APP.new/Contents/MacOS/escanor" | cut -d' ' -f1)" = "$NEW_SHA" ] || { rm -rf "$APP.new"; fail "the copy differs from the built app; the old app is untouched"; }
if [ -d "$APP" ]; then mv "$APP" "$APP.old" || { rm -rf "$APP.new"; fail "cannot move the old app aside; the old app is untouched"; }; fi
if ! mv "$APP.new" "$APP"; then
  if [ -d "$APP.old" ]; then mv "$APP.old" "$APP"; fi
  rm -rf "$APP.new"
  fail "install failed; the old app was put back"
fi
APP_SHA="$(shasum -a 256 "$APP/Contents/MacOS/escanor" | cut -d' ' -f1)"
if [ "$APP_SHA" != "$NEW_SHA" ]; then
  rm -rf "$APP"
  if [ -d "$APP.old" ]; then mv "$APP.old" "$APP"; fi
  fail "the installed app differs from the built app; the old app was put back"
fi
rm -rf "$APP.old"
echo "ok   installed $APP"
note "installed: $APP, binary sha256 $APP_SHA (same as the build)"

say "6/6 Start it and look at the data"
EVIDENCE_AFTER=0
open "$APP" || note "could not open the app by itself; open it from Applications"
sleep 2
if [ -d "$DATA_DIR/analyses" ]; then EVIDENCE_AFTER="$(find "$DATA_DIR/analyses" -maxdepth 1 -type f -name 'analysis-*.json' ! -name '*.stdout.json' 2>/dev/null | wc -l | tr -d ' ')"; fi
note "evidence files in the analyses folder: $EVIDENCE_NOW before, $EVIDENCE_AFTER after"
if [ "$EVIDENCE_AFTER" != "$EVIDENCE_NOW" ]; then note "WARNING: the number of evidence files changed from $EVIDENCE_NOW to $EVIDENCE_AFTER"; fi

printf '\n==================== PROOF SUMMARY ====================\n'
cat "$RESULTS"
printf 'ALL STEPS PASSED\n'
if [ -n "$BACKUP" ]; then
  printf '\nTo go back to the old app: quit Escanor, then run:\n  rm -rf "%s" && ditto -x -k "%s" "%s"\n' "$APP" "$BACKUP" "$(dirname "$APP")"
fi
printf '\nNow check what the new build changed (Live voice, desktop only). Use headphones.\n'
printf '1. Tap Live. The status says CONNECTING... Tap Live again right away, before it says LIVE. Does it go back to off, with no error?\n'
printf '2. Tap Live again and let it connect. Does it say LIVE and answer when you speak?\n'
printf '3. Tap Live to stop it and tap it again at once. Does the second conversation still work (not cut off by the first one ending)?\n'
printf 'Tell Claude what you see and hear, with the exact words of any message.\n'
exit 0
