import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PersonalMediaLibrary, personalSourceKey } from '../personal-media.mjs';

assert.equal(personalSourceKey({ tmdbId: 101, type: 'movie' }), 'tmdb-movie-101', 'existing TMDB movie keys must stay compatible');
assert.equal(personalSourceKey({ mediaKey: 'tmdb-tv-202:S01E02', type: 'show', seasonNumber: 1, episodeNumber: 2 }), 'tmdb-tv-202-s1-e2');
assert.notEqual(personalSourceKey({ mediaKey: 'catalog-movie-101', type: 'movie' }), 'tmdb-movie-101', 'catalog IDs must not impersonate TMDB IDs');
assert.throws(() => personalSourceKey({ type: 'movie' }), /kimliği bulunamadı/);

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sali-personal-'));
const movies = path.join(root, 'films');
fs.mkdirSync(movies);
const film = path.join(movies, 'Arabalar 2006.mkv');
fs.writeFileSync(film, '0123456789');
fs.writeFileSync(path.join(movies, 'private.txt'), 'not a video');
const registry = path.join(root, 'library.json');
const library = new PersonalMediaLibrary(registry);
await library.register(movies, true);
await library.register(film);
assert.equal(library.list().length, 1, 'folder/file imports must deduplicate');
const item = library.list()[0];
assert.equal(item.path, undefined, 'host path must not leak to phone');
assert.equal(library.progress(item.id, 80000, 120000), true);
await library.register(movies, true);
assert.equal(new PersonalMediaLibrary(registry).list()[0].positionMs, 80000, 'reindex and restart must preserve resume');
await library.bind(item.id, { tmdbId: 101, type: 'movie' });
await library.bind(item.id, { tmdbId: 202, type: 'show', seasonNumber: 1, episodeNumber: 2 });
await library.register(film);
const restored = new PersonalMediaLibrary(registry);
assert.equal(restored.sources({ tmdbId: 101, type: 'movie' }).length, 1, 'movie binding must survive reindex and restart');
assert.equal(restored.sources({ tmdbId: 202, type: 'show', seasonNumber: 1, episodeNumber: 2 }).length, 1, 'episode binding must survive reindex and restart');
assert.equal(restored.sources({ tmdbId: 202, type: 'show', seasonNumber: 1, episodeNumber: 3 }).length, 0, 'binding must stay on its episode');
for (const seasonNumber of [undefined, null, '', ' ']) {
  await assert.rejects(() => library.bind(item.id, { tmdbId: 202, type: 'show', seasonNumber, episodeNumber: 1 }), /bölümü seç/);
}
await library.bind(item.id, { tmdbId: 202, type: 'show', seasonNumber: 0, episodeNumber: 1 });
assert.equal(library.sources({ tmdbId: 202, type: 'show', seasonNumber: 0, episodeNumber: 1 }).length, 1, 'explicit season zero is valid');
await assert.rejects(() => library.resolve('../private.txt'));
await assert.rejects(() => library.resolve(film));
fs.renameSync(film, film + '.gone');
await assert.rejects(() => library.resolve(item.id), /taşınmış/);
fs.renameSync(film + '.gone', film);

process.env.NODE_ENV = 'production';
process.env.PORT = '0';
process.env.HOST = '127.0.0.1';
process.env.SALI_RUNTIME_ROOT = root;
process.env.SALI_CACHE_ROOT = path.join(root, 'cache');
process.env.LOCAL_LIBRARY_ENABLED = '1';
process.env.LOCAL_LIBRARY_ROOTS = path.join(root, 'disconnected-library');
process.env.LOCAL_LIBRARY_EXTRA_ROOTS = '';
process.env.REAL_DEBRID_TOKEN = ''; // Keep dotenv from supplying a developer token.
const savedMagnet = `magnet:?xt=urn:btih:${'a'.repeat(40)}`;
const savedBindingsPath = path.join(root, 'data', 'real-debrid-sources.json');
fs.mkdirSync(path.dirname(savedBindingsPath), { recursive: true });
const savedBindings = JSON.stringify({ 'tmdb-movie-101': [{ link: savedMagnet, title: 'Arabalar', type: 'movie' }] });
fs.writeFileSync(savedBindingsPath, savedBindings);
const server = await import('../server.mjs');
await server.personalMediaLibrary.register(film);
const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
try {
  const libraryHealth = await fetch(origin + '/api/local-library/health?refresh=1');
  assert.equal(libraryHealth.status, 500, 'test library root must be unavailable while personal sources still work');
  const post = (route, body) => fetch(origin + route, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  const list = await fetch(origin + '/api/personal-media').then(r => r.json());
  assert.equal(list.items.length, 1);
  const bindResponse = await fetch(`${origin}/api/personal-media/${list.items[0].id}/bind`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mediaKey: 'tmdb-movie-101', tmdbId: 101, type: 'movie' })
  });
  assert.equal(bindResponse.status, 200);
  const bound = await bindResponse.json();
  assert.equal(bound.sourceLink, `personal:${list.items[0].id}`);
  const savedResponse = await fetch(`${origin}/api/real-debrid/search`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mediaKey: 'tmdb-movie-101', tmdbId: 101, type: 'movie', title: 'Arabalar', listSavedSources: true })
  });
  assert.equal(savedResponse.status, 200);
  const saved = await savedResponse.json();
  assert.ok(saved.savedSources?.some(entry => entry.sourceLink === bound.sourceLink), 'Source Center must list the bound file');
  assert.ok(saved.savedSources.some(entry => entry.sourceLink === savedMagnet), 'personal binding must preserve the saved magnet');
  const emptyResponse = await post('/api/real-debrid/search', {
    tmdbId: 303, type: 'movie', title: 'No saved sources', listSavedSources: true, savedSourcesOnly: true
  });
  assert.equal(emptyResponse.status, 200, 'embedded sources can query saved choices without a token or cloud lookup');
  assert.deepEqual((await emptyResponse.json()).savedSources, []);
  const episode = { tmdbId: 202, type: 'show', seasonNumber: 2, episodeNumber: 3 };
  assert.equal((await post(`/api/personal-media/${list.items[0].id}/bind`, episode)).status, 200);
  const episodeSearch = await post('/api/real-debrid/search', { ...episode, title: 'Test show', listSavedSources: true, savedSourcesOnly: true });
  assert.equal((await episodeSearch.json()).savedSources[0].sourceLink, bound.sourceLink);
  const otherEpisode = await post('/api/real-debrid/search', { ...episode, episodeNumber: 4, title: 'Test show', listSavedSources: true, savedSourcesOnly: true });
  assert.deepEqual((await otherEpisode.json()).savedSources, [], 'file must not leak into another episode');
  const incompleteEpisode = await post(`/api/personal-media/${list.items[0].id}/bind`, { ...episode, seasonNumber: null });
  assert.equal(incompleteEpisode.status, 400);
  assert.match((await incompleteEpisode.json()).error, /bölümü seç/);
  const secondFilm = path.join(movies, 'Arabalar alternative.mp4');
  fs.writeFileSync(secondFilm, 'alternative');
  const secondId = (await server.personalMediaLibrary.register(secondFilm)).ids[0];
  assert.equal((await post(`/api/personal-media/${secondId}/bind`, { tmdbId: 101, type: 'movie' })).status, 200);
  // Repeated selection is idempotent and a second file is an additional source.
  assert.equal((await post(`/api/personal-media/${secondId}/bind`, { tmdbId: 101, type: 'movie' })).status, 200);
  const restarted = new PersonalMediaLibrary(path.join(root, 'data', 'personal-media.json'));
  assert.equal(restarted.sources({ tmdbId: 101, type: 'movie' }).length, 2);
  assert.equal(restarted.sources(episode).length, 1);
  assert.equal(fs.readFileSync(savedBindingsPath, 'utf8'), savedBindings, 'personal binding must not rewrite RD bindings');
  const combinedResponse = await post('/api/real-debrid/search', {
    tmdbId: 101, mediaKey: 'tmdb-movie-101', type: 'movie', title: 'Arabalar', listSavedSources: true, savedSourcesOnly: true
  });
  assert.equal((await combinedResponse.json()).savedSources.length, 3, 'both local files and the saved magnet must be listed');
  const catalogMovie = { mediaKey: 'catalog:shared', type: 'movie', title: 'Catalog movie' };
  const catalogEpisode = { mediaKey: 'catalog:shared:S03E02', type: 'show', seasonNumber: 3, episodeNumber: 2, title: 'Catalog show' };
  for (const [context, fileId] of [[catalogMovie, list.items[0].id], [catalogEpisode, secondId]]) {
    const result = await post(`/api/personal-media/${fileId}/bind`, context);
    assert.equal(result.status, 200, 'media without TMDB IDs must support binding');
    const savedCatalog = await post('/api/real-debrid/search', { ...context, listSavedSources: true });
    const choices = (await savedCatalog.json()).savedSources;
    assert.deepEqual(choices.map(source => source.sourceLink), [`personal:${fileId}`], 'movie/show contexts must remain separate');
    const playback = await post('/api/real-debrid/resolve', { ...context, link: choices[0].sourceLink });
    assert.ok((await playback.json()).nativeSessionId, 'catalog-only source must use the existing player session');
  }
  const catalogRestart = new PersonalMediaLibrary(path.join(root, 'data', 'personal-media.json'));
  assert.equal(catalogRestart.sources(catalogMovie)[0].id, list.items[0].id);
  assert.equal(catalogRestart.sources({ ...catalogEpisode, mediaKey: 'catalog:shared' })[0].id, secondId, 'episode suffix and explicit season/episode must identify the same binding');
  assert.equal(catalogRestart.sources({ ...catalogEpisode, episodeNumber: 3 }).length, 0);
  assert.equal(catalogRestart.sources({ ...catalogEpisode, seasonNumber: 4 }).length, 0);
  const resolvedResponse = await fetch(`${origin}/api/real-debrid/resolve`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ link: bound.sourceLink, mediaKey: 'tmdb-movie-101', tmdbId: 101, type: 'movie' })
  });
  assert.equal(resolvedResponse.status, 200, 'personal source must resolve without a Real-Debrid token');
  assert.ok((await resolvedResponse.json()).nativeSessionId, 'bound file must produce a native playback session');
  const source = await fetch(`${origin}/api/personal-media/${list.items[0].id}/play`, { method: 'POST' }).then(r => r.json());
  assert.ok(source.nativeSessionId);
  const native = await server.resolveNativePlaybackSource(source.nativeSessionId);
  assert.equal(native.path, film);
  const range = await fetch(origin + source.streamUrl, { headers: { Range: 'bytes=3-6' } });
  assert.equal(range.status, 206);
  assert.equal(await range.text(), '3456', 'phone seek must return exact requested file bytes');
  const invalid = await fetch(origin + source.streamUrl, { headers: { Range: 'bytes=99-100' } });
  assert.equal(invalid.status, 416);
  assert.equal(server.savePersonalMediaProgress(source.nativeSessionId, 42000, 100000), true);
  const resumed = await fetch(`${origin}/api/personal-media/${list.items[0].id}/play`, { method: 'POST' }).then(r => r.json());
  assert.equal(resumed.positionMs, 42000);
  const arbitrary = await fetch(origin + '/api/personal-media/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: film }) });
  assert.equal(arbitrary.status, 404, 'HTTP clients cannot register filesystem paths');
  fs.renameSync(film, film + '.gone');
  try {
    const missing = await post('/api/real-debrid/resolve', { link: bound.sourceLink });
    assert.equal(missing.ok, false);
    assert.match((await missing.json()).error, /Dosya taşınmış veya disk bağlı değil/, 'missing personal source must return an actionable error');
  } finally {
    fs.renameSync(film + '.gone', film);
  }
  assert.equal(fs.readFileSync(film, 'utf8'), '0123456789', 'registration/binding must leave the original file unchanged');
  console.log('Personal media: import, persistent movie/episode binding, Source Center restore, native playback, resume, byte ranges and path isolation passed.');
} finally {
  server.httpServer.closeAllConnections();
  await new Promise(resolve => server.httpServer.close(resolve));
  // Keep the uniquely named fixture directory for diagnostics; no user files touched.
}
