# Security

Escanor is a desktop app that lets an AI model call tools on your Mac: analyze a folder with REA, write files, run tests, and remember or forget facts. This page says what the app does to keep that under your control, and where it does not yet.

## Reporting a problem

If you find a security problem, please do not post the details in a public issue. Contact the maintainer privately through GitHub (Akamarucodes) and describe what you found, the steps to repeat it and the version you used. There is no bug bounty and no promised response time; this is a one-person project.

## What is protected

- **Every tool call waits for your Allow.** Analyzing a folder, writing a file, running the sandbox tests, remembering a fact and forgetting a fact each show an Allow card first, and nothing runs until you click Allow. Settings > Activity lists every call that reached an Allow prompt, with what you chose and the result.
- **API keys live in the macOS Keychain** (service `com.vivekkumar.escanor`, one account per provider). A key is never written to a file and is never shown again in the app.
- **File writes stay in one folder.** The agent writes only inside `~/Projects/escanor-sandbox`. Absolute paths, `..` parts, control characters and symlinks that leave that folder are refused, and one write is limited to 200,000 bytes.
- **Sandbox tests run with a limited Node and no network.** The test runner starts Node with `--permission`, so it can read and write only the sandbox folder, and it runs under macOS `sandbox-exec` with every network operation denied. Its environment is cleared except `PATH`, its output is capped, and it is stopped at a timeout. If `sandbox-exec` is missing, the tests are not run: the call fails instead of starting without it.
- **Saved data stays on your Mac.** Chats, facts and the activity log are stored in a local database. The app sends your messages (and any file or picture you attach) to the model provider you chose, using your own key.

## Known limits

These are real gaps in the current version. They are listed so you can decide what to trust.

- **The network denial covers only the test run.** Analyses (REA through `npx`) and your model requests use the network normally.
- **Hidden files are not blocked in the sandbox folder.** A file write is accepted for names such as `.git/hooks/pre-commit`, `.npmrc`, `.envrc` and `.vscode/tasks.json`. They stay inside the sandbox folder, but a tool that later runs there could act on them. Read the path on the Allow card before you click.
- **The run-tests card does not list which files will run.** It shows no path or file list, so you approve "run the tests in the sandbox" without seeing which test files are there.
- **REA is started with `npx -y`.** The pinned REA version is downloaded and run through `npx`, which inherits your normal environment apart from `PATH`. Only analyze folders you are allowed to analyze.
- **There is no content-security policy.** The window's `csp` setting is `null`, so the page is not restricted by one.
- **The interface font comes from Google Fonts.** The first launch contacts Google to load it; without internet a fallback font is used.
- **The app is not signed or notarized.** macOS may refuse to open it the first time, and it has been tested on one Mac only.
- **Tool results go to the model as they are.** Text read from a folder you analyze is passed to the model and could contain instructions aimed at it. The Allow card is the control, so read each one.
