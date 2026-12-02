// Real overlay listeners and main IPC callback, with offline DOM/MPV fixtures.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
const overlay = fs.readFileSync(path.join(root, 'desktop/player-overlay.js'), 'utf8');
const main = fs.readFileSync(path.join(root, 'desktop/main.cjs'), 'utf8');
const { MediaBridgeController } = require('../desktop/media-bridge.cjs');
const declarations = new Map(), listeners = new Map(), ipcHandlers = new Map(), appHandlers = new Map();
const collect = (source, kind) => {
  const tree = ts.createSourceFile(kind + '.js', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  assert.equal(tree.parseDiagnostics.length, 0);
  const visit = node => {
    if (kind === 'overlay' && ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer)
      declarations.set(node.name.text, node.initializer.getText(tree));
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const target = node.expression.expression.getText(tree), method = node.expression.name.text;
      if (kind === 'overlay' && method === 'addEventListener' && node.arguments[1])
        listeners.set(target + ':' + node.arguments[0]?.text, node.arguments[1].getText(tree));
      if (kind === 'main' && target === 'ipcMain' && method === 'handle' && node.arguments[1])
        ipcHandlers.set(node.arguments[0]?.text, node.arguments[1].getText(tree));
      if (kind === 'main' && target === 'app' && method === 'on' && node.arguments[1])
        appHandlers.set(node.arguments[0]?.text, node.arguments[1].getText(tree));
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
};
collect(overlay, 'overlay'); collect(main, 'main');
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const tick = () => new Promise(resolve => setImmediate(resolve));
let groups = 0;
const test = async (name, run) => { await run(); groups++; console.log('PASS ' + name); };

function fixture(overrides = {}, snapshotOverrides = {}) {
  class Element {
    constructor(tag = 'body', role = '') { this.tag = tag; this.role = role; this.hidden = true; this.disabled = false; this.listeners = {}; }
    closest(selectors) {
      return selectors.split(',').some(selector => {
        selector = selector.trim();
        return selector === this.tag || (this.editable && selector === '[contenteditable]')
          || (this.role && selector === "[role='" + this.role + "']");
      }) ? this : null;
    }
    setAttribute() {}
    focus() {}
    addEventListener(type, listener) { this.listeners[type] = listener; }
    querySelector() { return null; }
  }
  const body = new Element(), button = new Element('button');
  const calls = [], seeks = [], toasts = [];
  let snapshot = { active: true, pathStable: true, sessionId: 'session-one', mediaPath: 'fixture-path',
    position: 30, duration: 1200, episodeIntro: { status: 'ready', sessionId: 'session-one',
      sourceKey: 'a'.repeat(64), intro: { start: 20, end: 70, source: 'chapter', confidence: 0.99 } }, ...snapshotOverrides };
  const bridge = Object.create(MediaBridgeController.prototype);
  bridge.seekNativePlayer = async (seconds, mode) => { seeks.push({ seconds, mode }); snapshot = { ...snapshot, position: seconds }; };
  bridge.sendNativePlayerCommand = async () => true;
  const context = vm.createContext({ Element, console, Number, Map,
    requestedSessionId: 'session-one', requestedMediaType: 'show', requestedTmdbId: 1668,
    requestedSeasonNumber: 0, requestedEpisodeNumber: 1,
    introWindow: null, introSnapshot: null, introSourcePaths: new Map(), introSeekPending: false, introSkipTarget: null,
    introPreviousPosition: null, seeking: false, pendingRelativeSeekSeconds: 0,
    openTrackMenuType: '', subtitleImportPending: false, latestSnapshot: snapshot,
    polling: false, volumeRevision: 0, subtitleDelayRevision: 0, subtitleDelayGeneration: 0,
    skipIntroButton: button, revealControls() {}, showToast: text => toasts.push(text),
    cancelPendingRelativeSeek() {}, updateSubtitleDelaySnapshot() {},
    closeTrackMenus() { context.openTrackMenuType = ''; },
    queueRelativeSeek() {}, changeWindowMode() {},
    api: { getStatus: async () => snapshot, command: async (action, value) => {
      calls.push({ action, value });
      return bridge.controlNativePlayer(action, value);
    } }, ...overrides
  });
  context.updateInterface = value => { context.latestSnapshot = value; context.updateIntroButton(value, value.position); };
  for (const name of ['getVerifiedIntroWindow', 'updateIntroButton', 'pollStatus', 'issueCommand', 'skipVerifiedIntro'])
    vm.runInContext(name + ' = (' + declarations.get(name) + ')', context);
  const keydown = vm.runInContext('(' + listeners.get('window:keydown') + ')', context);
  button.addEventListener('click', vm.runInContext('(' + listeners.get('skipIntroButton:click') + ')', context));
  const key = (value = 's', options = {}) => {
    const event = { key: value, target: body, repeat: false, prevented: false,
      preventDefault() { this.prevented = true; }, ...options };
    keydown(event); return event;
  };
  const update = patch => { snapshot = { ...snapshot, ...patch }; context.updateInterface(snapshot); };
  update({});
  return { context, body, button, Element, calls, seeks, toasts, bridge, key, update,
    snapshot: () => snapshot, settle: async () => { await tick(); await tick(); } };
}

function mainFixture(snapshot) {
  const webContents = {}, owner = { webContents, isDestroyed: () => false };
  const calls = [], touches = [];
  const context = vm.createContext({ nativePlayerOverlayWindow: owner, nativePlayerOverlaySessionId: 'session-one',
    nativePlayerOverlayContext: { mediaType: 'show', tmdbId: 1668, seasonNumber: 0, episodeNumber: 1 }, nativePlayerWindowMode: null,
    mediaBridge: { getNativePlayerSnapshot: async () => snapshot },
    backendModule: { recordNativeSourceSubtitles() {}, touchEpisodeIntroPlayback() { touches.push(true); }, recordNativeEpisodeIntro(sessionId, value, ownerContext) {
      calls.push({ sessionId, snapshot: value, ownerContext }); return value.episodeIntro;
    } } });
  const handler = vm.runInContext('(' + ipcHandlers.get('native-player-overlay:get-status') + ')', context);
  return { context, calls, touches, owner, event: { sender: webContents }, handler };
}

(async () => {
  await test('legacy query timings and unverified chapters cannot enable the button', () => {
    assert.equal(declarations.get('introWindow'), 'null');
    assert.ok(!declarations.has('detectIntroFromChapters'));
    assert.match(main, /sessionId:\s*nativePlayerOverlaySessionId/);
    const f = fixture({}, { episodeIntro: null, chapters: [{ time: 20, title: 'Opening' }, { time: 70, title: 'Episode' }] });
    assert.equal(f.button.hidden, true);
  });
  await test('show/tv S00 E01 accepts verified chapter and fingerprint evidence', () => {
    for (const type of ['show', 'tv']) for (const source of ['chapter', 'audio-fingerprint']) {
      const f = fixture({ requestedMediaType: type });
      f.update({ episodeIntro: { ...f.snapshot().episodeIntro, intro: { start: 20, end: 70, source, confidence: 0.92 } } });
      assert.equal(f.button.hidden, false);
    }
  });
  await test('movies and invalid episode metadata stay hidden', () => {
    for (const metadata of [{ requestedMediaType: 'movie' }, { requestedMediaType: '' },
      { requestedTmdbId: 0 }, { requestedTmdbId: 1.5 }, { requestedSeasonNumber: -1 },
      { requestedSeasonNumber: NaN }, { requestedEpisodeNumber: 0 }, { requestedEpisodeNumber: 1.5 },
      { requestedSessionId: '' }]) assert.equal(fixture(metadata).button.hidden, true);
  });
  await test('pending, unavailable, stale sessions and unstable paths stay hidden', () => {
    for (const patch of [{ active: false }, { pathStable: false }, { mediaPath: '' }, { sessionId: 'old-session' },
      { episodeIntro: null }, { episodeIntro: { status: 'pending' } }, { episodeIntro: { status: 'unavailable' } }])
      assert.equal(fixture({}, patch).button.hidden, true);
    for (const result of [{ sessionId: 'old-session' }, { sourceKey: '' }, { sourceKey: 'not-a-source-key' }]) {
      const f = fixture(); f.update({ episodeIntro: { ...f.snapshot().episodeIntro, ...result } });
      assert.equal(f.button.hidden, true);
    }
    const f = fixture(); f.update({ mediaPath: 'another-file' }); assert.equal(f.button.hidden, true);
    f.update({ episodeIntro: { ...f.snapshot().episodeIntro, sourceKey: 'b'.repeat(64) } }); assert.equal(f.button.hidden, false);
  });
  await test('invalid or low-confidence ranges never reach seek', async () => {
    for (const intro of [{ start: -1 }, { start: NaN }, { end: Infinity }, { end: 29 }, { end: 201 },
      { start: 590, end: 650 }, { end: '70' }, { source: 'subtitle-gap' }, { confidence: 0.89 },
      { confidence: 1.01 }, { confidence: '0.99' }]) {
      const f = fixture(); f.update({ episodeIntro: { ...f.snapshot().episodeIntro,
        intro: { ...f.snapshot().episodeIntro.intro, ...intro } } });
      assert.equal(f.button.hidden, true, JSON.stringify(intro));
      f.button.listeners.click(); await f.settle(); assert.equal(f.calls.length, 0);
    }
    for (const duration of [0, NaN, Infinity, 100]) assert.equal(fixture({}, { duration }).button.hidden, true);
  });
  await test('button appears at start, hides at end and reappears after rewind', () => {
    const f = fixture();
    for (const [position, hidden] of [[19.99, true], [20, false], [69.99, false], [70, true], [75, true], [30, false]]) {
      f.update({ position }); assert.equal(f.button.hidden, hidden);
    }
  });
  await test('actual click and S perform one exact seek to the verified end', async () => {
    for (const activate of [f => f.button.listeners.click(), f => f.key()]) {
      const f = fixture(); activate(f); await f.settle();
      assert.deepEqual(f.calls, [{ action: 'seek-intro', value: 70 }]);
      assert.deepEqual(f.seeks, [{ seconds: 70, mode: 'absolute+exact' }]);
      assert.equal(f.button.hidden, true); f.update({ position: 30 }); assert.equal(f.button.hidden, false);
    }
  });
  await test('pending seek stays hidden and late previous positions do not repeat skip', async () => {
    const f = fixture(), gate = deferred();
    f.bridge.seekNativePlayer = async () => gate.promise;
    f.button.listeners.click(); assert.equal(f.button.hidden, true);
    f.update({ position: 31 }); assert.equal(f.button.hidden, true);
    f.key(); f.key('s', { repeat: true }); f.button.listeners.click(); assert.equal(f.calls.length, 1);
    gate.resolve(); await f.settle(); assert.equal(f.button.hidden, true);
    f.update({ position: 70 }); f.update({ position: 30 }); assert.equal(f.button.hidden, false);
  });
  await test('menus, seek gestures, inputs, composition, modifiers and repeats do not skip', async () => {
    for (const state of [{ openTrackMenuType: 'sub' }, { openTrackMenuType: 'source' },
      { seeking: true }, { pendingRelativeSeekSeconds: 10 }, { subtitleImportPending: true }]) {
      const f = fixture(state); assert.equal(f.button.hidden, true);
      f.key(); await f.settle(); assert.equal(f.calls.length, 0);
    }
    for (const tag of ['button', 'input', 'textarea', 'select']) {
      const f = fixture(); f.key('s', { target: new f.Element(tag) }); await f.settle(); assert.equal(f.calls.length, 0);
    }
    for (const role of ['menu', 'dialog', 'textbox']) {
      const f = fixture(); f.key('s', { target: new f.Element('div', role) }); await f.settle(); assert.equal(f.calls.length, 0);
    }
    const f = fixture(), editable = new f.Element('div'); editable.editable = true;
    f.key('s', { target: editable });
    for (const property of ['ctrlKey', 'metaKey', 'altKey', 'shiftKey', 'isComposing', 'defaultPrevented', 'repeat']) f.key('s', { [property]: true });
    await f.settle(); assert.equal(f.calls.length, 0);
  });
  await test('S retains subtitle cycling outside the verified intro', async () => {
    const f = fixture({}, { position: 80 }); f.key(); await f.settle();
    assert.deepEqual(f.calls, [{ action: 'cycle-subtitle', value: undefined }]);
    assert.equal(f.seeks.length, 0);
  });
  await test('inactive and failed status polls cannot revive a previous ready window', async () => {
    for (const getStatus of [async () => ({ active: false }), async () => { throw new Error('fixture pipe unavailable'); }]) {
      const f = fixture(); f.context.api.getStatus = getStatus;
      await f.context.pollStatus(); assert.equal(f.button.hidden, true);
      f.button.listeners.click(); await f.settle(); assert.equal(f.calls.length, 0);
      f.key(); await f.settle(); assert.equal(f.seeks.length, 0);
    }
  });
  await test('status callback returns sync evidence only for current active stable snapshot', async () => {
    const f = fixture(), mainCase = mainFixture(f.snapshot());
    const result = await mainCase.handler(mainCase.event);
    assert.equal(result.episodeIntro.status, 'ready'); assert.equal(result.sessionId, 'session-one');
    assert.equal(mainCase.calls.length, 1);
    assert.equal(mainCase.calls[0].ownerContext.type, 'show');
    assert.equal(mainCase.calls[0].ownerContext.tmdbId, 1668);
    assert.equal(mainCase.calls[0].ownerContext.seasonNumber, 0);
    assert.equal(mainCase.calls[0].ownerContext.episodeNumber, 1);
    for (const patch of [{ active: false }, { pathStable: false }]) {
      const c = mainFixture({ ...f.snapshot(), ...patch });
      assert.equal((await c.handler(c.event)).episodeIntro, null); assert.equal(c.calls.length, 0);
    }
    mainCase.context.backendModule.recordNativeEpisodeIntro = () => { throw new Error('fixture evidence unavailable'); };
    assert.equal((await mainCase.handler(mainCase.event)).active, true);
  });
  await test('status callback drops results after overlay/session/context ownership changes', async () => {
    for (const mutate of [c => { c.nativePlayerOverlayWindow = null; },
      c => { c.nativePlayerOverlaySessionId = 'next-session'; },
      c => { c.nativePlayerOverlayContext = {}; }]) {
      const c = mainFixture(fixture().snapshot()), gate = deferred();
      c.context.mediaBridge.getNativePlayerSnapshot = () => gate.promise;
      const result = c.handler(c.event); mutate(c.context); gate.resolve(fixture().snapshot());
      assert.equal((await result).active, false); assert.equal(c.calls.length, 0);
    }
  });
  await test('missing, movie and malformed owner contexts never request intro evidence', async () => {
    const valid = { mediaType: 'show', tmdbId: 1668, seasonNumber: 0, episodeNumber: 1 };
    for (const ownerContext of [undefined, null, {}, { ...valid, mediaType: 'movie' },
      { ...valid, tmdbId: 0 }, { ...valid, tmdbId: Number.MAX_SAFE_INTEGER + 1 },
      { ...valid, seasonNumber: -1 }, { ...valid, episodeNumber: 0 }]) {
      const f = mainFixture(fixture().snapshot()); f.context.nativePlayerOverlayContext = ownerContext;
      const result = await f.handler(f.event);
      assert.equal(result.active, true); assert.equal(result.episodeIntro, null); assert.equal(f.calls.length, 0);
    }
  });
  await test('async/thenable or nested nonserializable evidence cannot poison status IPC', async () => {
    for (const evidence of [Promise.resolve(fixture().snapshot().episodeIntro), Promise.reject(new Error('fixture async failure')),
      { then: done => done(fixture().snapshot().episodeIntro) },
      { ...fixture().snapshot().episodeIntro, intro: { start: 20, end: 70, source: () => {}, confidence: 0.99 } }]) {
      const f = mainFixture(fixture().snapshot()); f.context.backendModule.recordNativeEpisodeIntro = () => evidence;
      const result = await f.handler(f.event);
      assert.equal(result.active, true); assert.equal(result.episodeIntro, null); assert.doesNotThrow(() => structuredClone(result));
    }
    await tick();
  });
  await test('actual before-quit hook aborts intro work before closing backend connections', () => {
    const order = [], controller = new AbortController();
    const context = vm.createContext({ quitting: false, nativePlayerRun: null, nativePlayerWindowMode: null,
      tray: null, localLibraryReindexTimer: null, desktopUpdateTimer: null, mediaPowerBlockerId: null,
      destroyNativePlayerOverlay() {}, destroyNativePlayerHost: async () => {}, mediaBridge: { stop: async () => {} },
      backendModule: { stopEpisodeIntroAnalysis() { controller.abort(); order.push('intro'); },
        httpServer: { closeAllConnections() { order.push('connections'); }, close() { order.push('server'); } } } });
    vm.runInContext('(' + appHandlers.get('before-quit') + ')()', context);
    assert.equal(context.quitting, true); assert.equal(controller.signal.aborted, true);
    assert.deepEqual(order, ['intro', 'connections', 'server']);
  });
  await test('every active stable native media renews the idle lease without recording movie evidence', async () => {
    for (const ownerContext of [{ mediaType: 'movie', tmdbId: 1, seasonNumber: 0, episodeNumber: 0 }, null, {}]) {
      const f = mainFixture(fixture().snapshot()); f.context.nativePlayerOverlayContext = ownerContext;
      const result = await f.handler(f.event);
      assert.equal(result.active, true); assert.equal(f.touches.length, 1); assert.equal(f.calls.length, 0);
      assert.equal(result.episodeIntro, null);
    }
    for (const delta of [{ active: false }, { pathStable: false }]) {
      const f = mainFixture({ ...fixture().snapshot(), ...delta });
      await f.handler(f.event); assert.equal(f.touches.length, 0); assert.equal(f.calls.length, 0);
    }
    const failure = mainFixture(fixture().snapshot());
    failure.context.nativePlayerOverlayContext = { mediaType: 'movie' };
    failure.context.backendModule.touchEpisodeIntroPlayback = () => { throw new Error('fixture idle lease failure'); };
    assert.equal((await failure.handler(failure.event)).active, true);
  });
  console.log('Native intro: ' + groups + ' offline groups passed; no browser, player, network or runtime data.');
})().catch(error => { console.error(error); process.exitCode = 1; });
