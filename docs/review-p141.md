# p141r: read-only review of `install-app.sh` (Claude B, 2026-12-22)

Reviewed: `install-app.sh` on `origin/merge-tool-install` (f3cf9a7, sha256 `6bdf99c61a394d3180f1e2f96ed2fee715ec6a59da51f2aacc116c606b9e06d6`). The script was not edited. "Reproduced" means run on Linux (bash 5.2, zsh 5.9) with the fake tools and fake folder of `install-app-dry-run.sh`; nothing here has run on a Mac. The existing dry run passes here, 45 of 45.

## F1. An old or foreign build can be installed with ALL STEPS PASSED (reproduced, most serious)

Lines 77 to 87. A build counts as current when the binary's file time is later than the commit time of the last commit that touched the app code. A commit time says when the commit was written, not when the code reached the folder, and nothing records what a build was made from.

- **F1a, the usual merge flow.** A commit is written at 14:00, the person builds at 16:00 from the old `main`, the commit is merged later (`merge-p138.sh` uses `git merge --ff-only`, so the commit keeps 14:00). The script even moves `main` forward itself (lines 61 to 63), then says "using the build that is there" and installs the build of the old code. Reproduced: `OLD-CODE-BUILD` installed, npm not run, summary names the new commit as `main`.
- **F1b, a build from another branch or from unsaved changes.** Build on branch `experiment`, go back to `main`, run the script: `EXPERIMENT-BUILD` is installed. Reproduced. The branch and clean checks of step 2 look at the folder, not at the build.

In both, the PROOF SUMMARY prints `main = <sha>` beside a binary that was not built from it. The version check (line 107) does not help while the version stays 0.3.4.

Possible fix, not tried: after a build, write `git rev-parse HEAD:src HEAD:src-tauri HEAD:package.json HEAD:package-lock.json` to a file next to the app and rebuild unless it matches; or always build. Failing test idea for the dry run: a binary newer than the newest app commit but with no matching record must run npm.

## F2. A failed fetch is ignored, so an outdated `main` passes (reproduced)

Lines 59 to 61. `git fetch -q origin main 2>&1 | tail -2` takes `tail`'s exit status, and the script then compares with the `origin/main` it already had. With the network down and GitHub one commit ahead, it prints git's two error lines in step 2, then `ok   on main at ...` and `ALL STEPS PASSED`. The summary has no word that GitHub was not checked. The same happens, silently, when there is no `origin` or no `origin/main` (reading only).

Possible fix, not tried: stop when the fetch fails.

## F3. Line 144 deletes `escanor.app.old` without looking (reproduced)

`rm -rf "$APP.new" "$APP.old"` runs before the swap.

- **F3a.** `/Applications/escanor.app.old` is a copy the person kept by renaming. It is deleted, with no backup of it anywhere, and the summary does not mention it.
- **F3b.** An earlier run stopped between line 147 and line 148 (window closed, power cut), so only `escanor.app.old` holds the app. The next run says `fresh install` and deletes it. That earlier run had already saved a zip, so the app is still recoverable from it, but the new summary gives no way back and does not name that zip.

Possible fix, not tried: move a leftover `.old` into the backups folder instead of removing it, and stop if `escanor.app` is missing while `escanor.app.old` exists.

## No finding

- **zsh instead of bash:** the whole dry run with `zsh` running the script passes, 45 of 45 (reproduced, zsh 5.9; macOS zsh not tried). macOS `/bin/bash` 3.2 not tried; no newer bash feature seen (reading only).
- **Returning to the old app and the database:** `src-tauri/src/store.rs` has no commit between 4db3294 (installed) and `main` a5eed12, so the old app can still open the database today. The "to go back" lines restore the app only; a later schema change would also need the database copy put back (reading only).
- **Target checks (lines 48 to 51, 129) and backup checks (lines 132 to 135):** no finding.
- **App fails to open (line 165):** still `ALL STEPS PASSED`, but the summary says it could not open the app, so no finding.

## Until F1 is fixed

The PROOF SUMMARY line to read is `build:`. `build: made now ...` means the app was built from the folder as it is. `build: existing build used ...` does not show which code is inside.

## Claude A's verdicts (2026-12-23)

- **F1 (a and b): confirmed and fixed** on the branch `merge-tool-install`. A build is reused only when a record written after that build (the app code of `main` and the binary it made) matches; otherwise it is rebuilt. The script no longer compares file times with commit times.
- **F2: confirmed and fixed.** A failed fetch, or a folder with no `origin`, stops the script before anything is replaced.
- **F3 (a and b): confirmed and fixed.** A leftover `escanor.app.old` is moved into the backups folder. If `escanor.app` is missing while `.old` is there, the script stops and prints the `mv` command that puts it back.
- Proof: 9 new cases of `install-app-dry-run.sh` failed on the old script and pass on the new one (53 of 53, on Linux with fake Mac tools). **Not run on a Mac yet.**
