// Actual bridge methods over local MPV JSON IPC, plus actual launch/close AST in VM; no GUI or origin I/O.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { MediaBridgeController } = require('../desktop/media-bridge.cjs');
const ts = require('typescript');
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((a, b) => { resolve = a; reject = b; });
  return { promise, resolve, reject };
};
const remotePath = 'http://127.0.0.1:43210/api/real-debrid/stream/local-fixture?transport=direct';
const ranges = [{ start: 412.746, end: 529.612 }, { start: 1615.28, end: 1617.991 }];
let serial = 0;
const results = [];
async function test(name, run) { await run(); results.push({ name, ok: true }); }

async function fixture(run, overrides = {}) {
  const ipcPath = process.platform === 'win32'
    ? `\\\\.\\pipe\\sali-seek-policy-${process.pid}-${++serial}`
    : path.join(os.tmpdir(), `sali-seek-policy-${process.pid}-${++serial}.sock`);
  const commands = [], sockets = new Set();
  const properties = {
    path: remotePath, 'time-pos': 432, 'demuxer-cache-state': { 'seekable-ranges': ranges },
    pause: false, 'paused-for-cache': false, 'demuxer-cache-duration': 30,
    'cache-speed': 20_000_000, 'video-bitrate': 80_000_000, 'audio-bitrate': 0,
    'frame-drop-count': 0, 'decoder-frame-drop-count': 0, 'mistimed-frame-count': 0,
    'vsync-jitter': 0, 'estimated-vf-fps': 24, 'display-fps': 60,
    'estimated-display-fps': 60, 'hwdec-current': 'fixture', avsync: 0,
    ...overrides
  };
  const f = { commands, properties, handler: null, actualWait: 8, restores: [], recoveries: [] };
  const server = net.createServer(socket => {
    sockets.add(socket);
    socket.on('error', () => {});
    socket.on('close', () => sockets.delete(socket));
    let buffer = '';
    socket.on('data', chunk => {
      buffer += chunk.toString();
      const lines = buffer.split('\n'); buffer = lines.pop();
      for (const line of lines) {
        if (!line) continue;
        const request = JSON.parse(line);
        commands.push(request.command);
        void (async () => {
          let data = null, error = 'success';
          try {
            const command = request.command;
            if (command[0] === 'get_property') data = properties[command[1]] ?? null;
            if (command[0] === 'set_property' && command[1] === 'cache-pause-wait') f.actualWait = command[2];
            if (f.handler) data = await f.handler(command, data);
          } catch (failure) { error = failure.message; }
          if (!socket.destroyed) socket.write(JSON.stringify({ request_id: request.request_id, data, error }) + '\n');
        })();
      }
    });
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(ipcPath, resolve); });
  const bridge = f.bridge = new MediaBridgeController({ runtimeRoot: process.cwd() });
  bridge.mpvProcess = { exitCode: null, kill() { this.exitCode = 0; } };
  bridge.mpvIpcPath = ipcPath;
  bridge.nativeMediaSource = { player: bridge.mpvProcess, ipcPath, path: remotePath };
  bridge.restoreNativeBufferThresholdAfterSeek = async generation => f.restores.push(generation);
  bridge.recoverNativeSeekIfStalled = async (generation, target) => f.recoveries.push([generation, target]);
  try { await run(f); } finally {
    bridge.stopNativeHealthController();
    for (const socket of sockets) socket.destroy();
    await new Promise(resolve => server.close(resolve));
  }
}
const writes = f => f.commands.filter(command => command[0] === 'set_property' || command[0] === 'seek');
const critical = { 'paused-for-cache': true, 'demuxer-cache-duration': 0.417,
  'cache-speed': 8_500_000, 'video-bitrate': 76_370_000 };

await test('cold remote seek keeps 8 seconds and immediately allows critical recovery at 24', () => fixture(async f => {
  await f.bridge.seekNativePlayer(1206, 'absolute+keyframes');
  assert.equal(f.actualWait, 8);
  assert.equal(f.bridge.nativeSeekGuardUntil, 0);
  assert.deepEqual(f.restores, []);
  assert.deepEqual(f.recoveries, [[1, 1206]]);
  Object.assign(f.properties, critical);
  await f.bridge.sampleNativePlaybackHealth(0);
  assert.equal(f.actualWait, 24);
  assert.equal(f.bridge.nativeHealthState.mode, 'critical');
  assert.deepEqual(writes(f), [['set_property', 'cache-pause-wait', 8], ['seek', 1206, 'absolute+keyframes'],
    ['set_property', 'cache-pause-wait', 24]]);
}));

await test('cold remote constrained recovery uses the existing 16-second threshold', () => fixture(async f => {
  await f.bridge.seekNativePlayer(600, 'absolute+keyframes');
  Object.assign(f.properties, { 'paused-for-cache': true, 'demuxer-cache-duration': 2, 'cache-speed': 12_000_000 });
  await f.bridge.sampleNativePlaybackHealth(0);
  assert.equal(f.actualWait, 16);
  assert.equal(f.bridge.nativeHealthState.mode, 'constrained');
}));

await test('validated warm backward and relative seeks retain 2 seconds', () => fixture(async f => {
  await f.bridge.seekNativePlayer(450, 'absolute+keyframes');
  assert.equal(f.actualWait, 2);
  assert.ok(f.bridge.nativeSeekGuardUntil > Date.now());
  assert.deepEqual(f.restores, [1]);
  await f.bridge.seekNativePlayer(10, 'relative+keyframes');
  assert.equal(f.actualWait, 2);
  assert.deepEqual(f.recoveries, [[1, 450], [2, 442]]);
}));

await test('a cached target near the range end does not claim stable warm headroom', () => fixture(async f => {
  await f.bridge.seekNativePlayer(520, 'absolute+keyframes');
  assert.equal(f.actualWait, 8);
  assert.deepEqual(f.restores, []);
}));

for (const [name, overrides] of [
  ['missing cache state', { 'demuxer-cache-state': null }],
  ['missing range list', { 'demuxer-cache-state': { 'fw-bytes': 800_000_000 } }],
  ['invalid numeric bounds', { 'demuxer-cache-state': { 'seekable-ranges': [{ start: '400', end: 530 }, { start: 400, end: null }] } }],
  ['negative or reversed bounds', { 'demuxer-cache-state': { 'seekable-ranges': [{ start: -1, end: 530 }, { start: 530, end: 400 }] } }],
  ['infinite bounds', { 'demuxer-cache-state': { 'seekable-ranges': [{ start: 400, end: Infinity }, { start: -Infinity, end: 530 }] } }],
  ['different playing source', { path: remotePath + '&replacement=1' }]
]) await test(`${name} is a conservative unknown remote landing`, () => fixture(async f => {
  await f.bridge.seekNativePlayer(450, 'absolute+keyframes');
  assert.equal(f.actualWait, 8);
  assert.equal(f.bridge.nativeSeekGuardUntil, 0);
}, overrides));

await test('unsupported range property and status timeout remain safe', () => fixture(async f => {
  f.handler = (command, data) => {
    if (command[1] === 'demuxer-cache-state') throw new Error('property unavailable');
    return data;
  };
  await f.bridge.seekNativePlayer(450, 'absolute+keyframes');
  assert.equal(f.actualWait, 8);
  f.handler = (command, data) => command[1] === 'demuxer-cache-state' ? new Promise(() => {}) : data;
  await f.bridge.seekNativePlayer(450, 'absolute+keyframes');
  assert.equal(f.actualWait, 8);
  assert.equal(f.bridge.nativeSeekGuardUntil, 0);
}));

await test('unknown relative position does not manufacture a warm target or recovery position', () => fixture(async f => {
  await f.bridge.seekNativePlayer(10, 'relative+keyframes');
  assert.equal(f.actualWait, 8);
  assert.deepEqual(f.recoveries, []);
  assert.deepEqual(writes(f).at(-1), ['seek', 10, 'relative+keyframes']);
}, { 'time-pos': null }));

await test('local seeks stay fast without querying remote range evidence', () => fixture(async f => {
  f.bridge.nativeMediaSource.path = 'C:\\fixture.mkv';
  await f.bridge.seekNativePlayer(600, 'absolute+keyframes');
  assert.equal(f.actualWait, 2);
  assert.equal(f.commands.some(command => command[1] === 'demuxer-cache-state'), false);
  assert.deepEqual(f.restores, [1]);
}));

await test('the public command whitelist exposes only seconds-based seek modes', () => fixture(async f => {
  await f.bridge.controlNativePlayer('seek-relative', 10);
  await f.bridge.controlNativePlayer('seek-absolute', 450);
  await f.bridge.controlNativePlayer('seek-intro', 600);
  assert.deepEqual(f.commands.filter(command => command[0] === 'seek'), [
    ['seek', 10, 'relative+keyframes'], ['seek', 450, 'absolute+keyframes'], ['seek', 600, 'absolute+exact']
  ]);
  await assert.rejects(f.bridge.controlNativePlayer('seek', [50, 'absolute-percent']));
  await assert.rejects(f.bridge.controlNativePlayer('command', ['seek', 10, 'relative-percent']));
}));

for (const threshold of [16, 24]) await test(`cold seek preserves acknowledged health threshold ${threshold}`, () => fixture(async f => {
  await f.bridge.setNativeCachePauseThreshold(threshold);
  await f.bridge.seekNativePlayer(600, 'absolute+keyframes');
  assert.equal(f.actualWait, threshold);
  assert.equal(f.bridge.nativeAdaptiveCachePauseSeconds, threshold);
  assert.deepEqual(f.restores, []);
}));

await test('cold seek preserves and serializes a pending critical threshold ACK', () => fixture(async f => {
  Object.assign(f.properties, critical);
  const entered = deferred(), ack = deferred();
  let setters = 0;
  f.handler = async (command, data) => {
    if (command[0] === 'set_property' && ++setters === 1) { entered.resolve(); await ack.promise; }
    return data;
  };
  const health = f.bridge.sampleNativePlaybackHealth(0);
  await entered.promise;
  const seek = f.bridge.seekNativePlayer(600, 'absolute+keyframes');
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.deepEqual(writes(f), [['set_property', 'cache-pause-wait', 24]]);
  ack.resolve(); await Promise.all([health, seek]);
  assert.deepEqual(writes(f), [['set_property', 'cache-pause-wait', 24],
    ['set_property', 'cache-pause-wait', 24], ['seek', 600, 'absolute+keyframes']]);
  assert.equal(f.bridge.nativeAdaptiveCachePauseSeconds, 24);
  assert.equal(f.bridge.nativeHealthState, null);
}));

await test('health cannot interleave before a cold seek ACK but owns recovery immediately afterward', () => fixture(async f => {
  const entered = deferred(), ack = deferred();
  f.handler = async (command, data) => {
    if (command[0] === 'seek') { entered.resolve(); await ack.promise; }
    return data;
  };
  const seek = f.bridge.seekNativePlayer(600, 'absolute+keyframes');
  await entered.promise;
  Object.assign(f.properties, critical);
  await f.bridge.sampleNativePlaybackHealth(0);
  assert.equal(f.actualWait, 8);
  ack.resolve(); await seek;
  await f.bridge.sampleNativePlaybackHealth(0);
  assert.equal(f.actualWait, 24);
}));

for (const change of ['seek', 'player', 'pipe', 'source', 'close']) {
  await test(`stale warm evidence after ${change} cannot change the current threshold`, () => fixture(async f => {
    const entered = deferred(), query = deferred();
    f.handler = async (command, data) => {
      if (command[1] === 'demuxer-cache-state') { entered.resolve(); await query.promise; }
      return data;
    };
    const seek = f.bridge.seekNativePlayer(450, 'absolute+keyframes');
    await entered.promise;
    if (change === 'seek') f.bridge.nativeSeekGeneration++;
    if (change === 'player') f.bridge.mpvProcess = { exitCode: null };
    if (change === 'pipe') f.bridge.mpvIpcPath += '-replacement';
    if (change === 'source') f.bridge.nativeMediaSource = { ...f.bridge.nativeMediaSource, path: remotePath + '&new=1' };
    if (change === 'close') await f.bridge.stopNativePlayer();
    query.resolve(); await seek;
    assert.deepEqual(writes(f), []);
    assert.deepEqual(f.restores, []);
    assert.deepEqual(f.recoveries, []);
  }));
}

await test('new cold seek supersedes pending warm evidence and retains health ownership', () => fixture(async f => {
  const entered = deferred(), query = deferred();
  let queries = 0;
  f.handler = async (command, data) => {
    if (command[1] === 'demuxer-cache-state' && ++queries === 1) { entered.resolve(); await query.promise; }
    return data;
  };
  const oldSeek = f.bridge.seekNativePlayer(450, 'absolute+keyframes');
  await entered.promise;
  await f.bridge.seekNativePlayer(600, 'absolute+keyframes');
  query.resolve(); await oldSeek;
  assert.deepEqual(writes(f), [['set_property', 'cache-pause-wait', 8], ['seek', 600, 'absolute+keyframes']]);
  assert.equal(f.bridge.nativeSeekGuardUntil, 0);
  assert.deepEqual(f.restores, []);
}));

await test('new cold seek waits for an old warm setter ACK then owns the final threshold', () => fixture(async f => {
  const entered = deferred(), ack = deferred();
  f.handler = async (command, data) => {
    if (command[0] === 'set_property' && command[2] === 2) { entered.resolve(); await ack.promise; }
    return data;
  };
  const warm = f.bridge.seekNativePlayer(450, 'absolute+keyframes');
  await entered.promise;
  const cold = f.bridge.seekNativePlayer(600, 'absolute+keyframes');
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(f.bridge.nativeAdaptiveCachePauseSeconds, 8, 'An unacknowledged setter cannot claim state.');
  ack.resolve(); await Promise.all([warm, cold]);
  assert.deepEqual(writes(f), [['set_property', 'cache-pause-wait', 2],
    ['set_property', 'cache-pause-wait', 8], ['seek', 600, 'absolute+keyframes']]);
  assert.equal(f.bridge.nativeAdaptiveCachePauseSeconds, 8);
  assert.equal(f.bridge.nativeSeekGuardUntil, 0);
  assert.deepEqual(f.restores, []);
}));

await test('close during a pending warm setter ACK prevents its seek and restore', () => fixture(async f => {
  const entered = deferred(), ack = deferred();
  f.handler = async (command, data) => {
    if (command[0] === 'set_property') { entered.resolve(); await ack.promise; }
    return data;
  };
  const seek = f.bridge.seekNativePlayer(450, 'absolute+keyframes');
  await entered.promise;
  await f.bridge.stopNativePlayer();
  ack.resolve(); await seek;
  assert.deepEqual(writes(f), [['set_property', 'cache-pause-wait', 2]]);
  assert.equal(f.bridge.nativeAdaptiveCachePauseSeconds, 8);
  assert.equal(f.bridge.nativeMediaSource, null);
  assert.deepEqual(f.restores, []);
  assert.deepEqual(f.recoveries, []);
}));

// Extract the actual launch method rather than duplicating its close/error behavior.
const source = fs.readFileSync(new URL('../desktop/media-bridge.cjs', import.meta.url), 'utf8');
const tree = ts.createSourceFile('media-bridge.cjs', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
const declaration = tree.statements.find(node => ts.isClassDeclaration(node) && node.name.text === 'MediaBridgeController');
const launchMethod = declaration.members.find(node => node.name?.getText(tree) === 'playNative');
assert.ok(launchMethod);
function launchFixture() {
  const children = [], states = [];
  let clock = 1000;
  const context = vm.createContext({
    findMpvExecutable: () => 'C:\\fixture\\mpv.exe',
    normalizeNativeMediaSource: value => ({ value, extension: '.mkv' }),
    process: { platform: 'win32', pid: 12 }, Date: { now: () => ++clock }, path,
    fs: { existsSync: () => true }, appendChildLogs() {}, SUBTITLE_REST_MARGIN: 96,
    spawn() { const child = new EventEmitter(); child.exitCode = null; children.push(child); return child; }
  });
  const Fixture = vm.runInContext(`(class { ${launchMethod.getText(tree)} })`, context);
  const bridge = new Fixture();
  Object.assign(bridge, {
    configRoot: 'C:\\fixture', watchLaterRoot: 'C:\\fixture', logRoot: 'C:\\fixture',
    mpvProcess: null, mpvIpcPath: '', nativeMediaSource: null, nativeHealthGeneration: 0,
    nativeSeekGeneration: 0, nativeSeekGuardUntil: 0, nativeAdaptiveCachePauseSeconds: 8,
    writeConfiguration: () => ({ inputConfigPath: 'fixture', mpvConfigPath: 'fixture' }),
    readConfiguredToken: () => '', updateState: state => states.push(state),
    stopNativeHealthController: MediaBridgeController.prototype.stopNativeHealthController,
    async stopNativePlayer() { this.stopNativeHealthController(); this.mpvProcess = null; this.mpvIpcPath = ''; this.nativeMediaSource = null; },
    startNativeHealthController() { this.stopNativeHealthController(); }
  });
  const launch = () => bridge.playNative({ sourcePath: remotePath, parentWindowHandle: '123' });
  return { bridge, children, states, launch };
}
const tick = () => new Promise(resolve => setImmediate(resolve));
for (const event of ['close', 'error']) await test(`actual stale child ${event} settles without clearing a new player`, async () => {
  const f = launchFixture();
  const old = f.launch();
  const oldResult = old.catch(error => error);
  await tick();
  const current = f.launch(); await tick();
  const player = f.bridge.mpvProcess, pipe = f.bridge.mpvIpcPath, source = f.bridge.nativeMediaSource;
  const healthGeneration = f.bridge.nativeHealthGeneration, count = f.states.length;
  f.children[0].emit(event, event === 'close' ? 0 : new Error('old child failure'));
  await oldResult;
  assert.equal(f.bridge.mpvProcess, player);
  assert.equal(f.bridge.mpvIpcPath, pipe);
  assert.equal(f.bridge.nativeMediaSource, source);
  assert.equal(f.bridge.nativeHealthGeneration, healthGeneration);
  assert.equal(f.states.length, count);
  player.emit('close', 0); await current;
  assert.equal(f.bridge.nativeMediaSource, null);
});

await test('actual current child close clears source ownership once and duplicate close is harmless', async () => {
  const f = launchFixture(), result = f.launch(); await tick();
  const player = f.children[0], generation = f.bridge.nativeHealthGeneration;
  player.emit('close', 0); const closed = await result;
  assert.equal(closed.ok, true);
  assert.equal(f.bridge.mpvProcess, null);
  assert.equal(f.bridge.mpvIpcPath, '');
  assert.equal(f.bridge.nativeMediaSource, null);
  assert.equal(f.bridge.nativeHealthGeneration, generation + 1);
  const count = f.states.length;
  player.emit('close', 0);
  assert.equal(f.states.length, count);
});

await test('actual current child error rejects and its later close cannot clear a new player', async () => {
  const f = launchFixture(), failed = f.launch();
  const rejection = failed.catch(error => error); await tick();
  f.children[0].emit('error', new Error('current child failure'));
  assert.equal((await rejection).message, 'current child failure');
  assert.equal(f.bridge.nativeMediaSource, null);
  const current = f.launch(); await tick();
  const source = f.bridge.nativeMediaSource;
  f.children[0].emit('close', 1);
  assert.equal(f.bridge.nativeMediaSource, source);
  f.children[1].emit('close', 0); await current;
});

console.log(JSON.stringify({ ok: true, testCount: results.length, results }, null, 2));
