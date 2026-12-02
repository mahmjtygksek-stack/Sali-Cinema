import React, { useEffect, useMemo, useRef, useState } from "react";
import { Media } from "../types";
import { AnimatePresence, motion } from "motion/react";
import {
  X,
  Star,
  Play,
  Plus,
  Check,
  AlertCircle,
  Calendar,
  Clock,
  Film,
  KeyRound,
  Link2,
  Loader2,
  Tv,
  BadgeCheck,
  Diamond,
  Info,
  Users,
  Layers,
  Sparkles,
  ChevronDown
} from "lucide-react";
import { EmbyPlayer, PlayerSource } from "./EmbyPlayer";
import { AiSubtitleAvailabilityBadge } from "./AiSubtitleAvailabilityBadge";
import { PersonalSourcePicker } from "./PersonalSourcePicker";
import { SourceProvidersPanel } from "./SourceProvidersPanel";
import { SourceSubtitleBadge } from "./SourceSubtitleBadge";
import { createSourceSubtitleCheckScope, getSourceSubtitleCheckKey, getSourceProviderWarnings, isManualSourceLink, mergeSourceSuggestions, type DebridProvider, type EmbeddedTurkishSubtitleInfo } from "../services/sourceProviders";

interface DetailViewProps {
  media: Media;
  isWatchlisted: boolean;
  onToggleWatchlist: () => void;
  onClose: () => void;
  onOpenPlayer?: (source: PlayerSource) => void;
  onResolveRealDebrid?: (request: {
    media: Media;
    link: string;
    password?: string;
    token?: string;
    debridProvider?: DebridProvider;
    allDebridToken?: string;
    seasonNumber?: number;
    episodeNumber?: number;
  }) => Promise<{ ok: boolean; error?: string }>;
  isExternalPlayerOpen?: boolean;
  /**
   * Kabuk modu: LivingInfoView için görünmez çalışır; ekrana yalnızca Kaynak
   * Merkezi overlay'ini çizer, mount olur olmaz oynatma akışını başlatır ve
   * akış kapandığında kendini kapatır.
   */
  sourceCenterOnly?: boolean;
  /**
   * Kabuk modunda dizi bölümü: verilirse akış handlePlay yerine doğrudan bu
   * bölümün Real-Debrid aramasıyla başlar (LivingInfoView'daki Bölüm Seç
   * panelinden gelir — eski tam ekran detay hiç görünmez).
   */
  initialEpisode?: {
    seasonNumber: number;
    episodeNumber: number;
    episodeTitle?: string;
    stillUrl?: string;
    airDate?: string;
    runtimeMin?: number;
  };
}

type ExtraMediaFields = Media & {
  certification?: string;
  tmdbRating?: number;
  imdbRating?: number;
  criticRating?: number;
  mediaSource?: string;
  awards?: string;
  clearLogoUrl?: string;
  logoUrl?: string;
  videoUrl?: string;
  streamUrl?: string;
  trailerUrl?: string;
  realDebridLink?: string;
};

type RealDebridSuggestion = {
  debridProvider?: DebridProvider;
  streamUrl?: string;
  sourceLink?: string;
  savedSource?: boolean;
  savedSourceId?: string;
  savedAt?: string;
  transcodeAudioUrl?: string | null;
  nativeSessionId?: string;
  nativePlayback?: boolean;
  filename?: string;
  host?: string;
  mimeType?: string;
  filesize?: number;
  embeddedTurkishSubtitle?: EmbeddedTurkishSubtitleInfo;
  subtitleCheckStatus?: "checking" | "unknown";
  durationSeconds?: number;
  matchScore?: number;
  matchSource?: string;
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

type RealDebridPlaybackContext = {
  mediaKey: string;
  tmdbId?: number;
  title: string;
  originalTitle?: string;
  type?: "movie" | "show";
  year?: number;
  poster?: string;
  runtimeSeconds?: number;
  seasonNumber?: number;
  episodeNumber?: number;
  episodeTitle?: string;
  subtitle?: string;
};

type TmdbCastMember = {
  id: number;
  name: string;
  character?: string;
  profile_path?: string | null;
  order?: number;
};

const formatSourceBytes = (value?: number) => {
  const bytes = Number(value || 0);
  if (!Number.isFinite(bytes) || bytes <= 0) return "Bilinmiyor";

  const units = ["B", "KB", "MB", "GB", "TB"];
  let size = bytes;
  let unitIndex = 0;

  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex += 1;
  }

  return (size >= 10 || unitIndex === 0 ? size.toFixed(0) : size.toFixed(1)) + " " + units[unitIndex];
};

const getSourceQualityBadges = (source: { filename?: string; matchSource?: string; host?: string; audioCompatibility?: { status?: string }; sourceProfile?: { label?: string } } = {}) => {
  const name = [source.filename || "", source.matchSource || "", source.host || ""].join(" ").toLowerCase();
  const badges: string[] = [];

  if (/2160p|4k|uhd/.test(name)) badges.push("4K");
  else if (/1080p|fhd/.test(name)) badges.push("1080p");
  else if (/720p/.test(name)) badges.push("720p");

  if (/comet/.test(name)) badges.push("COMET");
  if (/prowlarr/.test(name)) badges.push("PROWLARR");
  if (/hdr10|hdr|dolby[ ._-]?vision|dv\b/.test(name)) badges.push("HDR");
  if (/remux/.test(name)) badges.push("REMUX");
  else if (/bluray|blu[ ._-]?ray|bdrip/.test(name)) badges.push("BluRay");
  else if (/web[ ._-]?dl|webrip|web/.test(name)) badges.push("WEB");

  if (/x265|h265|hevc/.test(name)) badges.push("x265");
  else if (/x264|h264|avc/.test(name)) badges.push("x264");

  if (source.audioCompatibility?.status === "unsupported") badges.push("Audio Fix");
  if (source.sourceProfile?.label && !badges.includes(source.sourceProfile.label)) badges.push(source.sourceProfile.label);
  if (!badges.length) badges.push("RD Cloud");

  return badges.slice(0, 5);
};

const getSourceConfidenceLabel = (score?: number) => {
  const safeScore = Number(score || 0);
  if (!Number.isFinite(safeScore) || safeScore <= 0) return "Cloud eşleşmesi";
  if (safeScore >= 1) return "Çok güçlü eşleşme";
  if (safeScore >= 0.68) return "Güvenli eşleşme";
  return "Yakın eşleşme";
};

const getSourceResolutionLabel = (source: RealDebridSuggestion = {}) => {
  const name = [source.filename || "", source.sourceProfile?.label || ""].join(" ").toLowerCase();
  if (/2160p|4k|uhd/.test(name)) return "4K";
  if (/1080p|fhd/.test(name)) return "1080p";
  if (/720p/.test(name)) return "720p";
  if (/480p|sd/.test(name)) return "SD";
  return source.sourceProfile?.label || "Auto";
};

const getSourceStatusLabel = (source: RealDebridSuggestion = {}) => {
  if (source.sourceLink?.startsWith("personal:")) return "[KAYITLI]";
  if (source.sourceLink?.startsWith("addon:")) return "[SAĞLAYICI]";
  if (/zurg|local/i.test(String(source.host || source.matchSource || ""))) return "[LOCAL]";
  if (source.savedSource) return "[KAYITLI]";
  if (source.debridProvider === "alldebrid") return source.streamUrl ? "[AD ready]" : "[AD add]";
  if (source.streamUrl) return "[RD ready]";
  if (source.sourceLink) return "[RD add]";
  return "[RD]";
};

const getSourceProviderName = (source: RealDebridSuggestion = {}) => {
  if (source.sourceLink?.startsWith("personal:")) return "PC Dosyası";
  const host = String(source.host || "").trim();
  if (/zurg|local/i.test(`${host} ${source.matchSource || ""}`)) return "Zurg Local";
  if (/comet/i.test(host)) return "Comet";
  if (/torrentio/i.test(host)) return "Torrentio";
  if (/prowlarr/i.test(host)) return "Prowlarr";
  if (/download/i.test(String(source.matchSource || ""))) return "Downloads";
  return host || (source.debridProvider === "alldebrid" ? "AllDebrid" : "Real-Debrid");
};

const getSourcePickerTitle = (sources: RealDebridSuggestion[], provider: DebridProvider = "realdebrid") => {
  const names = Array.from(new Set(sources.map(getSourceProviderName).filter(Boolean)));
  if (sources.some((source) => source.sourceLink?.startsWith("personal:"))) return "Kayıtlı Kaynaklar";
  if (sources.some((source) => source.debridProvider === "alldebrid")) return sources.some((source) => source.savedSource) ? "Kayıtlı Kaynaklar" : "AllDebrid";
  if (sources.some((source) => source.savedSource)) return "Kayıtlı Kaynaklar | RD";
  if (names.some((name) => /zurg|local/i.test(name))) return "Zurg Local | Tak Oynat";
  if (names.some((name) => /comet/i.test(name))) return "Comet | ElfHosted | RD";
  if (names.some((name) => /torrentio/i.test(name))) return "Torrentio RD";
  if (names.some((name) => /prowlarr/i.test(name))) return "Prowlarr | RD";
  return sources.length ? "Real-Debrid Cloud" : provider === "alldebrid" ? "Manuel Kaynak | AD" : "Manuel Kaynak | RD";
};

const getSourceTechnicalFacts = (source: RealDebridSuggestion = {}) => {
  const name = String(source.filename || "").toLowerCase();
  const facts: string[] = [];

  if (/hevc|h\.?265|x265/.test(name)) facts.push("HEVC");
  else if (/avc|h\.?264|x264/.test(name)) facts.push("AVC");

  if (/truehd|atmos/.test(name)) facts.push("TrueHD/Atmos");
  else if (/eac3|e-ac-3|ddp|dolby digital plus/.test(name)) facts.push("Dolby Digital Plus");
  else if (/dts/.test(name)) facts.push("DTS");
  else if (/aac/.test(name)) facts.push("AAC");

  if (/remux/.test(name)) facts.push("REMUX");
  else if (/blu[ ._-]?ray|bdrip/.test(name)) facts.push("BluRay");
  else if (/web[ ._-]?dl|webrip|web/.test(name)) facts.push("WEB");

  const size = formatSourceBytes(source.filesize);
  if (size) facts.push(size);

  if (typeof source.matchScore === "number" && source.matchScore > 0) {
    facts.push(getSourceConfidenceLabel(source.matchScore));
  }

  return facts.slice(0, 5);
};

type TmdbItem = {
  id: number;
  title?: string;
  name?: string;
  original_title?: string;
  original_name?: string;
  overview?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  release_date?: string;
  first_air_date?: string;
  vote_average?: number;
  media_type?: "movie" | "tv";
};

type TmdbSeason = {
  id?: number;
  name?: string;
  overview?: string;
  poster_path?: string | null;
  air_date?: string;
  episode_count?: number;
  season_number?: number;
  vote_average?: number;
};

type TmdbEpisode = {
  id?: number;
  name?: string;
  overview?: string;
  still_path?: string | null;
  air_date?: string;
  episode_number?: number;
  runtime?: number;
  vote_average?: number;
};

type DetailSeason = {
  id: string;
  number: number;
  name: string;
  overview: string;
  posterUrl: string;
  airDate?: string;
  episodeCount: number;
  rating?: number;
};

type DetailEpisode = {
  id: string;
  seasonNumber: number;
  number: number;
  title: string;
  overview: string;
  stillUrl: string;
  airDate?: string;
  runtime?: string;
  rating?: number;
};

type DetailRemoteData = {
  cast: TmdbCastMember[];
  seasons: DetailSeason[];
  collectionItems: Media[];
  similarItems: Media[];
  loading: boolean;
};

function buildFallbackEpisodeItems(media: ExtraMediaFields, season: DetailSeason): DetailEpisode[] {
  const count = Math.min(Math.max(Number(season.episodeCount || 0), 0), 48);
  if (!count) return [];

  return Array.from({ length: count }, (_, index) => {
    const number = index + 1;

    return {
      id: `${media.id}-season-${season.number}-episode-${number}`,
      seasonNumber: season.number,
      number,
      title: `${number}. Bölüm`,
      overview: `${media.title} ${season.number}. sezon ${number}. bölüm.`,
      stillUrl: season.posterUrl || media.backdropUrl || media.posterUrl || "",
      airDate: season.airDate,
      runtime: "",
      rating: season.rating
    };
  });
}

const TMDB_API_BASE = "https://api.themoviedb.org/3";
const TMDB_IMAGE_BASE = "https://image.tmdb.org/t/p";
const TMDB_TOKEN = import.meta.env.VITE_TMDB_TOKEN || import.meta.env.TMDB_TOKEN || "";

const imageUrl = (path?: string | null, size = "w500") => {
  if (!path) return "";
  return `${TMDB_IMAGE_BASE}/${size}${path}`;
};

const normalize = (value = "") =>
  value
    .toLowerCase()
    .replace(/^the\s+/, "")
    .replace(/[^a-z0-9ğüşıöç]+/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

const formatRating = (value?: number) => {
  if (typeof value !== "number" || Number.isNaN(value)) return "0.0";
  return value.toFixed(1);
};

const getSourceLabel = (media: ExtraMediaFields) => {
  if (media.mediaSource) return media.mediaSource;
  if (media.studio === "netflix") return "NETFLIX";
  if (media.studio === "hbo") return "HBO / MAX";
  if (media.studio === "a24") return "A24";
  if (media.studio === "marvel_studios") return "MARVEL";
  if (media.studio === "dc_studios") return "DC";
  return media.type === "show" ? "DİZİ" : "FİLM";
};

const getCertification = (media: ExtraMediaFields) => {
  if (media.certification) return media.certification;
  if (media.type === "show") return "TV";
  return "16+";
};

const getRuntime = (media: ExtraMediaFields) => {
  if (media.runtime) return media.runtime;
  return media.type === "show" ? "Dizi" : "Film";
};

const runtimeToSeconds = (media: ExtraMediaFields) => {
  if (media.type === "show" || !media.runtime) return undefined;

  const runtime = media.runtime.toLowerCase();
  const hours = Number(runtime.match(/(\d+)\s*(?:s|sa|saat|h)/)?.[1] || 0);
  const minutes = Number(runtime.match(/(\d+)\s*(?:dk|dak|dakika|min|m)\b/)?.[1] || 0);

  if (hours > 0 || minutes > 0) {
    return hours * 3600 + minutes * 60;
  }

  return undefined;
};

const minutesToRuntimeLabel = (minutes?: number) => {
  if (!minutes || !Number.isFinite(minutes) || minutes <= 0) return "";

  const hours = Math.floor(minutes / 60);
  const rest = Math.round(minutes % 60);

  if (hours > 0 && rest > 0) return `${hours}s ${String(rest).padStart(2, "0")}dk`;
  if (hours > 0) return `${hours}s`;
  return `${rest}dk`;
};

const getTypeLabel = (media: ExtraMediaFields) => {
  return media.type === "show" ? "Dizi" : "Film";
};

const getStudioLabel = (studio?: string) => {
  switch (studio) {
    case "marvel_studios":
      return "Marvel";
    case "dc_studios":
      return "DC";
    case "netflix":
      return "Netflix";
    case "hbo":
      return "HBO / Max";
    case "a24":
      return "A24";
    default:
      return studio || "Sali Cinema";
  }
};

async function tmdbFetch(pathname: string, params: Record<string, string | number | undefined> = {}) {
  if (!TMDB_TOKEN) return null;

  const url = new URL(`${TMDB_API_BASE}${pathname}`);

  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== "") {
      url.searchParams.set(key, String(value));
    }
  });

  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${TMDB_TOKEN}`,
      accept: "application/json"
    }
  });

  if (!response.ok) return null;
  return response.json();
}

function tmdbItemToMedia(item: TmdbItem, source: ExtraMediaFields, fallbackType?: "movie" | "show"): Media {
  const isShow = item.media_type === "tv" || fallbackType === "show";
  const title = item.title || item.name || source.title;
  const originalTitle = item.original_title || item.original_name || title;
  const date = item.release_date || item.first_air_date || "";
  const posterUrl = imageUrl(item.poster_path, "w500");
  const backdropUrl = imageUrl(item.backdrop_path || item.poster_path, "w1280");

  return {
    id: `detail-related-${isShow ? "tv" : "movie"}-${item.id}`,
    tmdbId: item.id,
    title,
    originalTitle,
    type: isShow ? "show" : "movie",
    year: date ? Number(date.slice(0, 4)) : 0,
    genres: [isShow ? "Dizi" : "Film"],
    rating: Number((item.vote_average || 0).toFixed(1)),
    runtime: isShow ? "Dizi" : "Film",
    overview: item.overview || `${title}, benzer yapımlar arasında yer alan bir içeriktir.`,
    backdropUrl,
    posterUrl,
    studio: source.studio,
    cast: [],
    backdropGradient: source.backdropGradient || "from-zinc-950 via-black to-black",
    mediaSource: source.mediaSource,
    isPopular: true,
    isFeatured: false,
    popularityScore: Number(item.vote_average || 0)
  } as Media;
}

function dedupeMedia(items: Media[]) {
  const seen = new Set<string>();

  return items.filter((item) => {
    const key = item.tmdbId ? `${item.type}-${item.tmdbId}` : normalize(item.originalTitle || item.title || item.id);
    if (seen.has(key)) return false;
    seen.add(key);
    return Boolean(item.posterUrl || item.backdropUrl);
  });
}

export const DetailView: React.FC<DetailViewProps> = ({
  media,
  isWatchlisted,
  onToggleWatchlist,
  onClose,
  onOpenPlayer,
  onResolveRealDebrid,
  isExternalPlayerOpen = false,
  sourceCenterOnly = false,
  initialEpisode
}) => {
  const [activeMedia, setActiveMedia] = useState<ExtraMediaFields>(media as ExtraMediaFields);
  const [remoteData, setRemoteData] = useState<DetailRemoteData>({
    cast: [],
    seasons: [],
    collectionItems: [],
    similarItems: [],
    loading: false
  });
  const shellStartedRef = useRef(false);
  const shellHadActivityRef = useRef(false);
  const [selectedSeasonNumber, setSelectedSeasonNumber] = useState<number | null>(null);
  const [openedSeasonNumber, setOpenedSeasonNumber] = useState<number | null>(null);
  const [seasonEpisodeCache, setSeasonEpisodeCache] = useState<Record<number, DetailEpisode[]>>({});
  const [episodeLoadingSeason, setEpisodeLoadingSeason] = useState<number | null>(null);
  const [playerSource, setPlayerSource] = useState<PlayerSource | null>(null);
  const [isRealDebridOpen, setIsRealDebridOpen] = useState(false);
  const [isSourceProvidersOpen, setIsSourceProvidersOpen] = useState(false);
  const [sourceProviderWarnings, setSourceProviderWarnings] = useState<string[]>([]);
  const [realDebridLink, setRealDebridLink] = useState("");
  const [realDebridPassword, setRealDebridPassword] = useState("");
  const [realDebridToken, setRealDebridToken] = useState("");
  const [allDebridToken, setAllDebridToken] = useState("");
  const [debridProvider, setDebridProvider] = useState<DebridProvider>("realdebrid");
  const [realDebridError, setRealDebridError] = useState("");
  const [realDebridSuggestions, setRealDebridSuggestions] = useState<RealDebridSuggestion[]>([]);
  const [realDebridContext, setRealDebridContext] = useState<RealDebridPlaybackContext | null>(null);
  const [isRealDebridResolving, setIsRealDebridResolving] = useState(false);
  const [isPersonalSourceBusy, setIsPersonalSourceBusy] = useState(false);
  const [isRealDebridAutoResolving, setIsRealDebridAutoResolving] = useState(false);
  const [realDebridPendingMessage, setRealDebridPendingMessage] = useState("");

  const detailOverlayRef = useRef<HTMLDivElement | null>(null);
  const realDebridLinkRef = useRef("");
  const realDebridResolveRef = useRef<() => Promise<void>>(async () => {});
  const realDebridAutoRequestRef = useRef(0);
  const realDebridAutoAbortRef = useRef<AbortController | null>(null);
  const personalResolveAbortRef = useRef<AbortController | null>(null);
  const sourceProvidersOpenRef = useRef(false);
  const sourceSubtitleRowsRef = useRef<HTMLDivElement | null>(null);
  const sourceSubtitleScopeRef = useRef<ReturnType<typeof createSourceSubtitleCheckScope> | null>(null);
  const sourceSubtitleSuggestionsRef = useRef(realDebridSuggestions);
  sourceSubtitleSuggestionsRef.current = realDebridSuggestions;

  useEffect(() => {
    const nextMedia = media as ExtraMediaFields;
    setActiveMedia(nextMedia);
    setSelectedSeasonNumber(null);
    setOpenedSeasonNumber(null);
    setSeasonEpisodeCache({});
    setEpisodeLoadingSeason(null);
    setRealDebridContext(null);
    setRemoteData({
      cast: [],
      seasons: [],
      collectionItems: [],
      similarItems: [],
      loading: Boolean(nextMedia.tmdbId && TMDB_TOKEN)
    });
  }, [media]);

  useEffect(() => {
    realDebridLinkRef.current = realDebridLink;
  }, [realDebridLink]);

  useEffect(() => () => {
    realDebridAutoRequestRef.current += 1;
    realDebridAutoAbortRef.current?.abort();
    realDebridAutoAbortRef.current = null;
    personalResolveAbortRef.current?.abort();
  }, []);

  useEffect(() => {
    let style = document.getElementById("sali-detail-compact-layout-style") as HTMLStyleElement | null;

    if (!style) {
      style = document.createElement("style");
      style.id = "sali-detail-compact-layout-style";
      document.head.appendChild(style);
    }

    style.textContent = `
      [data-sali-detail-screen="true"] {
        scroll-padding-top: 1.5rem !important;
      }

      [data-sali-detail-screen="true"] > section:first-of-type {
        min-height: 58vh !important;
        padding-top: 3.2vh !important;
        padding-bottom: 0.5vh !important;
        gap: 2rem !important;
      }

      [data-sali-detail-screen="true"] h1 {
        font-size: clamp(2.9rem, 4.35vw, 5.35rem) !important;
        line-height: 0.88 !important;
        letter-spacing: -0.075em !important;
        max-width: 58rem !important;
        margin-bottom: 0.9rem !important;
      }

      [data-sali-detail-screen="true"] h1 ~ p {
        display: -webkit-box !important;
        -webkit-line-clamp: 4 !important;
        -webkit-box-orient: vertical !important;
        overflow: hidden !important;
        max-width: 54rem !important;
        font-size: clamp(0.94rem, 1vw, 1.08rem) !important;
        line-height: 1.45 !important;
        margin-top: 0.85rem !important;
        margin-bottom: 0.9rem !important;
      }

      [data-sali-detail-screen="true"] [data-detail-horizontal-row="true"]:first-of-type {
        max-width: min(50vw, 47rem) !important;
        gap: 0.55rem !important;
        padding-bottom: 0.25rem !important;
      }

      [data-sali-detail-screen="true"] [data-detail-horizontal-row="true"]:first-of-type > * {
        width: 6.15rem !important;
        min-width: 6.15rem !important;
        padding: 0.35rem !important;
      }

      [data-sali-detail-screen="true"] [data-detail-horizontal-row="true"]:first-of-type img {
        height: 5.7rem !important;
        object-fit: cover !important;
      }

      [data-sali-detail-screen="true"] [class*="grid-cols-3"] {
        gap: 0.65rem !important;
        margin-top: 0.7rem !important;
        margin-bottom: 0.75rem !important;
      }

      [data-sali-detail-screen="true"] [class*="grid-cols-3"] > * {
        min-height: 4.15rem !important;
        padding-top: 0.65rem !important;
        padding-bottom: 0.65rem !important;
      }

      [data-sali-detail-screen="true"] aside img {
        max-height: 42vh !important;
        object-fit: cover !important;
      }

      [data-sali-detail-screen="true"] aside {
        transform: scale(0.92) !important;
        transform-origin: center right !important;
      }

      [data-sali-detail-screen="true"] > section:not(:first-of-type) {
        margin-top: -5.2vh !important;
        padding-top: 0 !important;
      }

      @media (max-height: 900px) {
        [data-sali-detail-screen="true"] > section:first-of-type {
          min-height: 56vh !important;
          padding-top: 2.7vh !important;
        }

        [data-sali-detail-screen="true"] h1 {
          font-size: clamp(2.55rem, 4vw, 4.75rem) !important;
        }

        [data-sali-detail-screen="true"] h1 ~ p {
          -webkit-line-clamp: 2 !important;
        }

        [data-sali-detail-screen="true"] aside {
          transform: scale(0.86) !important;
        }

        [data-sali-detail-screen="true"] > section:not(:first-of-type) {
          margin-top: -7vh !important;
        }
      }
    `;

    return () => {};
  }, []);

  useEffect(() => {
    const overlay = detailOverlayRef.current;
    if (!overlay) return;

    const markLayout = () => {
      overlay.dataset.saliDetailFit = "true";

      const children = Array.from(overlay.children).filter(
        (item): item is HTMLElement => item instanceof HTMLElement
      );

      const hero = children.find((item) => item.querySelector("h1")) || null;
      if (!hero) return;

      hero.dataset.saliDetailHero = "true";

      children.forEach((item) => {
        if (item !== hero && item.querySelector("[data-detail-horizontal-row='true']")) {
          item.dataset.saliDetailLower = "true";
        }
      });

      const overview = Array.from(hero.querySelectorAll<HTMLParagraphElement>("p"))
        .filter((item) => (item.textContent || "").trim().length > 90)
        .sort((a, b) => (b.textContent || "").length - (a.textContent || "").length)[0];

      if (overview) {
        overview.dataset.saliDetailOverview = "true";
      }

      const rows = Array.from(
        hero.querySelectorAll<HTMLElement>("[data-detail-horizontal-row='true']")
      );

      const castRow = rows[0] || null;
      if (castRow) {
        castRow.dataset.saliDetailCastRow = "true";
      }

      const buttons = Array.from(hero.querySelectorAll<HTMLButtonElement>("button"));
      const actionButtons = buttons.filter((button) => {
        const text = (button.textContent || "")
          .normalize("NFD")
          .replace(/[\\u0300-\\u036f]/g, "")
          .toUpperCase();

        return text.includes("OYNAT") || text.includes("LISTEYE");
      });

      const actionParent = actionButtons[0]?.parentElement;
      if (actionParent instanceof HTMLElement) {
        actionParent.dataset.saliDetailActions = "true";
      }

      const aside = hero.querySelector<HTMLElement>("aside");
      if (aside) {
        aside.dataset.saliDetailAside = "true";
      }
    };

    markLayout();

    const timer = window.setTimeout(markLayout, 160);

    let style = document.getElementById("sali-detail-fit-layout-v2-style") as HTMLStyleElement | null;

    if (!style) {
      style = document.createElement("style");
      style.id = "sali-detail-fit-layout-v2-style";
      document.head.appendChild(style);
    }

    style.textContent = `
      [data-sali-detail-fit="true"] {
        scroll-padding-top: 1rem !important;
      }

      [data-sali-detail-hero="true"] {
        min-height: 42vh !important;
        padding-top: 2.4vh !important;
        padding-bottom: 0 !important;
        gap: 1.4rem !important;
      }

      [data-sali-detail-hero="true"] h1 {
        font-size: clamp(2.35rem, 3.55vw, 4.55rem) !important;
        line-height: 0.9 !important;
        letter-spacing: -0.075em !important;
        max-width: 52rem !important;
        margin-bottom: 0.55rem !important;
      }

      [data-sali-detail-overview="true"] {
        display: -webkit-box !important;
        -webkit-line-clamp: 2 !important;
        -webkit-box-orient: vertical !important;
        overflow: hidden !important;
        max-width: 49rem !important;
        font-size: 0.95rem !important;
        line-height: 1.3 !important;
        margin-top: 0.55rem !important;
        margin-bottom: 0.35rem !important;
      }

      [data-sali-detail-cast-row="true"] {
        max-width: min(61rem, 58vw) !important;
        gap: 0.78rem !important;
        padding: 0.72rem 0.72rem 0.72rem 0.58rem !important;
        margin-top: -0.32rem !important;
      }

      [data-sali-detail-cast-row="true"] > * {
        width: 15.6rem !important;
        min-width: 15.6rem !important;
        min-height: 8.05rem !important;
        padding: 0.52rem !important;
        border-radius: 1.25rem !important;
      }

      [data-sali-detail-cast-row="true"] img {
        height: 7.05rem !important;
        width: 4.7rem !important;
        object-fit: cover !important;
        object-position: center top !important;
        border-radius: 0.9rem !important;
      }

      [data-sali-detail-hero="true"] [class*="grid-cols-3"] {
        max-width: 41rem !important;
        gap: 0.5rem !important;
        margin-top: 0.55rem !important;
        margin-bottom: 0.55rem !important;
      }

      [data-sali-detail-hero="true"] [class*="grid-cols-3"] > * {
        min-height: 3.05rem !important;
        padding-top: 0.38rem !important;
        padding-bottom: 0.38rem !important;
      }

      [data-sali-detail-actions="true"] {
        gap: 0.5rem !important;
        margin-top: 0.25rem !important;
      }

      [data-sali-detail-actions="true"] button {
        height: 2.35rem !important;
        padding-left: 1rem !important;
        padding-right: 1rem !important;
        font-size: 0.68rem !important;
      }

      [data-sali-detail-aside="true"] {
        transform: scale(0.78) !important;
        transform-origin: center right !important;
      }

      [data-sali-detail-aside="true"] img {
        max-height: 34vh !important;
        object-fit: cover !important;
      }

      [data-sali-detail-lower="true"] {
        margin-top: 0.8rem !important;
        padding-top: 0 !important;
      }

      @media (max-height: 900px) {
        [data-sali-detail-hero="true"] {
          min-height: 40vh !important;
          padding-top: 1.8vh !important;
        }

        [data-sali-detail-hero="true"] h1 {
          font-size: clamp(2.1rem, 3.25vw, 4rem) !important;
        }

        [data-sali-detail-overview="true"] {
          -webkit-line-clamp: 2 !important;
          font-size: 0.9rem !important;
          line-height: 1.32 !important;
        }

        [data-sali-detail-cast-row="true"] > * {
          width: 14.25rem !important;
          min-width: 14.25rem !important;
          min-height: 7.35rem !important;
        }

        [data-sali-detail-cast-row="true"] img {
          height: 6.35rem !important;
          width: 4.25rem !important;
        }

        [data-sali-detail-aside="true"] {
          transform: scale(0.72) !important;
        }

        [data-sali-detail-lower="true"] {
          margin-top: 0.4rem !important;
        }
      }

      @media (max-width: 900px) {
        [data-sali-detail-fit="true"] {
          scroll-padding-top: 0 !important;
          -webkit-overflow-scrolling: touch !important;
        }

        [data-sali-detail-hero="true"] {
          display: block !important;
          min-height: auto !important;
          padding: 4.75rem 1.25rem 1.25rem !important;
        }

        [data-sali-detail-hero="true"] > section {
          max-width: none !important;
          padding: 0 !important;
          justify-content: flex-start !important;
        }

        [data-sali-detail-hero="true"] h1 {
          max-width: 100% !important;
          margin-bottom: 0.75rem !important;
          font-size: clamp(2.35rem, 12vw, 3.55rem) !important;
          line-height: 0.94 !important;
          letter-spacing: -0.045em !important;
          overflow-wrap: anywhere !important;
        }

        [data-sali-detail-hero="true"] h1 ~ p,
        [data-sali-detail-overview="true"] {
          display: -webkit-box !important;
          max-width: 100% !important;
          margin-top: 1rem !important;
          margin-bottom: 0.8rem !important;
          font-size: 0.92rem !important;
          line-height: 1.48 !important;
          -webkit-line-clamp: 4 !important;
          -webkit-box-orient: vertical !important;
          overflow: hidden !important;
        }

        [data-sali-detail-hero="true"] aside,
        [data-sali-detail-aside="true"] {
          display: none !important;
        }

        [data-sali-detail-cast-row="true"] {
          max-width: calc(100vw - 1.25rem) !important;
          margin-right: -1.25rem !important;
          padding: 0.55rem 1.25rem 0.75rem 0.1rem !important;
          gap: 0.65rem !important;
          touch-action: pan-x pan-y !important;
          scroll-snap-type: x proximity !important;
        }

        [data-sali-detail-cast-row="true"] > * {
          width: min(76vw, 17rem) !important;
          min-width: min(76vw, 17rem) !important;
          min-height: 6.5rem !important;
          border-radius: 1rem !important;
          scroll-snap-align: start !important;
        }

        [data-sali-detail-cast-row="true"] img {
          width: 4rem !important;
          height: 5.5rem !important;
        }

        [data-sali-detail-hero="true"] [class*="grid-cols-3"] {
          width: 100% !important;
          max-width: none !important;
          grid-template-columns: repeat(3, minmax(0, 1fr)) !important;
          gap: 0.5rem !important;
        }

        [data-sali-detail-hero="true"] [class*="grid-cols-3"] > * {
          min-width: 0 !important;
          min-height: 4rem !important;
          padding: 0.65rem !important;
        }

        [data-sali-detail-actions="true"] {
          width: 100% !important;
          margin-top: 0.9rem !important;
          gap: 0.55rem !important;
        }

        [data-sali-detail-actions="true"] button {
          min-width: 0 !important;
          height: 2.75rem !important;
          padding-left: 0.9rem !important;
          padding-right: 0.9rem !important;
          font-size: 0.68rem !important;
        }

        [data-sali-detail-actions="true"] > div:last-child {
          display: none !important;
        }

        [data-sali-detail-lower="true"] {
          margin-top: 0 !important;
          padding-bottom: max(3rem, env(safe-area-inset-bottom)) !important;
        }

        [data-sali-detail-lower="true"] [data-detail-horizontal-row="true"] {
          touch-action: pan-x pan-y !important;
          scroll-snap-type: x proximity !important;
        }

        [data-sali-detail-lower="true"] [data-detail-horizontal-row="true"] > * {
          scroll-snap-align: start !important;
        }
      }
    `;

    return () => {
      window.clearTimeout(timer);
    };
  }, [activeMedia.id, remoteData.cast.length, remoteData.seasons.length, remoteData.collectionItems.length, remoteData.similarItems.length]);

  useEffect(() => {
    let style = document.getElementById("sali-detail-kinetic-title-style") as HTMLStyleElement | null;

    if (!style) {
      style = document.createElement("style");
      style.id = "sali-detail-kinetic-title-style";
      document.head.appendChild(style);
    }

    style.textContent = `
      .sali-detail-kinetic {
        --sali-kinetic-line: rgba(255, 255, 255, 0.13);
        --sali-kinetic-soft: rgba(255, 255, 255, 0.055);
        background: #030303 !important;
        isolation: isolate;
      }

      .sali-detail-kinetic .sali-detail-backdrop-image {
        opacity: 0.46 !important;
        filter: saturate(0.82) contrast(1.08) brightness(0.78);
        transform: scale(1.02) !important;
      }

      .sali-detail-kinetic .sali-detail-backdrop-shade {
        background:
          linear-gradient(90deg, rgba(0, 0, 0, 0.98) 0%, rgba(0, 0, 0, 0.84) 29%, rgba(0, 0, 0, 0.34) 60%, rgba(0, 0, 0, 0.82) 100%),
          linear-gradient(180deg, rgba(0, 0, 0, 0.22) 0%, rgba(0, 0, 0, 0.08) 45%, rgba(0, 0, 0, 0.96) 100%) !important;
      }

      .sali-detail-kinetic .sali-detail-backdrop-atmosphere {
        opacity: 0.72;
        background:
          radial-gradient(ellipse at 25% 18%, rgba(255, 255, 255, 0.075), transparent 31%),
          radial-gradient(ellipse at 70% 42%, rgba(255, 255, 255, 0.045), transparent 34%),
          linear-gradient(115deg, transparent 0 48%, rgba(255, 255, 255, 0.025) 48.2%, transparent 48.6%) !important;
      }

      @media (min-width: 901px) {
        .sali-detail-kinetic .sali-detail-hero-grid,
        .sali-detail-kinetic[data-sali-detail-fit="true"] [data-sali-detail-hero="true"] {
          display: grid !important;
          grid-template-columns: minmax(0, 1fr) minmax(16rem, 20vw) !important;
          min-height: 70vh !important;
          gap: clamp(1.5rem, 2.6vw, 3.5rem) !important;
          padding: clamp(2.4rem, 4.5vh, 4.75rem) 4.2vw 1.2rem !important;
        }

        .sali-detail-kinetic .sali-detail-main {
          display: grid !important;
          grid-template-columns: minmax(0, 1.06fr) minmax(19rem, 0.88fr) !important;
          grid-template-areas:
            "badges cast"
            "meta cast"
            "genres cast"
            "title cast"
            "original cast"
            "overview cast"
            "subtitle cast"
            "actions cast" !important;
          grid-auto-rows: min-content;
          align-content: center !important;
          column-gap: clamp(1.6rem, 2.5vw, 3.4rem) !important;
          width: 100%;
          max-width: none !important;
          min-width: 0;
          padding: 0 !important;
        }

        .sali-detail-kinetic .sali-detail-badges {
          grid-area: badges;
          margin: 0 0 0.85rem !important;
        }

        .sali-detail-kinetic .sali-detail-title {
          grid-area: title;
          width: min(100%, 52rem) !important;
          max-width: none !important;
          min-width: 0;
          margin-top: 0.7rem;
        }

        .sali-detail-kinetic .sali-detail-title h1 {
          width: 100% !important;
          max-width: none !important;
          margin: 0 !important;
          color: transparent !important;
          background-image:
            linear-gradient(180deg, rgba(255,255,255,0.68), rgba(255,255,255,0.12)),
            var(--sali-kinetic-backdrop) !important;
          background-blend-mode: screen !important;
          background-position: center 42% !important;
          background-size: 100vw 100vh !important;
          background-repeat: no-repeat !important;
          -webkit-background-clip: text !important;
          background-clip: text !important;
          filter: saturate(1.08) contrast(1.06) brightness(1.24);
          font-size: clamp(5.25rem, 7.8vw, 10.6rem) !important;
          font-weight: 900 !important;
          line-height: 0.73 !important;
          letter-spacing: -0.082em !important;
          text-transform: uppercase;
          text-wrap: balance;
          overflow-wrap: normal !important;
          text-shadow: none !important;
          -webkit-text-stroke: 1px rgba(255,255,255,0.22);
        }

        .sali-detail-kinetic .sali-detail-title--medium h1 {
          font-size: clamp(4.6rem, 6.4vw, 8.6rem) !important;
          line-height: 0.78 !important;
        }

        .sali-detail-kinetic .sali-detail-title--long h1 {
          font-size: clamp(3.5rem, 5vw, 6.8rem) !important;
          line-height: 0.82 !important;
          letter-spacing: -0.065em !important;
        }

        .sali-detail-kinetic .sali-detail-logo--source {
          display: none !important;
        }

        .sali-detail-kinetic .sali-detail-original {
          grid-area: original;
          margin-top: 0.8rem !important;
        }

        .sali-detail-kinetic .sali-detail-meta {
          grid-area: meta;
          margin: 0 !important;
          gap: 0.65rem 0.8rem !important;
          font-size: 0.88rem !important;
        }

        .sali-detail-kinetic .sali-detail-genres {
          grid-area: genres;
          margin: 0.65rem 0 0 !important;
        }

        .sali-detail-kinetic .sali-detail-overview {
          grid-area: overview;
          display: -webkit-box !important;
          max-width: 45rem !important;
          margin: 1.05rem 0 0 !important;
          overflow: hidden !important;
          color: rgba(255,255,255,0.66) !important;
          font-size: clamp(0.9rem, 0.95vw, 1.08rem) !important;
          font-weight: 500 !important;
          line-height: 1.48 !important;
          -webkit-box-orient: vertical !important;
          -webkit-line-clamp: 4 !important;
        }

        .sali-detail-kinetic .sali-detail-subtitle-badge {
          grid-area: subtitle;
          min-width: 0;
        }

        .sali-detail-kinetic .sali-detail-actions {
          grid-area: actions;
          margin: 1.2rem 0 0 !important;
          gap: 0.65rem !important;
        }

        .sali-detail-kinetic .sali-detail-actions button {
          height: 2.8rem !important;
          border-radius: 0.8rem !important;
          padding-inline: 1.2rem !important;
          font-size: 0.69rem !important;
        }

        .sali-detail-kinetic .sali-detail-cast {
          grid-area: cast;
          align-self: center;
          min-width: 0;
          margin: 0 !important;
          padding-top: 1.2rem;
        }

        .sali-detail-kinetic .sali-detail-cast > div:first-child {
          margin: 0 0 0.65rem !important;
        }

        .sali-detail-kinetic [data-sali-detail-cast-row="true"] {
          display: flex !important;
          flex-wrap: nowrap !important;
          width: 100% !important;
          max-width: none !important;
          gap: 0.55rem !important;
          margin: 0 !important;
          padding: 0.55rem !important;
          overflow-x: auto !important;
          overflow-y: hidden !important;
          border: 1px solid rgba(255,255,255,0.075);
          border-radius: 1.25rem;
          background: rgba(6,6,7,0.38);
          box-shadow: inset 0 1px 0 rgba(255,255,255,0.035), 0 24px 70px rgba(0,0,0,0.3);
          backdrop-filter: blur(22px);
        }

        .sali-detail-kinetic [data-sali-detail-cast-row="true"] > * {
          display: flex !important;
          flex-direction: column !important;
          width: calc((100% - 1.65rem) / 4) !important;
          min-width: calc((100% - 1.65rem) / 4) !important;
          height: clamp(13rem, 24vh, 18rem) !important;
          min-height: 0 !important;
          padding: 0 !important;
          overflow: hidden !important;
          border-radius: 0.95rem !important;
          border-color: rgba(255,255,255,0.08) !important;
          background: rgba(255,255,255,0.035) !important;
        }

        .sali-detail-kinetic .sali-detail-cast-photo {
          width: 100% !important;
          height: 68% !important;
          flex: 0 0 68% !important;
          border-radius: 0 !important;
        }

        .sali-detail-kinetic [data-sali-detail-cast-row="true"] img {
          width: 100% !important;
          height: 100% !important;
          max-height: none !important;
          border-radius: 0 !important;
          object-fit: cover !important;
          object-position: center top !important;
          filter: saturate(0.88) contrast(1.04);
        }

        .sali-detail-kinetic .sali-detail-cast-copy {
          justify-content: flex-start !important;
          min-height: 0;
          padding: 0.78rem 0.72rem !important;
        }

        .sali-detail-kinetic .sali-detail-cast-copy > div:first-child {
          display: none !important;
        }

        .sali-detail-kinetic [data-sali-detail-focus-type="cast"][data-sali-detail-active="true"] {
          transform: translateY(-0.22rem) scale(1.015) !important;
          border-color: rgba(255,255,255,0.92) !important;
          box-shadow:
            0 0 0 2px rgba(255,255,255,0.92),
            0 0 0 5px rgba(255,255,255,0.08),
            0 24px 70px rgba(0,0,0,0.58) !important;
        }

        .sali-detail-kinetic .sali-detail-aside,
        .sali-detail-kinetic [data-sali-detail-aside="true"] {
          align-self: center !important;
          padding: 0 !important;
          transform: none !important;
        }

        .sali-detail-kinetic .sali-detail-aside > div {
          width: 100%;
          max-width: 17.5rem !important;
        }

        .sali-detail-kinetic .sali-detail-aside img {
          width: 100% !important;
          max-height: min(42vh, 31rem) !important;
          object-fit: cover !important;
        }

        .sali-detail-kinetic .sali-detail-poster-frame {
          border-radius: 1.15rem !important;
          border-color: rgba(255,255,255,0.16) !important;
          box-shadow: 0 30px 100px rgba(0,0,0,0.72) !important;
        }

        .sali-detail-kinetic .sali-detail-facts {
          margin-top: 0.7rem !important;
          border-radius: 1rem !important;
          background: rgba(5,5,6,0.48) !important;
        }

        .sali-detail-kinetic .sali-detail-scores {
          width: 100% !important;
          max-width: none !important;
          grid-template-columns: repeat(3, minmax(0, 1fr)) !important;
          gap: 1px !important;
          margin: 0.7rem 0 0 !important;
          overflow: hidden;
          border: 1px solid rgba(255,255,255,0.08);
          border-radius: 1rem;
          background: rgba(255,255,255,0.08);
          backdrop-filter: blur(18px);
        }

        .sali-detail-kinetic .sali-detail-scores > * {
          min-width: 0 !important;
          min-height: 0 !important;
          padding: 0.72rem 0.65rem !important;
          border: 0 !important;
          border-radius: 0 !important;
          background: rgba(3,3,4,0.72) !important;
        }

        .sali-detail-kinetic .sali-detail-scores [class*="text-3xl"] {
          margin-top: 0.25rem !important;
          font-size: 1.4rem !important;
        }

        .sali-detail-kinetic .sali-detail-scores--mobile {
          display: none !important;
        }

        .sali-detail-kinetic [data-sali-detail-lower="true"] {
          margin-top: -1.8rem !important;
          padding-top: 0 !important;
          padding-bottom: 2.5rem !important;
        }

        .sali-detail-kinetic [data-sali-detail-lower="true"] section {
          padding-left: 4.2vw !important;
          padding-right: 4.2vw !important;
        }

        .sali-detail-kinetic [data-sali-detail-lower="true"] [data-detail-horizontal-row="true"] > * {
          width: clamp(7.7rem, 8.5vw, 10rem) !important;
          min-width: clamp(7.7rem, 8.5vw, 10rem) !important;
        }
      }

      @media (max-width: 1180px) and (min-width: 901px) {
        .sali-detail-kinetic .sali-detail-main {
          grid-template-columns: minmax(0, 1fr) minmax(15rem, 0.8fr) !important;
        }

        .sali-detail-kinetic .sali-detail-title h1 {
          font-size: clamp(4rem, 6.7vw, 7rem) !important;
        }

        .sali-detail-kinetic [data-sali-detail-cast-row="true"] {
          display: flex !important;
        }

        .sali-detail-kinetic [data-sali-detail-cast-row="true"] > * {
          width: calc((100% - 0.55rem) / 2) !important;
          min-width: calc((100% - 0.55rem) / 2) !important;
          height: 10.5rem !important;
        }
      }

      @media (max-width: 900px) {
        .sali-detail-kinetic .sali-detail-backdrop-image {
          opacity: 0.34 !important;
        }

        .sali-detail-kinetic .sali-detail-main {
          display: flex !important;
          flex-direction: column !important;
          width: 100% !important;
          max-width: none !important;
        }

        .sali-detail-kinetic .sali-detail-title {
          order: 1;
          width: 100% !important;
          max-width: none !important;
        }

        .sali-detail-kinetic .sali-detail-title h1 {
          width: 100% !important;
          max-width: none !important;
          margin: 0.4rem 0 0.5rem !important;
          color: transparent !important;
          background-image: var(--sali-kinetic-backdrop) !important;
          background-position: center !important;
          background-size: cover !important;
          -webkit-background-clip: text !important;
          background-clip: text !important;
          font-size: clamp(3.2rem, 15vw, 5.3rem) !important;
          line-height: 0.82 !important;
          letter-spacing: -0.065em !important;
          text-transform: uppercase;
          -webkit-text-stroke: 1px rgba(255,255,255,0.12);
        }

        .sali-detail-kinetic .sali-detail-title--medium h1,
        .sali-detail-kinetic .sali-detail-title--long h1 {
          font-size: clamp(2.7rem, 12vw, 4.5rem) !important;
          line-height: 0.88 !important;
        }

        .sali-detail-kinetic .sali-detail-badges { order: 0; }
        .sali-detail-kinetic .sali-detail-original { order: 2; }
        .sali-detail-kinetic .sali-detail-meta { order: 3; }
        .sali-detail-kinetic .sali-detail-genres { order: 4; }
        .sali-detail-kinetic .sali-detail-subtitle-badge { order: 5; }
        .sali-detail-kinetic .sali-detail-overview { order: 6; }
        .sali-detail-kinetic .sali-detail-cast { order: 7; }
        .sali-detail-kinetic .sali-detail-scores--mobile {
          display: grid !important;
          order: 8;
          width: 100% !important;
          grid-template-columns: repeat(3, minmax(0, 1fr)) !important;
          gap: 0.5rem !important;
          margin: 0.8rem 0 0 !important;
        }
        .sali-detail-kinetic .sali-detail-actions { order: 9; }

        .sali-detail-kinetic [data-sali-detail-cast-row="true"] {
          display: flex !important;
          width: calc(100vw - 1.25rem) !important;
          max-width: calc(100vw - 1.25rem) !important;
          gap: 0.65rem !important;
          margin-right: -1.25rem !important;
          padding: 0.55rem 1.25rem 0.75rem 0.1rem !important;
          overflow-x: auto !important;
          border: 0 !important;
          border-radius: 0 !important;
          background: transparent !important;
          box-shadow: none !important;
          scroll-snap-type: x proximity !important;
        }

        .sali-detail-kinetic [data-sali-detail-cast-row="true"] > * {
          display: flex !important;
          flex-direction: row !important;
          width: min(76vw, 17rem) !important;
          min-width: min(76vw, 17rem) !important;
          height: 6.5rem !important;
          padding: 0.5rem !important;
          border-radius: 1rem !important;
          scroll-snap-align: start !important;
        }

        .sali-detail-kinetic .sali-detail-cast-photo {
          width: 4rem !important;
          height: 5.5rem !important;
          flex: 0 0 4rem !important;
          border-radius: 0.75rem !important;
        }

        .sali-detail-kinetic .sali-detail-cast-photo img {
          border-radius: 0.75rem !important;
        }

        .sali-detail-kinetic .sali-detail-cast-copy {
          justify-content: center !important;
          padding: 0.5rem 0.75rem !important;
        }
      }
    `;

    return () => {};
  }, []);

  useEffect(() => {
    const overlay = detailOverlayRef.current;
    if (!overlay) return;

    overlay.focus({ preventScroll: true });
    const scrollBehavior: ScrollBehavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "auto"
      : "smooth";

    let style = document.getElementById("sali-detail-focus-style") as HTMLStyleElement | null;

    if (!style) {
      style = document.createElement("style");
      style.id = "sali-detail-focus-style";
      document.head.appendChild(style);
    }

    style.textContent = `
      [data-sali-detail-focusable="true"] {
        transition:
          transform 260ms cubic-bezier(0.16, 1, 0.3, 1),
          outline-color 260ms cubic-bezier(0.16, 1, 0.3, 1),
          outline-offset 260ms cubic-bezier(0.16, 1, 0.3, 1),
          box-shadow 280ms cubic-bezier(0.16, 1, 0.3, 1),
          filter 260ms cubic-bezier(0.16, 1, 0.3, 1) !important;
        will-change: transform, box-shadow, filter;
      }

      [data-sali-detail-active="true"] {
        position: relative !important;
        z-index: 25 !important;
        transform: translateY(-1px) scale(1.006) !important;
        outline: 1px solid rgba(255,255,255,0.48) !important;
        outline-offset: 4px !important;
        box-shadow:
          0 12px 34px rgba(0,0,0,0.58),
          0 0 22px rgba(255,255,255,0.10),
          0 0 0 1px rgba(255,255,255,0.08) !important;
        filter: brightness(1.045) contrast(1.015) !important;
      }

      [data-sali-detail-focus-type="cast"][data-sali-detail-active="true"] {
        transform: translateY(0) scale(1.014) !important;
        outline: none !important;
        box-shadow:
          0 0 0 1px rgba(0,0,0,0.92),
          0 0 0 4px rgba(255,255,255,0.78),
          0 0 26px rgba(255,255,255,0.16),
          0 14px 42px rgba(0,0,0,0.66) !important;
        filter: brightness(1.09) contrast(1.04) !important;
      }

      [data-sali-detail-focus-type="action"][data-sali-detail-active="true"] {
        transform: translateY(-2px) scale(1.026) !important;
        outline: none !important;
        box-shadow:
          0 0 0 1px rgba(0,0,0,0.85),
          0 0 0 4px rgba(255,255,255,0.76),
          0 0 24px rgba(255,255,255,0.18),
          0 18px 46px rgba(0,0,0,0.72) !important;
        filter: brightness(1.08) contrast(1.035) !important;
      }

      [data-sali-detail-focus-type="related"][data-sali-detail-active="true"] {
        transform: translateY(-2px) scale(1.008) !important;
        outline: 1px solid rgba(255,255,255,0.52) !important;
        outline-offset: 5px !important;
        box-shadow:
          0 14px 36px rgba(0,0,0,0.64),
          0 0 26px rgba(255,255,255,0.10),
          0 0 0 1px rgba(255,255,255,0.08) !important;
      }

      [data-sali-detail-focus-type="season"][data-sali-detail-active="true"] {
        transform: translateY(-2px) scale(1.006) !important;
        outline: none !important;
        border-color: rgba(255,255,255,1) !important;
        box-shadow:
          0 0 0 1px rgba(0,0,0,0.88),
          0 0 0 5px rgba(255,255,255,0.94),
          0 0 34px rgba(255,255,255,0.18),
          0 18px 52px rgba(0,0,0,0.74) !important;
        filter: brightness(1.07) contrast(1.03) !important;
      }

      [data-sali-detail-focus-type="episode"][data-sali-detail-active="true"] {
        transform: translateY(-2px) scale(1.006) !important;
        outline: none !important;
        border-color: rgba(255,255,255,1) !important;
        box-shadow:
          0 0 0 1px rgba(0,0,0,0.88),
          0 0 0 4px rgba(255,255,255,0.92),
          0 0 30px rgba(255,255,255,0.16),
          0 18px 48px rgba(0,0,0,0.72) !important;
        filter: brightness(1.08) contrast(1.035) !important;
      }
    `;

    let focusZone: "cast" | "actions" | "related" = "cast";
    let castIndex = 0;
    let actionIndex = 0;
    let relatedRowIndex = 0;
    let relatedColIndex = 0;

    const normalizeText = (value: string) =>
      value
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toUpperCase();

    const isVisibleHTMLElement = (element: Element): element is HTMLElement =>
      element instanceof HTMLElement && element.getClientRects().length > 0;

    const getRows = (): HTMLElement[] =>
      Array.from(overlay.querySelectorAll("[data-detail-horizontal-row='true']"))
        .filter(isVisibleHTMLElement);

    const getCastRow = (): HTMLElement | null =>
      Array.from(overlay.querySelectorAll("[data-sali-detail-cast-row='true']"))
        .find(isVisibleHTMLElement) || null;

    const getRelatedRows = (): HTMLElement[] => {
      const castRow = getCastRow();
      return getRows().filter((row) => row !== castRow);
    };

    const getCastCards = (): HTMLElement[] => {
      const castRow = getCastRow();
      if (!castRow) return [];

      return Array.from(castRow.children).filter((item): item is HTMLElement => {
        return item instanceof HTMLElement && item.getClientRects().length > 0;
      });
    };

    const getActionCards = (): HTMLButtonElement[] => {
      return Array.from(overlay.querySelectorAll("button"))
        .filter((button): button is HTMLButtonElement => button instanceof HTMLButtonElement)
        .filter((button) => button.getClientRects().length > 0)
        .filter((button) => {
        const label = normalizeText(button.textContent || "");
        return label.includes("OYNAT") || label.includes("LISTEYE EKLE") || label.includes("LISTEYE");
      });
    };

    const getRelatedCards = (rowIndex: number): HTMLElement[] => {
      const row = getRelatedRows()[rowIndex];
      if (!row) return [];

      return Array.from(row.querySelectorAll("button"))
        .filter(isVisibleHTMLElement);
    };

    const markFocusableItems = () => {
      getCastCards().forEach((card) => {
        card.dataset.saliDetailFocusable = "true";
        card.dataset.saliDetailFocusType = "cast";
      });

      getActionCards().forEach((button) => {
        button.dataset.saliDetailFocusable = "true";
        button.dataset.saliDetailFocusType = "action";
      });

      getRelatedRows().forEach((row) => {
        Array.from(row.querySelectorAll<HTMLElement>("button")).forEach((button) => {
          button.dataset.saliDetailFocusable = "true";
          button.dataset.saliDetailFocusType = button.dataset.saliDetailSeasonCard === "true"
            ? "season"
            : button.dataset.saliDetailEpisodeCard === "true"
              ? "episode"
              : "related";
        });
      });
    };

    const clearActive = () => {
      overlay
        .querySelectorAll<HTMLElement>("[data-sali-detail-active='true']")
        .forEach((item) => {
          item.dataset.saliDetailActive = "false";
        });
    };

    const activateElement = (element: HTMLElement | null, shouldScroll = true) => {
      if (!element) return;

      markFocusableItems();
      clearActive();

      element.dataset.saliDetailActive = "true";
      if (element instanceof HTMLButtonElement) {
        element.focus({ preventScroll: true });
      }

      if (shouldScroll) {
        element.scrollIntoView({
          behavior: scrollBehavior,
          block: "nearest",
          inline: "center"
        });
      }
    };

    const resetCastRowToStart = () => {
      const castRow = getCastRow();
      if (!castRow) return;

      castRow.scrollTo({
        left: 0,
        behavior: "auto"
      });
    };

    const scrollDetailToTopPose = () => {
      overlay.scrollTo({
        top: 0,
        behavior: scrollBehavior
      });
    };

    const scrollDetailToLowerHint = (attempt = 0) => {
      const lowerSection = overlay.querySelector<HTMLElement>("[data-sali-detail-lower='true']");
      if (!lowerSection) {
        if (attempt < 2) {
          window.setTimeout(() => scrollDetailToLowerHint(attempt + 1), 90);
        }

        return;
      }

      const overlayRect = overlay.getBoundingClientRect();
      const lowerRect = lowerSection.getBoundingClientRect();
      const maxScrollTop = Math.max(0, overlay.scrollHeight - overlay.clientHeight);
      const targetTop = Math.max(
        0,
        overlay.scrollTop + lowerRect.top - overlayRect.top - overlay.clientHeight * 0.46
      );

      overlay.scrollTo({
        top: Math.min(targetTop, maxScrollTop),
        behavior: scrollBehavior
      });
    };

    const activateCast = (index = castIndex, shouldScroll = true) => {
      const cards = getCastCards();
      if (!cards.length) return;

      castIndex = Math.max(0, Math.min(index, cards.length - 1));
      focusZone = "cast";

      activateElement(cards[castIndex], shouldScroll);
    };

    const activateAction = (index = actionIndex, scrollMode: "nearest" | "lowerHint" | "top" = "nearest") => {
      const actions = getActionCards();
      if (!actions.length) return;

      actionIndex = Math.max(0, Math.min(index, actions.length - 1));
      focusZone = "actions";

      activateElement(actions[actionIndex], scrollMode === "nearest");

      if (scrollMode === "lowerHint") {
        window.requestAnimationFrame(scrollDetailToLowerHint);
      }

      if (scrollMode === "top") {
        window.requestAnimationFrame(scrollDetailToTopPose);
      }
    };

    const activateRelated = (rowIndex = relatedRowIndex, colIndex = relatedColIndex) => {
      const rows = getRelatedRows();
      if (!rows.length) return;

      relatedRowIndex = Math.max(0, Math.min(rowIndex, rows.length - 1));

      const cards = getRelatedCards(relatedRowIndex);
      if (!cards.length) return;

      relatedColIndex = Math.max(0, Math.min(colIndex, cards.length - 1));
      focusZone = "related";

      const activeCard = cards[relatedColIndex];
      const seasonNumber = Number(activeCard.dataset.saliDetailSeasonNumber || 0);
      if (seasonNumber > 0 && activeCard.dataset.saliDetailSeasonCard === "true") {
        setSelectedSeasonNumber(seasonNumber);
        setOpenedSeasonNumber((current) => (current === seasonNumber ? current : null));
      }

      activateElement(activeCard, true);
    };

    const bootFocus = () => {
      if (sourceProvidersOpenRef.current || document.querySelector('[data-sali-source-providers="true"]')) return;
      markFocusableItems();

      overlay.scrollTo({
        top: 0,
        behavior: "auto"
      });

      resetCastRowToStart();

      castIndex = 0;
      actionIndex = 0;
      relatedRowIndex = 0;
      relatedColIndex = 0;
      focusZone = "cast";

      if (getCastCards().length) {
        activateCast(0, false);
      } else if (getActionCards().length) {
        activateAction(0, "top");
      } else {
        activateRelated(0, 0);
      }
    };

    const bootTimer = window.setTimeout(bootFocus, 110);

    const handleDetailKeyDown = (event: KeyboardEvent) => {
      if (sourceProvidersOpenRef.current || document.querySelector('[data-sali-source-providers="true"]')) return;
      if (playerSource || isExternalPlayerOpen) return;

      const key = event.key;
      const handledKeys = [
        "ArrowUp",
        "ArrowDown",
        "ArrowLeft",
        "ArrowRight",
        "Enter",
        "PageUp",
        "PageDown",
        "Home",
        "End",
        "Escape",
        "Backspace"
      ];

      if (!handledKeys.includes(key)) return;

      // Kabuk modunda kaynak merkezi kapalıyken (ör. otomatik arama overlay'i)
      // yalnızca çıkış tuşları çalışır; diğer tuşlar gizli taban arayüze inmez.
      if (sourceCenterOnly && !isRealDebridOpen) {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        if (key === "Escape" || key === "Backspace") onClose();
        return;
      }

      if (isRealDebridOpen) {
        const activeElement = document.activeElement as HTMLElement | null;
        const isTypingInModal = Boolean(activeElement && (
          activeElement.tagName === "INPUT" ||
          activeElement.tagName === "TEXTAREA" ||
          activeElement.tagName === "SELECT" ||
          activeElement.getAttribute("contenteditable") === "true"
        ));

        if (key === "Escape" || (key === "Backspace" && !isTypingInModal)) {
          event.preventDefault();
          event.stopPropagation();
          event.stopImmediatePropagation();
          cancelAutomaticRealDebridSearch();
          setIsRealDebridOpen(false);
          return;
        }

        if (isTypingInModal) return;

        if (key === "Enter" && activeElement?.closest('[data-sali-rd-modal="true"]') && activeElement.tagName === "BUTTON") {
          event.preventDefault();
          event.stopPropagation();
          event.stopImmediatePropagation();
          (activeElement as HTMLButtonElement).click();
          return;
        }

        if (key === "Enter" && !isTypingInModal && !isRealDebridResolving && !isPersonalSourceBusy) {
          event.preventDefault();
          event.stopPropagation();
          event.stopImmediatePropagation();
          void realDebridResolveRef.current();
          return;
        }

        if (key === "Enter" || key.startsWith("Arrow") || key === "PageUp" || key === "PageDown" || key === "Home" || key === "End" || key === "Backspace") {
          event.preventDefault();
          event.stopPropagation();
          event.stopImmediatePropagation();
        }

        return;
      }

      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();

      if (key === "Escape" || key === "Backspace") {
        if (openedSeasonNumber !== null) {
          setOpenedSeasonNumber(null);
          window.requestAnimationFrame(() => {
            detailOverlayRef.current?.scrollTo({ top: 0, behavior: "auto" });
          });
          return;
        }

        onClose();
        return;
      }

      markFocusableItems();

      if (key === "Home") {
        bootFocus();
        return;
      }

      if (key === "End") {
        activateRelated(getRelatedRows().length - 1, 0);
        return;
      }

      if (key === "PageDown") {
        activateRelated(0, 0);
        return;
      }

      if (key === "PageUp") {
        activateCast(castIndex, true);
        return;
      }

      if (key === "ArrowDown") {
        if (focusZone === "cast") {
          activateAction(0, "lowerHint");
          return;
        }

        if (focusZone === "actions") {
          activateRelated(0, 0);
          return;
        }

        if (focusZone === "related") {
          const nextRow = relatedRowIndex + 1;
          const rows = getRelatedRows();

          if (nextRow < rows.length) {
            activateRelated(nextRow, 0);
            return;
          }

          activateRelated(relatedRowIndex, relatedColIndex);
          return;
        }
      }

      if (key === "ArrowUp") {
        if (focusZone === "related") {
          if (relatedRowIndex > 0) {
            activateRelated(relatedRowIndex - 1, 0);
            return;
          }

          activateAction(actionIndex, "top");
          return;
        }

        if (focusZone === "actions") {
          activateCast(castIndex, true);
          return;
        }

        if (focusZone === "cast") {
          activateCast(castIndex, true);
          return;
        }
      }

      if (key === "ArrowRight") {
        if (focusZone === "cast") {
          activateCast(castIndex + 1, true);
          return;
        }

        if (focusZone === "actions") {
          activateAction(actionIndex + 1);
          return;
        }

        if (focusZone === "related") {
          activateRelated(relatedRowIndex, relatedColIndex + 1);
          return;
        }
      }

      if (key === "ArrowLeft") {
        if (focusZone === "cast") {
          activateCast(castIndex - 1, true);
          return;
        }

        if (focusZone === "actions") {
          activateAction(actionIndex - 1);
          return;
        }

        if (focusZone === "related") {
          activateRelated(relatedRowIndex, relatedColIndex - 1);
          return;
        }
      }

      if (key === "Enter") {
        const active = Array.from(overlay.querySelectorAll("[data-sali-detail-active='true']"))
          .find(isVisibleHTMLElement) || (
            document.activeElement instanceof HTMLElement && overlay.contains(document.activeElement)
              ? document.activeElement
              : null
          );
        if (!active) return;

        const focusedSeasonCard = document.activeElement instanceof HTMLElement
          ? document.activeElement.closest<HTMLElement>("[data-sali-detail-season-card='true']")
          : null;
        const activeSeasonCard = active.closest<HTMLElement>("[data-sali-detail-season-card='true']");
        const seasonCard = focusedSeasonCard && overlay.contains(focusedSeasonCard) && isVisibleHTMLElement(focusedSeasonCard)
          ? focusedSeasonCard
          : activeSeasonCard && overlay.contains(activeSeasonCard) && isVisibleHTMLElement(activeSeasonCard)
            ? activeSeasonCard
            : null;

        if (seasonCard) {
          const seasonNumber = Number(seasonCard.dataset.saliDetailSeasonNumber || 0);
          if (seasonNumber > 0) {
            setSelectedSeasonNumber(seasonNumber);
            setOpenedSeasonNumber(seasonNumber);
            window.requestAnimationFrame(() => {
              detailOverlayRef.current?.scrollTo({ top: 0, behavior: "auto" });
            });
            return;
          }
        }

        if (focusZone === "cast") return;

        active.click();
      }
    };

    window.addEventListener("keydown", handleDetailKeyDown, { capture: true });

    return () => {
      window.clearTimeout(bootTimer);
      window.removeEventListener("keydown", handleDetailKeyDown, { capture: true });
    };
  }, [
    onClose,
    activeMedia.id,
    remoteData.cast.length,
    remoteData.seasons.length,
    remoteData.collectionItems.length,
    remoteData.similarItems.length,
    playerSource,
    isExternalPlayerOpen,
    isRealDebridOpen,
    isRealDebridResolving,
    isPersonalSourceBusy,
    sourceCenterOnly,
    openedSeasonNumber,
    seasonEpisodeCache,
    episodeLoadingSeason
  ]);

  useEffect(() => {
    let cancelled = false;

    async function loadDetailExtras() {
      if (sourceCenterOnly || !activeMedia.tmdbId || !TMDB_TOKEN) {
        setRemoteData({ cast: [], seasons: [], collectionItems: [], similarItems: [], loading: false });
        return;
      }

      setRemoteData({ cast: [], seasons: [], collectionItems: [], similarItems: [], loading: true });

      const kind = activeMedia.type === "show" ? "tv" : "movie";

      try {
        const detail = await tmdbFetch(`/${kind}/${activeMedia.tmdbId}`, {
          language: "tr-TR",
          append_to_response: "credits,recommendations,similar"
        });

        if (cancelled || !detail) return;

        const detailRuntime = kind === "movie"
          ? minutesToRuntimeLabel(Number(detail.runtime || 0))
          : (Number(detail.number_of_seasons || 0) > 0 ? `${Number(detail.number_of_seasons)} Sezon` : "");
        if (detailRuntime && (!activeMedia.runtime || activeMedia.runtime === "Film" || activeMedia.runtime === "Dizi")) {
          setActiveMedia((current) => (
            current.id === activeMedia.id
              ? { ...current, runtime: detailRuntime }
              : current
          ));
        }

        const cast = ((detail.credits?.cast || []) as TmdbCastMember[])
          .filter((person) => person?.name)
          .sort((a, b) => (a.order || 0) - (b.order || 0))
          .slice(0, 14);

        const seasons = kind === "tv"
          ? (((detail.seasons || []) as TmdbSeason[])
            .filter((season) => Number(season.season_number || 0) > 0)
            .sort((a, b) => Number(a.season_number || 0) - Number(b.season_number || 0))
            .map((season) => {
              const number = Number(season.season_number || 0);
              const episodeCount = Number(season.episode_count || 0);
              const fallbackName = `Sezon ${number}`;

              return {
                id: `season-${activeMedia.tmdbId}-${number}`,
                number,
                name: season.name && !/^season\s+\d+$/i.test(season.name) ? season.name : fallbackName,
                overview: season.overview || `${activeMedia.title} ${number}. sezon bölümleri.`,
                posterUrl: imageUrl(season.poster_path, "w780") || activeMedia.backdropUrl || activeMedia.posterUrl || "",
                airDate: season.air_date,
                episodeCount,
                rating: Number(season.vote_average || 0)
              };
            }))
          : [];

        let collectionItems: Media[] = [];

        if (kind === "movie" && detail.belongs_to_collection?.id) {
          const collection = await tmdbFetch(`/collection/${detail.belongs_to_collection.id}`, {
            language: "tr-TR"
          });

          if (!cancelled && collection?.parts?.length) {
            collectionItems = dedupeMedia(
              (collection.parts as TmdbItem[])
                .filter((item) => item.id !== activeMedia.tmdbId)
                .sort((a, b) => {
                  const ad = a.release_date || "";
                  const bd = b.release_date || "";
                  return ad.localeCompare(bd);
                })
                .map((item) => tmdbItemToMedia({ ...item, media_type: "movie" }, activeMedia, "movie"))
            );
          }
        }

        const recommendationItems = ((detail.recommendations?.results || []) as TmdbItem[])
          .map((item) => tmdbItemToMedia(item, activeMedia, activeMedia.type));

        const similarItems = ((detail.similar?.results || []) as TmdbItem[])
          .map((item) => tmdbItemToMedia(item, activeMedia, activeMedia.type));

        const mixedSimilar = dedupeMedia([...recommendationItems, ...similarItems])
          .filter((item) => item.tmdbId !== activeMedia.tmdbId)
          .slice(0, 18);

        if (!cancelled) {
          setRemoteData({
            cast,
            seasons,
            collectionItems: collectionItems.length >= 2 ? collectionItems : [],
            similarItems: mixedSimilar,
            loading: false
          });
        }
      } catch {
        if (!cancelled) {
          setRemoteData({ cast: [], seasons: [], collectionItems: [], similarItems: [], loading: false });
        }
      }
    }

    loadDetailExtras();

    return () => {
      cancelled = true;
    };
  }, [activeMedia.id, activeMedia.tmdbId, activeMedia.type]);

  const item = activeMedia;
  const backdrop = item.backdropUrl || item.posterUrl || "";
  const poster = item.posterUrl || item.backdropUrl || "";
  const defaultRealDebridContext: RealDebridPlaybackContext = {
    mediaKey: item.id,
    tmdbId: item.tmdbId,
    title: item.title,
    originalTitle: item.originalTitle,
    type: item.type,
    year: item.year,
    poster,
    runtimeSeconds: runtimeToSeconds(item),
    subtitle: item.originalTitle || item.runtime
  };
  const sourceCenterContext = realDebridContext || defaultRealDebridContext;
  const subtitleContextKey = JSON.stringify([sourceCenterContext.type, sourceCenterContext.tmdbId,
    sourceCenterContext.mediaKey, sourceCenterContext.seasonNumber, sourceCenterContext.episodeNumber]);
  const subtitleSourceListKey = realDebridSuggestions.map(getSourceSubtitleCheckKey).join("|");
  useEffect(() => {
    if (!isRealDebridOpen || isRealDebridResolving || isPersonalSourceBusy || isSourceProvidersOpen || playerSource || isExternalPlayerOpen) return;
    const scope = createSourceSubtitleCheckScope({
      context: sourceCenterContext,
      onPending: key => setRealDebridSuggestions(current => current.map(source => getSourceSubtitleCheckKey(source) === key
        ? { ...source, subtitleCheckStatus: "checking" } : source)),
      onResult: (key, result) => setRealDebridSuggestions(current => current.map(source => getSourceSubtitleCheckKey(source) === key
        ? { ...source, ...(result.embeddedTurkishSubtitle ? { embeddedTurkishSubtitle: result.embeddedTurkishSubtitle } : {}),
          subtitleCheckStatus: result.status === "verified" ? undefined : "unknown" } : source))
    });
    sourceSubtitleScopeRef.current = scope;
    const enqueueKey = (key: string) => {
      const source = sourceSubtitleSuggestionsRef.current.find(source => getSourceSubtitleCheckKey(source) === key);
      if (source) scope.enqueue(source);
    };
    const rows = sourceSubtitleRowsRef.current;
    const observer = rows && typeof IntersectionObserver !== "undefined" ? new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.isIntersecting) enqueueKey((entry.target as HTMLElement).dataset.subtitleSource || "");
    }, { root: rows, rootMargin: "0px", threshold: 0.01 }) : null;
    if (observer) rows?.querySelectorAll("[data-subtitle-source]").forEach(row => observer.observe(row));
    else if (rows) {
      const viewport = rows.getBoundingClientRect();
      rows.querySelectorAll<HTMLElement>("[data-subtitle-source]").forEach(row => {
        const bounds = row.getBoundingClientRect();
        if (bounds.height > 0 && bounds.bottom > viewport.top && bounds.top < viewport.bottom)
          enqueueKey(row.dataset.subtitleSource || "");
      });
    }
    return () => { observer?.disconnect(); scope.close(); if (sourceSubtitleScopeRef.current === scope) sourceSubtitleScopeRef.current = null; };
  }, [isRealDebridOpen, isRealDebridResolving, isPersonalSourceBusy, isSourceProvidersOpen, playerSource, isExternalPlayerOpen,
    subtitleContextKey, subtitleSourceListKey]);
  const logo = item.clearLogoUrl || item.logoUrl || "";
  const genres = item.genres?.length ? item.genres.slice(0, 4) : [getTypeLabel(item)];
  const sourceLabel = getSourceLabel(item);
  const tmdbRating = formatRating(item.tmdbRating ?? item.rating);

  const seasonItems = useMemo<DetailSeason[]>(() => {
    if (item.type !== "show") return [];
    if (remoteData.seasons.length > 0) return remoteData.seasons;

    if (item.seasons?.length) {
      return item.seasons
        .filter((season) => Number(season.number || 0) > 0)
        .map((season) => ({
          id: `${item.id}-season-${season.number}`,
          number: season.number,
          name: `Sezon ${season.number}`,
          overview: season.overview || `${item.title} ${season.number}. sezon bölümleri.`,
          posterUrl: poster,
          episodeCount: season.episodeCount || 0
        }));
    }

    const fallbackCount = Number((item.runtime || "").match(/(\d+)/)?.[1] || 0);
    if (!fallbackCount) return [];

    return Array.from({ length: Math.min(fallbackCount, 24) }, (_, index) => {
      const number = index + 1;
      return {
        id: `${item.id}-season-${number}`,
        number,
        name: `Sezon ${number}`,
        overview: `${item.title} ${number}. sezon bölümleri ve sezon akışı.`,
        posterUrl: poster,
        episodeCount: 0
      };
    });
  }, [item.id, item.runtime, item.seasons, item.title, item.type, poster, remoteData.seasons]);

  const activeSeason = seasonItems.find((season) => season.number === selectedSeasonNumber) || seasonItems[0] || null;
  const openedSeason = activeSeason && openedSeasonNumber === activeSeason.number ? activeSeason : null;
  const activeSeasonEpisodes = openedSeason ? (seasonEpisodeCache[openedSeason.number] || []) : [];
  const isActiveSeasonEpisodesLoading = Boolean(
    openedSeason && episodeLoadingSeason === openedSeason.number && activeSeasonEpisodes.length === 0
  );

  useEffect(() => {
    if (item.type !== "show" || !openedSeason) return;

    const seasonNumber = openedSeason.number;
    if (seasonEpisodeCache[seasonNumber]?.length) return;

    const fallbackEpisodes = buildFallbackEpisodeItems(item, openedSeason);

    if (!item.tmdbId || !TMDB_TOKEN) {
      if (fallbackEpisodes.length > 0) {
        setSeasonEpisodeCache((current) => (
          current[seasonNumber]?.length ? current : { ...current, [seasonNumber]: fallbackEpisodes }
        ));
      }
      return;
    }

    let cancelled = false;
    setEpisodeLoadingSeason(seasonNumber);

    async function loadSeasonEpisodes() {
      try {
        const seasonDetail = await tmdbFetch(`/tv/${item.tmdbId}/season/${seasonNumber}`, {
          language: "tr-TR"
        });

        if (cancelled) return;

        const episodes = ((seasonDetail?.episodes || []) as TmdbEpisode[])
          .filter((episode) => Number(episode.episode_number || 0) > 0)
          .sort((a, b) => Number(a.episode_number || 0) - Number(b.episode_number || 0))
          .map((episode) => {
            const number = Number(episode.episode_number || 0);
            const title = episode.name && !/^episode\s+\d+$/i.test(episode.name)
              ? episode.name
              : `${number}. Bölüm`;

            return {
              id: `episode-${item.tmdbId}-${seasonNumber}-${number}`,
              seasonNumber,
              number,
              title,
              overview: episode.overview || `${item.title} ${seasonNumber}. sezon ${number}. bölüm.`,
              stillUrl: imageUrl(episode.still_path, "w780") || openedSeason.posterUrl || item.backdropUrl || item.posterUrl || "",
              airDate: episode.air_date,
              runtime: minutesToRuntimeLabel(Number(episode.runtime || 0)),
              rating: Number(episode.vote_average || 0)
            };
          });

        setSeasonEpisodeCache((current) => (
          current[seasonNumber]?.length
            ? current
            : { ...current, [seasonNumber]: episodes.length > 0 ? episodes : fallbackEpisodes }
        ));
      } catch {
        if (!cancelled && fallbackEpisodes.length > 0) {
          setSeasonEpisodeCache((current) => (
            current[seasonNumber]?.length ? current : { ...current, [seasonNumber]: fallbackEpisodes }
          ));
        }
      } finally {
        if (!cancelled) {
          setEpisodeLoadingSeason((current) => (current === seasonNumber ? null : current));
        }
      }
    }

    void loadSeasonEpisodes();

    return () => {
      cancelled = true;
    };
  }, [openedSeason, item, seasonEpisodeCache]);

  const sequelItems = remoteData.collectionItems.length >= 2 ? remoteData.collectionItems : [];
  const similarItems = remoteData.similarItems;
  const hasSeasonRows = item.type === "show" && seasonItems.length > 0;
  const hasLowerRows = hasSeasonRows || sequelItems.length > 0 || similarItems.length > 0;

  const castRow = useMemo(() => remoteData.cast, [remoteData.cast]);
  const bestRealDebridSuggestion = realDebridSuggestions[0] || null;

  const cancelAutomaticRealDebridSearch = () => {
    realDebridAutoRequestRef.current += 1;
    realDebridAutoAbortRef.current?.abort();
    realDebridAutoAbortRef.current = null;
    personalResolveAbortRef.current?.abort();
    personalResolveAbortRef.current = null;
    setIsRealDebridAutoResolving(false);
    setRealDebridPendingMessage("");
  };

  const openPlayer = (source: PlayerSource) => {
    cancelAutomaticRealDebridSearch();
    if (onOpenPlayer) {
      onOpenPlayer(source);
    } else {
      setPlayerSource(source);
    }
    setIsRealDebridOpen(false);
    setRealDebridError("");
    setRealDebridSuggestions([]);
  };

  const handleRealDebridLinkChange = (value: string) => {
    realDebridLinkRef.current = value;
    setRealDebridLink(value);
    setRealDebridError("");
    setRealDebridPendingMessage("");
    setRealDebridSuggestions(current => current.filter(source => source.savedSource || /^(?:personal|addon):/.test(source.sourceLink || "")));
  };

  const openResolvedRealDebridPlayer = (payload: {
    debridProvider?: DebridProvider;
    streamUrl?: string;
    transcodeAudioUrl?: string | null;
    nativeSessionId?: string;
    nativePlayback?: boolean;
    filename?: string;
    host?: string;
    mimeType?: string;
    filesize?: number;
    durationSeconds?: number;
    matchSource?: string;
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
  }, contextOverride?: RealDebridPlaybackContext) => {
    if (!payload.streamUrl) {
      setRealDebridError("Bu kaynak önce çözümlenmeli.");
      return;
    }

    // Saved/local sources can resolve before React commits realDebridContext.
    // Carry the exact episode context through the same async call so the player
    // never loses season/episode metadata on a fast cache hit.
    const context = contextOverride || sourceCenterContext;
    openPlayer({
      src: payload.streamUrl,
      transcodeAudioSrc: payload.transcodeAudioUrl || undefined,
      nativeSessionId: payload.nativeSessionId,
      nativePlayback: payload.nativePlayback,
      matchSource: payload.matchSource,
      title: context.title,
      mediaKey: context.mediaKey,
      type: context.type || item.type,
      originalTitle: context.originalTitle || item.originalTitle,
      tmdbId: context.tmdbId || item.tmdbId,
      seasonNumber: context.seasonNumber,
      episodeNumber: context.episodeNumber,
      subtitle: payload.filename || context.subtitle || item.originalTitle || item.runtime,
      poster: context.poster || poster,
      year: context.year || item.year,
      runtimeSeconds: payload.durationSeconds || context.runtimeSeconds || runtimeToSeconds(item),
      filename: payload.filename,
      host: payload.host || (payload.debridProvider === "alldebrid" ? "AllDebrid" : "Real-Debrid"),
      mimeType: payload.mimeType,
      filesize: payload.filesize,
      audioCompatibility: payload.audioCompatibility,
      sourceProfile: payload.sourceProfile
    });
  };

  const handleResolveRealDebrid = async (linkOverride?: string, providerOverride?: DebridProvider) => {
    if (isRealDebridResolving || isPersonalSourceBusy) return;
    // Manual input is the newest user decision. Cancel the older cloud lookup
    // so a late response can never reopen the modal over an active player.
    cancelAutomaticRealDebridSearch();
    const link = (linkOverride ?? realDebridLinkRef.current).trim();
    const provider = providerOverride || debridProvider;
    const providerName = provider === "alldebrid" ? "AllDebrid" : "Real-Debrid";
    const isPersonalSource = link.startsWith("personal:");
    const personalController = isPersonalSource ? new AbortController() : null;
    personalResolveAbortRef.current = personalController;

    if (!link) {
      setRealDebridError("Link veya magnet boş olamaz.");
      return;
    }

    setIsRealDebridResolving(true);
    setRealDebridError("");
    setRealDebridPendingMessage("");
    if (!isPersonalSource) setRealDebridSuggestions(current => current.filter(source => source.savedSource || /^(?:personal|addon):/.test(source.sourceLink || "")));

    try {
      const context = sourceCenterContext;
      if (onResolveRealDebrid && !isPersonalSource) {
        const result = await onResolveRealDebrid({
          media: {
            ...item,
            id: context.mediaKey,
            title: context.title,
            originalTitle: context.originalTitle || item.originalTitle,
            type: context.type || item.type,
            year: context.year || item.year,
            posterUrl: context.poster || item.posterUrl,
            backdropUrl: context.poster || item.backdropUrl,
            runtime: context.subtitle || item.runtime
          },
          link,
          password: realDebridPassword,
          token: provider === "realdebrid" ? realDebridToken : undefined,
          debridProvider: provider,
          allDebridToken: provider === "alldebrid" ? allDebridToken : undefined,
          seasonNumber: context.seasonNumber,
          episodeNumber: context.episodeNumber
        });

        if (!result.ok) {
          const sourceWasBlocked = /infringing_file|engellenmiş|engellenmis|kaldırılmış|kaldirilmis/i.test(
            result.error || ""
          );
          if (sourceWasBlocked) {
            realDebridLinkRef.current = "";
            setRealDebridLink("");
            setRealDebridError("Bu kaynak kaldırılmış. Kullanılabilir başka bir kaynak aranıyor…");
            const recovered = await handleSearchRealDebridCloud(context, false, [], provider);
            if (recovered) return;
          }
          throw new Error(result.error || `${providerName} hatası.`);
        }

        realDebridLinkRef.current = "";
        setRealDebridLink("");
        setIsRealDebridOpen(false);
        setRealDebridError("");
        setRealDebridSuggestions([]);
        return;
      }

      const response = await fetch("/api/real-debrid/resolve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: personalController?.signal,
        body: JSON.stringify({
          link,
          password: isPersonalSource ? undefined : realDebridPassword.trim() || undefined,
          token: !isPersonalSource && provider === "realdebrid" ? realDebridToken.trim() || undefined : undefined,
          debridProvider: isPersonalSource ? undefined : provider,
          allDebridToken: !isPersonalSource && provider === "alldebrid" ? allDebridToken.trim() || undefined : undefined,
          mediaKey: context.mediaKey,
          tmdbId: context.tmdbId || item.tmdbId,
          title: context.title,
          originalTitle: context.originalTitle || item.originalTitle,
          year: context.year || item.year,
          type: context.type || item.type,
          seasonNumber: context.seasonNumber,
          episodeNumber: context.episodeNumber,
          remember: true
        })
      });

      const payload = await response.json().catch(() => ({}));
      if (personalController?.signal.aborted) return;

      if (!response.ok) {
        throw new Error(payload?.error || `${providerName} çözümleme başarısız oldu.`);
      }

      realDebridLinkRef.current = "";
      setRealDebridLink("");
      openResolvedRealDebridPlayer(payload, context);
    } catch (error) {
      if (personalController?.signal.aborted) return;
      const message = error instanceof Error ? error.message : `${providerName} hatası.`;
      setRealDebridError(
        message.includes("Failed to fetch") || message.includes("Unexpected token")
          ? isPersonalSource ? "Yerel dosya servisine ulaşılamadı. Tekrar dene." : "Kaynak servisine ulaşılamadı. Tekrar dene."
          : message
      );
    } finally {
      setIsRealDebridResolving(false);
    }
  };

  // The capture listener must use the current account/token after form edits
  // without re-running the detail view's focus initialization on every key.
  realDebridResolveRef.current = () => handleResolveRealDebrid();

  const handleSourceSuggestionClick = async (suggestion: RealDebridSuggestion) => {
    if (isRealDebridResolving || isPersonalSourceBusy) return;
    if (suggestion.streamUrl) {
      openResolvedRealDebridPlayer(suggestion);
      return;
    }

    if (suggestion.sourceLink) {
      const isManualSource = isManualSourceLink(suggestion.sourceLink);
      const provider = isManualSource
        ? suggestion.debridProvider || (suggestion.savedSource ? "realdebrid" : debridProvider)
        : debridProvider;
      if (isManualSource) {
        realDebridLinkRef.current = suggestion.sourceLink;
        setRealDebridLink(suggestion.sourceLink);
        setDebridProvider(provider);
      }
      await handleResolveRealDebrid(suggestion.sourceLink, provider);
      return;
    }

    setRealDebridError("Bu kaynakta stream veya magnet bilgisi yok.");
  };

  const handleSearchRealDebridCloud = async (
    contextOverride?: RealDebridPlaybackContext,
    listSavedSources = true,
    initialSources: RealDebridSuggestion[] = [],
    providerOverride?: DebridProvider
  ) => {
    const context = contextOverride || defaultRealDebridContext;
    const provider = providerOverride || debridProvider;
    const requestId = realDebridAutoRequestRef.current + 1;
    realDebridAutoRequestRef.current = requestId;
    realDebridAutoAbortRef.current?.abort();
    const controller = new AbortController();
    realDebridAutoAbortRef.current = controller;
    setRealDebridContext(context);
    setIsRealDebridAutoResolving(true);
    setIsRealDebridOpen(true);
    setRealDebridError("");
    setRealDebridPendingMessage("");
    setSourceProviderWarnings([]);
    setRealDebridSuggestions(mergeSourceSuggestions(initialSources));

    try {
      let response: Response;
      let payload: Record<string, any> = {};

      // RD sometimes knows the selected file before it has restored the
      // downloadable object. Poll that one job instead of launching a dead
      // player or making manual magnet input race the automatic lookup.
      while (true) {
        response = await fetch("/api/real-debrid/search", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            mediaKey: context.mediaKey,
            tmdbId: context.tmdbId || item.tmdbId,
            title: context.originalTitle || item.originalTitle || item.title,
            originalTitle: context.originalTitle || item.originalTitle,
            year: context.year || item.year,
            type: context.type || item.type,
            seasonNumber: context.seasonNumber,
            episodeNumber: context.episodeNumber,
            token: provider === "realdebrid" ? realDebridToken.trim() || undefined : undefined,
            debridProvider: provider,
            allDebridToken: provider === "alldebrid" ? allDebridToken.trim() || undefined : undefined,
            listSavedSources,
            savedSourcesOnly: initialSources.length > 0,
            includeAddons: true
          })
        });

        payload = await response.json().catch(() => ({}));
        if (requestId !== realDebridAutoRequestRef.current || controller.signal.aborted) return false;
        if (response.status !== 202 || !payload?.pending) break;

        const progress = Number(payload?.progress || 0);
        const progressLabel = progress > 0
          ? ` %${Math.max(0, Math.min(100, progress)).toFixed(1)}`
          : "";
        setRealDebridPendingMessage(`${provider === "alldebrid" ? "AllDebrid" : "Real-Debrid"} bölümü hazırlıyor${progressLabel} · hazır olunca otomatik açılacak`);
        await new Promise<void>((resolve, reject) => {
          const timer = window.setTimeout(resolve, Math.max(2500, Number(payload?.retryAfterMs || 5000)));
          controller.signal.addEventListener("abort", () => {
            window.clearTimeout(timer);
            reject(new DOMException("Aborted", "AbortError"));
          }, { once: true });
        });
      }

      if (requestId !== realDebridAutoRequestRef.current || controller.signal.aborted) return false;
      setRealDebridPendingMessage("");
      setSourceProviderWarnings(getSourceProviderWarnings(payload.providers));

      if (!response.ok) {
        setRealDebridSuggestions(mergeSourceSuggestions(initialSources, Array.isArray(payload?.savedSources) ? payload.savedSources : [], Array.isArray(payload?.suggestions) ? payload.suggestions : []));
        throw new Error(payload?.error || "Eşleşen kaynak bulunamadı.");
      }

      // Kayıtlı kaynakları doğrudan açmak yerine Source Center'da göster.
      // Böylece kullanıcı eski magneti seçebilir veya aynı film/diziye yeni
      // bir magnet ekleyebilir; hiçbir kayıt diğerinin üzerine yazılmaz.
      if (payload.savedSource) {
        const savedSources: RealDebridSuggestion[] = Array.isArray(payload.savedSources)
          ? payload.savedSources
          : [payload];
        // Keep embedded URLs/links alongside persisted personal and RD sources.
        const suggestedSources: RealDebridSuggestion[] = Array.isArray(payload.suggestions) ? payload.suggestions : [];
        const sources = mergeSourceSuggestions(savedSources, suggestedSources, initialSources);
        // Display order must not change which saved manual link prefills the form.
        const latestSavedSource = [...savedSources, ...suggestedSources, ...initialSources].find(source =>
          sources.includes(source) && source.savedSource && isManualSourceLink(source.sourceLink)
        );
        const latestSavedLink = String(latestSavedSource?.sourceLink || "");
        realDebridLinkRef.current = latestSavedLink;
        setRealDebridLink(latestSavedLink);
        if (latestSavedSource) setDebridProvider(latestSavedSource.debridProvider || "realdebrid");
        setRealDebridSuggestions(sources);
        setRealDebridError("");
        setRealDebridPendingMessage(
          sources.length ? "Kaynakların hazır. Birini seçebilir veya yeni bir kaynak ekleyebilirsin." : ""
        );
        setIsRealDebridOpen(true);
        return true;
      }

      if (!payload?.streamUrl) {
        throw new Error("Kaynak servisi oynatma linki döndürmedi.");
      }

      // Desktop Source Center keeps ready sources selectable so its file picker
      // remains available even when an automatic search finds a local video.
      if (payload.localSource && !(listSavedSources && window.saliDesktop?.choosePersonalMedia)) {
        openResolvedRealDebridPlayer({
          ...payload,
          host: payload.host || "Yerel Arşiv"
        }, context);
        return true;
      }

      setRealDebridSuggestions(mergeSourceSuggestions([payload], Array.isArray(payload.suggestions) ? payload.suggestions : [], initialSources));
      setRealDebridError("");
      setIsRealDebridOpen(true);
      return true;
    } catch (error) {
      if (
        requestId !== realDebridAutoRequestRef.current
        || controller.signal.aborted
        || (error instanceof DOMException && error.name === "AbortError")
      ) return false;
      const message = error instanceof Error ? error.message : "Kaynak arama hatası.";
      realDebridLinkRef.current = "";
      setRealDebridLink("");
      setRealDebridPassword("");
      setRealDebridError(
        message.includes("Failed to fetch") || message.includes("Unexpected token")
          ? "Kaynak servisine ulaşılamadı. Tekrar dene."
          : message
      );
      setIsRealDebridOpen(true);
      return false;
    } finally {
      if (requestId === realDebridAutoRequestRef.current) {
        if (realDebridAutoAbortRef.current === controller) realDebridAutoAbortRef.current = null;
        setIsRealDebridAutoResolving(false);
      }
    }
  };

  const closeSourceProviders = (changed: boolean) => {
    sourceProvidersOpenRef.current = false;
    setIsSourceProvidersOpen(false);
    if (!changed) return;
    const embeddedSources = realDebridSuggestions.filter((source) => (
      source.matchSource === "direct" || (source.sourceLink === item.realDebridLink && isManualSourceLink(source.sourceLink))
    ));
    void handleSearchRealDebridCloud(sourceCenterContext, true, embeddedSources);
  };

  const handlePlay = async () => {
    if (item.type === "show" && window.saliDesktop?.choosePersonalMedia) {
      setRealDebridContext(defaultRealDebridContext);
      setRealDebridSuggestions([]);
      setRealDebridError("");
      setIsRealDebridOpen(true);
      return;
    }
    const directStream = item.streamUrl || item.videoUrl || item.trailerUrl;

    if (directStream) {
      await handleSearchRealDebridCloud(defaultRealDebridContext, true, [{
        streamUrl: directStream,
        filename: item.originalTitle || item.title,
        host: directStream.includes("real-debrid") ? "Real-Debrid" : "Direct",
        matchSource: "direct"
      }]);
      return;
    }

    if (item.realDebridLink) {
      realDebridLinkRef.current = item.realDebridLink;
      setRealDebridLink(item.realDebridLink);
      await handleSearchRealDebridCloud(defaultRealDebridContext, true, [{
        sourceLink: item.realDebridLink,
        savedSource: true,
        filename: item.originalTitle || item.title,
        host: "Real-Debrid"
      }]);
      return;
    }

    await handleSearchRealDebridCloud();
  };

  // Kabuk modu: mount olur olmaz oynatma akışını başlat.
  // Dizi bölümü verildiyse akış o bölümün aramasıyla açılır (film akışıyla
  // birebir aynı görünmez-kabuk davranışı).
  useEffect(() => {
    if (!sourceCenterOnly || shellStartedRef.current) return;
    shellStartedRef.current = true;
    if (initialEpisode) {
      void handleEpisodePlay({
        id: `episode-${item.tmdbId}-${initialEpisode.seasonNumber}-${initialEpisode.episodeNumber}`,
        seasonNumber: initialEpisode.seasonNumber,
        number: initialEpisode.episodeNumber,
        title: initialEpisode.episodeTitle || `${initialEpisode.episodeNumber}. Bölüm`,
        overview: "",
        stillUrl: initialEpisode.stillUrl || "",
        airDate: initialEpisode.airDate,
        runtime: initialEpisode.runtimeMin ? `${initialEpisode.runtimeMin} dk` : undefined
      });
    } else {
      void handlePlay();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceCenterOnly]);

  // Kabuk modu: kaynak merkezi / oynatıcı akışı tamamen kapandığında kabuğu kapat.
  useEffect(() => {
    if (!sourceCenterOnly) return;

    const flowActive =
      isRealDebridOpen ||
      isRealDebridAutoResolving ||
      isRealDebridResolving ||
      Boolean(playerSource) ||
      isExternalPlayerOpen;

    if (flowActive) {
      shellHadActivityRef.current = true;
      return;
    }

    if (shellHadActivityRef.current) onClose();
  }, [
    sourceCenterOnly,
    isRealDebridOpen,
    isRealDebridAutoResolving,
    isRealDebridResolving,
    playerSource,
    isExternalPlayerOpen,
    onClose
  ]);

  const buildEpisodePlaybackContext = (episode: DetailEpisode): RealDebridPlaybackContext => {
    const runtimeMinutes = Number((episode.runtime || "").match(/\d+/)?.[0] || 0) || 0;
    const seasonCode = `S${String(episode.seasonNumber).padStart(2, "0")}`;
    const episodeCode = `E${String(episode.number).padStart(2, "0")}`;
    const title = `${item.title} - ${seasonCode}${episodeCode} - ${episode.title}`;

    return {
      mediaKey: `${item.id}:${seasonCode}${episodeCode}`,
      tmdbId: item.tmdbId,
      title,
      originalTitle: item.originalTitle || item.title,
      type: "show",
      year: episode.airDate ? Number(episode.airDate.slice(0, 4)) || item.year : item.year,
      poster: episode.stillUrl || poster,
      runtimeSeconds: runtimeMinutes > 0 ? runtimeMinutes * 60 : undefined,
      seasonNumber: episode.seasonNumber,
      episodeNumber: episode.number,
      episodeTitle: episode.title,
      subtitle: `${seasonCode}${episodeCode} • ${episode.title}`
    };
  };

  const handleEpisodePlay = async (episode: DetailEpisode) => {
    realDebridLinkRef.current = "";
    setRealDebridLink("");
    setRealDebridPassword("");
    await handleSearchRealDebridCloud(buildEpisodePlaybackContext(episode));
  };

  const handleSelectRelatedMedia = (related: Media) => {
    const nextMedia = related as ExtraMediaFields;
    setActiveMedia(nextMedia);
    setSelectedSeasonNumber(null);
    setOpenedSeasonNumber(null);
    setSeasonEpisodeCache({});
    setEpisodeLoadingSeason(null);
    setRealDebridContext(null);
    setRemoteData({
      cast: [],
      seasons: [],
      collectionItems: [],
      similarItems: [],
      loading: Boolean(nextMedia.tmdbId && TMDB_TOKEN)
    });

    window.requestAnimationFrame(() => {
      detailOverlayRef.current?.scrollTo({
        top: 0,
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"
      });
    });
  };

  const SeasonRow = () => {
    if (!hasSeasonRows || !activeSeason) return null;

    const totalEpisodes = seasonItems.reduce((total, season) => total + (season.episodeCount || 0), 0);
    const activeYear = activeSeason.airDate ? activeSeason.airDate.slice(0, 4) : item.year;

    return (
      <section className="relative z-10 px-[6vw] pb-8">
        <div className="mb-4 flex items-end justify-between gap-5">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/[0.07] text-white/72 shadow-[0_16px_42px_rgba(0,0,0,0.42)]">
              <Tv size={18} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-3">
                <h3 className="text-[1.18rem] font-black uppercase tracking-[0.18em] text-white/84">
                  Sezonlar
                </h3>
                <span className="rounded-full border border-white/8 bg-white/[0.055] px-3 py-1 text-[10px] font-black uppercase tracking-[0.18em] text-white/38">
                  {seasonItems.length} sezon
                </span>
              </div>
              <div className="mt-1 text-sm font-semibold text-white/42">
                {totalEpisodes > 0 ? `${totalEpisodes} bölüm` : "Sezon arşivi"} • {activeSeason.name}
              </div>
            </div>
          </div>

          <div className="hidden rounded-full border border-white/10 bg-white/[0.055] px-4 py-1.5 text-[10px] font-black uppercase tracking-[0.22em] text-white/42 md:block">
            {activeYear || "—"} • {activeSeason.episodeCount > 0 ? `${activeSeason.episodeCount} bölüm` : activeSeason.name}
          </div>
        </div>

        <div
          data-detail-horizontal-row="true"
          className="flex gap-4 overflow-x-auto px-1 pb-5 pt-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {seasonItems.map((season) => {
            const isSelected = season.number === activeSeason.number;
            const year = season.airDate ? season.airDate.slice(0, 4) : item.year;

            return (
              <button
                key={season.id}
                type="button"
                data-sali-detail-season-card="true"
                data-sali-detail-season-number={season.number}
                onClick={() => {
                  setSelectedSeasonNumber(season.number);
                  setOpenedSeasonNumber(season.number);
                }}
                className="group relative h-[18.2rem] w-[13.2rem] flex-none overflow-hidden rounded-[1.25rem] border border-white/10 bg-white/[0.055] text-left shadow-[0_24px_70px_rgba(0,0,0,0.44)] transition-[border-color,box-shadow,filter,transform] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] hover:border-white/22 hover:bg-white/[0.08]"
              >
                {season.posterUrl ? (
                  <img
                    src={season.posterUrl}
                    alt={season.name}
                    referrerPolicy="no-referrer"
                    loading={isSelected ? "eager" : "lazy"}
                    decoding="async"
                    className="absolute inset-0 h-full w-full object-cover object-center opacity-88 transition-transform duration-500 group-hover:scale-[1.035]"
                  />
                ) : (
                  <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_22%_18%,rgba(255,255,255,0.16),transparent_38%),linear-gradient(135deg,rgba(15,23,42,0.94),rgba(0,0,0,0.96))]" />
                )}

                <div className="absolute inset-0 bg-[linear-gradient(to_top,rgba(0,0,0,0.88)_0%,rgba(0,0,0,0.42)_36%,rgba(0,0,0,0.04)_100%)]" />
                <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_18%_85%,rgba(255,255,255,0.13),transparent_42%)] opacity-0 transition-opacity duration-300 group-hover:opacity-100" />

                <div className="relative z-10 flex h-full flex-col justify-between p-4">
                  <div className="flex items-start justify-between gap-4">
                    <div className="rounded-lg border border-white/10 bg-black/42 px-3 py-1 text-[10px] font-black uppercase tracking-[0.22em] text-white/72 backdrop-blur-md">
                      S{String(season.number).padStart(2, "0")}
                    </div>
                    <div className="rounded-full border border-white/10 bg-white/[0.08] px-2.5 py-1 text-[10px] font-black text-white/58 backdrop-blur-md">
                      {season.episodeCount > 0 ? `${season.episodeCount} bölüm` : "Sezon"}
                    </div>
                  </div>

                  <div>
                    <div className="mb-2 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.16em] text-white/54">
                      <Calendar size={13} />
                      {year || "—"}
                      {season.rating && season.rating > 0 ? (
                        <>
                          <span className="text-white/20">•</span>
                          <Star size={12} fill="currentColor" />
                          {formatRating(season.rating)}
                        </>
                      ) : null}
                    </div>
                    <div className="text-2xl font-black leading-none tracking-[-0.035em] text-white drop-shadow-[0_6px_18px_rgba(0,0,0,0.9)]">
                      {season.name}
                    </div>
                  </div>
                </div>

              </button>
            );
          })}
        </div>

        {openedSeason && (isActiveSeasonEpisodesLoading || activeSeasonEpisodes.length > 0) && (
          <div className="mt-2">
            <div className="mb-4 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-white/[0.06] text-white/70">
                  <Layers size={17} />
                </div>
                <div>
                  <div className="text-[1.02rem] font-black uppercase tracking-[0.18em] text-white/78">
                    Bölümler
                  </div>
                  <div className="mt-0.5 text-xs font-bold text-white/34">
                    S{String(activeSeason.number).padStart(2, "0")} • {activeSeason.name}
                  </div>
                </div>
              </div>

              <div className="rounded-full border border-white/10 bg-white/[0.055] px-3 py-1 text-[10px] font-black uppercase tracking-[0.18em] text-white/42">
                {isActiveSeasonEpisodesLoading ? "Yükleniyor" : `${activeSeasonEpisodes.length} bölüm`}
              </div>
            </div>

            <div
              data-detail-horizontal-row="true"
              className="flex gap-4 overflow-x-auto px-1 pb-5 pt-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              {isActiveSeasonEpisodesLoading
                ? Array.from({ length: Math.max(4, Math.min(openedSeason.episodeCount || 6, 8)) }, (_, index) => (
                  <div
                    key={`episode-loading-${openedSeason.number}-${index}`}
                    className="h-[12.35rem] w-[20.75rem] flex-none overflow-hidden rounded-[1.25rem] border border-white/10 bg-white/[0.045] shadow-[0_22px_62px_rgba(0,0,0,0.42)]"
                  >
                    <div className="h-full w-full animate-pulse bg-[linear-gradient(110deg,rgba(255,255,255,0.035),rgba(255,255,255,0.105),rgba(255,255,255,0.035))]" />
                  </div>
                ))
                : activeSeasonEpisodes.map((episode) => {
                  const airYear = episode.airDate ? episode.airDate.slice(0, 4) : "";
                  const meta = [
                    airYear,
                    episode.runtime,
                    episode.rating && episode.rating > 0 ? formatRating(episode.rating) : ""
                  ].filter(Boolean);

                  return (
                    <button
                      key={episode.id}
                      type="button"
                      onClick={() => handleEpisodePlay(episode)}
                      data-sali-detail-episode-card="true"
                      data-sali-detail-season-number={episode.seasonNumber}
                      data-sali-detail-episode-number={episode.number}
                      className="group relative h-[12.35rem] w-[20.75rem] flex-none overflow-hidden rounded-[1.25rem] border border-white/10 bg-white/[0.045] text-left shadow-[0_22px_62px_rgba(0,0,0,0.42)] transition-[border-color,box-shadow,filter,transform] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] hover:border-white/24 hover:bg-white/[0.07]"
                    >
                      {episode.stillUrl ? (
                        <img
                          src={episode.stillUrl}
                          alt={episode.title}
                          referrerPolicy="no-referrer"
                          loading="lazy"
                          decoding="async"
                          className="absolute inset-0 h-full w-full object-cover object-center opacity-86 transition-transform duration-500 group-hover:scale-[1.03]"
                        />
                      ) : (
                        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_18%_16%,rgba(255,255,255,0.14),transparent_38%),linear-gradient(135deg,rgba(15,23,42,0.9),rgba(0,0,0,0.96))]" />
                      )}

                      <div className="absolute inset-0 bg-[linear-gradient(to_top,rgba(0,0,0,0.88)_0%,rgba(0,0,0,0.46)_45%,rgba(0,0,0,0.08)_100%)]" />
                      <div className="absolute inset-x-0 bottom-0 h-2/3 bg-[radial-gradient(ellipse_at_16%_92%,rgba(255,255,255,0.14),transparent_48%)] opacity-70" />

                      <div className="relative z-10 flex h-full flex-col justify-between p-4">
                        <div className="flex items-center justify-between gap-4">
                          <span className="rounded-lg border border-white/10 bg-black/48 px-3 py-1 text-[10px] font-black uppercase tracking-[0.2em] text-white/78 backdrop-blur-md">
                            S{String(episode.seasonNumber).padStart(2, "0")}E{String(episode.number).padStart(2, "0")}
                          </span>
                          {episode.rating && episode.rating > 0 ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.09] px-2.5 py-1 text-[10px] font-black text-white/62 backdrop-blur-md">
                              <Star size={11} fill="currentColor" />
                              {formatRating(episode.rating)}
                            </span>
                          ) : null}
                        </div>

                        <div>
                          <div className="line-clamp-2 text-[1.22rem] font-black leading-[1.04] tracking-[-0.035em] text-white drop-shadow-[0_6px_18px_rgba(0,0,0,0.9)]">
                            {episode.title}
                          </div>
                          <div className="mt-2 text-[0.72rem] font-bold uppercase tracking-[0.14em] text-white/44">
                            {meta.length > 0 ? meta.join(" • ") : `${episode.number}. bölüm`}
                          </div>
                        </div>
                      </div>
                    </button>
                  );
                })}
            </div>
          </div>
        )}
      </section>
    );
  };

  const RelatedRow = ({
    title,
    icon,
    items
  }: {
    title: string;
    icon: React.ReactNode;
    items: Media[];
  }) => {
    if (!items.length) return null;

    return (
      <section className="relative z-10 px-[6vw] pb-8">
        <div className="mb-4 flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-white/[0.06] text-white/70">
            {icon}
          </div>
          <h3 className="text-[1.15rem] font-black uppercase tracking-[0.18em] text-white/78">
            {title}
          </h3>
          <span className="rounded-full border border-white/8 bg-white/[0.05] px-3 py-1 text-[10px] font-black uppercase tracking-[0.18em] text-white/36">
            {items.length} içerik
          </span>
        </div>

        <div data-detail-horizontal-row="true"
          className="flex gap-4 overflow-x-auto pb-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {items.map((related) => (
            <button
              key={related.id}
              type="button"
              onClick={() => handleSelectRelatedMedia(related)}
              className="group w-[10.5rem] flex-none text-left"
            >
              <div className="overflow-hidden rounded-2xl border border-white/10 bg-white/[0.04] shadow-[0_22px_60px_rgba(0,0,0,0.38)] transition-[border-color,transform,box-shadow] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:-translate-y-0.5 group-hover:border-white/24 group-hover:shadow-[0_24px_64px_rgba(0,0,0,0.48)]">
                {related.posterUrl ? (
                  <img
                    src={related.posterUrl}
                    alt={related.title}
                    referrerPolicy="no-referrer"
                    className="aspect-[2/3] w-full object-cover"
                  />
                ) : (
                  <div className="flex aspect-[2/3] items-center justify-center text-white/30">
                    Poster yok
                  </div>
                )}
              </div>

              <div className="mt-3 line-clamp-2 text-sm font-bold leading-tight text-white/78">
                {related.title}
              </div>
              <div className="mt-1 text-xs font-semibold text-white/36">
                {related.year || "—"} • {formatRating(related.rating)}
              </div>
            </button>
          ))}
        </div>
      </section>
    );
  };

  const SeasonEpisodePage = () => {
    if (!openedSeason) return null;

    const seasonYear = openedSeason.airDate ? openedSeason.airDate.slice(0, 4) : item.year;
    const totalEpisodeLabel = openedSeason.episodeCount > 0
      ? `${openedSeason.episodeCount} bölüm`
      : `${activeSeasonEpisodes.length || "Sezon"} bölüm`;

    return (
      <motion.section
        key={`season-page-${item.id}-${openedSeason.number}`}
        className="relative z-10 min-h-screen px-[6vw] pb-16 pt-[7vh]"
        initial={{ opacity: 0, y: 18, filter: "blur(4px)" }}
        animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
        exit={{ opacity: 0, y: 12, filter: "blur(3px)" }}
        transition={{ duration: 0.42, ease: [0.16, 1, 0.3, 1] }}
      >
        <button
          type="button"
          onClick={() => setOpenedSeasonNumber(null)}
          className="mb-8 inline-flex items-center gap-3 rounded-full border border-white/10 bg-black/42 px-4 py-2 text-[11px] font-black uppercase tracking-[0.18em] text-white/68 shadow-[0_18px_60px_rgba(0,0,0,0.45)] backdrop-blur-xl transition-colors hover:border-white/22 hover:bg-white/[0.08] hover:text-white"
        >
          <X size={14} />
          Diziye Dön
        </button>

        <div className="mb-9 grid grid-cols-[minmax(0,1fr)_13rem] items-end gap-8">
          <div className="min-w-0">
            <div className="mb-4 flex flex-wrap items-center gap-3">
              <span className="rounded-md bg-white px-3 py-1 text-[11px] font-black uppercase tracking-[0.18em] text-black">
                S{String(openedSeason.number).padStart(2, "0")}
              </span>
              <span className="rounded-md border border-white/12 bg-white/[0.06] px-3 py-1 text-[11px] font-black uppercase tracking-[0.18em] text-white/68">
                {seasonYear || "—"} • {totalEpisodeLabel}
              </span>
            </div>

            <div className="text-[0.78rem] font-black uppercase tracking-[0.38em] text-white/34">
              {item.title}
            </div>
            <h2 className="mt-3 max-w-[58rem] text-[clamp(3.3rem,6vw,7.5rem)] font-black leading-[0.86] tracking-[-0.075em] text-white drop-shadow-[0_16px_52px_rgba(0,0,0,0.95)]">
              {openedSeason.name}
            </h2>
            <p className="mt-5 max-w-[52rem] text-[1.05rem] font-semibold leading-[1.55] text-white/58">
              {openedSeason.overview || `${item.title} ${openedSeason.number}. sezon bölümleri.`}
            </p>
          </div>

          <div className="hidden overflow-hidden rounded-[1.35rem] border border-white/14 bg-black/48 shadow-[0_26px_90px_rgba(0,0,0,0.62)] md:block">
            {openedSeason.posterUrl ? (
              <img
                src={openedSeason.posterUrl}
                alt={openedSeason.name}
                referrerPolicy="no-referrer"
                className="aspect-[2/3] w-full object-cover"
              />
            ) : (
              <div className="flex aspect-[2/3] items-center justify-center text-white/34">
                <Tv size={34} />
              </div>
            )}
          </div>
        </div>

        <div className="mb-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/[0.07] text-white/72 shadow-[0_16px_42px_rgba(0,0,0,0.42)]">
              <Layers size={18} />
            </div>
            <div>
              <div className="text-[1.18rem] font-black uppercase tracking-[0.18em] text-white/84">
                Bölümler
              </div>
              <div className="mt-1 text-sm font-semibold text-white/38">
                S{String(openedSeason.number).padStart(2, "0")} bölüm listesi
              </div>
            </div>
          </div>

          <div className="rounded-full border border-white/10 bg-white/[0.055] px-4 py-1.5 text-[10px] font-black uppercase tracking-[0.18em] text-white/42">
            {isActiveSeasonEpisodesLoading ? "Yükleniyor" : `${activeSeasonEpisodes.length} bölüm`}
          </div>
        </div>

        <div
          data-detail-horizontal-row="true"
          className="flex gap-5 overflow-x-auto px-1 pb-8 pt-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {isActiveSeasonEpisodesLoading
            ? Array.from({ length: Math.max(4, Math.min(openedSeason.episodeCount || 6, 8)) }, (_, index) => (
              <div
                key={`season-page-loading-${openedSeason.number}-${index}`}
                className="h-[14.4rem] w-[24rem] flex-none overflow-hidden rounded-[1.35rem] border border-white/10 bg-white/[0.045] shadow-[0_22px_62px_rgba(0,0,0,0.42)]"
              >
                <div className="h-full w-full animate-pulse bg-[linear-gradient(110deg,rgba(255,255,255,0.035),rgba(255,255,255,0.105),rgba(255,255,255,0.035))]" />
              </div>
            ))
            : activeSeasonEpisodes.map((episode) => {
              const airYear = episode.airDate ? episode.airDate.slice(0, 4) : "";
              const meta = [
                airYear,
                episode.runtime,
                episode.rating && episode.rating > 0 ? formatRating(episode.rating) : ""
              ].filter(Boolean);

              return (
                <button
                  key={episode.id}
                  type="button"
                  onClick={() => handleEpisodePlay(episode)}
                  data-sali-detail-episode-card="true"
                  data-sali-detail-season-number={episode.seasonNumber}
                  data-sali-detail-episode-number={episode.number}
                  className="group relative h-[14.4rem] w-[24rem] flex-none overflow-hidden rounded-[1.35rem] border border-white/10 bg-white/[0.045] text-left shadow-[0_24px_72px_rgba(0,0,0,0.48)] transition-[border-color,box-shadow,filter,transform] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] hover:border-white/24 hover:bg-white/[0.07]"
                >
                  {episode.stillUrl ? (
                    <img
                      src={episode.stillUrl}
                      alt={episode.title}
                      referrerPolicy="no-referrer"
                      loading="lazy"
                      decoding="async"
                      className="absolute inset-0 h-full w-full object-cover object-center opacity-86 transition-transform duration-500 group-hover:scale-[1.03]"
                    />
                  ) : (
                    <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_18%_16%,rgba(255,255,255,0.14),transparent_38%),linear-gradient(135deg,rgba(15,23,42,0.9),rgba(0,0,0,0.96))]" />
                  )}

                  <div className="absolute inset-0 bg-[linear-gradient(to_top,rgba(0,0,0,0.9)_0%,rgba(0,0,0,0.50)_46%,rgba(0,0,0,0.08)_100%)]" />

                  <div className="relative z-10 flex h-full flex-col justify-between p-5">
                    <div className="flex items-center justify-between gap-4">
                      <span className="rounded-lg border border-white/10 bg-black/52 px-3 py-1 text-[10px] font-black uppercase tracking-[0.2em] text-white/78 backdrop-blur-md">
                        S{String(episode.seasonNumber).padStart(2, "0")}E{String(episode.number).padStart(2, "0")}
                      </span>
                      {episode.rating && episode.rating > 0 ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.09] px-2.5 py-1 text-[10px] font-black text-white/62 backdrop-blur-md">
                          <Star size={11} fill="currentColor" />
                          {formatRating(episode.rating)}
                        </span>
                      ) : null}
                    </div>

                    <div>
                      <div className="line-clamp-2 text-[1.35rem] font-black leading-[1.04] tracking-[-0.035em] text-white drop-shadow-[0_6px_18px_rgba(0,0,0,0.9)]">
                        {episode.title}
                      </div>
                      <div className="mt-2 text-[0.75rem] font-bold uppercase tracking-[0.14em] text-white/44">
                        {meta.length > 0 ? meta.join(" • ") : `${episode.number}. bölüm`}
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}
        </div>
      </motion.section>
    );
  };

  const ScoreRail = ({ mobile = false }: { mobile?: boolean }) => (
    <div className={`sali-detail-scores ${mobile ? "sali-detail-scores--mobile" : ""} mt-8 grid max-w-[16rem] grid-cols-1 gap-3`}>
      <div className="rounded-2xl border border-white/8 bg-white/[0.055] p-4 backdrop-blur-xl">
        <div className="flex items-center gap-2 text-white/46">
          <Info size={18} />
          <span className="text-[10px] font-black uppercase tracking-[0.22em]">TMDB</span>
        </div>
        <div className="mt-2 text-3xl font-black tracking-[-0.04em]">{tmdbRating}</div>
      </div>
    </div>
  );

  return (
    <motion.div
      ref={detailOverlayRef}
      data-sali-detail-screen="true"
      tabIndex={-1}
      className={`sali-detail-kinetic ${sourceCenterOnly ? "sali-detail-shell-mode " : ""}fixed inset-0 z-[999] overflow-y-auto bg-black text-white outline-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden`}
      style={{
        "--sali-kinetic-backdrop": backdrop ? `url("${backdrop}")` : "none"
      } as React.CSSProperties}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.36, ease: [0.16, 1, 0.3, 1] }}
    >
      <div className="fixed inset-0">
        {!sourceCenterOnly && backdrop && (
          <motion.img
            key={backdrop}
            src={backdrop}
            alt={item.title}
            referrerPolicy="no-referrer"
            className="sali-detail-backdrop-image h-full w-full scale-[1.04] object-cover opacity-72"
            initial={{ scale: 1.085, opacity: 0 }}
            animate={{ scale: 1.04, opacity: 0.72 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.72, ease: [0.16, 1, 0.3, 1] }}
          />
        )}

        <div className="sali-detail-backdrop-shade absolute inset-0 bg-[linear-gradient(to_right,rgba(0,0,0,0.98)_0%,rgba(0,0,0,0.88)_28%,rgba(0,0,0,0.48)_58%,rgba(0,0,0,0.78)_100%)]" />
        <div className="absolute inset-0 bg-[linear-gradient(to_top,rgba(0,0,0,1)_0%,rgba(0,0,0,0.76)_30%,rgba(0,0,0,0.12)_70%)]" />
        <div className="sali-detail-backdrop-atmosphere absolute inset-0 bg-[radial-gradient(ellipse_at_18%_18%,rgba(255,255,255,0.10),transparent_34%),radial-gradient(ellipse_at_74%_20%,rgba(220,38,38,0.16),transparent_34%)]" />
      </div>

      <button
        type="button"
        onClick={onClose}
        className="fixed right-4 top-4 z-30 flex h-11 w-11 items-center justify-center rounded-full border border-white/10 bg-black/55 text-white/72 shadow-[0_18px_60px_rgba(0,0,0,0.55)] backdrop-blur-xl transition-colors hover:border-white/25 hover:bg-white/10 hover:text-white md:right-8 md:top-8 md:h-12 md:w-12"
      >
        <X size={22} />
      </button>

      {openedSeason && <SeasonEpisodePage />}

      <div className={`${openedSeason ? "hidden" : "sali-detail-hero-grid relative z-10 grid min-h-[72vh] grid-cols-[minmax(0,1fr)_minmax(19rem,27rem)] gap-10 px-[6vw] pt-[5vh] pb-[2vh]"}`}>
        <motion.section
          key={`detail-main-${item.id}`}
          className="sali-detail-main flex max-w-[64rem] flex-col justify-center pb-[1vh]"
          initial={{ opacity: 0, x: -18, filter: "blur(5px)" }}
          animate={{ opacity: 1, x: 0, filter: "blur(0px)" }}
          exit={{ opacity: 0, x: -14, filter: "blur(3px)" }}
          transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
        >
          <div className="sali-detail-badges mb-6 flex flex-wrap items-center gap-3">
            <span className="rounded-md bg-white px-3 py-1 text-[11px] font-black uppercase tracking-[0.18em] text-black shadow-[0_0_28px_rgba(255,255,255,0.18)]">
              {sourceLabel}
            </span>

            <span className="rounded-md border border-white/12 bg-white/[0.06] px-3 py-1 text-[11px] font-black uppercase tracking-[0.18em] text-white/72">
              {getStudioLabel(item.studio)}
            </span>

            {item.isFeatured && (
              <span className="rounded-md border border-red-400/20 bg-red-500/[0.12] px-3 py-1 text-[11px] font-black uppercase tracking-[0.18em] text-red-100/76">
                Öne Çıkan
              </span>
            )}
          </div>

          <div className={`sali-detail-title max-w-[58rem] ${
            item.title.length > 34
              ? "sali-detail-title--long"
              : item.title.length > 20
                ? "sali-detail-title--medium"
                : ""
          }`}>
            {logo ? (
              <img
                src={logo}
                alt={item.title}
                referrerPolicy="no-referrer"
                aria-hidden="true"
                className="sali-detail-logo sali-detail-logo--source mb-5 max-h-[8.5rem] max-w-[42rem] object-contain object-left drop-shadow-[0_14px_42px_rgba(0,0,0,0.92)]"
              />
            ) : null}
            <h1
              aria-label={item.title}
              className="text-[clamp(3.2rem,5.6vw,7.8rem)] font-black leading-[0.86] tracking-[-0.075em] text-white drop-shadow-[0_16px_52px_rgba(0,0,0,0.95)]"
            >
              {item.title}
            </h1>

            {item.originalTitle && item.originalTitle !== item.title && (
              <div className="sali-detail-original mt-4 text-[0.76rem] font-black uppercase tracking-[0.38em] text-white/38">
                {item.originalTitle}
              </div>
            )}
          </div>

          <div className="sali-detail-meta mt-7 flex flex-wrap items-center gap-3 text-[1.04rem] font-semibold text-white/72">
            <span className="inline-flex items-center gap-2">
              <Calendar size={17} className="text-white/42" />
              {item.year || "—"}
            </span>
            <span className="text-white/25">•</span>
            <span className="inline-flex items-center gap-2">
              {item.type === "show" ? <Tv size={17} className="text-white/42" /> : <Film size={17} className="text-white/42" />}
              {getTypeLabel(item)}
            </span>
            <span className="text-white/25">•</span>
            <span className="inline-flex items-center gap-2">
              <BadgeCheck size={17} className="text-white/42" />
              {getCertification(item)}
            </span>
            <span className="text-white/25">•</span>
            <span className="inline-flex items-center gap-2">
              <Clock size={17} className="text-white/42" />
              {getRuntime(item)}
            </span>
          </div>

          <div className="sali-detail-genres mt-5 flex flex-wrap gap-2">
            {genres.map((genre) => (
              <span
                key={genre}
                className="rounded-full border border-white/10 bg-white/[0.055] px-3 py-1 text-[12px] font-bold text-white/58"
              >
                {genre}
              </span>
            ))}
          </div>

          <div className="sali-detail-subtitle-badge">
            <AiSubtitleAvailabilityBadge
              title={sourceCenterContext.originalTitle || sourceCenterContext.title || item.originalTitle || item.title}
              season={sourceCenterContext.seasonNumber}
              episode={sourceCenterContext.episodeNumber}
              language="tr"
              className="mt-4"
            />
          </div>

          <p className="sali-detail-overview mt-7 max-w-[55rem] text-[clamp(1rem,1.12vw,1.34rem)] font-medium leading-[1.62] text-white/72 drop-shadow-[0_8px_30px_rgba(0,0,0,0.9)]">
            {item.overview || `${item.title}, Sali Cinema arşivinde yer alan seçili içeriklerden biridir.`}
          </p>

          {castRow.length > 0 && (
            <div className="sali-detail-cast mt-8">
              <div className="mb-3 flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-white/[0.07] text-white/58 shadow-[0_12px_34px_rgba(0,0,0,0.4)]">
                    <Users size={17} />
                  </span>
                  <div>
                    <div className="text-[11px] font-black uppercase tracking-[0.24em] text-white/46">
                      Oyuncular
                    </div>
                    <div className="mt-0.5 text-[0.72rem] font-bold text-white/32">
                      Başrol ve öne çıkan kadro
                    </div>
                  </div>
                </div>
                <div className="rounded-full border border-white/10 bg-white/[0.055] px-3 py-1 text-[10px] font-black uppercase tracking-[0.16em] text-white/42">
                  {castRow.length} Kişi
                </div>
              </div>

              <div
                data-detail-horizontal-row="true"
                data-sali-detail-cast-row="true"
                className="flex max-w-[62rem] gap-3.5 overflow-x-auto px-2 pb-3 pt-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {castRow.map((person) => (
                  <div
                    key={`${person.id}-${person.character || ""}`}
                    className="group relative flex h-[8.15rem] w-[15.8rem] flex-none overflow-hidden rounded-[1.35rem] border border-white/10 bg-white/[0.062] p-2.5 shadow-[0_18px_54px_rgba(0,0,0,0.34)] backdrop-blur-2xl"
                  >
                    <div className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300 group-hover:opacity-100 group-data-[sali-detail-active=true]:opacity-100">
                      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_18%_50%,rgba(255,255,255,0.18),transparent_58%)]" />
                      <div className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-white/[0.055] to-transparent" />
                    </div>

                    <div className="sali-detail-cast-photo relative h-full w-[4.85rem] shrink-0 overflow-hidden rounded-2xl bg-white/[0.055] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.08)]">
                      {person.profile_path ? (
                        <img
                          src={imageUrl(person.profile_path, "w185")}
                          alt={person.name}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover object-top"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-white/24">
                          <Users size={30} />
                        </div>
                      )}
                    </div>

                    <div className="sali-detail-cast-copy relative flex min-w-0 flex-1 flex-col justify-center px-3 pb-1">
                      <div className="mb-2 w-fit rounded-full border border-white/10 bg-black/24 px-2 py-0.5 text-[8px] font-black uppercase tracking-[0.16em] text-white/35">
                        Cast
                      </div>
                      <div className="line-clamp-2 text-[0.96rem] font-black leading-[1.05] text-white/86">
                        {person.name}
                      </div>
                      <div className="mt-1 line-clamp-2 text-[0.72rem] font-semibold leading-tight text-white/42">
                        {person.character}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <ScoreRail mobile />

          <div className="sali-detail-actions mt-8 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handlePlay}
              disabled={isRealDebridAutoResolving}
              className="inline-flex h-12 items-center gap-3 rounded-xl bg-white px-6 text-sm font-black uppercase tracking-[0.12em] text-black shadow-[0_0_34px_rgba(255,255,255,0.20)] transition-opacity hover:opacity-90 disabled:cursor-wait disabled:opacity-70"
            >
              {isRealDebridAutoResolving ? <Loader2 size={17} className="animate-spin" /> : <Play size={17} fill="currentColor" />}
              {isRealDebridAutoResolving ? "Kaynak Aranıyor" : "Oynat"}
            </button>

            <button
              type="button"
              onClick={onToggleWatchlist}
              className="inline-flex h-12 items-center gap-3 rounded-xl border border-white/12 bg-white/[0.065] px-6 text-sm font-black uppercase tracking-[0.12em] text-white/82 transition-colors hover:border-white/24 hover:bg-white/[0.11]"
            >
              {isWatchlisted ? <Check size={17} /> : <Plus size={17} />}
              {isWatchlisted ? "Listede" : "Listeye Ekle"}
            </button>

            <div className="ml-2 text-[11px] font-bold uppercase tracking-[0.22em] text-white/34">
              ESC / Backspace ile çık
            </div>
          </div>
        </motion.section>

        <motion.aside
          key={`detail-poster-${item.id}`}
          className="sali-detail-aside flex items-center justify-center pb-[1vh]"
          initial={{ opacity: 0, x: 24, scale: 0.965, filter: "blur(4px)" }}
          animate={{ opacity: 1, x: 0, scale: 1, filter: "blur(0px)" }}
          exit={{ opacity: 0, x: 18, scale: 0.985, filter: "blur(3px)" }}
          transition={{ duration: 0.56, ease: [0.16, 1, 0.3, 1] }}
        >
          <div className="relative w-full max-w-[21.5rem]">
            <div className="absolute -inset-5 rounded-[2rem] bg-white/[0.055] blur-2xl" />
            <div className="sali-detail-poster-frame relative overflow-hidden rounded-[1.65rem] border border-white/14 bg-zinc-950 shadow-[0_30px_120px_rgba(0,0,0,0.75)]">
              {poster ? (
                <img
                  src={poster}
                  alt={item.title}
                  referrerPolicy="no-referrer"
                  className="aspect-[2/3] w-full object-cover"
                />
              ) : (
                <div className="flex aspect-[2/3] w-full items-center justify-center bg-white/[0.04] text-white/35">
                  Poster yok
                </div>
              )}
            </div>

            <div className="sali-detail-facts mt-4 rounded-2xl border border-white/8 bg-black/45 p-4 backdrop-blur-xl">
              <div className="text-[10px] font-black uppercase tracking-[0.22em] text-white/38">
                İçerik Bilgisi
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 text-sm">
                <div className="text-white/42">Tür</div>
                <div className="text-right font-bold text-white/76">{getTypeLabel(item)}</div>
                <div className="text-white/42">Stüdyo</div>
                <div className="text-right font-bold text-white/76">{getStudioLabel(item.studio)}</div>
                <div className="text-white/42">Puan</div>
                <div className="text-right font-bold text-white/76">TMDB {tmdbRating}</div>
              </div>
            </div>

            <ScoreRail />
          </div>
        </motion.aside>
      </div>

      {!openedSeason && hasLowerRows && (
        <motion.div
          key={`detail-lower-${item.id}`}
          data-sali-detail-lower="true"
          className="relative z-10 -mt-2 pb-14"
          initial={{ opacity: 0, y: 18, filter: "blur(4px)" }}
          animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
          transition={{ duration: 0.52, delay: 0.04, ease: [0.16, 1, 0.3, 1] }}
        >
          {hasSeasonRows && SeasonRow()}

          {sequelItems.length > 0 && (
            <RelatedRow
              title="Aynı Seri / Devam Filmleri"
              icon={<Layers size={18} />}
              items={sequelItems}
            />
          )}

          {similarItems.length > 0 && (
            <RelatedRow
              title="Benzer Yapımlar"
              icon={<Sparkles size={18} />}
              items={similarItems}
            />
          )}
        </motion.div>
      )}

      <AnimatePresence>
        {isRealDebridAutoResolving && !isRealDebridOpen && !playerSource && !isExternalPlayerOpen && (
          <motion.div
            data-sali-rd-search-overlay="true"
            className="fixed inset-0 z-[1140] flex items-center justify-center bg-black/38 px-6 backdrop-blur-md"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          >
            <motion.div
              className="relative w-full max-w-md overflow-hidden rounded-[1.65rem] border border-white/12 bg-[#08090c]/92 p-6 shadow-[0_28px_100px_rgba(0,0,0,0.76)]"
              initial={{ opacity: 0, y: 12, scale: 0.985 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.99 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            >
              <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_20%_0%,rgba(255,255,255,0.10),transparent_38%),radial-gradient(ellipse_at_85%_20%,rgba(16,185,129,0.16),transparent_36%)]" />
              <div className="relative flex items-center gap-4">
                <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-emerald-300/18 bg-emerald-300/[0.08] text-emerald-200 shadow-[0_0_38px_rgba(16,185,129,0.12)]">
                  <Loader2 size={25} className="animate-spin" />
                </div>
                <div className="min-w-0">
                  <div className="text-[10px] font-black uppercase tracking-[0.28em] text-emerald-200/68">Sali Source Center</div>
                  <div className="mt-1 truncate text-xl font-black tracking-[-0.03em] text-white">Kaynak aranıyor</div>
                  <div className="mt-1 truncate text-sm font-semibold text-white/42">{item.title}</div>
                </div>
              </div>

              <div className="relative mt-5 h-1.5 overflow-hidden rounded-full bg-white/[0.07]">
                <div className="h-full w-1/2 animate-[sali-rd-scan_1.15s_ease-in-out_infinite] rounded-full bg-white/80 shadow-[0_0_24px_rgba(255,255,255,0.34)]" />
              </div>

              <div className="relative mt-4 grid grid-cols-3 gap-2 text-center">
                {["Cloud", "Eşleşme", "Player"].map((step) => (
                  <div key={step} className="rounded-xl border border-white/8 bg-white/[0.045] px-2 py-2 text-[9px] font-black uppercase tracking-[0.18em] text-white/45">
                    {step}
                  </div>
                ))}
              </div>

              <style>{"@keyframes sali-rd-scan { 0% { transform: translateX(-105%); } 55% { transform: translateX(65%); } 100% { transform: translateX(205%); } }"}</style>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {isRealDebridOpen && (
          <motion.div
            data-sali-rd-modal="true"
            className="fixed inset-0 z-[1150] flex items-center justify-center bg-black/76 px-6 backdrop-blur-xl"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
          >
            <motion.div
              className="relative grid max-h-[86vh] w-full max-w-5xl overflow-hidden rounded-[2rem] border border-white/12 bg-[#08090c] shadow-[0_38px_140px_rgba(0,0,0,0.82)] md:h-[680px] md:grid-cols-[minmax(0,1fr)_22rem]"
              initial={{ opacity: 0, y: 20, scale: 0.985 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 14, scale: 0.99 }}
              transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
            >
              <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_16%_0%,rgba(16,185,129,0.16),transparent_38%),radial-gradient(ellipse_at_92%_18%,rgba(255,255,255,0.08),transparent_34%),linear-gradient(135deg,rgba(255,255,255,0.04),transparent_48%)]" />

              <div className="relative flex min-w-0 flex-col overflow-y-auto p-9 pr-6 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                <div className="flex items-start justify-between gap-5">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.28em] text-emerald-200/72">
                      <BadgeCheck size={15} />
                      Sali Source Center
                    </div>
                    <h3 className="mt-4 line-clamp-2 text-3xl font-black tracking-[-0.045em] text-white md:text-4xl">
                      {sourceCenterContext.title}
                    </h3>
                    <p className="mt-3 max-w-2xl text-sm font-semibold leading-relaxed text-white/45">
                      Kayıtlı kaynaklardan birini seçebilir veya yeni bir kaynak ekleyebilirsin.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        sourceProvidersOpenRef.current = true;
                        setIsSourceProvidersOpen(true);
                      }}
                      disabled={isRealDebridResolving || isPersonalSourceBusy}
                      aria-haspopup="dialog"
                      aria-expanded={isSourceProvidersOpen}
                      className="mt-4 inline-flex h-10 items-center gap-2 rounded-xl border border-emerald-300/18 bg-emerald-300/[0.065] px-3 text-[10px] font-black uppercase tracking-[0.15em] text-emerald-200/80 transition-colors hover:bg-emerald-300/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-200 disabled:opacity-40"
                    >
                      <Layers size={15} />Kaynak sağlayıcıları
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      cancelAutomaticRealDebridSearch();
                      setIsRealDebridOpen(false);
                    }}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/[0.045] text-white/64 transition-colors hover:bg-white/10 hover:text-white"
                  >
                    <X size={20} />
                  </button>
                </div>

                <div className="mt-8 flex min-h-0 flex-1 flex-col">
                  <button
                    type="button"
                    className="flex h-14 w-full shrink-0 items-center justify-between rounded-[1.7rem] border border-white/12 bg-white/[0.075] px-5 text-left text-lg font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.07)] transition-colors hover:border-white/24 hover:bg-white/[0.105]"
                  >
                    <span className="truncate">{getSourcePickerTitle(realDebridSuggestions, debridProvider)}</span>
                    <ChevronDown size={22} className="shrink-0 text-white/45" />
                  </button>

                  <div ref={sourceSubtitleRowsRef} className="mt-5 flex min-h-0 flex-1 flex-col space-y-2 overflow-y-auto pr-1 [scrollbar-color:rgba(255,255,255,0.34)_transparent]">
                    {realDebridSuggestions.length > 0 ? (
                      realDebridSuggestions.map((suggestion, index) => {
                        const facts = getSourceTechnicalFacts(suggestion);
                        const isReady = Boolean(suggestion.streamUrl);

                        return (
                          <button
                            key={(suggestion.streamUrl || suggestion.sourceLink || suggestion.filename || "source") + "-" + index}
                            type="button"
                            data-subtitle-source={getSourceSubtitleCheckKey(suggestion) || undefined}
                            onFocus={() => sourceSubtitleScopeRef.current?.enqueue(suggestion)}
                            onClick={() => void handleSourceSuggestionClick(suggestion)}
                            disabled={isRealDebridResolving || isPersonalSourceBusy}
                            className="group grid w-full grid-cols-[8.5rem_minmax(0,1fr)_3.25rem] items-center gap-4 rounded-[1.25rem] border border-transparent bg-transparent px-4 py-4 text-left transition-colors hover:border-white/10 hover:bg-white/[0.065] focus-visible:border-white/70 focus-visible:bg-white/[0.08] focus-visible:outline-none"
                          >
                            <div className="min-w-0 text-white">
                              <div className="text-lg font-semibold leading-[1.05] tracking-[-0.03em]">
                                {getSourceStatusLabel(suggestion)}
                              </div>
                              <div className="mt-1 text-xl font-semibold leading-[1.02] tracking-[-0.035em]">
                                {getSourceProviderName(suggestion)}
                              </div>
                              <div className="mt-1 text-xl font-semibold leading-[1.02] tracking-[-0.035em]">
                                {getSourceResolutionLabel(suggestion)}
                              </div>
                            </div>

                            <div className="min-w-0">
                              <div className="truncate text-[1.02rem] font-semibold leading-tight text-white/92">
                                {suggestion.filename || sourceCenterContext.title}
                              </div>
                              <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.94rem] font-semibold leading-tight text-white/74">
                                <SourceSubtitleBadge source={suggestion} />
                                {facts.length > 0 ? facts.map((fact) => (
                                  <span key={fact} className="inline-flex items-center gap-1">
                                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-300/80" />
                                    {fact}
                                  </span>
                                )) : (
                                  <span className="inline-flex items-center gap-1">
                                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-300/80" />
                                    {suggestion.debridProvider === "alldebrid" ? "AllDebrid" : "Real-Debrid"}
                                  </span>
                                )}
                              </div>
                              <div className="mt-1 truncate text-[0.84rem] font-bold uppercase tracking-[0.12em] text-white/34">
                                {suggestion.sourceLink?.startsWith("personal:") ? "Yerel dosya · Bu bilgisayarda" : `${suggestion.matchSource || "cloud"} / ${suggestion.host || (suggestion.debridProvider === "alldebrid" ? "AllDebrid" : "Real-Debrid")}`}
                              </div>
                            </div>

                            <div className={[
                              "flex h-12 w-12 items-center justify-center rounded-full transition-all",
                              index === 0
                                ? "bg-emerald-400 text-black shadow-[0_0_32px_rgba(52,211,153,0.28)]"
                                : "bg-white/[0.08] text-white/74 group-hover:bg-white group-hover:text-black"
                            ].join(" ")}>
                              {isRealDebridResolving && !isReady ? (
                                <Loader2 size={20} className="animate-spin" />
                              ) : (
                                <Play size={20} fill="currentColor" />
                              )}
                            </div>
                          </button>
                        );
                      })
                    ) : realDebridPendingMessage ? (
                      <div className="my-auto rounded-[1.5rem] border border-sky-300/14 bg-sky-300/[0.055] p-7">
                        <div className="flex items-start gap-5">
                          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-sky-200/15 bg-sky-200/[0.07] text-sky-100/80">
                            <Loader2 size={22} className="animate-spin" />
                          </div>
                          <div>
                            <div className="text-lg font-black tracking-[-0.03em] text-white">Bölüm hazırlanıyor</div>
                            <p className="mt-2 max-w-xl text-sm font-semibold leading-relaxed text-white/52">
                              {realDebridPendingMessage}
                            </p>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="my-auto rounded-[1.5rem] border border-white/10 bg-white/[0.035] p-7">
                        <div className="flex items-start gap-5">
                          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.05] text-white/58">
                            <Link2 size={22} />
                          </div>
                          <div>
                            <div className="text-lg font-black tracking-[-0.03em] text-white">Kaynak seçilemedi</div>
                            <p className="mt-2 max-w-xl text-sm font-semibold leading-relaxed text-white/45">
                              Hoster linki veya magnet yapıştırıp çözümleme hesabını seçerek oynatıcıya aktarabilirsin.
                            </p>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {realDebridError && (
                    <div className="mt-5 flex shrink-0 items-start gap-3 rounded-2xl border border-red-400/16 bg-red-500/10 p-4 text-sm font-semibold text-red-100/80">
                      <AlertCircle size={18} className="mt-0.5 shrink-0" />
                      <span>{realDebridError}</span>
                    </div>
                  )}
                  {sourceProviderWarnings.length > 0 && (
                    <div role="status" className="mt-3 shrink-0 rounded-2xl border border-amber-300/14 bg-amber-300/[0.055] px-4 py-3 text-xs font-semibold leading-5 text-amber-100/70">
                      {sourceProviderWarnings.map((warning) => <p key={warning}>{warning}</p>)}
                    </div>
                  )}
                </div>

                <div className="hidden">
                  {bestRealDebridSuggestion && (
                    <button
                      type="button"
                      onClick={() => void handleSourceSuggestionClick(bestRealDebridSuggestion)}
                      className="group relative overflow-hidden rounded-[1.45rem] border border-emerald-200/18 bg-emerald-300/[0.065] p-5 text-left shadow-[0_22px_80px_rgba(0,0,0,0.48)] transition-colors hover:border-emerald-100/35 hover:bg-emerald-300/[0.09]"
                    >
                      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_0%_0%,rgba(16,185,129,0.18),transparent_45%)] opacity-80" />
                      <div className="relative flex items-start justify-between gap-5">
                        <div className="min-w-0">
                          <div className="mb-3 flex flex-wrap items-center gap-2">
                            <span className="rounded-full bg-white px-3 py-1 text-[10px] font-black uppercase tracking-[0.18em] text-black">
                              {Number(bestRealDebridSuggestion.sourceProfile?.qualityTier || 0) >= 4 ? "En iyi 4K kaynak" : "En iyi kaynak"}
                            </span>
                            {getSourceQualityBadges(bestRealDebridSuggestion).map((badge) => (
                              <span key={badge} className="rounded-full border border-white/12 bg-black/24 px-3 py-1 text-[10px] font-black uppercase tracking-[0.16em] text-white/68">
                                {badge}
                              </span>
                            ))}
                          </div>
                          <div className="line-clamp-2 text-lg font-black leading-tight text-white">
                            {bestRealDebridSuggestion.filename || sourceCenterContext.title + " - Real-Debrid"}
                          </div>
                          <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] font-black uppercase tracking-[0.16em] text-white/42">
                            <span>{bestRealDebridSuggestion.host || "Real-Debrid"}</span>
                            <span>•</span>
                            <span>{bestRealDebridSuggestion.matchSource || "cloud"}</span>
                            <span>•</span>
                            <span>{formatSourceBytes(bestRealDebridSuggestion.filesize)}</span>
                            <span>•</span>
                            <span>{getSourceConfidenceLabel(bestRealDebridSuggestion.matchScore)}</span>
                          </div>
                        </div>
                        <div className="flex h-12 shrink-0 items-center gap-2 rounded-xl bg-white px-4 text-[11px] font-black uppercase tracking-[0.14em] text-black shadow-[0_0_32px_rgba(255,255,255,0.22)] transition-transform group-hover:scale-[1.03]">
                          <Play size={15} fill="currentColor" />
                          {bestRealDebridSuggestion.streamUrl ? "Oynat" : "Çöz ve Oynat"}
                        </div>
                      </div>
                    </button>
                  )}

                  {realDebridSuggestions.length > 1 && (
                    <div className="rounded-[1.35rem] border border-white/10 bg-white/[0.035] p-4">
                      <div className="mb-3 flex items-center justify-between gap-3">
                        <div className="text-[11px] font-black uppercase tracking-[0.22em] text-white/58">Alternatif kaynaklar</div>
                        <div className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-[10px] font-black uppercase tracking-[0.16em] text-white/38">
                          {realDebridSuggestions.length - 1} aday
                        </div>
                      </div>
                      <div className="space-y-2">
                        {realDebridSuggestions.slice(1).map((suggestion, index) => (
                          <button
                            key={(suggestion.streamUrl || suggestion.sourceLink || "suggestion") + "-" + index}
                            type="button"
                            onClick={() => void handleSourceSuggestionClick(suggestion)}
                            className="group flex w-full items-center justify-between gap-4 rounded-xl border border-white/8 bg-black/24 px-4 py-3 text-left transition-colors hover:border-white/20 hover:bg-white/[0.07]"
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5 pb-1.5">
                                {getSourceQualityBadges(suggestion).slice(0, 3).map((badge) => (
                                  <span key={badge} className="rounded-full bg-white/[0.08] px-2 py-0.5 text-[8px] font-black uppercase tracking-[0.12em] text-white/50">
                                    {badge}
                                  </span>
                                ))}
                              </div>
                              <div className="truncate text-sm font-black text-white/82">
                                {suggestion.filename || sourceCenterContext.title + " - Real-Debrid"}
                              </div>
                              <div className="mt-1 text-[10px] font-black uppercase tracking-[0.16em] text-white/34">
                                {suggestion.matchSource || "cloud"} • {suggestion.host || "Real-Debrid"} • {formatSourceBytes(suggestion.filesize)}
                              </div>
                            </div>
                            <div className="shrink-0 rounded-full bg-white px-3 py-1 text-[10px] font-black text-black opacity-86 transition-opacity group-hover:opacity-100">
                              {suggestion.streamUrl ? "Oynat" : "Çöz"}
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {!bestRealDebridSuggestion && (
                    <div className="rounded-[1.35rem] border border-white/10 bg-white/[0.035] p-5">
                      <div className="flex items-start gap-4">
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.05] text-white/58">
                          <Link2 size={20} />
                        </div>
                        <div>
                          <div className="text-lg font-black tracking-[-0.03em] text-white">Cloud kaynağı seçilemedi</div>
                          <p className="mt-1 text-sm font-semibold leading-relaxed text-white/43">
                            Hoster linki veya magnet yapıştırıp çözümleme hesabını seçerek oynatıcıya aktarabilirsin.
                          </p>
                        </div>
                      </div>
                    </div>
                  )}

                  {realDebridError && (
                    <div className="flex items-start gap-3 rounded-2xl border border-red-400/16 bg-red-500/10 p-4 text-sm font-semibold text-red-100/80">
                      <AlertCircle size={18} className="mt-0.5 shrink-0" />
                      <span>{realDebridError}</span>
                    </div>
                  )}
                </div>
              </div>

              <aside className="relative flex min-h-0 flex-col border-t border-white/10 bg-black/22 p-8 md:border-l md:border-t-0">
                <div className="min-h-0 flex-1 overflow-y-auto pr-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                <div className="text-[10px] font-black uppercase tracking-[0.26em] text-white/42">Yeni kaynak ekle</div>
                {window.saliDesktop?.choosePersonalMedia && <PersonalSourcePicker
                  key={`${sourceCenterContext.mediaKey}:${sourceCenterContext.tmdbId}:${sourceCenterContext.type}:${sourceCenterContext.seasonNumber}:${sourceCenterContext.episodeNumber}`}
                  context={sourceCenterContext}
                  onSelectEpisode={(seasonNumber, episodeNumber) => void handleEpisodePlay({
                    id: `${item.id}:${seasonNumber}:${episodeNumber}`,
                    seasonNumber, number: episodeNumber, title: `${episodeNumber}. Bölüm`,
                    overview: "", stillUrl: ""
                  })}
                  disabled={isRealDebridResolving}
                  onStart={cancelAutomaticRealDebridSearch}
                  onBusyChange={setIsPersonalSourceBusy}
                  onAdded={(source) => {
                    setRealDebridSuggestions(current => mergeSourceSuggestions([source], current));
                    setRealDebridError("");
                    setRealDebridPendingMessage("");
                  }}
                />}
                <p className="mt-3 text-sm font-semibold leading-relaxed text-white/42">
                  Eklediğin her farklı magnet bu film veya diziye ayrıca kaydedilir; mevcut kaynakların silinmez.
                </p>

                <div className="mt-6 space-y-5">
                  <label className="block">
                    <span className="mb-2.5 flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.2em] text-white/45">
                      <Link2 size={13} />
                      Yeni Link / Magnet
                    </span>
                    <textarea
                      value={realDebridLink}
                      disabled={isPersonalSourceBusy}
                      onChange={(event) => handleRealDebridLinkChange(event.target.value)}
                      placeholder="https://... veya magnet:?xt=..."
                      className="h-28 w-full resize-none rounded-2xl border border-white/10 bg-black/38 px-4 py-3.5 text-sm font-semibold text-white outline-none transition-colors placeholder:text-white/22 focus:border-emerald-300/45"
                    />
                  </label>

                  <label className="block">
                    <span className="mb-2.5 flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.2em] text-white/45">
                      <KeyRound size={13} />
                      RD Token
                    </span>
                    <input
                      type="password"
                      value={realDebridToken}
                      onChange={(event) => setRealDebridToken(event.target.value)}
                      placeholder=".env token varsa boş bırak"
                      className="h-12 w-full rounded-2xl border border-white/10 bg-black/38 px-4 text-sm font-semibold text-white outline-none transition-colors placeholder:text-white/22 focus:border-emerald-300/45"
                    />
                  </label>

                  <label className="block">
                    <span className="mb-2.5 flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.2em] text-white/45">
                      <KeyRound size={13} />
                      AllDebrid Token
                    </span>
                    <input
                      type="password"
                      value={allDebridToken}
                      disabled={isRealDebridResolving || isPersonalSourceBusy}
                      autoComplete="off"
                      onChange={(event) => {
                        setAllDebridToken(event.target.value);
                        if (event.target.value.trim()) {
                          cancelAutomaticRealDebridSearch();
                          setDebridProvider("alldebrid");
                        }
                      }}
                      placeholder="Sunucuda tanımlıysa boş bırak"
                      className="h-12 w-full rounded-2xl border border-white/10 bg-black/38 px-4 text-sm font-semibold text-white outline-none transition-colors placeholder:text-white/22 focus:border-emerald-300/45"
                    />
                  </label>

                  <label className="block">
                    <span className="mb-2.5 block text-[10px] font-black uppercase tracking-[0.2em] text-white/45">Çözümleme hesabı</span>
                    <select
                      value={debridProvider}
                      disabled={isRealDebridResolving || isPersonalSourceBusy}
                      onChange={(event) => {
                        cancelAutomaticRealDebridSearch();
                        setDebridProvider(event.target.value === "alldebrid" ? "alldebrid" : "realdebrid");
                      }}
                      className="h-12 w-full rounded-2xl border border-white/10 bg-black/38 px-4 text-sm font-semibold text-white outline-none transition-colors focus:border-emerald-300/45"
                    >
                      <option value="realdebrid" className="bg-[#08090c]">Real-Debrid</option>
                      <option value="alldebrid" className="bg-[#08090c]">AllDebrid</option>
                    </select>
                    <span className="mt-2 block text-[11px] font-semibold leading-relaxed text-white/42">Link/magnet çözümlemede kullanılır; addon hesabı addon ayarlarında yönetilir.</span>
                  </label>

                  <label className="block">
                    <span className="mb-2.5 block text-[10px] font-black uppercase tracking-[0.2em] text-white/45">Şifre</span>
                    <input
                      type="password"
                      value={realDebridPassword}
                      onChange={(event) => setRealDebridPassword(event.target.value)}
                      placeholder="Opsiyonel"
                      className="h-12 w-full rounded-2xl border border-white/10 bg-black/38 px-4 text-sm font-semibold text-white outline-none transition-colors placeholder:text-white/22 focus:border-emerald-300/45"
                    />
                  </label>
                </div>
                </div>

                <div className="shrink-0 pt-6">
                  <div className="rounded-2xl border border-white/8 bg-white/[0.035] p-4 text-[11px] font-bold leading-relaxed text-white/34">
                    Farklı magnetler ayrı ayrı saklanır. Aynı magneti tekrar eklersen kopya oluşturulmaz, kaynak bilgisi güncellenir.
                  </div>

                  <button
                    type="button"
                    onClick={() => handleResolveRealDebrid()}
                    disabled={isRealDebridResolving || isPersonalSourceBusy}
                    className="mt-5 inline-flex h-[3.2rem] w-full items-center justify-center gap-3 rounded-2xl bg-white px-5 text-sm font-black uppercase tracking-[0.12em] text-black shadow-[0_0_34px_rgba(255,255,255,0.18)] transition-opacity hover:opacity-90 disabled:cursor-wait disabled:opacity-60"
                  >
                    {isRealDebridResolving ? <Loader2 size={17} className="animate-spin" /> : <Play size={17} fill="currentColor" />}
                    {isRealDebridResolving ? "Çözülüyor" : "Kaydet ve Oynat"}
                  </button>
                </div>
              </aside>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {isSourceProvidersOpen && <SourceProvidersPanel token={realDebridToken} onClose={closeSourceProviders} />}
      </AnimatePresence>

      <AnimatePresence>
        {!onOpenPlayer && playerSource && (
          <EmbyPlayer
            source={playerSource}
            onClose={() => setPlayerSource(null)}
          />
        )}
      </AnimatePresence>
    </motion.div>
  );
};
