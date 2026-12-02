import type { Collection, Media } from "../types";
import { FILM_SERIES_RELEASES, FILM_SERIES_RUNTIMES } from "../filmSeriesRuntimes";

/** Salon Planı: her seri bir koltuk bloğu, her film bir koltuk. */
export const SALON_HALL_SIZE = 12;

export type SalonSeat = {
  /** watchedStore anahtarı (`movie-<tmdbId>`); çözülemeyen üyelikte boş. */
  key: string;
  released: boolean;
  watched: boolean;
  /** TMDB süresi (dakika); bilinmiyorsa 0. */
  minutes: number;
  /** TMDB çıkış tarihi (YYYY-MM-DD); bilinmiyorsa boş. */
  release: string;
};

export type SalonSeries = {
  seats: SalonSeat[];
  total: number;
  watched: number;
  /** İzlenmemiş ilk vizyondaki film koltuğu; yoksa -1. */
  next: number;
  completed: boolean;
  /** Vizyondakilerin hepsi izlendi, yeni film bekleniyor. */
  caughtUp: boolean;
  firstYear: number;
  lastYear: number;
  rating: number | null;
  /** Vizyondaki filmlerin toplam süresi (dakika). */
  minutes: number;
  /** İzlenmemiş vizyondaki filmlerin süresi ve sayısı. */
  minutesLeft: number;
  filmsLeft: number;
  /** Vizyona girmemiş film sayısı. */
  upcoming: number;
  /** En yakın galanın koltuğu (tarihi bilinen yakındaki film); yoksa -1. */
  gala: number;
  galaDate: string;
  /** Galaya kalan gün (0 = bugün); gala yoksa null. */
  galaDays: number | null;
  /** Tarihi henüz bilinmeyen yakındaki film sayısı. */
  undated: number;
};

const isoDay = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

export const daysUntil = (iso: string, today: Date) => {
  const [y, m, d] = iso.split("-").map(Number);
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((new Date(y, m - 1, d).getTime() - start.getTime()) / 86_400_000);
};

const MONTHS = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];

/** "16 Aralık 2026"; kısa: "16 ARA 2026". */
export function galaDateText(iso: string, short = false) {
  const [y, m, d] = iso.split("-").map(Number);
  const month = MONTHS[m - 1] || "";
  return `${d} ${short ? month.slice(0, 3).toLocaleUpperCase("tr-TR") : month} ${y}`;
}

/** Koltuk sayacı: "27 GÜN", "YARIN", "BUGÜN GALA". */
export const galaCountText = (days: number) => days <= 0 ? "BUGÜN GALA" : days === 1 ? "YARIN" : `${days} GÜN`;

/** "2s 39dk" / "45dk" biçimini dakikaya çevirir; süre yoksa 0. */
export const runtimeMinutes = (movie: Media) => {
  const known = FILM_SERIES_RUNTIMES[Number(movie.tmdbId)];
  if (known) return known;
  const match = /^(?:(\d+)s\s*)?(\d+)dk$/.exec(String(movie.runtime || "").trim());
  return match ? Number(match[1] || 0) * 60 + Number(match[2]) : 0;
};

/** TMDB çıkış tarihi (YYYY-MM-DD); bilinmiyorsa boş. */
export const releaseDateOf = (movie: Media) => FILM_SERIES_RELEASES[Number(movie.tmdbId)] || "";

/** Bugüne göre vizyonda mı: tarih yoksa yıl. */
export const isReleasedOn = (movie: Media, today: Date) => {
  const date = releaseDateOf(movie);
  return date ? date <= isoDay(today) : movie.year > 0 && movie.year <= today.getFullYear();
};

/**
 * getSeriesProgress ile aynı birleştirme: bilinen üyelik + yüklenen liste,
 * çözülemeyen mediaIds de koltuk sayılır. Böylece toplam/izlenen sayıları
 * filtrelerle birebir aynı kalır. Koltuklar çıkış tarihine göre dizilir.
 * Vizyon durumu: TMDB çıkış tarihi bugüne göre; tarih yoksa yıl.
 * Gala günü gelen film kendiliğinden vizyona girer ve seans süresine eklenir.
 */
export function buildSalonSeries(
  collection: Collection,
  watched: ReadonlySet<string>,
  loaded?: Media[],
  today = new Date(),
): SalonSeries {
  const movies = new Map<string, Media>();
  for (const movie of [...(collection.mediaItems || []), ...(loaded || [])]) {
    if (movie.type !== "movie") continue;
    movies.set(movie.tmdbId ? `movie-${movie.tmdbId}` : movie.id, movie);
  }
  const resolvedIds = new Set([...movies.values()].map(movie => movie.id));
  const unresolved = new Set(collection.mediaIds.filter(id => !resolvedIds.has(id)));

  const releaseOf = releaseDateOf;
  const isReleased = (movie: Media) => isReleasedOn(movie, today);
  const sortKey = (movie: Media) => releaseOf(movie) || String(movie.year || 9999);
  const ordered = [...movies.values()].sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
  const seats: SalonSeat[] = ordered.map(movie => {
    const key = Number(movie.tmdbId) > 0 ? `movie-${movie.tmdbId}` : "";
    return {
      key,
      released: isReleased(movie),
      watched: Boolean(key) && watched.has(key),
      minutes: runtimeMinutes(movie),
      release: releaseOf(movie),
    };
  });
  unresolved.forEach(() => seats.push({ key: "", released: true, watched: false, minutes: 0, release: "" }));
  const releasedSeats = seats.filter(seat => seat.released);
  const leftSeats = releasedSeats.filter(seat => !seat.watched);
  let gala = -1;
  seats.forEach((seat, at) => {
    if (!seat.released && seat.release && (gala < 0 || seat.release < seats[gala].release)) gala = at;
  });
  const galaDate = gala >= 0 ? seats[gala].release : "";

  const released = ordered.filter(isReleased);
  const rated = released.filter(movie => movie.rating > 0);
  const count = seats.filter(seat => seat.watched).length;
  const next = seats.findIndex(seat => seat.key && seat.released && !seat.watched);
  const completed = seats.length > 0 && count === seats.length;
  return {
    seats,
    total: seats.length,
    watched: count,
    next,
    completed,
    caughtUp: count > 0 && !completed && next < 0 && seats.some(seat => !seat.released),
    firstYear: released[0]?.year || 0,
    lastYear: released.at(-1)?.year || 0,
    rating: rated.length ? Math.round(rated.reduce((sum, movie) => sum + movie.rating, 0) / rated.length * 10) / 10 : null,
    minutes: releasedSeats.reduce((sum, seat) => sum + seat.minutes, 0),
    minutesLeft: leftSeats.reduce((sum, seat) => sum + seat.minutes, 0),
    filmsLeft: leftSeats.length,
    upcoming: seats.length - releasedSeats.length,
    gala,
    galaDate,
    galaDays: galaDate ? daysUntil(galaDate, today) : null,
    undated: seats.filter(seat => !seat.released && !seat.release).length,
  };
}

const DAYS = ["pazar", "pazartesi", "salı", "çarşamba", "perşembe", "cuma", "cumartesi"];

/** Şimdi başlanıp kesintisiz izlenirse bitiş: "bugün 23:40", "yarın 04:12", "cumartesi 02:05". */
export function seansFinish(minutes: number, now = new Date()) {
  const end = new Date(now.getTime() + minutes * 60_000);
  const startDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const endDay = new Date(end.getFullYear(), end.getMonth(), end.getDate()).getTime();
  const days = Math.round((endDay - startDay) / 86_400_000);
  const time = `${String(end.getHours()).padStart(2, "0")}:${String(end.getMinutes()).padStart(2, "0")}`;
  const day = days === 0 ? "bugün" : days === 1 ? "yarın" : days < 7 ? DAYS[end.getDay()] : `${days} gün sonra`;
  return `${day} ${time}`;
}

/** TMDB oy sayısı toplamı (katalogda film popularityScore = vote_count). */
export const seriesAudienceScore = (collection: Collection) =>
  (collection.mediaItems || []).reduce((sum, movie) => sum + (Number(movie.popularityScore) || 0), 0);

/** En çok izlenen seri en başta; eşitlikte küratör sırası korunur. */
export const sortSeriesByAudience = <T extends Collection>(collections: T[]): T[] => collections
  .map((collection, order) => ({ collection, order, score: seriesAudienceScore(collection) }))
  .sort((a, b) => b.score - a.score || a.order - b.order)
  .map(entry => entry.collection);
