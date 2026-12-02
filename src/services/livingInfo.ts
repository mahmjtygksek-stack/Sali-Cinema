import { Media } from "../types";
import { fetchTmdbJson } from "./tmdbTransport";

/**
 * Data layer for the LivingInfoView screen.
 * Single TMDB request per title (credits + recommendations + similar via
 * append_to_response) with an in-memory cache so re-opening the same title
 * renders instantly and never re-hits the network.
 */

const TMDB_IMAGE_BASE = "https://image.tmdb.org/t/p";
const TMDB_TOKEN = import.meta.env.VITE_TMDB_TOKEN || import.meta.env.TMDB_TOKEN || "";

export const livingImageUrl = (path?: string | null, size = "w342") => {
  if (!path) return "";
  return `${TMDB_IMAGE_BASE}/${size}${path}`;
};

export type LivingCastMember = {
  id: number;
  name: string;
  character: string;
  photoUrl: string;
  initials: string;
};

export type LivingSimilarItem = {
  tmdbId: number;
  title: string;
  year: number;
  rating: number;
  posterUrl: string;
  type: "movie" | "show";
};

export type LivingCollectionPart = {
  tmdbId: number;
  title: string;
  year: number;
  rating: number;
  posterUrl: string;
  order: number;
};

export type LivingCollection = {
  name: string;
  parts: LivingCollectionPart[];
  currentIndex: number;
};

export type LivingSeason = {
  number: number;
  name: string;
  episodeCount: number;
  year: number;
};

export type LivingEpisode = {
  seasonNumber: number;
  number: number;
  title: string;
  overview: string;
  runtimeMin: number;
  airDate: string;
  stillUrl: string;
  previewStillUrl: string;
  rating: number;
};

export type LivingInfoDetails = {
  runtimeLabel: string;
  genres: string[];
  overview: string;
  tagline: string;
  logoUrl: string;
  trailerKey: string;
  tmdbRating: number;
  leads: LivingCastMember[];
  ensemble: LivingCastMember[];
  similar: LivingSimilarItem[];
  collection: LivingCollection | null;
  seasons: LivingSeason[];
};

const EMPTY_DETAILS: LivingInfoDetails = {
  runtimeLabel: "",
  genres: [],
  overview: "",
  tagline: "",
  logoUrl: "",
  trailerKey: "",
  tmdbRating: 0,
  leads: [],
  ensemble: [],
  similar: [],
  collection: null,
  seasons: []
};

const detailsCache = new Map<string, LivingInfoDetails>();
const seasonEpisodesCache = new Map<string, LivingEpisode[]>();
const seasonEpisodeInflight = new Map<string, Promise<LivingEpisode[]>>();

/** Bölüm listesi önbelleği: tekrar açılışta panel anında dolu gelir. */
export function getCachedSeasonEpisodes(tmdbId: number, seasonNumber: number): LivingEpisode[] | null {
  return seasonEpisodesCache.get(`${tmdbId}-${seasonNumber}`) || null;
}

type TmdbSeasonEpisode = {
  episode_number?: number;
  name?: string;
  overview?: string;
  runtime?: number | null;
  air_date?: string | null;
  still_path?: string | null;
  vote_average?: number;
};

/** "1. Bölüm" / "Bölüm 1" / "Episode 1" gibi jenerik adlar gerçek ad sayılmaz. */
const isGenericEpisodeName = (name: string, number: number) => {
  const trimmed = (name || "").trim();
  if (!trimmed) return true;
  return new RegExp(`^(?:${number}\\.?\\s*Bölüm|Bölüm\\s*${number}|Episode\\s*${number})$`, "i").test(trimmed);
};

const fetchSeasonRaw = async (
  tmdbId: number,
  seasonNumber: number,
  language: string,
  signal?: AbortSignal
): Promise<TmdbSeasonEpisode[]> => {
  const detail = await fetchTmdbJson<{ episodes?: TmdbSeasonEpisode[] }>(
    `/tv/${tmdbId}/season/${seasonNumber}?language=${encodeURIComponent(language)}`,
    TMDB_TOKEN,
    { signal }
  );
  return ((detail.episodes || []) as TmdbSeasonEpisode[]).filter((episode) => Number(episode.episode_number || 0) > 0);
};

export async function fetchLivingSeasonEpisodes(
  tmdbId: number,
  seasonNumber: number,
  signal?: AbortSignal
): Promise<LivingEpisode[]> {
  if (!tmdbId) return [];
  const cacheKey = `${tmdbId}-${seasonNumber}`;
  const cached = seasonEpisodesCache.get(cacheKey);
  if (cached) return cached;

  // Panelin aktif isteği ile komşu-sezon ısıtması aynı sezona denk gelirse
  // ikinci bir TMDb zinciri açma. Tek istek tamamlanır, bütün tüketiciler aynı
  // atomik bölüm listesini alır.
  let request = seasonEpisodeInflight.get(cacheKey);
  if (!request) {
    request = (async () => {
      const trEpisodes = await fetchSeasonRaw(tmdbId, seasonNumber, "tr-TR");
      if (trEpisodes.length === 0) return [];

      // TR çeviri çoğunlukla jenerikse ("1. Bölüm"...) gerçek bölüm adlarını
      // İngilizce kayıttan al — veri yine TMDB'nin, uydurma yok.
      const genericCount = trEpisodes.filter((episode) =>
        isGenericEpisodeName(episode.name || "", Number(episode.episode_number))
      ).length;
      const enByNumber = new Map<number, TmdbSeasonEpisode>();
      if (genericCount >= Math.ceil(trEpisodes.length / 2)) {
        try {
          const enEpisodes = await fetchSeasonRaw(tmdbId, seasonNumber, "en-US");
          enEpisodes.forEach((episode) => enByNumber.set(Number(episode.episode_number), episode));
        } catch {
          /* en kaydı gelmezse TR/jenerik adlarla devam */
        }
      }

      const episodes = trEpisodes.map((episode): LivingEpisode => {
        const number = Number(episode.episode_number);
        const en = enByNumber.get(number);
        const stillPath = episode.still_path || en?.still_path || "";
        const trName = (episode.name || "").trim();
        const enName = (en?.name || "").trim();
        const title =
          (!isGenericEpisodeName(trName, number) && trName) ||
          (!isGenericEpisodeName(enName, number) && enName) ||
          `${number}. Bölüm`;
        return {
          seasonNumber,
          number,
          title,
          overview: episode.overview || en?.overview || "",
          runtimeMin: Number(episode.runtime || 0) || 0,
          airDate: episode.air_date || "",
          stillUrl: livingImageUrl(stillPath, "w300"),
          // Bölüm Seç'te tam ekran arka plan: w1280 net, "original" kadar ağır değil
          // (yalnız odaktaki ve komşu bölümler indirilir).
          previewStillUrl: livingImageUrl(stillPath, "w1280"),
          rating: Number((episode.vote_average || 0).toFixed(1))
        };
      });

      if (episodes.length > 0) seasonEpisodesCache.set(cacheKey, episodes);
      return episodes;
    })().finally(() => {
      seasonEpisodeInflight.delete(cacheKey);
    });
    seasonEpisodeInflight.set(cacheKey, request);
  }

  if (!signal) return request;
  if (signal.aborted) throw new DOMException("Aborted", "AbortError");

  // Tüketici panelden ayrıldığında yalnız kendi bekleyişi iptal olur. Küçük
  // metadata isteği arkada tamamlanıp önbelleği doldurur; kullanıcı aynı sezona
  // dönerse yeniden boş ekran görmez.
  return new Promise<LivingEpisode[]>((resolve, reject) => {
    const onAbort = () => reject(new DOMException("Aborted", "AbortError"));
    signal.addEventListener("abort", onAbort, { once: true });
    request.then(
      (episodes) => {
        signal.removeEventListener("abort", onAbort);
        resolve(episodes);
      },
      (error) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      }
    );
  });
}

const toInitials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || "")
    .join("");

const minutesToRuntimeLabel = (minutes?: number) => {
  if (!minutes || !Number.isFinite(minutes) || minutes <= 0) return "";
  const hours = Math.floor(minutes / 60);
  const rest = Math.round(minutes % 60);
  if (hours > 0 && rest > 0) return `${hours}S ${String(rest).padStart(2, "0")}DK`;
  if (hours > 0) return `${hours}S`;
  return `${rest}DK`;
};

type TmdbListItem = {
  id: number;
  title?: string;
  name?: string;
  release_date?: string;
  first_air_date?: string;
  vote_average?: number;
  poster_path?: string | null;
  backdrop_path?: string | null;
  media_type?: string;
};

const toSimilarItem = (item: TmdbListItem, fallbackType: "movie" | "show"): LivingSimilarItem => {
  const date = item.release_date || item.first_air_date || "";
  return {
    tmdbId: item.id,
    title: item.title || item.name || "",
    year: date ? Number(date.slice(0, 4)) : 0,
    rating: Number((item.vote_average || 0).toFixed(1)),
    posterUrl: livingImageUrl(item.poster_path, "w342"),
    type: item.media_type === "tv" ? "show" : item.media_type === "movie" ? "movie" : fallbackType
  };
};

/** Önbellekteki detayı senkron ver: tekrar açılışlarda ilk boyamada
    logo/tagline hazır olur, metin→logo takası hiç yaşanmaz. */
export function getCachedLivingInfoDetails(media: Media): LivingInfoDetails | null {
  if (!media.tmdbId) return null;
  const kind = media.type === "show" ? "tv" : "movie";
  return detailsCache.get(`${kind}-${media.tmdbId}`) || null;
}

export async function fetchLivingInfoDetails(media: Media, signal?: AbortSignal): Promise<LivingInfoDetails> {
  if (!media.tmdbId) return EMPTY_DETAILS;

  const kind = media.type === "show" ? "tv" : "movie";
  const cacheKey = `${kind}-${media.tmdbId}`;
  const cached = detailsCache.get(cacheKey);
  if (cached) return cached;

  const query = new URLSearchParams({
    language: "tr-TR",
    append_to_response: "credits,recommendations,similar,images,videos",
    // Logo/videolar tr-TR filtresine takılmasın: tr yoksa en, o da yoksa dilsiz
    include_image_language: "tr,en,null",
    include_video_language: "tr,en"
  });
  const detail = await fetchTmdbJson<any>(
    `/${kind}/${media.tmdbId}?${query.toString()}`,
    TMDB_TOKEN,
    { signal }
  ).catch(() => EMPTY_DETAILS);
  if (detail === EMPTY_DETAILS) return EMPTY_DETAILS;

  const cast = ((detail.credits?.cast || []) as Array<{
    id: number;
    name?: string;
    character?: string;
    profile_path?: string | null;
    order?: number;
  }>)
    .filter((person) => person?.name)
    .sort((a, b) => (a.order || 0) - (b.order || 0))
    .slice(0, 14)
    .map((person) => ({
      id: person.id,
      name: person.name || "",
      character: person.character || "",
      photoUrl: livingImageUrl(person.profile_path, "w185"),
      initials: toInitials(person.name || "")
    }));

  /* Film logosu: tr > en > dilsiz; TMDB zaten include_image_language sırasıyla döner */
  const logos = (detail.images?.logos || []) as Array<{ file_path?: string | null; iso_639_1?: string | null }>;
  const logoPick =
    logos.find((logo) => logo.iso_639_1 === "tr") ||
    logos.find((logo) => logo.iso_639_1 === "en") ||
    logos[0];
  const logoUrl = livingImageUrl(logoPick?.file_path, "w500");

  /* Fragman: resmi YouTube trailer'ı, tr > en */
  const videos = (detail.videos?.results || []) as Array<{
    key?: string;
    site?: string;
    type?: string;
    official?: boolean;
    iso_639_1?: string;
  }>;
  const trailers = videos.filter((video) => video.site === "YouTube" && video.key && video.type === "Trailer");
  const trailerPick =
    trailers.find((video) => video.iso_639_1 === "tr" && video.official) ||
    trailers.find((video) => video.iso_639_1 === "tr") ||
    trailers.find((video) => video.official) ||
    trailers[0] ||
    videos.find((video) => video.site === "YouTube" && video.key && video.type === "Teaser");
  const trailerKey = trailerPick?.key || "";

  /* Devam filmleri: film bir koleksiyona aitse parçaları kronolojik çek.
     Seri yoksa collection null kalır ve satır hiç render edilmez. */
  let collection: LivingCollection | null = null;
  const belongs = detail.belongs_to_collection as { id?: number; name?: string } | null;
  if (kind === "movie" && belongs?.id) {
    try {
      const collectionDetail = await fetchTmdbJson<{ name?: string; parts?: TmdbListItem[] }>(
        `/collection/${belongs.id}?language=tr-TR`,
        TMDB_TOKEN,
        { signal }
      );
      if (collectionDetail) {
        const parts = ((collectionDetail.parts || []) as TmdbListItem[])
          .filter((part) => part.id && (part.title || part.name))
          .sort((a, b) => (a.release_date || "9999").localeCompare(b.release_date || "9999"))
          .map((part, index): LivingCollectionPart => {
            const date = part.release_date || "";
            return {
              tmdbId: part.id,
              title: part.title || part.name || "",
              year: date ? Number(date.slice(0, 4)) : 0,
              rating: Number((part.vote_average || 0).toFixed(1)),
              posterUrl: livingImageUrl(part.poster_path, "w342"),
              order: index + 1
            };
          });
        const currentIndex = parts.findIndex((part) => part.tmdbId === media.tmdbId);
        // Tek filmlik "koleksiyon"lar seri sayılmaz — satır çıkmaz
        if (parts.length > 1 && currentIndex >= 0) {
          collection = { name: collectionDetail.name || belongs.name || "", parts, currentIndex };
        }
      }
    } catch {
      collection = null;
    }
  }

  const recommendations = ((detail.recommendations?.results || []) as TmdbListItem[])
    .map((item) => toSimilarItem(item, media.type));
  const similarRaw = ((detail.similar?.results || []) as TmdbListItem[])
    .map((item) => toSimilarItem(item, media.type));

  // Seri filmleri Benzer'den düşülür — aynı afiş ekranda iki kez görünmez
  const seen = new Set<number>([media.tmdbId]);
  collection?.parts.forEach((part) => seen.add(part.tmdbId));
  const similar = [...recommendations, ...similarRaw].filter((item) => {
    if (!item.title || !item.posterUrl || seen.has(item.tmdbId)) return false;
    seen.add(item.tmdbId);
    return true;
  }).slice(0, 18);

  const runtimeLabel = kind === "movie"
    ? minutesToRuntimeLabel(Number(detail.runtime || 0))
    : (Number(detail.number_of_seasons || 0) > 0 ? `${Number(detail.number_of_seasons)} SEZON` : "");

  // Dizi sezonları: özel bölümler (season 0) ve boş sezonlar elenir.
  const seasons: LivingSeason[] = kind === "tv"
    ? ((detail.seasons || []) as Array<{
        season_number?: number;
        name?: string;
        episode_count?: number;
        air_date?: string | null;
      }>)
        .filter((season) => Number(season.season_number || 0) > 0 && Number(season.episode_count || 0) > 0)
        .map((season) => ({
          number: Number(season.season_number),
          name: (season.name || "").trim() || `${Number(season.season_number)}. Sezon`,
          episodeCount: Number(season.episode_count || 0),
          year: season.air_date ? Number(String(season.air_date).slice(0, 4)) || 0 : 0
        }))
    : [];

  const details: LivingInfoDetails = {
    runtimeLabel,
    genres: ((detail.genres || []) as Array<{ name?: string }>)
      .map((genre) => genre.name || "")
      .filter(Boolean)
      .slice(0, 3),
    overview: detail.overview || media.overview || "",
    tagline: (detail.tagline || "").trim(),
    logoUrl,
    trailerKey,
    tmdbRating: Number((detail.vote_average || 0).toFixed(1)),
    leads: cast.slice(0, 5),
    ensemble: cast.slice(5, 14),
    similar,
    collection,
    seasons
  };

  detailsCache.set(cacheKey, details);
  return details;
}
