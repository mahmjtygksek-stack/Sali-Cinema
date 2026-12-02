// Execute the real overlay functions/listeners with a small offline DOM/IPC fixture.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'desktop/player-overlay.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'desktop/player-overlay.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'desktop/player-overlay.css'), 'utf8');
const tree = ts.createSourceFile('player-overlay.js', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
const functions = new Map(), listeners = new Map();
const visit = node => {
  if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer)
    functions.set(node.name.text, node.initializer.getText(tree));
  if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)
    && node.expression.name.text === 'addEventListener') {
    const target = node.expression.expression.getText(tree), event = node.arguments[0]?.text;
    if (event && node.arguments[1]) listeners.set(target + ':' + event, node.arguments[1].getText(tree));
  }
  ts.forEachChild(node, visit);
};
visit(tree);
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const tick = () => new Promise(resolve => setImmediate(resolve));
const scopeOne = 'a'.repeat(64), scopeTwo = 'b'.repeat(64), scopeThree = 'c'.repeat(64);
const scopedSessionKey = (scope = scopeOne, session = 'session-one', mediaPath = 'fixture-path') => `${session}|${mediaPath}|${scope}`;
let groups = 0;
const test = async (name, run) => { await run(); groups++; console.log('PASS ' + name); };

function fixture(initial = {}) {
  const document = { activeElement: null, getElementById: id => nodes[id], createElement: tag => new Element('', tag) };
  class Element {
    constructor(id = '', tag = 'button', classes = '') {
      this.id = id; this.tagName = tag; this.disabled = false; this.hidden = false;
      this.textContent = ''; this.attributes = {}; this.children = []; this.parentElement = null; this.dataset = {};
      const values = new Set(classes.split(' ').filter(Boolean));
      this.classList = { contains: value => values.has(value), add: value => values.add(value),
        remove: value => values.delete(value), toggle(value, enabled) {
          if (enabled) values.add(value); else values.delete(value);
        } };
      this.style = { setProperty() {} }; this.listeners = {};
    }
    setAttribute(name, value) { this.attributes[name] = value; }
    append(...children) { children.forEach(child => { child.parentElement = this; this.children.push(child); }); }
    focus() { document.activeElement = this; }
    scrollIntoView() { this.scrolled = true; }
    matches(selector) {
      selector = selector.trim();
      if (selector.includes(':not(:disabled)') && this.disabled) return false;
      selector = selector.replace(':not(:disabled)', '');
      if (selector.startsWith('.')) return this.classList.contains(selector.slice(1));
      if (selector.startsWith('[role=')) return selector.includes("'" + this.attributes.role + "'");
      return selector === this.tagName;
    }
    closest(selector) {
      for (let node = this; node; node = node.parentElement)
        if (selector.split(',').some(value => node.matches(value))) return node;
      return null;
    }
    querySelectorAll(selector) {
      return this.children.flatMap(node => [node, ...node.querySelectorAll(selector)])
        .filter(node => selector.split(',').some(value => node.matches(value)));
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
    addEventListener(event, handler) { this.listeners[event] = handler; }
    click() { if (!this.disabled) return this.listeners.click?.({ target: this }); }
  }
  const nodes = {}, node = (id, tag, classes) => nodes[id] = new Element(id, tag, classes);
  const menu = node('subtitle-menu', 'div'); menu.setAttribute('role', 'menu');
  const importButton = node('subtitle-import-button', 'button', 'subtitle-import-button');
  const earlier = node('subtitle-earlier-button', 'button', 'subtitle-sync-button');
  const later = node('subtitle-later-button', 'button', 'subtitle-sync-button');
  const reset = node('subtitle-reset-button', 'button', 'subtitle-sync-button');
  const track = node('subtitle-track', 'button', 'track-option');
  menu.children = [importButton, earlier, later, reset, track];
  menu.children.forEach(button => { button.parentElement = menu; });
  const body = node('body', 'body'); body.focus();
  let backendSnapshot = { active: true, sessionId: 'session-one', mediaPath: 'fixture-path',
    subtitleId: 2, subtitleVisible: true, subtitleDelay: 0, subtitleSyncKey: scopeOne,
    duration: 0, position: 0, tracks: [], ...initial };
  const calls = [], toasts = [], seeks = [], closed = [];
  const context = vm.createContext({ document, Element, Intl, console,
    latestSnapshot: null, subtitleDelayAcknowledged: null, subtitleDelayTarget: null,
    pendingSubtitleDelay: null, subtitleDelayWritePromise: null, subtitleDelayWriteSessionKey: '',
    subtitleDelaySessionKey: '', subtitleDelayGeneration: 0, subtitleDelayRevision: 0,
    subtitleMediaSessionKey: '', subtitleMediaGeneration: 0,
    subtitleImportPending: false, trackSelectionPending: false, openTrackMenuType: 'sub',
    polling: false, volumeRevision: 0, volumeEditing: false, volumeWritePromise: null,
    videoColorRevision: 0, updateVideoColorSnapshot() {},
    mutePending: false, pendingVolume: null, volumeTimer: 0, seeking: false,
    subtitleMenu: menu, subtitleImportButton: importButton, subtitleEarlierButton: earlier,
    subtitleLaterButton: later, subtitleResetButton: reset,
    subtitleDelayLabel: node('subtitle-delay-label', 'output'), subtitleSync: node('subtitle-sync', 'div'),
    subtitleImportStatus: node('subtitle-import-status', 'div'),
    revealControls() {}, showToast: value => toasts.push(value),
    getLanguageName: value => value || '',
    updateIntroButton() {}, checkStoryboardCache() {}, updateTimelineVisual() {},
    queueRelativeSeek: value => seeks.push(value), changeWindowMode() {},
    renderTrackMenu() {}, positionTrackMenu() {},
    closeTrackMenus: options => { closed.push(options); context.openTrackMenuType = ''; },
    window: { requestAnimationFrame() {} },
    api: { async command(action, payload) {
      assert.equal(typeof payload, 'object');
      assert.equal(payload.syncKey, backendSnapshot.subtitleSyncKey);
      const value = payload.seconds;
      calls.push({ action, value, payload });
      if (action === 'set-subtitle-delay') backendSnapshot = { ...backendSnapshot, subtitleDelay: value };
      return { ok: true, persisted: true, sessionId: backendSnapshot.sessionId, snapshot: { ...backendSnapshot } };
    }, async getStatus() { return { ...backendSnapshot }; } }
  });
  for (const name of ['timeline', 'currentTimeNode', 'durationTimeNode', 'remainingTimeNode', 'playIcon',
    'playButton', 'centerPlay', 'qualityLabel', 'codecLabel', 'metaNode', 'audioLabel', 'subtitleLabel',
    'audioButton', 'subtitleButton', 'speedLabel', 'volumeSlider', 'muteButton', 'fitButton', 'pipButton', 'fullscreenButton'])
    context[name] = node(name, name.endsWith('Button') ? 'button' : 'div');
  node('speed-button', 'button');
  const names = ['formatTime', 'getTrackLabel', 'isSubtitleDisabled', 'getSubtitleMediaSessionKey', 'getSubtitleDelaySessionKey',
    'getKnownSubtitleDelay', 'canAdjustSubtitleDelay', 'updateSubtitleDelayControls', 'updateSubtitleDelaySnapshot',
    'moveTrackOptionFocus', 'createTrackOption', 'updateInterface', 'pollStatus', 'issueCommand', 'flushSubtitleDelay',
    'queueSubtitleDelay', 'handleSubtitleSyncKeydown'];
  for (const name of names) {
    assert.ok(functions.has(name), 'Actual overlay function missing: ' + name);
    vm.runInContext(name + ' = (' + functions.get(name) + ')', context);
  }
  for (const [name, button] of [['subtitleEarlierButton', earlier], ['subtitleLaterButton', later], ['subtitleResetButton', reset]]) {
    button.addEventListener('click', vm.runInContext('(' + listeners.get(name + ':click') + ')', context));
    button.addEventListener('keydown', event => context.handleSubtitleSyncKeydown(button, event));
  }
  importButton.addEventListener('click', vm.runInContext('(' + listeners.get('subtitleImportButton:click') + ')', context));
  importButton.addEventListener('keydown', vm.runInContext('(' + listeners.get('subtitleImportButton:keydown') + ')', context));
  const globalKeydown = vm.runInContext('(' + listeners.get('window:keydown') + ')', context);
  const key = (button, value, repeat = false) => {
    const event = { target: button, key: value, repeat, prevented: false, stopped: false,
      preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; } };
    button.listeners.keydown?.(event);
    if (!event.stopped) globalKeydown(event);
    return event;
  };
  context.updateInterface(backendSnapshot);
  return { context, calls, toasts, seeks, closed, document, nodes, earlier, later, reset, importButton, track, key,
    snapshot: () => ({ ...backendSnapshot }), setSnapshot: value => { backendSnapshot = { ...backendSnapshot, ...value }; },
    settle: async () => { if (context.subtitleDelayWritePromise) await context.subtitleDelayWritePromise; await tick(); } };
}

(async () => {
  await test('static sync row is between import status and tracks; small menu remains scrollable', () => {
    const status = html.indexOf('id="subtitle-import-status"'), sync = html.indexOf('id="subtitle-sync"');
    assert.ok(status < sync && sync < html.indexOf('id="subtitle-options"'));
    assert.match(html, /Geç geliyorsa erkene al\./);
    assert.match(css, /#subtitle-menu\s*\{[^}]*overflow-y:\s*auto/s);
    assert.match(css, /#subtitle-menu \.track-menu-options\s*\{[^}]*min-height:\s*48px/s);
    assert.ok(!functions.get('updateSubtitleDelayControls').includes('replaceChildren'));
  });
  await test('negative earlier, positive later and reset are acknowledged in Turkish seconds', async () => {
    const f = fixture(); assert.equal(f.context.subtitleDelayLabel.textContent, '+0,0 sn');
    f.earlier.click(); await f.settle(); assert.equal(f.context.subtitleDelayLabel.textContent, '-0,5 sn');
    f.later.click(); await f.settle(); assert.equal(f.context.subtitleDelayLabel.textContent, '+0,0 sn');
    f.later.click(); await f.settle(); assert.equal(f.context.subtitleDelayLabel.textContent, '+0,5 sn');
    f.reset.click(); await f.settle(); assert.equal(f.context.subtitleDelayLabel.textContent, '+0,0 sn');
    assert.deepEqual(f.calls.map(call => call.value), [-0.5, 0, 0.5, 0]);
    assert.ok(f.calls.every(call => call.action === 'set-subtitle-delay'));
    for (const call of f.calls) {
      assert.deepEqual(Object.keys(call.payload).sort(), ['seconds', 'syncKey']);
      assert.equal(call.payload.syncKey, scopeOne);
      assert.equal(call.payload.seconds, call.value);
    }
  });
  await test('rapid steps serialize/coalesce without displaying an unacknowledged value', async () => {
    const f = fixture(), first = deferred(); let active = 0, maximum = 0;
    f.context.api.command = async (action, payload) => {
      const value = payload.seconds;
      f.calls.push({ action, value, payload }); active++; maximum = Math.max(maximum, active);
      if (f.calls.length === 1) await first.promise;
      f.setSnapshot({ subtitleDelay: value }); active--;
      return { ok: true, persisted: true, sessionId: f.snapshot().sessionId, snapshot: f.snapshot() };
    };
    f.later.click(); f.later.click(); f.later.click(); f.earlier.click();
    assert.equal(f.context.subtitleDelayLabel.textContent, '+0,0 sn');
    first.resolve(); await f.settle();
    assert.deepEqual(f.calls.map(call => call.value), [0.5, 1]); assert.equal(maximum, 1);
    assert.equal(f.context.subtitleDelayLabel.textContent, '+1,0 sn');
  });
  await test('bridge delay ACK preserves current fullscreen and PiP indicators', async () => {
    const f = fixture({ fullscreen: true, pip: true }), status = deferred();
    f.context.api.getStatus = () => status.promise;
    f.context.api.command = async (action, payload) => {
      const value = payload.seconds;
      f.setSnapshot({ subtitleDelay: value }); const snapshot = f.snapshot();
      delete snapshot.fullscreen; delete snapshot.pip;
      return { ok: true, persisted: true, sessionId: snapshot.sessionId, snapshot };
    };
    f.later.click(); await f.settle();
    assert.equal(f.context.latestSnapshot.fullscreen, true);
    assert.equal(f.context.latestSnapshot.pip, true);
    assert.equal(f.context.fullscreenButton.attributes['aria-pressed'], 'true');
    assert.equal(f.context.pipButton.attributes['aria-pressed'], 'true');
    status.resolve(f.snapshot()); await tick();
  });
  await test('reset and a following step coalesce correctly during an outstanding write', async () => {
    const f = fixture({ subtitleDelay: 1.5 }), first = deferred();
    f.context.api.command = async (action, payload) => {
      const value = payload.seconds;
      f.calls.push({ action, value, payload }); if (f.calls.length === 1) await first.promise;
      f.setSnapshot({ subtitleDelay: value }); return { ok: true, persisted: true, sessionId: f.snapshot().sessionId, snapshot: f.snapshot() };
    };
    f.earlier.click(); f.reset.click(); f.later.click();
    assert.equal(f.context.subtitleDelayLabel.textContent, '+1,5 sn');
    first.resolve(); await f.settle();
    assert.deepEqual(f.calls.map(call => call.value), [1, 0.5]);
    assert.equal(f.context.subtitleDelayLabel.textContent, '+0,5 sn');
  });
  await test('both bounds clamp, disable outward steps and preserve menu focus', async () => {
    for (const [value, buttonName, expected] of [[119.75, 'later', 120], [-119.75, 'earlier', -120]]) {
      const f = fixture({ subtitleDelay: value }); f[buttonName].focus();
      f[buttonName].click(); await f.settle();
      assert.equal(f.calls[0].value, expected); assert.equal(f[buttonName].disabled, true);
      assert.notEqual(f.document.activeElement, f[buttonName]);
      assert.equal(f.document.activeElement.disabled, false);
      f[buttonName].click(); assert.equal(f.calls.length, 1);
    }
  });
  await test('failed and invalid ACKs retain the last confirmed value and allow retry', async () => {
    for (const kind of ['reject', 'not-ok', 'truthy-ok', 'not-persisted', 'wrong-top-level-session',
      'different-delay', 'unknown-delay', 'wrong-session', 'wrong-scope', 'missing-scope']) {
      const f = fixture(), pending = deferred();
      f.context.api.command = async (action, payload) => {
        const value = payload.seconds;
        f.calls.push({ action, value, payload }); await pending.promise;
        if (kind === 'reject') throw new Error('fixture IPC failure');
        return { ok: kind === 'truthy-ok' ? 'true' : kind !== 'not-ok', persisted: kind !== 'not-persisted',
          sessionId: kind === 'wrong-top-level-session' ? 'other-session' : 'session-one', snapshot: { ...f.snapshot(),
          subtitleDelay: kind === 'unknown-delay' ? null : kind === 'different-delay' ? 0.75 : 0.5,
          subtitleSyncKey: kind === 'wrong-scope' ? scopeTwo : kind === 'missing-scope' ? '' : scopeOne,
          sessionId: kind === 'wrong-session' ? 'other-session' : 'session-one' } };
      };
      f.later.click(); f.later.click(); pending.resolve(); await f.settle();
      assert.equal(f.calls.length, 1, kind + ': queued writes must stop after failure');
      assert.equal(f.context.subtitleDelayLabel.textContent, '+0,0 sn');
      assert.deepEqual(f.toasts, ['İşlem uygulanamadı. Tekrar deneyin.']);
      assert.equal(f.context.pendingSubtitleDelay, null);
      f.context.api.command = async (action, payload) => { f.setSnapshot({ subtitleDelay: payload.seconds }); return { ok: true, persisted: true, sessionId: f.snapshot().sessionId, snapshot: f.snapshot() }; };
      f.later.click(); await f.settle(); assert.equal(f.context.subtitleDelayAcknowledged, 0.5);
    }
  });
  await test('pending polls cannot undo a completed ACK or disable it with stale inactivity', async () => {
    for (const active of [true, false]) {
      const f = fixture(), oldRead = deferred(); let reads = 0;
      f.context.api.getStatus = () => ++reads === 1 ? oldRead.promise : Promise.resolve(f.snapshot());
      const polling = f.context.pollStatus(); f.later.click(); await f.settle();
      oldRead.resolve({ ...f.snapshot(), active, subtitleDelay: 0 }); await polling;
      assert.equal(f.context.subtitleDelayAcknowledged, 0.5);
      assert.equal(f.context.subtitleDelayLabel.textContent, '+0,5 sn');
      assert.equal(f.earlier.disabled, false);
    }
  });
  await test('switching session/path discards queued changes and late ACKs', async () => {
    for (const changed of [{ sessionId: 'session-two' }, { mediaPath: 'different-path' }]) {
      const f = fixture(), pending = deferred(), original = f.snapshot();
      f.context.api.command = async (action, payload) => { f.calls.push({ action, value: payload.seconds, payload }); await pending.promise;
        return { ok: true, persisted: true, sessionId: original.sessionId, snapshot: { ...original, subtitleDelay: payload.seconds } }; };
      f.later.click(); f.later.click(); f.setSnapshot({ ...changed, subtitleDelay: -2 });
      f.context.updateInterface(f.snapshot()); assert.equal(f.later.disabled, true);
      pending.resolve(); await f.settle();
      assert.equal(f.calls.length, 1); assert.equal(f.context.subtitleDelayAcknowledged, -2);
      assert.equal(f.context.subtitleDelayLabel.textContent, '-2,0 sn'); assert.equal(f.toasts.length, 0);
      assert.equal(f.later.disabled, false);
    }
  });
  await test('same-media track/source scopes discard pending steps and stale ACKs before new edits', async () => {
    for (const change of [{ subtitleId: 4, subtitleSyncKey: scopeTwo }, { subtitleSyncKey: scopeThree }]) {
      const f = fixture(), pending = deferred(), original = f.snapshot();
      f.context.api.command = async (action, payload) => {
        f.calls.push({ action, value: payload.seconds, payload });
        if (f.calls.length === 1) {
          await pending.promise;
          return { ok: true, persisted: true, sessionId: original.sessionId, snapshot: { ...original, subtitleDelay: payload.seconds } };
        }
        assert.equal(payload.syncKey, change.subtitleSyncKey);
        f.setSnapshot({ subtitleDelay: payload.seconds });
        return { ok: true, persisted: true, sessionId: original.sessionId, snapshot: f.snapshot() };
      };
      f.later.click(); f.later.click();
      f.setSnapshot({ ...change, subtitleDelay: -2 }); f.context.updateInterface(f.snapshot());
      assert.equal(f.context.subtitleDelayTarget, null); assert.equal(f.context.pendingSubtitleDelay, null);
      assert.equal(f.context.subtitleDelayAcknowledged, -2); assert.equal(f.later.disabled, true);
      f.later.click(); assert.equal(f.calls.length, 1);
      pending.resolve(); await f.settle();
      assert.equal(f.context.subtitleDelayAcknowledged, -2); assert.equal(f.later.disabled, false);
      assert.deepEqual(f.toasts, []);
      f.later.click(); await f.settle();
      assert.equal(f.calls.length, 2); assert.equal(f.calls[1].value, -1.5);
      assert.equal(f.context.subtitleDelayAcknowledged, -1.5);
    }
  });
  await test('late status from the previous scope cannot restore its value or disable the new scope', async () => {
    for (const active of [true, false]) {
      const f = fixture(), pending = deferred(), original = f.snapshot();
      f.context.api.getStatus = () => pending.promise;
      const polling = f.context.pollStatus();
      f.setSnapshot({ subtitleSyncKey: scopeTwo, subtitleId: 4, subtitleDelay: -2 });
      f.context.updateInterface(f.snapshot());
      pending.resolve({ ...original, active }); await polling;
      assert.equal(f.context.subtitleDelaySessionKey, scopedSessionKey(scopeTwo));
      assert.equal(f.context.subtitleDelayAcknowledged, -2); assert.equal(f.later.disabled, false);
    }
  });
  await test('returning to the same scope waits for the invalidated writer without losing pending clicks', async () => {
    const f = fixture(), pending = deferred(), original = f.snapshot();
    f.context.api.command = async (action, payload) => {
      f.calls.push({ action, payload });
      if (f.calls.length === 1) {
        await pending.promise;
        return { ok: true, persisted: true, sessionId: original.sessionId, snapshot: { ...original, subtitleDelay: payload.seconds } };
      }
      f.setSnapshot({ subtitleDelay: payload.seconds });
      return { ok: true, persisted: true, sessionId: original.sessionId, snapshot: f.snapshot() };
    };
    f.later.click(); f.later.click();
    f.context.updateInterface({ ...f.snapshot(), subtitleSyncKey: '' });
    f.setSnapshot({ subtitleDelay: -2 }); f.context.updateInterface(f.snapshot());
    assert.equal(f.later.disabled, true); f.later.click();
    assert.equal(f.context.pendingSubtitleDelay, null); assert.equal(f.context.subtitleDelayTarget, null);
    pending.resolve(); await f.settle();
    assert.equal(f.calls.length, 1); assert.equal(f.later.disabled, false);
    assert.equal(f.context.subtitleDelayAcknowledged, -2);
    f.later.click(); await f.settle();
    assert.equal(f.calls.length, 2); assert.equal(f.calls[1].payload.seconds, -1.5);
    assert.equal(f.context.pendingSubtitleDelay, null); assert.equal(f.context.subtitleDelayAcknowledged, -1.5);
  });
  await test('real subtitle selection clears queued steps before IPC and waits for its applied scope', async () => {
    const f = fixture(), delay = deferred(), selection = deferred(), original = f.snapshot(); let statusReads = 0;
    f.context.api.getStatus = async () => { statusReads++; return f.snapshot(); };
    f.context.api.command = async (action, payload) => {
      f.calls.push({ action, payload });
      if (action === 'set-subtitle') {
        await selection.promise; f.setSnapshot({ subtitleId: payload, subtitleSyncKey: scopeTwo, subtitleDelay: -2 });
        return { ok: true, snapshot: f.snapshot() };
      }
      await delay.promise;
      return { ok: true, persisted: true, sessionId: original.sessionId, snapshot: { ...original, subtitleDelay: payload.seconds } };
    };
    const option = f.context.createTrackOption({ type: 'sub', track: { id: 4, external: true } });
    f.nodes['subtitle-menu'].append(option);
    f.later.click(); f.later.click();
    const selecting = option.click();
    assert.equal(f.context.subtitleDelaySessionKey, ''); assert.equal(f.context.subtitleDelayAcknowledged, null);
    assert.equal(f.context.pendingSubtitleDelay, null); assert.equal(f.later.disabled, true);
    await f.context.pollStatus(); assert.equal(statusReads, 0);
    selection.resolve(); await selecting;
    assert.equal(f.context.subtitleDelaySessionKey, scopedSessionKey(scopeTwo));
    assert.equal(f.context.subtitleDelayAcknowledged, -2); assert.equal(f.later.disabled, true);
    delay.resolve(); await f.settle();
    assert.equal(f.calls.length, 2); assert.equal(f.context.subtitleDelayAcknowledged, -2);
    assert.equal(f.later.disabled, false); assert.ok(!f.toasts.includes('İşlem uygulanamadı. Tekrar deneyin.'));
  });
  await test('inactive, disabled subtitle and unknown delays cannot dispatch changes', async () => {
    for (const state of [{ active: false }, { subtitleId: 'no' }, { subtitleVisible: false },
      { subtitleId: null }, { subtitleDelay: null }, { subtitleDelay: NaN }, { subtitleDelay: 121 },
      ...[undefined, null, '', 'a'.repeat(63), 'g'.repeat(64), 123].map(subtitleSyncKey => ({ subtitleSyncKey }))]) {
      const f = fixture(state);
      for (const button of [f.earlier, f.later, f.reset]) { assert.equal(button.disabled, true); button.click(); }
      assert.equal(f.calls.length, 0);
    }
    const f = fixture(); f.context.updateSubtitleDelaySnapshot({ active: false });
    assert.equal(f.context.subtitleDelayLabel.textContent, '— sn'); assert.equal(f.later.disabled, true);
  });
  await test('actual import pending handler disables sync then restores it on cancellation', async () => {
    const f = fixture(), pending = deferred(); f.context.api.importSubtitle = () => pending.promise;
    const importing = f.importButton.click();
    assert.equal(f.context.subtitleImportPending, true);
    assert.equal(f.later.disabled, true); f.later.click(); assert.equal(f.calls.length, 0);
    pending.resolve({ cancelled: true }); await importing;
    assert.equal(f.context.subtitleImportPending, false); assert.equal(f.later.disabled, false);
    f.context.trackSelectionPending = true; f.context.updateSubtitleDelayControls();
    assert.equal(f.later.disabled, true);
  });
  await test('same-media import ACK retains session/window fields and allows immediate delay edits', async () => {
    const f = fixture({ fullscreen: true, pip: true });
    const snapshot = { ...f.snapshot(), subtitleId: 4, subtitleSyncKey: scopeTwo };
    delete snapshot.sessionId; delete snapshot.fullscreen; delete snapshot.pip;
    f.context.api.importSubtitle = async () => { f.setSnapshot(snapshot); return { ok: true, fileName: 'fixture.srt', snapshot }; };
    await f.importButton.click();
    assert.equal(f.context.subtitleDelaySessionKey, scopedSessionKey(scopeTwo));
    assert.equal(f.context.latestSnapshot.sessionId, 'session-one');
    assert.equal(f.context.fullscreenButton.attributes['aria-pressed'], 'true');
    assert.equal(f.context.pipButton.attributes['aria-pressed'], 'true');
    f.later.click(); await f.settle();
    assert.equal(f.calls.length, 1); assert.equal(f.context.subtitleDelayAcknowledged, 0.5);
    assert.ok(!f.toasts.includes('İşlem uygulanamadı. Tekrar deneyin.'));
  });
  await test('import from a missing or disabled scope uses the media boundary and accepts its new scope', async () => {
    for (const withSnapshot of [true, false]) {
      const f = fixture({ subtitleId: 'no', subtitleSyncKey: '' });
      assert.equal(f.later.disabled, true); assert.equal(f.importButton.disabled, false);
      f.context.api.importSubtitle = async () => {
        f.setSnapshot({ subtitleId: 4, subtitleSyncKey: scopeTwo, subtitleDelay: -2 });
        return { ok: true, fileName: 'fixture.srt', ...(withSnapshot ? { snapshot: f.snapshot() } : {}) };
      };
      await f.importButton.click();
      assert.ok(f.toasts.includes('Dış altyazı eklendi'));
      assert.equal(f.context.subtitleDelaySessionKey, scopedSessionKey(scopeTwo));
      assert.equal(f.context.subtitleDelayAcknowledged, -2); assert.equal(f.later.disabled, false);
      f.later.click(); await f.settle(); assert.equal(f.calls[0].payload.syncKey, scopeTwo);
      assert.equal(f.context.subtitleDelayAcknowledged, -1.5);
    }
  });
  await test('mismatching or stale import snapshots cannot overwrite the current media/session', async () => {
    for (const changed of [{ mediaPath: 'different-path' }, { sessionId: 'session-two' }]) {
      const f = fixture(), pending = deferred(), original = f.snapshot();
      f.context.api.importSubtitle = () => pending.promise;
      const importing = f.importButton.click();
      pending.resolve({ ok: true, snapshot: { ...original, ...changed } }); await importing;
      assert.equal(f.context.subtitleDelaySessionKey, scopedSessionKey());
      assert.equal(f.context.latestSnapshot.mediaPath, 'fixture-path');
      assert.ok(f.toasts.includes('Altyazı durumu doğrulanamadı. Tekrar deneyin.'));
      assert.ok(!f.toasts.includes('Dış altyazı eklendi'));
      assert.equal(f.context.subtitleImportPending, false);
    }
    const f = fixture(), pending = deferred(), original = f.snapshot();
    f.context.api.importSubtitle = () => pending.promise;
    const importing = f.importButton.click();
    f.setSnapshot({ sessionId: 'session-two', mediaPath: 'different-path', subtitleDelay: -2 });
    f.context.updateInterface(f.snapshot());
    pending.resolve({ ok: true, snapshot: original }); await importing;
    assert.equal(f.context.subtitleDelaySessionKey, scopedSessionKey(scopeOne, 'session-two', 'different-path'));
    assert.equal(f.context.subtitleDelayAcknowledged, -2);
    assert.ok(!f.toasts.includes('Dış altyazı eklendi'));
  });
  await test('directional menu focus includes sync; Enter/Space activate once without seek/pause leakage', async () => {
    const f = fixture(); f.importButton.focus();
    for (const [button, key, expected] of [[f.importButton, 'ArrowDown', f.earlier],
      [f.earlier, 'ArrowRight', f.later], [f.later, 'ArrowLeft', f.earlier],
      [f.earlier, 'End', f.track], [f.later, 'Home', f.importButton]]) {
      const event = f.key(button, key); assert.equal(event.prevented, true); assert.equal(event.stopped, true);
      assert.equal(f.document.activeElement, expected);
    }
    f.key(f.later, 'Enter'); await f.settle(); f.key(f.later, ' '); await f.settle();
    f.key(f.later, 'Enter', true); await f.settle();
    assert.deepEqual(f.calls.map(call => call.value), [0.5, 1]);
    assert.equal(f.seeks.length, 0);
    assert.ok(f.calls.every(call => call.action === 'set-subtitle-delay'));
    f.key(f.later, 'Escape'); assert.equal(f.closed.length, 1);
  });
  await test('polling preserves static button identity and focused control', async () => {
    const f = fixture(), original = f.later; f.later.focus();
    for (let index = 0; index < 5; index++) await f.context.pollStatus();
    assert.equal(f.later, original); assert.equal(f.document.activeElement, original);
  });
  console.log(`Native subtitle sync UI: ${groups} offline groups passed; no browser or player.`);
})().catch(error => { console.error(error); process.exitCode = 1; });
