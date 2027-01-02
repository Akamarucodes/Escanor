// P276: "What Escanor remembers" in Settings. The facts the person allowed Escanor to save are listed there, and each one can be
// forgotten after a second click. This file holds the window and web checks; the desktop side is tested by cargo (memory_tests).
import { readFileSync } from 'node:fs';

const read = (p) => { try { return readFileSync(p, 'utf8'); } catch (e) { return ''; } };
const checks = [];
const pending = [];
function check(name, fn) {
  const at = checks.push([name, false]) - 1;
  pending.push((async () => { try { checks[at][1] = (await fn()) === true; } catch (e) { console.log('     ' + name + ' threw: ' + (e && e.message || e)); } })());
}
const tick = () => new Promise((r) => setTimeout(r, 0));

const { createMemory } = await import('../src/memory-ctl.js');
const { memoryView, renderMemory } = await import('../src/memory-ui.js');

/* ---- the controller, over a pretend app ---- */
function setup(answer) {
  const calls = [], drawn = [], logged = [];
  const ctl = createMemory({ invoke: (c, a) => { calls.push([c, a]); return answer(c, a); }, render: (d) => drawn.push(d), log: (m) => logged.push(m) });
  return { ctl, calls, drawn, logged, last: () => drawn[drawn.length - 1] };
}
const TEA = { id: 1, text: 'likes tea', created_ms: Date.UTC(2027, 0, 2, 12) };
const MAC = { id: 2, text: 'uses a Mac', created_ms: Date.UTC(2027, 0, 2, 13) };

check('controller: load asks for the list and draws it', async () => {
  const s = setup(() => Promise.resolve([TEA]));
  await s.ctl.load();
  return s.calls.length === 1 && s.calls[0][0] === 'list_memories' && s.last().facts.length === 1 && s.last().error === '';
});
check('controller: forget sends delete_memory with the id, then reads the list again', async () => {
  let facts = [TEA, MAC];
  const s = setup((c, a) => { if (c === 'delete_memory') { facts = facts.filter((f) => f.id !== a.id); return Promise.resolve(true); } return Promise.resolve(facts); });
  await s.ctl.load(); await s.ctl.forget(1);
  return s.calls.map((c) => c[0]).join() === 'list_memories,delete_memory,list_memories' && s.calls[1][1].id === 1 && s.last().facts.length === 1 && s.last().facts[0].id === 2;
});
check('controller: a failed delete is said, and the list still shows what is stored', async () => {
  const s = setup((c) => c === 'delete_memory' ? Promise.reject('disk full') : Promise.resolve([TEA]));
  await s.ctl.load(); await s.ctl.forget(1);
  return /Could not forget that: disk full/.test(s.last().error) && s.last().facts.length === 1 && s.logged.length === 1;
});
check('controller: a failed read is said and keeps what was shown', async () => {
  let ok = true;
  const s = setup(() => ok ? Promise.resolve([TEA]) : Promise.reject(new Error('locked')));
  await s.ctl.load(); ok = false; await s.ctl.load();
  return /Could not read what Escanor remembers: locked/.test(s.last().error) && s.last().facts.length === 1;
});
check('controller: an older answer never replaces a newer one', async () => {
  const answers = [];
  const s = setup(() => new Promise((r) => answers.push(r)));
  const a = s.ctl.load(), b = s.ctl.load();
  await tick(); answers[1]([MAC]); await b; answers[0]([TEA]); await a;
  return s.drawn.length === 1 && s.last().facts[0].id === 2;
});

/* ---- what is drawn ---- */
check('view: only whole facts are kept, with the day they were saved', () => {
  const v = memoryView({ facts: [TEA, null, { id: 'x', text: 'no' }, { id: 3, text: '  ' }, { id: 4, text: 'no date' }], error: '' });
  return v.known === true && v.facts.map((f) => f.id).join() === '1,4' && /^2027-01-02$/.test(v.facts[0].when) && v.facts[1].when === '';
});

function fakeDoc() {
  function element(tag) {
    const el = { tag, className: '', children: [], attrs: {}, listeners: {}, disabled: false, own: '',
      appendChild(c) { this.children.push(c); return c; },
      setAttribute(k, v) { this.attrs[k] = String(v); }, getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }, removeAttribute(k) { delete this.attrs[k]; },
      addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); },
      fire(type, ev) { (this.listeners[type] || []).forEach((fn) => fn(ev || { detail: 1 })); },
      get textContent() { return this.own + this.children.map((c) => c.textContent).join(''); },
      set textContent(v) { this.own = String(v); this.children = []; } };
    return el;
  }
  return { createElement: element };
}
const all = (el, cls) => [el, ...el.children.flatMap((c) => all(c, cls))].filter((n, i, a) => n.className.split(' ').includes(cls));
const find = (el, cls) => el.className.split(' ').includes(cls) ? [el] : el.children.flatMap((c) => find(c, cls));
function draw(data) {
  const doc = fakeDoc(), box = doc.createElement('div'), forgotten = [];
  renderMemory(box, memoryView(data), { forget: (id) => forgotten.push(id) }, doc);
  return { box, forgotten, buttons: find(box, 'mem-forget') };
}

check('render: one row for each fact, its words as plain text, and a Forget button that names it', () => {
  const d = draw({ facts: [TEA, { id: 9, text: '<img src=x onerror=alert(1)>', created_ms: 0 }] });
  const words = find(d.box, 'mem-text').map((n) => n.textContent);
  return words.join('|') === 'likes tea|<img src=x onerror=alert(1)>' && d.buttons.length === 2 && d.buttons[0].textContent === 'Forget' &&
    d.buttons[0].getAttribute('aria-label') === 'Forget: likes tea' && d.buttons[0].getAttribute('type') === 'button';
});
check('render: the first click only asks; the second forgets that fact', () => {
  const d = draw({ facts: [TEA, MAC] }), b = d.buttons[1];
  b.fire('click');
  const asked = d.forgotten.length === 0 && b.textContent === 'Forget it?' && b.getAttribute('aria-label') === 'Confirm: forget uses a Mac';
  b.fire('click');
  return asked && d.forgotten.join() === '2' && b.disabled === true;
});
check('render: the second half of a double click does not confirm', () => {
  const d = draw({ facts: [TEA] }), b = d.buttons[0];
  b.fire('click', { detail: 1 }); b.fire('click', { detail: 2 });
  return b.textContent === 'Forget it?' && d.forgotten.length === 0;
});
check('render: asking about one fact, or leaving it, puts the others back to Forget', () => {
  const d = draw({ facts: [TEA, MAC] }), [a, b] = d.buttons;
  a.fire('click'); b.fire('click');
  const one = a.textContent === 'Forget' && a.getAttribute('aria-label') === 'Forget: likes tea' && b.textContent === 'Forget it?';
  b.fire('blur'); b.fire('click');
  return one && b.textContent === 'Forget it?' && d.forgotten.length === 0;
});
check('render: an empty list says how something gets saved', () => /Nothing saved yet.*remember.*Allow card/.test(draw({ facts: [] }).box.textContent));
check('render: a failed first read does not claim there is nothing saved', () => {
  const text = draw({ facts: null, error: 'Could not read what Escanor remembers: locked' }).box.textContent;
  return /locked/.test(text) && !/Nothing saved/.test(text);
});

/* ---- the page, the app and the web version ---- */
const html = read('src/index.html'), main = read('src/main.js'), lib = read('src-tauri/src/lib.rs'), css = read('src/styles.css');
check('index.html: a heading and #memoryBox in Settings, before Permissions', () =>
  /<h3>What Escanor remembers<\/h3>\s*<div id="memoryBox"><\/div>\s*<h3>Permissions<\/h3>/.test(html));
check('main.js: builds the list through a focus keeper and reads it when Settings opens', () =>
  /var memoryFocus = createFocusKeeper\(\$\("memoryBox"\), document\);/.test(main) && /var memoryCtl = createMemory\(\{/.test(main) &&
  /memoryFocus\(function \(\) \{ renderMemory\(\$\("memoryBox"\), memoryView\(data\)/.test(main) && /function openSettings\(\) \{[^}]*memoryCtl\.load\(\)/.test(main));
check('lib.rs: list_memories and delete_memory are registered', () => /memory_cmd::list_memories/.test(lib) && /memory_cmd::delete_memory/.test(lib));
check('styles.css: rules for the list and for the button that is asking', () => /\.membox \{/.test(css) && /\.mem-forget\[data-armed="yes"\]/.test(css));

const { DESKTOP_ONLY_BOXES } = await import('../web/boot.js');
const { createShim } = await import('../web/shim.js');
check('web: the browser version has no saved facts, so the section is hidden there', () => DESKTOP_ONLY_BOXES.includes('memoryBox'));
check('web: the shim answers the list with nothing and refuses a delete', async () => {
  const shim = createShim({});
  const list = await shim.core.invoke('list_memories');
  const refused = await shim.core.invoke('delete_memory', { id: 1 }).then(() => false, (e) => !/unknown command/.test(String(e)));
  return Array.isArray(list) && list.length === 0 && refused;
});
check('README.md and SECURITY.md say where saved facts can be seen and removed', () =>
  /What Escanor remembers/.test(read('README.md')) && /What Escanor remembers/.test(read('SECURITY.md')));

await Promise.all(pending);
let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' of ' + checks.length + ' checks FAILED' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
