#!/usr/bin/env node
import fs from "node:fs/promises";
import * as fsSync from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const TMDB_API_BASE = "https://api.themoviedb.org/3";
const TMDB_IMAGE_BASE = "https://image.tmdb.org/t/p";
const OUT_FILE = path.join(ROOT, "src", "netflixPreloaded.ts");
const DOWNLOAD_IMAGES = process.env.DOWNLOAD_LOCAL_IMAGES === "1";
const WATCH_REGION = process.env.NETFLIX_WATCH_REGION || "GB";
const NETFLIX_PROVIDER_ID = process.env.NETFLIX_PROVIDER_ID || "8";
const SERIES_LIMIT = Number(process.env.NETFLIX_SERIES_LIMIT || process.env.NETFLIX_LIMIT || 2200);
const MOVIES_LIMIT = Number(process.env.NETFLIX_MOVIES_LIMIT || process.env.NETFLIX_LIMIT || 4200);
const POSTER_DIR = path.join(ROOT, "public", "netflix", "posters");
const BACKDROP_DIR = path.join(ROOT, "public", "netflix", "backdrops");
const TODAY = new Date().toISOString().slice(0, 10);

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
    .replace(/^the\s+/, "")
    .replace(/[^a-z0-9ğüşıöç]+/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function slugify(value = "item") {
  return normalize(value).replace(/\s+/g, "-") || "item";
}

function runtimeFromMinutes(minutes, fallback = "Netflix") {
  if (!minutes) return fallback;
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

  try {
    const response = await fetch(remoteUrl);
    if (!response.ok) return remoteUrl;
    await fs.mkdir(path.dirname(localFile), { recursive: true });
    const buffer = Buffer.from(await response.arrayBuffer());
    await fs.writeFile(localFile, buffer);
    return publicUrl;
  } catch {
    return remoteUrl;
  }
}

async function discoverNetflix(kind, limit) {
  const items = [];
  const seen = new Set();
  const pageLimit = Math.min(500, Math.ceil(limit / 20) + 8);

  for (let page = 1; page <= pageLimit && items.length < limit; page += 1) {
    const result = await tmdb(`/discover/${kind}`, {
      with_watch_providers: NETFLIX_PROVIDER_ID,
      watch_region: WATCH_REGION,
      with_watch_monetization_types: "flatrate",
      sort_by: "popularity.desc",
      include_adult: "false",
      include_null_first_air_dates: kind === "tv" ? "false" : undefined,
      "first_air_date.lte": kind === "tv" ? TODAY : undefined,
      "release_date.lte": kind === "movie" ? TODAY : undefined,
      language: "tr-TR",
      page
    });

    for (const item of result.results || []) {
      if (seen.has(item.id)) continue;
      if (!item.poster_path && !item.backdrop_path) continue;
      seen.add(item.id);
      items.push(item);
      if (items.length >= limit) break;
    }

    if (page >= (result.total_pages || 1)) break;
    await new Promise((resolve) => setTimeout(resolve, 80));
  }

  return items;
}

async function buildEntry(item, kind, index) {
  const detail = await tmdb(`/${kind}/${item.id}`, {
    language: "tr-TR",
    append_to_response: kind === "movie" ? "release_dates,images" : "content_ratings,images"
  });
  const isMovie = kind === "movie";
  const title = detail?.title || detail?.name || item.title || item.name || "Netflix";
  const originalTitle = detail?.original_title || detail?.original_name || detail?.title || detail?.name || title;
  const date = detail?.release_date || detail?.first_air_date || item.release_date || item.first_air_date || "";
  const slug = `${isMovie ? "movie" : "series"}-${String(index + 1).padStart(3, "0")}-${slugify(originalTitle)}`;
  const posterPath = detail?.poster_path || item.poster_path;
  const backdropPath = detail?.backdrop_path || item.backdrop_path || posterPath;
  const posterRemote = posterPath ? `${TMDB_IMAGE_BASE}/w500${posterPath}` : "";
  const backdropRemote = backdropPath ? `${TMDB_IMAGE_BASE}/w1280${backdropPath}` : posterRemote;
  let posterUrl = posterRemote;
  let backdropUrl = backdropRemote;

  if (DOWNLOAD_IMAGES) {
    posterUrl = await downloadImage(posterRemote, path.join(POSTER_DIR, `${slug}.jpg`), `/netflix/posters/${slug}.jpg`);
    backdropUrl = await downloadImage(backdropRemote, path.join(BACKDROP_DIR, `${slug}.jpg`), `/netflix/backdrops/${slug}.jpg`);
  }

  return {
    id: `netflix-preload-${slug}`,
    tmdbId: detail?.id || item.id,
    title,
    originalTitle,
    type: isMovie ? "movie" : "show",
    year: date ? Number(date.slice(0, 4)) : 0,
    genres: detail?.genres?.map((genre) => genre.name) || ["Netflix", isMovie ? "Film" : "Dizi"],
    rating: Number((detail?.vote_average || item.vote_average || 0).toFixed(1)),
    runtime: isMovie
      ? runtimeFromMinutes(detail?.runtime, "Netflix")
      : (detail?.number_of_seasons ? `${detail.number_of_seasons} Sezon` : "Netflix"),
    overview: detail?.overview || item.overview || `${title}, Netflix kataloğunda yer alan ${isMovie ? "filmlerden" : "dizilerden"} biridir.`,
    backdropUrl,
    posterUrl,
    studio: "netflix",
    cast: [],
    backdropGradient: "from-red-950/45 via-zinc-950/95 to-black",
    mediaSource: `Netflix ${WATCH_REGION}`,
    isPopular: true,
    isFeatured: index < 18,
    popularityScore: 12000 - index
  };
}

async function buildList(kind, limit, label) {
  console.log(`Netflix ${label} discover: hedef ${limit}`);
  const discovered = await discoverNetflix(kind, limit);
  console.log(`Netflix ${label}: ${discovered.length} aday bulundu`);

  const items = [];
  for (let index = 0; index < discovered.length; index += 1) {
    try {
      const media = await buildEntry(discovered[index], kind, index);
      items.push(media);
      console.log(`[${index + 1}/${discovered.length}] ${media.title}`);
    } catch (error) {
      console.warn(`[${index + 1}/${discovered.length}] Atlandı: ${discovered[index].title || discovered[index].name} - ${error.message}`);
    }

    await new Promise((resolve) => setTimeout(resolve, 45));
  }

  return items;
}

const seriesItems = await buildList("tv", SERIES_LIMIT, "Diziler");
const movieItems = await buildList("movie", MOVIES_LIMIT, "Filmler");
const items = [...seriesItems, ...movieItems];

const output = `/**\n * AUTO-GENERATED by scripts/build-netflix-preload.mjs\n * Do not edit by hand.\n */\nimport { Media } from "./types";\n\nexport const NETFLIX_SERIES_PRELOADED: Media[] = ${JSON.stringify(seriesItems, null, 2)};\n\nexport const NETFLIX_MOVIES_PRELOADED: Media[] = ${JSON.stringify(movieItems, null, 2)};\n\nexport const NETFLIX_PRELOADED: Media[] = [...NETFLIX_SERIES_PRELOADED, ...NETFLIX_MOVIES_PRELOADED];\n`;

await fs.writeFile(OUT_FILE, output);
console.log(`Tamamlandı: ${OUT_FILE}`);
console.log(`Netflix toplam: ${items.length} içerik (${seriesItems.length} dizi, ${movieItems.length} film)`);
