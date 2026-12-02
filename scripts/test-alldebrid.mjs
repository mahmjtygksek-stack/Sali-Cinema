// Offline transport + active backend contracts. Never imports server/config or reads user keys.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { AllDebridClient, flattenAllDebridFiles } from '../alldebrid.mjs';
import * as subtitles from '../source-subtitles.mjs';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const fixtureKey = 'offline-fixture-ad-key';
const magnet = `magnet:?xt=urn:btih:${'a'.repeat(40)}`;
const download = 'https://cdn.example.org/temporary/video.mkv';
const publicLookup = async () => [{ address: '93.184.216.34', family: 4 }];
const reply = data => Response.json({ status: 'success', data });
let checks = 0, groups = 0;
const json = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
const check = (actual, expected, note) => { assert.deepEqual(json(actual), json(expected), note); checks++; };
const okay = (value, note) => { assert.ok(value, note); checks++; };
const rejects = async (operation, code) => {
  await assert.rejects(operation, error => error.code === code || error.status === code); checks++;
};
const throws = (operation, status) => { assert.throws(operation, error => error.status === status); checks++; };
const forbidden = name => () => { throw new Error(`Forbidden ${name}`); };
async function group(name, work) {
  try { await work(); groups++; } catch (error) { error.message = `${name}: ${error.message}`; throw error; }
}
function clientFixture(handler, extra = {}) {
  const calls = [];
  const client = new AllDebridClient({ lookup: publicLookup, sleep: async () => {},
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return handler(new URL(url).pathname, options.body, calls.length, options);
    }, ...extra });
  return { client, calls };
}

await group('Bearer auth, POST form, link unlock, and no remote diagnostics', async () => {
  const { client, calls } = clientFixture(endpoint => {
    check(endpoint, '/v4/link/unlock');
    return reply({ link: download, filename: 'Movie.mkv', filesize: 12345, host: fixtureKey });
  });
  const value = await client.resolve({ link: 'https://host.example.org/file', password: 'fixture-password', token: fixtureKey });
  check(value, { download, filename: 'Movie.mkv', filesize: 12345, host: 'AllDebrid' });
  const { url, options } = calls[0];
  check(options.headers.Authorization, `Bearer ${fixtureKey}`); check(options.method, 'POST'); check(options.redirect, 'error');
  check(options.body.get('link'), 'https://host.example.org/file'); check(options.body.get('password'), 'fixture-password');
  okay(!url.includes(fixtureKey) && !String(options.body).includes(fixtureKey));
  await rejects(() => client.resolve({ link: 'https://host.example.org/file', token: '' }), 'ALLDEBRID_MISSING_TOKEN');
  await rejects(() => client.request('/v4/link/unlock', 'bad\r\nkey'), 'ALLDEBRID_AUTH');
  for (const [code, status] of [['AUTH_BAD_APIKEY', 401], ['AUTH_BLOCKED', 401], ['MUST_BE_PREMIUM', 403],
    ['MAGNET_MUST_BE_PREMIUM', 403], ['LINK_DOWN', 422], ['LINK_HOST_LIMIT_REACHED', 429], ['MAGNET_INVALID_URI', 422]]) {
    const { client: bad } = clientFixture(() => Response.json({ status: 'error', error: { code, message: fixtureKey } }));
    try { await bad.request('/v4/link/unlock', fixtureKey); assert.fail('must reject'); }
    catch (error) { check(error.status, status); okay(!error.message.includes(fixtureKey)); okay(!error.payload); }
  }
});

await group('Delayed links and magnet polling use documented endpoints and preserve remote state', async () => {
  let delayed = 0;
  const slow = clientFixture(endpoint => endpoint === '/v4/link/unlock'
    ? reply({ delayed: 10, filename: 'Movie.mkv', filesize: 10 })
    : reply(++delayed === 1 ? { status: 1 } : { status: 2, link: download }));
  check((await slow.client.resolve({ link: 'https://host.example.org/f', token: fixtureKey })).download, download);
  check(delayed, 2);
  let status = 0;
  const files = [{ n: 'Season 02', e: [{ n: 'readme.nfo', s: 50, l: 'https://alldebrid.com/f/nfo' },
    { n: 'Show.S02E03.mkv', s: 300, l: 'https://alldebrid.com/f/right' },
    { n: 'Show.S02E04.mkv', s: 900, l: 'https://alldebrid.com/f/wrong' }] }];
  const fixture = clientFixture((endpoint, body) => {
    if (endpoint === '/v4/magnet/upload') { check(body.get('magnets[]'), magnet); return reply({ magnets: [{ id: 42, ready: false }] }); }
    if (endpoint === '/v4.1/magnet/status') { check(body.get('id'), '42'); return reply({ magnets: ++status === 1
      ? [{ id: 42, statusCode: 1 }] : { id: 42, statusCode: 4 } }); }
    if (endpoint === '/v4/magnet/files') { check(body.get('id[]'), '42'); return reply({ magnets: [{ id: '42', files }] }); }
    check(endpoint, '/v4/link/unlock'); check(body.get('link'), 'https://alldebrid.com/f/right');
    return reply({ link: download, filename: 'ignored.mkv', filesize: 999 });
  });
  const value = await fixture.client.resolve({ link: magnet, token: fixtureKey, selectFile: items => items.find(item => item.filename.includes('E03')) });
  check(value.filename, 'Season 02/Show.S02E03.mkv'); check(value.filesize, 300); check(value.torrentId, '42');
  check(value.filePath, value.filename);
  okay(fixture.calls.every(call => !/delete|restart|apikey=/.test(call.url)));
  const before = fixture.calls.length;
  files[0].e.reverse();
  const refreshed = await fixture.client.resolve({ link: magnet, token: fixtureKey, torrentId: '42', filePath: value.filePath });
  check(refreshed.filename, value.filename);
  okay(fixture.calls.slice(before).every(call => !call.url.endsWith('/upload')), 'refresh must not add another magnet');
  await rejects(() => fixture.client.resolve({ link: magnet, token: fixtureKey, torrentId: '42', filePath: 'missing.mkv' }), 'ALLDEBRID_MAGNET');
  const pending = clientFixture(endpoint => reply(endpoint.endsWith('/upload') ? { magnets: [{ id: 1 }] } : { magnets: [{ id: 1, statusCode: 1 }] }));
  await rejects(() => pending.client.resolve({ link: magnet, token: fixtureKey }), 'ALLDEBRID_PENDING');
  check(pending.calls.filter(call => call.url.includes('/status')).length, 20);
  const failed = clientFixture(endpoint => reply(endpoint.endsWith('/upload') ? { magnets: [{ id: 1 }] } : { magnets: [{ id: 1, statusCode: 15 }] }));
  await rejects(() => failed.client.resolve({ link: magnet, token: fixtureKey }), 'ALLDEBRID_MAGNET');
  const nestedError = clientFixture(() => reply({ magnets: [{ error: { code: 'MAGNET_INVALID_URI', message: fixtureKey } }] }));
  await rejects(() => nestedError.client.resolve({ link: magnet, token: fixtureKey }), 'ALLDEBRID_MAGNET');
});

await group('Public-only media addresses, bounded JSON, request/total timeout and cancellation', async () => {
  const { client } = clientFixture(() => reply({ link: download }));
  for (const url of ['http://127.0.0.1/a', 'http://2130706433/a', 'https://10.1.2.3/a', 'https://169.254.169.254/a',
    'http://[::1]/a', 'http://[::ffff:127.0.0.1]/a', 'https://private.local/a', 'https://localhost/a',
    'https://100.64.0.1/a', 'https://192.168.0.1/a', 'https://172.31.0.1/a', 'https://198.18.0.1/a', 'https://[2001:db8::1]/a'])
    await rejects(() => client.publicUrl(url), 'ALLDEBRID_UNSAFE_ADDRESS');
  for (const url of ['file:///test', 'ftp://example.org/a', 'https://user:pass@example.org/a', 'https://example.org:8443/a', 'https://example.org/a#secret'])
    await rejects(() => client.publicUrl(url), 'ALLDEBRID_INVALID_URL');
  const mixed = clientFixture(() => reply({}), { lookup: async () => [{ address: '93.184.216.34' }, { address: '127.0.0.1' }] });
  await rejects(() => mixed.client.publicUrl('https://example.org/a'), 'ALLDEBRID_UNSAFE_ADDRESS');
  const unsafeResult = clientFixture(() => reply({ link: 'http://127.0.0.1/secret' }));
  await rejects(() => unsafeResult.client.resolve({ link: 'https://example.org/a', token: fixtureKey }), 'ALLDEBRID_UNSAFE_ADDRESS');
  for (const response of [() => new Response('not JSON'), () => Response.json({ status: 'success' }),
    () => new Response('x'.repeat(2 * 1024 * 1024 + 1))]) {
    const bad = clientFixture(response); await rejects(() => bad.client.request('/v4/link/unlock', fixtureKey), 'ALLDEBRID_INVALID_RESPONSE');
  }
  const rate = clientFixture(() => new Response('', { status: 429 }));
  await rejects(() => rate.client.request('/v4/link/unlock', fixtureKey), 'ALLDEBRID_RATE_LIMIT');
  const timeout = clientFixture(() => new Promise(() => {}), { requestTimeoutMs: 10 });
  await rejects(() => timeout.client.request('/v4/link/unlock', fixtureKey), 'ALLDEBRID_TIMEOUT');
  const total = clientFixture(() => new Promise(() => {}), { requestTimeoutMs: 1000, resolveTimeoutMs: 10 });
  await rejects(() => total.client.resolve({ link: 'https://example.org/a', token: fixtureKey }), 'ALLDEBRID_TIMEOUT');
  const controller = new AbortController();
  const cancelled = clientFixture(() => new Promise(() => {}));
  const waiting = cancelled.client.resolve({ link: 'https://example.org/a', token: fixtureKey, signal: controller.signal });
  setTimeout(() => controller.abort(), 5);
  await rejects(() => waiting, 'ALLDEBRID_CANCELLED');
  const network = clientFixture(() => { throw new Error(fixtureKey); });
  try { await network.client.request('/v4/link/unlock', fixtureKey); assert.fail('must reject'); }
  catch (error) { check(error.code, 'ALLDEBRID_NETWORK'); okay(!error.message.includes(fixtureKey)); }
});

// Load only active helper declarations and route callbacks, preserving the actual
// production contracts without starting a server or touching runtime data.
const source = fs.readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
const tree = ts.createSourceFile('server.mjs', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
const declarations = new Map(), routes = new Map();
function visit(node) {
  if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) declarations.set(node.name.text, node.initializer.getText(tree));
  if (ts.isCallExpression(node) && /^app\.(?:get|post)$/.test(node.expression.getText(tree)) && ts.isStringLiteral(node.arguments[0]))
    routes.set(`${node.expression.name.text} ${node.arguments[0].text}`, node.arguments.at(-1).getText(tree));
  ts.forEachChild(node, visit);
}
visit(tree);
function harness(extra = {}) {
  const context = vm.createContext({ URL, AbortController, Buffer, setTimeout, clearTimeout, createHash, randomUUID, path, ...subtitles,
    process: { env: { REAL_DEBRID_TOKEN: '', ALLDEBRID_API_KEY: '' } }, console: { warn() {} },
    streamSessions: new Map(), sourceBindings: {}, mediaInfoCache: new Map(), durationCache: new Map(), subtitleTrackCache: new Map(),
    audioTrackCache: new Map(), mediaInfoProbePromises: new Map(), subtitlePlaybackHistory: { get() {} },
    probeNativeHttpSource: async () => true, saveSourceBindings() {}, normalizeSearchText: value => String(value || '').toLowerCase(),
    rdFetch: forbidden('rdFetch'), unrestrictLink: forbidden('unrestrictLink'), getTorrentPreparationState: forbidden('RD preparation'),
    resolveCloudMedia: forbidden('RD cloud resolve'), getCloudSuggestions: forbidden('RD cloud suggestions'),
    getPickerCloudSuggestions: forbidden('RD cloud picker'), getLocalLibrarySuggestions: async () => [], getProviderSuggestions: async () => [],
    resolveLocalLibraryMedia: async () => null, isTrustedPlaybackRelayUrl: () => false,
    personalMediaLibrary: { sources: () => [] }, addonRegistry: null, ...extra });
  const load = (...names) => { for (const name of names) {
    assert.ok(declarations.has(name), name); vm.runInContext(`globalThis.${name} = (${declarations.get(name)});`, context);
  } return context; };
  load('getBearerToken', 'getAllDebridToken', 'isMagnet', 'getMagnetInfoHash', 'isVideoFile', 'buildEpisodePatterns', 'hasEpisodePattern', 'sourceEpisodeConflict',
    'getAudioCompatibility', 'getSourcePlaybackProfile', 'compareSourcePreference', 'selectAllDebridFile',
    'getCachedSourceSubtitleState', 'getSessionSourceSubtitleState', 'getLatestSourceSubtitleState', 'getCachedBindingSubtitleEvidence',
    'createStreamSession', 'createStreamPayload', 'resolveAllDebridSource', 'refreshStreamSession',
    'makeMediaKey', 'makeTitleMediaKey', 'sourceBindingId', 'normalizeSourceBindingList', 'uniqueSourceBindings', 'getSourceBindings',
    'rememberSourceBinding', 'sourceBindingSuggestion');
  return { context, load, route: address => vm.runInContext(`(${routes.get(`post ${address}`)})`, context) };
}
class Reply extends EventEmitter {
  code = 200; payload; writableEnded = false; destroyed = false;
  status(code) { this.code = code; return this; }
  json(value) { this.payload = value; this.writableEnded = true; return this; }
}
const request = body => Object.assign(new EventEmitter(), { body });
async function invoke(route, body) {
  const req = request(body), res = new Reply(); await route(req, res); return { req, res, payload: res.payload, code: res.code };
}
const movie = { title: 'Movie', originalTitle: 'Movie', type: 'movie', tmdbId: 1, mediaKey: 'tmdb-movie-1' };
const episode = { title: 'Show', originalTitle: 'Show', type: 'show', tmdbId: 2, mediaKey: 'tmdb-tv-2-S0E1', seasonNumber: 0, episodeNumber: 1 };

await group('AD file selection never assumes folder traversal is an original torrent index', async () => {
  const h = harness();
  const items = flattenAllDebridFiles([{ n: 'readme.nfo', s: 20, l: 'https://alldebrid.com/f/n' },
    { n: 'Show.S00E02.mkv', s: 900, l: 'https://alldebrid.com/f/w' },
    { n: 'Show.S00E01.mkv', s: 300, l: 'https://alldebrid.com/f/r' }]);
  check(h.context.selectAllDebridFile(items, { ...episode, fileIdx: 0 }).path, 'Show.S00E01.mkv');
  check(h.context.selectAllDebridFile(items, episode).path, 'Show.S00E01.mkv');
  throws(() => h.context.selectAllDebridFile(items, { ...episode, episodeNumber: 3 }), 422);
  throws(() => h.context.selectAllDebridFile(items, { fileIdx: 0 }), 422);
  throws(() => h.context.selectAllDebridFile(items, {}), 422);
  check(h.context.selectAllDebridFile(items, { fileIdx: 0, sourceFilename: 'Show.S00E01.mkv' }).path, 'Show.S00E01.mkv');
  check(h.context.selectAllDebridFile([items[2]], { fileIdx: 99 }).path, 'Show.S00E01.mkv');
  throws(() => h.context.selectAllDebridFile([items[1]], { ...episode, fileIdx: 0 }), 422);
  for (const fileIdx of [-1, '0', false]) throws(() => h.context.selectAllDebridFile(items, { ...episode, fileIdx }), 422);
  const generic = { id: 1, path: 'Generic.mkv', filename: 'Generic.mkv', bytes: 1 };
  throws(() => h.context.selectAllDebridFile([generic], episode), 422);
  check(h.context.selectAllDebridFile([generic], { ...episode, fileIdx: 0 }).path, 'Generic.mkv');
  throws(() => h.context.selectAllDebridFile([items[2], { ...items[2], path: 'other/Show.S00E01.mkv' }], { ...episode, fileIdx: 0 }), 422);
});

await group('Provider bindings coexist, preserve legacy IDs, never persist tokens, and isolate subtitle evidence', async () => {
  const h = harness(); const c = h.context;
  const legacy = createHash('sha256').update(`btih:${'a'.repeat(40)}`).digest('hex').slice(0, 16);
  check(c.sourceBindingId({ link: magnet }), legacy);
  okay(c.sourceBindingId({ link: magnet, debridProvider: 'alldebrid' }) !== legacy);
  c.rememberSourceBinding({ ...movie, link: magnet, torrentId: '42', sourceFilename: 'Movie.mkv' });
  c.rememberSourceBinding({ ...movie, link: magnet, torrentId: '42', sourceFilename: 'Movie.mkv', debridProvider: 'alldebrid', token: fixtureKey, allDebridToken: fixtureKey });
  const bindings = c.getSourceBindings(movie);
  check(bindings.length, 2); okay(!JSON.stringify(c.sourceBindings).includes(fixtureKey));
  const ad = bindings.find(item => item.debridProvider === 'alldebrid');
  check(c.sourceBindingSuggestion(ad, movie).debridProvider, 'alldebrid'); check(c.sourceBindingSuggestion(ad, movie).host, 'Kayıtlı AD');
  const evidence = { status: 'verified', evidence: 'ffprobe', forcedOnly: false };
  const key = subtitles.subtitleContextKey(movie);
  c.streamSessions.set('rd', { url: 'https://example.org/a', metadata: { subtitleContextKey: key, filename: 'Movie.mkv' },
    refresh: { kind: 'torrent', torrentId: '42' }, nativeSubtitleState: { url: 'https://example.org/a', observedAt: Date.now(), evidence } });
  check(c.getCachedBindingSubtitleEvidence(ad, movie), undefined);
  c.streamSessions.get('rd').refresh.debridProvider = 'alldebrid';
  check(c.getCachedBindingSubtitleEvidence(ad, movie), evidence);
});

await group('Manual/addon routing uses separate tokens, shared stream/cache/native/subtitle contracts and exact refresh', async () => {
  const calls = [], remembered = [];
  const result = { download, filename: 'Show.S00E01.mkv', filesize: 300, torrentId: '42', filePath: 'Show.S00E01.mkv' };
  const h = harness({ allDebridClient: { resolve: async input => { calls.push(input); return { ...result }; } },
    resolveRealDebridSource: async input => ({ streamUrl: '/rd/fixture', rdToken: input.token }),
    getAddonSourceContext: async body => body, requireAddonRegistry: () => true,
    addonRegistry: { resolve: async () => ({ kind: 'torrent', infoHash: 'a'.repeat(40), fileIdx: 0, filename: 'Show.S00E01.mkv',
      embeddedTurkishSubtitle: { status: 'reported', evidence: 'provider-metadata', forcedOnly: false },
      subtitleIdentity: { exactKey: 'b'.repeat(64), historyKey: 'c'.repeat(64) } }) } });
  const c = h.context;
  c.rememberSourceBinding = input => { remembered.push(input); return true; };
  const resolve = h.route('/api/real-debrid/resolve');
  const value = await invoke(resolve, { ...episode, link: magnet, debridProvider: 'alldebrid', token: 'rd-separate-fixture', allDebridToken: fixtureKey });
  check(value.code, 200); check(value.payload.debridProvider, 'alldebrid'); check(value.payload.nativePlayback, true);
  check(calls[0].token, fixtureKey); check(remembered[0].debridProvider, 'alldebrid');
  okay(!JSON.stringify(value.payload).includes(fixtureKey)); okay(!JSON.stringify(value.payload).includes(download));
  check(value.req.listenerCount('aborted'), 0); check(value.res.listenerCount('close'), 0);
  const session = c.streamSessions.get(value.payload.nativeSessionId);
  check(session.refresh.token, fixtureKey); check(session.refresh.seasonNumber, 0); check(session.refresh.filePath, result.filePath);
  okay(session.metadata.cacheIdentity.startsWith('alldebrid:')); okay(!JSON.stringify(session.metadata).includes(fixtureKey));
  const priorCache = session.cacheIdentity;
  result.download = 'https://cdn.example.org/renewed/video.mkv';
  const refreshed = await Promise.all([c.refreshStreamSession(session), c.refreshStreamSession(session)]);
  check(refreshed, [true, true]); check(calls.length, 2); check(calls[1].filePath, result.filePath); check(calls[1].torrentId, '42');
  check(session.url, result.download); check(session.cacheIdentity, priorCache); check(session.stats.refreshCount, 1);
  c.process.env.ALLDEBRID_API_KEY = fixtureKey;
  const env = await invoke(resolve, { ...movie, link: magnet, debridProvider: 'alldebrid' });
  check(env.code, 200); check(calls.at(-1).token, fixtureKey);
  c.process.env.ALLDEBRID_API_KEY = '';
  const missing = await invoke(resolve, { ...movie, link: magnet, debridProvider: 'alldebrid', token: fixtureKey });
  check(missing.code, 401);
  const rd = await invoke(resolve, { ...movie, link: 'https://host.example.org/f', token: 'rd-separate-fixture', allDebridToken: fixtureKey });
  check(rd.payload.streamUrl, '/rd/fixture'); check(rd.payload.rdToken, 'rd-separate-fixture');
  const addon = await invoke(resolve, { ...episode, link: `addon:${'d'.repeat(32)}`, debridProvider: 'alldebrid', allDebridToken: fixtureKey });
  check(addon.code, 200); check(addon.payload.matchSource, 'addon-torrent');
  const addonSession = c.streamSessions.get(addon.payload.nativeSessionId);
  check(addonSession.metadata.subtitleExactKey, 'b'.repeat(64)); check(addonSession.metadata.subtitleHistoryKey, 'c'.repeat(64));
  check(addonSession.refresh.fileIdx, 0); check(addonSession.refresh.seasonNumber, 0);
  check(addon.payload.embeddedTurkishSubtitle.status, 'reported');
  const count = calls.length;
  c.addonRegistry.resolve = async () => ({ kind: 'url', url: download });
  c.createAddonUrlPayload = async () => ({ streamUrl: '/addon/unchanged' });
  check((await invoke(resolve, { ...movie, link: 'addon:direct', debridProvider: 'alldebrid' })).payload.streamUrl, '/addon/unchanged');
  check(calls.length, count);
});

await group('Legacy search and aggregate picker never send AD bindings to RD', async () => {
  const rdBinding = { ...movie, link: magnet, torrentId: 'rd-42', sourceFilename: 'Movie.mkv' };
  const adBinding = { ...movie, link: magnet, torrentId: '42', sourceFilename: 'Movie.mkv', debridProvider: 'alldebrid' };
  const resolved = [];
  const h = harness({ getSourceBindings: () => [adBinding], allDebridClient: { resolve: async input => {
    resolved.push(input); return { download, filename: 'Movie.mkv', filesize: 300, torrentId: '42', filePath: 'Movie.mkv' };
  } } });
  h.context.getSourceBindings = () => [adBinding];
  const route = h.route('/api/real-debrid/search');
  check((await invoke(route, { ...movie, listSavedSources: true })).payload.savedSources[0].debridProvider, 'alldebrid');
  const saved = await invoke(route, { ...movie, debridProvider: 'alldebrid', allDebridToken: fixtureKey, token: 'rd-fixture' });
  check(saved.code, 200); check(resolved[0].token, fixtureKey); check(saved.payload.debridProvider, 'alldebrid');
  check((await invoke(route, { ...movie, debridProvider: 'alldebrid', token: fixtureKey })).code, 401);
  h.context.getSourceBindings = () => [];
  check((await invoke(route, { ...movie, debridProvider: 'alldebrid', allDebridToken: fixtureKey, token: 'rd-fixture' })).code, 404);
  h.context.getSourceBindings = () => [adBinding];
  let preparedId;
  h.context.getTorrentPreparationState = async id => { preparedId = id; return { pending: true }; };
  h.context.getSourceBindings = () => [adBinding, rdBinding];
  check((await invoke(route, { ...movie, token: 'rd-fixture' })).code, 202); check(preparedId, 'rd-42');
  h.context.getSourceBindings = () => [adBinding, rdBinding];
  h.context.personalSourceSuggestion = forbidden('personal suggestion');
  h.context.withCachedSourceSubtitleEvidence = value => value;
  h.context.getAddonSourceContext = async body => body;
  h.context.addonRegistry = { search: async () => ({ sources: [], providers: [] }) };
  h.load('collectSourceLookup', 'searchSourceCenter');
  const combined = await h.context.searchSourceCenter({ ...movie, debridProvider: 'alldebrid' }, 'rd-fixture', new AbortController().signal);
  check(combined.savedSourceCount, 2); check(combined.savedSources.length, 2);
  okay(combined.savedSources.some(item => item.debridProvider === 'alldebrid'));
  okay(combined.savedSources.some(item => item.debridProvider !== 'alldebrid'));
});

console.log(`AllDebrid: ${checks} transport/active-backend checks across ${groups} groups PASS (offline fixtures).`);
