/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface Studio {
  id: string;
  name: string;
  accentColor: string;
  description: string;
}

export interface Season {
  number: number;
  episodeCount: number;
  overview?: string;
}

export interface Director {
  id: string;
  tmdbId: number;
  name: string;
  imageUrl: string;
  description: string;
  awards: string;
  masterpieces: string;
}

export interface Media {
  id: string;
  title: string;
  type: "movie" | "show";
  year: number;
  genres: string[];
  rating: number; // e.g., 8.9
  runtime?: string; // e.g., "2s 46dk" for movies or "4 Sezon" for shows
  overview: string;
  backdropUrl: string;
  /** Card-safe high quality landscape image. */
  cardBackdropUrl?: string;
  /** Fullscreen hero quality landscape image. */
  heroBackdropUrl?: string;
  posterUrl: string;
  studio: string; // Studio ID, e.g. "warner_bros", "hbo", "netflix" etc.
  director?: string;
  cast?: string[];
  seasons?: Season[];
  collectionId?: string; // e.g., "dolan_collection" or "scifi_classics"
  backdropGradient?: string; // Premium overlay ambient mood gradient
  isSaliExclusive?: boolean;
  isPopular?: boolean;
  isFeatured?: boolean;
  popularityScore: number; // 1-100
  originalTitle?: string;
  localizedTitle?: string;
  englishTitle?: string;
  searchTitles?: string[];
  awards?: string; // e.g. "3 Oscar Ödülü"
  tmdbId?: number;
  releaseDate?: string;
  certification?: string;
  mediaSource?: string;
  studioName?: string;
  studioLogoUrl?: string;
  clearLogoUrl?: string;
  imdbRating?: number;
  tmdbRating?: number;
  criticRating?: number;
  videoUrl?: string;
  streamUrl?: string;
  trailerUrl?: string;
  realDebridLink?: string;
}

export interface Collection {
  id: string;
  title: string;
  originalTitle?: string;
  searchTitles?: string[];
  description: string;
  backdropUrl: string;
  mediaIds: string[];
  mediaItems?: Media[];
  posterUrl?: string;
  tmdbId?: number;
  popularityScore?: number;
}

export type ActiveTab = 
  | "home" 
  | "movies" 
  | "shows" 
  | "hubs" 
  | "collections" 
  | "directors"
  | "watchlist"
  | "device";

export interface AppState {
  activeTab: ActiveTab;
  selectedMedia: Media | null; // Currently selected in Hero / Details
  focusedMediaId: string | null; // For keyboard navigation highlighting
  focusedRowIndex: number;
  focusedColIndex: number;
  watchlistIds: string[];
  selectedHubId: string | null; // e.g. "marvel", "a24", "hbo"
  selectedCollectionId: string | null;
}
