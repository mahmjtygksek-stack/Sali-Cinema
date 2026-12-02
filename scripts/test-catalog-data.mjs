import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readCatalog = (name) => JSON.parse(
  fs.readFileSync(path.join(root, "public", "catalogs", `${name}.json`), "utf8")
);

const filmSeries = readCatalog("film-series");
const hbo = readCatalog("hbo");
const a24 = readCatalog("a24");
const disney = readCatalog("disney");
const netflix = readCatalog("netflix");
const directors = readCatalog("director-filmographies");

assert.ok(filmSeries.collections.length >= 100, "film serileri kataloğu eksik");
assert.ok(hbo.series.length > 0 && hbo.filmsAndDocs.length > 0, "HBO kataloğu eksik");
assert.ok(a24.films.length > 0, "A24 kataloğu eksik");
assert.ok(disney.films.length > 0 && disney.series.length > 0, "Disney kataloğu eksik");
assert.ok(netflix.films.length > 0 && netflix.series.length > 0, "Netflix kataloğu eksik");
assert.ok(Object.keys(directors.filmographies).length >= 250, "yönetmen filmografisi kataloğu eksik");

const appSource = fs.readFileSync(path.join(root, "src", "App.tsx"), "utf8");
for (const heavyModule of [
  "filmSeriesPreloaded",
  "hboPreloaded",
  "a24Preloaded",
  "disneyPreloaded",
  "netflixPreloaded",
  "directorFilmographies.preloaded"
]) {
  assert.equal(appSource.includes(`./${heavyModule}`), false, `${heavyModule} arayüz paketine geri bağlanmış`);
}

const distAssets = path.join(root, "dist", "assets");
if (fs.existsSync(distAssets)) {
  const javascriptAssets = fs.readdirSync(distAssets)
    .filter((name) => name.endsWith(".js"))
    .map((name) => ({ name, bytes: fs.statSync(path.join(distAssets, name)).size }));
  const largest = javascriptAssets.sort((left, right) => right.bytes - left.bytes)[0];
  assert.ok(largest, "üretim JavaScript paketi bulunamadı");
  assert.ok(largest.bytes <= 1_750_000, `${largest.name} arayüz paketi yeniden ağırlaşmış (${largest.bytes} byte)`);
}

console.log(JSON.stringify({
  ok: true,
  filmSeries: filmSeries.collections.length,
  hbo: hbo.series.length + hbo.filmsAndDocs.length,
  a24: a24.films.length + a24.series.length,
  disney: disney.films.length + disney.series.length,
  netflix: netflix.films.length + netflix.series.length,
  directors: Object.keys(directors.filmographies).length
}, null, 2));
