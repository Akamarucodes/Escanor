/* Providers for the web version (P83): the browser build of Escanor has no Rust side, so what provider.rs, provider_cmd.rs and api_key.rs decide for the
   desktop app is written again here. scripts/check-web-providers.mjs holds this copy to the Rust one: every model name must still appear in the Rust
   source, and the key and workspace-ID rules must behave the same.

   Differences from the desktop app, on purpose:
   - Only Gemini and Claude are offered. OpenAI stays desktop-only until a browser call to it has been shown to work (OpenAI's chat endpoint was
     reported as refusing browser requests, and that could not be tried from here).
   - A provider is reached at its own API address (host) from the browser. Claude goes through Anthropic's native Messages API, not the OpenAI-compatible
     layer: on 2026-12-02 the layer answered a browser preflight with 400 "Disallowed CORS origin", the native endpoint with 200 and allow-origin *.
   - The key lives in this browser's local storage (web/store.js), not in a private file.
   Nothing here reads or writes storage and nothing here ever puts a key into a message. */

export const MAX_KEY_CHARS = 300;
export const DEFAULT_PROVIDER_ID = "gemini";
const MAX_WORKSPACE_ID = 100;

export const PROVIDERS = [
  {
    id: "gemini",
    label: "Google Gemini",
    host: "https://generativelanguage.googleapis.com",
    models: ["gemini-flash-lite-latest", "gemma-4-26b-a4b-it"],
    smartModel: "gemini-3.5-flash",
    imageModel: "gemini-flash-lite-latest",
    keyHint: "Get a free key at aistudio.google.com/apikey. It is kept in this browser's local storage on this device (not encrypted) and sent only to Google."
  },
  {
    id: "claude",
    label: "Anthropic Claude",
    host: "https://api.anthropic.com",
    models: ["claude-haiku-5-5"],
    smartModel: "claude-sonnet-5-5",
    imageModel: null,
    keyHint: "Create an API key in the Claude Console; API use is billed separately from a Claude.ai plan. It is kept in this browser's local storage (not encrypted) and sent only to Anthropic."
  }
];

function shown(value) {
  return Array.from(String(value)).slice(0, 40).join("");
}

/* Looks a provider up by its exact id. An unknown id is refused; the message repeats at most 40 characters of it. */
export function providerById(id) {
  var found = typeof id === "string" ? PROVIDERS.filter(function (p) { return p.id === id; })[0] : undefined;
  if (!found) throw new Error("unknown provider: " + shown(id));
  return found;
}

/* The provider for a saved id. A missing, stale or odd id gives the default provider. */
export function providerOrDefault(saved) {
  try { return providerById(saved); } catch (e) { return providerById(DEFAULT_PROVIDER_ID); }
}

/* Whether Settings offers the optional workspace ID field. Only Claude has one. */
export function workspaceIdOffered(provider) {
  return !!provider && provider.id === "claude";
}

/* Checks a workspace ID typed in Settings. Surrounding spaces are removed; an empty value means "none" (null). Only letters, digits, dashes and
   underscores, at most 100 characters, so the value is always a safe header value. The refusal never repeats what was typed. */
export function cleanWorkspaceId(raw) {
  var id = String(raw === null || raw === undefined ? "" : raw).trim();
  if (id === "") return null;
  /* a key pasted into this field would be kept in the browser and sent as a header, as in src-tauri/src/provider.rs */
  if (/^(AIza|sk-)/.test(id)) throw new Error("That looks like an API key, not a workspace ID. Paste it under API key instead.");
  if (id.length > MAX_WORKSPACE_ID || !/^[A-Za-z0-9_-]+$/.test(id)) {
    throw new Error("A workspace ID has only letters, digits, dashes and underscores, and at most 100 characters.");
  }
  return id;
}

/* What a pasted key must look like: surrounding spaces and line breaks are removed; what is left must be one run of printable ASCII characters.
   The error never contains the key. */
export function cleanKey(raw) {
  var key = String(raw === null || raw === undefined ? "" : raw).trim();
  if (key === "") throw new Error("Paste your API key first.");
  if (/\s/.test(key)) throw new Error("A key has no spaces or line breaks inside. Copy it again and paste only the key.");
  if (!/^[\x21-\x7e]+$/.test(key)) throw new Error("The key has characters a key never has. Copy it again and paste only the key.");
  if (key.length > MAX_KEY_CHARS) throw new Error("That is too long for a key (more than " + MAX_KEY_CHARS + " characters). Paste only the key.");
  return key;
}

/* The message shown when the key of the provider in use cannot be read: where to fix it, plus the real reason (cut short). */
export function missingKeyMessage(label, reason) {
  var why = Array.from(String(reason === null || reason === undefined ? "" : reason).trim()).slice(0, 200).join("");
  return "No " + label + " API key is available. Open Settings and add one under API key. (" + why + ")";
}

/* The providers as Settings receives them: no address, no model, no key; only what the screen shows. */
export function providerViews(selectedId, keySaved) {
  return PROVIDERS.map(function (p) {
    return { id: p.id, label: p.label, key_hint: p.keyHint, selected: p.id === selectedId, key_saved: keySaved(p) === true };
  });
}

/* The optional workspace ID field for `provider`. A provider without the field never shows a value. */
export function workspaceView(provider, saved) {
  var offered = workspaceIdOffered(provider);
  return { offered: offered, value: offered && typeof saved === "string" ? saved : "" };
}
