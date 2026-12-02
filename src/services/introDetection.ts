export type IntroTimingSource = {
  src?: string;
  type?: "movie" | "show";
  tmdbId?: number;
  seasonNumber?: number;
  episodeNumber?: number;
  filename?: string;
  filesize?: number;
};

export type EpisodeIntro = {
  start: number;
  end: number;
  source: "chapter" | "audio-fingerprint";
  confidence: number;
};

export type EpisodeIntroResult = {
  sourceKey: string;
  intro: EpisodeIntro;
};

// This key owns an in-memory response only. Source/version evidence is supplied
// by the backend; old episode/filename localStorage guesses are never reused.
export const getEpisodeIntroContextKey = (source: IntroTimingSource, sessionId: string) => {
  if (
    source.type !== "show"
    || !Number.isSafeInteger(source.tmdbId) || (source.tmdbId ?? 0) <= 0
    || !Number.isSafeInteger(source.seasonNumber) || (source.seasonNumber ?? -1) < 0
    || !Number.isSafeInteger(source.episodeNumber) || (source.episodeNumber ?? 0) < 1
    || !sessionId
  ) {
    return "";
  }

  return JSON.stringify([
    sessionId, source.src, source.tmdbId, source.seasonNumber,
    source.episodeNumber, source.filename, source.filesize
  ]);
};

export const normalizeEpisodeIntroResponse = (
  payload: unknown,
  sessionId: string
): EpisodeIntroResult | null => {
  if (!payload || typeof payload !== "object" || !sessionId) return null;
  const value = payload as Record<string, unknown>;
  if (
    value.status !== "ready"
    || value.sessionId !== sessionId
    || typeof value.sourceKey !== "string"
    || !/^[a-f0-9]{64}$/i.test(value.sourceKey)
    || !value.intro || typeof value.intro !== "object"
  ) {
    return null;
  }

  const intro = value.intro as Record<string, unknown>;
  const { start, end, confidence } = intro;
  if (
    typeof start !== "number" || !Number.isFinite(start) || start < 0 || start > 600
    || typeof end !== "number" || !Number.isFinite(end) || end > 600
    || end - start < 10 || end - start > 180
    || typeof confidence !== "number" || !Number.isFinite(confidence)
    || confidence < 0.9 || confidence > 1
    || (intro.source !== "chapter" && intro.source !== "audio-fingerprint")
  ) {
    return null;
  }

  return {
    sourceKey: value.sourceKey,
    intro: { start, end, source: intro.source, confidence }
  };
};

export const isEpisodeIntroVisible = (intro: EpisodeIntro | null, currentTime: number, duration: number) => (
  Boolean(
    intro && Number.isFinite(duration) && duration > 0
    && intro.end <= Math.min(duration, 600, duration * 0.25)
    && Number.isFinite(currentTime) && currentTime >= intro.start && currentTime < intro.end
  )
);
