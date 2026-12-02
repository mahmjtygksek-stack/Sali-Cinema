// Execute actual control functions against deferred IPC/window fixtures; no GUI.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
function functions(file) {
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const values = new Map();
  const visit = node => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer)
      values.set(node.name.text, node.initializer.getText(tree));
    ts.forEachChild(node, visit);
  }; visit(tree); return values;
}
const overlay = functions('desktop/player-overlay.js'), main = functions('desktop/main.cjs');
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const tick = () => new Promise(resolve => setImmediate(resolve));
const install = (context, values, names) => {
  for (const name of names) {
    assert.ok(values.has(name), 'Actual function missing: ' + name);
    vm.runInContext(name + ' = (' + values.get(name) + ')', context);
  }
};
let groups = 0;
async function test(name, run) { await run(); groups++; console.log('PASS ' + name); }

(async () => {
  await test('volume drag coalesces writes, preserves zero and invalidates an old status read', async () => {
    const write = deferred(), read = deferred(), calls = [];
    let active = 0, maxActive = 0, rendered = 150;
    const context = vm.createContext({
      polling: false, volumeRevision: 1, volumeTimer: 0, volumeWritePromise: null,
      subtitleDelayRevision: 0, subtitleDelayGeneration: 0, videoColorRevision: 0,
      trackSelectionPending: false,
      volumeEditing: true, pendingVolume: 150, clearTimeout() {}, showToast() {}, revealControls() {},
      api: {
        async command(action, value) {
          assert.equal(action, 'set-volume'); calls.push(value); active++; maxActive = Math.max(maxActive, active);
          if (calls.length === 1) await write.promise;
          active--;
        },
        getStatus: () => read.promise
      },
      updateInterface(snapshot, options) { if (options.allowVolume) rendered = snapshot.volume; }
    });
    install(context, overlay, ['pollStatus', 'flushVolume']);
    const flushing = context.flushVolume();
    const polling = context.pollStatus();
    context.pendingVolume = 20; context.pendingVolume = 0; rendered = 0;
    write.resolve(); await flushing;
    read.resolve({ active: true, volume: 100 }); await polling;
    assert.deepEqual(calls, [150, 0]); assert.equal(maxActive, 1);
    assert.equal(rendered, 0, 'A stale read must not undo the final drag value.');
    assert.equal(context.volumeWritePromise, null);
    assert.equal(context.pendingVolume, null);
  });
  await test('failed volume write reports the failure and accepts the next write', async () => {
    const errors = [], calls = [];
    const context = vm.createContext({ volumeRevision: 0, volumeTimer: 0, volumeWritePromise: null,
      volumeEditing: true, pendingVolume: 0, clearTimeout() {}, revealControls() {}, pollStatus() {},
      showToast: message => errors.push(message), api: { async command(action, value) {
        calls.push(value); if (calls.length === 1) throw new Error('fixture pipe failure');
      } } });
    install(context, overlay, ['flushVolume']); await context.flushVolume();
    context.pendingVolume = 200; await context.flushVolume();
    assert.deepEqual(calls, [0, 200]); assert.equal(errors.length, 1);
    assert.equal(context.volumeWritePromise, null);
  });
  const subtitleFixture = () => {
    const calls = [], shell = { clientHeight: 1440, classList: { contains: () => true } };
    const controls = { offsetTop: 1280 };
    const context = vm.createContext({ shell, controls, subtitleLifted: null, subtitleLiftKey: null,
      subtitlePositionCommand: Promise.resolve(), api: { async command(action, value) {
        assert.equal(action, 'set-subtitle-lifted'); calls.push(value);
      } } });
    install(context, overlay, ['setSubtitleLifted', 'refreshSubtitleLift']);
    return { context, calls, shell, controls };
  };
  await test('subtitle clearance follows fullscreen/PiP resize and deduplicates the same native margin', async () => {
    const f = subtitleFixture();
    f.context.refreshSubtitleLift(); await f.context.subtitlePositionCommand;
    assert.equal(f.context.subtitleLiftKey, 'true:170');
    f.shell.clientHeight = 360; f.controls.offsetTop = 239;
    f.context.refreshSubtitleLift(); await f.context.subtitlePositionCommand;
    assert.equal(f.context.subtitleLiftKey, 'true:381');
    assert.equal(f.calls[1].clearanceRatio, 137 / 360);
    f.context.refreshSubtitleLift(); await f.context.subtitlePositionCommand;
    assert.equal(f.calls.length, 2);
    f.context.setSubtitleLifted(false); await f.context.subtitlePositionCommand;
    assert.equal(f.calls[2], false); assert.equal(f.context.subtitleLiftKey, 'false:48');
    f.shell.classList.contains = () => false;
    f.context.refreshSubtitleLift(); await f.context.subtitlePositionCommand;
    assert.equal(f.calls.length, 3, 'Hidden controls must stay at the resting margin after resize.');
    const source = fs.readFileSync(path.join(root, 'desktop/player-overlay.js'), 'utf8');
    assert.match(source, /addEventListener\("resize",\s*\(\)\s*=>\s*\{\s*refreshSubtitleLift\(\)/);
    assert.match(source, /new ResizeObserver\(refreshSubtitleLift\)\.observe\(controls\)/);
  });
  await test('subtitle lift writes serialize, retry failures and cannot clear a newer resize', async () => {
    const f = subtitleFixture(), first = deferred(); let active = 0, maxActive = 0;
    f.context.api.command = async (action, value) => {
      f.calls.push(value); active++; maxActive = Math.max(maxActive, active);
      try { if (f.calls.length === 1) await first.promise; } finally { active--; }
    };
    f.context.refreshSubtitleLift(); await tick();
    f.shell.clientHeight = 360; f.controls.offsetTop = 239;
    f.context.refreshSubtitleLift();
    first.reject(new Error('fixture pipe failure')); await f.context.subtitlePositionCommand;
    assert.equal(f.context.subtitleLiftKey, 'true:381'); assert.equal(maxActive, 1);
    f.context.api.command = async () => { throw new Error('fixture pipe failure'); };
    f.context.setSubtitleLifted(false); await f.context.subtitlePositionCommand;
    assert.equal(f.context.subtitleLiftKey, null);
    f.context.api.command = async (action, value) => f.calls.push(value);
    f.context.setSubtitleLifted(false); await f.context.subtitlePositionCommand;
    assert.equal(f.context.subtitleLiftKey, 'false:48'); assert.equal(f.calls.at(-1), false);
  });
  await test('subtitle clearance falls back safely before layout is available', async () => {
    for (const [height, top] of [[0, 0], [NaN, 0], [360, NaN], [360, -1], [360, 400]]) {
      const f = subtitleFixture(); f.shell.clientHeight = height; f.controls.offsetTop = top;
      f.context.setSubtitleLifted(true); await f.context.subtitlePositionCommand;
      assert.equal(f.calls[0], true); assert.equal(f.context.subtitleLiftKey, 'true:170');
    }
  });
  const windowFixture = () => {
    const initialBounds = { x: 120, y: 80, width: 1280, height: 720 };
    const state = { bounds: { ...initialBounds }, minimumSize: [1280, 720], fullscreen: true,
      kiosk: true, maximized: false, destroyed: false, moved: 0, alwaysOnTop: '' };
    const window = {
      isDestroyed: () => state.destroyed, isFullScreen: () => state.fullscreen,
      isKiosk: () => state.kiosk, isMaximized: () => state.maximized,
      getBounds: () => ({ ...state.bounds }), getNormalBounds: () => ({ ...initialBounds }),
      getMinimumSize: () => [...state.minimumSize],
      isVisible: () => true, isMinimized: () => false,
      setBounds: value => { state.bounds = { ...value }; },
      setMinimumSize: (...values) => { state.minimumSize = values; },
      maximize: () => { state.maximized = true; }, unmaximize: () => { state.maximized = false; },
      setAlwaysOnTop: (value, level) => { state.alwaysOnTop = value ? level : false; }, show() {}
    };
    const mode = { window, pip: false, beforePip: null, boundsChanged: false, windowedBounds: initialBounds };
    const context = vm.createContext({ nativePlayerWindowMode: mode, quitting: false,
      BrowserWindow: { getFocusedWindow: () => window },
      nativePlayerOverlayWindow: { moveTop: () => state.moved++ },
      setKioskAndWait: async (win, value) => { state.kiosk = value; },
      setFullScreenAndWait: async (win, value) => { state.fullscreen = value; },
      screen: { getDisplayMatching: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }) }
    });
    install(context, main, ['isNativePlayerForeground', 'controlNativePlayerWindow']);
    return { context, mode, state, initialBounds };
  };
  await test('PiP uses the same player window and restores its former bounds/mode/minimum', async () => {
    const f = windowFixture(); await f.context.controlNativePlayerWindow(f.mode, 'toggle-pip');
    assert.equal(f.mode.pip, true); assert.equal(f.state.fullscreen, false); assert.equal(f.state.kiosk, false);
    assert.deepEqual(f.state.bounds, { x: 1256, y: 656, width: 640, height: 360 });
    assert.deepEqual(f.state.minimumSize, [360, 203]);
    assert.equal(f.state.alwaysOnTop, 'floating');
    await f.context.controlNativePlayerWindow(f.mode, 'toggle-pip');
    assert.equal(f.mode.pip, false); assert.equal(f.mode.beforePip, null);
    assert.equal(f.state.fullscreen, true); assert.equal(f.state.kiosk, true);
    assert.equal(f.state.alwaysOnTop, false, 'Leaving PiP must not keep normal playback above other apps.');
    assert.deepEqual(f.state.bounds, f.initialBounds); assert.deepEqual(f.state.minimumSize, [1280, 720]);
  });
  await test('fullscreen exit restores normal bounds; fullscreen from PiP clears compact mode', async () => {
    const f = windowFixture(); await f.context.controlNativePlayerWindow(f.mode, 'toggle-fullscreen');
    assert.equal(f.state.fullscreen, false); assert.deepEqual(f.state.bounds, f.initialBounds);
    assert.equal(f.state.alwaysOnTop, false);
    await f.context.controlNativePlayerWindow(f.mode, 'toggle-pip');
    await f.context.controlNativePlayerWindow(f.mode, 'toggle-fullscreen');
    assert.equal(f.state.fullscreen, true); assert.equal(f.mode.pip, false);
    assert.equal(f.state.alwaysOnTop, false);
    assert.deepEqual(f.state.minimumSize, [1280, 720]);
  });
  await test('stale/destroyed sessions and a session revoked during transition cannot resize the app', async () => {
    for (const kind of ['stale', 'destroyed', 'quitting']) {
      const f = windowFixture();
      if (kind === 'stale') f.context.nativePlayerWindowMode = null;
      else if (kind === 'destroyed') f.state.destroyed = true;
      else f.context.quitting = true;
      await assert.rejects(f.context.controlNativePlayerWindow(f.mode, 'toggle-pip'), /etkin değil/);
      assert.deepEqual(f.state.bounds, f.initialBounds);
    }
    const f = windowFixture(), transition = deferred();
    f.context.setKioskAndWait = () => transition.promise;
    const changing = f.context.controlNativePlayerWindow(f.mode, 'toggle-pip');
    f.context.nativePlayerWindowMode = null; transition.resolve();
    await assert.rejects(changing, /etkin değil/);
    assert.deepEqual(f.state.bounds, f.initialBounds); assert.equal(f.state.moved, 0);
  });
  console.log(`Native window/volume: ${groups} offline groups passed; no Electron, browser or player.`);
})().catch(error => { console.error(error); process.exitCode = 1; });
