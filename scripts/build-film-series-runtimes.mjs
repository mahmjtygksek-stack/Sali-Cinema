// Salon Planı seans süreleri: film serilerindeki her filmin TMDB süresi (dakika).
// TMDB koleksiyon uç noktası süre vermediği için katalogda yoktur; film başına /movie/{id} okunur.
// Kullanım:
//   node scripts/build-film-series-runtimes.mjs                 (çalışan yerel köprü: http://127.0.0.1:3001)
//   SALI_TMDB_BRIDGE=http://127.0.0.1:3210 node scripts/build-film-series-runtimes.mjs
//   node scripts/build-film-series-runtimes.mjs --from runtimes.json   ({id: {runtime}} dosyasından)
// Token bu betikte okunmaz; istekler uygulamanın /api/tmdb köprüsünden geçer.
// Çıktı: src/filmSeriesRuntimes.ts
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const catalog = JSON.parse(fs.readFileSync(path.join(root, "public/catalogs/film-series.json"), "utf8"));
const ids = [...new Set(catalog.collections
  .flatMap((collection) => (collection.mediaItems || []).filter((movie) => movie.type === "movie").map((movie) => Number(movie.tmdbId)))
  .filter(Boolean))].sort((a, b) => a - b);

const fromIndex = process.argv.indexOf("--from");
const runtimes = {};
const releases = {};
const isDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || ""));
if (fromIndex > 0) {
  const source = JSON.parse(fs.readFileSync(path.resolve(process.argv[fromIndex + 1]), "utf8"));
  for (const id of ids) {
    if (Number(source[id]?.runtime) > 0) runtimes[id] = Number(source[id].runtime);
    if (isDate(source[id]?.release)) releases[id] = source[id].release;
  }
} else {
  const bridge = (process.env.SALI_TMDB_BRIDGE || "http://127.0.0.1:3001").replace(/\/$/, "");
  const queue = [...ids];
  let failed = 0;
  const worker = async () => {
    while (queue.length) {
      const id = queue.shift();
      try {
        const response = await fetch(`${bridge}/api/tmdb?path=${encodeURIComponent(`/movie/${id}?language=tr-TR`)}`);
        if (!response.ok) throw new Error(String(response.status));
        const movie = await response.json();
        const minutes = Number(movie.runtime) || 0;
        if (minutes > 0) runtimes[id] = minutes;
        if (isDate(movie.release_date)) releases[id] = movie.release_date;
      } catch {
        failed += 1;
      }
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  if (failed) console.warn("başarısız istek:", failed);
}

const body = Object.entries(runtimes).map(([id, minutes]) => `  ${id}: ${minutes},`).join("\n");
const dates = Object.entries(releases).map(([id, date]) => `  ${id}: "${date}",`).join("\n");
fs.writeFileSync(path.join(root, "src/filmSeriesRuntimes.ts"),
  "// Otomatik üretildi: node scripts/build-film-series-runtimes.mjs\n" +
  "// Kaynak: TMDB /movie/{id} runtime (dakika) ve release_date. Vizyona girmemiş filmlerde süre yoktur. Elle düzenleme.\n" +
  "export const FILM_SERIES_RUNTIMES: Readonly<Record<number, number>> = {\n" + body + "\n};\n\n" +
  "/** TMDB çıkış tarihi (YYYY-MM-DD); gala geri sayımı ve vizyon durumu buna bakar. */\n" +
  "export const FILM_SERIES_RELEASES: Readonly<Record<number, string>> = {\n" + dates + "\n};\n");
console.log("films", ids.length, "withRuntime", Object.keys(runtimes).length, "withRelease", Object.keys(releases).length);
