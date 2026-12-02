// Exercise the actual desktop helpers/IPC and MPV launch method without Electron or a player.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { EventEmitter } = require('node:events');
const { createHash } = require('node:crypto');

const mainSource = fs.readFileSync(path.join(__dirname, '../desktop/main.cjs'), 'utf8');
const bridgeSource = fs.readFileSync(path.join(__dirname, '../desktop/media-bridge.cjs'), 'utf8');
const declarations = new Map(), callbacks = new Map(), methods = new Map();
for (const [filename, source] of [['main.cjs', mainSource], ['media-bridge.cjs', bridgeSource]]) {
  const tree = ts.createSourceFile(filename, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const visit = node => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer)
      declarations.set(node.name.text, node.initializer.getText(tree));
    if (ts.isCallExpression(node) && node.expression.getText(tree) === 'ipcMain.handle')
      callbacks.set(node.arguments[0]?.text, node.arguments[1]?.getText(tree));
    if (ts.isMethodDeclaration(node)) methods.set(node.name.getText(tree), node.getText(tree));
    ts.forEachChild(node, visit);
  };
  visit(tree);
}
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'sali-subtitle-sync-'));
const plain = value => JSON.parse(JSON.stringify(value));
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((a, b) => { resolve = a; reject = b; });
  return { promise, resolve, reject };
};
let sequence = 0, groups = 0;
const test = async (name, verify) => { await verify(); groups++; console.log('PASS ' + name); };
const movie = { mediaType: 'movie', tmdbId: 123, title: 'Fixture movie', year: 2026,
  sourceKey: createHash('sha256').update('fixture-source').digest('hex') };
const show = { mediaType: 'show', tmdbId: 456, title: 'Fixture show', seasonNumber: 0, episodeNumber: 1 };

const fixture = (options = {}) => {
  const root = options.root || path.join(directory, String(sequence++));
  const writes = [], controls = [];
  const data = { delay: 0, snapshots: 0, activeCommands: 0, maximum: 0, subtitleId: 1, visible: true,
    tracks: [1, 2].map(id => ({ id, type: 'sub', external: false, lang: id === 1 ? 'tr' : 'en', codec: 'mov_text' })) };
  const ownerWindow = { webContents: {}, destroyed: false, isDestroyed() { return this.destroyed; } };
  const context = vm.createContext({
    Error, process, Buffer, TextDecoder, createHash, path,
    app: { getPath: () => root },
    fs: { ...fs, writeFileSync: (...args) => {
      if (options.failWrite) throw new Error('fixture disk full');
      writes.push(args[0]); return fs.writeFileSync(...args);
    } },
    nativePlayerOverlayWindow: ownerWindow,
    nativePlayerOverlaySessionId: 'fixture-session',
    nativePlayerOverlayContext: { sourceKey: movie.sourceKey, ...(options.context || movie) },
    nativePlayerWindowMode: null,
    backendModule: null,
    nativePlayerRun: null,
    stopNativePlayerRun: () => assert.fail('Unexpected stop'),
    controlNativePlayerWindow: () => assert.fail('Unexpected window command'),
    nativePlayerWindowCommand: Promise.resolve(),
    dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: [options.subtitlePath] }) }
  });
  const bridge = {
    mpvProcess: { exitCode: null }, mpvIpcPath: 'fixture-pipe',
    async sendNativePlayerCommands(commands) {
      for (const command of commands) {
        assert.equal(command[0], 'sub-add'); assert.equal(command[2], 'auto');
        data.tracks.push({ id: Math.max(...data.tracks.map(track => track.id)) + 1,
          type: 'sub', external: true, externalFilename: command[1], codec: 'subrip' });
      }
      return commands.map(() => null);
    },
    async getNativePlayerSnapshot() {
      data.snapshots++;
      const snapshot = { active: true, pathStable: true, subtitleDelay: data.delay,
        mediaPath: bridge.nativeMediaSource.path, tracksLoaded: true, tracks: data.tracks,
        subtitleVisible: data.visible, subtitleId: data.subtitleId };
      return options.snapshot ? await options.snapshot(snapshot, data.snapshots, context) : snapshot;
    },
    async controlNativePlayer(action, value) {
      controls.push([action, value]); data.maximum = Math.max(data.maximum, ++data.activeCommands);
      try {
        const result = options.control ? await options.control(action, value, context) : true;
        if (result === true) {
          if (action === 'set-subtitle-delay') data.delay = value;
          if (action === 'set-subtitle') { data.subtitleId = value; data.visible = true; }
          if (action === 'cycle-subtitle') data.subtitleId = data.subtitleId === 1 ? 2 : 1;
          if (action === 'toggle-subtitle') data.visible = !data.visible;
        }
        return result;
      } finally { data.activeCommands--; }
    },
    addNativeSubtitle: options.addNativeSubtitle || (() => assert.fail('Unexpected subtitle import'))
  };
  bridge.nativeMediaSource = { player: bridge.mpvProcess, ipcPath: bridge.mpvIpcPath,
    path: 'http://127.0.0.1:3210/api/stream/subtitle-fixture' };
  context.mediaBridge = bridge;
  for (const name of ['NATIVE_SUBTITLE_MANIFEST_NAME', 'NATIVE_SUBTITLE_EXTENSIONS',
    'isNativeSubtitleKey', 'hashNativeSubtitleIdentity', 'normalizeNativeSubtitleScopes', 'normalizeNativeSubtitleSelections',
    'getNativeSubtitleSourceKey', 'nativeSubtitleTrackHashCache', 'getNativeSubtitleTrackKey', 'getNativeSubtitleSyncKey',
    'normalizeNativeSubtitleDelay', 'sanitizeNativeSubtitleSegment', 'getNativeSubtitleIdentity',
    'getNativeSubtitleDirectory', 'getNativeSubtitleManifestPath', 'readNativeSubtitleManifest', 'listPersistedNativeSubtitles',
    'writeNativeSubtitleManifest', 'decodeNativeSubtitleBuffer', 'normalizeNativeSubtitleFile',
    'inferNativeSubtitleLanguage', 'isNativeOverlaySender', 'nativeSubtitleDelayCommand', 'nativeSubtitleScopeState',
    'nativeSubtitleScopeRestorePending', 'queueNativeSubtitleMutation', 'captureNativeSubtitleOwner', 'getNativeSubtitleScopeState',
    'nativeSubtitleSnapshotWithScope', 'applyNativeSubtitleScope', 'ensureNativeSubtitleScope', 'persistNativeSubtitleSelection', 'setNativeSubtitleDelay']) {
    assert.ok(declarations.has(name), 'Actual declaration must exist: ' + name);
    vm.runInContext(`var ${name} = (${declarations.get(name)});`, context);
  }
  const command = vm.runInContext('(' + callbacks.get('native-player-overlay:command') + ')', context);
  const status = vm.runInContext('(' + callbacks.get('native-player-overlay:get-status') + ')', context);
  const importSubtitle = vm.runInContext('(' + callbacks.get('native-player-overlay:import-subtitle') + ')', context);
  return { context, bridge, data, controls, writes, command, status, importSubtitle,
    event: { sender: ownerWindow.webContents }, root,
    read: media => context.readNativeSubtitleManifest(media || context.nativePlayerOverlayContext),
    write: (manifest, media) => context.writeNativeSubtitleManifest(media || context.nativePlayerOverlayContext, manifest),
    manifestPath: media => context.getNativeSubtitleManifestPath(media || context.nativePlayerOverlayContext),
    key: () => context.getNativeSubtitleSyncKey(context.nativePlayerOverlayContext, { active: true, pathStable: true,
      tracksLoaded: true, tracks: data.tracks, subtitleId: data.subtitleId }),
    delay(seconds, syncKey) { return command({ sender: ownerWindow.webContents }, 'set-subtitle-delay', {
      seconds, syncKey: syncKey === undefined ? this.key() : syncKey }); } };
};

const playFixture = () => {
  const args = [];
  const child = new EventEmitter(); child.exitCode = null;
  const context = vm.createContext({
    Error, process, path, fs: { existsSync: () => true },
    findMpvExecutable: () => path.join(directory, 'mpv.exe'),
    normalizeNativeMediaSource: sourcePath => ({ value: sourcePath, extension: '.mkv', title: 'Fixture' }),
    SUBTITLE_REST_MARGIN: 48,
    appendChildLogs: () => {},
    spawn: (_executable, commandArgs) => { args.push(...commandArgs); return child; }
  });
  const playNative = vm.runInContext('({' + methods.get('playNative') + '}).playNative', context);
  const bridge = { configRoot: directory, watchLaterRoot: directory, logRoot: directory,
    stopNativePlayer: async () => {}, readConfiguredToken: () => '',
    writeConfiguration: () => ({ inputConfigPath: 'fixture-input', mpvConfigPath: 'fixture-config' }),
    startNativeHealthController: () => {}, stopNativeHealthController: () => {}, updateState: () => {},
    selectNativeSubtitlePath: () => assert.fail('Unexpected preferred subtitle') };
  return { args, child, bridge, playNative };
};

(async () => {
  try {
    await test('old and missing manifests default to zero; signed delay preserves subtitle choices and entries', async () => {
      const f = fixture();
      assert.equal(f.read().delaySeconds, 0);
      const legacy = { version: 1, preferred: 'fixture.srt', disabled: true,
        entries: { 'fixture.srt': { title: 'Fixture', language: 'tr', hash: 'fixture-hash' } } };
      fs.mkdirSync(path.dirname(f.manifestPath()), { recursive: true });
      fs.writeFileSync(f.manifestPath(), JSON.stringify(legacy));
      assert.equal(f.read().delaySeconds, 0);
      for (const seconds of [-120, -0.5, 2.5, 120, 0]) {
        const result = await f.delay(seconds);
        assert.equal(result.persisted, true);
        assert.equal(result.sessionId, 'fixture-session');
        assert.equal(result.snapshot.sessionId, 'fixture-session');
        assert.equal(result.snapshot.subtitleDelay, seconds);
        assert.equal(result.snapshot.subtitleSyncKey, f.key());
        assert.deepEqual(plain(f.read()), { ...legacy, version: 2, delaySeconds: 0,
          scopedDelays: { [f.key()]: seconds }, sourceSelections: {} });
      }
      assert.equal((await f.status(f.event)).sessionId, 'fixture-session');
      for (const invalid of ['2', null, false, 121, -121]) {
        fs.writeFileSync(f.manifestPath(), JSON.stringify({ ...legacy, delaySeconds: invalid }));
        assert.equal(f.read().delaySeconds, 0);
      }
    });

    await test('movie, series specials, seasons and episodes retain independent manifests', async () => {
      const f = fixture();
      const contexts = [movie, { ...movie, tmdbId: 124 }, show, { ...show, episodeNumber: 2 },
        { ...show, seasonNumber: 1 }, { ...show, tmdbId: 457 }];
      for (let index = 0; index < contexts.length; index++) f.write({ delaySeconds: index - 2 }, contexts[index]);
      assert.equal(new Set(contexts.map(context => f.manifestPath(context))).size, contexts.length);
      for (let index = 0; index < contexts.length; index++) assert.equal(f.read(contexts[index]).delaySeconds, index - 2);
      const incomplete = fixture({ context: { ...show, episodeNumber: 0 } });
      await assert.rejects(incomplete.delay(1), /Bölüm bilgisi/);
      assert.equal(incomplete.controls.length, 0);
    });

    await test('invalid values, forged sender, failed ACK and unverified snapshot never persist', async () => {
      const f = fixture();
      for (const value of [undefined, null, false, true, '', '0', [], {}, NaN, Infinity, -Infinity, -120.01, 120.01])
        await assert.rejects(f.command(f.event, 'set-subtitle-delay', value), /Geçersiz altyazı zaman ayarı/);
      await assert.rejects(f.command({ sender: {} }, 'set-subtitle-delay', 0), /kontrol katmanı/);
      assert.equal(f.data.snapshots, 0); assert.equal(f.controls.length, 0); assert.equal(f.writes.length, 0);
      const failed = fixture({ control: async () => { throw new Error('fixture MPV rejection'); } });
      await assert.rejects(failed.delay(-1), /fixture MPV rejection/);
      assert.equal(failed.writes.length, 0);
      for (const override of [{ pathStable: false }, { active: false }, { mediaPath: 'changed-media' },
        { subtitleDelay: null }, { subtitleDelay: 99 }]) {
        const unverified = fixture({ snapshot: (snapshot, count) => count === 2 ? { ...snapshot, ...override } : snapshot });
        await assert.rejects(unverified.delay(1), /kaydedilmedi/);
        assert.equal(unverified.writes.length, 0);
      }
    });

    await test('disk failure reports applied but unsaved and keeps existing manifest bytes', async () => {
      const f = fixture({ failWrite: true });
      const before = JSON.stringify({ version: 1, preferred: 'fixture.srt', disabled: false, delaySeconds: 2, entries: {} });
      fs.mkdirSync(path.dirname(f.manifestPath()), { recursive: true }); fs.writeFileSync(f.manifestPath(), before);
      await assert.rejects(f.delay(1), /uygulandı ancak kaydedilemedi/);
      assert.equal(f.data.delay, 1);
      assert.equal(fs.readFileSync(f.manifestPath(), 'utf8'), before);
    });

    await test('changed session, context, window, process, pipe or path reject stale persistence', async () => {
      for (const change of [
        context => { context.nativePlayerOverlaySessionId = 'new-session'; },
        context => { context.nativePlayerOverlayContext = { ...movie, tmdbId: 999 }; },
        context => { context.nativePlayerOverlayContext.tmdbId = 999; },
        context => { context.nativePlayerOverlayWindow = { webContents: {}, isDestroyed: () => false }; },
        context => { context.nativePlayerOverlayWindow.destroyed = true; },
        context => { context.mediaBridge.mpvProcess = { exitCode: null }; },
        context => { context.mediaBridge.mpvIpcPath = 'new-pipe'; },
        context => { context.mediaBridge.nativeMediaSource.path = 'changed-media'; },
        context => { context.mediaBridge.nativeMediaSource = { ...context.mediaBridge.nativeMediaSource }; }
      ]) {
        const f = fixture({ control: async (_action, _value, context) => { change(context); return true; } });
        await assert.rejects(f.delay(1), /Oynatma değişti/);
        assert.equal(f.writes.length, 0); assert.equal(f.read(movie).delaySeconds, 0);
      }
      const beforeAck = fixture({ snapshot: (snapshot, _count, context) => {
        context.nativePlayerOverlaySessionId = 'changed-during-snapshot'; return snapshot;
      } });
      await assert.rejects(beforeAck.delay(1), /Oynatma değişti/);
      assert.equal(beforeAck.controls.length, 0);
    });

    await test('rapid commands serialize in order and pending old-context commands cannot follow playback changes', async () => {
      const gate = deferred();
      let first = true;
      const f = fixture({ control: async () => { if (first) { first = false; await gate.promise; } return true; } });
      const commands = [-0.5, -1, 0].map(value => f.delay(value));
      await tick(); assert.equal(f.controls.length, 1); gate.resolve();
      const results = await Promise.all(commands);
      assert.deepEqual(results.map(result => result.snapshot.subtitleDelay), [-0.5, -1, 0]);
      assert.equal(f.data.maximum, 1); assert.equal(f.read().delaySeconds, 0);
      const changedGate = deferred();
      const changed = fixture({ control: async () => { await changedGate.promise; return true; } });
      const oldCommands = [1, 2].map(value => changed.delay(value));
      const settled = Promise.allSettled(oldCommands);
      await tick(); changed.context.nativePlayerOverlaySessionId = 'next-session'; changedGate.resolve();
      assert.ok((await settled).every(result => result.status === 'rejected'));
      assert.equal(changed.controls.length, 1); assert.equal(changed.writes.length, 0);
    });

    await test('playNative passes signed saved delay and explicit zero to MPV without launching a process', async () => {
      for (const subtitleDelay of [undefined, -0.5, 1.5, 0]) {
        const f = playFixture();
        const playback = f.playNative.call(f.bridge, { sourcePath: path.join(directory, 'fixture.mkv'), parentWindowHandle: '123', subtitleDelay });
        await tick();
        assert.equal(f.args.filter(argument => argument.startsWith('--sub-delay=')).length, 1);
        assert.ok(f.args.includes('--sub-delay=' + (subtitleDelay === undefined ? 0 : subtitleDelay)));
        f.child.exitCode = 0; f.child.emit('close', 0, null); await playback;
      }
      for (const subtitleDelay of ['0', null, NaN, Infinity, -121, 121]) {
        const f = playFixture();
        await assert.rejects(f.playNative.call(f.bridge, { sourcePath: 'fixture.mkv', parentWindowHandle: '123', subtitleDelay }), /Geçersiz altyazı zaman ayarı/);
        assert.equal(f.args.length, 0);
      }
      const f = fixture();
      const launches = [];
      Object.assign(f.context, {
        source: { subtitles: [], filename: 'fixture.mkv' },
        nativeSubtitleContext: movie, nativeSubtitleManifest: f.read(), request: {},
        assertCurrentRun: () => {}, parentWindowHandle: '123', run: { cancelled: false }, quitting: false
      });
      f.bridge.getState = () => ({ nativePlayerActive: true });
      f.bridge.playNative = async options => { launches.push(plain(options)); return { ok: true }; };
      for (const name of ['listPersistedNativeSubtitles', 'getPreferredPersistedNativeSubtitle'])
        vm.runInContext(`var ${name} = (${declarations.get(name)});`, f.context);
      const runPlaybackAttempt = vm.runInContext('(' + declarations.get('runPlaybackAttempt') + ')', f.context);
      for (const seconds of [-0.5, 1.5, 0]) {
        f.write({ delaySeconds: seconds });
        await runPlaybackAttempt('fixture.mkv');
        assert.equal(launches.at(-1).subtitleDelay, 0);
        assert.equal(launches.at(-1).preferredSubtitle, '');
      }
    });

    await test('rejected subtitle import surfaces failure without preferred manifest or false success', async () => {
      const subtitlePath = path.join(directory, 'fixture.srt');
      fs.writeFileSync(subtitlePath, '1\n00:00:01,000 --> 00:00:02,000\nFixture\n');
      const f = fixture({ subtitlePath, addNativeSubtitle: async () => { throw new Error('fixture sub-add rejected'); } });
      await assert.rejects(f.importSubtitle(f.event), /fixture sub-add rejected/);
      assert.equal(fs.existsSync(f.manifestPath()), false);
      const persistedDirectory = path.dirname(f.manifestPath());
      assert.deepEqual(fs.readdirSync(persistedDirectory), []);
      const context = vm.createContext({ Error, path, fs });
      const add = vm.runInContext('({' + methods.get('addNativeSubtitle') + '}).addNativeSubtitle', context);
      const calls = [];
      const bridge = { sendNativePlayerCommands: async (commands, options) => {
        calls.push({ commands: plain(commands), options: plain(options) });
        if (options.rejectOnError) throw new Error('fixture sub-add rejected');
      }, getNativePlayerSnapshot: () => assert.fail('Rejected add must not query a success snapshot') };
      await assert.rejects(add.call(bridge, subtitlePath), /fixture sub-add rejected/);
      assert.equal(calls[0].options.rejectOnError, true);
      assert.equal(calls[0].options.timeoutMs, 3000);
      assert.equal(calls[0].commands[0][0], 'sub-add');
    });

    await test('source keys survive new relay sessions and distinguish local file versions and releases', async () => {
      const f = fixture();
      const source = { filename: 'Fixture.WEB-DL.mkv', filesize: 12345, playbackMode: 'real-debrid-relay', path: 'http://localhost/session-A' };
      const key = f.context.getNativeSubtitleSourceKey(source);
      assert.match(key, /^[a-f0-9]{64}$/);
      assert.equal(f.context.getNativeSubtitleSourceKey({ ...source, path: 'http://localhost/session-B' }), key);
      for (const changed of [{ filename: 'Fixture.TELESYNC.mkv' }, { filesize: 12346 }, { filesize: 0 }, { filesize: undefined }, { filename: '' }])
        assert.notEqual(f.context.getNativeSubtitleSourceKey({ ...source, ...changed }), key);
      const file = path.join(directory, 'source-fixture.mkv'); fs.writeFileSync(file, 'fixture');
      const local = { filename: 'source-fixture.mkv', filesize: 7, playbackMode: 'local-file', path: file };
      const first = f.context.getNativeSubtitleSourceKey(local);
      assert.match(first, /^[a-f0-9]{64}$/);
      const modified = new Date(Date.now() - 60000); fs.utimesSync(file, modified, modified);
      assert.notEqual(f.context.getNativeSubtitleSourceKey(local), first);
      assert.equal(f.context.getNativeSubtitleSourceKey({ ...local, filesize: 999 }), '');
    });

    await test('legacy +8 remains recoverable while scoped delay and explicit track choices remain isolated', async () => {
      const f = fixture();
      const legacy = { version: 1, preferred: 'old-telesync.srt', disabled: true, delaySeconds: 8,
        entries: { 'old-telesync.srt': { title: 'Old download', hash: 'legacy-hash' } } };
      fs.mkdirSync(path.dirname(f.manifestPath()), { recursive: true }); fs.writeFileSync(f.manifestPath(), JSON.stringify(legacy));
      f.data.delay = 8;
      assert.equal((await f.status(f.event)).subtitleDelay, 0);
      const firstKey = f.key(); await f.delay(8);
      const second = await f.command(f.event, 'set-subtitle', 2);
      assert.equal(second.snapshot.subtitleDelay, 0);
      assert.notEqual(second.snapshot.subtitleSyncKey, firstKey);
      await f.delay(-1);
      assert.equal((await f.command(f.event, 'set-subtitle', 1)).snapshot.subtitleDelay, 8);
      const before = f.controls.length;
      await f.command(f.event, 'seek-relative', 10); await f.status(f.event);
      assert.deepEqual(f.controls.slice(before), [['seek-relative', 10]]);
      assert.equal(f.data.delay, 8);
      const manifest = plain(f.read());
      for (const key of ['preferred', 'disabled', 'delaySeconds', 'entries']) assert.deepEqual(manifest[key], legacy[key]);
      assert.deepEqual(Object.values(manifest.scopedDelays).sort((a, b) => a - b), [-1, 8]);
      assert.equal(manifest.sourceSelections[movie.sourceKey].embeddedId, 1);
      const reopened = fixture({ root: f.root });
      reopened.data.subtitleId = 2;
      const restored = await reopened.status(reopened.event);
      assert.equal(restored.subtitleId, 1); assert.equal(restored.subtitleDelay, 8);
      assert.equal(restored.subtitleSyncKey, firstKey);
      const otherRelease = fixture({ root: f.root, context: { ...movie, sourceKey: 'b'.repeat(64) } });
      otherRelease.data.subtitleId = 2; otherRelease.data.delay = 8;
      const independent = await otherRelease.status(otherRelease.event);
      assert.equal(independent.subtitleId, 2); assert.equal(independent.subtitleDelay, 0);
      assert.notEqual(independent.subtitleSyncKey, firstKey);
    });

    await test('unverified sources and malformed manifests never claim or apply a remembered scope', async () => {
      const f = fixture({ context: { ...movie, sourceKey: '' } });
      f.write({ delaySeconds: 8, scopedDelays: { ['a'.repeat(64)]: 99 } }); f.data.delay = 8;
      const result = await f.status(f.event);
      assert.equal(result.subtitleDelay, 0); assert.equal(result.subtitleSyncKey, '');
      await assert.rejects(f.delay(1, 'a'.repeat(64)), /Altyazı değişti/);
      for (const value of [0, 1, -1, { seconds: 0 }, { seconds: 0, syncKey: '' }, { seconds: Infinity, syncKey: 'a'.repeat(64) }])
        await assert.rejects(f.command(f.event, 'set-subtitle-delay', value), /Geçersiz altyazı zaman ayarı/);
      f.write({ delaySeconds: 8, scopedDelays: { bad: 1, ['a'.repeat(64)]: '8', ['b'.repeat(64)]: 121,
        ['c'.repeat(64)]: -120, ['d'.repeat(64)]: 0 }, sourceSelections: { bad: { disabled: false } } });
      assert.deepEqual(plain(f.read().scopedDelays), { ['c'.repeat(64)]: -120, ['d'.repeat(64)]: 0 });
      assert.deepEqual(plain(f.read().sourceSelections), {});
    });

    await test('old-track delay requests queued behind a selection cannot calibrate the new track', async () => {
      const gate = deferred();
      const f = fixture({ control: async action => { if (action === 'set-subtitle') await gate.promise; return true; } });
      const oldKey = f.key();
      const selection = f.command(f.event, 'set-subtitle', 2);
      const stale = f.delay(8, oldKey); const staleResult = assert.rejects(stale, /Altyazı değişti/);
      await tick(); gate.resolve(); await selection; await staleResult;
      assert.equal(f.data.subtitleId, 2); assert.equal(f.data.delay, 0);
      assert.deepEqual(plain(f.read().scopedDelays), {});
      const changing = fixture();
      changing.bridge.controlNativePlayer = async () => { changing.data.delay = 8; changing.data.subtitleId = 2; return true; };
      await assert.rejects(changing.delay(8), /Altyazı değişti/);
      assert.equal(changing.writes.length, 0);
    });

    await test('concurrent status polls share one restore and established scopes preserve seek/pause state', async () => {
      const gate = deferred();
      const f = fixture({ control: async action => { if (action === 'set-subtitle-delay') await gate.promise; return true; } });
      f.write({ scopedDelays: { [f.key()]: -0.5 } });
      const polls = Array.from({ length: 8 }, () => f.status(f.event));
      await tick(); assert.equal(f.controls.length, 1); gate.resolve();
      const results = await Promise.all(polls);
      assert.ok(results.every(snapshot => snapshot.subtitleDelay === -0.5 && snapshot.subtitleSyncKey === f.key()));
      await f.status(f.event); await f.command(f.event, 'toggle-pause'); await f.status(f.event);
      assert.deepEqual(f.controls, [['set-subtitle-delay', -0.5], ['toggle-pause', undefined]]);
    });

    await test('external content identity survives renames, resets new imports, and restores its own calibration', async () => {
      const subtitlePath = path.join(directory, 'fresh-tr.srt');
      fs.writeFileSync(subtitlePath, '1\n00:00:01,000 --> 00:00:02,000\nFresh subtitle\n');
      const f = fixture({ subtitlePath });
      f.write({ preferred: 'legacy.srt', delaySeconds: 8, entries: { 'legacy.srt': { title: 'Keep' } } });
      await f.delay(8);
      f.bridge.addNativeSubtitle = async target => {
        const id = f.data.tracks.length + 1;
        f.data.tracks.push({ id, type: 'sub', external: true, externalFilename: target, lang: 'tr', codec: 'subrip' });
        f.data.subtitleId = id; f.data.visible = true;
        return f.bridge.getNativePlayerSnapshot();
      };
      const imported = await f.importSubtitle(f.event);
      assert.equal(imported.snapshot.subtitleDelay, 0);
      assert.equal(imported.snapshot.sessionId, 'fixture-session');
      const externalKey = imported.snapshot.subtitleSyncKey; assert.equal(externalKey, f.key());
      await f.delay(2.5);
      const importedAgain = await f.importSubtitle(f.event);
      assert.equal(importedAgain.deduplicated, true); assert.equal(importedAgain.snapshot.subtitleDelay, 2.5);
      assert.equal(importedAgain.snapshot.subtitleSyncKey, externalKey);
      const selected = f.data.tracks.find(track => track.id === f.data.subtitleId);
      const renamed = path.join(directory, 'renamed.srt'); fs.copyFileSync(subtitlePath, renamed);
      assert.equal(f.context.getNativeSubtitleTrackKey(f.context.nativePlayerOverlayContext, selected),
        f.context.getNativeSubtitleTrackKey(f.context.nativePlayerOverlayContext, { ...selected, externalFilename: renamed }));
      fs.writeFileSync(renamed, '1\n00:00:09,000 --> 00:00:10,000\nOther subtitle\n');
      assert.notEqual(f.context.getNativeSubtitleTrackKey(f.context.nativePlayerOverlayContext, selected),
        f.context.getNativeSubtitleTrackKey(f.context.nativePlayerOverlayContext, { ...selected, externalFilename: renamed }));
      const manifest = f.read(); assert.equal(manifest.delaySeconds, 8); assert.equal(manifest.preferred, 'legacy.srt');
      assert.equal(manifest.entries['legacy.srt'].title, 'Keep');
      assert.ok(manifest.sourceSelections[movie.sourceKey].externalName);
    });

    await test('source/track changes during import cannot persist or publish a stale success', async () => {
      const subtitlePath = path.join(directory, 'race-tr.srt'); fs.writeFileSync(subtitlePath, '1\n00:00:01,000 --> 00:00:02,000\nRace\n');
      for (const change of [f => { f.context.nativePlayerOverlayContext.sourceKey = 'f'.repeat(64); },
        f => { f.context.nativePlayerOverlaySessionId = 'next-session'; },
        f => { f.bridge.nativeMediaSource.path = 'next-media'; }]) {
        const f = fixture({ subtitlePath });
        f.bridge.addNativeSubtitle = async target => {
          f.data.tracks.push({ id: 3, type: 'sub', external: true, externalFilename: target }); f.data.subtitleId = 3;
          const snapshot = await f.bridge.getNativePlayerSnapshot(); change(f); return snapshot;
        };
        await assert.rejects(f.importSubtitle(f.event), /Oynatma değişti/);
        assert.equal(fs.existsSync(f.manifestPath()), false);
        assert.equal(fs.readdirSync(path.dirname(f.manifestPath())).length, 1); // loaded copy survives stale persistence
      }
    });
    await test('empty startup tracks wait for verified selection and off/on retain independent calibration', async () => {
      const f = fixture();
      await f.command(f.event, 'set-subtitle', 2); await f.delay(3);
      const reopened = fixture({ root: f.root });
      const readyTracks = reopened.data.tracks; reopened.data.tracks = [];
      assert.equal((await reopened.status(reopened.event)).subtitleSyncKey, '');
      assert.equal(reopened.controls.length, 0);
      reopened.data.tracks = readyTracks;
      assert.equal((await reopened.status(reopened.event)).subtitleId, 2);
      assert.equal(reopened.data.delay, 3);
      await reopened.command(reopened.event, 'set-subtitle', 'no');
      assert.equal(reopened.data.delay, 0);
      assert.equal(reopened.read().sourceSelections[movie.sourceKey].disabled, true);
      await reopened.command(reopened.event, 'set-subtitle', 2);
      assert.equal(reopened.data.delay, 3);
      assert.equal(reopened.read().sourceSelections[movie.sourceKey].disabled, false);
    });
    await test('legacy externals stay in the menu without replacing the normal source choice; scoped external reopens', async () => {
      const f = fixture();
      const external = path.join(path.dirname(f.manifestPath()), 'legacy-telesync.srt');
      fs.mkdirSync(path.dirname(external), { recursive: true });
      fs.writeFileSync(external, '1\n00:00:01,000 --> 00:00:02,000\nLegacy alternative\n');
      f.write({ preferred: path.basename(external), delaySeconds: 8 });
      let loads = 0;
      const add = f.bridge.sendNativePlayerCommands;
      f.bridge.sendNativePlayerCommands = async commands => { loads++; return add(commands); };
      const snapshot = await f.status(f.event);
      assert.equal(snapshot.subtitleId, 1); assert.equal(snapshot.subtitleDelay, 0);
      assert.equal(snapshot.tracks.filter(track => track.external).length, 1);
      await f.status(f.event); assert.equal(loads, 1);
      await f.command(f.event, 'set-subtitle', 3); await f.delay(2);
      const reopened = fixture({ root: f.root });
      const restored = await reopened.status(reopened.event);
      assert.equal(restored.subtitleId, 3); assert.equal(restored.subtitleDelay, 2);
      assert.equal(restored.subtitleSyncKey, f.key());
      const off = fixture({ root: f.root, context: { ...movie, sourceKey: 'e'.repeat(64) } }); off.data.subtitleId = 'no';
      assert.equal((await off.status(off.event)).subtitleId, 'no'); assert.equal(off.data.delay, 0);
      assert.equal(off.data.tracks.filter(track => track.external).length, 1);
      assert.equal(fs.existsSync(external), true);

      const launch = fixture({ root: f.root }); const launches = [];
      Object.assign(launch.context, { source: { subtitles: ['source-bound.srt'], filename: 'fixture.mkv' },
        nativeSubtitleContext: movie, nativeSubtitleManifest: launch.read(), request: {}, assertCurrentRun() {},
        parentWindowHandle: '123', run: { cancelled: false }, quitting: false });
      launch.bridge.getState = () => ({ nativePlayerActive: true });
      launch.bridge.playNative = async options => { launches.push(plain(options)); return { ok: true }; };
      const play = vm.runInContext('(' + declarations.get('runPlaybackAttempt') + ')', launch.context);
      await play('fixture.mkv');
      assert.deepEqual(launches[0].subtitles, ['source-bound.srt']);
      assert.equal(launches[0].preferredSubtitle, ''); assert.equal(launches[0].subtitleDelay, 0);
    });
    console.log(`${groups} native subtitle synchronization groups passed; no player or network used`);
  } finally {
    assert.equal(path.dirname(path.resolve(directory)), path.resolve(os.tmpdir()));
    assert.ok(path.basename(directory).startsWith('sali-subtitle-sync-'));
    fs.rmSync(directory, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
