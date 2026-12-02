const fs = require("fs");

const path = "src/App.tsx";
let text = fs.readFileSync(path, "utf8");

fs.copyFileSync(path, path + ".before-direct-marvel-resolve-replace.bak");

const start = text.indexOf("async function resolveMarvelMovieTitles");
const end = text.indexOf("\n\nconst DC_FALLBACK_BACKDROP", start);

if (start < 0 || end < 0) {
  console.error("Fonksiyon sınırı bulunamadı.");
  process.exit(1);
}

const replacement = `async function resolveMarvelMovieTitles(titles: string[]): Promise<Media[]> {
  const pool = [...MARVEL_MOVIES_PRELOADED, ...MARVEL_CHRONOLOGY_PRELOADED]
    .filter((media) => media.type === "movie" && Boolean(media.posterUrl || media.backdropUrl));

  const seen = new Set<string>();

  return titles
    .map((title) => {
      const target = normalizeMarvelLookup(title);

      return (
        pool.find((media) => normalizeMarvelLookup(media.title || "") === target) ||
        pool.find((media) => normalizeMarvelLookup(media.originalTitle || "") === target) ||
        pool.find((media) => normalizeMarvelLookup(media.title || "").includes(target)) ||
        pool.find((media) => normalizeMarvelLookup(media.originalTitle || "").includes(target)) ||
        pool.find((media) => target.includes(normalizeMarvelLookup(media.title || ""))) ||
        pool.find((media) => target.includes(normalizeMarvelLookup(media.originalTitle || ""))) ||
        null
      );
    })
    .filter((media): media is Media => Boolean(media))
    .filter((media) => {
      const key = media.tmdbId ? "tmdb-" + media.tmdbId : normalizeMarvelLookup(media.originalTitle || media.title || media.id);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}`;

text = text.slice(0, start) + replacement + text.slice(end);

text = text.replaceAll("Marvel seri filmleri TMDb’den hazırlanıyor...", "Marvel seri filmleri arşivden hazırlanıyor...");
text = text.replaceAll("Marvel seri filmleri TMDb'den hazırlanıyor...", "Marvel seri filmleri arşivden hazırlanıyor...");

fs.writeFileSync(path, text, "utf8");
console.log("Marvel koleksiyon resolve fonksiyonu direkt preload arşivine bağlandı.");
