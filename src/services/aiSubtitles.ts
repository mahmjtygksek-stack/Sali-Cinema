export type AiSubtitleQuality = {
  cue_count: number;
  structure_errors: number;
  mojibake_warnings: number;
  reasoning_leaks: number;
};

export type AiSubtitleAvailability = {
  available: true;
  candidate_id?: string;
  label?: string;
  provider?: string;
  type?: string;
  source_priority?: string;
  quality: AiSubtitleQuality;
  srt_url?: string;
  vtt_url?: string;
};

export type AiSubtitlePlayerCandidate = {
  id: string;
  label: string;
  language: string;
  type: "ai_generated" | string;
  provider: "ai-local" | string;
  source_priority: "fallback";
  is_ai: true;
  is_official: false;
  is_human: false;
  url: string;
  format: "vtt";
};

type AiSubtitleAvailabilityPayload = Partial<AiSubtitleAvailability> & {
  ok?: boolean;
  available?: boolean;
  quality?: Partial<Record<keyof AiSubtitleQuality, unknown>>;
};

type GetAiSubtitleAvailabilityParams = {
  title?: string;
  season?: number | string;
  episode?: number | string;
  language?: string;
  signal?: AbortSignal;
};

const normalizeTitleSearchText = (input = "") => input
  .trim()
  .toLowerCase()
  .normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "")
  .replace(/&/g, " and ")
  .replace(/[^a-z0-9]+/g, " ")
  .replace(/\s+/g, " ")
  .trim();

const KNOWN_TITLE_ALIASES: Array<{ slug: string; match: RegExp }> = [
  { slug: "key_and_peele", match: /\bkey\b.*\bpeele\b/ },
  { slug: "the_wire", match: /\bthe\b.*\bwire\b/ }
];

export const normalizeTitleSlug = (input = "") => {
  const searchable = normalizeTitleSearchText(input)
    .replace(/\bs\d{1,2}e\d{1,2}\b.*$/i, "")
    .replace(/\b\d{1,2}x\d{1,2}\b.*$/i, "")
    .trim();

  const knownAlias = KNOWN_TITLE_ALIASES.find((alias) => alias.match.test(searchable));
  if (knownAlias) return knownAlias.slug;

  return searchable
    .replace(/\bseason\s+\d+\b.*$/i, "")
    .replace(/\bepisode\s+\d+\b.*$/i, "")
    .replace(/\s+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");
};

export const isSafeAiSubtitleFileUrl = (url: unknown): url is string => (
  typeof url === "string" && url.startsWith("/api/ai-subtitles/file")
);

export const isSafeAiSubtitleVttUrl = (url: unknown): url is string => (
  typeof url === "string" && url.startsWith("/api/ai-subtitles/vtt")
);

const toPositiveInteger = (value?: number | string) => {
  const numberValue = Number(value);
  return Number.isInteger(numberValue) && numberValue > 0 ? numberValue : null;
};

const issueCount = (value: unknown) => {
  if (Array.isArray(value)) return value.length;
  const numberValue = Number(value || 0);
  return Number.isFinite(numberValue) ? numberValue : 1;
};

const normalizeQuality = (quality?: Partial<Record<keyof AiSubtitleQuality, unknown>>): AiSubtitleQuality | null => {
  const normalized = {
    cue_count: Number(quality?.cue_count || 0) || 0,
    structure_errors: issueCount(quality?.structure_errors),
    mojibake_warnings: issueCount(quality?.mojibake_warnings),
    reasoning_leaks: issueCount(quality?.reasoning_leaks)
  };

  if (normalized.cue_count <= 0) return null;
  if (normalized.structure_errors !== 0) return null;
  if (normalized.mojibake_warnings !== 0) return null;
  if (normalized.reasoning_leaks !== 0) return null;

  return normalized;
};

export async function getAiSubtitleAvailability({
  title,
  season,
  episode,
  language = "tr",
  signal
}: GetAiSubtitleAvailabilityParams): Promise<AiSubtitleAvailability | null> {
  const safeTitle = normalizeTitleSlug(title);
  const safeLanguage = normalizeTitleSlug(language) || "tr";
  const seasonNumber = toPositiveInteger(season);
  const episodeNumber = toPositiveInteger(episode);

  if (!safeTitle || !seasonNumber || !episodeNumber) return null;

  const params = new URLSearchParams({
    title: safeTitle,
    season: String(seasonNumber),
    episode: String(episodeNumber),
    language: safeLanguage
  });

  try {
    const response = await fetch(`/api/ai-subtitles/availability?${params.toString()}`, { signal });
    if (!response.ok) return null;

    const payload = await response.json() as AiSubtitleAvailabilityPayload;
    if (!payload?.ok || payload.available !== true) return null;

    const quality = normalizeQuality(payload.quality);
    if (!quality) return null;

    return {
      available: true,
      candidate_id: payload.candidate_id,
      label: payload.label,
      provider: payload.provider,
      type: payload.type,
      source_priority: payload.source_priority,
      quality,
      ...(isSafeAiSubtitleFileUrl(payload.srt_url) ? { srt_url: payload.srt_url } : {}),
      ...(isSafeAiSubtitleVttUrl(payload.vtt_url) ? { vtt_url: payload.vtt_url } : {})
    };
  } catch (error) {
    if ((error as { name?: string })?.name === "AbortError") return null;
    return null;
  }
}

export async function getAiSubtitlePlayerCandidate(
  params: GetAiSubtitleAvailabilityParams
): Promise<AiSubtitlePlayerCandidate | null> {
  const availability = await getAiSubtitleAvailability(params);
  if (!availability || !isSafeAiSubtitleVttUrl(availability.vtt_url)) return null;

  return {
    id: availability.candidate_id || "ai-local-subtitle-tr",
    label: availability.label || "AI T\u00fcrk\u00e7e Altyaz\u0131",
    language: "tr",
    type: availability.type || "ai_generated",
    provider: availability.provider || "ai-local",
    source_priority: "fallback",
    is_ai: true,
    is_official: false,
    is_human: false,
    url: availability.vtt_url,
    format: "vtt"
  };
}
