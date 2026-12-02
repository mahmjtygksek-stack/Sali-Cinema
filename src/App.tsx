/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { PersonalMediaScreen } from "./components/PersonalMediaScreen";
import React, { useState, useEffect, useLayoutEffect, useRef, useMemo, useDeferredValue, useCallback, useSyncExternalStore } from "react";
import { 
  MOVIES_AND_SHOWS, COLLECTIONS, STUDIOS, DIRECTORS, ALL_TIME_DIRECTORS
} from "./data";
import { Media, Collection, ActiveTab, Director, Studio } from "./types";
import { StudioLogo } from "./components/StudioLogo";
import { MediaGrid } from "./components/MediaGrid";
import { CinemaHero } from "./components/CinemaHero";
import { BrandHubs } from "./components/BrandHubs";
import { MediaCard } from "./components/MediaCard";
import { VirtualShelf, VIRTUAL_POSTER_CARD_STEP, getExpandingShelfGeometry } from "./components/VirtualShelf";
import { DirectorContactSheet, DirectorStripFrame } from "./components/DirectorContactSheet";
import { MARVEL_TIMELINE_THEME, DC_TIMELINE_THEME } from "./universeTimeline";
import type { PlayerSource } from "./components/EmbyPlayer";
import { KeyboardNavigationGuide } from "./components/KeyboardNavigationGuide";
import { DevicePairingPanel } from "./components/DevicePairingPanel";
import { GlobalSearchAtlas } from "./components/GlobalSearchAtlas";
import { SeriesFilters } from "./components/SeriesFilters";
import { SeriesEmblemCard } from "./components/SeriesEmblemCard";
import { normalizeCatalogSearch, getCatalogTitles, titleMatchesQuery } from "./services/catalogSearch";
import { useCatalogSearch } from "./services/useCatalogSearch";
import { createImageWarmupQueue } from "./services/imageWarmup";
import type { DebridProvider } from "./services/sourceProviders";
import { getSeriesProgress, matchesSeriesFilter, seriesEmptyMessage, type SeriesFilter } from "./services/seriesProgress";
import { sortSeriesByAudience } from "./services/seriesSalon";
import { 
  Film, Tv, Bookmark, Grid, Compass, Home, Heart, Award, ArrowLeft, Search, Volume2, Globe, Sparkles, Loader2, Smartphone
} from "lucide-react";
import {
  getEpisodeResumeSnapshot,
  getWatchedSnapshot,
  subscribeWatched,
  replaceEpisodeResumeSnapshot,
  replaceWatchedSnapshot
} from "./services/watchedStore";
import {
  getSharedResumeSeconds,
  mergeSharedState,
  startSharedStatePolling,
  syncResumePoint,
  syncWatchedEntry,
  syncWatchlistEntry,
  type SharedUserState
} from "./services/syncStore";
import { fetchPopularMoviesFromTmdb, fetchPopularShowsFromTmdb, fetchCollectionMoviesFromTmdb, fetchDirectorMoviesFromTmdb, searchMultiFromTmdb, searchMultiFromTmdbRelaxed } from "./services/tmdb";
import { motion, AnimatePresence } from "motion/react";
import {
  loadA24Catalog,
  loadDirectorFilmographyCatalog,
  loadDisneyCatalog,
  loadFilmSeriesCatalog,
  loadHboCatalog,
  loadNetflixCatalog,
  getFilmSeriesCatalogSnapshot,
  prefetchCatalog
} from "./services/catalogStore";

const loadEmbyPlayerView = () => import("./components/EmbyPlayer");
const loadLivingInfoView = () => import("./components/LivingInfoView");
const loadDirectorAtlasView = () => import("./components/DirectorTemporalAtlas");
const loadFilmSeriesArchiveView = () => import("./components/FilmSeriesSalonPlan");
const loadFilmSeriesChronicleView = () => import("./components/FilmSeriesAtlas");
const loadUniverseChronologyView = () => import("./components/McuChronologyLine");
const loadUniverseHeroView = () => import("./components/MarvelTimeMachineHero");

const EmbyPlayer = React.lazy(() => loadEmbyPlayerView()
  .then((module) => ({ default: module.EmbyPlayer })));
const LivingInfoView = React.lazy(() => loadLivingInfoView()
  .then((module) => ({ default: module.LivingInfoView })));
const DirectorTemporalAtlas = React.lazy(() => loadDirectorAtlasView()
  .then((module) => ({ default: module.DirectorTemporalAtlas })));
const FilmSeriesSalonPlan = React.lazy(() => loadFilmSeriesArchiveView()
  .then((module) => ({ default: module.FilmSeriesSalonPlan })));
const FilmSeriesAtlas = React.lazy(() => loadFilmSeriesChronicleView()
  .then((module) => ({ default: module.FilmSeriesAtlas })));
const UniverseChronologyLine = React.lazy(() => loadUniverseChronologyView()
  .then((module) => ({ default: module.UniverseChronologyLine })));
const UniverseTimeMachineHero = React.lazy(() => loadUniverseHeroView()
  .then((module) => ({ default: module.UniverseTimeMachineHero })));
const UniverseSagaBand = React.lazy(() => loadUniverseHeroView()
  .then((module) => ({ default: module.UniverseSagaBand })));

const warmVisualRoutes = () => Promise.allSettled([
  loadLivingInfoView(),
  loadEmbyPlayerView(),
  loadDirectorAtlasView(),
  loadFilmSeriesArchiveView(),
  loadFilmSeriesChronicleView(),
  loadUniverseChronologyView(),
  loadUniverseHeroView()
]);

type UniversePreload = {
  chronology: Media[];
  movies: Media[];
  series: Media[];
};

let marvelPreloadPromise: Promise<UniversePreload> | null = null;
const loadMarvelPreload = () => {
  if (!marvelPreloadPromise) {
    marvelPreloadPromise = import("./marvelChronologyPreloaded").then((module) => ({
      chronology: module.MARVEL_CHRONOLOGY_PRELOADED,
      movies: module.MARVEL_MOVIES_PRELOADED,
      series: module.MARVEL_SERIES_PRELOADED
    }));
  }
  return marvelPreloadPromise;
};

let dcPreloadPromise: Promise<UniversePreload> | null = null;
const loadDCPreload = () => {
  if (!dcPreloadPromise) {
    dcPreloadPromise = import("./dcChronologyPreloaded").then((module) => ({
      chronology: module.DC_CHRONOLOGY_PRELOADED,
      movies: module.DC_MOVIES_PRELOADED,
      series: module.DC_SERIES_PRELOADED
    }));
  }
  return dcPreloadPromise;
};

let directorFilmographyPreloadCache: Record<string, Media[]> | null = null;
let directorFilmographyPreloadPromise: Promise<Record<string, Media[]>> | null = null;

const loadDirectorFilmographyPreload = () => {
  if (directorFilmographyPreloadCache) return Promise.resolve(directorFilmographyPreloadCache);
  if (!directorFilmographyPreloadPromise) {
    directorFilmographyPreloadPromise = loadDirectorFilmographyCatalog()
      .then((catalog) => {
        directorFilmographyPreloadCache = catalog.filmographies;
        return directorFilmographyPreloadCache;
      });
  }
  return directorFilmographyPreloadPromise;
};


const HOME_BRAND_HUB_ROW_INDEX = 3;
const HOME_BRAND_HUB_IDS = [
  "marvel_studios",
  "dc_studios",
  "hbo",
  "a24",
  "disney",
  "netflix"
];

const getHomeBrandHubIndex = (brandId: string | null) => {
  if (!brandId) return 0;
  const index = HOME_BRAND_HUB_IDS.indexOf(brandId);
  return index >= 0 ? index : 0;
};

const mediaRuntimeToSeconds = (media: Media) => {
  if (media.type === "show" || !media.runtime) return undefined;

  const runtime = media.runtime.toLowerCase();
  const hours = Number(runtime.match(/(\d+)\s*(?:s|sa|saat|h)/)?.[1] || 0);
  const minutes = Number(runtime.match(/(\d+)\s*(?:dk|dak|dakika|min|m)\b/)?.[1] || 0);

  if (hours > 0 || minutes > 0) {
    return hours * 3600 + minutes * 60;
  }

  return undefined;
};

const getSizedTmdbBackdropUrl = (url: string, size: "w780" | "w1280" = "w1280") => (
  url.replace(/^(https:\/\/image\.tmdb\.org\/t\/p)\/(?:w300|w500|w780|w1280|original)(\/.+)$/i, `$1/${size}$2`)
);

type RealDebridResolveJob = {
  id: number;
  title: string;
  status: "resolving" | "error";
  debridProvider?: DebridProvider;
  error?: string;
};

type RealDebridResolveResult = {
  ok: boolean;
  error?: string;
};

type RealDebridResolvePayload = {
  debridProvider?: DebridProvider;
  streamUrl: string;
  transcodeAudioUrl?: string | null;
  nativeSessionId?: string;
  nativePlayback?: boolean;
  matchSource?: string;
  filename?: string;
  host?: string;
  mimeType?: string;
  filesize?: number;
  durationSeconds?: number;
  audioCompatibility?: {
    status: "likely" | "unknown" | "unsupported";
    reason?: string;
  };
  sourceProfile?: {
    qualityTier?: number;
    playbackScore?: number;
    isHeavy?: boolean;
    label?: string;
  };
};

type RealDebridResolveRequest = {
  media: Media;
  link: string;
  password?: string;
  token?: string;
  debridProvider?: DebridProvider;
  allDebridToken?: string;
  seasonNumber?: number;
  episodeNumber?: number;
};

type ShelfItem = Media | Collection | Studio | Director;
type StudioBrandRow = {
  id: string;
  title: string;
  type: "brand_row";
  layout: "poster" | "mixed";
  items: ShelfItem[];
};

const normalizeStudioSearchValue = normalizeCatalogSearch;

const getShelfItemSearchKey = (item: ShelfItem) => {
  const record = item as unknown as Record<string, unknown>;
  const type = Array.isArray(record.mediaIds)
    ? "collection"
    : record.imageUrl
      ? "director"
      : record.accentColor
        ? "studio"
        : "media";

  return `${type}:${String(record.id ?? record.title ?? record.name ?? "")}`;
};

const buildShelfItemSearchText = (item: ShelfItem) => {
  const record = item as unknown as Record<string, unknown>;
  const values: unknown[] = [
    ...getCatalogTitles(item),
    record.title,
    record.name,
    record.originalTitle,
    record.year,
    record.runtime,
    record.description,
    record.overview,
    record.studioName,
    record.studio,
    record.type,
    record.awards,
    record.masterpieces
  ];

  if (Array.isArray(record.genres)) values.push(...record.genres);
  if (Array.isArray(record.cast)) values.push(...record.cast);
  if (Array.isArray(record.mediaIds)) values.push(...record.mediaIds);

  return normalizeStudioSearchValue(values.filter(Boolean).join(" "));
};

const MARVEL_FALLBACK_BACKDROP = "https://images.unsplash.com/photo-1635805737707-575885ab0820?auto=format&fit=crop&q=80&w=1280";

const MARVEL_COLLECTION_CONFIGS = [
  {
    id: "marvel-avengers",
    title: "The Avengers Collection",
    searchTerms: ["The Avengers Collection", "Avengers Collection"],
    movieTitles: ["The Avengers", "Avengers: Age of Ultron", "Avengers: Infinity War", "Avengers: Endgame"]
  },
  {
    id: "marvel-iron-man",
    title: "Iron Man Collection",
    searchTerms: ["Iron Man Collection"],
    movieTitles: ["Iron Man", "Iron Man 2", "Iron Man 3"]
  },
  {
    id: "marvel-captain-america",
    title: "Captain America Collection",
    searchTerms: ["Captain America Collection"],
    movieTitles: ["Captain America: The First Avenger", "Captain America: The Winter Soldier", "Captain America: Civil War", "Captain America: Brave New World"]
  },
  {
    id: "marvel-thor",
    title: "Thor Collection",
    searchTerms: ["Thor Collection"],
    movieTitles: ["Thor", "Thor: The Dark World", "Thor: Ragnarok", "Thor: Love and Thunder"]
  },
  {
    id: "marvel-guardians",
    title: "Guardians of the Galaxy Collection",
    searchTerms: ["Guardians of the Galaxy Collection"],
    movieTitles: ["Guardians of the Galaxy", "Guardians of the Galaxy Vol. 2", "Guardians of the Galaxy Vol. 3", "The Guardians of the Galaxy Holiday Special"]
  },
  {
    id: "marvel-doctor-strange",
    title: "Doctor Strange Collection",
    searchTerms: ["Doctor Strange Collection"],
    movieTitles: ["Doctor Strange", "Doctor Strange in the Multiverse of Madness", "Dr. Strange (1978)"]
  },
  {
    id: "marvel-black-panther",
    title: "Black Panther Collection",
    searchTerms: ["Black Panther Collection"],
    movieTitles: ["Black Panther", "Black Panther: Wakanda Forever"]
  },
  {
    id: "marvel-ant-man",
    title: "Ant-Man Collection",
    searchTerms: ["Ant-Man Collection"],
    movieTitles: ["Ant-Man", "Ant-Man and the Wasp", "Ant-Man and the Wasp: Quantumania"]
  },
  {
    id: "marvel-captain-marvel",
    title: "Captain Marvel Collection",
    searchTerms: ["Captain Marvel Collection"],
    movieTitles: ["Captain Marvel", "The Marvels"]
  },
  {
    id: "marvel-spider-man-mcu",
    title: "Spider-Man MCU Collection",
    searchTerms: ["Spider-Man Homecoming", "Spider-Man Collection"],
    movieTitles: ["Spider-Man: Homecoming", "Spider-Man: Far From Home", "Spider-Man: No Way Home"]
  },
  {
    id: "marvel-x-men",
    title: "X-Men Collection",
    searchTerms: ["X-Men Collection"],
    movieTitles: ["X-Men", "X2", "X-Men: The Last Stand", "X-Men: First Class", "X-Men: Days of Future Past", "X-Men: Apocalypse", "Dark Phoenix", "The New Mutants"]
  },
  {
    id: "marvel-wolverine",
    title: "Wolverine Collection",
    searchTerms: ["Wolverine Collection"],
    movieTitles: ["X-Men Origins: Wolverine", "The Wolverine", "Logan", "Deadpool & Wolverine"]
  },
  {
    id: "marvel-deadpool",
    title: "Deadpool Collection",
    searchTerms: ["Deadpool Collection"],
    movieTitles: ["Deadpool", "Deadpool 2", "Deadpool & Wolverine"]
  },
  {
    id: "marvel-raimi-spider-man",
    title: "Raimi Spider-Man Collection",
    searchTerms: ["Spider-Man Collection", "Raimi Spider-Man"],
    movieTitles: ["Spider-Man", "Spider-Man 2", "Spider-Man 3"]
  },
  {
    id: "marvel-amazing-spider-man",
    title: "The Amazing Spider-Man Collection",
    searchTerms: ["The Amazing Spider-Man Collection"],
    movieTitles: ["The Amazing Spider-Man", "The Amazing Spider-Man 2"]
  },
  {
    id: "marvel-spider-verse",
    title: "Spider-Verse Collection",
    searchTerms: ["Spider-Verse Collection"],
    movieTitles: ["Spider-Man: Into the Spider-Verse", "Spider-Man: Across the Spider-Verse"]
  },
  {
    id: "marvel-venom",
    title: "Venom Collection",
    searchTerms: ["Venom Collection"],
    movieTitles: ["Venom", "Venom: Let There Be Carnage", "Venom: The Last Dance"]
  },
  {
    id: "marvel-fantastic-four",
    title: "Fantastic Four Collection",
    searchTerms: ["Fantastic Four Collection"],
    movieTitles: ["Fantastic Four", "Fantastic Four: Rise of the Silver Surfer", "Fantastic Four (2015)", "The Fantastic Four: First Steps"]
  },
  {
    id: "marvel-blade",
    title: "Blade Collection",
    searchTerms: ["Blade Collection"],
    movieTitles: ["Blade", "Blade II", "Blade: Trinity"]
  },
  {
    id: "marvel-punisher",
    title: "Punisher Collection",
    searchTerms: ["Punisher Collection"],
    movieTitles: ["The Punisher", "The Punisher (1989)", "Punisher: War Zone"]
  },
  {
    id: "marvel-ghost-rider",
    title: "Ghost Rider Collection",
    searchTerms: ["Ghost Rider Collection"],
    movieTitles: ["Ghost Rider", "Ghost Rider: Spirit of Vengeance"]
  },
  {
    id: "marvel-hulk",
    title: "Hulk Collection",
    searchTerms: ["Hulk Collection"],
    movieTitles: ["Hulk", "The Incredible Hulk", "The Trial of the Incredible Hulk", "The Return of the Incredible Hulk", "The Death of the Incredible Hulk", "Planet Hulk", "Hulk Vs."]
  },
  {
    id: "marvel-daredevil-elektra",
    title: "Daredevil / Elektra Collection",
    searchTerms: ["Daredevil Collection", "Elektra Collection"],
    movieTitles: ["Daredevil", "Elektra"]
  },
  {
    id: "marvel-animated",
    title: "Marvel Animated Features",
    searchTerms: ["Marvel Animated Collection"],
    movieTitles: ["Ultimate Avengers: The Movie", "Ultimate Avengers 2", "The Invincible Iron Man", "Doctor Strange: The Sorcerer Supreme", "Next Avengers: Heroes of Tomorrow", "Thor: Tales of Asgard", "Iron Man: Rise of Technovore", "Avengers Confidential: Black Widow & Punisher", "Hulk Vs.", "Planet Hulk"]
  }
]

interface MarvelChronologyEntry {
  title: string;
  query?: string | string[];
  mediaType?: "movie" | "show";
  displayTitle?: string;
  runtime?: string;
}

const MCU_CHRONOLOGICAL_ENTRIES: MarvelChronologyEntry[] = [
  { title: "Captain America: The First Avenger", mediaType: "movie" },
  { title: "Captain Marvel", mediaType: "movie" },
  { title: "Iron Man", mediaType: "movie" },
  { title: "Iron Man 2", mediaType: "movie" },
  { title: "The Incredible Hulk", mediaType: "movie" },
  { title: "Thor", mediaType: "movie" },
  { title: "The Avengers", mediaType: "movie" },
  { title: "Thor: The Dark World", mediaType: "movie" },
  { title: "Iron Man 3", mediaType: "movie" },
  { title: "Captain America: The Winter Soldier", mediaType: "movie" },
  { title: "Guardians of the Galaxy", query: "Guardians of the Galaxy", mediaType: "movie", displayTitle: "Guardians of the Galaxy Vol. 1" },
  { title: "Guardians of the Galaxy Vol. 2", mediaType: "movie" },
  { title: "I Am Groot", mediaType: "show", displayTitle: "I Am Groot", runtime: "Disney+" },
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
  { title: "The Falcon and the Winter Soldier", mediaType: "show", displayTitle: "Falcon and the Winter Soldier", runtime: "Disney+" },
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
  { title: "The Guardians of the Galaxy Holiday Special", mediaType: "movie", displayTitle: "Guardians of the Galaxy Holiday Special", runtime: "Disney+" },
  { title: "Guardians of the Galaxy Vol. 3", mediaType: "movie" },
  { title: "Secret Invasion", mediaType: "show", runtime: "Disney+" },
  { title: "The Marvels", mediaType: "movie" },
  { title: "Echo", mediaType: "show", runtime: "Disney+" },
  { title: "Ironheart", mediaType: "show", runtime: "Disney+" },
  { title: "Deadpool & Wolverine", query: ["Deadpool 3", "Deadpool & Wolverine"], mediaType: "movie", displayTitle: "Deadpool 3" },
  { title: "Captain America: Brave New World", mediaType: "movie" },
  { title: "Thunderbolts", mediaType: "movie" },
  { title: "Agatha All Along", query: ["Agatha Coven of Chaos", "Agatha All Along"], mediaType: "show", displayTitle: "Agatha: Coven of Chaos", runtime: "Disney+" },
  { title: "Daredevil: Born Again", mediaType: "show", runtime: "Disney+" },
  { title: "Marvel Zombies", mediaType: "show", runtime: "Disney+" },
  { title: "Your Friendly Neighborhood Spider-Man", query: ["Spider-Man Freshman Year", "Your Friendly Neighborhood Spider-Man"], mediaType: "show", displayTitle: "Spider-Man Freshman Year" },
  { title: "The Fantastic Four: First Steps", query: ["Fantastic Four 2025", "The Fantastic Four First Steps"], mediaType: "movie", displayTitle: "Fantastic Four" },
  { title: "Blade", query: ["Blade Marvel", "Blade 2025"], mediaType: "movie" }
];

const MCU_CHRONOLOGICAL_TITLES = MCU_CHRONOLOGICAL_ENTRIES.map((entry) => entry.displayTitle || entry.title);

const normalizeMarvelLookup = (value: string) =>
  value
    .toLowerCase()
    .replace(/collection|koleksiyonu|the\s+/gi, "")
    .replace(/[^a-z0-9ğüşıöç]+/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

const MARVEL_CHRONOLOGY_CACHE_KEY = `sali_marvel_chronology_stable_v1_${MCU_CHRONOLOGICAL_ENTRIES.length}`;

const marvelDelay = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

const createMarvelChronologyFallbackMedia = (entry: MarvelChronologyEntry, index: number, sourceMedia?: Media | null): Media => {
  const displayTitle = entry.displayTitle || sourceMedia?.title || entry.title;
  const slug = normalizeMarvelLookup(displayTitle).replace(/\s+/g, "-") || `item-${index + 1}`;

  return {
    ...(sourceMedia || {}),
    id: `mcu-chronology-${String(index + 1).padStart(2, "0")}-${slug}`,
    title: displayTitle,
    originalTitle: entry.displayTitle || sourceMedia?.originalTitle || sourceMedia?.title || entry.title,
    type: entry.mediaType || sourceMedia?.type || "movie",
    year: sourceMedia?.year || 0,
    genres: sourceMedia?.genres?.length ? sourceMedia.genres : ["Marvel", entry.mediaType === "show" ? "Dizi" : "Film"],
    rating: sourceMedia?.rating || 0,
    runtime: entry.runtime || sourceMedia?.runtime || (entry.mediaType === "show" ? "Disney+" : "MCU"),
    overview: sourceMedia?.overview || `${displayTitle}, Marvel Sinematik Evreni kronolojik izleme sırasındaki ${index + 1}. içeriktir.`,
    backdropUrl: sourceMedia?.backdropUrl || sourceMedia?.posterUrl || MARVEL_FALLBACK_BACKDROP,
    posterUrl: sourceMedia?.posterUrl || sourceMedia?.backdropUrl || MARVEL_FALLBACK_BACKDROP,
    studio: "marvel_studios",
    cast: sourceMedia?.cast || [],
    backdropGradient: sourceMedia?.backdropGradient || "from-red-950/50 via-zinc-950/95 to-black",
    isPopular: true,
    isFeatured: true,
    popularityScore: 10000 - index
  } as Media;
};

const createMarvelChronologyFallbackList = () =>
  MCU_CHRONOLOGICAL_ENTRIES.map((entry, index) => createMarvelChronologyFallbackMedia(entry, index));

const createMarvelChronologyPreloadedList = (preloaded: Media[] = []) =>
  preloaded.filter((media) => Boolean(media.posterUrl || media.backdropUrl));

const readMarvelChronologyCache = (): Media[] | null => {
  const preloaded = createMarvelChronologyPreloadedList();
  return preloaded.length > 0 ? preloaded : null;
};

const writeMarvelChronologyCache = (items: Media[]) => {
  if (typeof window === "undefined" || items.length !== MCU_CHRONOLOGICAL_ENTRIES.length) return;

  try {
    window.localStorage.setItem(MARVEL_CHRONOLOGY_CACHE_KEY, JSON.stringify(items));
  } catch (error) {
    console.warn("Marvel chronology cache write failed", error);
  }
};

const HOME_MOVIES_CACHE_KEY = "sali_tmdb_home_movies_v2";
const HOME_SHOWS_CACHE_KEY = "sali_tmdb_home_shows_v2";
const HOME_COLLECTIONS_CACHE_KEY = "sali_tmdb_home_collections_v2";
const HOME_SHELF_CACHE_TTL_MS = 1000 * 60 * 60 * 12;
const COLLECTION_MOVIES_CACHE_PREFIX = "sali_tmdb_collection_movies_v2_";
const COLLECTION_MOVIES_CACHE_TTL_MS = 1000 * 60 * 60 * 24 * 7;

const readHomeShelfCache = <T,>(key: string, minItems: number): T[] => {
  if (typeof window === "undefined") return [];

  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];

    const parsed = JSON.parse(raw) as { createdAt?: number; items?: T[] };
    if (!parsed?.createdAt || !Array.isArray(parsed.items)) return [];
    if (Date.now() - parsed.createdAt > HOME_SHELF_CACHE_TTL_MS) return [];
    if (parsed.items.length < minItems) return [];

    return parsed.items;
  } catch {
    return [];
  }
};

const writeHomeShelfCache = <T,>(key: string, items: T[], minItems: number) => {
  if (typeof window === "undefined" || items.length < minItems) return;

  try {
    window.localStorage.setItem(key, JSON.stringify({ createdAt: Date.now(), items }));
  } catch {
    // Cache is only used to avoid refresh flashes. The app still works without it.
  }
};

const getCollectionMoviesCacheKey = (collectionId: string) => `${COLLECTION_MOVIES_CACHE_PREFIX}${collectionId}`;

const readCollectionMoviesCache = (collectionId: string): Media[] | null => {
  if (typeof window === "undefined") return null;

  try {
    const raw = window.localStorage.getItem(getCollectionMoviesCacheKey(collectionId));
    if (!raw) return null;

    const parsed = JSON.parse(raw) as { createdAt?: number; items?: Media[] };
    if (!parsed?.createdAt || !Array.isArray(parsed.items)) return null;
    if (Date.now() - parsed.createdAt > COLLECTION_MOVIES_CACHE_TTL_MS) return null;
    if (parsed.items.length === 0) return null;

    return parsed.items;
  } catch {
    return null;
  }
};

const writeCollectionMoviesCache = (collectionId: string, items: Media[]) => {
  if (typeof window === "undefined" || items.length === 0) return;

  try {
    window.localStorage.setItem(
      getCollectionMoviesCacheKey(collectionId),
      JSON.stringify({ createdAt: Date.now(), items })
    );
  } catch {
    // Collection movie cache is an acceleration layer only.
  }
};

const searchMarvelQueryWithRetry = async (query: string): Promise<Media[]> => {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const results = await searchMultiFromTmdbRelaxed(query, 12);
      if (results.length > 0) return results;
    } catch (error) {
      console.warn("Marvel chronology query failed", query, error);
    }

    await marvelDelay(160 + attempt * 260);
  }

  return [];
};

const getMarvelEntryQueries = (entry: MarvelChronologyEntry) => {
  const rawQueries = [
    entry.title,
    entry.displayTitle,
    ...(Array.isArray(entry.query) ? entry.query : [entry.query])
  ].filter(Boolean) as string[];

  return rawQueries.filter((query, index, list) => list.indexOf(query) === index);
};

const pickBestMarvelSearchResult = (entry: MarvelChronologyEntry, results: Media[]) => {
  const lookupTargets = getMarvelEntryQueries(entry).map(normalizeMarvelLookup).filter(Boolean);
  const preferredPool = entry.mediaType ? results.filter((media) => media.type === entry.mediaType) : results;
  const pool = preferredPool.length > 0 ? preferredPool : results;

  return (
    pool.find((media) => lookupTargets.includes(normalizeMarvelLookup(media.title))) ||
    pool.find((media) => lookupTargets.includes(normalizeMarvelLookup(media.originalTitle || ""))) ||
    pool.find((media) => lookupTargets.some((target) => normalizeMarvelLookup(media.title).includes(target))) ||
    pool.find((media) => lookupTargets.some((target) => target.includes(normalizeMarvelLookup(media.title)))) ||
    pool[0] ||
    null
  );
};

const applyMarvelChronologyLabel = (media: Media, entry: MarvelChronologyEntry, index: number): Media =>
  createMarvelChronologyFallbackMedia(entry, index, {
    ...media,
    id: `${media.id}-mcu-source-${index}`
  });

async function resolveMarvelChronologyEntries(entries: MarvelChronologyEntry[]): Promise<Media[]> {
  const catalog = await loadMarvelPreload();
  const preloaded = createMarvelChronologyPreloadedList(catalog.chronology);
  if (preloaded.length > 0) return preloaded;
  return entries.map((entry, index) => createMarvelChronologyFallbackMedia(entry, index));
}

async function resolveMarvelMovieTitles(titles: string[]): Promise<Media[]> {
  const catalog = await loadMarvelPreload();
  const pool = [...catalog.movies, ...catalog.chronology]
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
}

const DC_FALLBACK_BACKDROP = "https://images.unsplash.com/photo-1534447677768-be436bb09401?auto=format&fit=crop&q=80&w=1280";

const DC_COLLECTION_CONFIGS = [
  {
    id: "dc-superman",
    title: "Superman Collection",
    searchTerms: ["Superman Collection", "Man of Steel"],
    movieTitles: ["Superman", "Superman II", "Superman III", "Superman IV: The Quest for Peace", "Superman Returns", "Man of Steel", "Batman v Superman: Dawn of Justice", "Superman"]
  },
  {
    id: "dc-batman",
    title: "Batman Collection",
    searchTerms: ["Batman Collection", "The Batman"],
    movieTitles: ["Batman", "Batman Returns", "Batman Forever", "Batman & Robin", "The Batman"]
  },
  {
    id: "dc-dark-knight",
    title: "The Dark Knight Collection",
    searchTerms: ["The Dark Knight Collection", "Dark Knight Collection"],
    movieTitles: ["Batman Begins", "The Dark Knight", "The Dark Knight Rises"]
  },
  {
    id: "dc-wonder-woman",
    title: "Wonder Woman Collection",
    searchTerms: ["Wonder Woman Collection"],
    movieTitles: ["Wonder Woman", "Wonder Woman 1984"]
  },
  {
    id: "dc-aquaman",
    title: "Aquaman Collection",
    searchTerms: ["Aquaman Collection"],
    movieTitles: ["Aquaman", "Aquaman and the Lost Kingdom"]
  },
  {
    id: "dc-shazam",
    title: "Shazam! Collection",
    searchTerms: ["Shazam! Collection", "Shazam Collection"],
    movieTitles: ["Shazam!", "Shazam! Fury of the Gods"]
  },
  {
    id: "dc-suicide-squad",
    title: "Suicide Squad Collection",
    searchTerms: ["Suicide Squad Collection"],
    movieTitles: ["Suicide Squad", "The Suicide Squad"]
  },
  {
    id: "dc-joker",
    title: "Joker Collection",
    searchTerms: ["Joker Collection"],
    movieTitles: ["Joker", "Joker: Folie a Deux"]
  },
  {
    id: "dc-justice-league",
    title: "Justice League Collection",
    searchTerms: ["Justice League Collection", "Zack Snyder's Justice League"],
    movieTitles: ["Justice League", "Zack Snyder's Justice League"]
  },
  {
    id: "dc-green-lantern",
    title: "Green Lantern Collection",
    searchTerms: ["Green Lantern Collection"],
    movieTitles: ["Green Lantern", "Green Lantern: First Flight", "Green Lantern: Emerald Knights", "Green Lantern: Beware My Power"]
  },
  {
    id: "dc-teen-titans",
    title: "Teen Titans Collection",
    searchTerms: ["Teen Titans Collection", "Teen Titans Go! Collection"],
    movieTitles: ["Teen Titans: Trouble in Tokyo", "Teen Titans Go! To the Movies", "Teen Titans Go! See Space Jam"]
  },
  {
    id: "dc-constantine",
    title: "Constantine Collection",
    searchTerms: ["Constantine Collection"],
    movieTitles: ["Constantine", "Constantine: City of Demons - The Movie", "Constantine: The House of Mystery"]
  },
  {
    id: "dc-watchmen",
    title: "Watchmen Collection",
    searchTerms: ["Watchmen Collection"],
    movieTitles: ["Watchmen", "Watchmen: Chapter I", "Watchmen: Chapter II"]
  },
  {
    id: "dc-long-halloween",
    title: "Batman: The Long Halloween Collection",
    searchTerms: ["Batman: The Long Halloween Collection"],
    movieTitles: ["Batman: The Long Halloween, Part One", "Batman: The Long Halloween, Part Two"]
  },
  {
    id: "dc-crisis-infinite-earths",
    title: "Justice League: Crisis on Infinite Earths Collection",
    searchTerms: ["Justice League: Crisis on Infinite Earths Collection"],
    movieTitles: ["Justice League: Crisis on Infinite Earths Part One", "Justice League: Crisis on Infinite Earths Part Two", "Justice League: Crisis on Infinite Earths Part Three"]
  },
  {
    id: "dc-batman-unlimited",
    title: "Batman Unlimited Collection",
    searchTerms: ["Batman Unlimited Collection"],
    movieTitles: ["Batman Unlimited: Animal Instincts", "Batman Unlimited: Monster Mayhem", "Batman Unlimited: Mechs vs. Mutants"]
  },
  {
    id: "dc-lego",
    title: "LEGO DC Collection",
    searchTerms: ["LEGO DC Comics Super Heroes", "The Lego Batman Movie"],
    movieTitles: ["The Lego Batman Movie", "LEGO Batman: The Movie - DC Super Heroes Unite", "LEGO DC Comics Super Heroes: Justice League vs. Bizarro League", "LEGO DC Comics Super Heroes: Justice League: Gotham City Breakout"]
  },
  {
    id: "dc-superman-batman",
    title: "Superman / Batman Collection",
    searchTerms: ["Superman/Batman Collection"],
    movieTitles: ["Superman/Batman: Public Enemies", "Superman/Batman: Apocalypse"]
  },
  {
    id: "dc-justice-league-dark",
    title: "Justice League Dark Collection",
    searchTerms: ["Justice League Dark Collection"],
    movieTitles: ["Justice League Dark", "Justice League Dark: Apokolips War"]
  }
]

interface DCChronologyEntry {
  title: string;
  query?: string | string[];
  mediaType?: "movie" | "show";
  displayTitle?: string;
  runtime?: string;
}

const DC_CHRONOLOGICAL_ENTRIES: DCChronologyEntry[] = [
  { title: "Wonder Woman", mediaType: "movie" },
  { title: "Wonder Woman 1984", mediaType: "movie" },
  { title: "Man of Steel", mediaType: "movie" },
  { title: "Batman v Superman: Dawn of Justice", mediaType: "movie" },
  { title: "Suicide Squad", mediaType: "movie" },
  { title: "Justice League", mediaType: "movie" },
  { title: "Zack Snyder's Justice League", mediaType: "movie" },
  { title: "Aquaman", mediaType: "movie" },
  { title: "Shazam!", mediaType: "movie" },
  { title: "Birds of Prey", query: ["Birds of Prey", "Birds of Prey and the Fantabulous Emancipation of One Harley Quinn"], mediaType: "movie" },
  { title: "The Suicide Squad", mediaType: "movie" },
  { title: "Peacemaker", mediaType: "show", runtime: "Max" },
  { title: "Black Adam", mediaType: "movie" },
  { title: "Shazam! Fury of the Gods", mediaType: "movie" },
  { title: "The Flash", mediaType: "movie" },
  { title: "Blue Beetle", mediaType: "movie" },
  { title: "Aquaman and the Lost Kingdom", mediaType: "movie" },
  { title: "Creature Commandos", mediaType: "show", runtime: "Max" },
  { title: "Superman", query: ["Superman 2025", "Superman"], mediaType: "movie" }
];

const normalizeDCLookup = (value: string) =>
  value
    .toLowerCase()
    .replace(/collection|koleksiyonu|the\s+/gi, "")
    .replace(/[^a-z0-9ğüşıöç]+/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

const createDCChronologyFallbackMedia = (entry: DCChronologyEntry, index: number, sourceMedia?: Media | null): Media => {
  const displayTitle = entry.displayTitle || sourceMedia?.title || entry.title;
  const slug = normalizeDCLookup(displayTitle).replace(/\s+/g, "-") || `item-${index + 1}`;

  return {
    ...(sourceMedia || {}),
    id: `dc-chronology-${String(index + 1).padStart(2, "0")}-${slug}`,
    title: displayTitle,
    originalTitle: entry.displayTitle || sourceMedia?.originalTitle || sourceMedia?.title || entry.title,
    type: entry.mediaType || sourceMedia?.type || "movie",
    year: sourceMedia?.year || 0,
    genres: sourceMedia?.genres?.length ? sourceMedia.genres : ["DC", entry.mediaType === "show" ? "Dizi" : "Film"],
    rating: sourceMedia?.rating || 0,
    runtime: entry.runtime || sourceMedia?.runtime || (entry.mediaType === "show" ? "Max" : "DC"),
    overview: sourceMedia?.overview || `${displayTitle}, DC evreni izleme sırasındaki ${index + 1}. içeriktir.`,
    backdropUrl: sourceMedia?.backdropUrl || sourceMedia?.posterUrl || DC_FALLBACK_BACKDROP,
    posterUrl: sourceMedia?.posterUrl || sourceMedia?.backdropUrl || DC_FALLBACK_BACKDROP,
    studio: "dc_studios",
    cast: sourceMedia?.cast || [],
    backdropGradient: sourceMedia?.backdropGradient || "from-blue-950/55 via-zinc-950/95 to-black",
    isPopular: true,
    isFeatured: true,
    popularityScore: 9000 - index
  } as Media;
};

const createDCChronologyFallbackList = () =>
  DC_CHRONOLOGICAL_ENTRIES.map((entry, index) => createDCChronologyFallbackMedia(entry, index));

// Preload BAŞLIKLA eşlenir, indeksle değil: küratör listesi (19) ile preload
// dosyası (17) farklı uzunlukta — indeks hizalaması 8. sıradan sonra her
// girişi kaydırıp son içerikleri kopyalıyordu. İki faz: önce birebir eşleşme,
// sonra kalanlar için alt-dize eşleşmesi; her preload öğesi EN FAZLA BİR kez
// kullanılır (kopya istasyon oluşamaz), eşleşmeyen giriş dürüstçe yedeğe düşer.
const createDCChronologyPreloadedList = (preloaded: Media[] = []) => {
  const strictNormalize = (value: string) =>
    value.toLowerCase().replace(/[^a-z0-9ğüşıöç]+/gi, " ").replace(/\s+/g, " ").trim();

  const pool = preloaded.map((media) => ({
    media,
    keys: [media.originalTitle, media.title]
      .filter(Boolean)
      .map((title) => strictNormalize(title as string))
  }));
  const used = new Set<Media>();

  const queriesOf = (entry: DCChronologyEntry) => getDCEntryQueries(entry).map(strictNormalize);

  const sources: (Media | null)[] = DC_CHRONOLOGICAL_ENTRIES.map((entry) => {
    const queries = queriesOf(entry);
    const exact = pool.find((item) => !used.has(item.media) && item.keys.some((key) => queries.includes(key)));
    if (exact) used.add(exact.media);
    return exact?.media ?? null;
  });

  DC_CHRONOLOGICAL_ENTRIES.forEach((entry, index) => {
    if (sources[index]) return;
    const queries = queriesOf(entry);
    const fuzzy = pool.find(
      (item) =>
        !used.has(item.media) &&
        item.keys.some((key) => queries.some((query) => key.includes(query) || query.includes(key)))
    );
    if (fuzzy) {
      used.add(fuzzy.media);
      sources[index] = fuzzy.media;
    }
  });

  return DC_CHRONOLOGICAL_ENTRIES.map((entry, index) =>
    createDCChronologyFallbackMedia(entry, index, sources[index])
  );
};

const readDCChronologyCache = (): Media[] | null => {
  const preloaded = createDCChronologyPreloadedList();
  if (preloaded.length === DC_CHRONOLOGICAL_ENTRIES.length) {
    return preloaded;
  }

  return null;
};

const getDCEntryQueries = (entry: DCChronologyEntry) => {
  const rawQueries = [
    entry.title,
    entry.displayTitle,
    ...(Array.isArray(entry.query) ? entry.query : [entry.query])
  ].filter(Boolean) as string[];

  return rawQueries.filter((query, index, list) => list.indexOf(query) === index);
};

const pickBestDCSearchResult = (entry: DCChronologyEntry, results: Media[]) => {
  const lookupTargets = getDCEntryQueries(entry).map(normalizeDCLookup).filter(Boolean);
  const preferredPool = entry.mediaType ? results.filter((media) => media.type === entry.mediaType) : results;
  const pool = preferredPool.length > 0 ? preferredPool : results;

  return (
    pool.find((media) => lookupTargets.includes(normalizeDCLookup(media.title))) ||
    pool.find((media) => lookupTargets.includes(normalizeDCLookup(media.originalTitle || ""))) ||
    pool.find((media) => lookupTargets.some((target) => normalizeDCLookup(media.title).includes(target))) ||
    pool.find((media) => lookupTargets.some((target) => target.includes(normalizeDCLookup(media.title)))) ||
    pool[0] ||
    null
  );
};

async function resolveDCChronologyEntries(entries: DCChronologyEntry[]): Promise<Media[]> {
  // DC Hub must be instant and deterministic.
  // Runtime TMDb search is intentionally disabled here; run
  // `node scripts/build-dc-preload.mjs` once to generate poster/backdrop data.
  const catalog = await loadDCPreload();
  const preloaded = createDCChronologyPreloadedList(catalog.chronology);
  return entries.map((entry, index) => preloaded[index] || createDCChronologyFallbackMedia(entry, index));
}

async function resolveDCMovieTitles(titles: string[]): Promise<Media[]> {
  const entries = titles.map<DCChronologyEntry>((title) => ({ title, mediaType: "movie" }));
  const settled = await Promise.allSettled(
    entries.map(async (entry) => {
      const results = await searchMultiFromTmdb(entry.title, 8);
      return pickBestDCSearchResult(entry, results);
    })
  );

  const seen = new Set<string>();
  return settled
    .map((result) => (result.status === "fulfilled" ? result.value : null))
    .filter((media): media is Media => Boolean(media))
    .filter((media) => {
      if (seen.has(media.id)) return false;
      seen.add(media.id);
      return true;
    });
}

const readStoredStringArray = (key: string): string[] => {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      window.localStorage.removeItem(key);
      return [];
    }
    return Array.from(new Set(
      parsed.filter((value): value is string => typeof value === "string" && value.trim().length > 0)
    ));
  } catch (error) {
    console.warn(`Invalid local state removed: ${key}`, error);
    try {
      window.localStorage.removeItem(key);
    } catch {
      // Storage can be disabled independently of the renderer.
    }
    return [];
  }
};

export default function App() {
  // Dynamic Real-Time Clock matching Mockup specifications
  const [timeStr, setTimeStr] = useState("21:42");
  useEffect(() => {
    const updateClock = () => {
      const now = new Date();
      const hrs = String(now.getHours()).padStart(2, '0');
      const mins = String(now.getMinutes()).padStart(2, '0');
      setTimeStr(`${hrs}:${mins}`);
    };
    updateClock();
    const interval = setInterval(updateClock, 30000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    // Older builds stored the Real-Debrid credential in renderer storage.
    // The desktop backend now reads it from desktop.env/.env.local only.
    window.localStorage.removeItem("sali.realDebridToken");
  }, []);

  // Watchlist LocalStorage Synchronization
  const [watchlistIds, setWatchlistIds] = useState<string[]>(() => (
    readStoredStringArray("sali_watchlist")
  ));
  const initialWatchlistIdsRef = useRef([...watchlistIds]);
  const [isPairingOpen, setIsPairingOpen] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem("sali_watchlist", JSON.stringify(watchlistIds));
    } catch (error) {
      console.warn("Watchlist local persistence failed", error);
    }
  }, [watchlistIds]);

  useEffect(() => {
    let cancelled = false;
    let stopPolling = () => {};

    const applySharedState = (state: SharedUserState) => {
      if (cancelled) return;
      setWatchlistIds(state.watchlistEntries.filter((entry) => entry.added).map((entry) => entry.mediaId));
      replaceWatchedSnapshot(
        state.watchedEntries.filter((entry) => entry.watched).map((entry) => entry.mediaKey)
      );
      replaceEpisodeResumeSnapshot(Object.fromEntries(
        state.resumePoints.map((point) => [String(point.tmdbId), {
          season: point.season,
          episode: point.episode,
          updatedAt: point.updatedAt
        }])
      ));
    };

    const localResumePoints = getEpisodeResumeSnapshot();
    const initialPatch = {
      watchlistEntries: initialWatchlistIdsRef.current.map((mediaId) => ({
        mediaId,
        added: true,
        updatedAt: 1
      })),
      watchedEntries: Array.from(getWatchedSnapshot()).map((mediaKey) => ({
        mediaKey,
        watched: true,
        updatedAt: 1
      })),
      resumePoints: Object.entries(localResumePoints).map(([tmdbId, point]) => ({
        tmdbId: Number(tmdbId),
        season: point.season,
        episode: point.episode,
        updatedAt: point.updatedAt || 1
      }))
    };

    void mergeSharedState(initialPatch)
      .then(applySharedState)
      .catch((error) => console.warn("Initial shared state merge failed", error))
      .finally(() => {
        if (!cancelled) stopPolling = startSharedStatePolling(applySharedState);
      });

    const onWatchedChanged = (event: Event) => {
      const detail = (event as CustomEvent).detail || {};
      if (detail.mediaKey) void syncWatchedEntry(String(detail.mediaKey), detail.watched !== false);
    };
    const onResumePointChanged = (event: Event) => {
      const detail = (event as CustomEvent).detail || {};
      if (detail.tmdbId && detail.season && detail.episode) {
        void syncResumePoint(Number(detail.tmdbId), Number(detail.season), Number(detail.episode));
      }
    };
    window.addEventListener("sali-watched-changed", onWatchedChanged);
    window.addEventListener("sali-resume-point-changed", onResumePointChanged);

    return () => {
      cancelled = true;
      stopPolling();
      window.removeEventListener("sali-watched-changed", onWatchedChanged);
      window.removeEventListener("sali-resume-point-changed", onResumePointChanged);
    };
  }, []);

  // Core App states
  const [activeTab, setActiveTab] = useState<ActiveTab>("home");
  const [selectedMedia, setSelectedMedia] = useState<Media | null>(null);
  const [selectedMediaDirectPlay, setSelectedMediaDirectPlay] = useState(false);
  const [playerSource, setPlayerSource] = useState<PlayerSource | null>(null);
  const [realDebridResolveJob, setRealDebridResolveJob] = useState<RealDebridResolveJob | null>(null);
  const [tmdbMovies, setTmdbMovies] = useState<Media[]>(() => readHomeShelfCache<Media>(HOME_MOVIES_CACHE_KEY, 8));
  const [tmdbShows, setTmdbShows] = useState<Media[]>(() => readHomeShelfCache<Media>(HOME_SHOWS_CACHE_KEY, 8));
  const [tmdbCollections, setTmdbCollections] = useState<Collection[]>(() => {
    const cached = readHomeShelfCache<Collection>(HOME_COLLECTIONS_CACHE_KEY, 20);
    return cached.length > 0
      ? cached
      : (getFilmSeriesCatalogSnapshot()?.collections || []);
  });
  const [selectedDirector, setSelectedDirector] = useState<Director | null>(null);
  const [directorMovies, setDirectorMovies] = useState<Media[]>([]);
  const [directorMovieCache, setDirectorMovieCache] = useState<Record<string, Media[]>>({});
  const [isDirectorMoviesLoading, setIsDirectorMoviesLoading] = useState(false);
  const [directorMoviesError, setDirectorMoviesError] = useState<string | null>(null);
  const directorMoviesRequestRef = useRef(0);
  const directorReturnFocusRef = useRef<{ view: "home" | "directors"; index: number; query: string }>({
    view: "home",
    index: 0,
    query: ""
  });

  const [homeDataStatus, setHomeDataStatus] = useState(() => ({
    movies: tmdbMovies.length > 0,
    shows: tmdbShows.length > 0,
    collections: tmdbCollections.length > 0
  }));
  const [tmdbLoadError, setTmdbLoadError] = useState<string | null>(null);

  const openRealDebridPlayer = (
    media: Media,
    payload: RealDebridResolvePayload,
    context: { seasonNumber?: number; episodeNumber?: number } = {}
  ) => {
    void loadEmbyPlayerView();
    React.startTransition(() => setPlayerSource({
      src: payload.streamUrl,
      transcodeAudioSrc: payload.transcodeAudioUrl || undefined,
      nativeSessionId: payload.nativeSessionId,
      nativePlayback: payload.nativePlayback,
      matchSource: payload.matchSource,
      title: media.title,
      mediaKey: media.id,
      type: media.type,
      originalTitle: media.originalTitle,
      tmdbId: media.tmdbId,
      seasonNumber: context.seasonNumber,
      episodeNumber: context.episodeNumber,
      subtitle: payload.filename || media.originalTitle || media.runtime,
      poster: media.backdropUrl || media.posterUrl,
      year: media.year,
      runtimeSeconds: payload.durationSeconds || mediaRuntimeToSeconds(media),
      resumeSeconds: getSharedResumeSeconds({
        type: media.type,
        tmdbId: media.tmdbId,
        seasonNumber: context.seasonNumber,
        episodeNumber: context.episodeNumber
      }),
      filename: payload.filename,
      host: payload.host || (payload.debridProvider === "alldebrid" ? "AllDebrid" : "Real-Debrid"),
      mimeType: payload.mimeType,
      filesize: payload.filesize,
      audioCompatibility: payload.audioCompatibility,
      sourceProfile: payload.sourceProfile
    }));
  };

  const resolveRealDebridFromApp = async ({
    media,
    link,
    password,
    token,
    debridProvider = "realdebrid",
    allDebridToken,
    seasonNumber,
    episodeNumber
  }: RealDebridResolveRequest): Promise<RealDebridResolveResult> => {
    const cleanLink = link.trim();
    const providerName = debridProvider === "alldebrid" ? "AllDebrid" : "Real-Debrid";

    if (!cleanLink) {
      return { ok: false, error: "Link veya magnet boş olamaz." };
    }

    const jobId = Date.now();
    setRealDebridResolveJob({
      id: jobId,
      title: media.title,
      debridProvider,
      status: "resolving"
    });

    try {
      const response = await fetch("/api/real-debrid/resolve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          link: cleanLink,
          password: password?.trim() || undefined,
          token: debridProvider === "realdebrid" ? token?.trim() || undefined : undefined,
          debridProvider,
          allDebridToken: debridProvider === "alldebrid" ? allDebridToken?.trim() || undefined : undefined,
          mediaKey: media.id,
          tmdbId: media.tmdbId,
          title: media.title,
          originalTitle: media.originalTitle,
          year: media.year,
          type: media.type,
          seasonNumber,
          episodeNumber,
          remember: true
        })
      });

      const payload = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(payload?.error || `${providerName} çözümleme başarısız oldu.`);
      }

      if (!payload?.streamUrl) {
        throw new Error(`${providerName} stream linki dönmedi.`);
      }

      openRealDebridPlayer(media, payload, { seasonNumber, episodeNumber });
      setRealDebridResolveJob((current) => (current?.id === jobId ? null : current));
      return { ok: true };
    } catch (error) {
      const message = error instanceof Error ? error.message : `${providerName} hatası.`;
      const normalizedMessage =
        message.includes("Failed to fetch") || message.includes("Unexpected token")
          ? "Kaynak servisine ulaşılamadı. Tekrar dene."
          : message;

      setRealDebridResolveJob((current) =>
        current?.id === jobId
          ? {
              id: jobId,
              title: media.title,
              debridProvider,
              status: "error",
              error: normalizedMessage
            }
          : current
      );

      return { ok: false, error: normalizedMessage };
    }
  };

  useEffect(() => {
    let isMounted = true;

    if (tmdbMovies.length === 0) {
      fetchPopularMoviesFromTmdb(40)
        .then((movies) => {
          if (!isMounted) return;
          if (movies.length > 0) {
            setTmdbMovies(movies);
            writeHomeShelfCache(HOME_MOVIES_CACHE_KEY, movies, 8);
            setTmdbLoadError(null);
          }
        })
        .catch((error) => {
          if (!isMounted) return;
          console.warn("TMDb popular movie load failed. Falling back to local demo media.", error);
          setTmdbLoadError("TMDb film bağlantısı kurulamadı; yerel demo film görselleri kullanılıyor.");
        })
        .finally(() => {
          if (isMounted) setHomeDataStatus((prev) => ({ ...prev, movies: true }));
        });
    }

    if (tmdbShows.length === 0) {
      fetchPopularShowsFromTmdb(40)
        .then((shows) => {
          if (!isMounted) return;
          if (shows.length > 0) {
            setTmdbShows(shows);
            writeHomeShelfCache(HOME_SHOWS_CACHE_KEY, shows, 8);
          }
        })
        .catch((error) => {
          if (!isMounted) return;
          console.warn("TMDb popular show load failed. Falling back to local demo shows.", error);
        })
        .finally(() => {
          if (isMounted) setHomeDataStatus((prev) => ({ ...prev, shows: true }));
        });
    }

    return () => {
      isMounted = false;
    };
  }, []);
  
  // Brand Filter & Collection states
  const [selectedBrandId, setSelectedBrandId] = useState<string | null>(null);
  const [selectedCollectionId, setSelectedCollectionId] = useState<string | null>(null);
  const [selectedMarvelCollectionId, setSelectedMarvelCollectionId] = useState<string | null>(null);
  const [selectedDCCollectionId, setSelectedDCCollectionId] = useState<string | null>(null);

  // Search input query
  const [searchQuery, setSearchQuery] = useState("");
  const [seriesQuery, setSeriesQuery] = useState("");
  const [movieQuery, setMovieQuery] = useState("");
  const [showQuery, setShowQuery] = useState("");
  const [studioSearchQuery, setStudioSearchQuery] = useState("");
  const deferredStudioSearchQuery = useDeferredValue(studioSearchQuery);
  const matchesPageSearch = useCatalogSearch(searchQuery);
  const matchesSeriesSearch = useCatalogSearch(seriesQuery);
  const matchesMovieSearch = useCatalogSearch(movieQuery);
  const matchesShowSearch = useCatalogSearch(showQuery);
  const matchesStudioSearch = useCatalogSearch(deferredStudioSearchQuery);
  const [returnRow, setReturnRow] = useState<number | null>(null);
  const [isSearchActive, setIsSearchActive] = useState(false);
  const studioSearchInputRef = useRef<HTMLInputElement>(null);

  // Sidebar global TMDb search overlay. This is separate from page-local filters.
  const [isGlobalSearchOpen, setIsGlobalSearchOpen] = useState(false);
  const [globalSearchQuery, setGlobalSearchQuery] = useState("");
  const [globalSearchResults, setGlobalSearchResults] = useState<Media[]>([]);
  const [isGlobalSearching, setIsGlobalSearching] = useState(false);
  const [globalSearchError, setGlobalSearchError] = useState<string | null>(null);
  const [globalSearchFocusedSection, setGlobalSearchFocusedSection] = useState<"movie" | "show">("movie");
  const [globalSearchFocusedIndex, setGlobalSearchFocusedIndex] = useState(0);
  const globalSearchInputRef = useRef<HTMLInputElement>(null);
  const globalSearchRequestRef = useRef(0);
  const globalSearchAbortRef = useRef<AbortController | null>(null);

  const [mcuChronologyMovies, setMcuChronologyMovies] = useState<Media[]>(() =>
    readMarvelChronologyCache() || createMarvelChronologyFallbackList()
  );
  const [marvelMoviesPreloaded, setMarvelMoviesPreloaded] = useState<Media[]>([]);
  const [marvelSeriesPreloaded, setMarvelSeriesPreloaded] = useState<Media[]>([]);
  const [marvelCollectionMovieCache, setMarvelCollectionMovieCache] = useState<Record<string, Media[]>>({});
  const [dcChronologyMovies, setDcChronologyMovies] = useState<Media[]>(() =>
    readDCChronologyCache() || createDCChronologyFallbackList()
  );
  const [dcMoviesPreloaded, setDcMoviesPreloaded] = useState<Media[]>([]);
  const [dcSeriesPreloaded, setDcSeriesPreloaded] = useState<Media[]>([]);
  const [dcCollectionMovieCache, setDcCollectionMovieCache] = useState<Record<string, Media[]>>({});
  const [collectionMovieCache, setCollectionMovieCache] = useState<Record<string, Media[]>>({});
  const [filmSeriesPreloaded, setFilmSeriesPreloaded] = useState<Collection[]>(() => (
    getFilmSeriesCatalogSnapshot()?.collections || []
  ));
  const [hboSeriesPreloaded, setHboSeriesPreloaded] = useState<Media[]>([]);
  const [hboFilmsDocsPreloaded, setHboFilmsDocsPreloaded] = useState<Media[]>([]);
  const [a24SeriesPreloaded, setA24SeriesPreloaded] = useState<Media[]>([]);
  const [a24FilmsPreloaded, setA24FilmsPreloaded] = useState<Media[]>([]);
  const [netflixSeriesPreloaded, setNetflixSeriesPreloaded] = useState<Media[]>([]);
  const [netflixMoviesPreloaded, setNetflixMoviesPreloaded] = useState<Media[]>([]);
  const [disneySeriesPreloaded, setDisneySeriesPreloaded] = useState<Media[]>([]);
  const [disneyFilmsPreloaded, setDisneyFilmsPreloaded] = useState<Media[]>([]);

  // Keyboard navigation coordinate states
  const [focusedRowIndex, setFocusedRowIndex] = useState(0);
  const [focusedColIndex, setFocusedColIndex] = useState(0);
  const [isSidebarFocused, setIsSidebarFocused] = useState(false);
  const [focusedNavIndex, setFocusedNavIndex] = useState(0);
  const [hoveredNavIndex, setHoveredNavIndex] = useState<number | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [gridColumnCount, setGridColumnCount] = useState(6);
  const previousGridColumnCountRef = useRef(6);
  const remappingArchiveColumns = activeTab === "collections" && previousGridColumnCountRef.current !== gridColumnCount;

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (container) container.scrollTo({ top: 0, left: 0, behavior: "auto" });
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
  }, [activeTab]);

  useLayoutEffect(() => {
    if (activeTab === "collections" && selectedCollectionId) return;
    const selectorByTab: Partial<Record<ActiveTab, string>> = {
      movies: "[data-sali-responsive-grid='movies']",
      shows: "[data-sali-responsive-grid='shows']",
      directors: "[data-sali-responsive-grid='directors']",
      collections: "[data-sali-responsive-grid='collections']",
      watchlist: "[data-sali-responsive-grid='watchlist']"
    };
    const selector = selectorByTab[activeTab];
    if (!selector) {
      setGridColumnCount(6);
      return;
    }

    const grid = document.querySelector<HTMLElement>(selector);
    const updateColumnCount = () => {
      const template = grid ? window.getComputedStyle(grid).gridTemplateColumns : "";
      const measuredColumns = template && template !== "none"
        ? template.split(/\s+/).filter(Boolean).length
        : 0;
      if (measuredColumns > 0) {
        setGridColumnCount((current) => current === measuredColumns ? current : measuredColumns);
        return;
      }

      const width = window.innerWidth;
      const fallback = activeTab === "collections"
        ? (width >= 768 ? 3 : 1)
        : activeTab === "directors"
          ? (width >= 1280 ? 6 : width >= 768 ? 4 : 2)
          : width >= 1280 ? 6 : width >= 1024 ? 5 : width >= 768 ? 4 : width >= 640 ? 3 : 2;
      setGridColumnCount((current) => current === fallback ? current : fallback);
    };

    updateColumnCount();
    window.addEventListener("resize", updateColumnCount);
    const observer = grid && typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(updateColumnCount)
      : null;
    if (grid && observer) observer.observe(grid);
    return () => {
      window.removeEventListener("resize", updateColumnCount);
      observer?.disconnect();
    };
  }, [activeTab, selectedDirector, selectedCollectionId]);

  useLayoutEffect(() => {
    const previousColumns = previousGridColumnCountRef.current;
    if (previousColumns === gridColumnCount) return;
    previousGridColumnCountRef.current = gridColumnCount;
    // Home shelves and the director's horizontal filmography use their own
    // row/column coordinates, independently of the archive grid column count.
    if (activeTab === "home" || (activeTab === "movies" && selectedDirector)) return;
    const absoluteIndex = Math.max(0, focusedRowIndex * previousColumns + focusedColIndex);
    setFocusedRowIndex(Math.floor(absoluteIndex / gridColumnCount));
    setFocusedColIndex(absoluteIndex % gridColumnCount);
  }, [gridColumnCount, activeTab, selectedDirector]);
  const directorArchiveSentinelRef = useRef<HTMLDivElement>(null);
  const [directorRenderLimit, setDirectorRenderLimit] = useState(36);
  const skipNextFocusResetRef = useRef(false);
  const collectionReturnIndexRef = useRef(0);
  const archiveHomeReturnRef = useRef<{ id?: string; index: number } | null>(null);
  const restoreSeriesFocusRef = useRef<"card" | "all" | null>(null);
  const marvelReturnColRef = useRef(0);
  const dcReturnColRef = useRef(0);
  const collectionMovieLoadRef = useRef(new Set<string>());
  const marvelChronologyLoadStartedRef = useRef(false);
  const dcChronologyLoadStartedRef = useRef(false);

  const openGlobalSearch = () => {
    setIsGlobalSearchOpen(true);
    setIsSidebarFocused(false);
    setGlobalSearchFocusedSection("movie");
    setGlobalSearchFocusedIndex(0);
  };

  const closeGlobalSearch = useCallback(() => {
    globalSearchRequestRef.current += 1;
    globalSearchAbortRef.current?.abort();
    globalSearchAbortRef.current = null;
    setIsGlobalSearchOpen(false);
    setGlobalSearchQuery("");
    setGlobalSearchResults([]);
    setGlobalSearchError(null);
    setIsGlobalSearching(false);
    setGlobalSearchFocusedSection("movie");
    setGlobalSearchFocusedIndex(0);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const runWarmup = () => {
      if (cancelled) return;
      void warmVisualRoutes();
      ["hbo", "a24", "disney", "netflix", "director-filmographies"].forEach((catalog) => {
        prefetchCatalog(catalog as Parameters<typeof prefetchCatalog>[0]);
      });
      void loadMarvelPreload();
      void loadDCPreload();
    };

    const idleWindow = window as Window & {
      requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number;
      cancelIdleCallback?: (handle: number) => void;
    };
    const idleHandle = idleWindow.requestIdleCallback?.(runWarmup, { timeout: 1_200 });
    const timer = idleHandle === undefined
      ? window.setTimeout(runWarmup, 350)
      : null;

    return () => {
      cancelled = true;
      if (idleHandle !== undefined) idleWindow.cancelIdleCallback?.(idleHandle);
      if (timer !== null) window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    let isCancelled = false;
    loadFilmSeriesCatalog()
      .then((catalog) => {
        if (isCancelled) return;
        setFilmSeriesPreloaded(catalog.collections || []);
        setTmdbCollections(catalog.collections || []);
      })
      .catch((error) => {
        console.warn("Film series catalog load failed", error);
      })
      .finally(() => {
        if (!isCancelled) setHomeDataStatus((previous) => ({ ...previous, collections: true }));
      });

    return () => {
      isCancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!selectedBrandId) return;

    let isCancelled = false;
    const loadSelectedBrandCatalog = async () => {
      if (selectedBrandId === "hbo" && hboSeriesPreloaded.length === 0 && hboFilmsDocsPreloaded.length === 0) {
        const catalog = await loadHboCatalog();
        if (!isCancelled) {
          setHboSeriesPreloaded(catalog.series || []);
          setHboFilmsDocsPreloaded(catalog.filmsAndDocs || []);
        }
      } else if (selectedBrandId === "a24" && a24SeriesPreloaded.length === 0 && a24FilmsPreloaded.length === 0) {
        const catalog = await loadA24Catalog();
        if (!isCancelled) {
          setA24SeriesPreloaded(catalog.series || []);
          setA24FilmsPreloaded(catalog.films || []);
        }
      } else if (selectedBrandId === "disney" && disneySeriesPreloaded.length === 0 && disneyFilmsPreloaded.length === 0) {
        const catalog = await loadDisneyCatalog();
        if (!isCancelled) {
          setDisneySeriesPreloaded(catalog.series || []);
          setDisneyFilmsPreloaded(catalog.films || []);
        }
      } else if (selectedBrandId === "netflix" && netflixSeriesPreloaded.length === 0 && netflixMoviesPreloaded.length === 0) {
        const catalog = await loadNetflixCatalog();
        if (!isCancelled) {
          setNetflixSeriesPreloaded(catalog.series || []);
          setNetflixMoviesPreloaded(catalog.films || []);
        }
      }
    };

    void loadSelectedBrandCatalog().catch((error) => {
      console.warn(`${selectedBrandId} catalog load failed`, error);
    });

    return () => {
      isCancelled = true;
    };
  }, [
    a24FilmsPreloaded.length,
    a24SeriesPreloaded.length,
    disneyFilmsPreloaded.length,
    disneySeriesPreloaded.length,
    hboFilmsDocsPreloaded.length,
    hboSeriesPreloaded.length,
    netflixMoviesPreloaded.length,
    netflixSeriesPreloaded.length,
    selectedBrandId
  ]);

  useEffect(() => {
    if (!isGlobalSearchOpen) return;
    const timer = window.setTimeout(() => globalSearchInputRef.current?.focus(), 40);
    return () => window.clearTimeout(timer);
  }, [isGlobalSearchOpen]);

  // Arama penceresi açıkken yalnız gerçek çıkış tuşunu ana sayfanın büyük
  // klavye yöneticisinden önce yakala. Delete/Backspace her zaman metin
  // düzenleme olarak kalır; sorgunun boşalması arama yüzeyini kapatmaz.
  useEffect(() => {
    if (!isGlobalSearchOpen) return;

    const handleGlobalSearchExit = (event: KeyboardEvent) => {
      if (document.querySelector('[data-sali-source-providers="true"]')) return;
      if (event.key !== "Escape") return;

      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      closeGlobalSearch();
    };

    window.addEventListener("keydown", handleGlobalSearchExit, { capture: true });
    return () => window.removeEventListener("keydown", handleGlobalSearchExit, { capture: true });
  }, [closeGlobalSearch, isGlobalSearchOpen]);

  useEffect(() => {
    if (!isGlobalSearchOpen) return;

    const cleanQuery = globalSearchQuery.trim();
    const requestId = globalSearchRequestRef.current + 1;
    globalSearchRequestRef.current = requestId;
    globalSearchAbortRef.current?.abort();
    globalSearchAbortRef.current = null;

    if (cleanQuery.length < 2) {
      setGlobalSearchResults([]);
      setGlobalSearchError(null);
      setIsGlobalSearching(false);
      return;
    }

    setIsGlobalSearching(true);
    setGlobalSearchError(null);
    setGlobalSearchResults([]);

    const timer = window.setTimeout(() => {
      const controller = new AbortController();
      globalSearchAbortRef.current = controller;
      searchMultiFromTmdb(cleanQuery, 24, controller.signal)
        .then((results) => {
          if (globalSearchRequestRef.current !== requestId) return;
          // Search Atlas always opens on the movie rail when movies exist.
          // Shows remain one ArrowDown away; show-only searches still open on TV.
          const hasMovies = results.some((media) => media.type === "movie");
          const hasShows = results.some((media) => media.type === "show");
          setGlobalSearchFocusedSection(hasMovies || !hasShows ? "movie" : "show");
          setGlobalSearchFocusedIndex(0);
          setGlobalSearchResults(results);
          setGlobalSearchError(results.length === 0 ? "Sonuç bulunamadı." : null);
        })
        .catch((error) => {
          if (globalSearchRequestRef.current !== requestId) return;
          if (error instanceof DOMException && error.name === "AbortError") return;
          console.warn("TMDb global search failed", error);
          setGlobalSearchResults([]);
          setGlobalSearchError("TMDb araması çalışmadı. Bağlantı veya token kontrol edilmeli.");
        })
        .finally(() => {
          if (globalSearchAbortRef.current === controller) {
            globalSearchAbortRef.current = null;
          }
          if (globalSearchRequestRef.current === requestId) setIsGlobalSearching(false);
        });
    }, 220);

    return () => {
      window.clearTimeout(timer);
      globalSearchAbortRef.current?.abort();
    };
  }, [globalSearchQuery, isGlobalSearchOpen]);

  const globalSearchMovieResults = useMemo(
    () => globalSearchResults.filter((media) => media.type === "movie"),
    [globalSearchResults]
  );
  const globalSearchShowResults = useMemo(
    () => globalSearchResults.filter((media) => media.type === "show"),
    [globalSearchResults]
  );

  useEffect(() => {
    if (!isGlobalSearchOpen) return;

    // Search results enter through the movie rail by design. If the query has
    // no movie result, the first show becomes the initial focus instead.
    if (globalSearchMovieResults.length > 0) {
      setGlobalSearchFocusedSection("movie");
      setGlobalSearchFocusedIndex(0);
      return;
    }

    if (globalSearchShowResults.length > 0) {
      setGlobalSearchFocusedSection("show");
      setGlobalSearchFocusedIndex(0);
      return;
    }

    setGlobalSearchFocusedSection("movie");
    setGlobalSearchFocusedIndex(0);
  }, [isGlobalSearchOpen, globalSearchResults, globalSearchMovieResults.length, globalSearchShowResults.length]);

  useEffect(() => {
    if (!isGlobalSearchOpen) return;

    const timer = window.setTimeout(() => {
      document.getElementById("global-search-focused-card")?.scrollIntoView({
        block: "nearest",
        inline: "nearest"
      });
    }, 0);

    return () => window.clearTimeout(timer);
  }, [isGlobalSearchOpen, globalSearchFocusedSection, globalSearchFocusedIndex, globalSearchMovieResults.length, globalSearchShowResults.length]);

  useEffect(() => {
    if (selectedBrandId !== "marvel_studios" || marvelChronologyLoadStartedRef.current) return;

    marvelChronologyLoadStartedRef.current = true;
    let isCancelled = false;

    loadMarvelPreload()
      .then((catalog) => {
        if (isCancelled) return;
        setMarvelMoviesPreloaded(catalog.movies);
        setMarvelSeriesPreloaded(catalog.series);
      })
      .catch((error) => console.warn("Marvel preload load failed", error));

    // The row must always stay at the full curated count. TMDb can randomly miss
    // a few items during parallel loads, so fallbacks are shown immediately and
    // successful TMDb matches replace them when they arrive.
    resolveMarvelChronologyEntries(MCU_CHRONOLOGICAL_ENTRIES)
      .then((items) => {
        if (!isCancelled) setMcuChronologyMovies(items);
      })
      .catch((error) => {
        console.warn("MCU chronology load failed", error);
        if (!isCancelled) setMcuChronologyMovies(createMarvelChronologyFallbackList());
        marvelChronologyLoadStartedRef.current = false;
      });

    return () => {
      isCancelled = true;
    };
  }, [selectedBrandId]);

  useEffect(() => {
    if (selectedBrandId !== "marvel_studios" || !selectedMarvelCollectionId) return;
    if (marvelCollectionMovieCache[selectedMarvelCollectionId]) return;

    const config = MARVEL_COLLECTION_CONFIGS.find((item) => item.id === selectedMarvelCollectionId);
    if (!config) return;

    let isCancelled = false;
    resolveMarvelMovieTitles(config.movieTitles)
      .then((movies) => {
        if (isCancelled) return;
        setMarvelCollectionMovieCache((prev) => ({ ...prev, [config.id]: movies }));
      })
      .catch((error) => console.warn("Marvel collection movie load failed", config.title, error));

    return () => {
      isCancelled = true;
    };
  }, [selectedBrandId, selectedMarvelCollectionId, marvelCollectionMovieCache]);


  // Zaman Makinesi köprüsü: hero'daki CTA / destan bantları "satır 2'ye,
  // şu istasyona odaklan" der — satır aurası kronolojiye geçer, klavye
  // hedef istasyondan devam eder, dikey+yatay kaydırmayı App'in animatörleri
  // yapar (tek yazar). Nonce, odak zaten hedefteyken bile (tekrar tıklama)
  // dikey kaydırmanın çalışmasını garanti eder.
  const [hubJumpNonce, setHubJumpNonce] = useState(0);
  useEffect(() => {
    const onHubFocusRow = (event: Event) => {
      if (!selectedBrandId) return;
      const detail = (event as CustomEvent).detail;
      if (!detail) return;
      if (typeof detail.row === "number") setFocusedRowIndex(detail.row);
      if (typeof detail.col === "number") setFocusedColIndex(Math.max(0, detail.col));
      setHubJumpNonce((nonce) => nonce + 1);
    };
    window.addEventListener("sali-hub-focus-row", onHubFocusRow);
    return () => window.removeEventListener("sali-hub-focus-row", onHubFocusRow);
  }, [selectedBrandId]);
  const previousHubJumpNonceRef = useRef(0);

  useEffect(() => {
    if (selectedBrandId !== "dc_studios" || dcChronologyLoadStartedRef.current) return;

    dcChronologyLoadStartedRef.current = true;
    let isCancelled = false;

    loadDCPreload()
      .then((catalog) => {
        if (isCancelled) return;
        setDcMoviesPreloaded(catalog.movies);
        setDcSeriesPreloaded(catalog.series);
      })
      .catch((error) => console.warn("DC preload load failed", error));

    // DC row stays at the full curated count. TMDb runtime search is disabled;
    // run the preload script once for real posters/backdrops.
    resolveDCChronologyEntries(DC_CHRONOLOGICAL_ENTRIES)
      .then((items) => {
        if (!isCancelled) setDcChronologyMovies(items);
      })
      .catch((error) => {
        console.warn("DC chronology load failed", error);
        if (!isCancelled) setDcChronologyMovies(createDCChronologyFallbackList());
        dcChronologyLoadStartedRef.current = false;
      });

    return () => {
      isCancelled = true;
    };
  }, [selectedBrandId]);

  useEffect(() => {
    if (selectedBrandId !== "dc_studios" || !selectedDCCollectionId) return;
    if (dcCollectionMovieCache[selectedDCCollectionId]) return;

    const config = DC_COLLECTION_CONFIGS.find((item) => item.id === selectedDCCollectionId);
    if (!config) return;

    let isCancelled = false;
    resolveDCMovieTitles(config.movieTitles)
      .then((movies) => {
        if (isCancelled) return;
        setDcCollectionMovieCache((prev) => ({ ...prev, [config.id]: movies }));
      })
      .catch((error) => console.warn("DC collection movie load failed", config.title, error));

    return () => {
      isCancelled = true;
    };
  }, [selectedBrandId, selectedDCCollectionId, dcCollectionMovieCache]);

  // Reset focus coordinates cleanly when switching tabs or filters.
  // Marvel collection detail -> hub back navigation preserves the focused series card.
  useEffect(() => {
    if (skipNextFocusResetRef.current) {
      skipNextFocusResetRef.current = false;
      return;
    }

    setFocusedRowIndex(0);
    setFocusedColIndex(0);
  }, [activeTab, selectedBrandId, selectedCollectionId, selectedMarvelCollectionId, selectedDCCollectionId, searchQuery, movieQuery, showQuery, seriesQuery, deferredStudioSearchQuery]);

  useEffect(() => {
    setStudioSearchQuery("");
  }, [selectedBrandId, selectedMarvelCollectionId, selectedDCCollectionId]);

  const fallbackMovies = useMemo(() => MOVIES_AND_SHOWS.filter(m => m.type === "movie"), []);
  const fallbackShows = useMemo(() => MOVIES_AND_SHOWS.filter(m => m.type === "show"), []);
  const rowMovies = useMemo(
    () => tmdbMovies.length > 0 ? tmdbMovies : (homeDataStatus.movies ? fallbackMovies : []),
    [fallbackMovies, homeDataStatus.movies, tmdbMovies]
  );
  const rowShows = useMemo(
    () => tmdbShows.length > 0 ? tmdbShows : (homeDataStatus.shows ? fallbackShows : []),
    [fallbackShows, homeDataStatus.shows, tmdbShows]
  );
  const rowCollections = useMemo(
    () => tmdbCollections.length > 0
      ? tmdbCollections
      : (filmSeriesPreloaded.length > 0 ? filmSeriesPreloaded : (homeDataStatus.collections ? COLLECTIONS : [])),
    [filmSeriesPreloaded, homeDataStatus.collections, tmdbCollections]
  );
  const watchedSeriesSnapshot = useSyncExternalStore(subscribeWatched, getWatchedSnapshot, getWatchedSnapshot);
  const [seriesFilter, setSeriesFilter] = useState<SeriesFilter>("all");
  const seriesProgress = useMemo(() => Object.fromEntries(rowCollections.map(collection => [
    collection.id, getSeriesProgress(collection, watchedSeriesSnapshot, collectionMovieCache[collection.id])
  ])), [rowCollections, watchedSeriesSnapshot, collectionMovieCache]);
  const seriesCatalogNumbers = useMemo(() => Object.fromEntries(rowCollections.map((collection, index) => [collection.id, index + 1])), [rowCollections]);
  const seriesCounts = useMemo(() => ({
    all: rowCollections.length,
    progress: rowCollections.filter(collection => matchesSeriesFilter(seriesProgress[collection.id], "progress")).length,
    completed: rowCollections.filter(collection => seriesProgress[collection.id].completed).length,
  }), [rowCollections, seriesProgress]);
  const statusCollections = useMemo(() => rowCollections.filter(collection => matchesSeriesFilter(seriesProgress[collection.id], seriesFilter)), [rowCollections, seriesProgress, seriesFilter]);
  const changeSeriesFilter = (filter: SeriesFilter) => {
    setSeriesFilter(filter);
    setFocusedRowIndex(activeTab === "home" ? 2 : 0);
    setFocusedColIndex(0);
    setIsSidebarFocused(false);
  };
  const filteredCollections = useMemo(() => {
    return statusCollections.filter(matchesPageSearch);
  }, [statusCollections, matchesPageSearch]);
  // Salon Planı en çok izlenen seriden başlar (TMDB oy toplamı).
  const homeSeriesList = useMemo(() => {
    return sortSeriesByAudience(statusCollections.filter(matchesSeriesSearch));
  }, [statusCollections, matchesSeriesSearch]);
  useEffect(() => {
    if (activeTab !== "collections") archiveHomeReturnRef.current = null;
  }, [activeTab]);

  useLayoutEffect(() => {
    if (selectedCollectionId || selectedMedia || selectedBrandId || isSidebarFocused || remappingArchiveColumns) return;
    const archive = activeTab === "collections";
    if (!archive && (activeTab !== "home" || focusedRowIndex !== 2)) return;
    const scope = archive ? ".fse-archive" : "[data-film-series-gallery]";
    const restoring = restoreSeriesFocusRef.current;
    if (!restoring && !(archive && document.activeElement?.closest(".fse-archive-grid [data-film-series-card]"))) return;
    const selector = restoring === "all" ? ".fso-all" : "[data-film-series-selected]";
    const target = document.querySelector<HTMLElement>(`${scope} ${selector}`)
      ?? (restoring ? document.querySelector<HTMLElement>(`${scope} [aria-pressed="true"]`) : null);
    if (target) {
      restoreSeriesFocusRef.current = null;
      if (target !== document.activeElement) target.focus({ preventScroll: true });
    }
  }, [activeTab, focusedRowIndex, focusedColIndex, gridColumnCount, selectedCollectionId, selectedMedia, selectedBrandId, isSidebarFocused, remappingArchiveColumns, filteredCollections, homeSeriesList]);
  useEffect(() => {
    if (selectedCollectionId || selectedMedia || selectedBrandId) return;
    if (activeTab === "home" && focusedRowIndex === 2) {
      setFocusedColIndex(index => Math.min(index, Math.max(0, homeSeriesList.length - 1)));
    }
  }, [homeSeriesList.length, selectedCollectionId, selectedMedia, selectedBrandId, activeTab, focusedRowIndex]);
  const homeMovieList = useMemo(() => {
    const normalizedQuery = normalizeCatalogSearch(movieQuery);
    return normalizedQuery
      ? rowMovies.filter(matchesMovieSearch)
      : rowMovies.slice(0, 25);
  }, [movieQuery, rowMovies, matchesMovieSearch]);
  const homeShowList = useMemo(() => {
    const normalizedQuery = normalizeCatalogSearch(showQuery);
    return normalizedQuery
      ? rowShows.filter(matchesShowSearch)
      : rowShows.slice(0, 25);
  }, [rowShows, showQuery, matchesShowSearch]);
  const availableMedia = useMemo(() => {
    return [...rowMovies, ...rowShows];
  }, [rowMovies, rowShows]);
  const hboSeriesItems = useMemo(() => {
    return hboSeriesPreloaded.length > 0
      ? hboSeriesPreloaded
      : availableMedia.filter((media) => media.studio === "hbo" && media.type === "show");
  }, [availableMedia, hboSeriesPreloaded]);
  const hboFilmsDocsItems = useMemo(() => (
    hboFilmsDocsPreloaded.length > 0
      ? hboFilmsDocsPreloaded
      : availableMedia.filter((media) => media.studio === "hbo" && media.type === "movie")
  ), [availableMedia, hboFilmsDocsPreloaded]);
  const hboBrandItems = useMemo(() => (
    [...hboSeriesItems, ...hboFilmsDocsItems]
  ), [hboSeriesItems, hboFilmsDocsItems]);
  const netflixSeriesItems = useMemo(() => (
    netflixSeriesPreloaded.length > 0
      ? netflixSeriesPreloaded
      : availableMedia.filter((media) => media.studio === "netflix" && media.type === "show")
  ), [availableMedia, netflixSeriesPreloaded]);
  const netflixMovieItems = useMemo(() => (
    netflixMoviesPreloaded.length > 0
      ? netflixMoviesPreloaded
      : availableMedia.filter((media) => media.studio === "netflix" && media.type === "movie")
  ), [availableMedia, netflixMoviesPreloaded]);
  const netflixBrandItems = useMemo(() => (
    [...netflixSeriesItems, ...netflixMovieItems]
  ), [netflixSeriesItems, netflixMovieItems]);
  const a24FilmItems = useMemo(() => (
    a24FilmsPreloaded.length > 0
      ? a24FilmsPreloaded
      : availableMedia.filter((media) => media.studio === "a24" && media.type === "movie")
  ), [a24FilmsPreloaded, availableMedia]);
  const a24SeriesItems = useMemo(() => (
    a24SeriesPreloaded.length > 0
      ? a24SeriesPreloaded
      : availableMedia.filter((media) => media.studio === "a24" && media.type === "show")
  ), [a24SeriesPreloaded, availableMedia]);
  const a24BrandItems = useMemo(() => (
    [...a24FilmItems, ...a24SeriesItems]
  ), [a24FilmItems, a24SeriesItems]);
  const disneyFilmItems = useMemo(() => (
    disneyFilmsPreloaded.length > 0
      ? disneyFilmsPreloaded
      : availableMedia.filter((media) => media.studio === "disney" && media.type === "movie")
  ), [availableMedia, disneyFilmsPreloaded]);
  const disneySeriesItems = useMemo(() => (
    disneySeriesPreloaded.length > 0
      ? disneySeriesPreloaded
      : availableMedia.filter((media) => media.studio === "disney" && media.type === "show")
  ), [availableMedia, disneySeriesPreloaded]);
  const disneyBrandItems = useMemo(() => (
    [...disneySeriesItems, ...disneyFilmItems]
  ), [disneySeriesItems, disneyFilmItems]);
  const selectedBrandMediaItems = useMemo(() => {
    if (selectedBrandId === "hbo") return hboBrandItems;
    if (selectedBrandId === "netflix") return netflixBrandItems;
    if (selectedBrandId === "a24") return a24BrandItems;
    if (selectedBrandId === "disney") return disneyBrandItems;
    return selectedBrandId ? availableMedia.filter((media) => media.studio === selectedBrandId) : [];
  }, [selectedBrandId, hboBrandItems, netflixBrandItems, a24BrandItems, disneyBrandItems, availableMedia]);
  const selectedBrand = selectedBrandId ? STUDIOS.find((studio) => studio.id === selectedBrandId) || null : null;
  const selectedBrandHeroMedia = selectedBrandMediaItems.find((media) => Boolean(media.backdropUrl || media.posterUrl)) || null;
  const homeBrandHubItems = useMemo(() => (
    HOME_BRAND_HUB_IDS.flatMap((brandId) => {
      const studio = STUDIOS.find((item) => item.id === brandId);
      return studio ? [studio] : [];
    })
  ), []);
  const isCollectionShelfItem = (item: unknown): item is Collection => (
    Boolean(item && typeof item === "object" && "mediaIds" in item)
  );
  const marvelCatalogMovies = useMemo<Media[]>(() => {
    const seen = new Set<string>();

    return [...marvelMoviesPreloaded, ...mcuChronologyMovies.filter((media) => media.type === "movie")]
      .filter((media) => {
        const uniqueKey = media.tmdbId
          ? "tmdb-" + media.tmdbId
          : normalizeMarvelLookup(media.originalTitle || media.title || media.id);

        if (seen.has(uniqueKey)) return false;
        seen.add(uniqueKey);

        return Boolean(media.posterUrl || media.backdropUrl);
      });
  }, [marvelMoviesPreloaded, mcuChronologyMovies]);

  const marvelCatalogShows = useMemo<Media[]>(() => {
    const seen = new Set<string>();

    return [...marvelSeriesPreloaded, ...mcuChronologyMovies.filter((media) => media.type === "show")]
      .filter((media) => {
        const uniqueKey = media.tmdbId
          ? "tmdb-" + media.tmdbId
          : normalizeMarvelLookup(media.originalTitle || media.title || media.id);

        if (seen.has(uniqueKey)) return false;
        seen.add(uniqueKey);

        return Boolean(media.posterUrl || media.backdropUrl);
      });
  }, [marvelSeriesPreloaded, mcuChronologyMovies]);

  const marvelCollectionCards = useMemo<Collection[]>(() => {
    return MARVEL_COLLECTION_CONFIGS.map((config, index) => {
      const found = rowCollections.find((collection) => {
        const collectionTitle = normalizeMarvelLookup(collection.title);
        if (collectionTitle.length < 2) return false;

        return config.searchTerms.some((term) => {
          const normalizedTerm = normalizeMarvelLookup(term);
          if (normalizedTerm.length < 2) return false;

          return collectionTitle === normalizedTerm || collectionTitle.includes(normalizedTerm) || normalizedTerm.includes(collectionTitle);
        });
      });

      const firstMovieFallback = config.movieTitles.reduce<Media | undefined>((match, title) => {
        if (match) return match;
        const target = normalizeMarvelLookup(title);
        return marvelCatalogMovies.find((movie) =>
          normalizeMarvelLookup(movie.title) === target || normalizeMarvelLookup(movie.originalTitle || "") === target
        );
      }, undefined);

      return {
        id: config.id,
        tmdbId: found?.tmdbId,
        title: found?.title || config.title,
        description: found?.description || "Marvel Sinematik Evreni içinde yer alan bağlantılı film serisi.",
        backdropUrl: found?.backdropUrl || firstMovieFallback?.backdropUrl || firstMovieFallback?.posterUrl || MARVEL_FALLBACK_BACKDROP,
        posterUrl: found?.posterUrl || firstMovieFallback?.posterUrl || firstMovieFallback?.backdropUrl || MARVEL_FALLBACK_BACKDROP,
        mediaIds: [],
        popularityScore: 10000 - index
      };
    });
  }, [rowCollections, marvelCatalogMovies]);
  const marvelStandaloneMovies = useMemo<Media[]>(() => {
    const collectionMovieLookup = new Set(
      MARVEL_COLLECTION_CONFIGS.flatMap((config) =>
        config.movieTitles.map((title) => normalizeMarvelLookup(title))
      )
    );
    const seen = new Set<string>();

    return marvelCatalogMovies.filter((media) => {
      if (media.type !== "movie") return false;

      const normalizedTitle = normalizeMarvelLookup(media.title);
      const normalizedOriginal = normalizeMarvelLookup(media.originalTitle || "");
      if (collectionMovieLookup.has(normalizedTitle) || collectionMovieLookup.has(normalizedOriginal)) {
        return false;
      }

      const uniqueKey = media.tmdbId
        ? `tmdb-${media.tmdbId}`
        : normalizedOriginal || normalizedTitle || media.id;
      if (seen.has(uniqueKey)) return false;
      seen.add(uniqueKey);
      return true;
    });
  }, [marvelCatalogMovies]);
  const marvelShows = useMemo<Media[]>(() => {
    const seen = new Set<string>();

    return marvelCatalogShows.filter((media) => {
      if (media.type !== "show") return false;

      const normalizedTitle = normalizeMarvelLookup(media.originalTitle || media.title);
      const uniqueKey = media.tmdbId
        ? `tmdb-${media.tmdbId}`
        : normalizedTitle || media.id;
      if (seen.has(uniqueKey)) return false;
      seen.add(uniqueKey);
      return true;
    });
  }, [marvelCatalogShows]);
  const marvelFilmShelfItems = useMemo<Array<Collection | Media>>(() => (
    [...marvelCollectionCards, ...marvelStandaloneMovies]
  ), [marvelCollectionCards, marvelStandaloneMovies]);

  const selectedMarvelCollection = selectedMarvelCollectionId
    ? marvelCollectionCards.find((collection) => collection.id === selectedMarvelCollectionId) || null
    : null;
  const selectedMarvelCollectionMovies = selectedMarvelCollectionId
    ? marvelCollectionMovieCache[selectedMarvelCollectionId] ?? []
    : [];

  const marvelHeroMediaPool = useMemo(() => {
    const priorityTitles = [
      "Avengers: Endgame",
      "Avengers: Infinity War",
      "The Avengers",
      "Avengers: Age of Ultron",
      "Iron Man",
      "Captain America: Civil War",
      "Black Panther",
      "Thor: Ragnarok"
    ];

    const selectedPool = selectedMarvelCollectionId ? selectedMarvelCollectionMovies : [];
    const chronologyPool = marvelCatalogMovies.length > 0 ? marvelCatalogMovies : (mcuChronologyMovies.length > 0 ? mcuChronologyMovies : rowMovies.filter((media) => media.studio === "marvel_studios"));
    const orderedPool = [
      ...priorityTitles
        .map((title) => chronologyPool.find((media) => normalizeMarvelLookup(media.title) === normalizeMarvelLookup(title)))
        .filter(Boolean) as Media[],
      ...selectedPool,
      ...chronologyPool
    ];

    const seen = new Set<string>();
    return orderedPool.filter((media) => {
      if (!media?.id || seen.has(media.id)) return false;
      seen.add(media.id);
      return Boolean(media.backdropUrl || media.posterUrl);
    });
  }, [selectedMarvelCollectionId, selectedMarvelCollectionMovies, marvelCatalogMovies, mcuChronologyMovies, rowMovies]);

  const marvelHeroBackdrop = selectedMarvelCollection?.backdropUrl ||
    selectedMarvelCollectionMovies.find((media) => media.backdropUrl)?.backdropUrl ||
    marvelHeroMediaPool.find((media) => media.backdropUrl)?.backdropUrl ||
    "";

  const marvelHeroStats = selectedMarvelCollectionId
    ? `${selectedMarvelCollectionMovies.length || selectedMarvelCollection?.mediaIds.length || 0} Film`
    : `Phase 1'den Phase 6'ya — ${mcuChronologyMovies.length} İçerik`;


  const dcCatalogMovies = useMemo<Media[]>(() => {
    const seen = new Set<string>();

    return [...dcMoviesPreloaded, ...dcChronologyMovies.filter((media) => media.type === "movie")]
      .filter((media) => {
        const uniqueKey = media.tmdbId
          ? "tmdb-" + media.tmdbId
          : normalizeDCLookup(media.originalTitle || media.title || media.id);

        if (seen.has(uniqueKey)) return false;
        seen.add(uniqueKey);

        return Boolean(media.posterUrl || media.backdropUrl);
      });
  }, [dcMoviesPreloaded, dcChronologyMovies]);

  const dcCatalogShows = useMemo<Media[]>(() => {
    const seen = new Set<string>();

    return [...dcSeriesPreloaded, ...dcChronologyMovies.filter((media) => media.type === "show")]
      .filter((media) => {
        const uniqueKey = media.tmdbId
          ? "tmdb-" + media.tmdbId
          : normalizeDCLookup(media.originalTitle || media.title || media.id);

        if (seen.has(uniqueKey)) return false;
        seen.add(uniqueKey);

        return Boolean(media.posterUrl || media.backdropUrl);
      });
  }, [dcSeriesPreloaded, dcChronologyMovies]);

  const dcCollectionCards = useMemo<Collection[]>(() => {
    return DC_COLLECTION_CONFIGS.map((config, index) => {
      const found = rowCollections.find((collection) => {
        const collectionTitle = normalizeDCLookup(collection.title);
        if (collectionTitle.length < 2) return false;

        return config.searchTerms.some((term) => {
          const normalizedTerm = normalizeDCLookup(term);
          if (normalizedTerm.length < 2) return false;

          return collectionTitle === normalizedTerm || collectionTitle.includes(normalizedTerm) || normalizedTerm.includes(collectionTitle);
        });
      });

      const firstMovieFallback = config.movieTitles.reduce<Media | undefined>((match, title) => {
        if (match) return match;
        const target = normalizeDCLookup(title);
        return dcCatalogMovies.find((movie) =>
          normalizeDCLookup(movie.title) === target || normalizeDCLookup(movie.originalTitle || "") === target
        );
      }, undefined);

      return {
        id: config.id,
        tmdbId: found?.tmdbId,
        title: found?.title || config.title,
        description: found?.description || "DC evreninde yer alan bağlantılı film serisi.",
        backdropUrl: found?.backdropUrl || firstMovieFallback?.backdropUrl || firstMovieFallback?.posterUrl || DC_FALLBACK_BACKDROP,
        posterUrl: found?.posterUrl || firstMovieFallback?.posterUrl || firstMovieFallback?.backdropUrl || DC_FALLBACK_BACKDROP,
        mediaIds: [],
        popularityScore: 9000 - index
      };
    });
  }, [rowCollections, dcCatalogMovies]);
  const dcStandaloneMovies = useMemo<Media[]>(() => {
    const collectionMovieLookup = new Set(
      DC_COLLECTION_CONFIGS.flatMap((config) =>
        config.movieTitles.map((title) => normalizeDCLookup(title))
      )
    );
    const seen = new Set<string>();

    return dcCatalogMovies.filter((media) => {
      if (media.type !== "movie") return false;

      const normalizedTitle = normalizeDCLookup(media.title);
      const normalizedOriginal = normalizeDCLookup(media.originalTitle || "");
      if (collectionMovieLookup.has(normalizedTitle) || collectionMovieLookup.has(normalizedOriginal)) {
        return false;
      }

      const uniqueKey = media.tmdbId
        ? `tmdb-${media.tmdbId}`
        : normalizedOriginal || normalizedTitle || media.id;
      if (seen.has(uniqueKey)) return false;
      seen.add(uniqueKey);
      return true;
    });
  }, [dcCatalogMovies]);
  const dcShows = useMemo<Media[]>(() => {
    const seen = new Set<string>();

    return dcCatalogShows.filter((media) => {
      if (media.type !== "show") return false;

      const normalizedTitle = normalizeDCLookup(media.originalTitle || media.title);
      const uniqueKey = media.tmdbId
        ? `tmdb-${media.tmdbId}`
        : normalizedTitle || media.id;
      if (seen.has(uniqueKey)) return false;
      seen.add(uniqueKey);
      return true;
    });
  }, [dcCatalogShows]);
  const dcFilmShelfItems = useMemo<Array<Collection | Media>>(() => (
    [...dcCollectionCards, ...dcStandaloneMovies]
  ), [dcCollectionCards, dcStandaloneMovies]);

  const selectedDCCollection = selectedDCCollectionId
    ? dcCollectionCards.find((collection) => collection.id === selectedDCCollectionId) || null
    : null;
  const selectedDCCollectionMovies = useMemo<Media[]>(() => {
    if (!selectedDCCollectionId) return [];

    const cached = dcCollectionMovieCache[selectedDCCollectionId];
    if (cached?.length) return cached;

    const config = DC_COLLECTION_CONFIGS.find((item) => item.id === selectedDCCollectionId);
    if (!config) return [];

    return config.movieTitles
      .map((title) => {
        const target = normalizeDCLookup(title);
        return dcCatalogMovies.find((media) =>
          normalizeDCLookup(media.title) === target || normalizeDCLookup(media.originalTitle || "") === target
        );
      })
      .filter((media): media is Media => Boolean(media));
  }, [selectedDCCollectionId, dcCollectionMovieCache, dcCatalogMovies]);

  const dcHeroMediaPool = useMemo(() => {
    const priorityTitles = [
      "Man of Steel",
      "Batman v Superman: Dawn of Justice",
      "Zack Snyder's Justice League",
      "The Batman",
      "The Dark Knight",
      "Wonder Woman",
      "Aquaman",
      "The Suicide Squad"
    ];

    const selectedPool = selectedDCCollectionId ? selectedDCCollectionMovies : [];
    const chronologyPool = dcCatalogMovies.length > 0 ? dcCatalogMovies : (dcChronologyMovies.length > 0 ? dcChronologyMovies : rowMovies.filter((media) => media.studio === "dc_studios"));
    const orderedPool = [
      ...priorityTitles
        .map((title) => chronologyPool.find((media) => normalizeDCLookup(media.title) === normalizeDCLookup(title)))
        .filter(Boolean) as Media[],
      ...selectedPool,
      ...chronologyPool
    ];

    const seen = new Set<string>();
    return orderedPool.filter((media) => {
      if (!media?.id || seen.has(media.id)) return false;
      seen.add(media.id);
      return Boolean(media.backdropUrl || media.posterUrl);
    });
  }, [selectedDCCollectionId, selectedDCCollectionMovies, dcCatalogMovies, dcChronologyMovies, rowMovies]);

  const dcHeroBackdrop = selectedDCCollection?.backdropUrl ||
    selectedDCCollectionMovies.find((media) => media.backdropUrl)?.backdropUrl ||
    dcHeroMediaPool.find((media) => media.backdropUrl)?.backdropUrl ||
    "";

  const dcHeroStats = selectedDCCollectionId
    ? `${selectedDCCollectionMovies.length || selectedDCCollection?.mediaIds.length || 0} Film`
    : `DC Evreni — ${DC_CHRONOLOGICAL_ENTRIES.length} İçerik`;

  const navItems = useMemo(() => [
    { id: "home" as ActiveTab, label: "Ev", icon: Home },
    { id: "movies" as ActiveTab, label: "Filmler", icon: Film },
    { id: "shows" as ActiveTab, label: "Diziler", icon: Tv },
    { id: "collections" as ActiveTab, label: "Koleksiyonlar", icon: Sparkles },
    { id: "watchlist" as ActiveTab, label: "Listem", icon: Bookmark },
    { id: "device" as ActiveTab, label: "Cihazımdaki Filmler", icon: Film }
  ], []);
  const commandItems = useMemo(() => [
    ...navItems.map(item => ({ ...item, action: "tab" as const })),
    { id: "device-pairing", label: "Telefonu Bağla", icon: Smartphone, action: "pairing" as const },
    { id: "global-search", label: "Ara", icon: Search, action: "search" as const }
  ], [navItems]);
  const activeNavIndex = Math.max(0, navItems.findIndex(item => item.id === activeTab));

  useEffect(() => {
    if (!isSidebarFocused) {
      setFocusedNavIndex(activeNavIndex);
    }
  }, [activeNavIndex, isSidebarFocused]);
  const kodiLandscapeSlotWidth = 450;
  const kodiLandscapeMovementSlot = 2;
  const kodiPosterMovementSlot = 2;
  const isBrandUniverseLanding =
    (selectedBrandId === "marvel_studios" && !selectedMarvelCollectionId) ||
    (selectedBrandId === "dc_studios" && !selectedDCCollectionId);
  const getHomeRowStateClass = (rowIndex: number) => {
    if (focusedRowIndex === rowIndex) {
      return "opacity-100 z-10";
    }

    const distance = Math.abs(focusedRowIndex - rowIndex);
    return distance === 1
      ? "opacity-[0.28] pointer-events-none z-0"
      : "opacity-[0.08] pointer-events-none z-0";
  };
  const getBrandHubRowStateClass = (rowIndex: number) => {
    if (!isBrandUniverseLanding) return "";

    if (focusedRowIndex === rowIndex) {
      return "opacity-100 scale-100 z-10";
    }

    if (rowIndex < focusedRowIndex) {
      return "opacity-[0.18] scale-[0.992] pointer-events-none";
    }

    return "opacity-[0.44] scale-[0.996]";
  };
  const renderShelfCounter = (rowIndex: number, total: number, label: string) => {
    const safeTotal = Math.max(0, total);
    const isActive = focusedRowIndex === rowIndex;
    const current = safeTotal > 0 ? Math.min(Math.max(focusedColIndex + 1, 1), safeTotal) : 0;
    const text = isActive && safeTotal > 0
      ? `${current} / ${safeTotal} ${label}`
      : `${safeTotal} ${label}`;

    return (
      <span
        className={`min-w-[7.6rem] select-none text-right font-mono text-[11px] font-black uppercase tracking-[0.18em] tabular-nums transition-colors duration-300 ${
          isActive ? "text-white/70" : "text-white/32"
        }`}
      >
        {text}
      </span>
    );
  };
  // Filter media for tabs
  const filteredMovies = useMemo(() => {
    const normalizedQuery = normalizeCatalogSearch(searchQuery);
    const moviePool = selectedDirector ? directorMovies : availableMedia;

    const movies = moviePool.filter(m => {
      if (normalizedQuery) {
        return m.type === "movie" && (
          matchesPageSearch(m) || titleMatchesQuery(m.director, normalizedQuery)
        );
      }
      return m.type === "movie";
    });

    return selectedDirector
      ? [...movies].sort((a, b) => a.year - b.year || a.title.localeCompare(b.title, "tr"))
      : movies;
  }, [availableMedia, directorMovies, searchQuery, selectedDirector, matchesPageSearch]);

  const filteredShows = useMemo(() => {
    const normalizedQuery = normalizeCatalogSearch(searchQuery);
    return availableMedia.filter(m => {
      if (normalizedQuery) {
        return m.type === "show" && (
          matchesPageSearch(m)
        );
      }
      return m.type === "show";
    });
  }, [availableMedia, searchQuery, matchesPageSearch]);

  const filteredDirectors = useMemo(() => {
    const normalizedQuery = normalizeStudioSearchValue(searchQuery.trim());
    if (!normalizedQuery) return ALL_TIME_DIRECTORS;

    return ALL_TIME_DIRECTORS.filter((director) => (
      matchesPageSearch(director) || titleMatchesQuery(`${director.name} ${director.masterpieces}`, normalizedQuery)
    ));
  }, [searchQuery, matchesPageSearch]);

  const visibleDirectors = useMemo(
    () => filteredDirectors.slice(0, directorRenderLimit),
    [filteredDirectors, directorRenderLimit]
  );

  useEffect(() => {
    if (activeTab !== "directors") return;
    setDirectorRenderLimit(36);
  }, [searchQuery]);

  useEffect(() => {
    if (activeTab !== "directors") return;
    const requiredCount = Math.min(filteredDirectors.length, (focusedRowIndex + 3) * gridColumnCount);
    if (requiredCount > directorRenderLimit) {
      setDirectorRenderLimit(requiredCount);
    }
  }, [activeTab, directorRenderLimit, filteredDirectors.length, focusedRowIndex, gridColumnCount]);

  useEffect(() => {
    if (
      activeTab !== "directors" ||
      directorRenderLimit >= filteredDirectors.length ||
      !directorArchiveSentinelRef.current ||
      !scrollContainerRef.current
    ) return;

    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      setDirectorRenderLimit((current) => Math.min(filteredDirectors.length, current + 36));
    }, {
      root: scrollContainerRef.current,
      rootMargin: "900px 0px"
    });

    observer.observe(directorArchiveSentinelRef.current);
    return () => observer.disconnect();
  }, [activeTab, directorRenderLimit, filteredDirectors.length]);

  const watchlistedMedia = useMemo(() => {
    const watchlistSet = new Set(watchlistIds);
    return availableMedia.filter(m => watchlistSet.has(m.id));
  }, [availableMedia, watchlistIds]);

  // Determine standard grid columns per view
  const getGridCols = (): number => {
    return Math.max(1, gridColumnCount);
  };

  const studioSearchTerm = deferredStudioSearchQuery.trim();
  const normalizedStudioSearchTerm = useMemo(
    () => normalizeStudioSearchValue(studioSearchTerm),
    [studioSearchTerm]
  );
  const isStudioSearchContext = Boolean(
    selectedBrandId && !selectedMarvelCollectionId && !selectedDCCollectionId
  );
  const isStudioSearchActive = Boolean(isStudioSearchContext && normalizedStudioSearchTerm);
  const studioSearchIndex = useMemo(() => {
    const index = new Map<string, string>();
    const addItems = (items: ShelfItem[]) => {
      for (const item of items) {
        index.set(getShelfItemSearchKey(item), buildShelfItemSearchText(item));
      }
    };

    if (selectedBrandId === "marvel_studios") {
      addItems(marvelFilmShelfItems);
      addItems(marvelShows);
      addItems(mcuChronologyMovies);
    } else if (selectedBrandId === "dc_studios") {
      addItems(dcFilmShelfItems);
      addItems(dcShows);
      addItems(dcChronologyMovies);
    } else if (selectedBrandId === "hbo") {
      addItems(hboSeriesItems);
      addItems(hboFilmsDocsItems);
    } else if (selectedBrandId === "netflix") {
      addItems(netflixSeriesItems);
      addItems(netflixMovieItems);
    } else if (selectedBrandId === "a24") {
      addItems(a24FilmItems);
      addItems(a24SeriesItems);
    } else if (selectedBrandId) {
      addItems(selectedBrandMediaItems);
    }

    return index;
  }, [
    selectedBrandId,
    selectedBrandMediaItems,
    marvelFilmShelfItems,
    marvelShows,
    mcuChronologyMovies,
    dcFilmShelfItems,
    dcShows,
    dcChronologyMovies,
    hboSeriesItems,
    hboFilmsDocsItems,
    netflixSeriesItems,
    netflixMovieItems,
    a24FilmItems,
    a24SeriesItems
  ]);
  const filterStudioRows = (rows: StudioBrandRow[]) => {
    if (!isStudioSearchActive) return rows;

    return rows.map((row) => ({
      ...row,
      items: row.items.filter((item) => matchesStudioSearch(item) || (
        studioSearchIndex.get(getShelfItemSearchKey(item)) ?? buildShelfItemSearchText(item)
      ).includes(normalizedStudioSearchTerm))
    }));
  };

  // Helper to construct dynamic 2D row structures for ALL pages (curated rows and virtual grid rows)
  const currentViewRows = useMemo(() => {
    // 1. BRAND HUB CURATED VIEW
    if (selectedBrandId === "marvel_studios") {
      if (selectedMarvelCollectionId) {
        return [
          { id: "marvel-collection-row", title: "Seri Filmleri", type: "brand_row" as const, layout: "poster" as const, items: selectedMarvelCollectionMovies }
        ];
      }

      return filterStudioRows([
        { id: "marvel-series-row", title: "Marvel Film Serileri", type: "brand_row" as const, layout: "mixed" as const, items: marvelFilmShelfItems },
        { id: "marvel-shows-row", title: "Marvel Diziler", type: "brand_row" as const, layout: "poster" as const, items: marvelShows },
        { id: "marvel-chronology-row", title: "MCU Kronolojik Sıra", type: "brand_row" as const, layout: "poster" as const, items: mcuChronologyMovies }
      ]);
    }

    if (selectedBrandId === "dc_studios") {
      if (selectedDCCollectionId) {
        return [
          { id: "dc-collection-row", title: "Seri Filmleri", type: "brand_row" as const, layout: "poster" as const, items: selectedDCCollectionMovies }
        ];
      }

      return filterStudioRows([
        { id: "dc-series-row", title: "DC Filmleri", type: "brand_row" as const, layout: "mixed" as const, items: dcFilmShelfItems },
        { id: "dc-shows-row", title: "DC Diziler", type: "brand_row" as const, layout: "poster" as const, items: dcShows },
        { id: "dc-chronology-row", title: "DC Kronolojik Sıra", type: "brand_row" as const, layout: "poster" as const, items: dcChronologyMovies }
      ]);
    }

    if (selectedBrandId) {
      if (selectedBrandId === "hbo") {
        return filterStudioRows([
          { id: "hbo-series-row", title: "HBO Prestij Dizileri", type: "brand_row" as const, layout: "poster" as const, items: hboSeriesItems },
          { id: "hbo-films-docs-row", title: "HBO Original Filmler & Belgeseller", type: "brand_row" as const, layout: "poster" as const, items: hboFilmsDocsItems }
        ]);
      }

      if (selectedBrandId === "netflix") {
        return filterStudioRows([
          { id: "netflix-series-row", title: "Netflix Diziler", type: "brand_row" as const, layout: "poster" as const, items: netflixSeriesItems },
          { id: "netflix-movies-row", title: "Netflix Filmler", type: "brand_row" as const, layout: "poster" as const, items: netflixMovieItems }
        ]);
      }

      if (selectedBrandId === "a24") {
        return filterStudioRows([
          { id: "a24-films-row", title: "A24 Filmler", type: "brand_row" as const, layout: "poster" as const, items: a24FilmItems },
          { id: "a24-series-row", title: "A24 Diziler", type: "brand_row" as const, layout: "poster" as const, items: a24SeriesItems }
        ]);
      }

      if (selectedBrandId === "disney") {
        return filterStudioRows([
          { id: "disney-series-row", title: "Disney Diziler", type: "brand_row" as const, layout: "poster" as const, items: disneySeriesItems },
          { id: "disney-films-row", title: "Disney Filmler", type: "brand_row" as const, layout: "poster" as const, items: disneyFilmItems }
        ]);
      }

      return filterStudioRows([
        { id: "brand-row", title: "Öne Çıkan Eserler", type: "brand_row" as const, layout: "poster" as const, items: selectedBrandMediaItems }
      ]);
    }

    // 2. COLLECTION FILTER VIEW
    if (selectedCollectionId) {
      const col = rowCollections.find(c => c.id === selectedCollectionId) || COLLECTIONS.find(c => c.id === selectedCollectionId);
      const cachedItems = collectionMovieCache[selectedCollectionId];
      const localItems = MOVIES_AND_SHOWS.filter(m => col?.mediaIds.includes(m.id));
      const items = cachedItems ?? col?.mediaItems ?? localItems;
      return [{
        id: "collection-chronicle-row",
        title: "Arşiv Rafı",
        type: "grid_row" as const,
        layout: "poster" as const,
        items
      }];
    }

    // 3. HOME VIEW
    if (activeTab === "home") {
      return [
        { id: "home-row-0", title: "Güncel Filmler", type: "home_row" as const, layout: "landscape" as const, items: homeMovieList },
        { id: "home-row-1", title: "Güncel Diziler", type: "home_row" as const, layout: "poster" as const, items: homeShowList },
        { id: "home-row-2", title: "Film Serileri", type: "home_row" as const, layout: "collection" as const, items: homeSeriesList },
        { id: "home-row-3", title: "Özel Evrenler & Stüdyolar", type: "home_row" as const, layout: "brand" as const, items: homeBrandHubItems },
        { id: "home-row-4", title: "Efsanevi Yönetmenler", type: "home_row" as const, layout: "director" as const, items: DIRECTORS }
      ];
    }

    // 4. ALL-TIME DIRECTORS VIEW
    if (activeTab === "directors") {
      const chunks: Director[][] = [];
      const cols = getGridCols();
      for (let i = 0; i < filteredDirectors.length; i += cols) {
        chunks.push(filteredDirectors.slice(i, i + cols));
      }
      return chunks.map((chunk, idx) => ({
        id: `directors-row-${idx}`,
        title: idx === 0 ? "İlk 20 Efsane" : `All Time Sıralaması ${idx + 1}`,
        type: "grid_row" as const,
        layout: "director" as const,
        items: chunk
      }));
    }

    // 5. MOVIES VIEW
    if (activeTab === "movies") {
      if (selectedDirector) {
        return [{
          id: "director-temporal-atlas-row-0",
          title: `${selectedDirector.name} Filmografisi`,
          type: "grid_row" as const,
          layout: "poster" as const,
          items: filteredMovies,
        }];
      }
      const chunks: Media[][] = [];
      const cols = getGridCols();
      for (let i = 0; i < filteredMovies.length; i += cols) {
        chunks.push(filteredMovies.slice(i, i + cols));
      }
      return chunks.map((chunk, idx) => ({
        id: `movies-row-${idx}`,
        title: idx === 0 ? "Küratör Seçkisi" : `Arşiv Sayfa ${idx + 1}`,
        type: "grid_row" as const,
        layout: "poster" as const,
        items: chunk
      }));
    }

    // 6. SHOWS VIEW
    if (activeTab === "shows") {
      const chunks: Media[][] = [];
      const cols = getGridCols();
      for (let i = 0; i < filteredShows.length; i += cols) {
        chunks.push(filteredShows.slice(i, i + cols));
      }
      return chunks.map((chunk, idx) => ({
        id: `shows-row-${idx}`,
        title: idx === 0 ? "Prestij Diziler" : `Arşiv Sayfa ${idx + 1}`,
        type: "grid_row" as const,
        layout: "poster" as const,
        items: chunk
      }));
    }

    // 7. COLLECTIONS VIEW
    if (activeTab === "collections") {
      const chunks: Collection[][] = [];
      const cols = getGridCols();
      for (let i = 0; i < filteredCollections.length; i += cols) {
        chunks.push(filteredCollections.slice(i, i + cols));
      }
      return chunks.map((chunk, idx) => ({
        id: `collections-row-${idx}`,
        title: `Konsept Koleksiyonlar ${idx + 1}`,
        type: "grid_row" as const,
        layout: "collection" as const,
        items: chunk
      }));
    }

    // 8. WATCHLIST VIEW
    if (activeTab === "watchlist") {
      const chunks: Media[][] = [];
      const cols = getGridCols();
      for (let i = 0; i < watchlistedMedia.length; i += cols) {
        chunks.push(watchlistedMedia.slice(i, i + cols));
      }
      return chunks.map((chunk, idx) => ({
        id: `watchlist-row-${idx}`,
        title: "Kişisel İzleme Listeniz",
        type: "grid_row" as const,
        layout: "poster" as const,
        items: chunk
      }));
    }

    return [];
  }, [activeTab, selectedDirector, selectedBrandId, selectedCollectionId, selectedMarvelCollectionId, filteredMovies, filteredShows, filteredDirectors, watchlistedMedia, rowMovies, rowCollections, filteredCollections, homeSeriesList, selectedBrandMediaItems, homeBrandHubItems, marvelFilmShelfItems, marvelShows, mcuChronologyMovies, selectedMarvelCollectionMovies, selectedDCCollectionId, dcFilmShelfItems, dcShows, dcChronologyMovies, selectedDCCollectionMovies, collectionMovieCache, hboSeriesItems, hboFilmsDocsItems, netflixSeriesItems, netflixMovieItems, a24FilmItems, a24SeriesItems, disneyFilmItems, disneySeriesItems, isStudioSearchActive, normalizedStudioSearchTerm, studioSearchIndex, matchesStudioSearch, gridColumnCount]);

  const getFilteredStudioRowItems = <T extends ShelfItem>(rowId: string, fallback: T[]): T[] => {
    if (!isStudioSearchActive) return fallback;
    return (currentViewRows.find((row) => row.id === rowId)?.items ?? []) as T[];
  };

  const marvelFilmShelfDisplayItems = getFilteredStudioRowItems<Collection | Media>("marvel-series-row", marvelFilmShelfItems);
  const marvelShowsDisplayItems = getFilteredStudioRowItems<Media>("marvel-shows-row", marvelShows);
  const mcuChronologyDisplayItems = getFilteredStudioRowItems<Media>("marvel-chronology-row", mcuChronologyMovies);
  const dcFilmShelfDisplayItems = getFilteredStudioRowItems<Collection | Media>("dc-series-row", dcFilmShelfItems);
  const dcShowsDisplayItems = getFilteredStudioRowItems<Media>("dc-shows-row", dcShows);
  const dcChronologyDisplayItems = getFilteredStudioRowItems<Media>("dc-chronology-row", dcChronologyMovies);

  const renderStudioSearchBar = (tone: "neutral" | "red" | "blue" = "neutral") => {
    if (!isStudioSearchContext) return null;

    const toneClasses = {
      neutral: {
        ring: "focus-within:border-emerald-300/45 focus-within:shadow-[0_0_38px_rgba(16,185,129,0.12),0_18px_52px_rgba(0,0,0,0.42)]",
        icon: "group-focus-within:text-emerald-300",
        glow: "from-emerald-300/16",
        badge: "border-emerald-300/14 bg-emerald-300/[0.08] text-emerald-100/62"
      },
      red: {
        ring: "focus-within:border-red-300/45 focus-within:shadow-[0_0_38px_rgba(248,113,113,0.13),0_18px_52px_rgba(0,0,0,0.42)]",
        icon: "group-focus-within:text-red-200",
        glow: "from-red-300/16",
        badge: "border-red-300/14 bg-red-300/[0.08] text-red-100/62"
      },
      blue: {
        ring: "focus-within:border-blue-300/45 focus-within:shadow-[0_0_38px_rgba(96,165,250,0.13),0_18px_52px_rgba(0,0,0,0.42)]",
        icon: "group-focus-within:text-blue-200",
        glow: "from-blue-300/16",
        badge: "border-blue-300/14 bg-blue-300/[0.08] text-blue-100/62"
      }
    }[tone];

    return (
      <div className="relative z-20 mb-9 max-w-[43rem]">
        <div
          className={`group relative overflow-hidden rounded-[1.4rem] border border-white/10 bg-black/32 shadow-[0_18px_46px_rgba(0,0,0,0.38)] backdrop-blur-xl transition-all duration-300 ${toneClasses.ring}`}
        >
          <div className={`pointer-events-none absolute inset-y-0 left-0 w-32 bg-gradient-to-r ${toneClasses.glow} to-transparent opacity-0 transition-opacity duration-300 group-focus-within:opacity-100`} />
          <Search
            size={18}
            className={`pointer-events-none absolute left-5 top-1/2 -translate-y-1/2 text-white/38 transition-colors duration-300 ${toneClasses.icon}`}
          />
          <input
            ref={studioSearchInputRef}
            data-sali-studio-search="true"
            value={studioSearchQuery}
            onChange={(event) => setStudioSearchQuery(event.target.value)}
            onKeyDown={(event) => event.stopPropagation()}
            aria-label={`${selectedBrand?.name || "Stüdyo"} içinde ara`}
            placeholder={`${selectedBrand?.name || "Stüdyo"} içinde ara...`}
            className="h-16 w-full bg-transparent pl-14 pr-40 text-[15px] font-bold tracking-[-0.01em] text-white outline-none placeholder:text-white/30"
          />
          <div className="pointer-events-none absolute inset-x-5 bottom-0 h-px bg-gradient-to-r from-transparent via-white/16 to-transparent opacity-70" />
          <div className="absolute right-4 top-1/2 flex -translate-y-1/2 items-center gap-2">
            {studioSearchQuery && (
              <button
                type="button"
                onClick={() => {
                  setStudioSearchQuery("");
                  studioSearchInputRef.current?.focus();
                }}
                className="grid h-8 w-8 place-items-center rounded-full border border-white/10 bg-white/[0.06] text-lg font-bold leading-none text-white/45 transition-colors hover:border-white/20 hover:bg-white/[0.1] hover:text-white"
                aria-label="Stüdyo aramasını temizle"
              >
                ×
              </button>
            )}
            <span className={`rounded-full border px-3 py-1 text-[9px] font-black uppercase tracking-[0.2em] ${toneClasses.badge}`}>
              Stüdyo Arşivi
            </span>
          </div>
        </div>
        {isStudioSearchActive && (
          <div className="mt-2 pl-2 text-[11px] font-semibold text-white/38">
            {currentViewRows.reduce((total, row) => total + row.items.length, 0)} sonuç bulundu
          </div>
        )}
      </div>
    );
  };

  const renderStudioSearchEmptyState = () => (
    <div className="rounded-[1.5rem] border border-white/8 bg-white/[0.035] p-7 text-sm font-semibold text-white/45 shadow-[0_18px_48px_rgba(0,0,0,0.24)]">
      "{studioSearchTerm}" için eşleşen içerik bulunamadı.
    </div>
  );

  const getRowItems = (rowIndex: number): ShelfItem[] => {
    const row = currentViewRows[rowIndex];
    return row ? row.items : [];
  };

  // A watched-state change can remove the last card while its detail is open.
  useEffect(() => {
    if (activeTab !== "collections" || selectedCollectionId || selectedMedia || remappingArchiveColumns) return;
    const index = Math.min(focusedRowIndex * gridColumnCount + focusedColIndex, Math.max(0, filteredCollections.length - 1));
    const row = Math.floor(index / gridColumnCount);
    const col = index % gridColumnCount;
    if (row !== focusedRowIndex) setFocusedRowIndex(row);
    if (col !== focusedColIndex) setFocusedColIndex(col);
  }, [activeTab, selectedCollectionId, selectedMedia, filteredCollections.length, gridColumnCount, focusedRowIndex, focusedColIndex, remappingArchiveColumns]);

  // Helper to retrieve the overall active focused item
  const getActiveGridItem = () => {
    const clampedRow = Math.min(Math.max(0, focusedRowIndex), currentViewRows.length - 1);
    const row = currentViewRows[clampedRow];
    if (!row) return null;
    return row.items[focusedColIndex] || null;
  };

  const getActiveListLength = (): number => {
    const clampedRow = Math.min(Math.max(0, focusedRowIndex), currentViewRows.length - 1);
    const row = currentViewRows[clampedRow];
    return row ? row.items.length : 0;
  };

  const createCollectionHeroMedia = (collection: Collection, seed?: Media): Media => ({
    ...(seed || {}),
    id: `collection-hero-${collection.id}`,
    title: collection.title,
    originalTitle: collection.title,
    type: "movie",
    year: seed?.year || new Date().getFullYear(),
    genres: seed?.genres?.length ? seed.genres : ["Film Serisi"],
    rating: seed?.rating || 0,
    runtime: seed?.runtime || "Seri",
    overview: collection.description,
    backdropUrl: collection.backdropUrl || collection.posterUrl || seed?.backdropUrl || "",
    cardBackdropUrl: collection.backdropUrl || seed?.cardBackdropUrl,
    heroBackdropUrl: collection.backdropUrl || seed?.heroBackdropUrl,
    posterUrl: collection.posterUrl || collection.backdropUrl || seed?.posterUrl || "",
    studio: seed?.studio || "unknown_studio",
    studioName: seed?.studioName || "Film Serisi",
    popularityScore: collection.popularityScore || seed?.popularityScore || 0,
    mediaSource: "KOLEKSİYON",
    certification: "SERİ"
  });

  // Determine which media is currently highlighted/focused in Hero
  const getFocusedMedia = (): Media => {
    const isHome = activeTab === "home" && !selectedBrandId && !selectedCollectionId;
    if (!isHome) {
      const gridItem = getActiveGridItem();
      if (gridItem && (gridItem as Media).id) {
        return gridItem as Media;
      }
      return rowMovies[0] || MOVIES_AND_SHOWS[0];
    }

    // Default Home Rows Focus
    const currentList = getRowItems(focusedRowIndex);
    const item = currentList[focusedColIndex];
    if (item) {
      if (focusedRowIndex === 0 || focusedRowIndex === 1) {
        return item as Media;
      }
      // If we focus collections (Row 2), try to show the first media of that collection!
      if (focusedRowIndex === 2) {
        const col = item as Collection;
        const cachedCollectionMedia = collectionMovieCache[col.id]?.[0] || col.mediaItems?.[0];
        if (cachedCollectionMedia) return cachedCollectionMedia;
        const colMedia = MOVIES_AND_SHOWS.find(m => col.mediaIds.includes(m.id));
        if (colMedia) return colMedia;
        return createCollectionHeroMedia(col);
      }
    }

    // Fallback to first movie
    return rowMovies[0] || MOVIES_AND_SHOWS[0];
  };

  const activeFocusedMedia = getFocusedMedia();
  // Masaüstünde Film Serileri satırı odaktayken hero gizli (FilmSeriesSalonPlan.css).
  // Görünmeyen hero'yu her sağ/sol tuşunda yeniden dizip görsel çekmemek için
  // son görünen içerikte sabit tutulur; satırdan çıkınca normal akışına döner.
  const isSalonHeroHidden = activeTab === "home" && !selectedBrandId && !selectedCollectionId
    && focusedRowIndex === 2 && window.matchMedia("(min-width: 901px)").matches;
  const frozenHeroMediaRef = useRef<Media | null>(null);
  const displayedCinemaHeroMedia = isSalonHeroHidden && frozenHeroMediaRef.current
    ? frozenHeroMediaRef.current
    : activeFocusedMedia;
  frozenHeroMediaRef.current = displayedCinemaHeroMedia;
  const activeFocusedMediaRef = useRef(activeFocusedMedia);
  activeFocusedMediaRef.current = activeFocusedMedia;
  const heroWarmupRef = useRef<ReturnType<typeof createImageWarmupQueue> | null>(null);

  useEffect(() => {
    const queue = createImageWarmupQueue();
    heroWarmupRef.current = queue;
    const visibility = () => queue.setActive(!document.hidden);
    visibility();
    document.addEventListener("visibilitychange", visibility);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      queue.dispose();
      heroWarmupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const isHome = activeTab === "home" && !selectedBrandId && !selectedCollectionId;
    if (!isHome || selectedMedia || playerSource || focusedRowIndex < 0 || focusedRowIndex > 2) {
      heroWarmupRef.current?.setSources([]);
      return;
    }

    const resolveHeroMedia = (item: Media | Collection | undefined): Media | null => {
      if (!item) return null;
      if ("type" in item) return item;

      const cachedCollectionMedia = collectionMovieCache[item.id]?.[0] || item.mediaItems?.[0];
      if (cachedCollectionMedia) return cachedCollectionMedia;

      return MOVIES_AND_SHOWS.find((media) => item.mediaIds.includes(media.id)) || createCollectionHeroMedia(item);
    };

    const heroSources = (heroMedia: Media | null) => {
      const rawUrl = heroMedia?.heroBackdropUrl || heroMedia?.backdropUrl;
      return [rawUrl ? getSizedTmdbBackdropUrl(rawUrl, "w1280") : "", heroMedia?.clearLogoUrl || ""].filter(Boolean);
    };
    // Up/Down enters the next shelf at column zero. Prepare that destination as
    // well as horizontal neighbours, using the same bounded decode queue.
    const adjacentRows = [focusedRowIndex + 1, focusedRowIndex - 1].filter((row) => row >= 0 && row <= 2);
    const verticalSources = adjacentRows.flatMap((row) => heroSources(resolveHeroMedia(getRowItems(row)[0] as Media | Collection | undefined)));
    const homeRows = document.querySelectorAll(".sali-home-row");
    const verticalCardSources = adjacentRows.flatMap((row) => {
      if (row === 2) {
        return Array.from(homeRows[row]?.querySelectorAll<HTMLImageElement>("img") ?? [])
          .slice(0, 3).map((image) => image.currentSrc || image.src).filter(Boolean);
      }
      return (getRowItems(row) as Media[]).slice(0, 3).map((media, index) => {
        const incomingExpanded = row === 0 && index === 0;
        const imageSelector = row === 0 ? `img[data-card-image="${incomingExpanded ? "backdrop" : "poster"}"]` : "img";
        const image = homeRows[row]?.querySelector<HTMLImageElement>(`.focused-card-index-${index} ${imageSelector}`);
        if (image?.currentSrc) return image.currentSrc;
        // A parked virtual window may not contain column zero. Use the same
        // sizes/srcset candidates as MediaCard for that incoming destination.
        const shelf = homeRows[row]?.querySelector<HTMLElement>(".sali-expanding-shelf");
        const measuredViewport = Number(shelf?.dataset.shelfViewport);
        const width = incomingExpanded ? getExpandingShelfGeometry(1, 0,
          measuredViewport > 0 ? measuredViewport : window.innerWidth * 0.896 - 1).expandedWidth : 217;
        const size = incomingExpanded ? (width * window.devicePixelRatio <= 780 ? "w780" : "w1280")
          : (width * window.devicePixelRatio <= 500 ? "w500" : "w780");
        const url = incomingExpanded ? (media.cardBackdropUrl || media.backdropUrl || media.posterUrl)
          : (media.posterUrl || media.cardBackdropUrl || media.backdropUrl);
        return url.replace(/^(https:\/\/image\.tmdb\.org\/t\/p)\/(?:w300|w500|w780|w1280|original)(\/.+)$/i, `$1/${size}$2`);
      });
    });
    // Film Serileri satırında hero gizli: komşu serilerin hero görsellerini ısıtma.
    const rowItems = (isSalonHeroHidden ? [] : getRowItems(focusedRowIndex)) as Array<Media | Collection>;
    const preloadIndexes = [
      focusedColIndex + 1,
      focusedColIndex - 1,
      focusedColIndex + 2,
      focusedColIndex - 2
    ];
    const horizontalSources = preloadIndexes.map((index) => heroSources(resolveHeroMedia(rowItems[index])));
    // currentSrc follows the actual responsive image/DPR choice. Cap desired
    // resources at the cache size to avoid repeatedly evicting desired entries.
    heroWarmupRef.current?.setSources([...new Set([
      ...verticalSources,
      ...horizontalSources.slice(0, 2).flat(),
      ...verticalCardSources,
      ...horizontalSources.slice(2).flat()
    ])].slice(0, 16));
  }, [
    activeTab,
    selectedBrandId,
    selectedCollectionId,
    selectedMedia,
    playerSource,
    focusedRowIndex,
    focusedColIndex,
    homeMovieList,
    homeShowList,
    homeSeriesList,
    collectionMovieCache,
    isSalonHeroHidden
  ]);
  const homeHorizontalNavRef = useRef({
    activeTab,
    selectedBrandId,
    selectedCollectionId,
    selectedMedia,
    isSidebarFocused,
    isGlobalSearchOpen,
    focusedRowIndex,
    focusedColIndex,
    rowLengths: [homeMovieList.length, homeShowList.length, homeSeriesList.length]
  });
  const filmSeriesRepeatNavRef = useRef({
    key: "",
    lastHandledAt: 0
  });

  homeHorizontalNavRef.current = {
    activeTab,
    selectedBrandId,
    selectedCollectionId,
    selectedMedia,
    isSidebarFocused,
    isGlobalSearchOpen,
    focusedRowIndex,
    focusedColIndex,
    rowLengths: [homeMovieList.length, homeShowList.length, homeSeriesList.length]
  };

  useEffect(() => {
    const handleFastHomeHorizontalNav = (event: KeyboardEvent) => {
      if (document.querySelector('[data-sali-source-providers="true"]')) return;
      if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;

      const state = homeHorizontalNavRef.current;
      if (
        state.activeTab !== "home" ||
        state.selectedBrandId ||
        state.selectedCollectionId ||
        state.selectedMedia ||
        state.isSidebarFocused ||
        state.isGlobalSearchOpen ||
        state.focusedRowIndex < 0 ||
        state.focusedRowIndex > 2
      ) {
        return;
      }

      if (document.querySelector("[data-sali-rd-modal='true'], [data-sali-player='true'], [data-sali-source-providers='true']")) {
        return;
      }

      const activeElement = document.activeElement as HTMLElement | null;
      const isTyping = Boolean(activeElement && (
        activeElement.tagName === "INPUT" ||
        activeElement.tagName === "TEXTAREA" ||
        activeElement.getAttribute("contenteditable") === "true"
      ));
      if (isTyping || activeElement?.closest("[data-series-filters], [data-film-series-controls]")) return;

      if (state.focusedRowIndex === 2) {
        const now = performance.now();
        const previousRepeat = filmSeriesRepeatNavRef.current;

        if (
          event.repeat &&
          previousRepeat.key === event.key &&
          now - previousRepeat.lastHandledAt < 85
        ) {
          event.preventDefault();
          event.stopPropagation();
          event.stopImmediatePropagation();
          return;
        }

        filmSeriesRepeatNavRef.current = {
          key: event.key,
          lastHandledAt: now
        };

        const maxSeriesIndex = Math.max(0, state.rowLengths[2] - 1);
        if (event.key === "ArrowRight") {
          event.preventDefault();
          event.stopPropagation();
          event.stopImmediatePropagation();

          setFocusedColIndex((current) => current >= maxSeriesIndex ? 0 : current + 1);
          return;
        }

        if (state.focusedColIndex > 0) {
          event.preventDefault();
          event.stopPropagation();
          event.stopImmediatePropagation();
          setFocusedColIndex((current) => Math.max(0, current - 1));
          return;
        }

        // İlk seride sol ok, mevcut yan menü davranışına bırakılır.
        return;
      }

      const maxColIndex = Math.max(0, state.rowLengths[state.focusedRowIndex] - 1);
      if (maxColIndex <= 0) return;

      if (event.key === "ArrowRight") {
        if (state.focusedColIndex >= maxColIndex) return;

        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        setFocusedColIndex((current) => Math.min(current + 1, maxColIndex));
        return;
      }

      if (state.focusedColIndex <= 0) return;

      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      setFocusedColIndex((current) => Math.max(current - 1, 0));
    };

    document.addEventListener("keydown", handleFastHomeHorizontalNav, { capture: true });
    return () => document.removeEventListener("keydown", handleFastHomeHorizontalNav, { capture: true });
  }, []);

  const selectedCollection = selectedCollectionId
    ? rowCollections.find(c => c.id === selectedCollectionId) || COLLECTIONS.find(c => c.id === selectedCollectionId)
    : null;
  const selectedCollectionItems = selectedCollection
    ? collectionMovieCache[selectedCollection.id] ?? selectedCollection.mediaItems ?? MOVIES_AND_SHOWS.filter(m => selectedCollection.mediaIds.includes(m.id))
    : [];

  const isSelectedCollectionLoading = Boolean(
    selectedCollection?.tmdbId &&
    !selectedCollection?.mediaItems?.length &&
    collectionMovieCache[selectedCollection.id] === undefined &&
    selectedCollectionItems.length === 0
  );

  const ensureCollectionMovies = (collection: Collection | null | undefined, markEmptyOnFailure = false) => {
    if (!collection?.tmdbId) return;
    if (collectionMovieCache[collection.id] !== undefined) return;
    if (collection.mediaItems?.length) {
      setCollectionMovieCache((prev) => (
        prev[collection.id] !== undefined ? prev : { ...prev, [collection.id]: collection.mediaItems || [] }
      ));
      return;
    }
    if (collectionMovieLoadRef.current.has(collection.id)) return;

    const cached = readCollectionMoviesCache(collection.id);
    if (cached) {
      setCollectionMovieCache((prev) => (
        prev[collection.id] !== undefined ? prev : { ...prev, [collection.id]: cached }
      ));
      return;
    }

    collectionMovieLoadRef.current.add(collection.id);
    fetchCollectionMoviesFromTmdb(collection.tmdbId)
      .then((items) => {
        writeCollectionMoviesCache(collection.id, items);
        setCollectionMovieCache((prev) => ({ ...prev, [collection.id]: items }));
      })
      .catch((error) => {
        console.warn("TMDb collection movie load failed", collection.title, error);
        if (markEmptyOnFailure) {
          setCollectionMovieCache((prev) => ({ ...prev, [collection.id]: [] }));
        }
      })
      .finally(() => {
        collectionMovieLoadRef.current.delete(collection.id);
      });
  };

  useEffect(() => {
    ensureCollectionMovies(selectedCollection, true);
  }, [selectedCollection?.id, selectedCollection?.tmdbId, collectionMovieCache]);

  useEffect(() => {
    const isHomeSeriesFocused =
      activeTab === "home" &&
      !selectedBrandId &&
      !selectedCollectionId &&
      focusedRowIndex === 2;

    if (!isHomeSeriesFocused) return;

    const startIndex = Math.max(0, focusedColIndex - 1);
    const targets = homeSeriesList.slice(startIndex, focusedColIndex + 4);
    const timers = targets.map((collection, index) => (
      window.setTimeout(() => ensureCollectionMovies(collection), index * 90)
    ));

    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
    };
  }, [activeTab, selectedBrandId, selectedCollectionId, focusedRowIndex, focusedColIndex, homeSeriesList, collectionMovieCache]);

  const openAllCollections = (index: number) => {
    archiveHomeReturnRef.current = { id: homeSeriesList[index]?.id, index };
    React.startTransition(() => {
      setReturnRow(2);
      setActiveTab("collections");
      setSelectedDirector(null);
      setSelectedBrandId(null);
      setSelectedCollectionId(null);
      setFocusedRowIndex(0);
      setFocusedColIndex(0);
    });
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  };

  const openAllMovies = () => {
    React.startTransition(() => {
      setReturnRow(0);
      setActiveTab("movies");
      setSelectedDirector(null);
      setSelectedBrandId(null);
      setSelectedCollectionId(null);
      setFocusedRowIndex(0);
      setFocusedColIndex(0);
    });
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  };

  const openAllShows = () => {
    React.startTransition(() => {
      setReturnRow(1);
      setActiveTab("shows");
      setSelectedDirector(null);
      setSelectedBrandId(null);
      setSelectedCollectionId(null);
      setFocusedRowIndex(0);
      setFocusedColIndex(0);
    });
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  };

  const openAllDirectors = () => {
    React.startTransition(() => {
      setReturnRow(4);
      setActiveTab("directors");
      setSelectedDirector(null);
      setSelectedBrandId(null);
      setSelectedCollectionId(null);
      setSelectedMarvelCollectionId(null);
      setSelectedDCCollectionId(null);
      setSearchQuery("");
      setDirectorRenderLimit(36);
      setFocusedRowIndex(0);
      setFocusedColIndex(0);
    });
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  };

  // Watchlist handler
  const handleToggleWatchlist = (mediaId: string) => {
    setWatchlistIds(prev => {
      const added = !prev.includes(mediaId);
      void syncWatchlistEntry(mediaId, added).catch((error) => {
        console.warn("Watchlist sync failed", error);
      });
      return added ? [...prev, mediaId] : prev.filter(id => id !== mediaId);
    });
  };

  // Unified selection handler
  const handleSelectMedia = (media: Media) => {
    // Aynı import sözünü React.lazy de kullanır. Geçiş sırasında parça henüz
    // hazır değilse React mevcut ekranı korur; siyah Suspense karesi göstermez.
    void loadLivingInfoView();
    React.startTransition(() => { setSelectedMediaDirectPlay(false); setSelectedMedia(media); });
  };

  // Film serisi içinden "İzle": bilgi ekranını göstermeden oynatma akışını başlatır.
  const handlePlayMediaDirect = (media: Media) => {
    void loadLivingInfoView();
    void loadEmbyPlayerView();
    React.startTransition(() => { setSelectedMediaDirectPlay(true); setSelectedMedia(media); });
  };

  const handleSelectDirector = async (director: Director) => {
    void loadDirectorAtlasView();
    const returnView = activeTab === "directors" ? "directors" : "home";
    const returnList = returnView === "directors" ? filteredDirectors : DIRECTORS;
    directorReturnFocusRef.current = {
      view: returnView,
      index: Math.max(0, returnList.findIndex((item) => item.id === director.id)),
      query: returnView === "directors" ? searchQuery : ""
    };
    let cachedMovies = directorMovieCache[director.id];

    if (!cachedMovies) {
      try {
        const preloadedFilmographies = await loadDirectorFilmographyPreload();
        cachedMovies = preloadedFilmographies[director.id];
        setDirectorMovieCache(preloadedFilmographies);
      } catch (error) {
        console.warn("Director filmography preload unavailable", director.name, error);
      }
    }

    const requestId = directorMoviesRequestRef.current + 1;
    directorMoviesRequestRef.current = requestId;
    // Atlas kronolojik ilk filmden başlar (ray solda, scroll 0) — en yüksek
    // puanlı "spotlight" filmden başlamak kullanıcıyı listenin ortasına atıyordu.
    const initialSpotlightIndex = 0;

    skipNextFocusResetRef.current = true;
    React.startTransition(() => {
      setReturnRow(4);
      setSelectedDirector(director);
      setSelectedBrandId(null);
      setSelectedCollectionId(null);
      setSelectedMarvelCollectionId(null);
      setSelectedDCCollectionId(null);
      setSearchQuery("");
      setActiveTab("movies");
      setFocusedRowIndex(0);
      setFocusedColIndex(initialSpotlightIndex);
      setDirectorMoviesError(null);
    });

    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }

    if (cachedMovies) {
      setDirectorMovies(cachedMovies);
      setIsDirectorMoviesLoading(false);
      return;
    }

    setDirectorMovies([]);
    setIsDirectorMoviesLoading(true);

    fetchDirectorMoviesFromTmdb(director.tmdbId, director.name)
      .then((movies) => {
        if (directorMoviesRequestRef.current !== requestId) return;
        setDirectorMovies(movies);
        setFocusedRowIndex(0);
        setFocusedColIndex(0);
        setDirectorMovieCache((current) => ({ ...current, [director.id]: movies }));
        setDirectorMoviesError(movies.length > 0 ? null : `${director.name} için gösterilebilir film bulunamadı.`);
      })
      .catch((error) => {
        if (directorMoviesRequestRef.current !== requestId) return;
        console.warn("Director filmography load failed", director.name, error);
        setDirectorMovies([]);
        setDirectorMoviesError("Yönetmen filmografisi şu anda yüklenemedi.");
      })
      .finally(() => {
        if (directorMoviesRequestRef.current === requestId) {
          setIsDirectorMoviesLoading(false);
        }
      });

  };

  // Navigation click handles
  const handleSelectBrand = (brandId: string) => {
    const openBrand = async () => {
      try {
        if (brandId === "marvel_studios") {
          const [catalog] = await Promise.all([loadMarvelPreload(), loadUniverseChronologyView(), loadUniverseHeroView()]);
          setMarvelMoviesPreloaded(catalog.movies);
          setMarvelSeriesPreloaded(catalog.series);
        } else if (brandId === "dc_studios") {
          const [catalog] = await Promise.all([loadDCPreload(), loadUniverseChronologyView(), loadUniverseHeroView()]);
          setDcMoviesPreloaded(catalog.movies);
          setDcSeriesPreloaded(catalog.series);
        } else if (brandId === "hbo") {
          const catalog = await loadHboCatalog();
          setHboSeriesPreloaded(catalog.series || []);
          setHboFilmsDocsPreloaded(catalog.filmsAndDocs || []);
        } else if (brandId === "a24") {
          const catalog = await loadA24Catalog();
          setA24SeriesPreloaded(catalog.series || []);
          setA24FilmsPreloaded(catalog.films || []);
        } else if (brandId === "disney") {
          const catalog = await loadDisneyCatalog();
          setDisneySeriesPreloaded(catalog.series || []);
          setDisneyFilmsPreloaded(catalog.films || []);
        } else if (brandId === "netflix") {
          const catalog = await loadNetflixCatalog();
          setNetflixSeriesPreloaded(catalog.series || []);
          setNetflixMoviesPreloaded(catalog.films || []);
        }
      } catch (error) {
        console.warn(`${brandId} visual route warmup failed`, error);
      }

      directorMoviesRequestRef.current += 1;
      React.startTransition(() => {
        setSelectedDirector(null);
        setSelectedBrandId(brandId);
        setSelectedCollectionId(null);
        setSelectedMarvelCollectionId(null);
        setSelectedDCCollectionId(null);
        setFocusedRowIndex(0);
        setFocusedColIndex(0);
      });
      if (scrollContainerRef.current) {
        scrollContainerRef.current.scrollTop = 0;
      }
    };

    void openBrand();
  };

  const handleSelectCollection = (colId: string) => {
    void loadFilmSeriesChronicleView();
    const list = activeTab === "collections" ? filteredCollections : homeSeriesList;
    collectionReturnIndexRef.current = Math.max(0, list.findIndex(collection => collection.id === colId));
    const cachedCollectionMovies = readCollectionMoviesCache(colId);

    directorMoviesRequestRef.current += 1;
    React.startTransition(() => {
      if (cachedCollectionMovies) {
        setCollectionMovieCache((prev) => (
          prev[colId] !== undefined ? prev : { ...prev, [colId]: cachedCollectionMovies }
        ));
      }
      setSelectedDirector(null);
      setSelectedCollectionId(colId);
      setSelectedBrandId(null);
      setSelectedMarvelCollectionId(null);
      setSelectedDCCollectionId(null);
      setFocusedRowIndex(0);
      setFocusedColIndex(0);
    });
    // Lazy Atlas hazır olana kadar mevcut raf yerinde kalır. Kaydırma,
    // koleksiyonun commit edildiği useLayoutEffect içinde sıfırlanır.
  };

  const handleClearFilters = () => {
    directorMoviesRequestRef.current += 1;
    setSelectedDirector(null);
    setDirectorMovies([]);
    setDirectorMoviesError(null);
    setIsDirectorMoviesLoading(false);
    setSelectedBrandId(null);
    setSelectedCollectionId(null);
    setSelectedMarvelCollectionId(null);
    setSelectedDCCollectionId(null);
    setFocusedRowIndex(0);
    setFocusedColIndex(0);
  };

  const handleBackFromCollection = () => {
    handleClearFilters();
    const archive = activeTab === "collections";
    if (!archive && activeTab !== "home") return;
    const list = archive ? filteredCollections : homeSeriesList;
    const current = list.findIndex(collection => collection.id === selectedCollectionId);
    const index = current >= 0 ? current : Math.max(0, Math.min(collectionReturnIndexRef.current, list.length - 1));
    skipNextFocusResetRef.current = true;
    restoreSeriesFocusRef.current = "card";
    setFocusedRowIndex(archive ? Math.floor(index / gridColumnCount) : 2);
    setFocusedColIndex(archive ? index % gridColumnCount : index);
  };

  const handleBackToDirectors = () => {
    const returnFocus = directorReturnFocusRef.current;
    directorMoviesRequestRef.current += 1;
    skipNextFocusResetRef.current = true;
    setSelectedDirector(null);
    setDirectorMovies([]);
    setDirectorMoviesError(null);
    setIsDirectorMoviesLoading(false);
    setSearchQuery(returnFocus.query);
    setDirectorRenderLimit(Math.max(36, (Math.floor(returnFocus.index / 6) + 3) * 6));
    setActiveTab(returnFocus.view);
    setFocusedRowIndex(returnFocus.view === "directors" ? Math.floor(returnFocus.index / 6) : 4);
    setFocusedColIndex(returnFocus.view === "directors" ? returnFocus.index % 6 : returnFocus.index);
    setReturnRow(null);
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  };

  const handleBackToHomeFromBrandHub = () => {
    const brandReturnIndex = getHomeBrandHubIndex(selectedBrandId);
    skipNextFocusResetRef.current = true;
    setActiveTab("home");
    setSelectedBrandId(null);
    setSelectedCollectionId(null);
    setSelectedMarvelCollectionId(null);
    setSelectedDCCollectionId(null);
    setFocusedRowIndex(HOME_BRAND_HUB_ROW_INDEX);
    setFocusedColIndex(brandReturnIndex);
    setReturnRow(null);
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  };

  const handleSelectMarvelCollection = (collectionId: string) => {
    const selectedIndex = marvelFilmShelfItems.findIndex((item) =>
      isCollectionShelfItem(item) && item.id === collectionId
    );
    marvelReturnColRef.current = selectedIndex >= 0 ? selectedIndex : Math.max(0, focusedColIndex);

    setSelectedMarvelCollectionId(collectionId);
    setFocusedRowIndex(0);
    setFocusedColIndex(0);
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  };

  const handleBackToMarvelHub = () => {
    skipNextFocusResetRef.current = true;
    setSelectedMarvelCollectionId(null);
    setFocusedRowIndex(0);
    setFocusedColIndex(Math.max(0, marvelReturnColRef.current));
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  };


  const handleSelectDCCollection = (collectionId: string) => {
    const selectedIndex = dcFilmShelfItems.findIndex((item) =>
      isCollectionShelfItem(item) && item.id === collectionId
    );
    dcReturnColRef.current = selectedIndex >= 0 ? selectedIndex : Math.max(0, focusedColIndex);

    setSelectedDCCollectionId(collectionId);
    setFocusedRowIndex(0);
    setFocusedColIndex(0);
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  };

  const handleBackToDCHub = () => {
    skipNextFocusResetRef.current = true;
    setSelectedDCCollectionId(null);
    setFocusedRowIndex(0);
    setFocusedColIndex(Math.max(0, dcReturnColRef.current));
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  };

  const activateNavItem = (index: number) => {
    const item = commandItems[index];
    if (!item) return;

    if (item.action === "search") {
      openGlobalSearch();
      return;
    }

    if (item.action === "pairing") {
      setIsPairingOpen(true);
      setIsSidebarFocused(false);
      return;
    }

    setActiveTab(item.id);
    handleClearFilters();
    setIsSidebarFocused(false);
  };

  const returnFocusToContent = () => {
    setIsSidebarFocused(false);
    setFocusedNavIndex(activeNavIndex);
    setHoveredNavIndex(null);
  };

  // Legacy support for callers requesting the active grid list.
  const getActiveGridList = (): ShelfItem[] => {
    if (selectedBrandId) {
      return selectedBrandMediaItems;
    }
    if (selectedCollectionId) {
      const col = rowCollections.find(c => c.id === selectedCollectionId) || COLLECTIONS.find(c => c.id === selectedCollectionId);
      const cachedItems = collectionMovieCache[selectedCollectionId];
      const localItems = MOVIES_AND_SHOWS.filter(m => col?.mediaIds.includes(m.id));
      return cachedItems ?? col?.mediaItems ?? localItems;
    }
    if (activeTab === "movies") {
      return filteredMovies;
    }
    if (activeTab === "shows") {
      return filteredShows;
    }
    if (activeTab === "collections") {
      return rowCollections;
    }
    if (activeTab === "directors") {
      return filteredDirectors;
    }
    if (activeTab === "watchlist") {
      return watchlistedMedia;
    }
    return [];
  };

  // Real fullscreen launcher keyboard navigation controller
  useEffect(() => {
    const handledKeys = new Set([
      "ArrowUp",
      "ArrowDown",
      "ArrowLeft",
      "ArrowRight",
      "Enter",
      "Escape",
      "Backspace",
      "Delete",
      "w",
      "W"
    ]);

    const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

    const getGlobalSearchSectionItems = (section: "movie" | "show") => (
      section === "movie" ? globalSearchMovieResults : globalSearchShowResults
    );

    const openFocusedGlobalSearchItem = () => {
      const currentItems = getGlobalSearchSectionItems(globalSearchFocusedSection);
      const currentItem = currentItems[globalSearchFocusedIndex];
      if (!currentItem) return;

      handleSelectMedia(currentItem);
      closeGlobalSearch();
    };

    const moveGlobalSearchFocus = (key: string) => {
      const currentSection = globalSearchFocusedSection;
      const currentItems = getGlobalSearchSectionItems(currentSection);

      if (currentItems.length === 0) {
        if (globalSearchMovieResults.length > 0) {
          setGlobalSearchFocusedSection("movie");
          setGlobalSearchFocusedIndex(0);
        } else if (globalSearchShowResults.length > 0) {
          setGlobalSearchFocusedSection("show");
          setGlobalSearchFocusedIndex(0);
        }
        return;
      }

      const currentIndex = clamp(globalSearchFocusedIndex, 0, currentItems.length - 1);

      if (key === "ArrowRight") {
        setGlobalSearchFocusedIndex(clamp(currentIndex + 1, 0, currentItems.length - 1));
        return;
      }

      if (key === "ArrowLeft") {
        setGlobalSearchFocusedIndex(clamp(currentIndex - 1, 0, currentItems.length - 1));
        return;
      }

      if (key === "ArrowDown") {
        if (currentSection === "movie" && globalSearchShowResults.length > 0) {
          setGlobalSearchFocusedSection("show");
          setGlobalSearchFocusedIndex(Math.min(currentIndex, globalSearchShowResults.length - 1));
        }
        return;
      }

      if (key === "ArrowUp") {
        if (currentSection === "show" && globalSearchMovieResults.length > 0) {
          setGlobalSearchFocusedSection("movie");
          setGlobalSearchFocusedIndex(Math.min(currentIndex, globalSearchMovieResults.length - 1));
        }
      }
    };

    const openFocusedHomeItem = () => {
      const row = currentViewRows[focusedRowIndex];
      const activeItem = row?.items?.[focusedColIndex];
      if (!row || !activeItem) return;

      if (row.layout === "landscape" || row.layout === "poster") {
        handleSelectMedia(activeItem as Media);
        return;
      }

      if (row.layout === "collection") {
        // Salon Planı açılışı perdeye yürüyüşle kendisi yapar.
        const gallery = document.querySelector("[data-film-series-gallery]");
        if (gallery && !gallery.dispatchEvent(new CustomEvent("sali:film-series-open", { cancelable: true, detail: focusedColIndex }))) return;
        handleSelectCollection((activeItem as Collection).id);
        return;
      }

      if (row.layout === "brand") {
        handleSelectBrand(activeItem.id);
        return;
      }

      if (row.layout === "director") {
        handleSelectDirector(activeItem as Director);
      }
    };

    const openFocusedGridItem = () => {
      const activeItem = getActiveGridItem();
      if (!activeItem) return;

      if (selectedBrandId === "marvel_studios" && !selectedMarvelCollectionId) {
        const row = currentViewRows[focusedRowIndex];
        if (row?.id === "marvel-series-row" && isCollectionShelfItem(activeItem)) {
          handleSelectMarvelCollection((activeItem as Collection).id);
          return;
        }
        handleSelectMedia(activeItem as Media);
        return;
      }

      if (selectedBrandId === "dc_studios" && !selectedDCCollectionId) {
        const row = currentViewRows[focusedRowIndex];
        if (row?.id === "dc-series-row" && isCollectionShelfItem(activeItem)) {
          handleSelectDCCollection((activeItem as Collection).id);
          return;
        }
        handleSelectMedia(activeItem as Media);
        return;
      }

      if (activeTab === "collections" && !selectedCollectionId) {
        handleSelectCollection((activeItem as Collection).id);
        return;
      }

      if (activeTab === "directors") {
        handleSelectDirector(activeItem as Director);
        return;
      }

      if (selectedCollectionId) {
        handlePlayMediaDirect(activeItem as Media);
        return;
      }

      handleSelectMedia(activeItem as Media);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (!handledKeys.has(e.key)) return;

      if (document.querySelector("[data-sali-rd-modal='true'], [data-sali-player='true']")) {
        return;
      }

      const activeElement = document.activeElement as HTMLElement | null;
      if (activeElement?.closest("[data-series-filters], [data-film-series-controls]") && !isGlobalSearchOpen && !isSidebarFocused
        && !selectedMedia && !selectedCollectionId
        && ["ArrowLeft", "ArrowRight", "Home", "End", "Enter", " "].includes(e.key)) return;
      const isTyping = Boolean(activeElement && (
        activeElement.tagName === "INPUT" ||
        activeElement.tagName === "TEXTAREA" ||
        activeElement.getAttribute("contenteditable") === "true"
      ));

      if (isGlobalSearchOpen) {
        // Arama yalnız Escape veya görünür Kapat düğmesiyle kapanır. Metni
        // tamamen silmek kullanıcıyı ana sayfaya geri atmaz.
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          closeGlobalSearch();
          return;
        }

        if (isTyping) {
          // Printable characters must reach the focused search input. In
          // particular, W is also the global watchlist shortcut, so the
          // capture-phase handler used to swallow it before the input saw it.
          if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
            return;
          }

          if (e.key === "Backspace" || e.key === "Delete") return;
        }

        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();

        if (e.key === "Backspace" || e.key === "Delete") return;

        if (e.key === "Enter") {
          openFocusedGlobalSearchItem();
          return;
        }

        if (e.key === "ArrowUp" || e.key === "ArrowDown" || e.key === "ArrowLeft" || e.key === "ArrowRight") {
          moveGlobalSearchFocus(e.key);
        }

        return;
      }

      const inSeriesArchive = activeTab === "collections" && !selectedCollectionId && !selectedBrandId;
      const archiveTools = inSeriesArchive && activeElement?.closest(".fse-archive-tools");
      if (!isSidebarFocused && !selectedMedia && archiveTools && e.key === "ArrowDown") {
        e.preventDefault();
        e.stopImmediatePropagation();
        document.querySelector<HTMLElement>('.fse-archive-grid [data-film-series-card="0"]')?.focus({ preventScroll: true });
        return;
      }

      if (isTyping) {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          activeElement?.blur();
          if (activeElement?.getAttribute("data-sali-studio-search") === "true") {
            setStudioSearchQuery("");
          } else {
            setSearchQuery("");
          }
        }
        return;
      }

      // Native gallery buttons retain Enter activation (including orbit and
      // "all series" controls); launcher focus without a DOM button still uses
      // openFocusedHomeItem below.
      if (e.key === "Enter" && !isSidebarFocused && !selectedMedia
        && activeTab === "home" && !selectedBrandId && !selectedCollectionId
        && activeElement?.tagName === "BUTTON"
        && activeElement.closest("[data-film-series-gallery]")) return;

      if (e.key === "Enter" && !isSidebarFocused && !selectedMedia && selectedCollectionId
        && activeElement?.tagName === "BUTTON"
        && activeElement.closest("[data-film-series-interior]")) return;

      if (activeTab === "home" && focusedRowIndex === 2 && !isSidebarFocused
        && !selectedBrandId && !selectedCollectionId && !selectedMedia
        && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
        const gallery = document.querySelector("[data-film-series-gallery]");
        if (gallery && !gallery.dispatchEvent(new CustomEvent("sali:film-series-vertical", { cancelable: true, detail: e.key }))) {
          e.preventDefault();
          e.stopImmediatePropagation();
          return;
        }
      }

      // Block browser arrow-key scrolling before it happens.
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();

      if (selectedMedia) return;

      if (isSidebarFocused) {
        const maxNavIndex = commandItems.length - 1;

        switch (e.key) {
          case "ArrowUp": {
            setHoveredNavIndex(null);
            setFocusedNavIndex(prev => clamp(prev - 1, 0, maxNavIndex));
            break;
          }

          case "ArrowDown": {
            setHoveredNavIndex(null);
            setFocusedNavIndex(prev => clamp(prev + 1, 0, maxNavIndex));
            break;
          }

          case "ArrowRight":
          case "Escape":
          case "Backspace": {
            returnFocusToContent();
            break;
          }

          case "Enter": {
            activateNavItem(focusedNavIndex);
            break;
          }

          default:
            break;
        }

        return;
      }

      if ((e.key === "Escape" || e.key === "Backspace") && selectedDirector) {
        handleBackToDirectors();
        return;
      }

      const rows = currentViewRows;
      if (!rows.length && !(inSeriesArchive && ["Escape", "Backspace", "ArrowLeft", "ArrowUp"].includes(e.key))) return;

      const maxRowIndex = rows.length - 1;
      const currentRow = rows[clamp(focusedRowIndex, 0, maxRowIndex)];
      const currentRowLength = currentRow?.items?.length ?? 0;

      if (inSeriesArchive && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
        if (e.key === "ArrowUp" && focusedRowIndex === 0) {
          document.querySelector<HTMLElement>('.fse-archive [data-series-filters] [aria-pressed="true"]')?.focus();
        } else if (rows.length) {
          const row = clamp(focusedRowIndex + (e.key === "ArrowDown" ? 1 : -1), 0, maxRowIndex);
          setFocusedRowIndex(row);
          setFocusedColIndex(Math.min(focusedColIndex, rows[row].items.length - 1));
        }
        return;
      }

      // Projeksiyon Odası: tek satırlık makara rafında ↑↓ beşer makara atlar.
      if (activeTab === "movies" && selectedDirector && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
        setFocusedRowIndex(0);
        setFocusedColIndex(prev => clamp(prev + (e.key === "ArrowDown" ? 5 : -5), 0, Math.max(0, currentRowLength - 1)));
        return;
      }

      switch (e.key) {
        case "ArrowLeft": {
          if (focusedColIndex > 0) {
            setFocusedColIndex(prev => clamp(prev - 1, 0, Math.max(0, currentRowLength - 1)));
            break;
          }

          if (inSeriesArchive && activeElement?.closest(".fse-archive")) activeElement.blur();
          setHoveredNavIndex(null);
          setFocusedNavIndex(activeNavIndex);
          setIsSidebarFocused(true);
          break;
        }

        case "ArrowRight": {
          setFocusedColIndex(prev => clamp(prev + 1, 0, Math.max(0, currentRowLength - 1)));
          break;
        }

        case "ArrowUp": {
          setFocusedRowIndex(prev => {
            const nextRow = clamp(prev - 1, 0, maxRowIndex);
            if (nextRow !== prev) setFocusedColIndex(0);
            return nextRow;
          });
          break;
        }

        case "ArrowDown": {
          setFocusedRowIndex(prev => {
            const nextRow = clamp(prev + 1, 0, maxRowIndex);
            if (nextRow !== prev) setFocusedColIndex(0);
            return nextRow;
          });
          break;
        }

        case "Enter": {
          const isHome = activeTab === "home" && !selectedBrandId && !selectedCollectionId;
          if (isHome) {
            openFocusedHomeItem();
          } else {
            openFocusedGridItem();
          }
          break;
        }

        case "Escape":
        case "Backspace": {
          if (selectedDirector) {
            handleBackToDirectors();
          } else if (selectedMarvelCollectionId) {
            handleBackToMarvelHub();
          } else if (selectedDCCollectionId) {
            handleBackToDCHub();
          } else if (selectedBrandId) {
            handleBackToHomeFromBrandHub();
          } else if (selectedCollectionId) {
            handleBackFromCollection();
          } else if (activeTab !== "home") {
            skipNextFocusResetRef.current = true;
            setActiveTab("home");
            const origin = inSeriesArchive ? archiveHomeReturnRef.current : null;
            const current = origin ? homeSeriesList.findIndex(collection => collection.id === origin.id) : -1;
            const col = current >= 0 ? current : Math.max(0, Math.min(origin?.index ?? 0, homeSeriesList.length - 1));
            if (origin) restoreSeriesFocusRef.current = "all";
            setFocusedRowIndex(origin ? 2 : returnRow ?? 0);
            setFocusedColIndex(col);
            setReturnRow(null);
          }
          break;
        }

        case "w":
        case "W": {
          const activeItem = (activeTab === "home" && !selectedBrandId && !selectedCollectionId)
            ? activeFocusedMediaRef.current
            : getActiveGridItem();
          if (activeItem && (activeItem as Media).id) {
            handleToggleWatchlist((activeItem as Media).id);
          }
          break;
        }

        default:
          break;
      }
    };

    document.addEventListener("keydown", handleKeyDown, { capture: true });
    return () => document.removeEventListener("keydown", handleKeyDown, { capture: true });
  }, [focusedRowIndex, focusedColIndex, isSidebarFocused, focusedNavIndex, activeNavIndex, selectedMedia, selectedDirector, selectedBrandId, selectedCollectionId, selectedMarvelCollectionId, activeTab, currentViewRows, commandItems, isGlobalSearchOpen, globalSearchQuery, globalSearchMovieResults, globalSearchShowResults, globalSearchFocusedSection, globalSearchFocusedIndex, selectedDCCollectionId, filteredCollections, homeSeriesList, gridColumnCount, returnRow]);

  // Kodi-style horizontal focus rail support and vertical alignment.
  const activeRowRef = useRef<HTMLDivElement>(null);
  const scrollAnimationFrames = useRef(new WeakMap<HTMLDivElement, {
    frame: number;
    target: number;
    lastTime: number;
    softness: number;
  }>());
  const verticalScrollAnimationFrames = useRef(new WeakMap<HTMLElement, {
    frame: number;
    target: number;
    lastTime: number;
    softness: number;
  }>());
  const [homeViewportSize, setHomeViewportSize] = useState(() => `${window.innerWidth}x${window.innerHeight}`);
  useEffect(() => {
    const handleResize = () => setHomeViewportSize(`${window.innerWidth}x${window.innerHeight}`);
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);
  const previousHomeFocusRef = useRef({
    row: 0,
    col: 0,
    viewKey: "home:none:none",
    viewport: homeViewportSize
  });
  const previousStudioFocusRef = useRef({
    row: 0,
    col: 0,
    viewKey: "studio:none:none:none"
  });

  useLayoutEffect(() => {
    const isHome = activeTab === "home" && !selectedBrandId && !selectedCollectionId;
    const homeViewKey = `${activeTab}:${selectedBrandId ?? "none"}:${selectedCollectionId ?? "none"}`;
    const studioViewKey = `${activeTab}:${selectedBrandId ?? "none"}:${selectedMarvelCollectionId ?? "none"}:${selectedDCCollectionId ?? "none"}`;
    const previousHomeFocus = previousHomeFocusRef.current;
    const stopHorizontalScrollAnimation = (container: HTMLDivElement) => {
      const running = scrollAnimationFrames.current.get(container);
      if (running) {
        cancelAnimationFrame(running.frame);
        scrollAnimationFrames.current.delete(container);
      }
    };

    const animateHorizontalScroll = (container: HTMLDivElement, targetScrollLeft: number, softness: number = 0.17) => {
      // Sekme gizlenince askıda kalan rAF kaydı sonsuza dek "canlı" görünür;
      // retarget o kaydı beslerse animasyon kalıcı ölür. Bu yüzden her çağrı
      // eskiyi iptal edip mevcut konumdan taze döngü başlatır — üstel adım
      // hafızasız olduğundan akış görünmez şekilde aynı kalır.
      const running = scrollAnimationFrames.current.get(container);
      if (running) {
        cancelAnimationFrame(running.frame);
        scrollAnimationFrames.current.delete(container);
      }
      const distance = targetScrollLeft - container.scrollLeft;
      if (Math.abs(distance) < 1) return;

      const state = {
        frame: 0,
        target: targetScrollLeft,
        lastTime: performance.now(),
        softness
      };

      const step = (now: number) => {
        const delta = Math.max(1, Math.min(2.2, (now - state.lastTime) / 16.67));
        state.lastTime = now;
        const distanceToTarget = state.target - container.scrollLeft;

        if (Math.abs(distanceToTarget) < 0.65) {
          container.scrollLeft = state.target;
          scrollAnimationFrames.current.delete(container);
        } else {
          const frameSoftness = 1 - Math.pow(1 - state.softness, delta);
          container.scrollLeft += distanceToTarget * frameSoftness;
          state.frame = requestAnimationFrame(step);
          scrollAnimationFrames.current.set(container, state);
        }
      };

      state.frame = requestAnimationFrame(step);
      scrollAnimationFrames.current.set(container, state);
    };

    const stopVerticalScrollAnimation = (container: HTMLElement) => {
      const running = verticalScrollAnimationFrames.current.get(container);
      if (running) {
        cancelAnimationFrame(running.frame);
        verticalScrollAnimationFrames.current.delete(container);
      }
    };

    const animateVerticalScroll = (container: HTMLElement, targetScrollTop: number, softness: number = 0.14) => {
      const maxScrollTop = Math.max(0, container.scrollHeight - container.clientHeight);
      const nextTarget = Math.min(maxScrollTop, Math.max(0, targetScrollTop));
      const running = verticalScrollAnimationFrames.current.get(container);
      if (running) {
        cancelAnimationFrame(running.frame);
        verticalScrollAnimationFrames.current.delete(container);
      }
      const startScrollTop = container.scrollTop;
      const distance = nextTarget - startScrollTop;
      if (Math.abs(distance) < 1) return;

      // One time-based glide owns the vertical position. Retargeting always starts
      // from the currently rendered pixel, so rapid Up/Down reversals cannot
      // accumulate transforms, overshoot, or snap between stale measurements.
      const duration = Math.min(
        300,
        Math.max(190, 150 + Math.sqrt(Math.abs(distance)) * (softness >= 0.19 ? 3.5 : 4))
      );
      const state = {
        frame: 0,
        target: nextTarget,
        lastTime: performance.now(),
        softness: duration
      };

      const step = (now: number) => {
        const progress = Math.min(1, Math.max(0, (now - state.lastTime) / state.softness));
        const eased = 1 - Math.pow(1 - progress, 4);
        container.scrollTop = startScrollTop + distance * eased;

        if (progress >= 1) {
          container.scrollTop = state.target;
          verticalScrollAnimationFrames.current.delete(container);
        } else {
          state.frame = requestAnimationFrame(step);
          verticalScrollAnimationFrames.current.set(container, state);
        }
      };

      state.frame = requestAnimationFrame(step);
      verticalScrollAnimationFrames.current.set(container, state);
    };

    if (isHome) {
      // 1. HOME VIEW: Keep the focused card on the left focus rail instead of centering it.
      if (activeRowRef.current && focusedRowIndex !== 2) {
        const horizontalContainer = activeRowRef.current.querySelector('.overflow-x-auto') as HTMLDivElement;
        const activeElement = activeRowRef.current.querySelector(`.focused-card-index-${focusedColIndex}`) as HTMLDivElement;
        
        if (horizontalContainer && activeElement) {
          const containerWidth = horizontalContainer.offsetWidth;
          const maxScrollLeft = Math.max(0, horizontalContainer.scrollWidth - containerWidth);
          const shouldSnapToStart = previousHomeFocus.viewKey !== homeViewKey;
          const isExpandingMovieRail = focusedRowIndex === 0;
          let targetScrollLeft = 0;

          const movementSlot = kodiPosterMovementSlot;

          if (focusedColIndex > movementSlot) {
            if (isExpandingMovieRail) {
              const step = Number(horizontalContainer.dataset.cardStep) || VIRTUAL_POSTER_CARD_STEP;
              const left = Number(activeElement.dataset.cardLeft);
              targetScrollLeft = (Number.isFinite(left) ? left : focusedColIndex * step) - movementSlot * step;
            } else {
              const slotElement = activeRowRef.current.querySelector(
                `.focused-card-index-${Math.min(movementSlot, getActiveListLength() - 1)}`
              ) as HTMLDivElement | null;
              const slotLeft = slotElement?.offsetLeft ?? movementSlot * VIRTUAL_POSTER_CARD_STEP;
              targetScrollLeft = activeElement.offsetLeft - slotLeft;
            }
          }

          if (isExpandingMovieRail) {
            const left = Number(activeElement.dataset.cardLeft);
            const width = Number(activeElement.dataset.cardWidth);
            const viewport = Number(horizontalContainer.dataset.shelfViewport) || containerWidth;
            if (Number.isFinite(left) && Number.isFinite(width)) {
              targetScrollLeft = Math.max(targetScrollLeft, left + width - viewport);
            }
          }

          targetScrollLeft = Math.min(maxScrollLeft, Math.max(0, targetScrollLeft));

          if (shouldSnapToStart && targetScrollLeft === 0) {
            stopHorizontalScrollAnimation(horizontalContainer);
            horizontalContainer.scrollLeft = 0;
          } else {
            const visibleLeft = horizontalContainer.scrollLeft;
            if (Math.abs(targetScrollLeft - visibleLeft) > 1) {
              animateHorizontalScroll(horizontalContainer, targetScrollLeft, 0.17);
            }
          }
        }
      }

      // Home uses one stable, naturally stacked document. Only the scroll position moves;
      // row heights and the hero height never change while navigating.
      const homeRowChanged =
        previousHomeFocus.viewKey !== homeViewKey ||
        previousHomeFocus.row !== focusedRowIndex ||
        previousHomeFocus.viewport !== homeViewportSize;

      if (homeRowChanged) {
        const container = scrollContainerRef.current;
        const activeRow = activeRowRef.current;

        if (container && activeRow) {
          // Chromium owns the glide on its scrolling/compositor pipeline. A JS
          // scrollTop write on every frame made Home row motion depend on image
          // rasterisation and main-thread work during the same transition.
          stopVerticalScrollAnimation(container);
          const scrollHomeTo = (top: number) => container.scrollTo({
            top: Math.max(0, Math.min(top, container.scrollHeight - container.clientHeight)),
            behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"
          });
          if (focusedRowIndex === 0) {
            scrollHomeTo(0);
          } else {
            const containerRect = container.getBoundingClientRect();
            const rowRect = activeRow.getBoundingClientRect();
            const absoluteRowTop = container.scrollTop + rowRect.top - containerRect.top;
            const topInset = Math.max(
              focusedRowIndex === 2 && window.innerWidth <= 900 ? 84 : 28,
              container.clientHeight * 0.055,
            );
            scrollHomeTo(absoluteRowTop - topInset);
          }
        }

        window.scrollTo(0, 0);
        document.documentElement.scrollTop = 0;
        document.body.scrollTop = 0;
      }
      previousHomeFocusRef.current = {
        row: focusedRowIndex,
        col: focusedColIndex,
        viewKey: homeViewKey,
        viewport: homeViewportSize
      };
    } else {
      // 2. STUDIO HUBS: use the exact same horizontal rail behavior as the Home "Güncel Diziler" row.
      // Right/Left only moves the active rail horizontally; it must not behave like a wrapped grid.
      // Remember leaving home: returning to the same series index still needs
      // vertical alignment after the collection page reset the scroll position.
      previousHomeFocusRef.current = { ...previousHomeFocus, viewKey: homeViewKey };
      if (scrollContainerRef.current) {
        // Collection panels fill the viewport and manage their own chapter rail.
        if (selectedCollectionId) {
          stopVerticalScrollAnimation(scrollContainerRef.current);
          scrollContainerRef.current.scrollTop = 0;
          return;
        }
        // Yönetmen atlası sabit bir sahne: rayını kendi kaydırıyor. Buradaki
        // genel '#is-focused-card' dikey takibi atlasta her tuşta, kart
        // stilleri yazıldıktan hemen sonra offsetTop/offsetHeight okuyarak
        // zorla senkron layout tetikliyordu (write-then-read thrash).
        if (activeTab === "movies" && selectedDirector) {
          stopVerticalScrollAnimation(scrollContainerRef.current);
          scrollContainerRef.current.scrollTop = 0;
          return;
        }
        const isStudioHorizontalView = Boolean(selectedBrandId) && Boolean(activeRowRef.current);

        if (isStudioHorizontalView && activeRowRef.current) {
          const container = scrollContainerRef.current;
          const previousStudioFocus = previousStudioFocusRef.current;
          const rowChanged = previousStudioFocus.viewKey !== studioViewKey || previousStudioFocus.row !== focusedRowIndex;
          // Hero CTA / destan bandı atlaması: odak zaten hedef satırdaysa da
          // (tekrar tıklama) dikey kaydırma çalışsın diye nonce takip edilir.
          const jumpRequested = previousHubJumpNonceRef.current !== hubJumpNonce;
          previousHubJumpNonceRef.current = hubJumpNonce;

          if (rowChanged || jumpRequested) {
            animateVerticalScroll(container, focusedRowIndex === 0 ? 0 : Math.max(0, activeRowRef.current.offsetTop - 112), 0.14);
          }

          const horizontalContainer = (
            activeRowRef.current.classList.contains('overflow-x-auto')
              ? activeRowRef.current
              : activeRowRef.current.querySelector('.overflow-x-auto')
          ) as HTMLDivElement | null;
          const activeElement = activeRowRef.current.querySelector(`.focused-card-index-${focusedColIndex}`) as HTMLDivElement | null;

          if (horizontalContainer) {
            const activeRow = currentViewRows[focusedRowIndex];
            const isKodiLandscapeRail = activeRow?.layout === "landscape";
            const containerWidth = horizontalContainer.offsetWidth;
            const maxScrollLeft = Math.max(0, horizontalContainer.scrollWidth - containerWidth);
            const movementSlot = isKodiLandscapeRail
              ? kodiLandscapeMovementSlot
              : Math.min(2, Math.max(0, getActiveListLength() - 1));
            let targetScrollLeft = 0;

            if (focusedColIndex <= movementSlot) {
              if (rowChanged) {
                stopHorizontalScrollAnimation(horizontalContainer);
                horizontalContainer.scrollLeft = 0;
              } else if (horizontalContainer.scrollLeft > 1) {
                animateHorizontalScroll(horizontalContainer, 0, 0.17);
              }
            } else if (activeElement) {
              if (isKodiLandscapeRail) {
                targetScrollLeft = (focusedColIndex - kodiLandscapeMovementSlot) * kodiLandscapeSlotWidth;
              } else {
                const slotElement = activeRowRef.current.querySelector(
                  `.focused-card-index-${Math.min(movementSlot, getActiveListLength() - 1)}`
                ) as HTMLDivElement | null;
                const slotLeft = slotElement?.offsetLeft ?? movementSlot * VIRTUAL_POSTER_CARD_STEP;
                targetScrollLeft = activeElement.offsetLeft - slotLeft;
              }

              targetScrollLeft = Math.min(maxScrollLeft, Math.max(0, targetScrollLeft));

              if (Math.abs(targetScrollLeft - horizontalContainer.scrollLeft) > 1) {
                const activeLeft = activeElement.offsetLeft - horizontalContainer.scrollLeft;
                const activeRight = activeLeft + activeElement.offsetWidth;
                const isFocusedCardOffscreen = activeLeft < 0 || activeRight > containerWidth;

                animateHorizontalScroll(horizontalContainer, targetScrollLeft, isFocusedCardOffscreen ? 0.2 : 0.17);
              }
            }
          }

          previousStudioFocusRef.current = {
            row: focusedRowIndex,
            col: focusedColIndex,
            viewKey: studioViewKey
          };

          return;
        }

        const focusedCard = scrollContainerRef.current.querySelector('#is-focused-card') as HTMLDivElement;
        if (focusedCard) {
          const container = scrollContainerRef.current;
          const containerHeight = container.offsetHeight;
          const elementTop = focusedCard.offsetTop;
          const elementHeight = focusedCard.offsetHeight;
          const currentScrollTop = container.scrollTop;

          const topMargin = 160; // Safe space for headers/controls
          const bottomMargin = 80;

          // Smoothly scroll container to keep the focused card visible
          if (elementTop < currentScrollTop + topMargin) {
            animateVerticalScroll(container, Math.max(0, elementTop - topMargin), 0.14);
          } else if (elementTop + elementHeight > currentScrollTop + containerHeight - bottomMargin) {
            animateVerticalScroll(container, elementTop + elementHeight - containerHeight + bottomMargin, 0.14);
          } else {
            stopVerticalScrollAnimation(container);
          }
        }
      }
    }
  }, [focusedColIndex, focusedRowIndex, activeTab, selectedBrandId, selectedCollectionId, selectedMarvelCollectionId, selectedDCCollectionId, isBrandUniverseLanding, currentViewRows, directorRenderLimit, selectedDirector, hubJumpNonce, homeViewportSize]);

  const isInitialHomeDataLoading =
    activeTab === "home" &&
    !selectedBrandId &&
    !selectedCollectionId &&
    !homeDataStatus.movies &&
    !tmdbLoadError;

  return (
    <div className="sali-app-shell relative w-full h-full overflow-hidden bg-[#050505] text-[#F5F5F5] flex flex-row select-none">
      {isInitialHomeDataLoading && (
        <div className="fixed inset-0 z-[999] flex items-center justify-center bg-[#050505]">
          <div className="flex flex-col items-center gap-5">
            <div className="relative h-12 w-12 rounded-full border border-white/10">
              <div className="absolute inset-1 rounded-full border-t-2 border-white/85 animate-spin" />
              <div className="absolute inset-4 rounded-full bg-white/80 shadow-[0_0_28px_rgba(255,255,255,0.24)]" />
            </div>
            <div className="text-center">
              <div className="text-[11px] font-black uppercase tracking-[0.42em] text-white/70">SALI CINEMA</div>
              <div className="mt-2 text-[10px] font-semibold uppercase tracking-[0.28em] text-white/28">Arşiv hazırlanıyor</div>
            </div>
          </div>
        </div>
      )}
      
      <AnimatePresence>
        {isSidebarFocused && !isGlobalSearchOpen && (
          <motion.div
            data-sali-sidebar-focus-dimmer="true"
            aria-hidden="true"
            className="pointer-events-none fixed inset-0 z-[45] hidden will-change-[opacity] md:block"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.42, ease: [0.16, 1, 0.3, 1] }}
          >
            <div className="absolute inset-0 bg-[linear-gradient(90deg,rgba(0,0,0,0.66)_0%,rgba(0,0,0,0.91)_7%,rgba(0,0,0,0.97)_18%,rgba(0,0,0,0.985)_100%)]" />
            <div className="absolute inset-y-0 left-0 w-28 bg-[radial-gradient(ellipse_at_18%_50%,rgba(255,255,255,0.075),rgba(4,4,6,0.76)_42%,transparent_76%)]" />
            <div className="absolute inset-y-0 left-[5.1rem] w-px bg-gradient-to-b from-transparent via-white/10 to-transparent shadow-[0_0_28px_rgba(255,255,255,0.08)]" />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Detached Command Strip Navigation */}
      <nav
        aria-label="Ana navigasyon"
        data-sali-sidebar-focused={isSidebarFocused ? "true" : "false"}
        className="group/sidebar hidden md:flex fixed left-4 xl:left-6 top-1/2 -translate-y-1/2 z-50 flex-col items-center justify-center gap-5 select-none pointer-events-auto"
        onMouseLeave={() => setHoveredNavIndex(null)}
      >
        {commandItems.map((item, idx) => {
          const Icon = item.icon;
          const isActive = item.action === "tab" && activeTab === item.id && !selectedBrandId && !selectedCollectionId;
          const isNavFocused = isSidebarFocused && focusedNavIndex === idx;
          const isPointerFocused = hoveredNavIndex === idx;
          const isRestingActive = !isSidebarFocused && hoveredNavIndex === null && isActive;
          const shouldShowFocusBadge = isNavFocused || isPointerFocused;
          return (
            <button
              key={item.id}
              type="button"
              aria-label={item.label}
              aria-current={isActive ? "page" : undefined}
              title={item.label}
              onClick={() => activateNavItem(idx)}
              onMouseEnter={() => setHoveredNavIndex(idx)}
              className="group/navitem relative flex h-12 w-12 items-center justify-center border-0 bg-transparent outline-none cursor-pointer"
            >
              <AnimatePresence>
                {shouldShowFocusBadge && (
                  <>
                    <motion.div
                      className="absolute inset-0 -z-10 rounded-[18px] border border-white/18 bg-white/[0.085] shadow-[0_0_26px_rgba(255,255,255,0.18),0_16px_38px_rgba(0,0,0,0.45)] backdrop-blur-xl"
                      initial={{ opacity: 0, scale: 0.78, x: -6 }}
                      animate={{ opacity: 1, scale: 1, x: 0 }}
                      exit={{ opacity: 0, scale: 0.86, x: -5 }}
                      transition={{ duration: 0.34, ease: [0.16, 1, 0.3, 1] }}
                    />
                    <motion.div
                      className="absolute inset-1 -z-20 rounded-[16px] bg-white/12 blur-xl"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 0.7 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.38, ease: [0.16, 1, 0.3, 1] }}
                    />
                    <motion.span
                      className="pointer-events-none absolute left-[3.75rem] top-1/2 z-20 -translate-y-1/2 whitespace-nowrap rounded-full border border-white/12 bg-black/45 px-3.5 py-1.5 text-[10px] font-black uppercase tracking-[0.22em] text-white/88 shadow-[0_12px_28px_rgba(0,0,0,0.45)] backdrop-blur-xl"
                      initial={{ opacity: 0, x: -8, scale: 0.96 }}
                      animate={{ opacity: 1, x: 0, scale: 1 }}
                      exit={{ opacity: 0, x: -6, scale: 0.96 }}
                      transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
                    >
                      {item.label}
                    </motion.span>
                  </>
                )}
              </AnimatePresence>

              <Icon
                size={22}
                strokeWidth={1.15}
                fill="none"
                className="relative z-10 text-white drop-shadow-[0_0_10px_rgba(255,255,255,0.18)] transition-[opacity,transform,color] duration-[380ms] ease-[cubic-bezier(0.16,1,0.3,1)]"
                style={{
                  opacity: isNavFocused || isPointerFocused ? 1 : isRestingActive ? 0.72 : 0.28,
                  transform: isNavFocused ? "scale(1.12)" : isPointerFocused ? "scale(1.05)" : "scale(1)"
                }}
              />
            </button>
          );
        })}
      </nav>

      <AnimatePresence>
        {isGlobalSearchOpen && (
          <motion.div
            data-sali-global-search="true"
            role="dialog"
            aria-modal="true"
            aria-label="Global arama"
            className="fixed inset-0 z-[90] overflow-hidden bg-black"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          >
            <motion.div
              className="h-full"
              initial={{ opacity: 0, scale: 0.995 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.997 }}
              transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
            >
              <GlobalSearchAtlas
                query={globalSearchQuery}
                inputRef={globalSearchInputRef}
                isSearching={isGlobalSearching}
                error={globalSearchError}
                movieResults={globalSearchMovieResults}
                showResults={globalSearchShowResults}
                focusedSection={globalSearchFocusedSection}
                focusedIndex={globalSearchFocusedIndex}
                onQueryChange={setGlobalSearchQuery}
                onFocus={(section, index) => {
                  setGlobalSearchFocusedSection(section);
                  setGlobalSearchFocusedIndex(index);
                }}
                onSelect={(media) => {
                  handleSelectMedia(media);
                  closeGlobalSearch();
                }}
                onClose={closeGlobalSearch}
              />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Content Screen Area */}
      <div className="flex-1 h-full overflow-hidden flex flex-col relative z-10">
        
        {/* Premium Ambient Full-Viewport Backdrop reflecting active content */}
        <div className="absolute inset-0 pointer-events-none z-0 overflow-hidden">
          <div className="absolute inset-0 bg-[#050507]"></div>
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_72%_18%,rgba(255,255,255,0.045),transparent_34%),radial-gradient(circle_at_12%_62%,rgba(16,185,129,0.035),transparent_28%)]" />
          
          {/* Deep global atmospheric linear overlay mapping */}
          <div className="absolute inset-0 bg-gradient-to-t from-[#050507] via-[#050507]/90 to-[#050507]/80"></div>
        </div>

        {/* Mobile/Tablet Header (only visible on small/medium screens) */}
        <header className="md:hidden z-40 w-full px-6 py-4 flex items-center justify-between border-b border-white/5 bg-black/80 backdrop-blur-xl">
          {/* Mobile Logo */}
          <div 
            onClick={() => { setActiveTab("home"); handleClearFilters(); }}
            className="flex items-center gap-2.5 cursor-pointer"
          >
            <div className="w-6 h-6 rounded-md bg-white p-[1px] flex items-center justify-center">
              <div className="w-full h-full bg-black rounded-[5px] flex items-center justify-center">
                <Film size={12} className="text-white/70" />
              </div>
            </div>
            <span className="font-sans text-sm font-black tracking-widest text-white">SALI CINEMA</span>
          </div>

          {/* Mobile Tab Selector */}
          <div className="flex items-center gap-2">
            <select
              value={activeTab}
              onChange={(e) => { setActiveTab(e.target.value as ActiveTab); handleClearFilters(); }}
              className="bg-black/60 border border-white/10 text-xs font-sans text-white px-3 py-1.5 rounded-lg focus:outline-none cursor-pointer"
            >
              <option value="home">Ana Sayfa</option>
              <option value="movies">Filmler</option>
              <option value="shows">Diziler</option>
              <option value="collections">Koleksiyonlar</option>
              <option value="watchlist">Watchlist ({watchlistIds.length})</option>
            </select>
          </div>
        </header>

        {/* Locked Launcher Scroll Viewport Container */}
        <div 
          ref={scrollContainerRef}
          id="launcher-scroll-viewport"
          className={`relative z-10 flex-grow w-full h-full no-scrollbar flex flex-col ${
            (activeTab === "home" && !selectedBrandId && !selectedCollectionId) 
              ? "overflow-hidden" 
              : "overflow-y-auto"
          }`}
        >
          {/* Main Content Sections */}
          <main className={`relative z-10 flex-grow ${selectedCollectionId ? "" : `pb-16 ${(activeTab !== "home" || selectedBrandId) ? "pt-24 md:pt-16" : ""}`}`}>
        
        {/* Render Brand Hub Curated filter page */}
        {selectedBrandId === "marvel_studios" && (
          <div className="relative w-full px-8 md:pl-36 md:pr-16 pt-8">
            {/* Destan omurgası: hub kaydırıldıkça compositor'da dolar
                (animation-timeline: scroll — JS scroll dinleyicisi yok) */}
            {!selectedMarvelCollectionId && (
              <div className="mtm-spine" aria-hidden="true"><i /></div>
            )}
            <button
              onClick={selectedMarvelCollectionId ? handleBackToMarvelHub : handleBackToHomeFromBrandHub}
              className="inline-flex items-center gap-2 text-zinc-400 hover:text-white transition-colors text-xs font-bold uppercase mb-6 tracking-wider bg-zinc-900/40 border border-zinc-800 px-4 py-2 rounded-lg cursor-pointer"
            >
              <ArrowLeft size={14} />
              <span>{selectedMarvelCollectionId ? "Marvel Hub'a Dön" : "Ana Sayfaya Dön"}</span>
            </button>

            <div className={`relative mb-6 overflow-hidden rounded-[2rem] border border-red-500/20 bg-[#050507] p-7 shadow-[0_24px_90px_rgba(0,0,0,0.72)] md:p-9 ${selectedMarvelCollectionId ? "min-h-[24rem] md:min-h-[34rem]" : ""}`}>
              {marvelHeroBackdrop && (
                <img
                  src={marvelHeroBackdrop}
                  alt={selectedMarvelCollection?.title || "Marvel Sinematik Evreni"}
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 h-full w-full object-cover object-[70%_center] opacity-70"
                />
              )}
              <div className="absolute inset-0 bg-[linear-gradient(to_right,rgba(5,5,7,0.98)_0%,rgba(48,5,8,0.82)_34%,rgba(91,9,13,0.30)_62%,rgba(5,5,7,0.18)_100%),linear-gradient(to_top,rgba(5,5,7,1)_0%,rgba(5,5,7,0.55)_32%,rgba(5,5,7,0)_68%)]" />
              <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_20%_12%,rgba(225,29,72,0.26),transparent_38%),radial-gradient(ellipse_at_78%_24%,rgba(245,158,11,0.16),transparent_34%)]" />
              <div className="absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-transparent via-red-500/70 to-amber-300/45" />

              {selectedMarvelCollectionId ? (
                <div className="relative z-10 flex h-full min-h-[20rem] max-w-[min(58rem,62vw)] flex-col justify-end gap-5 md:min-h-[28rem]">
                  <div className="w-fit rounded-full border border-red-400/20 bg-red-500/10 px-3 py-1 text-[10px] font-black uppercase tracking-[0.28em] text-red-100/72 shadow-[0_0_28px_rgba(225,29,72,0.12)]">
                    Marvel Studios Hub
                  </div>

                  <StudioLogo
                    studioId="marvel_studios"
                    size="lg"
                    className="max-h-16 max-w-[min(18rem,42vw)] drop-shadow-[0_12px_34px_rgba(0,0,0,0.9)]"
                  />

                  <div className="space-y-3">
                    <h2 className="max-w-4xl text-white font-sans text-[clamp(3rem,5.6vw,6.4rem)] font-black tracking-[-0.07em] leading-[0.86] drop-shadow-[0_12px_38px_rgba(0,0,0,0.90)]">
                      {selectedMarvelCollection?.title || "Marvel Sinematik Evreni"}
                    </h2>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-[11px] font-black uppercase tracking-[0.18em] text-white/70">
                    <span className="rounded-full border border-white/12 bg-white/[0.08] px-3 py-1.5">{marvelHeroStats}</span>
                    <span className="rounded-full border border-red-400/18 bg-red-500/[0.12] px-3 py-1.5 text-red-100/72">Filmler + Diziler + Kronoloji</span>
                  </div>
                </div>
              ) : (
                <UniverseTimeMachineHero theme={MARVEL_TIMELINE_THEME} items={mcuChronologyMovies} onSelectMedia={handleSelectMedia} />
              )}
            </div>

            {!selectedMarvelCollectionId && renderStudioSearchBar("red")}

            {selectedMarvelCollectionId ? (
              selectedMarvelCollectionMovies.length > 0 ? (
                <div ref={activeRowRef}>
                  <VirtualShelf
                    rowId="marvel-selected-collection"
                    items={selectedMarvelCollectionMovies}
                    focusedIndex={focusedColIndex}
                    isRowFocused={focusedRowIndex === 0}
                    onSelectMedia={handleSelectMedia}
                  />
                </div>
              ) : (
                <div className="rounded-3xl border border-white/5 bg-white/[0.03] p-8 text-white/45 text-sm">
                  Marvel seri filmleri arşivden hazırlanıyor...
                </div>
              )
            ) : (
              <div className="flex flex-col gap-10">
                <UniverseSagaBand theme={MARVEL_TIMELINE_THEME} items={mcuChronologyMovies} />
                <div
                  ref={focusedRowIndex === 0 ? activeRowRef : null}
                  className={`relative isolate transition-[opacity,transform] duration-[400ms] ease-[cubic-bezier(0.22,1,0.36,1)] will-change-[opacity,transform] ${getBrandHubRowStateClass(0)}`}
                >
                  <div className="relative z-10 mb-4 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <span className="mtm-secno">01</span>
                      <h3 className="text-2xl font-black tracking-tight text-white/95">Marvel Film Serileri</h3>
                      <span className="rounded-full border border-red-500/15 bg-red-500/10 px-3 py-1 text-[10px] font-black uppercase tracking-widest text-red-300/80">
                        Seri Afişleri
                      </span>
                    </div>
                    <span className="text-xs text-white/35 font-mono tracking-wider">{marvelFilmShelfDisplayItems.length} İçerik</span>
                  </div>
                  <div className="relative z-10 -mr-[5.2vw] flex gap-5 overflow-x-auto no-scrollbar pt-4 pb-3 pl-px pr-[5.2vw]">
                    {marvelFilmShelfDisplayItems.length === 0 && (
                      <div className="rounded-3xl border border-white/5 bg-white/[0.03] p-8 text-sm font-semibold text-white/45">
                        {isStudioSearchActive ? "Aramada Marvel filmi veya serisi bulunamadı." : "Marvel film arşivi hazırlanıyor..."}
                      </div>
                    )}
                    {marvelFilmShelfDisplayItems.map((item, idx) => {
                      const isFocused = focusedRowIndex === 0 && focusedColIndex === idx;
                      if (!isCollectionShelfItem(item)) {
                        return (
                          <div key={item.id} className={`focused-card-index-${idx} flex-shrink-0`}>
                            <MediaCard
                              media={item}
                              layout="poster"
                              isFocused={isFocused}
                              id={isFocused ? "is-focused-card" : undefined}
                              onClick={() => handleSelectMedia(item)}
                            />
                          </div>
                        );
                      }

                      const collection = item;
                      return (
                        <button
                          key={collection.id}
                          id={isFocused ? "is-focused-card" : undefined}
                          type="button"
                          onClick={() => handleSelectMarvelCollection(collection.id)}
                          className={`focused-card-index-${idx} relative h-80 w-56 flex-shrink-0 overflow-hidden rounded-2xl border-4 bg-[#07070a]/90 text-left transition-[box-shadow,transform,opacity] duration-150 ${
                            isFocused
                              ? "border-white shadow-[0_0_0_1px_rgba(255,255,255,0.85),0_0_26px_rgba(255,255,255,0.34),0_18px_42px_rgba(0,0,0,0.72)]"
                              : "border-transparent"
                          }`}
                        >
                          <img
                            src={collection.posterUrl || collection.backdropUrl}
                            alt={collection.title}
                            referrerPolicy="no-referrer"
                            loading="lazy"
                            decoding="async"
                            className="absolute inset-0 h-full w-full object-cover"
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-black via-black/45 to-transparent" />
                          {collection.mediaIds.length > 0 && (
                            <span className="absolute left-3 top-3 z-10 rounded-md bg-black/75 px-2 py-1 font-mono text-[9px] font-black tracking-[0.14em] text-white/80">
                              {collection.mediaIds.length} FİLM
                            </span>
                          )}
                          <div className="absolute bottom-4 left-4 right-4 z-10">
                            <h4 className="text-base font-black leading-tight text-white">{collection.title}</h4>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div
                  ref={focusedRowIndex === 1 ? activeRowRef : null}
                  className={`relative isolate transition-[opacity,transform] duration-[400ms] ease-[cubic-bezier(0.22,1,0.36,1)] will-change-[opacity,transform] ${getBrandHubRowStateClass(1)}`}
                >
                  <div className="relative z-10 mb-4 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <span className="mtm-secno">02</span>
                      <h3 className="text-2xl font-black tracking-tight text-white/95">Marvel Diziler</h3>
                      <span className="rounded-full border border-red-500/15 bg-red-500/10 px-3 py-1 text-[10px] font-black uppercase tracking-widest text-red-300/80">
                        Dizi Arşivi
                      </span>
                    </div>
                    <span className="text-xs text-white/35 font-mono tracking-wider">{marvelShowsDisplayItems.length} Dizi</span>
                  </div>
                  {marvelShowsDisplayItems.length > 0 ? (
                    <VirtualShelf
                      rowId="marvel-shows"
                      items={marvelShowsDisplayItems}
                      focusedIndex={focusedColIndex}
                      isRowFocused={focusedRowIndex === 1}
                      onSelectMedia={handleSelectMedia}
                    />
                  ) : (
                    <div className="rounded-3xl border border-white/5 bg-white/[0.03] p-8 text-white/45 text-sm">
                      {isStudioSearchActive ? "Aramada Marvel dizisi bulunamadı." : "Marvel dizileri hazırlanıyor..."}
                    </div>
                  )}
                </div>

                <div
                  ref={focusedRowIndex === 2 ? activeRowRef : null}
                  className={`relative isolate transition-[opacity,transform] duration-[400ms] ease-[cubic-bezier(0.22,1,0.36,1)] will-change-[opacity,transform] ${getBrandHubRowStateClass(2)}`}
                >
                  <div className="relative z-10 mb-4 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <span className="mtm-secno">∞</span>
                      <h3 className="text-2xl font-black tracking-tight text-white/95">MCU Kronolojik Sıra</h3>
                      <span className="rounded-full border border-white/10 bg-white/[0.06] px-3 py-1 text-[10px] font-black uppercase tracking-widest text-white/55">
                        Sonsuzluk Hattı · Hikâye Yılına Göre
                      </span>
                    </div>
                    <span className="text-xs text-white/35 font-mono tracking-wider">{mcuChronologyDisplayItems.length} İçerik</span>
                  </div>
                  {mcuChronologyDisplayItems.length > 0 ? (
                    <UniverseChronologyLine
                      theme={MARVEL_TIMELINE_THEME}
                      items={mcuChronologyDisplayItems}
                      allItems={mcuChronologyMovies}
                      focusedIndex={focusedColIndex}
                      isRowFocused={focusedRowIndex === 2}
                      onSelectMedia={handleSelectMedia}
                    />
                  ) : (
                    <div className="rounded-3xl border border-white/5 bg-white/[0.03] p-8 text-white/45 text-sm">
                      {isStudioSearchActive ? "Aramada MCU içeriği bulunamadı." : "MCU kronolojik sıra TMDb'den hazırlanıyor..."}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {selectedBrandId === "dc_studios" && (
          <div className="uni-dc relative w-full px-8 md:pl-36 md:pr-16 pt-8">
            {!selectedDCCollectionId && (
              <div className="mtm-spine" aria-hidden="true"><i /></div>
            )}
            <button
              onClick={selectedDCCollectionId ? handleBackToDCHub : handleBackToHomeFromBrandHub}
              className="inline-flex items-center gap-2 text-zinc-400 hover:text-white transition-colors text-xs font-bold uppercase mb-6 tracking-wider bg-zinc-900/40 border border-zinc-800 px-4 py-2 rounded-lg cursor-pointer"
            >
              <ArrowLeft size={14} />
              <span>{selectedDCCollectionId ? "DC Hub'a Dön" : "Ana Sayfaya Dön"}</span>
            </button>

            <div className={`relative mb-6 overflow-hidden rounded-[2rem] border border-blue-500/20 bg-[#050507] p-7 shadow-[0_24px_90px_rgba(0,0,0,0.72)] md:p-9 ${selectedDCCollectionId ? "min-h-[24rem] md:min-h-[34rem]" : ""}`}>
              {dcHeroBackdrop && (
                <img
                  src={dcHeroBackdrop}
                  alt={selectedDCCollection?.title || "DC Evreni"}
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 h-full w-full object-cover object-[70%_center] opacity-70"
                />
              )}
              <div className="absolute inset-0 bg-[linear-gradient(to_right,rgba(5,5,7,0.98)_0%,rgba(8,20,42,0.86)_34%,rgba(15,64,130,0.30)_62%,rgba(5,5,7,0.18)_100%),linear-gradient(to_top,rgba(5,5,7,1)_0%,rgba(5,5,7,0.55)_32%,rgba(5,5,7,0)_68%)]" />
              <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_20%_12%,rgba(37,99,235,0.28),transparent_38%),radial-gradient(ellipse_at_78%_24%,rgba(148,163,184,0.15),transparent_34%)]" />
              <div className="absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-transparent via-blue-500/70 to-slate-200/45" />

              {selectedDCCollectionId ? (
                <div className="relative z-10 flex h-full min-h-[20rem] max-w-[min(58rem,62vw)] flex-col justify-end gap-5 md:min-h-[28rem]">
                  <div className="w-fit rounded-full border border-blue-400/20 bg-blue-500/10 px-3 py-1 text-[10px] font-black uppercase tracking-[0.28em] text-blue-100/72 shadow-[0_0_28px_rgba(37,99,235,0.12)]">
                    DC Studios Hub
                  </div>

                  <StudioLogo
                    studioId="dc_studios"
                    size="lg"
                    className="max-h-16 max-w-[min(18rem,42vw)] drop-shadow-[0_12px_34px_rgba(0,0,0,0.9)]"
                  />

                  <div className="space-y-3">
                    <h2 className="max-w-4xl text-white font-sans text-[clamp(3rem,5.6vw,6.4rem)] font-black tracking-[-0.07em] leading-[0.86] drop-shadow-[0_12px_38px_rgba(0,0,0,0.90)]">
                      {selectedDCCollection?.title || "DC Evreni"}
                    </h2>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-[11px] font-black uppercase tracking-[0.18em] text-white/70">
                    <span className="rounded-full border border-white/12 bg-white/[0.08] px-3 py-1.5">{dcHeroStats}</span>
                    <span className="rounded-full border border-blue-400/18 bg-blue-500/[0.12] px-3 py-1.5 text-blue-100/72">Filmler + Diziler + Kronoloji</span>
                  </div>
                </div>
              ) : (
                <UniverseTimeMachineHero theme={DC_TIMELINE_THEME} items={dcChronologyMovies} onSelectMedia={handleSelectMedia} />
              )}
            </div>

            {!selectedDCCollectionId && renderStudioSearchBar("blue")}

            {selectedDCCollectionId ? (
              selectedDCCollectionMovies.length > 0 ? (
                <div ref={activeRowRef}>
                  <VirtualShelf
                    rowId="dc-selected-collection"
                    items={selectedDCCollectionMovies}
                    focusedIndex={focusedColIndex}
                    isRowFocused={focusedRowIndex === 0}
                    onSelectMedia={handleSelectMedia}
                  />
                </div>
              ) : (
                <div className="rounded-3xl border border-white/5 bg-white/[0.03] p-8 text-white/45 text-sm">
                  DC seri filmleri TMDb’den hazırlanıyor...
                </div>
              )
            ) : (
              <div className="flex flex-col gap-10">
                <UniverseSagaBand theme={DC_TIMELINE_THEME} items={dcChronologyMovies} />
                <div
                  ref={focusedRowIndex === 0 ? activeRowRef : null}
                  className={`relative isolate transition-[opacity,transform] duration-[400ms] ease-[cubic-bezier(0.22,1,0.36,1)] will-change-[opacity,transform] ${getBrandHubRowStateClass(0)}`}
                >
                  <div className="relative z-10 mb-4 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <span className="mtm-secno">01</span>
                      <h3 className="text-2xl font-black tracking-tight text-white/95">DC Film Serileri</h3>
                      <span className="rounded-full border border-blue-500/15 bg-blue-500/10 px-3 py-1 text-[10px] font-black uppercase tracking-widest text-blue-300/80">
                        Seri Afişleri
                      </span>
                    </div>
                    <span className="text-xs text-white/35 font-mono tracking-wider">{dcFilmShelfDisplayItems.length} İçerik</span>
                  </div>
                  <div className="relative z-10 -mr-[5.2vw] flex gap-5 overflow-x-auto no-scrollbar pt-4 pb-3 pl-px pr-[5.2vw]">
                    {dcFilmShelfDisplayItems.length === 0 && (
                      <div className="rounded-3xl border border-white/5 bg-white/[0.03] p-8 text-sm font-semibold text-white/45">
                        {isStudioSearchActive ? "Aramada DC filmi veya serisi bulunamadı." : "DC film arşivi hazırlanıyor..."}
                      </div>
                    )}
                    {dcFilmShelfDisplayItems.map((item, idx) => {
                      const isFocused = focusedRowIndex === 0 && focusedColIndex === idx;
                      if (!isCollectionShelfItem(item)) {
                        return (
                          <div key={item.id} className={`focused-card-index-${idx} flex-shrink-0`}>
                            <MediaCard
                              media={item}
                              layout="poster"
                              isFocused={isFocused}
                              id={isFocused ? "is-focused-card" : undefined}
                              onClick={() => handleSelectMedia(item)}
                            />
                          </div>
                        );
                      }

                      const collection = item;
                      return (
                        <button
                          key={collection.id}
                          id={isFocused ? "is-focused-card" : undefined}
                          type="button"
                          onClick={() => handleSelectDCCollection(collection.id)}
                          className={`focused-card-index-${idx} relative h-80 w-56 flex-shrink-0 overflow-hidden rounded-2xl border-4 bg-[#07070a]/90 text-left transition-[box-shadow,transform,opacity] duration-150 ${
                            isFocused
                              ? "border-white shadow-[0_0_0_1px_rgba(255,255,255,0.85),0_0_26px_rgba(255,255,255,0.34),0_18px_42px_rgba(0,0,0,0.72)]"
                              : "border-transparent"
                          }`}
                        >
                          <img
                            src={collection.posterUrl || collection.backdropUrl}
                            alt={collection.title}
                            referrerPolicy="no-referrer"
                            loading="lazy"
                            decoding="async"
                            className="absolute inset-0 h-full w-full object-cover"
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-black via-black/45 to-transparent" />
                          {collection.mediaIds.length > 0 && (
                            <span className="absolute left-3 top-3 z-10 rounded-md bg-black/75 px-2 py-1 font-mono text-[9px] font-black tracking-[0.14em] text-white/80">
                              {collection.mediaIds.length} FİLM
                            </span>
                          )}
                          <div className="absolute bottom-4 left-4 right-4 z-10">
                            <h4 className="text-base font-black leading-tight text-white">{collection.title}</h4>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div
                  ref={focusedRowIndex === 1 ? activeRowRef : null}
                  className={`relative isolate transition-[opacity,transform] duration-[400ms] ease-[cubic-bezier(0.22,1,0.36,1)] will-change-[opacity,transform] ${getBrandHubRowStateClass(1)}`}
                >
                  <div className="relative z-10 mb-4 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <span className="mtm-secno">02</span>
                      <h3 className="text-2xl font-black tracking-tight text-white/95">DC Diziler</h3>
                      <span className="rounded-full border border-blue-500/15 bg-blue-500/10 px-3 py-1 text-[10px] font-black uppercase tracking-widest text-blue-300/80">
                        Dizi Arşivi
                      </span>
                    </div>
                    <span className="text-xs text-white/35 font-mono tracking-wider">{dcShowsDisplayItems.length} Dizi</span>
                  </div>
                  {dcShowsDisplayItems.length > 0 ? (
                    <VirtualShelf
                      rowId="dc-shows"
                      items={dcShowsDisplayItems}
                      focusedIndex={focusedColIndex}
                      isRowFocused={focusedRowIndex === 1}
                      onSelectMedia={handleSelectMedia}
                    />
                  ) : (
                    <div className="rounded-3xl border border-white/5 bg-white/[0.03] p-8 text-white/45 text-sm">
                      {isStudioSearchActive ? "Aramada DC dizisi bulunamadı." : "DC dizileri hazırlanıyor..."}
                    </div>
                  )}
                </div>

                <div
                  ref={focusedRowIndex === 2 ? activeRowRef : null}
                  className={`relative isolate transition-[opacity,transform] duration-[400ms] ease-[cubic-bezier(0.22,1,0.36,1)] will-change-[opacity,transform] ${getBrandHubRowStateClass(2)}`}
                >
                  <div className="relative z-10 mb-4 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <span className="mtm-secno">∞</span>
                      <h3 className="text-2xl font-black tracking-tight text-white/95">DC Kronolojik Sıra</h3>
                      <span className="rounded-full border border-white/10 bg-white/[0.06] px-3 py-1 text-[10px] font-black uppercase tracking-widest text-white/55">
                        Zaman Hattı · Hikâye Yılına Göre
                      </span>
                    </div>
                    <span className="text-xs text-white/35 font-mono tracking-wider">{dcChronologyDisplayItems.length} İçerik</span>
                  </div>
                  {dcChronologyDisplayItems.length > 0 ? (
                    <UniverseChronologyLine
                      theme={DC_TIMELINE_THEME}
                      items={dcChronologyDisplayItems}
                      allItems={dcChronologyMovies}
                      focusedIndex={focusedColIndex}
                      isRowFocused={focusedRowIndex === 2}
                      onSelectMedia={handleSelectMedia}
                    />
                  ) : (
                    <div className="rounded-3xl border border-white/5 bg-white/[0.03] p-8 text-white/45 text-sm">
                      {isStudioSearchActive ? "Aramada DC içeriği bulunamadı." : "DC izleme sırası hazırlanıyor..."}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {selectedBrandId && selectedBrandId !== "marvel_studios" && selectedBrandId !== "dc_studios" && (
          <div className="max-w-7xl mx-auto px-8 md:pl-36 md:pr-16 pt-8">
            <button
              onClick={handleBackToHomeFromBrandHub}
              className="inline-flex items-center gap-2 text-zinc-400 hover:text-white transition-colors text-xs font-bold uppercase mb-6 tracking-wider bg-zinc-900/40 border border-zinc-800 px-4 py-2 rounded-lg cursor-pointer"
            >
              <ArrowLeft size={14} />
              <span>Ana Sayfaya Dön</span>
            </button>

            {/* Brand Header Display */}
            <div className="relative overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-b from-zinc-950/55 to-[#050507] p-8 md:p-10 mb-8 flex flex-col md:flex-row items-center justify-between gap-6 shadow-2xl">
              {selectedBrandHeroMedia && (
                <img
                  src={selectedBrandHeroMedia.heroBackdropUrl || selectedBrandHeroMedia.backdropUrl || selectedBrandHeroMedia.posterUrl}
                  alt={selectedBrandHeroMedia.title}
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 h-full w-full object-cover opacity-20 blur-[1px] saturate-75"
                />
              )}
              <div className="absolute inset-0 bg-gradient-to-r from-black via-black/82 to-black/42" />
              <div className="relative z-10 flex flex-col gap-3">
                <div className="flex items-center gap-3">
                  <span className="text-zinc-400 text-xs font-bold uppercase tracking-[0.2em]">
                    {selectedBrandId === "hbo" || selectedBrandId === "a24" || selectedBrandId === "disney" ? "PRELOADED STÜDYO SEÇKİSİ" : "STÜDYO KEŞFİ"}
                  </span>
                  <div className="w-1.5 h-1.5 bg-rose-500 rounded-full"></div>
                  <span className="rounded-full border border-white/10 bg-white/[0.06] px-3 py-1 text-[10px] font-black uppercase tracking-widest text-white/55">
                    {selectedBrandMediaItems.length} İçerik
                  </span>
                </div>
                <h2 className="text-white font-sans text-4xl md:text-5xl font-black tracking-tighter leading-none">
                  {selectedBrand?.name} Arşivi
                </h2>
                <p className="text-zinc-400 text-sm md:text-base max-w-2xl leading-relaxed">
                  {selectedBrand?.description}
                </p>
              </div>
              <div className="relative z-10">
                <StudioLogo studioId={selectedBrandId} size="lg" className="scale-110" />
              </div>
            </div>

            {renderStudioSearchBar()}

            {/* Studio horizontal shelf — same right/left rail behavior as Güncel Diziler */}
            {selectedBrandMediaItems.length > 0 ? (
              <div className="flex flex-col gap-14">
                {currentViewRows.map((row, rowIndex) => (
                  <div
                    key={row.id}
                    ref={focusedRowIndex === rowIndex ? activeRowRef : null}
                    className="relative isolate flex flex-col gap-4"
                  >
                    <div className="relative z-10 flex items-center justify-between gap-4">
                      <div className="flex items-center gap-3">
                        <h3 className="text-2xl font-black tracking-tight text-white/95">
                          {row.title}
                        </h3>
                        <span className="rounded-full border border-white/10 bg-white/[0.045] px-3 py-1 text-[10px] font-black uppercase tracking-widest text-white/45">
                          {selectedBrandId === "disney"
                            ? (row.id === "disney-films-row" ? "Film Arşivi" : "Dizi Arşivi")
                            : selectedBrandId === "netflix"
                            ? (row.items?.[0]?.type === "movie" ? "Film Kataloğu" : "Dizi Kataloğu")
                            : (row.items?.[0]?.type === "movie" ? "Original Seçki" : "Prestij Seçki")}
                        </span>
                      </div>
                      <span className="text-xs text-white/35 font-mono tracking-wider">{row.items.length} İçerik</span>
                    </div>

                    {row.items.length > 0 ? (
                      <VirtualShelf
                        rowId={row.id}
                        items={row.items as Media[]}
                        focusedIndex={focusedColIndex}
                        isRowFocused={focusedRowIndex === rowIndex}
                        onSelectMedia={handleSelectMedia}
                      />
                    ) : (
                      <div className="rounded-3xl border border-white/5 bg-white/[0.03] p-8 text-sm font-semibold text-white/45">
                        {isStudioSearchActive ? "Bu satırda arama sonucu yok." : "Stüdyo satırı hazırlanıyor..."}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-3xl border border-white/5 bg-white/[0.03] p-8 text-white/45 text-sm">
                Bu stüdyo için preload dosyası henüz oluşturulmamış. Gerçek poster/backdrop için ilgili preload scriptini bir kez çalıştır.
              </div>
            )}
          </div>
        )}

        {/* Render Collection Curated filter page */}
        {selectedCollectionId && (
          selectedCollection && (
            <FilmSeriesAtlas
              key={selectedCollection.id}
              collection={selectedCollection}
              items={selectedCollectionItems}
              focusedIndex={focusedColIndex}
              isLoading={isSelectedCollectionLoading}
              watchlistIds={watchlistIds}
              onFocusIndex={(index) => {
                setFocusedRowIndex(0);
                setFocusedColIndex(index);
                setIsSidebarFocused(false);
              }}
              onToggleWatchlist={handleToggleWatchlist}
              onBack={handleBackFromCollection}
              onSelectMedia={handlePlayMediaDirect}
            />
          )
        )}

        {/* DEFAULT HOME TAB AND SUB PAGES */}
        {!selectedBrandId && !selectedCollectionId && (
          <div className="w-full">
            
            {/* 1. HOME VIEW */}
            {activeTab === "home" && (
              <div className="sali-home-view relative overflow-hidden h-full">
                {/* Cinema Hero representing current row selection */}
                {displayedCinemaHeroMedia && (
                  <CinemaHero
                    media={displayedCinemaHeroMedia}
                    isWatchlisted={watchlistIds.includes(displayedCinemaHeroMedia.id)}
                    onToggleWatchlist={() => handleToggleWatchlist(displayedCinemaHeroMedia.id)}
                    onOpenDetails={() => handleSelectMedia(displayedCinemaHeroMedia)}
                    onPlayDemo={() => handleSelectMedia(displayedCinemaHeroMedia)}
                    showStudioLogo={false}
                    studioLogoMode="hero"
                  />
                )}

                {/* Stable home track: rows keep their natural positions and the viewport glides between them. */}
                <div className="sali-home-rows-deck relative z-30 -mt-1 flex flex-col gap-[7.2vh] pb-40">
                  {/* Row 0: portrait films expand into the existing landscape treatment. */}
                  <div 
                    ref={focusedRowIndex === 0 ? activeRowRef : null}
                    className={`sali-home-row relative isolate flex flex-col gap-5 px-[5.2vw] transition-opacity duration-[400ms] ease-[cubic-bezier(0.22,1,0.36,1)] will-change-[opacity] ${getHomeRowStateClass(0)}`}
                  >
                    <div className="relative z-10 flex items-center">
                      <div className="flex items-center gap-3">
                        <h2 className="text-[1.72rem] font-black tracking-normal text-white/88">
                          Güncel Popüler Film
                        </h2>
                        <span className="hidden bg-rose-500/10 text-white/70 border border-rose-500/15 font-sans font-black tracking-widest text-[10px] md:text-[11px] px-3 py-1 rounded-full uppercase">
                          SİNEMATİK SEÇKİ
                        </span>
                      </div>
                      <span className="hidden text-xs text-white/35 font-mono tracking-wider">Koleksiyon 1 • {rowMovies.length} Film</span>
                      {tmdbLoadError && (
                        <span className="ml-3 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-[10px] font-semibold tracking-wide text-white/35">
                          Yerel demo
                        </span>
                      )}
                      <div className="ml-auto flex items-center gap-3">
                        {renderShelfCounter(0, homeMovieList.length, "Film")}
                        <button onClick={openAllMovies} className="rounded-full border border-white/10 bg-white/[0.06] px-4 py-1.5 text-[11px] font-black uppercase tracking-widest text-white/75 transition-colors hover:border-white/25 hover:bg-white/[0.1] hover:text-white">Tümünü Gör</button>
                      </div>
                    </div>
                    <VirtualShelf
                      rowId="home-current-movies"
                      expandOnFocus
                      items={homeMovieList}
                      focusedIndex={focusedColIndex}
                      isRowFocused={focusedRowIndex === 0}
                      onSelectMedia={handleSelectMedia}
                      layout="landscape"
                      threshold={8}
                      className="sali-touch-shelf relative z-10 -mr-[5.2vw] overflow-x-auto no-scrollbar py-1 pl-px pr-[5.2vw]"
                    />
                    {focusedRowIndex === 0 && displayedCinemaHeroMedia && (
                      <div className="pointer-events-none absolute right-[3.8vw] top-[calc(100%-1.45rem)] z-20 hidden justify-end opacity-90 drop-shadow-[0_14px_34px_rgba(0,0,0,0.98)] md:flex">
                        <StudioLogo
                          studioId={displayedCinemaHeroMedia.studio}
                          studioName={displayedCinemaHeroMedia.studioName}
                          logoUrl={displayedCinemaHeroMedia.studioLogoUrl}
                          size="lg"
                          className="max-w-[13rem] scale-[0.96]"
                        />
                      </div>
                    )}
                  </div>

                  {/* Row 1: Güncel Diziler (Poster) */}
                  <div 
                    ref={focusedRowIndex === 1 ? activeRowRef : null}
                    className={`sali-home-row relative isolate flex flex-col gap-5 px-[5.2vw] transition-opacity duration-[400ms] ease-[cubic-bezier(0.22,1,0.36,1)] will-change-[opacity] ${getHomeRowStateClass(1)}`}
                  >
                    <div className="relative z-10 flex items-center">
                      <div className="flex items-center gap-3">
                        <h2 className="text-[1.72rem] font-black tracking-normal text-white/88">
                          Güncel Popüler Dizi
                        </h2>
                        <span className="hidden bg-indigo-500/10 text-indigo-400 border border-indigo-500/15 font-sans font-black tracking-widest text-[10px] md:text-[11px] px-3 py-1 rounded-full uppercase">
                          PRESTİJ SHELF
                        </span>
                      </div>
                      <span className="hidden text-xs text-white/35 font-mono tracking-wider">Koleksiyon 2 • {rowShows.length} Dizi</span>
                      <div className="ml-auto flex items-center gap-3">
                        {renderShelfCounter(1, homeShowList.length, "Dizi")}
                        <button onClick={openAllShows} className="rounded-full border border-white/10 bg-white/[0.06] px-4 py-1.5 text-[11px] font-black uppercase tracking-widest text-white/75 transition-colors hover:border-white/25 hover:bg-white/[0.1] hover:text-white">Tümünü Gör</button>
                      </div>
                    </div>
                    <VirtualShelf
                      rowId="home-current-shows"
                      items={homeShowList}
                      focusedIndex={focusedColIndex}
                      isRowFocused={focusedRowIndex === 1}
                      onSelectMedia={handleSelectMedia}
                      layout="poster"
                      threshold={8}
                      className="sali-touch-shelf relative z-10 -mr-[5.2vw] overflow-x-auto no-scrollbar pt-4 pb-3 pl-px pr-[5.2vw]"
                    />
                    {focusedRowIndex === 1 && displayedCinemaHeroMedia && (
                      <div className="pointer-events-none absolute right-[3.8vw] top-[calc(100%-1.45rem)] z-20 hidden justify-end opacity-90 drop-shadow-[0_14px_34px_rgba(0,0,0,0.98)] md:flex">
                        <StudioLogo
                          studioId={displayedCinemaHeroMedia.studio}
                          studioName={displayedCinemaHeroMedia.studioName}
                          logoUrl={displayedCinemaHeroMedia.studioLogoUrl}
                          size="lg"
                          className="max-w-[13rem] scale-[0.96]"
                        />
                      </div>
                    )}
                  </div>

                  {/* Row 2: Film Serileri (Collections) */}
                  <div 
                    ref={focusedRowIndex === 2 ? activeRowRef : null}
                    className={`sali-home-row relative isolate flex flex-col gap-5 px-[5.2vw] transition-opacity duration-[400ms] ease-[cubic-bezier(0.22,1,0.36,1)] will-change-[opacity] ${getHomeRowStateClass(2)}`}
                  >
                    <div className="relative z-10">
                      <FilmSeriesSalonPlan
                        items={homeSeriesList}
                        filter={seriesFilter}
                        counts={seriesCounts}
                        progress={seriesProgress}
                        catalogNumbers={seriesCatalogNumbers}
                        loadedItems={collectionMovieCache}
                        onFilterChange={changeSeriesFilter}
                        focusedIndex={focusedColIndex}
                        isRowFocused={focusedRowIndex === 2 && !isSidebarFocused}
                        isVisible={focusedRowIndex === 2}
                        onFocusIndex={(index) => {
                          setFocusedRowIndex(2);
                          setFocusedColIndex(index);
                          setIsSidebarFocused(false);
                        }}
                        onSelectCollection={collection => handleSelectCollection(collection.id)}
                        onOpenAll={openAllCollections}
                      />
                    </div>
                  </div>

                  {/* Row 3: Özel Evrenler & Stüdyolar (BrandHubs) */}
                  <div 
                    ref={focusedRowIndex === 3 ? activeRowRef : null}
                    className={`sali-home-row relative isolate transition-opacity duration-[400ms] ease-[cubic-bezier(0.22,1,0.36,1)] will-change-[opacity] ${getHomeRowStateClass(3)}`}
                  >
                    <div className="relative z-10">
                      <BrandHubs
                        focusedIndex={focusedRowIndex === 3 ? focusedColIndex : null}
                        activeBrandId={selectedBrandId}
                        onSelectBrand={handleSelectBrand}
                        counter={renderShelfCounter(3, homeBrandHubItems.length, "Hub")}
                      />
                    </div>
                  </div>

                  {/* Row 4: Yönetmenler */}
                  <div 
                    ref={focusedRowIndex === 4 ? activeRowRef : null}
                    className={`sali-home-row relative isolate flex flex-col gap-5 px-[5.2vw] transition-opacity duration-[400ms] ease-[cubic-bezier(0.22,1,0.36,1)] will-change-[opacity] ${getHomeRowStateClass(4)}`}
                  >
                    <div className="relative z-10 flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <h2 className="text-2xl font-black tracking-tight text-white/95">
                          Yönetmenler
                        </h2>
                        <span className="bg-[rgba(232,162,74,0.1)] text-[rgb(232,162,74)] border border-[rgba(232,162,74,0.2)] font-mono font-bold tracking-[0.16em] text-[10px] md:text-[11px] px-3 py-1 rounded-full uppercase">
                          KONTAKT BASKI
                        </span>
                      </div>
                      <div className="flex items-center gap-3">
                        {renderShelfCounter(4, DIRECTORS.length, "Yönetmen")}
                        <button
                          type="button"
                          data-sali-directors-all="true"
                          onClick={openAllDirectors}
                          className="rounded-full border border-white/10 bg-white/[0.06] px-4 py-1.5 text-[11px] font-black uppercase tracking-widest text-white/75 transition-colors hover:border-white/25 hover:bg-white/[0.1] hover:text-white"
                        >
                          Tümünü Gör
                        </button>
                      </div>
                    </div>
                    {/* Kontakt Baskı şeridi: kareler aralıksız yan yana, odaktakine kalem halkası. */}
                    <div className="dcs-strip relative z-10 -mr-[5.2vw] -ml-7 overflow-x-auto no-scrollbar pt-5 pb-3 pl-7 pr-[5.2vw]">
                      {DIRECTORS.map((dir, idx) => (
                        <div key={dir.id} className={`focused-card-index-${idx} flex-shrink-0`}>
                          <DirectorStripFrame
                            director={dir}
                            rank={idx + 1}
                            isFocused={focusedRowIndex === 4 && focusedColIndex === idx}
                            isStart={idx === 0}
                            isEnd={idx === DIRECTORS.length - 1}
                            rollLabel={idx === 0 ? "SALI 400 TX · YÖNETMENLER" : undefined}
                            onSelect={handleSelectDirector}
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

              </div>
            )}

            {/* Director filmography — Temporal Atlas */}
            {activeTab === "movies" && selectedDirector && (
              <DirectorTemporalAtlas
                director={selectedDirector}
                movies={filteredMovies}
                allMovies={directorMovies}
                focusedIndex={focusedColIndex}
                query={searchQuery}
                loading={isDirectorMoviesLoading}
                error={directorMoviesError}
                onQueryChange={(value) => {
                  setSearchQuery(value);
                  setFocusedRowIndex(0);
                  setFocusedColIndex(0);
                }}
                onFocusIndex={(index) => {
                  setFocusedRowIndex(0);
                  setFocusedColIndex(index);
                }}
                onOpen={handleSelectMedia}
                onBack={handleBackToDirectors}
              />
            )}

            {/* 2. MOVIES GRID VIEW */}
            {activeTab === "movies" && !selectedDirector && (
              <div className="max-w-7xl mx-auto px-8 md:pl-36 md:pr-16 pt-8">
                <div className="relative overflow-hidden rounded-3xl border border-white/5 bg-gradient-to-b from-zinc-950/40 via-zinc-950/20 to-transparent p-10 md:p-14 mb-10 flex flex-col gap-3 shadow-2xl">
                  {/* Spotlight ambient background */}
                  <div className="absolute top-0 right-0 w-[500px] h-[500px] bg-gradient-to-br from-emerald-500/10 via-transparent to-transparent rounded-full blur-[120px] pointer-events-none -mr-40 -mt-40"></div>
                  <div className="flex items-center gap-2 text-emerald-400 font-extrabold tracking-widest text-[10px] md:text-xs">
                    <Film size={14} className="text-emerald-400" />
                    <span className="uppercase">
                      {selectedDirector ? "YÖNETMEN FİLMOGRAFİSİ • ESKİDEN YENİYE" : "ÖZEL ARŞİV • SİNEMATİK BAŞYAPITLAR"}
                    </span>
                  </div>
                  <h1 className="text-white font-sans text-4xl md:text-5xl font-black tracking-tighter leading-none max-w-2xl">
                    {selectedDirector ? `${selectedDirector.name} Filmografisi` : "Sali Cinema Sinema Filmleri"}
                  </h1>
                  <p className="text-zinc-400 text-sm md:text-base leading-relaxed max-w-2xl mt-2">
                    {selectedDirector
                      ? `${selectedDirector.name} tarafından yönetilen uzun metraj kurmaca filmler, ilk yapıttan en yeni yapıta doğru kronolojik sıralanmıştır.`
                      : "Özenle seçilmiş, en yüksek teknik standartlarda sunulan dünya sinemasının kült başyapıtları ve vizyoner yönetmenlerin seçkin ödüllü eserleri."}
                  </p>
                </div>

                <div className="mb-8 max-w-2xl">
                  <div className="relative group">
                    <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-zinc-500 group-focus-within:text-rose-400 transition-colors" />
                    <input type="text" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder={selectedDirector ? `${selectedDirector.name} filmografisinde ara...` : "Film ara... (örn. Dune, Oppenheimer)"} className="w-full bg-white/[0.04] border border-white/10 rounded-2xl pl-12 pr-11 py-3.5 text-sm text-white placeholder-zinc-500 outline-none transition-all focus:border-rose-500/50 focus:bg-white/[0.06] focus:shadow-[0_0_18px_rgba(225,29,72,0.12)]" />
                    {searchQuery && (<button onClick={() => setSearchQuery("")} className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-white transition-colors text-lg leading-none" aria-label="Aramayı temizle">×</button>)}
                  </div>
                </div>

                {isDirectorMoviesLoading ? (
                  <div className="flex min-h-72 flex-col items-center justify-center gap-4 rounded-3xl border border-white/5 bg-white/[0.03] text-center">
                    <Loader2 size={30} className="animate-spin text-emerald-400" />
                    <p className="text-sm font-bold text-white/60">Filmografi hazırlanıyor...</p>
                  </div>
                ) : filteredMovies.length > 0 ? (
                  <div data-sali-responsive-grid="movies" className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-6">
                    <MediaGrid
                      items={filteredMovies}
                      columns={gridColumnCount}
                      focusedIndex={focusedRowIndex * gridColumnCount + focusedColIndex}
                      onSelectMedia={handleSelectMedia}
                    />
                  </div>
                ) : (
                  <div className="text-center py-20 bg-white/5 border border-white/5 rounded-3xl p-8 max-w-md mx-auto">
                    <p className="text-white/40 text-sm font-sans">
                      {directorMoviesError || "Aradığınız kriterlere uygun sinema filmi bulunamadı."}
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* 3. SHOWS GRID VIEW */}
            {activeTab === "shows" && (
              <div className="max-w-7xl mx-auto px-8 md:pl-36 md:pr-16 pt-8">
                <div className="relative overflow-hidden rounded-3xl border border-white/5 bg-gradient-to-b from-zinc-950/40 via-zinc-950/20 to-transparent p-10 md:p-14 mb-10 flex flex-col gap-3 shadow-2xl">
                  {/* Spotlight ambient background */}
                  <div className="absolute top-0 right-0 w-[500px] h-[500px] bg-gradient-to-br from-indigo-500/10 via-transparent to-transparent rounded-full blur-[120px] pointer-events-none -mr-40 -mt-40"></div>
                  <div className="flex items-center gap-2 text-indigo-400 font-extrabold tracking-widest text-[10px] md:text-xs">
                    <Tv size={14} className="text-indigo-400" />
                    <span className="uppercase">PRESTİJ DİZİ SERİLERİ • ALTIN ÇAĞ</span>
                  </div>
                  <h1 className="text-white font-sans text-4xl md:text-5xl font-black tracking-tighter leading-none max-w-2xl">
                    Altın Çağ Televizyon Dizileri
                  </h1>
                  <p className="text-zinc-400 text-sm md:text-base leading-relaxed max-w-2xl mt-2">
                    Televizyon tarihine yön veren, derinlikli karakter gelişimlerine ve sinema kalitesinde üstün prodüksiyonlara sahip efsanevi seriler.
                  </p>
                </div>

                <div className="mb-8 max-w-2xl">
                  <div className="relative group">
                    <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-zinc-500 group-focus-within:text-rose-400 transition-colors" />
                    <input type="text" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Dizi ara... (örn. Breaking Bad, Dark)" className="w-full bg-white/[0.04] border border-white/10 rounded-2xl pl-12 pr-11 py-3.5 text-sm text-white placeholder-zinc-500 outline-none transition-all focus:border-rose-500/50 focus:bg-white/[0.06] focus:shadow-[0_0_18px_rgba(225,29,72,0.12)]" />
                    {searchQuery && (<button onClick={() => setSearchQuery("")} className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-white transition-colors text-lg leading-none" aria-label="Aramayı temizle">×</button>)}
                  </div>
                </div>

                {filteredShows.length > 0 ? (
                  <div data-sali-responsive-grid="shows" className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-6">
                    <MediaGrid
                      items={filteredShows}
                      columns={gridColumnCount}
                      focusedIndex={focusedRowIndex * gridColumnCount + focusedColIndex}
                      onSelectMedia={handleSelectMedia}
                    />
                  </div>
                ) : (
                  <div className="text-center py-20 bg-white/5 border border-white/5 rounded-3xl p-8 max-w-md mx-auto">
                    <p className="text-white/40 text-sm font-sans">
                      Aradığınız kriterlere uygun TV dizisi bulunamadı.
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* 4. ALL-TIME DIRECTORS · KONTAKT BASKI */}
            {activeTab === "directors" && (
              <DirectorContactSheet
                directors={visibleDirectors}
                allDirectors={ALL_TIME_DIRECTORS}
                filteredCount={filteredDirectors.length}
                columns={gridColumnCount}
                focusedIndex={focusedRowIndex * gridColumnCount + focusedColIndex}
                searchQuery={searchQuery}
                onSearchChange={setSearchQuery}
                onSelect={handleSelectDirector}
              >
                {directorRenderLimit < filteredDirectors.length && (
                  <div
                    ref={directorArchiveSentinelRef}
                    aria-hidden="true"
                    className="h-20 w-full"
                  />
                )}
              </DirectorContactSheet>
            )}

            {/* 5. COLLECTIONS GRID VIEW */}
            {activeTab === "collections" && (
              <section className="fse-surface fse-archive" aria-label="Film Serileri Arşivi">
                <header className="fse-header">
                  <h1 className="fse-heading">Film Serileri</h1>
                  <span className="fse-count">{seriesCounts.all} seri</span>
                </header>
                <div className="fse-archive-tools">
                  <SeriesFilters value={seriesFilter} counts={seriesCounts} onChange={changeSeriesFilter} />
                  <div className="fse-search">
                    <Search size={16} aria-hidden="true" />
                    <input type="text" value={searchQuery} aria-label="Seri ara" placeholder="Seri ara…"
                      onChange={e => setSearchQuery(e.target.value)} />
                    {searchQuery && <button type="button" data-film-series-controls="true" onClick={() => setSearchQuery("")}
                      aria-label="Aramayı temizle">×</button>}
                  </div>
                </div>
                {searchQuery && <p className="mb-3 text-sm text-zinc-400" role="status">{filteredCollections.length} sonuç bulundu</p>}
                <div data-sali-responsive-grid="collections" className="fse-archive-grid">
                  {!filteredCollections.length && <p role="status" className="fse-empty">{searchQuery ? "Aramana uygun seri bulunamadı." : seriesEmptyMessage(seriesFilter)}</p>}
                  {filteredCollections.map((collection, index) => {
                    const selected = !isSidebarFocused && focusedRowIndex * gridColumnCount + focusedColIndex === index;
                    return (
                      <SeriesEmblemCard key={collection.id} collection={collection} progress={seriesProgress[collection.id]}
                        index={index} selected={selected} id={selected ? "is-focused-card" : undefined}
                        onFocus={() => {
                          setFocusedRowIndex(Math.floor(index / gridColumnCount));
                          setFocusedColIndex(index % gridColumnCount);
                          setIsSidebarFocused(false);
                        }}
                        onSelect={() => handleSelectCollection(collection.id)} />
                    );
                  })}
                </div>
              </section>
            )}

            {activeTab === "device" && <PersonalMediaScreen />}
            {/* 5. WATCHLIST VIEW */}
            {activeTab === "watchlist" && (
              <div className="max-w-7xl mx-auto px-8 md:pl-36 md:pr-16 pt-8">
                <div className="relative overflow-hidden rounded-3xl border border-white/5 bg-gradient-to-b from-zinc-950/40 via-zinc-950/20 to-transparent p-10 md:p-14 mb-10 flex flex-col gap-3 shadow-2xl">
                  {/* Spotlight ambient background */}
                  <div className="absolute top-0 right-0 w-[500px] h-[500px] bg-gradient-to-br from-white/8 via-transparent to-transparent rounded-full blur-[120px] pointer-events-none -mr-40 -mt-40"></div>
                  <div className="flex items-center gap-2 text-white/70 font-extrabold tracking-widest text-[10px] md:text-xs">
                    <Heart size={14} className="text-white/70 animate-pulse" />
                    <span className="uppercase">KİŞİSEL KÜRATÖRLÜK • İZLEME LİSTESİ</span>
                  </div>
                  <h1 className="text-white font-sans text-4xl md:text-5xl font-black tracking-tighter leading-none max-w-2xl">
                    Kişisel İzleme Listeniz
                  </h1>
                  <p className="text-zinc-400 text-sm md:text-base leading-relaxed max-w-2xl mt-2">
                    Sali Cinema arşivinden keşfederken beğendiğiniz ve dilediğiniz zaman hızlıca erişmek için kaydettiğiniz seçkin başyapıtlar listesi.
                  </p>
                </div>

                {watchlistedMedia.length > 0 ? (
                  <div data-sali-responsive-grid="watchlist" className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-6">
                    {watchlistedMedia.map((media, idx) => (
                      <MediaCard
                        key={media.id}
                        media={media}
                        isFocused={focusedRowIndex * gridColumnCount + focusedColIndex === idx}
                        id={focusedRowIndex * gridColumnCount + focusedColIndex === idx ? "is-focused-card" : undefined}
                        onClick={() => handleSelectMedia(media)}
                      />
                    ))}
                  </div>
                ) : (
                  <motion.div 
                    initial={{ opacity: 0, y: 15 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="text-center py-20 bg-white/5 border border-white/5 rounded-3xl p-8 max-w-md mx-auto flex flex-col items-center justify-center gap-4"
                  >
                    <div className="w-12 h-12 rounded-full bg-white/5 border border-white/10 flex items-center justify-center text-white/40 mb-2">
                      <Bookmark size={20} />
                    </div>
                    <div>
                      <h4 className="text-white font-sans font-bold text-sm tracking-wide">Küratörlüğünüz Henüz Boş</h4>
                      <p className="text-white/50 font-sans text-xs mt-1.5 leading-relaxed">
                        Sali Cinema arşivini keşfederken filmleri veya dizileri kartların üzerindeki <strong>'W' tuşuna</strong> basarak veya detaylar sayfasından listenize ekleyebilirsiniz.
                      </p>
                    </div>
                  </motion.div>
                )}
              </div>
            )}

          </div>
        )}

      </main>

      {/* Sali Cinema Footer Bar */}
      {!selectedCollectionId && <footer className="relative z-30 w-full border-t border-white/5 bg-black/40 py-8">
        <div className="max-w-7xl mx-auto px-8 md:pl-36 md:pr-16 flex flex-col md:flex-row items-center justify-between gap-4 text-[10px] text-white/35 font-sans">
          
          <div className="flex items-center gap-4">
            <span className="font-bold tracking-widest text-white/50">SALI CINEMA © 2026</span>
            <div className="w-1 h-1 bg-white/10 rounded-full"></div>
            <span>Premium Ev Sineması Arabirimi</span>
          </div>

          <div className="flex items-center gap-6">
            <div className="flex items-center gap-1">
              <Globe size={12} className="text-white/20" />
              <span>Lokalizasyon: Türkçe (TR)</span>
            </div>
            <div className="flex items-center gap-1.5">
              <Volume2 size={12} className="text-white/20" />
              <span>Surround Atmos Dolby 7.1</span>
            </div>
          </div>

        </div>
      </footer>}

      </div> {/* Close launcher-scroll-viewport */}

      </div> {/* Close Main Content Screen Area wrapper */}

      {/* Slide-in / Popup Cinematic Details Modal */}
      <AnimatePresence>
        {selectedMedia && (
          <LivingInfoView
            key={selectedMediaDirectPlay ? `direct-${selectedMedia.id}` : undefined}
            media={selectedMedia}
            startInPlayback={selectedMediaDirectPlay}
            isWatchlisted={watchlistIds.includes(selectedMedia.id)}
            onToggleWatchlist={() => handleToggleWatchlist(selectedMedia.id)}
            onClose={() => {
              if (realDebridResolveJob?.status === "resolving") return;
              setSelectedMedia(null);
            }}
            onOpenPlayer={(source) => {
              void loadEmbyPlayerView();
              React.startTransition(() => setPlayerSource({
                ...source,
                resumeSeconds: getSharedResumeSeconds(source)
              }));
            }}
            onResolveRealDebrid={resolveRealDebridFromApp}
            isExternalPlayerOpen={Boolean(playerSource)}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {realDebridResolveJob && (
          <motion.div
            className="fixed bottom-6 left-1/2 z-[1600] flex w-[min(92vw,34rem)] -translate-x-1/2 items-center justify-between gap-4 rounded-2xl border border-white/12 bg-black/85 px-5 py-4 text-white shadow-[0_24px_90px_rgba(0,0,0,0.72)] backdrop-blur-2xl"
            initial={{ opacity: 0, y: 18, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.98 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="min-w-0">
              <div className="text-[10px] font-black uppercase tracking-[0.22em] text-emerald-300/75">
                {realDebridResolveJob.debridProvider === "alldebrid" ? "AllDebrid" : "Real-Debrid"}
              </div>
              <div className="mt-1 truncate text-sm font-black text-white">
                {realDebridResolveJob.status === "resolving"
                  ? `${realDebridResolveJob.title} çözülüyor...`
                  : realDebridResolveJob.error}
              </div>
            </div>

            {realDebridResolveJob.status === "resolving" ? (
              <Loader2 size={22} className="shrink-0 animate-spin text-emerald-300" />
            ) : (
              <button
                type="button"
                onClick={() => setRealDebridResolveJob(null)}
                className="shrink-0 rounded-full border border-white/10 bg-white/8 px-4 py-2 text-[11px] font-black uppercase tracking-[0.14em] text-white/80 transition hover:bg-white/14"
              >
                Kapat
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {playerSource && (
          <EmbyPlayer
            source={playerSource}
            onClose={() => setPlayerSource(null)}
          />
        )}
      </AnimatePresence>

      <DevicePairingPanel open={isPairingOpen} onClose={() => setIsPairingOpen(false)} />

      {/* Keyboard Control Overlay Guide */}
      <KeyboardNavigationGuide />

    </div>
  );
}
