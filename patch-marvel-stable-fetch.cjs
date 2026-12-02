const fs = require("fs");

const path = "scripts/build-marvel-preload.mjs";
let text = fs.readFileSync(path, "utf8");

// Retry çok uzun sürmesin
text = text.replace(/const maxAttempts = \d+;/g, "const maxAttempts = 3;");

// Retry bekleme süresini daha mantıklı yap
text = text.replace(/const waitMs = \d+ \* attempt \* attempt;/g, "const waitMs = 1200 * attempt;");

// Ana istekler arasını büyüt: TMDb 500/502 daha az yesin
text = text.replaceAll("setTimeout(resolve, 90)", "setTimeout(resolve, 1500)");
text = text.replaceAll("setTimeout(resolve, 220)", "setTimeout(resolve, 1500)");
text = text.replaceAll("setTimeout(resolve, 240)", "setTimeout(resolve, 1500)");

const newBuildEntry = [
  "async function buildEntry(entry, index, sourceLabel) {",
  "  const kind = entry.mediaType === \"show\" ? \"tv\" : \"movie\";",
  "",
  "  let found = null;",
  "",
  "  if (entry.tmdbId) {",
  "    found = { id: entry.tmdbId };",
  "",
  "    // Detail isteği patlarsa kullanmak için search sonucundan artwork yakalamayı dene.",
  "    try {",
  "      const searchFallback = await findEntry({ ...entry, tmdbId: undefined });",
  "      if (searchFallback?.id) found = { ...searchFallback, id: entry.tmdbId };",
  "    } catch {}",
  "  } else {",
  "    found = await findEntry(entry);",
  "  }",
  "",
  "  if (!found?.id) throw new Error(\"not found\");",
  "",
  "  let detail = null;",
  "  try {",
  "    detail = await tmdb(\"/\" + kind + \"/\" + found.id, { language: \"tr-TR\" });",
  "  } catch (detailError) {",
  "    console.warn(\"detail fallback: \" + (entry.displayTitle || entry.title) + \" - \" + detailError.message);",
  "  }",
  "",
  "  const source = detail || found;",
  "  const title = entry.displayTitle || source?.title || source?.name || entry.title;",
  "  const originalTitle = source?.original_title || source?.original_name || source?.title || source?.name || entry.title;",
  "  const date = source?.release_date || source?.first_air_date || \"\";",
  "  const posterPath = source?.poster_path;",
  "  const backdropPath = source?.backdrop_path || posterPath;",
  "",
  "  if (!posterPath && !backdropPath) throw new Error(\"no artwork\");",
  "",
  "  const slug = sourceLabel + \"-\" + String(index + 1).padStart(3, \"0\") + \"-\" + slugify(title);",
  "  const posterRemote = posterPath ? TMDB_IMAGE_BASE + \"/w500\" + posterPath : \"\";",
  "  const backdropRemote = backdropPath ? TMDB_IMAGE_BASE + \"/w1280\" + backdropPath : posterRemote;",
  "",
  "  let posterUrl = posterRemote;",
  "  let backdropUrl = backdropRemote;",
  "",
  "  if (DOWNLOAD_IMAGES) {",
  "    posterUrl = await downloadImage(posterRemote, path.join(POSTER_DIR, slug + \".jpg\"), \"/marvel/posters/\" + slug + \".jpg\");",
  "    backdropUrl = await downloadImage(backdropRemote, path.join(BACKDROP_DIR, slug + \".jpg\"), \"/marvel/backdrops/\" + slug + \".jpg\");",
  "  }",
  "",
  "  return {",
  "    id: \"marvel-preload-\" + slug,",
  "    tmdbId: source?.id || found.id,",
  "    title,",
  "    originalTitle,",
  "    type: entry.mediaType === \"show\" ? \"show\" : \"movie\",",
  "    year: date ? Number(date.slice(0, 4)) : 0,",
  "    genres: detail?.genres?.map((genre) => genre.name) || [\"Marvel\", entry.mediaType === \"show\" ? \"Dizi\" : \"Film\"],",
  "    rating: Number((source?.vote_average || 0).toFixed(1)),",
  "    runtime: entry.runtime || (entry.mediaType === \"show\" ? (detail?.number_of_seasons ? detail.number_of_seasons + \" Sezon\" : \"Marvel\") : runtimeFromMinutes(detail?.runtime)),",
  "    overview: source?.overview || title + \", Marvel kataloğunda yer alan bir \" + (entry.mediaType === \"show\" ? \"dizidir.\" : \"filmdir.\"),",
  "    backdropUrl,",
  "    posterUrl,",
  "    studio: \"marvel_studios\",",
  "    cast: [],",
  "    backdropGradient: \"from-red-950/50 via-zinc-950/95 to-black\",",
  "    mediaSource: \"Marvel\",",
  "    isPopular: true,",
  "    isFeatured: index < 24,",
  "    popularityScore: 12000 - index",
  "  };",
  "}"
].join("\n");

const re = /async function buildEntry\(entry,\s*index,\s*sourceLabel\)\s*\{[\s\S]*?\r?\n\}\r?\n\r?\nasync function buildList/;

if (!re.test(text)) {
  console.error("buildEntry fonksiyonu bulunamadı.");
  process.exit(1);
}

text = text.replace(re, newBuildEntry + "\n\nasync function buildList");

fs.writeFileSync(path, text, "utf8");
console.log("Marvel script optimize edildi: retry kısaldı, istek arası uzadı, detail fallback eklendi.");
