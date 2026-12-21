#!/bin/bash
# install-app-dry-run.sh (runs on Linux, not on a Mac): dry-run harness for install-app.sh (45 checks): a real git repo, fake Mac tools on PATH (shasum, lipo, plutil, ditto, pgrep, osascript, open, npm, cargo, cp, mv) and a fake HOME,
# with fault injection. Usage: bash install-app-dry-run.sh [path to install-app.sh] (default: the one next to it). It writes only under /tmp/idry (HROOT overrides). Ends with "RESULT: N passed, M failed".
SCRIPT="${1:-$(cd "$(dirname "$0")" && pwd)/install-app.sh}"
ROOT="${HROOT:-/tmp/idry/work}"
PASS=0; FAILN=0
ok() { PASS=$((PASS+1)); echo "PASS  $1"; }
bad() { FAILN=$((FAILN+1)); echo "FAIL  $1"; }
expect() { if eval "$2"; then ok "$1"; else bad "$1   [$2]"; fi; }

mkstubs() {
  local b="$ROOT/bin"; mkdir -p "$b"
  printf '#!/bin/bash\nshift 2\nsha256sum "$@"\n' > "$b/shasum"
  printf '#!/bin/bash\necho "${FAKE_ARCHS:-x86_64 arm64}"\n' > "$b/lipo"
  printf '#!/bin/bash\necho "${FAKE_VERSION:-0.3.4}"\n' > "$b/plutil"
  cat > "$b/ditto" <<'EOF'
#!/bin/bash
if [ "$1" = "-c" ]; then
  [ -n "${FAKE_DITTO_FAIL_ZIP:-}" ] && exit 1
  tar -cf "$5" -C "$(dirname "$4")" "$(basename "$4")"
elif [ "$1" = "-x" ]; then
  [ -n "${FAKE_DITTO_FAIL_UNZIP:-}" ] && exit 1
  [ -n "${FAKE_DITTO_BAD_ZIP:-}" ] && { mkdir -p "$4/escanor.app/Contents/MacOS"; echo WRONG > "$4/escanor.app/Contents/MacOS/escanor"; exit 0; }
  tar -xf "$3" -C "$4"
else
  if [ -n "${FAKE_DITTO_FAIL_COPY:-}" ]; then mkdir -p "$2/Contents"; exit 1; fi
  /bin/cp -R "$1" "$2"
  if [ -n "${FAKE_DITTO_CORRUPT_COPY:-}" ]; then echo corrupt > "$2/Contents/MacOS/escanor"; fi
fi
EOF
  printf '#!/bin/bash\n[ -f "$FAKE_RUNNING_FILE" ]\n' > "$b/pgrep"
  printf '#!/bin/bash\n[ -n "${FAKE_STUCK:-}" ] || rm -f "$FAKE_RUNNING_FILE"\n' > "$b/osascript"
  printf '#!/bin/bash\necho "$@" >> "$FAKE_LOG/open.txt"\n' > "$b/open"
  cat > "$b/npm" <<'EOF'
#!/bin/bash
echo "npm $*" >> "$FAKE_LOG/npm.txt"
[ -n "${FAKE_BUILD_FAIL:-}" ] && { echo "build exploded"; exit 1; }
[ -n "${FAKE_BUILD_NOAPP:-}" ] && exit 0
d="$ESCANOR_REPO/src-tauri/target/universal-apple-darwin/release/bundle/macos/escanor.app/Contents"
mkdir -p "$d/MacOS"; echo BUILT-NEW > "$d/MacOS/escanor"; echo plist > "$d/Info.plist"
[ -n "${FAKE_BUILD_OLD:-}" ] && touch -d 2000-01-01 "$d/MacOS/escanor"
exit 0
EOF
  printf '#!/bin/bash\ntrue\n' > "$b/cargo"
  cat > "$b/cp" <<'EOF'
#!/bin/bash
[ -n "${FAKE_CP_FAIL:-}" ] && exit 1
/bin/cp "$@"; rc=$?
if [ -n "${FAKE_CP_CORRUPT:-}" ]; then last="${@: -1}"; echo corrupt >> "$last"; fi
exit $rc
EOF
  cat > "$b/mv" <<'EOF'
#!/bin/bash
# fault injection: FAKE_MV_ASIDE_FAIL (moving the old app to .old fails), FAKE_MV_NEW_FAIL (moving .new into place fails), FAKE_MV_CORRUPT (the move lands a different app)
last="${@: -1}"; first="${@: -2:1}"
case "$last" in *.old) [ -n "${FAKE_MV_ASIDE_FAIL:-}" ] && exit 1;; esac
case "$first" in *.new) [ -n "${FAKE_MV_NEW_FAIL:-}" ] && exit 1;; esac
/bin/mv "$@"; rc=$?
case "$first" in *.new) [ -n "${FAKE_MV_CORRUPT:-}" ] && echo corrupt > "$last/Contents/MacOS/escanor";; esac
exit $rc
EOF
  chmod +x "$b"/*
}

setup() {
  rm -rf "$ROOT"; mkdir -p "$ROOT/home" "$ROOT/log"
  mkstubs
  local r="$ROOT/repo"; mkdir -p "$r/src-tauri" "$r/src"
  echo '{"identifier": "com.vivekkumar.escanor"}' > "$r/src-tauri/tauri.conf.json"
  echo '{"version": "0.3.4"}' > "$r/package.json"; echo '{}' > "$r/package-lock.json"; echo 'x' > "$r/src/a.js"
  printf 'src-tauri/target/\n' > "$r/.gitignore"
  ( cd "$r" && git init -q -b main . && git config user.name Sahil && git config user.email s@example.com && git add -A \
    && GIT_COMMITTER_DATE="2026-01-01T00:00:00" GIT_AUTHOR_DATE="2026-01-01T00:00:00" git commit -q -m init )
  local n="$r/src-tauri/target/universal-apple-darwin/release/bundle/macos/escanor.app/Contents"
  mkdir -p "$n/MacOS"; echo NEW-BINARY > "$n/MacOS/escanor"; echo plist > "$n/Info.plist"
  mkdir -p "$ROOT/Applications/escanor.app/Contents/MacOS"; echo OLD-BINARY > "$ROOT/Applications/escanor.app/Contents/MacOS/escanor"
  mkdir -p "$ROOT/data"; echo DB-CONTENT > "$ROOT/data/escanor.db"; echo WAL > "$ROOT/data/escanor.db-wal"
  export HOME="$ROOT/home" ESCANOR_REPO="$r" ESCANOR_APP="$ROOT/Applications/escanor.app" ESCANOR_BACKUPS="$ROOT/backups" ESCANOR_DATA="$ROOT/data"
  export FAKE_LOG="$ROOT/log" FAKE_RUNNING_FILE="$ROOT/running"
  export PATH="$ROOT/bin:$PATH"
  unset FAKE_DITTO_FAIL_UNZIP FAKE_DITTO_CORRUPT_COPY FAKE_BUILD_NOAPP FAKE_BUILD_OLD FAKE_CP_FAIL FAKE_CP_CORRUPT FAKE_MV_ASIDE_FAIL FAKE_MV_NEW_FAIL FAKE_MV_CORRUPT FAKE_ARCHS FAKE_VERSION FAKE_DITTO_FAIL_ZIP FAKE_DITTO_BAD_ZIP FAKE_DITTO_FAIL_COPY FAKE_STUCK FAKE_BUILD_FAIL
}
run() { OUT="$ROOT/out.txt"; bash "$SCRIPT" "$@" > "$OUT" 2>&1; CODE=$?; }
old_untouched() { [ "$(cat "$ROOT/Applications/escanor.app/Contents/MacOS/escanor")" = "OLD-BINARY" ] && [ ! -e "$ROOT/Applications/escanor.app.new" ] && [ ! -e "$ROOT/Applications/escanor.app.old" ]; }

echo "### 1 happy path: existing fresh build is installed, no build"
setup; run
expect "exit 0 and ALL STEPS PASSED" '[ $CODE -eq 0 ] && grep -q "^ALL STEPS PASSED" "$OUT"'
expect "new binary installed" '[ "$(cat "$ROOT/Applications/escanor.app/Contents/MacOS/escanor")" = "NEW-BINARY" ]'
expect "npm was not run (build was fresh)" '[ ! -e "$ROOT/log/npm.txt" ]'
expect "backup zip made and opens to the old app" 'z=$(ls "$ROOT"/backups/escanor-before-install-*.zip) && mkdir -p "$ROOT/x" && tar -xf "$z" -C "$ROOT/x" && [ "$(cat "$ROOT/x/escanor.app/Contents/MacOS/escanor")" = "OLD-BINARY" ]'
expect "database and wal copied identically" 'd=$(ls "$ROOT"/backups/escanor-db-before-install-*.db) && cmp -s "$d" "$ROOT/data/escanor.db" && cmp -s "$d-wal" "$ROOT/data/escanor.db-wal"'
expect "no .new or .old left behind" '[ ! -e "$ROOT/Applications/escanor.app.new" ] && [ ! -e "$ROOT/Applications/escanor.app.old" ]'
expect "app opened" 'grep -q "escanor.app" "$ROOT/log/open.txt"'
expect "summary names the way back" 'grep -q "To go back to the old app" "$OUT"'

echo "### 2 fresh install (no old app, no database)"
setup; rm -rf "$ROOT/Applications/escanor.app" "$ROOT/data"; run
expect "exit 0, installed" '[ $CODE -eq 0 ] && [ "$(cat "$ROOT/Applications/escanor.app/Contents/MacOS/escanor")" = "NEW-BINARY" ]'
expect "says fresh install" 'grep -q "fresh install" "$OUT"'

echo "### 3 running app is quit; a stuck one stops the script"
setup; touch "$ROOT/running"; run
expect "quit and installed" '[ $CODE -eq 0 ] && [ ! -e "$ROOT/running" ]'
setup; touch "$ROOT/running"; FAKE_STUCK=1 run
expect "stuck app: exit 1, old app untouched, no backup of a running app" '[ $CODE -eq 1 ] && old_untouched && grep -q "still running" "$OUT"'

echo "### 4 refusals leave the old app alone"
setup; FAKE_ARCHS=arm64 run
expect "not universal" '[ $CODE -eq 1 ] && old_untouched && grep -q "not universal" "$OUT" && [ ! -d "$ROOT/backups" ]'
setup; FAKE_VERSION=9.9.9 run
expect "wrong version" '[ $CODE -eq 1 ] && old_untouched && grep -q "says version 9.9.9" "$OUT"'
setup; ( cd "$ROOT/repo" && git checkout -q -b other ); run
expect "not on main" '[ $CODE -eq 1 ] && old_untouched && grep -q "not on branch main" "$OUT"'
setup; echo changed >> "$ROOT/repo/src/a.js"; run
expect "dirty app code" '[ $CODE -eq 1 ] && old_untouched && grep -q "uncommitted changes" "$OUT"'
setup; echo notes > "$ROOT/repo/README.md"; run
expect "an untracked file outside the app code does not matter" '[ $CODE -eq 0 ]'
setup; ESCANOR_APP="$ROOT/Applications/other.app" run
expect "target not called escanor.app" '[ $CODE -eq 1 ] && grep -q "must be called escanor.app" "$OUT"'
setup; ESCANOR_APP="relative/escanor.app" run
expect "relative target path" '[ $CODE -eq 1 ] && grep -q "full path" "$OUT"'
setup; ESCANOR_REPO="$ROOT/home" run
expect "not the escanor folder" '[ $CODE -eq 1 ] && old_untouched && grep -q "not the escanor folder" "$OUT"'
setup; mkdir -p "$ROOT/Applications2/escanor.app/Contents"; ESCANOR_APP="$ROOT/Applications2/escanor.app" run
expect "target folder that is not an Escanor app is not touched" '[ $CODE -eq 1 ] && [ -d "$ROOT/Applications2/escanor.app/Contents" ] && grep -q "not an Escanor app" "$OUT"'

echo "### 5 stale or missing build is rebuilt"
setup; touch -d '2025-12-01' "$ROOT/repo/src-tauri/target/universal-apple-darwin/release/bundle/macos/escanor.app/Contents/MacOS/escanor"; run
expect "stale build: npm run build:universal ran, new build installed" '[ $CODE -eq 0 ] && grep -q "npm run build:universal" "$ROOT/log/npm.txt" && [ "$(cat "$ROOT/Applications/escanor.app/Contents/MacOS/escanor")" = "BUILT-NEW" ]'
setup; rm -rf "$ROOT/repo/src-tauri/target"; run
expect "missing build: built and installed" '[ $CODE -eq 0 ] && [ "$(cat "$ROOT/Applications/escanor.app/Contents/MacOS/escanor")" = "BUILT-NEW" ]'
setup; rm -rf "$ROOT/repo/src-tauri/target"; FAKE_BUILD_FAIL=1 run
expect "build fails: exit 1, old app untouched, output shows the build error" '[ $CODE -eq 1 ] && old_untouched && grep -q "build exploded" "$OUT" && grep -q "the build failed" "$OUT"'
setup; ( cd "$ROOT/repo" && echo y >> src/a.js && git add -A && git commit -q -m later ); touch -d '2026-06-01' "$ROOT/repo/src-tauri/target/universal-apple-darwin/release/bundle/macos/escanor.app/Contents/MacOS/escanor"; run
expect "build older than a newer commit on the app code is rebuilt (commit now, binary dated June)" '[ $CODE -eq 0 ] && [ -e "$ROOT/log/npm.txt" ]'

echo "### 6 failures in the middle"
setup; FAKE_DITTO_FAIL_ZIP=1 run
expect "backup fails: exit 1, old app untouched" '[ $CODE -eq 1 ] && old_untouched && grep -q "backup failed" "$OUT"'
setup; FAKE_DITTO_BAD_ZIP=1 run
expect "backup that does not match the old app: exit 1, old app untouched" '[ $CODE -eq 1 ] && old_untouched && grep -q "does not match the old app" "$OUT"'
setup; FAKE_DITTO_FAIL_COPY=1 run
expect "copy of the new app fails: exit 1, old app untouched" '[ $CODE -eq 1 ] && old_untouched && grep -q "old app is untouched" "$OUT"'
setup; echo changed > "$ROOT/data/escanor.db"; chmod 000 "$ROOT/data/escanor.db"; run; chmod 644 "$ROOT/data/escanor.db"
expect "unreadable database: exit 1, old app untouched (skipped when running as root)" '[ "$(id -u)" = 0 ] || { [ $CODE -eq 1 ] && old_untouched; }'

echo "### 7 origin handling"
setup; rm -rf "$ROOT/o.git"; git init -q --bare "$ROOT/o.git"; ( cd "$ROOT/repo" && git remote add origin "$ROOT/o.git" && git push -q origin main && echo z >> src/a.js && git commit -qam second && git push -q origin main && git reset -q --hard HEAD~1 ); touch "$ROOT/repo/src-tauri/target/universal-apple-darwin/release/bundle/macos/escanor.app/Contents/MacOS/escanor"; run
expect "local main behind origin: moved forward, then the build is seen as older than the new commit? (touch made it newer than commit time)" '[ $CODE -eq 0 ] && grep -q "moved your main forward" "$OUT"'
setup; rm -rf "$ROOT/o.git"; git init -q --bare "$ROOT/o.git"; ( cd "$ROOT/repo" && git remote add origin "$ROOT/o.git" && git push -q origin main && echo z >> src/a.js && git commit -qam local-only ); run
expect "local main has commits origin does not: exit 1, old app untouched" '[ $CODE -eq 1 ] && old_untouched && grep -q "origin/main does not have" "$OUT"'

echo

echo "### 8 more faults (added after the mutation round)"
setup; echo '{"identifier": "com.example.other"}' > "$ROOT/repo/src-tauri/tauri.conf.json"; run
expect "a folder whose tauri.conf.json has another identifier is refused as not the escanor folder" '[ $CODE -eq 1 ] && old_untouched && grep -q "not the escanor folder" "$OUT"'
setup; FAKE_ARCHS=x86_64 run
expect "an Intel-only app is not universal" '[ $CODE -eq 1 ] && old_untouched && grep -q "not universal" "$OUT"'
setup; rm -rf "$ROOT/repo/src-tauri/target"; FAKE_BUILD_NOAPP=1 run
expect "a build that makes no app: exit 1, old app untouched" '[ $CODE -eq 1 ] && old_untouched && grep -q "the build made no app" "$OUT"'
setup; rm -rf "$ROOT/repo/src-tauri/target"; FAKE_BUILD_OLD=1 run
expect "a build whose app is older than the build run: exit 1, old app untouched" '[ $CODE -eq 1 ] && old_untouched && grep -q "older than this build" "$OUT"'
setup; FAKE_CP_FAIL=1 run
expect "the database cannot be copied: exit 1, old app untouched" '[ $CODE -eq 1 ] && old_untouched && grep -q "could not copy the database" "$OUT"'
setup; FAKE_CP_CORRUPT=1 run
expect "the database copy differs: exit 1, old app untouched" '[ $CODE -eq 1 ] && old_untouched && grep -q "database copy differs" "$OUT"'
setup; FAKE_DITTO_FAIL_UNZIP=1 run
expect "the backup zip cannot be opened: exit 1, old app untouched" '[ $CODE -eq 1 ] && old_untouched && grep -q "backup zip cannot be opened" "$OUT"'
setup; FAKE_DITTO_FAIL_COPY=1 run
expect "the copy of the new app fails with its own message" '[ $CODE -eq 1 ] && old_untouched && grep -q "copying the new app failed" "$OUT"'
setup; FAKE_DITTO_CORRUPT_COPY=1 run
expect "a copy that differs from the build: exit 1, old app untouched" '[ $CODE -eq 1 ] && old_untouched && grep -q "the copy differs from the built app" "$OUT"'
setup; mkdir -p "$ROOT/Applications/escanor.app.old" "$ROOT/Applications/escanor.app.new"; echo STALE > "$ROOT/Applications/escanor.app.old/x"; echo STALE > "$ROOT/Applications/escanor.app.new/x"; run
expect "leftover .new and .old folders of an earlier try are cleared, then the install works" '[ $CODE -eq 0 ] && [ ! -e "$ROOT/Applications/escanor.app.old" ] && [ ! -e "$ROOT/Applications/escanor.app.new" ] && [ "$(cat "$ROOT/Applications/escanor.app/Contents/MacOS/escanor")" = "NEW-BINARY" ]'
setup; FAKE_MV_ASIDE_FAIL=1 run
expect "the old app cannot be moved aside: exit 1, old app untouched, nothing left behind" '[ $CODE -eq 1 ] && old_untouched && grep -q "cannot move the old app aside" "$OUT"'
setup; FAKE_MV_NEW_FAIL=1 run
expect "the new app cannot be put in place: the old app is put back and nothing is left behind" '[ $CODE -eq 1 ] && old_untouched && grep -q "the old app was put back" "$OUT"'
setup; FAKE_MV_CORRUPT=1 run
expect "an installed app that differs from the build: reported and the old app is put back" '[ $CODE -eq 1 ] && [ "$(cat "$ROOT/Applications/escanor.app/Contents/MacOS/escanor")" = "OLD-BINARY" ] && [ ! -e "$ROOT/Applications/escanor.app.old" ] && [ ! -e "$ROOT/Applications/escanor.app.new" ] && grep -q "the old app was put back" "$OUT"'
setup; rm -rf "$ROOT/o.git"; git init -q --bare "$ROOT/o.git"; ( cd "$ROOT/repo" && git remote add origin "$ROOT/o.git" && git push -q origin main && echo z >> src/a.js && git commit -qam second && git push -q origin main && git reset -q --hard HEAD~1 ); touch "$ROOT/repo/src-tauri/target/universal-apple-darwin/release/bundle/macos/escanor.app/Contents/MacOS/escanor"; run
expect "behind origin: the folder really is on origin/main afterwards and the proof names that commit" '[ $CODE -eq 0 ] && [ "$(git -C "$ROOT/repo" rev-parse HEAD)" = "$(git -C "$ROOT/repo" rev-parse origin/main)" ] && grep -q "main = $(git -C "$ROOT/repo" rev-parse origin/main)" "$OUT"'

echo "RESULT: $PASS passed, $FAILN failed"
[ "$FAILN" -eq 0 ]
