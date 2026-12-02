// Execute actual native window helpers and lifecycle IPC callbacks; no Electron or player.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { EventEmitter } = require('node:events');

const source = fs.readFileSync(path.join(__dirname, '../desktop/main.cjs'), 'utf8');
const tree = ts.createSourceFile('main.cjs', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
const functions = new Map(), callbacks = new Map();
const visit = node => {
  if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer)
    functions.set(node.name.text, node.initializer.getText(tree));
  if (ts.isCallExpression(node) && ['ipcMain.handle', 'app.on'].includes(node.expression.getText(tree))) {
    const name = node.arguments[0]?.text;
    if (name && node.arguments[1]) callbacks.set(name, node.arguments[1].getText(tree));
  }
  if (ts.isCallExpression(node) && node.expression.getText(tree) === 'host.once'
    && node.arguments[0]?.text === 'close' && node.arguments[1]?.getText(tree).includes('nativePlayerHostProcess !== host')) {
    callbacks.set('host-unexpected-close', node.arguments[1].getText(tree));
  }
  ts.forEachChild(node, visit);
};
visit(tree);
const frontendSource = fs.readFileSync(path.join(__dirname, '../src/components/EmbyPlayer.tsx'), 'utf8');
const frontendTree = ts.createSourceFile('EmbyPlayer.tsx', frontendSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let nativeLaunchEffect;
const visitFrontend = node => {
  if (ts.isVariableDeclaration(node) && node.name.getText(frontendTree) === 'NativePlayerLaunch') {
    const visitEffect = child => {
      if (ts.isCallExpression(child) && child.expression.getText(frontendTree) === 'useEffect'
        && child.arguments[0]?.getText(frontendTree).includes('desktop.playNative')) {
        nativeLaunchEffect = child.arguments[0].getText(frontendTree);
      }
      ts.forEachChild(child, visitEffect);
    };
    visitEffect(node.initializer);
  }
  ts.forEachChild(node, visitFrontend);
};
visitFrontend(frontendTree);
assert.ok(nativeLaunchEffect, 'Actual NativePlayerLaunch playback effect must exist');
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((a, b) => { resolve = a; reject = b; });
  return { promise, resolve, reject };
};
const tick = () => new Promise(resolve => setImmediate(resolve));
const plain = value => JSON.parse(JSON.stringify(value));
const cancelledSuccess = async promise => assert.deepEqual(plain(await promise), { ok: true, cancelled: true });
const parentEvents = ['move', 'resize', 'minimize', 'hide', 'restore', 'show', 'focus'];
let groups = 0;
const test = async (name, verify) => { await verify(); groups++; console.log('PASS ' + name); };

const launchConsumer = (playbackPromise, attempt = 0) => {
  const state = { closed: 0, attempts: attempt, errors: [], warnings: [], playCalls: [], timers: [], cleared: [] };
  const context = vm.createContext({
    Error, attempt, sessionId: 'fixture-session',
    source: { type: 'movie', title: 'Fixture movie', filename: 'movie.mkv' },
    onCloseRef: { current: () => state.closed++ },
    setLaunchError: error => state.errors.push(error),
    setAttempt: update => { state.attempts = typeof update === 'function' ? update(state.attempts) : update; },
    markEpisodeStarted: () => assert.fail('Movie fixture must not mark an episode'),
    readCachedEpisodeIntroWindow: () => null,
    console: { warn: (...args) => state.warnings.push(args) },
    window: {
      saliDesktop: { playNative: request => { state.playCalls.push(plain(request)); return playbackPromise; } },
      setTimeout: (callback, milliseconds) => {
        state.timers.push({ callback, milliseconds }); return state.timers.length;
      },
      clearTimeout: id => state.cleared.push(id)
    }
  });
  const effect = vm.runInContext('(' + nativeLaunchEffect + ')', context);
  const cleanup = effect();
  assert.equal(typeof cleanup, 'function');
  return { state, cleanup };
};

const fixture = (options = {}) => {
  let focusedWindow = null, active = false;
  const windows = [], calls = { host: 0, destroyHost: 0, stops: 0, plays: [], commands: [], resolve: 0, links: 0, trusted: 0 };
  const playback = deferred();
  const startedPower = new Set();
  class Window extends EventEmitter {
    constructor(config = {}) {
      super();
      this.config = config;
      this.state = {
        bounds: { x: 120, y: 80, width: 1280, height: 720 },
        contentBounds: { x: 124, y: 108, width: 1272, height: 688 },
        visible: config.show !== false, minimized: false, destroyed: false,
        fullscreen: false, kiosk: false, alwaysOnTop: false, maximized: false,
        minimumSize: [800, 450]
      };
      this.calls = { focus: 0, moveTop: 0, show: 0, showInactive: 0, hide: 0, minimize: 0, bounds: [] };
      this.webContents = new EventEmitter();
      windows.push(this);
    }
    isDestroyed() { return this.state.destroyed; }
    isVisible() { return this.state.visible; }
    isMinimized() { return this.state.minimized; }
    isFocused() { return focusedWindow === this; }
    isFullScreen() { return this.state.fullscreen; }
    isKiosk() { return this.state.kiosk; }
    isAlwaysOnTop() { return this.state.alwaysOnTop; }
    isMaximized() { return this.state.maximized; }
    getBounds() { return { ...this.state.bounds }; }
    getNormalBounds() { return { ...this.state.bounds }; }
    getContentBounds() { return { ...this.state.contentBounds }; }
    getMinimumSize() { return [...this.state.minimumSize]; }
    setBounds(bounds) { this.state.bounds = { ...bounds }; this.calls.bounds.push(plain(bounds)); }
    setMinimumSize(...size) { this.state.minimumSize = size; }
    setAlwaysOnTop(value) { this.state.alwaysOnTop = value; }
    setKiosk(value) { this.state.kiosk = value; }
    setFullScreen(value) {
      this.state.fullscreen = value;
      this.emit(value ? 'enter-full-screen' : 'leave-full-screen');
    }
    maximize() { this.state.maximized = true; }
    unmaximize() { this.state.maximized = false; }
    setMenuBarVisibility() {}
    focus() { this.calls.focus++; focusedWindow = this; this.emit('focus'); }
    moveTop() { this.calls.moveTop++; }
    show() { this.calls.show++; this.state.visible = true; this.focus(); this.emit('show'); }
    showInactive() { this.calls.showInactive++; this.state.visible = true; this.emit('show'); }
    hide() { this.calls.hide++; this.state.visible = false; this.emit('hide'); }
    minimize() { this.calls.minimize++; this.state.minimized = true; this.emit('minimize'); }
    restore() { this.state.minimized = false; this.emit('restore'); }
    close() {
      this.state.destroyed = true;
      // Model Windows returning focus to a visible owner after its focused tool window closes.
      if (focusedWindow === this) focusedWindow = this.config.parent?.isVisible()
        && !this.config.parent.isMinimized() ? this.config.parent : null;
      if (!this.deferClosed) this.emit('closed');
    }
    async loadFile() {
      if (options.overlayLoadError) throw new Error('fixture overlay load failure');
      if (options.overlayLoad) await options.overlayLoad.promise;
    }
    static getFocusedWindow() { return focusedWindow; }
  }
  const parent = new Window();
  focusedWindow = parent;
  const context = vm.createContext({
    BrowserWindow: Window, path, process: { platform: 'win32' },
    app: { getAppPath: () => 'C:/fixture/sali' }, LOOPBACK_HOST: '127.0.0.1', DESKTOP_PORT: 3210,
    mainWindow: parent, nativePlayerOverlayWindow: null, nativePlayerOverlaySessionId: '',
    nativePlayerOverlayContext: null, nativePlayerOverlayCleanup: null,
    nativePlayerHostProcess: null, nativePlayerHostHandle: '', host: null,
    nativePlayerWindowMode: null, nativePlayerWindowCommand: Promise.resolve(), nativePlayerRun: null,
    intentionallyClosedNativeOverlays: new WeakSet(), quitting: false,
    tray: null, localLibraryReindexTimer: null, desktopUpdateTimer: null, mediaPowerBlockerId: null,
    clearInterval: () => assert.fail('Fixture must not use real timers'),
    assertTrustedMainRenderer: event => {
      calls.trusted++;
      assert.equal(event.sender, parent.webContents, 'Only the trusted main renderer may control playback');
    },
    readNativeSubtitleManifest: () => ({ disabled: false }),
    listPersistedNativeSubtitles: () => [], getPreferredPersistedNativeSubtitle: () => '',
    linkNativeVideoBelowOverlay: () => { calls.links++; return true; },
    createNativePlayerHost: async () => {
      calls.host++;
      if (options.hostError) throw new Error('fixture host failure');
      if (options.hostStart) return options.hostStart.promise;
      return { handle: '123' };
    },
    destroyNativePlayerHost: async () => { calls.destroyHost++; },
    powerSaveBlocker: {
      isStarted: id => startedPower.has(id), start: () => { startedPower.add(5); return 5; },
      stop: id => startedPower.delete(id)
    },
    backendModule: {
      resolveNativePlaybackSource: async () => {
        calls.resolve++;
        if (options.resolver) return options.resolver.promise;
        return { path: 'C:/fixture/movie.mkv', filename: 'Movie' };
      }
    },
    mediaBridge: {
      getState: () => ({ nativePlayerActive: active }),
      playNative: async request => { calls.plays.push(plain(request)); active = true; return playback.promise; },
      controlNativePlayer: async (action, value) => {
        calls.commands.push({ action, value });
        options.onCommand?.(action, context);
        if (options.commandError) throw new Error('fixture quit command failure');
        if (action === 'quit') playback.resolve(options.playbackExit || { ok: false, code: 1 });
        return true;
      },
      stopNativePlayer: async () => {
        calls.stops++; active = false;
        playback.resolve(options.playbackExit || { ok: true, code: 0 });
        if (options.stopDelay) await options.stopDelay.promise;
      },
      stop: async () => { active = false; playback.resolve({ ok: true, code: 0 }); }
    },
    delay: async () => {},
    screen: { getDisplayMatching: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }) }
  });
  for (const name of ['setFullScreenAndWait', 'setKioskAndWait', 'isNativePlayerForeground',
    'controlNativePlayerWindow', 'destroyNativePlayerOverlay', 'stopNativePlayerRun', 'createNativePlayerOverlay']) {
    assert.ok(functions.has(name), 'Actual helper missing: ' + name);
    vm.runInContext(name + ' = (' + functions.get(name) + ')', context);
  }
  const handlers = {};
  for (const name of ['native-player:play', 'native-player:stop', 'native-player-overlay:command', 'before-quit', 'host-unexpected-close']) {
    assert.ok(callbacks.has(name), 'Actual callback missing: ' + name);
    handlers[name] = vm.runInContext('(' + callbacks.get(name) + ')', context);
  }
  return {
    context, parent, calls, windows, playback, startedPower, event: { sender: parent.webContents },
    handlers, focus: window => { focusedWindow = window; },
    play: () => handlers['native-player:play']({ sender: parent.webContents }, { sessionId: 'fixture-session' }),
    stop: () => handlers['native-player:stop']({ sender: parent.webContents }),
    quit: () => handlers['before-quit']()
  };
};

(async () => {
  await test('owned toolbar overlay uses content bounds and remains keyboard focusable', async () => {
    const f = fixture();
    const overlay = await f.context.createNativePlayerOverlay(f.parent, { sessionId: 'first' });
    assert.equal(overlay.config.parent, f.parent);
    assert.equal(overlay.config.type, 'toolbar');
    assert.equal(overlay.config.skipTaskbar, true);
    assert.notEqual(overlay.config.focusable, false, 'Keyboard shortcuts require a focusable overlay');
    assert.equal(overlay.isFocused(), true);
    assert.deepEqual(plain(overlay.getBounds()), f.parent.getContentBounds());
    assert.equal(overlay.calls.show, 0, 'Overlay must use inactive showing, with explicit focus only for the foreground parent');
    for (const event of parentEvents) assert.equal(f.parent.listenerCount(event), 1, event);
  });

  await test('background geometry/show/restore never focus or raise; hide/minimize mirror the parent', async () => {
    const f = fixture();
    f.focus({ externalApp: true });
    const overlay = await f.context.createNativePlayerOverlay(f.parent);
    assert.equal(overlay.calls.focus, 0);
    assert.equal(overlay.calls.moveTop, 0);
    f.parent.state.contentBounds = { x: 200, y: 160, width: 1000, height: 600 };
    for (const event of ['move', 'resize', 'show', 'restore']) f.parent.emit(event);
    assert.equal(overlay.calls.focus, 0);
    assert.equal(overlay.calls.moveTop, 0);
    assert.deepEqual(plain(overlay.getBounds()), f.parent.getContentBounds());
    f.parent.hide(); assert.equal(overlay.isVisible(), false);
    f.parent.state.visible = true; f.parent.emit('show'); assert.equal(overlay.isVisible(), true);
    f.parent.minimize(); assert.equal(overlay.isVisible(), false);
    f.parent.restore(); assert.equal(overlay.isVisible(), true);
    assert.equal(overlay.calls.focus, 0);
    assert.equal(overlay.calls.moveTop, 0);
    f.parent.focus();
    assert.equal(overlay.isFocused(), true);
    assert.equal(overlay.calls.focus, 1);
    assert.equal(overlay.calls.moveTop, 1);
  });

  await test('foreground detection and PiP controls never raise a hidden, minimized or background app', async () => {
    for (const kind of ['background', 'hidden', 'minimized']) {
      const f = fixture();
      const overlay = await f.context.createNativePlayerOverlay(f.parent);
      if (kind === 'background') f.focus({ externalApp: true });
      if (kind === 'hidden') f.parent.state.visible = false;
      if (kind === 'minimized') f.parent.state.minimized = true;
      assert.equal(f.context.isNativePlayerForeground(f.parent), false, kind);
      const before = { focus: overlay.calls.focus, top: overlay.calls.moveTop, show: f.parent.calls.show };
      const mode = { window: f.parent, pip: false, beforePip: null, boundsChanged: false,
        windowedBounds: f.parent.getNormalBounds() };
      f.context.nativePlayerWindowMode = mode;
      await f.context.controlNativePlayerWindow(mode, 'toggle-pip');
      assert.equal(overlay.calls.focus, before.focus, kind);
      assert.equal(overlay.calls.moveTop, before.top, kind);
      assert.equal(f.parent.calls.show, before.show, kind);
    }
  });

  await test('intentional overlay cleanup removes listeners and a delayed stale close cannot stop a replacement', async () => {
    const f = fixture();
    const old = await f.context.createNativePlayerOverlay(f.parent, { sessionId: 'old' });
    old.deferClosed = true;
    f.context.destroyNativePlayerOverlay();
    for (const event of parentEvents) assert.equal(f.parent.listenerCount(event), 0, event);
    const next = await f.context.createNativePlayerOverlay(f.parent, { sessionId: 'next' });
    f.context.nativePlayerRun = { cancelled: false };
    f.context.mediaBridge.getState = () => ({ nativePlayerActive: true });
    old.emit('closed');
    assert.equal(f.context.nativePlayerOverlayWindow, next);
    assert.equal(f.context.nativePlayerOverlaySessionId, 'next');
    assert.equal(f.calls.stops, 0);
    assert.equal(f.context.nativePlayerRun.cancelled, false);
    for (const event of parentEvents) assert.equal(f.parent.listenerCount(event), 1, event);
    next.close();
    assert.equal(f.calls.stops, 1);
    assert.equal(f.context.nativePlayerRun.cancelled, true);
    for (const event of parentEvents) assert.equal(f.parent.listenerCount(event), 0, event);
  });

  await test('single-flight lock precedes deferred source resolution and releases after cancellation', async () => {
    const resolver = deferred(), f = fixture({ resolver });
    const first = f.play();
    assert.ok(f.context.nativePlayerRun);
    assert.equal(f.calls.resolve, 1);
    await assert.rejects(f.play(), /zaten açılıyor veya açık/);
    assert.equal(f.calls.resolve, 1);
    await f.stop();
    resolver.resolve({ path: 'C:/fixture/movie.mkv' });
    await cancelledSuccess(first);
    assert.equal(f.calls.host, 0);
    assert.equal(f.calls.plays.length, 0);
    assert.equal(f.windows.length, 1);
    assert.equal(f.context.nativePlayerRun, null);
  });

  await test('stop and quit during source resolution or host startup block every late player window', async () => {
    for (const stage of ['source', 'host']) for (const cancel of ['stop', 'quit']) {
      const pending = deferred();
      const f = fixture(stage === 'source' ? { resolver: pending } : { hostStart: pending });
      const playing = f.play();
      const outcome = cancel === 'stop' ? cancelledSuccess(playing) : assert.rejects(playing, /iptal edildi/);
      await tick();
      if (stage === 'host') assert.equal(f.calls.host, 1);
      if (cancel === 'stop') await f.stop(); else f.quit();
      pending.resolve(stage === 'source' ? { path: 'C:/fixture/movie.mkv' } : { handle: '456' });
      await outcome;
      assert.equal(f.calls.plays.length, 0, stage + ':' + cancel);
      assert.equal(f.windows.length, 1, stage + ':' + cancel);
      assert.equal(f.context.nativePlayerOverlayWindow, null);
      assert.equal(f.context.nativePlayerRun, null);
    }
  });

  await test('host, overlay and transition failures restore the original mode and release cleanup resources', async () => {
    for (const failure of ['host', 'overlay', 'transition']) {
      const f = fixture({ hostError: failure === 'host', overlayLoadError: failure === 'overlay' });
      f.parent.state.alwaysOnTop = true;
      f.parent.state.kiosk = true;
      if (failure === 'transition') {
        const original = f.context.setFullScreenAndWait; let first = true;
        f.context.setFullScreenAndWait = async (...args) => {
          if (first) { first = false; throw new Error('fixture transition failure'); }
          return original(...args);
        };
      }
      await assert.rejects(f.play(), /fixture (host|overlay load|transition) failure/);
      assert.equal(f.parent.state.fullscreen, false, failure);
      assert.equal(f.parent.state.kiosk, true, failure);
      assert.equal(f.parent.state.alwaysOnTop, true, failure);
      assert.equal(f.context.nativePlayerOverlayWindow, null);
      assert.equal(f.context.nativePlayerWindowMode, null);
      assert.equal(f.context.nativePlayerRun, null);
      assert.equal(f.context.mediaPowerBlockerId, null);
      assert.equal(f.startedPower.size, 0);
      assert.ok(f.calls.stops >= 1);
      assert.ok(f.calls.destroyHost >= 1);
      for (const event of parentEvents) assert.equal(f.parent.listenerCount(event), 0, failure + ':' + event);
    }
  });

  await test('completion uses owner focus return and preserves background, hidden and minimized state without explicit activation', async () => {
    for (const state of ['foreground', 'background', 'hidden', 'minimized']) {
      const f = fixture();
      const playing = f.play();
      await tick();
      assert.equal(f.calls.plays.length, 1);
      assert.ok(f.context.nativePlayerOverlayWindow);
      if (state === 'background') f.focus({ externalApp: true });
      if (state === 'hidden') f.parent.hide();
      if (state === 'minimized') f.parent.minimize();
      const beforeFocus = f.parent.calls.focus, beforeShow = f.parent.calls.show;
      f.playback.resolve({ ok: true, code: 0 });
      assert.equal((await playing).ok, true);
      assert.equal(f.parent.calls.focus, beforeFocus, state);
      if (state === 'foreground') assert.equal(f.parent.isFocused(), true, 'The OS owner retains foreground without an explicit focus call');
      assert.equal(f.parent.calls.show, beforeShow, state);
      assert.equal(f.parent.isVisible(), state !== 'hidden', state);
      assert.equal(f.parent.isMinimized(), state === 'minimized', state);
      assert.equal(f.parent.isFullScreen(), false);
      assert.equal(f.context.nativePlayerRun, null);
      assert.equal(f.context.nativePlayerWindowMode, null);
      assert.equal(f.context.nativePlayerOverlayWindow, null);
      assert.equal(f.startedPower.size, 0);
    }
  });

  await test('delayed shared stop keeps the single-flight reservation through cleanup and mode restoration', async () => {
    const stopDelay = deferred(), restoreDelay = deferred(), f = fixture({ stopDelay });
    const playing = f.play();
    await tick();
    assert.equal(f.calls.plays.length, 1);
    const original = f.context.setFullScreenAndWait;
    f.context.setFullScreenAndWait = async (window, value) => {
      if (!value) await restoreDelay.promise;
      return original(window, value);
    };
    const stopping = f.stop();
    await tick();
    assert.ok(f.context.nativePlayerRun, 'A player exit must not release the reservation ahead of its pending stop');
    await assert.rejects(f.play(), /zaten açılıyor veya açık/);
    assert.equal(f.calls.resolve, 1);
    assert.equal(f.calls.stops, 1, 'Stop IPC and playback finally must share one stop operation');
    assert.ok(f.context.nativePlayerOverlayWindow, 'Overlay cleanup must await the shared stop');
    stopDelay.resolve();
    await stopping;
    await tick();
    assert.equal(f.context.nativePlayerOverlayWindow, null);
    assert.ok(f.context.nativePlayerRun, 'Mode restoration must retain the reservation after stop cleanup');
    await assert.rejects(f.play(), /zaten açılıyor veya açık/);
    restoreDelay.resolve();
    await playing;
    assert.equal(f.context.nativePlayerRun, null);
    assert.equal(f.parent.isFullScreen(), false);
    assert.equal(f.calls.stops, 1);
    assert.equal(f.calls.destroyHost, 1);
  });

  await test('source-resolution cancellation retains its reservation until pending stop cleanup ends', async () => {
    const resolver = deferred(), stopDelay = deferred(), f = fixture({ resolver, stopDelay });
    const playing = f.play();
    const result = cancelledSuccess(playing);
    const stopping = f.stop();
    assert.equal(f.calls.stops, 1);
    resolver.resolve({ path: 'C:/fixture/movie.mkv' });
    await tick();
    assert.ok(f.context.nativePlayerRun, 'Cancelled source resolution must not release a reservation while its old stop can still destroy windows');
    await assert.rejects(f.play(), /zaten açılıyor veya açık/);
    assert.equal(f.calls.resolve, 1);
    stopDelay.resolve();
    await stopping;
    await result;
    assert.equal(f.context.nativePlayerRun, null);
    assert.equal(f.windows.length, 1);
    assert.equal(f.calls.plays.length, 0);
  });

  await test('unexpected overlay and host close cancel fallback and share the deferred lifecycle stop', async () => {
    for (const closed of ['overlay', 'host']) {
      const stopDelay = deferred(), f = fixture({ stopDelay, playbackExit: { ok: false, code: 1 } });
      const playing = f.play();
      const rejected = assert.rejects(playing, /iptal edildi/);
      await tick();
      assert.equal(f.calls.plays.length, 1);
      if (closed === 'overlay') f.context.nativePlayerOverlayWindow.close();
      else {
        f.context.host = { exitCode: 1 };
        f.context.nativePlayerHostProcess = f.context.host;
        f.context.nativePlayerHostHandle = '123';
        f.handlers['host-unexpected-close']();
      }
      await tick();
      assert.equal(f.context.nativePlayerRun?.cancelled, true, closed + ' close must revoke retry/fallback playback');
      assert.equal(f.calls.stops, 1, closed + ' close and playback finally must share the same stop operation');
      assert.equal(f.calls.plays.length, 1, closed + ' close must not start safe-mode fallback on a disappeared surface');
      await assert.rejects(f.play(), /zaten açılıyor veya açık/);
      stopDelay.resolve();
      await rejected;
      assert.equal(f.context.nativePlayerRun, null);
      assert.equal(f.calls.destroyHost, 1);
    }
  });

  await test('actual overlay quit revokes the run before MPV and shares cleanup despite bad exit or command rejection', async () => {
    for (const commandError of [false, true]) {
      const stopDelay = deferred();
      const f = fixture({ stopDelay, commandError, playbackExit: { ok: false, code: 1 },
        onCommand: (action, context) => {
          assert.equal(action, 'quit');
          assert.equal(context.nativePlayerRun.cancelled, true, 'Quit must cancel retry/fallback before the bridge command');
          assert.equal(context.nativePlayerRun.userCancelled, true, 'Trusted user quit must return a successful cancellation to the frontend');
          assert.equal(context.nativePlayerWindowMode, null, 'Quit must revoke queued window controls before the bridge command');
        }
      });
      const playing = f.play();
      const playbackResult = cancelledSuccess(playing);
      const consumer = launchConsumer(playing);
      await tick();
      const overlay = f.context.nativePlayerOverlayWindow;
      const quitting = f.handlers['native-player-overlay:command']({ sender: overlay.webContents }, 'quit');
      const quitOutcome = quitting.then(result => ({ result }), error => ({ error }));
      await tick();
      assert.equal(f.calls.commands.length, 1);
      assert.equal(f.calls.stops, 1, 'Quit and playback finally must enter the same cached stop');
      assert.equal(f.calls.plays.length, 1, 'A non-ok user quit exit must never create a safe-video fallback');
      assert.ok(f.context.nativePlayerRun, 'Pending quit cleanup must retain the single-flight reservation');
      assert.equal(consumer.state.closed, 0, 'Frontend completion must wait for native cleanup');
      assert.equal(consumer.state.timers.length, 0, 'Pending user quit must not trigger frontend retry');
      const stopping = f.stop();
      await tick();
      assert.equal(f.calls.stops, 1, 'An overlapping main stop must reuse the quit cleanup');
      await assert.rejects(f.play(), /zaten açılıyor veya açık/);
      stopDelay.resolve();
      const outcome = await quitOutcome;
      if (commandError) assert.match(outcome.error?.message || '', /fixture quit command failure/);
      else assert.equal(outcome.result, true);
      await stopping;
      await playbackResult;
      await tick();
      assert.equal(consumer.state.closed, 1, 'Actual NativePlayerLaunch must close after successful user cancellation');
      assert.equal(consumer.state.timers.length, 0, 'User cancellation must never schedule the 420ms frontend retry');
      assert.equal(consumer.state.warnings.length, 0, 'User cancellation is not a launch failure');
      assert.equal(consumer.state.attempts, 0);
      assert.equal(consumer.state.playCalls.length, 1);
      consumer.cleanup();
      assert.equal(f.calls.stops, 1);
      assert.equal(f.calls.destroyHost, 1);
      assert.equal(f.calls.plays.length, 1);
      assert.equal(f.context.nativePlayerRun, null);
      assert.equal(f.context.nativePlayerWindowMode, null);
      assert.equal(f.context.nativePlayerOverlayWindow, null);
      assert.equal(f.parent.isFullScreen(), false);
      assert.equal(f.startedPower.size, 0);
      for (const event of parentEvents) assert.equal(f.parent.listenerCount(event), 0, event);
    }
  });

  await test('unauthorized, stale, missing and destroyed overlay senders cannot cancel playback or invoke quit', async () => {
    for (const kind of ['unauthorized', 'stale', 'missing', 'destroyed']) {
      const f = fixture(), playing = f.play();
      await tick();
      const run = f.context.nativePlayerRun, mode = f.context.nativePlayerWindowMode;
      const old = f.context.nativePlayerOverlayWindow;
      let sender = old.webContents;
      if (kind === 'unauthorized') sender = {};
      if (kind === 'stale') await f.context.createNativePlayerOverlay(f.parent, { sessionId: 'replacement' });
      if (kind === 'missing') f.context.nativePlayerOverlayWindow = null;
      if (kind === 'destroyed') old.state.destroyed = true;
      await assert.rejects(f.handlers['native-player-overlay:command']({ sender }, 'quit'), /kontrol katmanı etkin değil/);
      assert.equal(f.calls.commands.length, 0, kind);
      assert.equal(f.calls.stops, 0, kind);
      assert.equal(f.context.nativePlayerRun, run, kind);
      assert.equal(run.cancelled, false, kind);
      assert.equal(f.context.nativePlayerWindowMode, mode, kind);
      if (kind === 'destroyed') old.state.destroyed = false;
      f.playback.resolve({ ok: true, code: 0 });
      await playing;
    }
  });

  await test('actual NativePlayerLaunch preserves 420ms retries and terminal errors for genuine launch failures', async () => {
    for (const attempt of [0, 1, 2]) {
      const f = fixture({ hostError: true });
      const playing = f.play();
      const consumer = launchConsumer(playing, attempt);
      await assert.rejects(playing, /fixture host failure/);
      await tick();
      assert.equal(consumer.state.closed, 0, 'A genuine launch failure must not close the frontend player');
      assert.equal(consumer.state.warnings.length, 1);
      if (attempt < 2) {
        assert.equal(consumer.state.timers.length, 1);
        assert.equal(consumer.state.timers[0].milliseconds, 420);
        consumer.state.timers[0].callback();
        assert.equal(consumer.state.attempts, attempt + 1);
        consumer.cleanup();
        assert.deepEqual(consumer.state.cleared, [1]);
      } else {
        assert.equal(consumer.state.timers.length, 0, 'Exhausted retries must expose the genuine launch error');
        assert.ok(consumer.state.errors.at(-1));
        consumer.cleanup();
      }
    }
    const f = fixture(), playing = f.play(), consumer = launchConsumer(playing);
    await tick();
    f.playback.resolve({ ok: false, code: 1 });
    assert.equal((await playing).ok, false, 'An unrequested non-ok exit must retain its failure result');
    await tick();
    assert.equal(f.calls.plays.length, 2, 'Unrequested failures retain the existing safe-video retry');
    assert.equal(consumer.state.closed, 0);
    assert.equal(consumer.state.timers.length, 1);
    assert.equal(consumer.state.timers[0].milliseconds, 420);
    consumer.cleanup();
  });

  console.log(`Native app window: ${groups} offline groups passed; no Electron, browser or player.`);
})().catch(error => { console.error(error); process.exitCode = 1; });
