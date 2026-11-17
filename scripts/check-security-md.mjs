import { readFileSync, existsSync } from 'node:fs';

// SECURITY.md must say how to report a problem and describe the security model as the code really is:
// what is protected, and the limits that are known today. It must not promise things the app does not do
// (signing, a network-proof sandbox, a content-security policy) and must not contain a private email address.
const root = new URL('../', import.meta.url);
const exists = existsSync(new URL('SECURITY.md', root));
const text = exists ? readFileSync(new URL('SECURITY.md', root), 'utf8') : '';
const pkg = readFileSync(new URL('package.json', root), 'utf8');
const lines = text.split('\n');
const headings = lines.filter((l) => /^#{1,3} /.test(l)).map((l) => l.replace(/^#+ /, '').trim().toLowerCase());
const has = (re) => re.test(text);

const checks = [
  ['SECURITY.md exists', exists],
  ['it starts with the title "# Security"', lines[0] === '# Security'],
  ['it has a "Reporting a problem" section', headings.includes('reporting a problem')],
  ['it has a "What is protected" section', headings.includes('what is protected')],
  ['it has a "Known limits" section', headings.includes('known limits')],
  ['it tells people not to post details in a public issue', has(/public issue/i)],
  ['it names the maintainer on GitHub (Akamarucodes)', has(/Akamarucodes/)],
  ['it contains no email address', !/[\w.+-]+@[\w-]+\.[\w.-]+/.test(text)],
  ['it says every tool call waits for Allow and is logged under Settings > Activity', has(/Allow/) && has(/Settings > Activity/)],
  ['it says keys live in the macOS Keychain (service com.vivekkumar.escanor)', has(/Keychain/) && has(/com\.vivekkumar\.escanor/)],
  ['it says file writes are limited to ~/Projects/escanor-sandbox', has(/~\/Projects\/escanor-sandbox/)],
  ['limit: the test runner can reach the network', has(/test runner[^.]*network|network[^.]*test runner/i)],
  ['limit: hidden files and folders such as .git/hooks are not blocked in the sandbox', has(/\.git\/hooks/) && has(/\.npmrc/)],
  ['limit: the run-tests card does not list which files will run', has(/run[- ]tests[^.]*(card|prompt)[^.]*(file|list)/i)],
  ['limit: REA runs through npx -y with the inherited environment', has(/npx -y/) && has(/environment/i)],
  ['limit: no content-security policy (csp is null)', has(/content-security policy|CSP/)],
  ['limit: the interface font is loaded from Google Fonts', has(/Google Fonts/)],
  ['limit: the app is not signed or notarized', has(/not signed/i) && has(/notarized/i)],
  ['it does not claim the sandbox blocks the network', !/(blocks|prevents|stops) (all )?(network|internet)/i.test(text)],
  ['it does not claim a security audit or a guarantee', !/\b(audited|guarantee[sd]?|unbreakable|fully secure)\b/i.test(text)],
  ['package.json lists this check as check:security-md', /"check:security-md":\s*"node scripts\/check-security-md\.mjs"/.test(pkg)],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
