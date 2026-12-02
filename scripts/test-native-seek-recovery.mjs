import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { MediaBridgeController } = createRequire(import.meta.url)('../desktop/media-bridge.cjs');

const cases = [
  { name: 'healthy-progress', samples: [[608, false, false, false, false], [608.5, false, false, false, false]] },
  { name: 'recovered-buffering', samples: [[600, true, false, false, false], [600.1, false, false, false, false]] },
  { name: 'user-paused', samples: [[600, true, false, true, false]] },
  { name: 'end-of-file', samples: [[600, true, false, false, true]] },
  { name: 'healthy-stationary', samples: [[608, false, false, false, false]] },
  { name: 'unknown-properties', samples: [[null, null, null, null, null]] },
  { name: 'newer-seek', samples: [[600, true, true, false, false, 0]], invalidate: true },
  { name: 'wedged-read', samples: [[600, true, false, false, false, 0]], recover: true },
  { name: 'wedged-partial-buffer', samples: [[600, true, false, false, false, 1]], recover: true },
  { name: 'healthy-growing-buffer', samples: [[600, true, false, false, false, 0], [600, true, false, false, false, 0.3], [600, true, false, false, false, 0.7]] },
  { name: 'small-buffer-growth', samples: [[600, true, true, false, false, 0], [600, true, true, false, false, 0.001]] },
  { name: 'unknown-buffer-statistics', samples: [[600, true, false, false, false, null]] },
  { name: 'lost-buffer-statistics', samples: [[600, true, false, false, false, 0], [600, true, false, false, false, null]] },
  { name: 'replaced-player', samples: [[600, true, false, false, false, 0]], replacePlayer: true },
  { name: 'replaced-pipe', samples: [[600, true, false, false, false, 0]], replacePipe: true },
  { name: 'replaced-source', samples: [[600, true, false, false, false, 0]], replaceSource: true },
  { name: 'stopped-health-generation', samples: [[600, true, false, false, false, 0]], stopHealth: true }
];
const results = await Promise.all(cases.map(async scenario => {
  const bridge = new MediaBridgeController({ runtimeRoot: process.cwd() });
  bridge.nativeSeekGeneration = 1;
  bridge.mpvProcess = { exitCode: null };
  bridge.mpvIpcPath = 'fixture-pipe';
  const commands = [];
  let reads = 0;
  bridge.sendNativePlayerCommands = async commands => {
    assert.ok(commands.some(command => command[1] === 'demuxer-cache-duration'), scenario.name);
    if (scenario.invalidate) bridge.nativeSeekGeneration++;
    if (scenario.replacePlayer) bridge.mpvProcess = { exitCode: null };
    if (scenario.replacePipe) bridge.mpvIpcPath = 'replacement-pipe';
    if (scenario.replaceSource) bridge.nativeMediaSource = { player: bridge.mpvProcess, path: 'replacement' };
    if (scenario.stopHealth) bridge.stopNativeHealthController();
    return scenario.samples[Math.min(reads++, scenario.samples.length - 1)];
  };
  bridge.sendNativePlayerCommand = async command => commands.push(command);
  await bridge.recoverNativeSeekIfStalled(1, 600);
  assert.deepEqual(commands, scenario.recover
    ? [['drop-buffers'], ['seek', 600, 'absolute+keyframes']] : [], scenario.name);
  return { name: scenario.name, reads, recoveryCommands: commands.length };
}));
console.log(JSON.stringify({ ok: true, results }, null, 2));
