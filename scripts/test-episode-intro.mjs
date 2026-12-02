import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { subtitleContextKey } from '../source-subtitles.mjs';
import { FINGERPRINT_STEP, FINGERPRINT_DELAY, INTRO_LIMITS, introEpisodeContext, introSourceKey,
  isPotentialPhysicalPath, readIntroFileVersion, sameIntroFileVersion, findChapterIntro, hamming32, matchIntroFingerprints,
  findFingerprintConsensus, findChromaprintBinary, extractIntroFingerprint, EpisodeIntroCache, IntroPhysicalSources,
  EpisodeIntroEngine } from '../episode-intro.mjs';

const require = createRequire(import.meta.url), ts = require('typescript');
const digest = value => createHash('sha256').update(value).digest('hex');
let checks = 0;
const test = async (name, verify) => { await verify(); checks++; console.log(`PASS ${name}`); };
const fixtureRoot = path.resolve('tmp/intro-backend-20261104/fixtures');
await fs.mkdir(fixtureRoot, { recursive: true });
const directory = await fs.mkdtemp(path.join(fixtureRoot, 'run-'));
const randomFrames = (seed, length) => Array.from({ length }, () => {
  seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return seed >>> 0;
});
const theme = randomFrames(123, 450);
const episode = (seed, at = 200, common = theme) => {
  const frames = randomFrames(seed, 1400);
  common.forEach((frame, index) => { frames[at + index] = (frame ^ (index % 5 === 0 ? 3 : 0)) >>> 0; });
  return frames;
};
const record = (number, frames = episode(number, 200 + number * 40), season = 1) => ({
  sourceKey: digest(`source-${number}`), ...introEpisodeContext(`show:12:${season}:${number}`),
  frames, duration: 1200, updatedAt: Date.now()
});
const current = record(1), second = record(2), third = record(3);

try {
  await test('episode identity permits specials and first episodes, rejects movies and malformed context', () => {
    assert.ok(introEpisodeContext('show:12:0:1'));
    for (const key of ['movie:12', 'show:12:1:0', 'show:12:-1:1', 'show:12:1:1:extra', '', null, 'show:0:1:1'])
      assert.equal(introEpisodeContext(key), null);
    assert.notEqual(current.seasonKey, record(1, current.frames, 2).seasonKey);
  });
  await test('source cache key isolates episode, exact URL, file size and modification version', () => {
    const key = introSourceKey('show:12:1:1', 'https://fixture.invalid/source?version=1', { size: 20, modifiedAt: 100 });
    assert.match(key, /^[a-f0-9]{64}$/);
    for (const [context, identity, version] of [
      ['show:12:1:2', 'https://fixture.invalid/source?version=1', { size: 20, modifiedAt: 100 }],
      ['show:12:1:1', 'https://fixture.invalid/source?version=2', { size: 20, modifiedAt: 100 }],
      ['show:12:1:1', 'https://fixture.invalid/source?version=1', { size: 20, modifiedAt: 101 }],
      ['show:12:1:1', 'https://fixture.invalid/source?version=1', { size: 21, modifiedAt: 100 }]])
      assert.notEqual(introSourceKey(context, identity, version), key);
    assert.equal(introSourceKey('movie:12', 'source', {}), '');
  });
  await test('explicit chapter boundary supports ffprobe and stable MPV chapter formats', () => {
    assert.deepEqual(findChapterIntro([{ startTime: 30, endTime: 80, title: 'Opening Credits' }], 1200),
      { start: 30, end: 80, source: 'chapter', confidence: 0.99 });
    assert.equal(findChapterIntro([{ time: 0, title: 'Intro' }, { time: 55, title: 'Episode' }], 1200)?.end, 55);
    assert.equal(findChapterIntro([{ start: 0, end: 55, title: 'Açılış Jeneriği' }], 1200)?.start, 0);
  });
  await test('chapter heuristics, credits, recap, invalid and ambiguous ranges never become intro', () => {
    for (const title of ['Chapter 1', 'Friends', 'End Credits', 'Closing Credits', 'Recap', 'Previously', 'Jenerik', 'Intro - next episode'])
      assert.equal(findChapterIntro([{ start: 0, end: 60, title }], 1200), null, title);
    for (const [start, end, duration] of [[-1, 50, 1200], [0, Infinity, 1200], [0, 9, 1200], [0, 181, 1200],
      [601, 650, 1200], [1160, 1200, 1200], [0, 60, 60], [0, 60, NaN], [0, 60, 90]])
      assert.equal(findChapterIntro([{ start, end, title: 'Intro' }], duration), null);
    assert.equal(findChapterIntro([{ start: 0, end: 60, title: 'Intro' }, { start: 30, end: 100, title: 'Episode' }], 1200), null);
    assert.equal(findChapterIntro([{ start: 0, end: 60, title: 'Intro' }, { start: 100, end: 160, title: 'Opening' }], 1200), null);
  });
  await test('remote URL, Zurg, UNC and device files cannot enter local extraction', () => {
    for (const file of ['https://fixture.invalid/a.mkv', 'Z:\\episode.mkv', 'z:/episode.mkv', '\\\\server\\share\\e.mkv',
      '//server/share/episode.mkv', '/proc/self/fd/0', '/dev/zero', 'relative.mkv']) {
      assert.equal(isPotentialPhysicalPath(file), false, file);
      assert.equal(readIntroFileVersion(file), null);
    }
  });
  await test('unknown physical source remains pending until asynchronous drive and canonical path verification', async () => {
    let finish, calls = 0;
    const gate = new IntroPhysicalSources({ verify: () => { calls++; return new Promise(resolve => { finish = resolve; }); } });
    const file = path.join(directory, 'fixture.wav');
    const state = gate.get(file);
    assert.equal(state.status, 'pending'); assert.equal(calls, 0);
    assert.equal(gate.get(file), state); await new Promise(resolve => setImmediate(resolve)); assert.equal(calls, 1);
    finish(file); await new Promise(resolve => setImmediate(resolve));
    assert.equal(gate.get(file).status, 'eligible');
    const reparse = new IntroPhysicalSources({ verify: async () => path.join(directory, 'different-target.wav') });
    reparse.get(file); await new Promise(resolve => setImmediate(resolve)); assert.equal(reparse.get(file).status, 'excluded');
  });
  await test('real algorithm timing and bit distance are exact', () => {
    assert.equal(FINGERPRINT_STEP, 1365 / 11025);
    assert.equal(FINGERPRINT_DELAY, 28666 / 11025);
    assert.equal(hamming32(0, 0xffffffff), 32); assert.equal(hamming32(0x12345678, 0x1234567b), 2);
  });
  await test('near-Hamming alignment finds one continuous informative theme with independent surrounding material', () => {
    const matches = matchIntroFingerprints(current.frames, second.frames);
    assert.equal(matches.length, 1);
    assert.ok(Math.abs(matches[0].start - ((240 * FINGERPRINT_STEP) + FINGERPRINT_DELAY)) < 0.2);
    assert.ok(matches[0].end - matches[0].start >= 50);
  });
  await test('consensus needs current and two distinct episodes in the same show and season', () => {
    assert.equal(findFingerprintConsensus(current, [second]), null);
    assert.equal(findFingerprintConsensus(current, [second, { ...third, episodeKey: second.episodeKey }]), null);
    assert.equal(findFingerprintConsensus(current, [second, { ...third, seasonKey: digest('different-season') }]), null);
    assert.equal(findFingerprintConsensus(current, [second, { ...third, frames: second.frames }]), null);
    const intro = findFingerprintConsensus(current, [second, third]);
    assert.equal(intro?.source, 'audio-fingerprint'); assert.ok(intro.confidence >= 0.92);
  });
  await test('silence, identical files, short logos, overlong runs and intermittent matches are rejected', () => {
    assert.deepEqual(matchIntroFingerprints(Array(1400).fill(123), Array(1400).fill(123)), []);
    assert.deepEqual(matchIntroFingerprints(current.frames, current.frames), []);
    assert.deepEqual(matchIntroFingerprints(episode(3, 100, theme.slice(0, 100)), episode(4, 200, theme.slice(0, 100))), []);
    const longTheme = randomFrames(42, 1700);
    const left = randomFrames(10, 2400), right = randomFrames(12, 2400);
    left.splice(100, longTheme.length, ...longTheme); right.splice(200, longTheme.length, ...longTheme);
    assert.deepEqual(matchIntroFingerprints(left, right), []);
    const broken = second.frames.map((frame, index) => index % 30 < 15 ? frame : (frame ^ 0xaaaaaaaa) >>> 0);
    assert.deepEqual(matchIntroFingerprints(current.frames, broken), []);
  });
  await test('multiple distinct recurring sequences do not produce ambiguous intro consensus', () => {
    const anotherTheme = randomFrames(654, 300);
    const duplicate = source => {
      const frames = source.frames.slice(); frames.splice(900, 300, ...anotherTheme); return { ...source, frames };
    };
    assert.equal(findFingerprintConsensus(duplicate(current), [duplicate(second), duplicate(third)]), null);
  });
  await test('hash-only atomic persistent cache reloads fingerprints and enforces its record/byte limits', async () => {
    const file = path.join(directory, 'intro-cache.json'), cache = new EpisodeIntroCache(file, { maximumRecords: 2 });
    cache.put({ ...current, url: 'https://private.invalid/token', path: 'C:\\private\\episode.mkv' });
    cache.put(second); cache.put(third); await cache.flush();
    const text = await fs.readFile(file, 'utf8');
    assert.ok(!text.includes('private') && !text.includes('http') && !text.includes('path') && !text.includes('frames'));
    assert.ok(Buffer.byteLength(text) < INTRO_LIMITS.bytes);
    const loaded = new EpisodeIntroCache(file);
    assert.equal(loaded.records.size, 2); assert.deepEqual(loaded.records.get(third.sourceKey).frames, third.frames);
    assert.equal(loaded.records.has(current.sourceKey), false);
    assert.equal(cache.put({ ...current, sourceKey: 'http://unsafe' }), false);
    await fs.writeFile(file, '{broken');
    assert.equal(new EpisodeIntroCache(file).records.size, 0);
  });
  await test('observation is synchronous and remote playback cannot cause extraction or probe', async () => {
    let extracts = 0;
    const engine = new EpisodeIntroEngine({ extract: () => { extracts++; throw new Error('Must not decode'); } });
    const source = { sessionId: 'fixture', contextKey: 'show:12:0:1', sourceKey: digest('remote'), valid: () => true,
      duration: 1200, chapters: [{ start: 0, end: 50, title: 'Intro' }] };
    assert.equal(engine.observe(source).status, 'ready');
    assert.equal(engine.observe({ ...source, sourceKey: digest('remote-other'), chapters: [] }).status, 'unavailable');
    assert.equal(engine.observe({ ...source, contextKey: 'movie:12' }).intro, null);
    assert.equal(engine.observe({ ...source, sourceKey: '' }).status, 'pending');
    assert.equal(extracts, 0); engine.close();
  });
  await test('playback lease defers analysis; resumed playback aborts the sole worker and retries after idle', async () => {
    let clock = 100, calls = 0, cancelled = 0;
    const engine = new EpisodeIntroEngine({ now: () => clock, leaseMs: 100, capability: async () => 'fixture',
      extract: (_file, { signal }) => { calls++; return new Promise((resolve, reject) => {
        signal.addEventListener('abort', () => { cancelled++; reject(Object.assign(new Error('abort'), { name: 'AbortError' })); }, { once: true });
      }); } });
    const source = { sessionId: 'fixture', contextKey: 'show:12:1:1', sourceKey: digest('lease'), valid: () => true,
      duration: 1200, file: path.join(directory, 'fixture.wav'), fileVersion: { size: 1, modifiedAt: 1 } };
    assert.equal(engine.observe(source).status, 'pending'); await engine.run(); assert.equal(calls, 0);
    clock = 201; const running = engine.run(); await new Promise(resolve => setImmediate(resolve));
    assert.equal(calls, 1); await engine.run(); assert.equal(calls, 1);
    engine.touchPlayback(); await running; assert.equal(cancelled, 1); assert.equal(engine.queue.size, 1);
    const release = engine.holdPlayback(); clock = 1000; await engine.run(); assert.equal(calls, 1);
    release(); engine.close();
  });
  await test('idle worker computes actual consensus off the main thread and persists only the matching source', async () => {
    const engine = new EpisodeIntroEngine({ capability: async () => 'fixture', extract: async () => third.frames });
    engine.cache.put(current); engine.cache.put(second);
    const source = { sessionId: 'fixture', contextKey: 'show:12:1:3', sourceKey: third.sourceKey, valid: () => true,
      duration: 1200, file: path.join(directory, 'fixture.wav'), fileVersion: { size: 1, modifiedAt: 1 } };
    engine.observe(source, { playback: false }); await engine.run();
    assert.equal(engine.observe(source, { playback: false }).status, 'ready');
    assert.equal(engine.observe({ ...source, sourceKey: digest('changed-source'), file: null }, { playback: false }).status, 'unavailable');
    assert.equal(engine.observe({ ...source, valid: () => false }, { playback: false }).intro, null);
    engine.close();
  });
  await test('source changing during extraction never commits fingerprint evidence', async () => {
    let valid = true;
    const engine = new EpisodeIntroEngine({ capability: async () => 'fixture', extract: async () => { valid = false; return third.frames; } });
    engine.observe({ sessionId: 'fixture', contextKey: 'show:12:1:3', sourceKey: third.sourceKey, valid: () => valid,
      duration: 1200, file: path.join(directory, 'fixture.wav'), fileVersion: { size: 1, modifiedAt: 1 } }, { playback: false });
    await engine.run(); assert.equal(engine.cache.records.size, 0); engine.close();
  });

  const serverSource = await fs.readFile(new URL('../server.mjs', import.meta.url), 'utf8');
  const tree = ts.createSourceFile('server.mjs', serverSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const snippets = new Map();
  const visit = node => {
    if (ts.isVariableDeclaration(node) && ['getSessionEpisodeIntroSource', 'getSessionEpisodeIntro', 'recordNativeEpisodeIntro',
      'nativeSourcePathMatches'].includes(node.name.getText(tree))) snippets.set(node.name.getText(tree), node.initializer.getText(tree));
    ts.forEachChild(node, visit);
  };
  visit(tree);
  await test('actual native backend path/session/context guards reject stale or switched snapshots without probing', () => {
    const session = { url: 'https://fixture.invalid/source-v1', metadata: { subtitleContextKey: 'show:12:0:1', filesize: 1 }, stats: {} };
    const engine = new EpisodeIntroEngine();
    const sandbox = { path, PORT: 3210, Date, Number, Array, JSON, URL, introEpisodeContext, introSourceKey, subtitleContextKey,
      isPotentialPhysicalPath, readIntroFileVersion, sameIntroFileVersion,
      streamSessions: new Map([['fixture', session]]), mediaInfoCache: new Map(), episodeIntroEngine: engine };
    sandbox.introPhysicalSources = { get: () => ({ status: 'pending' }) };
    vm.createContext(sandbox);
    for (const name of ['nativeSourcePathMatches', 'getSessionEpisodeIntroSource', 'getSessionEpisodeIntro', 'recordNativeEpisodeIntro'])
      vm.runInContext(`globalThis.${name} = ${snippets.get(name)}`, sandbox);
    const snapshot = { active: true, pathStable: true, observedAt: Date.now(),
      mediaPath: 'http://127.0.0.1:3210/api/real-debrid/stream/fixture?transport=cache', duration: 1200,
      chapters: [{ time: 0, title: 'Intro' }, { time: 50, title: 'Episode' }] };
    const result = sandbox.recordNativeEpisodeIntro('fixture', snapshot);
    assert.equal(result.status, 'ready'); const key = result.sourceKey;
    assert.equal(sandbox.recordNativeEpisodeIntro('fixture', snapshot,
      { type: 'show', tmdbId: 12, seasonNumber: 0, episodeNumber: 1 }).status, 'ready');
    assert.equal(sandbox.recordNativeEpisodeIntro('fixture', snapshot,
      { type: 'show', tmdbId: 12, seasonNumber: 1, episodeNumber: 1 }).intro, null);
    const remoteUrl = session.url;
    session.url = path.join(directory, 'unknown-drive.wav');
    sandbox.readIntroFileVersion = () => { assert.fail('Unknown drive must never reach synchronous stat'); };
    assert.equal(sandbox.getSessionEpisodeIntroSource('fixture', session).sourceKey, '');
    session.url = remoteUrl; sandbox.readIntroFileVersion = readIntroFileVersion;
    for (const delta of [{ pathStable: false }, { observedAt: Date.now() - 20_000 }, { active: false },
      { mediaPath: 'https://fixture.invalid/source-v1' }, { mediaPath: snapshot.mediaPath + '&extra=1' }])
      assert.equal(sandbox.recordNativeEpisodeIntro('fixture', { ...snapshot, ...delta }).intro, null);
    session.url = 'https://fixture.invalid/source-v2';
    const next = sandbox.getSessionEpisodeIntro('fixture', session);
    assert.notEqual(next.sourceKey, key); assert.equal(next.intro, null);
    assert.equal(sandbox.recordNativeEpisodeIntro('fixture', { ...snapshot, observedAt: Date.now() }).intro, null);
    session.metadata.subtitleContextKey = 'movie:12';
    assert.equal(sandbox.getSessionEpisodeIntro('fixture', session).intro, null); engine.close();
  });
  await test('intro route only reads cached session metadata and stream requests hold the idle lease', () => {
    const route = serverSource.slice(serverSource.indexOf('app.get("/api/real-debrid/intro/'), serverSource.indexOf('\napp.post(', serverSource.indexOf('app.get("/api/real-debrid/intro/')));
    assert.ok(route.includes('getSessionEpisodeIntro(sessionId, session)'));
    assert.ok(!/probe|fetch|refreshStream|warmStream/.test(route));
    assert.ok(serverSource.includes('episodeIntroEngine.holdPlayback()'));
    assert.ok(serverSource.includes('recordNativeEpisodeIntro,'));
    assert.ok(serverSource.includes('const touchEpisodeIntroPlayback = () => episodeIntroEngine.touchPlayback();'));
    assert.ok(serverSource.includes('touchEpisodeIntroPlayback,'));
  });

  const binary = await findChromaprintBinary(['ffmpeg', path.resolve('node_modules/ffmpeg-static/ffmpeg.exe')]);
  if (!binary) console.log('SKIP real Chromaprint smoke: no capable existing binary');
  else {
    const sampleRate = 11025, totalSamples = sampleRate * 120, themeSamples = 400 * 1365;
    const audioFile = async (number, themeAt) => {
      const buffer = Buffer.alloc(44 + totalSamples * 2);
      buffer.write('RIFF'); buffer.writeUInt32LE(buffer.length - 8, 4); buffer.write('WAVEfmt ', 8);
      buffer.writeUInt32LE(16, 16); buffer.writeUInt16LE(1, 20); buffer.writeUInt16LE(1, 22);
      buffer.writeUInt32LE(sampleRate, 24); buffer.writeUInt32LE(sampleRate * 2, 28);
      buffer.writeUInt16LE(2, 32); buffer.writeUInt16LE(16, 34); buffer.write('data', 36); buffer.writeUInt32LE(totalSamples * 2, 40);
      const at = themeAt * 1365;
      for (let index = 0; index < totalSamples; index++) {
        const common = index >= at && index < at + themeSamples;
        const position = common ? index - at : index, seed = common ? 7 : number * 23;
        const block = Math.floor(position / 2756), note = (block * (seed + 13) + Math.floor(block / 7) * 11) % 43;
        const frequency = 110 * 2 ** (note / 12), t = position / sampleRate;
        const value = Math.sin(2 * Math.PI * frequency * t) * 0.33 + Math.sin(2 * Math.PI * frequency * 1.5 * t) * 0.24
          + Math.sin(2 * Math.PI * frequency * 2.003 * t) * 0.16;
        buffer.writeInt16LE(Math.round(value * 24000), 44 + index * 2);
      }
      const file = path.join(directory, `episode-${number}.wav`); await fs.writeFile(file, buffer); return file;
    };
    const files = await Promise.all([audioFile(1, 100), audioFile(2, 200), audioFile(3, 300)]);
    await test('existing capable FFmpeg extracts real raw Chromaprint fingerprints from synthetic local WAVs', async () => {
      const frames = [];
      for (const file of files) frames.push(await extractIntroFingerprint(file, { binary, fileVersion: readIntroFileVersion(file) }));
      assert.ok(frames.every(value => value?.length > 900));
      const intro = findFingerprintConsensus(record(1, frames[0]), [record(2, frames[1]), record(3, frames[2])]);
      assert.ok(intro, 'Actual repeated theme must produce three-episode consensus');
      const trueStart = 100 * FINGERPRINT_STEP, trueEnd = trueStart + themeSamples / sampleRate;
      assert.ok(intro.start >= trueStart && intro.start < trueStart + 6, JSON.stringify(intro));
      assert.ok(intro.end <= trueEnd && intro.end > trueEnd - 6, JSON.stringify(intro));
      console.log(`  Real fingerprint interval ${intro.start}..${intro.end}, known theme ${trueStart.toFixed(3)}..${trueEnd.toFixed(3)}`);
    });
    await test('extractor rejects changed version and enforces abort/output/time caps', async () => {
      const file = files[0], version = readIntroFileVersion(file);
      assert.equal(await extractIntroFingerprint(file, { binary, fileVersion: { ...version, modifiedAt: version.modifiedAt - 1 } }), null);
      const controller = new AbortController(); controller.abort();
      await assert.rejects(extractIntroFingerprint(file, { binary, fileVersion: version, signal: controller.signal }), { name: 'AbortError' });
      await assert.rejects(extractIntroFingerprint(file, { binary, fileVersion: version, maximum: 4 }));
      await assert.rejects(extractIntroFingerprint(file, { binary, fileVersion: version, timeoutMs: 1 }));
    });
  }
  console.log(`Episode intro: ${checks} targeted groups passed.`);
} finally {
  // Only our freshly-created test directory is removed. No application cache.
  assert.ok(path.resolve(directory).startsWith(fixtureRoot + path.sep));
  await fs.rm(directory, { recursive: true, force: true });
}
