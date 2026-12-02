// Offline fixtures only: no real files, player, network, services or profile changes.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');

const source = fs.readFileSync(path.join(__dirname, '../desktop/media-bridge.cjs'), 'utf8');
const keys = ['saturation', 'hue', 'brightness', 'contrast'];
const neutral = { saturation: 0, hue: 0, brightness: 0, contrast: 0 };
const adjusted = { saturation: -25, hue: 4, brightness: -3, contrast: 7 };
const preferencePath = 'C:\\fixture\\bridge\\config\\video-color.json';
const clone = value => JSON.parse(JSON.stringify(value));
let groups = 0;
const test = async (name, run) => { await run(); groups++; console.log('PASS ' + name); };
const tick = () => new Promise(resolve => setImmediate(resolve));

function fixture(options = {}) {
  const files = options.files || new Map();
  const batches = [];
  const commits = [];
  const pending = [];
  const spawns = [];
  const data = { ...neutral, path: 'https://fixture.test/video.mkv', 'track-list': [], ...options.properties };
  const fakeFs = {
    existsSync: file => file === 'C:\\fixture\\mpv.exe' || files.has(file),
    readFileSync: file => {
      if (!files.has(file)) throw Object.assign(new Error('fixture missing file'), { code: 'ENOENT' });
      return files.get(file);
    },
    mkdirSync() {},
    writeFileSync: (file, body) => {
      if (options.failWrite) throw new Error('fixture write denied');
      assert.equal(file.startsWith(preferencePath + '.'), true);
      files.set(file, body);
    },
    renameSync: (from, to) => {
      if (options.failRename) throw new Error('fixture rename denied');
      assert.equal(to, preferencePath);
      assert.equal(files.has(from), true);
      files.set(to, files.get(from));
      files.delete(from);
      commits.push(JSON.parse(files.get(to)));
    },
    unlinkSync: file => files.delete(file),
    createWriteStream: () => ({ write() {}, end() {} })
  };
  const net = {
    createConnection: pipe => {
      const socket = new EventEmitter();
      let destroyed = false;
      socket.destroy = () => { destroyed = true; };
      socket.write = body => {
        const requests = body.trim().split('\n').map(line => JSON.parse(line));
        batches.push({ pipe, commands: requests.map(request => request.command) });
        const responses = requests.map((request, index) => {
          const [action, property, value] = request.command;
          const override = options.response?.(request.command, index, data);
          if (override) return { request_id: request.request_id, ...override };
          if (action === 'set_property') data[property] = value;
          return { request_id: request.request_id, error: 'success', data: action === 'get_property' ? data[property] : undefined };
        });
        const respond = () => {
          if (destroyed) return;
          const payload = responses.reverse().map(response => JSON.stringify(response)).join('\n') + '\n';
          const middle = Math.floor(payload.length / 2);
          socket.emit('data', Buffer.from(payload.slice(0, middle)));
          socket.emit('data', Buffer.from(payload.slice(middle)));
        };
        if (options.hold) pending.push(respond);
        else queueMicrotask(respond);
      };
      queueMicrotask(() => {
        if (options.transportError) socket.emit('error', new Error('fixture IPC failure'));
        else socket.emit('connect');
      });
      return socket;
    }
  };
  const processFixture = {
    platform: 'win32', pid: 42,
    env: { SALI_MEDIA_BRIDGE_ROOT: 'C:\\fixture\\bridge', MPV_PATH: 'C:\\fixture\\mpv.exe' }
  };
  const module = { exports: {} };
  vm.runInNewContext(source, {
    module, exports: module.exports, process: processFixture, Buffer, URL,
    setTimeout, clearTimeout, setInterval, clearInterval,
    require: name => {
      if (name === 'node:fs') return fakeFs;
      if (name === 'node:path') return path.win32;
      if (name === 'node:net') return net;
      if (name === 'node:child_process') return {
        spawnSync: () => assert.fail('Offline test must not launch a real process'),
        spawn: (executable, args) => {
          spawns.push({ executable, args });
          const child = new EventEmitter();
          child.exitCode = null;
          queueMicrotask(() => { child.exitCode = 0; child.emit('close', 0); });
          return child;
        }
      };
      return require(name);
    }
  }, { filename: 'desktop/media-bridge.cjs' });
  const bridge = new module.exports.MediaBridgeController();
  bridge.mpvProcess = { exitCode: null };
  bridge.mpvIpcPath = 'fixture-player-1';
  bridge.state.nativePlayerActive = true;
  return {
    bridge, files, batches, commits, data, spawns,
    flush: () => { const next = pending.shift(); assert.ok(next, 'Expected a pending acknowledgement'); next(); },
    reload: () => new module.exports.MediaBridgeController()
  };
}

(async () => {
  await test('all four finite properties validate before any IPC or persistence', async () => {
    const f = fixture();
    for (const value of [undefined, null, false, 0, '', '0', [], {}, { ...neutral, gamma: 1 },
      { saturation: 1, hue: 0, brightness: 0 }, { ...neutral, [Symbol('extra')]: 0 },
      Object.assign(Object.create({ saturation: 0 }), { hue: 0, brightness: 0, contrast: 0 })]) {
      await assert.rejects(f.bridge.controlNativePlayer('set-video-color', value), /Geçersiz görüntü renk ayarı/);
    }
    for (const key of keys) {
      for (const value of [undefined, null, false, '', '0', NaN, Infinity, -Infinity, -100.01, 100.01]) {
        await assert.rejects(f.bridge.controlNativePlayer('set-video-color', { ...neutral, [key]: value }), /Geçersiz görüntü renk ayarı/);
      }
    }
    assert.equal(f.batches.length, 0);
    assert.equal(f.commits.length, 0);
  });

  await test('acknowledged GPU properties are persisted atomically and reloaded', async () => {
    const f = fixture();
    for (const requested of [adjusted, { saturation: -100, hue: 100, brightness: 0.5, contrast: -0.5 }]) {
      const result = await f.bridge.controlNativePlayer('set-video-color', requested);
      assert.deepEqual(clone(result), { ok: true, videoColor: requested });
      assert.deepEqual(f.batches.at(-1).commands, [
        ...keys.map(key => ['set_property', key, requested[key]]),
        ...keys.map(key => ['get_property', key])
      ]);
      assert.deepEqual(JSON.parse(f.files.get(preferencePath)), requested);
      assert.deepEqual(clone(f.reload().nativeVideoColorPreferences), requested);
      assert.deepEqual(clone((await f.bridge.getNativePlayerSnapshot()).videoColor), requested);
    }
    assert.deepEqual([...f.files.keys()], [preferencePath]);
  });

  await test('missing, corrupt and invalid legacy preferences stay neutral without writes', async () => {
    for (const body of [undefined, '', '{bad', 'null', '[]', '{}', JSON.stringify({ ...neutral, saturation: 101 }),
      JSON.stringify({ ...neutral, gamma: 5 }), JSON.stringify({ ...neutral, saturation: '-20' })]) {
      const files = new Map(body === undefined ? [] : [[preferencePath, body]]);
      const f = fixture({ files });
      const bridge = f.reload();
      assert.deepEqual(clone((await bridge.getNativePlayerSnapshot()).videoColor), neutral);
      assert.equal(f.commits.length, 0);
    }
  });

  await test('every normal and safe recovery startup passes saved colors before media', async () => {
    for (const safeVideoMode of [false, true]) {
      const f = fixture({ files: new Map([[preferencePath, JSON.stringify(adjusted)]]) });
      f.bridge.stopNativePlayer = async () => { f.bridge.mpvProcess = null; f.bridge.mpvIpcPath = ''; };
      f.bridge.startNativeHealthController = () => {};
      f.bridge.stopNativeHealthController = () => {};
      f.bridge.readConfiguredToken = () => '';
      f.bridge.writeConfiguration = () => ({ inputConfigPath: 'fixture-input', mpvConfigPath: 'fixture-mpv' });
      await f.bridge.playNative({ sourcePath: 'https://fixture.test/video.mkv', parentWindowHandle: '123', startSeconds: 47, safeVideoMode });
      const args = f.spawns[0].args;
      for (const key of keys) assert.ok(args.includes(`--${key}=${adjusted[key]}`));
      assert.ok(args.includes('--watch-later-options-remove=' + keys.join(',')));
      assert.ok(args.includes('--start=47'));
      assert.equal(args.includes('--hwdec=no'), safeVideoMode);
      assert.equal(args.at(-1), 'https://fixture.test/video.mkv');
      assert.equal(args.some(arg => /^--vf/.test(arg)), false);
    }
  });

  await test('MPV errors and unavailable readback never save failed commands', async () => {
    for (const key of keys) {
      const f = fixture({ response: ([action, property]) => action === 'set_property' && property === key ? { error: 'property unavailable' } : null });
      await assert.rejects(f.bridge.controlNativePlayer('set-video-color', adjusted), /property unavailable/);
      assert.equal(f.commits.length, 0);
      assert.deepEqual(clone(f.bridge.nativeVideoColorPreferences), neutral);
    }
    for (const invalidReadback of [null, '0', 101]) {
      const f = fixture({ response: ([action, property]) => action === 'get_property' && property === 'hue' ? { error: 'success', data: invalidReadback } : null });
      await assert.rejects(f.bridge.controlNativePlayer('set-video-color', adjusted), /Geçersiz görüntü renk ayarı/);
      assert.equal(f.commits.length, 0);
    }
    const failed = fixture({ transportError: true });
    await assert.rejects(failed.bridge.controlNativePlayer('set-video-color', adjusted), /fixture IPC failure/);
    assert.equal(failed.commits.length, 0);
  });

  await test('write and atomic rename failures surface and preserve previous saved values', async () => {
    for (const flag of ['failWrite', 'failRename']) {
      const f = fixture({ [flag]: true, files: new Map([[preferencePath, JSON.stringify(neutral)]]) });
      await assert.rejects(f.bridge.controlNativePlayer('set-video-color', adjusted), /kaydedilemedi/);
      assert.deepEqual(JSON.parse(f.files.get(preferencePath)), neutral);
      assert.deepEqual(clone(f.bridge.nativeVideoColorPreferences), neutral);
      assert.deepEqual(clone((await f.bridge.getNativePlayerSnapshot()).videoColor), adjusted);
      assert.deepEqual([...f.files.keys()], [preferencePath]);
    }
  });

  await test('queued adjustment and reset serialize so the final saved image is neutral', async () => {
    const f = fixture({ hold: true });
    const first = f.bridge.controlNativePlayer('set-video-color', adjusted);
    const reset = f.bridge.controlNativePlayer('set-video-color', neutral);
    await tick();
    assert.equal(f.batches.length, 1);
    assert.equal(f.commits.length, 0, 'No persistence before acknowledgement');
    f.flush();
    await first;
    await tick();
    assert.equal(f.batches.length, 2);
    assert.deepEqual(f.commits, [adjusted]);
    f.flush();
    await reset;
    assert.deepEqual(f.commits, [adjusted, neutral]);
    assert.deepEqual(clone(f.reload().nativeVideoColorPreferences), neutral);
  });

  await test('old in-flight and queued player commands cannot save or target a replacement session', async () => {
    const f = fixture({ hold: true });
    const first = assert.rejects(f.bridge.controlNativePlayer('set-video-color', adjusted), /oturumu değişti/);
    const queued = assert.rejects(f.bridge.controlNativePlayer('set-video-color', neutral), /oturumu değişti/);
    await tick();
    f.bridge.mpvProcess = { exitCode: null };
    f.bridge.mpvIpcPath = 'fixture-player-2';
    const newest = f.bridge.controlNativePlayer('set-video-color', { ...neutral, saturation: -10 });
    f.flush();
    await first;
    await queued;
    await tick();
    assert.equal(f.commits.length, 0);
    assert.deepEqual(f.batches.map(batch => batch.pipe), ['fixture-player-1', 'fixture-player-2']);
    f.flush();
    await newest;
    assert.deepEqual(f.commits, [{ ...neutral, saturation: -10 }]);
  });

  await test('failed queued adjustment does not block a newer reset', async () => {
    let errorsRemaining = 4;
    const f = fixture({ response: ([action]) => action === 'set_property' && errorsRemaining-- > 0 ? { error: 'fixture rejection' } : null });
    const first = assert.rejects(f.bridge.controlNativePlayer('set-video-color', adjusted), /fixture rejection/);
    const reset = f.bridge.controlNativePlayer('set-video-color', neutral);
    await first;
    await reset;
    assert.deepEqual(f.commits, [neutral]);
  });

  await test('snapshot reports actual properties, saved fallback and rejects stale session colors', async () => {
    const f = fixture({ files: new Map([[preferencePath, JSON.stringify(adjusted)]]), properties: { saturation: -8, hue: null, brightness: '9', contrast: 0 } });
    assert.deepEqual(clone((await f.bridge.getNativePlayerSnapshot()).videoColor), { saturation: -8, hue: 4, brightness: -3, contrast: 0 });
    const held = fixture({ hold: true, files: f.files });
    const snapshot = held.bridge.getNativePlayerSnapshot();
    await tick();
    held.bridge.mpvProcess = { exitCode: null };
    held.bridge.mpvIpcPath = 'fixture-replacement';
    held.flush();
    assert.deepEqual(clone((await snapshot).videoColor), adjusted);
    held.bridge.state.nativePlayerActive = false;
    assert.deepEqual(clone((await held.bridge.getNativePlayerSnapshot()).videoColor), adjusted);
  });

  console.log(`${groups} native video color groups passed`);
})().catch(error => { console.error(error); process.exitCode = 1; });
