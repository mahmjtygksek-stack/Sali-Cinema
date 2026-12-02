import fs from 'node:fs';
import path from 'node:path';
import { MOVIES_AND_SHOWS } from '../src/data.ts';
const output = path.resolve('public/catalogs/search-titles.json');
const titles = fs.existsSync(output) ? JSON.parse(fs.readFileSync(output, 'utf8')) : {};
const add = (key, names) => { titles[key] = [...new Set([...(titles[key] || []), ...names.filter(x => typeof x === 'string' && x.trim())])]; };
function walk(value) {
  if (!value || typeof value !== 'object') return;
  if (value.tmdbId && value.title) {
    const kind = Array.isArray(value.mediaIds) ? 'collection' : value.type === 'show' ? 'show' : 'movie';
    add(`${kind}-${value.tmdbId}`, [value.title, value.originalTitle, value.localizedTitle, value.englishTitle, ...(value.searchTitles || [])]);
  }
  for (const child of Object.values(value)) if (child && typeof child === 'object') walk(child);
}
for (const name of ['film-series', 'hbo', 'a24', 'disney', 'netflix', 'director-filmographies']) walk(JSON.parse(fs.readFileSync(`public/catalogs/${name}.json`, 'utf8')));
walk(MOVIES_AND_SHOWS);
const collections = JSON.parse(fs.readFileSync('public/catalogs/film-series.json', 'utf8')).collections;
const tasks = process.argv.includes('--local-only') ? [] : collections.flatMap(collection => ['tr-TR', 'en-US'].map(language => ({ collection, language })));
let cursor = 0, complete = 0;
const failures = [];
await Promise.all(Array.from({ length: 4 }, async () => {
  while (cursor < tasks.length) {
    const { collection, language } = tasks[cursor++];
    try {
      const apiPath = `/collection/${collection.tmdbId}?language=${language}`;
      const response = await fetch(`http://127.0.0.1:3210/api/tmdb?path=${encodeURIComponent(apiPath)}`, { signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      if (data.id !== collection.tmdbId) throw new Error('Collection identity mismatch');
      add(`collection-${data.id}`, [data.name, data.original_name]);
      for (const part of data.parts || []) add(`movie-${part.id}`, [part.title, part.original_title]);
      complete++;
    } catch (error) { failures.push({ id: collection.tmdbId, language, error: error.message }); }
    if ((complete + failures.length) % 40 === 0) console.log(`Titles: ${complete + failures.length}/${tasks.length}`);
  }
}));
fs.writeFileSync(output, JSON.stringify(titles) + '\n');
const filmographies = JSON.parse(fs.readFileSync('public/catalogs/director-filmographies.json', 'utf8')).filmographies;
const directorRelations = Object.fromEntries(Object.entries(filmographies).map(([id, films]) => [`director-${id}`, [...new Set(films.filter(film => film.tmdbId).map(film => `movie-${film.tmdbId}`))]]));
fs.writeFileSync(path.resolve('public/catalogs/director-search.json'), JSON.stringify(directorRelations) + '\n');
console.log(JSON.stringify({ identities: Object.keys(titles).length, collectionLanguages: complete, failures, bytes: fs.statSync(output).size }, null, 2));
if (failures.length) process.exitCode = 1;
