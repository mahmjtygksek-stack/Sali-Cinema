#!/usr/bin/env node
import fs from "node:fs/promises";
import * as fsSync from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(SCRIPT_DIR, "..");
const TMDB_API_BASE = "https://api.themoviedb.org/3";
const TMDB_IMAGE_BASE = "https://image.tmdb.org/t/p";
const OUT_FILE = path.join(ROOT, "src", "marvelChronologyPreloaded.ts");

const DOWNLOAD_IMAGES = process.env.DOWNLOAD_LOCAL_IMAGES === "1";
const POSTER_DIR = path.join(ROOT, "public", "marvel", "posters");
const BACKDROP_DIR = path.join(ROOT, "public", "marvel", "backdrops");

const MOVIE_LIMIT = Number(process.env.MARVEL_MOVIE_LIMIT || 160);
const SERIES_LIMIT = Number(process.env.MARVEL_SERIES_LIMIT || 100);

const MCU_CHRONOLOGY_ENTRIES = [
  { title: "Captain America: The First Avenger", mediaType: "movie" },
  { title: "Captain Marvel", mediaType: "movie" },
  { title: "Iron Man", mediaType: "movie", tmdbId: 1726 },
  { title: "Iron Man 2", mediaType: "movie" },
  { title: "The Incredible Hulk", mediaType: "movie" },
  { title: "Thor", mediaType: "movie" },
  { title: "The Avengers", mediaType: "movie", tmdbId: 24428 },
  { title: "Thor: The Dark World", mediaType: "movie" },
  { title: "Iron Man 3", mediaType: "movie" },
  { title: "Captain America: The Winter Soldier", mediaType: "movie" },
  { title: "Guardians of the Galaxy", mediaType: "movie", displayTitle: "Guardians of the Galaxy Vol. 1" },
  { title: "Guardians of the Galaxy Vol. 2", mediaType: "movie" },
  { title: "I Am Groot", mediaType: "show", runtime: "Disney+" },
  { title: "Avengers: Age of Ultron", mediaType: "movie" },
  { title: "Ant-Man", mediaType: "movie" },
  { title: "Captain America: Civil War", mediaType: "movie" },
  { title: "Spider-Man: Homecoming", mediaType: "movie" },
  { title: "Doctor Strange", mediaType: "movie" },
  { title: "Black Widow", mediaType: "movie" },
  { title: "Black Panther", mediaType: "movie" },
  { title: "Thor: Ragnarok", mediaType: "movie" },
  { title: "Ant-Man and the Wasp", mediaType: "movie" },
  { title: "Avengers: Infinity War", mediaType: "movie" },
  { title: "Avengers: Endgame", mediaType: "movie" },
  { title: "WandaVision", mediaType: "show", runtime: "Disney+" },
  { title: "Loki", mediaType: "show", runtime: "Disney+" },
  { title: "Loki", mediaType: "show", displayTitle: "Loki 2. Sezon", runtime: "Disney+" },
  { title: "What If...?", mediaType: "show", runtime: "Disney+" },
  { title: "The Falcon and the Winter Soldier", mediaType: "show", runtime: "Disney+" },
  { title: "Shang-Chi and the Legend of the Ten Rings", mediaType: "movie" },
  { title: "Spider-Man: Far From Home", mediaType: "movie" },
  { title: "Spider-Man: No Way Home", mediaType: "movie" },
  { title: "Eternals", mediaType: "movie" },
  { title: "Doctor Strange in the Multiverse of Madness", mediaType: "movie" },
  { title: "Hawkeye", mediaType: "show", runtime: "Disney+" },
  { title: "Moon Knight", mediaType: "show", runtime: "Disney+" },
  { title: "Black Panther: Wakanda Forever", mediaType: "movie" },
  { title: "She-Hulk: Attorney at Law", mediaType: "show", runtime: "Disney+" },
  { title: "Ms. Marvel", mediaType: "show", runtime: "Disney+" },
  { title: "Thor: Love and Thunder", mediaType: "movie" },
  { title: "Werewolf by Night", mediaType: "movie", runtime: "Disney+" },
  { title: "Ant-Man and the Wasp: Quantumania", mediaType: "movie" },
  { title: "The Guardians of the Galaxy Holiday Special", mediaType: "movie", runtime: "Disney+" },
  { title: "Guardians of the Galaxy Vol. 3", mediaType: "movie" },
  { title: "Secret Invasion", mediaType: "show", runtime: "Disney+" },
  { title: "The Marvels", mediaType: "movie" },
  { title: "Echo", mediaType: "show", runtime: "Disney+" },
  { title: "Agatha All Along", mediaType: "show", runtime: "Disney+" },
  { title: "Deadpool & Wolverine", mediaType: "movie" },
  { title: "Captain America: Brave New World", mediaType: "movie" },
  { title: "Thunderbolts*", mediaType: "movie", tmdbId: 986056 },
  { title: "Daredevil: Born Again", mediaType: "show", runtime: "Disney+" },
  { title: "Ironheart", mediaType: "show", runtime: "Disney+" },
  { title: "Your Friendly Neighborhood Spider-Man", query: ["Spider-Man Freshman Year", "Your Friendly Neighborhood Spider-Man"], mediaType: "show", runtime: "Disney+" },
  { title: "Marvel Zombies", mediaType: "show", runtime: "Disney+" },
  { title: "The Fantastic Four: First Steps", mediaType: "movie" }
];

const MARVEL_MOVIE_ENTRIES = [
  ...MCU_CHRONOLOGY_ENTRIES.filter((entry) => entry.mediaType === "movie"),

  { title: "X-Men", mediaType: "movie" },
  { title: "X2", mediaType: "movie" },
  { title: "X-Men: The Last Stand", mediaType: "movie" },
  { title: "X-Men Origins: Wolverine", mediaType: "movie" },
  { title: "X-Men: First Class", mediaType: "movie" },
  { title: "The Wolverine", mediaType: "movie" },
  { title: "X-Men: Days of Future Past", mediaType: "movie" },
  { title: "Deadpool", mediaType: "movie" },
  { title: "X-Men: Apocalypse", mediaType: "movie" },
  { title: "Logan", mediaType: "movie" },
  { title: "Deadpool 2", mediaType: "movie" },
  { title: "Dark Phoenix", mediaType: "movie" },
  { title: "The New Mutants", mediaType: "movie" },

  { title: "Spider-Man", mediaType: "movie" },
  { title: "Spider-Man 2", mediaType: "movie" },
  { title: "Spider-Man 3", mediaType: "movie" },
  { title: "The Amazing Spider-Man", mediaType: "movie" },
  { title: "The Amazing Spider-Man 2", mediaType: "movie" },
  { title: "Spider-Man: Into the Spider-Verse", mediaType: "movie" },
  { title: "Spider-Man: Across the Spider-Verse", mediaType: "movie" },
  { title: "Venom", mediaType: "movie" },
  { title: "Venom: Let There Be Carnage", mediaType: "movie" },
  { title: "Morbius", mediaType: "movie" },
  { title: "Madame Web", mediaType: "movie" },
  { title: "Kraven the Hunter", mediaType: "movie" },
  { title: "Venom: The Last Dance", mediaType: "movie" },

  { title: "Fantastic Four", mediaType: "movie", query: ["Fantastic Four 2005"] },
  { title: "Fantastic Four: Rise of the Silver Surfer", mediaType: "movie" },
  { title: "Fantastic Four", mediaType: "movie", query: ["Fant4stic", "Fantastic Four 2015"], displayTitle: "Fantastic Four (2015)" },

  { title: "Blade", mediaType: "movie", query: ["Blade 1998"] },
  { title: "Blade II", mediaType: "movie" },
  { title: "Blade: Trinity", mediaType: "movie" },
  { title: "Daredevil", mediaType: "movie", query: ["Daredevil 2003"] },
  { title: "Elektra", mediaType: "movie", query: ["Elektra 2005"] },
  { title: "The Punisher", mediaType: "movie", query: ["The Punisher 2004"] },
  { title: "Punisher: War Zone", mediaType: "movie" },
  { title: "Ghost Rider", mediaType: "movie" },
  { title: "Ghost Rider: Spirit of Vengeance", mediaType: "movie" },
  { title: "Hulk", mediaType: "movie", query: ["Hulk 2003"] },
  { title: "Howard the Duck", mediaType: "movie" },
  { title: "Man-Thing", mediaType: "movie" },
  { title: "The Punisher", mediaType: "movie", query: ["The Punisher 1989"], displayTitle: "The Punisher (1989)" },
  { title: "Captain America", mediaType: "movie", query: ["Captain America 1990"], displayTitle: "Captain America (1990)" },

  { title: "Doctor Strange", mediaType: "movie", query: ["Dr. Strange 1978"], displayTitle: "Dr. Strange (1978)" },
  { title: "The Trial of the Incredible Hulk", mediaType: "movie" },
  { title: "The Return of the Incredible Hulk", mediaType: "movie" },
  { title: "The Death of the Incredible Hulk", mediaType: "movie" },
  { title: "Generation X", mediaType: "movie" },
  { title: "Nick Fury: Agent of S.H.I.E.L.D.", mediaType: "movie" },

  { title: "Ultimate Avengers: The Movie", mediaType: "movie" },
  { title: "Ultimate Avengers 2", mediaType: "movie" },
  { title: "The Invincible Iron Man", mediaType: "movie" },
  { title: "Doctor Strange: The Sorcerer Supreme", mediaType: "movie" },
  { title: "Next Avengers: Heroes of Tomorrow", mediaType: "movie" },
  { title: "Hulk Vs.", mediaType: "movie" },
  { title: "Planet Hulk", mediaType: "movie" },
  { title: "Thor: Tales of Asgard", mediaType: "movie" },
  { title: "Iron Man: Rise of Technovore", mediaType: "movie" },
  { title: "Avengers Confidential: Black Widow & Punisher", mediaType: "movie" },
  { title: "Iron Man & Hulk: Heroes United", mediaType: "movie" },
  { title: "Iron Man & Captain America: Heroes United", mediaType: "movie" },
  { title: "Marvel Super Hero Adventures: Frost Fight!", mediaType: "movie" },
  { title: "Hulk: Where Monsters Dwell", mediaType: "movie" },
  { title: "Marvel Rising: Secret Warriors", mediaType: "movie" },
  { title: "Marvel Rising: Chasing Ghosts", mediaType: "movie" },
  { title: "Marvel Rising: Heart of Iron", mediaType: "movie" },
  { title: "Marvel Rising: Battle of the Bands", mediaType: "movie" },
  { title: "Marvel Rising: Operation Shuri", mediaType: "movie" },
  { title: "Marvel Rising: Playing with Fire", mediaType: "movie" },
  { title: "Lego Marvel Super Heroes: Maximum Overload", mediaType: "movie" },
  { title: "Lego Marvel Super Heroes: Avengers Reassembled!", mediaType: "movie" },
  { title: "LEGO Marvel Super Heroes: Black Panther - Trouble in Wakanda", mediaType: "movie" },
  { title: "LEGO Marvel Avengers: Code Red", mediaType: "movie" }
];

const MARVEL_SERIES_ENTRIES = [
  ...MCU_CHRONOLOGY_ENTRIES.filter((entry) => entry.mediaType === "show"),

  { title: "Daredevil", mediaType: "show", query: ["Marvel's Daredevil"] },
  { title: "Jessica Jones", mediaType: "show", query: ["Marvel's Jessica Jones"] },
  { title: "Luke Cage", mediaType: "show", query: ["Marvel's Luke Cage"] },
  { title: "Iron Fist", mediaType: "show", query: ["Marvel's Iron Fist"] },
  { title: "The Defenders", mediaType: "show", query: ["Marvel's The Defenders"] },
  { title: "The Punisher", mediaType: "show", query: ["Marvel's The Punisher"] },
  { title: "Agents of S.H.I.E.L.D.", mediaType: "show", query: ["Marvel's Agents of S.H.I.E.L.D."] },
  { title: "Agent Carter", mediaType: "show", query: ["Marvel's Agent Carter"] },
  { title: "Inhumans", mediaType: "show", query: ["Marvel's Inhumans"] },
  { title: "Runaways", mediaType: "show", query: ["Marvel's Runaways"] },
  { title: "Cloak & Dagger", mediaType: "show", query: ["Marvel's Cloak & Dagger"] },
  { title: "Helstrom", mediaType: "show" },
  { title: "Legion", mediaType: "show" },
  { title: "The Gifted", mediaType: "show" },
  { title: "M.O.D.O.K.", mediaType: "show" },
  { title: "Hit-Monkey", mediaType: "show" },

  { title: "X-Men", mediaType: "show", query: ["X-Men: The Animated Series"] },
  { title: "X-Men: Evolution", mediaType: "show" },
  { title: "Wolverine and the X-Men", mediaType: "show" },
  { title: "X-Men '97", mediaType: "show" },
  { title: "Spider-Man", mediaType: "show", query: ["Spider-Man: The Animated Series"] },
  { title: "The Spectacular Spider-Man", mediaType: "show" },
  { title: "Ultimate Spider-Man", mediaType: "show" },
  { title: "Marvel's Spider-Man", mediaType: "show" },
  { title: "Spider-Man and His Amazing Friends", mediaType: "show" },
  { title: "Spider-Man Unlimited", mediaType: "show" },
  { title: "The Avengers: Earth's Mightiest Heroes", mediaType: "show" },
  { title: "Avengers Assemble", mediaType: "show" },
  { title: "The Super Hero Squad Show", mediaType: "show" },
  { title: "Hulk and the Agents of S.M.A.S.H.", mediaType: "show" },
  { title: "Guardians of the Galaxy", mediaType: "show", query: ["Marvel's Guardians of the Galaxy"] },
  { title: "Iron Man: Armored Adventures", mediaType: "show" },
  { title: "Fantastic Four", mediaType: "show", query: ["Fantastic Four: World's Greatest Heroes"] },
  { title: "Silver Surfer", mediaType: "show" },
  { title: "The Incredible Hulk", mediaType: "show", query: ["The Incredible Hulk 1996"] },
  { title: "Iron Man", mediaType: "show", query: ["Iron Man 1994"] },
  { title: "The Fantastic Four", mediaType: "show", query: ["Fantastic Four 1994"] },
  { title: "Blade", mediaType: "show", query: ["Blade: The Series"] },
  { title: "Moon Girl and Devil Dinosaur", mediaType: "show" },
  { title: "Marvel Rising: Initiation", mediaType: "show" },
  { title: "Marvel's Avengers: Secret Wars", mediaType: "show" },
  { title: "Marvel Battleworld: Mystery of the Thanostones", mediaType: "show" },
  { title: "Marvel's 616", mediaType: "show" },
  { title: "Marvel Studios: Legends", mediaType: "show" },
  { title: "Marvel Studios: Assembled", mediaType: "show" },
  { title: "The Incredible Hulk", mediaType: "show", query: ["The Incredible Hulk 1977"] },
  { title: "The Amazing Spider-Man", mediaType: "show", query: ["The Amazing Spider-Man 1977"] },
  { title: "Mutant X", mediaType: "show" },
  { title: "Powerless", mediaType: "show" },
  { title: "Big Hero 6 The Series", mediaType: "show" },
  { title: "Baymax!", mediaType: "show" },
  { title: "Marvel Disk Wars: The Avengers", mediaType: "show" },
  { title: "Marvel Future Avengers", mediaType: "show" },
  { title: "Wolverine", mediaType: "show", query: ["Marvel Anime: Wolverine"] },
  { title: "Iron Man", mediaType: "show", query: ["Marvel Anime: Iron Man"] },
  { title: "X-Men", mediaType: "show", query: ["Marvel Anime: X-Men"] },
  { title: "Blade", mediaType: "show", query: ["Marvel Anime: Blade"] }
];

function readToken() {
  const envToken = process.env.VITE_TMDB_TOKEN || process.env.TMDB_TOKEN;
  if (envToken) return envToken.trim();

  for (const envFile of [".env.local", ".env"]) {
    try {
      const envPath = path.join(ROOT, envFile);
      const envContent = fsSync.readFileSync(envPath, "utf8").replace(/^\uFEFF/, "");
      const tokenLine = envContent
        .split(/\r?\n/)
        .map((line) => line.match(/^\s*(?:VITE_TMDB_TOKEN|TMDB_TOKEN)\s*=\s*(.+?)\s*$/)?.[1])
        .find(Boolean);

      const token = tokenLine?.replace(/^["']|["']$/g, "").trim() || "";
      if (token) return token;
    } catch {}
  }

  return "";
}

const TOKEN = readToken();
if (!TOKEN) {
  console.error("TMDb token not found. Put VITE_TMDB_TOKEN=... in .env.local or set TMDB_TOKEN.");
  process.exit(1);
}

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

function runtimeFromMinutes(minutes, fallback = "Marvel") {
  if (!minutes) return fallback;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h}s ${String(m).padStart(2, "0")}dk` : `${m}dk`;
}

async function tmdb(pathname, params = {}) {
  const url = new URL(TMDB_API_BASE + pathname);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, String(value));
  }

  const maxAttempts = 3;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: { Authorization: "Bearer " + TOKEN, accept: "application/json" }
      });

      if (response.ok) return response.json();

      const retryable = response.status === 429 || response.status >= 500;
      if (!retryable || attempt === maxAttempts) {
        throw new Error(response.status + " " + response.statusText + " " + url.pathname);
      }

      const waitMs = 1200 * attempt;
      console.warn("TMDb retry " + attempt + "/" + maxAttempts + ": " + response.status + " " + url.pathname + " - " + waitMs + "ms bekleniyor");
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    } catch (error) {
      if (attempt === maxAttempts) throw error;

      const waitMs = 1200 * attempt;
      console.warn("TMDb network retry " + attempt + "/" + maxAttempts + ": " + url.pathname + " - " + waitMs + "ms bekleniyor");
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }

  throw new Error("TMDb request failed " + url.pathname);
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

function queriesFor(entry) {
  const extra = Array.isArray(entry.query) ? entry.query : entry.query ? [entry.query] : [];
  return [entry.title, entry.displayTitle, ...extra].filter(Boolean).filter((q, i, a) => a.indexOf(q) === i);
}

async function findEntry(entry) {
  const searchKind = entry.mediaType === "show" ? "tv" : "movie";
  const wanted = queriesFor(entry).map(normalize);

  for (const query of queriesFor(entry)) {
    const result = await tmdb(`/search/${searchKind}`, {
      query,
      include_adult: "false",
      language: "tr-TR",
      page: 1
    });

    const pool = result.results || [];
    const exact =
      pool.find((item) => wanted.includes(normalize(item.title || item.name || ""))) ||
      pool.find((item) => wanted.includes(normalize(item.original_title || item.original_name || ""))) ||
      pool[0];

    if (exact?.id) return exact;
  }

  return null;
}

async function buildEntry(entry, index, sourceLabel) {
  const kind = entry.mediaType === "show" ? "tv" : "movie";

  let found = null;

  if (entry.tmdbId) {
    found = { id: entry.tmdbId };

    // Detail isteği patlarsa kullanmak için search sonucundan artwork yakalamayı dene.
    try {
      const searchFallback = await findEntry({ ...entry, tmdbId: undefined });
      if (searchFallback?.id) found = { ...searchFallback, id: entry.tmdbId };
    } catch {}
  } else {
    found = await findEntry(entry);
  }

  if (!found?.id) throw new Error("not found");

  let detail = null;
  try {
    detail = await tmdb("/" + kind + "/" + found.id, { language: "tr-TR" });
  } catch (detailError) {
    console.warn("detail fallback: " + (entry.displayTitle || entry.title) + " - " + detailError.message);
  }

  const source = detail || found;
  const title = entry.displayTitle || source?.title || source?.name || entry.title;
  const originalTitle = source?.original_title || source?.original_name || source?.title || source?.name || entry.title;
  const date = source?.release_date || source?.first_air_date || "";
  const posterPath = source?.poster_path;
  const backdropPath = source?.backdrop_path || posterPath;

  if (!posterPath && !backdropPath) throw new Error("no artwork");

  const slug = sourceLabel + "-" + String(index + 1).padStart(3, "0") + "-" + slugify(title);
  const posterRemote = posterPath ? TMDB_IMAGE_BASE + "/w500" + posterPath : "";
  const backdropRemote = backdropPath ? TMDB_IMAGE_BASE + "/w1280" + backdropPath : posterRemote;

  let posterUrl = posterRemote;
  let backdropUrl = backdropRemote;

  if (DOWNLOAD_IMAGES) {
    posterUrl = await downloadImage(posterRemote, path.join(POSTER_DIR, slug + ".jpg"), "/marvel/posters/" + slug + ".jpg");
    backdropUrl = await downloadImage(backdropRemote, path.join(BACKDROP_DIR, slug + ".jpg"), "/marvel/backdrops/" + slug + ".jpg");
  }

  return {
    id: "marvel-preload-" + slug,
    tmdbId: source?.id || found.id,
    title,
    originalTitle,
    type: entry.mediaType === "show" ? "show" : "movie",
    year: date ? Number(date.slice(0, 4)) : 0,
    genres: detail?.genres?.map((genre) => genre.name) || ["Marvel", entry.mediaType === "show" ? "Dizi" : "Film"],
    rating: Number((source?.vote_average || 0).toFixed(1)),
    runtime: entry.runtime || (entry.mediaType === "show" ? (detail?.number_of_seasons ? detail.number_of_seasons + " Sezon" : "Marvel") : runtimeFromMinutes(detail?.runtime)),
    overview: source?.overview || title + ", Marvel kataloğunda yer alan bir " + (entry.mediaType === "show" ? "dizidir." : "filmdir."),
    backdropUrl,
    posterUrl,
    studio: "marvel_studios",
    cast: [],
    backdropGradient: "from-red-950/50 via-zinc-950/95 to-black",
    mediaSource: "Marvel",
    isPopular: true,
    isFeatured: index < 24,
    popularityScore: 12000 - index
  };
}

async function buildList(entries, limit, label, sourceLabel) {
  console.log(`Marvel ${label}: target ${limit}, manual entries ${entries.length}`);

  const items = [];
  const seen = new Set();

  for (let index = 0; index < entries.length && items.length < limit; index += 1) {
    const entry = entries[index];

    try {
      const item = await buildEntry(entry, index, sourceLabel);
      const key = sourceLabel === "chrono" && entry.displayTitle
        ? `${item.type}-${item.tmdbId || normalize(item.originalTitle || item.title)}-${normalize(entry.displayTitle)}`
        : item.tmdbId
          ? `${item.type}-${item.tmdbId}`
          : `${item.type}-${normalize(item.originalTitle || item.title)}`;

      if (seen.has(key)) {
        console.log(`[${index + 1}/${entries.length}] duplicate skipped: ${item.title}`);
      } else {
        seen.add(key);
        items.push(item);
        console.log(`[${index + 1}/${entries.length}] OK ${item.title}`);
      }
    } catch (error) {
      console.warn(`[${index + 1}/${entries.length}] skipped ${entry.displayTitle || entry.title}: ${error.message}`);
    }

    await new Promise((resolve) => setTimeout(resolve, 1500));
  }

  return items;
}

const chronologyItems = await buildList(MCU_CHRONOLOGY_ENTRIES, 80, "MCU chronology", "chrono");
const movieItems = await buildList(MARVEL_MOVIE_ENTRIES, MOVIE_LIMIT, "movies", "movie");
const seriesItems = await buildList(MARVEL_SERIES_ENTRIES, SERIES_LIMIT, "series", "series");

const output = `/**
 * AUTO-GENERATED by scripts/build-marvel-preload.mjs
 * Do not edit by hand.
 */
import { Media } from "./types";

export const MARVEL_CHRONOLOGY_PRELOADED: Media[] = ${JSON.stringify(chronologyItems, null, 2)};

export const MARVEL_MOVIES_PRELOADED: Media[] = ${JSON.stringify(movieItems, null, 2)};

export const MARVEL_SERIES_PRELOADED: Media[] = ${JSON.stringify(seriesItems, null, 2)};

export const MARVEL_PRELOADED: Media[] = [...MARVEL_MOVIES_PRELOADED, ...MARVEL_SERIES_PRELOADED];
`;

await fs.writeFile(OUT_FILE, output, "utf8");
console.log(`Done: ${path.relative(ROOT, OUT_FILE)}`);
console.log(`Marvel total: ${movieItems.length + seriesItems.length} catalog items (${movieItems.length} movies, ${seriesItems.length} series)`);
console.log(`MCU chronology: ${chronologyItems.length} items`);