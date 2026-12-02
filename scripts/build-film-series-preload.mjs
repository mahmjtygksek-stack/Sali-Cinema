#!/usr/bin/env node
import fs from "node:fs/promises";
import * as fsSync from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const TMDB_API_BASE = "https://api.themoviedb.org/3";
const TMDB_IMAGE_BASE = "https://image.tmdb.org/t/p";
const OUT_FILE = path.join(ROOT, "src", "filmSeriesPreloaded.ts");
const DOWNLOAD_IMAGES = process.env.DOWNLOAD_LOCAL_IMAGES === "1";
const LIMIT = Number(process.env.FILM_SERIES_LIMIT || 120);
const MOVIE_LIMIT = Number(process.env.FILM_SERIES_MOVIE_LIMIT || 36);
const POSTER_DIR = path.join(ROOT, "public", "film-series", "posters");
const BACKDROP_DIR = path.join(ROOT, "public", "film-series", "backdrops");
const PART_POSTER_DIR = path.join(ROOT, "public", "film-series", "parts", "posters");
const PART_BACKDROP_DIR = path.join(ROOT, "public", "film-series", "parts", "backdrops");

function readToken() {
  const envToken = process.env.VITE_TMDB_TOKEN || process.env.TMDB_TOKEN;
  if (envToken) return envToken.trim();

  try {
    const envPath = path.join(ROOT, ".env.local");
    const envContent = fsSync.readFileSync(envPath, "utf8");
    return envContent
      .split(/\r?\n/)
      .map((line) => line.match(/^\s*(?:VITE_TMDB_TOKEN|TMDB_TOKEN)\s*=\s*(.+?)\s*$/)?.[1])
      .find(Boolean)
      ?.replace(/^["']|["']$/g, "")
      ?.trim() || "";
  } catch {
    return "";
  }
}

const TOKEN = readToken();
if (!TOKEN) {
  console.error("TMDb token bulunamadı. .env.local içine VITE_TMDB_TOKEN=... koy veya TMDB_TOKEN env ver.");
  process.exit(1);
}

function normalize(value = "") {
  return value
    .toLowerCase()
    .replace(/collection|koleksiyonu|\[seri\]|seri|^the\s+/gi, "")
    .replace(/[^a-z0-9ğüşıöç]+/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function slugify(value = "item") {
  return normalize(value).replace(/\s+/g, "-") || "item";
}

function runtimeFromMinutes(minutes) {
  if (!minutes) return "Film";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h}s ${String(m).padStart(2, "0")}dk` : `${m}dk`;
}

async function tmdb(pathname, params = {}) {
  const url = new URL(`${TMDB_API_BASE}${pathname}`);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, String(value));
  }

  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${TOKEN}`, accept: "application/json" }
  });

  if (!response.ok) throw new Error(`${response.status} ${response.statusText} ${url.pathname}`);
  return response.json();
}

async function downloadImage(remoteUrl, localFile, publicUrl) {
  if (!remoteUrl) return "";
  const response = await fetch(remoteUrl);
  if (!response.ok) return remoteUrl;
  await fs.mkdir(path.dirname(localFile), { recursive: true });
  const buffer = Buffer.from(await response.arrayBuffer());
  await fs.writeFile(localFile, buffer);
  return publicUrl;
}

async function readCollectionTerms() {
  const sourcePath = path.join(ROOT, "src", "services", "tmdb.ts");
  const source = await fs.readFile(sourcePath, "utf8");
  const match = source.match(/const\s+POPULAR_COLLECTION_SEARCH_TERMS\s*=\s*\[([\s\S]*?)\];/);
  if (!match) throw new Error("POPULAR_COLLECTION_SEARCH_TERMS listesi src/services/tmdb.ts içinde bulunamadı.");
  const values = [...match[1].matchAll(/"([^"\\]*(?:\\.[^"\\]*)*)"/g)].map((m) => JSON.parse(`"${m[1]}"`));
  return values.filter(Boolean).slice(0, LIMIT);
}

async function findCollection(term, orderIndex) {
  const result = await tmdb("/search/collection", {
    query: term,
    include_adult: "false",
    language: "tr-TR",
    page: 1
  });

  const q = normalize(term);
  const poolWithImages = (result.results || []).filter((item) => item.poster_path || item.backdrop_path);
  const pool = poolWithImages.length ? poolWithImages : (result.results || []);
  const exact = pool.find((item) => normalize(item.name) === q || normalize(item.original_name || "") === q);
  const partial = pool.find((item) => normalize(item.name).includes(q) || q.includes(normalize(item.name)));
  const picked = exact || partial || pool[0];
  if (!picked?.id) return null;

  const details = await tmdb(`/collection/${picked.id}`, { language: "tr-TR" });
  const posterRemote = details.poster_path ? `${TMDB_IMAGE_BASE}/w780${details.poster_path}` : "";
  const backdropRemote = details.backdrop_path ? `${TMDB_IMAGE_BASE}/w1280${details.backdrop_path}` : posterRemote;
  const title = details.name || picked.name || term;
  const slug = `${String(orderIndex + 1).padStart(3, "0")}-${slugify(title)}`;

  let posterUrl = posterRemote;
  let backdropUrl = backdropRemote;
  if (DOWNLOAD_IMAGES) {
    posterUrl = await downloadImage(posterRemote, path.join(POSTER_DIR, `${slug}.jpg`), `/film-series/posters/${slug}.jpg`);
    backdropUrl = await downloadImage(backdropRemote, path.join(BACKDROP_DIR, `${slug}.jpg`), `/film-series/backdrops/${slug}.jpg`);
  }

  const parts = [...(details.parts || [])]
    .filter((part) => !part.adult && part.id && (part.title || part.original_title) && (part.poster_path || part.backdrop_path))
    .sort((a, b) => (a.release_date || "9999").localeCompare(b.release_date || "9999"))
    .slice(0, MOVIE_LIMIT);

  const mediaItems = [];
  for (let partIndex = 0; partIndex < parts.length; partIndex += 1) {
    const part = parts[partIndex];
    const movieTitle = part.original_title || part.title || "Film";
    const partSlug = `${slug}-${String(partIndex + 1).padStart(2, "0")}-${slugify(movieTitle)}`;
    const partPosterRemote = part.poster_path ? `${TMDB_IMAGE_BASE}/w500${part.poster_path}` : "";
    const partBackdropRemote = part.backdrop_path ? `${TMDB_IMAGE_BASE}/w1280${part.backdrop_path}` : partPosterRemote;
    let partPosterUrl = partPosterRemote;
    let partBackdropUrl = partBackdropRemote;

    if (DOWNLOAD_IMAGES) {
      partPosterUrl = await downloadImage(partPosterRemote, path.join(PART_POSTER_DIR, `${partSlug}.jpg`), `/film-series/parts/posters/${partSlug}.jpg`);
      partBackdropUrl = await downloadImage(partBackdropRemote, path.join(PART_BACKDROP_DIR, `${partSlug}.jpg`), `/film-series/parts/backdrops/${partSlug}.jpg`);
    }

    const year = part.release_date ? Number(String(part.release_date).slice(0, 4)) : 0;
    mediaItems.push({
      id: `film-series-part-${part.id}`,
      tmdbId: part.id,
      title: part.original_title || part.title || movieTitle,
      originalTitle: part.original_title || part.title || movieTitle,
      localizedTitle: part.title,
      searchTitles: [...new Set([part.title, part.original_title].filter(Boolean))],
      type: "movie",
      year,
      genres: ["Film Serisi"],
      rating: Number((part.vote_average || 0).toFixed(1)),
      runtime: runtimeFromMinutes(part.runtime),
      overview: part.overview || `${movieTitle}, ${title} koleksiyonu içindeki filmlerden biridir.`,
      backdropUrl: partBackdropUrl,
      posterUrl: partPosterUrl,
      studio: "unknown_studio",
      cast: [],
      backdropGradient: "from-zinc-950/70 via-zinc-950/95 to-black",
      isPopular: true,
      popularityScore: Math.max(1, Math.round(part.vote_count || 0))
    });
  }

  return {
    id: `tmdb-collection-${details.id}`,
    tmdbId: details.id,
    title: details.name || title,
    searchTitles: [...new Set([term, details.name, picked.name, picked.original_name].filter(Boolean))],
    description: details.overview || "Popüler film serilerinden seçilmiş sinematik koleksiyon.",
    backdropUrl,
    posterUrl: posterUrl || backdropUrl,
    mediaIds: [],
    mediaItems,
    popularityScore: 100000 - orderIndex
  };
}

console.log(`Film Serileri preload başlıyor: ${LIMIT} seri`);
const terms = await readCollectionTerms();
const items = [];
const seen = new Set();

for (let index = 0; index < terms.length; index += 1) {
  const term = terms[index];
  try {
    const collection = await findCollection(term, index);
    if (!collection || seen.has(collection.id)) continue;
    seen.add(collection.id);
    items.push(collection);
    console.log(`[${items.length}/${terms.length}] ${collection.title} — ${collection.mediaItems.length} film`);
  } catch (error) {
    console.warn(`Atlandı: ${term}`, error.message);
  }
}

const output = `/**\n * AUTO-GENERATED by scripts/build-film-series-preload.mjs\n * Do not edit by hand.\n */\nimport { Collection } from "./types";\n\nexport const FILM_SERIES_PRELOADED: Collection[] = ${JSON.stringify(items, null, 2)};\n`;

await fs.writeFile(OUT_FILE, output);
console.log(`Tamamlandı: ${OUT_FILE}`);
