#!/usr/bin/env node
import fs from "node:fs/promises";
import * as fsSync from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const TMDB_API_BASE = "https://api.themoviedb.org/3";
const TMDB_IMAGE_BASE = "https://image.tmdb.org/t/p";
const OUT_FILE = path.join(ROOT, "src", "a24Preloaded.ts");
const DOWNLOAD_IMAGES = process.env.DOWNLOAD_LOCAL_IMAGES === "1";
const POSTER_DIR = path.join(ROOT, "public", "a24", "posters");
const BACKDROP_DIR = path.join(ROOT, "public", "a24", "backdrops");

const A24_COMPANY_ID = process.env.A24_COMPANY_ID || "41077";
const FILM_LIMIT = Number(process.env.A24_FILM_LIMIT || 300);
const SERIES_LIMIT = Number(process.env.A24_SERIES_LIMIT || 100);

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
  return value.toLowerCase().replace(/^the\s+/, "").replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim();
}

function slugify(value = "item") {
  return normalize(value).replace(/\s+/g, "-") || "item";
}

function runtimeFromMinutes(minutes) {
  if (!minutes) return "A24";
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

// Pull every page from a discover endpoint until we hit the limit or run out.
async function discoverAll(kind, limit) {
  const isMovie = kind === "movie";
  const sortBy = isMovie ? "primary_release_date.desc" : "first_air_date.desc";
  const collected = [];
  const seen = new Set();
  let page = 1;
  let totalPages = 1;

  while (page <= totalPages && collected.length < limit) {
    const data = await tmdb(`/discover/${kind}`, {
      with_companies: A24_COMPANY_ID,
      include_adult: "false",
      language: "tr-TR",
      sort_by: sortBy,
      page
    });

    totalPages = Math.min(data.total_pages || 1, 500);

    for (const item of data.results || []) {
      if (!item?.id || seen.has(item.id)) continue;
      seen.add(item.id);
      collected.push(item);
      if (collected.length >= limit) break;
    }

    page += 1;
    await new Promise((resolve) => setTimeout(resolve, 80));
  }

  return collected;
}

async function buildEntry(listItem, kind, index) {
  const isMovie = kind === "movie";
  let detail = null;
  try {
    detail = await tmdb(`/${kind}/${listItem.id}`, {
      language: "tr-TR",
      append_to_response: "content_ratings,release_dates"
    });
  } catch {
    detail = null;
  }

  const source = detail || listItem;
  const title = source.title || source.name || "A24";
  const originalTitle = source.original_title || source.original_name || title;
  const date = source.release_date || source.first_air_date || "";
// Boş / eksik TMDb kayıtlarını ele
if (!source.poster_path) return null;

// Rating tamamen boşsa ve oy yoksa ele
if ((source.vote_average || 0) <= 0 && (source.vote_count || 0) <= 0) return null;
  const slug = `${String(index + 1).padStart(2, "0")}-${slugify(originalTitle)}`;
  const posterRemote = source.poster_path ? `${TMDB_IMAGE_BASE}/w500${source.poster_path}` : "";
  const backdropRemote = source.backdrop_path ? `${TMDB_IMAGE_BASE}/w1280${source.backdrop_path}` : posterRemote;
  let posterUrl = posterRemote;
  let backdropUrl = backdropRemote;

  if (DOWNLOAD_IMAGES) {
    posterUrl = await downloadImage(posterRemote, path.join(POSTER_DIR, `${slug}.jpg`), `/a24/posters/${slug}.jpg`);
    backdropUrl = await downloadImage(backdropRemote, path.join(BACKDROP_DIR, `${slug}.jpg`), `/a24/backdrops/${slug}.jpg`);
  }

  return {
    id: `a24-preload-${kind}-${slug}`,
    tmdbId: source.id,
    title,
    originalTitle,
    type: isMovie ? "movie" : "show",
    year: date ? Number(date.slice(0, 4)) : 0,
    genres: detail?.genres?.map((genre) => genre.name) || ["A24", isMovie ? "Film" : "Dizi"],
    rating: Number((source.vote_average || 0).toFixed(1)),
    runtime: isMovie
      ? runtimeFromMinutes(detail?.runtime)
      : (detail?.number_of_seasons ? `${detail.number_of_seasons} Sezon` : "A24"),
    overview: source.overview || `${title}, A24 seçkisinde yer alan yapımlardan biridir.`,
    backdropUrl,
    posterUrl,
    studio: "a24",
    cast: [],
    backdropGradient: "from-zinc-950/70 via-neutral-950/95 to-black",
    mediaSource: "A24",
    isPopular: true,
    isFeatured: index < 10,
    popularityScore: 9000 - index
  };
}

async function buildList(kind, limit, label) {
  console.log(`A24 ${label}: TMDb'den çekiliyor (limit ${limit})...`);
  const listItems = await discoverAll(kind, limit);
  console.log(`A24 ${label}: ${listItems.length} başlık bulundu, detaylar alınıyor...`);

  const items = [];
  for (let index = 0; index < listItems.length; index += 1) {
    const item = await buildEntry(listItems[index], kind, index);
if (!item) {
  console.log(`[${index + 1}/${listItems.length}] boş/eksik kayıt atlandı`);
  continue;
}
items.push(item);
    console.log(`[${index + 1}/${listItems.length}] ${item.title}`);
    await new Promise((resolve) => setTimeout(resolve, 60));
  }
  return items;
}

const filmItems = await buildList("movie", FILM_LIMIT, "Filmler");
const seriesItems = await buildList("tv", SERIES_LIMIT, "Diziler");

const output = `/**\n * AUTO-GENERATED by scripts/build-a24-preload.mjs\n * Do not edit by hand.\n */\nimport { Media } from "./types";\n\nexport const A24_FILMS_PRELOADED: Media[] = ${JSON.stringify(filmItems, null, 2)};\n\nexport const A24_SERIES_PRELOADED: Media[] = ${JSON.stringify(seriesItems, null, 2)};\n\nexport const A24_PRELOADED: Media[] = [...A24_FILMS_PRELOADED, ...A24_SERIES_PRELOADED];\n`;
await fs.writeFile(OUT_FILE, output);
console.log(`\nTamamlandı: ${OUT_FILE}`);
console.log(`Film: ${filmItems.length} • Dizi: ${seriesItems.length}`);
