const fs = require("fs");

const path = "src/App.tsx";
let text = fs.readFileSync(path, "utf8");

fs.copyFileSync(path, path + ".before-marvel-collection-detail-fix.bak");

const newResolveFn = [
  "async function resolveMarvelMovieTitles(titles: string[]): Promise<Media[]> {",
  "  const pool = [...MARVEL_MOVIES_PRELOADED, ...MARVEL_CHRONOLOGY_PRELOADED]",
  "    .filter((media) => media.type === \"movie\" && Boolean(media.posterUrl || media.backdropUrl));",
  "",
  "  const seen = new Set<string>();",
  "",
  "  return titles",
  "    .map((title) => {",
  "      const target = normalizeMarvelLookup(title);",
  "",
  "      return (",
  "        pool.find((media) => normalizeMarvelLookup(media.title || \"\") === target) ||",
  "        pool.find((media) => normalizeMarvelLookup(media.originalTitle || \"\") === target) ||",
  "        pool.find((media) => normalizeMarvelLookup(media.title || \"\").includes(target)) ||",
  "        pool.find((media) => normalizeMarvelLookup(media.originalTitle || \"\").includes(target)) ||",
  "        pool.find((media) => target.includes(normalizeMarvelLookup(media.title || \"\"))) ||",
  "        pool.find((media) => target.includes(normalizeMarvelLookup(media.originalTitle || \"\"))) ||",
  "        null",
  "      );",
  "    })",
  "    .filter((media): media is Media => Boolean(media))",
  "    .filter((media) => {",
  "      const key = media.tmdbId ? \"tmdb-\" + media.tmdbId : normalizeMarvelLookup(media.originalTitle || media.title || media.id);",
  "      if (seen.has(key)) return false;",
  "      seen.add(key);",
  "      return true;",
  "    });",
  "}"
].join("\n");

const re = /async function resolveMarvelMovieTitles\(titles:\s*string\[\]\):\s*Promise<Media\[\]>\s*\{[\s\S]*?\r?\n\}\r?\n\r?\nconst DC_FALLBACK_BACKDROP/;

if (!re.test(text)) {
  console.error("resolveMarvelMovieTitles fonksiyonu bulunamadı.");
  process.exit(1);
}

text = text.replace(re, newResolveFn + "\n\nconst DC_FALLBACK_BACKDROP");

// Ekrandaki eski mesajı da düzeltelim; artık TMDb canlı değil, preload kullanıyor.
text = text.replaceAll(
  "Marvel seri filmleri TMDb'den hazırlanıyor...",
  "Marvel seri filmleri arşivden hazırlanıyor..."
);

fs.writeFileSync(path, text, "utf8");
console.log("Marvel koleksiyon detayları preload arşivine bağlandı.");
