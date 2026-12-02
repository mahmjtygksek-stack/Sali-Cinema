import assert from 'node:assert/strict';
import fs from 'node:fs';
import { getSeriesProgress, matchesSeriesFilter } from '../src/services/seriesProgress.ts';

const catalog = JSON.parse(fs.readFileSync(new URL('../public/catalogs/film-series.json', import.meta.url), 'utf8')).collections;
for (const collection of catalog) {
  const keys = collection.mediaItems.filter(m => m.type === 'movie').map(m => `movie-${m.tmdbId}`);
  assert.equal(getSeriesProgress(collection, new Set()).completed, false);
  if (!keys.length) continue;
  const watched = new Set(keys);
  assert.equal(getSeriesProgress(collection, watched).completed, true, collection.title);
  assert.equal(matchesSeriesFilter(getSeriesProgress(collection, watched), 'completed'), true);
  watched.delete(keys.at(-1));
  const incomplete = getSeriesProgress(collection, watched);
  assert.equal(incomplete.completed, false);
  assert.equal(matchesSeriesFilter(incomplete, 'progress'), watched.size > 0);
  assert.equal(matchesSeriesFilter(incomplete, 'all'), true);
}
const cars = catalog.find(c => c.tmdbId === 87118);
const allCars = new Set(cars.mediaItems.map(m => `movie-${m.tmdbId}`));
assert.deepEqual(getSeriesProgress(cars, allCars), { total: 3, watched: 3, completed: true });
assert.deepEqual(getSeriesProgress(cars, allCars, cars.mediaItems.slice(0, 1)), { total: 3, watched: 3, completed: true });
assert.equal(getSeriesProgress(cars, new Set(['movie-862']), cars.mediaItems.slice(0, 1)).completed, false);
assert.equal(getSeriesProgress(cars, allCars, [{ ...cars.mediaItems[0], id: 'new-film', tmdbId: 99999999 }]).completed, false);
assert.equal(getSeriesProgress({ ...cars, mediaItems: [], mediaIds: [] }, allCars).completed, false);
assert.equal(getSeriesProgress({ ...cars, mediaIds: ['unresolved-film'] }, allCars).completed, false);
assert.equal(getSeriesProgress({ ...cars, mediaItems: [{ ...cars.mediaItems[0], tmdbId: undefined }] }, new Set(['movie-undefined'])).completed, false);
const duplicate = { ...cars, mediaItems: [...cars.mediaItems, { ...cars.mediaItems[0], id: 'other-catalog-id' }] };
assert.equal(getSeriesProgress(duplicate, allCars).total, 3);
console.log(`Series progress passed: ${catalog.length} collections, completion/removal, partial data, new films, missing IDs and duplicate movies.`);
