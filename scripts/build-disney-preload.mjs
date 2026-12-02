#!/usr/bin/env node
import fs from "node:fs/promises";
import * as fsSync from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const API_BASE = "https://api.themoviedb.org/3";
const IMAGE_BASE = "https://image.tmdb.org/t/p";
const OUT_FILE = path.join(ROOT, "src", "disneyPreloaded.ts");
const MOVIE_LIMIT = Number(process.env.DISNEY_FILM_LIMIT || 300);
const SERIES_LIMIT = Number(process.env.DISNEY_SERIES_LIMIT || 300);
const MOVIE_CANDIDATE_LIMIT = Math.max(MOVIE_LIMIT + 100, 400);
const SERIES_CANDIDATE_LIMIT = Math.max(SERIES_LIMIT + 100, 400);
const COMPANY_IDS = process.env.DISNEY_COMPANY_IDS || "2|3|6125";
const SERIES_NETWORK_IDS = process.env.DISNEY_SERIES_NETWORK_IDS || "2739|54|44";
const TODAY = new Date().toISOString().slice(0, 10);

function readToken() {
  const direct = process.env.VITE_TMDB_TOKEN || process.env.TMDB_TOKEN;
  if (direct) return direct.trim();
  try {
    const content = fsSync.readFileSync(path.join(ROOT, ".env.local"), "utf8");
    return content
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
if (!TOKEN) throw new Error("TMDb token bulunamadı.");

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function tmdb(route, params = {}, attempt = 0) {
  const url = new URL(`${API_BASE}${route}`);
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") {
      url.searchParams.set(key, String(value));
    }
  });

  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${TOKEN}`, accept: "application/json" }
  });
  if (response.ok) return response.json();

  if ((response.status === 429 || response.status >= 500) && attempt < 5) {
    await delay(350 * (2 ** attempt));
    return tmdb(route, params, attempt + 1);
  }
  throw new Error(`${response.status} ${response.statusText}: ${url.pathname}`);
}

async function mapLimit(items, limit, mapper) {
  const results = new Array(items.length);
  let cursor = 0;
  let completed = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const index = cursor++;
      if (index >= items.length) return;
      results[index] = await mapper(items[index], index);
      completed += 1;
      if (completed % 25 === 0 || completed === items.length) {
        console.log(`detaylar ${completed}/${items.length}`);
      }
    }
  });
  await Promise.all(workers);
  return results;
}

async function discoverMovies() {
  const items = [];
  const seen = new Set();
  let page = 1;
  let totalPages = 1;

  while (page <= totalPages && items.length < MOVIE_CANDIDATE_LIMIT) {
    const data = await tmdb("/discover/movie", {
      with_companies: COMPANY_IDS,
      include_adult: "false",
      include_video: "false",
      language: "tr-TR",
      // En yenilerden 300 tane almak eski Disney klasiklerini dışarıda
      // bırakıyordu. Oy sayısı tüm dönemleri aynı havuzda tutuyor.
      sort_by: "vote_count.desc",
      "vote_count.gte": 20,
      "primary_release_date.lte": TODAY,
      page
    });
    totalPages = Math.min(data.total_pages || 1, 500);

    for (const item of data.results || []) {
      if (!item.id || seen.has(item.id) || !item.poster_path || !item.release_date) continue;
      seen.add(item.id);
      items.push(item);
      if (items.length >= MOVIE_CANDIDATE_LIMIT) break;
    }
    page += 1;
    await delay(60);
  }
  return items;
}

async function discoverSeries() {
  const items = [];
  const seen = new Set();
  let page = 1;
  let totalPages = 1;

  while (page <= totalPages && items.length < SERIES_CANDIDATE_LIMIT) {
    const data = await tmdb("/discover/tv", {
      with_networks: SERIES_NETWORK_IDS,
      include_adult: "false",
      include_null_first_air_dates: "false",
      language: "tr-TR",
      sort_by: "vote_count.desc",
      "vote_count.gte": 20,
      "first_air_date.lte": TODAY,
      page
    });
    totalPages = Math.min(data.total_pages || 1, 500);

    for (const item of data.results || []) {
      if (!item.id || seen.has(item.id) || !item.poster_path || !item.first_air_date) continue;
      seen.add(item.id);
      items.push(item);
      if (items.length >= SERIES_CANDIDATE_LIMIT) break;
    }
    page += 1;
    await delay(60);
  }
  return items;
}

function runtimeText(minutes) {
  if (!minutes) return "Disney";
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return hours ? `${hours}s ${mins}dk` : `${mins}dk`;
}

function certification(details) {
  const countries = details.release_dates?.results || [];
  const preferred = countries.find((item) => item.iso_3166_1 === "TR")
    || countries.find((item) => item.iso_3166_1 === "US");
  return preferred?.release_dates?.find((item) => item.certification)?.certification || "Genel İzleyici";
}

function buildMedia(details, index) {
  const genreIds = (details.genres || []).map((genre) => genre.id);
  if (
    !details.poster_path ||
    !details.release_date ||
    details.release_date > TODAY ||
    (details.vote_count || 0) < 20 ||
    genreIds.includes(99) ||
    !details.runtime ||
    details.runtime < 40
  ) return null;

  const title = details.title || details.original_title || "Disney";
  const rating = Number((details.vote_average || 0).toFixed(1));
  const posterUrl = `${IMAGE_BASE}/w780${details.poster_path}`;
  const backdropUrl = details.backdrop_path
    ? `${IMAGE_BASE}/w1280${details.backdrop_path}`
    : posterUrl;

  return {
    id: `disney-preload-movie-${details.id}`,
    tmdbId: details.id,
    title,
    originalTitle: details.original_title || title,
    type: "movie",
    year: Number(details.release_date.slice(0, 4)) || 0,
    releaseDate: details.release_date,
    genres: (details.genres || []).map((genre) => genre.name),
    rating,
    tmdbRating: rating,
    runtime: runtimeText(details.runtime),
    certification: certification(details),
    mediaSource: "Disney",
    overview: details.overview || `${title}, Walt Disney arşivinde yer alan yapımlardan biridir.`,
    backdropUrl,
    cardBackdropUrl: backdropUrl,
    heroBackdropUrl: details.backdrop_path
      ? `${IMAGE_BASE}/original${details.backdrop_path}`
      : backdropUrl,
    posterUrl,
    studio: "disney",
    studioName: "Walt Disney Pictures",
    director: "",
    cast: [],
    backdropGradient: "from-sky-950/65 via-blue-950/95 to-black",
    isPopular: true,
    isFeatured: index < 18,
    popularityScore: 10000 - index
  };
}

function seriesCertification(details) {
  const countries = details.content_ratings?.results || [];
  return countries.find((item) => item.iso_3166_1 === "TR")?.rating
    || countries.find((item) => item.iso_3166_1 === "US")?.rating
    || "Genel İzleyici";
}

function buildSeriesMedia(details, index) {
  const genreIds = (details.genres || []).map((genre) => genre.id);
  if (
    !details.poster_path ||
    !details.first_air_date ||
    details.first_air_date > TODAY ||
    (details.vote_count || 0) < 20 ||
    genreIds.includes(99) ||
    !details.number_of_episodes
  ) return null;

  const title = details.name || details.original_name || "Disney";
  const rating = Number((details.vote_average || 0).toFixed(1));
  const posterUrl = `${IMAGE_BASE}/w780${details.poster_path}`;
  const backdropUrl = details.backdrop_path
    ? `${IMAGE_BASE}/w1280${details.backdrop_path}`
    : posterUrl;

  return {
    id: `disney-preload-series-${details.id}`,
    tmdbId: details.id,
    title,
    originalTitle: details.original_name || title,
    type: "show",
    year: Number(details.first_air_date.slice(0, 4)) || 0,
    releaseDate: details.first_air_date,
    genres: (details.genres || []).map((genre) => genre.name),
    rating,
    tmdbRating: rating,
    runtime: details.number_of_seasons ? `${details.number_of_seasons} Sezon` : "Disney+",
    certification: seriesCertification(details),
    mediaSource: "Disney+",
    overview: details.overview || `${title}, Disney dizi arşivinde yer alan yapımlardan biridir.`,
    backdropUrl,
    cardBackdropUrl: backdropUrl,
    heroBackdropUrl: details.backdrop_path
      ? `${IMAGE_BASE}/original${details.backdrop_path}`
      : backdropUrl,
    posterUrl,
    studio: "disney",
    studioName: "Disney",
    director: "",
    cast: [],
    backdropGradient: "from-sky-950/65 via-blue-950/95 to-black",
    isPopular: true,
    isFeatured: index < 18,
    popularityScore: 12000 - index
  };
}

console.log(`Disney filmleri hazırlanıyor (limit ${MOVIE_LIMIT})...`);
const discoveredMovies = await discoverMovies();
console.log(`${discoveredMovies.length} film adayı bulundu.`);
const movieDetails = await mapLimit(
  discoveredMovies,
  12,
  (item) => tmdb(`/movie/${item.id}`, {
    language: "tr-TR",
    append_to_response: "release_dates"
  })
);

const films = movieDetails
  .map(buildMedia)
  .filter(Boolean)
  .slice(0, MOVIE_LIMIT)
  .sort((a, b) => (b.releaseDate || "").localeCompare(a.releaseDate || ""));

console.log(`Disney dizileri hazırlanıyor (limit ${SERIES_LIMIT})...`);
const discoveredSeries = await discoverSeries();
console.log(`${discoveredSeries.length} dizi adayı bulundu.`);
const seriesDetails = await mapLimit(
  discoveredSeries,
  12,
  (item) => tmdb(`/tv/${item.id}`, {
    language: "tr-TR",
    append_to_response: "content_ratings"
  })
);

const series = seriesDetails
  .map(buildSeriesMedia)
  .filter(Boolean)
  .slice(0, SERIES_LIMIT)
  .sort((a, b) => (b.releaseDate || "").localeCompare(a.releaseDate || ""));

const output = `/**
 * AUTO-GENERATED by scripts/build-disney-preload.mjs
 * Walt Disney Pictures, Pixar and Walt Disney Animation film archive.
 */
import type { Media } from "./types";

export const DISNEY_SERIES_PRELOADED: Media[] = ${JSON.stringify(series, null, 2)};

export const DISNEY_FILMS_PRELOADED: Media[] = ${JSON.stringify(films, null, 2)};

export const DISNEY_PRELOADED: Media[] = [...DISNEY_SERIES_PRELOADED, ...DISNEY_FILMS_PRELOADED];
`;

await fs.writeFile(OUT_FILE, output, "utf8");
console.log(`Tamamlandı: ${series.length} dizi, ${films.length} film -> ${OUT_FILE}`);
