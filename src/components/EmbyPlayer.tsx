/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { episodeWatchedKey, markEpisodeStarted, markWatchedKey } from "../services/watchedStore";
import { getCachedSeasonEpisodes } from "../services/livingInfo";
import { syncPlaybackProgress } from "../services/syncStore";
import {
  AudioLines,
  Cast,
  Captions,
  Check,
  ChevronLeft,
  FastForward,
  Loader2,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Rewind,
  Settings,
  Square,
  Upload,
  Volume2,
  VolumeX
} from "lucide-react";
import {
  getAiSubtitlePlayerCandidate,
  type AiSubtitlePlayerCandidate
} from "../services/aiSubtitles";
import {
  getEpisodeIntroContextKey,
  isEpisodeIntroVisible,
  normalizeEpisodeIntroResponse,
  type EpisodeIntroResult
} from "../services/introDetection";

export type PlayerSource = {
  src: string;
  transcodeAudioSrc?: string;
  nativeSessionId?: string;
  nativePlayback?: boolean;
  matchSource?: string;
  title: string;
  mediaKey?: string;
  type?: "movie" | "show";
  originalTitle?: string;
  tmdbId?: number;
  seasonNumber?: number;
  episodeNumber?: number;
  aiSubtitleCandidate?: AiSubtitlePlayerCandidate | null;
  subtitle?: string;
  poster?: string;
  filename?: string;
  host?: string;
  mimeType?: string;
  filesize?: number;
  year?: number;
  runtimeSeconds?: number;
  resumeSeconds?: number;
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

interface EmbyPlayerProps {
  source: PlayerSource;
  onClose: () => void;
}

type SubtitleCue = {
  id: number;
  ids: number[];
  start: number;
  end: number;
  lines: string[];
};

type SubtitleTrackItem = {
  id: string;
  label: string;
  cues: SubtitleCue[];
};

type EmbeddedSubtitleTrackItem = {
  id: string;
  streamIndex: number;
  label: string;
  language?: string;
  title?: string;
  codecName?: string;
  supported: boolean;
};

type EmbeddedAudioTrackItem = {
  id: string;
  streamIndex: number;
  label: string;
  language?: string;
  title?: string;
  codecName?: string;
  channels?: number;
  channelLayout?: string;
  bitRate?: number;
  sampleRate?: number;
  isDefault?: boolean;
  isCommentary?: boolean;
};


type MediaVideoInfo = {
  streamIndex: number;
  codecName: string;
  codecLongName?: string;
  codecTag?: string;
  profile?: string;
  level?: number;
  width: number;
  height: number;
  resolution?: string;
  pixelFormat?: string;
  bitDepth?: number;
  frameRate?: number;
  bitRate?: number;
  interlaced?: boolean;
  hdr?: {
    label: string;
    isHdr: boolean;
    dolbyVision?: boolean;
    dolbyVisionProfile?: number | null;
    colorTransfer?: string;
    colorPrimaries?: string;
    colorSpace?: string;
  } | null;
};

type MediaInfoResponse = {
  media: {
    format: {
      names: string[];
      longName?: string;
      durationSeconds?: number;
      size?: number;
      bitRate?: number;
      startTime?: number;
    };
    video: MediaVideoInfo | null;
    audio: Array<{
      streamIndex: number;
      codecName: string;
      profile?: string;
      channels?: number;
      channelLayout?: string;
      sampleRate?: number;
      bitRate?: number;
      language?: string;
      title?: string;
      isDefault?: boolean;
    }>;
    subtitles: Array<{
      streamIndex: number;
      codecName: string;
      language?: string;
      title?: string;
    }>;
    chapters: Array<{
      index: number;
      startTime: number;
      endTime: number;
      title?: string;
    }>;
  };
  source?: Partial<PlayerSource>;
  playback?: {
    videoMode?: string;
    videoTranscode?: boolean;
    qualityReduction?: boolean;
    audioRemuxUrl?: string;
    cacheProfile?: {
      blockBytes?: number;
      blockMb?: number;
      responseBlocks?: number;
      backgroundBlocks?: number;
      bitRate?: number;
    };
  };
  session?: {
    refreshable?: boolean;
    refreshCount?: number;
    lastRefreshAt?: number;
    lastError?: string;
  };
};

type SessionStatusResponse = {
  refreshable?: boolean;
  createdAt?: number;
  lastAccessAt?: number;
  stats?: {
    requests?: number;
    bytesServed?: number;
    networkBytesFetched?: number;
    networkFetchMs?: number;
    lastNetworkMbps?: number;
    averageNetworkMbps?: number;
    lastPrefetchMbps?: number;
    cacheHits?: number;
    cacheMisses?: number;
    prefetchCount?: number;
    prefetchBytes?: number;
    lastPrefetchAt?: number;
    lastPrefetchSeconds?: number;
    audioPrerollCount?: number;
    audioPrerollBytes?: number;
    audioPrerollSeconds?: number;
    audioPrerollTargetSeconds?: number;
    audioPrerollWaitMs?: number;
    audioPrerollReason?: string;
    audioSpoolActive?: boolean;
    audioSpoolBytes?: number;
    audioSpoolServedBytes?: number;
    audioSpoolLeadSeconds?: number;
    audioSpoolSegmentCount?: number;
    audioSpoolMode?: string;
    segmentPlaybackActive?: boolean;
    segmentPlaybackId?: string;
    segmentPlaybackSegments?: number;
    segmentPlaybackReadySeconds?: number;
    segmentPlaybackWaitMs?: number;
    segmentPlaybackReason?: string;
    segmentPlaybackOperationKind?: string;
    segmentPlaybackAvDeltaMs?: number | null;
    refreshCount?: number;
    lastRequestAt?: number;
    lastRefreshAt?: number;
    lastStatus?: number;
    lastRange?: string;
    lastError?: string;
  };
  cache?: {
    blockBytes?: number;
    blockMb?: number;
    responseBlocks?: number;
    backgroundBlocks?: number;
    bitRate?: number;
  };
  source?: {
    filename?: string;
    host?: string;
    filesize?: number;
    mimeType?: string;
  };
};

type MediaCapabilitySummary = {
  supported: boolean;
  smooth: boolean;
  powerEfficient: boolean;
};

type PlaybackCompatibility = {
  status: "direct" | "remux" | "unsupported" | "unknown";
  label: string;
  detail: string;
  codecSupported: boolean | null;
  containerSupported: boolean | null;
  hdrDisplay: "not-needed" | "reported-high" | "reported-standard" | "unknown";
};

type CachedSubtitleTrackItem = {
  id: string;
  label: string;
  language?: string;
  source?: "cache" | "opensubtitles" | "ai";
  url: string;
};

const AI_SUBTITLE_PLAYER_ENABLED = import.meta.env.VITE_ENABLE_AI_SUBTITLE_PLAYER !== "0";

const toAiCachedSubtitleTrack = (candidate: AiSubtitlePlayerCandidate): CachedSubtitleTrackItem => ({
  id: `ai-player-${candidate.id}`,
  label: candidate.label || "AI Turkce Altyazi",
  language: candidate.language || "tr",
  source: "ai",
  url: candidate.url
});

const parseSubtitleTime = (value: string) => {
  const match = value.trim().match(/(?:(\d+):)?(\d{2}):(\d{2})[,.](\d{1,3})/);
  if (!match) return 0;

  const hours = Number(match[1] || 0);
  const minutes = Number(match[2] || 0);
  const seconds = Number(match[3] || 0);
  const milliseconds = Number(match[4].padEnd(3, "0").slice(0, 3));

  return hours * 3600 + minutes * 60 + seconds + milliseconds / 1000;
};

const cleanSubtitleLine = (line: string) => line
  .replace(/<\/?[^>]+>/g, "")
  .replace(/\{\\[^}]+\}/g, "")
  .trim();

const mergeSimultaneousSubtitleCues = (cues: SubtitleCue[]) => cues.reduce<SubtitleCue[]>((merged, cue) => {
  const previous = merged[merged.length - 1];
  const sameTiming = previous
    && Math.abs(previous.start - cue.start) < 0.001
    && Math.abs(previous.end - cue.end) < 0.001;

  if (!sameTiming) {
    merged.push(cue);
    return merged;
  }

  previous.lines = [...previous.lines, ...cue.lines]
    .map((line) => line.trim())
    .filter((line, index, lines) => line && lines.indexOf(line) === index);
  previous.ids = [...previous.ids, ...cue.ids].filter((id, index, ids) => ids.indexOf(id) === index);
  return merged;
}, []);

const parseSubtitleText = (text: string): SubtitleCue[] => {
  const normalized = text
    .replace(/^\uFEFF/, "")
    .replace(/\r/g, "")
    .replace(/^WEBVTT[^\n]*(?:\n|$)/i, "")
    .trim();

  if (!normalized) return [];

  const cues = normalized
    .split(/\n{2,}/)
    .map((block) => block.split("\n").map((line) => line.trim()).filter(Boolean))
    .map((lines) => {
      const timeIndex = lines.findIndex((line) => line.includes("-->"));
      if (timeIndex === -1) return null;

      const [rawStart, rawEnd] = lines[timeIndex].split("-->").map((part) => part.trim().split(/\s+/)[0]);
      const cueLines = lines.slice(timeIndex + 1).map(cleanSubtitleLine).filter(Boolean);
      if (!rawStart || !rawEnd || cueLines.length === 0) return null;
      const parsedId = lines
        .slice(0, timeIndex)
        .map((line) => Number(line.trim()))
        .find((value) => Number.isInteger(value) && value > 0);

      return {
        id: parsedId || 0,
        ids: parsedId ? [parsedId] : [],
        start: parseSubtitleTime(rawStart),
        end: parseSubtitleTime(rawEnd),
        lines: cueLines
      };
    })
    .filter((cue): cue is SubtitleCue => Boolean(cue && cue.end > cue.start))
    .map((cue, index) => {
      const id = cue.id || index + 1;
      return {
        ...cue,
        id,
        ids: cue.ids.length ? cue.ids : [id]
      };
    });

  return mergeSimultaneousSubtitleCues(cues);
};

const splitAssFields = (value: string, fieldCount: number) => {
  const fields: string[] = [];
  let cursor = 0;

  for (let index = 0; index < fieldCount - 1; index += 1) {
    const commaIndex = value.indexOf(",", cursor);
    if (commaIndex === -1) {
      fields.push(value.slice(cursor));
      cursor = value.length;
      break;
    }
    fields.push(value.slice(cursor, commaIndex));
    cursor = commaIndex + 1;
  }

  fields.push(value.slice(cursor));
  while (fields.length < fieldCount) fields.push("");
  return fields;
};

const parseAssSubtitleText = (text: string): SubtitleCue[] => {
  const normalized = text.replace(/^\uFEFF/, "").replace(/\r/g, "");
  const lines = normalized.split("\n");
  let inEvents = false;
  let format = ["layer", "start", "end", "style", "name", "marginl", "marginr", "marginv", "effect", "text"];
  const cues: SubtitleCue[] = [];

  lines.forEach((rawLine) => {
    const line = rawLine.trim();
    if (/^\[events\]$/i.test(line)) {
      inEvents = true;
      return;
    }
    if (/^\[[^\]]+\]$/.test(line)) {
      inEvents = false;
      return;
    }
    if (!inEvents) return;

    const formatMatch = line.match(/^format\s*:\s*(.+)$/i);
    if (formatMatch) {
      format = formatMatch[1].split(",").map((field) => field.trim().toLowerCase());
      return;
    }

    const dialogueMatch = line.match(/^dialogue\s*:\s*(.*)$/i);
    if (!dialogueMatch) return;
    const values = splitAssFields(dialogueMatch[1], format.length);
    const startIndex = format.indexOf("start");
    const endIndex = format.indexOf("end");
    const textIndex = format.indexOf("text");
    if (startIndex === -1 || endIndex === -1 || textIndex === -1) return;

    const start = parseSubtitleTime(values[startIndex] || "");
    const end = parseSubtitleTime(values[endIndex] || "");
    const cueLines = String(values[textIndex] || "")
      .replace(/\\N|\\n/g, "\n")
      .replace(/\\h/g, " ")
      .split("\n")
      .map(cleanSubtitleLine)
      .filter(Boolean);
    if (end <= start || cueLines.length === 0) return;

    const id = cues.length + 1;
    cues.push({ id, ids: [id], start, end, lines: cueLines });
  });

  return mergeSimultaneousSubtitleCues(cues);
};

const parseUploadedSubtitleText = (text: string, fileName: string) => (
  /\.(ass|ssa)$/i.test(fileName) ? parseAssSubtitleText(text) : parseSubtitleText(text)
);

const decodeUploadedSubtitleFile = async (file: File) => {
  if (file.size < 1 || file.size > 6 * 1024 * 1024) {
    throw new Error("Altyazı dosyası boş veya 6 MB sınırını aşıyor.");
  }

  const source = new Uint8Array(await file.arrayBuffer());
  if (source.length >= 2 && source[0] === 0xff && source[1] === 0xfe) {
    return new TextDecoder("utf-16le").decode(source.subarray(2));
  }
  if (source.length >= 2 && source[0] === 0xfe && source[1] === 0xff) {
    const body = source.slice(2);
    for (let index = 0; index + 1 < body.length; index += 2) {
      const first = body[index];
      body[index] = body[index + 1];
      body[index + 1] = first;
    }
    return new TextDecoder("utf-16le").decode(body);
  }

  const body = source.length >= 3 && source[0] === 0xef && source[1] === 0xbb && source[2] === 0xbf
    ? source.subarray(3)
    : source;
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(body);
  } catch {
    return new TextDecoder("windows-1254").decode(body);
  }
};

const formatVttTime = (seconds: number) => {
  const totalMilliseconds = Math.max(0, Math.round(seconds * 1000));
  const hours = Math.floor(totalMilliseconds / 3_600_000);
  const minutes = Math.floor((totalMilliseconds % 3_600_000) / 60_000);
  const wholeSeconds = Math.floor((totalMilliseconds % 60_000) / 1000);
  const milliseconds = totalMilliseconds % 1000;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(wholeSeconds).padStart(2, "0")}.${String(milliseconds).padStart(3, "0")}`;
};

const subtitleCuesToVtt = (cues: SubtitleCue[]) => `WEBVTT\n\n${cues.map((cue, index) => (
  `${index + 1}\n${formatVttTime(cue.start)} --> ${formatVttTime(cue.end)}\n${cue.lines.join("\n")}`
)).join("\n\n")}\n`;

const inferUploadedSubtitleLanguage = (fileName: string) => {
  const normalized = fileName
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  if (/(?:^|[._\s-])(tr|tur|turkce|turkish)(?:[._\s-]|$)/.test(normalized)) return "tr";
  if (/(?:^|[._\s-])(en|eng|english)(?:[._\s-]|$)/.test(normalized)) return "en";
  return "sub";
};

const formatTime = (seconds: number) => {
  if (!Number.isFinite(seconds) || seconds <= 0) return "0:00";

  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;

  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  return `${minutes}:${String(secs).padStart(2, "0")}`;
};

const formatFilesize = (bytes?: number) => {
  if (!bytes || !Number.isFinite(bytes)) return "";
  const gb = bytes / 1024 / 1024 / 1024;
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  const mb = bytes / 1024 / 1024;
  return `${Math.max(1, Math.round(mb))} MB`;
};

const formatRemaining = (duration: number, currentTime: number) => {
  if (!Number.isFinite(duration) || duration <= 0) return "--:--";
  return `-${formatTime(Math.max(0, duration - currentTime))}`;
};

const isKnownDuration = (value: number) => Number.isFinite(value) && value > 1;

const getStableDuration = (
  reportedDuration: number,
  fallbackDuration = 0,
  currentTime = 0,
  trustReportedDuration = true
) => {
  const fallback = isKnownDuration(fallbackDuration) ? fallbackDuration : 0;
  if (fallback) return fallback;
  if (!trustReportedDuration) return 0;

  const reportedLooksReal = isKnownDuration(reportedDuration)
    && reportedDuration > 30
    && reportedDuration >= Math.max(1, currentTime - 1);

  if (reportedLooksReal) return reportedDuration;
  return 0;
};

const getDisplayDuration = (duration: number, currentTime = 0) => {
  if (!isKnownDuration(duration)) return 0;
  return Math.max(duration, currentTime > duration ? currentTime : duration);
};

const getSeekLimit = (
  reportedDuration: number,
  fallbackDuration = 0,
  currentTime = 0,
  trustReportedDuration = true
) => {
  const stableDuration = getStableDuration(reportedDuration, fallbackDuration, currentTime, trustReportedDuration);
  if (!isKnownDuration(stableDuration)) return 0;
  return Math.max(stableDuration, currentTime > stableDuration ? currentTime : stableDuration);
};

const getRealDebridSessionId = (src = "") => {
  const match = src.match(/\/api\/real-debrid\/(?:stream|transcode-audio)\/([^/?#]+)/);
  return match?.[1] || "";
};

const isTurkishSubtitleTrack = (track: { language?: string; label?: string; title?: string }) => {
  const normalized = `${track.language || ""} ${track.label || ""} ${track.title || ""}`
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

  return /\b(tr|tur|turkce|turkish)\b/.test(normalized);
};

const isEnglishSubtitleTrack = (track: { language?: string; label?: string; title?: string }) => {
  const normalized = `${track.language || ""} ${track.label || ""} ${track.title || ""}`
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

  return /\b(en|eng|english)\b/.test(normalized);
};

const isLocalAiSubtitleTrack = (track: { source?: string; url?: string; label?: string }) => (
  track.source === "ai"
    || /\/api\/ai-subtitles\/(?:vtt|file)\?/i.test(track.url || "")
    || /\bai\b/i.test(track.label || "")
);

const getCachedSubtitleDisplayLabel = (track: CachedSubtitleTrackItem) => {
  if (track.source === "opensubtitles") return `${track.label} / OpenSubtitles`;
  if (track.source === "ai") return /\bai\b/i.test(track.label) ? track.label : `${track.label} / AI Turkce`;
  return track.label;
};

const withAiSubtitleCacheBust = (url: string) => {
  if (!/\/api\/ai-subtitles\/(?:vtt|file)\?/i.test(url)) return url;
  const separator = url.includes("?") ? "&" : "?";
  return `${url}${separator}playerReload=${Date.now()}`;
};

const withStartParam = (src: string, start: number) => {
  if (!src) return src;
  const [base, hash = ""] = src.split("#");
  const [pathname, query = ""] = base.split("?");
  const params = new URLSearchParams(query);
  if (start > 0.5) {
    params.set("start", start.toFixed(3));
  } else {
    params.delete("start");
  }

  const nextQuery = params.toString();
  return `${pathname}${nextQuery ? `?${nextQuery}` : ""}${hash ? `#${hash}` : ""}`;
};

const withAudioStreamParam = (src: string, streamIndex: number) => {
  if (!src) return src;
  const [base, hash = ""] = src.split("#");
  const [pathname, query = ""] = base.split("?");
  const params = new URLSearchParams(query);
  params.set("audioStreamIndex", String(streamIndex));
  const nextQuery = params.toString();
  return `${pathname}${nextQuery ? `?${nextQuery}` : ""}${hash ? `#${hash}` : ""}`;
};


const withPlayerReloadParam = (src: string) => {
  if (!src) return src;
  const [base, hash = ""] = src.split("#");
  const [pathname, query = ""] = base.split("?");
  const params = new URLSearchParams(query);
  params.set("playerReload", String(Date.now()));
  const nextQuery = params.toString();
  return `${pathname}${nextQuery ? `?${nextQuery}` : ""}${hash ? `#${hash}` : ""}`;
};

const formatMbps = (bitsPerSecond = 0) => {
  if (!Number.isFinite(bitsPerSecond) || bitsPerSecond <= 0) return "—";
  return `${(bitsPerSecond / 1_000_000).toFixed(bitsPerSecond >= 10_000_000 ? 1 : 2)} Mbps`;
};

const formatFps = (frameRate = 0) => {
  if (!Number.isFinite(frameRate) || frameRate <= 0) return "—";
  return `${frameRate.toFixed(Math.abs(frameRate - Math.round(frameRate)) < 0.01 ? 0 : 3)} FPS`;
};

const getResolutionLabel = (video: MediaVideoInfo | null | undefined) => {
  if (!video?.width || !video?.height) return "Bilinmiyor";
  const tier = video.height >= 2160
    ? "4K"
    : video.height >= 1440
      ? "2K"
      : video.height >= 1080
        ? "1080p"
        : video.height >= 720
          ? "720p"
          : `${video.height}p`;
  return `${tier} · ${video.width}×${video.height}`;
};

const getCodecProbeTypes = (video: MediaVideoInfo, formatNames: string[]) => {
  const codec = String(video.codecName || "").toLowerCase();
  const isWebm = formatNames.some((name) => /webm/i.test(name));
  if (["h264", "avc"].includes(codec)) return ['video/mp4; codecs="avc1.640028"', 'video/mp4; codecs="avc1"'];
  if (["hevc", "h265"].includes(codec)) return ['video/mp4; codecs="hvc1"', 'video/mp4; codecs="hev1"'];
  if (codec === "av1") return ['video/mp4; codecs="av01.0.08M.08"', 'video/webm; codecs="av01"'];
  if (["vp9", "vp09"].includes(codec)) return [
    `${isWebm ? "video/webm" : "video/mp4"}; codecs="vp09"`,
    'video/webm; codecs="vp9"'
  ];
  if (["vp8", "vp08"].includes(codec)) return ['video/webm; codecs="vp8"'];
  return [];
};

const getAdaptiveBufferTargetSeconds = (bitRate = 0) => {
  if (bitRate >= 75_000_000) return 90;
  if (bitRate >= 35_000_000) return 60;
  if (bitRate >= 15_000_000) return 30;
  return 15;
};

const getNativeBufferGoalSeconds = (bitRate = 0) => {
  if (bitRate >= 75_000_000) return 15;
  if (bitRate >= 35_000_000) return 12;
  if (bitRate >= 15_000_000) return 8;
  return 5;
};

const getBufferedAheadSeconds = (video: HTMLVideoElement) => {
  const currentTime = Math.max(0, video.currentTime || 0);
  for (let index = 0; index < video.buffered.length; index += 1) {
    const start = video.buffered.start(index);
    const end = video.buffered.end(index);
    if (currentTime >= start - 0.15 && currentTime <= end + 0.15) {
      return Math.max(0, end - currentTime);
    }
  }
  return 0;
};

const waitForNativeBufferAhead = (
  video: HTMLVideoElement,
  targetSeconds: number,
  maxWaitMs: number
) => new Promise<{ reached: boolean; ahead: number; elapsedMs: number }>((resolve) => {
  const startedAt = performance.now();
  let settled = false;
  let interval = 0;
  let timeout = 0;

  const finish = (reached: boolean, ahead: number) => {
    if (settled) return;
    settled = true;
    window.clearInterval(interval);
    window.clearTimeout(timeout);
    video.removeEventListener("progress", check);
    video.removeEventListener("loadeddata", check);
    video.removeEventListener("canplay", check);
    resolve({
      reached,
      ahead,
      elapsedMs: Math.max(0, performance.now() - startedAt)
    });
  };

  const check = () => {
    const ahead = getBufferedAheadSeconds(video);
    if (ahead >= targetSeconds) {
      finish(true, ahead);
      return;
    }
    if (video.error) finish(false, ahead);
  };

  interval = window.setInterval(check, 250);
  timeout = window.setTimeout(() => {
    finish(false, getBufferedAheadSeconds(video));
  }, Math.max(3000, maxWaitMs));

  video.addEventListener("progress", check);
  video.addEventListener("loadeddata", check);
  video.addEventListener("canplay", check);
  if (video.networkState === HTMLMediaElement.NETWORK_EMPTY) video.load();
  check();
});

type SegmentPlaybackMode = "off" | "preparing" | "active" | "fallback";
type CmafOperationKind = "startup" | "seek" | "audio-switch" | "recovery";
type CmafOperation = {
  id: number;
  kind: CmafOperationKind;
  targetTime: number;
  shouldResume: boolean;
  startedAt: number;
  nativeOnly?: boolean;
  localTarget?: number;
  timelineOffset?: number;
  correctionAttempts?: number;
};

type HlsLike = {
  attachMedia: (media: HTMLMediaElement) => void;
  loadSource: (url: string) => void;
  startLoad: (startPosition?: number) => void;
  stopLoad: () => void;
  recoverMediaError: () => void;
  on: (eventName: string, callback: (...args: any[]) => void) => void;
  destroy: () => void;
  // Ayrık ses rendition'ları: master'daki alternatif ses parçaları ve aktif
  // parça (dil değişimi = bu index'in takası, video kesintisiz).
  audioTracks: Array<{ id?: number; name?: string; lang?: string }>;
  audioTrack: number;
};

type HlsConstructorLike = {
  new (config?: Record<string, unknown>): HlsLike;
  isSupported: () => boolean;
  Events: {
    MEDIA_ATTACHED: string;
    MANIFEST_PARSED: string;
    FRAG_BUFFERED: string;
    ERROR: string;
    AUDIO_TRACKS_UPDATED: string;
  };
};

let hlsConstructorPromise: Promise<HlsConstructorLike> | null = null;

const loadHlsConstructor = () => {
  if (!hlsConstructorPromise) {
    const moduleUrl = "https://cdn.jsdelivr.net/npm/hls.js@1.5.18/+esm";
    hlsConstructorPromise = import(/* @vite-ignore */ moduleUrl)
      .then((module) => (module.default || module) as HlsConstructorLike)
      .catch((error) => {
        hlsConstructorPromise = null;
        throw error;
      });
  }
  return hlsConstructorPromise;
};

const readNumericUrlParam = (src: string, key: string) => {
  try {
    const url = new URL(src, window.location.origin);
    const value = Number(url.searchParams.get(key) || 0);
    return Number.isFinite(value) ? value : 0;
  } catch {
    return 0;
  }
};

const getPreferredPlaybackSource = (source: PlayerSource) => {
  // Every Real-Debrid source enters the video-copy + AAC route immediately.
  // Waiting for media-info before switching from raw MKV started the legacy
  // 60-second prebuffer first and then started CMAF, doubling startup time.
  if (source.transcodeAudioSrc) return source.transcodeAudioSrc;
  const sessionId = getRealDebridSessionId(source.src);
  return sessionId
    ? `/api/real-debrid/transcode-audio/${encodeURIComponent(sessionId)}`
    : source.src;
};

const shouldPreferAudioRemuxSource = (source: PlayerSource) => (
  getPreferredPlaybackSource(source) !== source.src
);

const findBufferedRange = (video: HTMLVideoElement, target: number) => {
  for (let index = 0; index < video.buffered.length; index += 1) {
    const start = video.buffered.start(index);
    const end = video.buffered.end(index);
    if (target >= start - 0.15 && target <= end - 0.2) return { start, end };
  }
  return null;
};

const findSeekableRange = (video: HTMLVideoElement, target: number) => {
  for (let index = 0; index < video.seekable.length; index += 1) {
    const start = video.seekable.start(index);
    const end = video.seekable.end(index);
    if (target >= start - 0.15 && target <= end - 0.05) return { start, end };
  }
  return null;
};

const waitForCmafSeekTarget = (
  video: HTMLVideoElement,
  target: number,
  maxWaitMs: number
) => new Promise<{ ready: boolean; elapsedMs: number }>((resolve) => {
  const startedAt = performance.now();
  let settled = false;
  let interval = 0;
  let timeout = 0;

  const finish = (ready: boolean) => {
    if (settled) return;
    settled = true;
    window.clearInterval(interval);
    window.clearTimeout(timeout);
    video.removeEventListener("progress", check);
    video.removeEventListener("durationchange", check);
    video.removeEventListener("canplay", check);
    resolve({
      ready,
      elapsedMs: Math.max(0, performance.now() - startedAt)
    });
  };

  const check = () => {
    if (findBufferedRange(video, target) || findSeekableRange(video, target)) {
      finish(true);
      return;
    }
    if (video.error) finish(false);
  };

  interval = window.setInterval(check, 150);
  timeout = window.setTimeout(() => finish(false), Math.max(2000, maxWaitMs));
  video.addEventListener("progress", check);
  video.addEventListener("durationchange", check);
  video.addEventListener("canplay", check);
  check();
});

const seekMediaElementPrecisely = (
  video: HTMLVideoElement,
  target: number,
  maxWaitMs = 4_000
) => new Promise<{ actual: number; elapsedMs: number }>((resolve, reject) => {
  const safeTarget = Math.max(0, Number.isFinite(target) ? target : 0);
  const startedAt = performance.now();
  let settled = false;
  let timeout = 0;

  const cleanup = () => {
    window.clearTimeout(timeout);
    video.removeEventListener("seeked", onSeeked);
    video.removeEventListener("error", onError);
  };
  const finish = () => {
    if (settled) return;
    settled = true;
    cleanup();
    resolve({
      actual: Math.max(0, video.currentTime || 0),
      elapsedMs: Math.max(0, performance.now() - startedAt)
    });
  };
  const onSeeked = () => finish();
  const onError = () => {
    if (settled) return;
    settled = true;
    cleanup();
    reject(new Error("CMAF hedef zamanına geçilirken medya hatası oluştu."));
  };

  video.addEventListener("seeked", onSeeked, { once: true });
  video.addEventListener("error", onError, { once: true });
  timeout = window.setTimeout(finish, Math.max(1_000, maxWaitMs));
  video.currentTime = safeTarget;
  if (Math.abs((video.currentTime || 0) - safeTarget) < 0.08 && !video.seeking) {
    window.setTimeout(finish, 0);
  }
});

const evaluatePlaybackCompatibility = (
  mediaInfo: MediaInfoResponse | null,
  runtimeConfirmed: boolean,
  usingVideoCopy: boolean,
  mediaCapabilities: MediaCapabilitySummary | null
): PlaybackCompatibility => {
  const videoInfo = mediaInfo?.media?.video;
  if (!videoInfo || typeof document === "undefined") {
    return {
      status: "unknown",
      label: "Analiz bekleniyor",
      detail: "Gerçek codec bilgisi henüz okunmadı.",
      codecSupported: null,
      containerSupported: null,
      hdrDisplay: "unknown"
    };
  }

  const formatNames = mediaInfo?.media?.format?.names || [];
  const sourceFilename = String(mediaInfo?.source?.filename || "").toLowerCase();
  const sourceExtension = sourceFilename.match(/\.([a-z0-9]{2,5})$/)?.[1] || "";
  const isMatroskaFamily = formatNames.some((name) => /matroska/i.test(name));
  const directContainer = sourceExtension
    ? /^(mp4|m4v|mov|webm|ogv)$/.test(sourceExtension)
    : isMatroskaFamily
      ? false
      : formatNames.some((name) => /^(mov|mp4|m4a|3gp|3g2|mj2|webm|ogg)$/i.test(name));
  const probeTypes = getCodecProbeTypes(videoInfo, formatNames);
  const probeVideo = document.createElement("video");
  const canPlay = probeTypes.some((type) => Boolean(probeVideo.canPlayType(type)));
  const mseCanPlay = typeof MediaSource !== "undefined" && probeTypes.some((type) => {
    try {
      return MediaSource.isTypeSupported(type);
    } catch {
      return false;
    }
  });
  const positiveSupport = runtimeConfirmed
    || mediaCapabilities?.supported === true
    || canPlay
    || mseCanPlay;
  const codecSupported = positiveSupport ? true : null;

  let hdrDisplay: PlaybackCompatibility["hdrDisplay"] = "not-needed";
  if (videoInfo.hdr?.isHdr) {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") hdrDisplay = "unknown";
    else {
      try {
        hdrDisplay = window.matchMedia("(dynamic-range: high)").matches
          ? "reported-high"
          : "reported-standard";
      } catch {
        hdrDisplay = "unknown";
      }
    }
  }

  if (runtimeConfirmed) {
    return {
      status: usingVideoCopy || !directContainer ? "remux" : "direct",
      label: usingVideoCopy ? "Kayıpsız video copy doğrulandı" : "Direct Play doğrulandı",
      detail: usingVideoCopy
        ? "Tarayıcı gerçek kareleri çözüyor. Görüntü yeniden encode edilmeden kopyalanıyor; yalnızca ses uyumluluk için AAC hazırlanıyor."
        : "Tarayıcı gerçek kareleri çözüyor. Görüntü doğrudan ve kayıpsız oynatılıyor.",
      codecSupported: true,
      containerSupported: directContainer,
      hdrDisplay
    };
  }

  if (!directContainer && positiveSupport) {
    return {
      status: "remux",
      label: "Kayıpsız remux hazır",
      detail: "Codec desteği pozitif görünüyor. Görüntü yeniden kodlanmadan MP4 akışına taşınacak.",
      codecSupported: true,
      containerSupported: false,
      hdrDisplay
    };
  }

  if (positiveSupport) {
    return {
      status: "direct",
      label: "Direct Play · Kayıpsız",
      detail: "Codec desteği pozitif görünüyor; video transcode ve kalite düşürme kapalı.",
      codecSupported: true,
      containerSupported: true,
      hdrDisplay
    };
  }

  return {
    status: "unknown",
    label: "Gerçek oynatma deneniyor",
    detail: `${String(videoInfo.codecName || "Bilinmeyen").toUpperCase()} için tarayıcı API'si kesin destek bildirmedi. Bu negatif sonuç engel sayılmıyor; gerçek kare oluşursa destek doğrulanacak.`,
    codecSupported,
    containerSupported: directContainer,
    hdrDisplay
  };
};

const BrowserEmbyPlayer: React.FC<EmbyPlayerProps> = ({ source, onClose }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const seekFeedbackTimerRef = useRef<number | null>(null);
  const subtitleInputRef = useRef<HTMLInputElement | null>(null);
  const currentTimeRef = useRef(0);
  const lastSharedProgressReportRef = useRef({ at: 0, position: 0 });
  const transcodeOffsetRef = useRef(0);
  const playbackIntentRef = useRef(true);
  const sourceChangePendingRef = useRef(false);
  const timelinePreviewRef = useRef<number | null>(null);
  const stallRecoveryTimerRef = useRef<number | null>(null);
  const pendingResumeTimeRef = useRef<number | null>(
    Number(source.resumeSeconds || 0) > 0 ? Number(source.resumeSeconds) : null
  );
  const recoveryAttemptRef = useRef({ count: 0, windowStartedAt: 0 });
  const rdRefreshGateRef = useRef<{ lastAt: number; inFlight: Promise<void> | null }>({
    lastAt: 0,
    inFlight: null
  });
  const stallEpisodeRef = useRef(false);
  const initialBufferKeyRef = useRef("");
  const compatibilityAppliedRef = useRef(false);
  const hlsRef = useRef<HlsLike | null>(null);
  const segmentPlaybackIdRef = useRef("");
  const cmafOperationSerialRef = useRef(0);
  const pendingCmafOperationRef = useRef<CmafOperation | null>(null);
  const segmentPlaybackModeRef = useRef<SegmentPlaybackMode>("off");
  const shortSeekSerialRef = useRef(0);
  const autoResumeTimerRef = useRef<number | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isDurationProbing, setIsDurationProbing] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(0.86);
  const [duration, setDuration] = useState(0);
  const [probedDuration, setProbedDuration] = useState(0);
  const [transcodeOffset, setTranscodeOffset] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [timelinePreview, setTimelinePreview] = useState<number | null>(null);
  const [timelineHover, setTimelineHover] = useState<{ time: number; percent: number } | null>(null);
  const [seekFeedback, setSeekFeedback] = useState("");
  const [showControls, setShowControls] = useState(true);
  const [episodeIntroState, setEpisodeIntroState] = useState<{
    contextKey: string;
    result: EpisodeIntroResult | null;
  } | null>(null);
  const introRequestOwnerRef = useRef("");
  const introPlayingRef = useRef(isPlaying);
  introPlayingRef.current = isPlaying;
  // Sıradaki Bölüm kartı: bölümün son ~45 saniyesinde belirir. Yalnızca
  // sıradaki bölüm önbellekten BİLİNİYORSA gösterilir — sezon finalinde
  // "sıradaki var" yalanı söylemez (sezonlar arası geçişi bitiş kancası dener).
  const [showNextCard, setShowNextCard] = useState(false);
  // Sıradaki Film (seri filmleri): LivingInfoView uygunluğu yayınlar, kart
  // son 60 sn'de çıkar; tıklama/bitiş info ekranına devralma sinyali yollar.
  const [nextMovieInfo, setNextMovieInfo] = useState<{ tmdbId: number; nextTitle: string } | null>(null);
  const nextMovieInfoRef = useRef<{ tmdbId: number; nextTitle: string } | null>(null);
  nextMovieInfoRef.current = nextMovieInfo;
  useEffect(() => {
    const onAvailable = (event: Event) => {
      const detail = (event as CustomEvent).detail as { tmdbId?: number; nextTitle?: string } | undefined;
      if (!detail?.tmdbId || detail.tmdbId !== source.tmdbId) return;
      setNextMovieInfo({ tmdbId: detail.tmdbId, nextTitle: String(detail.nextTitle || "") });
    };
    window.addEventListener("sali-next-movie-available", onAvailable);
    return () => window.removeEventListener("sali-next-movie-available", onAvailable);
  }, [source.tmdbId]);
  const requestNextMovie = useCallback(() => {
    if (source.type !== "movie" || !source.tmdbId) return;
    setShowNextCard(false);
    // Oynatıcı kapanmaz: info ekranı sıradaki filme geçip kaynağı çözer,
    // hazır olunca oynatıcının kaynağı yerinde takas edilir (bölüm akışı gibi).
    window.dispatchEvent(new CustomEvent("sali-next-movie", { detail: { tmdbId: source.tmdbId } }));
  }, [source]);
  // Timeline önizleme karesi: hover veya sürükleme sırasında 10 sn'lik kovanın görüntüsü.
  const [previewThumb, setPreviewThumb] = useState<{ url: string; time: number } | null>(null);
  const [previewThumbLoaded, setPreviewThumbLoaded] = useState(false);
  const previewThumbTimerRef = useRef(0);
  // Ayrık ses rendition haritası (CMAF master'daki hls ses parçası sırası ↔
  // dosyadaki gerçek stream index). Doluysa dil değişimi anlık hls takasıdır.
  const cmafAudioVariantsRef = useRef<Array<{ hlsIndex: number; streamIndex: number }>>([]);
  const activeAudioStreamIndexRef = useRef<number | null>(null);
  // Donmuş-kare geçişi: seek/dil değişiminde eski hls yeni oturum hazır olana
  // dek yıkılmaz (son kare ekranda kalır); takas anında burada sökülür.
  const previousHlsRef = useRef<HlsLike | null>(null);
  useEffect(() => () => {
    previousHlsRef.current?.destroy();
    previousHlsRef.current = null;
  }, []);
  const nextEpisodeInfo = useMemo(() => {
    if (source.type !== "show" || !source.tmdbId || !source.seasonNumber || !source.episodeNumber) return null;
    const episodes = getCachedSeasonEpisodes(source.tmdbId, source.seasonNumber);
    const next = episodes?.find((episode) => episode.number === (source.episodeNumber as number) + 1);
    if (!next) return null;
    return {
      code: `S${String(source.seasonNumber).padStart(2, "0")}E${String(next.number).padStart(2, "0")}`,
      title: next.title
    };
  }, [source]);
  useEffect(() => {
    setShowNextCard(false);
    setNextMovieInfo(null);
  }, [source]);
  // Oynatıcı kapanınca / kaynak değişince / sekme kapanınca sunucudaki FFmpeg
  // oturumlarını ANINDA sonlandır — 45 dk'lık süpürücüyü bekletme.
  useEffect(() => {
    const sessionId = String(source.src || "").match(/\/stream\/([^/?]+)/)?.[1] || "";
    if (!sessionId) return;
    const stopUrl = `/api/real-debrid/segment-playback/${encodeURIComponent(sessionId)}/stop`;
    const notifyStop = () => {
      try {
        navigator.sendBeacon(stopUrl);
      } catch {
        /* beacon yoksa süpürücü devralır */
      }
    };
    window.addEventListener("pagehide", notifyStop);
    return () => {
      window.removeEventListener("pagehide", notifyStop);
      notifyStop();
    };
  }, [source.src]);
  const requestNextEpisode = useCallback(() => {
    if (source.type !== "show" || !source.tmdbId || !source.seasonNumber || !source.episodeNumber) return;
    setShowNextCard(false);
    window.dispatchEvent(
      new CustomEvent("sali-next-episode", {
        detail: { tmdbId: source.tmdbId, seasonNumber: source.seasonNumber, episodeNumber: source.episodeNumber, auto: false }
      })
    );
  }, [source]);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [playbackError, setPlaybackError] = useState("");
  const [mediaInfo, setMediaInfo] = useState<MediaInfoResponse | null>(null);
  const [mediaInfoLoading, setMediaInfoLoading] = useState(false);
  const [mediaInfoError, setMediaInfoError] = useState("");
  const [sessionStatus, setSessionStatus] = useState<SessionStatusResponse | null>(null);
  const [playbackInfoOpen, setPlaybackInfoOpen] = useState(false);
  const [bufferAhead, setBufferAhead] = useState(0);
  const [bufferBehind, setBufferBehind] = useState(0);
  const [networkDownlinkMbps, setNetworkDownlinkMbps] = useState(0);
  const [runtimePlaybackConfirmed, setRuntimePlaybackConfirmed] = useState(false);
  const [mediaCapabilities, setMediaCapabilities] = useState<MediaCapabilitySummary | null>(null);
  const [bufferWarmStatus, setBufferWarmStatus] = useState("");
  const [serverBufferedSeconds, setServerBufferedSeconds] = useState(0);
  // The native remux endpoint already owns its small disk preroll. Keeping a
  // second frontend startup gate here prevented Chromium from issuing the
  // media request for roughly 30 seconds on a cold episode.
  const [startupBuffering, setStartupBuffering] = useState(false);
  const [segmentPlaybackMode, setSegmentPlaybackMode] = useState<SegmentPlaybackMode>("off");
  const updateSegmentPlaybackMode = useCallback((nextMode: SegmentPlaybackMode) => {
    // State güncellemesi bir sonraki render'da görünür. Video elementinin error
    // olayı ise removeAttribute/load sırasında senkron gelebiliyor; ref bu kısa
    // aralıkta eski "off/fallback" değerinin sahte kurtarma başlatmasını önler.
    segmentPlaybackModeRef.current = nextMode;
    setSegmentPlaybackMode(nextMode);
  }, []);
  const [subtitleSuppressed, setSubtitleSuppressed] = useState(true);
  const [cmafOperationLabel, setCmafOperationLabel] = useState("Başlangıç bekleniyor");
  const [cmafOperationElapsedMs, setCmafOperationElapsedMs] = useState(0);
  const [cmafPrepareMs, setCmafPrepareMs] = useState(0);
  const [cmafAvDeltaMs, setCmafAvDeltaMs] = useState<number | null>(null);
  const [droppedFrames, setDroppedFrames] = useState(0);
  const [totalFrames, setTotalFrames] = useState(0);
  const [stallCount, setStallCount] = useState(0);
  const [recoveryCount, setRecoveryCount] = useState(0);
  const [lastRecoveryReason, setLastRecoveryReason] = useState("");
  const [subtitleTracks, setSubtitleTracks] = useState<SubtitleTrackItem[]>([]);
  const [embeddedSubtitleTracks, setEmbeddedSubtitleTracks] = useState<EmbeddedSubtitleTrackItem[]>([]);
  const [embeddedAudioTracks, setEmbeddedAudioTracks] = useState<EmbeddedAudioTrackItem[]>([]);
  const [cachedSubtitleTracks, setCachedSubtitleTracks] = useState<CachedSubtitleTrackItem[]>([]);
  const [aiSubtitleCandidate, setAiSubtitleCandidate] = useState<CachedSubtitleTrackItem | null>(null);
  const [activeSubtitleId, setActiveSubtitleId] = useState("off");
  const [activeAudioStreamIndex, setActiveAudioStreamIndex] = useState<number | null>(null);
  const [subtitleMenuOpen, setSubtitleMenuOpen] = useState(false);
  const [audioMenuOpen, setAudioMenuOpen] = useState(false);
  const [isSubtitleTracksLoading, setIsSubtitleTracksLoading] = useState(false);
  const [isAudioTracksLoading, setIsAudioTracksLoading] = useState(false);
  const [subtitleStatus, setSubtitleStatus] = useState("");
  const [audioStatus, setAudioStatus] = useState("");
  const [subtitleReportStatus, setSubtitleReportStatus] = useState("");
  const [settingsMenuOpen, setSettingsMenuOpen] = useState(false);
  const [subtitleScale, setSubtitleScale] = useState(1);
  const [subtitleOffset, setSubtitleOffset] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [currentSrc, setCurrentSrc] = useState(() => (
    getPreferredPlaybackSource(source)
  ));
  const autoSubtitleLoadedRef = useRef(false);
  const aiSubtitleRequestKeyRef = useRef("");

  useEffect(() => {
    let style = document.getElementById("sali-player-polish-style") as HTMLStyleElement | null;

    if (!style) {
      style = document.createElement("style");
      style.id = "sali-player-polish-style";
      document.head.appendChild(style);
    }

    style.textContent = `
      [data-sali-player="true"] input[type="range"] {
        appearance: none;
        border-radius: 999px;
        height: 0.45rem;
      }

      [data-sali-player="true"] input[type="range"]::-webkit-slider-thumb {
        appearance: none;
        width: 1.05rem;
        height: 1.05rem;
        border-radius: 999px;
        background: white;
        box-shadow:
          0 0 0 4px rgba(0,0,0,0.55),
          0 0 24px rgba(255,255,255,0.30);
      }

      [data-sali-player="true"] input[type="range"]::-moz-range-thumb {
        width: 1.05rem;
        height: 1.05rem;
        border: 0;
        border-radius: 999px;
        background: white;
        box-shadow:
          0 0 0 4px rgba(0,0,0,0.55),
          0 0 24px rgba(255,255,255,0.30);
      }

      [data-sali-player-dock="true"] button {
        will-change: transform, background-color, opacity;
      }

      [data-sali-player-dock="true"] button:hover {
        transform: translateY(-1px);
      }
    `;

    return () => {};
  }, []);

  const isUsingTranscodedAudio = /\/api\/real-debrid\/transcode-audio\//i.test(currentSrc);
  const isUsingSegmentPlayback = segmentPlaybackMode === "preparing" || segmentPlaybackMode === "active";
  // Progressive audio remux restarts its local media clock at zero after a
  // `start` seek. Preserve the URL start as the absolute episode offset.
  const progressiveTimelineOffset = isUsingTranscodedAudio && !isUsingSegmentPlayback
    ? Math.max(0, readNumericUrlParam(currentSrc, "start"))
    : 0;
  const fallbackDuration = isKnownDuration(source.runtimeSeconds || 0) ? source.runtimeSeconds || 0 : 0;
  const knownDuration = isKnownDuration(probedDuration) ? probedDuration : fallbackDuration;
  const realDebridSessionId = useMemo(() => getRealDebridSessionId(source.src), [source.src]);
  const introContextKey = getEpisodeIntroContextKey(source, realDebridSessionId);
  introRequestOwnerRef.current = introContextKey;
  const audioTranscodeBaseSrc = useMemo(() => (
    source.transcodeAudioSrc
      || (realDebridSessionId ? `/api/real-debrid/transcode-audio/${encodeURIComponent(realDebridSessionId)}` : "")
  ), [realDebridSessionId, source.transcodeAudioSrc]);
  const trustNativeDuration = !realDebridSessionId && !isUsingTranscodedAudio;
  const playbackCompatibility = useMemo(() => evaluatePlaybackCompatibility(
    mediaInfo,
    runtimePlaybackConfirmed,
    isUsingTranscodedAudio,
    mediaCapabilities
  ), [isUsingTranscodedAudio, mediaCapabilities, mediaInfo, runtimePlaybackConfirmed]);
  const playbackCompatibilityRef = useRef(playbackCompatibility);

  useEffect(() => {
    playbackCompatibilityRef.current = playbackCompatibility;
  }, [playbackCompatibility]);

  const playbackBitRate = Number(
    mediaInfo?.media?.video?.bitRate
    || mediaInfo?.media?.format?.bitRate
    || 0
  ) || 0;
  // Real-Debrid kaynaklarında tek, kesintisiz fragmented-MP4 bağlantısı kullan.
  // Codec'i öğrenmek için uzaktaki büyük MKV'yi önce probe etmek açılışı 60+
  // saniye geciktiriyordu; HLS/CMAF ise HEVC kaynaklarda bağlantıyı bozabiliyor.
  // Medya bilgisi oynatma başladıktan sonra yalnızca tanılama için okunur.
  const shouldUseCmafPlayback = false;
  const playbackBufferTargetSeconds = useMemo(() => getAdaptiveBufferTargetSeconds(
    playbackBitRate
  ), [playbackBitRate]);
  const nativeBufferGoalSeconds = useMemo(() => getNativeBufferGoalSeconds(
    playbackBitRate
  ), [playbackBitRate]);

  useEffect(() => {
    setMediaCapabilities(null);
    const videoInfo = mediaInfo?.media?.video;
    const mediaCapabilitiesApi = navigator.mediaCapabilities;
    if (!videoInfo || !mediaCapabilitiesApi?.decodingInfo) return;

    const contentType = getCodecProbeTypes(videoInfo, mediaInfo.media.format.names || [])[0];
    if (!contentType) return;

    let cancelled = false;
    const config = {
      type: "file",
      video: {
        contentType,
        width: Math.max(1, Number(videoInfo.width || 0) || 1),
        height: Math.max(1, Number(videoInfo.height || 0) || 1),
        bitrate: Math.max(1, Number(videoInfo.bitRate || mediaInfo.media.format.bitRate || 0) || 1),
        framerate: Math.max(1, Number(videoInfo.frameRate || 24) || 24)
      }
    } as MediaDecodingConfiguration;

    mediaCapabilitiesApi.decodingInfo(config)
      .then((result) => {
        if (!cancelled) {
          setMediaCapabilities({
            supported: Boolean(result.supported),
            smooth: Boolean(result.smooth),
            powerEfficient: Boolean(result.powerEfficient)
          });
        }
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [mediaInfo]);

  const requestServerPrebuffer = useCallback(async (
    reason: string,
    seconds = playbackBufferTargetSeconds,
    maxWaitMs = 20_000
  ) => {
    if (!realDebridSessionId) return null;
    const startSeconds = Math.max(0, currentTimeRef.current);
    setBufferWarmStatus(reason === "startup"
      ? `Yüksek bitrate için ${seconds} sn kayıpsız ön buffer hazırlanıyor...`
      : "Kayıpsız buffer dolduruluyor; görüntü kalitesi değiştirilmiyor...");

    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), Math.max(5000, maxWaitMs));
    try {
      const response = await fetch(`/api/real-debrid/prefetch/${encodeURIComponent(realDebridSessionId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        signal: controller.signal,
        body: JSON.stringify({
          reason,
          startSeconds,
          targetSeconds: seconds
        })
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.error || "Kayıpsız buffer hazırlanamadı.");

      setServerBufferedSeconds(Number(payload?.targetSeconds || seconds) || 0);
      const measuredMbps = Number(payload?.aggregateNetworkMbps || payload?.averageNetworkMbps || 0) || 0;
      if (measuredMbps > 0) setNetworkDownlinkMbps(measuredMbps);
      return payload;
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        setBufferWarmStatus("Ön buffer arka planda dolmaya devam ediyor; kayıpsız akış başlatılıyor...");
        return { pending: true, targetSeconds: seconds };
      }
      throw error;
    } finally {
      window.clearTimeout(timeout);
    }
  }, [playbackBufferTargetSeconds, realDebridSessionId]);

  const subtitleCatalogMeta = useMemo(() => ({
    mediaKey: source.mediaKey,
    type: source.type,
    tmdbId: source.tmdbId,
    title: source.title,
    originalTitle: source.originalTitle,
    year: source.year,
    seasonNumber: source.seasonNumber,
    episodeNumber: source.episodeNumber,
    filename: source.filename,
    filesize: source.filesize,
    sessionId: realDebridSessionId
  }), [
    source.filename,
    source.filesize,
    source.mediaKey,
    source.originalTitle,
    source.seasonNumber,
    source.title,
    source.tmdbId,
    source.type,
    source.year,
    source.episodeNumber,
    realDebridSessionId
  ]);

  const sourceMeta = useMemo(() => {
    const parts = [
      source.host,
      source.mimeType,
      formatFilesize(source.filesize)
    ].filter(Boolean);

    return parts.join("  /  ");
  }, [source.filesize, source.host, source.mimeType]);

  const activeSubtitleTrack = useMemo(
    () => subtitleTracks.find((track) => track.id === activeSubtitleId) || null,
    [activeSubtitleId, subtitleTracks]
  );
  useEffect(() => {
    setEpisodeIntroState(null);
    if (!introContextKey || !realDebridSessionId) return;

    let stopped = false;
    let pollTimer = 0;
    let requestTimeout = 0;
    let requestSerial = 0;
    let activeController: AbortController | null = null;
    const ownsContext = () => !stopped && introRequestOwnerRef.current === introContextKey;
    const schedulePoll = () => {
      if (!ownsContext()) return;
      pollTimer = window.setTimeout(() => {
        // Keep the cheap heartbeat alive throughout playback, even after the
        // intro. The backend uses it to defer fingerprint work until idle.
        if (introPlayingRef.current) void refreshIntro();
        else schedulePoll();
      }, 10_000);
    };
    const refreshIntro = async () => {
      if (!ownsContext()) return;
      const serial = ++requestSerial;
      const controller = new AbortController();
      activeController = controller;
      requestTimeout = window.setTimeout(() => {
        controller.abort();
        if (ownsContext() && serial === requestSerial) setEpisodeIntroState(null);
      }, 4_000);
      try {
        const response = await fetch(`/api/real-debrid/intro/${encodeURIComponent(realDebridSessionId)}`, {
          signal: controller.signal,
          cache: "no-store"
        });
        const payload: unknown = response.ok ? await response.json() : null;
        if (ownsContext() && serial === requestSerial && !controller.signal.aborted) {
          setEpisodeIntroState({
            contextKey: introContextKey,
            result: normalizeEpisodeIntroResponse(payload, realDebridSessionId)
          });
        }
      } catch {
        if (ownsContext() && serial === requestSerial) setEpisodeIntroState(null);
      } finally {
        window.clearTimeout(requestTimeout);
        if (activeController === controller) activeController = null;
        if (ownsContext()) schedulePoll();
      }
    };
    void refreshIntro();

    return () => {
      stopped = true;
      requestSerial += 1;
      activeController?.abort();
      window.clearTimeout(pollTimer);
      window.clearTimeout(requestTimeout);
    };
  }, [introContextKey, realDebridSessionId]);

  const activeAudioTrack = useMemo(
    () => embeddedAudioTracks.find((track) => track.streamIndex === activeAudioStreamIndex) || null,
    [activeAudioStreamIndex, embeddedAudioTracks]
  );

  const defaultAudioTrack = useMemo(
    () => embeddedAudioTracks.find((track) => track.isDefault) || embeddedAudioTracks[0] || null,
    [embeddedAudioTracks]
  );

  const activeSubtitleLines = useMemo(() => {
    if (subtitleSuppressed || !activeSubtitleTrack) return [];
    const subtitleTime = currentTime + subtitleOffset;
    return activeSubtitleTrack.cues
      .filter((cue) => subtitleTime >= cue.start && subtitleTime <= cue.end)
      .flatMap((cue) => cue.lines);
  }, [activeSubtitleTrack, currentTime, subtitleOffset, subtitleSuppressed]);

  const activeSubtitleContext = useMemo(() => {
    if (!activeSubtitleTrack?.cues.length) return null;
    const subtitleTime = currentTime + subtitleOffset;
    let index = activeSubtitleTrack.cues.findIndex((cue) => subtitleTime >= cue.start && subtitleTime <= cue.end);
    if (index < 0) {
      index = activeSubtitleTrack.cues.reduce((bestIndex, cue, cueIndex) => {
        const best = activeSubtitleTrack.cues[bestIndex];
        const bestDistance = Math.min(Math.abs(best.start - subtitleTime), Math.abs(best.end - subtitleTime));
        const cueDistance = Math.min(Math.abs(cue.start - subtitleTime), Math.abs(cue.end - subtitleTime));
        return cueDistance < bestDistance ? cueIndex : bestIndex;
      }, 0);
    }

    const toReportCue = (cue: SubtitleCue) => ({
      ids: cue.ids,
      start: cue.start,
      end: cue.end,
      text: cue.lines.join("\n")
    });
    const currentCue = activeSubtitleTrack.cues[index];
    return {
      currentCue: toReportCue(currentCue),
      previous: activeSubtitleTrack.cues.slice(Math.max(0, index - 3), index).map(toReportCue),
      next: activeSubtitleTrack.cues.slice(index + 1, index + 4).map(toReportCue)
    };
  }, [activeSubtitleTrack, currentTime, subtitleOffset]);

  const reportBadSubtitle = async () => {
    if (!activeSubtitleTrack || activeSubtitleId === "off") {
      setSubtitleReportStatus("Once aktif bir altyazi sec.");
      revealControls();
      return;
    }

    if (!activeSubtitleContext?.currentCue) {
      setSubtitleReportStatus("Bu anda raporlanacak altyazi bulunamadi.");
      revealControls();
      return;
    }

    if (!source.seasonNumber || !source.episodeNumber) {
      setSubtitleReportStatus("Dizi bolum bilgisi eksik; rapor yazilamadi.");
      revealControls();
      return;
    }

    try {
      const response = await fetch("/api/ai-subtitles/watch-report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: source.originalTitle || source.title,
          season: source.seasonNumber,
          episode: source.episodeNumber,
          playback_time: currentTime,
          active_subtitle_label: activeSubtitleTrack.label,
          selected_source_candidate_id: activeSubtitleId,
          current_cue: activeSubtitleContext.currentCue,
          previous_cues: activeSubtitleContext.previous,
          next_cues: activeSubtitleContext.next,
          timestamp_range: {
            start: activeSubtitleContext.currentCue.start,
            end: activeSubtitleContext.currentCue.end
          },
          issue_type: "user_flagged_bad_subtitle"
        })
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) {
        throw new Error(payload?.error || "Rapor kaydedilemedi.");
      }
      setSubtitleReportStatus("Kotu altyazi raporlandi.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Rapor kaydedilemedi.";
      setSubtitleReportStatus(message);
    } finally {
      revealControls();
    }
  };

  const setPlayerPlaybackRate = (rate: number) => {
    const video = videoRef.current;
    if (video) video.playbackRate = rate;
    setPlaybackRate(rate);
  };

  const adjustSubtitleOffset = (delta: number) => {
    setSubtitleOffset((value) => Number((value + delta).toFixed(2)));
    revealControls();
  };

  const syncVisibleSubtitleToNow = () => {
    if (!activeSubtitleTrack?.cues.length) {
      setSubtitleStatus("Senkron icin aktif altyazi yok.");
      revealControls();
      return;
    }

    const subtitleTime = currentTime + subtitleOffset;
    const currentCue = activeSubtitleTrack.cues.find((cue) => subtitleTime >= cue.start && subtitleTime <= cue.end);
    const nearestCue = currentCue || activeSubtitleTrack.cues.reduce((best, cue) => {
      const bestDistance = Math.abs(best.start - subtitleTime);
      const cueDistance = Math.abs(cue.start - subtitleTime);
      return cueDistance < bestDistance ? cue : best;
    }, activeSubtitleTrack.cues[0]);

    const nextOffset = Number((nearestCue.start - currentTime).toFixed(2));
    setSubtitleOffset(nextOffset);
    setSubtitleStatus(`Altyazı bu ana sabitlendi (${nextOffset > 0 ? "+" : ""}${nextOffset.toFixed(2)}s).`);
    revealControls();
  };

  const handleSubtitleUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    let addedToPlayback = false;

    try {
      const text = await decodeUploadedSubtitleFile(file);
      const cues = parseUploadedSubtitleText(text, file.name);
      if (cues.length === 0) {
        setSubtitleStatus("Altyazı okunamadı. SRT, VTT, ASS veya SSA dosyasını kontrol et.");
        return;
      }

      const label = file.name.replace(/\.(srt|vtt|webvtt|ass|ssa)$/i, "");
      const track = {
        id: `${file.name}-${Date.now()}`,
        label,
        cues
      };

      setSubtitleTracks((tracks) => [...tracks, track]);
      setActiveSubtitleId(track.id);
      addedToPlayback = true;
      setSubtitleMenuOpen(false);
      setSubtitleStatus(`${file.name} eklendi; kalıcı kayıt hazırlanıyor.`);
      setPlaybackError("");

      const requiresConversion = /\.(ass|ssa)$/i.test(file.name);
      const cacheContent = requiresConversion ? subtitleCuesToVtt(cues) : text;
      const cacheFileName = requiresConversion ? `${label}.vtt` : file.name;
      const response = await fetch("/api/subtitles/cache", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...subtitleCatalogMeta,
          content: cacheContent,
          fileName: cacheFileName,
          extension: cacheFileName,
          label: track.label,
          language: inferUploadedSubtitleLanguage(file.name)
        })
      });
      if (!response.ok) throw new Error(`Altyazı kalıcı kaydı başarısız (${response.status}).`);
      const payload = await response.json();
      if (!payload?.track) throw new Error("Altyazı kalıcı kayıt yanıtı geçersiz.");
      setCachedSubtitleTracks((tracks) => [
        ...tracks.filter((item) => item.id !== payload.track.id),
        payload.track
      ]);
      setSubtitleStatus(`${file.name} eklendi ve bu içerik için kaydedildi.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Altyazı dosyası yüklenemedi.";
      setSubtitleStatus(addedToPlayback
        ? `${file.name} oynatılıyor; kalıcı kayıt tamamlanamadı.`
        : message);
    } finally {
      event.target.value = "";
      revealControls();
    }
  };

  const loadCachedSubtitleTrack = async (
    track: CachedSubtitleTrackItem,
    options: { auto?: boolean; closeMenu?: boolean } = {}
  ) => {
    const { auto = false, closeMenu = true } = options;
    const isLocalAiTrack = isLocalAiSubtitleTrack(track);
    const existingTrack = subtitleTracks.find((item) => item.id === track.id);
    if (existingTrack && !isLocalAiTrack) {
      setActiveSubtitleId(existingTrack.id);
      if (closeMenu) setSubtitleMenuOpen(false);
      setSubtitleStatus("");
      if (auto) autoSubtitleLoadedRef.current = true;
      revealControls();
      return;
    }

    if (!track.url) {
      if (!auto) setSubtitleStatus("Altyazı linki bulunamadı.");
      return;
    }

    if (!auto) setSubtitleStatus("Altyazı yükleniyor...");

    try {
      const response = await fetch(isLocalAiTrack ? withAiSubtitleCacheBust(track.url) : track.url, {
        cache: isLocalAiTrack ? "no-store" : "default"
      });
      if (!response.ok) throw new Error(await response.text());

      const text = await response.text();
      const cues = parseSubtitleText(text);
      if (cues.length === 0) throw new Error("Altyazı metni boş veya okunamadı.");

      const parsedTrack = {
        id: track.id,
        label: getCachedSubtitleDisplayLabel(track),
        cues
      };

      setSubtitleTracks((tracks) => [...tracks.filter((item) => item.id !== track.id), parsedTrack]);
      setActiveSubtitleId(parsedTrack.id);
      if (closeMenu) setSubtitleMenuOpen(false);
      setSubtitleStatus("");
      if (auto) autoSubtitleLoadedRef.current = true;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Altyazı yüklenemedi.";
      if (!auto) setSubtitleStatus(message || "Altyazı yüklenemedi.");
      if (auto) autoSubtitleLoadedRef.current = false;
    } finally {
      revealControls();
    }
  };

  const requestAiTurkishSubtitle = async () => {
    const requestKey = [
      subtitleCatalogMeta.mediaKey,
      subtitleCatalogMeta.tmdbId,
      subtitleCatalogMeta.title,
      subtitleCatalogMeta.filename,
      subtitleCatalogMeta.seasonNumber,
      subtitleCatalogMeta.episodeNumber,
      subtitleCatalogMeta.sessionId
    ].filter(Boolean).join("|");

    if (!requestKey || aiSubtitleRequestKeyRef.current === requestKey) return;
    aiSubtitleRequestKeyRef.current = requestKey;
    setSubtitleStatus("Turkce AI altyazi hazirlaniyor...");

    try {
      const response = await fetch("/api/subtitles/generate-turkish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(subtitleCatalogMeta)
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload?.error || "AI Turkce altyazi uretilemedi.");

      const tracks = Array.isArray(payload?.cachedTracks) ? payload.cachedTracks : [];
      if (tracks.length > 0) {
        setCachedSubtitleTracks(tracks);
      }

      const track = payload?.track;
      if (track && isTurkishSubtitleTrack(track)) {
        setSubtitleStatus("");
        void loadCachedSubtitleTrack(track, { auto: true, closeMenu: false });
        return;
      }

      if (payload?.status === "disabled") {
        setSubtitleStatus("AI Turkce altyazi icin OPENAI_API_KEY gerekli.");
      } else if (payload?.status === "english_not_found") {
        setSubtitleStatus("Turkce uretmek icin dogru Ingilizce SRT/VTT bulunamadi.");
      } else {
        setSubtitleStatus(payload?.error || "Turkce AI altyazi hazirlanamadi.");
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Turkce AI altyazi hazirlanamadi.";
      setSubtitleStatus(message || "Turkce AI altyazi hazirlanamadi.");
      aiSubtitleRequestKeyRef.current = "";
    } finally {
      revealControls();
    }
  };

  const loadEmbeddedSubtitleTrack = async (
    track: EmbeddedSubtitleTrackItem,
    options: { auto?: boolean; closeMenu?: boolean } = {}
  ) => {
    const { auto = false, closeMenu = true } = options;
    const existingTrack = subtitleTracks.find((item) => item.id === track.id);
    if (existingTrack) {
      setActiveSubtitleId(existingTrack.id);
      if (closeMenu) setSubtitleMenuOpen(false);
      setSubtitleStatus("");
      if (auto) autoSubtitleLoadedRef.current = true;
      revealControls();
      return;
    }

    if (!realDebridSessionId) {
      if (!auto) setSubtitleStatus("Bu kaynak icin altyazi session bulunamadi.");
      return;
    }

    if (!track.supported) {
      if (!auto) setSubtitleStatus("Bu gomulu altyazi PGS/DVD image turunde. Harici SRT/VTT gerekir.");
      return;
    }

    if (!auto) setSubtitleStatus("Altyazı hazırlanıyor...");

    try {
      const response = await fetch(
        `/api/real-debrid/subtitles/${encodeURIComponent(realDebridSessionId)}/${track.streamIndex}.vtt`
      );

      if (!response.ok) {
        throw new Error(await response.text());
      }

      const text = await response.text();
      const cues = parseSubtitleText(text);
      if (cues.length === 0) {
        throw new Error("Altyazı metni boş veya okunamadı.");
      }

      const parsedTrack = {
        id: track.id,
        label: track.label,
        cues
      };

      setSubtitleTracks((tracks) => [...tracks.filter((item) => item.id !== track.id), parsedTrack]);
      setActiveSubtitleId(parsedTrack.id);
      if (closeMenu) setSubtitleMenuOpen(false);
      setSubtitleStatus("");
      if (auto) autoSubtitleLoadedRef.current = true;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Altyazı hazırlanamadı.";
      if (!auto) setSubtitleStatus(message || "Altyazı hazırlanamadı.");
      if (auto) autoSubtitleLoadedRef.current = false;
    } finally {
      revealControls();
    }
  };

  const revealControls = () => {
    setShowControls(true);
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);

    const hideDelay = window.innerWidth < 768 ? 5200 : 3000;
    hideTimerRef.current = window.setTimeout(() => {
      if (
        !videoRef.current?.paused
        && !subtitleMenuOpen
        && !audioMenuOpen
        && !settingsMenuOpen
        && !playbackInfoOpen
      ) setShowControls(false);
    }, hideDelay);
  };

  const beginCmafOperation = (
    kind: CmafOperationKind,
    targetTime: number,
    shouldResume: boolean
  ) => {
    const operation: CmafOperation = {
      id: ++cmafOperationSerialRef.current,
      kind,
      targetTime: Math.max(0, targetTime),
      shouldResume,
      startedAt: performance.now()
    };
    shortSeekSerialRef.current += 1;
    if (autoResumeTimerRef.current) window.clearTimeout(autoResumeTimerRef.current);
    autoResumeTimerRef.current = null;
    pendingCmafOperationRef.current = operation;
    playbackIntentRef.current = shouldResume;
    sourceChangePendingRef.current = true;
    setSubtitleSuppressed(true);
    setCmafOperationElapsedMs(0);
    setCmafPrepareMs(0);
    setCmafAvDeltaMs(null);
    setCmafOperationLabel(kind === "startup"
      ? "İlk açılış hazırlanıyor"
      : kind === "audio-switch"
        ? "Ses dili değiştiriliyor"
        : kind === "recovery"
          ? "Akış kurtarılıyor"
          : "İleri sarma hazırlanıyor");
    return operation;
  };

  const finishCmafOperation = (operationId: number, displayTime?: number) => {
    const operation = pendingCmafOperationRef.current;
    if (!operation || operation.id !== operationId) return;
    if (typeof displayTime === "number") syncCurrentTime(displayTime);
    setCmafOperationElapsedMs(Math.max(0, performance.now() - operation.startedAt));
    setCmafOperationLabel(operation.kind === "startup"
      ? "İlk açılış tamamlandı"
      : operation.kind === "audio-switch"
        ? "Ses dili değiştirildi"
        : operation.kind === "recovery"
          ? "Akış kurtarıldı"
          : "İleri sarma tamamlandı");
    pendingCmafOperationRef.current = null;
  };

  const resumeAfterSourceChange = (video: HTMLVideoElement, operationId: number) => {
    if (autoResumeTimerRef.current) window.clearTimeout(autoResumeTimerRef.current);
    let attempts = 0;
    const attempt = () => {
      const operation = pendingCmafOperationRef.current;
      if (operation && operation.id !== operationId) return;
      if (!playbackIntentRef.current) {
        sourceChangePendingRef.current = false;
        setSubtitleSuppressed(false);
        setIsLoading(false);
        finishCmafOperation(operationId, transcodeOffsetRef.current + (video.currentTime || 0));
        return;
      }
      attempts += 1;
      video.play().catch((error) => {
        if (attempts >= 20) {
          sourceChangePendingRef.current = false;
          setSubtitleSuppressed(false);
          setIsLoading(false);
          finishCmafOperation(operationId, transcodeOffsetRef.current + (video.currentTime || 0));
          setBufferWarmStatus(error instanceof Error && error.name === "NotAllowedError"
            ? "Akış hazır · oynatmak için düğmeye bas"
            : "Akış hazır ancak otomatik devam edemedi · oynat düğmesine bas");
          return;
        }
        autoResumeTimerRef.current = window.setTimeout(attempt, 250);
      });
    };
    if (video.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) attempt();
    else {
      video.addEventListener("canplay", attempt, { once: true });
      autoResumeTimerRef.current = window.setTimeout(attempt, 350);
    }
  };

  const togglePlay = () => {
    const video = videoRef.current;
    if (!video) return;
    // Oynatılabilir veri VARKEN oynat tuşu asla kilitlenmez — bayrak takılı
    // kalsa bile (0:23'te 30 sn'lik oynat-tuşu kilidi vakasının ilacı).
    if (startupBuffering && video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) {
      setBufferWarmStatus(isUsingSegmentPlayback
        ? "CMAF segmentleri hazırlanıyor · video yeniden encode edilmiyor"
        : `Kayıpsız ön buffer hazırlanıyor · hedef ${playbackBufferTargetSeconds} sn`);
      return;
    }

    if (video.paused) {
      playbackIntentRef.current = true;
      video.play().catch(() => {
        playbackIntentRef.current = false;
        setPlaybackError("Video oynatılamadı. Real-Debrid linki veya format kontrol edilmeli.");
      });
    } else {
      playbackIntentRef.current = false;
      video.pause();
    }
  };

  const syncCurrentTime = (time: number) => {
    const safeTime = Math.max(0, Number.isFinite(time) ? time : 0);
    currentTimeRef.current = safeTime;
    setCurrentTime(safeTime);
  };

  const showSeekFeedback = (seconds: number) => {
    setSeekFeedback(`${seconds < 0 ? "−" : "+"}${Math.abs(seconds)} sn`);
    if (seekFeedbackTimerRef.current) window.clearTimeout(seekFeedbackTimerRef.current);
    seekFeedbackTimerRef.current = window.setTimeout(() => setSeekFeedback(""), 720);
  };

  const performSeek = (time: number, feedbackSeconds?: number) => {
    const video = videoRef.current;
    if (!video) return;
    const baseTime = currentTimeRef.current;
    const limit = getSeekLimit(video.duration, knownDuration, baseTime, trustNativeDuration);
    if (!isKnownDuration(limit)) return;
    const nextTime = Math.max(0, Math.min(limit, time));
    const shouldResume = !video.paused || playbackIntentRef.current;

    timelinePreviewRef.current = null;
    setTimelinePreview(null);
    if (typeof feedbackSeconds === "number") showSeekFeedback(feedbackSeconds);

    if (isUsingTranscodedAudio && segmentPlaybackMode === "active") {
      const seekDelta = nextTime - baseTime;
      const nativeTarget = nextTime - transcodeOffsetRef.current;
      const immediateRange = nativeTarget >= 0 ? findBufferedRange(video, nativeTarget) : null;

      const commitNativeSeek = (operation: CmafOperation) => {
        if (pendingCmafOperationRef.current?.id !== operation.id) return;
        operation.nativeOnly = true;
        video.currentTime = nativeTarget;
        hlsRef.current?.startLoad();
        setBufferWarmStatus("CMAF içi atlama · mevcut FFmpeg oturumu korundu");
        setIsLoading(video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA);
        if (shouldResume) resumeAfterSourceChange(video, operation.id);
      };

      if (immediateRange) {
        const operation = beginCmafOperation("seek", nextTime, shouldResume);
        commitNativeSeek(operation);
        revealControls();
        return;
      }

      if (Math.abs(seekDelta) <= 15 && nativeTarget >= 0) {
        // Never assign currentTime before the requested CMAF time is actually
        // present in buffered/seekable ranges. Chrome clamps an unavailable
        // target to the current live edge and then snaps back, which made +10
        // briefly show a later time before returning to the old position.
        const operation = beginCmafOperation("seek", nextTime, shouldResume);
        operation.nativeOnly = true;
        // Duraklatma/spinner yok: akış sürerken kademeli akıllı iniş.
        // 1) Hedef tamponlandıysa tam atlama. 2) ~2 sn'de gelmediyse (taze
        // oturumda canlı uç henüz gerideyken) tamponun ulaştığı EN İLERİ
        // noktaya ANINDA kısmi atlama — 15-20 sn'lik tam restart cezası yok.
        // 3) Tam restart yalnız tampon 8 sn hiç ilerlemezse (ölü akış).
        setBufferWarmStatus("CMAF kısa atlama · akış sürerken hedef tamponlanıyor");
        hlsRef.current?.startLoad();

        const jumpStartedAt = performance.now();
        const tryCommitShortJump = () => {
          const activeOperation = pendingCmafOperationRef.current;
          if (!activeOperation || activeOperation.id !== operation.id) return;

          if (findBufferedRange(video, nativeTarget)) {
            setBufferWarmStatus(`CMAF kısa atlama hazır · ${((performance.now() - jumpStartedAt) / 1000).toFixed(1)} sn`);
            video.currentTime = nativeTarget;
            if (shouldResume) resumeAfterSourceChange(video, operation.id);
            return;
          }

          const elapsedMs = performance.now() - jumpStartedAt;
          const currentRange = findBufferedRange(video, Math.max(0, video.currentTime));
          const partialTarget = currentRange ? currentRange.end - 3 : -1;

          if (elapsedMs > 2_000 && partialTarget > video.currentTime + 1.5) {
            operation.targetTime = partialTarget + transcodeOffsetRef.current;
            setBufferWarmStatus(
              `Kısa atlama canlı uca yerleşti · hedefin ${Math.max(0, nativeTarget - partialTarget).toFixed(0)} sn gerisinde`
            );
            video.currentTime = partialTarget;
            if (shouldResume) resumeAfterSourceChange(video, operation.id);
            return;
          }

          if (elapsedMs > 8_000) {
            operation.nativeOnly = false;
            syncCurrentTime(nextTime);
            setBufferWarmStatus("Kısa atlama tamponu ilerlemedi · hızlı CMAF seek hazırlanıyor");
            setCurrentSrc((value) => withPlayerReloadParam(withStartParam(value, nextTime)));
            return;
          }

          window.setTimeout(tryCommitShortJump, 250);
        };
        tryCommitShortJump();
        revealControls();
        return;
      }

      beginCmafOperation("seek", nextTime, shouldResume);
      setIsLoading(true);
      syncCurrentTime(nextTime);
      setCurrentSrc((value) => withPlayerReloadParam(withStartParam(value, nextTime)));
      revealControls();
      return;
    }

    if (isUsingTranscodedAudio) {
      beginCmafOperation("seek", nextTime, shouldResume);
      setIsLoading(true);
      syncCurrentTime(nextTime);
      setCurrentSrc((value) => withPlayerReloadParam(withStartParam(value, nextTime)));
    } else {
      setSubtitleSuppressed(true);
      playbackIntentRef.current = shouldResume;
      sourceChangePendingRef.current = true;
      video.currentTime = nextTime;
      setIsLoading(video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA);
    }

    revealControls();
  };

  const seekBy = (seconds: number) => {
    performSeek(currentTimeRef.current + seconds, seconds);
  };

  const seekTo = (time: number) => {
    performSeek(time);
  };

  const schedulePreviewThumb = (time: number, delayMs = 140) => {
    if (previewThumbTimerRef.current) window.clearTimeout(previewThumbTimerRef.current);
    if (!realDebridSessionId) {
      setPreviewThumb(null);
      setPreviewThumbLoaded(false);
      return;
    }

    const bucket = Math.floor(Math.max(0, time) / 10) * 10;
    if (previewThumb?.time === bucket) return;

    previewThumbTimerRef.current = window.setTimeout(() => {
      setPreviewThumbLoaded(false);
      setPreviewThumb({
        url: `/api/real-debrid/preview-frame/${encodeURIComponent(realDebridSessionId)}?t=${bucket}`,
        time: bucket
      });
    }, delayMs);
  };

  const previewTimelineSeek = (time: number) => {
    timelinePreviewRef.current = time;
    setTimelinePreview(time);
    // Kısa debounce, sürükleme fırtınasının sunucuya istek yağdırmasını önler.
    schedulePreviewThumb(time, 120);
    revealControls();
  };

  const commitTimelineSeek = () => {
    if (previewThumbTimerRef.current) window.clearTimeout(previewThumbTimerRef.current);
    setPreviewThumb(null);
    setPreviewThumbLoaded(false);
    setTimelineHover(null);
    const previewTime = timelinePreviewRef.current;
    if (previewTime === null) return;
    timelinePreviewRef.current = null;
    setTimelinePreview(null);
    seekTo(previewTime);
  };

  const cancelTimelineSeek = () => {
    if (previewThumbTimerRef.current) window.clearTimeout(previewThumbTimerRef.current);
    setPreviewThumb(null);
    setPreviewThumbLoaded(false);
    setTimelineHover(null);
    if (timelinePreviewRef.current !== null) {
      // Mobile browsers frequently finish a valid range drag with
      // pointercancel when the preview DOM changes under the finger.
      // A valid preview position is therefore a completed seek, not a cancel.
      commitTimelineSeek();
      return;
    }
    timelinePreviewRef.current = null;
    setTimelinePreview(null);
  };

  const setVideoVolume = (value: number) => {
    const nextVolume = Math.max(0, Math.min(1, value));
    const video = videoRef.current;
    if (video) {
      video.volume = nextVolume;
      video.muted = nextVolume === 0;
    }
    setVolume(nextVolume);
    setIsMuted(nextVolume === 0);
  };

  const selectAudioTrack = (track: EmbeddedAudioTrackItem) => {
    if (!audioTranscodeBaseSrc) {
      setAudioStatus("Bu kaynak için ses değiştirme bağlantısı oluşturulamadı.");
      revealControls();
      return;
    }

    if (activeAudioStreamIndex === track.streamIndex && isUsingTranscodedAudio) {
      setAudioMenuOpen(false);
      setAudioStatus("");
      revealControls();
      return;
    }

    // AYRIK SES YOLU: CMAF master'ı tüm dilleri ayrı rendition olarak
    // taşıyorsa dil değişimi hls.js ses parçası takasıdır — FFmpeg yeniden
    // başlamaz, video ve zaman çizgisi hiç kesilmez, altyazı aynen akar.
    const hls = hlsRef.current;
    const instantVariant = cmafAudioVariantsRef.current.find((item) => item.streamIndex === track.streamIndex);
    if (
      segmentPlaybackMode === "active"
      && hls
      && instantVariant
      && Array.isArray(hls.audioTracks)
      && hls.audioTracks.length > instantVariant.hlsIndex
    ) {
      hls.audioTrack = instantVariant.hlsIndex;
      activeAudioStreamIndexRef.current = track.streamIndex;
      setActiveAudioStreamIndex(track.streamIndex);
      setAudioMenuOpen(false);
      setAudioStatus(`${track.label} · anında geçiş (video kesintisiz)`);
      window.setTimeout(() => setAudioStatus(""), 2600);
      revealControls();
      return;
    }

    const video = videoRef.current;
    const playbackTime = Math.max(0, currentTimeRef.current);
    const shouldResume = !video?.paused || playbackIntentRef.current;
    beginCmafOperation("audio-switch", playbackTime, shouldResume);
    activeAudioStreamIndexRef.current = track.streamIndex;
    setActiveAudioStreamIndex(track.streamIndex);
    setAudioStatus(`${track.label} hazırlanıyor...`);
    setAudioMenuOpen(false);
    setIsLoading(true);
    setPlaybackError("");
    setCurrentSrc(
      withPlayerReloadParam(withStartParam(
        withAudioStreamParam(audioTranscodeBaseSrc, track.streamIndex),
        playbackTime
      ))
    );
    revealControls();
  };


  const recoverPlayback = useCallback(async (reason: string, refreshLink = false) => {
    const segmentMode = segmentPlaybackModeRef.current;
    const cmafTransitionActive = Boolean(pendingCmafOperationRef.current)
      || segmentMode === "preparing"
      || segmentMode === "active";

    // CMAF kurulurken video.src bilinçli olarak temizleniyor. Chromium bu anda
    // geçici bir media error yayınlayabiliyor; bu gerçek kaynak hatası değil.
    // Eski akış bunu üç kurtarma + art arda RD URL yenilemesine çevirip çalışan
    // FFmpeg hazırlığını sürekli baştan başlatıyordu.
    if (reason !== "manual-refresh" && (cmafTransitionActive || sourceChangePendingRef.current)) {
      setIsLoading(true);
      setPlaybackError("");
      setLastRecoveryReason(`${reason} · cmaf-startup-managed`);
      return true;
    }

    const now = Date.now();
    if (now - recoveryAttemptRef.current.windowStartedAt > 60_000) {
      recoveryAttemptRef.current = { count: 0, windowStartedAt: now };
    }
    if (!recoveryAttemptRef.current.windowStartedAt) {
      recoveryAttemptRef.current.windowStartedAt = now;
    }
    if (recoveryAttemptRef.current.count >= 3) {
      setPlaybackError("Akış 3 kez kurtarılamadı. Kaynak veya codec uyumluluğunu Oynatma Bilgisi panelinden kontrol et.");
      setIsLoading(false);
      return false;
    }

    recoveryAttemptRef.current.count += 1;
    const resumeTime = Math.max(0, currentTimeRef.current);
    setRecoveryCount((value) => value + 1);
    setLastRecoveryReason(reason);
    setIsLoading(true);
    setPlaybackError("Akış yeniden bağlanıyor...");
    playbackIntentRef.current = true;
    sourceChangePendingRef.current = true;

    if (refreshLink && realDebridSessionId) {
      const gate = rdRefreshGateRef.current;
      if (gate.inFlight) {
        await gate.inFlight;
      } else if (now - gate.lastAt >= 15_000 || reason === "manual-refresh") {
        gate.lastAt = now;
        const refreshOperation = fetch(`/api/real-debrid/refresh/${encodeURIComponent(realDebridSessionId)}`, {
          method: "POST",
          cache: "no-store"
        })
          .then(() => undefined)
          .catch(() => undefined);
        gate.inFlight = refreshOperation;
        try {
          await refreshOperation;
        } finally {
          if (gate.inFlight === refreshOperation) gate.inFlight = null;
        }
      }
    }

    if (isUsingTranscodedAudio) {
      beginCmafOperation("recovery", resumeTime, true);
      setCurrentSrc((value) => withPlayerReloadParam(withStartParam(value, resumeTime)));
    } else {
      pendingResumeTimeRef.current = resumeTime;
      setCurrentSrc((value) => withPlayerReloadParam(value || source.src));
    }
    return true;
  }, [isUsingTranscodedAudio, realDebridSessionId, source.src]);

  const toggleMute = () => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !video.muted;
    setIsMuted(video.muted);
  };

  const toggleFullscreen = () => {
    const container = containerRef.current;
    if (!container) return;

    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => undefined);
      return;
    }

    container.requestFullscreen?.().catch(() => undefined);
  };

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    if (isUsingTranscodedAudio && !isUsingSegmentPlayback) {
      transcodeOffsetRef.current = progressiveTimelineOffset;
      setTranscodeOffset(progressiveTimelineOffset);
    }

    video.volume = volume;
    video.playbackRate = playbackRate;
    if (playbackIntentRef.current && !startupBuffering) {
      video.play().catch(() => {
        if (!sourceChangePendingRef.current && segmentPlaybackMode !== "preparing") {
          playbackIntentRef.current = false;
        }
        setIsPlaying(false);
        setShowControls(true);
      });
    } else {
      setIsPlaying(false);
      setShowControls(true);
    }

    const getDisplayTime = () => {
      if (!isUsingTranscodedAudio) return video.currentTime || 0;
      const timelineOffset = isUsingSegmentPlayback
        ? transcodeOffsetRef.current
        : progressiveTimelineOffset;
      return timelineOffset + (video.currentTime || 0);
    };
    const syncDuration = () => {
      const displayTime = getDisplayTime();
      const stableDuration = getStableDuration(video.duration, knownDuration, displayTime, trustNativeDuration);
      setDuration(getDisplayDuration(stableDuration, displayTime));
    };
    const onLoadedMetadata = () => {
      const pendingResumeTime = pendingResumeTimeRef.current;
      if (!isUsingTranscodedAudio && pendingResumeTime !== null && pendingResumeTime > 0.25) {
        const maxSeek = Number.isFinite(video.duration) && video.duration > 0
          ? Math.max(0, video.duration - 0.1)
          : pendingResumeTime;
        video.currentTime = Math.min(pendingResumeTime, maxSeek);
      }
      pendingResumeTimeRef.current = null;
      // A new CMAF source first reports local media time (usually 0). Do not
      // overwrite the absolute movie clock until HLS has applied the
      // keyframe offset and the intended target.
      if (!(sourceChangePendingRef.current && pendingCmafOperationRef.current)) {
        syncCurrentTime(getDisplayTime());
      }
      syncDuration();
      setIsLoading(startupBuffering);
      setAudioStatus("");
      if (segmentPlaybackMode !== "preparing" && !pendingCmafOperationRef.current) {
        sourceChangePendingRef.current = false;
      }
    };
    const onDurationChange = () => {
      syncDuration();
    };
    // İzlendi otomatiği: içerik %90'ı geçince depoya işlenir (markWatchedKey
    // idempotent — timeupdate sıklığında ucuz). Filmler movie-ID, dizi
    // bölümleri show-ID-SxxEyy anahtarıyla; Bölüm Seç paneli bunları okur.
    const watchKeyOfSource = () => {
      if (source.type === "movie" && source.tmdbId) return `movie-${source.tmdbId}`;
      if (source.type === "show" && source.tmdbId && source.seasonNumber && source.episodeNumber) {
        return episodeWatchedKey(source.tmdbId, source.seasonNumber, source.episodeNumber);
      }
      return "";
    };
    const maybeMarkWatched = () => {
      const key = watchKeyOfSource();
      if (!key) return;
      const total = getStableDuration(
        video.duration,
        knownDuration,
        getDisplayTime(),
        trustNativeDuration
      );
      if (!Number.isFinite(total) || total < 240) return;
      if (getDisplayTime() / total >= 0.9) markWatchedKey(key);
    };
    // Sıradaki kartı: dizide son 45 sn (bilinen bölüm varsa), seri filminde
    // son 60 sn (jenerik başlangıcına denk gelsin).
    const updateNextCard = () => {
      const total = getStableDuration(
        video.duration,
        knownDuration,
        getDisplayTime(),
        trustNativeDuration
      );
      if (!Number.isFinite(total) || total < 240) return;
      const remaining = total - getDisplayTime();
      if (source.type === "show" && source.tmdbId && source.seasonNumber && source.episodeNumber) {
        const known = getCachedSeasonEpisodes(source.tmdbId, source.seasonNumber)?.some(
          (episode) => episode.number === (source.episodeNumber as number) + 1
        );
        setShowNextCard(Boolean(known) && remaining <= 45 && remaining > 0);
        return;
      }
      if (source.type === "movie" && nextMovieInfoRef.current) {
        setShowNextCard(remaining <= 60 && remaining > 0);
      }
    };
    const onTimeUpdate = () => {
      if (sourceChangePendingRef.current && pendingCmafOperationRef.current) return;
      syncCurrentTime(getDisplayTime());
      syncDuration();
      // Emniyet: görüntü gerçekten akıyorsa startup bitmiştir — bayrak takılı
      // kalıp oynat tuşunu rehin almasın.
      if (startupBuffering && getDisplayTime() > 1.5) setStartupBuffering(false);
      maybeMarkWatched();
      updateNextCard();
      const displayTime = getDisplayTime();
      const total = getStableDuration(video.duration, knownDuration, displayTime, trustNativeDuration);
      const now = Date.now();
      if (
        displayTime >= 15
        && Number.isFinite(total)
        && total > 0
        && (
          now - lastSharedProgressReportRef.current.at >= 10_000
          || Math.abs(displayTime - lastSharedProgressReportRef.current.position) >= 30
        )
      ) {
        lastSharedProgressReportRef.current = { at: now, position: displayTime };
        void syncPlaybackProgress(source, displayTime, total).catch(() => undefined);
      }
    };
    const onPlay = () => {
      playbackIntentRef.current = true;
      setIsPlaying(true);
      setPlaybackError("");
      revealControls();
    };
    const onPause = () => {
      if (!sourceChangePendingRef.current) playbackIntentRef.current = false;
      setIsPlaying(false);
      setShowControls(true);
    };
    const onSeeking = () => setIsLoading(true);
    const onSeeked = () => {
      const displayTime = getDisplayTime();
      syncCurrentTime(displayTime);
      syncDuration();
      setIsLoading(video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA);
      const operation = pendingCmafOperationRef.current;
      if (operation?.kind === "seek" && segmentPlaybackMode === "active") {
        if (operation.nativeOnly) {
          finishCmafOperation(operation.id, displayTime);
          sourceChangePendingRef.current = false;
          window.setTimeout(() => setSubtitleSuppressed(false), operation.shouldResume ? 120 : 0);
        } else if (!operation.shouldResume) {
          finishCmafOperation(operation.id, displayTime);
          sourceChangePendingRef.current = false;
          setSubtitleSuppressed(false);
        }
      } else if (!isUsingTranscodedAudio) {
        sourceChangePendingRef.current = false;
        setSubtitleSuppressed(false);
      }
    };
    const onEnded = () => {
      const displayTime = getDisplayTime();
      syncCurrentTime(displayTime);
      setDuration((value) => getDisplayDuration(Math.max(value, knownDuration), displayTime));
      playbackIntentRef.current = false;
      setIsPlaying(false);
      setIsLoading(false);
      setShowControls(true);
      const key = watchKeyOfSource();
      if (key) markWatchedKey(key);
      if (displayTime >= 15) {
        const finishedDuration = getStableDuration(
          video.duration,
          knownDuration,
          displayTime,
          trustNativeDuration
        );
        void syncPlaybackProgress(source, displayTime, finishedDuration, true).catch(() => undefined);
      }
      // Dizi bölümü bitti: sıradaki bölümü LivingInfoView çözer (sezon sonu
      // dahil) ve aynı görünmez kabuk akışıyla başlatır.
      if (source.type === "show" && source.tmdbId && source.seasonNumber && source.episodeNumber) {
        setShowNextCard(false);
        window.dispatchEvent(
          new CustomEvent("sali-next-episode", {
            detail: { tmdbId: source.tmdbId, seasonNumber: source.seasonNumber, episodeNumber: source.episodeNumber, auto: true }
          })
        );
      } else if (source.type === "movie" && source.tmdbId && nextMovieInfoRef.current) {
        // Seri filmi bitti: info ekranı sıradaki filme geçip kaynağı çözer,
        // oynatıcının kaynağı yerinde takas edilir.
        setShowNextCard(false);
        window.dispatchEvent(new CustomEvent("sali-next-movie", { detail: { tmdbId: source.tmdbId } }));
      }
    };
    const scheduleStallRecovery = (reason: string) => {
      setIsLoading(true);
      if (segmentPlaybackMode === "preparing" || sourceChangePendingRef.current) {
        setLastRecoveryReason(`${reason} · source-switch-in-progress`);
        return;
      }
      if (segmentPlaybackMode === "active") {
        setLastRecoveryReason(`${reason} · hls-managed-recovery`);
        return;
      }
      if (isUsingTranscodedAudio) {
        // Fragmented-MP4 remux tek, sürekli FFmpeg bağlantısıdır. Eski davranış
        // 35 saniyede URL'i yenileyip bu bağlantıyı baştan kuruyor, oluşmuş
        // tamponu siliyor ve ağır 4K bölümü sonsuz açılış döngüsüne sokuyordu.
        // HTMLMediaElement veri geldiğinde kendiliğinden devam eder.
        setLastRecoveryReason(`${reason} · remux-connection-preserved`);
        setBufferWarmStatus("Bağlantı tamponu dolduruyor · mevcut akış korunuyor");
        // Güvenlik ağı: bağlantı gerçekten ölürse sonsuza kadar beklememek için.
        // Kısa süre (eski 35 sn) ağır 4K açılışını döngüye sokuyordu; bu yüzden
        // uzun bekleniyor ve yalnız oynatma konumu ve tampon hiç ilerlemediyse
        // devreye giriliyor. onPlaying zamanlayıcıyı temizler.
        if (!stallRecoveryTimerRef.current) {
          const stalledAtTime = video.currentTime || 0;
          const stalledAtAhead = getBufferedAheadSeconds(video);
          stallRecoveryTimerRef.current = window.setTimeout(() => {
            stallRecoveryTimerRef.current = null;
            const noTimeProgress = Math.abs((video.currentTime || 0) - stalledAtTime) < 0.5;
            const noBufferProgress = getBufferedAheadSeconds(video) <= Math.max(1.5, stalledAtAhead);
            if (
              playbackIntentRef.current
              && !video.ended
              && noTimeProgress
              && noBufferProgress
            ) {
              void recoverPlayback(`${reason}-remux-dead-connection`, false);
            }
          }, 90_000);
        }
        return;
      }
      if (!stallEpisodeRef.current) {
        stallEpisodeRef.current = true;
        sourceChangePendingRef.current = true;
        video.pause();
        setStallCount((value) => value + 1);
        setLastRecoveryReason(`${reason} · controlled-buffer-warm`);

        void (async () => {
          try {
            await requestServerPrebuffer(reason, playbackBufferTargetSeconds, 20_000);
            if (video.ended || !playbackIntentRef.current) return;

            const recoveryGoal = Math.min(nativeBufferGoalSeconds, 10);
            setBufferWarmStatus(`Bağlantı toparlanıyor · hedef ${recoveryGoal} sn tarayıcı buffer`);
            const result = await waitForNativeBufferAhead(video, recoveryGoal, 24_000);
            setBufferAhead(result.ahead);
            if (video.ended || !playbackIntentRef.current) return;

            sourceChangePendingRef.current = false;
            setLastRecoveryReason(result.reached
              ? `${reason} · buffer-restored`
              : `${reason} · partial-buffer-${result.ahead.toFixed(1)}s`);
            video.play().catch(() => undefined);
          } catch {
            sourceChangePendingRef.current = false;
          }
        })();
      }
      if (stallRecoveryTimerRef.current) window.clearTimeout(stallRecoveryTimerRef.current);
      stallRecoveryTimerRef.current = window.setTimeout(() => {
        if (
          playbackIntentRef.current
          && getBufferedAheadSeconds(video) < 1.5
          && !video.ended
        ) {
          sourceChangePendingRef.current = false;
          void recoverPlayback(`${reason}-after-controlled-buffer`, false);
        }
      }, 35_000);
    };
    const onWaiting = () => scheduleStallRecovery("buffer-timeout");
    const onStalled = () => scheduleStallRecovery("network-stalled");
    const onPlaying = () => {
      if (stallRecoveryTimerRef.current) window.clearTimeout(stallRecoveryTimerRef.current);
      if (autoResumeTimerRef.current) window.clearTimeout(autoResumeTimerRef.current);
      stallRecoveryTimerRef.current = null;
      autoResumeTimerRef.current = null;
      stallEpisodeRef.current = false;
      recoveryAttemptRef.current = { count: 0, windowStartedAt: 0 };
      sourceChangePendingRef.current = false;
      const displayTime = getDisplayTime();
      const operation = pendingCmafOperationRef.current;
      if (
        operation
        && !operation.nativeOnly
        && Number.isFinite(Number(operation.localTarget))
        && Math.abs(displayTime - operation.targetTime) > 1.0
      ) {
        const attempts = Number(operation.correctionAttempts || 0);
        if (attempts < 2) {
          operation.correctionAttempts = attempts + 1;
          video.pause();
          setIsLoading(true);
          setBufferWarmStatus(
            `CMAF zaman düzeltmesi · hedef ${operation.targetTime.toFixed(1)} sn / gerçek ${displayTime.toFixed(1)} sn`
          );
          video.currentTime = Math.max(0, Number(operation.localTarget || 0));
          window.setTimeout(() => resumeAfterSourceChange(video, operation.id), 180);
          return;
        }
        playbackIntentRef.current = false;
        video.pause();
        setIsLoading(false);
        setPlaybackError(
          `İleri sarma güvenli biçimde durduruldu: hedef ${operation.targetTime.toFixed(1)} sn, gerçek ${displayTime.toFixed(1)} sn.`
        );
        return;
      }
      syncCurrentTime(displayTime);
      if (operation) finishCmafOperation(operation.id, displayTime);
      setSubtitleSuppressed(false);
      setRuntimePlaybackConfirmed(true);
      setIsLoading(false);
      setBufferWarmStatus("");
      setPlaybackError("");
      setAudioStatus("");
    };
    const onError = () => {
      const liveSegmentMode = segmentPlaybackModeRef.current;
      if (
        liveSegmentMode === "preparing"
        || liveSegmentMode === "active"
        || sourceChangePendingRef.current
        || Boolean(pendingCmafOperationRef.current)
      ) {
        setIsLoading(true);
        setPlaybackError("");
        setLastRecoveryReason("media-error · cmaf-startup-managed");
        return;
      }
      sourceChangePendingRef.current = false;
      const compatibility = playbackCompatibilityRef.current;
      if (compatibility.status === "unsupported") {
        setIsLoading(false);
        setPlaybackError(compatibility.detail);
        return;
      }
      void recoverPlayback("media-error", true);
    };

    video.addEventListener("loadedmetadata", onLoadedMetadata);
    video.addEventListener("durationchange", onDurationChange);
    video.addEventListener("timeupdate", onTimeUpdate);
    video.addEventListener("play", onPlay);
    video.addEventListener("pause", onPause);
    video.addEventListener("seeking", onSeeking);
    video.addEventListener("seeked", onSeeked);
    video.addEventListener("ended", onEnded);
    video.addEventListener("waiting", onWaiting);
    video.addEventListener("stalled", onStalled);
    video.addEventListener("playing", onPlaying);
    video.addEventListener("error", onError);

    return () => {
      video.removeEventListener("loadedmetadata", onLoadedMetadata);
      video.removeEventListener("durationchange", onDurationChange);
      video.removeEventListener("timeupdate", onTimeUpdate);
      video.removeEventListener("play", onPlay);
      video.removeEventListener("pause", onPause);
      video.removeEventListener("seeking", onSeeking);
      video.removeEventListener("seeked", onSeeked);
      video.removeEventListener("ended", onEnded);
      video.removeEventListener("waiting", onWaiting);
      video.removeEventListener("stalled", onStalled);
      video.removeEventListener("playing", onPlaying);
      video.removeEventListener("error", onError);
    };
  }, [
    currentSrc,
    isUsingTranscodedAudio,
    isUsingSegmentPlayback,
    knownDuration,
    nativeBufferGoalSeconds,
    playbackBufferTargetSeconds,
    progressiveTimelineOffset,
    recoverPlayback,
    requestServerPrebuffer,
    segmentPlaybackMode,
    startupBuffering,
    trustNativeDuration
  ]);

  useEffect(() => {
    playbackIntentRef.current = true;
    sourceChangePendingRef.current = false;
    currentTimeRef.current = 0;
    transcodeOffsetRef.current = 0;
    timelinePreviewRef.current = null;
    const preferredSource = getPreferredPlaybackSource(source);
    setCurrentSrc(preferredSource);
    setTranscodeOffset(0);
    setCurrentTime(0);
    setTimelinePreview(null);
    setTimelineHover(null);
    setPreviewThumb(null);
    setPreviewThumbLoaded(false);
    setSeekFeedback("");
    setProbedDuration(0);
    setDuration(fallbackDuration);
    setSubtitleTracks([]);
    setEmbeddedAudioTracks([]);
    setCachedSubtitleTracks([]);
    setAiSubtitleCandidate(null);
    setActiveSubtitleId("off");
    setActiveAudioStreamIndex(null);
    setAudioMenuOpen(false);
    setAudioStatus("");
    setSubtitleStatus("");
    autoSubtitleLoadedRef.current = false;
    aiSubtitleRequestKeyRef.current = "";
    setIsLoading(true);
    setPlaybackError("");
    setMediaInfo(null);
    setMediaInfoError("");
    setSessionStatus(null);
    setPlaybackInfoOpen(false);
    setBufferAhead(0);
    setBufferBehind(0);
    setNetworkDownlinkMbps(0);
    setRuntimePlaybackConfirmed(false);
    setMediaCapabilities(null);
    setBufferWarmStatus("");
    setServerBufferedSeconds(0);
    setStartupBuffering(false);
    updateSegmentPlaybackMode("off");
    setSubtitleSuppressed(false);
    pendingCmafOperationRef.current = null;
    setCmafOperationLabel("Hızlı native akış");
    setCmafOperationElapsedMs(0);
    setCmafPrepareMs(0);
    setCmafAvDeltaMs(null);
    setDroppedFrames(0);
    setTotalFrames(0);
    setStallCount(0);
    setRecoveryCount(0);
    setLastRecoveryReason("");
    compatibilityAppliedRef.current = false;
    pendingResumeTimeRef.current = null;
    recoveryAttemptRef.current = { count: 0, windowStartedAt: 0 };
    rdRefreshGateRef.current = { lastAt: 0, inFlight: null };
    stallEpisodeRef.current = false;
    initialBufferKeyRef.current = "";
  }, [fallbackDuration, source.audioCompatibility?.status, source.src, source.transcodeAudioSrc, updateSegmentPlaybackMode]);


  useEffect(() => {
    setMediaInfo(null);
    setMediaInfoError("");
    // Uzak 4K MKV probe'u ilk kareyi bloke etmesin. Oynatma doğrulandıktan
    // sonra kalite/codec ayrıntılarını arka planda doldur.
    if (!realDebridSessionId || !runtimePlaybackConfirmed) return;

    const controller = new AbortController();
    setMediaInfoLoading(true);
    fetch(`/api/real-debrid/media-info/${encodeURIComponent(realDebridSessionId)}`, {
      signal: controller.signal,
      cache: "no-store"
    })
      .then(async (response) => {
        const payload = await response.json().catch(() => null);
        if (!response.ok) throw new Error(payload?.error || "Medya analizi alınamadı.");
        return payload as MediaInfoResponse;
      })
      .then((payload) => {
        if (!controller.signal.aborted) setMediaInfo(payload);
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          setMediaInfoError(error instanceof Error ? error.message : "Medya analizi alınamadı.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setMediaInfoLoading(false);
      });

    return () => controller.abort();
  }, [realDebridSessionId, runtimePlaybackConfirmed]);

  useEffect(() => {
    const video = videoRef.current;

    // Start CMAF immediately. The media-info request runs in parallel only
    // for diagnostics; the server remains the authority on codec eligibility.
    // Waiting for React mediaInfo here serialized ffprobe + FFmpeg and was the
    // main cause of the 90-second first open.
    if (!video || !isUsingTranscodedAudio || !realDebridSessionId) {
      updateSegmentPlaybackMode("off");
      return;
    }
    if (!shouldUseCmafPlayback) {
      updateSegmentPlaybackMode("off");
      // Native akışı probe sonucunu beklemeden hemen serbest bırak.
      pendingCmafOperationRef.current = null;
      sourceChangePendingRef.current = false;
      setStartupBuffering(false);
      setSubtitleSuppressed(false);
      setCmafOperationLabel("Hızlı native akış");
      window.setTimeout(() => {
        if (playbackIntentRef.current) video.play().catch(() => undefined);
      }, 0);
      return;
    }

    let cancelled = false;
    let localPlaybackId = "";
    let localHls: HlsLike | null = null;

    const stopRemotePlayback = (playbackId: string, delayMs = 0) => {
      if (!playbackId) return;
      const stop = () => {
        fetch(`/api/real-debrid/segment-playback/${encodeURIComponent(playbackId)}`, {
          method: "DELETE",
          keepalive: true
        }).catch(() => undefined);
      };
      if (delayMs > 0) window.setTimeout(stop, delayMs);
      else stop();
    };

    const activateFallback = (message: string) => {
      if (cancelled) return;
      // Donmuş-kare için stash'lenmiş eski oturum varsa progresif kaynağa
      // geçmeden önce sökülmeli (MSE bağlıyken video.src ataması çakışır).
      previousHlsRef.current?.destroy();
      previousHlsRef.current = null;
      localHls?.destroy();
      localHls = null;
      hlsRef.current = null;
      stopRemotePlayback(localPlaybackId);
      localPlaybackId = "";
      segmentPlaybackIdRef.current = "";
      updateSegmentPlaybackMode("fallback");
      setStartupBuffering(false);
      sourceChangePendingRef.current = true;
      setBufferWarmStatus(message);
      window.setTimeout(() => {
        if (cancelled) return;
        video.src = currentSrc;
        video.load();
        sourceChangePendingRef.current = false;
        if (playbackIntentRef.current) video.play().catch(() => undefined);
      }, 80);
    };

    const requestedStartFromUrl = Math.max(0, readNumericUrlParam(currentSrc, "start"));
    const requestedStartSegments = 1;
    const existingOperation = pendingCmafOperationRef.current;
    // The operation target is authoritative. URL/currentTime values can move
    // while React and HLS are replacing a source; recomputing from them caused
    // +10 to be applied twice and long timeline seeks to reuse the old time.
    const requestedStart = Math.max(0, existingOperation?.targetTime ?? requestedStartFromUrl);
    const operation = existingOperation || beginCmafOperation(
      requestedStart > 0.5 ? "seek" : "startup",
      requestedStart,
      playbackIntentRef.current
    );

    updateSegmentPlaybackMode("preparing");
    setStartupBuffering(true);
    setIsLoading(true);
    setPlaybackError("");
    recoveryAttemptRef.current = { count: 0, windowStartedAt: 0 };
    sourceChangePendingRef.current = true;
    setBufferWarmStatus(operation.kind === "audio-switch"
      ? `Yeni ses parçası hazırlanıyor · ${requestedStartSegments} CMAF segmenti`
      : requestedStart > 0.5
        ? `Hızlı CMAF ileri sarma hazırlanıyor · ${requestedStartSegments} segment bekleniyor`
        : "CMAF segmentleri hazırlanıyor · başlangıç segmentleri bekleniyor");
    video.pause();
    if (!previousHlsRef.current) {
      // Eski progresif kaynağı temizle. Donmuş-kare geçişinde (önceki hls
      // stash'li, MSE hâlâ bağlı) load() ÇAĞRILMAZ — çağrılırsa element
      // sıfırlanır ve son kare siyaha düşer (uzun seek'teki siyah ekranın
      // gerçek sebebi buydu).
      video.removeAttribute("src");
      video.load();
    }

    void (async () => {
      try {
        const Hls = await loadHlsConstructor();
        if (cancelled) return;
        if (!Hls?.isSupported?.()) {
          activateFallback("HEVC MediaSource desteklenmedi; güvenli MP4 yedek moda geçildi.");
          return;
        }

        const start = requestedStart;
        const audioStreamIndexFromUrl = readNumericUrlParam(currentSrc, "audioStreamIndex");
        // Anlık hls dil takası URL'i değiştirmez; sonraki seek/kurulumda aktif
        // dil ref'ten okunur ki yeni oturum doğru dille default açılsın.
        const audioStreamIndex = activeAudioStreamIndexRef.current !== null && activeAudioStreamIndexRef.current > 0
          ? activeAudioStreamIndexRef.current
          : audioStreamIndexFromUrl > 0
            ? audioStreamIndexFromUrl
            : null;

        const response = await fetch(
          `/api/real-debrid/segment-playback/${encodeURIComponent(realDebridSessionId)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            cache: "no-store",
            body: JSON.stringify({
              start,
              audioStreamIndex,
              operationKind: operation.kind
            })
          }
        );
        const payload = await response.json().catch(() => null);
        if (!response.ok || !payload?.playlistUrl || !payload?.playbackId) {
          throw new Error(payload?.detail || payload?.error || "Segmentli oynatma hazırlanamadı.");
        }
        if (cancelled) {
          stopRemotePlayback(String(payload.playbackId));
          return;
        }

        localPlaybackId = String(payload.playbackId);
        segmentPlaybackIdRef.current = localPlaybackId;
        const serverRequestedTarget = Math.max(0, Number(payload.requestedTarget ?? payload.start ?? 0) || 0);
        const keyframeStart = Math.max(0, Number(payload.keyframeStart || 0) || 0);
        const playbackOffset = Math.max(0, Number(payload.playbackOffset || 0) || 0);
        const firstVideoPts = Number.isFinite(Number(payload.firstVideoPts))
          ? Number(payload.firstVideoPts)
          : 0;
        const timelineOffset = Number.isFinite(Number(payload.timelineOffset))
          ? Number(payload.timelineOffset)
          : keyframeStart - firstVideoPts;
        const localTarget = Number.isFinite(Number(payload.localTarget))
          ? Math.max(0, Number(payload.localTarget))
          : Math.max(0, requestedStart - timelineOffset);
        const resolvedAbsoluteTarget = timelineOffset + localTarget;

        if (Math.abs(serverRequestedTarget - operation.targetTime) > 0.25) {
          throw new Error(`Sunucu seek hedefi değişti (${serverRequestedTarget.toFixed(3)} / ${operation.targetTime.toFixed(3)} sn).`);
        }
        // Sunucu uzun GOP yüzünden hedefi ileri keyframe'e yapıştırdıysa bunu
        // kabul et: hedef zamanı çözülen kareye taşı (reddetmek yerine).
        if (Number.isFinite(Number(payload.snappedFrom)) && resolvedAbsoluteTarget >= operation.targetTime - 0.25) {
          operation.targetTime = resolvedAbsoluteTarget;
          setBufferWarmStatus(
            `İleri sarma en yakın keyframe'e hizalandı · +${(resolvedAbsoluteTarget - Number(payload.snappedFrom)).toFixed(1)} sn`
          );
        }
        if (Math.abs(resolvedAbsoluteTarget - operation.targetTime) > 0.75) {
          throw new Error(`CMAF zaman tabanı hedefle eşleşmedi (${resolvedAbsoluteTarget.toFixed(3)} / ${operation.targetTime.toFixed(3)} sn).`);
        }

        operation.localTarget = localTarget;
        operation.timelineOffset = timelineOffset;
        operation.correctionAttempts = 0;
        transcodeOffsetRef.current = timelineOffset;
        setTranscodeOffset(timelineOffset);
        setCmafPrepareMs(Math.max(0, Number(payload.prepareMs || 0) || 0));
        setCmafAvDeltaMs(Number.isFinite(Number(payload.avStartDeltaMs))
          ? Number(payload.avStartDeltaMs)
          : null);
        cmafAudioVariantsRef.current = Array.isArray(payload.audioVariants)
          ? payload.audioVariants
              .filter((item: { hlsIndex?: number; streamIndex?: number }) =>
                Number.isFinite(Number(item?.hlsIndex)) && Number.isFinite(Number(item?.streamIndex)))
              .map((item: { hlsIndex?: number; streamIndex?: number }) => ({
                hlsIndex: Number(item.hlsIndex),
                streamIndex: Number(item.streamIndex)
              }))
          : [];
        setBufferWarmStatus(
          `${start > 0.5 ? "Hızlı CMAF seek hazır" : "CMAF hazır"} · ${Number(payload.readySegments || 0)} segment / ${Number(payload.readySeconds || 0).toFixed(1)} sn${start > 0.5 ? ` · ${playbackOffset.toFixed(1)} sn keyframe hizalama` : ""}`
        );

        // Donmuş kare buraya kadar taşındı: yeni oturum hazır, eskiyi şimdi sök.
        previousHlsRef.current?.destroy();
        previousHlsRef.current = null;

        localHls = new Hls({
          enableWorker: true,
          lowLatencyMode: false,
          startPosition: 0,
          startFragPrefetch: true,
          // 24 sn'lik sunucu canlı-uç avansını gerçekten tamponlayabilsin
          // (+10 native kalır); 45 sn geri tampon -10/-30'u restart'sız yapar.
          maxBufferLength: 30,
          maxMaxBufferLength: 48,
          backBufferLength: 45,
          maxBufferSize: 512 * 1024 * 1024,
          // 2 sn'lik segmentlerle zaman-eşdeğer: 12×2=24 sn senkron, 24×2=48 sn
          // azami gecikme (4 sn'lik düzendeki 6/12 ile aynı pencereler).
          liveSyncDurationCount: 12,
          liveMaxLatencyDurationCount: 24,
          manifestLoadingTimeOut: 15_000,
          fragLoadingTimeOut: 20_000,
          fragLoadingMaxRetry: 4,
          fragLoadingRetryDelay: 400,
          fragLoadingMaxRetryTimeout: 5_000
        });
        hlsRef.current = localHls;
        let networkRecoveryCount = 0;
        let mediaRecoveryCount = 0;

        localHls.on(Hls.Events.ERROR, (_eventName: string, data: { fatal?: boolean; details?: string; type?: string }) => {
          if (!data?.fatal || cancelled) return;
          const details = String(data.details || "bilinmiyor");
          const type = String(data.type || "");
          const isNetworkFailure = type.includes("network")
            || /fragLoad|manifestLoad|levelLoad|keyLoad/i.test(details);
          const isMediaFailure = type.includes("media")
            || /buffer|append|media/i.test(details);

          if (isNetworkFailure && networkRecoveryCount < 3) {
            networkRecoveryCount += 1;
            setBufferWarmStatus(`CMAF parçası yeniden isteniyor · ${networkRecoveryCount}/3 (${details})`);
            window.setTimeout(() => {
              if (!cancelled) localHls?.startLoad();
            }, 500 * networkRecoveryCount);
            return;
          }

          if (isMediaFailure && mediaRecoveryCount < 2) {
            mediaRecoveryCount += 1;
            setBufferWarmStatus(`CMAF medya akışı kurtarılıyor · ${mediaRecoveryCount}/2 (${details})`);
            localHls?.recoverMediaError();
            return;
          }

          activateFallback(`CMAF oynatma hatası (${details}); MP4 yedek moda geçildi.`);
        });
        localHls.on(Hls.Events.MEDIA_ATTACHED, () => {
          if (!cancelled) localHls?.loadSource(String(payload.playlistUrl));
        });
        // Emniyet kemeri: master'daki default dil ne olursa olsun, aktif dil
        // ref'iyle eşleşen ses rendition'ı seçilir (ayrık ses düzeni).
        localHls.on(Hls.Events.AUDIO_TRACKS_UPDATED, () => {
          if (cancelled || !localHls) return;
          const desiredStreamIndex = activeAudioStreamIndexRef.current;
          if (desiredStreamIndex === null) return;
          const variant = cmafAudioVariantsRef.current.find((item) => item.streamIndex === desiredStreamIndex);
          if (variant && localHls.audioTracks.length > variant.hlsIndex && localHls.audioTrack !== variant.hlsIndex) {
            localHls.audioTrack = variant.hlsIndex;
          }
        });
        let resumePreparationStarted = false;
        let resumePreparationFinished = false;
        const preparePlaybackResume = () => {
          if (cancelled || resumePreparationStarted || resumePreparationFinished) return;
          const activeOperation = pendingCmafOperationRef.current;
          if (activeOperation && activeOperation.id !== operation.id) return;
          resumePreparationStarted = true;

          void (async () => {
            localHls?.startLoad(0);
            const availability = await waitForCmafSeekTarget(video, localTarget, 16_000);
            if (cancelled) return;
            const stillActive = pendingCmafOperationRef.current;
            if (stillActive && stillActive.id !== operation.id) return;
            if (!availability.ready && localTarget > 0.25) {
              throw new Error(`Hedef CMAF zamanı buffer'a gelmedi (${localTarget.toFixed(3)} sn).`);
            }

            let seekResult = await seekMediaElementPrecisely(video, localTarget, 4_000);
            let actualDisplayTime = timelineOffset + seekResult.actual;
            let attempts = 0;
            while (Math.abs(actualDisplayTime - operation.targetTime) > 0.85 && attempts < 2) {
              attempts += 1;
              operation.correctionAttempts = attempts;
              seekResult = await seekMediaElementPrecisely(video, localTarget, 3_000);
              actualDisplayTime = timelineOffset + seekResult.actual;
            }

            if (Math.abs(actualDisplayTime - operation.targetTime) > 1.0) {
              throw new Error(`Seek doğrulaması başarısız: hedef ${operation.targetTime.toFixed(3)} sn, gerçek ${actualDisplayTime.toFixed(3)} sn.`);
            }

            resumePreparationFinished = true;
            syncCurrentTime(actualDisplayTime);
            setBufferWarmStatus(
              `CMAF hedefi doğrulandı · ${actualDisplayTime.toFixed(1)} sn · ${availability.elapsedMs.toFixed(0)} ms buffer`
            );
            resumeAfterSourceChange(video, operation.id);
          })().catch((error) => {
            resumePreparationStarted = false;
            activateFallback(error instanceof Error
              ? `CMAF hedef doğrulama hatası: ${error.message}`
              : "CMAF hedef doğrulama hatası.");
          });
        };

        localHls.on(Hls.Events.MANIFEST_PARSED, () => {
          if (cancelled) return;
          updateSegmentPlaybackMode("active");
          recoveryAttemptRef.current = { count: 0, windowStartedAt: 0 };
          setPlaybackError("");
          setStartupBuffering(false);
          setIsLoading(true);
          setBufferWarmStatus(
            `CMAF segmentli kayıpsız oynatma hazır · ${Number(payload.readySeconds || 0).toFixed(1)} sn${playbackOffset > 0.05 ? ` · hedef ofset ${playbackOffset.toFixed(1)} sn` : ""}`
          );
          preparePlaybackResume();
        });
        localHls.on(Hls.Events.FRAG_BUFFERED, () => {
          if (!cancelled && sourceChangePendingRef.current) preparePlaybackResume();
        });
        localHls.attachMedia(video);
      } catch (error) {
        activateFallback(error instanceof Error
          ? `CMAF hazırlanamadı: ${error.message} · MP4 yedek moda geçildi.`
          : "CMAF hazırlanamadı; MP4 yedek moda geçildi.");
      }
    })();

    return () => {
      cancelled = true;
      // Aynı oturum içi geçişte (seek / dil / kurtarma) eski hls hemen
      // YIKILMAZ: son kare ekranda donuk kalır, yeni oturum hazır olunca
      // takas edilir — 7-10 sn'lik siyah ekranın ilacı. Oynatıcı kapanışında
      // (bekleyen işlem yok) normal tam söküm yapılır.
      const deferTeardown = Boolean(pendingCmafOperationRef.current) && Boolean(localHls);
      if (deferTeardown) {
        localHls?.stopLoad();
        previousHlsRef.current?.destroy();
        previousHlsRef.current = localHls;
        videoRef.current?.pause();
      } else {
        localHls?.destroy();
      }
      if (hlsRef.current === localHls) hlsRef.current = null;
      stopRemotePlayback(localPlaybackId);
      if (segmentPlaybackIdRef.current === localPlaybackId) segmentPlaybackIdRef.current = "";
    };
  // CMAF yalnızca medya probe'u H.264/AVC doğruladığında devreye girer. HEVC
  // masaüstünde native fragmented-MP4 yolunda kalır ve tek bağlantı korunur.
  }, [
    currentSrc,
    isUsingTranscodedAudio,
    realDebridSessionId,
    shouldUseCmafPlayback
  ]);

  useEffect(() => {
    if (realDebridSessionId) return;
    if (!startupBuffering || isUsingTranscodedAudio || isUsingSegmentPlayback) return;
    const timer = window.setTimeout(() => {
      setStartupBuffering(false);
      setBufferWarmStatus("Ön buffer bekleme sınırı doldu; kayıpsız akış başlatılıyor.");
      sourceChangePendingRef.current = false;
    }, 40_000);
    return () => window.clearTimeout(timer);
  }, [isUsingSegmentPlayback, isUsingTranscodedAudio, startupBuffering]);

  useEffect(() => {
    if (!realDebridSessionId) {
      setStartupBuffering(false);
      return;
    }
    if (mediaInfoError) {
      // The CMAF endpoint performs its own authoritative probe. A diagnostics
      // probe failure must not unlock controls or interrupt a segment session
      // that is still preparing successfully.
      if (!isUsingTranscodedAudio && !isUsingSegmentPlayback) {
        setStartupBuffering(false);
      }
      return;
    }
    if (
      realDebridSessionId
      || !mediaInfo
      || !startupBuffering
      || isUsingSegmentPlayback
      || isUsingTranscodedAudio
      || playbackCompatibility.status !== "direct"
    ) return;

    const bitRate = Number(mediaInfo.media.video?.bitRate || mediaInfo.media.format.bitRate || 0) || 0;
    const key = `${realDebridSessionId}:${bitRate}`;
    if (initialBufferKeyRef.current === key) return;
    initialBufferKeyRef.current = key;

    if (bitRate > 0 && bitRate < 15_000_000) {
      setStartupBuffering(false);
      setBufferWarmStatus("");
      return;
    }

    let cancelled = false;
    const video = videoRef.current;
    sourceChangePendingRef.current = true;
    video?.pause();
    setIsLoading(true);

    const maxWaitMs = playbackBufferTargetSeconds >= 90
      ? 30_000
      : playbackBufferTargetSeconds >= 60
        ? 25_000
        : 18_000;

    void (async () => {
      try {
        await requestServerPrebuffer("startup", playbackBufferTargetSeconds, maxWaitMs);
        if (cancelled) return;

        if (video) {
          setBufferWarmStatus(`Tarayıcı buffer hazırlanıyor · hedef ${nativeBufferGoalSeconds} sn`);
          const result = await waitForNativeBufferAhead(
            video,
            nativeBufferGoalSeconds,
            playbackBitRate >= 75_000_000 ? 38_000 : 28_000
          );
          if (cancelled) return;
          setBufferAhead(result.ahead);
          setBufferWarmStatus(result.reached
            ? `Kayıpsız oynatma hazır · ${result.ahead.toFixed(1)} sn tarayıcı buffer`
            : `Tarayıcı ${result.ahead.toFixed(1)} sn buffer hazırladı; disk buffer arka planda büyüyor.`);
        }
      } catch (error) {
        if (!cancelled) {
          setBufferWarmStatus(error instanceof Error
            ? `Ön buffer tamamlanamadı: ${error.message}`
            : "Ön buffer tamamlanamadı; kayıpsız akış devam edecek.");
        }
      } finally {
        if (cancelled) return;
        sourceChangePendingRef.current = false;
        setStartupBuffering(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    mediaInfo,
    mediaInfoError,
    isUsingSegmentPlayback,
    isUsingTranscodedAudio,
    nativeBufferGoalSeconds,
    playbackBitRate,
    playbackBufferTargetSeconds,
    playbackCompatibility.status,
    realDebridSessionId,
    requestServerPrebuffer,
    startupBuffering
  ]);

  useEffect(() => {
    if (!mediaInfo || compatibilityAppliedRef.current) return;
    if (playbackCompatibility.status === "unknown") return;
    compatibilityAppliedRef.current = true;

    if (playbackCompatibility.status === "unsupported") {
      setPlaybackError(playbackCompatibility.detail);
      setShowControls(true);
      return;
    }

    if (
      playbackCompatibility.status === "remux"
      && audioTranscodeBaseSrc
      && !isUsingTranscodedAudio
    ) {
      const video = videoRef.current;
      const resumeTime = Math.max(0, currentTimeRef.current);
      const shouldResume = !video?.paused || playbackIntentRef.current;
      beginCmafOperation(resumeTime > 0.5 ? "recovery" : "startup", resumeTime, shouldResume);
      setIsLoading(true);
      setAudioStatus("Kayıpsız kapsayıcı uyumluluk modu hazırlanıyor...");
      const remuxSource = activeAudioStreamIndex === null
        ? audioTranscodeBaseSrc
        : withAudioStreamParam(audioTranscodeBaseSrc, activeAudioStreamIndex);
      setCurrentSrc(withStartParam(remuxSource, resumeTime));
    }
  }, [
    activeAudioStreamIndex,
    audioTranscodeBaseSrc,
    isUsingTranscodedAudio,
    mediaInfo,
    playbackCompatibility.detail,
    playbackCompatibility.status
  ]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const updatePlaybackTelemetry = () => {
      const nativeTime = Math.max(0, video.currentTime || 0);
      let ahead = 0;
      let behind = 0;
      for (let index = 0; index < video.buffered.length; index += 1) {
        const start = video.buffered.start(index);
        const end = video.buffered.end(index);
        if (nativeTime >= start - 0.1 && nativeTime <= end + 0.1) {
          ahead = Math.max(0, end - nativeTime);
          behind = Math.max(0, nativeTime - start);
          break;
        }
      }
      setBufferAhead(ahead);
      setBufferBehind(behind);

      const quality = video.getVideoPlaybackQuality?.();
      if (quality) {
        const nextDroppedFrames = Number(quality.droppedVideoFrames || 0);
        const nextTotalFrames = Number(quality.totalVideoFrames || 0);
        setDroppedFrames(nextDroppedFrames);
        setTotalFrames(nextTotalFrames);
        if (nextTotalFrames > 0) setRuntimePlaybackConfirmed(true);
      }
    };

    updatePlaybackTelemetry();
    const timer = window.setInterval(updatePlaybackTelemetry, 1000);
    return () => window.clearInterval(timer);
  }, [currentSrc]);

  useEffect(() => {
    if (!realDebridSessionId) return;
    let cancelled = false;

    const loadStatus = () => {
      fetch(`/api/real-debrid/status/${encodeURIComponent(realDebridSessionId)}`, {
        cache: "no-store"
      })
        .then((response) => (response.ok ? response.json() : null))
        .then((payload: SessionStatusResponse | null) => {
          if (cancelled || !payload) return;
          setSessionStatus(payload);
          const measuredMbps = Number(payload.stats?.lastPrefetchMbps || payload.stats?.averageNetworkMbps || payload.stats?.lastNetworkMbps || 0) || 0;
          if (measuredMbps > 0) setNetworkDownlinkMbps(measuredMbps);
          const warmedSeconds = Number(payload.stats?.lastPrefetchSeconds || 0) || 0;
          if (warmedSeconds > 0) setServerBufferedSeconds(warmedSeconds);
        })
        .catch(() => undefined);
    };

    loadStatus();
    const timer = window.setInterval(loadStatus, playbackInfoOpen ? 1500 : 4000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [playbackInfoOpen, realDebridSessionId]);

  useEffect(() => {
    setAiSubtitleCandidate(null);

    if (!AI_SUBTITLE_PLAYER_ENABLED) return;

    if (source.aiSubtitleCandidate) {
      setAiSubtitleCandidate(toAiCachedSubtitleTrack(source.aiSubtitleCandidate));
      return;
    }

    if (!source.seasonNumber || !source.episodeNumber) return;

    const controller = new AbortController();
    const lookupTitle = source.originalTitle || source.title;

    getAiSubtitlePlayerCandidate({
      title: lookupTitle,
      season: source.seasonNumber,
      episode: source.episodeNumber,
      language: "tr",
      signal: controller.signal
    })
      .then((candidate) => {
        if (!controller.signal.aborted) {
          setAiSubtitleCandidate(candidate ? toAiCachedSubtitleTrack(candidate) : null);
        }
      })
      .catch(() => undefined);

    return () => controller.abort();
  }, [
    source.aiSubtitleCandidate,
    source.episodeNumber,
    source.originalTitle,
    source.seasonNumber,
    source.title
  ]);

  useEffect(() => {
    if (!AI_SUBTITLE_PLAYER_ENABLED || !aiSubtitleCandidate || autoSubtitleLoadedRef.current) return;
    if (isSubtitleTracksLoading) return;

    const hasCachedTurkishTrack = cachedSubtitleTracks.some((track) => (
      track.source !== "ai" && isTurkishSubtitleTrack(track)
    ));
    const hasEmbeddedTurkishTrack = embeddedSubtitleTracks.some((track) => (
      track.supported && isTurkishSubtitleTrack(track)
    ));

    if (hasCachedTurkishTrack || hasEmbeddedTurkishTrack) return;

    void loadCachedSubtitleTrack(aiSubtitleCandidate, { auto: true, closeMenu: false });
  }, [
    aiSubtitleCandidate,
    cachedSubtitleTracks,
    embeddedSubtitleTracks,
    isSubtitleTracksLoading
  ]);

  useEffect(() => {
    if ((source.host || "").toLowerCase() !== "comet" || !currentSrc) return;

    let cancelled = false;
    const timer = window.setTimeout(() => {
      fetch(currentSrc, {
        headers: { Range: "bytes=0-2048" },
        cache: "no-store"
      })
        .then(async (response) => {
          const contentType = response.headers.get("content-type") || "";
          if (response.ok && !/text\/|html|json|xml/i.test(contentType)) return;

          const message = (await response.text().catch(() => "")).trim();
          if (!cancelled) {
            setPlaybackError(
              message ||
              "Comet bu kaynağı başlatamadı. Başka bir kaynak seçmen gerekiyor."
            );
          }
        })
        .catch(() => {
          if (!cancelled) {
            setPlaybackError("Comet kaynağı kontrol edilemedi. Başka bir kaynak seçmeyi dene.");
          }
        });
    }, 120);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [currentSrc, source.host]);

  useEffect(() => {
    setCachedSubtitleTracks([]);
    const hasMetadata = Boolean(
      subtitleCatalogMeta.mediaKey
      || subtitleCatalogMeta.tmdbId
      || subtitleCatalogMeta.title
      || subtitleCatalogMeta.filename
    );

    if (!hasMetadata) return;

    const controller = new AbortController();
    setIsSubtitleTracksLoading(true);

    fetch("/api/subtitles/catalog", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify(subtitleCatalogMeta)
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((payload) => {
        if (controller.signal.aborted) return;
        const tracks = Array.isArray(payload?.cachedTracks) ? payload.cachedTracks : [];
        setCachedSubtitleTracks(tracks);
        if (tracks.some(isLocalAiSubtitleTrack)) {
          setSubtitleStatus("");
        }

        const turkishTrack = tracks.find((track) => !isLocalAiSubtitleTrack(track) && isTurkishSubtitleTrack(track));
        if (turkishTrack && !autoSubtitleLoadedRef.current) {
          void loadCachedSubtitleTrack(turkishTrack, { auto: true, closeMenu: false });
          return;
        }

        const hasEnglishTrack = tracks.some(isEnglishSubtitleTrack);
        const shouldUseLocalAiFallback = AI_SUBTITLE_PLAYER_ENABLED
          && Boolean(source.seasonNumber && source.episodeNumber);

        if (
          !turkishTrack
          && !autoSubtitleLoadedRef.current
          && !shouldUseLocalAiFallback
          && (payload?.aiProvider?.configured || hasEnglishTrack)
        ) {
          void requestAiTurkishSubtitle();
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (!controller.signal.aborted) setIsSubtitleTracksLoading(false);
      });

    return () => controller.abort();
  }, [source.episodeNumber, source.seasonNumber, subtitleCatalogMeta]);

  useEffect(() => {
    setEmbeddedSubtitleTracks([]);
    setSubtitleStatus("");
    // The embedded-track endpoint probes the whole remote container. Let the
    // actual video request win the cold-start connection, then populate the
    // subtitle picker in the background.
    if (!realDebridSessionId || !runtimePlaybackConfirmed) return;

    const controller = new AbortController();
    setIsSubtitleTracksLoading(true);

    fetch(`/api/real-debrid/subtitles/${encodeURIComponent(realDebridSessionId)}`, {
      signal: controller.signal
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((payload) => {
        const tracks = Array.isArray(payload?.tracks) ? payload.tracks : [];
        setEmbeddedSubtitleTracks(tracks);

        const turkishTrack = tracks.find((track) => track.supported && isTurkishSubtitleTrack(track));
        if (turkishTrack && !autoSubtitleLoadedRef.current) {
          void loadEmbeddedSubtitleTrack(turkishTrack, { auto: true, closeMenu: false });
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (!controller.signal.aborted) setIsSubtitleTracksLoading(false);
      });

    return () => controller.abort();
  }, [realDebridSessionId, runtimePlaybackConfirmed]);

  useEffect(() => {
    setEmbeddedAudioTracks([]);
    setActiveAudioStreamIndex(null);
    setAudioStatus("");
    // Audio enumeration performs the same expensive container probe. The
    // default 0:a:0 stream is already selected by the remux route, so this can
    // safely wait until playback has produced a real frame.
    if (!realDebridSessionId || !runtimePlaybackConfirmed) return;

    const controller = new AbortController();
    setIsAudioTracksLoading(true);

    fetch(`/api/real-debrid/audio-tracks/${encodeURIComponent(realDebridSessionId)}`, {
      signal: controller.signal
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((payload) => {
        if (controller.signal.aborted) return;
        const tracks = Array.isArray(payload?.tracks) ? payload.tracks : [];
        setEmbeddedAudioTracks(tracks);
        const defaultTrack = tracks.find((track) => track.isDefault) || tracks[0] || null;
        setActiveAudioStreamIndex(defaultTrack?.streamIndex ?? null);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setAudioStatus("Kaynak içindeki ses parçaları okunamadı.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsAudioTracksLoading(false);
      });

    return () => controller.abort();
  }, [realDebridSessionId, runtimePlaybackConfirmed]);

  useEffect(() => {
    if (knownDuration) {
      setIsDurationProbing(false);
      return;
    }

    const sessionId = getRealDebridSessionId(source.src) || getRealDebridSessionId(currentSrc);
    if (!sessionId || !runtimePlaybackConfirmed) {
      setIsDurationProbing(false);
      return;
    }

    const controller = new AbortController();
    setIsDurationProbing(true);

    fetch(`/api/real-debrid/duration/${encodeURIComponent(sessionId)}`, {
      signal: controller.signal
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((payload) => {
        const nextDuration = Number(payload?.durationSeconds || 0);
        if (isKnownDuration(nextDuration)) {
          setProbedDuration(nextDuration);
          setDuration(nextDuration);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (!controller.signal.aborted) setIsDurationProbing(false);
      });

    return () => controller.abort();
  }, [currentSrc, knownDuration, runtimePlaybackConfirmed, source.src]);

  useEffect(() => {
    const onFullscreenChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      const target = event.target;
      if (
        (key === " " || key === "enter")
        && target instanceof HTMLElement
        && target.closest('[data-sali-skip-intro="true"]')
      ) return;
      if (
        key === "s"
        && (
          event.ctrlKey || event.metaKey || event.altKey
          || subtitleMenuOpen || audioMenuOpen || settingsMenuOpen || playbackInfoOpen
          || (target instanceof HTMLElement && (
            target.isContentEditable || target.closest("input, textarea, select, [contenteditable='true']")
          ))
        )
      ) return;
      const isRangeInput = target instanceof HTMLInputElement && target.type === "range";
      if (
        isRangeInput
        && [" ", "enter", "arrowleft", "arrowright", "home", "end", "pageup", "pagedown"].includes(key)
      ) {
        return;
      }

      const handled = [" ", "enter", "escape", "arrowleft", "arrowright", "arrowup", "arrowdown", "f", "m", "a", "c", "i", "[", "]", ",", ".", "s"];
      if (!handled.includes(key)) return;

      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();

      if (key === "escape") {
        if (subtitleMenuOpen || audioMenuOpen || settingsMenuOpen || playbackInfoOpen) {
          setSubtitleMenuOpen(false);
          setAudioMenuOpen(false);
          setSettingsMenuOpen(false);
          setPlaybackInfoOpen(false);
          return;
        }
        onClose();
        return;
      }

      if (key === " " || key === "enter") togglePlay();
      if (key === "arrowleft") seekBy(-10);
      if (key === "arrowright") seekBy(10);
      if (key === "arrowup") setVideoVolume(volume + 0.08);
      if (key === "arrowdown") setVideoVolume(volume - 0.08);
      if (key === "m") toggleMute();
      if (key === "f") toggleFullscreen();
      if (key === "[" || key === ",") adjustSubtitleOffset(-0.25);
      if (key === "]" || key === ".") adjustSubtitleOffset(0.25);
      if (key === "s") syncVisibleSubtitleToNow();
      if (key === "a") {
        setSubtitleMenuOpen(false);
        setSettingsMenuOpen(false);
        setPlaybackInfoOpen(false);
        setAudioMenuOpen((isOpen) => !isOpen);
      }
      if (key === "c") {
        setAudioMenuOpen(false);
        setSettingsMenuOpen(false);
        setPlaybackInfoOpen(false);
        setSubtitleMenuOpen((isOpen) => !isOpen);
      }
      if (key === "i") {
        setAudioMenuOpen(false);
        setSubtitleMenuOpen(false);
        setSettingsMenuOpen(false);
        setPlaybackInfoOpen((isOpen) => !isOpen);
      }
    };

    window.addEventListener("keydown", handleKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", handleKeyDown, { capture: true });
  }, [
    currentTime,
    audioMenuOpen,
    isUsingTranscodedAudio,
    knownDuration,
    onClose,
    settingsMenuOpen,
    playbackInfoOpen,
    source.transcodeAudioSrc,
    subtitleMenuOpen,
    trustNativeDuration,
    volume,
    activeSubtitleTrack,
    subtitleOffset
  ]);

  useEffect(() => () => {
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    if (seekFeedbackTimerRef.current) window.clearTimeout(seekFeedbackTimerRef.current);
    if (previewThumbTimerRef.current) window.clearTimeout(previewThumbTimerRef.current);
    if (stallRecoveryTimerRef.current) window.clearTimeout(stallRecoveryTimerRef.current);
    if (autoResumeTimerRef.current) window.clearTimeout(autoResumeTimerRef.current);
  }, []);

  const displayDuration = getDisplayDuration(duration, currentTime);
  const hasDuration = isKnownDuration(displayDuration);
  const uiCurrentTime = timelinePreview ?? currentTime;
  const progress = hasDuration ? Math.min(100, Math.max(0, (uiCurrentTime / displayDuration) * 100)) : 0;
  const timelineMax = hasDuration ? displayDuration : 1;
  const timelineValue = hasDuration ? Math.min(uiCurrentTime, displayDuration) : 0;
  const hoverPreviewTime = timelinePreview ?? timelineHover?.time ?? null;
  const hoverPreviewPercent = timelinePreview !== null
    ? (Math.min(timelinePreview, timelineMax) / timelineMax) * 100
    : timelineHover?.percent ?? 0;
  const hoverPreviewBucket = hoverPreviewTime === null
    ? null
    : Math.floor(Math.max(0, hoverPreviewTime) / 10) * 10;
  const episodeIntro = introContextKey && episodeIntroState?.contextKey === introContextKey
    ? episodeIntroState.result?.intro || null
    : null;
  // source.runtimeSeconds can be a series/catalog estimate. Only the existing
  // exact media probe may validate an intro against this episode's duration.
  const introDuration = mediaInfo?.media?.format?.durationSeconds || probedDuration;
  const showIntroSkip = Boolean(
    isEpisodeIntroVisible(episodeIntro, currentTime, introDuration)
    && !subtitleMenuOpen && !audioMenuOpen && !settingsMenuOpen && !playbackInfoOpen
  );
  const handleSkipIntro = () => {
    if (!showIntroSkip || !episodeIntro) return;
    setSeekFeedback("İntro atlandı");
    if (seekFeedbackTimerRef.current) window.clearTimeout(seekFeedbackTimerRef.current);
    seekFeedbackTimerRef.current = window.setTimeout(() => setSeekFeedback(""), 900);
    performSeek(episodeIntro.end);
  };
  const updateTimelineHoverAtClientX = (target: HTMLInputElement, clientX: number) => {
    if (!hasDuration) return;
    const bounds = target.getBoundingClientRect();
    if (bounds.width <= 0) return;
    const ratio = Math.min(1, Math.max(0, (clientX - bounds.left) / bounds.width));
    const time = ratio * timelineMax;
    setTimelineHover((current) => (
      current
      && Math.abs(current.time - time) < 0.08
      && Math.abs(current.percent - ratio * 100) < 0.04
        ? current
        : { time, percent: ratio * 100 }
    ));
    schedulePreviewThumb(time);
  };
  const handleTimelinePointerMove = (event: React.PointerEvent<HTMLInputElement>) => {
    if (event.pointerType !== "mouse") return;
    updateTimelineHoverAtClientX(event.currentTarget, event.clientX);
  };
  const handleTimelineMouseMove = (event: React.MouseEvent<HTMLInputElement>) => {
    updateTimelineHoverAtClientX(event.currentTarget, event.clientX);
  };
  const handleTimelinePointerLeave = () => {
    if (timelinePreviewRef.current !== null) return;
    if (previewThumbTimerRef.current) window.clearTimeout(previewThumbTimerRef.current);
    setTimelineHover(null);
    setPreviewThumb(null);
    setPreviewThumbLoaded(false);
  };
  const rightTimeLabel = hasDuration
    ? `${formatRemaining(displayDuration, uiCurrentTime)} / ${formatTime(displayDuration)}`
    : isDurationProbing
      ? "Süre hesaplanıyor"
      : "Süre bilinmiyor";
  const displayTitle = source.title || source.filename || "Sali Cinema";
  const technicalLine = mediaInfo?.media.video
    ? [
        getResolutionLabel(mediaInfo.media.video),
        String(mediaInfo.media.video.codecName || "").toUpperCase(),
        mediaInfo.media.video.hdr?.label,
        formatFps(mediaInfo.media.video.frameRate || 0),
        formatMbps(mediaInfo.media.video.bitRate || mediaInfo.media.format.bitRate || 0)
      ].filter(Boolean).join("  /  ")
    : source.filename || sourceMeta;
  const cachedAiSubtitleTracks = cachedSubtitleTracks.filter(isLocalAiSubtitleTrack);
  const visibleAiSubtitleTrack = aiSubtitleCandidate || cachedAiSubtitleTracks[0] || null;
  const visibleCachedSubtitleTracks = cachedSubtitleTracks.filter((track) => (
    !isLocalAiSubtitleTrack(track)
  ));
  const uploadedSubtitleTracks = subtitleTracks.filter((track) => (
    !track.id.startsWith("embedded-") && !track.id.startsWith("cache-")
    && !track.id.startsWith("ai-player-")
    && !isLocalAiSubtitleTrack(track)
  ));
  const isVisibleAiSubtitleActive = Boolean(
    visibleAiSubtitleTrack
    && (
      activeSubtitleId === visibleAiSubtitleTrack.id
      || Boolean(activeSubtitleTrack && isLocalAiSubtitleTrack(activeSubtitleTrack))
    )
  );
  const activeAudioLabel = activeAudioTrack?.language
    || activeAudioTrack?.title
    || activeAudioTrack?.codecName
    || "Orijinal";
  const activeSubtitleLabel = activeSubtitleId === "off"
    ? "Kapalı"
    : activeSubtitleTrack?.label || "Aktif";
  const compactControlLabel = (value: string, fallback: string) => {
    const normalized = String(value || "").trim();
    if (!normalized) return fallback;
    return normalized.length > 17 ? `${normalized.slice(0, 15)}…` : normalized;
  };

  return (
    <motion.div
      ref={containerRef}
      data-sali-player="true"
      className="fixed inset-0 z-[1200] overflow-hidden bg-black text-white"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      onMouseMove={revealControls}
      onPointerMove={revealControls}
    >
      <video
        ref={videoRef}
        className="h-full w-full bg-black object-contain"
        src={isUsingSegmentPlayback ? undefined : currentSrc}
        autoPlay
        playsInline
        preload="auto"
        onClick={togglePlay}
      />

      <input
        ref={subtitleInputRef}
        type="file"
        accept=".srt,.vtt,.webvtt,.ass,.ssa,text/vtt,application/x-subrip,text/x-ssa,text/x-ass"
        className="hidden"
        onChange={handleSubtitleUpload}
      />

      <AnimatePresence>
        {activeSubtitleLines.length > 0 && (
          <motion.div
            className={`pointer-events-none absolute left-1/2 z-10 flex w-[min(92vw,76rem)] -translate-x-1/2 flex-col items-center gap-1 text-center transition-[bottom] duration-300 ${
              showControls ? "bottom-[10.5rem] md:bottom-[14.2rem]" : "bottom-[3.5rem] md:bottom-[4.5rem]"
            }`}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 10 }}
            transition={{ duration: 0.16 }}
            style={{ fontSize: `${1.62 * subtitleScale}rem` }}
          >
            {activeSubtitleLines.map((line, index) => (
              <div
                key={`${line}-${index}`}
                className="max-w-full rounded-md bg-black/72 px-3 py-1 font-black leading-tight text-white shadow-[0_2px_12px_rgba(0,0,0,0.86)] [text-shadow:0_2px_5px_rgba(0,0,0,0.95)]"
              >
                {line}
              </div>
            ))}
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showNextCard && (nextEpisodeInfo || (source.type === "movie" && nextMovieInfo)) && (
          <motion.button
            type="button"
            onClick={nextEpisodeInfo ? requestNextEpisode : requestNextMovie}
            className="absolute bottom-24 right-4 z-20 flex max-w-[min(88vw,26rem)] items-center gap-3 rounded-2xl border border-white/14 bg-black/88 px-5 py-3.5 text-left shadow-[0_18px_60px_rgba(0,0,0,0.7)] transition-colors hover:border-white/30 md:bottom-28 md:right-6"
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 10 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          >
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white text-black">
              <Play size={16} fill="currentColor" />
            </span>
            <span className="min-w-0">
              <span className="block text-[9px] font-black uppercase tracking-[0.24em] text-white/55">
                {nextEpisodeInfo ? "Sıradaki Bölüm" : "Sıradaki Film"}
              </span>
              <span className="block truncate text-sm font-black text-white">
                {nextEpisodeInfo
                  ? `${nextEpisodeInfo.code}${nextEpisodeInfo.title ? ` · ${nextEpisodeInfo.title}` : ""}`
                  : nextMovieInfo?.nextTitle || "Serinin sıradaki filmi"}
              </span>
            </span>
          </motion.button>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showIntroSkip && (
          <motion.button
            type="button"
            data-sali-skip-intro="true"
            aria-label="İntroyu atla"
            onClick={handleSkipIntro}
            className="absolute bottom-28 right-5 z-30 inline-flex items-center gap-3 rounded-xl border border-white/28 bg-black/82 px-5 py-3 text-sm font-black tracking-[0.02em] text-white shadow-[0_18px_60px_rgba(0,0,0,0.68)] backdrop-blur-xl transition-colors hover:border-white/60 hover:bg-white hover:text-black md:bottom-36 md:right-8 md:px-6"
            initial={{ opacity: 0, x: 18, scale: 0.97 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: 12, scale: 0.98 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          >
            <span>İntroyu Atla</span>
            <FastForward size={19} strokeWidth={2.6} />
          </motion.button>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showControls && (
          <>
            <motion.div
              className="pointer-events-none absolute inset-x-0 top-0 h-36 bg-gradient-to-b from-black/78 via-black/30 to-transparent"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
            />
            <motion.div
              className="pointer-events-none absolute inset-x-0 bottom-0 h-80 bg-gradient-to-t from-black via-black/84 to-transparent"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
            />

            <motion.div
              className="absolute left-3 right-3 top-3 flex items-center justify-between md:left-6 md:right-6 md:top-6"
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            >
              <button
                type="button"
                aria-label="Oynatıcıyı kapat"
                onClick={onClose}
                className="flex h-10 w-10 items-center justify-center rounded-full text-white/86 transition-colors hover:bg-white/10 hover:text-white"
              >
                <ChevronLeft size={34} strokeWidth={2.4} />
              </button>

              <div className="flex items-center gap-5 text-white/86">
                <input
                  aria-label="Ses"
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={isMuted ? 0 : volume}
                  onChange={(event) => setVideoVolume(Number(event.target.value))}
                  className="hidden h-1 w-36 accent-white md:block"
                />
                <button
                  type="button"
                  aria-label={isMuted || volume === 0 ? "Sesi aç" : "Sesi kapat"}
                  onClick={toggleMute}
                  className="flex h-9 w-9 items-center justify-center rounded-full transition-colors hover:bg-white/10"
                >
                  {isMuted || volume === 0 ? <VolumeX size={22} /> : <Volume2 size={22} />}
                </button>
                <button type="button" className="hidden h-9 w-9 items-center justify-center rounded-full transition-colors hover:bg-white/10 md:flex">
                  <Cast size={21} />
                </button>
                <button type="button" className="hidden h-9 w-9 items-center justify-center rounded-full transition-colors hover:bg-white/10 md:flex">
                  <Square size={19} />
                </button>
              </div>
            </motion.div>

            {(isLoading || !isPlaying) && (
              <motion.div
                className="absolute inset-0 hidden items-center justify-center md:flex"
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.97 }}
                transition={{ duration: 0.2 }}
              >
                <button
                  type="button"
                  aria-label={isPlaying ? "Duraklat" : "Oynat"}
                  onClick={togglePlay}
                  className="flex h-20 w-20 items-center justify-center rounded-full bg-white/12 text-white shadow-[0_18px_70px_rgba(0,0,0,0.7)] backdrop-blur-xl transition-colors hover:bg-white/18"
                >
                  {isLoading ? (
                    <Loader2 size={34} className="animate-spin" />
                  ) : isPlaying ? (
                    <Pause size={35} fill="currentColor" />
                  ) : (
                    <Play size={36} fill="currentColor" className="ml-1" />
                  )}
                </button>
              </motion.div>
            )}

            <motion.div
              className="pointer-events-none absolute inset-0 flex items-center justify-center md:hidden"
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.97 }}
              transition={{ duration: 0.18 }}
            >
              <div
                data-sali-mobile-seek-controls="true"
                className="pointer-events-auto flex items-center gap-[clamp(1.35rem,9vw,3.5rem)]"
              >
                <button
                  type="button"
                  aria-label="10 saniye geri al"
                  onClick={() => seekBy(-10)}
                  className="flex h-14 w-14 flex-col items-center justify-center rounded-full bg-black/52 text-white shadow-[0_12px_42px_rgba(0,0,0,0.55)] backdrop-blur-md active:scale-95"
                >
                  <Rewind size={24} />
                  <span className="-mt-1 text-[10px] font-black tabular-nums">10</span>
                </button>

                <button
                  type="button"
                  aria-label={isPlaying ? "Duraklat" : "Oynat"}
                  onClick={togglePlay}
                  className="flex h-[4.5rem] w-[4.5rem] items-center justify-center rounded-full bg-white text-black shadow-[0_0_34px_rgba(255,255,255,0.2),0_18px_54px_rgba(0,0,0,0.66)] active:scale-95"
                >
                  {isLoading ? (
                    <Loader2 size={31} className="animate-spin" />
                  ) : isPlaying ? (
                    <Pause size={31} fill="currentColor" />
                  ) : (
                    <Play size={32} fill="currentColor" className="ml-1" />
                  )}
                </button>

                <button
                  type="button"
                  aria-label="10 saniye ileri al"
                  onClick={() => seekBy(10)}
                  className="flex h-14 w-14 flex-col items-center justify-center rounded-full bg-black/52 text-white shadow-[0_12px_42px_rgba(0,0,0,0.55)] backdrop-blur-md active:scale-95"
                >
                  <FastForward size={24} />
                  <span className="-mt-1 text-[10px] font-black tabular-nums">10</span>
                </button>
              </div>
            </motion.div>

            <AnimatePresence>
              {seekFeedback && (
                <motion.div
                  aria-live="polite"
                  className="pointer-events-none absolute left-1/2 top-[27%] -translate-x-1/2 rounded-full border border-white/12 bg-black/68 px-4 py-2 text-sm font-black tabular-nums text-white shadow-2xl backdrop-blur-lg"
                  initial={{ opacity: 0, y: 8, scale: 0.92 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -6, scale: 0.94 }}
                >
                  {seekFeedback}
                </motion.div>
              )}
            </AnimatePresence>

            <motion.div
              className="projection-halo-shell absolute inset-0"
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, y: 14 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            >
              <div className="projection-halo-title mb-2 max-w-[58rem] md:mb-3">
                {source.year && (
                  <div className="mb-2 hidden text-sm font-bold text-white/66 md:block">
                    {source.year}
                  </div>
                )}
                <h2 className="truncate text-[clamp(1.25rem,5.4vw,2.65rem)] font-black leading-tight tracking-[-0.03em] text-white drop-shadow-[0_12px_32px_rgba(0,0,0,0.9)] md:text-[clamp(1.8rem,2.1vw,2.65rem)]">
                  {displayTitle}
                </h2>
                {technicalLine && (
                  <div className="mt-2 hidden max-w-5xl truncate text-sm font-semibold text-white/42 md:block">
                    {technicalLine}
                  </div>
                )}
              </div>

              {playbackError && (
                <div className="projection-halo-status projection-halo-status--error mb-3 inline-flex max-w-3xl rounded-md border border-red-400/20 bg-red-500/14 px-4 py-2 text-sm font-bold text-red-100/84">
                  {playbackError}
                </div>
              )}

              {bufferWarmStatus && (
                <div className="projection-halo-status projection-halo-status--buffer mb-3 inline-flex max-w-3xl items-center gap-2 rounded-md border border-sky-300/20 bg-sky-500/14 px-4 py-2 text-sm font-bold text-sky-100/88">
                  {(startupBuffering || isLoading) && <Loader2 size={15} className="shrink-0 animate-spin" />}
                  {bufferWarmStatus}
                </div>
              )}

              {source.audioCompatibility?.status === "unsupported" && (
                <div className="projection-halo-status projection-halo-status--audio mb-3 hidden max-w-4xl items-center gap-3 rounded-md border border-amber-300/20 bg-amber-500/14 px-4 py-2 text-sm font-bold text-amber-100/88 md:inline-flex">
                  <span>
                    {isUsingTranscodedAudio
                      ? "AAC ses modu aktif. İlk açılış biraz daha uzun sürebilir."
                      : source.audioCompatibility.reason || "Bu kaynak tarayıcıda desteklenmeyen ses codec içerebilir."}
                  </span>
                  {source.transcodeAudioSrc && (
                    <button
                      type="button"
                      onClick={() => {
                        playbackIntentRef.current = !videoRef.current?.paused || playbackIntentRef.current;
                        sourceChangePendingRef.current = true;
                        currentTimeRef.current = 0;
                        transcodeOffsetRef.current = 0;
                        setTranscodeOffset(0);
                        setCurrentTime(0);
                        if (isUsingTranscodedAudio) {
                          setActiveAudioStreamIndex(defaultAudioTrack?.streamIndex ?? null);
                          setCurrentSrc(source.src);
                        } else {
                          const nextAudioSrc = activeAudioStreamIndex === null
                            ? source.transcodeAudioSrc!
                            : withAudioStreamParam(source.transcodeAudioSrc!, activeAudioStreamIndex);
                          setCurrentSrc(nextAudioSrc);
                        }
                      }}
                      className="rounded-full bg-white px-3 py-1 text-[11px] font-black uppercase tracking-[0.12em] text-black"
                    >
                      {isUsingTranscodedAudio ? "Orijinal" : "AAC Sese Geç"}
                    </button>
                  )}
                </div>
              )}

              <div className="projection-halo-timeline relative mb-2 flex items-center gap-3 text-xs font-bold tabular-nums text-white/72">
                <svg
                  aria-hidden="true"
                  className="projection-halo-arc"
                  viewBox="0 0 1600 100"
                  preserveAspectRatio="none"
                >
                  <defs>
                    <filter id="projection-halo-glow" x="-10%" y="-100%" width="120%" height="300%">
                      <feGaussianBlur stdDeviation="3" result="blur" />
                      <feMerge>
                        <feMergeNode in="blur" />
                        <feMergeNode in="SourceGraphic" />
                      </feMerge>
                    </filter>
                  </defs>
                  <path
                    d="M 0 76 C 340 30, 1260 30, 1600 76"
                    pathLength="100"
                    className="projection-halo-arc-base"
                  />
                  <path
                    d="M 0 76 C 340 30, 1260 30, 1600 76"
                    pathLength="100"
                    className="projection-halo-arc-progress"
                    style={{ strokeDasharray: `${progress} ${100 - progress}` }}
                  />
                </svg>
                <span
                  aria-hidden="true"
                  className="projection-halo-thumb"
                  style={{
                    left: `${progress}%`,
                    top: `${76 - 138 * (progress / 100) * (1 - progress / 100)}%`
                  }}
                />
                {[18, 34, 50, 66, 82].map((marker) => (
                  <span
                    key={marker}
                    aria-hidden="true"
                    className="projection-halo-marker"
                    style={{
                      left: `${marker}%`,
                      top: `${76 - 138 * (marker / 100) * (1 - marker / 100)}%`
                    }}
                  />
                ))}
                {hoverPreviewTime !== null && hasDuration && (
                  <div
                    data-sali-timeline-preview="true"
                    className="projection-halo-preview pointer-events-none absolute bottom-full z-20 mb-3 -translate-x-1/2"
                    style={{ left: `${Math.min(93, Math.max(7, hoverPreviewPercent))}%` }}
                  >
                    <div className="projection-halo-preview-card relative aspect-video w-52 overflow-hidden rounded-xl border border-white/25 bg-[#090a0d] shadow-[0_18px_58px_rgba(0,0,0,0.82)] md:w-64">
                      {(!previewThumb || previewThumb.time !== hoverPreviewBucket || !previewThumbLoaded) && (
                        <div className="absolute inset-0 grid place-items-center bg-[radial-gradient(circle_at_50%_35%,rgba(255,255,255,0.10),transparent_58%)]">
                          <Loader2 size={22} className="animate-spin text-white/66" />
                        </div>
                      )}
                      {previewThumb && previewThumb.time === hoverPreviewBucket && (
                        <img
                          key={previewThumb.url}
                          src={previewThumb.url}
                          alt="Sahne önizlemesi"
                          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-150 ${
                            previewThumbLoaded ? "opacity-100" : "opacity-0"
                          }`}
                          draggable={false}
                          onLoad={() => setPreviewThumbLoaded(true)}
                          onError={() => setPreviewThumbLoaded(false)}
                        />
                      )}
                      <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-3 bg-gradient-to-t from-black/95 via-black/68 to-transparent px-3 pb-2 pt-7">
                        <span className="text-[9px] font-black uppercase tracking-[0.18em] text-white/70">
                          Sahne
                        </span>
                        <span className="text-[11px] font-black tabular-nums text-white">
                          {formatTime(hoverPreviewTime)} / {formatTime(displayDuration)}
                        </span>
                      </div>
                    </div>
                  </div>
                )}
                <input
                  aria-label="Oynatma konumu"
                  type="range"
                  min={0}
                  max={timelineMax}
                  step={0.1}
                  value={timelineValue}
                  disabled={!hasDuration}
                  onChange={(event) => {
                    if (!hasDuration) return;
                    previewTimelineSeek(Number(event.target.value));
                  }}
                  onPointerMove={handleTimelinePointerMove}
                  onMouseMove={handleTimelineMouseMove}
                  onPointerLeave={handleTimelinePointerLeave}
                  onMouseLeave={handleTimelinePointerLeave}
                  onPointerUp={commitTimelineSeek}
                  onPointerCancel={cancelTimelineSeek}
                  onTouchEnd={commitTimelineSeek}
                  onKeyUp={commitTimelineSeek}
                  onBlur={commitTimelineSeek}
                  className={`projection-halo-range h-3 flex-1 touch-none accent-white md:h-2 ${
                    hasDuration ? "cursor-pointer" : "cursor-default opacity-55"
                  }`}
                />
              </div>

              <div className="projection-halo-times mb-3 flex items-center justify-between text-xs font-bold tabular-nums text-white/65">
                <span>{formatTime(uiCurrentTime)}</span>
                <span>{rightTimeLabel}</span>
              </div>

              <AnimatePresence>
                {(subtitleMenuOpen || audioMenuOpen || settingsMenuOpen || playbackInfoOpen) && (
                  <motion.div
                    className="projection-halo-menu absolute bottom-28 right-0 max-h-[min(72vh,34rem)] w-[min(92vw,27rem)] overflow-y-auto rounded-[1.5rem] border border-white/12 bg-[#08090c]/92 p-4 text-white shadow-[0_28px_100px_rgba(0,0,0,0.78)] backdrop-blur-2xl"
                    initial={{ opacity: 0, y: 12, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 10, scale: 0.985 }}
                    transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                  >
                    {subtitleMenuOpen ? (
                      <div>
                        <div className="mb-3 flex items-center justify-between gap-3">
                          <div className="text-[11px] font-black uppercase tracking-[0.22em] text-white/54">
                            Altyazılar
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => subtitleInputRef.current?.click()}
                          className="projection-halo-upload mb-3 flex w-full items-center justify-between rounded-2xl border border-[#e7bf72]/35 bg-[linear-gradient(135deg,rgba(231,191,114,0.16),rgba(231,191,114,0.04))] px-4 py-3 text-left transition-colors hover:border-[#f1cf82]/70 hover:bg-[#e7bf72]/18"
                        >
                          <span className="flex min-w-0 items-center gap-3">
                            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-[#e7bf72]/35 bg-black/35 text-[#f1cf82]">
                              <Upload size={16} />
                            </span>
                            <span className="min-w-0">
                              <span className="block text-[11px] font-black uppercase tracking-[0.15em] text-white">
                                Dışarıdan Altyazı Ekle
                              </span>
                              <span className="mt-1 block text-[9px] font-bold uppercase tracking-[0.12em] text-white/42">
                                SRT · VTT · ASS · SSA
                              </span>
                            </span>
                          </span>
                          <span className="text-lg font-light text-[#f1cf82]">+</span>
                        </button>

                        <div className="space-y-1">
                          <button
                            type="button"
                            onClick={() => setActiveSubtitleId("off")}
                            className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-sm font-bold text-white/74 transition-colors hover:bg-white/10"
                          >
                            Kapalı
                            {activeSubtitleId === "off" && <Check size={17} />}
                          </button>

                          {isSubtitleTracksLoading && (
                            <div className="rounded-xl px-3 py-2 text-sm font-bold text-white/42">
                              Kaynak içi altyazılar aranıyor...
                            </div>
                          )}

                          {visibleCachedSubtitleTracks.length > 0 && (
                            <div className="pt-2">
                              <div className="mb-1 px-3 text-[10px] font-black uppercase tracking-[0.18em] text-white/34">
                                Otomatik / Kayıtlı
                              </div>
                              {visibleCachedSubtitleTracks.map((track) => (
                                <button
                                  key={track.id}
                                  type="button"
                                  onClick={() => loadCachedSubtitleTrack(track)}
                                  className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm font-bold text-white/84 transition-colors hover:bg-white/10"
                                >
                                  <span className="min-w-0 truncate">
                                    {getCachedSubtitleDisplayLabel(track)}
                                  </span>
                                  {activeSubtitleId === track.id && <Check size={17} className="shrink-0" />}
                                </button>
                              ))}
                            </div>
                          )}

                          {embeddedSubtitleTracks.length > 0 && (
                            <div className="pt-2">
                              <div className="mb-1 px-3 text-[10px] font-black uppercase tracking-[0.18em] text-white/34">
                                Kaynak içi altyazılar
                              </div>
                              {embeddedSubtitleTracks.map((track) => (
                                <button
                                  key={track.id}
                                  type="button"
                                  onClick={() => loadEmbeddedSubtitleTrack(track)}
                                  disabled={!track.supported}
                                  className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm font-bold transition-colors ${
                                    track.supported
                                      ? "text-white/84 hover:bg-white/10"
                                      : "cursor-not-allowed text-white/26"
                                  }`}
                                >
                                  <span className="min-w-0 truncate">{track.label}</span>
                                  <span className="shrink-0">
                                    {activeSubtitleId === track.id ? (
                                      <Check size={17} />
                                    ) : !track.supported ? (
                                      <span className="text-[10px] font-black uppercase tracking-[0.14em]">PGS</span>
                                    ) : null}
                                  </span>
                                </button>
                              ))}
                            </div>
                          )}

                          {uploadedSubtitleTracks.length > 0 && (
                            <div className="pt-2">
                              <div className="mb-1 px-3 text-[10px] font-black uppercase tracking-[0.18em] text-white/34">
                                Dosyadan eklenenler
                              </div>
                              {uploadedSubtitleTracks.map((track) => (
                                <button
                                  key={track.id}
                                  type="button"
                                  onClick={() => setActiveSubtitleId(track.id)}
                                  className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm font-bold text-white/84 transition-colors hover:bg-white/10"
                                >
                                  <span className="min-w-0 truncate">{track.label}</span>
                                  <span className="flex shrink-0 items-center gap-2">
                                    <span className="rounded-full border border-[#e7bf72]/22 bg-[#e7bf72]/8 px-2 py-1 text-[8px] font-black uppercase tracking-[0.13em] text-[#f1cf82]/78">
                                      Dosyadan
                                    </span>
                                    {activeSubtitleId === track.id && <Check size={17} />}
                                  </span>
                                </button>
                              ))}
                            </div>
                          )}

                          {AI_SUBTITLE_PLAYER_ENABLED && visibleAiSubtitleTrack && (
                            <div className="pt-2">
                              <div className="mb-1 px-3 text-[10px] font-black uppercase tracking-[0.18em] text-emerald-200/44">
                                AI fallback
                              </div>
                              <button
                                type="button"
                                onClick={() => loadCachedSubtitleTrack(visibleAiSubtitleTrack)}
                                className="flex w-full items-center justify-between gap-3 rounded-xl border border-emerald-200/10 bg-emerald-300/[0.055] px-3 py-2 text-left text-sm font-bold text-white/86 transition-colors hover:border-emerald-200/22 hover:bg-emerald-300/[0.09]"
                              >
                                <span className="min-w-0 truncate">
                                  {getCachedSubtitleDisplayLabel(visibleAiSubtitleTrack)}
                                </span>
                                <span className="shrink-0">
                                  {isVisibleAiSubtitleActive ? (
                                    <Check size={17} />
                                  ) : (
                                    <span className="text-[10px] font-black uppercase tracking-[0.14em] text-emerald-100/62">
                                      VTT
                                    </span>
                                  )}
                                </span>
                              </button>
                            </div>
                          )}

                          {subtitleStatus && (
                            <div className="mt-2 rounded-xl border border-amber-300/14 bg-amber-400/8 px-3 py-2 text-xs font-bold leading-relaxed text-amber-100/76">
                              {subtitleStatus}
                            </div>
                          )}

                          {activeSubtitleId !== "off" && (
                            <div className="pt-2">
                              <button
                                type="button"
                                onClick={reportBadSubtitle}
                                className="flex w-full items-center justify-between rounded-xl border border-red-300/12 bg-red-400/[0.055] px-3 py-2 text-left text-xs font-black uppercase tracking-[0.12em] text-red-100/78 transition-colors hover:border-red-200/24 hover:bg-red-400/[0.1]"
                              >
                                Bu altyazi kotu
                                <span className="text-[10px] text-red-100/42">Raporla</span>
                              </button>
                              {subtitleReportStatus && (
                                <div className="mt-2 rounded-xl border border-white/8 bg-white/[0.045] px-3 py-2 text-xs font-bold leading-relaxed text-white/58">
                                  {subtitleReportStatus}
                                </div>
                              )}
                            </div>
                          )}
                        </div>

                        <div className="mt-4 border-t border-white/10 pt-4">
                          <div className="mb-3 flex items-center justify-between">
                            <span className="text-xs font-black uppercase tracking-[0.16em] text-white/44">
                              Senkron
                            </span>
                            <span className="text-xs font-black tabular-nums text-white/68">
                              {subtitleOffset > 0 ? "+" : ""}{subtitleOffset.toFixed(1)}s
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => adjustSubtitleOffset(-0.25)}
                              className="h-9 flex-1 rounded-full bg-white/10 text-sm font-black text-white transition-colors hover:bg-white/16"
                            >
                              -0.25s
                            </button>
                            <button
                              type="button"
                              onClick={() => setSubtitleOffset(0)}
                              className="h-9 flex-1 rounded-full bg-white/10 text-sm font-black text-white transition-colors hover:bg-white/16"
                            >
                              Sıfırla
                            </button>
                            <button
                              type="button"
                              onClick={() => adjustSubtitleOffset(0.25)}
                              className="h-9 flex-1 rounded-full bg-white/10 text-sm font-black text-white transition-colors hover:bg-white/16"
                            >
                              +0.25s
                            </button>
                          </div>

                          <div className="mt-2 grid grid-cols-3 gap-2">
                            <button
                              type="button"
                              onClick={() => adjustSubtitleOffset(-1)}
                              className="h-9 rounded-full bg-white/[0.07] text-xs font-black text-white/84 transition-colors hover:bg-white/14"
                            >
                              -1s
                            </button>
                            <button
                              type="button"
                              onClick={syncVisibleSubtitleToNow}
                              className="h-9 rounded-full bg-emerald-300/16 text-xs font-black text-emerald-100 transition-colors hover:bg-emerald-300/24"
                            >
                              Simdiye Al
                            </button>
                            <button
                              type="button"
                              onClick={() => adjustSubtitleOffset(1)}
                              className="h-9 rounded-full bg-white/[0.07] text-xs font-black text-white/84 transition-colors hover:bg-white/14"
                            >
                              +1s
                            </button>
                          </div>

                          <div className="mt-2 px-1 text-[10px] font-bold leading-relaxed text-white/32">
                            Kisayol: [ / , geri - ] / . ileri - S su ana sabitle
                          </div>

                          <label className="mt-4 block">
                            <div className="mb-2 flex items-center justify-between">
                              <span className="text-xs font-black uppercase tracking-[0.16em] text-white/44">
                                Boyut
                              </span>
                              <span className="text-xs font-black tabular-nums text-white/68">
                                {Math.round(subtitleScale * 100)}%
                              </span>
                            </div>
                            <input
                              aria-label="Altyazı boyutu"
                              type="range"
                              min={0.75}
                              max={1.55}
                              step={0.05}
                              value={subtitleScale}
                              onChange={(event) => setSubtitleScale(Number(event.target.value))}
                              className="w-full accent-white"
                            />
                          </label>
                        </div>
                      </div>
                    ) : audioMenuOpen ? (
                      <div>
                        <div className="mb-3 flex items-center justify-between gap-3">
                          <div className="text-[11px] font-black uppercase tracking-[0.22em] text-white/54">
                            Ses Parçaları
                          </div>
                          {activeAudioTrack && (
                            <span className="max-w-[15rem] truncate rounded-full bg-white/10 px-3 py-1 text-[10px] font-black uppercase tracking-[0.12em] text-white/62">
                              {activeAudioTrack.language || "Ses"}
                            </span>
                          )}
                        </div>

                        <div className="space-y-1">
                          {isAudioTracksLoading && (
                            <div className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-bold text-white/42">
                              <Loader2 size={15} className="animate-spin" />
                              Kaynak içindeki sesler aranıyor...
                            </div>
                          )}

                          {!isAudioTracksLoading && embeddedAudioTracks.length === 0 && (
                            <div className="rounded-xl border border-white/8 bg-white/[0.045] px-3 py-3 text-sm font-bold leading-relaxed text-white/48">
                              Bu kaynakta seçilebilir ses parçası bulunamadı.
                            </div>
                          )}

                          {embeddedAudioTracks.map((track) => {
                            const isActive = activeAudioStreamIndex === track.streamIndex;
                            return (
                              <button
                                key={track.id}
                                type="button"
                                onClick={() => selectAudioTrack(track)}
                                className={`flex w-full items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors ${
                                  isActive
                                    ? "border-white/16 bg-white/14 text-white"
                                    : "border-transparent text-white/82 hover:bg-white/10"
                                }`}
                              >
                                <span className="min-w-0">
                                  <span className="block truncate text-sm font-black">{track.label}</span>
                                  {(track.isDefault || track.isCommentary) && (
                                    <span className="mt-0.5 block text-[10px] font-black uppercase tracking-[0.13em] text-white/38">
                                      {[
                                        track.isDefault ? "Varsayılan" : "",
                                        track.isCommentary ? "Yorum parçası" : ""
                                      ].filter(Boolean).join(" / ")}
                                    </span>
                                  )}
                                </span>
                                {isActive && <Check size={17} className="shrink-0" />}
                              </button>
                            );
                          })}

                          {audioStatus && (
                            <div className="mt-2 rounded-xl border border-amber-300/14 bg-amber-400/8 px-3 py-2 text-xs font-bold leading-relaxed text-amber-100/76">
                              {audioStatus}
                            </div>
                          )}
                        </div>

                        <div className="mt-4 border-t border-white/10 pt-3 text-[10px] font-bold leading-relaxed text-white/34">
                          Seçilen ses AAC olarak hazırlanır ve film kaldığı saniyeden devam eder. Kısayol: A
                        </div>
                      </div>
                    ) : playbackInfoOpen ? (
                      <div>
                        <div className="mb-3 flex items-center justify-between gap-3">
                          <div>
                            <div className="text-[11px] font-black uppercase tracking-[0.22em] text-white/54">
                              Oynatma Bilgisi
                            </div>
                            <div className="mt-1 text-xs font-bold text-white/36">Kısayol: I</div>
                          </div>
                          <span className={`rounded-full px-3 py-1 text-[10px] font-black uppercase tracking-[0.1em] ${
                            playbackCompatibility.status === "direct"
                              ? "bg-emerald-400/14 text-emerald-200"
                              : playbackCompatibility.status === "remux"
                                ? "bg-sky-400/14 text-sky-200"
                                : playbackCompatibility.status === "unsupported"
                                  ? "bg-red-400/14 text-red-200"
                                  : "bg-white/10 text-white/60"
                          }`}>
                            {playbackCompatibility.label}
                          </span>
                        </div>

                        {mediaInfoLoading && (
                          <div className="flex items-center gap-2 rounded-xl border border-white/8 bg-white/[0.045] px-3 py-3 text-sm font-bold text-white/52">
                            <Loader2 size={16} className="animate-spin" />
                            Gerçek codec ve HDR bilgisi okunuyor...
                          </div>
                        )}

                        {mediaInfoError && (
                          <div className="rounded-xl border border-red-300/14 bg-red-400/8 px-3 py-3 text-sm font-bold leading-relaxed text-red-100/76">
                            {mediaInfoError}
                          </div>
                        )}

                        {mediaInfo?.media.video && (
                          <div className="space-y-3">
                            <div className="rounded-xl border border-white/8 bg-white/[0.045] p-3">
                              <div className="text-sm font-black text-white">{playbackCompatibility.detail}</div>
                              <div className="mt-2 text-xs font-bold leading-relaxed text-white/42">
                                Video encode: <span className="text-white/82">Yok</span> · Kalite düşürme: <span className="text-white/82">Yok</span>
                              </div>
                            </div>

                            <div className="grid grid-cols-2 gap-2 text-xs">
                              {[
                                ["Görüntü", getResolutionLabel(mediaInfo.media.video)],
                                ["Codec", `${mediaInfo.media.video.codecName.toUpperCase()}${mediaInfo.media.video.profile ? ` · ${mediaInfo.media.video.profile}` : ""}`],
                                ["Renk", `${mediaInfo.media.video.bitDepth || 8}-bit · ${mediaInfo.media.video.pixelFormat || "—"}`],
                                ["HDR kaynak", mediaInfo.media.video.hdr?.label || "SDR"],
                                ["HDR çıkışı", mediaInfo.media.video.hdr?.isHdr
                                  ? playbackCompatibility.hdrDisplay === "reported-high"
                                    ? "Tarayıcı: yüksek dinamik aralık"
                                    : playbackCompatibility.hdrDisplay === "reported-standard"
                                      ? "Tarayıcı doğrulamadı"
                                      : "Doğrulanamadı"
                                  : "Gerekli değil"],
                                ["Kare hızı", formatFps(mediaInfo.media.video.frameRate || 0)],
                                ["Bitrate", formatMbps(mediaInfo.media.video.bitRate || mediaInfo.media.format.bitRate || 0)],
                                ["Kapsayıcı", mediaInfo.media.format.names.join(", ").toUpperCase() || "—"],
                                ["Oynatma", isUsingTranscodedAudio ? "Video copy + ses AAC" : "Direct Play"]
                              ].map(([label, value]) => (
                                <div key={label} className="rounded-xl border border-white/8 bg-white/[0.035] px-3 py-2.5">
                                  <div className="font-black uppercase tracking-[0.11em] text-white/30">{label}</div>
                                  <div className="mt-1 break-words font-black text-white/82">{value}</div>
                                </div>
                              ))}
                            </div>

                            <div className="grid grid-cols-2 gap-2 text-xs">
                              {[
                                ["Hazır buffer", `${bufferAhead.toFixed(1)} sn`],
                                ["Geri buffer", `${bufferBehind.toFixed(1)} sn`],
                                ["Kaynak indirme", isUsingSegmentPlayback
                                  ? "CMAF doğrudan bağlantı"
                                  : networkDownlinkMbps > 0
                                    ? `${networkDownlinkMbps.toFixed(1)} Mbps`
                                    : "Ölçülüyor"],
                                ["Son / ortalama hız", isUsingSegmentPlayback
                                  ? "CMAF dışı proxy ölçümü"
                                  : sessionStatus?.stats?.lastNetworkMbps
                                    ? `${Number(sessionStatus.stats.lastNetworkMbps).toFixed(1)} / ${Number(sessionStatus.stats.lastPrefetchMbps || sessionStatus.stats.averageNetworkMbps || 0).toFixed(1)} Mbps`
                                    : "Ölçülüyor"],
                                ["Disk ön buffer", isUsingSegmentPlayback
                                  ? "CMAF modunda kapalı · rolling segment kullanılıyor"
                                  : `${serverBufferedSeconds.toFixed(1)} sn / hedef ${playbackBufferTargetSeconds} sn`],
                                ["Tarayıcı hedefi", `${nativeBufferGoalSeconds} sn`],
                                ["Oynatma yolu", segmentPlaybackMode === "active"
                                  ? "CMAF / fMP4 rolling · video copy"
                                  : segmentPlaybackMode === "preparing"
                                    ? "CMAF hazırlanıyor"
                                    : segmentPlaybackMode === "fallback"
                                      ? "MP4 yedek mod · video copy"
                                      : isUsingTranscodedAudio
                                        ? "MP4 uyumluluk modu · video copy"
                                        : "Direct Play"],
                                ["CMAF hazır", sessionStatus?.stats?.segmentPlaybackSegments
                                  ? `${Number(sessionStatus.stats.segmentPlaybackSegments).toFixed(0)} segment · ${Number(sessionStatus.stats.segmentPlaybackReadySeconds || 0).toFixed(1)} sn · ${(Number(sessionStatus.stats.segmentPlaybackWaitMs || 0) / 1000).toFixed(1)} sn sunucu`
                                  : sessionStatus?.stats?.segmentPlaybackReason || "—"],
                                ["Gerçek işlem süresi", cmafOperationElapsedMs > 0
                                  ? `${cmafOperationLabel} · ${(cmafOperationElapsedMs / 1000).toFixed(1)} sn toplam · ${(cmafPrepareMs / 1000).toFixed(1)} sn sunucu`
                                  : cmafOperationLabel],
                                ["A/V başlangıç farkı", (() => {
                                  const measuredDelta = cmafAvDeltaMs ?? (Number.isFinite(Number(sessionStatus?.stats?.segmentPlaybackAvDeltaMs))
                                    ? Number(sessionStatus?.stats?.segmentPlaybackAvDeltaMs)
                                    : null);
                                  return measuredDelta === null
                                    ? "Ölçülüyor"
                                    : `${Math.abs(measuredDelta).toFixed(0)} ms${measuredDelta > 0 ? " · ses geride" : measuredDelta < 0 ? " · ses önde" : " · hizalı"}`;
                                })()],
                                ["AAC ön yükleme", isUsingSegmentPlayback
                                  ? "CMAF içinde hazırlanıyor"
                                  : sessionStatus?.stats?.audioPrerollSeconds
                                    ? `${Number(sessionStatus.stats.audioPrerollSeconds).toFixed(1)} sn / hedef ${Number(sessionStatus.stats.audioPrerollTargetSeconds || nativeBufferGoalSeconds).toFixed(0)} sn · ${(Number(sessionStatus.stats.audioPrerollWaitMs || 0) / 1000).toFixed(1)} sn bekleme`
                                    : isUsingTranscodedAudio
                                      ? `Diskte hazırlanıyor · hedef ${Number(sessionStatus?.stats?.audioPrerollTargetSeconds || nativeBufferGoalSeconds).toFixed(0)} sn`
                                      : "Kapalı"],
                                ["AAC disk buffer", isUsingSegmentPlayback
                                  ? "CMAF modunda kullanılmıyor"
                                  : isUsingTranscodedAudio
                                    ? `${Number(sessionStatus?.stats?.audioSpoolLeadSeconds || 0).toFixed(1)} sn · ${formatFilesize(Number(sessionStatus?.stats?.audioSpoolBytes || 0)) || "0 MB"}`
                                    : "Kapalı"],
                                ["AAC spool", isUsingSegmentPlayback
                                  ? "CMAF modunda kullanılmıyor"
                                  : isUsingTranscodedAudio
                                    ? `${sessionStatus?.stats?.audioSpoolActive ? "Aktif" : "Bekliyor"} · ${Number(sessionStatus?.stats?.audioSpoolSegmentCount || 0)} parça`
                                    : "Kapalı"],
                                ["Cache blok", `${Number(sessionStatus?.cache?.blockMb || mediaInfo.playback?.cacheProfile?.blockMb || 0) || "—"} MB`],
                                ["Cache isabet / kaçırma", `${Number(sessionStatus?.stats?.cacheHits || 0)} / ${Number(sessionStatus?.stats?.cacheMisses || 0)}`],
                                ["Düşen kare", totalFrames > 0 ? `${droppedFrames} / ${totalFrames}` : "—"],
                                ["Donma olayı", String(stallCount)],
                                ["Kurtarma", `${recoveryCount}${lastRecoveryReason ? ` · ${lastRecoveryReason}` : ""}`],
                                ["RD URL yenileme", String(sessionStatus?.stats?.refreshCount ?? mediaInfo.session?.refreshCount ?? 0)],
                                ["Range istekleri", String(sessionStatus?.stats?.requests ?? 0)]
                              ].map(([label, value]) => (
                                <div key={label} className="rounded-xl border border-white/8 bg-white/[0.035] px-3 py-2.5">
                                  <div className="font-black uppercase tracking-[0.11em] text-white/30">{label}</div>
                                  <div className="mt-1 break-words font-black text-white/82">{value}</div>
                                </div>
                              ))}
                            </div>

                            {!isUsingSegmentPlayback && playbackBitRate > 0 && networkDownlinkMbps > 0 && networkDownlinkMbps < (playbackBitRate / 1_000_000) * 1.18 && (
                              <div className="rounded-xl border border-orange-300/14 bg-orange-400/8 px-3 py-2.5 text-xs font-bold leading-relaxed text-orange-100/78">
                                Kaynak indirme hızı video bitrate&apos;ının altında. Sistem kaliteyi düşürmeyecek; oynatmayı durdurup kayıpsız buffer toplamaya devam edecek.
                              </div>
                            )}

                            {mediaInfo.media.video.hdr?.isHdr && playbackCompatibility.hdrDisplay !== "reported-high" && (
                              <div className="rounded-xl border border-amber-300/14 bg-amber-400/8 px-3 py-2.5 text-xs font-bold leading-relaxed text-amber-100/76">
                                Kaynak {mediaInfo.media.video.hdr?.label || "HDR"}. Bu yalnızca dosya bilgisidir; tarayıcı gerçek HDR/Dolby Vision çıkışını doğrulamadı. Windows HDR ve ekran ayarlarını kontrol et.
                              </div>
                            )}

                            <button
                              type="button"
                              onClick={() => void recoverPlayback("manual-refresh", true)}
                              className="h-10 w-full rounded-full bg-white text-sm font-black text-black transition-transform hover:scale-[1.01]"
                            >
                              Bağlantıyı Yenile ve Aynı Saniyeden Devam Et
                            </button>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div>
                        <div className="mb-3 text-[11px] font-black uppercase tracking-[0.22em] text-white/54">
                          Ayarlar
                        </div>
                        <div className="grid grid-cols-5 gap-2">
                          {[0.5, 0.75, 1, 1.25, 1.5].map((rate) => (
                            <button
                              key={rate}
                              type="button"
                              onClick={() => setPlayerPlaybackRate(rate)}
                              className={`h-10 rounded-full text-xs font-black transition-colors ${
                                playbackRate === rate
                                  ? "bg-white text-black"
                                  : "bg-white/10 text-white hover:bg-white/16"
                              }`}
                            >
                              {rate}x
                            </button>
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={() => setPlayerPlaybackRate(1)}
                          className="mt-3 h-10 w-full rounded-full bg-white/10 text-sm font-black text-white transition-colors hover:bg-white/16"
                        >
                          Hızı Sıfırla
                        </button>
                      </div>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>

              <div className="projection-halo-controls flex items-center justify-between gap-5">
                <div className="projection-halo-core hidden items-center gap-4 md:flex">
                  <span className="projection-halo-console-label" aria-hidden="true">Projection Halo</span>
                  <button
                    type="button"
                    aria-label="10 saniye geri al"
                    onClick={() => seekBy(-10)}
                    className="projection-halo-satellite flex h-10 w-10 items-center justify-center rounded-full text-white/86 transition-colors hover:bg-white/10 hover:text-white"
                  >
                    <Rewind size={24} />
                  </button>
                  <button
                    type="button"
                    aria-label={isPlaying ? "Duraklat" : "Oynat"}
                    onClick={togglePlay}
                    className="projection-halo-play-core flex h-[3.75rem] w-[3.75rem] items-center justify-center rounded-full bg-white text-black shadow-[0_0_34px_rgba(255,255,255,0.22),0_18px_44px_rgba(0,0,0,0.62)] transition-transform hover:scale-[1.035]"
                  >
                    {isPlaying ? <Pause size={27} fill="currentColor" /> : <Play size={28} fill="currentColor" className="ml-1" />}
                  </button>
                  <button
                    type="button"
                    aria-label="10 saniye ileri al"
                    onClick={() => seekBy(10)}
                    className="projection-halo-satellite flex h-10 w-10 items-center justify-center rounded-full text-white/86 transition-colors hover:bg-white/10 hover:text-white"
                  >
                    <FastForward size={24} />
                  </button>
                </div>

                <div className="projection-halo-left-wing hidden items-center gap-8 text-sm font-black text-white/86 md:flex">
                  <button
                    type="button"
                    onClick={() => {
                      setSubtitleMenuOpen(false);
                      setAudioMenuOpen(false);
                      setSettingsMenuOpen(false);
                      setPlaybackInfoOpen((isOpen) => !isOpen);
                      revealControls();
                    }}
                    className={`projection-halo-wing-button transition-colors hover:text-white ${playbackInfoOpen ? "is-active text-white" : ""}`}
                  >
                    Bilgi
                  </button>
                  <button type="button" className="projection-halo-wing-button transition-colors hover:text-white/70">Bölümler</button>
                  <button type="button" className="projection-halo-wing-button transition-colors hover:text-white/70">Oyuncular ve Ekip</button>
                </div>

                <div className="projection-halo-right-wing ml-auto flex items-center gap-2">
                  <button
                    type="button"
                    aria-label={`Oynatma hızı ${playbackRate}x`}
                    onClick={() => {
                      setSubtitleMenuOpen(false);
                      setAudioMenuOpen(false);
                      setPlaybackInfoOpen(false);
                      setSettingsMenuOpen((isOpen) => !isOpen);
                      revealControls();
                    }}
                    className={`projection-halo-tool projection-halo-rate transition-colors ${settingsMenuOpen ? "is-active" : ""}`}
                  >
                    <span>{playbackRate}x</span>
                  </button>

                  <button
                      type="button"
                      aria-label="Ses parçaları"
                      onClick={() => {
                        setSubtitleMenuOpen(false);
                        setSettingsMenuOpen(false);
                        setPlaybackInfoOpen(false);
                        setAudioMenuOpen((isOpen) => !isOpen);
                        revealControls();
                      }}
                      className={`projection-halo-tool transition-colors ${
                        audioMenuOpen ? "is-active" : ""
                      }`}
                    >
                      <AudioLines size={21} />
                      <span className="projection-halo-tool-copy">
                        <small>Ses</small>
                        <strong>{compactControlLabel(activeAudioLabel, "Orijinal")}</strong>
                      </span>
                    </button>

                  <button
                    type="button"
                    aria-label="Altyazılar"
                    onClick={() => {
                      setAudioMenuOpen(false);
                      setSettingsMenuOpen(false);
                      setPlaybackInfoOpen(false);
                      setSubtitleMenuOpen((isOpen) => !isOpen);
                      revealControls();
                    }}
                    className={`projection-halo-tool transition-colors ${
                      activeSubtitleId !== "off" || subtitleMenuOpen ? "is-active" : ""
                    }`}
                  >
                    <Captions size={21} />
                    <span className="projection-halo-tool-copy">
                      <small>Altyazı</small>
                      <strong>{compactControlLabel(activeSubtitleLabel, "Kapalı")}</strong>
                    </span>
                  </button>

                  <button
                    type="button"
                    aria-label="Oynatıcı ayarları"
                    onClick={() => {
                      setSubtitleMenuOpen(false);
                      setAudioMenuOpen(false);
                      setPlaybackInfoOpen(false);
                      setSettingsMenuOpen((isOpen) => !isOpen);
                      revealControls();
                    }}
                    className={`projection-halo-tool projection-halo-icon-tool transition-colors ${
                      settingsMenuOpen ? "is-active" : ""
                    }`}
                  >
                    <Settings size={21} />
                  </button>
                  <button
                    type="button"
                    aria-label={isFullscreen ? "Tam ekrandan çık" : "Tam ekran"}
                    onClick={toggleFullscreen}
                    className="projection-halo-tool projection-halo-icon-tool transition-colors"
                  >
                    {isFullscreen ? <Minimize2 size={21} /> : <Maximize2 size={21} />}
                  </button>
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </motion.div>
  );
};

const NativePlayerLaunch: React.FC<EmbyPlayerProps & { sessionId: string }> = ({
  source,
  onClose,
  sessionId
}) => {
  const onCloseRef = useRef(onClose);
  const [attempt, setAttempt] = useState(0);
  const [launchError, setLaunchError] = useState("");

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    let retryTimer = 0;
    const desktop = window.saliDesktop;

    if (!desktop?.playNative || !sessionId) {
      setLaunchError("Yerel oynatma oturumu bulunamadı.");
      return;
    }

    if (source.type === "show" && source.tmdbId && source.seasonNumber && source.episodeNumber) {
      markEpisodeStarted(source.tmdbId, source.seasonNumber, source.episodeNumber);
    }
    setLaunchError("");
    void desktop.playNative({
      sessionId,
      title: source.title,
      tmdbId: source.tmdbId,
      type: source.type,
      originalTitle: source.originalTitle,
      year: source.year,
      seasonNumber: source.seasonNumber,
      episodeNumber: source.episodeNumber,
      runtimeSeconds: source.runtimeSeconds,
      startSeconds: Math.max(0, Number(source.resumeSeconds || 0) || 0),
      previewImage: source.poster
    }).then((result) => {
      if (cancelled) return;
      if (!result?.ok) {
        throw new Error(`Yerel oynatıcı çıkış kodu: ${result?.code ?? "bilinmiyor"}`);
      }
      onCloseRef.current();
    }).catch((error) => {
      if (cancelled) return;
      console.warn("Native REMUX player launch failed", error);
      if (attempt < 2) {
        retryTimer = window.setTimeout(() => setAttempt((value) => value + 1), 420);
        return;
      }
      setLaunchError(error instanceof Error ? error.message : "Yerel oynatıcı açılamadı.");
    });

    return () => {
      cancelled = true;
      if (retryTimer) window.clearTimeout(retryTimer);
    };
  }, [
    attempt,
    sessionId,
    source.episodeNumber,
    source.filename,
    source.poster,
    source.runtimeSeconds,
    source.resumeSeconds,
    source.seasonNumber,
    source.title,
    source.tmdbId,
    source.type
  ]);

  return (
    <motion.div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
    >
      <div className="flex flex-col items-center gap-4 text-center">
        {!launchError && <Loader2 size={34} className="animate-spin text-emerald-300" />}
        <div className="text-sm font-black uppercase tracking-[0.18em] text-white/88">
          {launchError
            ? "Yerel REMUX oynatıcı açılamadı"
            : attempt > 0
              ? "Oynatıcı yeniden bağlanıyor"
              : "Yerel REMUX oynatıcı hazırlanıyor"}
        </div>
        <div className="max-w-lg truncate text-xs font-semibold text-white/40">
          {launchError || source.filename || source.title}
        </div>
        {launchError && (
          <div className="mt-2 flex gap-3">
            <button
              type="button"
              onClick={() => {
                setLaunchError("");
                setAttempt((value) => value + 1);
              }}
              className="rounded-full border border-emerald-300/35 bg-emerald-300/10 px-5 py-2 text-xs font-black uppercase tracking-[0.14em] text-emerald-100"
            >
              Tekrar dene
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-full border border-white/15 bg-white/5 px-5 py-2 text-xs font-black uppercase tracking-[0.14em] text-white/72"
            >
              Kapat
            </button>
          </div>
        )}
      </div>
    </motion.div>
  );
};

export const EmbyPlayer: React.FC<EmbyPlayerProps> = (props) => {
  const streamSessionMatch = String(props.source.src || "").match(/\/api\/real-debrid\/stream\/([^/?#]+)/i);
  const sessionId = props.source.nativeSessionId
    || (streamSessionMatch ? decodeURIComponent(streamSessionMatch[1]) : "");
  const useNativePlayer = Boolean(sessionId && window.saliDesktop?.playNative);

  if (useNativePlayer) {
    return <NativePlayerLaunch {...props} sessionId={sessionId} />;
  }

  return <BrowserEmbyPlayer {...props} />;
};
