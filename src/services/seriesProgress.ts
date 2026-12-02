import type { Collection, Media } from "../types";

export type SeriesFilter = "all" | "progress" | "completed";
export type SeriesProgress = { total: number; watched: number; completed: boolean };
export const SERIES_FILTERS: { id: SeriesFilter; label: string }[] = [
  { id: "all", label: "Tümü" },
  { id: "progress", label: "Devam Ettiklerim" },
  { id: "completed", label: "İzlediğim Seriler" },
];

export function getSeriesProgress(collection: Collection, watched: ReadonlySet<string>, loaded?: Media[]): SeriesProgress {
  // Merge known membership so a partial or failed fetch cannot complete a series.
  const movies = new Map<string, Media>();
  for (const movie of [...(collection.mediaItems || []), ...(loaded || [])]) {
    if (movie.type !== "movie") continue;
    const key = movie.tmdbId ? `movie-${movie.tmdbId}` : movie.id;
    movies.set(key, movie);
  }
  const resolvedIds = new Set([...movies.values()].map(movie => movie.id));
  const unresolved = new Set(collection.mediaIds.filter(id => !resolvedIds.has(id)));
  const total = movies.size + unresolved.size;
  const count = [...movies.values()].filter(movie => (
    Number(movie.tmdbId) > 0 && watched.has(`movie-${movie.tmdbId}`)
  )).length;
  return { total, watched: count, completed: total > 0 && count === total };
}

export const matchesSeriesFilter = (progress: SeriesProgress, filter: SeriesFilter) => (
  filter === "all" || (filter === "completed" ? progress.completed : progress.watched > 0 && !progress.completed)
);

export const seriesProgressLabel = (progress: SeriesProgress) => (
  progress.completed ? "Seri tamamlandı" : `${progress.watched}/${progress.total} izlendi`
);

export const seriesEmptyMessage = (filter: SeriesFilter) => filter === "completed"
  ? "Bir serinin bütün filmlerini izlediğinde burada görünecek."
  : filter === "progress" ? "İzlemeye başladığın seriler burada görünecek."
    : "Aramana uygun seri bulunamadı.";
