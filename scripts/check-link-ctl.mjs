// Behaviour tests for src/link-ctl.js: the Copy button next to a link in a reply. Links never open in Escanor, so copying is how one is used.
let m;
try {
  m = await import('../src/link-ctl.js');
} catch (e) {
  console.log('FAIL could not load src/link-ctl.js: ' + e.message);
  process.exit(1);
}

const button = (url) => ({
  textContent: 'Copy', attrs: { 'data-url': url },
  getAttribute(k) { return this.attrs[k]; },
  closest(sel) { return sel === 'button.md-copy' ? this : null; },
});
function setup(write) {
  const written = [];
  const timers = new Map();
  let next = 1;
  const clipboard = write === null ? undefined : { writeText(s) { written.push(s); return write ? write(s) : Promise.resolve(); } };
  const copy = m.createLinkCopy({
    clipboard,
    setTimeout: (fn, ms) => { timers.set(next, { fn, ms }); return next++; },
    clearTimeout: (id) => { timers.delete(id); },
  });
  const fire = () => { for (const [id, x] of [...timers]) { timers.delete(id); x.fn(); } };
  return { copy, written, timers, fire };
}
const tick = () => new Promise((r) => setImmediate(r));

const checks = [];
async function check(name, fn) {
  let ok = false;
  try { ok = (await fn()) === true; } catch (e) { console.log('     threw: ' + (e && e.message)); }
  checks.push([name, ok]);
}

await check('a click on Copy writes the address, inside the click itself', () => {
  const s = setup(); const handled = s.copy(button('https://x.com/a'));
  return handled === true && s.written.length === 1 && s.written[0] === 'https://x.com/a';
});
await check('p230: the Copy button of a code block writes the code, unchanged, not an address', () => {
  const code = '\tx = 1  \n\u202e\n'; const b = button(undefined); b.attrs = { 'data-code': code }; b.getAttribute = function (k) { return k in this.attrs ? this.attrs[k] : null; };
  const s = setup(); s.copy(b);
  return s.written.length === 1 && s.written[0] === code;
});
await check('a click on anything else is ignored', () => {
  const s = setup();
  return s.copy({ closest: () => null }) === false && s.copy(null) === false && s.copy({}) === false && s.written.length === 0;
});
await check('the button says Copied, then Copy again after a moment', async () => {
  const s = setup(); const b = button('https://x.com'); s.copy(b); await tick();
  if (b.textContent !== 'Copied') return false;
  const wait = [...s.timers.values()][0];
  if (!wait || wait.ms < 1000 || wait.ms > 4000) return false;
  s.fire(); return b.textContent === 'Copy';
});
await check('a refused clipboard says Copy failed, never Copied', async () => {
  const s = setup(() => Promise.reject(new Error('denied'))); const b = button('https://x.com'); s.copy(b); await tick();
  return b.textContent === 'Copy failed';
});
await check('a clipboard that throws says Copy failed', async () => {
  const s = setup(() => { throw new Error('no'); }); const b = button('https://x.com'); s.copy(b); await tick();
  return b.textContent === 'Copy failed';
});
await check('no clipboard at all says Copy failed', async () => {
  const s = setup(null); const b = button('https://x.com'); const handled = s.copy(b); await tick();
  return handled === true && b.textContent === 'Copy failed';
});
await check('a second click restarts the wait instead of being cut short by the first', async () => {
  const s = setup(); const b = button('https://x.com'); s.copy(b); await tick(); s.copy(b); await tick();
  return s.timers.size === 1 && b.textContent === 'Copied';
});

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
