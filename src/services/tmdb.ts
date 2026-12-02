/**
 * TMDb integration for Sali Cinema.
 * Uses VITE_TMDB_TOKEN from .env.local as a Bearer read token.
 */

import { Media, Collection } from "../types";
import { fetchTmdbJson } from "./tmdbTransport";

const TMDB_IMAGE_BASE = "https://image.tmdb.org/t/p";
const TOKEN = import.meta.env.VITE_TMDB_TOKEN as string | undefined;

interface TmdbMovieListItem {
  id: number;
  title: string;
  original_title?: string;
  overview?: string;
  release_date?: string;
  vote_average?: number;
  vote_count?: number;
  adult?: boolean;
  original_language?: string;
  backdrop_path?: string | null;
  poster_path?: string | null;
  genre_ids?: number[];
  popularity?: number;
}

interface TmdbTvListItem {
  id: number;
  name: string;
  original_name?: string;
  overview?: string;
  first_air_date?: string;
  vote_average?: number;
  vote_count?: number;
  adult?: boolean;
  original_language?: string;
  backdrop_path?: string | null;
  poster_path?: string | null;
  genre_ids?: number[];
  popularity?: number;
}

interface TmdbCompany {
  id: number;
  name: string;
  logo_path?: string | null;
}

interface TmdbMovieDetails extends TmdbMovieListItem {
  runtime?: number | null;
  genres?: { id: number; name: string }[];
  production_companies?: TmdbCompany[];
  release_dates?: {
    results?: Array<{
      iso_3166_1: string;
      release_dates: Array<{ certification?: string; type?: number }>;
    }>;
  };
  images?: {
    logos?: Array<{ file_path: string; iso_639_1: string | null }>;
  };
}

interface TmdbTvDetails extends TmdbTvListItem {
  episode_run_time?: number[];
  genres?: { id: number; name: string }[];
  networks?: TmdbCompany[];
  production_companies?: TmdbCompany[];
  number_of_seasons?: number;
  number_of_episodes?: number;
  status?: string;
  content_ratings?: {
    results?: Array<{
      iso_3166_1: string;
      rating?: string;
    }>;
  };
  images?: {
    logos?: Array<{ file_path: string; iso_639_1: string | null }>;
  };
}

interface TmdbCollectionListItem {
  id: number;
  name: string;
  original_name?: string;
  overview?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
}

interface TmdbCollectionSearchResponse {
  page: number;
  results: TmdbCollectionListItem[];
  total_pages: number;
  total_results: number;
}

interface TmdbCollectionPart extends TmdbMovieListItem {
  media_type?: "movie";
}

interface TmdbMultiSearchItem extends Partial<TmdbMovieListItem>, Partial<TmdbTvListItem> {
  media_type: "movie" | "tv" | "person";
  name?: string;
  title?: string;
  original_name?: string;
  original_title?: string;
  first_air_date?: string;
  release_date?: string;
}

interface TmdbMultiSearchResponse {
  page: number;
  results: TmdbMultiSearchItem[];
  total_pages: number;
  total_results: number;
}

interface TmdbPersonMovieCredit extends TmdbMovieListItem {
  department?: string;
  job?: string;
}

interface TmdbPersonMovieCreditsResponse {
  crew?: TmdbPersonMovieCredit[];
}

const DIRECTOR_MOVIE_CREDIT_EXCLUSIONS: Record<number, number[]> = {
  // TMDb currently attributes the Safdie brothers' Uncut Gems to Martin Scorsese.
  1032: [473033],
  // Keep Hitchcock's canonical feature filmography: no revue anthology or German remake.
  2636: [75793, 97867],
  // Re-edits, additional-footage assignments and Godfather compilation cuts are not new Coppola features.
  1776: [72838, 989207, 152417, 364150, 970689],
  // Television films/anthologies and Poltergeist, which was directed by Tobe Hooper.
  488: [391069, 85483, 110747, 609, 576510],
  // Television theatre productions that are separate from Bergman's narrative feature filmography.
  6648: [382965, 370005, 295965, 268240, 387373, 47124, 511914, 208639, 107975, 305354],
  // Unfinished material assembled after Welles' lifetime and a stage-production film fragment.
  40: [31987, 193315],
  // TV pilot, deleted-scene compilations and a short contribution inside an anthology.
  5602: [452522, 24007, 36108, 284457],
  // Grindhouse duplicates Death Proof; The Whole Bloody Affair is a recut of Kill Bill Vol. 1 and 2.
  138: [285923, 414419]
};

// A small number of historically recognized features run just below the usual 60-minute boundary.
const DIRECTOR_SHORT_FEATURE_EXCEPTIONS = new Set<number>([
  36916, // Akira Kurosawa — The Men Who Tread on the Tiger's Tail (59 min)
  84636  // Orson Welles — The Immortal Story (58 min)
]);

const genreFallback: Record<number, string> = {
  28: "Aksiyon",
  12: "Macera",
  16: "Animasyon",
  18: "Dram",
  27: "Korku",
  35: "Komedi",
  53: "Gerilim",
  80: "Suç",
  878: "Bilim Kurgu",
  14: "Fantastik",
  9648: "Gizem",
  10749: "Romantik",
  10751: "Aile",
  10752: "Savaş",
  36: "Tarih",
  10402: "Müzik",
  99: "Belgesel"
};

const studioIdMap: Record<number, string> = {
  12: "new_line_cinema",
  2: "disney",
  3: "pixar",
  4: "paramount",
  5: "columbia",
  25: "20th_century",
  33: "universal",
  34: "sony",
  174: "warner_bros",
  420: "marvel_studios",
  923: "legendary",
  1632: "lionsgate",
  521: "dreamworks",
  41077: "dc_studios",
  1024: "amazon_mgm",
  49: "hbo",
  213: "netflix",
  2041: "a24",
  2552: "apple_tv",
  2739: "disney_plus",
  453: "hulu",
  318: "starz",
  67: "showtime",
  4330: "paramount_plus"
};

const studioNameMap: Record<string, string> = {
  "New Line Cinema": "new_line_cinema",
  "New Line Productions": "new_line_cinema",
  "Walt Disney Pictures": "disney",
  "Pixar": "pixar",
  "Pixar Animation Studios": "pixar",
  "Paramount": "paramount",
  "Paramount Pictures": "paramount",
  "Columbia Pictures": "columbia",
  "Universal Pictures": "universal",
  "Warner Bros. Pictures": "warner_bros",
  "Warner Bros. Entertainment": "warner_bros",
  "Marvel Studios": "marvel_studios",
  "Legendary Pictures": "legendary",
  "Legendary Entertainment": "legendary",
  "Lionsgate": "lionsgate",
  "Lionsgate Films": "lionsgate",
  "DreamWorks Animation": "dreamworks",
  "DC Studios": "dc_studios",
  "DC Entertainment": "dc_studios",
  "A24": "a24",
  "Netflix": "netflix",
  "HBO": "hbo",
  "Amazon MGM Studios": "amazon_mgm",
  "Metro-Goldwyn-Mayer": "amazon_mgm",
  "Tea Shop Productions": "tea_shop_productions",
  "TeaShop Productions": "tea_shop_productions",
  "Tea Shop": "tea_shop_productions",
  "Apple TV+": "apple_tv",
  "Disney+": "disney_plus",
  "Hulu": "hulu",
  "Prime Video": "amazon_mgm",
  "Amazon Prime Video": "amazon_mgm",
  "Paramount+": "paramount_plus",
  "Showtime": "showtime",
  "Starz": "starz"
};

export function tmdbImage(path?: string | null, size: "w300" | "w500" | "w780" | "w1280" | "original" = "w780") {
  return path ? `${TMDB_IMAGE_BASE}/${size}${path}` : "";
}

async function tmdbFetch<T>(path: string, signal?: AbortSignal): Promise<T> {
  return fetchTmdbJson<T>(path, TOKEN || "", { signal });
}

function formatRuntime(minutes?: number | null) {
  if (!minutes || minutes <= 0) return "";
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (!hours) return `${mins}dk`;
  return `${hours}s ${mins}dk`;
}

function getYear(releaseDate?: string) {
  if (!releaseDate) return new Date().getFullYear();
  const year = Number(releaseDate.slice(0, 4));
  return Number.isFinite(year) ? year : new Date().getFullYear();
}

function pickCertification(details: TmdbMovieDetails) {
  const countries = details.release_dates?.results ?? [];
  const preferred = countries.find(c => c.iso_3166_1 === "TR") || countries.find(c => c.iso_3166_1 === "US");
  const releases = preferred?.release_dates ?? [];
  return releases.find(r => r.certification)?.certification || "16+";
}

function pickLogo(details: TmdbMovieDetails, preferredLanguage?: string) {
  const logos = details.images?.logos ?? [];
  const preferred =
    (preferredLanguage ? logos.find(l => l.iso_639_1 === preferredLanguage) : undefined) ||
    logos.find(l => l.iso_639_1 === "en") ||
    logos.find(l => l.iso_639_1 === null) ||
    logos.find(l => l.iso_639_1 === "tr") ||
    logos[0];
  return tmdbImage(preferred?.file_path, "w500");
}

function pickStudio(details: TmdbMovieDetails) {
  const companies = details.production_companies ?? [];
  const withLogo = companies.find(c => c.logo_path) || companies[0];
  const mapped = companies.find(c => studioIdMap[c.id] || studioNameMap[c.name]) || withLogo;
  const studioId = mapped ? (studioIdMap[mapped.id] || studioNameMap[mapped.name] || `tmdb_studio_${mapped.id}`) : "unknown_studio";
  return {
    studio: studioId,
    studioName: mapped?.name || withLogo?.name || "Studio",
    studioLogoUrl: tmdbImage(withLogo?.logo_path, "w300")
  };
}

function fallbackText(value: string | undefined, fallback: string) {
  const clean = value?.trim();
  return clean && clean.length > 0 ? clean : fallback;
}

function originalMovieTitle(item: TmdbMovieListItem, details?: TmdbMovieDetails) {
  return fallbackText(details?.original_title || item.original_title, details?.title || item.title || "Film");
}

function originalShowTitle(item: TmdbTvListItem, details?: TmdbTvDetails) {
  return fallbackText(details?.original_name || item.original_name, details?.name || item.name || "Dizi");
}

function imageLanguageParam(originalLanguage?: string) {
  const languages = [originalLanguage, "en", "null", "tr"]
    .filter(Boolean)
    .filter((value, index, list) => list.indexOf(value) === index);
  return languages.join(",");
}

function toMedia(item: TmdbMovieListItem, details?: TmdbMovieDetails): Media {
  const source = details ?? item;
  const studio = details ? pickStudio(details) : { studio: "unknown_studio", studioName: "Studio", studioLogoUrl: "" };
  const rating = Number((source.vote_average ?? 0).toFixed(1));
  const genres = details?.genres?.map(g => g.name) ?? item.genre_ids?.map(id => genreFallback[id]).filter(Boolean) ?? [];
  const releaseDate = source.release_date || item.release_date || "";

  return {
    id: `tmdb-movie-${item.id}`,
    tmdbId: item.id,
    title: originalMovieTitle(item, details),
    originalTitle: originalMovieTitle(item, details),
    localizedTitle: details?.title || item.title,
    searchTitles: [...new Set([item.title, details?.title, item.original_title, details?.original_title].filter((title): title is string => Boolean(title)))],
    type: "movie",
    year: getYear(releaseDate),
    releaseDate,
    genres,
    rating: rating || 0,
    tmdbRating: rating || 0,
    // IMDb and critic scores must come from their own licensed sources.
    // Never manufacture them from the TMDb vote average.
    imdbRating: undefined,
    criticRating: undefined,
    runtime: formatRuntime(details?.runtime) || "2s 00dk",
    certification: details ? pickCertification(details) : "16+",
    mediaSource: "WEB",
    overview: fallbackText(source.overview, "Bu film için Türkçe açıklama henüz bulunamadı."),
    backdropUrl: tmdbImage(source.backdrop_path, "w1280") || tmdbImage(source.poster_path, "w780"),
    cardBackdropUrl: tmdbImage(source.backdrop_path, "w1280") || tmdbImage(source.poster_path, "w780"),
    heroBackdropUrl: tmdbImage(source.backdrop_path, "original") || tmdbImage(source.backdrop_path, "w1280") || tmdbImage(source.poster_path, "w780"),
    posterUrl: tmdbImage(source.poster_path, "w780") || tmdbImage(source.backdrop_path, "w780"),
    clearLogoUrl: details ? pickLogo(details, source.original_language || item.original_language) : "",
    studio: studio.studio,
    studioName: studio.studioName,
    studioLogoUrl: studio.studioLogoUrl,
    popularityScore: Math.round(source.popularity ?? 0),
    isPopular: true,
    isFeatured: true
  };
}


function pickTvCertification(details: TmdbTvDetails) {
  const countries = details.content_ratings?.results ?? [];
  const preferred = countries.find(c => c.iso_3166_1 === "TR") || countries.find(c => c.iso_3166_1 === "US");
  return preferred?.rating || "TV-14";
}

function pickTvStudio(details: TmdbTvDetails) {
  const networks = details.networks ?? [];
  const companies = details.production_companies ?? [];
  const allSources = [...networks, ...companies];
  const withLogo = allSources.find(c => c.logo_path) || allSources[0];
  const mapped = allSources.find(c => studioIdMap[c.id] || studioNameMap[c.name]) || withLogo;
  const studioId = mapped ? (studioIdMap[mapped.id] || studioNameMap[mapped.name] || `tmdb_studio_${mapped.id}`) : "unknown_studio";

  return {
    studio: studioId,
    studioName: mapped?.name || withLogo?.name || "Studio",
    studioLogoUrl: tmdbImage(withLogo?.logo_path, "w300")
  };
}

function formatSeasonCount(details?: TmdbTvDetails) {
  const count = details?.number_of_seasons ?? 0;
  if (count > 0) return `${count} Sezon`;

  const episodeRuntime = details?.episode_run_time?.find(value => value > 0);
  return episodeRuntime ? `${episodeRuntime}dk Bölüm` : "Dizi";
}

function toShowMedia(item: TmdbTvListItem, details?: TmdbTvDetails): Media {
  const source = details ?? item;
  const studio = details ? pickTvStudio(details) : { studio: "unknown_studio", studioName: "Studio", studioLogoUrl: "" };
  const rating = Number((source.vote_average ?? 0).toFixed(1));
  const genres = details?.genres?.map(g => g.name) ?? item.genre_ids?.map(id => genreFallback[id]).filter(Boolean) ?? [];
  const firstAirDate = source.first_air_date || item.first_air_date || "";

  return {
    id: `tmdb-tv-${item.id}`,
    tmdbId: item.id,
    title: originalShowTitle(item, details),
    originalTitle: originalShowTitle(item, details),
    localizedTitle: details?.name || item.name,
    searchTitles: [...new Set([item.name, details?.name, item.original_name, details?.original_name].filter((title): title is string => Boolean(title)))],
    type: "show",
    year: getYear(firstAirDate),
    releaseDate: firstAirDate,
    genres,
    rating: rating || 0,
    tmdbRating: rating || 0,
    imdbRating: undefined,
    criticRating: undefined,
    runtime: formatSeasonCount(details),
    certification: details ? pickTvCertification(details) : "TV-14",
    mediaSource: "WEB",
    overview: fallbackText(source.overview, "Bu dizi için Türkçe açıklama henüz bulunamadı."),
    backdropUrl: tmdbImage(source.backdrop_path, "w1280") || tmdbImage(source.poster_path, "w780"),
    cardBackdropUrl: tmdbImage(source.backdrop_path, "w1280") || tmdbImage(source.poster_path, "w780"),
    heroBackdropUrl: tmdbImage(source.backdrop_path, "original") || tmdbImage(source.backdrop_path, "w1280") || tmdbImage(source.poster_path, "w780"),
    posterUrl: tmdbImage(source.poster_path, "w780") || tmdbImage(source.backdrop_path, "w780"),
    clearLogoUrl: details ? pickLogo(details as unknown as TmdbMovieDetails, source.original_language || item.original_language) : "",
    studio: studio.studio,
    studioName: studio.studioName,
    studioLogoUrl: studio.studioLogoUrl,
    popularityScore: Math.round(source.popularity ?? 0),
    isPopular: true,
    isFeatured: true
  };
}

function tmdbToday() {
  return new Date().toISOString().slice(0, 10);
}

function tmdbCurrentShelfStartDate() {
  const year = new Date().getFullYear();
  // Güncel raf: içinde bulunulan yıl + bir önceki yıl.
  // Eski katalog filmlerinin (1992 Damage gibi) Güncel Popüler Film rafına düşmesini engeller.
  return `${year - 1}-01-01`;
}

function isCurrentReleaseWindow(releaseDate?: string) {
  if (!releaseDate) return false;
  const year = Number(releaseDate.slice(0, 4));
  if (!Number.isFinite(year)) return false;
  const currentYear = new Date().getFullYear();
  return year >= currentYear - 1 && year <= currentYear;
}

function uniqueById<T extends { id: number }>(items: T[]) {
  const seen = new Set<number>();
  return items.filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}

function hasUsableTurkishText(value?: string) {
  const clean = value?.trim() ?? "";
  return clean.length >= 24;
}

function hasReadableTitle(value?: string) {
  const clean = value?.trim() ?? "";
  // Latin + Turkish characters. This blocks rows from being dominated by non-Latin script titles.
  return /[A-Za-zÇĞİÖŞÜçğıöşü]/.test(clean);
}

function isPremiumMovieCandidate(item: TmdbMovieListItem) {
  const voteCount = item.vote_count ?? 0;
  const voteAverage = item.vote_average ?? 0;
  const originalLanguage = item.original_language ?? "";

  return (
    !item.adult &&
    Boolean(item.backdrop_path) &&
    Boolean(item.poster_path) &&
    hasReadableTitle(item.title || item.original_title) &&
    hasUsableTurkishText(item.overview) &&
    isCurrentReleaseWindow(item.release_date) &&
    voteCount >= 20 &&
    voteAverage >= 5 &&
    (item.popularity ?? 0) >= 8 &&
    ["en", "tr"].includes(originalLanguage)
  );
}

async function fetchDiscoverMoviePage(originalLanguage: "en" | "tr", page: number) {
  const today = tmdbToday();
  const startDate = tmdbCurrentShelfStartDate();
  return tmdbFetch<{ results: TmdbMovieListItem[] }>(
    `/discover/movie?language=tr-TR&region=TR&include_adult=false&include_video=false&sort_by=popularity.desc&vote_count.gte=20&vote_average.gte=5&primary_release_date.gte=${startDate}&primary_release_date.lte=${today}&with_original_language=${originalLanguage}&page=${page}`
  );
}

async function fetchCuratedMovieCandidates(limit: number) {
  const collected: TmdbMovieListItem[] = [];

  // English-language popular cinema first. This keeps the home shelf from looking like a random raw TMDb dump.
  for (const language of ["en", "tr"] as const) {
    for (let page = 1; page <= 4; page += 1) {
      const list = await fetchDiscoverMoviePage(language, page);
      collected.push(...list.results);

      const usableCount = uniqueById(collected).filter(isPremiumMovieCandidate).length;
      if (usableCount >= limit + 4) break;
    }

    const usableCount = uniqueById(collected).filter(isPremiumMovieCandidate).length;
    if (usableCount >= limit + 4) break;
  }

  return uniqueById(collected)
    .filter(isPremiumMovieCandidate)
    .sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0));
}

export async function fetchPopularMoviesFromTmdb(limit = 12): Promise<Media[]> {
  let movies = (await fetchCuratedMovieCandidates(limit)).slice(0, limit);

  // Safety fallback: if the quality-filtered discover shelf is unexpectedly short, use popular but still filter hard.
  if (movies.length < Math.min(6, limit)) {
    const popular = await tmdbFetch<{ results: TmdbMovieListItem[] }>(
      "/movie/popular?language=tr-TR&page=1&region=TR"
    );

    movies = uniqueById([...movies, ...popular.results])
      .filter(isPremiumMovieCandidate)
      .slice(0, limit);
  }

  const detailed = await Promise.allSettled(
    movies.map(async (movie) => {
      const details = await tmdbFetch<TmdbMovieDetails>(
        `/movie/${movie.id}?language=tr-TR&append_to_response=release_dates,images&include_image_language=${imageLanguageParam(movie.original_language)}`
      );
      return toMedia(movie, details);
    })
  );

  return detailed
    .map((result, idx) => {
      if (result.status === "fulfilled") return result.value;
      return toMedia(movies[idx]);
    })
    .filter((media) => Boolean(media.backdropUrl) && Boolean(media.posterUrl) && media.overview.length >= 24);
}


function isPremiumTvCandidate(item: TmdbTvListItem) {
  const voteCount = item.vote_count ?? 0;
  const voteAverage = item.vote_average ?? 0;
  const originalLanguage = item.original_language ?? "";

  return (
    !item.adult &&
    Boolean(item.backdrop_path) &&
    Boolean(item.poster_path) &&
    hasReadableTitle(item.name || item.original_name) &&
    hasUsableTurkishText(item.overview) &&
    voteCount >= 30 &&
    voteAverage >= 5.5 &&
    (item.popularity ?? 0) >= 8 &&
    ["en", "tr"].includes(originalLanguage)
  );
}

async function fetchPopularTvPage(page: number) {
  return tmdbFetch<{ results: TmdbTvListItem[] }>(
    `/tv/popular?language=tr-TR&page=${page}&region=TR`
  );
}

async function fetchTrendingTvPage(page: number) {
  return tmdbFetch<{ results: TmdbTvListItem[] }>(
    `/trending/tv/week?language=tr-TR&page=${page}`
  );
}

async function fetchCuratedTvCandidates(limit: number) {
  const collected: TmdbTvListItem[] = [];

  for (let page = 1; page <= 3; page += 1) {
    const trending = await fetchTrendingTvPage(page);
    collected.push(...trending.results);
    const usableCount = uniqueById(collected).filter(isPremiumTvCandidate).length;
    if (usableCount >= limit + 4) break;
  }

  if (uniqueById(collected).filter(isPremiumTvCandidate).length < limit + 4) {
    for (let page = 1; page <= 3; page += 1) {
      const popular = await fetchPopularTvPage(page);
      collected.push(...popular.results);
      const usableCount = uniqueById(collected).filter(isPremiumTvCandidate).length;
      if (usableCount >= limit + 4) break;
    }
  }

  return uniqueById(collected)
    .filter(isPremiumTvCandidate)
    .sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0));
}

export async function fetchPopularShowsFromTmdb(limit = 8): Promise<Media[]> {
  const shows = (await fetchCuratedTvCandidates(limit)).slice(0, limit);

  const detailed = await Promise.allSettled(
    shows.map(async (show) => {
      const details = await tmdbFetch<TmdbTvDetails>(
        `/tv/${show.id}?language=tr-TR&append_to_response=content_ratings,images&include_image_language=${imageLanguageParam(show.original_language)}`
      );
      return toShowMedia(show, details);
    })
  );

  return detailed
    .map((result, idx) => {
      if (result.status === "fulfilled") return result.value;
      return toShowMedia(shows[idx]);
    })
    .filter((media) => Boolean(media.backdropUrl) && Boolean(media.posterUrl) && media.overview.length >= 24);
}

export async function fetchDirectorMoviesFromTmdb(personId: number, directorName: string): Promise<Media[]> {
  const credits = await tmdbFetch<TmdbPersonMovieCreditsResponse>(
    `/person/${personId}/movie_credits?language=tr-TR`
  );

  const excludedMovieIds = DIRECTOR_MOVIE_CREDIT_EXCLUSIONS[personId] ?? [];
  const candidates = uniqueById(
    (credits.crew ?? []).filter((credit) => (
      credit.job === "Director" &&
      !credit.adult &&
      !excludedMovieIds.includes(credit.id) &&
      Boolean(credit.title || credit.original_title) &&
      Boolean(credit.release_date) &&
      (credit.release_date || "") <= tmdbToday() &&
      Boolean(credit.poster_path || credit.backdrop_path)
    ))
  ).sort((a, b) => {
      const dateComparison = (a.release_date || "9999-12-31").localeCompare(b.release_date || "9999-12-31");
      if (dateComparison !== 0) return dateComparison;
      return (a.original_title || a.title).localeCompare(b.original_title || b.title, "tr");
    });

  const detailedMovies: TmdbMovieDetails[] = [];
  const batchSize = 8;

  for (let start = 0; start < candidates.length; start += batchSize) {
    const batch = candidates.slice(start, start + batchSize);
    const settled = await Promise.allSettled(
      batch.map((movie) => tmdbFetch<TmdbMovieDetails>(`/movie/${movie.id}?language=tr-TR`))
    );

    settled.forEach((result) => {
      if (result.status !== "fulfilled") return;

      const details = result.value;
      const runtime = details.runtime ?? 0;
      const hasFeatureRuntime = runtime >= 60 || DIRECTOR_SHORT_FEATURE_EXCEPTIONS.has(details.id);
      const hasGenres = (details.genres?.length ?? 0) > 0;
      const genreIds = details.genres?.map((genre) => genre.id) ?? [];
      const isDocumentary = genreIds.includes(99);
      const isMusicOnly = genreIds.length > 0 && genreIds.every((genreId) => genreId === 10402);
      const hasDescription = (details.overview?.trim().length ?? 0) >= 24;
      const hasAudienceData = (details.vote_count ?? 0) >= 50;
      const hasMinimumAudienceData = (details.vote_count ?? 0) >= 5;

      if (
        !hasFeatureRuntime ||
        !hasGenres ||
        isDocumentary ||
        isMusicOnly ||
        !hasMinimumAudienceData ||
        (!hasDescription && !hasAudienceData)
      ) return;
      detailedMovies.push(details);
    });
  }

  return detailedMovies
    .sort((a, b) => {
      const dateComparison = (a.release_date || "9999-12-31").localeCompare(b.release_date || "9999-12-31");
      if (dateComparison !== 0) return dateComparison;
      return (a.original_title || a.title).localeCompare(b.original_title || b.title, "tr");
    })
    .map((movie) => ({
      ...toMedia(movie, movie),
      director: directorName
    }));
}


function isSearchableMovie(item: TmdbMultiSearchItem): item is TmdbMultiSearchItem & TmdbMovieListItem {
  return (
    item.media_type === "movie" &&
    !item.adult &&
    Boolean(item.id) &&
    Boolean(item.title || item.original_title) &&
    Boolean(item.poster_path) &&
    hasReadableTitle(item.title || item.original_title)
  );
}

function isSearchableTv(item: TmdbMultiSearchItem): item is TmdbMultiSearchItem & TmdbTvListItem {
  return (
    item.media_type === "tv" &&
    !item.adult &&
    Boolean(item.id) &&
    Boolean(item.name || item.original_name) &&
    Boolean(item.poster_path) &&
    hasReadableTitle(item.name || item.original_name)
  );
}

function normalizeSearchValue(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    // Turkish dotless ı does not decompose with NFD. Fold the full Turkish
    // alphabet so keyboard layouts without Turkish characters still match
    // localized titles ("Baslangic" -> "Başlangıç").
    .replace(/[ıiİ]/g, "i")
    .replace(/ç/g, "c")
    .replace(/ğ/g, "g")
    .replace(/ö/g, "o")
    .replace(/ş/g, "s")
    .replace(/ü/g, "u")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9 ]/gi, " ")
    .replace(/\b(the|a|an)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function searchTitleValueScore(value: string | undefined, cleanQuery: string) {
  const query = normalizeSearchValue(cleanQuery);
  const title = normalizeSearchValue(value || "");

  if (!query || !title) return 0;
  if (title === query) return 120;
  if (title.startsWith(`${query} `)) return 100;
  if (title.includes(query)) return 82;

  const tokens = query.split(" ").filter((token) => token.length >= 2);
  const matchedTokens = tokens.filter((token) => title.includes(token)).length;
  if (tokens.length > 0 && matchedTokens === tokens.length) return 62;
  if (tokens.length > 1 && matchedTokens >= Math.ceil(tokens.length * 0.7)) return 44;

  return 0;
}

function searchTitleScore(item: TmdbMultiSearchItem, cleanQuery: string) {
  return Math.max(
    searchTitleValueScore(item.title || item.name, cleanQuery),
    searchTitleValueScore(item.original_title || item.original_name, cleanQuery)
  );
}

function withMatchedSearchTitle(media: Media, item: TmdbMultiSearchItem, cleanQuery: string): Media {
  const localizedTitle = fallbackText(
    item.media_type === "movie" ? item.title : item.name,
    media.title
  );
  const originalTitle = fallbackText(
    item.media_type === "movie" ? item.original_title : item.original_name,
    media.originalTitle || media.title
  );
  const localizedScore = searchTitleValueScore(localizedTitle, cleanQuery);
  const originalScore = searchTitleValueScore(originalTitle, cleanQuery);

  // Aramada kullanıcının gerçekten yazdığı ad görünür. Örneğin "Başlangıç"
  // araması Inception kartını bulur ama başlığı yeniden "Inception"a çevirmez.
  return {
    ...media,
    title: localizedScore > originalScore ? localizedTitle : originalTitle,
    originalTitle
  };
}

function isQualitySearchCandidate(item: TmdbMultiSearchItem, cleanQuery: string) {
  const titleScore = searchTitleScore(item, cleanQuery);
  if (titleScore === 0) return false;

  const voteCount = item.vote_count ?? 0;
  const voteAverage = item.vote_average ?? 0;
  const popularity = item.popularity ?? 0;
  const isTv = item.media_type === "tv";

  // Ad birebir eşleşiyorsa yeni/yayınlanmamış bir içeriği sırf henüz oyu yok
  // diye aramadan silme. Poster zorunluluğu üstte zaten uygulanıyor.
  if (titleScore >= 100) return true;

  // Zayıf eşleşmeler için sinyal temizliği devam eder.
  if (voteAverage <= 0 && voteCount <= 0) return false;
  if (popularity < 0.2 && voteCount < 5) return false;

  // Güçlü başlık eşleşmeleri daha az oyla kalabilir; zayıf eşleşme kanıt ister.
  const minVotes = titleScore >= 82 ? (isTv ? 2 : 5) : (isTv ? 25 : 50);
  return voteCount >= minVotes;
}

function searchResultSortScore(item: TmdbMultiSearchItem, cleanQuery: string) {
  const titleScore = searchTitleScore(item, cleanQuery);
  const voteCount = item.vote_count ?? 0;
  const voteAverage = item.vote_average ?? 0;
  const popularity = item.popularity ?? 0;
  const yearText = item.release_date || item.first_air_date || "";
  const year = Number(yearText.slice(0, 4));
  const classicBoost = Number.isFinite(year) && year < 1990 && voteCount > 1000 ? 18 : 0;

  return (
    titleScore * 100000 +
    Math.min(voteCount, 20000) * 2 +
    popularity * 18 +
    voteAverage * 35 +
    classicBoost
  );
}

/**
 * Global TMDb search for the sidebar search panel.
 *
 * Searches the full TMDb database instead of only filtering the already-loaded
 * home rows. Movies and TV shows are returned as Media objects. The title that
 * matched the query remains visible while overviews/details are Turkish.
 * Low-signal TMDb results are filtered so searches do not fill with 0.0-rated
 * posters, almost-unvoted entries, or unrelated weak matches.
 */
export async function searchMultiFromTmdb(
  query: string,
  limit = 24,
  signal?: AbortSignal
): Promise<Media[]> {
  const cleanQuery = query.trim();
  if (cleanQuery.length < 2) return [];

  const pages = await Promise.allSettled(
    ["tr-TR", "en-US"].flatMap(language => [1, 2].map((page) => tmdbFetch<TmdbMultiSearchResponse>(
      `/search/multi?language=${language}&query=${encodeURIComponent(cleanQuery)}&include_adult=false&page=${page}`,
      signal
    )))
  );

  if (!pages.some((result) => result.status === "fulfilled")) {
    const firstFailure = pages.find((result) => result.status === "rejected");
    throw firstFailure?.reason instanceof Error
      ? firstFailure.reason
      : new Error("TMDb araması şu anda yanıt vermiyor.");
  }

  const rawResults = pages.flatMap((result) => (
    result.status === "fulfilled" ? result.value.results : []
  ));

  const localizedResults = new Map<string, TmdbMultiSearchItem>();
  const searchNames = new Map<string, Set<string>>();
  for (const item of rawResults) {
    const key = `${item.media_type}-${item.id}`;
    // Turkish pages are first; retain their descriptions while selecting the
    // strongest matching display title from either language below.
    if (!localizedResults.has(key)) localizedResults.set(key, item);
    const names = searchNames.get(key) || new Set<string>();
    for (const name of [item.title, item.name, item.original_title, item.original_name]) if (name) names.add(name);
    searchNames.set(key, names);
  }

  const seen = new Set<string>();
  const candidates = rawResults
    .sort((a, b) => searchTitleScore(b, cleanQuery) - searchTitleScore(a, cleanQuery))
    .filter((item) => isSearchableMovie(item) || isSearchableTv(item))
    .filter((item) => {
      const key = `${item.media_type}-${item.id}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .filter((item) => isQualitySearchCandidate(item, cleanQuery))
    .sort((a, b) => searchResultSortScore(b, cleanQuery) - searchResultSortScore(a, cleanQuery))
    .slice(0, Math.max(limit * 2, limit));

  // Search cards only need the list payload. Waiting for 24 individual detail
  // requests made one slow TMDb response block every result. LivingInfoView
  // already fetches the selected title's full detail, seasons and credits, so
  // enrich exactly one item after selection instead of enriching the whole page.
  return candidates
    .slice(0, limit)
    .map((item) => {
      const media = isSearchableMovie(item)
        ? { ...toMedia(item), runtime: "Film" }
        : { ...toShowMedia(item as TmdbTvListItem), runtime: "Dizi" };
      const key = `${item.media_type}-${item.id}`;
      const localized = localizedResults.get(key);
      return withMatchedSearchTitle({
        ...media,
        overview: localized?.overview || media.overview,
        localizedTitle: localized?.title || localized?.name,
        searchTitles: [...(searchNames.get(key) || [])],
      }, item, cleanQuery);
    })
    .filter((media): media is Media => Boolean(media?.posterUrl || media?.backdropUrl));
}


function isRelaxedSearchableMovie(item: TmdbMultiSearchItem): item is TmdbMultiSearchItem & TmdbMovieListItem {
  return (
    item.media_type === "movie" &&
    !item.adult &&
    Boolean(item.id) &&
    Boolean(item.title || item.original_title) &&
    Boolean(item.poster_path || item.backdrop_path) &&
    hasReadableTitle(item.title || item.original_title)
  );
}

function isRelaxedSearchableTv(item: TmdbMultiSearchItem): item is TmdbMultiSearchItem & TmdbTvListItem {
  return (
    item.media_type === "tv" &&
    !item.adult &&
    Boolean(item.id) &&
    Boolean(item.name || item.original_name) &&
    Boolean(item.poster_path || item.backdrop_path) &&
    hasReadableTitle(item.name || item.original_name)
  );
}

function isRelaxedMarvelSearchCandidate(item: TmdbMultiSearchItem, cleanQuery: string) {
  const titleScore = searchTitleScore(item, cleanQuery);
  if (titleScore === 0) return false;

  const popularity = item.popularity ?? 0;
  const voteAverage = item.vote_average ?? 0;
  const voteCount = item.vote_count ?? 0;

  // Marvel chronology contains new / upcoming / Disney+ titles whose TMDb rows may
  // have low vote_count or 0.0 rating. Keep exact/strong title matches, but still
  // block totally dead weak matches.
  if (titleScore >= 82) return true;
  if (titleScore >= 62 && popularity >= 0.2) return true;
  return voteAverage > 0 && voteCount >= 1;
}

/**
 * Relaxed TMDb search for curated/manual shelves such as MCU chronology.
 * Unlike the public global search, this does not drop exact Marvel matches just
 * because they are new, unreleased, low-vote, or Disney+ specials.
 */
export async function searchMultiFromTmdbRelaxed(query: string, limit = 12): Promise<Media[]> {
  const cleanQuery = query.trim();
  if (cleanQuery.length < 2) return [];

  const pages = await Promise.allSettled(
    [1, 2].map((page) => tmdbFetch<TmdbMultiSearchResponse>(
      `/search/multi?language=tr-TR&query=${encodeURIComponent(cleanQuery)}&include_adult=false&page=${page}`
    ))
  );

  const rawResults = pages.flatMap((result) => (
    result.status === "fulfilled" ? result.value.results : []
  ));

  const seen = new Set<string>();
  const candidates = rawResults
    .filter((item) => isRelaxedSearchableMovie(item) || isRelaxedSearchableTv(item))
    .filter((item) => {
      const key = `${item.media_type}-${item.id}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .filter((item) => isRelaxedMarvelSearchCandidate(item, cleanQuery))
    .sort((a, b) => searchResultSortScore(b, cleanQuery) - searchResultSortScore(a, cleanQuery))
    .slice(0, Math.max(limit * 2, limit));

  const tasks = candidates.slice(0, limit).map((item) => {
    if (isRelaxedSearchableMovie(item)) {
      const movieItem = item as TmdbMovieListItem;
      return {
        fallback: () => toMedia(movieItem),
        load: async () => {
          const details = await tmdbFetch<TmdbMovieDetails>(
            `/movie/${movieItem.id}?language=tr-TR&append_to_response=release_dates,images&include_image_language=${imageLanguageParam(movieItem.original_language)}`
          );
          return toMedia(movieItem, details);
        }
      };
    }

    const tvItem = item as TmdbTvListItem;
    return {
      fallback: () => toShowMedia(tvItem),
      load: async () => {
        const details = await tmdbFetch<TmdbTvDetails>(
          `/tv/${tvItem.id}?language=tr-TR&append_to_response=content_ratings,images&include_image_language=${imageLanguageParam(tvItem.original_language)}`
        );
        return toShowMedia(tvItem, details);
      }
    };
  });

  const settled = await Promise.allSettled(tasks.map((task) => task.load()));

  return settled
    .map((result, idx) => {
      if (result.status === "fulfilled") return result.value;
      return tasks[idx]?.fallback();
    })
    .filter((media): media is Media => Boolean(media?.posterUrl || media?.backdropUrl));
}

const POPULAR_COLLECTION_SEARCH_TERMS = [
  "The Lord of the Rings Collection",
  "The Hobbit Collection",
  "Star Wars Collection",
  "Harry Potter Collection",
  "The Dark Knight Collection",
  "Toy Story Collection",
  "Spider-Man Collection",
  "The Amazing Spider-Man Collection",
  "Spider-Man Homecoming",
  "Spider-Man: Spider-Verse Collection",
  "Batman Collection",
  "The Godfather Collection",
  "James Bond Collection",
  "Jurassic Park Collection",
  "Indiana Jones Collection",
  "Mission: Impossible Collection",
  "Mad Max Collection",
  "Alien Collection",
  "The Terminator Collection",
  "The Matrix Collection",
  "Avatar Collection",
  "Pirates of the Caribbean Collection",
  "The Fast and the Furious Collection",
  "Shrek Collection",
  "How to Train Your Dragon Collection",
  "Kung Fu Panda Collection",
  "Despicable Me Collection",
  "The Incredibles Collection",
  "Finding Nemo Collection",
  "Monsters, Inc. Collection",
  "Inside Out Collection",
  "Frozen Collection",
  "Zootopia Collection",
  "Ice Age Collection",
  "Cars Collection",
  "Wreck-It Ralph Collection",
  "Hotel Transylvania Collection",
  "Madagascar Collection",
  "Puss in Boots Collection",
  "Sonic the Hedgehog Collection",
  "The Super Mario Collection",
  "Ne Zha Collection",
  "Dragon Ball Collection",
  "Rebuild of Evangelion Collection",
  "Ghost in the Shell Collection",
  "Pokémon Collection",
  "Detective Conan Collection",
  "One Piece Collection",
  "Naruto Collection",
  "Demon Slayer: Kimetsu no Yaiba Collection",
  "The Lion King Collection",
  "Aladdin Collection",
  "The Little Mermaid Collection",
  "Beauty and the Beast Collection",
  "Mulan Collection",
  "Moana Collection",
  "Lilo & Stitch (Animated) Collection",
  "Peter Pan Collection",
  "Winnie the Pooh",
  "The Lego Movie Collection",
  "The Secret Life of Pets Collection",
  "Sing Collection",
  "Rio Collection",
  "The Croods Collection",
  "The Trolls Collection",
  "Cloudy with a Chance of Meatballs Collection",
  "The Boss Baby Collection",
  "The Angry Birds Movie",
  "The Smurfs",
  "Addams Family Collection",
  "Wallace & Gromit Collection",
  "Shaun the Sheep Collection",
  "Chicken Run Collection",
  "Paddington Collection",
  "Rocky Collection",
  "Planet of the Apes (Original) Collection",
  "Back to the Future Collection",
  "Blade Runner Collection",
  "Dune Collection",
  "John Wick Collection",
  "The Bourne Collection",
  "Ocean's Collection",
  "Die Hard Collection",
  "Lethal Weapon Collection",
  "Rambo Collection",
  "Predator Collection",
  "RoboCop Collection",
  "Men in Black Collection",
  "Ghostbusters Collection",
  "Transformers Collection",
  "X-Men Collection",
  "Deadpool Collection",
  "Superman Collection",
  "Wonder Woman Collection",
  "Aquaman Collection",
  "Joker Collection",
  "Guardians of the Galaxy Collection",
  "The Avengers Collection",
  "Iron Man Collection",
  "Captain America Collection",
  "Thor Collection",
  "Doctor Strange Collection",
  "Black Panther Collection",
  "Ant-Man Collection",
  "Blade Collection",
  "Hellboy Collection",
  "Teenage Mutant Ninja Turtles Collection",
  "The Hunger Games Collection",
  "The Twilight Collection",
  "The Chronicles of Narnia Collection",
  "The Maze Runner Collection",
  "Divergent Collection",
  "The Mummy Collection",
  "Jumanji Collection",
  "National Treasure Collection",
  "Sherlock Holmes Collection",
  "Kingsman Collection",
  "The Equalizer Collection",
  "Taken Collection",
  "Jack Reacher Collection",
  "Sicario Collection",
  "Top Gun Collection",
  "Beverly Hills Cop Collection",
  "Rush Hour Collection",
  "Bad Boys Collection",
  "The Naked Gun",
  "Police Academy Collection",
  "Home Alone Collection",
  "Night at the Museum Collection",
  "Meet the Parents Collection",
  "American Pie Collection",
  "The Hangover Collection",
  "Jump Street Collection",
  "Pitch Perfect Collection",
  "Legally Blonde Collection",
  "Bridget Jones Collection",
  "Before... Collection",
  "Three Colors Collection",
  "Apu Collection",
  "Dollars",
  "Vengeance",
  "Koker",
  "Qatsi Collection",
  "Millennium Collection",
  "Knives Out Collection",
  "Enola Holmes Collection",
  "The Da Vinci Code",
  "Now You See Me Collection",
  "Escape Room Collection",
  "Final Destination Collection",
  "Scream Collection",
  "Halloween Collection",
  "Friday the 13th Collection",
  "A Nightmare on Elm Street Collection",
  "The Conjuring Collection",
  "Insidious Collection",
  "Saw Collection",
  "Paranormal Activity Collection",
  "The Purge Collection",
  "A Quiet Place Collection",
  "It Collection",
  "The Exorcist Collection",
  "The Evil Dead",
  "Child's Play Collection",
  "Annabelle Collection",
  "The Nun Collection",
  "Texas Chainsaw Massacre Collection",
  "Resident Evil Collection",
  "Underworld Collection",
  "Godzilla Collection",
  "MonsterVerse",
  "King Kong (1976) Collection",
  "Gamera",
  "Pacific Rim Collection",
  "Independence Day Collection",
  "Cloverfield Collection",
  "Star Trek: Alternate Reality Collection",
  "The Expendables Collection",
  "The Transporter Collection",
  "xXx Collection",
  "G.I. Joe",
  "Mortal Kombat Collection",
  "Tomb Raider Collection",
  "Silent Hill Collection",
  "The Scorpion King Collection",
  "Percy Jackson Collection",
  "Fantastic Four Collection",
  "Venom Collection",
  "Kick-Ass Collection",
  "Sin City Collection",
  "300 Collection",
  "The Crow Collection",
  "Highlander Collection",
  "Conan the Barbarian Collection",
  "Dirty Harry Collection",
  "Escape from New York",
  "The Hannibal Lecter Collection",
  "Universal Classic Monsters",
  "Dracula",
  "Frankenstein (Universal) Collection",
  "Living Dead Collection",
  "28 Days/Weeks/Years Later Collection",
  "Ring Collection",
  "Ju-on Collection",
  "Death Note Collection",
  "Battle Royale Collection",
  "Train to Busan Collection",
  "The Raid Collection",
  "Ip Man Collection",
  "Ong Bak Collection",
  "Police Story Collection",
  "Once Upon a Time in China Collection",
  "Infernal Affairs Collection",
  "Kill Bill Collection",
  "The Pink Panther (Original) Collection",
  "Austin Powers Collection",
  "Scary Movie Collection",
  "Cornetto",
  "View Askewniverse",
  "The Muppets Collection",
  "Spy Kids Collection",
  "The Karate Kid Collection",
  "The Mighty Ducks Collection",
  "Diary of a Wimpy Kid Collection",
  "Nanny McPhee Collection",
  "The Santa Clause Collection",
  "Hocus Pocus Collection",
  "Sister Act Collection",
  "Mamma Mia! Collection",
  "Step Up Collection",
  "High School Musical Collection",
  "The Princess Diaries Collection",
  "To All the Boys Collection",
  "Descendants Collection",
  "Barbie Animated Movies",
  "Scooby-Doo Collection",
  "Tom and Jerry",
  "Looney Tunes ACME - Live Action - Collection",
  "Asterix & Obelix Live-action Collection",
  "Tintin",
  "Stand by Me Doraemon Collection",
  "Crayon Shin-chan Collection",
  "Sailor Moon Collection",
  "Digimon",
  "Yu-Gi-Oh! Collection",
  "My Hero Academia Collection",
  "Jujutsu Kaisen Collection",
  "Mobile Suit Gundam",
  "Sword Art Online Progressive Collection",
  "Fate/stay night: Heaven's Feel Collection",
  "Berserk: The Golden Age Arc Collection",
  "Happy Feet Collection"
];

const COLLECTION_CACHE_KEY = "sali_tmdb_popular_collections_v7";
const COLLECTION_CACHE_TTL_MS = 1000 * 60 * 60 * 24;

interface TmdbCollectionDetails {
  id: number;
  parts?: TmdbCollectionPart[];
}

// Bir serinin GERÇEK popülerliği = içindeki tüm filmlerin TMDb popularity puanlarının toplamı.
async function fetchCollectionPopularity(collectionId: number): Promise<number | undefined> {
  try {
    const details = await tmdbFetch<TmdbCollectionDetails>(`/collection/${collectionId}?language=tr-TR`);
    const parts = details.parts ?? [];
    if (parts.length === 0) return undefined;
    // Stabil popülerlik = serideki tüm filmlerin toplam OY SAYISI
    return Math.round(parts.reduce((sum, p) => sum + (p.vote_count ?? 0), 0));
  } catch {
    return undefined;
  }
}

function toCollection(item: TmdbCollectionListItem, orderIndex: number, realPopularity?: number): Collection {
  const posterUrl = tmdbImage(item.poster_path, "w780");
  const backdropUrl = tmdbImage(item.backdrop_path, "w1280") || posterUrl;

  return {
    id: `tmdb-collection-${item.id}`,
    tmdbId: item.id,
    title: fallbackText(item.original_name, item.name || "Film Serisi"),
    originalTitle: item.original_name,
    searchTitles: [item.name, item.original_name].filter((title): title is string => Boolean(title)),
    description: fallbackText(
      item.overview,
      "Popüler film serilerinden seçilmiş sinematik koleksiyon."
    ),
    backdropUrl,
    posterUrl: posterUrl || backdropUrl,
    mediaIds: [],
    mediaItems: [],
    popularityScore: 100000 - orderIndex // SENİN listenin sırası korunur (popülerliğe göre değil)
  };
}

function sortCollectionParts(parts: TmdbCollectionPart[]) {
  return [...parts].sort((a, b) => {
    const aDate = a.release_date || "";
    const bDate = b.release_date || "";
    if (!aDate && !bDate) return 0;
    if (!aDate) return 1;
    if (!bDate) return -1;
    return aDate.localeCompare(bDate);
  });
}

export async function fetchCollectionMoviesFromTmdb(collectionId: number, limit = 36): Promise<Media[]> {
  const collection = await tmdbFetch<TmdbCollectionDetails>(`/collection/${collectionId}?language=tr-TR`);
  const parts = sortCollectionParts(collection.parts ?? [])
    .filter((part) => (
      !part.adult &&
      Boolean(part.id) &&
      Boolean(part.title || part.original_title) &&
      Boolean(part.poster_path || part.backdrop_path)
    ))
    .slice(0, limit);

  return parts
    .map((part) => toMedia(part))
    .filter((media) => Boolean(media.posterUrl || media.backdropUrl));
}

function readCollectionCache(limit: number): Collection[] | null {
  if (typeof localStorage === "undefined") return null;

  try {
    const raw = localStorage.getItem(COLLECTION_CACHE_KEY);
    if (!raw) return null;

    const parsed = JSON.parse(raw) as { createdAt: number; items: Collection[] };
    if (!parsed?.createdAt || !Array.isArray(parsed.items)) return null;
    if (Date.now() - parsed.createdAt > COLLECTION_CACHE_TTL_MS) return null;
    if (parsed.items.length < Math.min(limit, 20)) return null;

    return parsed.items.slice(0, limit);
  } catch {
    return null;
  }
}

function writeCollectionCache(items: Collection[]) {
  if (typeof localStorage === "undefined") return;

  try {
    localStorage.setItem(
      COLLECTION_CACHE_KEY,
      JSON.stringify({ createdAt: Date.now(), items })
    );
  } catch {
    // Ignore storage quota/private mode failures. The resolver still works without cache.
  }
}

async function searchCollection(term: string, orderIndex: number): Promise<Collection | null> {
  const response = await tmdbFetch<TmdbCollectionSearchResponse>(
    `/search/collection?language=tr-TR&query=${encodeURIComponent(term)}&page=1&include_adult=false`
  );

  const norm = (s: string) => s.toLowerCase().replace(/collection|koleksiyonu|\[seri\]|seri|the /gi, "").replace(/[^a-z0-9ğüşıöç ]/gi, "").trim();
  const q = norm(term);
  const withImg = response.results.filter(item => item.poster_path || item.backdrop_path);
  const pool = withImg.length ? withImg : response.results;
  // İsim eşleşmesine öncelik ver: tam eşleşme > içeren > ilk sonuç
  const exact = pool.find(item => norm(item.name) === q || norm(item.original_name || "") === q);
  const partial = pool.find(item => norm(item.name).includes(q) || q.includes(norm(item.name)));
  const result = exact || partial || pool[0];
  if (!result || (!result.poster_path && !result.backdrop_path)) return null;

  return toCollection(result, orderIndex);
}

async function runCollectionSearchPool(terms: string[], limit: number, concurrency = 8): Promise<Collection[]> {
  const results: Collection[] = [];
  const seen = new Set<string>();
  let cursor = 0;

  async function worker() {
    while (cursor < terms.length && results.length < limit) {
      const index = cursor;
      cursor += 1;

      try {
        const collection = await searchCollection(terms[index], index);
        if (!collection || seen.has(collection.id)) continue;
        seen.add(collection.id);
        results.push(collection);
      } catch (error) {
        console.warn("TMDb collection search failed", terms[index], error);
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  return results
    .sort((a, b) => (b.popularityScore ?? 0) - (a.popularityScore ?? 0))
    .slice(0, limit);
}

export async function fetchPopularCollectionsFromTmdb(limit = 230): Promise<Collection[]> {
  const cached = readCollectionCache(limit);
  if (cached) return cached;

  const collections = await runCollectionSearchPool(POPULAR_COLLECTION_SEARCH_TERMS, limit);
  if (collections.length > 0) {
    writeCollectionCache(collections);
  }

  return collections;
}
