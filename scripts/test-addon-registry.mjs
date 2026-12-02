import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { AddonRegistry } from '../addon-registry.mjs';

const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'sali-addon-test-'));
const manifest = (overrides = {}) => ({ id: 'org.fixture.stream', name: 'Fixture', version: '1.0.0', resources: ['stream'], types: ['movie', 'series'], ...overrides });
const movie = (overrides = {}) => ({ type: 'movie', imdbId: 'tt1234567', tmdbId: 123, mediaKey: 'tmdb-movie-123', ...overrides });
const episode = (overrides = {}) => ({ type: 'show', imdbId: 'tt7654321', tmdbId: 456, mediaKey: 'tmdb-tv-456', seasonNumber: 0, episodeNumber: 1, ...overrides });
const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));
let sequence = 0;

function mockTransport(route) {
  const calls = [], responses = [];
  let active = 0, maximum = 0;
  const request = (url, options, callback) => {
    const req = new EventEmitter();
    let counted = false, response;
    const release = () => { if (counted) { counted = false; active--; } };
    req.destroyed = false;
    req.destroy = () => { req.destroyed = true; response?.destroy(); release(); };
    req.end = () => {
      counted = true; maximum = Math.max(maximum, ++active);
      const call = { url: new URL(url), options, pinned: null };
      options.lookup(url.hostname, {}, (error, address, family) => { assert.ifError(error); call.pinned = { address, family }; });
      calls.push(call);
      Promise.resolve().then(() => route(call.url, call, calls.length)).then(async descriptor => {
        if (descriptor?.delay) await wait(descriptor.delay);
        if (req.destroyed || descriptor?.hang) return;
        if (descriptor?.error) { release(); req.emit('error', new Error(descriptor.error)); return; }
        const body = descriptor?.chunks || [Buffer.from(typeof descriptor?.body === 'string' ? descriptor.body : JSON.stringify(descriptor?.body ?? {}))];
        response = descriptor?.open ? new Readable({ read() {} }) : Readable.from(body, { objectMode: false });
        response.statusCode = descriptor?.status ?? 200;
        response.headers = descriptor?.headers || {};
        response.once('close', release);
        response.once('end', release);
        responses.push(response);
        callback(response);
        descriptor?.afterHeaders?.(response);
      }).catch(error => { release(); req.emit('error', error); });
    };
    return req;
  };
  return { request, calls, responses, get maximum() { return maximum; }, get active() { return active; } };
}

function fixture(route, options = {}) {
  const transport = mockTransport(route);
  const registry = new AddonRegistry({ filePath: path.join(directory, `${sequence++}.json`), request: transport.request,
    dnsLookup: async () => [{ address: '93.184.216.34', family: 4 }], timeoutMs: 120, mediaTimeoutMs: 120, ...options });
  return { registry, transport };
}

async function test(name, run) {
  await run();
  console.log(`PASS ${name}`);
}

try {
  await test('media timeout defaults to 30 seconds with independent bounded JSON deadline', async () => {
    for (const [value, expectedJson, expectedMedia] of [[undefined, 6000, 30000], [NaN, 6000, 30000],
      [Infinity, 6000, 30000], [1, 10, 10], [45000, 6000, 30000], [250, 250, 250]]) {
      const { registry } = fixture(() => ({ body: manifest() }), { timeoutMs: value, mediaTimeoutMs: value });
      assert.equal(registry.timeoutMs, expectedJson);
      assert.equal(registry.mediaTimeoutMs, expectedMedia);
    }
  });

  await test('CRUD/restart, URL normalization, private persistence and safe records', async () => {
    const { registry, transport } = fixture(url => ({ body: manifest({ name: 'secret-configuration Fixture' }) }));
    const added = await registry.add('stremio://fixture.example/secret-configuration');
    assert.equal(transport.calls[0].url.href, 'https://fixture.example/secret-configuration/manifest.json');
    assert.equal(added.name, '[gizli] Fixture');
    assert.equal(added.host, 'fixture.example');
    assert.ok(!JSON.stringify(added).includes('secret-configuration'));
    assert.ok(!JSON.stringify(registry.list()).includes('manifestUrl'));
    assert.equal((await registry.add('https://fixture.example/secret-configuration/manifest.json')).id, added.id);
    assert.equal((await registry.add('https://fixture.example/secret-configuration/manifest.json/')).id, added.id);
    assert.equal(registry.list().length, 1);
    await registry.update(added.id, { enabled: false });
    const restored = new AddonRegistry({ filePath: registry.filePath });
    assert.equal(restored.list()[0].enabled, false);
    await assert.rejects(registry.update(added.id, { enabled: true, name: 'injected' }), { code: 'INVALID_UPDATE' });
    assert.equal((await registry.remove(added.id)).removed, true);
    assert.equal(registry.list().length, 0);
    assert.equal(new AddonRegistry({ filePath: registry.filePath }).list().length, 0);
    if (process.platform !== 'win32') assert.equal((await fs.stat(registry.filePath)).mode & 0o777, 0o600);
  });

  await test('manifest rejects malformed/unsupported fields and prefixes', async () => {
    const cases = [null, {}, manifest({ id: '' }), manifest({ version: 'unknown' }), manifest({ resources: ['catalog'] }),
      manifest({ types: ['other'] }), manifest({ types: [1, 'movie'] }), manifest({ idPrefixes: [5] }),
      manifest({ resources: [{ name: 'stream', types: 'movie' }] }), manifest({ resources: [{ name: 'stream', idPrefixes: [''] }] }),
      manifest({ types: ['movie'], resources: [{ name: 'stream', types: ['series'] }] })];
    for (const body of cases) {
      const { registry } = fixture(() => ({ body }));
      await assert.rejects(registry.add('https://fixture.example'), error => ['INVALID_MANIFEST', 'UNSUPPORTED_MANIFEST'].includes(error.code));
      assert.equal(registry.list().length, 0);
    }
    const prerelease = fixture(() => ({ body: manifest({ version: '1.0.0-beta.1+build.2' }) }));
    assert.equal((await prerelease.registry.add('https://fixture.example')).version, '1.0.0-beta.1+build.2');
    const leadingZero = fixture(() => ({ body: manifest({ version: '1.0.0-beta.01' }) }));
    await assert.rejects(leadingZero.registry.add('https://fixture.example'), { code: 'INVALID_MANIFEST' });
  });

  await test('exact movie/episode resource identity, specials season zero, no title guessing', async () => {
    const { registry, transport } = fixture(url => ({ body: url.pathname.endsWith('manifest.json') ? manifest() : { streams: [] } }));
    await registry.add('https://fixture.example/config?token=fixture-secret');
    await registry.search(movie());
    await registry.search(episode());
    assert.equal(transport.calls[1].url.pathname, '/config/stream/movie/tt1234567.json');
    assert.equal(transport.calls[2].url.pathname, '/config/stream/series/tt7654321:0:1.json');
    assert.equal(transport.calls[2].url.searchParams.get('token'), 'fixture-secret');
    const before = transport.calls.length;
    for (const query of [movie({ imdbId: undefined, title: 'Fixture' }), movie({ imdbId: 'ttbad' }), episode({ seasonNumber: '' }), episode({ episodeNumber: 0 }), episode({ episodeNumber: undefined })]) {
      const result = await registry.search(query);
      assert.equal(result.suggestions.length, 0);
      assert.ok(result.providers[0].error);
    }
    assert.equal(transport.calls.length, before);
  });

  await test('subtitle metadata stays reported, private and bound to exact movie/special episode handles', async () => {
    const report = { status: 'reported', evidence: 'provider-metadata', forcedOnly: true };
    const { registry, transport } = fixture(url => ({ body: url.pathname.endsWith('manifest.json') ? manifest()
      : url.pathname.includes('/movie/') ? { streams: [
        { infoHash: 'a'.repeat(40), fileIdx: 0, behaviorHints: { filename: 'Generic.mkv' },
          streamData: { parsedFile: { subtitleTracks: [{ lang: 'tur', forced: true }], mediaInfoQuality: 'probe', private: 'must-not-leak' } },
          embeddedTurkishSubtitle: { status: 'verified', evidence: 'media-info' } },
        { infoHash: 'b'.repeat(40), title: 'ꜱᴜʙ(ᴛʀ · ᴇɴ)', behaviorHints: { filename: 'Label.mkv' } },
        { infoHash: 'c'.repeat(40), behaviorHints: { filename: 'SUB(TR).mkv' },
          subtitles: [{ lang: 'tr', url: 'https://fixture.example/secret.srt' }], embeddedTurkishSubtitle: { status: 'verified', evidence: 'media-info' } }
      ] } : { streams: [{ url: 'https://video.fixture/episode.mkv', title: 'SUB(TR)', behaviorHints: { filename: 'Special.mkv' },
        ...(url.pathname.includes(':0:1.json') ? { streamData: { parsedFile: { subtitles: ['tr', 'en'] } } } : { title: 'SUB(EN) AUDIO(TR)' }) }] } }));
    await registry.add('https://fixture.example');
    const film = await registry.search(movie());
    assert.deepEqual(film.suggestions[0].embeddedTurkishSubtitle, report);
    assert.deepEqual(film.suggestions[1].embeddedTurkishSubtitle, { status: 'reported', evidence: 'provider-label' });
    assert.equal(film.suggestions[2].embeddedTurkishSubtitle, undefined);
    assert.ok(!JSON.stringify(film).includes('must-not-leak'));
    assert.ok(!JSON.stringify(film).includes('secret.srt'));
    const resolvedFilm = await registry.resolve(film.suggestions[0].sourceLink, movie());
    assert.equal(resolvedFilm.fileIdx, 0); assert.deepEqual(resolvedFilm.embeddedTurkishSubtitle, report);
    const special = await registry.search(episode());
    assert.deepEqual(special.suggestions[0].embeddedTurkishSubtitle, { status: 'reported', evidence: 'provider-metadata' });
    assert.deepEqual((await registry.resolve(special.suggestions[0].sourceLink, episode())).embeddedTurkishSubtitle,
      special.suggestions[0].embeddedTurkishSubtitle);
    await assert.rejects(registry.resolve(special.suggestions[0].sourceLink, episode({ episodeNumber: 2 })), { code: 'CONTEXT_MISMATCH' });
    const next = await registry.search(episode({ episodeNumber: 2 }));
    assert.equal(next.suggestions[0].embeddedTurkishSubtitle, undefined);
    const before = transport.calls.length;
    assert.deepEqual((await registry.search(movie())).suggestions[0].embeddedTurkishSubtitle, report);
    assert.equal(transport.calls.length, before);
  });

  await test('subtitle identities survive new handles but keep exact URL, full file, provider and episode boundaries', async () => {
    let time = 1000, signature = 'a', tail = 'A', size = 117 * 1024 ** 3;
    const fullName = 'Complete.filename.'.repeat(20);
    const route = url => ({ body: url.pathname.endsWith('manifest.json') ? manifest() : { streams: [{
      url: `https://video.fixture/selected?token=${signature}`, behaviorHints: { filename: `${fullName}${tail}.mkv`, videoSize: size }
    }] } });
    const { registry, transport } = fixture(route, { now: () => time, cacheTtlMs: 10 });
    const addon = await registry.add('https://fixture.example/configured-private-path');
    const first = (await registry.search(movie())).suggestions[0];
    const identity = registry.subtitleIdentity(first.sourceLink, movie());
    assert.ok(/^[a-f0-9]{64}$/.test(identity.exactKey)); assert.ok(/^[a-f0-9]{64}$/.test(identity.historyKey));
    assert.ok(first.filename.length <= 180); assert.equal(first.embeddedTurkishSubtitle, undefined);
    assert.equal(JSON.stringify(first).includes('configured-private-path'), false);
    const before = transport.calls.length;
    assert.equal(registry.subtitleIdentity(first.sourceLink, movie({ tmdbId: 456, mediaKey: 'tmdb-movie-456' })), undefined);
    assert.equal(registry.subtitleIdentity('addon:invalid', movie()), undefined); assert.equal(transport.calls.length, before);
    time += 20; const second = (await registry.search(movie())).suggestions[0];
    assert.notEqual(second.sourceLink, first.sourceLink); assert.deepEqual(registry.subtitleIdentity(second.sourceLink, movie()), identity);
    signature = 'b'; time += 20;
    const renewed = (await registry.search(movie())).suggestions[0], renewedIdentity = registry.subtitleIdentity(renewed.sourceLink, movie());
    assert.notEqual(renewedIdentity.exactKey, identity.exactKey); assert.equal(renewedIdentity.historyKey, identity.historyKey);
    assert.deepEqual((await registry.resolve(renewed.sourceLink, movie())).subtitleIdentity, renewedIdentity);
    time += 20; const special = (await registry.search(episode())).suggestions[0];
    assert.notEqual(registry.subtitleIdentity(special.sourceLink, episode()).historyKey, identity.historyKey);
    tail = 'B'; time += 20; const differentFile = (await registry.search(movie())).suggestions[0];
    assert.equal(differentFile.filename, first.filename, 'display truncation must not define file history identity');
    assert.notEqual(registry.subtitleIdentity(differentFile.sourceLink, movie()).historyKey, identity.historyKey);
    tail = 'A'; size++; time += 20;
    assert.notEqual(registry.subtitleIdentity((await registry.search(movie())).suggestions[0].sourceLink, movie()).historyKey, identity.historyKey);
    size = 0; time += 20;
    assert.equal(registry.subtitleIdentity((await registry.search(movie())).suggestions[0].sourceLink, movie()).historyKey, undefined);
    await registry.update(addon.id, { enabled: false }); assert.equal(registry.subtitleIdentity(first.sourceLink, movie()), undefined);
    size = 117 * 1024 ** 3; signature = 'a';
    const other = fixture(route); await other.registry.add('https://fixture.example/configured-private-path');
    assert.notEqual(other.registry.subtitleIdentity((await other.registry.search(movie())).suggestions[0].sourceLink, movie()).historyKey, identity.historyKey);
    assert.ok(transport.calls.every(call => call.options.headers['User-Agent'] === 'SaliCinema-Addon/1'));
  });

  await test('string resource inherits top-level prefixes; object resource uses its own prefixes', async () => {
    for (const definition of [{ idPrefixes: ['tmdb:'] }, { resources: [{ name: 'stream', types: ['movie'], idPrefixes: ['tmdb:'] }] }]) {
      const { registry, transport } = fixture(url => ({ body: url.pathname.endsWith('manifest.json') ? manifest(definition) : { streams: [] } }));
      await registry.add('https://fixture.example');
      assert.equal((await registry.search(movie())).providers[0].status, 'unsupported');
      assert.equal(transport.calls.length, 1);
      const restarted = new AddonRegistry({ filePath: registry.filePath, request: transport.request, dnsLookup: registry.dnsLookup });
      assert.equal((await restarted.search(movie())).providers[0].status, 'unsupported');
      assert.equal(transport.calls.length, 1);
    }
    const { registry } = fixture(url => ({ body: url.pathname.endsWith('manifest.json') ? manifest({ idPrefixes: ['tmdb:'], resources: [{ name: 'stream', types: ['movie'] }] }) : { streams: [] } }));
    await registry.add('https://fixture.example');
    assert.equal((await registry.search(movie())).providers[0].status, 'empty');
  });

  await test('HTTPS/torrent normalization, fileIdx zero, dedup and unsupported formats', async () => {
    const hash = 'a'.repeat(40);
    const streams = [
      { url: 'https://video.example/play?token=stream-secret', behaviorHints: { filename: 'Film.1080p.mkv', videoSize: 1234 } },
      { url: 'https://video.example/play?token=stream-secret' },
      { infoHash: hash, fileIdx: 0, name: 'Film.4K.mkv' }, { infoHash: hash, fileIdx: 0 }, { infoHash: hash, fileIdx: 1 },
      { externalUrl: 'https://external.example' }, { ytId: 'video' }, { nzbUrl: 'https://nzb.example' },
      { url: 'https://video.example/custom', behaviorHints: { proxyHeaders: { request: { Authorization: 'hidden' } } } },
      { url: 'http://video.example/plain' }, { url: 'https://user:password@video.example/private' },
      { url: 'https://127.0.0.1/private' }, { infoHash: hash, fileIdx: -1 }, { infoHash: 'bad' },
    ];
    const { registry } = fixture(url => ({ body: url.pathname.endsWith('manifest.json') ? manifest() : { streams } }));
    await registry.add('https://fixture.example');
    const result = await registry.search(movie());
    assert.equal(result.suggestions.length, 3);
    assert.ok(result.suggestions.every(source => /^addon:[a-f0-9]{32}$/.test(source.sourceLink)));
    assert.ok(!JSON.stringify(result).includes('stream-secret'));
    assert.ok(!JSON.stringify(result).includes('https://'));
    assert.equal(result.suggestions[0].filesize, 1234);
    const torrent = await registry.resolve(result.suggestions[1].sourceLink, movie());
    assert.equal(torrent.kind, 'torrent'); assert.equal(torrent.fileIdx, 0); assert.equal(torrent.infoHash, hash);
    const direct = await registry.resolve(result.suggestions[0].sourceLink, movie());
    assert.equal(direct.kind, 'url'); assert.equal(direct.url, streams[0].url);
    assert.deepEqual(result.providers[0].unsupported, { externalUrl: 1, ytId: 1, nzb: 1, proxyHeaders: 1, playlists: 0, invalid: 5 });
    assert.equal(result.suggestions[1].sourceProfile, undefined);
    const duplicatePrefix = fixture(url => ({ body: url.pathname.endsWith('manifest.json') ? manifest() : { streams: [
      ...Array.from({ length: 25 }, () => ({ infoHash: hash, fileIdx: 0 })), { infoHash: hash, fileIdx: 1 }, { url: 'https://nzb.example/content.nzb' },
    ] } }));
    await duplicatePrefix.registry.add('https://fixture.example');
    const afterDuplicates = await duplicatePrefix.registry.search(movie());
    assert.equal(afterDuplicates.suggestions.length, 2); assert.equal(afterDuplicates.providers[0].unsupported.nzb, 1);
  });

  await test('opaque handles reject changed media/binding/episode, disabled, removed and expired source', async () => {
    let time = 100;
    const { registry } = fixture(url => ({ body: url.pathname.endsWith('manifest.json') ? manifest() : { streams: [{ infoHash: 'b'.repeat(40), fileIdx: 0 }] } }), { now: () => time, handleTtlMs: 100 });
    const addon = await registry.add('https://fixture.example');
    const result = await registry.search(episode());
    const handle = result.suggestions[0].sourceLink;
    for (const query of [episode({ episodeNumber: 2 }), episode({ seasonNumber: 1 }), episode({ tmdbId: 999 }), episode({ mediaKey: 'different' }), movie()])
      await assert.rejects(registry.resolve(handle, query), { code: 'CONTEXT_MISMATCH' });
    time += 101;
    await assert.rejects(registry.resolve(handle, episode()), { code: 'STALE_HANDLE' });
    const fresh = (await registry.search(episode())).suggestions[0].sourceLink;
    await registry.update(addon.id, { enabled: false });
    await assert.rejects(registry.resolve(fresh, episode()), { code: 'STALE_HANDLE' });
    assert.equal((await registry.search(episode())).suggestions.length, 0);
    await registry.update(addon.id, { enabled: true });
    const enabled = (await registry.search(episode())).suggestions[0].sourceLink;
    await registry.remove(addon.id);
    await assert.rejects(registry.resolve(enabled, episode()), { code: 'STALE_HANDLE' });
  });

  await test('SSRF blocks local/private/reserved IPv4+IPv6, mixed DNS and credential URLs', async () => {
    const invalid = ['http://fixture.example', 'https://user:secret@fixture.example', 'https://localhost', 'https://box.local',
      'https://127.0.0.1', 'https://10.1.2.3', 'https://100.64.1.1', 'https://169.254.169.254', 'https://172.16.1.1',
      'https://192.168.0.1', 'https://192.0.2.1', 'https://198.18.0.1', 'https://224.0.0.1', 'https://[::1]',
      'https://[::ffff:127.0.0.1]', 'https://[fc00::1]', 'https://[fe80::1]', 'https://[2001:db8::1]', 'https://[2001:1ff::1]', 'https://[2002:7f00:1::1]', 'https://[3ffe::1]'];
    const { registry, transport } = fixture(() => ({ body: manifest() }));
    for (const url of invalid) await assert.rejects(registry.add(url), error => ['INVALID_URL', 'UNSAFE_ADDRESS'].includes(error.code));
    assert.equal(transport.calls.length, 0);
    const mixed = fixture(() => ({ body: manifest() }), { dnsLookup: async () => [{ address: '93.184.216.34', family: 4 }, { address: '127.0.0.1', family: 4 }] });
    await assert.rejects(mixed.registry.add('https://fixture.example'), { code: 'UNSAFE_ADDRESS' });
    assert.equal(mixed.transport.calls.length, 0);
    const ipv6 = fixture(() => ({ body: manifest() }), { dnsLookup: async () => [{ address: '2606:4700:4700::1111', family: 6 }] });
    await ipv6.registry.add('https://fixture.example');
    assert.deepEqual(ipv6.transport.calls[0].pinned, { address: '2606:4700:4700::1111', family: 6 });
  });

  await test('redirect revalidation, cap, pinned lookup and DNS rebinding defense', async () => {
    let lookups = 0;
    const { registry, transport } = fixture(url => url.hostname === 'fixture.example'
      ? { status: 302, headers: { location: 'https://redirect.example/manifest.json' }, open: true }
      : { body: manifest() }, { dnsLookup: async hostname => { lookups++; return [{ address: hostname === 'fixture.example' ? '93.184.216.34' : '1.1.1.1', family: 4 }]; } });
    await registry.add('https://fixture.example');
    assert.equal(lookups, 2); assert.equal(transport.calls[0].pinned.address, '93.184.216.34');
    assert.equal(transport.calls[1].pinned.address, '1.1.1.1'); assert.equal(transport.responses[0].destroyed, true);
    let bound = false;
    transport.calls[0].options.lookup('fixture.example', { all: true }, (error, addresses) => { assert.ifError(error); bound = true; assert.deepEqual(addresses, [{ address: '93.184.216.34', family: 4 }]); });
    assert.equal(bound, true); assert.equal(lookups, 2); assert.equal(transport.calls[0].options.agent, false);
    for (const location of ['https://127.0.0.1/private', 'http://public.example/plain', 'https://user:secret@public.example/private']) {
      const unsafe = fixture(() => ({ status: 302, headers: { location } }));
      await assert.rejects(unsafe.registry.add('https://fixture.example'), { code: 'UNSAFE_REDIRECT' });
      assert.equal(unsafe.transport.calls.length, 1);
    }
    const rebound = fixture(() => ({ status: 302, headers: { location: 'https://redirect.example/manifest.json' } }), { dnsLookup: async hostname => [{ address: hostname === 'fixture.example' ? '93.184.216.34' : '10.0.0.1', family: 4 }] });
    await assert.rejects(rebound.registry.add('https://fixture.example'), { code: 'UNSAFE_ADDRESS' });
    assert.equal(rebound.transport.calls.length, 1);
    const loop = fixture(() => ({ status: 302, headers: { location: '/manifest.json' } }));
    await assert.rejects(loop.registry.add('https://fixture.example'), { code: 'REDIRECT_LIMIT' });
    assert.equal(loop.transport.calls.length, 4);
    const cdnManifest = fixture(url => url.pathname === '/config/manifest.json'
      ? { status: 302, headers: { location: 'https://cdn.example/static/config.json' } }
      : { body: url.pathname === '/static/config.json' ? manifest() : { streams: [] } });
    await cdnManifest.registry.add('https://fixture.example/config');
    await cdnManifest.registry.search(movie());
    assert.equal(cdnManifest.transport.calls.at(-1).url.href, 'https://fixture.example/config/stream/movie/tt1234567.json');
  });

  await test('response size cap, JSON parsing, HTTP errors and safe diagnostics', async () => {
    for (const descriptor of [{ headers: { 'content-length': String(2 * 1024 * 1024 + 1) }, body: '{}' },
      { chunks: [Buffer.alloc(1024 * 1024), Buffer.alloc(1024 * 1024 + 1)] }]) {
      const { registry } = fixture(() => descriptor);
      await assert.rejects(registry.add('https://fixture.example'), { code: 'RESPONSE_TOO_LARGE' });
    }
    for (const [descriptor, code] of [[{ body: 'bad json' }, 'INVALID_JSON'], [{ status: 401 }, 'HTTP_ERROR'],
      [{ headers: { 'content-encoding': 'gzip' }, body: '{}' }, 'UNSUPPORTED_ENCODING'], [{ error: 'secret-raw-upstream-error' }, 'NETWORK_ERROR']]) {
      const { registry } = fixture(() => descriptor);
      await assert.rejects(registry.add('https://fixture.example/token-secret'), error => error.code === code && !error.message.includes('secret'));
    }
  });

  await test('timeout/cancel do not poison cache; cancellation reaches hung DNS and requests', async () => {
    let hanging = true;
    const { registry, transport } = fixture(url => url.pathname.endsWith('manifest.json') ? { body: manifest() }
      : hanging ? { hang: true } : { body: { streams: [{ infoHash: 'c'.repeat(40) }] } }, { timeoutMs: 30 });
    await registry.add('https://fixture.example');
    assert.equal((await registry.search(movie())).providers[0].status, 'timeout');
    assert.equal(registry.cache.size, 0); assert.equal(transport.active, 0);
    const controller = new AbortController();
    const pending = registry.search(movie(), { signal: controller.signal });
    setTimeout(() => controller.abort(), 5);
    await assert.rejects(pending, { name: 'AbortError' });
    assert.equal(registry.cache.size, 0); assert.equal(registry.handles.size, 0);
    hanging = false;
    const recovered = await registry.search(movie());
    assert.equal(recovered.suggestions.length, 1);
    const count = transport.calls.length;
    assert.deepEqual(await registry.search(movie()), recovered); assert.equal(transport.calls.length, count);
    const dnsHangs = fixture(() => ({ body: manifest() }), { dnsLookup: () => new Promise(() => {}) });
    const dnsController = new AbortController();
    const dnsPending = dnsHangs.registry.add('https://fixture.example', { signal: dnsController.signal });
    setTimeout(() => dnsController.abort(), 5);
    await assert.rejects(dnsPending, { name: 'AbortError' }); assert.equal(dnsHangs.transport.calls.length, 0);
    const preAborted = new AbortController(); preAborted.abort();
    await assert.rejects(registry.search(movie(), { signal: preAborted.signal }), { name: 'AbortError' });
  });

  await test('bounded global concurrency, provider/total limits, cache and opaque handle LRU/TTL', async () => {
    let time = 1000;
    const { registry, transport } = fixture(url => url.pathname.endsWith('manifest.json') ? { body: manifest({ id: `org.${url.hostname}`, name: url.hostname }) }
      : { delay: 2, body: { streams: Array.from({ length: 25 }, (_, index) => ({ url: `https://video.example/${url.hostname}/${url.pathname.split('/').pop()}/${index}`, name: `File.${index}.mkv` })) } }, { now: () => time });
    for (let index = 0; index < 4; index++) await registry.add(`https://fixture${index}.example`);
    const initial = await registry.search(movie());
    assert.equal(initial.suggestions.length, 60); assert.ok(initial.providers.every(provider => provider.count <= 20));
    const queries = Array.from({ length: 70 }, (_, index) => movie({ imdbId: `tt${2000000 + index}` }));
    for (let index = 0; index < queries.length; index += 3) await Promise.all(queries.slice(index, index + 3).map(query => registry.search(query)));
    assert.ok(transport.maximum <= 3); assert.equal(registry.cache.size, 64); assert.equal(registry.handles.size, 1000);
    await assert.rejects(registry.resolve(initial.suggestions[0].sourceLink, movie()), { code: 'STALE_HANDLE' });
    time += 60001;
    const before = transport.calls.length;
    await registry.search(queries.at(-1));
    assert.ok(transport.calls.length > before); assert.equal(registry.cache.size, 1);
    time += 900001; registry.prune(); assert.equal(registry.handles.size, 0); assert.equal(registry.cache.size, 0);
  });

  await test('batch deadline preserves healthy provider sources and does not cache partial timeouts', async () => {
    const { registry, transport } = fixture(url => url.pathname.endsWith('manifest.json')
      ? { body: manifest({ name: url.hostname }) }
      : url.hostname.startsWith('slow') ? { hang: true } : { body: { streams: [{ infoHash: 'a'.repeat(40), fileIdx: 0 }] } });
    for (const host of ['healthy.example', 'slow1.example', 'slow2.example', 'healthy2.example']) await registry.add(`https://${host}`);
    const result = await registry.search(movie(), { timeoutMs: 30 });
    assert.equal(result.suggestions.length, 1);
    assert.equal(result.providers.filter(provider => provider.status === 'timeout').length, 2);
    assert.equal(registry.cache.size, 0, 'partial timeout results must remain retryable');
    assert.equal(transport.active, 0, 'deadline destroys stalled requests');
    assert.ok(result.providers.some(provider => provider.name === 'healthy2.example' && provider.status === 'ready'));
    const cancellation = new AbortController();
    const pending = registry.search(movie(), { signal: cancellation.signal });
    setTimeout(() => cancellation.abort(), 5);
    await assert.rejects(pending, { name: 'AbortError' });
  });

  await test('media headers and binary prefix may arrive beyond the JSON deadline', async () => {
    const mp4 = Buffer.alloc(64); mp4.writeUInt32BE(24, 0); mp4.write('ftyp', 4);
    const { registry, transport } = fixture(url => url.pathname.endsWith('manifest.json')
      ? { body: manifest(), delay: 60 }
      : { open: true, delay: 60, afterHeaders: response => setTimeout(() => { response.push(mp4); response.push(null); }, 60) },
    { timeoutMs: 20, mediaTimeoutMs: 250 });
    await assert.rejects(registry.add('https://fixture.example'), { code: 'TIMEOUT' });
    const response = await registry.openDirectMedia('https://video.example/file');
    const chunks = []; for await (const chunk of response) chunks.push(chunk);
    assert.deepEqual(Buffer.concat(chunks), mp4);
    assert.equal(transport.active, 0);
  });

  await test('media relay pins each redirect, forwards safe headers, leaves body open beyond header deadline', async () => {
    const { registry, transport } = fixture(url => url.hostname === 'video.example'
      ? { status: 307, headers: { location: 'https://cdn.example/video' }, open: true }
      : { status: 206, headers: { 'content-type': 'video/mp4', 'content-range': 'bytes 0-99/1000' }, open: true }, { mediaTimeoutMs: 25 });
    const controller = new AbortController();
    const response = await registry.openMedia('https://video.example/signed?token=secret', { headers: { Range: 'bytes=0-99', 'If-Range': '"etag"', 'User-Agent': 'Sali/fixture', Authorization: 'never-forward', Cookie: 'never-forward' }, signal: controller.signal });
    assert.equal(response.statusCode, 206);
    assert.equal(transport.responses[0].destroyed, true);
    assert.equal(transport.calls[1].options.headers.Range, 'bytes=0-99');
    assert.equal(transport.calls[1].options.headers['If-Range'], '"etag"');
    assert.equal(transport.calls[1].options.headers.Authorization, undefined); assert.equal(transport.calls[1].options.headers.Cookie, undefined);
    assert.equal(transport.calls[1].pinned.address, '93.184.216.34');
    await wait(40); assert.equal(response.destroyed, false);
    controller.abort(); assert.equal(response.destroyed, true);
    const privateRedirect = fixture(() => ({ status: 302, headers: { location: 'https://10.1.1.1/video' } }));
    await assert.rejects(privateRedirect.registry.openMedia('https://video.example/file'), { code: 'UNSAFE_REDIRECT' });
    const delayed = fixture(() => ({ hang: true }), { mediaTimeoutMs: 20 });
    await assert.rejects(delayed.registry.openMedia('https://video.example/file'), { code: 'TIMEOUT' });
    await assert.rejects(registry.openMedia('https://video.example/file', { headers: { Range: 'bytes=0-1\r\nCookie: attack' } }), { code: 'INVALID_HEADERS' });
    const abortAtHeaders = new AbortController();
    const cancelledMedia = fixture(() => ({ status: 200, open: true, afterHeaders: () => abortAtHeaders.abort() }));
    await assert.rejects(cancelledMedia.registry.openMedia('https://video.example/file', { signal: abortAtHeaders.signal }), { name: 'AbortError' });
    assert.equal(cancelledMedia.transport.responses[0].destroyed, true);
  });

  await test('direct files accept binary containers and replay exact initial/zero-range bytes', async () => {
    const mp4 = Buffer.alloc(64); mp4.writeUInt32BE(24, 0); mp4.write('ftyp', 4); mp4.write('isom', 8);
    const mkv = Buffer.alloc(64); mkv.writeUInt32BE(0x1a45dfa3, 0);
    const avi = Buffer.alloc(64); avi.write('RIFF', 0); avi.write('AVI ', 8);
    const flv = Buffer.alloc(64); flv.write('FLV', 0); flv[3] = 1; flv[4] = 5; flv.writeUInt32BE(9, 5);
    const ogg = Buffer.alloc(64); ogg.write('OggS', 0);
    const mpeg = Buffer.alloc(64); mpeg.writeUInt32BE(0x000001ba, 0);
    const ts = Buffer.alloc(564); ts[0] = ts[188] = ts[376] = 0x47;
    const m2ts = Buffer.alloc(576); m2ts[4] = m2ts[196] = m2ts[388] = 0x47;
    const collect = async response => { const chunks = []; for await (const chunk of response) chunks.push(chunk); return Buffer.concat(chunks); };
    for (const binary of [mp4, mp4.subarray(0, 16), mkv, avi, flv, ogg, mpeg, ts, m2ts]) {
      const { registry } = fixture(() => ({ chunks: [binary], headers: { 'content-type': 'application/octet-stream' } }));
      assert.deepEqual(await collect(await registry.openDirectMedia('https://video.example/file')), binary);
      assert.deepEqual(await collect(await registry.openDirectMedia('https://video.example/file', { headers: { Range: 'bytes=0-4095' } })), binary);
    }
    const large = Buffer.concat([mp4, Buffer.alloc(256 * 1024, 7)]);
    let sniffReadBytes = 0, sniffDone = false;
    const { registry } = fixture(() => ({ chunks: [large], status: 200, headers: { 'content-length': String(large.length) }, afterHeaders: response => {
      const originalRead = response.read;
      response.read = function(size) {
        const chunk = originalRead.call(this, size);
        if (!sniffDone && chunk) sniffReadBytes += chunk.length;
        return chunk;
      };
    } }));
    const returned = await registry.openDirectMedia('https://video.example/file', { headers: { Range: 'bytes=0-4095' } });
    sniffDone = true; assert.ok(sniffReadBytes > 0 && sniffReadBytes <= 4096);
    assert.equal(returned.readableLength, large.length);
    assert.deepEqual(await collect(returned), large);
    const fragmented = fixture(() => ({ chunks: [mp4.subarray(0, 2), mp4.subarray(2, 8), mp4.subarray(8)] }));
    assert.deepEqual(await collect(await fragmented.registry.openDirectMedia('https://video.example/file')), mp4);
  });

  await test('direct files reject playlist URLs at search and every redirect', async () => {
    const { registry } = fixture(url => ({ body: url.pathname.endsWith('manifest.json') ? manifest() : { streams: [
      { url: 'https://video.example/list.m3u8?token=secret' }, { url: 'https://video.example/list.MPD' },
      { url: 'https://video.example/list.sdp' }, { url: 'https://video.example/list%2em3u8' },
      { infoHash: 'd'.repeat(40), fileIdx: 0 },
    ] } }));
    await registry.add('https://fixture.example');
    const result = await registry.search(movie());
    assert.equal(result.suggestions.length, 1); assert.equal(result.providers[0].unsupported.playlists, 4);
    for (const suffix of ['m3u8', 'mpd', 'sdp', 'm3u', 'ffconcat']) {
      const direct = fixture(() => ({ chunks: [Buffer.alloc(64)] }));
      await assert.rejects(direct.registry.openDirectMedia(`https://video.example/file.${suffix}`), { code: 'UNSUPPORTED_MEDIA' });
      assert.equal(direct.transport.calls.length, 0);
      const redirected = fixture(() => ({ status: 302, headers: { location: `https://cdn.example/list.${suffix}?token=secret` } }));
      await assert.rejects(redirected.registry.openDirectMedia('https://video.example/file'), { code: 'UNSUPPORTED_MEDIA' });
      assert.equal(redirected.transport.calls.length, 1); assert.equal(redirected.transport.responses[0].destroyed, true);
    }
  });

  await test('provider error slates report static auth errors before fetching initial or redirected media', async () => {
    const message = 'Addon sağlayıcısı debrid hesabına erişim iznini reddetti. Eklenti ayarlarını açıp Real-Debrid hesabını yeniden bağla.';
    const query = new URLSearchParams({ title: 'Connection expired',
      body: 'Your debrid account needs reconnecting. Re-open the add-on configuration to sign in again.\n\nRef: permission_denied',
      preset: 'secret-preset', w: '1920', h: '1080', url: 'https://127.0.0.1/private?token=nested-secret',
      ts: 'secret-time', sig: 'secret-signature', format: 'mp4' });
    for (const extension of ['m3u8', 'mp4']) {
      for (const port of ['', ':443']) {
        const slate = `https://slate.elfhosted.com${port}/slate.${extension}?${query}`;
        for (const method of ['openMedia', 'openDirectMedia']) {
          for (const redirected of [false, true]) {
            const { registry, transport } = fixture(() => ({ status: 302, headers: { location: slate }, open: true }));
            await assert.rejects(registry[method](redirected ? 'https://video.example/file?token=source-secret' : slate),
              { code: 'ADDON_AUTH_REQUIRED', status: 422, message });
            assert.equal(transport.calls.length, redirected ? 1 : 0);
            assert.ok(transport.responses.every(response => response.destroyed));
          }
        }
      }
    }
  });

  await test('unknown provider slates use static provider errors without reflecting query data', async () => {
    for (const [title, body] of [['secret-title', 'secret-body'], ['Connection expired', 'Ref: permission_denied_extra'],
      ['Connection expired', 'permission_denied'], ['Other error', 'Ref: permission_denied'], ['', '']]) {
      for (const extension of ['m3u8', 'mp4']) {
        const query = new URLSearchParams({ title, body, url: 'https://127.0.0.1/nested-secret', sig: 'secret-signature' });
        const { registry, transport } = fixture(() => ({ body: 'must not fetch' }));
        await assert.rejects(registry.openDirectMedia(`https://slate.elfhosted.com/slate.${extension}?${query}`), {
          code: 'ADDON_PROVIDER_ERROR', status: 422, message: 'Addon sağlayıcısı bu medya kaynağını şu anda sunamıyor.',
        });
        assert.equal(transport.calls.length, 0);
      }
    }
  });

  await test('provider slate recognition preserves exact host/path/port boundaries and URL validation', async () => {
    const query = new URLSearchParams({ title: 'Connection expired', body: 'Ref: permission_denied' });
    const mp4 = Buffer.alloc(64); mp4.writeUInt32BE(24, 0); mp4.write('ftyp', 4);
    for (const base of ['https://slate.elfhosted.com.evil.example/slate', 'https://other.example/slate',
      'https://slate.elfhosted.com:8443/slate', 'https://slate.elfhosted.com/other/slate',
      'https://slate.elfhosted.com/SLATE', 'https://slate.elfhosted.com/%73late']) {
      const { registry, transport } = fixture(() => ({ chunks: [mp4], headers: { 'content-type': 'video/mp4' } }));
      await assert.rejects(registry.openDirectMedia(`${base}.m3u8?${query}`), { code: 'UNSUPPORTED_MEDIA' });
      assert.equal(transport.calls.length, 0);
      const chunks = []; for await (const chunk of await registry.openDirectMedia(`${base}.mp4?${query}`)) chunks.push(chunk);
      assert.deepEqual(Buffer.concat(chunks), mp4);
      assert.equal(transport.calls.length, 1);
    }
    for (const address of ['http://slate.elfhosted.com/slate.mp4', 'https://user:secret@slate.elfhosted.com/slate.mp4',
      'https://slate.elfhosted.com/slate.mp4#secret']) {
      const { registry, transport } = fixture(() => ({ chunks: [mp4] }));
      await assert.rejects(registry.openDirectMedia(address), { code: 'INVALID_URL' });
      assert.equal(transport.calls.length, 0);
    }
  });

  await test('direct files reject HTML/XML/text MIME and disguised playlist/concat/SDP bodies', async () => {
    const mp4 = Buffer.alloc(64); mp4.writeUInt32BE(24, 0); mp4.write('ftyp', 4);
    for (const mime of ['text/plain', 'text/html', 'application/xml', 'application/dash+xml', 'application/vnd.apple.mpegurl', 'application/x-mpegURL', 'application/sdp', 'application/json']) {
      const { registry, transport } = fixture(() => ({ chunks: [mp4], headers: { 'content-type': mime } }));
      await assert.rejects(registry.openDirectMedia('https://video.example/file'), { code: 'UNSUPPORTED_MEDIA' });
      assert.equal(transport.responses[0].destroyed, true);
    }
    for (const body of ['#EXTM3U\n#EXTINF:5\nhttps://127.0.0.1/private\n', '<MPD><BaseURL>http://127.0.0.1/</BaseURL></MPD>',
      'ffconcat version 1.0\nfile http://127.0.0.1/private\n', 'v=0\no=- 0 0 IN IP4 127.0.0.1\ns=unsafe\n', '<html><body>login required</body></html>', '', 'tiny']) {
      const { registry, transport } = fixture(() => ({ chunks: [Buffer.from(body)], headers: { 'content-type': 'application/octet-stream' } }));
      await assert.rejects(registry.openDirectMedia('https://video.example/opaque?secret=hidden'), error => error.code === 'UNSUPPORTED_MEDIA' && !error.message.includes('hidden'));
      assert.equal(transport.responses[0].destroyed, true);
    }
    const shortBinary = fixture(() => ({ chunks: [mp4.subarray(0, 12)], headers: { 'content-length': '12' } }));
    await assert.rejects(shortBinary.registry.openDirectMedia('https://video.example/file'), { code: 'UNSUPPORTED_MEDIA' });
  });

  await test('direct file sniff bounds slow body, handles cancellation and continuation ranges', async () => {
    const slow = fixture(() => ({ open: true, afterHeaders: response => response.push(Buffer.from('partial')) }), { mediaTimeoutMs: 20 });
    await assert.rejects(slow.registry.openDirectMedia('https://video.example/file'), { code: 'TIMEOUT' });
    assert.equal(slow.transport.responses[0].destroyed, true);
    const cancellation = new AbortController();
    const stalled = fixture(() => ({ open: true }), { mediaTimeoutMs: 100 });
    const pending = stalled.registry.openDirectMedia('https://video.example/file', { signal: cancellation.signal });
    setTimeout(() => cancellation.abort(), 5);
    await assert.rejects(pending, { name: 'AbortError' }); assert.equal(stalled.transport.responses[0].destroyed, true);
    const ranged = fixture(() => ({ status: 206, chunks: [Buffer.from('arbitrary continuation bytes')], headers: { 'content-type': 'video/mp4', 'content-range': 'bytes 500-999/1000' } }));
    const rangeResponse = await ranged.registry.openDirectMedia('https://video.example/file', { headers: { Range: 'bytes=500-999' } });
    let body = ''; for await (const chunk of rangeResponse) body += chunk.toString();
    assert.equal(body, 'arbitrary continuation bytes');
    for (const contentRange of [undefined, 'bytes 0-99/1000', 'bytes 499-998/1000', 'bytes 500-499/1000', 'bytes 500-1001/1000']) {
      const malformed = fixture(() => ({ status: 206, chunks: [Buffer.from('#EXTM3U\nprivate manifest body')], headers: { 'content-type': 'video/mp4', ...(contentRange ? { 'content-range': contentRange } : {}) } }));
      await assert.rejects(malformed.registry.openDirectMedia('https://video.example/file', { headers: { Range: 'bytes=500-999' } }), { code: 'UNSUPPORTED_MEDIA' });
    }
    const leadingZero = fixture(() => ({ status: 206, chunks: [Buffer.from('#EXTM3U\nprivate manifest body')], headers: { 'content-range': 'bytes 0-99/1000' } }));
    await assert.rejects(leadingZero.registry.openDirectMedia('https://video.example/file', { headers: { Range: 'bytes=000-99' } }), { code: 'UNSUPPORTED_MEDIA' });
    const ignoringRange = fixture(() => ({ status: 200, chunks: [Buffer.from('#EXTM3U\nhttps://private.example/list\n')] }));
    await assert.rejects(ignoringRange.registry.openDirectMedia('https://video.example/file', { headers: { Range: 'bytes=500-' } }), { code: 'UNSUPPORTED_MEDIA' });
    const manifestRange = fixture(() => ({ status: 206, chunks: [Buffer.from('range')], headers: { 'content-type': 'application/dash+xml' } }));
    await assert.rejects(manifestRange.registry.openDirectMedia('https://video.example/file', { headers: { Range: 'bytes=500-' } }), { code: 'UNSUPPORTED_MEDIA' });
    const unsatisfied = fixture(() => ({ status: 416, chunks: [] }));
    const unsatisfiedResponse = await unsatisfied.registry.openDirectMedia('https://video.example/file', { headers: { Range: 'bytes=500-' } });
    assert.equal(unsatisfiedResponse.statusCode, 416); unsatisfiedResponse.destroy();
  });

  console.log('Addon registry targeted verification completed. No third-party requests were made.');
} finally {
  await fs.rm(directory, { recursive: true, force: true });
}
