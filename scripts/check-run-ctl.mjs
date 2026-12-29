// Behaviour tests for the chat run handler (src/run-ctl.js, P56): what happens on the page and in the chat when the app streams
// the events of one answer (text, tool approval cards, tool chips, the REA overlay, evidence, test results) and when the run ends.
// The module runs for real with a small stand-in for the page, so what is checked is what ends up on it, not what the source says.
let m;
try {
  m = await import('../src/run-ctl.js');
} catch (e) {
  console.log('FAIL could not load src/run-ctl.js: ' + e.message);
  process.exit(1);
}

const ANALYZE = 'analyze_javascript_application';
let failed = 0;
const checks = [];
function check(name, fn) {
  let ok = false;
  try { ok = fn() === true; } catch (e) { console.log('     threw: ' + (e && e.message)); }
  checks.push([name, ok]);
}

// A stand-in for page elements: textContent reads like the real one (own text plus the children's), writing replaces the children.
function node(kind) {
  return {
    kind, children: [], parent: null, className: '', _text: '',
    get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); },
    set textContent(v) { this._text = String(v); this.children = []; },
    get lastChild() { return this.children[this.children.length - 1] || null; },
    appendChild(c) { if (c.parent) c.remove(); c.parent = this; this.children.push(c); return c; },
    insertBefore(c, ref) {
      if (c.parent) c.remove();
      const i = this.children.indexOf(ref);
      if (i < 0) throw new Error('insertBefore: the reference is not a child');
      c.parent = this; this.children.splice(i, 0, c); return c;
    },
    remove() { if (this.parent) { this.parent.children.splice(this.parent.children.indexOf(this), 1); this.parent = null; } },
    setAttribute() {},
  };
}

// One answer box with everything the handler needs, and a record of what it did to the outside world.
function setup(opts = {}) {
  const doc = { createElement: node };
  const el = node('reply');
  const body = node('body');
  el.appendChild(body);
  const log = { status: [], md: [], saved: [], voices: [], released: 0, scrolls: 0, orb: [], draws: [], approvals: [], timers: [], cleared: [] };
  const live = new Map();
  let nextTimer = 1;
  let clock = 1000;
  const world = { mode: 'processing' };
  const o = {
    el, body, doc, now: () => clock, world,
    timers: {
      setInterval: (fn, ms) => { const id = nextTimer++; live.set(id, fn); log.timers.push(ms); return id; },
      clearInterval: (id) => { live.delete(id); log.cleared.push(id); },
    },
    setStatus: (s) => log.status.push(s),
    orb: { setTool: (n, t) => log.orb.push(['set', n, t]), clearTool: (t) => log.orb.push(['clear', t]) },
    ui: {
      approvalEl: (req) => { const n = node('approval'); n.req = req; log.approvals.push(req); return n; },
      chipEl: (label, done) => {
        const n = node('chip'); n.className = 'tool' + (done ? ' done' : '');
        n.appendChild(node('dot')); const b = node('b'); b.textContent = label; n.appendChild(b);
        return n;
      },
      testResultEl: (v) => { const n = node('test'); n.view = v; return n; },
      evidenceEl: (ev) => { const n = node('evidence'); n.ev = ev; return n; },
      overlayEl: () => node('overlay'),
      drawOverlay: (elm, state, t) => log.draws.push({ elm, state, t }),
      renderMarkdown: (b, text) => log.md.push(text),
      scrollToEnd: (force) => { log.scrolls++; if (force === true) log.forced = (log.forced || 0) + 1; },
    },
    speech: { begin: (host) => {
      const v = { host, pushed: [], flushes: 0, ends: 0, cancels: 0, statusAtEnd: null };
      log.voices.push(v);
      return { push: (t) => v.pushed.push(t), flush: () => { v.flushes++; }, end: () => { v.ends++; v.statusAtEnd = log.status[log.status.length - 1]; }, cancel: () => { v.cancels++; } };
    } },
    save: (msg) => log.saved.push(msg),
    release: () => { log.released++; },
  };
  const run = m.createRun(o);
  const ev = (e) => run.onEvent(e);
  const kinds = () => el.children.map((c) => c.kind);
  const chips = () => el.children.filter((c) => c.kind === 'chip');
  const chipText = (c) => c.lastChild.textContent;
  const tick = () => { for (const fn of live.values()) fn(); };
  return { run, ev, el, body, log, world, kinds, chips, chipText, tick, live, setClock: (t) => { clock = t; }, doc };
}
const text = (t) => ({ type: 'text', text: t });
const request = (id, name, path, extra) => ({ type: 'toolRequest', id, name, path, ...(extra || {}) });
const start = (id) => ({ type: 'toolStart', id });
const done = (id, name, summary) => ({ type: 'toolDone', id, name, summary });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const STALL = 'gemini-flash-lite-latest: stopped answering while its reply was arriving';

check('run-ctl.js exports createRun, and a run has onEvent, complete, fail and reply', () => {
  const s = setup();
  return typeof m.createRun === 'function' && ['onEvent', 'complete', 'fail', 'reply'].every((n) => typeof s.run[n] === 'function');
});

// ---- text ----
check('the first text chunk puts the orb in speaking mode and clears the status line; the next chunk does not clear it again', () => {
  const s = setup();
  s.ev(text('Hello'));
  const after1 = s.log.status.length;
  s.ev(text(' world'));
  return s.world.mode === 'speaking' && s.log.status[0] === '' && after1 === 1 && s.log.status.length === 1;
});
check('text chunks add up and the markdown is drawn from the whole reply so far, into the reply body', () => {
  const s = setup();
  s.ev(text('Hel')); s.ev(text('lo'));
  return same(s.log.md, ['Hel', 'Hello']) && s.run.reply() === 'Hello';
});
check('text after a tool is separated from the text before it by a blank line, once', () => {
  const s = setup();
  s.ev(text('Before.'));
  s.ev(request('1', 'write_file', 'a.txt', { content: 'x' }));
  s.ev(text('After.')); s.ev(text(' More.'));
  return s.run.reply() === 'Before.\n\nAfter. More.';
});
check('text right after a tool with nothing said before it gets no blank line in front', () => {
  const s = setup();
  s.ev(request('1', 'write_file', 'a.txt', { content: 'x' }));
  s.ev(text('Done.'));
  return s.run.reply() === 'Done.';
});

// ---- tool approval ----
check('toolRequest shows the approval card before the reply body, says it is waiting for the answer and puts the orb in processing', () => {
  const s = setup();
  s.ev(text('Hi')); s.ev(request('7', 'write_file', 'notes.txt', { content: 'abc' }));
  return same(s.kinds(), ['approval', 'body']) && s.log.approvals[0].id === '7' && s.log.approvals[0].content === 'abc'
    && s.log.status[s.log.status.length - 1] === 'WAITING FOR YOUR APPROVAL...' && s.world.mode === 'processing';
});
check('p235: an approval card is shown even to a reader who scrolled up; nothing else forces the scroll', () => {
  const s = setup();
  s.ev(text('Hi')); s.ev(request('7', 'write_file', 'a.txt', { content: 'abc', auto: true })); s.ev(start('7'));
  const quiet = !s.log.forced;
  s.ev(request('8', 'write_file', 'notes.txt', { content: 'abc' })); s.ev(text('x'));
  return quiet && s.log.forced === 1;
});
check('a request that a chat grant allowed shows no card and does not say it is waiting, and its chip appears at toolStart', () => {
  const s = setup();
  s.ev(text('Hi')); s.ev(request('7', 'write_file', 'notes.txt', { content: 'abc', auto: true }));
  const quiet = same(s.kinds(), ['body']) && s.log.approvals.length === 0 && !s.log.status.includes('WAITING FOR YOUR APPROVAL...') && s.world.mode !== 'processing';
  s.ev(start('7'));
  return quiet && same(s.kinds(), ['chip', 'body']) && s.chipText(s.chips()[0]) === 'write_file · notes.txt';
});
check('a granted call still joins the steps of the answer when it is done, and a request without the auto flag still shows its card', () => {
  const s = setup();
  s.ev(request('1', 'run_tests', '', { auto: true })); s.ev(start('1')); s.ev(done('1', 'run_tests', { passed: true, output: '', exit_code: 0 }));
  s.ev(request('2', 'write_file', 'a.js', { content: 'x', scopes: ['chat'] }));
  return s.log.approvals.length === 1 && s.log.approvals[0].id === '2' && same(s.log.approvals[0].scopes, ['chat']);
});
check('toolStart removes the approval card, adds a chip with the tool label before the body, shows the orb tool and the status for that tool', () => {
  const s = setup();
  s.ev(request('7', 'run_tests', '', { content: 'a.test.js' })); s.ev(start('7'));
  return same(s.kinds(), ['chip', 'body']) && s.chipText(s.chips()[0]) === 'run_tests' && s.chips()[0].className === 'tool'
    && s.log.orb.length === 1 && s.log.orb[0][0] === 'set' && s.log.orb[0][1] === 'run_tests' && s.log.orb[0][2] === 1000
    && s.log.status[s.log.status.length - 1] === 'RUNNING TESTS...' && s.world.mode === 'processing';
});
check('toolStart for an id that was never requested changes nothing', () => {
  const s = setup();
  s.ev(start('nope'));
  return same(s.kinds(), ['body']) && s.log.orb.length === 0 && s.log.status.length === 0;
});
check('toolDenied removes the card, leaves a chip that says denied and no finished step, and goes back to THINKING', () => {
  const s = setup();
  s.ev(request('3', 'write_file', 'x/y.txt', { content: 'c' })); s.ev({ type: 'toolDenied', id: '3' });
  s.run.complete();
  return same(s.kinds(), ['chip', 'body']) && s.chipText(s.chips()[0]) === 'write_file · x/y.txt · denied' && s.chips()[0].className === 'tool'
    && s.log.status.includes('THINKING...') && s.log.saved.length === 0;
});

// ---- finished and failed tools ----
check('toolDone turns the chip into a finished chip with the done label and the label is kept as a step of the saved answer', () => {
  const s = setup();
  s.ev(request('1', 'write_file', 'n.txt', { content: 'c' })); s.ev(start('1'));
  s.ev(done('1', 'write_file', { overwrote: false })); s.ev(text('Saved it.')); s.run.complete();
  return s.chips()[0].className === 'tool done' && s.chipText(s.chips()[0]) === 'write_file · n.txt · created'
    && same(s.log.saved[0].steps, ['write_file · n.txt · created']) && s.log.orb.some((x) => x[0] === 'clear')
    && s.log.status.includes('THINKING...');
});
check('a finished run_tests adds a test result card before the body and the saved answer carries the test view', () => {
  const s = setup();
  s.ev(request('1', 'run_tests', '', { content: 'a.test.js' })); s.ev(start('1'));
  s.ev(done('1', 'run_tests', { passed: false, exit_code: 1, output: 'not ok 1', truncated: false }));
  s.ev(text('One test fails.')); s.run.complete();
  const card = s.el.children.find((c) => c.kind === 'test');
  return !!card && card.view.ok === false && card.view.headline === 'Tests failed (exit code 1)' && s.kinds().indexOf('test') < s.kinds().indexOf('body')
    && same(s.log.saved[0].ev, { tests: [card.view] });
});
check('toolDone with evidence rows appends one evidence card after the body; a second result replaces the first, and the saved answer keeps the latest', () => {
  const s = setup();
  const first = { rows: [['a', '1']] }; const second = { rows: [['b', '2']], confidence: 'high' };
  s.ev(request('1', 'inspect', '/p/one', {})); s.ev(start('1')); s.ev(done('1', 'inspect', first));
  s.ev(request('2', 'inspect', '/p/two', {})); s.ev(start('2')); s.ev(done('2', 'inspect', second));
  s.ev(text('Findings.')); s.run.complete();
  const cards = s.el.children.filter((c) => c.kind === 'evidence');
  return cards.length === 1 && cards[0].ev === second && s.el.lastChild === cards[0] && s.log.saved[0].ev === second;
});
check('toolFailed marks the chip as failed with the error cut to 200 characters, and the next text starts a new paragraph', () => {
  const s = setup();
  s.ev(text('Trying.')); s.ev(request('1', 'write_file', 'q.txt', { content: 'c' })); s.ev(start('1'));
  s.ev({ type: 'toolFailed', id: '1', error: 'e'.repeat(500) }); s.ev(text('It failed.'));
  const label = s.chipText(s.chips()[0]);
  return label === 'write_file · q.txt · failed: ' + 'e'.repeat(200) && s.chips()[0].className === 'tool' && s.run.reply() === 'Trying.\n\nIt failed.'
    && s.log.status.includes('THINKING...') && s.log.orb.some((x) => x[0] === 'clear');
});
check('toolFailed for a tool that was never requested still shows one failed chip called "tool call"', () => {
  const s = setup();
  s.ev({ type: 'toolFailed', id: 'zz', error: 'boom' });
  return s.chips().length === 1 && s.chipText(s.chips()[0]) === 'tool call · failed: boom' && s.kinds()[s.kinds().length - 1] === 'body';
});
check('toolFailed removes a waiting approval card (a tool that failed before it started)', () => {
  const s = setup();
  s.ev(request('1', 'write_file', 'q.txt', { content: 'c' })); s.ev({ type: 'toolFailed', id: '1', error: 'no' });
  return same(s.kinds(), ['chip', 'body']) && s.chipText(s.chips()[0]) === 'write_file · q.txt · failed: no';
});

// ---- the REA analysis overlay ----
check('toolStart for the REA analyze tool adds the overlay card before the body, draws it as running and starts a one-second timer; other tools do not', () => {
  const s = setup();
  s.ev(request('a', ANALYZE, '/Users/me/app')); s.ev(start('a'));
  const ok1 = s.kinds().includes('overlay') && s.kinds().indexOf('overlay') < s.kinds().indexOf('body') && s.log.draws.length === 1
    && s.log.draws[0].state.status === 'running' && s.log.draws[0].state.folder === '/Users/me/app' && same(s.log.timers, [1000]);
  const t = setup();
  t.ev(request('1', 'run_tests', '', {})); t.ev(start('1'));
  return ok1 && !t.kinds().includes('overlay') && t.log.timers.length === 0 && t.log.draws.length === 0;
});
check('the timer redraws the overlay with the current time', () => {
  const s = setup();
  s.ev(request('a', ANALYZE, '/p/app')); s.ev(start('a'));
  s.setClock(61000); s.tick();
  const d = s.log.draws[s.log.draws.length - 1];
  return s.log.draws.length === 2 && d.t === 61000;
});
check('progress for the analysis feeds the overlay and the status line (upper case, message cut to 48 characters); progress for another id leaves the overlay alone', () => {
  const s = setup();
  s.ev(request('a', ANALYZE, '/p/app')); s.ev(start('a'));
  s.ev({ type: 'toolProgress', id: 'a', progress: { phase: 'scan', completed: 2, total: 5, message: 'm'.repeat(60), sequence: 1 } });
  const lines = s.log.draws[s.log.draws.length - 1].state.lines;
  const draws = s.log.draws.length;
  s.ev({ type: 'toolProgress', id: 'other', progress: { phase: 'x', sequence: 2 } });
  return lines.length === 1 && /SCAN/.test(lines[0]) && s.log.draws.length === draws
    && s.log.status[s.log.status.length - 2] === 'ANALYZING 2/5 ' + 'M'.repeat(48) && s.log.status[s.log.status.length - 1] === 'ANALYZING';
});
check('toolDone for the analysis stops the timer and draws the overlay as done; the evidence card is added', () => {
  const s = setup();
  s.ev(request('a', ANALYZE, '/p/app')); s.ev(start('a'));
  s.ev(done('a', ANALYZE, { rows: [['k', 'v']] }));
  const d = s.log.draws[s.log.draws.length - 1].state;
  return d.status === 'done' && d.hasEvidence === true && s.live.size === 0 && s.log.cleared.length === 1 && s.kinds().includes('evidence');
});
check('toolFailed for the analysis stops the timer and draws the overlay as failed with the real error', () => {
  const s = setup();
  s.ev(request('a', ANALYZE, '/p/app')); s.ev(start('a'));
  s.ev({ type: 'toolFailed', id: 'a', error: 'REA timed out' });
  const d = s.log.draws[s.log.draws.length - 1].state;
  return d.status === 'failed' && d.error === 'REA timed out' && s.live.size === 0;
});
check('a run that ends while the analysis is still running draws the overlay as failed (the run stopped before REA finished) and stops the timer', () => {
  const s = setup();
  s.ev(request('a', ANALYZE, '/p/app')); s.ev(start('a'));
  s.run.fail('connection lost');
  const d = s.log.draws[s.log.draws.length - 1].state;
  return d.status === 'failed' && d.error === 'the run stopped before REA finished' && s.live.size === 0;
});
check('a run that ends after the analysis finished does not change the finished overlay', () => {
  const s = setup();
  s.ev(request('a', ANALYZE, '/p/app')); s.ev(start('a')); s.ev(done('a', ANALYZE, { rows: [['k', 'v']] }));
  const before = s.log.draws.length;
  s.ev(text('Done.')); s.run.complete();
  return s.log.draws.length === before && s.log.draws[before - 1].state.status === 'done';
});

// ---- the end of a run ----
check('complete with an answer saves it once with its steps and evidence, goes idle, clears the orb tool and the status and releases the chat', () => {
  const s = setup();
  s.ev(text('The answer.')); s.run.complete();
  return s.log.saved.length === 1 && s.log.saved[0].r === 'b' && s.log.saved[0].t === 'The answer.' && same(s.log.saved[0].steps, []) && s.log.saved[0].ev === null
    && s.world.mode === 'idle' && s.log.status[s.log.status.length - 1] === '' && s.log.released === 1 && s.log.orb.some((x) => x[0] === 'clear');
});
check('a run opens one voice under its reply box, and each piece of text goes to it as it arrives', () => {
  const s = setup();
  const one = s.log.voices.length === 1 && s.log.voices[0].host === s.el;
  s.ev(text('Say ')); const early = same(s.log.voices[0].pushed, ['Say ']);
  s.ev(text('this.'));
  return one && early && same(s.log.voices[0].pushed, ['Say ', 'this.']);
});
check('the voice gets the blank line that separates text after a tool, so it has the whole reply', () => {
  const s = setup();
  s.ev(text('Before.')); s.ev(request('1', 'run_tests', '')); s.ev(start('1')); s.ev(done('1', 'run_tests', { passed: true })); s.ev(text('After.'));
  return s.log.voices[0].pushed.join('') === s.run.reply() && s.run.reply() === 'Before.\n\nAfter.';
});
check('a tool request flushes the voice, so the words before an Allow card are spoken', () => {
  const s = setup();
  s.ev(text('May I?')); s.ev(request('1', 'run_tests', ''));
  return s.log.voices[0].flushes === 1;
});
check('a finished answer ends the voice once, after the status line is cleared, and never cancels it', () => {
  const s = setup();
  s.ev(text('Say this.')); s.ev(request('1', 'run_tests', '')); s.run.complete();
  const v = s.log.voices[0];
  return v.ends === 1 && v.cancels === 0 && v.statusAtEnd === '';
});
check('a failed run cancels the voice and does not end it', () => {
  const s = setup();
  s.ev(text('Half')); s.run.fail(STALL);
  return s.log.voices[0].cancels >= 1 && s.log.voices[0].ends === 0;
});
check('the stopped event cancels the voice at once, before the run has ended', () => {
  const s = setup();
  s.ev(text('Half')); s.ev({ type: 'stopped' });
  const now = s.log.voices[0].cancels >= 1;
  s.run.complete();
  return now && s.log.voices[0].ends === 0;
});
check('complete with no answer writes "(the model returned no answer)" into the body, saves nothing, says nothing and still releases the chat', () => {
  const s = setup({ speakOn: true });
  s.run.complete();
  return s.body.textContent === '(the model returned no answer)' && s.log.saved.length === 0 && s.log.voices[0].pushed.length === 0 && s.log.released === 1 && s.world.mode === 'idle';
});
check('fail after part of an answer keeps the text on the page with the error note, saves it once marked as cut off, says nothing and releases the chat', () => {
  const s = setup({ speakOn: true });
  s.body.textContent = 'The first half.';
  s.ev(text('The first half.')); s.run.fail(STALL);
  const note = s.el.children.find((c) => c.className === 'run-error');
  return !!note && note.textContent.includes('Error: ' + STALL) && s.body.textContent === 'The first half.' && same(s.log.saved, [{ r: 'b', steps: [], ev: { cut: 'failed' }, t: 'The first half.' }]) && s.log.voices[0].ends === 0
    && s.log.released === 1 && s.world.mode === 'idle' && s.log.status[s.log.status.length - 1] === '';
});
check('fail with no text shows the error in the body and releases the chat', () => {
  const s = setup();
  s.run.fail(new Error('No Gemini API key is available.'));
  return s.body.textContent === 'Error: No Gemini API key is available.' && s.log.released === 1 && s.log.saved.length === 0;
});
check('fail after a tool finished but before any text saves what ran, with empty text, marked as cut off', () => {
  const s = setup();
  s.ev(request('1', 'write_file', 'n.txt', { content: 'c' })); s.ev(start('1')); s.ev(done('1', 'write_file', { overwrote: false }));
  s.run.fail(STALL);
  return same(s.log.saved, [{ r: 'b', steps: ['write_file · n.txt · created'], ev: { cut: 'failed' }, t: '' }]);
});
check('p177: a finished run that used a tool but sent no closing text is saved, with the line the page shows, so its tool steps survive a restart', () => {
  const s = setup();
  s.ev(request('1', 'write_file', 'n.txt', { content: 'c' })); s.ev(start('1')); s.ev(done('1', 'write_file', { overwrote: false }));
  s.run.complete(false);
  return s.body.textContent === '(the model returned no answer)' && s.log.voices[0].pushed.length === 0
    && same(s.log.saved, [{ r: 'b', steps: ['write_file · n.txt · created'], ev: null, t: '(the model returned no answer)' }]);
});
check('p177: a finished run with no text and only a denied tool still saves nothing', () => {
  const s = setup();
  s.ev(request('1', 'write_file', 'n.txt', { content: 'c' })); s.ev({ type: 'toolDenied', id: '1' });
  s.run.complete(false);
  return s.log.saved.length === 0 && s.log.released === 1;
});
check('a cut off reply keeps its test results and its evidence next to the mark', () => {
  const s = setup();
  s.ev(request('1', 'run_tests', '', { content: 'a.test.js' })); s.ev(start('1')); s.ev(done('1', 'run_tests', { passed: true, output: 'ok 1' }));
  s.ev(request('2', 'inspect', '/p/one', {})); s.ev(start('2')); s.ev(done('2', 'inspect', { rows: [['k', 'v']] }));
  s.ev(text('Half')); s.run.fail(STALL);
  const ev = s.log.saved.length === 1 && s.log.saved[0].ev;
  return !!ev && ev.cut === 'failed' && ev.tests.length === 1 && same(ev.rows, [['k', 'v']]);
});
check('fail with only blank text and no finished tool saves nothing', () => {
  const s = setup();
  s.ev(text('  \n ')); s.run.fail(STALL);
  return s.log.saved.length === 0 && s.log.released === 1;
});
check('the page is scrolled to the end after an event, but not for a toolStart that has nothing to start', () => {
  const s = setup();
  s.ev(text('a')); s.ev(request('1', 'run_tests', '', {}));
  const n = s.log.scrolls;
  s.ev(start('missing'));
  return n === 2 && s.log.scrolls === n;
});
check('an event of an unknown type is ignored without throwing', () => {
  const s = setup();
  s.ev({ type: 'somethingNew', id: '1' }); s.ev(text('ok'));
  return s.run.reply() === 'ok';
});
check('two runs at the same time keep their own state: reply, steps and evidence never mix (no state lives in the module)', () => {
  const a = setup(); const b = setup();
  a.ev(request('1', 'inspect', '/p/one', {})); b.ev(text('Two')); a.ev(start('1'));
  a.ev(done('1', 'inspect', { rows: [['k', 'v']] })); a.ev(text('One')); b.ev(text('.')); a.ev(text('!'));
  a.run.complete(); b.run.complete();
  return a.run.reply() === 'One!' && b.run.reply() === 'Two.' && a.log.saved[0].t === 'One!' && b.log.saved[0].t === 'Two.'
    && same(a.log.saved[0].steps, ['inspect · one']) && same(b.log.saved[0].steps, []) && b.log.saved[0].ev === null && a.log.saved[0].ev !== null;
});

// ---- stopped by the user (P93) ----
const STOPPED = { type: 'stopped' };
const notes = (s) => s.el.children.filter((c) => c.className === 'cut-note');
check('stopped: the partial answer is saved once marked cut "stopped", the note is under it at once, nothing is spoken and the chat is released', () => {
  const s = setup({ speakOn: true });
  s.body.textContent = 'Half an';
  s.ev(text('Half an')); s.ev(STOPPED); s.run.complete();
  return s.log.saved.length === 1 && s.log.saved[0].t === 'Half an' && same(s.log.saved[0].ev, { cut: 'stopped' }) && s.log.voices[0].ends === 0
    && notes(s).length === 1 && notes(s)[0].textContent === 'Incomplete reply: you stopped it.' && s.el.lastChild === notes(s)[0]
    && s.body.textContent === 'Half an' && s.log.released === 1 && s.world.mode === 'idle' && s.log.status[s.log.status.length - 1] === '';
});
check('stopped before anything arrived: nothing is saved, the reply box says it was stopped, and there is no note', () => {
  const s = setup({ speakOn: true });
  s.ev(STOPPED); s.run.complete();
  return s.log.saved.length === 0 && s.body.textContent === '(stopped before there was an answer)' && notes(s).length === 0 && s.log.released === 1;
});
check('stopped after only blank text counts as nothing arrived', () => {
  const s = setup();
  s.ev(text('  ')); s.ev(STOPPED); s.run.complete();
  return s.log.saved.length === 0 && s.body.textContent === '(stopped before there was an answer)';
});
check('stopped after a finished tool and no text: the step is saved with the cut mark, and the page does not claim the model had nothing', () => {
  const s = setup();
  s.ev(request('1', 'write_file', 'n.txt', { content: 'c' })); s.ev(start('1')); s.ev(done('1', 'write_file', { overwrote: false })); s.ev(STOPPED); s.run.complete();
  return s.log.saved.length === 1 && s.log.saved[0].steps.length === 1 && s.log.saved[0].ev.cut === 'stopped' && s.body.textContent === '' && notes(s).length === 1;
});
check('stopped: an Allow card that is still on the page is taken away', () => {
  const s = setup();
  s.ev(text('May I?')); s.ev(request('1', 'run_tests', '')); s.ev(STOPPED); s.run.complete();
  return s.el.children.every((c) => c.kind !== 'approval');
});
check('stopped: the scroll follows the note', () => {
  const s = setup();
  s.ev(text('x')); const before = s.log.scrolls; s.run.complete(); const plain = s.log.scrolls - before;
  const t = setup(); t.ev(text('x')); t.ev(STOPPED); const b2 = t.log.scrolls; t.run.complete();
  return plain === 0 && t.log.scrolls - b2 === 1;
});
check('P94: the command answering that the run was stopped is enough, also when the stopped event has not arrived yet', () => {
  const s = setup({ speakOn: true });
  s.ev(text('Half an')); s.run.complete(true);
  return s.log.saved.length === 1 && same(s.log.saved[0].ev, { cut: 'stopped' }) && s.log.voices[0].ends === 0 && notes(s).length === 1;
});
check('P94: events that arrive after a stopped run has ended change nothing', () => {
  const s = setup();
  s.ev(text('May I?')); s.ev(request('1', 'run_tests', '')); s.run.complete(true);
  const before = JSON.stringify([s.kinds(), s.log.status, s.log.saved.length, s.run.reply()]);
  s.ev({ type: 'toolDenied', id: '1' }); s.ev(text('late')); s.ev(STOPPED);
  return JSON.stringify([s.kinds(), s.log.status, s.log.saved.length, s.run.reply()]) === before;
});
check('P94: a command that answers false finishes the run as usual', () => {
  const s = setup({ speakOn: true });
  s.ev(text('All of it.')); s.run.complete(false);
  return s.log.saved[0].ev === null && s.log.voices[0].ends === 1 && s.log.voices[0].cancels === 0 && notes(s).length === 0;
});

for (const [name, ok] of checks) { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; }
console.log(failed ? failed + ' check(s) failed' : 'all ' + checks.length + ' checks passed');
process.exit(failed ? 1 : 0);
