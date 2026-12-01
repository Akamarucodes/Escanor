# Security

Escanor is a desktop app that lets an AI model call tools on your Mac: analyze a folder with REA, write files, run tests, and remember or forget facts. This page says what the app does to keep that under your control, and where it does not yet.

## Reporting a problem

If you find a security problem, please do not post the details in a public issue. Contact the maintainer privately through GitHub (Akamarucodes) and describe what you found, the steps to repeat it and the version you used. There is no bug bounty and no promised response time; this is a one-person project.

## What is protected

- **Every tool call waits for your Allow.** Analyzing a folder, writing a file, running the sandbox tests, remembering a fact and forgetting a fact each show an Allow card first, and nothing runs until you click Allow. Settings > Activity lists every call that reached an Allow prompt, with what you chose and the result.
- **API keys are kept in a private file readable only by your macOS user.** Each provider has one small file in `~/Library/Application Support/com.vivekkumar.escanor/keys/` (the folder is mode 0700, the files 0600), a key is never shown again in the app, and it is sent only to the provider you chose.
- **File writes stay in one folder.** The agent writes only inside `~/Projects/escanor-sandbox`. Absolute paths, `..` parts, any name that starts with `.` (such as `.git/hooks` or `.npmrc`), backslashes, control and invisible characters, and symlinks are refused, and one write is limited to 200,000 bytes.
- **Sandbox tests run with a limited Node and no network.** The test runner starts Node with `--permission`, so it can read and write only the sandbox folder, and it runs under macOS `sandbox-exec` with every network operation denied. Its environment is cleared except `PATH`, its output is capped, and it is stopped at a timeout. If `sandbox-exec` is missing, the tests are not run: the call fails instead of starting without it.
- **The run-tests card lists what will run.** The run-tests card lists every `*.test.js` file in the sandbox folder with its size, and the run starts only those files; Node's own file discovery is not used. With no test file, or a test file whose path has a pattern character such as `*` or `[` (Node would read it as a pattern and could run other files), the call is refused before you are asked.
- **The window asks the web for nothing of its own.** The interface fonts ship inside the app, and a content-security policy allows only the app's own files, `data:` and `blob:` images and Tauri's IPC. Model requests, REA downloads and voice downloads are made by the app itself and are listed in the README under "What leaves your Mac".
- **Saved data stays on your Mac.** Chats, facts and the activity log are stored in a local database. The app sends your messages (and any file or picture you attach) to the model provider you chose, using your own key.

## Known limits

These are real gaps in the current version. They are listed so you can decide what to trust.

- **The API key files are not encrypted, and the app does not use the macOS Keychain.** An older version kept keys in the Keychain, and macOS asked for the login password again and again because the app is not signed. Now any program that runs as your macOS user can read a key file, and a backup or copy of the folder contains the keys. Remove a key in Settings when you stop using the app, and prefer a key with a spend limit where your provider offers one.
- **The network denial covers only the test run.** Analyses (REA through `npx`) and your model requests use the network normally.
- **Other file names are accepted.** A file such as `run.sh` or `package.json` can be written inside the sandbox folder, and a tool that later runs there could act on it. Read the path and the content on the Allow card before you click.
- **The run-tests card shows file names and sizes, not what is inside the files.** Test files are code. They run with no network and only inside the sandbox folder, but the card does not show their content, so read the earlier write cards.
- **REA is started with `npx -y`.** The pinned REA version is downloaded and run through `npx`, which gets only a short list of environment variables (the home folder and user name, temp folder, language, `PATH`, and proxy and certificate settings), so API keys, tokens and `NODE_OPTIONS` in the app's own environment do not reach it. This is not a sandbox: REA and its npm packages still run as you, so files in your home folder stay readable to them, npm install scripts are not blocked, and the network is open. `npx` does not enforce the package's published integrity value; `npm run verify:rea-pin` compares the value recorded in `rea.rs` with the live registry. Only analyze folders you are allowed to analyze.
- **The policy still allows inline styles.** The window has a content-security policy (own files, `data:` and `blob:` images, Tauri IPC, no scripts from anywhere else), but `style-src` includes `'unsafe-inline'` because the page sets style attributes.
- **The app is not signed or notarized.** macOS may refuse to open it the first time, and it has been tested on one Mac only.
- **The download is universal, but the Intel half is untested.** The release disk image contains Apple Silicon and Intel binaries, but the Intel half has not been run on an Intel Mac.
- **Claude and OpenAI have not been tried with a live paid key.** The provider entries are present, but their end-to-end chat behavior still needs a real paid-key check.
- **Tool results go to the model as they are.** Text read from a folder you analyze is passed to the model and could contain instructions aimed at it. The Allow card is the control, so read each one.
