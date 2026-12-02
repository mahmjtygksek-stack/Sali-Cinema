import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeCatalogSearch, registerSearchTitles, registerSearchRelations, matchesCatalogSearch, titleMatchesQuery } from '../src/services/catalogSearch.ts';
import { resolveCatalogSearch } from '../src/services/catalogSearchRemote.ts';

const titles = JSON.parse(fs.readFileSync('public/catalogs/search-titles.json', 'utf8'));
registerSearchTitles(titles);
registerSearchRelations(JSON.parse(fs.readFileSync('public/catalogs/director-search.json', 'utf8')));
const nolan = { id:'nolan', tmdbId:525, name:'Christopher Nolan', imageUrl:'nolan.jpg' };
assert.ok(matchesCatalogSearch(nolan, 'The Dark Knight'));
assert.ok(matchesCatalogSearch(nolan, 'kara sovalye'));
assert.ok(matchesCatalogSearch(nolan, 'unknown translation', new Set(['movie-27205'])));
assert.equal(matchesCatalogSearch(nolan, 'Cars'),false);
const collections = JSON.parse(fs.readFileSync('public/catalogs/film-series.json', 'utf8')).collections;
const cars = collections.find(c => c.tmdbId === 87118);
for (const query of ['Cars', 'CARS', ' cars ', 'Arabalar', 'ARABALAR', 'Cars Collection', 'Cars 3']) assert.ok(matchesCatalogSearch(cars, query), query);
assert.equal(matchesCatalogSearch(cars, 'Harry Potter'), false);
for (const c of collections) for (const title of titles[`collection-${c.tmdbId}`]) assert.ok(matchesCatalogSearch(c, title), title);
for (const m of cars.mediaItems) for (const title of titles[`movie-${m.tmdbId}`]) assert.ok(matchesCatalogSearch(m, title), title);
assert.equal(normalizeCatalogSearch('İ I ı i ÇĞÖŞÜ'), 'i i i i cgosu');
assert.equal(titleMatchesQuery('Yüzüklerin Efendisi', 'yuzuklerİn efendısı'), true);
assert.equal(titleMatchesQuery('WALL·E', 'wall-e'), true);
assert.equal(titleMatchesQuery('Spider-Man', 'spiderman'), true);
assert.equal(titleMatchesQuery('千と千尋の神隠し', '千と千尋'), true);
assert.equal(matchesCatalogSearch({type:'movie',tmdbId:123,title:'Farklı ad'},'English Name',new Set(['movie-123'])),true);
assert.equal(matchesCatalogSearch({type:'show',tmdbId:123,title:'Farklı ad'},'English Name',new Set(['movie-123'])),false);
assert.equal(matchesCatalogSearch(cars,'Cars',new Set(['collection-119'])),true);
// Remote fallback learns both languages, ignores people, and cannot return stale aborted results.
const originalFetch = globalThis.fetch;
globalThis.window = { location: { protocol: 'http:' } };
const paths = [];
globalThis.fetch = async url => {
  const apiPath = new URL(String(url), 'http://test').searchParams.get('path');
  const p = new URL(apiPath, 'http://tmdb'); paths.push(p);
  const name = p.searchParams.get('language') === 'en-US' ? 'Spirited Away' : 'Ruhların Kaçışı';
  return new Response(JSON.stringify({ results: p.pathname.endsWith('/collection') ? [] : [
    { id:129, media_type:'movie', title:name, original_title:'千と千尋の神隠し' },
    { id:777, media_type:'person', name:'Spirited Away' },
  ] }), {headers:{'content-type':'application/json'}});
};
try {
  assert.deepEqual(await resolveCatalogSearch('Spirited Away', new AbortController().signal), new Set(['movie-129']));
  assert.equal(paths.length,4);
  assert.ok(matchesCatalogSearch({type:'movie',tmdbId:129,title:'千と千尋の神隠し'}, 'ruhlarin kacisi'));
  const controller = new AbortController(); controller.abort();
  await assert.rejects(resolveCatalogSearch('Spirited Away',controller.signal), {name:'AbortError'});
} finally { globalThis.fetch=originalFetch; delete globalThis.window; }
console.log(`Multilingual search passed: ${collections.length} collections; Turkish/English, character folding, identity isolation, remote aliases and cancellation.`);
