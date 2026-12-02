#!/usr/bin/env node
import fs from "node:fs/promises";
import * as fsSync from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const TMDB_API_BASE = "https://api.themoviedb.org/3";
const TMDB_IMAGE_BASE = "https://image.tmdb.org/t/p";
const OUT_FILE = path.join(ROOT, "src", "hboPreloaded.ts");

const DOWNLOAD_IMAGES = process.env.DOWNLOAD_LOCAL_IMAGES === "1";
const POSTER_DIR = path.join(ROOT, "public", "hbo", "posters");
const BACKDROP_DIR = path.join(ROOT, "public", "hbo", "backdrops");

const SERIES_LIMIT = Number(process.env.HBO_SERIES_LIMIT || 300);
const FILMS_DOCS_LIMIT = Number(process.env.HBO_FILMS_DOCS_LIMIT || process.env.HBO_FILM_LIMIT || 800);
const MIN_VOTE_COUNT = Number(process.env.HBO_MIN_VOTE_COUNT || 1);
const MIN_RATING = Number(process.env.HBO_MIN_RATING || 0);

const DISCOVER_DELAY_MS = Number(process.env.HBO_DISCOVER_DELAY_MS || 70);
const DETAIL_DELAY_MS = Number(process.env.HBO_DETAIL_DELAY_MS || 45);

// HBO network IDs.
// 49 = HBO, 3186 = HBO Max / Max tarafı için kullanılır.
const DEFAULT_NETWORK_IDS = [49, 3186];

const EXTRA_NETWORK_IDS = String(process.env.HBO_EXTRA_NETWORK_IDS || "")
  .split(/[|,\s]+/)
  .map((value) => Number(value.trim()))
  .filter(Boolean);

const HBO_NETWORK_IDS = [...new Set([...DEFAULT_NETWORK_IDS, ...EXTRA_NETWORK_IDS])];

// Film / belgesel tarafı production company aramasıyla bulunur.
const DEFAULT_COMPANY_NAMES = [
  "HBO",
  "Home Box Office",
  "HBO Films",
  "HBO Documentary Films",
  "HBO Documentary",
  "HBO Max",
  "Max",
  "Max Originals",
  "WarnerMax",
  "Cinemax",
  "HBO Europe",
  "HBO Latin America",
  "HBO Asia"
];

const EXTRA_COMPANY_NAMES = String(process.env.HBO_EXTRA_COMPANY_NAMES || "")
  .split("|")
  .map((value) => value.trim())
  .filter(Boolean);

const HBO_COMPANY_NAMES = [...new Set([...DEFAULT_COMPANY_NAMES, ...EXTRA_COMPANY_NAMES])];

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
  console.error("TMDb token bulunamadı. .env.local içine VITE_TMDB_TOKEN=... koy.");
  process.exit(1);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function normalize(value = "") {
  return value
    .toLowerCase()
    .replace(/^the\s+/, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function slugify(value = "item") {
  return normalize(value).replace(/\s+/g, "-") || "item";
}

function runtimeFromMinutes(minutes) {
  if (!minutes) return "HBO";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h}s ${String(m).padStart(2, "0")}dk` : `${m}dk`;
}

function imageUrl(size, filePath) {
  return filePath ? `${TMDB_IMAGE_BASE}/${size}${filePath}` : "";
}

async function tmdb(pathname, params = {}) {
  const url = new URL(`${TMDB_API_BASE}${pathname}`);

  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") {
      url.searchParams.set(key, String(value));
    }
  }

  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      accept: "application/json"
    }
  });

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(`${response.status} ${response.statusText} ${url.pathname} ${body.slice(0, 120)}`.trim());
  }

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

async function resolveCompanyIds() {
  const ids = new Set();
  const allowedWords = ["hbo", "home box office", "cinemax", "max", "warnermax"];

  for (const name of HBO_COMPANY_NAMES) {
    try {
      const data = await tmdb("/search/company", {
        query: name,
        page: 1
      });

      for (const company of data.results || []) {
        const normalizedName = normalize(company.name || "");
        if (!normalizedName) continue;

        const wanted = allowedWords.some((word) => (
          normalizedName === word || normalizedName.includes(word)
        ));

        if (wanted) ids.add(company.id);
      }

      await sleep(DISCOVER_DELAY_MS);
    } catch (error) {
      console.warn(`Company arama atlandı (${name}): ${error.message}`);
    }
  }

  const extraCompanyIds = String(process.env.HBO_EXTRA_COMPANY_IDS || "")
    .split(/[|,\s]+/)
    .map((value) => Number(value.trim()))
    .filter(Boolean);

  for (const id of extraCompanyIds) ids.add(id);

  return [...ids];
}

function passesBasicFilter(detail) {
  if (!detail?.id) return false;
  if (!detail.poster_path) return false;
  if ((detail.vote_count || 0) < MIN_VOTE_COUNT) return false;
  if ((detail.vote_average || 0) < MIN_RATING) return false;
  if (detail.adult) return false;
  if (detail.video) return false;
  return true;
}

async function discoverPaged(kind, params, sourceLabel, hardLimit) {
  const collected = [];
  const seen = new Set();
  let page = 1;
  let totalPages = 1;

  while (page <= totalPages && collected.length < hardLimit) {
    try {
      const data = await tmdb(`/discover/${kind}`, {
        include_adult: "false",
        include_null_first_air_dates: "false",
        language: "tr-TR",
        page,
        ...params
      });

      totalPages = Math.min(data.total_pages || 1, 500);

      for (const item of data.results || []) {
        if (!item?.id || seen.has(item.id)) continue;

        seen.add(item.id);
        collected.push({
          id: item.id,
          kind,
          sourceLabel,
          popularity: item.popularity || 0
        });

        if (collected.length >= hardLimit) break;
      }
    } catch (error) {
      console.warn(`Discover hata (${sourceLabel}, page ${page}): ${error.message}`);
      break;
    }

    page += 1;
    await sleep(DISCOVER_DELAY_MS);
  }

  return collected;
}

async function buildEntry(ref, index) {
  const detail = await tmdb(`/${ref.kind}/${ref.id}`, {
    language: "tr-TR",
    append_to_response: "content_ratings,release_dates,images"
  });

  if (!passesBasicFilter(detail)) return null;

  const isMovie = ref.kind === "movie";
  const title = detail.title || detail.name || "HBO";
  const originalTitle = detail.original_title || detail.original_name || title;
  const date = detail.release_date || detail.first_air_date || "";
  const slug = `${String(index + 1).padStart(3, "0")}-${slugify(originalTitle)}`;

  const posterRemote = imageUrl("w500", detail.poster_path);
  const backdropRemote = imageUrl("w1280", detail.backdrop_path) || posterRemote;

  let posterUrl = posterRemote;
  let backdropUrl = backdropRemote;

  if (DOWNLOAD_IMAGES) {
    posterUrl = await downloadImage(
      posterRemote,
      path.join(POSTER_DIR, `${slug}.jpg`),
      `/hbo/posters/${slug}.jpg`
    );

    backdropUrl = await downloadImage(
      backdropRemote,
      path.join(BACKDROP_DIR, `${slug}.jpg`),
      `/hbo/backdrops/${slug}.jpg`
    );
  }

  return {
    id: `hbo-preload-${ref.kind}-${slug}`,
    tmdbId: detail.id,
    title,
    originalTitle,
    type: isMovie ? "movie" : "show",
    year: date ? Number(date.slice(0, 4)) : 0,
    genres: detail.genres?.map((genre) => genre.name) || ["HBO", isMovie ? "Film" : "Dizi"],
    rating: Number((detail.vote_average || 0).toFixed(1)),
    runtime: isMovie
      ? runtimeFromMinutes(detail.runtime)
      : (detail.number_of_seasons ? `${detail.number_of_seasons} Sezon` : "HBO"),
    overview: detail.overview || `${title}, HBO / Max arşiv seçkisinde yer alan içeriklerden biridir.`,
    backdropUrl,
    posterUrl,
    studio: "hbo",
    cast: [],
    backdropGradient: "from-purple-950/45 via-zinc-950/95 to-black",
    mediaSource: "HBO / MAX",
    isPopular: true,
    isFeatured: index < 12,
    popularityScore: Math.round((ref.popularity || 0) * 10) - index
  };
}

function dedupeRefs(refs) {
  const map = new Map();

  for (const ref of refs) {
    const key = `${ref.kind}:${ref.id}`;

    if (!map.has(key)) {
      map.set(key, ref);
    } else {
      const old = map.get(key);
      map.set(key, {
        ...old,
        popularity: Math.max(old.popularity || 0, ref.popularity || 0),
        sourceLabel: old.sourceLabel
      });
    }
  }

  return [...map.values()];
}

async function buildFromRefs(refs, label, limit) {
  const deduped = dedupeRefs(refs)
    .sort((a, b) => (b.popularity || 0) - (a.popularity || 0));

  console.log(`${label}: ${deduped.length} aday, temiz filtre sonrası limit ${limit}`);

  const items = [];
  let checked = 0;

  for (const ref of deduped) {
    if (items.length >= limit) break;

    checked += 1;

    try {
      const item = await buildEntry(ref, items.length);

      if (!item) {
        console.warn(`[${checked}/${deduped.length}] SKIP ${ref.kind}:${ref.id} poster/rating yok`);
        continue;
      }

      items.push(item);
      console.log(`[${items.length}/${limit}] ${item.title}`);
    } catch (error) {
      console.warn(`[${checked}/${deduped.length}] SKIP ${ref.kind}:${ref.id}: ${error.message}`);
    }

    await sleep(DETAIL_DELAY_MS);
  }

  return items;
}

async function main() {
  console.log("HBO clean discover preload başlıyor...");
  console.log(`Network IDs: ${HBO_NETWORK_IDS.join(", ")}`);
  console.log(`Limitler: dizi=${SERIES_LIMIT}, film/belgesel=${FILMS_DOCS_LIMIT}, min vote=${MIN_VOTE_COUNT}`);

  const companyIds = await resolveCompanyIds();
  console.log(`Company IDs: ${companyIds.join(", ") || "bulunamadı"}`);

  const tvRefs = [];

  for (const networkId of HBO_NETWORK_IDS) {
    tvRefs.push(...await discoverPaged("tv", {
      with_networks: networkId,
      sort_by: "popularity.desc",
      "vote_count.gte": MIN_VOTE_COUNT
    }, `network:${networkId}`, SERIES_LIMIT * 3));
  }

  for (const companyId of companyIds) {
    tvRefs.push(...await discoverPaged("tv", {
      with_companies: companyId,
      sort_by: "popularity.desc",
      "vote_count.gte": MIN_VOTE_COUNT
    }, `company-tv:${companyId}`, SERIES_LIMIT * 2));
  }

  const movieRefs = [];

  for (const companyId of companyIds) {
    movieRefs.push(...await discoverPaged("movie", {
      with_companies: companyId,
      sort_by: "popularity.desc",
      "vote_count.gte": MIN_VOTE_COUNT
    }, `company-movie:${companyId}`, FILMS_DOCS_LIMIT * 3));
  }

  const seriesItems = await buildFromRefs(tvRefs, "HBO / Max Dizileri", SERIES_LIMIT);
  const filmsDocsItems = await buildFromRefs(movieRefs, "HBO / Max Filmler & Belgeseller", FILMS_DOCS_LIMIT);

  const output = `/**
 * AUTO-GENERATED by scripts/build-hbo-preload.mjs
 * Clean HBO/Max discover catalog. Do not edit by hand.
 */
import { Media } from "./types";

export const HBO_SERIES_PRELOADED: Media[] = ${JSON.stringify(seriesItems, null, 2)};

export const HBO_FILMS_DOCS_PRELOADED: Media[] = ${JSON.stringify(filmsDocsItems, null, 2)};

export const HBO_PRELOADED: Media[] = [...HBO_SERIES_PRELOADED, ...HBO_FILMS_DOCS_PRELOADED];
`;

  await fs.writeFile(OUT_FILE, output);

  console.log(`\nTamamlandı: ${OUT_FILE}`);
  console.log(`Dizi: ${seriesItems.length} • Film/Belgesel: ${filmsDocsItems.length}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
