const fs = require("fs");

const path = "src/App.tsx";
let text = fs.readFileSync(path, "utf8");

fs.copyFileSync(path, path + ".before-marvel-resolve-brace-fix.bak");

function replaceFunctionByName(source, functionName, replacement) {
  const start = source.indexOf("async function " + functionName + "(");
  if (start < 0) {
    throw new Error(functionName + " bulunamadı");
  }

  const firstBrace = source.indexOf("{", start);
  if (firstBrace < 0) {
    throw new Error(functionName + " başlangıç süslü parantezi bulunamadı");
  }

  let depth = 0;
  let end = -1;

  for (let i = firstBrace; i < source.length; i += 1) {
    const ch = source[i];

    if (ch === "{") depth += 1;
    if (ch === "}") depth -= 1;

    if (depth === 0) {
      end = i + 1;
      break;
    }
  }

  if (end < 0) {
    throw new Error(functionName + " bitiş süslü parantezi bulunamadı");
  }

  return source.slice(0, start) + replacement + source.slice(end);
}

const newResolveMarvelMovieTitles = [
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

text = replaceFunctionByName(text, "resolveMarvelMovieTitles", newResolveMarvelMovieTitles);

text = text.replaceAll(
  "Marvel seri filmleri TMDb’den hazırlanıyor...",
  "Marvel seri filmleri arşivden hazırlanıyor..."
);

text = text.replaceAll(
  "Marvel seri filmleri TMDb'den hazırlanıyor...",
  "Marvel seri filmleri arşivden hazırlanıyor..."
);

fs.writeFileSync(path, text, "utf8");

console.log("resolveMarvelMovieTitles artık TMDb yerine Marvel preload arşivinden çalışıyor.");
