import { Media } from "../types";

/**
 * İzlendi-takibi: localStorage tabanlı küçük, bağımsız depo.
 * Sonsuzluk Hattı'nda düğüm dolumu ve "SIRADAKİN" rozeti bunu okur.
 * Oynatıcıya bağlı değildir; kullanıcı istasyon kartındaki ✓ ile işaretler.
 */

const STORAGE_KEY = "sali_watched_v1";
const RESUME_STORAGE_KEY = "sali_episode_resume_v1";

type Listener = () => void;

const listeners = new Set<Listener>();
const resumeListeners = new Set<Listener>();

export type EpisodeResumePoint = {
  season: number;
  episode: number;
  updatedAt: number;
};

type EpisodeResumeSnapshot = Readonly<Record<string, EpisodeResumePoint>>;

const load = (): Set<string> => {
  if (typeof localStorage === "undefined") return new Set();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as string[]) : [];
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
};

let watched = load();
// useSyncExternalStore referans eşitliği ister: her mutasyonda yeni anlık görüntü
let snapshot: ReadonlySet<string> = new Set(watched);

const loadResumePoints = (): Record<string, EpisodeResumePoint> => {
  if (typeof localStorage === "undefined") return {};
  try {
    const parsed = JSON.parse(localStorage.getItem(RESUME_STORAGE_KEY) || "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed).flatMap(([key, value]) => {
        const point = value as Partial<EpisodeResumePoint>;
        const season = Number(point?.season || 0);
        const episode = Number(point?.episode || 0);
        if (!Number.isInteger(season) || season < 1 || !Number.isInteger(episode) || episode < 1) return [];
        return [[key, { season, episode, updatedAt: Number(point.updatedAt || 0) || 0 }]];
      })
    );
  } catch {
    return {};
  }
};

let resumePoints = loadResumePoints();
let resumeSnapshot: EpisodeResumeSnapshot = Object.freeze({ ...resumePoints });

const persist = () => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...watched]));
  } catch {
    /* depolama dolu/kapalı ise sessizce geç */
  }
};

const emit = () => {
  snapshot = new Set(watched);
  listeners.forEach((listener) => listener());
};

export const watchedKeyOf = (media: Media) => `${media.type}-${media.tmdbId}`;

/** Dizi bölümü anahtarı: show-1400-S01E05 — oynatıcı %90 kancası ve
    Bölüm Seç panelindeki İZLENDİ/SIRADAKİ rozetleri aynı anahtarı okur. */
export const episodeWatchedKey = (tmdbId: number, seasonNumber: number, episodeNumber: number) =>
  `show-${tmdbId}-S${String(seasonNumber).padStart(2, "0")}E${String(episodeNumber).padStart(2, "0")}`;

export const isWatched = (media: Media) => snapshot.has(watchedKeyOf(media));

export const toggleWatched = (media: Media) => {
  const key = watchedKeyOf(media);
  if (watched.has(key)) watched.delete(key);
  else watched.add(key);
  persist();
  emit();
  window.dispatchEvent(new CustomEvent("sali-watched-changed", {
    detail: { mediaKey: key, watched: watched.has(key) }
  }));
};

/** Set-only işaretleme (oynatıcının otomatik %90 kancası için): zaten
    işaretliyse hiçbir şey yapmaz — timeupdate sıklığında çağrılabilir. */
export const markWatchedKey = (key: string) => {
  if (watched.has(key)) return;
  watched.add(key);
  persist();
  emit();
  window.dispatchEvent(new CustomEvent("sali-watched-changed", {
    detail: { mediaKey: key, watched: true }
  }));
};

// Keep the last opened episode separate from the watched flag. This prevents
// the detail screen from jumping back to an older season after closing player.
export const markEpisodeStarted = (tmdbId: number, season: number, episode: number) => {
  const cleanTmdbId = Number(tmdbId || 0);
  const cleanSeason = Number(season || 0);
  const cleanEpisode = Number(episode || 0);
  if (
    !Number.isInteger(cleanTmdbId) || cleanTmdbId < 1
    || !Number.isInteger(cleanSeason) || cleanSeason < 1
    || !Number.isInteger(cleanEpisode) || cleanEpisode < 1
  ) return;

  const key = String(cleanTmdbId);
  const current = resumePoints[key];
  if (current?.season === cleanSeason && current?.episode === cleanEpisode) return;
  resumePoints = {
    ...resumePoints,
    [key]: { season: cleanSeason, episode: cleanEpisode, updatedAt: Date.now() }
  };
  resumeSnapshot = Object.freeze({ ...resumePoints });
  try {
    localStorage.setItem(RESUME_STORAGE_KEY, JSON.stringify(resumePoints));
  } catch {
    // Playback must continue even if storage is unavailable.
  }
  resumeListeners.forEach((listener) => listener());
  window.dispatchEvent(new CustomEvent("sali-resume-point-changed", {
    detail: { tmdbId: cleanTmdbId, season: cleanSeason, episode: cleanEpisode }
  }));
};

export const replaceWatchedSnapshot = (keys: Iterable<string>) => {
  watched = new Set(Array.from(keys).filter(Boolean));
  persist();
  emit();
};

export const replaceEpisodeResumeSnapshot = (points: Record<string, EpisodeResumePoint>) => {
  resumePoints = { ...points };
  resumeSnapshot = Object.freeze({ ...resumePoints });
  try {
    localStorage.setItem(RESUME_STORAGE_KEY, JSON.stringify(resumePoints));
  } catch {
    // Playback must continue even if storage is unavailable.
  }
  resumeListeners.forEach((listener) => listener());
};

export const getEpisodeResumeSnapshot = (): EpisodeResumeSnapshot => resumeSnapshot;

export const subscribeEpisodeResume = (listener: Listener) => {
  resumeListeners.add(listener);
  return () => {
    resumeListeners.delete(listener);
  };
};

export const subscribeWatched = (listener: Listener) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const getWatchedSnapshot = (): ReadonlySet<string> => snapshot;
