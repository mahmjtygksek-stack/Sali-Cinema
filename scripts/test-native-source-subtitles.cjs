const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { MediaBridgeController } = require('../desktop/media-bridge.cjs');

let cases = 0;
const test = async (name, verify) => { await verify(); cases++; console.log('PASS ' + name); };
const loadedPath = 'http://127.0.0.1:3210/api/real-debrid/stream/fixture?transport=cache';
const internal = { id: 2, type: 'sub', lang: 'tur', external: false, forced: false };
const fixture = (properties = {}) => {
  const bridge = Object.create(MediaBridgeController.prototype);
  bridge.mpvProcess = { exitCode: null };
  bridge.mpvIpcPath = 'fixture-pipe';
  bridge.getState = () => ({ nativePlayerActive: true });
  const data = { path: loadedPath, 'time-pos': 44, duration: 120, aid: 1, sid: 2,
    'track-list': [{ id: 1, type: 'video', external: false }, internal], ...properties };
  bridge.sendNativePlayerCommands = async (commands) => commands.map(([, property]) => data[property]);
  return bridge;
};

(async () => {
  await test('actual bridge samples stable loaded path and explicit internal track evidence', async () => {
    const bridge = fixture({ 'track-list': [{ id: 1, type: 'video', external: false }, internal,
      { id: 3, type: 'sub', lang: 'tr' }, { id: 4, type: 'sub', external: null },
      { id: 5, type: 'sub', external: true, 'external-filename': 'fixture.srt', forced: true }] });
    const start = Date.now();
    const snapshot = await bridge.getNativePlayerSnapshot();
    assert.equal(snapshot.active, true);
    assert.equal(snapshot.mediaPath, loadedPath);
    assert.equal(snapshot.tracksLoaded, true);
    assert.equal(snapshot.pathStable, true);
    assert.ok(snapshot.observedAt >= start && snapshot.observedAt <= Date.now());
    assert.equal(snapshot.position, 44);
    assert.equal(snapshot.duration, 120);
    assert.equal(snapshot.subtitleId, 2);
    assert.equal(snapshot.tracks[1].external, false);
    assert.equal(snapshot.tracks[1].forced, false);
    assert.equal(snapshot.tracks[2].external, undefined);
    assert.equal(snapshot.tracks[3].external, undefined);
    assert.equal('forced' in snapshot.tracks[2], false);
    assert.equal(snapshot.tracks[4].external, true);
    assert.equal(snapshot.tracks[4].externalFilename, 'fixture.srt');
    assert.equal(snapshot.tracks[4].forced, true);
  });
  await test('failed, missing or unloaded IPC cannot become known negative subtitle evidence', async () => {
    const failed = fixture();
    failed.sendNativePlayerCommands = async () => { throw new Error('fixture IPC failure'); };
    const snapshot = await failed.getNativePlayerSnapshot();
    assert.equal(snapshot.active, true);
    assert.equal(snapshot.tracksLoaded, false);
    assert.equal(snapshot.pathStable, false);
    assert.equal(snapshot.mediaPath, '');
    assert.deepEqual(snapshot.tracks, []);
    assert.equal((await fixture({ 'track-list': null }).getNativePlayerSnapshot()).tracksLoaded, false);
    assert.equal((await fixture({ path: '' }).getNativePlayerSnapshot()).pathStable, false);
    assert.equal((await fixture({ 'track-list': [] }).getNativePlayerSnapshot()).tracksLoaded, true);
  });
  await test('file, process or IPC switches during sampling invalidate source proof', async () => {
    for (const mutation of ['path', 'process', 'pipe', 'exit']) {
      const bridge = fixture();
      const original = bridge.sendNativePlayerCommands;
      bridge.sendNativePlayerCommands = async commands => {
        const values = await original(commands);
        if (mutation === 'path') values[values.length - 1] = loadedPath + '&different-file=1';
        if (mutation === 'process') bridge.mpvProcess = { exitCode: null };
        if (mutation === 'pipe') bridge.mpvIpcPath = 'other-pipe';
        if (mutation === 'exit') bridge.mpvProcess.exitCode = 0;
        return values;
      };
      assert.equal((await bridge.getNativePlayerSnapshot()).pathStable, false, mutation);
    }
  });
  await test('inactive player makes no IPC request', async () => {
    const bridge = fixture();
    bridge.getState = () => ({ nativePlayerActive: false });
    bridge.sendNativePlayerCommands = async () => { assert.fail('Inactive player must not poll'); };
    assert.deepEqual(await bridge.getNativePlayerSnapshot(), { active: false });
  });

  const source = fs.readFileSync(path.join(__dirname, '../desktop/main.cjs'), 'utf8');
  const tree = ts.createSourceFile('main.cjs', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  let callback;
  const visit = node => {
    if (ts.isCallExpression(node) && node.expression.getText(tree) === 'ipcMain.handle'
      && node.arguments[0]?.text === 'native-player-overlay:get-status') callback = node.arguments[1];
    ts.forEachChild(node, visit);
  };
  visit(tree);
  assert.ok(callback, 'Actual native overlay status handler must exist');
  const handlerFixture = (snapshot = { active: true, tracksLoaded: true, pathStable: true }) => {
    const contents = {}, records = [];
    const context = {
      nativePlayerOverlayWindow: { isDestroyed: () => false, webContents: contents },
      nativePlayerOverlaySessionId: 'fixture-session',
      nativePlayerOverlayContext: {},
      nativePlayerWindowMode: null,
      mediaBridge: { getNativePlayerSnapshot: async () => snapshot },
      backendModule: { recordNativeSourceSubtitles: (id, observed) => records.push({ id, observed }) }
    };
    const handler = vm.runInNewContext('(' + callback.getText(tree) + ')', context);
    return { handler, context, event: { sender: contents }, snapshot, records };
  };
  const assertStatus = (actual, expected) => {
    for (const [key, value] of Object.entries(expected)) assert.equal(actual[key], value);
    assert.equal(actual.fullscreen, false);
    assert.equal(actual.pip, false);
  };
  await test('actual trusted overlay handler records only its fresh same-session snapshot', async () => {
    const f = handlerFixture();
    assertStatus(await f.handler(f.event), f.snapshot);
    assert.equal(f.records.length, 1);
    assert.equal(f.records[0].id, 'fixture-session');
    assert.equal(f.records[0].observed, f.snapshot);
  });
  await test('untrusted or destroyed overlay cannot supply native subtitle evidence', async () => {
    for (const kind of ['sender', 'destroyed', 'missing']) {
      const f = handlerFixture();
      f.context.mediaBridge.getNativePlayerSnapshot = async () => { assert.fail('Unauthorized IPC'); };
      if (kind === 'sender') f.event.sender = {};
      if (kind === 'destroyed') f.context.nativePlayerOverlayWindow.isDestroyed = () => true;
      if (kind === 'missing') f.context.nativePlayerOverlayWindow = null;
      assert.equal((await f.handler(f.event)).active, false);
      assert.equal(f.records.length, 0);
    }
  });
  await test('session, window and context switches discard stale status and subtitle evidence', async () => {
    for (const changeOwner of [
      context => { context.nativePlayerOverlaySessionId = 'new-session'; },
      context => { context.nativePlayerOverlayWindow = { isDestroyed: () => false, webContents: {} }; },
      context => { context.nativePlayerOverlayContext = {}; }
    ]) {
      const f = handlerFixture();
      f.context.mediaBridge.getNativePlayerSnapshot = async () => {
        changeOwner(f.context);
        return f.snapshot;
      };
      const status = await f.handler(f.event);
      assert.equal(status.active, false);
      assert.deepEqual(Object.keys(status), ['active']);
      assert.equal(f.records.length, 0);
    }
  });
  await test('recorder failure preserves the current trusted playback status', async () => {
    const failure = handlerFixture();
    failure.context.backendModule.recordNativeSourceSubtitles = () => { throw new Error('fixture cache error'); };
    assertStatus(await failure.handler(failure.event), failure.snapshot);
  });
  console.log(`${cases} native source subtitle groups passed`);
})().catch(error => { console.error(error); process.exitCode = 1; });
