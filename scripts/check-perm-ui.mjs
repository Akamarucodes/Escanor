import { readFileSync } from 'node:fs';

// Settings > Permissions view (src/perm-ui.js): the saved Always allow folders and one "Blocked" switch per tool.
let m;
let source = '';
try {
  source = readFileSync('src/perm-ui.js', 'utf8');
  m = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
} catch (e) {
  console.log('FAIL could not load src/perm-ui.js: ' + e.message);
  process.exit(1);
}

function makeDoc() {
  function el(tag) {
    return {
      tag, children: [], attrs: {}, className: '', _text: '', checked: false, disabled: false, type: '', listeners: {},
      get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); },
      set textContent(v) { this._text = String(v); this.children = []; },
      appendChild(c) { this.children.push(c); return c; },
      setAttribute(k, v) { this.attrs[k] = String(v); },
      addEventListener(ev, f) { (this.listeners[ev] = this.listeners[ev] || []).push(f); },
      fire(ev) { (this.listeners[ev] || []).forEach((f) => f({ target: this, preventDefault() {} })); },
    };
  }
  return { createElement: el };
}
const t = (f) => { try { return f(); } catch (e) { return false; } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const walk = (n, f) => { f(n); n.children.forEach((c) => walk(c, f)); };
const find = (n, cls) => { const out = []; walk(n, (x) => { if ((' ' + x.className + ' ').includes(' ' + cls + ' ')) out.push(x); }); return out; };

const T0 = new Date(2026, 11, 7, 9, 30).getTime(); // local time, so the check holds in any time zone
const TOOLS = ['analyze_javascript_application', 'write_file', 'read_file', 'read_evidence', 'run_tests', 'remember', 'forget'];
const DATA = {
  grants: [
    { id: 7, tool: 'analyze_javascript_application', folder: '/Users/me/app', created_ms: T0 },
    { id: 3, tool: 'analyze_javascript_application', folder: '/Users/me/other', created_ms: T0 - 86400000 },
  ],
  tools: TOOLS.map((tool) => ({ tool, blocked: tool === 'forget' })),
};
const draw = (data, on) => { const box = makeDoc().createElement('div'); m.renderPermissions(box, m.permissionView(data), on || {}, makeDoc()); return box; };

const checks = [
  ['a failure is shown in the panel as an alert, with what was loaded before', t(() => { const box = draw({ grants: DATA.grants, tools: DATA.tools, error: 'Could not save that change: busy' }); const e = find(box, 'kp-error'); return e.length === 1 && e[0].textContent === 'Could not save that change: busy' && e[0].attrs.role === 'alert' && find(box, 'perm-tool').length === 7; })],
  ['when nothing could be loaded the panel does not claim that no folders are saved', t(() => { const box = draw({ error: 'Could not load the permissions: busy' }); return box.textContent.includes('permissions: busy') && !box.textContent.includes('No folders are saved'); })],
  ['grants keep their order and carry id, a readable tool label, the folder and a local YYYY-MM-DD HH:MM time', t(() => { const v = m.permissionView(DATA); return same(v.grants.map((g) => g.id), [7, 3]) && v.grants[0].tool === 'Analyze app' && v.grants[0].folder === '/Users/me/app' && v.grants[0].when === '2026-12-07 09:30'; })],
  ['tools keep their order with a label and a blocked flag that is true only for true', t(() => { const v = m.permissionView(DATA); return same(v.tools.map((x) => x.tool), TOOLS) && same(v.tools.map((x) => x.blocked), [false, false, false, false, false, false, true]) && same(v.tools.map((x) => x.label), ['Analyze app', 'Write file', 'Read file', 'Read evidence', 'Run tests', 'Remember', 'Forget']); })],
  ['a blocked flag that is not the boolean true (1, "true", null) counts as not blocked', t(() => [1, 'true', null, undefined, {}].every((b) => m.permissionView({ grants: [], tools: [{ tool: 'remember', blocked: b }] }).tools[0].blocked === false))],
  ['grants that are not objects, lack a numeric id or a folder text, or name no tool are skipped', t(() => m.permissionView({ grants: [null, 5, { id: 'x', tool: 'remember', folder: '/a' }, { id: 1, tool: 'remember' }, { id: 2, folder: '/a' }, DATA.grants[0]], tools: [] }).grants.length === 1)],
  ['tools that are not objects or have no tool name are skipped', t(() => m.permissionView({ grants: [], tools: [null, 3, { blocked: true }, { tool: '' }, DATA.tools[0]] }).tools.length === 1)],
  ['anything that is not the expected shape gives an empty view', t(() => [undefined, null, 'x', 5, [], {}].every((d) => { const v = m.permissionView(d); return v.grants.length === 0 && v.tools.length === 0; }))],
  ['an unknown tool shows its own name, cut to 40 characters', t(() => m.permissionView({ grants: [], tools: [{ tool: 'x'.repeat(60), blocked: false }] }).tools[0].label === 'x'.repeat(40))],
  ['the box gets class "permbox" and is redrawn, never appended to', t(() => { const box = makeDoc().createElement('div'); m.renderPermissions(box, m.permissionView(DATA), {}, makeDoc()); m.renderPermissions(box, m.permissionView(DATA), {}, makeDoc()); return box.className === 'permbox' && find(box, 'perm-grant').length === 2 && find(box, 'perm-tool').length === 7; })],
  ['one row per saved folder, each showing the tool, the folder and the time', t(() => { const b = draw(DATA); const rows = find(b, 'perm-grant'); return rows.length === 2 && /Analyze app/.test(rows[0].textContent) && rows[0].textContent.includes('/Users/me/app') && rows[0].textContent.includes('2026-12-07 09:30'); })],
  ['no saved folders: a plain line says none are saved, and the tool switches are still drawn', t(() => { const b = draw({ grants: [], tools: DATA.tools }); return find(b, 'perm-empty').length === 1 && /No folders are saved/i.test(b.textContent) && find(b, 'perm-grant').length === 0 && find(b, 'perm-tool').length === 7; })],
  ['each folder row has one Revoke button that calls on.revoke with that grant id', t(() => { const calls = []; const b = draw(DATA, { revoke: (id) => calls.push(id) }); const btns = find(b, 'perm-revoke'); btns[1].fire('click'); btns[0].fire('click'); return btns.length === 2 && btns.every((x) => x.tag === 'button' && x.textContent === 'Revoke') && same(calls, [3, 7]); })],
  ['each tool has one checkbox labelled Blocked, ticked only for a blocked tool', t(() => { const b = draw(DATA); const boxes = find(b, 'perm-block'); return boxes.length === 7 && boxes.every((x) => x.tag === 'input' && x.type === 'checkbox') && same(boxes.map((x) => x.checked), [false, false, false, false, false, false, true]) && find(b, 'perm-tool').every((r) => /Blocked/.test(r.textContent)); })],
  ['changing a checkbox calls on.block with the tool name and the new checked state', t(() => { const calls = []; const b = draw(DATA, { block: (tool, on) => calls.push([tool, on]) }); const boxes = find(b, 'perm-block'); boxes[1].checked = true; boxes[1].fire('change'); boxes[6].checked = false; boxes[6].fire('change'); return same(calls, [['write_file', true], ['forget', false]]); })],
  ['a click with no handler given does nothing and does not throw', t(() => { const b = draw(DATA, {}); find(b, 'perm-revoke')[0].fire('click'); const c = find(b, 'perm-block')[0]; c.checked = true; c.fire('change'); return true; })],
  ['every checkbox has an accessible name that includes the tool label', t(() => { const b = draw(DATA); return find(b, 'perm-block').every((x, i) => /Blocked/.test(x.attrs['aria-label'] || '') && (x.attrs['aria-label'] || '').includes(m.permissionView(DATA).tools[i].label)); })],
  ['markup in a folder name stays plain text', t(() => { const evil = '<img src=x onerror=alert(1)>'; const b = draw({ grants: [{ id: 1, tool: 'analyze_javascript_application', folder: evil, created_ms: T0 }], tools: [] }); return find(b, 'perm-folder')[0].textContent === evil; })],
  ['perm-ui.js builds nodes without innerHTML, outerHTML or insertAdjacentHTML', source.length > 0 && !/innerHTML|outerHTML|insertAdjacentHTML/.test(source)],
];

let failed = 0;
for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
