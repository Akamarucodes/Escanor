#!/bin/bash
# Fails when `cargo build` prints any warning (or does not build). Run on the Mac from anywhere: bash scripts/check-rust-warnings.sh
cd "$(dirname "$0")/../src-tauri" || exit 2
# shellcheck disable=SC1091
[ -f "$HOME/.cargo/env" ] && source "$HOME/.cargo/env"
touch src/lib.rs # forces a recompile, so warnings are printed again instead of being cached
log=$(mktemp)
cargo build > "$log" 2>&1
code=$?
if [ "$code" -ne 0 ]; then
  echo "FAIL cargo build exit $code"
  tail -30 "$log"
  exit 1
fi
n=$(grep "^warning" "$log" | grep -vc "generated [0-9]* warning")
if [ "$n" -ne 0 ]; then
  echo "FAIL $n warning(s) in cargo build"
  grep -A4 "^warning" "$log" | head -80
  exit 1
fi
echo "ok   cargo build has no warnings"
