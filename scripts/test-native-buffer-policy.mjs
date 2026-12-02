import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { MediaBridgeController } = createRequire(import.meta.url)('../desktop/media-bridge.cjs');

const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((onResolve, onReject) => { resolve = onResolve; reject = onReject; });
  return { promise, resolve, reject };
};
const healthValues = (commands, overrides = {}) => {
  const properties = {
    pause: false, 'paused-for-cache': false, 'demuxer-cache-duration': 30,
    'cache-speed': 20_000_000, 'video-bitrate': 80_000_000, 'audio-bitrate': 0,
    'frame-drop-count': 0, 'decoder-frame-drop-count': 0, 'mistimed-frame-count': 0,
    'vsync-jitter': 0, 'estimated-vf-fps': 24, 'display-fps': 60,
    'estimated-display-fps': 60, 'hwdec-current': 'd3d11va', avsync: 0,
    ...overrides
  };
  return commands.map(command => properties[command[1]] ?? null);
};
const critical = { 'paused-for-cache': true, 'demuxer-cache-duration': 1, 'cache-speed': 1_000_000 };
const createBridge = () => {
  const bridge = new MediaBridgeController({ runtimeRoot: process.cwd() });
  bridge.mpvProcess = { exitCode: null };
  bridge.mpvIpcPath = 'fixture-pipe';
  bridge.nativeMediaSource = { player: bridge.mpvProcess, ipcPath: bridge.mpvIpcPath, path: 'C:\\fixture.mkv' };
  const writes = [];
  let actualWait = 8;
  bridge.sendNativePlayerCommands = async commands => healthValues(commands);
  bridge.sendNativePlayerCommand = async command => {
    writes.push(command);
    if (command[0] === 'set_property' && command[1] === 'cache-pause-wait') actualWait = command[2];
  };
  return { bridge, writes, actualWait: () => actualWait };
};
const disableSeekWorkers = bridge => {
  bridge.restoreNativeBufferThresholdAfterSeek = async () => {};
  bridge.recoverNativeSeekIfStalled = async () => {};
};
const withRestoreClock = async (bridge, run) => {
  const originalNow = Date.now;
  let now = originalNow();
  Date.now = () => now;
  bridge.sendNativePlayerCommands = async () => {
    now += 2_000;
    return [false, 20];
  };
  try { await run(); } finally { Date.now = originalNow; }
};

const tests = [];
const test = (name, run) => tests.push({ name, run });

test('health-query-is-serialized', async () => {
  const { bridge, writes } = createBridge();
  const query = deferred();
  let reads = 0;
  let firstCommands;
  bridge.sendNativePlayerCommands = async commands => {
    reads++;
    if (reads === 1) firstCommands = commands;
    return reads === 1 ? query.promise : healthValues(commands);
  };
  const first = bridge.sampleNativePlaybackHealth(0);
  await bridge.sampleNativePlaybackHealth(0);
  assert.equal(reads, 1);
  query.resolve(healthValues(firstCommands, critical));
  await first;
  assert.equal(bridge.nativeHealthState.mode, 'critical');
  await bridge.sampleNativePlaybackHealth(0);
  assert.equal(reads, 2);
  assert.equal(bridge.nativeHealthState.mode, 'headroom');
  assert.deepEqual(writes, [['set_property', 'cache-pause-wait', 24], ['set_property', 'cache-pause-wait', 8]]);
});

test('health-write-keeps-sample-serialized', async () => {
  const { bridge } = createBridge();
  const entered = deferred();
  const setter = deferred();
  let reads = 0;
  bridge.sendNativePlayerCommands = async commands => { reads++; return healthValues(commands, critical); };
  bridge.sendNativePlayerCommand = async () => { entered.resolve(); await setter.promise; };
  const first = bridge.sampleNativePlaybackHealth(0);
  await entered.promise;
  await bridge.sampleNativePlaybackHealth(0);
  assert.equal(reads, 1);
  assert.equal(bridge.nativeAdaptiveCachePauseSeconds, 8);
  setter.resolve();
  await first;
  assert.equal(bridge.nativeAdaptiveCachePauseSeconds, 24);
});

for (const change of ['seek', 'player', 'pipe']) {
  test(`stale-health-query-after-${change}`, async () => {
    const { bridge, writes } = createBridge();
    const query = deferred();
    let queried;
    bridge.sendNativePlayerCommands = commands => { queried = commands; return query.promise; };
    const sample = bridge.sampleNativePlaybackHealth(0);
    if (change === 'seek') bridge.nativeSeekGeneration++;
    if (change === 'player') bridge.mpvProcess = { exitCode: null };
    if (change === 'pipe') bridge.mpvIpcPath = 'replacement-pipe';
    const currentState = { mode: 'current-owner' };
    bridge.nativeHealthState = currentState;
    query.resolve(healthValues(queried, { ...critical, 'frame-drop-count': 7 }));
    await sample;
    assert.equal(bridge.nativeHealthState, currentState);
    assert.equal(bridge.nativeHealthLastDrops, 0);
    assert.deepEqual(writes, []);
  });
}

test('old-generation-cannot-release-new-health-lock', async () => {
  const { bridge } = createBridge();
  const oldQuery = deferred();
  const newQuery = deferred();
  const queries = [];
  bridge.sendNativePlayerCommands = commands => {
    queries.push(commands);
    return queries.length === 1 ? oldQuery.promise : newQuery.promise;
  };
  const oldSample = bridge.sampleNativePlaybackHealth(0);
  bridge.stopNativeHealthController();
  const newSample = bridge.sampleNativePlaybackHealth(1);
  oldQuery.resolve(healthValues(queries[0], critical));
  await oldSample;
  await bridge.sampleNativePlaybackHealth(1);
  assert.equal(queries.length, 2);
  newQuery.resolve(healthValues(queries[1]));
  await newSample;
  assert.equal(bridge.nativeHealthState.mode, 'headroom');
});

test('old-health-write-cannot-update-replaced-player', async () => {
  const { bridge } = createBridge();
  const entered = deferred();
  const setter = deferred();
  bridge.sendNativePlayerCommands = async commands => healthValues(commands, critical);
  bridge.sendNativePlayerCommand = async () => { entered.resolve(); await setter.promise; };
  const sample = bridge.sampleNativePlaybackHealth(0);
  await entered.promise;
  bridge.stopNativeHealthController();
  bridge.mpvProcess = { exitCode: null };
  bridge.mpvIpcPath = 'new-player-pipe';
  bridge.sendNativePlayerCommands = async commands => healthValues(commands);
  await bridge.sampleNativePlaybackHealth(1);
  const newState = bridge.nativeHealthState;
  setter.resolve();
  await sample;
  assert.equal(bridge.nativeAdaptiveCachePauseSeconds, 8);
  assert.equal(bridge.nativeHealthState, newState);
});

test('seek-follows-pending-health-write', async () => {
  const { bridge, writes } = createBridge();
  disableSeekWorkers(bridge);
  const entered = deferred();
  const setter = deferred();
  bridge.sendNativePlayerCommands = async commands => healthValues(commands, critical);
  bridge.sendNativePlayerCommand = async command => {
    writes.push(command);
    if (command[2] === 24) { entered.resolve(); await setter.promise; }
  };
  const sample = bridge.sampleNativePlaybackHealth(0);
  await entered.promise;
  const seek = bridge.seekNativePlayer(600, 'absolute+keyframes');
  assert.deepEqual(writes, [['set_property', 'cache-pause-wait', 24]]);
  setter.resolve();
  await Promise.all([sample, seek]);
  assert.deepEqual(writes, [
    ['set_property', 'cache-pause-wait', 24], ['set_property', 'cache-pause-wait', 2],
    ['seek', 600, 'absolute+keyframes']
  ]);
  assert.equal(bridge.nativeAdaptiveCachePauseSeconds, 2);
  assert.equal(bridge.nativeHealthState, null);
});

test('seek-records-threshold-after-acknowledgement', async () => {
  const { bridge } = createBridge();
  disableSeekWorkers(bridge);
  bridge.nativeAdaptiveCachePauseSeconds = 24;
  const setter = deferred();
  bridge.sendNativePlayerCommand = async command => {
    if (command[0] === 'set_property') await setter.promise;
  };
  const seek = bridge.seekNativePlayer(600, 'absolute+keyframes');
  assert.equal(bridge.nativeAdaptiveCachePauseSeconds, 24);
  setter.resolve();
  await seek;
  assert.equal(bridge.nativeAdaptiveCachePauseSeconds, 2);
});

test('newer-seek-supersedes-pending-seek-setter', async () => {
  const { bridge, writes } = createBridge();
  disableSeekWorkers(bridge);
  const setter = deferred();
  let setters = 0;
  bridge.sendNativePlayerCommand = async command => {
    writes.push(command);
    if (command[0] === 'set_property' && setters++ === 0) await setter.promise;
  };
  const older = bridge.seekNativePlayer(300, 'absolute+keyframes');
  const newer = bridge.seekNativePlayer(600, 'absolute+keyframes');
  setter.resolve();
  await Promise.all([older, newer]);
  assert.deepEqual(writes.filter(command => command[0] === 'seek'), [['seek', 600, 'absolute+keyframes']]);
  assert.equal(bridge.nativeAdaptiveCachePauseSeconds, 2);
});

test('restore-query-timeout-allows-health-to-reapply-threshold', async () => {
  const { bridge, writes, actualWait } = createBridge();
  bridge.nativeSeekGeneration = 1;
  await bridge.setNativeCachePauseThreshold(2);
  bridge.nativeSeekGuardUntil = Date.now() + 60_000;
  bridge.sendNativePlayerCommands = async () => { throw new Error('simulated status timeout'); };
  await bridge.restoreNativeBufferThresholdAfterSeek(1);
  assert.equal(bridge.nativeAdaptiveCachePauseSeconds, 2);
  assert.ok(bridge.nativeSeekGuardUntil <= Date.now() + 1_000);
  bridge.nativeSeekGuardUntil = 0;
  bridge.sendNativePlayerCommands = async commands => healthValues(commands, critical);
  await bridge.sampleNativePlaybackHealth(0);
  assert.equal(actualWait(), 24);
  assert.equal(bridge.nativeAdaptiveCachePauseSeconds, 24);
  assert.deepEqual(writes.map(command => command[2]), [2, 24]);
});

test('restore-setter-timeout-does-not-claim-success', async () => {
  const { bridge, writes } = createBridge();
  bridge.nativeSeekGeneration = 1;
  await bridge.setNativeCachePauseThreshold(2);
  const originalSend = bridge.sendNativePlayerCommand;
  bridge.sendNativePlayerCommand = async command => {
    if (command[2] === 8) throw new Error('simulated setter timeout');
    return originalSend(command);
  };
  await withRestoreClock(bridge, () => bridge.restoreNativeBufferThresholdAfterSeek(1));
  assert.equal(bridge.nativeAdaptiveCachePauseSeconds, null);
  bridge.nativeSeekGuardUntil = 0;
  bridge.sendNativePlayerCommands = async commands => healthValues(commands, critical);
  await bridge.sampleNativePlaybackHealth(0);
  assert.equal(bridge.nativeAdaptiveCachePauseSeconds, 24);
  assert.deepEqual(writes.map(command => command[2]), [2, 24]);
});

test('seek-follows-pending-restore-write', async () => {
  const { bridge, writes } = createBridge();
  bridge.nativeSeekGeneration = 1;
  bridge.nativeAdaptiveCachePauseSeconds = 2;
  const entered = deferred();
  const setter = deferred();
  bridge.sendNativePlayerCommand = async command => {
    writes.push(command);
    if (command[2] === 8) { entered.resolve(); await setter.promise; }
  };
  await withRestoreClock(bridge, async () => {
    const restore = bridge.restoreNativeBufferThresholdAfterSeek(1);
    await entered.promise;
    const guard = Date.now() + 60_000;
    disableSeekWorkers(bridge);
    const seek = bridge.seekNativePlayer(600, 'absolute+keyframes');
    setter.resolve();
    await Promise.all([restore, seek]);
    assert.equal(bridge.nativeSeekGuardUntil, guard);
  });
  assert.deepEqual(writes, [
    ['set_property', 'cache-pause-wait', 8], ['set_property', 'cache-pause-wait', 2],
    ['seek', 600, 'absolute+keyframes']
  ]);
  assert.equal(bridge.nativeAdaptiveCachePauseSeconds, 2);
});

test('health-retries-a-failed-threshold-setter', async () => {
  const { bridge } = createBridge();
  bridge.sendNativePlayerCommands = async commands => healthValues(commands, critical);
  let attempts = 0;
  bridge.sendNativePlayerCommand = async () => {
    if (++attempts === 1) throw new Error('simulated setter timeout');
  };
  await bridge.sampleNativePlaybackHealth(0);
  assert.equal(bridge.nativeAdaptiveCachePauseSeconds, null);
  await bridge.sampleNativePlaybackHealth(0);
  assert.equal(attempts, 2);
  assert.equal(bridge.nativeAdaptiveCachePauseSeconds, 24);
});

test('health-query-timeout-releases-sample', async () => {
  const { bridge } = createBridge();
  bridge.sendNativePlayerCommands = async () => { throw new Error('simulated status timeout'); };
  await bridge.sampleNativePlaybackHealth(0);
  assert.equal(bridge.nativeHealthSample, null);
  bridge.sendNativePlayerCommands = async commands => healthValues(commands);
  await bridge.sampleNativePlaybackHealth(0);
  assert.equal(bridge.nativeHealthState.mode, 'headroom');
});

const results = [];
for (const { name, run } of tests) {
  await run();
  results.push({ name, ok: true });
}
console.log(JSON.stringify({ ok: true, testCount: results.length, results }, null, 2));
