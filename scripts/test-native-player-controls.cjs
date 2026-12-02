const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');

const source = fs.readFileSync(path.join(__dirname, '../desktop/media-bridge.cjs'), 'utf8');
const loadedPath = 'http://127.0.0.1:3210/api/stream/controls-fixture';
let cases = 0;
const test = async (name, verify) => { await verify(); cases++; console.log('PASS ' + name); };

const fixture = (properties = {}, options = {}) => {
  const data = {
    path: loadedPath, 'time-pos': 30, duration: 120, pause: false,
    volume: 65, mute: false, panscan: 0, 'sub-delay': 0, 'track-list': [], ...properties
  };
  const batches = [];
  let connections = 0;
  const net = {
    createConnection: () => {
      connections++;
      const socket = new EventEmitter();
      socket.destroy = () => {};
      socket.write = payload => {
        const requests = payload.trim().split('\n').map(line => JSON.parse(line));
        batches.push(requests.map(request => request.command));
        const responses = requests.map((request, index) => {
          const [action, property, value] = request.command;
          const override = options.response?.(request.command, index, data);
          if (override) return { request_id: request.request_id, ...override };
          if (action === 'get_property') {
            return { request_id: request.request_id, error: 'success', data: data[property] };
          }
          if (action === 'set_property') data[property] = value;
          if (action === 'cycle' && property === 'mute') data.mute = !data.mute;
          return { request_id: request.request_id, error: 'success' };
        });
        queueMicrotask(() => {
          const body = responses.reverse().map(response => JSON.stringify(response)).join('\n') + '\n';
          const split = Math.floor(body.length / 2);
          socket.emit('data', Buffer.from(body.slice(0, split)));
          socket.emit('data', Buffer.from(body.slice(split)));
        });
      };
      queueMicrotask(() => {
        if (options.transportError) socket.emit('error', new Error('fixture IPC failure'));
        else socket.emit('connect');
      });
      return socket;
    }
  };
  const module = { exports: {} };
  vm.runInNewContext(source, {
    module, exports: module.exports, process, Buffer, setTimeout, clearTimeout,
    require: name => {
      if (name === 'node:net') return net;
      if (name === 'node:fs' && options.fs) return options.fs;
      if (name === 'node:child_process') return {
        spawn: () => assert.fail('Offline test must not launch a process'),
        spawnSync: () => assert.fail('Offline test must not launch a process')
      };
      return require(name);
    }
  }, { filename: 'desktop/media-bridge.cjs' });
  const bridge = Object.create(module.exports.MediaBridgeController.prototype);
  bridge.mpvProcess = { exitCode: null };
  bridge.mpvIpcPath = 'fixture-pipe';
  bridge.getState = () => ({ nativePlayerActive: true });
  return { bridge, data, batches, connections: () => connections };
};

(async () => {
  await test('signed subtitle delay and reset use acknowledged MPV seconds and snapshot', async () => {
    const f = fixture();
    for (const seconds of [-120, -1, -0.5, 0, 0.5, 1, 120, 0]) {
      assert.equal(await f.bridge.controlNativePlayer('set-subtitle-delay', seconds), true);
      assert.deepEqual(f.batches.at(-1), [['set_property', 'sub-delay', seconds]]);
      assert.equal((await f.bridge.getNativePlayerSnapshot()).subtitleDelay, seconds);
    }
    const properties = f.batches.at(-1).map(([, property]) => property);
    assert.equal(properties.filter(name => name === 'sub-delay').length, 1);
  });

  await test('invalid subtitle delays reject before IPC and unavailable delay stays unknown', async () => {
    const f = fixture();
    for (const value of [undefined, null, false, true, '', '0', '-0.5', {}, [], NaN, Infinity, -Infinity, -120.01, 120.01]) {
      await assert.rejects(f.bridge.controlNativePlayer('set-subtitle-delay', value), /Geçersiz altyazı zaman ayarı/);
    }
    assert.equal(f.connections(), 0);
    for (const value of [undefined, null, false, '0', NaN, Infinity]) {
      assert.equal((await fixture({ 'sub-delay': value }).bridge.getNativePlayerSnapshot()).subtitleDelay, null);
    }
    const unavailable = fixture({}, { response: ([action, property]) => (
      action === 'get_property' && property === 'sub-delay' ? { error: 'property unavailable' } : null
    ) });
    assert.equal((await unavailable.bridge.getNativePlayerSnapshot()).subtitleDelay, null);
  });

  await test('finite volume preserves zero and unmutes positive values in one IPC batch', async () => {
    const f = fixture({ mute: true });
    assert.equal(await f.bridge.controlNativePlayer('set-volume', 0), true);
    assert.deepEqual(f.batches[0], [['set_property', 'volume', 0]]);
    assert.equal(f.data.volume, 0);
    assert.equal(f.data.mute, true);
    for (const volume of [0.5, 50, 100, 200]) {
      const before = f.connections();
      assert.equal(await f.bridge.controlNativePlayer('set-volume', volume), true);
      assert.equal(f.connections(), before + 1);
      assert.deepEqual(f.batches.at(-1), [
        ['set_property', 'volume', volume], ['set_property', 'mute', false]
      ]);
      assert.equal(f.data.volume, volume);
      assert.equal(f.data.mute, false);
    }
  });

  await test('bad, nonfinite and out-of-range volume values reject without IPC', async () => {
    const f = fixture();
    for (const value of [undefined, null, false, true, '', '0', '50', {}, [], NaN, Infinity, -Infinity, -1, 201]) {
      await assert.rejects(f.bridge.controlNativePlayer('set-volume', value), /Geçersiz ses düzeyi/);
    }
    assert.equal(f.connections(), 0);
  });

  await test('mute cycles MPV state and both fit modes use panscan without aspect or zoom changes', async () => {
    const f = fixture();
    await f.bridge.controlNativePlayer('toggle-mute');
    assert.equal(f.data.mute, true);
    await f.bridge.controlNativePlayer('toggle-mute');
    assert.equal(f.data.mute, false);
    assert.deepEqual(f.batches.slice(0, 2), [[['cycle', 'mute']], [['cycle', 'mute']]]);
    for (const [fit, panscan] of [['cover', 1], ['contain', 0]]) {
      await f.bridge.controlNativePlayer('set-video-fit', fit);
      assert.deepEqual(f.batches.at(-1), [['set_property', 'panscan', panscan]]);
      assert.equal((await f.bridge.getNativePlayerSnapshot()).videoFit, fit);
    }
    const before = f.connections();
    for (const fit of [undefined, null, '', 'zoom', 'Cover', 0, 1, {}]) {
      await assert.rejects(f.bridge.controlNativePlayer('set-video-fit', fit), /Geçersiz görüntü boyutlandırması/);
    }
    assert.equal(f.connections(), before);
  });

  await test('MPV rejection propagates for every new control including mutating batches', async () => {
    for (const [action, value, rejectedProperty] of [
      ['set-volume', 30, 'volume'], ['set-volume', 30, 'mute'],
      ['toggle-mute', undefined, 'mute'], ['set-video-fit', 'cover', 'panscan'],
      ['set-subtitle-lifted', { lifted: true, clearanceRatio: 0.4 }, 'sub-margin-y'],
      ['set-subtitle-delay', -0.5, 'sub-delay']
    ]) {
      const f = fixture({}, { response: ([, property]) => (
        property === rejectedProperty ? { error: 'property unavailable' } : null
      ) });
      await assert.rejects(f.bridge.controlNativePlayer(action, value), /property unavailable/);
      assert.equal(f.connections(), 1);
    }
  });

  await test('subtitle add and visibility rejection propagate before any success snapshot', async () => {
    for (const rejected of ['sub-add', 'sub-visibility']) {
      const f = fixture({}, {
        fs: { ...fs, statSync: () => ({ isFile: () => true, size: 100 }) },
        response: ([action, property]) => action === rejected || property === rejected
          ? { error: 'fixture subtitle rejected' } : null
      });
      f.bridge.getNativePlayerSnapshot = () => assert.fail('Rejected import must not return a success snapshot');
      await assert.rejects(f.bridge.addNativeSubtitle(path.join(__dirname, 'virtual-subtitle.srt')), /fixture subtitle rejected/);
      assert.equal(f.connections(), 1);
      assert.equal(f.batches[0][0][0], 'sub-add');
    }
  });

  await test('subtitle lift clears the measured PiP footer while preserving legacy and hidden margins', async () => {
    const f = fixture();
    for (const [value, margin] of [[true, 170], [false, 48], [{ lifted: false }, 48]]) {
      assert.equal(await f.bridge.controlNativePlayer('set-subtitle-lifted', value), true);
      assert.deepEqual(f.batches.at(-1), [['set_property', 'sub-margin-y', margin]]);
    }
    const height = 360;
    const footerHeight = 121;
    const clearance = footerHeight + 16;
    await f.bridge.controlNativePlayer('set-subtitle-lifted', {
      lifted: true, clearanceRatio: clearance / height
    });
    assert.deepEqual(f.batches.at(-1), [['set_property', 'sub-margin-y', 381]]);
    const screenMargin = f.data['sub-margin-y'] * 0.72 * height / 720;
    assert.ok(screenMargin >= clearance, `PiP margin ${screenMargin}px must clear ${clearance}px footer`);
    assert.ok(screenMargin < clearance + 1, 'Rounding must not introduce an oversized clearance');
    for (const [ratio, margin] of [[0.1, 170], [1, 1000]]) {
      await f.bridge.controlNativePlayer('set-subtitle-lifted', { lifted: true, clearanceRatio: ratio });
      assert.deepEqual(f.batches.at(-1), [['set_property', 'sub-margin-y', margin]]);
    }
    await f.bridge.controlNativePlayer('set-subtitle-lifted', false);
    assert.equal(f.data['sub-margin-y'], 48);
  });

  await test('invalid subtitle lift shapes and nonfinite or oversized ratios reject before IPC', async () => {
    const f = fixture();
    for (const value of [undefined, null, 0, 1, 'true', '', [], {}, { lifted: 'true', clearanceRatio: 0.4 },
      { lifted: 1, clearanceRatio: 0.4 }]) {
      await assert.rejects(f.bridge.controlNativePlayer('set-subtitle-lifted', value), /Geçersiz altyazı boşluğu/);
    }
    for (const clearanceRatio of [undefined, null, '0.4', false, {}, [], NaN, Infinity, -Infinity, -1, 0, 1.01, 1000]) {
      await assert.rejects(f.bridge.controlNativePlayer('set-subtitle-lifted', {
        lifted: true, clearanceRatio
      }), /Geçersiz altyazı boşluğu/);
    }
    assert.equal(f.connections(), 0);
  });

  await test('zero volume and false mute are known states in the existing single snapshot batch', async () => {
    const f = fixture({ volume: 0, mute: false, panscan: 0 });
    const snapshot = await f.bridge.getNativePlayerSnapshot();
    assert.equal(snapshot.volume, 0);
    assert.equal(snapshot.muted, false);
    assert.equal(snapshot.videoFit, 'contain');
    assert.equal(snapshot.position, 30);
    assert.equal(snapshot.mediaPath, loadedPath);
    assert.equal(snapshot.pathStable, true);
    assert.equal(snapshot.tracksLoaded, true);
    assert.equal(f.connections(), 1);
    const properties = f.batches[0].map(([, property]) => property);
    for (const property of ['volume', 'mute', 'panscan']) {
      assert.equal(properties.filter(name => name === property).length, 1);
    }
    assert.equal(properties[0], 'path');
    assert.equal(properties.at(-1), 'path');
    const cover = await fixture({ volume: 200, mute: true, panscan: 1 }).bridge.getNativePlayerSnapshot();
    assert.equal(cover.volume, 200);
    assert.equal(cover.muted, true);
    assert.equal(cover.videoFit, 'cover');
    for (const [volume, expected] of [[-1, 0], [201, 200]]) {
      assert.equal((await fixture({ volume }).bridge.getNativePlayerSnapshot()).volume, expected);
    }
  });

  await test('missing, invalid and failed queries preserve unknown control states', async () => {
    for (const properties of [
      { volume: null, mute: null, panscan: null },
      { volume: undefined, mute: undefined, panscan: undefined },
      { volume: '0', mute: 'false', panscan: '0' },
      { volume: NaN, mute: 0, panscan: 0.5 },
      { volume: Infinity, mute: 1, panscan: -1 }
    ]) {
      const snapshot = await fixture(properties).bridge.getNativePlayerSnapshot();
      assert.equal(snapshot.volume, null);
      assert.equal(snapshot.muted, null);
      assert.equal(snapshot.videoFit, null);
    }
    const partial = fixture({}, { response: ([action, property]) => (
      action === 'get_property' && ['volume', 'mute', 'panscan'].includes(property)
        ? { error: 'property unavailable' } : null
    ) });
    const snapshot = await partial.bridge.getNativePlayerSnapshot();
    assert.equal(snapshot.volume, null);
    assert.equal(snapshot.muted, null);
    assert.equal(snapshot.videoFit, null);
    assert.equal(snapshot.pathStable, true);
    assert.equal(partial.connections(), 1);
    const failed = await fixture({}, { transportError: true }).bridge.getNativePlayerSnapshot();
    assert.equal(failed.volume, null);
    assert.equal(failed.muted, null);
    assert.equal(failed.videoFit, null);
    assert.equal(failed.pathStable, false);
    assert.equal(failed.tracksLoaded, false);
  });

  await test('source path changes still invalidate proof and inactive player does not query', async () => {
    const changed = fixture({}, { response: ([action, property], index) => (
      action === 'get_property' && property === 'path' && index > 0
        ? { error: 'success', data: loadedPath + '?changed=1' } : null
    ) });
    assert.equal((await changed.bridge.getNativePlayerSnapshot()).pathStable, false);
    const inactive = fixture();
    inactive.bridge.getState = () => ({ nativePlayerActive: false });
    assert.equal((await inactive.bridge.getNativePlayerSnapshot()).active, false);
    assert.equal(inactive.connections(), 0);
  });

  console.log(`${cases} native player control groups passed`);
})().catch(error => { console.error(error); process.exitCode = 1; });
