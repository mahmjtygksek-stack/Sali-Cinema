import dotenv from "dotenv";
import { PersonalMediaLibrary } from "./personal-media.mjs";
import { AddonRegistry } from "./addon-registry.mjs";
import { AllDebridClient } from "./alldebrid.mjs";
import { EpisodeIntroEngine, IntroPhysicalSources, introEpisodeContext, introSourceKey, isPotentialPhysicalPath,
  readIntroFileVersion, sameIntroFileVersion } from "./episode-intro.mjs";
import { getVerifiedEmbeddedTurkishSubtitle, normalizeEmbeddedTurkishSubtitle, subtitleContextKey,
  getNativeSourceSubtitleState, SubtitlePlaybackHistory, SourceSubtitleChecks } from "./source-subtitles.mjs";
import express from "express";
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomInt, randomUUID } from "node:crypto";
import net from "node:net";
import { Readable } from "node:stream";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, ".env.local"), override: false });
dotenv.config({ path: path.join(__dirname, ".env"), override: false });

const APP_PACKAGE = JSON.parse(fs.readFileSync(path.join(__dirname, "package.json"), "utf8"));
// v4 makes authenticated device credentials mandatory for every remote media
// byte request.  Stream ids are opaque routing ids, not access credentials.
const SYSTEM_CONTRACT_VERSION = 4;
const SYSTEM_VERSION = String(APP_PACKAGE.version || "0.0.0");
const SYSTEM_MODE = String(process.env.SALI_BACKEND_MODE || (process.env.SALI_DESKTOP === "1" ? "desktop-unified" : "standalone"));

const app = express();
// Express 4 does not forward rejected async route handlers to error middleware.
// Wrap every subsequently registered verb once so an unexpected rejection can
// never become an unhandled promise rejection or leave a request hanging.
const wrapAsyncRouteHandler = (handler) => {
  if (Array.isArray(handler)) return handler.map(wrapAsyncRouteHandler);
  if (typeof handler !== "function") return handler;
  return function wrappedAsyncRouteHandler(req, res, next) {
    try {
      const result = handler(req, res, next);
      if (result && typeof result.then === "function") result.catch(next);
      return result;
    } catch (error) {
      return next(error);
    }
  };
};
for (const method of ["get", "post", "put", "patch", "delete", "head", "options"]) {
  const register = app[method].bind(app);
  app[method] = (...args) => {
    // app.get("setting") is an Express settings lookup, not route registration.
    if (args.length < 2) return register(...args);
    const [route, ...handlers] = args;
    return register(route, ...handlers.map(wrapAsyncRouteHandler));
  };
}
const PORT = Number(process.env.PORT || 3001);
const HOST = String(process.env.HOST || "").trim();
const RD_API_BASE = "https://api.real-debrid.com/rest/1.0";
const allDebridClient = new AllDebridClient();
const TMDB_API_BASE = "https://api.themoviedb.org/3";
const TMDB_IMAGE_BASE = "https://image.tmdb.org/t/p";
const TMDB_TOKEN = String(process.env.TMDB_TOKEN || process.env.VITE_TMDB_TOKEN || "").trim();
const RUNTIME_ROOT = process.env.SALI_RUNTIME_ROOT
  ? path.resolve(process.env.SALI_RUNTIME_ROOT)
  : __dirname;
const DATA_ROOT = path.join(RUNTIME_ROOT, "data");
const subtitlePlaybackHistory = new SubtitlePlaybackHistory({ filePath: path.join(DATA_ROOT, "source-subtitle-history.json") });
const sourceSubtitleChecks = new SourceSubtitleChecks();
const personalMediaLibrary = new PersonalMediaLibrary(path.join(DATA_ROOT, "personal-media.json"));
let addonRegistry = null;
try {
  addonRegistry = new AddonRegistry({ filePath: path.join(DATA_ROOT, "addons.json") });
} catch {
  // An optional provider registry must not take down existing RD/local playback.
  // Keep the damaged file intact rather than silently replacing user settings.
  console.warn("Addon kayıtları okunamadı; mevcut medya kaynakları kullanılabilir.");
}
const SOURCE_BINDINGS_PATH = path.join(DATA_ROOT, "real-debrid-sources.json");
const LOCAL_LIBRARY_INDEX_PATH = path.join(DATA_ROOT, "local-library-index.json");
const PAIRED_DEVICES_PATH = path.join(DATA_ROOT, "paired-devices.json");
const SHARED_USER_STATE_PATH = path.join(DATA_ROOT, "shared-user-state.json");
const SUBTITLE_CACHE_PATH = path.join(DATA_ROOT, "subtitles");
// All disposable media data lives under one root. Desktop points this root at
// D:\SaliCinema so REMUX, storyboard and audio work never fill the system disk.
const CACHE_ROOT = path.resolve(
  process.env.SALI_CACHE_ROOT || path.join(DATA_ROOT, "media-cache")
);
const STREAM_CACHE_PATH = path.resolve(
  process.env.STREAM_CACHE_ROOT || path.join(CACHE_ROOT, "stream-blocks")
);
const AUDIO_REMUX_CACHE_PATH = path.resolve(
  process.env.AUDIO_REMUX_CACHE_ROOT || path.join(CACHE_ROOT, "audio-remux")
);
const SEGMENT_PLAYBACK_CACHE_PATH = path.resolve(
  process.env.SEGMENT_PLAYBACK_CACHE_ROOT || path.join(CACHE_ROOT, "segment-playback")
);
const PLAYBACK_DIAGNOSTICS_PATH = path.resolve(
  process.env.PLAYBACK_DIAGNOSTICS_ROOT || path.join(CACHE_ROOT, "diagnostics")
);
const PLAYBACK_DIAGNOSTICS_FILE = path.join(PLAYBACK_DIAGNOSTICS_PATH, "android-playback.jsonl");
const DESKTOP_UPDATE_ROOT = path.resolve(
  process.env.SALI_DESKTOP_UPDATE_ROOT
  || APP_PACKAGE.saliCinema?.desktopUpdateRoot
  || path.join(DATA_ROOT, "desktop-updates")
);
const PLAYBACK_DIAGNOSTICS_MAX_BYTES = 8 * 1024 * 1024;
const AI_SUBTITLE_LIBRARY_ROOT = process.env.SALI_RUNTIME_ROOT
  ? path.join(RUNTIME_ROOT, "ai-subtitle", "library", "subtitles")
  : path.join(__dirname, "services", "ai-subtitle-local", "library", "subtitles");
const AI_SUBTITLE_LIBRARY_INDEX_PATH = path.join(AI_SUBTITLE_LIBRARY_ROOT, "index.json");
const AI_SUBTITLE_REVIEW_ROOT = process.env.SALI_RUNTIME_ROOT
  ? path.join(RUNTIME_ROOT, "ai-subtitle", "review")
  : path.join(__dirname, "services", "ai-subtitle-local", "review");
const ANDROID_APP_VERSION = String(APP_PACKAGE.saliCinema?.androidVersion || "0.0.0");
const ANDROID_APP_PACKAGE = String(APP_PACKAGE.saliCinema?.androidPackage || "com.salicinema.app");
const ANDROID_APK_FILENAME = String(
  APP_PACKAGE.saliCinema?.androidArtifact || "Sali-Cinema-Android-arm64.apk"
);
const ANDROID_DEBUG_APK_CANDIDATES = [
  ...(process.resourcesPath
    ? [path.join(process.resourcesPath, "android", ANDROID_APK_FILENAME)]
    : []),
  path.join(__dirname, "release", "android", "current", ANDROID_APK_FILENAME),
  path.join(__dirname, "android-app", "app", "build", "outputs", "apk", "release", "app-arm64-v8a-release.apk"),
  path.join(__dirname, "android-app", "app", "build", "outputs", "apk", "debug", "app-arm64-v8a-debug.apk"),
  path.join(__dirname, "android-app", "app", "build", "outputs", "apk", "debug", "app-debug.apk")
];
const androidApkInspectionCache = new Map();
let androidAaptPathCache;

const findAndroidAaptPath = () => {
  if (androidAaptPathCache !== undefined) return androidAaptPathCache;
  const roots = [];
  const localPropertiesPath = path.join(__dirname, "android-app", "local.properties");
  if (fs.existsSync(localPropertiesPath)) {
    const localProperties = fs.readFileSync(localPropertiesPath, "utf8");
    const encodedRoot = localProperties.match(/^sdk\.dir=(.+)$/m)?.[1] || "";
    const decodedRoot = encodedRoot.trim().replace(/\\:/g, ":").replace(/\\\\/g, "\\");
    if (decodedRoot) roots.push(decodedRoot);
  }
  roots.push(
    String(process.env.ANDROID_SDK_ROOT || ""),
    String(process.env.ANDROID_HOME || ""),
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, "Android", "Sdk") : ""
  );
  for (const root of [...new Set(roots.filter(Boolean))]) {
    const buildToolsRoot = path.join(root, "build-tools");
    const versions = fs.existsSync(buildToolsRoot)
      ? fs.readdirSync(buildToolsRoot, { withFileTypes: true })
          .filter((entry) => entry.isDirectory())
          .map((entry) => entry.name)
          .sort((left, right) => right.localeCompare(left, undefined, { numeric: true }))
      : [];
    for (const version of versions) {
      for (const executable of process.platform === "win32" ? ["aapt2.exe", "aapt.exe"] : ["aapt2", "aapt"]) {
        const candidate = path.join(buildToolsRoot, version, executable);
        if (fs.existsSync(candidate)) {
          androidAaptPathCache = candidate;
          return candidate;
        }
      }
    }
  }
  androidAaptPathCache = "";
  return "";
};

const readAndroidApkSidecar = (apkPath) => {
  const directory = path.dirname(apkPath);
  const releaseManifestPath = path.join(directory, "manifest.json");
  if (fs.existsSync(releaseManifestPath)) {
    try {
      const manifest = JSON.parse(fs.readFileSync(releaseManifestPath, "utf8"));
      const artifactMatches = !manifest.artifact || manifest.artifact === path.basename(apkPath);
      const bytesMatch = !Number(manifest.bytes) || Number(manifest.bytes) === fs.statSync(apkPath).size;
      if (artifactMatches && bytesMatch) {
        return {
          packageName: String(manifest.androidPackage || ""),
          versionCode: Number(manifest.androidVersionCode || 0) || 0,
          versionName: String(manifest.androidVersion || ""),
          sha256: String(manifest.sha256 || "").toLowerCase(),
          signerSha256: String(manifest.signerSha256 || "").replace(/[^a-fA-F0-9]/g, "").toLowerCase(),
          debugSigned: manifest.debugSigned === true,
          source: "release-manifest"
        };
      }
    } catch {
      // Fall through to Gradle metadata/aapt inspection.
    }
  }

  const outputMetadataPath = path.join(directory, "output-metadata.json");
  if (fs.existsSync(outputMetadataPath)) {
    try {
      const metadata = JSON.parse(fs.readFileSync(outputMetadataPath, "utf8"));
      const element = (Array.isArray(metadata.elements) ? metadata.elements : [])
        .find((item) => item?.outputFile === path.basename(apkPath));
      if (element) {
        return {
          packageName: String(metadata.applicationId || ""),
          versionCode: Number(element.versionCode || 0) || 0,
          versionName: String(element.versionName || ""),
          source: "gradle-output-metadata"
        };
      }
    } catch {
      // Fall through to APK manifest inspection.
    }
  }
  return null;
};

const inspectAndroidApkCandidate = (apkPath) => {
  if (!apkPath || !fs.existsSync(apkPath)) return null;
  const stat = fs.statSync(apkPath);
  if (!stat.isFile() || stat.size < 5 * 1024 * 1024) return null;
  const cacheKey = `${path.resolve(apkPath)}:${stat.size}:${stat.mtimeMs}`;
  if (androidApkInspectionCache.has(cacheKey)) return androidApkInspectionCache.get(cacheKey);

  let metadata = null;
  const aaptPath = findAndroidAaptPath();
  if (aaptPath) {
    const result = spawnSync(aaptPath, ["dump", "badging", apkPath], {
      encoding: "utf8",
      windowsHide: true,
      shell: false,
      timeout: 20_000
    });
    const packageMatch = String(result.stdout || "")
      .match(/package: name='([^']+)' versionCode='([^']+)' versionName='([^']+)'/);
    if (!result.error && result.status === 0 && packageMatch) {
      metadata = {
        packageName: packageMatch[1],
        versionCode: Number(packageMatch[2] || 0) || 0,
        versionName: packageMatch[3],
        source: "apk-manifest"
      };
    }
  }
  metadata ||= readAndroidApkSidecar(apkPath);
  if (metadata?.sha256) {
    const actualSha256 = createHash("sha256").update(fs.readFileSync(apkPath)).digest("hex");
    if (actualSha256 !== metadata.sha256) metadata = null;
  }
  const inspected = metadata
    && metadata.packageName === ANDROID_APP_PACKAGE
    && metadata.versionCode > 0
    ? { ...metadata, path: apkPath, bytes: stat.size, mtimeMs: stat.mtimeMs }
    : null;
  androidApkInspectionCache.set(cacheKey, inspected);
  return inspected;
};

const selectNewestAndroidApkCandidate = (candidates, inspector = inspectAndroidApkCandidate) => (
  candidates
    .map((candidate) => inspector(candidate))
    .filter(Boolean)
    .sort((left, right) => (
      Number(right.versionCode || 0) - Number(left.versionCode || 0)
      || String(right.versionName || "").localeCompare(String(left.versionName || ""), undefined, { numeric: true })
      || Number(right.mtimeMs || 0) - Number(left.mtimeMs || 0)
    ))[0] || null
);

const resolveAndroidDebugApk = () => {
  const selected = selectNewestAndroidApkCandidate(ANDROID_DEBUG_APK_CANDIDATES);
  if (selected) return selected;
  // A packaged desktop may be the only machine without Android build tools or
  // sidecar metadata. Preserve its single bundled artifact as a final fallback,
  // but never let folder order choose between multiple ambiguous APKs.
  const existing = ANDROID_DEBUG_APK_CANDIDATES.filter((candidate) => fs.existsSync(candidate));
  if (existing.length !== 1) return null;
  const stat = fs.statSync(existing[0]);
  return { path: existing[0], versionCode: 0, versionName: ANDROID_APP_VERSION, bytes: stat.size, mtimeMs: stat.mtimeMs };
};
const PROWLARR_URL = String(process.env.PROWLARR_URL || "").replace(/\/+$/, "");
const PROWLARR_API_KEY = String(process.env.PROWLARR_API_KEY || "").trim();
const PROWLARR_MAX_RESULTS = Math.max(5, Math.min(Number(process.env.PROWLARR_MAX_RESULTS || 40) || 40, 100));
const PROWLARR_PROVIDER_ENABLED = /^(1|true|yes|on)$/i.test(String(process.env.PROWLARR_PROVIDER_ENABLED || "").trim());
const LOCAL_LIBRARY_ENABLED = !/^(0|false|no|off)$/i.test(String(process.env.LOCAL_LIBRARY_ENABLED || "1").trim());
const LOCAL_LIBRARY_ROOTS = [
  String(process.env.LOCAL_LIBRARY_ROOTS || process.env.LOCAL_LIBRARY_ROOT || "Z:\\__all__"),
  String(process.env.LOCAL_LIBRARY_EXTRA_ROOTS || "")
]
  .flatMap((value) => value.split(/[;\n]+/))
  .map((entry) => entry.trim())
  .filter(Boolean);
const LOCAL_LIBRARY_MAX_FILES = Math.max(50, Math.min(Number(process.env.LOCAL_LIBRARY_MAX_FILES || 100000) || 100000, 200000));
const LOCAL_LIBRARY_CACHE_MS = Math.max(5000, Number(process.env.LOCAL_LIBRARY_CACHE_MS || 300000) || 300000);
const ZURG_DAV_BASE_URL = String(process.env.ZURG_DAV_BASE_URL || "http://127.0.0.1:9999/dav")
  .trim()
  .replace(/\/+$/, "");
const LOCAL_LIBRARY_STAT_CONCURRENCY = Math.max(
  4,
  Math.min(Number(process.env.LOCAL_LIBRARY_STAT_CONCURRENCY || 24) || 24, 48)
);
const MEDIA_PREFETCH_COUNT = Math.max(1, Math.min(Number(process.env.MEDIA_PREFETCH_COUNT || 3) || 3, 3));
// Next-episode preparation must fit inside the spare capacity of a 90 Mbps
// line while a REMUX is already playing. It is deliberately single-stream and
// rate limited; foreground playback can cancel it at any byte-range boundary.
const MEDIA_PREFETCH_MBPS = Math.max(4, Math.min(Number(process.env.MEDIA_PREFETCH_MBPS || 12) || 12, 24));
const MEDIA_PREFETCH_START_DELAY_MS = Math.max(1500, Number(process.env.MEDIA_PREFETCH_START_DELAY_MS || 5000) || 5000);
const MEDIA_PREFETCH_FOREGROUND_COOLDOWN_MS = Math.max(
  500,
  Number(process.env.MEDIA_PREFETCH_FOREGROUND_COOLDOWN_MS || 1200) || 1200
);
const MEDIA_PREFETCH_OPENING_MB = [
  Math.max(128, Number(process.env.MEDIA_PREFETCH_NEXT_OPENING_MB || 768) || 768),
  Math.max(64, Number(process.env.MEDIA_PREFETCH_SECOND_OPENING_MB || 320) || 320),
  Math.max(32, Number(process.env.MEDIA_PREFETCH_THIRD_OPENING_MB || 160) || 160)
];
const MEDIA_PREFETCH_MAX_TOTAL_BYTES = Math.max(
  10,
  Math.min(Number(process.env.MEDIA_PREFETCH_MAX_TOTAL_GB || 60) || 60, 75)
) * 1024 * 1024 * 1024;
const OPENSUBTITLES_API_BASE = "https://api.opensubtitles.com/api/v1";
const OPENSUBTITLES_API_KEY = process.env.OPENSUBTITLES_API_KEY || "";
const OPENSUBTITLES_USERNAME = process.env.OPENSUBTITLES_USERNAME || "";
const OPENSUBTITLES_PASSWORD = process.env.OPENSUBTITLES_PASSWORD || "";
const OPENSUBTITLES_USER_AGENT = process.env.OPENSUBTITLES_USER_AGENT || "SaliCinema v1.0.0";
const AI_SUBTITLE_PROVIDER = String(process.env.AI_SUBTITLE_PROVIDER || (process.env.OPENAI_API_KEY ? "openai" : ""))
  .trim()
  .toLowerCase();
const OPENAI_API_KEY = String(process.env.OPENAI_API_KEY || "").trim();
const OPENAI_TRANSLATION_MODEL = String(process.env.OPENAI_TRANSLATION_MODEL || "gpt-4o-mini").trim();
const AI_SUBTITLE_AUTO = !/^(0|false|no|off)$/i.test(String(process.env.AI_SUBTITLE_AUTO || "1").trim());
const AI_SUBTITLE_MAX_CHARS = Math.max(2000, Math.min(Number(process.env.AI_SUBTITLE_MAX_CHARS || 6500) || 6500, 12000));
const AI_SUBTITLE_MAX_CUES = Math.max(20, Math.min(Number(process.env.AI_SUBTITLE_MAX_CUES || 70) || 70, 140));
const FFMPEG_PATH = process.env.FFMPEG_PATH || "ffmpeg";
const FFPROBE_PATH = process.env.FFPROBE_PATH || (
  /ffmpeg(?:\.exe)?$/i.test(FFMPEG_PATH)
    ? path.join(path.dirname(FFMPEG_PATH), process.platform === "win32" ? "ffprobe.exe" : "ffprobe")
    : "ffprobe"
);
const episodeIntroEngine = new EpisodeIntroEngine({
  filePath: path.join(DATA_ROOT, "episode-intros.json"),
  binaries: process.env.INTRO_FFMPEG_PATH ? [process.env.INTRO_FFMPEG_PATH] : ["ffmpeg", FFMPEG_PATH]
});
const stopEpisodeIntroAnalysis = () => episodeIntroEngine.close();
const touchEpisodeIntroPlayback = () => episodeIntroEngine.touchPlayback();
const introPhysicalSources = new IntroPhysicalSources();
const streamSessions = new Map();
const segmentPlaybackSessions = new Map();
const segmentPlaybackPreparationControllers = new Map();
const activeAudioTranscodes = new Map();
const durationCache = new Map();
const subtitleTrackCache = new Map();
const audioTrackCache = new Map();
const mediaInfoCache = new Map();
const mediaInfoProbePromises = new Map();
const sourceFingerprintCache = new Map();
const videoKeyframeCache = new Map();
const zurgTransportUrlCache = new Map();
const ZURG_TRANSPORT_URL_CACHE_MS = Math.max(
  5,
  Number(process.env.ZURG_TRANSPORT_URL_CACHE_MINUTES || 45) || 45
) * 60 * 1000;
const REFRESHABLE_STREAM_STATUSES = new Set([401, 403, 404, 410, 451, 500, 502, 503, 504]);
const STREAM_CACHE_MB = 1024 * 1024;
// One on-disk/in-flight identity for both sequential reads and seeks.
const STREAM_CACHE_STORAGE_BLOCK_BYTES = 2 * STREAM_CACHE_MB;
const STREAM_CACHE_LOW_BLOCK_BYTES = Math.max(4, Number(process.env.STREAM_CACHE_LOW_BLOCK_MB || 16) || 16) * STREAM_CACHE_MB;
const STREAM_CACHE_MID_BLOCK_BYTES = Math.max(8, Number(process.env.STREAM_CACHE_MID_BLOCK_MB || 16) || 16) * STREAM_CACHE_MB;
const STREAM_CACHE_HIGH_BLOCK_BYTES = Math.max(16, Number(process.env.STREAM_CACHE_HIGH_BLOCK_MB || 16) || 16) * STREAM_CACHE_MB;
// Never make FFmpeg wait for a 256 MB range before it receives its first byte.
// Small bounded responses turn a cold 4K REMUX start from a 20–30 second bulk
// download into a sub-two-second streaming hand-off.
const STREAM_CACHE_RESPONSE_MAX_BYTES = Math.max(32, Number(process.env.STREAM_CACHE_RESPONSE_MAX_MB || 128) || 128) * STREAM_CACHE_MB;
const STREAM_CACHE_LEAD_BYTES = Math.max(2, Number(process.env.STREAM_CACHE_LEAD_MB || 8) || 8) * STREAM_CACHE_MB;
const STREAM_CACHE_SEEK_BLOCK_BYTES = Math.max(2, Number(process.env.STREAM_CACHE_SEEK_BLOCK_MB || 4) || 4) * STREAM_CACHE_MB;
const STREAM_CACHE_SEEK_RESPONSE_BYTES = Math.max(16, Number(process.env.STREAM_CACHE_SEEK_RESPONSE_MB || 64) || 64) * STREAM_CACHE_MB;
// Four ordered range reads saturated the measured RD route without flooding a
// 90 Mbps connection. Foreground ranges always pre-empt these look-ahead jobs.
const STREAM_CACHE_FOREGROUND_CONCURRENCY = Math.max(2, Math.min(Number(process.env.STREAM_CACHE_FOREGROUND_CONCURRENCY || 8) || 8, 10));
const STREAM_CACHE_SEEK_CONCURRENCY = Math.max(2, Math.min(Number(process.env.STREAM_CACHE_SEEK_CONCURRENCY || 4) || 4, 6));
const STREAM_CACHE_BACKGROUND_BLOCKS = Math.max(1, Math.min(Number(process.env.STREAM_CACHE_BACKGROUND_BLOCKS || 2) || 2, 4));
const STREAM_CACHE_PREFETCH_CONCURRENCY = Math.max(2, Math.min(Number(process.env.STREAM_CACHE_PREFETCH_CONCURRENCY || 4) || 4, 6));
const STREAM_CACHE_PREFETCH_MAX_BYTES = Math.max(256, Number(process.env.STREAM_CACHE_PREFETCH_MAX_MB || 1024) || 1024) * STREAM_CACHE_MB;
const AUDIO_PREROLL_MAX_BYTES = Math.max(64, Number(process.env.AUDIO_PREROLL_MAX_MB || 192) || 192) * STREAM_CACHE_MB;
const AUDIO_PREROLL_MAX_WAIT_MS = Math.max(8_000, Number(process.env.AUDIO_PREROLL_MAX_WAIT_MS || 35_000) || 35_000);
const AUDIO_SPOOL_SEGMENT_BYTES = Math.max(1, Number(process.env.AUDIO_SPOOL_SEGMENT_MB || 2) || 2) * STREAM_CACHE_MB;
const AUDIO_SPOOL_MAX_LEAD_SECONDS = Math.max(30, Number(process.env.AUDIO_SPOOL_MAX_LEAD_SECONDS || 90) || 90);
const AUDIO_SPOOL_RESUME_LEAD_SECONDS = Math.max(15, Math.min(
  Number(process.env.AUDIO_SPOOL_RESUME_LEAD_SECONDS || 60) || 60,
  AUDIO_SPOOL_MAX_LEAD_SECONDS - 5
));
const AUDIO_REMUX_MAX_AGE_MS = Math.max(1, Number(process.env.AUDIO_REMUX_MAX_AGE_HOURS || 6) || 6) * 60 * 60 * 1000;
const SEGMENT_PLAYBACK_MAX_AGE_MS = Math.max(10, Number(process.env.SEGMENT_PLAYBACK_MAX_AGE_MINUTES || 45) || 45) * 60 * 1000;
// İlk kare için tek, tamamlanmış CMAF parçası yeterli. İki parça beklemek UHD
// remuxlarda açılışı gereksiz yere iki katına çıkarıyordu; devam tamponu FFmpeg
// ve hls.js tarafından oynatma sürerken doldurulur.
const SEGMENT_PLAYBACK_START_SEGMENTS = Math.max(1, Math.min(Number(process.env.SEGMENT_PLAYBACK_START_SEGMENTS || 1) || 1, 4));
const SEGMENT_PLAYBACK_START_TIMEOUT_MS = Math.max(20_000, Number(process.env.SEGMENT_PLAYBACK_START_TIMEOUT_MS || 90_000) || 90_000);
// 1.0x okuma hızı, ağdaki en küçük dalgalanmada oynatıcıyı canlı uca
// yetiştiriyordu. 1.5x; 41.8 Mbps UHD kaynakta yaklaşık 63 Mbps ister, 90 Mbps
// bağlantıda güvenli biçimde tampon büyütür ve bütün dosyayı indirmeye kalkmaz.
const SEGMENT_PLAYBACK_READ_RATE = Math.max(
  1,
  Math.min(Number(process.env.SEGMENT_PLAYBACK_READ_RATE || 1.5) || 1.5, 3)
);
const SEGMENT_PLAYBACK_NETWORK_BUDGET_MBPS = Math.max(
  10,
  Math.min(Number(process.env.SEGMENT_PLAYBACK_NETWORK_BUDGET_MBPS || 78) || 78, 500)
);
const SEGMENT_PLAYBACK_MAX_KEYFRAME_GAP_SECONDS = Math.max(4, Math.min(
  Number(process.env.SEGMENT_PLAYBACK_MAX_KEYFRAME_GAP_SECONDS || 14) || 14,
  30
));
const SEGMENT_PLAYBACK_MAX_START_SEGMENTS = Math.max(4, Math.min(
  Number(process.env.SEGMENT_PLAYBACK_MAX_START_SEGMENTS || 6) || 6,
  8
));
// 2 sn'lik segmentler: seek yanıtı hedef segment tanecikliğinde yarıya iner
// (daha az bayt indirilip daha erken dönülür). Pencereler zaman-eşdeğer:
// liste 20×2=40 sn ileri, silme eşiği 16×2=32 sn geri (4 sn'lik düzenle aynı).
const SEGMENT_PLAYBACK_TARGET_SECONDS = Math.max(2, Math.min(Number(process.env.SEGMENT_PLAYBACK_TARGET_SECONDS || 2) || 2, 6));
const SEGMENT_PLAYBACK_LIST_SIZE = Math.max(8, Math.min(Number(process.env.SEGMENT_PLAYBACK_LIST_SIZE || 20) || 20, 30));
// Geri pencere: -10/-30 geri sarmalar diskte kalan segmentlerle native kalsın
// diye eski segmentler daha geç silinir (16 segment × 2 sn ≈ 32 sn geri tampon).
const SEGMENT_PLAYBACK_DELETE_THRESHOLD = Math.max(2, Math.min(Number(process.env.SEGMENT_PLAYBACK_DELETE_THRESHOLD || 16) || 16, 24));
const STREAM_CACHE_MAX_BYTES = Math.max(1, Number(process.env.STREAM_CACHE_MAX_GB || 20) || 20) * 1024 * 1024 * 1024;
const CACHE_MIN_FREE_BYTES = Math.max(
  5,
  Number(process.env.SALI_CACHE_MIN_FREE_GB || 50) || 50
) * 1024 * 1024 * 1024;
const readCacheDiskFreeBytes = () => {
  try {
    fs.mkdirSync(CACHE_ROOT, { recursive: true });
    const stats = fs.statfsSync(CACHE_ROOT);
    return Number(stats.bavail) * Number(stats.bsize);
  } catch {
    return Number.POSITIVE_INFINITY;
  }
};
const streamCacheMaxAgeHours = Number(process.env.STREAM_CACHE_MAX_AGE_HOURS || 0) || 0;
// Zero means capacity-only LRU. Cache hits touch mtime, so the least recently
// used blocks are evicted only when the configured disk budget is full.
const STREAM_CACHE_MAX_AGE_MS = streamCacheMaxAgeHours > 0
  ? Math.max(1, streamCacheMaxAgeHours) * 60 * 60 * 1000
  : 0;
const streamCacheInflight = new Map();
let activeForegroundStreamRequests = 0;
let lastForegroundStreamAt = 0;
const STREAM_CACHE_ACTIVE_PIN_MS = Math.max(
  60_000,
  Number(process.env.STREAM_CACHE_ACTIVE_PIN_MINUTES || 10) * 60_000 || 10 * 60_000
);
const STORYBOARD_FOREGROUND_COOLDOWN_MS = Math.max(
  250,
  Number(process.env.STORYBOARD_FOREGROUND_COOLDOWN_MS || 900) || 900
);
const activeStoryboardControllers = new Set();
let localLibraryCache = {
  rootsKey: "",
  loadedAt: 0,
  entries: []
};
let localLibraryRebuildPromise = null;
const opensubtitlesSession = {
  token: "",
  baseUrl: OPENSUBTITLES_API_BASE,
  expiresAt: 0
};
const SESSION_TTL_MS = 1000 * 60 * 60 * 6;
const UPSTREAM_API_TIMEOUT_MS = Math.max(
  5_000,
  Number(process.env.UPSTREAM_API_TIMEOUT_MS || 20_000) || 20_000
);
const UPSTREAM_RANGE_TIMEOUT_MS = Math.max(
  15_000,
  Number(process.env.UPSTREAM_RANGE_TIMEOUT_MS || 45_000) || 45_000
);
const UPSTREAM_HEADER_TIMEOUT_MS = Math.max(
  5_000,
  Number(process.env.UPSTREAM_HEADER_TIMEOUT_MS || 15_000) || 15_000
);

const createUpstreamAbortSignal = (parentSignal = null, timeoutMs = UPSTREAM_API_TIMEOUT_MS) => {
  const timeoutSignal = AbortSignal.timeout(Math.max(1_000, Number(timeoutMs) || UPSTREAM_API_TIMEOUT_MS));
  if (!parentSignal) return timeoutSignal;
  if (parentSignal.aborted) return parentSignal;
  return AbortSignal.any([parentSignal, timeoutSignal]);
};

// On Windows child.kill() only guarantees that the immediate process receives
// a termination request. FFmpeg/ffprobe may still have inherited helpers or
// open pipe handles, which keeps rclone reads alive after a seek is cancelled.
// Terminate the complete process tree so a superseded playback operation cannot
// compete with the foreground request.
const terminateChildProcessTree = (child) => {
  if (!child || child.exitCode !== null || child.killed) return;
  const pid = Number(child.pid || 0);
  if (process.platform === "win32" && pid > 0) {
    spawnSync("taskkill.exe", ["/PID", String(pid), "/T", "/F"], {
      windowsHide: true,
      stdio: "ignore",
      timeout: 5_000
    });
    return;
  }
  try {
    child.kill("SIGKILL");
  } catch {
    // The process may have exited between the state check and termination.
  }
};

// Long media responses need a deadline only until headers arrive; a fixed
// total timeout would cut off healthy multi-hour playback. The returned
// disposer keeps caller cancellation wired for the lifetime of the body.
const fetchWithHeaderTimeout = async (url, init = {}, parentSignal = null, timeoutMs = UPSTREAM_HEADER_TIMEOUT_MS) => {
  const controller = new AbortController();
  const relayAbort = () => controller.abort(parentSignal?.reason);
  if (parentSignal?.aborted) relayAbort();
  else parentSignal?.addEventListener?.("abort", relayAbort, { once: true });
  const timer = setTimeout(
    () => controller.abort(new Error("Upstream response headers timed out.")),
    Math.max(1_000, Number(timeoutMs) || UPSTREAM_HEADER_TIMEOUT_MS)
  );
  timer.unref?.();
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    clearTimeout(timer);
    let disposed = false;
    return {
      response,
      dispose: () => {
        if (disposed) return;
        disposed = true;
        clearTimeout(timer);
        parentSignal?.removeEventListener?.("abort", relayAbort);
      },
      abort: () => controller.abort()
    };
  } catch (error) {
    clearTimeout(timer);
    parentSignal?.removeEventListener?.("abort", relayAbort);
    throw error;
  }
};

const tmdbImageUrl = (imagePath, size = "w780") => (
  imagePath ? `${TMDB_IMAGE_BASE}/${size}${imagePath}` : ""
);

const fetchTmdb = async (resourcePath, params = {}, options = {}) => {
  if (!TMDB_TOKEN) {
    const error = new Error("TMDB_TOKEN veya VITE_TMDB_TOKEN yapilandirilmamis.");
    error.status = 503;
    throw error;
  }

  const url = new URL(`${TMDB_API_BASE}${resourcePath}`);
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") {
      url.searchParams.set(key, String(value));
    }
  });

  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${TMDB_TOKEN}`,
      accept: "application/json"
    },
    signal: createUpstreamAbortSignal(options.signal, UPSTREAM_API_TIMEOUT_MS)
  });

  if (!response.ok) {
    const body = await response.text();
    const error = new Error(`TMDb istegi basarisiz: ${response.status}`);
    error.status = response.status >= 500 ? 502 : response.status;
    error.payload = body.slice(0, 600);
    throw error;
  }

  return response.json();
};

const getTmdbYear = (item = {}) => {
  const date = String(item.release_date || item.first_air_date || "");
  const year = Number(date.slice(0, 4));
  return Number.isFinite(year) && year > 0 ? year : null;
};

const mapMobileCatalogItem = (item = {}, forcedType = "") => {
  const type = forcedType || item.media_type || (item.first_air_date || item.name ? "tv" : "movie");
  const isShow = type === "tv";
  return {
    id: Number(item.id || 0),
    type: isShow ? "tv" : "movie",
    title: String((isShow ? item.name : item.title) || item.name || item.title || "Isimsiz"),
    originalTitle: String((isShow ? item.original_name : item.original_title) || item.original_name || item.original_title || ""),
    year: getTmdbYear(item),
    overview: String(item.overview || ""),
    rating: Number(Number(item.vote_average || 0).toFixed(1)),
    popularity: Number(item.popularity || 0),
    posterUrl: tmdbImageUrl(item.poster_path, "w780"),
    backdropUrl: tmdbImageUrl(item.backdrop_path, "w1280") || tmdbImageUrl(item.poster_path, "w780"),
    heroBackdropUrl: tmdbImageUrl(item.backdrop_path, "original") || tmdbImageUrl(item.poster_path, "w1280"),
    genreIds: Array.isArray(item.genre_ids) ? item.genre_ids.map(Number).filter(Number.isFinite) : []
  };
};

const mapMobileDetail = (item = {}, type = "movie") => {
  const base = mapMobileCatalogItem(item, type);
  const cast = Array.isArray(item.credits?.cast)
    ? item.credits.cast.slice(0, 20).map((person) => ({
        id: Number(person.id || 0),
        name: String(person.name || ""),
        character: String(person.character || ""),
        imageUrl: tmdbImageUrl(person.profile_path, "w300")
      }))
    : [];
  const videos = Array.isArray(item.videos?.results) ? item.videos.results : [];
  const trailer = videos.find((video) => video.site === "YouTube" && video.type === "Trailer") || videos[0];
  const runtime = type === "tv"
    ? Number(item.episode_run_time?.find((value) => Number(value) > 0) || 0)
    : Number(item.runtime || 0);

  return {
    ...base,
    genres: Array.isArray(item.genres) ? item.genres.map((genre) => String(genre.name || "")).filter(Boolean) : [],
    runtimeMinutes: runtime,
    certification: type === "tv"
      ? String(item.content_ratings?.results?.find((entry) => entry.iso_3166_1 === "TR")?.rating
        || item.content_ratings?.results?.find((entry) => entry.iso_3166_1 === "US")?.rating || "")
      : String(item.release_dates?.results?.find((entry) => entry.iso_3166_1 === "TR")?.release_dates?.find((entry) => entry.certification)?.certification
        || item.release_dates?.results?.find((entry) => entry.iso_3166_1 === "US")?.release_dates?.find((entry) => entry.certification)?.certification || ""),
    studios: (item.networks || item.production_companies || []).slice(0, 4).map((studio) => ({
      id: Number(studio.id || 0),
      name: String(studio.name || ""),
      logoUrl: tmdbImageUrl(studio.logo_path, "w300")
    })),
    seasons: type === "tv" && Array.isArray(item.seasons)
      ? item.seasons.filter((season) => Number(season.season_number) > 0).map((season) => ({
          number: Number(season.season_number),
          name: String(season.name || `${season.season_number}. Sezon`),
          episodeCount: Number(season.episode_count || 0),
          overview: String(season.overview || ""),
          posterUrl: tmdbImageUrl(season.poster_path, "w500"),
          airDate: String(season.air_date || "")
        }))
      : [],
    cast,
    trailerUrl: trailer?.key ? `https://www.youtube.com/watch?v=${trailer.key}` : "",
    imdbId: String(item.external_ids?.imdb_id || item.imdb_id || ""),
    similar: Array.isArray(item.similar?.results)
      ? item.similar.results.slice(0, 20).map((entry) => mapMobileCatalogItem(entry, type))
      : []
  };
};

const loadSourceBindings = () => {
  try {
    if (!fs.existsSync(SOURCE_BINDINGS_PATH)) return {};
    return JSON.parse(fs.readFileSync(SOURCE_BINDINGS_PATH, "utf8"));
  } catch {
    return {};
  }
};

let sourceBindings = loadSourceBindings();

const saveSourceBindings = () => {
  fs.mkdirSync(path.dirname(SOURCE_BINDINGS_PATH), { recursive: true });
  const tempPath = `${SOURCE_BINDINGS_PATH}.${process.pid}.tmp`;
  fs.writeFileSync(tempPath, `${JSON.stringify(sourceBindings, null, 2)}\n`);
  fs.renameSync(tempPath, SOURCE_BINDINGS_PATH);
};

const readPersistentJson = (filePath, fallback) => {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
    return parsed && typeof parsed === "object" ? parsed : fallback;
  } catch {
    return fallback;
  }
};

const writePersistentJson = (filePath, payload) => {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tempPath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  fs.renameSync(tempPath, filePath);
};

const cleanTimestamp = (value, fallback = Date.now()) => {
  const timestamp = Number(value || 0);
  return Number.isFinite(timestamp) && timestamp > 0 ? Math.floor(timestamp) : fallback;
};

const cleanText = (value, maxLength = 300) => String(value || "").trim().slice(0, maxLength);

const defaultSharedUserState = () => ({
  version: 2,
  revision: 0,
  updatedAt: 0,
  watchlist: {},
  watched: {},
  resumePoints: {},
  continueWatching: {},
  appliedOperations: {}
});

const normalizeSharedUserState = (value = {}) => {
  const fallback = defaultSharedUserState();
  return {
    ...fallback,
    ...value,
    version: 2,
    revision: Math.max(0, Number(value.revision || 0) || 0),
    updatedAt: Math.max(0, Number(value.updatedAt || 0) || 0),
    watchlist: value.watchlist && typeof value.watchlist === "object" ? value.watchlist : {},
    watched: value.watched && typeof value.watched === "object" ? value.watched : {},
    resumePoints: value.resumePoints && typeof value.resumePoints === "object" ? value.resumePoints : {},
    continueWatching: value.continueWatching && typeof value.continueWatching === "object" ? value.continueWatching : {},
    appliedOperations: value.appliedOperations && typeof value.appliedOperations === "object"
      ? value.appliedOperations
      : {}
  };
};

let sharedUserState = normalizeSharedUserState(
  readPersistentJson(SHARED_USER_STATE_PATH, defaultSharedUserState())
);

const saveSharedUserState = () => writePersistentJson(SHARED_USER_STATE_PATH, sharedUserState);

const defaultPairedDevices = () => ({ version: 1, devices: [] });
let pairedDevices = readPersistentJson(PAIRED_DEVICES_PATH, defaultPairedDevices());
if (!Array.isArray(pairedDevices.devices)) pairedDevices = defaultPairedDevices();

const savePairedDevices = () => writePersistentJson(PAIRED_DEVICES_PATH, pairedDevices);
const hashDeviceToken = (token) => createHash("sha256").update(String(token || "")).digest("hex");

let pairingCodeState = { code: "", expiresAt: 0 };
const issuePairingCode = (force = false) => {
  const now = Date.now();
  if (!force && pairingCodeState.code && pairingCodeState.expiresAt > now) return pairingCodeState;
  pairingCodeState = {
    code: String(randomInt(100000, 1000000)),
    expiresAt: now + 10 * 60 * 1000
  };
  return pairingCodeState;
};

const publicPairedDevice = (device) => ({
  id: cleanText(device?.id, 100),
  name: cleanText(device?.name, 80) || "Telefon",
  pairedAt: cleanTimestamp(device?.pairedAt, 0),
  lastSeenAt: cleanTimestamp(device?.lastSeenAt, 0)
});

const publicSharedUserState = (sync = undefined) => ({
  ok: true,
  version: 2,
  protocolVersion: 2,
  revision: sharedUserState.revision,
  updatedAt: sharedUserState.updatedAt,
  watchlistEntries: Object.values(sharedUserState.watchlist),
  watchedEntries: Object.values(sharedUserState.watched),
  resumePoints: Object.values(sharedUserState.resumePoints),
  continueWatching: Object.values(sharedUserState.continueWatching),
  ...(sync ? { sync } : {})
});

const mergeNewestEntry = (target, key, entry) => {
  if (!key) return false;
  const current = target[key];
  if (current && cleanTimestamp(current.updatedAt, 0) > cleanTimestamp(entry.updatedAt, 0)) return false;
  if (current && JSON.stringify(current) === JSON.stringify(entry)) return false;
  target[key] = entry;
  return true;
};

const mergeSharedUserState = (payload = {}) => {
  const envelope = payload && typeof payload === "object" ? payload : {};
  const patch = envelope.patch && typeof envelope.patch === "object" ? envelope.patch : envelope;
  const operationId = cleanText(envelope.operationId, 160);
  const clientId = cleanText(envelope.clientId, 120);
  const baseRevision = Math.max(0, Number(envelope.baseRevision || 0) || 0);
  const serverRevisionBeforeMerge = sharedUserState.revision;
  const previousOperation = operationId ? sharedUserState.appliedOperations[operationId] : null;
  if (previousOperation) {
    return publicSharedUserState({
      operationId,
      acknowledged: true,
      duplicate: true,
      appliedRevision: Math.max(0, Number(previousOperation.revision || 0) || 0),
      rebased: baseRevision < serverRevisionBeforeMerge
    });
  }

  let changed = false;
  const now = Date.now();

  for (const raw of Array.isArray(patch.watchlistEntries) ? patch.watchlistEntries.slice(0, 5000) : []) {
    const mediaId = cleanText(raw?.mediaId, 180);
    if (!mediaId) continue;
    changed = mergeNewestEntry(sharedUserState.watchlist, mediaId, {
      mediaId,
      added: raw?.added !== false,
      updatedAt: cleanTimestamp(raw?.updatedAt, now)
    }) || changed;
  }

  for (const raw of Array.isArray(patch.watchedEntries) ? patch.watchedEntries.slice(0, 10000) : []) {
    const mediaKey = cleanText(raw?.mediaKey, 220);
    if (!mediaKey) continue;
    changed = mergeNewestEntry(sharedUserState.watched, mediaKey, {
      mediaKey,
      watched: raw?.watched !== false,
      tmdbId: Math.max(0, Number(raw?.tmdbId || 0) || 0),
      seasonNumber: Math.max(0, Number(raw?.seasonNumber || 0) || 0) || null,
      episodeNumber: Math.max(0, Number(raw?.episodeNumber || 0) || 0) || null,
      updatedAt: cleanTimestamp(raw?.updatedAt || raw?.watchedAt, now)
    }) || changed;
  }

  for (const raw of Array.isArray(patch.resumePoints) ? patch.resumePoints.slice(0, 3000) : []) {
    const tmdbId = Math.max(0, Number(raw?.tmdbId || 0) || 0);
    const season = Math.max(0, Number(raw?.season || raw?.seasonNumber || 0) || 0);
    const episode = Math.max(0, Number(raw?.episode || raw?.episodeNumber || 0) || 0);
    if (!tmdbId || !season || !episode) continue;
    changed = mergeNewestEntry(sharedUserState.resumePoints, String(tmdbId), {
      tmdbId,
      season,
      episode,
      updatedAt: cleanTimestamp(raw?.updatedAt, now)
    }) || changed;
  }

  for (const raw of Array.isArray(patch.continueWatching) ? patch.continueWatching.slice(0, 200) : []) {
    const mediaKey = cleanText(raw?.mediaKey, 220);
    if (!mediaKey) continue;
    const durationMs = Math.max(0, Number(raw?.durationMs || 0) || 0);
    const progressMs = Math.max(0, Number(raw?.progressMs || 0) || 0);
    changed = mergeNewestEntry(sharedUserState.continueWatching, mediaKey, {
      mediaKey,
      tmdbId: Math.max(0, Number(raw?.tmdbId || 0) || 0),
      type: cleanText(raw?.type, 16) || "movie",
      title: cleanText(raw?.title, 240),
      originalTitle: cleanText(raw?.originalTitle, 240),
      year: Math.max(0, Number(raw?.year || 0) || 0) || null,
      posterUrl: cleanText(raw?.posterUrl, 1000),
      backdropUrl: cleanText(raw?.backdropUrl, 1000),
      seasonNumber: Math.max(0, Number(raw?.seasonNumber || 0) || 0) || null,
      episodeNumber: Math.max(0, Number(raw?.episodeNumber || 0) || 0) || null,
      episodeName: cleanText(raw?.episodeName, 240),
      runtimeMinutes: Math.max(0, Number(raw?.runtimeMinutes || Math.round(durationMs / 60000)) || 0),
      progressMs,
      durationMs,
      removed: raw?.removed === true,
      updatedAt: cleanTimestamp(raw?.updatedAt, now)
    }) || changed;
  }

  if (changed) {
    sharedUserState.revision += 1;
    sharedUserState.updatedAt = now;
  }

  if (operationId) {
    sharedUserState.appliedOperations[operationId] = {
      clientId,
      revision: sharedUserState.revision,
      appliedAt: now
    };
    const operationEntries = Object.entries(sharedUserState.appliedOperations);
    if (operationEntries.length > 2000) {
      sharedUserState.appliedOperations = Object.fromEntries(
        operationEntries
          .sort((left, right) => Number(right[1]?.appliedAt || 0) - Number(left[1]?.appliedAt || 0))
          .slice(0, 1500)
      );
    }
  }

  if (changed || operationId) saveSharedUserState();
  return publicSharedUserState(operationId ? {
    operationId,
    acknowledged: true,
    duplicate: false,
    appliedRevision: sharedUserState.revision,
    rebased: baseRevision < serverRevisionBeforeMerge
  } : undefined);
};

const getConfiguredLocalRoots = () => LOCAL_LIBRARY_ROOTS
  .map((root) => path.resolve(root))
  .filter((root, index, list) => root && list.indexOf(root) === index);

const getLocalLibraryRootsKey = () => getConfiguredLocalRoots().join("|");

const getLocalLibraryRootStatus = () => getConfiguredLocalRoots().map((root) => {
  try {
    const stat = fs.statSync(root);
    return {
      root,
      available: stat.isDirectory(),
      error: stat.isDirectory() ? null : "Root klasör değil."
    };
  } catch (error) {
    return {
      root,
      available: false,
      error: error?.code || error?.message || "Root erişilemiyor."
    };
  }
});

const normalizeLocalLibraryEntry = (entry = {}) => ({
  path: String(entry.path || ""),
  root: String(entry.root || ""),
  relativePath: String(entry.relativePath || ""),
  folderName: String(entry.folderName || ""),
  filename: String(entry.filename || ""),
  matchName: String(entry.matchName || ""),
  searchText: String(entry.searchText || ""),
  filesize: Number(entry.filesize || 0) || 0,
  modifiedAt: Number(entry.modifiedAt || 0) || 0
});

const loadLocalLibraryIndex = () => {
  try {
    if (!fs.existsSync(LOCAL_LIBRARY_INDEX_PATH)) return localLibraryCache;
    const payload = JSON.parse(fs.readFileSync(LOCAL_LIBRARY_INDEX_PATH, "utf8"));
    const entries = Array.isArray(payload?.entries)
      ? payload.entries.map(normalizeLocalLibraryEntry).filter((entry) => entry.path && entry.filename)
      : [];

    return {
      rootsKey: String(payload?.rootsKey || ""),
      loadedAt: Date.now(),
      scannedAt: Number(payload?.scannedAt || payload?.loadedAt || 0) || 0,
      entries
    };
  } catch {
    return localLibraryCache;
  }
};

const saveLocalLibraryIndex = (index) => {
  fs.mkdirSync(path.dirname(LOCAL_LIBRARY_INDEX_PATH), { recursive: true });
  const tempPath = `${LOCAL_LIBRARY_INDEX_PATH}.${process.pid}.tmp`;
  fs.writeFileSync(tempPath, `${JSON.stringify({
    version: 1,
    roots: LOCAL_LIBRARY_ROOTS,
    rootsKey: index.rootsKey,
    scannedAt: index.scannedAt,
    fileCount: index.entries.length,
    entries: index.entries
  }, null, 2)}\n`);
  fs.renameSync(tempPath, LOCAL_LIBRARY_INDEX_PATH);
};

localLibraryCache = loadLocalLibraryIndex();

app.use(express.json({ limit: "8mb" }));
app.disable("x-powered-by");

const normalizeRemoteAddress = (value = "") => String(value || "")
  .trim()
  .toLowerCase()
  .replace(/^::ffff:/, "");

const isPrivateNetworkAddress = (value = "") => {
  const address = normalizeRemoteAddress(value);
  if (!address || address === "::1" || address === "127.0.0.1" || address === "localhost") return true;
  if (address.startsWith("10.") || address.startsWith("192.168.")) return true;
  if (address.startsWith("fe80:") || address.startsWith("fc") || address.startsWith("fd")) return true;
  const match = address.match(/^172\.(\d{1,3})\./);
  return Boolean(match && Number(match[1]) >= 16 && Number(match[1]) <= 31);
};

const isLoopbackAddress = (value = "") => {
  const address = normalizeRemoteAddress(value);
  return !address || address === "::1" || address === "127.0.0.1" || address === "localhost";
};

const getRequestDeviceToken = (req) => {
  const authorization = String(req.get("authorization") || "").trim();
  if (/^Bearer\s+/i.test(authorization)) return authorization.replace(/^Bearer\s+/i, "").trim();
  return cleanText(req.get("x-sali-device-token"), 300);
};

const getAuthenticatedDevice = (req) => {
  if (isLoopbackAddress(req.socket?.remoteAddress || "")) {
    return { id: "desktop", name: "Sali Cinema PC", loopback: true };
  }
  const token = getRequestDeviceToken(req);
  if (!token) return null;
  const tokenHash = hashDeviceToken(token);
  return pairedDevices.devices.find((device) => device.tokenHash === tokenHash) || null;
};

const canonicalizeRequestPath = (value = "") => {
  let pathname = String(value || "").trim();
  try {
    pathname = decodeURIComponent(pathname);
  } catch {
    // Express will reject malformed encodings at route matching time. Keep the
    // undecoded value here so it can never become an auth bypass.
  }
  pathname = pathname.replace(/\\/g, "/").replace(/\/{2,}/g, "/");
  if (pathname.length > 1) pathname = pathname.replace(/\/+$/, "");
  return pathname.toLowerCase();
};

const requirePairedDevice = (req, res, next) => {
  const device = getAuthenticatedDevice(req);
  if (!device) {
    return res.status(401).json({
      ok: false,
      error: "Bu telefon PC ile eslestirilmemis. Profil > Cihaz eslestirme alanina PC kodunu gir."
    });
  }
  req.saliDevice = device;
  if (!device.loopback) {
    const now = Date.now();
    if (now - cleanTimestamp(device.lastSeenAt, 0) >= 60_000) {
      device.lastSeenAt = now;
      savePairedDevices();
    }
  }
  return next();
};

const sensitiveRequestBuckets = new Map();
const pairingClaimBuckets = new Map();
const SENSITIVE_REQUEST_WINDOW_MS = 60_000;
const SENSITIVE_REQUEST_LIMIT = 90;
const PAIRING_CLAIM_LIMIT = 8;

app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");

  const remoteAddress = req.socket?.remoteAddress || "";
  const canonicalPath = canonicalizeRequestPath(req.path);
  if (!isPrivateNetworkAddress(remoteAddress)) {
    return res.status(403).json({ ok: false, error: "Sali Cinema yalnizca yerel agdan kullanilabilir." });
  }

  const isRealDebridRequest = canonicalPath === "/api/real-debrid"
    || canonicalPath.startsWith("/api/real-debrid/");
  const isPublicRealDebridHealth = req.method === "GET" && canonicalPath === "/api/real-debrid/health";
  if (isRealDebridRequest && !isPublicRealDebridHealth) {
    const device = getAuthenticatedDevice(req);
    if (!device) {
      return res.status(401).json({ ok: false, error: "Bu medya isteği için telefon eşleştirmesi gerekli." });
    }
    req.saliDevice = device;
  }

  const isRateLimitedMediaRequest = isRealDebridRequest && (
    !["GET", "HEAD", "OPTIONS"].includes(req.method)
    || canonicalPath.includes("/transcode-audio/")
    || canonicalPath.includes("/preview-frame/")
  );
  if (isRateLimitedMediaRequest) {
    const key = normalizeRemoteAddress(remoteAddress) || "local";
    const now = Date.now();
    const bucket = sensitiveRequestBuckets.get(key);
    if (!bucket || now - bucket.startedAt >= SENSITIVE_REQUEST_WINDOW_MS) {
      sensitiveRequestBuckets.set(key, { startedAt: now, count: 1 });
    } else {
      bucket.count += 1;
      if (bucket.count > SENSITIVE_REQUEST_LIMIT) {
        res.setHeader("Retry-After", "60");
        return res.status(429).json({ ok: false, error: "Cok fazla kaynak istegi gonderildi. Bir dakika sonra tekrar dene." });
      }
    }
  }

  if (
    req.method === "POST"
    && ["/api/subtitles/cache", "/api/subtitles/catalog", "/api/subtitles/generate-turkish"].includes(canonicalPath)
    && !getAuthenticatedDevice(req)
  ) {
    return res.status(401).json({ ok: false, error: "Bu altyazı işlemi için telefon eşleştirmesi gerekli." });
  }

  if (req.method === "POST" && canonicalPath === "/api/pairing/claim") {
    const key = normalizeRemoteAddress(remoteAddress) || "local";
    const now = Date.now();
    const bucket = pairingClaimBuckets.get(key);
    if (!bucket || now - bucket.startedAt >= SENSITIVE_REQUEST_WINDOW_MS) {
      pairingClaimBuckets.set(key, { startedAt: now, count: 1 });
    } else {
      bucket.count += 1;
      if (bucket.count > PAIRING_CLAIM_LIMIT) {
        res.setHeader("Retry-After", "60");
        return res.status(429).json({ ok: false, error: "Çok fazla eşleştirme denemesi yapıldı. Bir dakika sonra tekrar dene." });
      }
    }
  }

  return next();
});

const safeSlugPattern = /^[a-z0-9_-]+$/;

const isSafeAiSubtitleSlug = (value = "") => safeSlugPattern.test(String(value || ""));

const normalizeAiSubtitleTitleSlug = (value = "") => {
  const searchable = String(value || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\bs\d{1,2}e\d{1,2}\b.*$/i, "")
    .replace(/\b\d{1,2}x\d{1,2}\b.*$/i, "")
    .replace(/\s+/g, " ")
    .trim();

  if (/\bkey\b.*\bpeele\b/.test(searchable)) return "key_and_peele";
  if (/\bthe\b.*\bwire\b/.test(searchable)) return "the_wire";

  return searchable
    .replace(/\bseason\s+\d+\b.*$/i, "")
    .replace(/\bepisode\s+\d+\b.*$/i, "")
    .replace(/\s+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");
};

const isPathInside = (basePath, targetPath) => {
  const base = path.resolve(basePath);
  const target = path.resolve(targetPath);
  const relative = path.relative(base, target);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
};

const toProjectRelativePath = (targetPath) => path.relative(__dirname, path.resolve(targetPath)).replace(/\\/g, "/");

const readJsonFile = (filePath) => {
  try {
    return {
      ok: true,
      data: JSON.parse(fs.readFileSync(filePath, "utf8"))
    };
  } catch (error) {
    return {
      ok: false,
      error: error.message || "JSON okunamadi."
    };
  }
};

const getAiSubtitleIndex = () => {
  if (!fs.existsSync(AI_SUBTITLE_LIBRARY_INDEX_PATH)) {
    return {
      ok: false,
      error: "AI subtitle library index not found"
    };
  }

  const parsed = readJsonFile(AI_SUBTITLE_LIBRARY_INDEX_PATH);
  if (!parsed.ok) {
    return {
      ok: false,
      error: `AI subtitle library index parse error: ${parsed.error}`
    };
  }

  return {
    ok: true,
    index: parsed.data,
    items: Array.isArray(parsed.data?.items) ? parsed.data.items : []
  };
};

const parseAiSubtitleQuery = (query = {}) => {
  const title = String(query.title || "").trim();
  const language = String(query.language || "tr").trim();
  const season = Number(query.season);
  const episode = Number(query.episode);

  if (!isSafeAiSubtitleSlug(title)) {
    return { ok: false, status: 400, error: "Invalid title slug" };
  }

  if (!isSafeAiSubtitleSlug(language)) {
    return { ok: false, status: 400, error: "Invalid language slug" };
  }

  if (!Number.isInteger(season) || season < 1 || season > 999) {
    return { ok: false, status: 400, error: "Invalid season number" };
  }

  if (!Number.isInteger(episode) || episode < 1 || episode > 9999) {
    return { ok: false, status: 400, error: "Invalid episode number" };
  }

  return { ok: true, title, season, episode, language };
};

const aiSubtitleEpisodeDir = ({ title, season, episode }) => {
  const seasonPart = `season_${String(season).padStart(2, "0")}`;
  const episodePart = `episode_${String(episode).padStart(2, "0")}`;
  return path.join(AI_SUBTITLE_LIBRARY_ROOT, title, seasonPart, episodePart);
};

const aiSubtitleReviewEpisodeDir = ({ title, season, episode }) => {
  const seasonPart = `season_${String(season).padStart(2, "0")}`;
  const episodePart = `episode_${String(episode).padStart(2, "0")}`;
  return path.join(AI_SUBTITLE_REVIEW_ROOT, title, seasonPart, episodePart);
};

const toFiniteNumberOrNull = (value) => {
  const numberValue = Number(value);
  return Number.isFinite(numberValue) ? numberValue : null;
};

const sanitizeWatchReportCue = (cue = {}) => {
  const ids = Array.isArray(cue?.ids)
    ? cue.ids.map((value) => Number(value)).filter((value) => Number.isInteger(value) && value > 0)
    : [];
  return {
    ids,
    start: toFiniteNumberOrNull(cue?.start),
    end: toFiniteNumberOrNull(cue?.end),
    text: String(cue?.text || "").slice(0, 2000)
  };
};

const readWatchReports = (pathName, query) => {
  if (!fs.existsSync(pathName)) {
    return {
      title: query.title,
      season: query.season,
      episode: query.episode,
      items: []
    };
  }
  try {
    const payload = JSON.parse(fs.readFileSync(pathName, "utf8"));
    if (Array.isArray(payload)) {
      return {
        title: query.title,
        season: query.season,
        episode: query.episode,
        items: payload
      };
    }
    if (payload && Array.isArray(payload.items)) return payload;
  } catch {
    return {
      title: query.title,
      season: query.season,
      episode: query.episode,
      items: []
    };
  }
  return {
    title: query.title,
    season: query.season,
    episode: query.episode,
    items: []
  };
};

const getAiSubtitleFileVersion = (query) => {
  try {
    const subtitlePath = path.join(aiSubtitleEpisodeDir(query), `${query.language}.ai.srt`);
    if (!isPathInside(AI_SUBTITLE_LIBRARY_ROOT, subtitlePath) || !fs.existsSync(subtitlePath)) return "";
    return String(Math.floor(fs.statSync(subtitlePath).mtimeMs));
  } catch {
    return "";
  }
};

const withAiSubtitleVersion = (url, query) => {
  const version = getAiSubtitleFileVersion(query);
  return version ? `${url}&v=${encodeURIComponent(version)}` : url;
};

const readAiSubtitleEpisodeFiles = (query) => {
  const episodeDir = aiSubtitleEpisodeDir(query);
  if (!isPathInside(AI_SUBTITLE_LIBRARY_ROOT, episodeDir)) {
    return { ok: false, status: 400, error: "Invalid subtitle path" };
  }

  const metadataPath = path.join(episodeDir, "metadata.json");
  const qualityPath = path.join(episodeDir, "quality.json");
  const subtitlePath = path.join(episodeDir, `${query.language}.ai.srt`);

  if (!isPathInside(AI_SUBTITLE_LIBRARY_ROOT, metadataPath)
    || !isPathInside(AI_SUBTITLE_LIBRARY_ROOT, qualityPath)
    || !isPathInside(AI_SUBTITLE_LIBRARY_ROOT, subtitlePath)) {
    return { ok: false, status: 400, error: "Invalid subtitle file path" };
  }

  if (!fs.existsSync(metadataPath) || !fs.existsSync(qualityPath)) {
    return { ok: true, found: false };
  }

  const metadata = readJsonFile(metadataPath);
  if (!metadata.ok) {
    return { ok: false, status: 500, error: `AI subtitle metadata parse error: ${metadata.error}` };
  }

  const quality = readJsonFile(qualityPath);
  if (!quality.ok) {
    return { ok: false, status: 500, error: `AI subtitle quality parse error: ${quality.error}` };
  }

  return {
    ok: true,
    found: true,
    metadata: metadata.data,
    quality: quality.data,
    path: subtitlePath,
    subtitleExists: fs.existsSync(subtitlePath)
  };
};

const findAiSubtitleLibraryItem = (query) => {
  const index = getAiSubtitleIndex();
  if (!index.ok) return { ok: false, error: index.error };

  const item = index.items.find((entry) => (
    String(entry?.title || "") === query.title
      && Number(entry?.season) === query.season
      && Number(entry?.episode) === query.episode
      && String(entry?.language || "") === query.language
  ));

  return { ok: true, item: item || null, index };
};

const aiSubtitleFileUrl = (query) => withAiSubtitleVersion(
  `/api/ai-subtitles/file?title=${encodeURIComponent(query.title)}`
  + `&season=${encodeURIComponent(String(query.season))}`
  + `&episode=${encodeURIComponent(String(query.episode))}`
  + `&language=${encodeURIComponent(query.language)}`,
  query
);

const aiSubtitleVttUrl = (query) => withAiSubtitleVersion(
  `/api/ai-subtitles/vtt?title=${encodeURIComponent(query.title)}`
  + `&season=${encodeURIComponent(String(query.season))}`
  + `&episode=${encodeURIComponent(String(query.episode))}`
  + `&language=${encodeURIComponent(query.language)}`,
  query
);

const aiSubtitleDownloadName = ({ title, season, episode, language }) => (
  `${title}_s${String(season).padStart(2, "0")}e${String(episode).padStart(2, "0")}.${language}.ai.srt`
);

const aiSubtitleVttDownloadName = ({ title, season, episode, language }) => (
  `${title}_s${String(season).padStart(2, "0")}e${String(episode).padStart(2, "0")}.${language}.ai.vtt`
);

const parseSubtitleTimestampSeconds = (value = "") => {
  const match = String(value).trim().match(/^((?:\d{1,2}:)?\d{2}:\d{2})[,.](\d{1,3})$/);
  if (!match) return null;
  const parts = match[1].split(":").map(Number);
  const hours = parts.length === 3 ? parts[0] : 0;
  const minutes = parts.length === 3 ? parts[1] : parts[0];
  const seconds = parts.length === 3 ? parts[2] : parts[1];
  return hours * 3600
    + minutes * 60
    + seconds
    + Number(String(match[2]).padEnd(3, "0").slice(0, 3)) / 1000;
};

const formatVttTimestamp = (seconds = 0) => {
  const totalMilliseconds = Math.max(0, Math.round(Number(seconds || 0) * 1000));
  const hours = Math.floor(totalMilliseconds / 3_600_000);
  const minutes = Math.floor((totalMilliseconds % 3_600_000) / 60_000);
  const wholeSeconds = Math.floor((totalMilliseconds % 60_000) / 1000);
  const milliseconds = totalMilliseconds % 1000;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(wholeSeconds).padStart(2, "0")}.${String(milliseconds).padStart(3, "0")}`;
};

const shiftSubtitleTimingLine = (line = "", playbackStartSeconds = 0) => {
  const match = String(line).match(/^\s*((?:\d{1,2}:)?\d{2}:\d{2}[,.]\d{1,3})\s*-->\s*((?:\d{1,2}:)?\d{2}:\d{2}[,.]\d{1,3})(.*)$/);
  if (!match) return "";

  const start = parseSubtitleTimestampSeconds(match[1]);
  const end = parseSubtitleTimestampSeconds(match[2]);
  if (start === null || end === null) return "";

  const offset = Math.max(0, Number(playbackStartSeconds || 0));
  const shiftedEnd = end - offset;
  if (shiftedEnd <= 0) return "";

  return `${formatVttTimestamp(Math.max(0, start - offset))} --> ${formatVttTimestamp(shiftedEnd)}${match[3] || ""}`;
};

const convertSrtToVtt = (content = "", playbackStartSeconds = 0) => {
  const normalized = String(content || "")
    .replace(/^\uFEFF/, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .trim();

  if (!normalized) return "WEBVTT\n\n";

  const blocks = normalized
    .split(/\n{2,}/)
    .map((block) => {
      const lines = block
        .split("\n")
        .map((line) => line.trimEnd())
        .filter((line, index, allLines) => line.trim() || index < allLines.length - 1);
      const timingIndex = lines.findIndex((line) => line.includes("-->"));
      if (timingIndex === -1) return null;

      const timingLine = shiftSubtitleTimingLine(lines[timingIndex], playbackStartSeconds);
      if (!timingLine) return null;
      const textLines = lines.slice(timingIndex + 1);
      return [timingLine, ...textLines].join("\n").trimEnd();
    })
    .filter(Boolean);

  return `WEBVTT\n\n${blocks.join("\n\n")}\n`;
};

const setAiSubtitleNoStoreHeaders = (res) => {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");
};

const countAiSubtitleQualityIssue = (value) => {
  if (Array.isArray(value)) return value.length;
  const count = Number(value || 0);
  return Number.isFinite(count) && count > 0 ? count : 0;
};

const getAiSubtitleCandidateQuality = (metadata = {}, quality = {}) => ({
  cue_count: Number(quality.cue_count || metadata.cue_count || 0) || 0,
  structure_errors: countAiSubtitleQualityIssue(quality.structure_errors),
  mojibake_warnings: countAiSubtitleQualityIssue(quality.mojibake_warnings),
  reasoning_leaks: countAiSubtitleQualityIssue(quality.reasoning_leaks)
});

const isAiSubtitleCandidateReady = ({ metadata = {}, quality = {}, subtitleExists = false }) => {
  const candidateQuality = getAiSubtitleCandidateQuality(metadata, quality);
  return {
    ready: metadata.status === "ready"
      && subtitleExists
      && candidateQuality.cue_count > 0
      && candidateQuality.structure_errors === 0
      && candidateQuality.mojibake_warnings === 0
      && candidateQuality.reasoning_leaks === 0,
    quality: candidateQuality
  };
};

const buildAiSubtitleCandidate = (query, files) => {
  const metadata = files.metadata || {};
  const { quality } = isAiSubtitleCandidateReady(files);

  return {
    id: `ai-local-${query.title}-s${String(query.season).padStart(2, "0")}e${String(query.episode).padStart(2, "0")}-${query.language}`,
    kind: "subtitle",
    type: metadata.subtitle_type || "ai_generated",
    provider: metadata.source || "ai-local",
    label: "AI T\u00fcrk\u00e7e Altyaz\u0131",
    language: query.language,
    title: query.title,
    season: query.season,
    episode: query.episode,
    profile: metadata.profile || "",
    status: metadata.status || "ready",
    quality,
    url: aiSubtitleFileUrl(query),
    srt_url: aiSubtitleFileUrl(query),
    vtt_url: aiSubtitleVttUrl(query),
    source_priority: "fallback",
    is_official: false,
    is_human: false,
    is_ai: true
  };
};

const getAiSubtitleFallbackCandidateItems = (query) => {
  const indexResult = findAiSubtitleLibraryItem(query);
  if (!indexResult.ok) {
    return { ok: false, status: 404, error: indexResult.error };
  }

  if (!indexResult.item) {
    return { ok: true, found: false, items: [] };
  }

  const files = readAiSubtitleEpisodeFiles(query);
  if (!files.ok) {
    return { ok: false, status: files.status || 500, error: files.error };
  }

  if (!files.found || !files.subtitleExists) {
    return { ok: true, found: false, items: [] };
  }

  const readiness = isAiSubtitleCandidateReady(files);
  if (!readiness.ready) {
    return {
      ok: true,
      found: false,
      items: [],
      blocked_reason: "quality_check_failed",
      quality: readiness.quality
    };
  }

  return {
    ok: true,
    found: true,
    items: [
      buildAiSubtitleCandidate(query, files)
    ]
  };
};

const getAiSubtitleQueryFromSubtitleCatalog = (query = {}) => {
  const episodeText = [
    query.mediaKey,
    query.title,
    query.originalTitle,
    query.filename,
    query.subtitle
  ].filter(Boolean).join(" ");
  const seasonEpisodeMatch = episodeText.match(/\bS(\d{1,2})\s*E(\d{1,3})\b/i)
    || episodeText.match(/\b(\d{1,2})x(\d{1,3})\b/i);
  const season = Number(query.seasonNumber || query.season || seasonEpisodeMatch?.[1] || 0);
  const episode = Number(query.episodeNumber || query.episode || seasonEpisodeMatch?.[2] || 0);
  const title = normalizeAiSubtitleTitleSlug(query.originalTitle || query.title || query.filename || "");
  const language = normalizeAiSubtitleTitleSlug(query.language || "tr") || "tr";

  if (!title || !Number.isInteger(season) || season < 1 || !Number.isInteger(episode) || episode < 1) {
    return null;
  }

  const parsed = parseAiSubtitleQuery({ title, season, episode, language });
  return parsed.ok ? parsed : null;
};

const getLocalAiSubtitleTrackForCatalog = (query = {}) => {
  const aiQuery = getAiSubtitleQueryFromSubtitleCatalog(query);
  if (!aiQuery) return null;

  const result = getAiSubtitleFallbackCandidateItems(aiQuery);
  const candidate = result.ok ? result.items?.[0] : null;
  if (!candidate?.vtt_url) return null;

  return {
    id: `ai-library-${candidate.id}`,
    label: candidate.label || "AI Turkce Altyazi",
    language: candidate.language || "tr",
    source: "ai",
    url: candidate.vtt_url
  };
};

const appendLocalAiSubtitleTrack = (tracks = [], query = {}) => {
  const aiTrack = getLocalAiSubtitleTrackForCatalog(query);
  if (!aiTrack) return tracks;
  if (tracks.some((track) => track.id === aiTrack.id || track.url === aiTrack.url)) return tracks;
  const hasNonAiTurkishTrack = tracks.some((track) => (
    track.source !== "ai" && /^(tr|tur|turkish)$/i.test(String(track.language || "").trim())
  ));
  return hasNonAiTurkishTrack ? [...tracks, aiTrack] : [aiTrack, ...tracks];
};

const isAiSubtitleOptInEnabled = (query = {}) => (
  /^(1|true|yes|on)$/i.test(String(query.includeAiSubtitles || "").trim())
    || /^(1|true|yes|on)$/i.test(String(query.aiSubtitleFallback || "").trim())
);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const canUsePort = (port) => new Promise((resolve) => {
  const tester = net.createServer()
    .once("error", () => resolve(false))
    .once("listening", () => {
      tester.close(() => resolve(true));
    })
    .listen(port, "127.0.0.1");
});

const findAvailablePort = async (startPort, attempts = 20) => {
  for (let offset = 0; offset < attempts; offset += 1) {
    const port = startPort + offset;
    if (await canUsePort(port)) return port;
  }

  return startPort;
};

const getBearerToken = (requestToken) => {
  const token = typeof requestToken === "string" ? requestToken.trim() : "";
  return token || (process.env.REAL_DEBRID_TOKEN || "").trim();
};

const getAllDebridToken = (requestToken) => {
  const token = typeof requestToken === "string" ? requestToken.trim() : "";
  return token || String(process.env.ALLDEBRID_API_KEY || "").trim();
};

const getRealDebridErrorMessage = (payload, status) => {
  const apiError = String(payload?.error || payload?.message || "").trim();
  const normalizedError = apiError.toLowerCase();

  if (normalizedError === "permission_denied") {
    return "Real-Debrid bu isleme izin vermedi. Hesap Premium degil veya Premium suresi bitmis olabilir.";
  }

  if (normalizedError === "infringing_file") {
    return "Bu kaynak Real-Debrid tarafindan engellenmis veya kaldirilmis. Sistem baska bir kaynak denemeli.";
  }

  return apiError || `Real-Debrid API error ${status}`;
};

const isRejectedRealDebridSourceError = (error) => {
  const haystack = `${error?.message || ""} ${JSON.stringify(error?.payload || {})}`.toLowerCase();
  return [
    "infringing_file",
    "engellenmis veya kaldirilmis",
    "hoster_unsupported",
    "hoster_unavailable",
    "file_unavailable"
  ].some((needle) => haystack.includes(needle));
};

const rdFetch = async (pathname, token, init = {}) => {
  const response = await fetch(`${RD_API_BASE}${pathname}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init.headers || {})
    },
    signal: createUpstreamAbortSignal(init.signal, UPSTREAM_API_TIMEOUT_MS)
  });

  const text = await response.text();
  let payload = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = { message: text };
    }
  }

  if (!response.ok) {
    const message = getRealDebridErrorMessage(payload, response.status);
    const error = new Error(message);
    error.status = response.status;
    error.payload = payload;
    throw error;
  }

  return payload;
};

const formBody = (entries) => {
  const body = new URLSearchParams();
  Object.entries(entries).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") {
      body.set(key, String(value));
    }
  });
  return body;
};

const isMagnet = (link) => /^magnet:\?/i.test(link);

const getMagnetInfoHash = (link = "") => {
  if (!isMagnet(link)) return "";
  try {
    const params = new URL(String(link)).searchParams;
    const xt = String(params.get("xt") || "");
    return xt.replace(/^urn:btih:/i, "").trim().toLowerCase();
  } catch {
    const match = String(link).match(/[?&]xt=urn:btih:([^&]+)/i);
    return decodeURIComponent(match?.[1] || "").trim().toLowerCase();
  }
};

const isCometPlaybackUrl = (link = "") => {
  try {
    const url = new URL(String(link));
    const hostname = url.hostname.toLowerCase();
    return hostname.startsWith("comet.") && url.pathname.startsWith("/playback/");
  } catch {
    return false;
  }
};

const isTorrentioRealDebridPlaybackUrl = (link = "") => {
  try {
    const url = new URL(String(link));
    const hostname = url.hostname.toLowerCase();
    const parts = url.pathname.split("/").filter(Boolean);
    return (
      url.protocol === "https:" &&
      hostname === "torrentio.strem.fun" &&
      parts[0] === "resolve" &&
      parts[1] === "realdebrid" &&
      parts.length >= 6
    );
  } catch {
    return false;
  }
};

const isTrustedPlaybackRelayUrl = (link = "") => (
  isCometPlaybackUrl(link) || isTorrentioRealDebridPlaybackUrl(link)
);

const getPlaybackRelayName = (link = "") => {
  try {
    const url = new URL(String(link));
    const queryName = url.searchParams.get("name");
    if (queryName) return queryName;
    const lastPart = url.pathname.split("/").filter(Boolean).at(-1) || "";
    return decodeURIComponent(lastPart.replace(/\+/g, " "));
  } catch {
    return "";
  }
};

const getCometPlaybackName = (link = "") => {
  try {
    const url = new URL(String(link));
    return url.searchParams.get("name") || "";
  } catch {
    return "";
  }
};

const normalizeStreamProxyError = (body = "", contentType = "") => {
  const text = String(body || "").trim();
  const compact = text
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const haystack = `${contentType} ${text}`.toLowerCase();

  if (haystack.includes("infringing_file")) {
    return {
      status: 451,
      message: "Comet bu kaynağı telif/blok nedeniyle oynatmıyor. Başka kaynak seçmen gerekiyor. Ref: INFRINGING_FILE"
    };
  }

  if (haystack.includes("hoster_unsupported")) {
    return {
      status: 422,
      message: "Bu kaynak sağlayıcı tarafından desteklenmiyor. Başka Comet/RD kaynağı seç."
    };
  }

  if (haystack.includes("couldn't start this stream") || haystack.includes("couldn\\'t start this stream")) {
    return {
      status: 422,
      message: compact || "Comet bu stream'i başlatamadı. Başka kaynak seç."
    };
  }

  return {
    status: 502,
    message: compact || "Stream sağlayıcı video yerine hata cevabı döndürdü."
  };
};

const isVideoFile = (file) => {
  const name = String(file?.path || file?.filename || file?.name || "").toLowerCase();
  return /\.(mkv|mp4|m4v|webm|avi|mov|wmv|ts)$/i.test(name);
};

const getAudioCompatibility = (value = "") => {
  const name = String(value).toLowerCase();

  if (/(truehd|dts[\s._-]?(?:hd|ma|x)?|dts-x|dtsx|mlp)/i.test(name)) {
    return {
      status: "unsupported",
      reason: "Bu kaynak DTS/TrueHD ses icerebilir. Tarayici bu sesi cozemeyebilir."
    };
  }

  if (/(eac3|e-ac-3|ddp|dd\+|dd(?:[ ._-]?(?:2(?:\.0)?|5(?:\.1)?|7(?:\.1)?))|ac3|dolby[ ._-]?digital)/i.test(name)) {
    return {
      status: "unsupported",
      reason: "Bu kaynak Dolby Digital / DDP / E-AC3 ses icerebilir. Tarayici sessiz oynatabilir; AAC ses modu kullanilmali."
    };
  }

  if (/(aac|opus|mp3)/i.test(name)) {
    return {
      status: "likely",
      reason: "Ses codec tarayici icin daha uygun gorunuyor."
    };
  }

  return {
    status: "unknown",
    reason: "Ses codec dosya adindan anlasilamadi."
  };
};

const SUPPORTED_SUBTITLE_CODECS = new Set(["subrip", "srt", "ass", "ssa", "webvtt", "mov_text"]);

const getSubtitleLanguageLabel = (language = "") => {
  const code = String(language || "").trim().toLowerCase();
  const labels = {
    tur: "Turkce",
    tr: "Turkce",
    eng: "English",
    en: "English",
    und: "Bilinmeyen"
  };

  return labels[code] || (code ? code.toUpperCase() : "Bilinmeyen");
};

const sanitizeSubtitleSegment = (value = "") => {
  const safe = String(value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\w.-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 90);

  return safe || "unknown";
};

const composeSubtitleCacheKey = (base, sourcePart = "") => {
  const safeBase = sanitizeSubtitleSegment(base).slice(0, 48);
  const rawSource = String(sourcePart || "").trim();
  const safeSource = rawSource ? sanitizeSubtitleSegment(rawSource).slice(0, 40) : "";
  return safeSource ? `${safeBase}--${safeSource}` : safeBase;
};

const subtitleCacheKeyFrom = ({
  mediaKey = "",
  type = "movie",
  tmdbId = "",
  title = "",
  originalTitle = "",
  year = "",
  filename = "",
  filesize = "",
  sourceHash = "",
  sourceFingerprint = ""
  } = {}) => {
  const sourcePart = sourceHash
    ? `hash-${sourceHash}`
    : sourceFingerprint
      ? sourceFingerprint
      : filename
        ? `file-${sanitizeSubtitleSegment(`${filename}-${filesize || ""}`).slice(0, 70)}`
        : "";
  const directKey = String(mediaKey || "").trim();
  if (directKey) {
    return composeSubtitleCacheKey(directKey, sourcePart);
  }

  const tmdb = String(tmdbId || "").trim();
  if (tmdb) {
    const base = `${type || "media"}-tmdb-${tmdb}`;
    return composeSubtitleCacheKey(base, sourcePart);
  }

  const name = originalTitle || title || filename || "media";
  const base = `${type || "media"}-${name}-${year || ""}`;
  return composeSubtitleCacheKey(base, sourcePart);
};

const getSubtitleCacheDir = (cacheKey) => path.join(SUBTITLE_CACHE_PATH, sanitizeSubtitleSegment(cacheKey));

const resolveSubtitleCacheFile = (cacheKey, fileName) => {
  const baseDir = path.resolve(getSubtitleCacheDir(cacheKey));
  const target = path.resolve(baseDir, fileName);
  const relative = path.relative(baseDir, target);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) return null;
  return target;
};

const subtitleCacheKeysFrom = (query = {}) => {
  const exactKey = subtitleCacheKeyFrom(query);
  const seasonNumber = Number(query.seasonNumber || 0) || 0;
  const episodeNumber = Number(query.episodeNumber || 0) || 0;
  const episodeCode = seasonNumber > 0 && episodeNumber > 0
    ? `S${String(seasonNumber).padStart(2, "0")}E${String(episodeNumber).padStart(2, "0")}`
    : "";
  const directMediaKey = String(query.mediaKey || "").trim();
  const genericMediaKey = episodeCode && directMediaKey && !parseEpisodeNumbersFromValue(directMediaKey).episodeNumber
    ? `${directMediaKey}:${episodeCode}`
    : directMediaKey;
  const genericKey = subtitleCacheKeyFrom({
    ...query,
    mediaKey: genericMediaKey,
    filename: "",
    filesize: "",
    sourceHash: "",
    sourceFingerprint: ""
  });
  const legacyGenericKey = genericKey ? `${genericKey}--unknown` : "";

  return [...new Set([exactKey, genericKey, legacyGenericKey].filter(Boolean))];
};

const SUBTITLE_FILE_EXTENSIONS = new Set([".srt", ".vtt", ".webvtt"]);

const getSubtitleExtension = (value = "") => {
  const ext = path.extname(String(value || "").toLowerCase());
  if (ext === ".vtt" || ext === ".webvtt") return ".vtt";
  return ".srt";
};

const isTurkishSubtitleLanguage = (value = "") => {
  const normalized = String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

  return /\b(tr|tur|turkce|turkish)\b/.test(normalized);
};

const subtitleTrackFromCacheFile = (cacheKey, fileName) => {
  const ext = path.extname(fileName).toLowerCase();
  const languageMatch = fileName.match(/^(?:opensubtitles-(?:hash|filename|title)-\d+-\d+|opensubtitles-\d+-\d+|manual-\d+|ai-[a-z0-9-]+-\d+)-(tr|tur|en|eng|sub)-/i);
  const languageCode = String(languageMatch?.[1] || "").toLowerCase();
  const label = path.basename(fileName, ext)
    .replace(/^opensubtitles-(?:hash|filename|title)-\d+-\d+-(?:tr|tur|en|eng|sub)-?/i, "")
    .replace(/^opensubtitles-\d+-\d+-(?:tr|tur|en|eng|sub)-?/i, "")
    .replace(/^opensubtitles-\d+-?/i, "")
    .replace(/^manual-\d+-(?:tr|tur|en|eng|sub)-?/i, "")
    .replace(/^manual-\d+-?/i, "")
    .replace(/^ai-[a-z0-9-]+-\d+-(?:tr|tur|en|eng|sub)-?/i, "")
    .replace(/[-_]+/g, " ")
    .trim() || "Turkce";
  const language = isTurkishSubtitleLanguage(languageCode) || isTurkishSubtitleLanguage(label)
    ? "tr"
    : languageCode === "en" || languageCode === "eng"
      ? "en"
      : "";

  return {
    id: `cache-${cacheKey}-${fileName}`,
    label,
    language,
    source: /^opensubtitles-/i.test(fileName) ? "opensubtitles" : /^ai-/i.test(fileName) ? "ai" : "cache",
    url: `/api/subtitles/cache/${encodeURIComponent(cacheKey)}/${encodeURIComponent(fileName)}`
  };
};

const listCachedSubtitleTracks = (query = {}) => {
  const cacheKeys = subtitleCacheKeysFrom(query);
  const cacheKey = cacheKeys[0] || subtitleCacheKeyFrom(query);

  const dedupe = new Set();
  const tracks = cacheKeys
    .flatMap((candidateKey) => {
      const cacheDir = getSubtitleCacheDir(candidateKey);
      if (!fs.existsSync(cacheDir)) return [];
      return fs.readdirSync(cacheDir, { withFileTypes: true })
        .filter((entry) => entry.isFile() && SUBTITLE_FILE_EXTENSIONS.has(path.extname(entry.name).toLowerCase()))
        .map((entry) => subtitleTrackFromCacheFile(candidateKey, entry.name));
    })
    .filter((track) => {
      const key = `${track.language || ""}:${normalizeSearchText(track.label || "")}`;
      if (dedupe.has(key)) return false;
      dedupe.add(key);
      return true;
    })
    .sort((a, b) => {
      const turkishDelta = Number(isTurkishSubtitleLanguage(b.language || b.label)) - Number(isTurkishSubtitleLanguage(a.language || a.label));
      if (turkishDelta !== 0) return turkishDelta;
      return a.label.localeCompare(b.label);
    });

  return { cacheKey, tracks };
};

const saveSubtitleToCache = ({
  cacheKey,
  content,
  label = "",
  language = "tr",
  source = "manual",
  extension = ".srt"
}) => {
  const safeCacheKey = sanitizeSubtitleSegment(cacheKey);
  const cacheDir = getSubtitleCacheDir(safeCacheKey);
  fs.mkdirSync(cacheDir, { recursive: true });

  const ext = getSubtitleExtension(extension);
  const languagePrefix = isTurkishSubtitleLanguage(language || label) ? "tr" : sanitizeSubtitleSegment(language || "sub");
  const fileName = `${sanitizeSubtitleSegment(source)}-${Date.now()}-${languagePrefix}-${sanitizeSubtitleSegment(label || "altyazi")}${ext}`;
  const target = resolveSubtitleCacheFile(safeCacheKey, fileName);
  if (!target) throw new Error("Altyazı cache yolu geçersiz.");

  fs.writeFileSync(target, String(content || "").replace(/^\uFEFF/, ""), "utf8");
  return subtitleTrackFromCacheFile(safeCacheKey, fileName);
};

const isOpenSubtitlesConfigured = () => Boolean(OPENSUBTITLES_API_KEY);

const cleanReleaseName = (value = "") => String(value || "")
  .replace(/\.[a-z0-9]{2,5}$/i, "")
  .replace(/[._]+/g, " ")
  .replace(/\b(19|20)\d{2}\b/g, " ")
  .replace(/\b(2160p|1080p|720p|480p|bluray|blu-ray|web-dl|webrip|hdrip|remux|x264|x265|h264|h265|hevc|proper|repack|extended|director'?s cut|truehd|atmos|dts|aac|yify|rarbg|eztv|ettv)\b/gi, " ")
  .replace(/\s+/g, " ")
  .trim();

const scoreReleaseMatch = (sourceFilename = "", subtitleName = "") => {
  const source = cleanReleaseName(sourceFilename).toLowerCase();
  const subtitle = cleanReleaseName(subtitleName).toLowerCase();
  if (!source || !subtitle) return 0;

  const sourceTokens = new Set(source.split(/\s+/).filter((token) => token.length > 2));
  const subtitleTokens = subtitle.split(/\s+/).filter((token) => token.length > 2);
  if (!sourceTokens.size || !subtitleTokens.length) return 0;

  const hits = subtitleTokens.filter((token) => sourceTokens.has(token)).length;
  return hits / Math.max(sourceTokens.size, subtitleTokens.length);
};

const getRemoteFileSize = async (url, fallbackSize = 0) => {
  const knownSize = Number(fallbackSize || 0);
  if (Number.isFinite(knownSize) && knownSize > 0) return knownSize;

  try {
    const response = await fetch(url, {
      method: "HEAD",
      redirect: "follow",
      signal: createUpstreamAbortSignal(null, UPSTREAM_API_TIMEOUT_MS)
    });
    const size = Number(response.headers.get("content-length") || 0);
    if (Number.isFinite(size) && size > 0) return size;
  } catch {
    // Some hosters do not allow HEAD.
  }

  try {
    const response = await fetch(url, {
      headers: { Range: "bytes=0-0" },
      redirect: "follow",
      signal: createUpstreamAbortSignal(null, UPSTREAM_API_TIMEOUT_MS)
    });
    const range = response.headers.get("content-range") || "";
    const match = range.match(/\/(\d+)$/);
    const size = Number(match?.[1] || response.headers.get("content-length") || 0);
    if (Number.isFinite(size) && size > 0) return size;
  } catch {
    // Best effort only.
  }

  return 0;
};

const fetchByteRange = async (url, start, end) => {
  const response = await fetch(url, {
    headers: { Range: `bytes=${start}-${end}` },
    redirect: "follow",
    signal: createUpstreamAbortSignal(null, UPSTREAM_RANGE_TIMEOUT_MS)
  });

  if (response.status !== 206) {
    throw new Error("Kaynak byte-range desteklemiyor.");
  }

  return Buffer.from(await response.arrayBuffer());
};

const computeOpenSubtitlesHash = async (url, fallbackSize = 0) => {
  const size = await getRemoteFileSize(url, fallbackSize);
  if (!size || size < 131072) return { moviehash: "", moviebytesize: size || 0 };

  const cacheKey = `${url}:${size}`;
  const cached = sourceFingerprintCache.get(cacheKey);
  if (cached) return cached;

  const chunkSize = 65536;
  const first = await fetchByteRange(url, 0, chunkSize - 1);
  const last = await fetchByteRange(url, Math.max(0, size - chunkSize), size - 1);
  let hash = BigInt(size);
  const mask = 0xffffffffffffffffn;

  [first, last].forEach((buffer) => {
    for (let offset = 0; offset + 8 <= buffer.length; offset += 8) {
      hash = (hash + buffer.readBigUInt64LE(offset)) & mask;
    }
  });

  const fingerprint = {
    moviehash: hash.toString(16).padStart(16, "0"),
    moviebytesize: size
  };
  sourceFingerprintCache.set(cacheKey, fingerprint);
  return fingerprint;
};

const parseEpisodeNumbersFromValue = (value = "") => {
  const text = String(value || "");
  const match = text.match(/\bs[ .:_-]*(\d{1,2})[ .:_-]*e[ .:_-]*(\d{1,2})\b/i)
    || text.match(/\b(\d{1,2})[ .:_-]*x[ .:_-]*(\d{1,2})\b/i);

  if (!match) return {};

  const seasonNumber = Number(match[1] || 0);
  const episodeNumber = Number(match[2] || 0);

  return {
    ...(seasonNumber > 0 ? { seasonNumber } : {}),
    ...(episodeNumber > 0 ? { episodeNumber } : {})
  };
};

const enrichSubtitleQueryWithSession = async (body = {}) => {
  const sessionId = String(body?.sessionId || "").trim();
  const session = sessionId ? streamSessions.get(sessionId) : null;
  const filename = String(body?.filename || session?.metadata?.filename || "").trim();
  const filesize = Number(body?.filesize || session?.metadata?.filesize || 0) || 0;
  let sourceHash = String(body?.sourceHash || "").trim();
  let sourceFilesize = filesize;

  if (session?.url && !sourceHash) {
    try {
      const fingerprint = await computeOpenSubtitlesHash(session.url, filesize);
      sourceHash = fingerprint.moviehash || "";
      sourceFilesize = fingerprint.moviebytesize || filesize;
    } catch {
      // Hash is an accuracy boost, not a hard dependency.
    }
  }

  const inferredEpisode = parseEpisodeNumbersFromValue(`${body?.mediaKey || ""} ${filename}`);
  const seasonNumber = Number(body?.seasonNumber || inferredEpisode.seasonNumber || 0) || undefined;
  const episodeNumber = Number(body?.episodeNumber || inferredEpisode.episodeNumber || 0) || undefined;

  return {
    mediaKey: String(body?.mediaKey || "").trim(),
    type: String(body?.type || "movie").trim(),
    tmdbId: body?.tmdbId || "",
    title: String(body?.title || "").trim(),
    originalTitle: String(body?.originalTitle || "").trim(),
    year: body?.year || "",
    filename,
    filesize: sourceFilesize,
    sourceHash,
    seasonNumber,
    episodeNumber,
    sourceFingerprint: sourceHash
      ? `hash-${sourceHash}`
      : filename
        ? `file-${sanitizeSubtitleSegment(`${filename}-${sourceFilesize || ""}`).slice(0, 70)}`
        : ""
  };
};

const getOpenSubtitlesHeaders = (extra = {}, token = "") => ({
  "Api-Key": OPENSUBTITLES_API_KEY,
  "User-Agent": OPENSUBTITLES_USER_AGENT,
  ...(token ? { Authorization: `Bearer ${token}` } : {}),
  ...extra
});

const ensureOpenSubtitlesToken = async () => {
  if (!OPENSUBTITLES_API_KEY || !OPENSUBTITLES_USERNAME || !OPENSUBTITLES_PASSWORD) return "";
  if (opensubtitlesSession.token && opensubtitlesSession.expiresAt > Date.now() + 60_000) {
    return opensubtitlesSession.token;
  }

  const response = await fetch(`${opensubtitlesSession.baseUrl}/login`, {
    method: "POST",
    headers: getOpenSubtitlesHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({
      username: OPENSUBTITLES_USERNAME,
      password: OPENSUBTITLES_PASSWORD
    }),
    signal: createUpstreamAbortSignal(null, UPSTREAM_API_TIMEOUT_MS)
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload?.token) {
    throw new Error(payload?.message || payload?.error || "OpenSubtitles girisi basarisiz.");
  }

  opensubtitlesSession.token = payload.token;
  opensubtitlesSession.expiresAt = Date.now() + 20 * 60 * 60 * 1000;
  return opensubtitlesSession.token;
};

const searchOpenSubtitles = async ({
  title = "",
  originalTitle = "",
  year = "",
  tmdbId = "",
  filename = "",
  filesize = 0,
  sourceHash = "",
  seasonNumber,
  episodeNumber,
  languages = "tr"
} = {}) => {
  if (!OPENSUBTITLES_API_KEY) return [];

  const queryTitle = String(originalTitle || title || "").trim();
  const shouldSendYear = Boolean(year && !(seasonNumber && episodeNumber));
  const searchPlans = [];

  if (sourceHash) {
    searchPlans.push({
      mode: "hash",
      params: {
        moviehash: sourceHash,
        ...(filesize ? { moviebytesize: String(filesize) } : {})
      }
    });
  }

  if (filename) {
    searchPlans.push({
      mode: "filename",
      params: {
        query: cleanReleaseName(filename) || filename,
        ...(shouldSendYear ? { year: String(year) } : {}),
        ...(seasonNumber ? { season_number: String(seasonNumber) } : {}),
        ...(episodeNumber ? { episode_number: String(episodeNumber) } : {})
      }
    });
  }

  if (queryTitle) {
    searchPlans.push({
      mode: "title",
      params: {
        query: queryTitle,
        ...(shouldSendYear ? { year: String(year) } : {}),
        ...(tmdbId ? { tmdb_id: String(tmdbId) } : {}),
        ...(seasonNumber ? { season_number: String(seasonNumber) } : {}),
        ...(episodeNumber ? { episode_number: String(episodeNumber) } : {})
      }
    });
  }

  const seen = new Set();
  const candidates = [];

  for (const plan of searchPlans) {
    const params = new URLSearchParams({
      languages,
      order_by: "download_count",
      order_direction: "desc",
      ...plan.params
    });

    const response = await fetch(`${opensubtitlesSession.baseUrl}/subtitles?${params}`, {
      headers: getOpenSubtitlesHeaders(),
      signal: createUpstreamAbortSignal(null, UPSTREAM_API_TIMEOUT_MS)
    });

    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(payload?.message || payload?.error || "OpenSubtitles aramasi basarisiz.");
    }

    const data = Array.isArray(payload?.data) ? payload.data : [];
    data.forEach((item) => {
      const attributes = item?.attributes || {};
      const files = Array.isArray(attributes.files) ? attributes.files : [];
      const release = attributes.release || attributes.feature_details?.title || queryTitle || "";
      const downloadCount = Number(attributes.download_count || 0);
      const rating = Number(attributes.ratings || attributes.votes || 0);
      const trustedBonus = attributes.from_trusted ? 0.12 : 0;
      const aiPenalty = attributes.ai_translated ? -0.22 : 0;

      files
        .filter((file) => file?.file_id)
        .forEach((file) => {
          const fileId = String(file.file_id);
          if (seen.has(fileId)) return;
          seen.add(fileId);

          const fileName = file.file_name || release || queryTitle || "Turkce";
          if (!subtitleCandidateMatchesQuery({
            title,
            originalTitle,
            year,
            seasonNumber,
            episodeNumber
          }, fileName, release)) {
            return;
          }

          const releaseScore = scoreReleaseMatch(filename, `${fileName} ${release}`);
          const modeWeight = plan.mode === "hash" ? 4 : plan.mode === "filename" ? 2 : 1;
          const popularityScore = Math.min(0.2, Math.log10(downloadCount + 1) / 50);
          const score = modeWeight + releaseScore + popularityScore + trustedBonus + aiPenalty + Math.min(0.08, rating / 100);

          candidates.push({
            fileId,
            fileName,
            release,
            language: attributes.language || "tr",
            matchType: plan.mode,
            confidence: Number(score.toFixed(3)),
            downloadCount,
            hearingImpaired: Boolean(attributes.hearing_impaired),
            aiTranslated: Boolean(attributes.ai_translated)
          });
        });
    });

    if (plan.mode === "hash" && candidates.some((candidate) => candidate.matchType === "hash")) {
      break;
    }
  }

  return candidates.sort((a, b) => b.confidence - a.confidence);
};

const downloadOpenSubtitlesFile = async (fileId) => {
  const token = await ensureOpenSubtitlesToken().catch(() => "");
  const response = await fetch(`${opensubtitlesSession.baseUrl}/download`, {
    method: "POST",
    headers: getOpenSubtitlesHeaders({ "Content-Type": "application/json" }, token),
    body: JSON.stringify({
      file_id: fileId,
      sub_format: "srt",
      strip_html: true,
      cleanup_links: true,
      remove_adds: true
    }),
    signal: createUpstreamAbortSignal(null, UPSTREAM_API_TIMEOUT_MS)
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload?.link) {
    throw new Error(payload?.message || payload?.error || "OpenSubtitles indirme linki donmedi.");
  }

  const subtitleResponse = await fetch(payload.link, {
    signal: createUpstreamAbortSignal(null, UPSTREAM_API_TIMEOUT_MS)
  });
  if (!subtitleResponse.ok) {
    throw new Error("OpenSubtitles altyazi dosyasi indirilemedi.");
  }

  return {
    content: await subtitleResponse.text(),
    fileName: payload.file_name || `opensubtitles-${fileId}.srt`
  };
};

const autoDownloadOpenSubtitles = async (query, cacheKey, languagePlans = ["tr", "en"]) => {
  if (!isOpenSubtitlesConfigured()) {
    return { status: "disabled", track: null };
  }

  let attemptedCandidates = 0;

  for (const languages of languagePlans) {
    const candidates = await searchOpenSubtitles({ ...query, languages });
    attemptedCandidates += candidates.length;

    for (const candidate of candidates.slice(0, 6)) {
      try {
        const downloaded = await downloadOpenSubtitlesFile(candidate.fileId);
        const track = saveSubtitleToCache({
          cacheKey,
          content: downloaded.content,
          label: candidate.fileName || candidate.release || downloaded.fileName || getSubtitleLanguageLabel(candidate.language || languages),
          language: candidate.language || languages,
          source: `opensubtitles-${candidate.matchType}-${candidate.fileId}`,
          extension: ".srt"
        });

        return { status: "downloaded", track, candidate };
      } catch {
        // Try the next candidate. Subtitle mirrors can fail independently.
      }
    }
  }

  return { status: attemptedCandidates > 0 ? "failed" : "not_found", track: null };
};

const isEnglishSubtitleLanguage = (value = "") => {
  const normalized = String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

  return /\b(en|eng|english)\b/.test(normalized);
};

const isAiSubtitleConfigured = () => (
  AI_SUBTITLE_AUTO
  && AI_SUBTITLE_PROVIDER === "openai"
  && Boolean(OPENAI_API_KEY)
);

const getAiSubtitleProviderStatus = () => ({
  enabled: AI_SUBTITLE_AUTO,
  provider: AI_SUBTITLE_PROVIDER || "disabled",
  configured: isAiSubtitleConfigured(),
  model: AI_SUBTITLE_PROVIDER === "openai" ? OPENAI_TRANSLATION_MODEL : ""
});

const parseSrtLikeSubtitleCues = (content = "") => {
  const normalized = String(content || "")
    .replace(/^\uFEFF/, "")
    .replace(/\r/g, "")
    .replace(/^WEBVTT[^\n]*(?:\n|$)/i, "")
    .trim();

  if (!normalized) return [];

  return normalized
    .split(/\n{2,}/)
    .map((block) => block.split("\n").map((line) => line.trim()).filter(Boolean))
    .map((lines, fallbackIndex) => {
      const timeIndex = lines.findIndex((line) => line.includes("-->"));
      if (timeIndex === -1) return null;

      const timing = lines[timeIndex]
        .replace(/\s+-->\s+/, " --> ")
        .replace(/\./g, ",");
      const text = lines.slice(timeIndex + 1).join("\n").trim();
      if (!timing || !text) return null;

      const indexLine = lines
        .slice(0, timeIndex)
        .find((line) => /^\d+$/.test(line));

      return {
        index: Number(indexLine || fallbackIndex + 1),
        timing,
        text
      };
    })
    .filter(Boolean);
};

const serializeSrtLikeSubtitleCues = (cues = []) => cues
  .map((cue, index) => `${index + 1}\n${cue.timing}\n${String(cue.text || "").trim()}`)
  .join("\n\n")
  .concat("\n");

const splitSubtitleTranslationBatches = (cues = []) => {
  const batches = [];
  let batch = [];
  let chars = 0;

  cues.forEach((cue, index) => {
    const item = {
      i: index,
      text: String(cue.text || "").trim()
    };
    const itemChars = item.text.length + 32;
    const shouldFlush = batch.length > 0 && (
      batch.length >= AI_SUBTITLE_MAX_CUES
      || chars + itemChars > AI_SUBTITLE_MAX_CHARS
    );

    if (shouldFlush) {
      batches.push(batch);
      batch = [];
      chars = 0;
    }

    batch.push(item);
    chars += itemChars;
  });

  if (batch.length) batches.push(batch);
  return batches;
};

const parseOpenAiJsonPayload = (value = "") => {
  const text = String(value || "").trim();
  if (!text) return {};

  try {
    return JSON.parse(text);
  } catch {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start >= 0 && end > start) {
      return JSON.parse(text.slice(start, end + 1));
    }
    throw new Error("AI altyazi cevabi JSON olarak okunamadi.");
  }
};

const translateSubtitleBatchWithOpenAi = async (batch, query = {}) => {
  if (!OPENAI_API_KEY) throw new Error("OPENAI_API_KEY bulunamadi.");

  const title = query.originalTitle || query.title || "";
  const episodeLabel = query.seasonNumber && query.episodeNumber
    ? `S${String(query.seasonNumber).padStart(2, "0")}E${String(query.episodeNumber).padStart(2, "0")}`
    : "";

  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${OPENAI_API_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model: OPENAI_TRANSLATION_MODEL,
      temperature: 0.1,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content: [
            "You are a senior Turkish subtitle translator for premium cinema/TV playback.",
            "Translate English subtitle cue text into natural Turkish.",
            "Preserve cue count, item ids, names, numbers, jokes, tone, and meaning.",
            "Do not add explanations. Do not translate technical JSON keys.",
            "Use concise Turkish subtitle style, max two lines per cue when possible.",
            "Return only JSON: {\"items\":[{\"i\":number,\"text\":\"translated text\"}]}."
          ].join(" ")
        },
        {
          role: "user",
          content: JSON.stringify({
            title,
            year: query.year || "",
            episode: episodeLabel,
            items: batch
          })
        }
      ]
    }),
    signal: createUpstreamAbortSignal(
      null,
      Math.max(30_000, Number(process.env.OPENAI_TRANSLATION_TIMEOUT_MS || 120_000) || 120_000)
    )
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload?.error?.message || payload?.message || "OpenAI altyazi cevirisi basarisiz.");
  }

  const content = payload?.choices?.[0]?.message?.content || "";
  const parsed = parseOpenAiJsonPayload(content);
  const items = Array.isArray(parsed?.items) ? parsed.items : [];
  const byIndex = new Map();

  items.forEach((item) => {
    const index = Number(item?.i);
    const text = String(item?.text || "").trim();
    if (Number.isFinite(index) && text) byIndex.set(index, text);
  });

  return byIndex;
};

const translateSubtitleToTurkish = async (content, query = {}) => {
  const cues = parseSrtLikeSubtitleCues(content);
  if (!cues.length) throw new Error("Cevrilecek SRT/VTT altyazi bulunamadi.");

  const translatedCues = cues.map((cue) => ({ ...cue }));
  const batches = splitSubtitleTranslationBatches(cues);

  for (const batch of batches) {
    const translations = await translateSubtitleBatchWithOpenAi(batch, query);
    batch.forEach((item) => {
      const translated = translations.get(item.i);
      if (translated) translatedCues[item.i].text = translated;
    });
  }

  return serializeSrtLikeSubtitleCues(translatedCues);
};

const readCachedSubtitleTrackContent = (cacheKey, track) => {
  const rawFileName = String(track?.url || "").split("/").pop() || "";
  const fileName = path.basename(decodeURIComponent(rawFileName));
  if (!fileName) throw new Error("Altyazi dosya adi bulunamadi.");

  const target = resolveSubtitleCacheFile(cacheKey, fileName);
  if (!target || !fs.existsSync(target)) {
    throw new Error("Altyazi cache dosyasi bulunamadi.");
  }

  return fs.readFileSync(target, "utf8");
};

const findBestEnglishSubtitleTrack = (tracks = []) => tracks.find((track) => (
  isEnglishSubtitleLanguage(`${track.language || ""} ${track.label || ""}`)
  && track.source !== "ai"
));

const audioCompatibilityWeight = (value = "") => {
  const compatibility = getAudioCompatibility(value);
  if (compatibility.status === "likely") return 0.16;
  if (compatibility.status === "unsupported") return -0.34;
  return 0;
};

const getSourcePlaybackProfile = (value = "", filesize = 0) => {
  const name = String(value || "").toLowerCase();
  const bytes = Number(filesize || 0) || 0;
  const sizeGb = bytes > 0 ? bytes / (1024 ** 3) : 0;
  const audioCompatibility = getAudioCompatibility(name);

  const qualityTier = /(?:2160p|\b4k\b|uhd)/i.test(name)
    ? 4
    : /(?:1080p|fhd)/i.test(name)
      ? 3
      : /720p/i.test(name)
        ? 2
        : /480p/i.test(name)
          ? 1
          : 0;

  let playbackScore = 0;

  if (/web[ ._-]?dl|webrip|web\b/i.test(name)) playbackScore += 0.6;
  if (/bluray|blu[ ._-]?ray|bdrip/i.test(name)) playbackScore += 0.18;
  if (/remux/i.test(name)) playbackScore -= 0.72;
  if (/cam|hdcam|telesync|\bts\b|telecine/i.test(name)) playbackScore -= 1.2;
  if (/proper|repack/i.test(name)) playbackScore += 0.08;
  if (/x265|h265|hevc/i.test(name)) playbackScore += 0.14;
  if (/x264|h264|avc/i.test(name)) playbackScore += 0.08;
  if (/hdr10|hdr|dolby[ ._-]?vision|\bdv\b/i.test(name)) playbackScore += 0.06;

  if (audioCompatibility.status === "likely") playbackScore += 0.42;
  if (audioCompatibility.status === "unknown") playbackScore += 0.04;
  if (audioCompatibility.status === "unsupported") playbackScore -= 0.9;

  if (sizeGb > 0) {
    if (qualityTier >= 4) {
      if (sizeGb < 8) playbackScore -= 0.2;
      else if (sizeGb <= 45) playbackScore += 0.22;
      else if (sizeGb <= 75) playbackScore -= 0.18;
      else playbackScore -= 0.68;
    } else if (qualityTier === 3) {
      if (sizeGb <= 22) playbackScore += 0.12;
      else playbackScore -= 0.18;
    }
  }

  const isHeavy =
    /remux/i.test(name) ||
    audioCompatibility.status === "unsupported" ||
    (qualityTier >= 4 && sizeGb > 70);

  return {
    qualityTier,
    playbackScore: Number(playbackScore.toFixed(3)),
    isHeavy,
    label: qualityTier >= 4
      ? (isHeavy ? "4K agir kaynak" : "4K akici tercih")
      : qualityTier === 3
        ? "1080p yedek"
        : "Kaynak"
  };
};

const inferVideoCodecFromSourceName = (value = "") => {
  const name = String(value || "").toLowerCase();
  if (/(?:\bx265\b|\bh[ ._-]?265\b|\bhevc\b)/i.test(name)) return "hevc";
  if (/(?:\bx264\b|\bh[ ._-]?264\b|\bavc\b)/i.test(name)) return "h264";
  return "";
};

const compareSourcePreference = (a, b) => {
  const aProfile = a?.sourceProfile || getSourcePlaybackProfile(a?.name || "", a?.filesize || 0);
  const bProfile = b?.sourceProfile || getSourcePlaybackProfile(b?.name || "", b?.filesize || 0);

  const qualityDelta = Number(bProfile.qualityTier || 0) - Number(aProfile.qualityTier || 0);
  if (qualityDelta !== 0) return qualityDelta;

  const playbackDelta = Number(bProfile.playbackScore || 0) - Number(aProfile.playbackScore || 0);
  if (Math.abs(playbackDelta) > 0.001) return playbackDelta;

  const matchDelta = Number(b?.score || b?.matchScore || 0) - Number(a?.score || a?.matchScore || 0);
  if (Math.abs(matchDelta) > 0.001) return matchDelta;

  return Number(b?.filesize || 0) - Number(a?.filesize || 0);
};

const scoreEpisodeFileMatch = (name = "", query = {}) => {
  if (query.seasonNumber === undefined || query.seasonNumber === null || !query.episodeNumber) return 0;
  if (sourceEpisodeConflict(name, query)) return -4;
  if (hasEpisodePattern(name, query)) return 4;
  return -1;
};

const getIndexedTorrentFile = (files = [], fileIdx) => {
  if (!Number.isSafeInteger(fileIdx) || fileIdx < 0) {
    throw Object.assign(new Error("Addon video dosyası indeksi geçersiz."), { status: 422 });
  }
  // Stremio uses zero-based torrent file indexes; RD exposes one-based file ids.
  const matches = files.filter(file => Number(file?.id) === fileIdx + 1);
  if (matches.length !== 1 || !isVideoFile(matches[0])) {
    throw Object.assign(new Error("Addonun belirttiği video dosyası RD dosya ağacında bulunamadı."), { status: 422 });
  }
  return matches[0];
};

const pickTorrentFileIds = (files = [], query = {}) => {
  if (query.fileIdx !== undefined) {
    const file = getIndexedTorrentFile(files, query.fileIdx);
    if (query.episodeNumber && sourceEpisodeConflict(String(file.path || file.filename || ""), query)) {
      throw Object.assign(new Error("Addon dosya indeksi istenen bölümle uyuşmuyor."), { status: 422 });
    }
    return String(file.id);
  }
  const videoFiles = files
    .filter(isVideoFile)
    .map((file) => {
      const name = String(file?.path || file?.filename || file?.name || "");
      const filesize = Number(file?.bytes || 0) || 0;
      return {
        file,
        name,
        filesize,
        episodeScore: scoreEpisodeFileMatch(name, query),
        sourceProfile: getSourcePlaybackProfile(name, filesize)
      };
    })
    .sort((a, b) => {
      const episodeDelta = Number(b.episodeScore || 0) - Number(a.episodeScore || 0);
      if (episodeDelta !== 0) return episodeDelta;
      return compareSourcePreference(a, b);
    });

  if (videoFiles.length > 0) {
    if (query.strictEpisodeMatch && videoFiles[0].episodeScore < 4) {
      throw Object.assign(new Error("Addon torrentinde istenen bölüme ait video kesin olarak eşleşmedi. Dosya indeksi sunan başka bir kaynak seç."), { status: 422 });
    }
    const bestFileId = videoFiles[0]?.file?.id;
    return bestFileId ? String(bestFileId) : "all";
  }

  if (query.strictEpisodeMatch) {
    throw Object.assign(new Error("Addon torrentinde istenen bölüm videosu bulunamadı."), { status: 422 });
  }
  return "all";
};

const pickTorrentLink = (torrent, links = [], query = {}) => {
  const safeLinks = Array.isArray(links) ? links : [];
  if (query.fileIdx !== undefined || query.strictEpisodeMatch) {
    const files = torrent?.files || [];
    // RD links follow all selected files, including non-video files. Never
    // calculate an addon index after filtering or sorting that file tree.
    const selected = files.filter(entry => entry.selected === true || entry.selected === 1);
    const selectedId = pickTorrentFileIds(query.fileIdx !== undefined ? files : selected, query);
    const index = selected.findIndex(entry => String(entry.id) === selectedId);
    if (index < 0 || safeLinks.length !== selected.length || !safeLinks[index]) {
      throw Object.assign(new Error("Addonun belirttiği video dosyası bu RD kaynağında seçili değil. Başka bir kaynak seç."), { status: 422 });
    }
    return safeLinks[index];
  }
  if (safeLinks.length <= 1) return safeLinks[0] || "";

  const selectedVideoFiles = (Array.isArray(torrent?.files) ? torrent.files : [])
    .filter((file) => file?.selected !== false && file?.selected !== 0 && isVideoFile(file))
    .map((file, selectedIndex) => {
      const name = String(file?.path || file?.filename || file?.name || "");
      const filesize = Number(file?.bytes || 0) || 0;
      return {
        file,
        selectedIndex,
        name,
        filesize,
        episodeScore: scoreEpisodeFileMatch(name, query),
        sourceProfile: getSourcePlaybackProfile(name, filesize)
      };
    })
    .sort((a, b) => {
      const episodeDelta = Number(b.episodeScore || 0) - Number(a.episodeScore || 0);
      if (episodeDelta !== 0) return episodeDelta;
      return compareSourcePreference(a, b);
    });

  const preferredIndex = selectedVideoFiles[0]?.selectedIndex ?? 0;
  return safeLinks[preferredIndex] || safeLinks[0] || "";
};

const createStreamSession = (downloadUrl, metadata = {}, refresh = null) => {
  episodeIntroEngine.touchPlayback();
  const sessionId = randomUUID();
  const now = Date.now();
  const stableSourceIdentity = metadata?.cacheIdentity || (metadata?.matchSource === "local-library"
    ? `local:${path.resolve(String(downloadUrl || "")).toLowerCase()}`
    : metadata?.torrentId
      ? `torrent:${String(metadata.torrentId)}:${String(metadata.filename || "").toLowerCase()}:${Number(metadata.filesize || 0) || 0}`
      : `remote:${String(metadata?.host || "").toLowerCase()}:${String(metadata?.filename || "media").toLowerCase()}:${Number(metadata?.filesize || 0) || 0}`);
  streamSessions.set(sessionId, {
    url: downloadUrl,
    metadata,
    refresh,
    refreshPromise: null,
    transportUrl: "",
    cacheIdentity: createHash("sha256")
      .update(stableSourceIdentity)
      .digest("hex")
      .slice(0, 24),
    cacheTasks: new Map(),
    activeRangeRequests: new Map(),
    cacheLastResponseEnds: new Map(),
    cacheLastRangeAt: 0,
    createdAt: now,
    lastAccessAt: now,
    cacheProfile: null,
    stats: {
      requests: 0,
      bytesServed: 0,
      networkBytesFetched: 0,
      networkFetchMs: 0,
      networkWindowStartedAt: 0,
      networkWindowBytes: 0,
      lastNetworkMbps: 0,
      averageNetworkMbps: 0,
      lastPrefetchMbps: 0,
      cacheHits: 0,
      cacheMisses: 0,
      prefetchCount: 0,
      prefetchBytes: 0,
      lastPrefetchAt: 0,
      lastPrefetchSeconds: 0,
      foregroundRanges: 0,
      cancelledFetches: 0,
      directZurgRanges: 0,
      rangeHistory: [],
      audioPrerollCount: 0,
      audioPrerollBytes: 0,
      audioPrerollSeconds: 0,
      audioPrerollTargetSeconds: 0,
      audioPrerollWaitMs: 0,
      audioPrerollReason: "",
      audioSpoolActive: false,
      audioSpoolBytes: 0,
      audioSpoolServedBytes: 0,
      audioSpoolLeadSeconds: 0,
      audioSpoolSegmentCount: 0,
      audioSpoolMode: "",
      transcodeRequestCount: 0,
      transcodeFirstRequestAt: 0,
      transcodeLastRequestAt: 0,
      transcodeSpawnAt: 0,
      transcodeFirstOutputAt: 0,
      segmentPlaybackActive: false,
      segmentPlaybackId: "",
      segmentPlaybackSegments: 0,
      segmentPlaybackReadySeconds: 0,
      segmentPlaybackWaitMs: 0,
      segmentPlaybackReason: "",
      segmentPlaybackOperationKind: "",
      segmentPlaybackAvDeltaMs: null,
      refreshCount: 0,
      lastRequestAt: 0,
      lastRefreshAt: 0,
      lastStatus: 0,
      lastRange: "",
      lastError: ""
    }
  });
  return sessionId;
};

const probeDurationSeconds = (url) => new Promise((resolve) => {
  if (!url) {
    resolve(0);
    return;
  }

  const cached = durationCache.get(url);
  if (cached !== undefined) {
    resolve(cached);
    return;
  }

  const ffprobe = spawn(FFPROBE_PATH, [
    "-v",
    "error",
    "-show_entries",
    "format=duration",
    "-of",
    "default=noprint_wrappers=1:nokey=1",
    url
  ], {
    windowsHide: true,
    stdio: ["ignore", "pipe", "ignore"]
  });

  let stdout = "";
  let settled = false;
  const finish = (duration) => {
    if (settled) return;
    settled = true;
    clearTimeout(timeout);
    durationCache.set(url, duration);
    resolve(duration);
  };

  const timeout = setTimeout(() => {
    terminateChildProcessTree(ffprobe);
    finish(0);
  }, 9000);

  ffprobe.stdout.on("data", (chunk) => {
    stdout += chunk.toString();
  });

  ffprobe.on("error", () => {
    finish(0);
  });

  ffprobe.on("close", () => {
    const duration = Number.parseFloat(stdout.trim());
    const safeDuration = Number.isFinite(duration) && duration > 1 ? duration : 0;
    finish(safeDuration);
  });
});

const probeSubtitleTracks = (url) => new Promise((resolve) => {
  if (!url) {
    resolve([]);
    return;
  }

  const cached = subtitleTrackCache.get(url);
  if (cached) {
    resolve(cached);
    return;
  }

  const ffprobe = spawn(FFPROBE_PATH, [
    "-v",
    "error",
    "-select_streams",
    "s",
    "-show_entries",
    "stream=index,codec_name:stream_tags=language,title",
    "-of",
    "json",
    url
  ], {
    windowsHide: true,
    stdio: ["ignore", "pipe", "ignore"]
  });

  let stdout = "";
  let settled = false;
  const finish = (tracks) => {
    if (settled) return;
    settled = true;
    clearTimeout(timeout);
    subtitleTrackCache.set(url, tracks);
    resolve(tracks);
  };

  const timeout = setTimeout(() => {
    terminateChildProcessTree(ffprobe);
    finish([]);
  }, 12000);

  ffprobe.stdout.on("data", (chunk) => {
    stdout += chunk.toString();
  });

  ffprobe.on("error", () => finish([]));

  ffprobe.on("close", () => {
    try {
      const payload = JSON.parse(stdout || "{}");
      const tracks = (Array.isArray(payload.streams) ? payload.streams : [])
        .map((stream, index) => {
          const codecName = String(stream.codec_name || "").toLowerCase();
          const language = stream.tags?.language || "";
          const title = stream.tags?.title || "";
          const languageLabel = getSubtitleLanguageLabel(language);
          const labelParts = [
            languageLabel,
            title && title.toLowerCase() !== languageLabel.toLowerCase() ? title : "",
            codecName ? codecName.toUpperCase() : ""
          ].filter(Boolean);

          return {
            id: `embedded-${stream.index}`,
            streamIndex: Number(stream.index),
            label: labelParts.join(" - ") || `Altyazı ${index + 1}`,
            language,
            title,
            codecName,
            supported: SUPPORTED_SUBTITLE_CODECS.has(codecName)
          };
        })
        .filter((track) => Number.isFinite(track.streamIndex));

      finish(tracks);
    } catch {
      finish([]);
    }
  });
});

const probeAudioTracks = (url) => new Promise((resolve) => {
  if (!url) {
    resolve([]);
    return;
  }

  const cached = audioTrackCache.get(url);
  if (cached) {
    resolve(cached);
    return;
  }

  const ffprobe = spawn(FFPROBE_PATH, [
    "-v",
    "error",
    "-select_streams",
    "a",
    "-show_entries",
    "stream=index,codec_name,channels,channel_layout,sample_rate,bit_rate:stream_tags=language,title:stream_disposition=default,forced,comment,descriptions,hearing_impaired,visual_impaired",
    "-of",
    "json",
    url
  ], {
    windowsHide: true,
    stdio: ["ignore", "pipe", "ignore"]
  });

  let stdout = "";
  let settled = false;
  const finish = (tracks) => {
    if (settled) return;
    settled = true;
    clearTimeout(timeout);
    audioTrackCache.set(url, tracks);
    resolve(tracks);
  };

  const timeout = setTimeout(() => {
    terminateChildProcessTree(ffprobe);
    finish([]);
  }, 12000);

  ffprobe.stdout.on("data", (chunk) => {
    stdout += chunk.toString();
  });

  ffprobe.on("error", () => finish([]));

  ffprobe.on("close", () => {
    try {
      const payload = JSON.parse(stdout || "{}");
      const tracks = (Array.isArray(payload.streams) ? payload.streams : [])
        .map((stream, index) => {
          const codecName = String(stream.codec_name || "").toLowerCase();
          const language = String(stream.tags?.language || "");
          const title = String(stream.tags?.title || "");
          const channels = Number(stream.channels || 0) || 0;
          const channelLayout = String(stream.channel_layout || "");
          const bitRate = Number(stream.bit_rate || 0) || 0;
          const sampleRate = Number(stream.sample_rate || 0) || 0;
          const languageLabel = getSubtitleLanguageLabel(language);
          const channelLabel = channels > 0
            ? channels === 1
              ? "Mono"
              : channels === 2
                ? "Stereo"
                : `${channels} kanal`
            : "";
          const labelParts = [
            languageLabel,
            title && title.toLowerCase() !== languageLabel.toLowerCase() ? title : "",
            codecName ? codecName.toUpperCase() : "",
            channelLabel
          ].filter(Boolean);

          return {
            id: `embedded-audio-${stream.index}`,
            streamIndex: Number(stream.index),
            label: labelParts.join(" - ") || `Ses ${index + 1}`,
            language,
            title,
            codecName,
            channels,
            channelLayout,
            bitRate,
            sampleRate,
            isDefault: Boolean(stream.disposition?.default),
            isCommentary: Boolean(stream.disposition?.comment || stream.disposition?.descriptions)
          };
        })
        .filter((track) => Number.isFinite(track.streamIndex));

      finish(tracks);
    } catch {
      finish([]);
    }
  });
});


const parseProbeRate = (value) => {
  const text = String(value || "").trim();
  if (!text) return 0;
  if (text.includes("/")) {
    const [numerator, denominator] = text.split("/").map(Number);
    if (Number.isFinite(numerator) && Number.isFinite(denominator) && denominator !== 0) {
      return numerator / denominator;
    }
  }
  const numberValue = Number(text);
  return Number.isFinite(numberValue) ? numberValue : 0;
};

const getProbeBitDepth = (stream = {}) => {
  const explicit = Number(stream.bits_per_raw_sample || stream.bits_per_sample || 0) || 0;
  if (explicit > 0) return explicit;
  const pixelFormat = String(stream.pix_fmt || "").toLowerCase();
  const match = pixelFormat.match(/(?:p|le|be)(10|12|16)(?:le|be)?$/) || pixelFormat.match(/(10|12|16)/);
  return match ? Number(match[1]) : 8;
};

const getProbeHdrInfo = (stream = {}) => {
  const transfer = String(stream.color_transfer || "").toLowerCase();
  const primaries = String(stream.color_primaries || "").toLowerCase();
  const codecTag = String(stream.codec_tag_string || "").toLowerCase();
  const sideData = Array.isArray(stream.side_data_list) ? stream.side_data_list : [];
  const sideText = JSON.stringify(sideData).toLowerCase();
  const dolbyVision = /dovi|dolby vision/.test(`${codecTag} ${sideText}`);
  let label = "SDR";

  if (dolbyVision) label = "Dolby Vision";
  else if (transfer === "smpte2084") label = /hdr10\+|dynamic hdr plus/.test(sideText) ? "HDR10+" : "HDR10";
  else if (transfer === "arib-std-b67") label = "HLG";

  const doviEntry = sideData.find((entry) => /dovi|dolby vision/i.test(String(entry?.side_data_type || ""))) || {};
  return {
    label,
    isHdr: label !== "SDR",
    dolbyVision,
    dolbyVisionProfile: Number(doviEntry.dv_profile || doviEntry.profile || 0) || null,
    colorTransfer: transfer,
    colorPrimaries: primaries,
    colorSpace: String(stream.color_space || "").toLowerCase()
  };
};

const normalizeMediaProbe = (payload = {}, url = "") => {
  const streams = Array.isArray(payload.streams) ? payload.streams : [];
  const chapters = Array.isArray(payload.chapters) ? payload.chapters : [];
  const format = payload.format || {};
  const videoStream = streams.find((stream) => (
    stream?.codec_type === "video" && !stream?.disposition?.attached_pic
  )) || null;
  const audioStreams = streams.filter((stream) => stream?.codec_type === "audio");
  const subtitleStreams = streams.filter((stream) => stream?.codec_type === "subtitle");
  const hdr = videoStream ? getProbeHdrInfo(videoStream) : null;
  const width = Number(videoStream?.width || 0) || 0;
  const height = Number(videoStream?.height || 0) || 0;
  const bitrate = Number(videoStream?.bit_rate || format.bit_rate || 0) || 0;
  const durationSeconds = Number(format.duration || videoStream?.duration || 0) || 0;

  return {
    format: {
      names: String(format.format_name || "").split(",").filter(Boolean),
      longName: String(format.format_long_name || ""),
      durationSeconds,
      size: Number(format.size || 0) || 0,
      bitRate: Number(format.bit_rate || 0) || 0,
      startTime: Number(format.start_time || 0) || 0
    },
    video: videoStream ? {
      streamIndex: Number(videoStream.index),
      codecName: String(videoStream.codec_name || "").toLowerCase(),
      codecLongName: String(videoStream.codec_long_name || ""),
      codecTag: String(videoStream.codec_tag_string || "").toLowerCase(),
      profile: String(videoStream.profile || ""),
      level: Number(videoStream.level || 0) || 0,
      width,
      height,
      resolution: width && height ? `${width}x${height}` : "",
      pixelFormat: String(videoStream.pix_fmt || ""),
      bitDepth: getProbeBitDepth(videoStream),
      frameRate: parseProbeRate(videoStream.avg_frame_rate || videoStream.r_frame_rate),
      bitRate: bitrate,
      hdr,
      interlaced: String(videoStream.field_order || "").toLowerCase() !== "progressive"
        && !["", "unknown"].includes(String(videoStream.field_order || "").toLowerCase())
    } : null,
    audio: audioStreams.map((stream) => ({
      streamIndex: Number(stream.index),
      codecName: String(stream.codec_name || "").toLowerCase(),
      profile: String(stream.profile || ""),
      channels: Number(stream.channels || 0) || 0,
      channelLayout: String(stream.channel_layout || ""),
      sampleRate: Number(stream.sample_rate || 0) || 0,
      bitRate: Number(stream.bit_rate || 0) || 0,
      language: String(stream.tags?.language || ""),
      title: String(stream.tags?.title || ""),
      isDefault: Boolean(stream.disposition?.default)
    })),
    subtitles: subtitleStreams.map((stream) => ({
      streamIndex: Number(stream.index),
      codecName: String(stream.codec_name || "").toLowerCase(),
      language: String(stream.tags?.language || ""),
      title: String(stream.tags?.title || ""),
      ...([true, false, 0, 1].includes(stream.disposition?.forced)
        ? { forced: Boolean(stream.disposition.forced) } : {})
    })),
    chapters: chapters
      .map((chapter, index) => ({
        index,
        startTime: Number(chapter.start_time || 0) || 0,
        endTime: Number(chapter.end_time || 0) || 0,
        title: String(chapter.tags?.title || "")
      }))
      .filter((chapter) => chapter.endTime > chapter.startTime)
  };
};

const getAudioTracksFromMediaInfo = (media) => {
  const streams = Array.isArray(media?.audio) ? media.audio : [];
  return streams
    .map((stream, index) => {
      const codecName = String(stream?.codecName || "").toLowerCase();
      const language = String(stream?.language || "");
      const title = String(stream?.title || "");
      const channels = Number(stream?.channels || 0) || 0;
      const languageLabel = getSubtitleLanguageLabel(language);
      const channelLabel = channels > 0
        ? channels === 1
          ? "Mono"
          : channels === 2
            ? "Stereo"
            : `${channels} kanal`
        : "";
      const labelParts = [
        languageLabel,
        title && title.toLowerCase() !== languageLabel.toLowerCase() ? title : "",
        codecName ? codecName.toUpperCase() : "",
        channelLabel
      ].filter(Boolean);
      return {
        id: `embedded-audio-${stream?.streamIndex}`,
        streamIndex: Number(stream?.streamIndex),
        label: labelParts.join(" - ") || `Ses ${index + 1}`,
        language,
        title,
        codecName,
        channels,
        channelLayout: String(stream?.channelLayout || ""),
        bitRate: Number(stream?.bitRate || 0) || 0,
        sampleRate: Number(stream?.sampleRate || 0) || 0,
        isDefault: Boolean(stream?.isDefault),
        isCommentary: Boolean(stream?.isCommentary)
      };
    })
    .filter((track) => Number.isFinite(track.streamIndex));
};

const getSubtitleTracksFromMediaInfo = (media) => {
  const streams = Array.isArray(media?.subtitles) ? media.subtitles : [];
  return streams
    .map((stream, index) => {
      const codecName = String(stream?.codecName || "").toLowerCase();
      const language = String(stream?.language || "");
      const title = String(stream?.title || "");
      const languageLabel = getSubtitleLanguageLabel(language);
      const labelParts = [
        languageLabel,
        title && title.toLowerCase() !== languageLabel.toLowerCase() ? title : "",
        codecName ? codecName.toUpperCase() : ""
      ].filter(Boolean);
      return {
        id: `embedded-${stream?.streamIndex}`,
        streamIndex: Number(stream?.streamIndex),
        label: labelParts.join(" - ") || `Altyazı ${index + 1}`,
        language,
        title,
        codecName,
        supported: SUPPORTED_SUBTITLE_CODECS.has(codecName)
      };
    })
    .filter((track) => Number.isFinite(track.streamIndex));
};

const probeMediaInfo = (url, { force = false, cache = true, metadataOnly = false, signal, maxOutputBytes = Infinity } = {}) => {
  if (!url || signal?.aborted || (metadataOnly && (!path.isAbsolute(url) || /^https?:\/\//i.test(url)))) return Promise.resolve(null);
  if (cache && !force && mediaInfoCache.has(url)) {
    return Promise.resolve(mediaInfoCache.get(url));
  }
  if (cache && !force && mediaInfoProbePromises.has(url)) {
    return mediaInfoProbePromises.get(url);
  }

  const operation = new Promise((resolve) => {
    let probeFileVersion;
    if (!/^https?:\/\//i.test(url)) {
      try {
        const stat = fs.statSync(url);
        if (stat.isFile()) probeFileVersion = { size: stat.size, modifiedAt: stat.mtimeMs };
      } catch { /* Probe remains usable for playback, without local subtitle proof. */ }
    }
    const ffprobe = spawn(FFPROBE_PATH, [
      "-v", "error",
      // Startup only needs the container header. Four independent, deep
      // probes used to compete for the same 4K Real-Debrid source and could
      // postpone the first frame for minutes.
      "-rw_timeout", "6000000",
      "-probesize", "4M",
      "-analyzeduration", "1500000",
      ...(metadataOnly ? ["-protocol_whitelist", "file", "-format_whitelist", "matroska,webm,mov,avi,mpegts,mpeg,mpegvideo,flv,ogg",
        "-show_entries", "stream=index,codec_type:stream_tags=language:stream_disposition=forced:format=format_name"]
        : ["-show_streams", "-show_chapters", "-show_format"]),
      "-of", "json",
      url
    ], {
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"]
    });

    let stdout = "";
    let outputBytes = 0;
    let stderr = "";
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      signal?.removeEventListener("abort", abort);
      if (value) {
        value.sourceProbeObservedAt = Date.now();
        if (probeFileVersion) {
          try {
            const stat = fs.statSync(url);
            if (stat.isFile() && stat.size === probeFileVersion.size && stat.mtimeMs === probeFileVersion.modifiedAt)
              value.sourceFileVersion = probeFileVersion;
          } catch { /* Missing local files cannot supply current subtitle proof. */ }
        }
        if (cache) {
          mediaInfoCache.set(url, value);
          audioTrackCache.set(url, getAudioTracksFromMediaInfo(value));
          subtitleTrackCache.set(url, getSubtitleTracksFromMediaInfo(value));
          const durationSeconds = Number(value?.format?.durationSeconds || 0) || 0;
          if (durationSeconds > 0) durationCache.set(url, durationSeconds);
        }
      }
      resolve(value);
    };

    const timeout = setTimeout(() => {
      terminateChildProcessTree(ffprobe);
      finish(null);
    }, 7_000);
    const abort = () => { terminateChildProcessTree(ffprobe); finish(null); };
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();

    ffprobe.stdout.on("data", (chunk) => {
      if (settled) return;
      outputBytes += chunk.length;
      if (outputBytes > maxOutputBytes) { abort(); return; }
      stdout += chunk.toString();
    });
    ffprobe.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
      if (stderr.length > 3000) stderr = stderr.slice(-3000);
    });
    ffprobe.on("error", () => finish(null));
    ffprobe.on("close", (code) => {
      if (code !== 0) {
        finish(null);
        return;
      }
      try {
        finish(normalizeMediaProbe(JSON.parse(stdout || "{}"), url));
      } catch {
        finish(null);
      }
    });
  });

  if (cache && !force) {
    mediaInfoProbePromises.set(url, operation);
    operation.finally(() => {
      if (mediaInfoProbePromises.get(url) === operation) {
        mediaInfoProbePromises.delete(url);
      }
    });
  }
  return operation;
};

const getCachedSourceSubtitleState = (url, fileVersion) => {
  if (!url) return { inspected: false };
  const media = mediaInfoCache.get(url);
  if (fileVersion && (!media?.sourceFileVersion
    || media.sourceFileVersion.size !== fileVersion.size
    || media.sourceFileVersion.modifiedAt !== fileVersion.modifiedAt)) return { inspected: false };
  if (!Array.isArray(media?.subtitles)) return { inspected: false };
  if (!/^https?:\/\//i.test(url)) {
    if (!media.sourceFileVersion) return { inspected: false };
    try {
      const stat = fs.statSync(url);
      if (!stat.isFile() || stat.size !== media.sourceFileVersion.size
        || stat.mtimeMs !== media.sourceFileVersion.modifiedAt) return { inspected: false };
    } catch { return { inspected: false }; }
  }
  return { inspected: true, evidence: getVerifiedEmbeddedTurkishSubtitle(media),
    ...(Number.isFinite(media.sourceProbeObservedAt) ? { observedAt: media.sourceProbeObservedAt } : {}) };
};

const getCachedSourceSubtitleEvidence = (url, fileVersion) => getCachedSourceSubtitleState(url, fileVersion).evidence;

const getSessionSourceSubtitleState = (session) => {
  const cached = getCachedSourceSubtitleState(session?.url, session?.metadata?.sourceFileVersion);
  const proof = session?.nativeSubtitleState;
  if (proof && proof.url === session.url && proof.observedAt > Date.now() - 15 * 60_000) {
    if (proof.fileVersion) {
      try {
        const stat = fs.statSync(session.url);
        if (!stat.isFile() || stat.size !== proof.fileVersion.size || stat.mtimeMs !== proof.fileVersion.modifiedAt)
          return { inspected: false };
      } catch { return { inspected: false }; }
    }
    if (cached.inspected && cached.observedAt > proof.observedAt) return cached;
    return { inspected: true, observedAt: proof.observedAt, ...(proof.evidence ? { evidence: proof.evidence } : {}) };
  }
  return cached;
};

const getLatestSourceSubtitleState = (sessions) => {
  let latest, latestAt = -Infinity;
  for (const session of sessions) {
    const state = getSessionSourceSubtitleState(session);
    const at = state.observedAt ?? session.createdAt ?? 0;
    if (state.inspected && (at > latestAt || (at === latestAt && !state.evidence))) { latest = state; latestAt = at; }
  }
  return latest || { inspected: false };
};

const getSelectedLocalSourceSubtitleState = (url, fileVersion, context = {}) => {
  const cached = getCachedSourceSubtitleState(url, fileVersion);
  const key = subtitleContextKey(context);
  if (!key || !url || /^https?:\/\//i.test(url) || !Number.isFinite(fileVersion?.size) || !Number.isFinite(fileVersion?.modifiedAt)) return cached;
  const candidates = [...streamSessions.values()].filter(session => session.url === url
    && session.metadata?.subtitleContextKey === key
    && session.metadata?.sourceFileVersion?.size === fileVersion.size
    && session.metadata?.sourceFileVersion?.modifiedAt === fileVersion.modifiedAt);
  const state = getLatestSourceSubtitleState(candidates);
  return state.inspected ? state : cached;
};

const nativeSourcePathMatches = (sessionId, session, mediaPath) => {
  if (typeof mediaPath !== "string" || !mediaPath) return false;
  if (!/^https?:\/\//i.test(session.url)) {
    return path.isAbsolute(mediaPath) && path.isAbsolute(session.url)
      && (process.platform === "win32" ? path.normalize(mediaPath).toLowerCase() === path.normalize(session.url).toLowerCase()
        : path.normalize(mediaPath) === path.normalize(session.url));
  }
  try {
    const url = new URL(mediaPath);
    const parameters = [...url.searchParams.entries()];
    return url.protocol === "http:" && url.hostname === "127.0.0.1" && url.port === String(PORT)
      && !url.username && !url.password && !url.hash && url.pathname === `/api/real-debrid/stream/${sessionId}`
      && parameters.length === 1 && parameters[0][0] === "transport" && ["cache", "direct"].includes(parameters[0][1]);
  } catch { return false; }
};

// Read existing metadata only. Intro requests must never start a probe, refresh
// an upstream link, fetch a stream block or hold playback behind analysis.
const getSessionEpisodeIntroSource = (sessionId, session) => {
  const contextKey = session?.metadata?.subtitleContextKey || "";
  if (!session || !introEpisodeContext(contextKey)) return { sessionId, contextKey };
  const capturedUrl = session.url, capturedAddonUrl = session.addonUrl;
  const physical = isPotentialPhysicalPath(capturedUrl) ? introPhysicalSources.get(capturedUrl) : null;
  if (physical?.status === "pending") return { sessionId, contextKey, sourceKey: "" };
  const local = physical?.status === "eligible";
  const localFile = local ? physical.file : null;
  const fileVersion = local ? readIntroFileVersion(localFile) : null;
  const expected = session.metadata?.sourceFileVersion;
  const identity = JSON.stringify([session.cacheIdentity, capturedUrl, capturedAddonUrl,
    session.metadata?.subtitleExactKey, session.metadata?.filename, session.metadata?.filesize]);
  const capturedRefreshCount = session.stats?.refreshCount || 0;
  const version = local ? fileVersion : { url: capturedUrl, addonUrl: capturedAddonUrl,
    size: session.metadata?.filesize, refreshCount: capturedRefreshCount };
  const sourceKey = introSourceKey(contextKey, identity, version);
  const valid = () => streamSessions.get(sessionId) === session && session.url === capturedUrl
    && session.addonUrl === capturedAddonUrl && session.metadata?.subtitleContextKey === contextKey
    && JSON.stringify([session.cacheIdentity, session.url, session.addonUrl, session.metadata?.subtitleExactKey,
      session.metadata?.filename, session.metadata?.filesize]) === identity
    && (session.stats?.refreshCount || 0) === capturedRefreshCount
    && (!session.nativeIntroRunSourceKey || session.nativeIntroRunSourceKey === sourceKey)
    && (!local || (sameIntroFileVersion(readIntroFileVersion(localFile), fileVersion)
      && (!expected || sameIntroFileVersion(fileVersion, expected))));
  let media = mediaInfoCache.get(capturedUrl);
  if (local && !sameIntroFileVersion(media?.sourceFileVersion, fileVersion)) media = null;
  const native = session.nativeIntroMedia?.sourceKey === sourceKey ? session.nativeIntroMedia : null;
  return { sessionId, contextKey, sourceKey, valid,
    chapters: native?.chapters?.length ? native.chapters : media?.chapters,
    duration: native?.duration || media?.format?.durationSeconds || Number(session.metadata?.durationSeconds || 0),
    ...(local && fileVersion ? { file: localFile, fileVersion } : {}) };
};

const getSessionEpisodeIntro = (sessionId, session) => episodeIntroEngine.observe(getSessionEpisodeIntroSource(sessionId, session));

const recordNativeEpisodeIntro = (sessionId, snapshot, ownerContext) => {
  if (snapshot?.active) episodeIntroEngine.touchPlayback();
  const session = streamSessions.get(sessionId);
  if (ownerContext !== undefined && (!session || !introEpisodeContext(subtitleContextKey(ownerContext))
    || subtitleContextKey(ownerContext) !== session.metadata?.subtitleContextKey))
    return { status: "unavailable", sessionId, sourceKey: "", intro: null, reasonCode: "native-context-mismatch" };
  if (!session || snapshot?.active !== true || snapshot?.pathStable !== true
    || !Number.isFinite(snapshot.observedAt) || snapshot.observedAt < Date.now() - 15_000
    || snapshot.observedAt > Date.now() + 1000 || !nativeSourcePathMatches(sessionId, session, snapshot.mediaPath))
    return { status: "unavailable", sessionId, sourceKey: "", intro: null, reasonCode: "native-source-unverified" };
  const source = getSessionEpisodeIntroSource(sessionId, session);
  if (session.nativeIntroRunSourceKey && session.nativeIntroRunSourceKey !== source.sourceKey)
    return { status: "unavailable", sessionId, sourceKey: source.sourceKey || "", intro: null, reasonCode: "native-source-changed" };
  if (source.sourceKey && !session.nativeIntroRunSourceKey) session.nativeIntroRunSourceKey = source.sourceKey;
  if (source.sourceKey && source.valid?.() && Number.isFinite(snapshot.duration) && snapshot.duration > 0
    && (!session.nativeIntroMedia || snapshot.observedAt >= session.nativeIntroMedia.observedAt)) {
    session.nativeIntroMedia = { sourceKey: source.sourceKey, observedAt: snapshot.observedAt,
      duration: snapshot.duration, chapters: Array.isArray(snapshot.chapters) ? snapshot.chapters.slice(0, 512) : [] };
  }
  return getSessionEpisodeIntro(sessionId, session);
};

const recordNativeSourceSubtitles = (sessionId, snapshot) => {
  const session = streamSessions.get(sessionId);
  const state = getNativeSourceSubtitleState(snapshot);
  if (!session || !state.inspected || !nativeSourcePathMatches(sessionId, session, snapshot.mediaPath)) return { accepted: false };
  if (session.nativeSubtitleState?.observedAt > snapshot.observedAt
    || (session.nativeSubtitleState?.observedAt === snapshot.observedAt && !session.nativeSubtitleState.evidence && state.evidence))
    return { accepted: false };
  let fileVersion;
  if (!/^https?:\/\//i.test(session.url)) {
    const expected = session.metadata?.sourceFileVersion;
    if (!Number.isFinite(expected?.size) || expected.size < 0 || !Number.isFinite(expected?.modifiedAt)) return { accepted: false };
    try {
      const stat = fs.statSync(session.url);
      if (!stat.isFile() || stat.size !== expected.size || stat.mtimeMs !== expected.modifiedAt)
        return { accepted: false };
      fileVersion = { size: stat.size, modifiedAt: stat.mtimeMs };
    } catch { return { accepted: false }; }
  }
  session.nativeSubtitleState = { url: session.url, observedAt: snapshot.observedAt,
    ...(fileVersion ? { fileVersion } : {}), ...(state.evidence ? { evidence: state.evidence } : {}) };
  if (state.evidence) subtitlePlaybackHistory.record(session.metadata?.subtitleHistoryKey, state.evidence);
  return { accepted: true, ...(state.evidence ? { embeddedTurkishSubtitle: state.evidence } : {}) };
};

const getCachedBindingSubtitleEvidence = (binding, context = {}) => {
  const key = subtitleContextKey(context);
  const filename = typeof binding.sourceFilename === "string" && binding.sourceFilename.trim() ? binding.sourceFilename : "";
  const fileIdx = Number.isSafeInteger(binding.fileIdx) && binding.fileIdx >= 0 ? binding.fileIdx : undefined;
  if (!key || (!filename && fileIdx === undefined)) return undefined;
  const candidates = [];
  for (const session of streamSessions.values()) {
    if (session.metadata?.subtitleContextKey !== key) continue;
    if (filename && filename !== session.metadata?.filename) continue;
    const refresh = session.refresh;
    if ((binding.debridProvider === "alldebrid") !== (refresh?.debridProvider === "alldebrid")) continue;
    if (fileIdx !== undefined && (refresh?.fileIdx !== undefined || !filename) && refresh?.fileIdx !== fileIdx) continue;
    if (!(refresh?.kind === "link" && refresh.link === binding.link)
      && !(binding.torrentId && refresh?.kind === "torrent" && String(refresh.torrentId) === String(binding.torrentId))) continue;
    candidates.push(session);
  }
  return getLatestSourceSubtitleState(candidates).evidence;
};

const createStreamPayload = ({
  downloadUrl,
  filename = "",
  host = "",
  filesize = 0,
  mimeType = "",
  torrentId = null,
  matchScore = null,
  matchSource = "",
  debridProvider,
  cacheIdentity = "",
  sourceContext = {},
  sourceFileVersion,
  sourceCacheUrl,
  sourceSubtitleState,
  subtitleIdentity,
  embeddedTurkishSubtitle,
  refresh = null
}) => {
  const audioCompatibility = getAudioCompatibility(filename);
  const sourceProfile = getSourcePlaybackProfile(filename, filesize);
  const subtitleState = sourceSubtitleState || getCachedSourceSubtitleState(sourceCacheUrl || downloadUrl, sourceFileVersion);
  const subtitleEvidence = subtitleState.inspected ? subtitleState.evidence : normalizeEmbeddedTurkishSubtitle(embeddedTurkishSubtitle)
    || subtitlePlaybackHistory.get(subtitleIdentity?.historyKey);
  const subtitleMetadata = subtitleEvidence ? { embeddedTurkishSubtitle: subtitleEvidence } : {};
  const contextKey = subtitleContextKey(sourceContext);
  const sessionId = createStreamSession(downloadUrl, {
    filename,
    host,
    filesize,
    mimeType,
    torrentId,
    matchScore,
    matchSource,
    ...(debridProvider === "alldebrid" ? { debridProvider } : {}),
    ...subtitleMetadata,
    ...(contextKey ? { subtitleContextKey: contextKey } : {}),
    ...(/^[a-f0-9]{64}$/.test(subtitleIdentity?.exactKey) ? { subtitleExactKey: subtitleIdentity.exactKey } : {}),
    ...(/^[a-f0-9]{64}$/.test(subtitleIdentity?.historyKey) ? { subtitleHistoryKey: subtitleIdentity.historyKey } : {}),
    ...(sourceFileVersion ? { sourceFileVersion } : {}),
    ...(cacheIdentity ? { cacheIdentity } : {}),
    audioCompatibility,
    sourceProfile
  }, refresh);
  const nativePlayback = matchSource === "local-library" || /^https?:\/\//i.test(String(downloadUrl || ""));

  return {
    streamUrl: `/api/real-debrid/stream/${sessionId}`,
    nativeSessionId: nativePlayback ? sessionId : undefined,
    nativePlayback,
    transcodeAudioUrl: audioCompatibility.status === "unsupported"
      ? `/api/real-debrid/transcode-audio/${sessionId}`
      : null,
    filename,
    host,
    filesize,
    mimeType,
    torrentId,
    matchScore,
    matchSource,
    ...(debridProvider === "alldebrid" ? { debridProvider } : {}),
    ...subtitleMetadata,
    audioCompatibility,
    sourceProfile,
    mediaInfoUrl: `/api/real-debrid/media-info/${sessionId}`,
    statusUrl: `/api/real-debrid/status/${sessionId}`,
    refreshable: Boolean(refresh)
  };
};

const cleanupSessions = async () => {
  const now = Date.now();
  for (const [sessionId, session] of streamSessions.entries()) {
    if (now - Number(session.lastAccessAt || session.createdAt) > SESSION_TTL_MS) {
      for (const activeRequest of session.activeRangeRequests?.values?.() || []) {
        activeRequest.controller?.abort?.();
      }
      for (const controller of session.passthroughControllers?.keys?.() || []) controller.abort?.();
      cancelStreamCacheTasks(session);
      activeAudioTranscodes.get(sessionId)?.();
      await stopSegmentPlaybackSessionsForStream(sessionId, "stream-session-expired");
      streamSessions.delete(sessionId);
    }
  }
};

setInterval(() => void cleanupSessions(), 1000 * 60 * 20).unref?.();

const unrestrictLink = async ({ link, password, token }) => {
  const body = formBody({ link, password });
  return rdFetch("/unrestrict/link", token, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body
  });
};

const getTorrentStatusText = (info = {}) => {
  const status = String(info?.status || "").trim();
  const progress = Number(info?.progress || 0);
  const seeders = Number(info?.seeders || 0);
  const parts = [];

  if (status) parts.push(`status=${status}`);
  if (Number.isFinite(progress) && progress > 0) parts.push(`progress=${Math.round(progress)}%`);
  if (Number.isFinite(seeders) && seeders > 0) parts.push(`seeders=${seeders}`);
  if (info?.error) parts.push(`error=${info.error}`);

  return parts.join(", ");
};

const throwIfTorrentFailed = (info = {}) => {
  const status = String(info?.status || "").toLowerCase();
  if (!["magnet_error", "error", "dead", "virus"].includes(status)) return;

  const detail = getTorrentStatusText(info);
  throw new Error(`Real-Debrid bu magneti hazirlayamadi${detail ? ` (${detail})` : ""}. Baska kaynak dene.`);
};

const resolveMagnet = async ({ link, token, seasonNumber, episodeNumber, fileIdx, strictEpisodeMatch }) => {
  const added = await rdFetch("/torrents/addMagnet", token, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: formBody({ magnet: link })
  });

  if (!added?.id) {
    throw new Error("Magnet Real-Debrid'e eklenemedi.");
  }

  const episodeQuery = { seasonNumber, episodeNumber, fileIdx, strictEpisodeMatch };
  let info = null;
  let files = "all";

  for (let attempt = 0; attempt < 30; attempt += 1) {
    info = await rdFetch(`/torrents/info/${added.id}`, token);
    throwIfTorrentFailed(info);

    if (Array.isArray(info?.links) && info.links.length > 0) {
      return {
        torrent: info,
        unrestricted: await unrestrictLink({ link: pickTorrentLink(info, info.links, episodeQuery), token })
      };
    }

    if (Array.isArray(info?.files) && info.files.length > 0) {
      files = pickTorrentFileIds(info.files, episodeQuery);
      break;
    }

    await sleep(1000);
  }

  if (!info || !Array.isArray(info?.files) || info.files.length === 0) {
    const detail = getTorrentStatusText(info || {});
    throw new Error(`Magnet metadata henuz hazir degil${detail ? ` (${detail})` : ""}. Sadece hash olan magnetlerde RD dosya listesini gec cikarabilir.`);
  }

  await rdFetch(`/torrents/selectFiles/${added.id}`, token, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: formBody({ files })
  });

  for (let attempt = 0; attempt < 24; attempt += 1) {
    info = await rdFetch(`/torrents/info/${added.id}`, token);
    throwIfTorrentFailed(info);
    if (Array.isArray(info?.links) && info.links.length > 0) {
      return {
        torrent: info,
        unrestricted: await unrestrictLink({ link: pickTorrentLink(info, info.links, episodeQuery), token })
      };
    }
    await sleep(1500);
  }

  const detail = getTorrentStatusText(info || {});
  throw new Error(`Torrent henuz stream linki uretmedi${detail ? ` (${detail})` : ""}. RD cache'te yoksa once indirmesi gerekir.`);

  throw new Error("Torrent hazır değil. Real-Debrid cache/download işlemi devam ediyor olabilir.");
};

const normalizeSearchText = (value = "") => String(value)
  .normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "")
  .toLowerCase()
  .replace(/&/g, " and ")
  .replace(/[^a-z0-9]+/g, " ")
  .trim();

const searchTokens = (value = "") => normalizeSearchText(value)
  .split(" ")
  .filter((token) => token.length > 1 && !["the", "and", "bir", "ile", "for"].includes(token));

const makeMediaKey = ({ mediaKey, title, originalTitle, year }) => {
  if (mediaKey) return String(mediaKey).trim();
  const normalizedTitle = normalizeSearchText(originalTitle || title);
  return normalizedTitle ? `${normalizedTitle}:${year || ""}` : "";
};

const makeTitleMediaKey = ({ title, originalTitle, year }) => {
  const normalizedTitle = normalizeSearchText(originalTitle || title);
  return normalizedTitle ? `${normalizedTitle}:${year || ""}` : "";
};

const sourceBindingId = (binding = {}) => {
  const link = String(binding.link || "").trim();
  const infoHash = getMagnetInfoHash(link);
  const identity = infoHash
    ? `btih:${infoHash}`
    : String(link || binding.torrentId || binding.torrentLink || binding.sourceFilename || "").trim();
  // Preserve every legacy RD id; provider-prefix only the new AD identities.
  return identity ? createHash("sha256").update(binding.debridProvider === "alldebrid" ? `alldebrid:${identity}` : identity).digest("hex").slice(0, 16) : "";
};

const normalizeSourceBindingList = (value) => {
  const candidates = Array.isArray(value)
    ? value
    : Array.isArray(value?.sources)
      ? value.sources
      : value && typeof value === "object" && value.link
        ? [value]
        : [];

  return candidates.filter((binding) => (
    binding
    && typeof binding === "object"
    && String(binding.link || "").trim()
  ));
};

const uniqueSourceBindings = (bindings = []) => {
  const byId = new Map();
  for (const binding of bindings) {
    const id = sourceBindingId(binding);
    if (!id) continue;
    const current = byId.get(id);
    if (!current || Date.parse(binding.updatedAt || 0) >= Date.parse(current.updatedAt || 0)) {
      byId.set(id, binding);
    }
  }
  return [...byId.values()]
    .sort((a, b) => Date.parse(b?.updatedAt || 0) - Date.parse(a?.updatedAt || 0));
};

const getSourceBindings = ({ mediaKey, title, originalTitle, year }) => {
  const primaryKey = makeMediaKey({ mediaKey, title, originalTitle, year });
  const fallbackKey = makeTitleMediaKey({ title, originalTitle, year });
  const directBindings = uniqueSourceBindings([
    ...normalizeSourceBindingList(sourceBindings[primaryKey]),
    ...normalizeSourceBindingList(sourceBindings[fallbackKey])
  ]);
  if (directBindings.length > 0) return directBindings;

  // A series-pack magnet can be reused across seasons. Keep every remembered
  // pack for that series so adding a new source never overwrites the old one.
  // Restrict the fallback to TMDB TV keys so same-named movie remakes never
  // inherit one another's source.
  if (/^tmdb-tv-/i.test(primaryKey)) {
    const normalizedTitle = normalizeSearchText(originalTitle || title);
    return uniqueSourceBindings(
      Object.values(sourceBindings)
        .flatMap(normalizeSourceBindingList)
        .filter((binding) => (
          binding?.type === "show"
          && isMagnet(binding?.link)
          && normalizeSearchText(binding?.originalTitle || binding?.title) === normalizedTitle
        ))
    );
  }

  return [];
};


const rememberSourceBinding = ({
  mediaKey,
  title,
  originalTitle,
  year,
  type,
  link,
  password,
  torrentId,
  torrentLink,
  sourceFilename,
  debridProvider
}) => {
  const primaryKey = makeMediaKey({ mediaKey, title, originalTitle, year });
  const fallbackKey = makeTitleMediaKey({ title, originalTitle, year });
  if (!primaryKey || !link) return false;

  const now = new Date().toISOString();
  const baseBindings = uniqueSourceBindings([
    ...normalizeSourceBindingList(sourceBindings[primaryKey]),
    ...normalizeSourceBindingList(sourceBindings[fallbackKey])
  ]);
  const incomingId = sourceBindingId({ link, debridProvider });
  const existing = baseBindings.find((binding) => sourceBindingId(binding) === incomingId);
  const binding = {
    ...(existing || {}),
    mediaKey: primaryKey,
    title,
    originalTitle,
    year,
    type,
    link,
    ...(debridProvider === "alldebrid" ? { debridProvider } : {}),
    ...(password ? { password } : {}),
    ...(torrentId ? { torrentId } : {}),
    ...(torrentLink ? { torrentLink } : {}),
    ...(sourceFilename ? { sourceFilename } : {}),
    createdAt: existing?.createdAt || existing?.updatedAt || now,
    updatedAt: now
  };
  const bindings = uniqueSourceBindings([
    binding,
    ...baseBindings.filter((candidate) => sourceBindingId(candidate) !== incomingId)
  ]).slice(0, 25);

  sourceBindings[primaryKey] = bindings;
  if (fallbackKey && fallbackKey !== primaryKey) {
    sourceBindings[fallbackKey] = bindings;
  }

  saveSourceBindings();
  return true;
};

const forgetSourceBinding = ({ mediaKey, title, originalTitle, year }, binding) => {
  const bindingId = sourceBindingId(binding);
  if (!bindingId) return false;

  const keys = new Set([
    makeMediaKey({ mediaKey, title, originalTitle, year }),
    makeTitleMediaKey({ title, originalTitle, year }),
    String(binding?.mediaKey || "").trim(),
    makeTitleMediaKey(binding || {})
  ].filter(Boolean));
  let changed = false;

  for (const key of keys) {
    const current = normalizeSourceBindingList(sourceBindings[key]);
    if (current.length === 0) continue;
    const remaining = current.filter((candidate) => sourceBindingId(candidate) !== bindingId);
    if (remaining.length === current.length) continue;
    changed = true;
    if (remaining.length > 0) sourceBindings[key] = remaining;
    else delete sourceBindings[key];
  }

  if (changed) saveSourceBindings();
  return changed;
};

const sourceBindingSuggestion = (binding, context = {}) => {
  const evidence = getCachedBindingSubtitleEvidence(binding, context);
  return {
  savedSource: true,
  savedSourceId: sourceBindingId(binding),
  sourceLink: binding.link,
  filename: binding.sourceFilename || binding.title || (binding.debridProvider === "alldebrid" ? "Kayıtlı AllDebrid kaynağı" : "Kayıtlı Real-Debrid kaynağı"),
  host: binding.debridProvider === "alldebrid" ? "Kayıtlı AD" : "Kayıtlı RD",
  ...(binding.debridProvider === "alldebrid" ? { debridProvider: "alldebrid" } : {}),
  matchSource: "saved",
  ...(evidence ? { embeddedTurkishSubtitle: evidence } : {}),
  savedAt: binding.updatedAt || binding.createdAt || ""
  };
};

const buildEpisodePatterns = ({ seasonNumber, episodeNumber } = {}) => {
  const season = Number(seasonNumber || 0);
  const episode = Number(episodeNumber || 0);
  if (seasonNumber === undefined || seasonNumber === null || String(seasonNumber).trim() === ""
    || !Number.isInteger(season) || season < 0 || !Number.isInteger(episode) || episode <= 0) return [];

  const s = String(season).padStart(2, "0");
  const e = String(episode).padStart(2, "0");

  return [
    new RegExp(`\\bs${s}e${e}\\b`, "i"),
    new RegExp(`\\bs[ ._-]*0?${season}[ ._-]*e[ ._-]*0?${episode}\\b`, "i"),
    new RegExp(`\\b${season}x${e}\\b`, "i"),
    new RegExp(`\\b0?${season}[ ._-]*x[ ._-]*0?${episode}\\b`, "i"),
    new RegExp(`\\b${season}x${episode}\\b`, "i"),
    new RegExp(`\\bseason[ ._-]*${season}[ ._-]*episode[ ._-]*${episode}\\b`, "i"),
    new RegExp(`\\bsezon[ ._-]*${season}[ ._-]*(?:bolum|bölüm|episode)[ ._-]*${episode}\\b`, "i")
  ];
};

const hasEpisodePattern = (candidateName = "", query = {}) => {
  const rawCandidate = String(candidateName || "");
  return buildEpisodePatterns(query).some((pattern) => pattern.test(rawCandidate));
};

const sourceEpisodeConflict = (candidateName = "", query = {}) => {
  const expectedSeason = Number(query.seasonNumber || 0);
  const expectedEpisode = Number(query.episodeNumber || 0);
  if (query.seasonNumber === undefined || query.seasonNumber === null || !Number.isInteger(expectedSeason)
    || expectedSeason < 0 || !Number.isInteger(expectedEpisode) || expectedEpisode <= 0) return false;

  const candidate = String(candidateName || "").toLowerCase();
  const matches = [
    ...candidate.matchAll(/\bs[ ._-]*(\d{1,4})[ ._-]*e[ ._-]*(\d{1,5})\b/gi),
    ...candidate.matchAll(/\b(\d{1,4})[ ._-]*x[ ._-]*(\d{1,5})\b/gi)
  ];

  return matches.some((match) => {
    const season = Number(match[1] || 0);
    const episode = Number(match[2] || 0);
    return season >= 0 && episode > 0 && (season !== expectedSeason || episode !== expectedEpisode);
  });
};

const scoreCloudMatch = ({ title, originalTitle, year, seasonNumber, episodeNumber }, candidateName = "") => {
  const candidate = normalizeSearchText(candidateName);
  if (!candidate) return 0;

  const titleText = normalizeSearchText(title);
  const originalText = normalizeSearchText(originalTitle);
  const tokens = searchTokens(title);
  const originalTokens = searchTokens(originalTitle).filter((token) => !tokens.includes(token));
  const allTokens = [...tokens, ...originalTokens.slice(0, 3)];

  if (allTokens.length === 0) return 0;

  const tokenHits = allTokens.filter((token) => candidate.includes(token)).length;
  let score = tokenHits / allTokens.length;

  if (titleText && candidate.includes(titleText)) score += 0.35;
  if (originalText && candidate.includes(originalText)) score += 0.2;

  const yearText = year ? String(year) : "";
  const candidateYears = candidate.match(/\b(19|20)\d{2}\b/g) || [];
  if (yearText && candidate.includes(yearText)) score += 0.24;
  if (yearText && candidateYears.length > 0 && !candidateYears.includes(yearText)) score -= 0.22;
  if (seasonNumber && episodeNumber) {
    if (sourceEpisodeConflict(candidateName, { seasonNumber, episodeNumber })) score -= 0.75;
    else if (hasEpisodePattern(candidateName, { seasonNumber, episodeNumber })) score += 0.55;
    else score -= 0.22;
  }
  score += audioCompatibilityWeight(candidateName);

  return Math.max(0, Math.min(1.25, score));
};


const SOURCE_MATCH_STOPWORDS = new Set([
  "the", "and", "for", "with", "from", "into", "part", "chapter",
  "movie", "film", "extended", "edition", "cut", "remastered",
  "bir", "ile", "ve", "veya", "icin", "i?in"
]);

const strictSourceTokens = (value = "") => normalizeSearchText(value)
  .split(" ")
  .filter((token) => token.length > 2 && !SOURCE_MATCH_STOPWORDS.has(token));

const sourceYearConflict = (candidateName = "", year) => {
  const expectedYear = year ? String(year) : "";
  if (!expectedYear) return false;

  const candidateYears = normalizeSearchText(candidateName).match(/\b(19|20)\d{2}\b/g) || [];
  if (candidateYears.length === 0) return false;

  return !candidateYears.includes(expectedYear);
};

const hasExactSourceTitle = ({ title = "", originalTitle = "" } = {}, candidateName = "") => {
  const candidate = normalizeSearchText(candidateName);
  const titles = [title, originalTitle]
    .map((value) => normalizeSearchText(value))
    .filter((value, index, list) => value.length >= 4 && list.indexOf(value) === index);

  return titles.some((value) => candidate.includes(value));
};

const isLikelyCorrectSource = ({ title = "", originalTitle = "", year, seasonNumber, episodeNumber } = {}, candidateName = "") => {
  const candidate = normalizeSearchText(candidateName);
  if (!candidate) return false;

  if (!seasonNumber && !episodeNumber && sourceYearConflict(candidateName, year)) return false;
  if (sourceEpisodeConflict(candidateName, { seasonNumber, episodeNumber })) return false;
  if (seasonNumber && episodeNumber && !hasEpisodePattern(candidateName, { seasonNumber, episodeNumber })) return false;

  if (hasExactSourceTitle({ title, originalTitle }, candidateName)) return true;

  const titleTokens = strictSourceTokens(title);
  const originalTokens = strictSourceTokens(originalTitle);
  const tokens = [...new Set([...titleTokens, ...originalTokens])];

  if (!tokens.length) return false;

  const hits = tokens.filter((token) => candidate.includes(token)).length;

  if (tokens.length >= 4) return hits >= 2;
  if (tokens.length >= 2) return hits >= 2;

  const onlyToken = tokens[0];
  const yearText = year ? String(year) : "";

  return Boolean(
    onlyToken &&
    candidate.includes(onlyToken) &&
    (!yearText || candidate.includes(yearText))
  );
};

const subtitleCandidateMatchesQuery = ({
  title = "",
  originalTitle = "",
  year,
  seasonNumber,
  episodeNumber
} = {}, fileName = "", release = "") => {
  const candidateName = `${fileName || ""} ${release || ""}`.trim();
  const candidate = normalizeSearchText(candidateName);
  if (!candidate) return false;

  if (!(seasonNumber && episodeNumber) && sourceYearConflict(candidateName, year)) return false;

  if (seasonNumber && episodeNumber) {
    if (sourceEpisodeConflict(candidateName, { seasonNumber, episodeNumber })) return false;
    if (!hasEpisodePattern(candidateName, { seasonNumber, episodeNumber })) return false;
  }

  if (hasExactSourceTitle({ title, originalTitle }, candidateName)) return true;

  const titleTokens = strictSourceTokens(title);
  const originalTokens = strictSourceTokens(originalTitle);
  const tokens = [...new Set([...titleTokens, ...originalTokens])];

  if (!tokens.length) return true;

  const hits = tokens.filter((token) => candidate.includes(token)).length;

  if (seasonNumber && episodeNumber) {
    return hits >= Math.min(2, tokens.length);
  }

  return hits >= 1;
};

const getVideoMimeType = (filePath = "") => {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".mp4" || ext === ".m4v") return "video/mp4";
  if (ext === ".webm") return "video/webm";
  if (ext === ".ts") return "video/mp2t";
  if (ext === ".mov") return "video/quicktime";
  if (ext === ".avi") return "video/x-msvideo";
  if (ext === ".mkv") return "video/x-matroska";
  return "application/octet-stream";
};

const scanLocalLibraryEntries = async () => {
  const roots = getConfiguredLocalRoots();
  const rootsKey = roots.join("|");
  const entries = [];
  const fileCandidates = [];
  const queue = [];
  const availableRoots = [];
  const missingRoots = [];

  for (const root of roots) {
    try {
      const stat = await fs.promises.stat(root);
      if (stat.isDirectory()) {
        availableRoots.push(root);
        queue.push({ dir: root, depth: 0, root });
      } else {
        missingRoots.push(root);
      }
    } catch (error) {
      missingRoots.push(root);
    }
  }

  while (queue.length > 0 && fileCandidates.length < LOCAL_LIBRARY_MAX_FILES) {
    const current = queue.shift();
    let dirents = [];

    try {
      dirents = await fs.promises.readdir(current.dir, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const dirent of dirents) {
      if (fileCandidates.length >= LOCAL_LIBRARY_MAX_FILES) break;
      const fullPath = path.join(current.dir, dirent.name);
      if (dirent.isDirectory()) {
        queue.push({ dir: fullPath, depth: current.depth + 1, root: current.root });
        continue;
      }

      if (!dirent.isFile() || !isVideoFile({ path: fullPath })) continue;

      const relativePath = path.relative(current.root, fullPath);
      const folderName = path.basename(path.dirname(fullPath));
      const filename = path.basename(fullPath);
      const matchName = `${relativePath} ${folderName} ${filename}`;
      fileCandidates.push({
        path: fullPath,
        root: current.root,
        relativePath,
        folderName,
        filename,
        matchName,
        searchText: normalizeSearchText(matchName)
      });
    }
  }

  let statCursor = 0;
  const statWorker = async () => {
    while (statCursor < fileCandidates.length) {
      const candidateIndex = statCursor;
      statCursor += 1;
      const candidate = fileCandidates[candidateIndex];

      try {
        const stat = await fs.promises.stat(candidate.path);
        entries.push({
          ...candidate,
          filesize: stat.size,
          modifiedAt: stat.mtimeMs
        });
      } catch {
        // Ignore files that disappear while scanning.
      }
    }
  };

  await Promise.all(
    Array.from(
      { length: Math.min(LOCAL_LIBRARY_STAT_CONCURRENCY, Math.max(1, fileCandidates.length)) },
      () => statWorker()
    )
  );
  entries.sort((left, right) => left.relativePath.localeCompare(right.relativePath, "en"));

  return {
    rootsKey,
    loadedAt: Date.now(),
    scannedAt: Date.now(),
    availableRoots,
    missingRoots,
    entries
  };
};

const rebuildLocalLibraryIndexOperation = async () => {
  if (!LOCAL_LIBRARY_ENABLED || LOCAL_LIBRARY_ROOTS.length === 0) {
    localLibraryCache = {
      rootsKey: getLocalLibraryRootsKey(),
      loadedAt: Date.now(),
      scannedAt: Date.now(),
      entries: []
    };
    saveLocalLibraryIndex(localLibraryCache);
    return localLibraryCache;
  }

  const nextIndex = await scanLocalLibraryEntries();

  if (nextIndex.availableRoots.length === 0 && LOCAL_LIBRARY_ROOTS.length > 0) {
    const previousIndex = loadLocalLibraryIndex();
    if (previousIndex.rootsKey === nextIndex.rootsKey && previousIndex.entries.length > 0) {
      localLibraryCache = previousIndex;
    }

    const error = new Error(`Local library root erişilemiyor: ${nextIndex.missingRoots.join(", ") || LOCAL_LIBRARY_ROOTS.join(", ")}`);
    error.code = "LOCAL_LIBRARY_ROOT_UNAVAILABLE";
    error.missingRoots = nextIndex.missingRoots;
    error.previousFileCount = localLibraryCache.entries?.length || 0;
    throw error;
  }

  localLibraryCache = nextIndex;
  saveLocalLibraryIndex(localLibraryCache);
  return localLibraryCache;
};

const rebuildLocalLibraryIndex = async () => {
  if (localLibraryRebuildPromise) return localLibraryRebuildPromise;
  localLibraryRebuildPromise = rebuildLocalLibraryIndexOperation()
    .finally(() => {
      localLibraryRebuildPromise = null;
    });
  return localLibraryRebuildPromise;
};

const listLocalLibraryEntries = async ({ refresh = false } = {}) => {
  if (!LOCAL_LIBRARY_ENABLED || LOCAL_LIBRARY_ROOTS.length === 0) return [];

  const rootsKey = getLocalLibraryRootsKey();
  const now = Date.now();

  if (refresh || localLibraryCache.rootsKey !== rootsKey) {
    return (await rebuildLocalLibraryIndex()).entries;
  }

  if (
    localLibraryCache.scannedAt
    && localLibraryCache.rootsKey === rootsKey
    && now - Number(localLibraryCache.scannedAt || 0) <= LOCAL_LIBRARY_CACHE_MS
  ) {
    return localLibraryCache.entries;
  }

  localLibraryCache = loadLocalLibraryIndex();

  if (
    localLibraryCache.rootsKey === rootsKey &&
    localLibraryCache.scannedAt &&
    now - Number(localLibraryCache.scannedAt || 0) <= LOCAL_LIBRARY_CACHE_MS
  ) {
    localLibraryCache.loadedAt = now;
    return localLibraryCache.entries;
  }

  return (await rebuildLocalLibraryIndex()).entries;
};

const createLocalStreamPayload = (entry, query, matchScore) => createStreamPayload({
  downloadUrl: entry.path,
  filename: entry.filename,
  host: "Yerel Arşiv",
  filesize: entry.filesize,
  sourceContext: query,
  sourceFileVersion: { size: entry.filesize, modifiedAt: entry.modifiedAt },
  sourceSubtitleState: getSelectedLocalSourceSubtitleState(entry.path, { size: entry.filesize, modifiedAt: entry.modifiedAt }, query),
  mimeType: getVideoMimeType(entry.path),
  matchScore,
  matchSource: "local-library"
});

const getLocalLibrarySuggestions = async (query = {}) => {
  const entries = await listLocalLibraryEntries();
  const expectedYear = query.year ? String(query.year) : "";
  const expectedSourceFilename = normalizeSearchText(query.sourceFilename || "");
  const titleTokens = [
    ...strictSourceTokens(query.title),
    ...strictSourceTokens(query.originalTitle)
  ].filter((token, index, list) => list.indexOf(token) === index);

  const ranked = entries
    .filter((entry) => {
      const searchText = entry.searchText || normalizeSearchText(entry.matchName);
      const isRememberedSourceFile = Boolean(
        expectedSourceFilename
        && normalizeSearchText(entry.filename) === expectedSourceFilename
      );

      if (expectedYear && !isRememberedSourceFile) {
        const candidateYears = searchText.match(/\b(19|20)\d{2}\b/g) || [];
        if (candidateYears.length > 0 && !candidateYears.includes(expectedYear)) return false;
      }

      if (query.seasonNumber && query.episodeNumber && !hasEpisodePattern(entry.matchName, query)) {
        return false;
      }

      if (
        !isRememberedSourceFile
        && titleTokens.length > 0
        && !titleTokens.some((token) => searchText.includes(token))
      ) {
        return false;
      }

      return true;
    })
    .map((entry) => {
      const isRememberedSourceFile = Boolean(
        expectedSourceFilename
        && normalizeSearchText(entry.filename) === expectedSourceFilename
      );
      const score = isRememberedSourceFile ? 1.4 : scoreCloudMatch(query, entry.matchName);
      const yearBonus = expectedYear && (entry.searchText || normalizeSearchText(entry.matchName)).includes(expectedYear) ? 0.12 : 0;
      const titleBonus = hasExactSourceTitle(query, entry.matchName) ? 0.18 : 0;
      const matchScore = isRememberedSourceFile
        ? 1.4
        : Math.min(1.4, score + yearBonus + titleBonus);

      return {
        entry,
        score: matchScore,
        matchScore,
        isRememberedSourceFile,
        filename: entry.filename,
        filesize: entry.filesize,
        sourceProfile: getSourcePlaybackProfile(entry.filename, entry.filesize)
      };
    })
    .filter((candidate) => candidate.matchScore >= 0.5)
    .filter((candidate) => (
      candidate.isRememberedSourceFile
      || isLikelyCorrectSource(query, candidate.entry.matchName)
    ))
    .sort(compareSourcePreference);

  return ranked.slice(0, 8).map((candidate) => createLocalStreamPayload(
    candidate.entry,
    query,
    candidate.matchScore
  ));
};

const resolveLocalLibraryMedia = async (query = {}) => {
  const suggestions = await getLocalLibrarySuggestions(query);
  const best = suggestions[0] || null;
  if (!best) return null;

  // A Zurg/rclone directory entry can remain visible even when RD has marked
  // the underlying file as broken (WebDAV answers 423). Do not hand that ghost
  // file to mpv or the byte-range relay; both would otherwise fail after the
  // UI has already committed to local playback.
  const localSession = streamSessions.get(String(best.nativeSessionId || ""));
  const zurgDirectUrl = toZurgDavUrl(localSession?.url || "");
  if (zurgDirectUrl) {
    const transportUrl = await resolveZurgTransportUrl(localSession, { timeoutMs: 4000 });
    if (!transportUrl) {
      streamSessions.delete(String(best.nativeSessionId || ""));
      return null;
    }
  }

  const score = Number(best.matchScore || 0);
  if (query.seasonNumber && query.episodeNumber) {
    return score >= 0.92 ? best : null;
  }

  if (score >= 0.88) return best;

  const candidateName = best.filename || "";
  const yearText = query.year ? String(query.year) : "";
  const isOnlySafeYearCandidate =
    suggestions.length === 1 &&
    score >= 0.52 &&
    yearText &&
    normalizeSearchText(candidateName).includes(yearText) &&
    !sourceYearConflict(candidateName, query.year);

  return isOnlySafeYearCandidate ? best : null;
};

let mediaPrefetchGeneration = 0;
let mediaPrefetchTimer = null;
let activeMediaPrefetchStream = null;
let activeMediaPrefetchController = null;
const mediaPrefetchState = {
  status: "idle",
  currentFile: "",
  queuedFiles: [],
  completedFiles: [],
  bytesRead: 0,
  totalBytes: 0,
  error: "",
  updatedAt: 0
};

const isZurgMountedPath = (filePath = "") => /^z:\\/i.test(String(filePath || ""));

const toZurgDavUrl = (filePath = "") => {
  const value = String(filePath || "").trim();
  if (!isZurgMountedPath(value)) return "";
  const relativePath = value.replace(/^z:\\+/i, "");
  const encodedPath = relativePath
    .split(/\\+/)
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  return encodedPath ? `${ZURG_DAV_BASE_URL}/${encodedPath}` : "";
};

const rememberZurgTransportUrl = (session, url) => {
  const cacheKey = String(session?.cacheIdentity || "");
  if (!cacheKey || !/^https?:\/\//i.test(String(url || ""))) return;
  zurgTransportUrlCache.set(cacheKey, {
    url: String(url),
    expiresAt: Date.now() + ZURG_TRANSPORT_URL_CACHE_MS
  });
  while (zurgTransportUrlCache.size > 512) {
    const oldestKey = zurgTransportUrlCache.keys().next().value;
    if (!oldestKey) break;
    zurgTransportUrlCache.delete(oldestKey);
  }
};

const resolveZurgTransportUrl = async (session, { force = false, timeoutMs = 4000 } = {}) => {
  if (!session || !isZurgMountedPath(session.url)) return "";
  const cacheKey = String(session.cacheIdentity || "");
  if (force && cacheKey) zurgTransportUrlCache.delete(cacheKey);
  if (!force && /^https?:\/\//i.test(String(session.transportUrl || ""))) {
    return session.transportUrl;
  }
  if (!force && cacheKey) {
    const cached = zurgTransportUrlCache.get(cacheKey);
    if (cached?.expiresAt > Date.now() && /^https?:\/\//i.test(String(cached.url || ""))) {
      session.transportUrl = cached.url;
      return session.transportUrl;
    }
    if (cached) zurgTransportUrlCache.delete(cacheKey);
  }

  const davUrl = toZurgDavUrl(session.url);
  if (!davUrl) return "";
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(1000, Number(timeoutMs) || 4000));
  timer.unref?.();
  try {
    const response = await fetch(davUrl, {
      method: "GET",
      headers: { Range: "bytes=0-0", "Accept-Encoding": "identity" },
      redirect: "manual",
      signal: controller.signal
    });
    const location = response.headers.get("location") || "";
    const contentType = response.headers.get("content-type") || "";
    const redirectReady = response.status >= 300 && response.status < 400 && Boolean(location);
    const mediaReady = (response.ok || response.status === 206) && !/text\/|html|json|xml/i.test(contentType);
    await response.body?.cancel().catch(() => undefined);
    if (redirectReady) {
      session.transportUrl = new URL(location, davUrl).href;
      rememberZurgTransportUrl(session, session.transportUrl);
      return session.transportUrl;
    }
    if (mediaReady) {
      session.transportUrl = davUrl;
      rememberZurgTransportUrl(session, session.transportUrl);
      return session.transportUrl;
    }
    session.transportUrl = "";
    return "";
  } catch {
    session.transportUrl = "";
    return "";
  } finally {
    clearTimeout(timer);
  }
};

const probeNativeHttpSource = async (sourceUrl, { followRedirects = true, timeoutMs = 6000 } = {}) => {
  if (!/^https?:\/\//i.test(String(sourceUrl || ""))) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(1000, Number(timeoutMs) || 6000));
  timer.unref?.();
  try {
    const response = await fetch(sourceUrl, {
      method: "GET",
      headers: {
        Range: "bytes=0-0",
        "Accept-Encoding": "identity"
      },
      redirect: followRedirects ? "follow" : "manual",
      signal: controller.signal
    });
    const redirectReady = response.status >= 300 && response.status < 400 && Boolean(response.headers.get("location"));
    const contentType = String(response.headers.get("content-type") || "");
    const invalidContent = /text\/|html|json|xml/i.test(contentType);
    const mediaReady = (response.ok || response.status === 206) && !invalidContent;
    await response.body?.cancel().catch(() => undefined);
    return redirectReady || mediaReady;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
};

const setMediaPrefetchState = (patch = {}) => {
  Object.assign(mediaPrefetchState, patch, { updatedAt: Date.now() });
};

const buildMediaPrefetchBlockPlan = (entry, order = 0) => {
  const fileSize = Number(entry?.filesize || 0) || 0;
  const blockBytes = STREAM_CACHE_LOW_BLOCK_BYTES;
  if (!(fileSize > 0)) return { blockBytes, blockIndexes: [], totalBytes: 0 };

  const safeOrder = Math.max(0, Math.min(Number(order) || 0, MEDIA_PREFETCH_OPENING_MB.length - 1));
  const openingBytes = Math.min(
    fileSize,
    MEDIA_PREFETCH_OPENING_MB[safeOrder] * STREAM_CACHE_MB
  );
  const indexes = new Set();
  const openingBlocks = Math.max(1, Math.ceil(openingBytes / blockBytes));
  for (let index = 0; index < openingBlocks; index += 1) indexes.add(index);

  // The tail normally contains Matroska cues. Sparse timeline windows give
  // common large jumps a warm landing without downloading the whole episode.
  const checkpoints = safeOrder === 0
    ? [0.25, 0.5, 0.75, 0.9]
    : safeOrder === 1
      ? [0.5]
      : [];
  checkpoints.forEach((ratio) => {
    indexes.add(Math.floor((fileSize * ratio) / blockBytes));
  });
  indexes.add(Math.max(0, Math.ceil(fileSize / blockBytes) - 1));

  const blockIndexes = [...indexes]
    .filter((blockIndex) => blockIndex * blockBytes < fileSize)
    .sort((a, b) => a - b);
  const totalBytes = blockIndexes.reduce((sum, blockIndex) => (
    sum + Math.min(blockBytes, fileSize - blockIndex * blockBytes)
  ), 0);
  return { blockBytes, blockIndexes, totalBytes };
};

const prefetchMountedFile = async (entry, generation, order = 0) => {
  const directUrl = toZurgDavUrl(entry.path);
  if (directUrl) {
    const prefetchSessionId = createStreamSession(entry.path, {
      filename: entry.filename,
      host: "Zurg smart cache",
      filesize: Number(entry.filesize || 0) || 0,
      mimeType: getVideoMimeType(entry.path),
      matchSource: "local-library",
      sourceProfile: getSourcePlaybackProfile(entry.filename, entry.filesize)
    });
    const prefetchSession = streamSessions.get(prefetchSessionId);
    const plan = buildMediaPrefetchBlockPlan(entry, order);
    setMediaPrefetchState({ bytesRead: 0, totalBytes: plan.totalBytes });

    try {
      const transportUrl = await resolveZurgTransportUrl(prefetchSession, { timeoutMs: 8000 });
      if (generation !== mediaPrefetchGeneration) return false;
      if (!transportUrl) throw new Error("Sonraki bölüm doğrudan bağlantısı hazırlanamadı.");
      await prefetchStreamCachePlan(prefetchSessionId, prefetchSession, plan, generation, (bytesRead) => {
        setMediaPrefetchState({ bytesRead, totalBytes: plan.totalBytes });
      });
      return generation === mediaPrefetchGeneration;
    } finally {
      cancelStreamCacheTasks(prefetchSession, { backgroundOnly: true });
      streamSessions.delete(prefetchSessionId);
    }
  }

  const bytesPerSecond = MEDIA_PREFETCH_MBPS * 1_000_000 / 8;
  const stream = fs.createReadStream(entry.path, { highWaterMark: 1024 * 1024 });
  activeMediaPrefetchStream = stream;
  let bytesRead = 0;
  const startedAt = Date.now();

  try {
    for await (const chunk of stream) {
      if (generation !== mediaPrefetchGeneration) {
        stream.destroy();
        return false;
      }

      bytesRead += chunk.length;
      setMediaPrefetchState({
        bytesRead,
        totalBytes: Number(entry.filesize || 0)
      });

      const expectedElapsedMs = bytesRead / bytesPerSecond * 1000;
      const actualElapsedMs = Date.now() - startedAt;
      if (expectedElapsedMs > actualElapsedMs) {
        await new Promise((resolve) => {
          const timer = setTimeout(resolve, Math.min(1000, expectedElapsedMs - actualElapsedMs));
          timer.unref?.();
        });
      }
    }
    return generation === mediaPrefetchGeneration;
  } finally {
    if (activeMediaPrefetchStream === stream) activeMediaPrefetchStream = null;
  }
};

const runMediaPrefetchQueue = async (entries, generation) => {
  setMediaPrefetchState({
    status: entries.length > 0 ? "prefetching" : "idle",
    queuedFiles: entries.map((entry) => entry.filename),
    completedFiles: [],
    currentFile: "",
    bytesRead: 0,
    totalBytes: 0,
    error: ""
  });

  for (let index = 0; index < entries.length; index += 1) {
    if (generation !== mediaPrefetchGeneration) return;
    const entry = entries[index];
    setMediaPrefetchState({
      currentFile: entry.filename,
      queuedFiles: entries.slice(index + 1).map((candidate) => candidate.filename),
      bytesRead: 0,
      totalBytes: Number(entry.filesize || 0)
    });

    try {
      const completed = await prefetchMountedFile(entry, generation, index);
      if (!completed) return;
      setMediaPrefetchState({
        completedFiles: [...mediaPrefetchState.completedFiles, entry.filename]
      });
    } catch (error) {
      if (generation !== mediaPrefetchGeneration) return;
      setMediaPrefetchState({
        status: "error",
        error: error instanceof Error ? error.message : String(error)
      });
      return;
    }
  }

  if (generation === mediaPrefetchGeneration) {
    setMediaPrefetchState({
      status: "ready",
      currentFile: "",
      queuedFiles: [],
      bytesRead: 0,
      totalBytes: 0
    });
  }
};

const scheduleNextEpisodePrefetch = async (query = {}, currentSessionId = "") => {
  const seasonNumber = Number(query.seasonNumber || 0);
  const episodeNumber = Number(query.episodeNumber || 0);
  if (!seasonNumber || !episodeNumber) return;

  const session = streamSessions.get(String(currentSessionId || ""));
  if (!session || !isLocalStreamSession(session) || !isZurgMountedPath(session.url)) return;

  const entries = await listLocalLibraryEntries();
  const titleTokens = [
    ...strictSourceTokens(query.title),
    ...strictSourceTokens(query.originalTitle)
  ].filter((token, index, list) => list.indexOf(token) === index);
  const currentOrdinal = seasonNumber * 10_000 + episodeNumber;

  const candidates = entries
    .map((entry) => ({
      entry,
      episode: parseEpisodeNumbersFromValue(entry.matchName)
    }))
    .filter(({ entry, episode }) => {
      if (!isZurgMountedPath(entry.path)) return false;
      if (!episode.seasonNumber || !episode.episodeNumber) return false;
      const ordinal = episode.seasonNumber * 10_000 + episode.episodeNumber;
      if (ordinal <= currentOrdinal) return false;
      const searchText = entry.searchText || normalizeSearchText(entry.matchName);
      return titleTokens.length === 0 || titleTokens.some((token) => searchText.includes(token));
    })
    .sort((a, b) => (
      a.episode.seasonNumber - b.episode.seasonNumber
      || a.episode.episodeNumber - b.episode.episodeNumber
      || Number(b.entry.filesize || 0) - Number(a.entry.filesize || 0)
    ));

  const selected = [];
  const seenEpisodeKeys = new Set();
  let selectedBytes = 0;

  for (const candidate of candidates) {
    const episodeKey = `${candidate.episode.seasonNumber}:${candidate.episode.episodeNumber}`;
    if (seenEpisodeKeys.has(episodeKey)) continue;
    const filesize = Number(candidate.entry.filesize || 0);
    if (filesize <= 0) continue;
    const plannedBytes = isZurgMountedPath(candidate.entry.path)
      ? buildMediaPrefetchBlockPlan(candidate.entry, selected.length).totalBytes
      : filesize;
    if (selected.length > 0 && selectedBytes + plannedBytes > MEDIA_PREFETCH_MAX_TOTAL_BYTES) break;

    seenEpisodeKeys.add(episodeKey);
    selected.push(candidate.entry);
    selectedBytes += plannedBytes;
    if (selected.length >= MEDIA_PREFETCH_COUNT) break;
  }

  mediaPrefetchGeneration += 1;
  const generation = mediaPrefetchGeneration;
  if (mediaPrefetchTimer) clearTimeout(mediaPrefetchTimer);
  activeMediaPrefetchController?.abort();
  activeMediaPrefetchController = null;
  activeMediaPrefetchStream?.destroy();
  activeMediaPrefetchStream = null;

  setMediaPrefetchState({
    status: selected.length > 0 ? "scheduled" : "idle",
    queuedFiles: selected.map((entry) => entry.filename),
    completedFiles: [],
    currentFile: "",
    bytesRead: 0,
    totalBytes: selectedBytes,
    error: ""
  });

  if (selected.length === 0) return;
  mediaPrefetchTimer = setTimeout(() => {
    mediaPrefetchTimer = null;
    void runMediaPrefetchQueue(selected, generation);
  }, MEDIA_PREFETCH_START_DELAY_MS);
  mediaPrefetchTimer.unref?.();
};

const listRealDebridPages = async (pathname, token, maxPages = 4, options = {}) => {
  const results = [];

  for (let page = 1; page <= maxPages; page += 1) {
    const separator = pathname.includes("?") ? "&" : "?";
    const payload = await rdFetch(`${pathname}${separator}limit=100&page=${page}`, token, options.signal ? { signal: options.signal } : {});
    if (!Array.isArray(payload) || payload.length === 0) break;
    results.push(...payload);
    if (payload.length < 100) break;
  }

  return results;
};

const rankCloudItems = (items, query, nameSelector, minScore = 0.2, sizeSelector = () => 0) => items
  .map((item) => {
    const name = nameSelector(item);
    const filesize = Number(sizeSelector(item) || 0) || 0;
    return {
      item,
      name,
      filesize,
      score: scoreCloudMatch(query, name),
      sourceProfile: getSourcePlaybackProfile(name, filesize)
    };
  })
  .filter((entry) => entry.score >= minScore)
  .sort(compareSourcePreference);

const buildProviderQuery = ({ title, originalTitle, year, seasonNumber, episodeNumber } = {}) => {
  const baseTitle = originalTitle || title || "";
  if (!baseTitle) return "";

  if (seasonNumber && episodeNumber) {
    return `${baseTitle} S${String(seasonNumber).padStart(2, "0")}E${String(episodeNumber).padStart(2, "0")}`;
  }

  return year ? `${baseTitle} ${year}` : baseTitle;
};

const searchProwlarrMagnetSources = async (query) => {
  if (!PROWLARR_PROVIDER_ENABLED) return [];
  if (!PROWLARR_URL || !PROWLARR_API_KEY) return [];

  const searchQuery = buildProviderQuery(query);
  if (!searchQuery) return [];

  const url = new URL(`${PROWLARR_URL}/api/v1/search`);
  url.searchParams.set("query", searchQuery);
  url.searchParams.set("limit", String(PROWLARR_MAX_RESULTS));

  const response = await fetch(url, {
    headers: {
      "X-Api-Key": PROWLARR_API_KEY,
      Accept: "application/json"
    },
    signal: createUpstreamAbortSignal(query.signal, UPSTREAM_API_TIMEOUT_MS)
  });

  const payload = await response.json().catch(() => []);
  if (!response.ok || !Array.isArray(payload)) return [];

  return payload
    .map((item) => {
      const filename = String(item.title || item.name || item.releaseTitle || "").trim();
      const sourceLink = String(item.magnetUrl || "").trim();
      const filesize = Number(item.size || item.filesize || 0) || 0;
      const score = scoreCloudMatch(query, filename);

      return {
        sourceLink,
        filename,
        host: item.indexer ? `Prowlarr • ${item.indexer}` : "Prowlarr",
        filesize,
        seeders: Number(item.seeders || 0) || 0,
        matchScore: score,
        matchSource: "prowlarr",
        sourceProfile: getSourcePlaybackProfile(filename, filesize)
      };
    })
    .filter((entry) => entry.sourceLink && entry.filename)
    .filter((entry) => entry.matchScore >= 0.18 && isLikelyCorrectSource(query, entry.filename))
    .sort((a, b) => {
      const seedDelta = Math.min(Number(b.seeders || 0), 200) - Math.min(Number(a.seeders || 0), 200);
      const preferenceDelta = compareSourcePreference(a, b);
      return preferenceDelta || seedDelta;
    })
    .slice(0, 8);
};

const getProwlarrDiagnostics = async () => {
  if (!PROWLARR_PROVIDER_ENABLED) {
    return {
      configured: Boolean(PROWLARR_URL || PROWLARR_API_KEY),
      ready: false,
      enabled: false,
      message: "Manuel link/magnet yapistir veya Real-Debrid cloud'a once kaynak ekle."
    };
  }

  if (!PROWLARR_URL || !PROWLARR_API_KEY) {
    return {
      configured: false,
      ready: false,
      enabled: true,
      message: "Prowlarr ayari yok. PROWLARR_URL ve PROWLARR_API_KEY eklenmeli."
    };
  }

  try {
    const response = await fetch(`${PROWLARR_URL}/api/v1/indexer`, {
      headers: {
        "X-Api-Key": PROWLARR_API_KEY,
        Accept: "application/json"
      },
      signal: createUpstreamAbortSignal(null, UPSTREAM_API_TIMEOUT_MS)
    });
    const payload = await response.json().catch(() => []);
    const indexers = Array.isArray(payload) ? payload : [];
    const enabledCount = indexers.filter((indexer) => indexer?.enable !== false).length;

    if (!response.ok) {
      return {
        configured: true,
        ready: false,
        enabled: true,
        message: `Prowlarr cevap verdi ama API hata dondu: ${response.status}`
      };
    }

    if (enabledCount === 0) {
      return {
        configured: true,
        ready: false,
        enabled: true,
        message: "Prowlarr bagli ama icinde aktif indexer yok. Otomatik kaynak arama atlandi."
      };
    }

    return {
      configured: true,
      ready: true,
      enabled: true,
      message: `${enabledCount} aktif Prowlarr indexer hazir.`
    };
  } catch (error) {
    return {
      configured: true,
      ready: false,
      enabled: true,
      message: `Prowlarr'a ulasilamadi: ${error?.message || "baglanti hatasi"}`
    };
  }
};

const getProviderSuggestions = async (query) => {
  const suggestions = [];

  const prowlarr = await searchProwlarrMagnetSources(query).catch((error) => {
    console.warn("Prowlarr source search failed:", error?.message || error);
    return [];
  });

  suggestions.push(...prowlarr);

  return suggestions
    .sort(compareSourcePreference)
    .slice(0, 8);
};

const normalizeAddonSourceContext = (body = {}) => {
  const keyMatch = String(body.mediaKey || "").match(/^tmdb-(movie|tv|show)-(\d+)(?:$|-)/);
  const type = body.type === "movie" ? "movie" : ["show", "tv"].includes(body.type) ? "show"
    : keyMatch?.[1] === "movie" ? "movie" : keyMatch ? "show" : "";
  const tmdbId = Number(body.tmdbId || keyMatch?.[2] || 0);
  if (!type || !Number.isSafeInteger(tmdbId) || tmdbId <= 0 || tmdbId > 100_000_000
    || (body.type !== undefined && !["movie", "show", "tv"].includes(body.type))
    || (body.tmdbId !== undefined && body.tmdbId !== null && body.tmdbId !== ""
      && !["number", "string"].includes(typeof body.tmdbId))
    || (keyMatch && (Number(keyMatch[2]) !== tmdbId || (keyMatch[1] === "movie") !== (type === "movie")))) {
    throw Object.assign(new Error("Addon araması için geçerli içerik kimliği ve türü gerekli."), { status: 400 });
  }
  const seasonNumber = body.seasonNumber === undefined || body.seasonNumber === null ? undefined : Number(body.seasonNumber);
  const episodeNumber = body.episodeNumber === undefined || body.episodeNumber === null ? undefined : Number(body.episodeNumber);
  if (type === "show" && (!["number", "string"].includes(typeof body.seasonNumber) || String(body.seasonNumber).trim() === ""
    || !["number", "string"].includes(typeof body.episodeNumber) || String(body.episodeNumber).trim() === ""
    || !Number.isSafeInteger(seasonNumber) || seasonNumber < 0 || seasonNumber > 1000
    || !Number.isSafeInteger(episodeNumber) || episodeNumber <= 0 || episodeNumber > 10000)) {
    throw Object.assign(new Error("Addon kaynakları için dizinin sezonunu ve bölümünü seç."), { status: 400 });
  }
  return { type, tmdbId, mediaKey: type === "movie" ? `tmdb-movie-${tmdbId}`
    : `tmdb-tv-${tmdbId}-S${seasonNumber}E${episodeNumber}`,
    ...(type === "show" ? { seasonNumber, episodeNumber } : {}) };
};

const addonIdentityCache = new Map();
const getAddonSourceContext = async (body, signal) => {
  const context = normalizeAddonSourceContext(body);
  const key = `${context.type}:${context.tmdbId}`;
  const cached = addonIdentityCache.get(key);
  if (cached?.expiresAt > Date.now()) return { ...context, imdbId: cached.imdbId };
  const data = await fetchTmdb(`/${context.type === "movie" ? "movie" : "tv"}/${context.tmdbId}/external_ids`, {}, { signal });
  if (signal?.aborted) throw Object.assign(new Error("Kaynak araması iptal edildi."), { name: "AbortError" });
  const imdbId = /^tt\d{5,12}$/.test(String(data?.imdb_id || "")) ? data.imdb_id : "";
  addonIdentityCache.delete(key);
  addonIdentityCache.set(key, { imdbId, expiresAt: Date.now() + (imdbId ? 12 * 60 * 60 * 1000 : 60_000) });
  while (addonIdentityCache.size > 512) addonIdentityCache.delete(addonIdentityCache.keys().next().value);
  return { ...context, imdbId };
};

const sourceSubtitleCheckReference = (source) => {
  if (!source || typeof source !== "object" || Array.isArray(source)
    || Object.keys(source).some(key => !["sourceLink", "nativeSessionId"].includes(key))
    || (source.sourceLink !== undefined && (typeof source.sourceLink !== "string" || !/^(?:addon|personal):[a-f0-9]{32}$/.test(source.sourceLink)))
    || (source.nativeSessionId !== undefined && (typeof source.nativeSessionId !== "string" || !/^[a-f0-9-]{36}$/.test(source.nativeSessionId)))) return {};
  return {
    ...(typeof source.sourceLink === "string" && /^(?:addon|personal):[a-f0-9]{32}$/.test(source.sourceLink) ? { sourceLink: source.sourceLink } : {}),
    ...(typeof source.nativeSessionId === "string" && /^[a-f0-9-]{36}$/.test(source.nativeSessionId) ? { nativeSessionId: source.nativeSessionId } : {})
  };
};

const resolveSourceSubtitleCheck = (reference, context) => {
  const key = subtitleContextKey(context);
  let session, source, local;
  if (reference.nativeSessionId) {
    session = streamSessions.get(reference.nativeSessionId);
    if (!session || session.metadata?.subtitleContextKey !== key) return null;
    if (reference.sourceLink?.startsWith("addon:")) {
      source = addonRegistry?.metadataSource?.(reference.sourceLink, context);
      if (!source?.subtitleIdentity?.exactKey || source.subtitleIdentity.exactKey !== session.metadata?.subtitleExactKey) return null;
    } else if (reference.sourceLink?.startsWith("personal:")
      && reference.sourceLink !== `personal:${session.metadata?.personalMediaId}`) return null;
  } else if (reference.sourceLink?.startsWith("addon:")) {
    source = addonRegistry?.metadataSource?.(reference.sourceLink, context);
    if (!source) return null;
    const candidates = [...streamSessions.values()].filter(item => item.metadata?.subtitleContextKey === key
      && source.subtitleIdentity?.exactKey && item.metadata?.subtitleExactKey === source.subtitleIdentity.exactKey);
    session = candidates.sort((a, b) => Number(b.nativeSubtitleState?.observedAt || b.createdAt) - Number(a.nativeSubtitleState?.observedAt || a.createdAt))[0];
    const state = getLatestSourceSubtitleState(candidates);
    if (state.inspected) return { state, source, session };
    if (source.kind !== "url" && !session) return null;
  } else if (reference.sourceLink?.startsWith("personal:")) {
    local = personalMediaLibrary.sources(context).find(entry => `personal:${entry.id}` === reference.sourceLink);
    if (!local) return null;
  } else return null;
  const url = session?.addonUrl || session?.url || source?.url || local?.path;
  if (!url) return null;
  const fileVersion = local ? { size: local.bytes, modifiedAt: local.modifiedAt } : session?.metadata?.sourceFileVersion;
  const isLocal = !/^https?:\/\//i.test(url);
  const valid = () => {
    if (session && (![...streamSessions.values()].includes(session) || session.url !== capturedUrl || session.addonUrl !== capturedAddonUrl)) return false;
    if (source && addonRegistry?.metadataSource?.(reference.sourceLink, context)?.subtitleIdentity?.exactKey !== source.subtitleIdentity?.exactKey) return false;
    if (!isLocal) return /^https:\/\//i.test(url);
    if (!Number.isFinite(fileVersion?.size) || !Number.isFinite(fileVersion?.modifiedAt) || !path.isAbsolute(url)) return false;
    try { const stat = fs.statSync(url); return stat.isFile() && stat.size === fileVersion.size && stat.mtimeMs === fileVersion.modifiedAt; }
    catch { return false; }
  };
  const capturedUrl = session?.url;
  const capturedAddonUrl = session?.addonUrl;
  if (!valid()) return null;
  const state = local ? getSelectedLocalSourceSubtitleState(url, fileVersion, context)
    : session ? getSessionSourceSubtitleState(session) : { inspected: false };
  return { url, isLocal, fileVersion, valid, state, source, session,
    exactKey: source?.subtitleIdentity?.exactKey || session?.metadata?.subtitleExactKey
      || createHash("sha256").update(JSON.stringify([key, url, fileVersion || null])).digest("hex"),
    historyKey: source?.subtitleIdentity?.historyKey || session?.metadata?.subtitleHistoryKey };
};

const readSourceSubtitlePrefix = async (resolved, signal) => {
  const limit = 4 * 1024 * 1024;
  let stream;
  if (signal.aborted) throw Object.assign(new Error("Metadata kontrolü iptal edildi."), { name: "AbortError" });
  if (resolved.isLocal) stream = fs.createReadStream(resolved.url, { start: 0, end: limit - 1, signal });
  else {
    if (!addonRegistry) return null;
    stream = await addonRegistry.openDirectMedia(resolved.url, { headers: { Range: `bytes=0-${limit - 1}` }, signal });
    if (![200, 206].includes(stream.statusCode)) { stream.destroy(); return null; }
  }
  const abort = () => stream.destroy(Object.assign(new Error("Metadata kontrolü iptal edildi."), { name: "AbortError" }));
  signal.addEventListener("abort", abort, { once: true });
  if (signal.aborted) abort();
  const chunks = [];
  let received = 0;
  try {
    for await (const chunk of stream) {
      const part = chunk.subarray(0, limit - received);
      chunks.push(part); received += part.length;
      if (received >= limit) break;
    }
    return signal.aborted || !received ? null : Buffer.concat(chunks, received);
  } finally { signal.removeEventListener("abort", abort); stream.destroy(); }
};

const probeSourceSubtitleCheck = async (resolved, signal) => {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal.addEventListener("abort", abort, { once: true });
  if (signal.aborted) abort();
  const timeout = setTimeout(abort, 10_000);
  const directory = path.join(CACHE_ROOT, "source-subtitle-checks");
  const temporary = path.join(directory, `${randomUUID()}.media`);
  try {
    const prefix = await readSourceSubtitlePrefix(resolved, controller.signal);
    if (!prefix || controller.signal.aborted || !resolved.valid()) return { status: "unknown" };
    await fs.promises.mkdir(directory, { recursive: true, mode: 0o700 });
    await fs.promises.writeFile(temporary, prefix, { flag: "wx", mode: 0o600, signal: controller.signal });
    const media = await probeMediaInfo(temporary, { force: true, cache: false, metadataOnly: true,
      signal: controller.signal, maxOutputBytes: 512 * 1024 });
    if (controller.signal.aborted || !resolved.valid() || !media?.video) return { status: "unknown" };
    const evidence = getVerifiedEmbeddedTurkishSubtitle(media);
    if (!evidence) return { status: "unknown" };
    subtitlePlaybackHistory.record(resolved.historyKey, evidence);
    return { status: "verified", embeddedTurkishSubtitle: evidence };
  } catch { return { status: "unknown" }; }
  finally {
    clearTimeout(timeout); signal.removeEventListener("abort", abort); controller.abort();
    await fs.promises.unlink(temporary).catch(() => {});
  }
};

const checkSourceSubtitles = async (reference, context, signal) => {
  const resolved = resolveSourceSubtitleCheck(reference, context);
  if (!resolved) return { status: "unknown" };
  if (resolved.state?.inspected) return resolved.state.evidence
    ? { status: "verified", embeddedTurkishSubtitle: resolved.state.evidence } : { status: "unknown" };
  const reported = normalizeEmbeddedTurkishSubtitle(resolved.source?.embeddedTurkishSubtitle)
    || subtitlePlaybackHistory.get(resolved.historyKey);
  const result = await sourceSubtitleChecks.run(resolved.exactKey, sharedSignal => probeSourceSubtitleCheck(resolved, sharedSignal),
    { signal, validate: resolved.valid });
  return result.status === "verified" ? result : { status: "unknown", ...(reported ? { embeddedTurkishSubtitle: reported } : {}) };
};

app.post("/api/source-subtitles/check", requirePairedDevice, async (req, res) => {
  let context;
  try {
    context = normalizeAddonSourceContext(req.body);
    if (!subtitleContextKey(req.body) || subtitleContextKey(req.body) !== subtitleContextKey(context)
      || !Array.isArray(req.body?.sources) || req.body.sources.length > 8) throw new Error();
  } catch { return res.status(400).json({ error: "Geçerli film/bölüm bağlamı ve en fazla 8 kaynak gerekli." }); }
  const controller = new AbortController();
  const abort = () => controller.abort();
  req.once("aborted", abort); res.once("close", abort);
  try {
    const results = await Promise.all(req.body.sources.map(async input => {
      const reference = sourceSubtitleCheckReference(input);
      try { return { ...reference, ...await checkSourceSubtitles(reference, context, controller.signal) }; }
      catch { return { ...reference, status: "unknown" }; }
    }));
    if (!controller.signal.aborted && !res.destroyed) res.json({ results });
  } finally { req.removeListener("aborted", abort); res.removeListener("close", abort); }
});

const collectSourceLookup = async (id, name, loader, parentSignal) => {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (parentSignal?.aborted) abort();
  else parentSignal?.addEventListener("abort", abort, { once: true });
  let timeout;
  let abortListener;
  try {
    const expired = new Promise((_, reject) => {
      abortListener = () => reject(Object.assign(new Error("Kaynak zaman aşımı."), { name: "AbortError" }));
      controller.signal.addEventListener("abort", abortListener, { once: true });
      timeout = setTimeout(abort, 8500);
      if (controller.signal.aborted) abortListener();
    });
    const result = await Promise.race([Promise.resolve().then(() => loader(controller.signal)), expired]);
    const sources = Array.isArray(result) ? result : result?.suggestions || [];
    return { sources, providers: result?.providers || [{ id, name, status: "ready", count: sources.length }] };
  } catch {
    return { sources: [], providers: [{ id, name, status: controller.signal.aborted ? "timeout" : "unavailable", count: 0 }] };
  } finally {
    clearTimeout(timeout);
    controller.signal.removeEventListener("abort", abortListener);
    parentSignal?.removeEventListener("abort", abort);
  }
};

// Inspect cloud records without adding torrents or unrestricting every result.
// A source is resolved only after it is selected in the existing picker.
const getPickerCloudSuggestions = async (query, token, signal) => {
  const [downloads, torrents] = await Promise.all([
    listRealDebridPages("/downloads", token, 4, { signal }),
    listRealDebridPages("/torrents", token, 4, { signal })
  ]);
  if (signal.aborted) return [];
  const ready = rankCloudItems(downloads.filter(item => item.download || item.link), query,
    item => item.filename || item.name || "", .18, item => item.filesize || 0)
    .filter(entry => isLikelyCorrectSource(query, entry.name)).slice(0, 5)
    .map(entry => createDownloadPayload(entry, token, query));
  const magnets = rankCloudItems(torrents.filter(item => /^[a-f0-9]{40}$/i.test(String(item.hash || ""))), query,
    item => item.filename || "", .18, item => item.bytes || 0)
    .filter(entry => isLikelyCorrectSource(query, entry.name)).slice(0, 5)
    .map(entry => {
      const sourceLink = `magnet:?xt=urn:btih:${entry.item.hash.toLowerCase()}`;
      const evidence = getCachedBindingSubtitleEvidence({ link: sourceLink, torrentId: entry.item.id, sourceFilename: entry.name }, query);
      return { sourceLink, filename: entry.name, filesize: entry.filesize, host: "Real-Debrid cloud", matchSource: "cloud-candidate",
        sourceProfile: entry.sourceProfile, ...(evidence ? { embeddedTurkishSubtitle: evidence } : {}) };
    });
  return [...ready, ...magnets];
};

const withCachedSourceSubtitleEvidence = (source, context) => {
  const key = subtitleContextKey(context);
  if (!key) return source;
  const identity = source.sourceLink?.startsWith("addon:") ? addonRegistry?.subtitleIdentity?.(source.sourceLink, context) : undefined;
  const session = source.nativeSessionId ? streamSessions.get(source.nativeSessionId)
    : source.sourceLink && [...streamSessions.values()].find(item => item.metadata?.subtitleSourceLink === source.sourceLink
      && item.metadata?.subtitleContextKey === key);
  const candidates = session?.metadata?.subtitleContextKey === key ? [session] : [];
  if (identity?.exactKey) candidates.push(...[...streamSessions.values()].filter(item => item.metadata?.subtitleExactKey === identity.exactKey
    && item.metadata?.subtitleContextKey === key));
  const state = getLatestSourceSubtitleState(candidates);
  const { embeddedTurkishSubtitle: ignoredEvidence, ...rest } = source;
  const evidence = state.inspected ? state.evidence : normalizeEmbeddedTurkishSubtitle(ignoredEvidence)
    || subtitlePlaybackHistory.get(identity?.historyKey || session?.metadata?.subtitleHistoryKey);
  return evidence ? { ...rest, embeddedTurkishSubtitle: evidence } : rest;
};

const searchSourceCenter = async (body, token, signal) => {
  const query = { title: String(body.title || "").trim(), originalTitle: String(body.originalTitle || "").trim(),
    year: Number(body.year) || undefined, seasonNumber: body.seasonNumber, episodeNumber: body.episodeNumber,
    type: body.type, tmdbId: body.tmdbId, mediaKey: body.mediaKey };
  const saved = [...personalMediaLibrary.sources(body).map(entry => personalSourceSuggestion(entry, body)),
    ...getSourceBindings(body).map(binding => sourceBindingSuggestion(binding, body))];
  const jobs = [collectSourceLookup("addons", "Addonlar", async (childSignal) => {
    const startedAt = Date.now();
    const context = await getAddonSourceContext(body, childSignal);
    return addonRegistry.search(context, { signal: childSignal, timeoutMs: Math.max(10, 8300 - (Date.now() - startedAt)) });
  }, signal)];
  // Preserve the fast saved-source path, while always adding installed addons.
  if (!saved.length && body.savedSourcesOnly !== true) {
    jobs.push(collectSourceLookup("local", "Yerel arşiv", () => getLocalLibrarySuggestions(query), signal));
    if (token && body.debridProvider !== "alldebrid") jobs.push(collectSourceLookup("rd", "Real-Debrid cloud", childSignal => getPickerCloudSuggestions(query, token, childSignal), signal));
    jobs.push(collectSourceLookup("prowlarr", "Prowlarr", childSignal => getProviderSuggestions({ ...query, signal: childSignal }), signal));
  }
  const results = await Promise.all(jobs);
  const seen = new Set();
  const sources = [...saved, ...results.flatMap(result => result.sources).map(source => ({
    ...withCachedSourceSubtitleEvidence(source, body), sourceProfile: source.sourceProfile || getSourcePlaybackProfile(source.filename || "", source.filesize || 0)
  })).sort(compareSourcePreference)].filter(source => {
    const link = source.sourceLink || source.streamUrl;
    const identity = link && (source.debridProvider === "alldebrid" ? `alldebrid:${link}` : link);
    if (!identity || seen.has(identity)) return false;
    seen.add(identity);
    return true;
  }).slice(0, 85);
  return { savedSource: true, savedSources: sources, suggestions: sources, savedSourceCount: saved.length,
    providers: results.flatMap(result => result.providers) };
};

const createAddonUrlPayload = async (source, context, sourceLink) => {
  const controller = new AbortController();
  let probe;
  try {
    probe = await addonRegistry.openDirectMedia(source.url, { headers: { Range: "bytes=0-4095" }, signal: controller.signal });
    if (![200, 206].includes(probe.statusCode)) throw new Error("Addon video dosyası okunamadı.");
    const contextKey = subtitleContextKey(context);
    const previous = contextKey ? [...streamSessions.values()].filter(session => session.addonUrl === source.url
      && session.metadata?.addonId === source.addonId && session.metadata?.subtitleContextKey === contextKey
    ) : [];
    const priorState = getLatestSourceSubtitleState(previous);
    const payload = createStreamPayload({ downloadUrl: source.url,
      sourceSubtitleState: priorState.inspected ? priorState : undefined, subtitleIdentity: source.subtitleIdentity,
      filename: source.filename, host: source.providerName,
      filesize: source.filesize, matchSource: "addon", sourceContext: context,
      embeddedTurkishSubtitle: source.embeddedTurkishSubtitle, cacheIdentity: `addon:${createHash("sha256")
        .update(JSON.stringify([source.addonId, context, source.url])).digest("hex")}` });
    const session = streamSessions.get(payload.nativeSessionId);
    session.addonUrl = source.url;
    session.metadata.addonId = source.addonId;
    if (sourceLink) session.metadata.subtitleSourceLink = sourceLink;
    // Native/probe/cache paths see our relay; only the pinned addon client
    // opens the upstream URL and follows its redirects.
    session.url = `http://127.0.0.1:${PORT}/api/addons/playback/${payload.nativeSessionId}`;
    return payload;
  } finally {
    controller.abort();
    probe?.destroy();
  }
};

const createDownloadPayload = (entry, token, query = {}) => {
  const item = entry.item;
  return createStreamPayload({
    downloadUrl: item.download || item.link,
    filename: item.filename || item.name || "",
    host: item.host || "Real-Debrid",
    filesize: item.filesize || item.bytes || 0,
    mimeType: item.mimeType || item.type || "",
    matchScore: entry.score,
    matchSource: "downloads",
    sourceContext: query,
    refresh: item.link ? {
      kind: "link",
      link: item.link,
      token,
      seasonNumber: query.seasonNumber,
      episodeNumber: query.episodeNumber
    } : null
  });
};

const createTorrentPayload = async (entry, token, query = {}) => {
  const listedLinks = Array.isArray(entry?.item?.links) ? entry.item.links : [];
  const listedFilename = String(entry?.item?.filename || entry?.name || "");
  const canUseListedLink = listedLinks.length === 1
    && query.fileIdx === undefined && !query.strictEpisodeMatch
    && listedFilename
    && (
      !query.seasonNumber
      || !query.episodeNumber
      || hasEpisodePattern(listedFilename, query)
    );

  // `/torrents` already carries the selected link and selected filename for a
  // downloaded torrent. Asking `/torrents/info` again for a 1.6 TB season pack
  // can take tens of seconds because RD serializes the complete 234-file tree.
  if (canUseListedLink) {
    const torrentLink = listedLinks[0];
    const unrestricted = await unrestrictLink({ link: torrentLink, token });
    const downloadUrl = unrestricted?.download || unrestricted?.link;
    if (!downloadUrl) return null;
    if (!await probeNativeHttpSource(downloadUrl, { timeoutMs: 5000 })) return null;

    return {
      ...createStreamPayload({
        downloadUrl,
        filename: unrestricted.filename || listedFilename,
        host: unrestricted.host || "Real-Debrid",
        filesize: unrestricted.filesize || entry.item.bytes || 0,
        mimeType: unrestricted.mimeType || unrestricted.type || "",
        torrentId: entry.item.id,
        matchScore: entry.score,
        matchSource: "torrents",
        sourceContext: query.sourceContext || query,
        embeddedTurkishSubtitle: query.embeddedTurkishSubtitle,
        subtitleIdentity: query.subtitleIdentity,
        refresh: {
          kind: "torrent",
          torrentId: entry.item.id,
          token,
          seasonNumber: query.seasonNumber,
          episodeNumber: query.episodeNumber
        }
      }),
      torrentLink
    };
  }

  const torrent = await rdFetch(`/torrents/info/${entry.item.id}`, token);
  const torrentLinks = Array.isArray(torrent?.links) ? torrent.links : [];
  if (torrentLinks.length === 0) return null;

  const torrentLink = pickTorrentLink(torrent, torrentLinks, query);
  const unrestricted = await unrestrictLink({ link: torrentLink, token });
  const downloadUrl = unrestricted?.download || unrestricted?.link;
  if (!downloadUrl) return null;
  if (!await probeNativeHttpSource(downloadUrl, { timeoutMs: 5000 })) return null;

  return {
    ...createStreamPayload({
      downloadUrl,
      filename: unrestricted.filename || torrent.filename || entry.name || "",
      host: unrestricted.host || "Real-Debrid",
      filesize: unrestricted.filesize || torrent.bytes || 0,
      mimeType: unrestricted.mimeType || unrestricted.type || "",
      torrentId: torrent.id || entry.item.id,
      matchScore: entry.score,
      matchSource: "torrents",
      sourceContext: query.sourceContext || query,
      embeddedTurkishSubtitle: query.embeddedTurkishSubtitle,
      subtitleIdentity: query.subtitleIdentity,
      refresh: {
        kind: "torrent",
        torrentId: torrent.id || entry.item.id,
        token,
        seasonNumber: query.seasonNumber,
        episodeNumber: query.episodeNumber,
        ...(query.fileIdx !== undefined ? { fileIdx: query.fileIdx } : {}),
        ...(query.strictEpisodeMatch ? { strictEpisodeMatch: true } : {})
      }
    }),
    torrentLink
  };
};

const findReadyMagnetTorrentPayload = async ({
  link,
  token,
  seasonNumber,
  episodeNumber,
  fileIdx,
  strictEpisodeMatch,
  sourceContext,
  embeddedTurkishSubtitle,
  subtitleIdentity
}) => {
  const infoHash = getMagnetInfoHash(link);
  if (!infoHash) return null;

  // Newly added/used torrents are returned first. One page is enough to find
  // the episode torrent created on the previous play without walking the
  // user's entire RD history.
  const torrents = await listRealDebridPages("/torrents", token, 1).catch(() => []);
  const candidates = torrents
    .filter((item) => String(item?.hash || "").trim().toLowerCase() === infoHash)
    .slice(0, 8);
  const query = { seasonNumber, episodeNumber, fileIdx, strictEpisodeMatch, sourceContext, embeddedTurkishSubtitle, subtitleIdentity };

  for (const item of candidates) {
    const payload = await createTorrentPayload({
      item,
      name: item?.filename || "",
      score: 1
    }, token, query).catch(() => null);
    if (!payload) continue;
    if (
      fileIdx === undefined
      && seasonNumber
      && episodeNumber
      && !hasEpisodePattern(payload.filename || "", query)
    ) continue;
    return payload;
  }

  return null;
};

const getTorrentPreparationState = async (torrentId, token, query = {}) => {
  if (!torrentId) return null;
  const info = await rdFetch(`/torrents/info/${torrentId}`, token).catch(() => null);
  if (!info || (Array.isArray(info.links) && info.links.length > 0)) return null;

  const status = String(info.status || "").toLowerCase();
  if (["magnet_error", "error", "dead", "virus"].includes(status)) return null;

  const selectedVideoFiles = (Array.isArray(info.files) ? info.files : [])
    .filter((file) => file?.selected !== false && file?.selected !== 0 && isVideoFile(file));
  const requestedFile = query.seasonNumber && query.episodeNumber
    ? selectedVideoFiles.find((file) => hasEpisodePattern(file?.path || file?.filename || "", query))
    : selectedVideoFiles[0];
  if (!requestedFile) return null;

  return {
    pending: true,
    torrentId: info.id || torrentId,
    filename: String(requestedFile.path || requestedFile.filename || info.filename || ""),
    status: status || "preparing",
    progress: Number(info.progress || 0) || 0,
    seeders: Number(info.seeders || 0) || 0,
    speed: Number(info.speed || 0) || 0,
    retryAfterMs: 5000
  };
};

const selectAllDebridFile = (files, { seasonNumber, episodeNumber, fileIdx, sourceFilename = "" } = {}) => {
  const videos = files.filter(isVideoFile);
  const error = () => Object.assign(new Error("AllDebrid dosya ağacında istenen video kesin olarak eşleşmedi. Başka bir kaynak seç."), { status: 422 });
  if (!videos.length || (fileIdx !== undefined && (!Number.isSafeInteger(fileIdx) || fileIdx < 0))) throw error();
  const query = { seasonNumber, episodeNumber };
  const hint = String(sourceFilename || "").replace(/\\/g, "/");
  const hintMatches = videos.filter(file => file.path === hint || file.filename === hint);
  if (seasonNumber !== undefined && Number(episodeNumber) > 0) {
    const matches = videos.filter(file => hasEpisodePattern(file.path, query) && !sourceEpisodeConflict(file.path, query));
    if (matches.length) {
      const exact = hintMatches.filter(file => matches.includes(file));
      if (exact.length === 1) return exact[0];
      if (fileIdx !== undefined && matches.length !== 1) throw error();
      return matches.sort((a, b) => compareSourcePreference({ name: a.path, filesize: a.bytes }, { name: b.path, filesize: b.bytes }))[0];
    }
    // An original Stremio index cannot be mapped to AD's folder traversal.
    // A single video is unambiguous, but any explicit conflicting episode fails.
    if (fileIdx !== undefined && videos.length === 1 && !sourceEpisodeConflict(videos[0].path, query)) return videos[0];
    throw error();
  }
  if (hintMatches.length === 1) return hintMatches[0];
  if (videos.length === 1) return videos[0];
  throw error();
};

const resolveAllDebridSource = async ({ link, password, token, seasonNumber, episodeNumber, fileIdx,
  matchSource, sourceContext, embeddedTurkishSubtitle, subtitleIdentity, sourceFilename, signal, torrentId }) => {
  const result = await allDebridClient.resolve({ link, password, token, signal, torrentId,
    selectFile: files => selectAllDebridFile(files, { seasonNumber, episodeNumber, fileIdx, sourceFilename }) });
  if (!await probeNativeHttpSource(result.download, { timeoutMs: 5000 })) {
    throw Object.assign(new Error("AllDebrid video adresi şu anda kullanılamıyor. Başka bir kaynak seç veya yeniden dene."), { status: 503 });
  }
  if (signal?.aborted) throw Object.assign(new Error("AllDebrid işlemi iptal edildi."), { status: 499 });
  return createStreamPayload({ downloadUrl: result.download, filename: result.filename, filesize: result.filesize,
    host: "AllDebrid", torrentId: result.torrentId || null, debridProvider: "alldebrid",
    cacheIdentity: `alldebrid:${getMagnetInfoHash(link) || createHash("sha256").update(link).digest("hex")}:${result.filename}:${result.filesize}`,
    matchSource: matchSource || (isMagnet(link) ? "magnet" : "link"), sourceContext, embeddedTurkishSubtitle, subtitleIdentity,
    refresh: { debridProvider: "alldebrid", kind: result.torrentId ? "torrent" : "link", link, password, token,
      ...(result.torrentId ? { torrentId: result.torrentId, filePath: result.filePath } : {}),
      seasonNumber, episodeNumber, ...(fileIdx !== undefined ? { fileIdx } : {}) } });
};

const resolveRealDebridSource = async ({
  link,
  password,
  token,
  seasonNumber,
  episodeNumber,
  fileIdx,
  strictEpisodeMatch,
  matchSource,
  sourceContext,
  embeddedTurkishSubtitle,
  subtitleIdentity,
  refreshOverride = null
}) => {
  let result;
  let torrent;

  if (isCometPlaybackUrl(link)) {
    return createStreamPayload({
      downloadUrl: link,
      filename: getCometPlaybackName(link) || "Comet playback",
      host: "Comet",
      matchScore: 1,
      sourceContext,
      embeddedTurkishSubtitle,
      subtitleIdentity,
      matchSource: matchSource || "comet"
    });
  }

  if (isTorrentioRealDebridPlaybackUrl(link)) {
    return createStreamPayload({
      downloadUrl: link,
      filename: getPlaybackRelayName(link) || "Torrentio playback",
      host: "Torrentio RD",
      matchScore: 1,
      sourceContext,
      embeddedTurkishSubtitle,
      subtitleIdentity,
      matchSource: matchSource || "torrentio-rd"
    });
  }

  if (isMagnet(link)) {
    const readyPayload = await findReadyMagnetTorrentPayload({
      link,
      token,
      seasonNumber,
      episodeNumber,
      fileIdx,
      strictEpisodeMatch,
      sourceContext,
      embeddedTurkishSubtitle,
      subtitleIdentity
    });
    if (readyPayload) {
      readyPayload.matchSource = matchSource || "ready-magnet-torrent";
      if (readyPayload.sourceProfile) {
        readyPayload.sourceProfile = {
          ...readyPayload.sourceProfile,
          label: readyPayload.sourceProfile.label || "Hazır RD kaynağı"
        };
      }
      return readyPayload;
    }
    const resolved = await resolveMagnet({ link, token, seasonNumber, episodeNumber, fileIdx, strictEpisodeMatch });
    result = resolved.unrestricted;
    torrent = resolved.torrent;
  } else {
    result = await unrestrictLink({ link, password, token });
  }

  const downloadUrl = result?.download || result?.link;
  if (!downloadUrl) {
    const error = new Error("Real-Debrid stream linki dondurmedi.");
    error.status = 422;
    error.payload = result;
    throw error;
  }

  if (!await probeNativeHttpSource(downloadUrl, { timeoutMs: 5000 })) {
    const error = new Error("Real-Debrid kaydı hazır görünüyor ama geçici video adresi kullanılamıyor. Kaynak yeniden hazırlanmalı.");
    error.status = 503;
    throw error;
  }

  return createStreamPayload({
    downloadUrl,
    filename: result.filename || torrent?.filename || "",
    host: result.host || "",
    filesize: result.filesize || 0,
    mimeType: result.mimeType || result.type || "",
    torrentId: torrent?.id || null,
    sourceContext,
    embeddedTurkishSubtitle,
    subtitleIdentity,
    matchSource: matchSource || (isMagnet(link) ? "magnet" : "link"),
    refresh: refreshOverride || (torrent?.id ? {
      kind: "torrent",
      torrentId: torrent.id,
      token,
      seasonNumber,
      episodeNumber,
      ...(fileIdx !== undefined ? { fileIdx } : {}),
      ...(strictEpisodeMatch ? { strictEpisodeMatch: true } : {})
    } : {
      kind: "link",
      link,
      password,
      token,
      seasonNumber,
      episodeNumber
    })
  });
};

const resolveCloudMedia = async ({ title, originalTitle, year, seasonNumber, episodeNumber, token }) => {
  const query = { title, originalTitle, year, seasonNumber, episodeNumber };
  const [downloads, torrents] = await Promise.all([
    listRealDebridPages("/downloads", token, 8).catch(() => []),
    listRealDebridPages("/torrents", token, 8).catch(() => [])
  ]);

  const rankedDownloads = rankCloudItems(
    downloads.filter((item) => item?.download || item?.link),
    query,
    (item) => item.filename || item.name || item.download || item.link || "",
    0.18,
    (item) => item.filesize || item.bytes || 0
  ).filter((entry) => isLikelyCorrectSource(query, entry.name));

  const rankedTorrents = rankCloudItems(
    torrents.filter((item) => item?.id),
    query,
    (item) => item.filename || item.name || "",
    0.18,
    (item) => item.bytes || item.filesize || 0
  ).filter((entry) => isLikelyCorrectSource(query, entry.name));

  const candidates = [
    ...rankedDownloads.map((entry) => ({ type: "download", entry })),
    ...rankedTorrents.map((entry) => ({ type: "torrent", entry }))
  ].sort((a, b) => compareSourcePreference(a.entry, b.entry));

  if (candidates.length === 0) {
    return null;
  }

  for (const candidate of candidates.slice(0, 12)) {
    try {
      const payload = candidate.type === "download"
        ? createDownloadPayload(candidate.entry, token, query)
        : await createTorrentPayload(candidate.entry, token, query);
      if (payload) return payload;
    } catch (error) {
      if (!isRejectedRealDebridSourceError(error)) throw error;
      console.warn("Blocked Real-Debrid source skipped:", {
        title,
        filename: candidate.entry?.name || "",
        reason: error?.message || "source rejected"
      });
    }
  }

  return null;
};

const getCloudSuggestions = async ({ title, originalTitle, year, seasonNumber, episodeNumber, token }) => {
  const query = { title, originalTitle, year, seasonNumber, episodeNumber };
  const [downloads, torrents] = await Promise.all([
    listRealDebridPages("/downloads", token, 8).catch(() => []),
    listRealDebridPages("/torrents", token, 8).catch(() => [])
  ]);

  const suggestions = [];
  const rankedDownloads = rankCloudItems(
    downloads.filter((item) => item?.download || item?.link),
    query,
    (item) => item.filename || item.name || item.download || item.link || "",
    0.18,
    (item) => item.filesize || item.bytes || 0
  )
    .filter((entry) => isLikelyCorrectSource(query, entry.name))
    .slice(0, 5);

  rankedDownloads.forEach((entry) => {
    suggestions.push(createDownloadPayload(entry, token, query));
  });

  const rankedTorrents = rankCloudItems(
    torrents.filter((item) => item?.id),
    query,
    (item) => item.filename || item.name || "",
    0.18,
    (item) => item.bytes || item.filesize || 0
  )
    .filter((entry) => isLikelyCorrectSource(query, entry.name))
    .slice(0, 4);

  for (const entry of rankedTorrents) {
    if (suggestions.length >= 5) break;
    const payload = await createTorrentPayload(entry, token, query).catch(() => null);
    if (payload) suggestions.push(payload);
  }

  return suggestions
    .filter((payload) => isLikelyCorrectSource(query, payload.filename || ""))
    .sort(compareSourcePreference)
    .slice(0, 5);
};

app.get("/mobile", (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.type("html").send(`<!doctype html>
<html lang="tr">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <title>Sali Cinema Android</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      padding: 24px;
      background: #050509;
      color: #f7f7f8;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }
    main { width: min(100%, 440px); }
    .brand { color: #67d9ff; font-size: 13px; font-weight: 800; letter-spacing: 2px; }
    h1 { margin: 10px 0 8px; font-size: 36px; line-height: 1.05; }
    p { margin: 0 0 26px; color: #9c9da6; line-height: 1.55; }
    a {
      display: flex;
      min-height: 58px;
      align-items: center;
      justify-content: center;
      width: 100%;
      border-radius: 8px;
      background: #fff;
      color: #050509;
      font-size: 17px;
      font-weight: 850;
      text-decoration: none;
      box-shadow: 0 12px 34px rgba(255,255,255,.13);
    }
    small { display: block; margin-top: 18px; color: #65666f; line-height: 1.5; }
  </style>
</head>
<body>
  <main>
    <div class="brand">SALI CINEMA</div>
    <h1>Android uygulaması</h1>
    <p>Sürüm ${ANDROID_APP_VERSION}: Telefon ve masaüstü artık aynı oynatma önbelleğini ve kaynak oturumlarını kullanır.</p>
    <a href="/api/mobile/apk?v=${encodeURIComponent(ANDROID_APP_VERSION)}" download>${ANDROID_APP_VERSION} APK'YI İNDİR</a>
    <small>Telefon ve bilgisayar aynı Wi-Fi ağına bağlı olmalı.</small>
  </main>
</body>
</html>`);
});

app.get("/api/mobile/apk", (req, res) => {
  const apk = resolveAndroidDebugApk();
  const apkPath = apk?.path || "";
  if (!apkPath || !fs.existsSync(apkPath)) {
    return res.status(404).json({
      ok: false,
      error: "Android APK not found. Run assembleDebug first."
    });
  }

  const size = fs.statSync(apkPath).size;
  const downloadVersion = String(apk.versionName || ANDROID_APP_VERSION);
  const downloadName = `Sali-Cinema-Android-${downloadVersion}-arm64.apk`;
  const commonHeaders = {
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, no-store, no-cache, must-revalidate",
    "Connection": "close",
    "Content-Disposition": `attachment; filename="${downloadName}"`,
    "Content-Type": "application/vnd.android.package-archive",
    "X-Content-Type-Options": "nosniff",
    "X-Sali-Android-Version": downloadVersion,
    "X-Sali-Android-Version-Code": String(apk.versionCode || 0)
  };
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");
  const range = String(req.headers.range || "");
  const match = /^bytes=(\d+)-(\d*)$/.exec(range);

  if (match) {
    const start = Number(match[1]);
    const requestedEnd = match[2] ? Number(match[2]) : size - 1;
    const end = Math.min(requestedEnd, size - 1);
    if (!Number.isFinite(start) || start < 0 || start > end || start >= size) {
      res.setHeader("Content-Range", `bytes */${size}`);
      return res.status(416).end();
    }
    res.writeHead(206, {
      ...commonHeaders,
      "Content-Length": String(end - start + 1),
      "Content-Range": `bytes ${start}-${end}/${size}`
    });
    if (req.method === "HEAD") return res.end();
    return fs.createReadStream(apkPath, { start, end }).pipe(res);
  }

  res.writeHead(200, { ...commonHeaders, "Content-Length": String(size) });
  if (req.method === "HEAD") return res.end();
  return fs.createReadStream(apkPath).pipe(res);
});

app.get("/api/mobile/release", (_req, res) => {
  const apk = resolveAndroidDebugApk();
  if (!apk?.path || !fs.existsSync(apk.path)) {
    return res.status(503).json({ ok: false, error: "Güncel Android paketi hazır değil." });
  }
  const sidecar = readAndroidApkSidecar(apk.path) || {};
  const sha256 = sidecar.sha256
    || createHash("sha256").update(fs.readFileSync(apk.path)).digest("hex");
  res.setHeader("Cache-Control", "no-store");
  return res.json({
    ok: true,
    androidPackage: apk.packageName,
    androidVersion: apk.versionName,
    androidVersionCode: apk.versionCode,
    artifact: path.basename(apk.path),
    bytes: apk.bytes,
    sha256,
    signerSha256: sidecar.signerSha256 || "",
    debugSigned: sidecar.debugSigned === true,
    downloadUrl: `/api/mobile/apk?v=${encodeURIComponent(apk.versionName)}`
  });
});

app.get("/api/pairing/status", (req, res) => {
  if (!isLoopbackAddress(req.socket?.remoteAddress || "")) {
    return res.status(403).json({ ok: false, error: "Eslestirme kodu yalnizca PC ekraninda gorunur." });
  }
  const pairing = issuePairingCode(false);
  res.setHeader("Cache-Control", "no-store");
  return res.json({
    ok: true,
    code: pairing.code,
    expiresAt: pairing.expiresAt,
    devices: pairedDevices.devices.map(publicPairedDevice)
  });
});

app.post("/api/pairing/rotate", (req, res) => {
  if (!isLoopbackAddress(req.socket?.remoteAddress || "")) {
    return res.status(403).json({ ok: false, error: "Yeni kod yalnizca PC ekranindan alinabilir." });
  }
  const pairing = issuePairingCode(true);
  return res.json({ ok: true, code: pairing.code, expiresAt: pairing.expiresAt });
});

app.post("/api/pairing/claim", (req, res) => {
  const pairing = issuePairingCode(false);
  const code = cleanText(req.body?.code, 12).replace(/\D/g, "");
  if (code.length !== 6 || code !== pairing.code || pairing.expiresAt <= Date.now()) {
    return res.status(401).json({ ok: false, error: "Eslestirme kodu gecersiz veya suresi dolmus." });
  }

  const deviceId = cleanText(req.body?.deviceId, 100) || randomUUID();
  const deviceName = cleanText(req.body?.deviceName, 80) || "Android telefon";
  const token = `${randomUUID()}${randomUUID().replace(/-/g, "")}`;
  const now = Date.now();
  pairedDevices.devices = pairedDevices.devices
    .filter((device) => device.id !== deviceId)
    .concat({
      id: deviceId,
      name: deviceName,
      tokenHash: hashDeviceToken(token),
      pairedAt: now,
      lastSeenAt: now
    })
    .slice(-20);
  savePairedDevices();
  pairingCodeState = { code: "", expiresAt: 0 };

  return res.json({
    ok: true,
    token,
    device: publicPairedDevice(pairedDevices.devices.at(-1)),
    state: publicSharedUserState()
  });
});

app.delete("/api/pairing/devices/:deviceId", requirePairedDevice, (req, res) => {
  const deviceId = cleanText(req.params.deviceId, 100);
  // A paired phone may revoke only its own credential.  The desktop remains
  // the administrator and can remove any device from its loopback UI.
  if (!req.saliDevice?.loopback && req.saliDevice?.id !== deviceId) {
    return res.status(403).json({ ok: false, error: "Yalnızca kendi cihaz bağlantını kaldırabilirsin." });
  }
  const previousLength = pairedDevices.devices.length;
  pairedDevices.devices = pairedDevices.devices.filter((device) => device.id !== deviceId);
  if (pairedDevices.devices.length !== previousLength) savePairedDevices();
  return res.json({ ok: true, devices: pairedDevices.devices.map(publicPairedDevice) });
});

app.get("/api/sync/state", requirePairedDevice, (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  return res.json(publicSharedUserState());
});

app.post("/api/sync/merge", requirePairedDevice, (req, res) => {
  return res.json(mergeSharedUserState(req.body || {}));
});

app.get("/api/mobile/health", (_req, res) => {
  res.json({
    ok: true,
    service: "sali-cinema-mobile",
    version: SYSTEM_VERSION,
    contractVersion: SYSTEM_CONTRACT_VERSION,
    mode: SYSTEM_MODE,
    pairingRequired: true,
    pairedDevices: pairedDevices.devices.length,
    tmdbConfigured: Boolean(TMDB_TOKEN),
    realDebridConfigured: Boolean(process.env.REAL_DEBRID_TOKEN)
  });
});

app.get("/api/desktop-updates/:fileName", (req, res) => {
  if (!isLoopbackAddress(req.socket?.remoteAddress || "")) {
    return res.status(403).json({ error: "Masaustu guncelleme deposu yalnizca bu PC'ye aciktir." });
  }
  const fileName = String(req.params.fileName || "");
  if (
    path.basename(fileName) !== fileName
    || !/^(?:latest\.yml|Sali-Cinema-Setup-[0-9.]+-x64\.exe(?:\.blockmap)?)$/i.test(fileName)
  ) {
    return res.status(404).end();
  }
  const artifactPath = path.join(DESKTOP_UPDATE_ROOT, fileName);
  if (!fs.existsSync(artifactPath) || !fs.statSync(artifactPath).isFile()) return res.status(404).end();
  if (fileName.endsWith(".yml")) res.type("text/yaml; charset=utf-8");
  else res.type("application/octet-stream");
  return res.sendFile(artifactPath);
});

app.post("/api/mobile/playback-diagnostics", requirePairedDevice, async (req, res) => {
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const event = cleanText(body.event, 80);
  if (!event) return res.status(400).json({ ok: false, error: "event gerekli." });

  const record = {
    timestamp: Number(body.timestamp) || Date.now(),
    receivedAt: Date.now(),
    remoteAddress: cleanText(req.socket?.remoteAddress || "", 80),
    platform: cleanText(body.platform || "android", 40),
    appVersion: cleanText(body.appVersion, 40),
    device: cleanText(body.device, 160),
    sdk: Math.max(0, Number(body.sdk) || 0),
    event,
    mediaKey: cleanText(body.mediaKey, 180),
    sessionId: cleanText(body.sessionId, 180),
    title: cleanText(body.title, 240),
    positionMs: Math.max(0, Number(body.positionMs) || 0),
    durationMs: Math.max(0, Number(body.durationMs) || 0),
    playbackPath: cleanText(body.playbackPath, 60),
    details: body.details && typeof body.details === "object" && !Array.isArray(body.details)
      ? body.details
      : {}
  };

  try {
    await fs.promises.mkdir(PLAYBACK_DIAGNOSTICS_PATH, { recursive: true });
    const currentSize = await fs.promises.stat(PLAYBACK_DIAGNOSTICS_FILE)
      .then((stats) => stats.size)
      .catch(() => 0);
    if (currentSize > PLAYBACK_DIAGNOSTICS_MAX_BYTES) {
      const rotated = `${PLAYBACK_DIAGNOSTICS_FILE}.1`;
      await fs.promises.rm(rotated, { force: true }).catch(() => {});
      await fs.promises.rename(PLAYBACK_DIAGNOSTICS_FILE, rotated).catch(() => {});
    }
    await fs.promises.appendFile(PLAYBACK_DIAGNOSTICS_FILE, `${JSON.stringify(record)}\n`, "utf8");
    return res.json({ ok: true });
  } catch (error) {
    return res.status(500).json({ ok: false, error: error instanceof Error ? error.message : String(error) });
  }
});

app.get("/api/system/playback-diagnostics", async (req, res) => {
  if (!isLoopbackAddress(req.socket?.remoteAddress || "")) {
    return res.status(403).json({ ok: false, error: "Tanı raporu yalnızca bu bilgisayardan okunabilir." });
  }
  try {
    const content = await fs.promises.readFile(PLAYBACK_DIAGNOSTICS_FILE, "utf8").catch(() => "");
    const events = content
      .trim()
      .split(/\r?\n/)
      .filter(Boolean)
      .slice(-250)
      .map((line) => {
        try { return JSON.parse(line); } catch { return null; }
      })
      .filter(Boolean);
    const readyEvents = events.filter((event) => event.event === "operation_ready");
    const latencies = readyEvents
      .map((event) => Number(event.details?.latencyMs))
      .filter((value) => Number.isFinite(value) && value >= 0);
    return res.json({
      ok: true,
      file: PLAYBACK_DIAGNOSTICS_FILE,
      eventCount: events.length,
      errors: events.filter((event) => event.event === "player_error").length,
      networkRetries: events.filter((event) => event.event === "network_retry_scheduled").length,
      averageReadyMs: latencies.length
        ? Math.round(latencies.reduce((total, value) => total + value, 0) / latencies.length)
        : null,
      latest: events.slice(-50)
    });
  } catch (error) {
    return res.status(500).json({ ok: false, error: error instanceof Error ? error.message : String(error) });
  }
});

app.get("/api/system/profile", (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json({
    ok: true,
    service: "sali-cinema",
    version: SYSTEM_VERSION,
    contractVersion: SYSTEM_CONTRACT_VERSION,
    mode: SYSTEM_MODE,
    port: PORT,
    pairing: {
      required: true,
      pairedDevices: pairedDevices.devices.length
    },
    playback: {
      streamCache: true,
      sparseRangeCache: true,
      nextEpisodePrefetch: true,
      prefetchCount: MEDIA_PREFETCH_COUNT,
      prefetchLimitMbps: MEDIA_PREFETCH_MBPS,
      openingMb: MEDIA_PREFETCH_OPENING_MB,
      foregroundCooldownMs: MEDIA_PREFETCH_FOREGROUND_COOLDOWN_MS
    },
    cache: {
      streamMaxGb: Math.round(STREAM_CACHE_MAX_BYTES / 1024 / 1024 / 1024),
      storyboardMaxGb: Math.round(STORYBOARD_CACHE_LIMIT_BYTES / 1024 / 1024 / 1024),
      minimumFreeGb: Math.round(CACHE_MIN_FREE_BYTES / 1024 / 1024 / 1024),
      freeGb: Number((readCacheDiskFreeBytes() / 1024 / 1024 / 1024).toFixed(1))
    },
    library: {
      enabled: LOCAL_LIBRARY_ENABLED,
      roots: LOCAL_LIBRARY_ROOTS.length,
      files: localLibraryCache.entries.length
    }
  });
});

const TMDB_RENDERER_PATH_ALLOWLIST = [
  /^\/search\/(?:multi|collection)$/,
  /^\/discover\/(?:movie|tv)$/,
  /^\/trending\/(?:movie|tv|all)\/(?:day|week)$/,
  /^\/movie\/(?:popular|now_playing|\d+)$/,
  /^\/tv\/(?:popular|\d+)$/,
  /^\/tv\/\d+\/season\/\d+$/,
  /^\/person\/\d+\/movie_credits$/,
  /^\/collection\/\d+$/
];

// Desktop renderer metadata bridge. Keep the read token in the backend and
// avoid Electron/browser CORS differences. Only fixed TMDb read namespaces
// are accepted and remote clients cannot use the PC as a public proxy.
app.get("/api/tmdb", async (req, res) => {
  if (!isLoopbackAddress(req.socket?.remoteAddress || "")) {
    res.status(403).json({ ok: false, error: "TMDb köprüsü yalnızca bu bilgisayarda kullanılabilir." });
    return;
  }

  const rawPath = String(req.query.path || "").trim();
  if (!rawPath.startsWith("/") || rawPath.includes("\\") || rawPath.length > 2_500) {
    res.status(400).json({ ok: false, error: "Geçersiz TMDb yolu." });
    return;
  }

  let parsed;
  try {
    parsed = new URL(rawPath, "http://sali.local");
  } catch {
    res.status(400).json({ ok: false, error: "TMDb yolu çözülemedi." });
    return;
  }

  if (!TMDB_RENDERER_PATH_ALLOWLIST.some((pattern) => pattern.test(parsed.pathname))) {
    res.status(403).json({ ok: false, error: "Bu TMDb kaynağına izin verilmiyor." });
    return;
  }

  try {
    const params = Object.fromEntries(parsed.searchParams.entries());
    const payload = await fetchTmdb(parsed.pathname, params);
    res.json(payload);
  } catch (error) {
    res.status(error.status || 502).json({ ok: false, error: error.message || "TMDb verisi alınamadı." });
  }
});

app.get("/api/mobile/home", async (_req, res) => {
  try {
    const [trending, movies, shows, nowPlaying] = await Promise.all([
      fetchTmdb("/trending/all/week", { language: "tr-TR" }),
      fetchTmdb("/movie/popular", { language: "tr-TR", region: "TR", page: 1 }),
      fetchTmdb("/tv/popular", { language: "tr-TR", page: 1 }),
      fetchTmdb("/movie/now_playing", { language: "tr-TR", region: "TR", page: 1 })
    ]);

    const heroCandidates = (trending.results || [])
      .filter((item) => item.media_type === "movie" || item.media_type === "tv")
      .filter((item) => item.backdrop_path);
    const hero = heroCandidates[0] ? mapMobileCatalogItem(heroCandidates[0]) : null;

    res.json({
      ok: true,
      hero,
      rows: [
        {
          id: "popular_movies",
          title: "Guncel Populer Filmler",
          layout: "backdrop",
          items: (movies.results || []).slice(0, 20).map((item) => mapMobileCatalogItem(item, "movie"))
        },
        {
          id: "popular_shows",
          title: "Guncel Populer Diziler",
          layout: "poster",
          items: (shows.results || []).slice(0, 20).map((item) => mapMobileCatalogItem(item, "tv"))
        },
        {
          id: "now_playing",
          title: "Vizyondakiler",
          layout: "backdrop",
          items: (nowPlaying.results || []).slice(0, 20).map((item) => mapMobileCatalogItem(item, "movie"))
        },
        {
          id: "trending",
          title: "Bu Hafta One Cikanlar",
          layout: "backdrop",
          items: heroCandidates.slice(0, 20).map((item) => mapMobileCatalogItem(item))
        }
      ]
    });
  } catch (error) {
    res.status(error.status || 500).json({
      ok: false,
      error: error.message || "Mobil katalog yuklenemedi."
    });
  }
});

app.get("/api/mobile/detail", async (req, res) => {
  const id = Number(req.query.id || 0);
  const type = req.query.type === "tv" ? "tv" : req.query.type === "movie" ? "movie" : "";
  if (!Number.isInteger(id) || id <= 0 || !type) {
    res.status(400).json({ ok: false, error: "Gecersiz id veya type." });
    return;
  }

  try {
    const append = type === "tv"
      ? "credits,videos,external_ids,content_ratings,similar"
      : "credits,videos,external_ids,release_dates,similar";
    const item = await fetchTmdb(`/${type}/${id}`, {
      language: "tr-TR",
      append_to_response: append,
      include_image_language: "tr,en,null"
    });
    res.json({ ok: true, item: mapMobileDetail(item, type) });
  } catch (error) {
    res.status(error.status || 500).json({ ok: false, error: error.message || "Detay yuklenemedi." });
  }
});

app.get("/api/mobile/tv/:id/season/:season", async (req, res) => {
  const id = Number(req.params.id || 0);
  const season = Number(req.params.season || 0);
  if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(season) || season <= 0) {
    res.status(400).json({ ok: false, error: "Gecersiz dizi veya sezon numarasi." });
    return;
  }

  try {
    const payload = await fetchTmdb(`/tv/${id}/season/${season}`, { language: "tr-TR" });
    res.json({
      ok: true,
      season: {
        number: Number(payload.season_number || season),
        name: String(payload.name || `${season}. Sezon`),
        overview: String(payload.overview || ""),
        posterUrl: tmdbImageUrl(payload.poster_path, "w500"),
        episodes: (payload.episodes || []).map((episode) => ({
          id: Number(episode.id || 0),
          number: Number(episode.episode_number || 0),
          name: String(episode.name || `${episode.episode_number}. Bolum`),
          overview: String(episode.overview || ""),
          airDate: String(episode.air_date || ""),
          runtimeMinutes: Number(episode.runtime || 0),
          rating: Number(Number(episode.vote_average || 0).toFixed(1)),
          stillUrl: tmdbImageUrl(episode.still_path, "w780")
        }))
      }
    });
  } catch (error) {
    res.status(error.status || 500).json({ ok: false, error: error.message || "Sezon yuklenemedi." });
  }
});

app.get("/api/mobile/search", async (req, res) => {
  const query = String(req.query.q || "").trim();
  if (query.length < 2) {
    res.json({ ok: true, items: [] });
    return;
  }

  try {
    const payload = await fetchTmdb("/search/multi", {
      query,
      language: "tr-TR",
      include_adult: false,
      page: 1
    });
    const items = (payload.results || [])
      .filter((item) => item.media_type === "movie" || item.media_type === "tv")
      .slice(0, 30)
      .map((item) => mapMobileCatalogItem(item));
    res.json({ ok: true, items });
  } catch (error) {
    res.status(error.status || 500).json({ ok: false, error: error.message || "Arama yapilamadi." });
  }
});

app.get("/api/real-debrid/health", (_req, res) => {
  res.json({
    ok: true,
    tokenConfigured: Boolean(process.env.REAL_DEBRID_TOKEN)
  });
});

const requireDesktopSourceAdmin = (req, res, next) => {
  if (!req.saliDevice?.loopback) return res.status(403).json({ ok: false, error: "Sağlayıcı yönetimi bu bilgisayardan yapılabilir." });
  const origin = req.get("origin");
  if (origin) {
    try {
      if (!isLoopbackAddress(new URL(origin).hostname) || !/^https?:$/.test(new URL(origin).protocol)) throw new Error();
    } catch {
      return res.status(403).json({ ok: false, error: "Sağlayıcı yönetimi uygulama içinden yapılabilir." });
    }
  }
  if (req.get("sec-fetch-site") === "cross-site") return res.status(403).json({ ok: false, error: "Bu sağlayıcı isteğine izin verilmedi." });
  return next();
};

const addonApiFailure = (res, error) => res.status(error?.code === "NOT_FOUND" ? 404 : 400).json({
  ok: false, error: "Addon işlemi tamamlanamadı. HTTPS manifest adresini ve sağlayıcının durumunu kontrol et."
});
const requireAddonRegistry = (res) => {
  if (addonRegistry) return true;
  res.status(503).json({ ok: false, error: "Addon kayıtları okunamadı. Diğer medya kaynaklarını kullanabilirsin; mevcut kayıt dosyası korunuyor." });
  return false;
};

app.get("/api/addons", requirePairedDevice, (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (requireAddonRegistry(res)) res.json({ ok: true, addons: addonRegistry.list() });
});
app.post("/api/addons", requirePairedDevice, requireDesktopSourceAdmin, async (req, res) => {
  if (!requireAddonRegistry(res)) return;
  try {
    await addonRegistry.add(req.body?.manifestUrl);
    return res.json({ ok: true, addons: addonRegistry.list() });
  } catch (error) { return addonApiFailure(res, error); }
});
app.patch("/api/addons/:id", requirePairedDevice, requireDesktopSourceAdmin, async (req, res) => {
  if (!requireAddonRegistry(res)) return;
  if (typeof req.body?.enabled !== "boolean") return res.status(400).json({ ok: false, error: "Sağlayıcı etkinlik bilgisi gerekli." });
  try {
    await addonRegistry.update(req.params.id, { enabled: req.body.enabled });
    return res.json({ ok: true, addons: addonRegistry.list() });
  } catch (error) { return addonApiFailure(res, error); }
});
app.delete("/api/addons/:id", requirePairedDevice, requireDesktopSourceAdmin, async (req, res) => {
  if (!requireAddonRegistry(res)) return;
  try {
    await addonRegistry.remove(req.params.id);
    return res.json({ ok: true, addons: addonRegistry.list() });
  } catch (error) { return addonApiFailure(res, error); }
});

const rdAccountStatusCache = new Map();
app.post("/api/real-debrid/account", requirePairedDevice, async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const token = getBearerToken(req.body?.token);
  if (!token) return res.json({ ok: true, configured: false });
  const key = createHash("sha256").update(token).digest("hex");
  const cached = rdAccountStatusCache.get(key);
  if (cached?.expiresAt > Date.now()) return res.json(cached.value);
  try {
    const user = await rdFetch("/user", token);
    const expires = Date.parse(user?.expiration || "");
    const premiumActive = user?.type === "premium" && Number.isFinite(expires) && expires > Date.now();
    const value = { ok: true, configured: true, valid: true, accountType: user?.type === "premium" ? "premium" : "free",
      premiumActive, ...(Number.isFinite(expires) ? { expiresAt: new Date(expires).toISOString(),
        remainingDays: Math.max(0, Math.ceil((expires - Date.now()) / 86400000)) } : {}) };
    rdAccountStatusCache.set(key, { value, expiresAt: Date.now() + 60000 });
    while (rdAccountStatusCache.size > 16) rdAccountStatusCache.delete(rdAccountStatusCache.keys().next().value);
    return res.json(value);
  } catch (error) {
    if (error?.status === 401) return res.json({ ok: true, configured: true, valid: false });
    return res.status(502).json({ ok: false, error: "Real-Debrid hesap kontrolü tamamlanamadı." });
  }
});

app.get("/api/addons/playback/:sessionId", requirePairedDevice, async (req, res) => {
  const session = touchStreamSession(streamSessions.get(req.params.sessionId));
  if (!session?.addonUrl || !addonRegistry) return res.status(404).end();
  const controller = new AbortController();
  const abort = () => controller.abort();
  req.once("aborted", abort);
  res.once("close", abort);
  let upstream;
  try {
    const range = String(req.get("range") || "");
    if (range && !/^bytes=\d+-\d*$/.test(range)) return res.status(416).end();
    const smallRange = range.match(/^bytes=0+-(\d+)$/);
    if (req.method === "HEAD" || (smallRange && Number(smallRange[1]) < 4095)) {
      // ffprobe uses 0-0 and HEAD. Validate a full binary prefix first, then
      // preserve the caller's exact one-byte/range response contract.
      const prefix = await addonRegistry.openDirectMedia(session.addonUrl,
        { headers: { Range: "bytes=0-4095", "If-Range": req.get("if-range") || "" }, signal: controller.signal });
      const total = String(prefix.headers["content-range"] || "").match(/\/(\d+|\*)$/)?.[1]
        || (prefix.statusCode === 200 ? prefix.headers["content-length"] : undefined);
      const contentType = prefix.headers["content-type"];
      if (req.method === "HEAD") {
        prefix.destroy();
        if (prefix.statusCode === 416) return res.status(416).end();
        if (total && total !== "*") res.setHeader("Content-Length", total);
        if (contentType) res.setHeader("Content-Type", contentType);
        res.setHeader("Accept-Ranges", "bytes");
        return res.status(200).end();
      }
      // Slice the SAME verified response. A second request with a smaller
      // Range could serve different bytes and bypass the binary-file gate.
      if (prefix.statusCode === 206) {
        const prefixEnd = Number(String(prefix.headers["content-range"] || "").match(/^bytes 0-(\d+)\//)?.[1]);
        if (!Number.isSafeInteger(prefixEnd)) { prefix.destroy(); throw new Error("Addon video aralığı geçersiz."); }
        const needed = Math.min(Number(smallRange[1]) + 1, prefixEnd + 1);
        const chunks = [];
        let received = 0;
        const timer = setTimeout(abort, 6000);
        try {
          for await (const chunk of prefix) {
            const part = chunk.subarray(0, needed - received);
            chunks.push(part);
            received += part.length;
            if (received >= needed) break;
          }
        } finally { clearTimeout(timer); prefix.destroy(); }
        if (received !== needed || needed <= 0) throw new Error("Addon video dosyası okunamadı.");
        if (contentType) res.setHeader("Content-Type", contentType);
        if (prefix.headers.etag) res.setHeader("ETag", prefix.headers.etag);
        res.setHeader("Content-Range", `bytes 0-${needed - 1}/${total}`);
        res.setHeader("Content-Length", String(needed));
        res.setHeader("Accept-Ranges", "bytes");
        res.setHeader("Cache-Control", "private, no-store");
        return res.status(206).end(Buffer.concat(chunks));
      }
      upstream = prefix; // If-Range mismatch / ignored Range keeps full HTTP 200.
    } else {
      upstream = await addonRegistry.openDirectMedia(session.addonUrl,
        { headers: { ...(range ? { Range: range } : {}), "If-Range": req.get("if-range") || "" }, signal: controller.signal });
    }
    for (const header of ["content-type", "content-length", "content-range", "accept-ranges", "etag", "last-modified"]) {
      if (upstream.headers[header] !== undefined) res.setHeader(header, upstream.headers[header]);
    }
    res.setHeader("Cache-Control", "private, no-store");
    res.status(upstream.statusCode);
    upstream.once("error", () => { if (!res.destroyed) res.destroy(); });
    upstream.once("end", () => { req.removeListener("aborted", abort); res.removeListener("close", abort); });
    upstream.pipe(res);
  } catch {
    upstream?.destroy();
    if (!res.headersSent && !res.destroyed) res.status(502).json({ error: "Addon video dosyası okunamadı. Başka bir kaynak seç." });
    else if (!res.destroyed) res.destroy();
  } finally {
    if (!upstream || upstream.destroyed) {
      controller.abort();
      req.removeListener("aborted", abort);
      res.removeListener("close", abort);
    }
  }
});

app.get("/api/providers/health", async (_req, res) => {
  res.json({
    prowlarr: await getProwlarrDiagnostics()
  });
});

app.get("/api/personal-media", requirePairedDevice, (_req, res) => res.json({ items: personalMediaLibrary.list() }));
const personalSourceSuggestion = (entry, context = {}) => {
  const evidence = getSelectedLocalSourceSubtitleState(entry.path, { size: entry.bytes, modifiedAt: entry.modifiedAt }, context).evidence;
  return {
  savedSource: true, savedSourceId: `personal:${entry.id}`, sourceLink: `personal:${entry.id}`,
  filename: `${entry.title} · ${entry.filename}`, filesize: entry.bytes, host: "Bilgisayarımdaki film", matchSource: "personal-media",
  ...(evidence ? { embeddedTurkishSubtitle: evidence } : {})
  };
};
const createPersonalMediaPayload = async (id, context = {}) => {
  const entry = await personalMediaLibrary.resolve(id);
  if (!(entry.durationMs > 0)) {
    const info = await probeMediaInfo(entry.path);
    const durationMs = Math.round((info?.format?.durationSeconds || 0) * 1000);
    if (durationMs > 0) { entry.durationMs = durationMs; personalMediaLibrary.persist(); }
  }
  const payload = createStreamPayload({ downloadUrl: entry.path, filename: entry.filename,
    sourceContext: context,
    sourceFileVersion: { size: entry.bytes, modifiedAt: entry.modifiedAt },
    sourceSubtitleState: getSelectedLocalSourceSubtitleState(entry.path, { size: entry.bytes, modifiedAt: entry.modifiedAt }, context),
    filesize: entry.bytes, mimeType: getVideoMimeType(entry.path), host: "Bilgisayarımdaki film", matchSource: "local-library" });
  streamSessions.get(payload.nativeSessionId).metadata.personalMediaId = entry.id;
  const finished = entry.durationMs > 0 && entry.positionMs >= entry.durationMs * .95;
  return { ...payload, title: entry.title, id: entry.id, positionMs: finished ? 0 : entry.positionMs, durationMs: entry.durationMs, durationSeconds: entry.durationMs / 1000 };
};
app.post("/api/personal-media/:id/play", requirePairedDevice, async (req, res) => {
  res.json(await createPersonalMediaPayload(req.params.id, req.body));
});
app.post("/api/personal-media/:id/bind", requirePairedDevice, async (req, res) => {
  try { res.json(personalSourceSuggestion(await personalMediaLibrary.bind(req.params.id, req.body), req.body)); }
  catch (error) { res.status(400).json({ error: error.message }); }
});
app.post("/api/personal-media/:id/progress", requirePairedDevice, (req, res) => {
  res.json({ ok: personalMediaLibrary.progress(req.params.id, req.body.positionMs, req.body.durationMs) });
});
const savePersonalMediaProgress = (sessionId, positionMs, durationMs) => {
  const id = streamSessions.get(sessionId)?.metadata?.personalMediaId;
  return id ? personalMediaLibrary.progress(id, positionMs, durationMs) : false;
};

app.get("/api/local-library/health", async (req, res) => {
  if (!isLoopbackAddress(req.socket?.remoteAddress || "")) {
    return res.status(403).json({ ok: false, error: "Yerel arşiv ayrıntıları yalnızca bu bilgisayarda görülebilir." });
  }
  try {
    const index = req.query.refresh === "1"
      ? await rebuildLocalLibraryIndex()
      : {
          ...localLibraryCache,
          entries: await listLocalLibraryEntries()
        };
    const entries = index.entries || [];
    res.json({
      enabled: LOCAL_LIBRARY_ENABLED,
      roots: LOCAL_LIBRARY_ROOTS,
      rootStatus: getLocalLibraryRootStatus(),
      indexPath: LOCAL_LIBRARY_INDEX_PATH,
      indexed: entries.length > 0,
      scannedAt: index.scannedAt || 0,
      scannedAtIso: index.scannedAt ? new Date(index.scannedAt).toISOString() : null,
      maxFiles: LOCAL_LIBRARY_MAX_FILES,
      fileCount: entries.length,
      sample: entries.slice(0, 10).map((entry) => ({
        filename: entry.filename,
        folderName: entry.folderName,
        filesize: entry.filesize,
        path: entry.path
      }))
    });
  } catch (error) {
    res.status(500).json({
      enabled: LOCAL_LIBRARY_ENABLED,
      roots: LOCAL_LIBRARY_ROOTS,
      rootStatus: getLocalLibraryRootStatus(),
      error: error.message || "Local library kontrol edilemedi."
    });
  }
});

app.post("/api/local-library/reindex", async (req, res) => {
  if (!isLoopbackAddress(req.socket?.remoteAddress || "")) {
    return res.status(403).json({ ok: false, error: "Arşiv taraması yalnızca bu bilgisayardan başlatılabilir." });
  }
  try {
    const index = await rebuildLocalLibraryIndex();
    res.json({
      ok: true,
      roots: LOCAL_LIBRARY_ROOTS,
      rootStatus: getLocalLibraryRootStatus(),
      indexPath: LOCAL_LIBRARY_INDEX_PATH,
      scannedAt: index.scannedAt,
      scannedAtIso: new Date(index.scannedAt).toISOString(),
      fileCount: index.entries.length
    });
  } catch (error) {
    res.status(500).json({
      ok: false,
      roots: LOCAL_LIBRARY_ROOTS,
      rootStatus: getLocalLibraryRootStatus(),
      previousFileCount: error.previousFileCount || 0,
      error: error.message || "Local library index yenilenemedi."
    });
  }
});

app.get("/api/local-library/prefetch", (_req, res) => {
  res.json({
    ...mediaPrefetchState,
    count: MEDIA_PREFETCH_COUNT,
    limitMbps: MEDIA_PREFETCH_MBPS,
    openingMb: MEDIA_PREFETCH_OPENING_MB,
    foregroundCooldownMs: MEDIA_PREFETCH_FOREGROUND_COOLDOWN_MS,
    activeForegroundRequests: activeForegroundStreamRequests,
    maxTotalBytes: MEDIA_PREFETCH_MAX_TOTAL_BYTES
  });
});

app.get("/api/ai-subtitles/health", (_req, res) => {
  const libraryExists = fs.existsSync(AI_SUBTITLE_LIBRARY_ROOT);
  const indexExists = fs.existsSync(AI_SUBTITLE_LIBRARY_INDEX_PATH);
  const index = indexExists ? getAiSubtitleIndex() : { ok: false, items: [] };

  res.json({
    ok: true,
    service: "ai-subtitle-local",
    library_exists: libraryExists,
    index_exists: indexExists,
    entries: index.ok ? index.items.length : 0,
    ...(indexExists && !index.ok ? { index_error: index.error } : {})
  });
});

app.get("/api/ai-subtitles/library", (_req, res) => {
  const index = getAiSubtitleIndex();
  if (!index.ok) {
    res.json({
      ok: false,
      error: index.error
    });
    return;
  }

  res.json({
    ok: true,
    items: index.items
  });
});

app.get("/api/ai-subtitles/lookup", (req, res) => {
  const query = parseAiSubtitleQuery(req.query);
  if (!query.ok) {
    res.status(query.status).json({ ok: false, error: query.error });
    return;
  }

  const indexResult = findAiSubtitleLibraryItem(query);
  if (!indexResult.ok) {
    res.status(404).json({ ok: false, error: indexResult.error });
    return;
  }

  if (!indexResult.item) {
    res.json({ ok: true, found: false });
    return;
  }

  const files = readAiSubtitleEpisodeFiles(query);
  if (!files.ok) {
    res.status(files.status || 500).json({ ok: false, error: files.error });
    return;
  }

  if (!files.found) {
    res.json({ ok: true, found: false });
    return;
  }

  if (!files.subtitleExists) {
    res.json({ ok: true, found: false });
    return;
  }

  const metadata = files.metadata || {};
  res.json({
    ok: true,
    found: true,
    title: query.title,
    season: query.season,
    episode: query.episode,
    language: query.language,
    subtitle_type: metadata.subtitle_type || "ai_generated",
    source: metadata.source || indexResult.item.source || "ai-local",
    profile: metadata.profile || indexResult.item.profile || "",
    status: metadata.status || indexResult.item.status || "ready",
    path: toProjectRelativePath(files.path),
    srt_url: aiSubtitleFileUrl(query),
    vtt_url: aiSubtitleVttUrl(query),
    metadata: files.metadata,
    quality: files.quality
  });
});

app.get("/api/ai-subtitles/candidates", (req, res) => {
  const query = parseAiSubtitleQuery(req.query);
  if (!query.ok) {
    res.status(400).json({
      ok: false,
      error: "Invalid query parameters"
    });
    return;
  }

  const indexResult = findAiSubtitleLibraryItem(query);
  if (!indexResult.ok) {
    res.status(404).json({ ok: false, error: indexResult.error });
    return;
  }

  if (!indexResult.item) {
    res.json({ ok: true, found: false, items: [] });
    return;
  }

  const files = readAiSubtitleEpisodeFiles(query);
  if (!files.ok) {
    res.status(files.status || 500).json({ ok: false, error: files.error });
    return;
  }

  if (!files.found || !files.subtitleExists) {
    res.json({ ok: true, found: false, items: [] });
    return;
  }

  const readiness = isAiSubtitleCandidateReady(files);
  if (!readiness.ready) {
    res.json({
      ok: true,
      found: false,
      items: [],
      blocked_reason: "quality_check_failed",
      quality: readiness.quality
    });
    return;
  }

  res.json({
    ok: true,
    found: true,
    items: [
      buildAiSubtitleCandidate(query, files)
    ]
  });
});

app.get("/api/ai-subtitles/availability", (req, res) => {
  const query = parseAiSubtitleQuery(req.query);
  if (!query.ok) {
    res.status(400).json({
      ok: false,
      error: "Invalid query parameters"
    });
    return;
  }

  const candidateResult = getAiSubtitleFallbackCandidateItems(query);
  if (!candidateResult.ok) {
    res.status(candidateResult.status || 500).json({
      ok: false,
      error: candidateResult.error
    });
    return;
  }

  const candidate = candidateResult.items?.[0] || null;
  if (!candidate) {
    res.json({
      ok: true,
      available: false,
      ...(candidateResult.blocked_reason ? { blocked_reason: candidateResult.blocked_reason } : {})
    });
    return;
  }

  res.json({
    ok: true,
    available: true,
    title: query.title,
    season: query.season,
    episode: query.episode,
    language: query.language,
    candidate_id: candidate.id,
    label: candidate.label,
    provider: candidate.provider,
    type: candidate.type,
    source_priority: "fallback",
    is_ai: true,
    is_official: false,
    is_human: false,
    quality: candidate.quality,
    srt_url: candidate.srt_url || candidate.url,
    vtt_url: candidate.vtt_url
  });
});

app.post("/api/ai-subtitles/watch-report", (req, res) => {
  const body = req.body || {};
  const title = normalizeAiSubtitleTitleSlug(body.title || body.originalTitle || "");
  const season = Number(body.season);
  const episode = Number(body.episode);
  const language = isSafeAiSubtitleSlug(String(body.language || "tr")) ? String(body.language || "tr") : "tr";
  const query = { title, season, episode, language };
  const parsed = parseAiSubtitleQuery(query);
  if (!parsed.ok) {
    res.status(400).json({ ok: false, error: "Invalid query parameters" });
    return;
  }

  const episodeDir = aiSubtitleReviewEpisodeDir(parsed);
  const reportPath = path.join(episodeDir, "watch_reports.json");
  if (!isPathInside(AI_SUBTITLE_REVIEW_ROOT, episodeDir) || !isPathInside(AI_SUBTITLE_REVIEW_ROOT, reportPath)) {
    res.status(403).json({ ok: false, error: "Invalid report path" });
    return;
  }

  const currentCue = sanitizeWatchReportCue(body.current_cue || body.currentCue || {});
  const previousCues = Array.isArray(body.previous_cues) ? body.previous_cues.map(sanitizeWatchReportCue).slice(-3) : [];
  const nextCues = Array.isArray(body.next_cues) ? body.next_cues.map(sanitizeWatchReportCue).slice(0, 3) : [];
  const playbackTime = toFiniteNumberOrNull(body.playback_time ?? body.playbackTime) || 0;
  const guessedCueIds = currentCue.ids;
  const now = new Date().toISOString();
  const item = {
    report_id: randomUUID(),
    created_at: now,
    title: parsed.title,
    season: parsed.season,
    episode: parsed.episode,
    language: parsed.language,
    playback_time: playbackTime,
    active_subtitle_label: String(body.active_subtitle_label || body.activeSubtitleLabel || "").slice(0, 240),
    selected_source_candidate_id: String(body.selected_source_candidate_id || body.selectedSourceCandidateId || "").slice(0, 240),
    guessed_cue_ids: guessedCueIds,
    current_turkish: currentCue.text,
    surrounding_turkish: {
      previous: previousCues,
      current: currentCue,
      next: nextCues
    },
    original_english: body.original_english || null,
    timestamp_range: {
      start: currentCue.start,
      end: currentCue.end
    },
    issue_type: String(body.issue_type || "user_flagged_bad_subtitle")
  };

  try {
    fs.mkdirSync(episodeDir, { recursive: true });
    const payload = readWatchReports(reportPath, parsed);
    payload.title = parsed.title;
    payload.season = parsed.season;
    payload.episode = parsed.episode;
    payload.updated_at = now;
    payload.items = [...(Array.isArray(payload.items) ? payload.items : []), item];
    const tempPath = `${reportPath}.${process.pid}.tmp`;
    fs.writeFileSync(tempPath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
    fs.renameSync(tempPath, reportPath);
    res.json({
      ok: true,
      report_id: item.report_id,
      path: toProjectRelativePath(reportPath),
      cue_ids: guessedCueIds
    });
  } catch (error) {
    res.status(500).json({
      ok: false,
      error: error?.message || "Watch report could not be saved"
    });
  }
});

app.get("/api/subtitles/candidates-preview", (req, res) => {
  const query = parseAiSubtitleQuery(req.query);
  if (!query.ok) {
    res.status(400).json({
      ok: false,
      error: "Invalid query parameters"
    });
    return;
  }

  // The official/human source adapter is intentionally not wired here yet.
  // This read-only preview only shows how AI fallback will be appended later.
  const officialHumanItems = [];
  const aiFallbackResult = getAiSubtitleFallbackCandidateItems(query);
  if (!aiFallbackResult.ok) {
    res.status(aiFallbackResult.status || 500).json({
      ok: false,
      error: aiFallbackResult.error
    });
    return;
  }

  const aiFallbackItems = aiFallbackResult.items || [];
  const items = [
    ...officialHumanItems,
    ...aiFallbackItems
  ];

  res.json({
    ok: true,
    title: query.title,
    season: query.season,
    episode: query.episode,
    language: query.language,
    items,
    groups: {
      official_human: officialHumanItems,
      ai_fallback: aiFallbackItems
    },
    counts: {
      official_human: officialHumanItems.length,
      ai_fallback: aiFallbackItems.length,
      total: items.length
    },
    priority_rule: "official_human_first_ai_fallback_last",
    selected_default: officialHumanItems[0] || aiFallbackItems[0] || null,
    official_source_adapter: "not_wired_yet",
    ...(aiFallbackResult.blocked_reason ? { ai_blocked_reason: aiFallbackResult.blocked_reason } : {})
  });
});

app.get("/api/subtitles/merged", (req, res) => {
  const query = parseAiSubtitleQuery(req.query);
  if (!query.ok) {
    res.status(400).json({
      ok: false,
      error: "Invalid query parameters"
    });
    return;
  }

  const includeAiSubtitles = isAiSubtitleOptInEnabled(req.query);
  const officialHumanItems = [];
  let aiFallbackResult = { ok: true, found: false, items: [] };

  if (includeAiSubtitles) {
    aiFallbackResult = getAiSubtitleFallbackCandidateItems(query);
    if (!aiFallbackResult.ok) {
      res.status(aiFallbackResult.status || 500).json({
        ok: false,
        error: aiFallbackResult.error
      });
      return;
    }
  }

  const aiFallbackItems = includeAiSubtitles ? (aiFallbackResult.items || []) : [];
  const items = [
    ...officialHumanItems,
    ...aiFallbackItems
  ];

  res.json({
    ok: true,
    mode: "opt_in_merge",
    include_ai_subtitles: includeAiSubtitles,
    title: query.title,
    season: query.season,
    episode: query.episode,
    language: query.language,
    items,
    groups: {
      official_human: officialHumanItems,
      ai_fallback: aiFallbackItems
    },
    counts: {
      official_human: officialHumanItems.length,
      ai_fallback: aiFallbackItems.length,
      total: items.length
    },
    priority_rule: "official_human_first_ai_fallback_last",
    selected_default: officialHumanItems[0] || aiFallbackItems[0] || null,
    default_behavior_changed: false,
    official_source_adapter: "not_wired_yet",
    ...(aiFallbackResult.blocked_reason ? { ai_blocked_reason: aiFallbackResult.blocked_reason } : {})
  });
});

app.get("/api/ai-subtitles/info", (req, res) => {
  const query = parseAiSubtitleQuery(req.query);
  if (!query.ok) {
    res.status(query.status).json({ ok: false, error: query.error });
    return;
  }

  const files = readAiSubtitleEpisodeFiles(query);
  if (!files.ok) {
    res.status(files.status || 500).json({ ok: false, error: files.error });
    return;
  }

  if (!files.found) {
    res.status(404).json({
      ok: false,
      error: "AI subtitle metadata not found"
    });
    return;
  }

  res.json({
    ok: true,
    metadata: files.metadata,
    quality: files.quality
  });
});

app.get("/api/ai-subtitles/file", (req, res) => {
  const query = parseAiSubtitleQuery(req.query);
  if (!query.ok) {
    res.status(400).json({
      ok: false,
      error: "Invalid query parameters"
    });
    return;
  }

  const files = readAiSubtitleEpisodeFiles(query);
  if (!files.ok) {
    res.status(files.status === 400 ? 403 : files.status || 500).json({
      ok: false,
      error: files.status === 400 ? "Invalid subtitle file path" : files.error
    });
    return;
  }

  if (!files.found || !files.subtitleExists) {
    res.status(404).json({
      ok: false,
      error: "AI subtitle file not found"
    });
    return;
  }

  const target = path.resolve(files.path);
  const ext = path.extname(target).toLowerCase();
  if (ext !== ".srt") {
    res.status(403).json({
      ok: false,
      error: "Invalid subtitle file path"
    });
    return;
  }

  if (!isPathInside(AI_SUBTITLE_LIBRARY_ROOT, target)) {
    res.status(403).json({
      ok: false,
      error: "Invalid subtitle file path"
    });
    return;
  }

  res.setHeader("Content-Type", "application/x-subrip; charset=utf-8");
  res.setHeader("Content-Disposition", `inline; filename="${aiSubtitleDownloadName(query)}"`);
  setAiSubtitleNoStoreHeaders(res);
  res.sendFile(target, (error) => {
    if (error && !res.headersSent) {
      res.status(error.statusCode || 404).json({
        ok: false,
        error: "AI subtitle file not found"
      });
    }
  });
});

app.get("/api/ai-subtitles/vtt", (req, res) => {
  const query = parseAiSubtitleQuery(req.query);
  if (!query.ok) {
    res.status(400).json({
      ok: false,
      error: "Invalid query parameters"
    });
    return;
  }

  const files = readAiSubtitleEpisodeFiles(query);
  if (!files.ok) {
    res.status(files.status === 400 ? 403 : files.status || 500).json({
      ok: false,
      error: files.status === 400 ? "Invalid subtitle file path" : files.error
    });
    return;
  }

  if (!files.found || !files.subtitleExists) {
    res.status(404).json({
      ok: false,
      error: "AI subtitle file not found"
    });
    return;
  }

  const readiness = isAiSubtitleCandidateReady(files);
  if (!readiness.ready) {
    res.status(409).json({
      ok: false,
      error: "AI subtitle quality check failed",
      quality: readiness.quality
    });
    return;
  }

  const target = path.resolve(files.path);
  const ext = path.extname(target).toLowerCase();
  if (ext !== ".srt") {
    res.status(403).json({
      ok: false,
      error: "Invalid subtitle file path"
    });
    return;
  }

  if (!isPathInside(AI_SUBTITLE_LIBRARY_ROOT, target)) {
    res.status(403).json({
      ok: false,
      error: "Invalid subtitle file path"
    });
    return;
  }

  fs.readFile(target, "utf8", (error, content) => {
    if (error) {
      res.status(404).json({
        ok: false,
        error: "AI subtitle file not found"
      });
      return;
    }

    res.setHeader("Content-Type", "text/vtt; charset=utf-8");
    res.setHeader("Content-Disposition", `inline; filename="${aiSubtitleVttDownloadName(query)}"`);
    setAiSubtitleNoStoreHeaders(res);
    const playbackStartSeconds = Math.max(0, Number(req.query.start || 0) || 0);
    res.send(convertSrtToVtt(content, playbackStartSeconds));
  });
});

app.get("/api/subtitles/cache/:cacheKey/:fileName", (req, res) => {
  const cacheKey = sanitizeSubtitleSegment(req.params.cacheKey);
  const fileName = path.basename(String(req.params.fileName || ""));
  const ext = path.extname(fileName).toLowerCase();

  if (!SUBTITLE_FILE_EXTENSIONS.has(ext)) {
    res.status(404).send("Altyazı dosyası bulunamadı.");
    return;
  }

  const target = resolveSubtitleCacheFile(cacheKey, fileName);
  if (!target || !fs.existsSync(target)) {
    res.status(404).send("Altyazı dosyası bulunamadı.");
    return;
  }

  if (String(req.query.format || "").toLowerCase() === "vtt") {
    const playbackStartSeconds = Math.max(0, Number(req.query.start || 0) || 0);
    const content = fs.readFileSync(target, "utf8");
    res.setHeader("Content-Type", "text/vtt; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.send(convertSrtToVtt(content, playbackStartSeconds));
    return;
  }

  res.setHeader("Content-Type", ext === ".srt" ? "application/x-subrip; charset=utf-8" : "text/vtt; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=604800, immutable");
  res.sendFile(target);
});

app.post("/api/subtitles/cache", async (req, res) => {
  try {
    const content = String(req.body?.content || "");
    if (!content.trim() || !content.includes("-->")) {
      res.status(400).json({ error: "Gecerli SRT/VTT altyazi metni bulunamadi." });
      return;
    }

    const query = await enrichSubtitleQueryWithSession(req.body || {});
    const cacheKey = subtitleCacheKeyFrom(query);
    const track = saveSubtitleToCache({
      cacheKey,
      content,
      label: req.body?.label || req.body?.title || "Turkce",
      language: req.body?.language || "tr",
      source: "manual",
      extension: req.body?.extension || req.body?.fileName || ".srt"
    });

    res.json({ cacheKey, track });
  } catch (error) {
    res.status(500).json({ error: error.message || "Altyazı cache'e kaydedilemedi." });
  }
});

app.post("/api/subtitles/catalog", async (req, res) => {
  try {
    const query = await enrichSubtitleQueryWithSession(req.body || {});

    let { cacheKey, tracks } = listCachedSubtitleTracks(query);
    let localAiTrack = getLocalAiSubtitleTrackForCatalog(query);
    const hasTurkishCache = tracks.some((track) => isTurkishSubtitleLanguage(track.language || track.label))
      || Boolean(localAiTrack);
    let provider = {
      opensubtitlesConfigured: isOpenSubtitlesConfigured(),
      attempted: false,
      status: isOpenSubtitlesConfigured() ? "idle" : "disabled"
    };

    if (!hasTurkishCache && isOpenSubtitlesConfigured()) {
      provider = { ...provider, attempted: true, status: "searching" };
      try {
        const result = await autoDownloadOpenSubtitles(query, cacheKey);
        provider = {
          ...provider,
          status: result.status,
          matchType: result.candidate?.matchType || null,
          confidence: result.candidate?.confidence || null,
          sourceHash: query.sourceHash || null
        };
        ({ tracks } = listCachedSubtitleTracks(query));
      } catch (error) {
        provider = {
          ...provider,
          status: "error",
          error: error.message || "OpenSubtitles hatasi."
        };
      }
    }

    localAiTrack = getLocalAiSubtitleTrackForCatalog(query);
    tracks = localAiTrack ? appendLocalAiSubtitleTrack(tracks, query) : tracks;

    res.json({
      cacheKey,
      cachedTracks: tracks,
      provider,
      aiProvider: getAiSubtitleProviderStatus(),
      source: {
        filename: query.filename || "",
        filesize: query.filesize || 0,
        sourceHash: query.sourceHash || ""
      }
    });
  } catch (error) {
    res.status(500).json({ error: error.message || "Altyazı kataloğu hazırlanamadı." });
  }
});

app.post("/api/subtitles/generate-turkish", async (req, res) => {
  try {
    const query = await enrichSubtitleQueryWithSession(req.body || {});
    let { cacheKey, tracks } = listCachedSubtitleTracks(query);
    const localAiTrack = getLocalAiSubtitleTrackForCatalog(query);
    if (localAiTrack) {
      const cachedTracks = appendLocalAiSubtitleTrack(tracks, query);
      res.json({
        cacheKey,
        status: "cached_ai_local",
        track: localAiTrack,
        cachedTracks,
        provider: getAiSubtitleProviderStatus()
      });
      return;
    }

    const cachedTurkishTrack = tracks.find((track) => isTurkishSubtitleLanguage(track.language || track.label));
    if (cachedTurkishTrack) {
      res.json({
        cacheKey,
        status: "cached",
        track: cachedTurkishTrack,
        cachedTracks: tracks,
        provider: getAiSubtitleProviderStatus()
      });
      return;
    }

    let sourceTrack = findBestEnglishSubtitleTrack(tracks);
    if (!sourceTrack && isOpenSubtitlesConfigured()) {
      await autoDownloadOpenSubtitles(query, cacheKey, ["en"]).catch(() => null);
      ({ tracks } = listCachedSubtitleTracks(query));
      sourceTrack = findBestEnglishSubtitleTrack(tracks);
    }

    if (!sourceTrack) {
      res.json({
        cacheKey,
        status: "english_not_found",
        track: null,
        cachedTracks: tracks,
        provider: getAiSubtitleProviderStatus(),
        error: "Turkce uretmek icin once dogru Ingilizce SRT/VTT gerekiyor."
      });
      return;
    }

    if (!isAiSubtitleConfigured()) {
      res.json({
        cacheKey,
        status: "disabled",
        track: null,
        sourceTrack,
        cachedTracks: tracks,
        provider: getAiSubtitleProviderStatus(),
        error: "AI altyazi icin OPENAI_API_KEY ve AI_SUBTITLE_PROVIDER=openai gerekiyor."
      });
      return;
    }

    const sourceContent = readCachedSubtitleTrackContent(cacheKey, sourceTrack);
    const translatedContent = await translateSubtitleToTurkish(sourceContent, query);
    const labelBase = query.seasonNumber && query.episodeNumber
      ? `${query.title || "Bolum"} S${String(query.seasonNumber).padStart(2, "0")}E${String(query.episodeNumber).padStart(2, "0")} Turkce AI`
      : `${query.title || "Film"} Turkce AI`;
    const track = saveSubtitleToCache({
      cacheKey,
      content: translatedContent,
      label: labelBase,
      language: "tr",
      source: "ai-openai",
      extension: ".srt"
    });

    ({ tracks } = listCachedSubtitleTracks(query));
    res.json({
      cacheKey,
      status: "generated",
      track,
      sourceTrack,
      cachedTracks: tracks,
      provider: getAiSubtitleProviderStatus()
    });
  } catch (error) {
    res.status(500).json({
      status: "error",
      provider: getAiSubtitleProviderStatus(),
      error: error.message || "AI Turkce altyazi uretilemedi."
    });
  }
});


const refreshStreamSession = async (session, reason = "automatic") => {
  if (!session?.refresh) return false;
  if (session.refreshPromise) return session.refreshPromise;

  const operation = (async () => {
    const refresh = session.refresh;
    const token = refresh.debridProvider === "alldebrid" ? getAllDebridToken(refresh.token) : getBearerToken(refresh.token);

    try {
      if (!token) return false;
      let result = null;
      let torrent = null;
      if (refresh.debridProvider === "alldebrid") {
        result = await allDebridClient.resolve({ link: refresh.link, password: refresh.password, token,
          torrentId: refresh.torrentId, filePath: refresh.filePath });
      } else if (refresh.kind === "torrent" && refresh.torrentId) {
        torrent = await rdFetch(`/torrents/info/${refresh.torrentId}`, token);
        const links = Array.isArray(torrent?.links) ? torrent.links : [];
        if (!links.length) throw new Error("Torrent stream linki yenilenemedi.");
        const selectedLink = pickTorrentLink(torrent, links, {
          seasonNumber: refresh.seasonNumber,
          episodeNumber: refresh.episodeNumber,
          ...(refresh.fileIdx !== undefined ? { fileIdx: refresh.fileIdx } : {}),
          ...(refresh.strictEpisodeMatch ? { strictEpisodeMatch: true } : {})
        });
        result = await unrestrictLink({ link: selectedLink, token });
      } else if (refresh.kind === "link" && refresh.link) {
        result = await unrestrictLink({
          link: refresh.link,
          password: refresh.password,
          token
        });
      } else {
        return false;
      }

      const nextUrl = result?.download || result?.link;
      if (!nextUrl) throw new Error("Real-Debrid yeni stream URL dondurmedi.");
      const previousUrl = session.url;
      session.url = nextUrl;
      session.lastAccessAt = Date.now();
      session.stats.refreshCount += 1;
      session.stats.lastRefreshAt = Date.now();
      session.stats.lastError = "";
      session.metadata = {
        ...session.metadata,
        filename: result?.filename || torrent?.filename || session.metadata?.filename || "",
        host: result?.host || session.metadata?.host || "",
        filesize: Number(result?.filesize || torrent?.bytes || session.metadata?.filesize || 0) || 0,
        lastRefreshReason: reason
      };
      durationCache.delete(previousUrl);
      subtitleTrackCache.delete(previousUrl);
      audioTrackCache.delete(previousUrl);
      mediaInfoCache.delete(previousUrl);
      mediaInfoProbePromises.delete(previousUrl);
      return true;
    } catch (error) {
      session.stats.lastError = error?.message || "Stream URL yenilenemedi.";
      return false;
    }
  })();

  session.refreshPromise = operation;
  try {
    return await operation;
  } finally {
    if (session.refreshPromise === operation) session.refreshPromise = null;
  }
};

const parseKeyframePacketCsv = (stdout, targetSeconds, minimumSeconds = 0) => {
  const target = Math.max(0, Number(targetSeconds || 0) || 0);
  const minimum = Math.max(0, Number(minimumSeconds || 0) || 0);
  return String(stdout || "")
    .split(/\r?\n/)
    .map((line) => {
      const parts = String(line).trim().split(",");
      return {
        pts: Number(parts[0]),
        flags: String(parts.slice(1).join(","))
      };
    })
    .filter((item) => (
      Number.isFinite(item.pts)
      && item.pts >= minimum - 0.25
      && item.pts <= target + 0.1
      && /K/.test(item.flags)
    ))
    .sort((a, b) => a.pts - b.pts);
};

const probeVideoKeyframeAtUrl = (
  url,
  targetSeconds,
  timeoutMs = 7_000,
  boundedWindow = false,
  signal = null
) => new Promise((resolve) => {
  const target = Math.max(0, Number(targetSeconds || 0) || 0);
  if (signal?.aborted) {
    resolve(null);
    return;
  }
  if (!url || target <= 0.5) {
    resolve(0);
    return;
  }

  const windowStart = boundedWindow
    ? Math.max(0, target - SEGMENT_PLAYBACK_MAX_KEYFRAME_GAP_SECONDS - 2)
    : target;
  const interval = boundedWindow
    ? `${windowStart.toFixed(3)}%${(target + 0.25).toFixed(3)}`
    : `${target.toFixed(3)}%+1.25`;

  // First pass asks the demuxer to seek at the requested time. A bounded
  // second pass is used only when a remote Matroska seek reports a wildly
  // old packet. Never accept a keyframe several minutes behind the request.
  const ffprobe = spawn(FFPROBE_PATH, [
    "-v", "error",
    "-select_streams", "v:0",
    "-read_intervals", interval,
    "-show_entries", "packet=pts_time,flags",
    "-of", "csv=p=0",
    url
  ], {
    windowsHide: true,
    stdio: ["ignore", "pipe", "ignore"]
  });

  let stdout = "";
  let settled = false;
  let timeout = null;
  const onAbort = () => {
    terminateChildProcessTree(ffprobe);
    finish(null);
  };
  const finish = (value) => {
    if (settled) return;
    settled = true;
    if (timeout) clearTimeout(timeout);
    signal?.removeEventListener("abort", onAbort);
    resolve(Number.isFinite(Number(value)) ? Number(value) : null);
  };

  timeout = setTimeout(() => {
    terminateChildProcessTree(ffprobe);
    finish(null);
  }, timeoutMs);
  signal?.addEventListener("abort", onAbort, { once: true });

  ffprobe.stdout.on("data", (chunk) => {
    stdout += chunk.toString();
  });
  ffprobe.once("error", () => finish(null));
  ffprobe.once("close", () => {
    const keyframes = parseKeyframePacketCsv(stdout, target, boundedWindow ? windowStart : 0);
    finish(keyframes.length > 0 ? keyframes[keyframes.length - 1].pts : null);
  });
});

const isAcceptableSeekKeyframe = (keyframe, targetSeconds) => {
  const target = Math.max(0, Number(targetSeconds || 0) || 0);
  const value = Number(keyframe);
  if (!Number.isFinite(value) || value < 0 || value > target + 0.1) return false;
  return target - value <= SEGMENT_PLAYBACK_MAX_KEYFRAME_GAP_SECONDS + 0.25;
};

const probePreviousVideoKeyframe = async (sessionId, session, targetSeconds, signal = null) => {
  const target = Math.max(0, Number(targetSeconds || 0) || 0);
  if (signal?.aborted) return null;
  if (target <= 0.5) return 0;
  const roundedTarget = Math.round(target * 4) / 4;
  // Önbellek anahtarı FİLM kimliğine bağlı (oturum değil): her seek yeni
  // oturum açsa da aynı dosyada bir kez bulunan keyframe hep anlık döner.
  const fileIdentity = `${session?.metadata?.filename || ""}|${session?.metadata?.filesize || 0}`;
  const cacheScope = fileIdentity !== "|0" ? fileIdentity : sessionId;
  const cacheKey = `${cacheScope}|${roundedTarget.toFixed(2)}`;
  if (videoKeyframeCache.has(cacheKey)) {
    const cached = videoKeyframeCache.get(cacheKey);
    if (isAcceptableSeekKeyframe(cached, target)) return cached;
    videoKeyframeCache.delete(cacheKey);
  }

  const urls = [session?.url];
  if (session?.metadata?.matchSource !== "local-library") {
    urls.push(`http://127.0.0.1:${PORT}/api/real-debrid/stream/${encodeURIComponent(sessionId)}`);
  }

  for (let index = 0; index < urls.length; index += 1) {
    if (signal?.aborted) return null;
    const url = urls[index];
    const quick = await probeVideoKeyframeAtUrl(url, target, index === 0 ? 7_000 : 9_000, false, signal);
    if (isAcceptableSeekKeyframe(quick, target)) {
      videoKeyframeCache.set(cacheKey, quick);
      return quick;
    }

    if (signal?.aborted) return null;
    const bounded = await probeVideoKeyframeAtUrl(url, target, index === 0 ? 9_000 : 11_000, true, signal);
    if (isAcceptableSeekKeyframe(bounded, target)) {
      videoKeyframeCache.set(cacheKey, bounded);
      return bounded;
    }
  }

  return null;
};

/** İleri yapışma: hedefin GERİSİNDE kabul edilebilir keyframe yoksa (uzun
    GOP'lu dosyalar), hedefin İLERİSİNDEKİ ilk keyframe bulunur — seek 409
    ile reddedilmek yerine en yakın kareye hizalanır. */
const probeForwardVideoKeyframe = (url, targetSeconds, timeoutMs = 9_000, signal = null) => new Promise((resolve) => {
  const target = Math.max(0, Number(targetSeconds || 0) || 0);
  if (signal?.aborted || !url || target <= 0.5) {
    resolve(null);
    return;
  }
  const interval = `${target.toFixed(3)}%${(target + SEGMENT_PLAYBACK_MAX_KEYFRAME_GAP_SECONDS + 2).toFixed(3)}`;
  const ffprobe = spawn(FFPROBE_PATH, [
    "-v", "error",
    "-select_streams", "v:0",
    "-read_intervals", interval,
    "-show_entries", "packet=pts_time,flags",
    "-of", "csv=p=0",
    url
  ], {
    windowsHide: true,
    stdio: ["ignore", "pipe", "ignore"]
  });

  let stdout = "";
  let settled = false;
  let timeout = null;
  const onAbort = () => {
    terminateChildProcessTree(ffprobe);
    finish(null);
  };
  const finish = (value) => {
    if (settled) return;
    settled = true;
    if (timeout) clearTimeout(timeout);
    signal?.removeEventListener("abort", onAbort);
    resolve(Number.isFinite(Number(value)) ? Number(value) : null);
  };
  timeout = setTimeout(() => {
    terminateChildProcessTree(ffprobe);
    finish(null);
  }, timeoutMs);
  signal?.addEventListener("abort", onAbort, { once: true });

  ffprobe.stdout.on("data", (chunk) => {
    stdout += chunk.toString();
  });
  ffprobe.once("error", () => finish(null));
  ffprobe.once("close", () => {
    const keyframes = stdout
      .split(/\r?\n/)
      .map((line) => {
        const [pts, flags] = line.split(",");
        return { pts: Number(pts), flags: String(flags || "") };
      })
      .filter((item) => Number.isFinite(item.pts) && item.pts >= target - 0.1 && /K/.test(item.flags))
      .sort((a, b) => a.pts - b.pts);
    finish(keyframes.length > 0 ? keyframes[0].pts : null);
  });
});

/** Ayrık rendition başlangıç zamanı: varyant playlist'inden EXT-X-MAP init'i
    ve ilk segmenti okuyup birleştirir, tek akışın start_time'ını döndürür.
    A/V farkı = ses varyantı başlangıcı - video varyantı başlangıcı. */
const probeVariantStartSeconds = async (directory, playlistFileName) => {
  const playlistPath = path.join(directory, playlistFileName);
  const playlistText = await fs.promises.readFile(playlistPath, "utf8").catch(() => "");
  const initName = playlistText.match(/#EXT-X-MAP:URI="([^"]+)"/)?.[1] || "";
  const segmentName = playlistText.match(/^([^#\s][^\r\n]*\.m4s)$/m)?.[1] || "";
  if (!initName || !segmentName) return null;
  if (initName.includes("..") || segmentName.includes("..")) return null;

  const initBuffer = await fs.promises.readFile(path.join(directory, initName)).catch(() => null);
  const segmentBuffer = await fs.promises.readFile(path.join(directory, segmentName)).catch(() => null);
  if (!initBuffer || !segmentBuffer) return null;

  const probePath = path.join(directory, `.start-probe-${playlistFileName.replace(/[^a-zA-Z0-9_.-]/g, "")}.mp4`);
  await fs.promises.writeFile(probePath, Buffer.concat([initBuffer, segmentBuffer])).catch(() => undefined);
  if (!fs.existsSync(probePath)) return null;

  return await new Promise((resolve) => {
    const ffprobe = spawn(FFPROBE_PATH, [
      "-v", "error",
      "-show_entries", "stream=start_time",
      "-of", "csv=p=0",
      probePath
    ], {
      windowsHide: true,
      stdio: ["ignore", "pipe", "ignore"]
    });

    let stdout = "";
    let settled = false;
    const finish = async (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      await fs.promises.rm(probePath, { force: true }).catch(() => undefined);
      resolve(Number.isFinite(Number(value)) ? Number(value) : null);
    };
    const timeout = setTimeout(() => {
      terminateChildProcessTree(ffprobe);
      void finish(null);
    }, 3_000);

    ffprobe.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    ffprobe.once("error", () => void finish(null));
    ffprobe.once("close", () => {
      const first = stdout.split(/\r?\n/).map((line) => Number(line.trim())).find((value) => Number.isFinite(value));
      void finish(first);
    });
  });
};

const probeCmafTimelineStart = async (directory, playlistPath) => {
  if (!directory || !playlistPath) return null;
  const playlistText = await fs.promises.readFile(playlistPath, "utf8").catch(() => "");
  const firstSegmentName = playlistText.match(/^(segment_\d{6}\.m4s)$/m)?.[1] || "";
  if (!firstSegmentName) return null;

  const initBuffer = await fs.promises.readFile(path.join(directory, "init.mp4")).catch(() => null);
  const segmentBuffer = await fs.promises.readFile(path.join(directory, firstSegmentName)).catch(() => null);
  if (!initBuffer || !segmentBuffer) return null;

  const probePath = path.join(directory, ".av-start-probe.mp4");
  await fs.promises.writeFile(probePath, Buffer.concat([initBuffer, segmentBuffer])).catch(() => undefined);
  if (!fs.existsSync(probePath)) return null;

  return await new Promise((resolve) => {
    const ffprobe = spawn(FFPROBE_PATH, [
      "-v", "error",
      "-show_entries", "stream=index,codec_type,start_time",
      "-of", "json",
      probePath
    ], {
      windowsHide: true,
      stdio: ["ignore", "pipe", "ignore"]
    });

    let stdout = "";
    let settled = false;
    const finish = async (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      await fs.promises.rm(probePath, { force: true }).catch(() => undefined);
      resolve(value && typeof value === "object" ? value : null);
    };

    const timeout = setTimeout(() => {
      terminateChildProcessTree(ffprobe);
      void finish(null);
    }, 3_000);

    ffprobe.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    ffprobe.once("error", () => void finish(null));
    ffprobe.once("close", () => {
      try {
        const payload = JSON.parse(stdout || "{}");
        const streams = Array.isArray(payload.streams) ? payload.streams : [];
        const videoPts = Number(streams.find((stream) => stream.codec_type === "video")?.start_time);
        const audioPts = Number(streams.find((stream) => stream.codec_type === "audio")?.start_time);
        if (!Number.isFinite(videoPts) || !Number.isFinite(audioPts)) {
          void finish(null);
          return;
        }
        // Positive means audio starts later than video (audio is behind).
        void finish({
          videoPts,
          audioPts,
          avDeltaMs: (audioPts - videoPts) * 1000
        });
      } catch {
        void finish(null);
      }
    });
  });
};

const probeSessionMediaInfo = async (session, { refreshOnFailure = false } = {}) => {
  const zurgTransportUrl = isLocalStreamSession(session) && isZurgMountedPath(session?.url)
    ? await resolveZurgTransportUrl(session, { timeoutMs: 5000 })
    : "";
  let info = zurgTransportUrl ? await probeMediaInfo(zurgTransportUrl) : null;
  if (info) {
    mediaInfoCache.set(session.url, info);
    return info;
  }
  info = await probeMediaInfo(session.url);
  if (info) return info;
  // A slow/unsupported ffprobe result does not mean that an unrestricted
  // Real-Debrid URL expired. Refresh only when an actual stream HTTP request
  // reports an expiry; otherwise startup performed a second full RD roundtrip.
  if (!refreshOnFailure) return null;
  const refreshed = await refreshStreamSession(session, "ffprobe-failed");
  if (!refreshed) return null;
  // The refreshed URL has no valid cache entry. Use the shared in-flight
  // probe so the diagnostics request and CMAF startup do not launch two
  // identical ffprobe processes after a refresh.
  info = await probeMediaInfo(session.url);
  return info;
};

const touchStreamSession = (session) => {
  if (session) session.lastAccessAt = Date.now();
  return session;
};

const chooseStreamCacheProfile = (session, bitRateOverride = 0) => {
  const bitRate = Number(
    bitRateOverride
    || session?.metadata?.videoBitRate
    || session?.metadata?.bitRate
    || 0
  ) || 0;

  const baseBlockBytes = bitRate >= 70_000_000
    ? STREAM_CACHE_HIGH_BLOCK_BYTES
    : bitRate >= 30_000_000
      ? STREAM_CACHE_MID_BLOCK_BYTES
      : STREAM_CACHE_LOW_BLOCK_BYTES;
  const measuredNetworkMbps = Number(session?.stats?.averageNetworkMbps || 0) || 0;
  const requiredMbps = bitRate > 0 ? bitRate / 1_000_000 : 0;
  const throughputRatio = requiredMbps > 0 && measuredNetworkMbps > 0
    ? measuredNetworkMbps / requiredMbps
    : 0;
  const hasStableSample = Number(session?.stats?.networkBytesFetched || 0) >= 8 * STREAM_CACHE_MB
    && throughputRatio > 0;
  let adaptiveTier = String(session?.cacheAdaptiveTier || "balanced");
  if (hasStableSample) {
    if (adaptiveTier === "constrained") {
      if (throughputRatio >= 1.65) adaptiveTier = "balanced";
    } else if (adaptiveTier === "headroom") {
      if (throughputRatio <= 2.1) adaptiveTier = "balanced";
    } else if (throughputRatio < 1.3) {
      adaptiveTier = "constrained";
    } else if (throughputRatio > 2.7) {
      adaptiveTier = "headroom";
    }
  }
  if (session) session.cacheAdaptiveTier = adaptiveTier;

  const blockBytes = adaptiveTier === "constrained"
    ? Math.min(baseBlockBytes, 8 * STREAM_CACHE_MB)
    : baseBlockBytes;
  const seekBlockBytes = adaptiveTier === "constrained"
    ? Math.min(STREAM_CACHE_SEEK_BLOCK_BYTES, 2 * STREAM_CACHE_MB)
    : STREAM_CACHE_SEEK_BLOCK_BYTES;
  const foregroundConcurrency = adaptiveTier === "constrained"
    ? Math.min(10, STREAM_CACHE_FOREGROUND_CONCURRENCY + 2)
    : adaptiveTier === "headroom"
      ? Math.max(3, STREAM_CACHE_FOREGROUND_CONCURRENCY - 2)
      : STREAM_CACHE_FOREGROUND_CONCURRENCY;
  const seekConcurrency = adaptiveTier === "constrained"
    ? Math.min(6, STREAM_CACHE_SEEK_CONCURRENCY + 1)
    : STREAM_CACHE_SEEK_CONCURRENCY;
  const responseBlocks = Math.max(1, Math.floor(STREAM_CACHE_RESPONSE_MAX_BYTES / blockBytes));

  return {
    blockBytes,
    seekBlockBytes,
    blockMb: Math.round(blockBytes / STREAM_CACHE_MB),
    responseBlocks,
    backgroundBlocks: STREAM_CACHE_BACKGROUND_BLOCKS,
    foregroundConcurrency,
    seekConcurrency,
    adaptiveTier,
    measuredNetworkMbps,
    throughputRatio,
    bitRate
  };
};

const getStreamCacheProfile = (session) => {
  if (!session.cacheProfile) session.cacheProfile = chooseStreamCacheProfile(session);
  return session.cacheProfile;
};

const updateStreamCacheProfile = (session, bitRate = 0) => {
  session.cacheProfile = chooseStreamCacheProfile(session, bitRate);
  return session.cacheProfile;
};

const recordNetworkTransfer = (session, byteLength, elapsedMs) => {
  const bytes = Math.max(0, Number(byteLength || 0) || 0);
  const durationMs = Math.max(1, Number(elapsedMs || 0) || 1);
  const now = Date.now();
  const mbps = (bytes * 8 * 1000) / durationMs / 1_000_000;
  if (
    !(session.stats.networkWindowStartedAt > 0)
    || now - session.stats.networkWindowStartedAt > 15_000
  ) {
    session.stats.networkWindowStartedAt = Math.max(0, now - durationMs);
    session.stats.networkWindowBytes = 0;
  }
  session.stats.networkWindowBytes += bytes;
  const windowElapsedMs = Math.max(1, now - session.stats.networkWindowStartedAt);
  const aggregateMbps = (session.stats.networkWindowBytes * 8 * 1000) / windowElapsedMs / 1_000_000;
  session.stats.networkBytesFetched += bytes;
  session.stats.networkFetchMs += durationMs;
  session.stats.lastNetworkMbps = mbps;
  session.stats.averageNetworkMbps = session.stats.averageNetworkMbps > 0
    ? session.stats.averageNetworkMbps * 0.55 + aggregateMbps * 0.45
    : aggregateMbps;
  if (session.stats.networkBytesFetched >= 8 * STREAM_CACHE_MB) {
    session.cacheProfile = chooseStreamCacheProfile(session);
  }
};

const getStreamCacheSessionDir = (sessionId, session) => path.join(
  STREAM_CACHE_PATH,
  String(session?.cacheIdentity || sessionId || "media").replace(/[^a-zA-Z0-9_-]/g, "_")
);

const getStreamCacheBlockPath = (sessionId, session, blockIndex, blockBytes) => path.join(
  getStreamCacheSessionDir(sessionId, session),
  `block-${Math.round(blockBytes / STREAM_CACHE_MB)}m-${String(blockIndex).padStart(8, "0")}.bin`
);

const getStreamTransportUrl = (session) => {
  if (isLocalStreamSession(session) && isZurgMountedPath(session?.url)) {
    if (!session.transportUrl) session.transportUrl = toZurgDavUrl(session.url);
    return session.transportUrl;
  }
  return session?.url || "";
};

const cancelStreamCacheTasks = (session, { backgroundOnly = false, keepKeys = null } = {}) => {
  const tasks = session?.cacheTasks instanceof Map ? session.cacheTasks : null;
  if (!tasks) return 0;
  let cancelled = 0;
  for (const [key, task] of tasks.entries()) {
    if (backgroundOnly && task.priority !== "background") continue;
    if (keepKeys?.has(task.sharedKey || key)) continue;
    if (!task.controller.signal.aborted) {
      task.controller.abort();
      cancelled += 1;
    }
  }
  session.stats.cancelledFetches += cancelled;
  return cancelled;
};

const parseHttpByteRange = (rangeHeader, fileSize) => {
  const match = String(rangeHeader || "").match(/^bytes=(\d*)-(\d*)$/i);
  if (!match || !(fileSize > 0)) return null;

  let start;
  let end;
  if (!match[1] && match[2]) {
    const suffixLength = Number(match[2]);
    if (!Number.isFinite(suffixLength) || suffixLength <= 0) return null;
    start = Math.max(0, fileSize - suffixLength);
    end = fileSize - 1;
  } else {
    start = Number(match[1] || 0);
    end = match[2] ? Number(match[2]) : fileSize - 1;
  }

  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= fileSize || start > end) {
    return null;
  }

  return {
    start,
    end: Math.min(end, fileSize - 1)
  };
};

const validateUpstreamByteRange = async (response, start, end, fileSize = 0) => {
  const match = String(response.headers.get("content-range") || "").match(/^bytes (\d+)-(\d+)\/(\d+|\*)$/i);
  const length = response.headers.get("content-length");
  const encoding = String(response.headers.get("content-encoding") || "identity").toLowerCase();
  const valid = response.status === 206 && match
    && Number(match[1]) === start && Number(match[2]) === end
    && (match[3] === "*" || (Number(match[3]) > end && (!(fileSize > 0) || Number(match[3]) === fileSize)))
    && (length === null || Number(length) === end - start + 1)
    && encoding === "identity";
  if (valid) return;
  await response.body?.cancel?.().catch(() => undefined);
  const error = new Error("Kaynak sunucu istenen video aralığını doğru göndermedi.");
  error.code = "INVALID_UPSTREAM_RANGE";
  throw error;
};

const validateUpstreamRangeRequest = async (response, rangeHeader, fileSize) => {
  const total = String(response.headers.get("content-range") || "").match(/\/(\d+)$/);
  const knownSize = Number(fileSize || total?.[1] || 0);
  const range = parseHttpByteRange(rangeHeader, knownSize);
  await validateUpstreamByteRange(response, range?.start ?? -1, range?.end ?? -1, knownSize);
};

const readValidCachedBlock = async (blockPath, expectedSize) => {
  try {
    const stat = await fs.promises.stat(blockPath);
    if (stat.size !== expectedSize) {
      await fs.promises.unlink(blockPath).catch(() => undefined);
      return null;
    }
    const now = new Date();
    fs.promises.utimes(blockPath, now, now).catch(() => undefined);
    return fs.promises.readFile(blockPath);
  } catch {
    return null;
  }
};

const readCompatibleCachedBlock = async (
  sessionId,
  session,
  blockIndex,
  blockBytes,
  fileSize
) => {
  const blockStart = blockIndex * blockBytes;
  const blockEnd = Math.min(fileSize, blockStart + blockBytes);
  const expectedSize = blockEnd - blockStart;
  const exactPath = getStreamCacheBlockPath(sessionId, session, blockIndex, blockBytes);
  const exact = await readValidCachedBlock(exactPath, expectedSize);
  if (exact) return exact;

  const candidateSizes = [...new Set([
    getStreamCacheProfile(session).blockBytes,
    getStreamCacheProfile(session).seekBlockBytes,
    2 * STREAM_CACHE_MB,
    8 * STREAM_CACHE_MB,
    STREAM_CACHE_SEEK_BLOCK_BYTES,
    STREAM_CACHE_LOW_BLOCK_BYTES,
    STREAM_CACHE_MID_BLOCK_BYTES,
    STREAM_CACHE_HIGH_BLOCK_BYTES
  ])].filter((candidateBytes) => candidateBytes > 0 && candidateBytes !== blockBytes);

  // A small seek block can be served from a warmed sequential block without a
  // duplicate network request.
  for (const candidateBytes of candidateSizes.filter((size) => size > blockBytes)) {
    const parentIndex = Math.floor(blockStart / candidateBytes);
    const parentStart = parentIndex * candidateBytes;
    const parentEnd = Math.min(fileSize, parentStart + candidateBytes);
    if (blockEnd > parentEnd) continue;
    const parentPath = getStreamCacheBlockPath(sessionId, session, parentIndex, candidateBytes);
    const parent = await readValidCachedBlock(parentPath, parentEnd - parentStart);
    if (parent) return parent.subarray(blockStart - parentStart, blockEnd - parentStart);
  }

  // Conversely, rebuild a sequential block when all of its smaller seek
  // blocks are already present from an earlier session.
  for (const candidateBytes of candidateSizes.filter((size) => size < blockBytes)) {
    if (blockStart % candidateBytes !== 0) continue;
    const chunks = [];
    let complete = true;
    for (let childStart = blockStart; childStart < blockEnd; childStart += candidateBytes) {
      const childIndex = Math.floor(childStart / candidateBytes);
      const childEnd = Math.min(fileSize, childStart + candidateBytes, blockEnd);
      const childPath = getStreamCacheBlockPath(sessionId, session, childIndex, candidateBytes);
      const child = await readValidCachedBlock(childPath, childEnd - childStart);
      if (!child) {
        complete = false;
        break;
      }
      chunks.push(child);
    }
    if (complete && chunks.length > 0) return Buffer.concat(chunks, expectedSize);
  }
  return null;
};

const createStreamAbortError = (message = "Stream cache request cancelled.") => {
  const error = new Error(message);
  error.name = "AbortError";
  return error;
};

const consumeStreamCacheTask = async (task, session, priority, signal) => {
  const consumerController = new AbortController();
  const consumerKey = `${task.key}:${randomUUID()}`;
  const consumer = {
    controller: consumerController,
    priority,
    sharedKey: task.key
  };
  const abortFromCaller = () => consumerController.abort();
  if (signal?.aborted) consumerController.abort();
  else signal?.addEventListener?.("abort", abortFromCaller, { once: true });
  task.consumers.add(consumerController);
  session.cacheTasks?.set(consumerKey, consumer);

  const aborted = new Promise((resolve, reject) => {
    if (consumerController.signal.aborted) reject(createStreamAbortError());
    else consumerController.signal.addEventListener(
      "abort",
      () => reject(createStreamAbortError()),
      { once: true }
    );
  });
  void aborted.catch(() => undefined);

  try {
    return await Promise.race([task.promise, aborted]);
  } finally {
    signal?.removeEventListener?.("abort", abortFromCaller);
    task.consumers.delete(consumerController);
    session.cacheTasks?.delete(consumerKey);
    // The network request is shared across sessions. One cancelled player must
    // not kill another player's identical block request; abort only after the
    // final consumer has gone away.
    if (!task.settled && task.consumers.size === 0 && !task.controller.signal.aborted) {
      task.controller.abort();
    }
  }
};

const fetchStreamCacheBlock = async (
  sessionId,
  session,
  blockIndex,
  fileSize,
  blockBytes = getStreamCacheProfile(session).blockBytes,
  { priority = "foreground", signal = null, onChunk = null } = {}
) => {
  const blockStart = blockIndex * blockBytes;
  if (blockStart >= fileSize) return Buffer.alloc(0);
  const blockEnd = Math.min(fileSize - 1, blockStart + blockBytes - 1);
  const expectedSize = blockEnd - blockStart + 1;
  const blockPath = getStreamCacheBlockPath(sessionId, session, blockIndex, blockBytes);
  const cached = await readCompatibleCachedBlock(
    sessionId,
    session,
    blockIndex,
    blockBytes,
    fileSize
  );
  if (cached) {
    session.stats.cacheHits += 1;
    return cached;
  }

  // Larger prebuffer/prefetch requests consume the same small shared blocks
  // as foreground seeks. Changing the adaptive profile cannot download the
  // same bytes again under a different block-size key.
  if (blockBytes > STREAM_CACHE_STORAGE_BLOCK_BYTES) {
    const parts = [];
    for (let offset = Math.floor(blockStart / STREAM_CACHE_STORAGE_BLOCK_BYTES) * STREAM_CACHE_STORAGE_BLOCK_BYTES;
      offset <= blockEnd; offset += STREAM_CACHE_STORAGE_BLOCK_BYTES) {
      if (signal?.aborted) throw createStreamAbortError();
      const part = await fetchStreamCacheBlock(sessionId, session,
        Math.floor(offset / STREAM_CACHE_STORAGE_BLOCK_BYTES), fileSize, STREAM_CACHE_STORAGE_BLOCK_BYTES,
        { priority, signal });
      parts.push(part.subarray(Math.max(0, blockStart - offset), Math.min(part.length, blockEnd - offset + 1)));
    }
    return Buffer.concat(parts, expectedSize);
  }

  const inflightKey = `${session.cacheIdentity || sessionId}:${blockBytes}:${blockIndex}`;
  const existingTask = streamCacheInflight.get(inflightKey);
  if (existingTask && !existingTask.controller.signal.aborted) {
    if (priority === "foreground") existingTask.priority = "foreground";
    return consumeStreamCacheTask(existingTask, session, priority, signal);
  }
  session.stats.cacheMisses += 1;

  const controller = new AbortController();
  const task = {
    key: inflightKey,
    promise: null,
    controller,
    priority,
    blockIndex,
    consumers: new Set(),
    settled: false
  };
  const operation = (async () => {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (controller.signal.aborted) {
        throw createStreamAbortError();
      }
      let response;
      const transferStartedAt = Date.now();
      try {
        response = await fetch(getStreamTransportUrl(session), {
          headers: {
            Range: `bytes=${blockStart}-${blockEnd}`,
            "Accept-Encoding": "identity"
          },
          redirect: "follow",
          signal: createUpstreamAbortSignal(controller.signal, UPSTREAM_RANGE_TIMEOUT_MS)
        });
      } catch (error) {
        if (controller.signal.aborted || error?.name === "AbortError") throw error;
        if (attempt === 0 && isLocalStreamSession(session) && isZurgMountedPath(session.url)) {
          const renewedUrl = await resolveZurgTransportUrl(session, { force: true });
          if (renewedUrl) continue;
        }
        session.stats.lastError = error?.message || "Cache block bağlantı hatası.";
        if (attempt === 0 && await refreshStreamSession(session, "cache-network-error")) continue;
        throw error;
      }

      const contentType = response.headers.get("content-type") || "";
      const validMedia = (response.ok || response.status === 206) && !/text\/|html|json|xml/i.test(contentType);
      if (!validMedia) {
        const body = await response.text().catch(() => "");
        session.stats.lastStatus = response.status;
        session.stats.lastError = normalizeStreamProxyError(body, contentType).message;
        if (attempt === 0 && isLocalStreamSession(session) && isZurgMountedPath(session.url)) {
          const renewedUrl = await resolveZurgTransportUrl(session, { force: true });
          if (renewedUrl) continue;
        }
        if (
          attempt === 0
          && (REFRESHABLE_STREAM_STATUSES.has(response.status) || /expired|invalid|unavailable|forbidden|denied/i.test(body))
          && await refreshStreamSession(session, `cache-upstream-${response.status}`)
        ) continue;
        throw new Error(session.stats.lastError || `Cache block HTTP ${response.status}`);
      }

      await validateUpstreamByteRange(response, blockStart, blockEnd, fileSize);
      const chunks = [];
      let receivedBytes = 0;
      for await (const value of response.body) {
        const chunk = Buffer.from(value);
        if (receivedBytes + chunk.length > expectedSize) {
          throw new Error("Kaynak sunucu istenenden fazla video verisi gönderdi.");
        }
        chunks.push(chunk);
        if (!signal?.aborted) onChunk?.(chunk, blockStart + receivedBytes);
        receivedBytes += chunk.length;
      }
      const buffer = Buffer.concat(chunks, receivedBytes);
      recordNetworkTransfer(session, buffer.length, Date.now() - transferStartedAt);
      if (buffer.length !== expectedSize) {
        throw new Error(`Cache block boyutu uyusmadi: ${buffer.length}/${expectedSize}`);
      }

      await fs.promises.mkdir(path.dirname(blockPath), { recursive: true });
      const tempPath = `${blockPath}.${process.pid}.${Date.now()}.tmp`;
      await fs.promises.writeFile(tempPath, buffer);
      await fs.promises.rename(tempPath, blockPath).catch(async () => {
        await fs.promises.unlink(tempPath).catch(() => undefined);
      });
      if (isLocalStreamSession(session) && isZurgMountedPath(session.url)) {
        session.stats.directZurgRanges += 1;
      }
      return buffer;
    }
    throw new Error("Cache block indirilemedi.");
  })().finally(() => {
    task.settled = true;
    if (streamCacheInflight.get(inflightKey) === task) {
      streamCacheInflight.delete(inflightKey);
    }
  });

  task.promise = operation;
  streamCacheInflight.set(inflightKey, task);
  return consumeStreamCacheTask(task, session, priority, signal);
};

const waitForMediaPrefetchOpportunity = async (generation) => {
  while (generation === mediaPrefetchGeneration) {
    const quietForMs = Date.now() - lastForegroundStreamAt;
    if (
      activeForegroundStreamRequests === 0
      && quietForMs >= MEDIA_PREFETCH_FOREGROUND_COOLDOWN_MS
    ) return true;
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, 250);
      timer.unref?.();
    });
  }
  return false;
};

const prefetchStreamCachePlan = async (
  sessionId,
  session,
  plan,
  generation,
  onProgress = null
) => {
  const fileSize = Number(session?.metadata?.filesize || 0) || 0;
  if (!(fileSize > 0) || !Array.isArray(plan?.blockIndexes)) return;
  let completedBytes = 0;
  let networkBytes = 0;
  const startedAt = Date.now();

  for (const blockIndex of plan.blockIndexes) {
    let completed = false;
    while (!completed && generation === mediaPrefetchGeneration) {
      if (!await waitForMediaPrefetchOpportunity(generation)) return;
      const controller = new AbortController();
      activeMediaPrefetchController = controller;
      const beforeNetworkBytes = Number(session.stats.networkBytesFetched || 0);
      try {
        const block = await fetchStreamCacheBlock(
          sessionId,
          session,
          blockIndex,
          fileSize,
          plan.blockBytes,
          { priority: "background", signal: controller.signal }
        );
        const fetchedBytes = Math.max(
          0,
          Number(session.stats.networkBytesFetched || 0) - beforeNetworkBytes
        );
        networkBytes += fetchedBytes;
        completedBytes += block.length;
        onProgress?.(completedBytes);
        completed = true;
      } catch (error) {
        if (generation !== mediaPrefetchGeneration) return;
        if (error?.name !== "AbortError") throw error;
      } finally {
        if (activeMediaPrefetchController === controller) activeMediaPrefetchController = null;
      }

      if (completed && networkBytes > 0) {
        const expectedElapsedMs = networkBytes * 8 * 1000 / (MEDIA_PREFETCH_MBPS * 1_000_000);
        const remainingMs = expectedElapsedMs - (Date.now() - startedAt);
        if (remainingMs > 0) {
          await new Promise((resolve) => {
            const timer = setTimeout(resolve, Math.min(1000, remainingMs));
            timer.unref?.();
          });
        }
      }
    }
    if (generation !== mediaPrefetchGeneration) return;
  }
};

const beginForegroundStreamRequest = () => {
  activeForegroundStreamRequests += 1;
  lastForegroundStreamAt = Date.now();
  activeMediaPrefetchController?.abort();
  // Thumbnail/storyboard FFmpeg reads are disposable background work. Abort
  // them immediately so a real play/seek request owns the RD connection.
  for (const controller of activeStoryboardControllers) controller.abort();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    activeForegroundStreamRequests = Math.max(0, activeForegroundStreamRequests - 1);
    lastForegroundStreamAt = Date.now();
  };
};

const prefetchStreamCacheBlocks = (sessionId, session, firstBlockIndex, fileSize) => {
  const profile = getStreamCacheProfile(session);
  for (let offset = 0; offset < profile.backgroundBlocks; offset += 1) {
    const blockIndex = firstBlockIndex + offset;
    if (blockIndex * profile.blockBytes >= fileSize) break;
    void fetchStreamCacheBlock(
      sessionId,
      session,
      blockIndex,
      fileSize,
      profile.blockBytes,
      { priority: "background" }
    ).catch(() => undefined);
  }
};

const warmStreamCache = async (sessionId, session, { startSeconds = 0, targetSeconds = 10 } = {}) => {
  const fileSize = Number(session?.metadata?.filesize || 0) || 0;
  if (!(fileSize > 0)) throw new Error("Ön buffer için kaynak dosya boyutu bilinmiyor.");

  let media = mediaInfoCache.get(session.url) || null;
  if (!media?.video) media = await probeSessionMediaInfo(session);
  const durationSeconds = Number(media?.format?.durationSeconds || session.metadata?.durationSeconds || 0) || 0;
  const bitRate = Number(media?.video?.bitRate || media?.format?.bitRate || session.metadata?.videoBitRate || 0) || 0;
  if (bitRate > 0) {
    session.metadata.videoBitRate = bitRate;
    updateStreamCacheProfile(session, bitRate);
  }
  const profile = getStreamCacheProfile(session);
  const safeStartSeconds = Math.max(0, Number(startSeconds || 0) || 0);
  const safeTargetSeconds = Math.max(4, Math.min(Number(targetSeconds || 10) || 10, 90));
  const estimatedStartByte = durationSeconds > 0
    ? Math.floor(Math.min(safeStartSeconds / durationSeconds, 0.999999) * fileSize)
    : Math.floor((bitRate / 8) * safeStartSeconds);
  const estimatedTargetBytes = bitRate > 0
    ? Math.ceil((bitRate / 8) * safeTargetSeconds * 1.18)
    : profile.blockBytes * Math.max(3, Math.ceil(safeTargetSeconds / 4));
  const targetBytes = Math.max(
    profile.blockBytes,
    Math.min(estimatedTargetBytes, STREAM_CACHE_PREFETCH_MAX_BYTES, fileSize - estimatedStartByte)
  );
  const firstBlock = Math.floor(Math.max(0, estimatedStartByte) / profile.blockBytes);
  const blockCount = Math.max(1, Math.ceil(targetBytes / profile.blockBytes));
  const blockIndexes = Array.from({ length: blockCount }, (_, index) => firstBlock + index)
    .filter((blockIndex) => blockIndex * profile.blockBytes < fileSize);

  let cursor = 0;
  const beforeNetworkBytes = session.stats.networkBytesFetched;
  const startedAt = Date.now();
  const worker = async () => {
    while (cursor < blockIndexes.length) {
      const index = cursor;
      cursor += 1;
      await fetchStreamCacheBlock(sessionId, session, blockIndexes[index], fileSize, profile.blockBytes);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(STREAM_CACHE_PREFETCH_CONCURRENCY, blockIndexes.length) }, () => worker())
  );

  const elapsedMs = Math.max(1, Date.now() - startedAt);
  const downloadedBytes = Math.max(0, session.stats.networkBytesFetched - beforeNetworkBytes);
  const aggregateNetworkMbps = downloadedBytes > 0
    ? (downloadedBytes * 8 * 1000) / elapsedMs / 1_000_000
    : session.stats.averageNetworkMbps;
  if (aggregateNetworkMbps > 0) {
    session.stats.lastPrefetchMbps = aggregateNetworkMbps;
    session.stats.averageNetworkMbps = session.stats.averageNetworkMbps > 0
      ? session.stats.averageNetworkMbps * 0.35 + aggregateNetworkMbps * 0.65
      : aggregateNetworkMbps;
  }
  session.stats.prefetchCount += 1;
  session.stats.prefetchBytes += targetBytes;
  session.stats.lastPrefetchAt = Date.now();
  session.stats.lastPrefetchSeconds = safeTargetSeconds;

  return {
    ok: true,
    startSeconds: safeStartSeconds,
    targetSeconds: safeTargetSeconds,
    targetBytes,
    downloadedBytes,
    elapsedMs,
    profile,
    aggregateNetworkMbps,
    averageNetworkMbps: session.stats.averageNetworkMbps
  };
};

const streamRequestClientKey = (req) => `${String(req.socket?.remoteAddress || "unknown")}:${String(req.headers["user-agent"] || "unknown").slice(0, 160)}`;

const serveStreamFromBlockCache = async (sessionId, session, req, res) => {
  const fileSize = Number(session?.metadata?.filesize || 0) || 0;
  const parsedRange = parseHttpByteRange(req.headers.range, fileSize);
  if (!parsedRange) return false;

  const profile = getStreamCacheProfile(session);
  const isBackgroundRequest = String(req.query?.priority || "").toLowerCase() === "background"
    || String(req.headers["x-sali-stream-priority"] || "").toLowerCase() === "background";
  const requestPriority = isBackgroundRequest ? "background" : "foreground";
  const clientKey = streamRequestClientKey(req);
  if (!(session.cacheLastResponseEnds instanceof Map)) session.cacheLastResponseEnds = new Map();
  const previousResponseEnd = Number(session.cacheLastResponseEnds.get(clientKey) ?? -1);
  const sequentialTolerance = STREAM_CACHE_STORAGE_BLOCK_BYTES;
  const isSequentialRange = previousResponseEnd >= 0
    && Math.abs(parsedRange.start - (previousResponseEnd + 1)) <= sequentialTolerance;
  const isSeekJump = (previousResponseEnd >= 0 && !isSequentialRange)
    || (previousResponseEnd < 0 && parsedRange.start > STREAM_CACHE_LEAD_BYTES);
  const requestBlockBytes = STREAM_CACHE_STORAGE_BLOCK_BYTES;
  const requestResponseBytes = isSeekJump ? STREAM_CACHE_SEEK_RESPONSE_BYTES : STREAM_CACHE_RESPONSE_MAX_BYTES;
  const requestConcurrency = isSeekJump ? profile.seekConcurrency : profile.foregroundConcurrency;
  const responseEnd = Math.min(
    parsedRange.end,
    parsedRange.start + requestResponseBytes - 1
  );
  const firstBlock = Math.floor(parsedRange.start / requestBlockBytes);
  const lastBlock = Math.floor(responseEnd / requestBlockBytes);
  const leadEnd = Math.min(responseEnd, (firstBlock + 1) * requestBlockBytes - 1);
  const blockIndexes = Array.from({ length: lastBlock - firstBlock + 1 }, (_, index) => firstBlock + index);
  session.stats.rangeHistory.push({
    at: Date.now(),
    start: parsedRange.start,
    end: responseEnd,
    firstBlock,
    lastBlock,
    leadEnd,
    isSeekJump
  });
  if (session.stats.rangeHistory.length > 24) session.stats.rangeHistory.shift();
  if (!isBackgroundRequest) {
    session.cacheLastResponseEnds.delete(clientKey);
    session.cacheLastResponseEnds.set(clientKey, responseEnd);
    if (session.cacheLastResponseEnds.size > 32) {
      session.cacheLastResponseEnds.delete(session.cacheLastResponseEnds.keys().next().value);
    }
    session.cacheLastRangeAt = Date.now();
  }
  const requestedKeys = new Set(blockIndexes.map((blockIndex) => (
    `${session.cacheIdentity || sessionId}:${requestBlockBytes}:${blockIndex}`
  )));
  if (!isBackgroundRequest) {
    cancelStreamCacheTasks(session, { backgroundOnly: true, keepKeys: requestedKeys });
  }

  const requestController = new AbortController();
  const activeRequestKey = randomUUID();
  if (!isBackgroundRequest) {
    if (!(session.activeRangeRequests instanceof Map)) session.activeRangeRequests = new Map();
    if (isSeekJump) {
      // A new distant range is a committed seek. Do not let the abandoned
      // response keep filling RD/rclone while the player waits at the target.
      for (const activeRequest of session.activeRangeRequests.values()) {
        if (activeRequest.clientKey === clientKey && !activeRequest.controller.signal.aborted) {
          activeRequest.controller.abort();
        }
      }
    }
    session.activeRangeRequests.set(activeRequestKey, {
      controller: requestController,
      clientKey,
      start: parsedRange.start,
      end: responseEnd
    });
  }
  let responseFinished = false;
  const cancelRequest = () => {
    if (!responseFinished && !requestController.signal.aborted) requestController.abort();
  };
  req.once("aborted", cancelRequest);
  res.once("close", cancelRequest);

  const pendingBlocks = new Map();
  let fetchCursor = 1;
  const fillWindow = (reservedSlots = 0) => {
    while (pendingBlocks.size + reservedSlots < requestConcurrency && fetchCursor < blockIndexes.length
      && !requestController.signal.aborted) {
      const index = fetchCursor++;
      const promise = fetchStreamCacheBlock(sessionId, session, blockIndexes[index], fileSize, requestBlockBytes,
        { priority: requestPriority, signal: requestController.signal });
      void promise.catch(() => undefined);
      pendingBlocks.set(index, promise);
    }
  };

  session.stats.requests += 1;
  if (!isBackgroundRequest) session.stats.foregroundRanges += 1;
  session.stats.lastRequestAt = Date.now();
  session.stats.lastStatus = 206;
  session.stats.lastRange = String(req.headers.range || "");
  session.stats.lastError = "";

  res.status(206);
  res.setHeader("Accept-Ranges", "bytes");
  res.setHeader("Content-Range", `bytes ${parsedRange.start}-${responseEnd}/${fileSize}`);
  res.setHeader("Content-Length", responseEnd - parsedRange.start + 1);
  res.setHeader("Content-Type", session.metadata?.mimeType || getVideoMimeType(session.metadata?.filename || "video.mp4"));
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Sali-Video-Mode", "direct-copy");
  res.setHeader("X-Sali-Stream-Cache", "shared-blocks-v5");
  res.setHeader("X-Sali-Cache-Block-MB", String(Math.round(requestBlockBytes / STREAM_CACHE_MB)));
  res.setHeader("X-Sali-Seek-Priority", isSeekJump ? "1" : "0");
  res.setHeader("X-Sali-Request-Priority", requestPriority);
  res.setHeader("X-Sali-Cache-Streams", String(Math.min(requestConcurrency, Math.max(1, blockIndexes.length))));
  res.setHeader("X-Sali-Network-Mbps", session.stats.averageNetworkMbps.toFixed(2));

  let bytesWritten = 0;
  const waitForDrain = () => new Promise((resolve) => {
    if (res.destroyed || res.writableEnded || !res.writableNeedDrain) return resolve();
    const finish = () => {
      res.off("drain", finish);
      res.off("close", finish);
      resolve();
    };
    res.once("drain", finish);
    res.once("close", finish);
  });
  const releaseForegroundStream = isBackgroundRequest
    ? () => undefined
    : beginForegroundStreamRequest();
  try {
    const writeBlock = async (block, blockIndex) => {
      if (requestController.signal.aborted || res.destroyed) throw createStreamAbortError();
      const blockStart = blockIndex * requestBlockBytes;
      const body = block.subarray(Math.max(parsedRange.start, blockStart) - blockStart,
        Math.min(responseEnd + 1, blockStart + block.length) - blockStart);
      bytesWritten += body.length;
      if (!res.write(body)) await waitForDrain();
    };
    // Stream the first validated block immediately, while retaining its bytes
    // for the same disk cache used by every later block. At most 2 MiB can be
    // queued here; subsequent blocks obey downstream backpressure.
    const firstPromise = fetchStreamCacheBlock(sessionId, session, firstBlock, fileSize, requestBlockBytes, {
      priority: requestPriority, signal: requestController.signal,
      onChunk: (chunk, offset) => {
        if (requestController.signal.aborted || res.destroyed) return;
        const from = Math.max(parsedRange.start, offset);
        const to = Math.min(responseEnd + 1, offset + chunk.length);
        if (to <= from) return;
        const body = chunk.subarray(from - offset, to - offset);
        bytesWritten += body.length;
        res.write(body);
      }
    });
    // Foreground delivery must not serialize every response behind its first
    // block. Reserve that block's slot while the bounded lookahead starts.
    if (!isBackgroundRequest) fillWindow(1);
    const first = await firstPromise;
    // Cache hits and requests already shared with another client return a
    // complete block instead of invoking this request's streaming callback.
    if (bytesWritten === 0) await writeBlock(first, firstBlock);
    else await waitForDrain();
    fillWindow();
    for (let index = 1; index < blockIndexes.length; index += 1) {
      if (requestController.signal.aborted || res.destroyed) throw createStreamAbortError();
      const block = await pendingBlocks.get(index);
      pendingBlocks.delete(index);
      await writeBlock(block, blockIndexes[index]);
      fillWindow();
    }
    if (!res.destroyed && !requestController.signal.aborted) {
      responseFinished = true;
      session.stats.bytesServed += bytesWritten;
      res.end();
    }
  } finally {
    const cancelledByPlayer = requestController.signal.aborted;
    if (!responseFinished) requestController.abort();
    if (cancelledByPlayer && !res.destroyed && !res.writableEnded) res.destroy();
    req.off("aborted", cancelRequest);
    res.off("close", cancelRequest);
    session.activeRangeRequests?.delete(activeRequestKey);
    releaseForegroundStream();
  }

  if (responseFinished && !isBackgroundRequest && responseEnd - parsedRange.start + 1 > STREAM_CACHE_LEAD_BYTES) {
    const nextBaseBlock = Math.floor((responseEnd + 1) / profile.blockBytes);
    prefetchStreamCacheBlocks(sessionId, session, nextBaseBlock, fileSize);
  }
  return true;
};

const cleanupStreamCache = async () => {
  try {
    if (!fs.existsSync(STREAM_CACHE_PATH)) return;
    const now = Date.now();
    const protectedIdentities = new Set(
      [...streamSessions.values()]
        .filter((session) => now - Number(session?.lastAccessAt || 0) <= STREAM_CACHE_ACTIVE_PIN_MS)
        .map((session) => String(session?.cacheIdentity || "").replace(/[^a-zA-Z0-9_-]/g, "_"))
        .filter(Boolean)
    );
    const files = [];
    const directories = await fs.promises.readdir(STREAM_CACHE_PATH, { withFileTypes: true });
    for (const directory of directories) {
      if (!directory.isDirectory()) continue;
      const directoryPath = path.join(STREAM_CACHE_PATH, directory.name);
      const entries = await fs.promises.readdir(directoryPath, { withFileTypes: true }).catch(() => []);
      for (const entry of entries) {
        if (!entry.isFile() || !entry.name.endsWith(".bin")) continue;
        const filePath = path.join(directoryPath, entry.name);
        const stat = await fs.promises.stat(filePath).catch(() => null);
        if (stat) files.push({
          filePath,
          identity: directory.name,
          size: stat.size,
          mtimeMs: stat.mtimeMs
        });
      }
    }

    let totalSize = files.reduce((sum, file) => sum + file.size, 0);
    let freeBytes = readCacheDiskFreeBytes();
    const ordered = files.sort((a, b) => a.mtimeMs - b.mtimeMs);
    for (const file of ordered) {
      const expired = STREAM_CACHE_MAX_AGE_MS > 0 && now - file.mtimeMs > STREAM_CACHE_MAX_AGE_MS;
      const overCapacity = totalSize > STREAM_CACHE_MAX_BYTES;
      const lowFreeSpace = freeBytes < CACHE_MIN_FREE_BYTES;
      if (!expired && !overCapacity && !lowFreeSpace) continue;
      if (protectedIdentities.has(file.identity)) continue;
      try {
        await fs.promises.unlink(file.filePath);
        // Only account bytes that were actually removed. Counting a failed
        // unlink made the sweeper believe both its cap and free-space reserve
        // were healthy while the disk was still full.
        totalSize = Math.max(0, totalSize - file.size);
        freeBytes += file.size;
      } catch (error) {
        console.warn("Stream cache file could not be evicted:", file.filePath, error?.message || error);
      }
    }
  } catch (error) {
    console.warn("Stream cache cleanup failed:", error?.message || error);
  }
};

setInterval(() => void cleanupStreamCache(), 30 * 60 * 1000).unref?.();
void cleanupStreamCache();

const cleanupAudioRemuxCache = async () => {
  try {
    if (!fs.existsSync(AUDIO_REMUX_CACHE_PATH)) return;
    const entries = await fs.promises.readdir(AUDIO_REMUX_CACHE_PATH, { withFileTypes: true });
    const now = Date.now();

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const directoryPath = path.join(AUDIO_REMUX_CACHE_PATH, entry.name);
      const stat = await fs.promises.stat(directoryPath).catch(() => null);
      if (!stat || now - stat.mtimeMs <= AUDIO_REMUX_MAX_AGE_MS) continue;
      await fs.promises.rm(directoryPath, { recursive: true, force: true }).catch(() => undefined);
    }
  } catch (error) {
    console.warn("Audio remux cache cleanup failed:", error?.message || error);
  }
};

setInterval(() => void cleanupAudioRemuxCache(), 30 * 60 * 1000).unref?.();
void cleanupAudioRemuxCache();

const stopSegmentPlaybackSession = async (playbackId, reason = "stopped") => {
  const playback = segmentPlaybackSessions.get(playbackId);
  if (!playback) return false;
  segmentPlaybackSessions.delete(playbackId);
  playback.stopped = true;
  playback.reason = reason;
  playback.releaseForeground?.();
  playback.releaseForeground = null;
  if (playback.ffmpeg && playback.ffmpeg.exitCode === null && !playback.ffmpeg.killed) {
    terminateChildProcessTree(playback.ffmpeg);
  }
  const streamSession = streamSessions.get(playback.sessionId);
  if (streamSession?.stats?.segmentPlaybackId === playbackId) {
    streamSession.stats.segmentPlaybackActive = false;
    streamSession.stats.segmentPlaybackReason = reason;
  }
  await fs.promises.rm(playback.directory, { recursive: true, force: true }).catch(() => undefined);
  return true;
};

const stopSegmentPlaybackSessionsForStream = async (sessionId, reason = "replaced") => {
  const playbackIds = [...segmentPlaybackSessions.entries()]
    .filter(([, playback]) => playback.sessionId === sessionId)
    .map(([playbackId]) => playbackId);

  if (playbackIds.length === 0) return 0;
  await Promise.all(playbackIds.map((playbackId) => stopSegmentPlaybackSession(playbackId, reason)));
  return playbackIds.length;
};

// Boşta kalan oturum bekçisi: oynatıcı segment istemeyi bıraktıysa (sekme
// terk edildi, beacon ulaşmadı, uzun pause) FFmpeg ~2 dakikada sonlandırılır.
// Zombi oturumun 68 Mbps'lik hattı 45 dk emmesinin ilacı — aktif oynatma
// birkaç saniyede bir segment istediği için asla boşta sayılmaz.
const SEGMENT_PLAYBACK_IDLE_MS = Math.max(60, Number(process.env.SEGMENT_PLAYBACK_IDLE_SECONDS || 120) || 120) * 1000;
const stopIdleSegmentPlaybackSessions = async () => {
  const now = Date.now();
  for (const [playbackId, playback] of segmentPlaybackSessions.entries()) {
    const lastTouch = Math.max(Number(playback.lastAccessAt || 0), Number(playback.createdAt || 0));
    if (now - lastTouch <= SEGMENT_PLAYBACK_IDLE_MS) continue;
    await stopSegmentPlaybackSession(playbackId, "idle-no-consumer");
  }
};
setInterval(() => void stopIdleSegmentPlaybackSessions(), 30_000).unref?.();

const cleanupSegmentPlaybackCache = async () => {
  const now = Date.now();
  for (const [playbackId, playback] of segmentPlaybackSessions.entries()) {
    if (now - Number(playback.lastAccessAt || playback.createdAt || now) <= SEGMENT_PLAYBACK_MAX_AGE_MS) continue;
    await stopSegmentPlaybackSession(playbackId, "expired");
  }

  try {
    if (!fs.existsSync(SEGMENT_PLAYBACK_CACHE_PATH)) return;
    const entries = await fs.promises.readdir(SEGMENT_PLAYBACK_CACHE_PATH, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const directoryPath = path.join(SEGMENT_PLAYBACK_CACHE_PATH, entry.name);
      const stat = await fs.promises.stat(directoryPath).catch(() => null);
      if (!stat || now - stat.mtimeMs <= SEGMENT_PLAYBACK_MAX_AGE_MS) continue;
      await fs.promises.rm(directoryPath, { recursive: true, force: true }).catch(() => undefined);
    }
  } catch (error) {
    console.warn("Segment playback cache cleanup failed:", error?.message || error);
  }
};

setInterval(() => void cleanupSegmentPlaybackCache(), 10 * 60 * 1000).unref?.();
void cleanupSegmentPlaybackCache();

app.post("/api/real-debrid/search", requirePairedDevice, async (req, res) => {
  try {
    const token = getBearerToken(req.body?.token);
    const mediaKey = String(req.body?.mediaKey || "").trim();
    const title = String(req.body?.title || "").trim();
    const originalTitle = String(req.body?.originalTitle || "").trim();
    const year = Number(req.body?.year || 0) || undefined;
    const seasonNumber = req.body?.debridProvider === "alldebrid" && Number(req.body?.seasonNumber) === 0
      && req.body?.seasonNumber !== undefined && req.body?.seasonNumber !== null && req.body?.seasonNumber !== ""
      ? 0 : Number(req.body?.seasonNumber || 0) || undefined;
    const episodeNumber = Number(req.body?.episodeNumber || 0) || undefined;

    if (!title) {
      res.status(400).json({ error: "Aranacak film/dizi basligi bos olamaz." });
      return;
    }

    if (req.body?.includeAddons === true && addonRegistry?.list().some(addon => addon.enabled)) {
      const controller = new AbortController();
      const abort = () => { if (!res.writableEnded) controller.abort(); };
      req.once("aborted", abort);
      res.once("close", abort);
      try {
        const result = await searchSourceCenter(req.body, token, controller.signal);
        if (!controller.signal.aborted && !res.destroyed) res.json(result);
      } finally {
        req.removeListener("aborted", abort);
        res.removeListener("close", abort);
      }
      return;
    }

    const bindingQuery = { mediaKey, title, originalTitle, year };
    const bindings = getSourceBindings(bindingQuery);
    const personalSources = personalMediaLibrary.sources(req.body);
    // Embedded sources still need persisted choices, without a cloud/drive lookup.
    if (req.body?.listSavedSources === true && (personalSources.length > 0 || req.body?.savedSourcesOnly === true)) {
      const savedSources = [...personalSources.map(entry => personalSourceSuggestion(entry, req.body)),
        ...bindings.map(binding => sourceBindingSuggestion(binding, req.body))];
      return res.json({ savedSource: true, savedSources, savedSourceCount: savedSources.length });
    }
    if (personalSources.length > 0) {
      for (const entry of personalSources) {
        try { return res.json({ ...await createPersonalMediaPayload(entry.id, req.body), localSource: true }); }
        catch { /* A disconnected personal drive must not block other sources. */ }
      }
    }
    // Saved AD torrent ids and per-file links must never enter RD cloud helpers.
    const binding = bindings.find(item => (item.debridProvider === "alldebrid") === (req.body?.debridProvider === "alldebrid")) || null;
    const sourceQuery = {
      title,
      originalTitle,
      year,
      seasonNumber,
      episodeNumber,
      type: req.body?.type,
      tmdbId: req.body?.tmdbId,
      mediaKey,
      sourceFilename: binding?.sourceFilename || ""
    };

    // A remembered magnet must remain an editable choice even when Zurg also
    // exposes its resolved file as a local drive. Source Center explicitly
    // asks for saved sources first; only continue to local autoplay when the
    // user has no remembered source for this title/episode.
    if (req.body?.listSavedSources === true && bindings.length > 0) {
      const savedSources = bindings.map(binding => sourceBindingSuggestion(binding, req.body));
      res.json({
        savedSource: true,
        savedSources,
        savedSourceCount: savedSources.length
      });
      return;
    }

    let localPayload = null;
    try {
      localPayload = await resolveLocalLibraryMedia(sourceQuery);
    } catch (error) {
      // A disconnected optional library drive must never block an otherwise
      // valid Real-Debrid source. This used to abort the request before the
      // remembered Friends magnet was even checked.
      console.warn("Local library lookup skipped:", error?.message || error);
    }
    if (localPayload) {
      res.json({ ...localPayload, localSource: true });
      void scheduleNextEpisodePrefetch(sourceQuery, localPayload.nativeSessionId).catch((error) => {
        setMediaPrefetchState({
          status: "error",
          error: error instanceof Error ? error.message : String(error)
        });
      });
      return;
    }

    if (req.body?.debridProvider === "alldebrid") {
      const adToken = getAllDebridToken(req.body?.allDebridToken);
      if (binding?.link && adToken) {
        const controller = new AbortController();
        const abort = () => { if (!res.writableEnded) controller.abort(); };
        req.once("aborted", abort); res.once("close", abort);
        try {
          const payload = await resolveAllDebridSource({ link: binding.link, password: binding.password, token: adToken,
            seasonNumber, episodeNumber, sourceContext: req.body, sourceFilename: binding.sourceFilename,
            matchSource: "saved", signal: controller.signal });
          if (!controller.signal.aborted && !res.destroyed) return res.json({ ...payload, savedSource: true,
            savedSources: [{ ...payload, savedSource: true, savedSourceId: sourceBindingId(binding), debridProvider: "alldebrid" },
              ...bindings.filter(item => sourceBindingId(item) !== sourceBindingId(binding)).map(item => sourceBindingSuggestion(item, req.body))],
            savedSourceCount: bindings.length });
          return;
        } catch (error) {
          if (controller.signal.aborted) return;
          return res.status(error.status || 502).json({ error: error.message || "AllDebrid kaynağı açılamadı.",
            suggestions: bindings.map(item => sourceBindingSuggestion(item, req.body)) });
        } finally {
          req.removeListener("aborted", abort); res.removeListener("close", abort);
        }
      }
      if (binding?.link && !adToken) return res.status(401).json({ error: "AllDebrid token gerekli. AllDebrid alanına API anahtarını ekle." });
      const suggestions = [...bindings.map(item => sourceBindingSuggestion(item, req.body)),
        ...await getLocalLibrarySuggestions(sourceQuery).catch(() => []), ...await getProviderSuggestions(sourceQuery)];
      return res.status(404).json({ error: "AllDebrid için kayıtlı kaynak bulunamadı. Link veya magnet yapıştır.", suggestions });
    }

    if (!token) {
      res.status(401).json({
        error: "REAL_DEBRID_TOKEN yok. .env.local icine ekle veya istekle token gonder."
      });
      return;
    }

    if (binding?.torrentId) {
      const preparation = await getTorrentPreparationState(binding.torrentId, token, sourceQuery);
      if (preparation) {
        res.status(202).json(preparation);
        return;
      }
    }

    if (binding?.link) {
      try {
        const savedLinkCandidate = !binding.torrentId && binding.torrentLink
          ? await resolveRealDebridSource({
              link: binding.torrentLink,
              token,
              seasonNumber,
              episodeNumber,
              sourceContext: req.body,
              matchSource: "saved-torrent-link",
              // A torrent's per-file link can still resolve to an already
              // expired download URL. Keep the fast saved-link lookup, but
              // refresh failures through the torrent file tree so the relay
              // can obtain a genuinely new episode URL instead of repeating
              // the same dead link.
              refreshOverride: binding.torrentId ? {
                kind: "torrent",
                torrentId: binding.torrentId,
                token,
                seasonNumber,
                episodeNumber
              } : null
            }).catch(() => null)
          : null;
        const savedPayloadFromLink = savedLinkCandidate && (
          !seasonNumber
          || !episodeNumber
          || (
            hasEpisodePattern(savedLinkCandidate.filename || "", sourceQuery)
            && !sourceEpisodeConflict(savedLinkCandidate.filename || "", sourceQuery)
          )
        )
          ? savedLinkCandidate
          : null;
        // Paket kaynağında kayıtlı doğrudan link çoğunlukla yalnızca en son
        // açılan bölüme aittir. Bölüm uyuşmuyorsa aynı torrentin dosya ağacından
        // istenen bölümü dene; onu da bulamazsa aşağıda asıl magnete geri dön.
        const savedTorrentCandidate = binding.torrentId
          ? await createTorrentPayload({
              item: { id: binding.torrentId },
              name: binding.title || title,
              score: 1
            }, token, sourceQuery).catch(() => null)
          : null;
        const savedPayloadFromTorrent = savedTorrentCandidate && (
          !seasonNumber
          || !episodeNumber
          || (
            hasEpisodePattern(savedTorrentCandidate.filename || "", sourceQuery)
            && !sourceEpisodeConflict(savedTorrentCandidate.filename || "", sourceQuery)
          )
        )
          ? savedTorrentCandidate
          : null;
        const savedPayload = savedPayloadFromTorrent || savedPayloadFromLink || await resolveRealDebridSource({
            link: binding.link,
            password: binding.password,
            token,
            seasonNumber,
            episodeNumber,
            sourceContext: req.body,
            matchSource: binding.torrentId ? "saved-torrent-recovery" : "saved"
          });

        const savedFilename = savedPayload.filename || "";
        const savedEpisodeMatch = Boolean(
          seasonNumber
          && episodeNumber
          && hasEpisodePattern(savedFilename, sourceQuery)
          && !sourceEpisodeConflict(savedFilename, sourceQuery)
        );
        if (savedEpisodeMatch || isLikelyCorrectSource(sourceQuery, savedFilename)) {
          if (savedPayload.torrentId && savedPayload.torrentId !== binding.torrentId) {
            rememberSourceBinding({
              ...binding,
              mediaKey,
              title,
              originalTitle,
              year,
              type: req.body?.type,
              torrentId: savedPayload.torrentId,
              torrentLink: savedPayload.torrentLink || binding.torrentLink,
              sourceFilename: savedPayload.filename || binding.sourceFilename
            });
          } else if (
            (savedPayload.torrentLink && savedPayload.torrentLink !== binding.torrentLink)
            || (savedPayload.filename && savedPayload.filename !== binding.sourceFilename)
          ) {
            rememberSourceBinding({
              ...binding,
              mediaKey,
              title,
              originalTitle,
              year,
              type: req.body?.type,
              torrentLink: savedPayload.torrentLink || binding.torrentLink,
              sourceFilename: savedPayload.filename || binding.sourceFilename
            });
          }
          // A remembered source is an explicit user choice. Scanning the
          // entire RD cloud again merely because it is a 4K remux used to add
          // minutes before the already-approved source appeared.
          const activeBindingId = sourceBindingId(binding);
          const savedSources = [
            {
              ...savedPayload,
              savedSource: true,
              savedSourceId: activeBindingId,
              savedAt: binding.updatedAt || binding.createdAt || ""
            },
            ...bindings
              .filter((candidate) => sourceBindingId(candidate) !== activeBindingId)
              .map(candidate => sourceBindingSuggestion(candidate, req.body))
          ];
          res.json({
            ...savedPayload,
            savedSource: true,
            savedSources,
            savedSourceCount: savedSources.length,
            savedHeavySource: Boolean(savedPayload.sourceProfile?.isHeavy)
          });
          return;
        } else {
          forgetSourceBinding(bindingQuery, binding);
          console.warn("Stale Real-Debrid source binding removed:", {
            title,
            originalTitle,
            year,
            wrongFilename: savedPayload.filename || ""
          });
        }
      } catch {
        // Fall back to cloud search if a saved source expires or is removed.
      }
    }

    let payload = await resolveCloudMedia({ title, originalTitle, year, seasonNumber, episodeNumber, token });

    if (payload && !isLikelyCorrectSource(sourceQuery, payload.filename || "")) {
      console.warn("Rejected weak Real-Debrid auto match:", {
        title,
        originalTitle,
        year,
        wrongFilename: payload.filename || "",
        matchScore: payload.matchScore || 0,
        matchSource: payload.matchSource || ""
      });
      payload = null;
    }

    if (!payload) {
      const localSuggestions = await getLocalLibrarySuggestions(sourceQuery).catch(() => []);
      const cloudSuggestions = await getCloudSuggestions({ title, originalTitle, year, seasonNumber, episodeNumber, token });
      const providerSuggestions = await getProviderSuggestions(sourceQuery);
      const suggestions = [...localSuggestions, ...cloudSuggestions, ...providerSuggestions]
        .sort(compareSourcePreference)
        .slice(0, 8);
      const prowlarrDiagnostics = suggestions.length > 0 ? null : await getProwlarrDiagnostics();
      res.status(404).json({
        error: suggestions.length > 0
          ? "Otomatik eslesmeden emin olamadim. Cloud adaylarindan birini sec veya link yapistir."
          : prowlarrDiagnostics?.message
            ? `Real-Debrid cloud icinde eslesen hazir kaynak bulunamadi. ${prowlarrDiagnostics.message}`
            : "Real-Debrid cloud icinde eslesen hazir kaynak bulunamadi. Link veya magnet yapistir.",
        suggestions,
        providers: {
          prowlarr: prowlarrDiagnostics
        }
      });
      return;
    }

    res.json(payload);
  } catch (error) {
    res.status(error.status || 500).json({
      error: error.message || "Real-Debrid cloud arama hatasi.",
      detail: error.payload || null
    });
  }
});

app.post("/api/real-debrid/resolve", requirePairedDevice, async (req, res) => {
  const controller = new AbortController();
  const abort = () => { if (!res.writableEnded) controller.abort(); };
  req.once("aborted", abort); res.once("close", abort);
  try {
    const link = String(req.body?.link || "").trim();
    const password = String(req.body?.password || "").trim();
    const debridProvider = req.body?.debridProvider === "alldebrid" ? "alldebrid" : "realdebrid";
    const token = debridProvider === "alldebrid" ? getAllDebridToken(req.body?.allDebridToken) : getBearerToken(req.body?.token);
    const resolveSource = debridProvider === "alldebrid" ? resolveAllDebridSource : resolveRealDebridSource;
    const mediaKey = String(req.body?.mediaKey || "").trim();
    const title = String(req.body?.title || "").trim();
    const originalTitle = String(req.body?.originalTitle || "").trim();
    const year = Number(req.body?.year || 0) || undefined;
    const seasonNumber = debridProvider === "alldebrid" && Number(req.body?.seasonNumber) === 0
      && req.body?.seasonNumber !== undefined && req.body?.seasonNumber !== null && req.body?.seasonNumber !== ""
      ? 0 : Number(req.body?.seasonNumber || 0) || undefined;
    const episodeNumber = Number(req.body?.episodeNumber || 0) || undefined;
    const type = String(req.body?.type || "").trim();
    const remember = req.body?.remember !== false;

    if (/^personal:[a-f0-9]{32}$/.test(link)) {
      return res.json(await createPersonalMediaPayload(link.slice(9), req.body));
    }

    if (link.startsWith("addon:")) {
      if (!requireAddonRegistry(res)) return;
      const context = await getAddonSourceContext(req.body);
      const source = await addonRegistry.resolve(link, context);
      if (source.kind === "url") return res.json(await createAddonUrlPayload(source, context, link));
      if (!token) return res.status(401).json({ error: debridProvider === "alldebrid"
        ? "Bu torrent kaynağı için AllDebrid token gerekli." : "Bu torrent kaynağı için etkin Real-Debrid hesabı gerekli." });
      const payload = await resolveSource({ link: `magnet:?xt=urn:btih:${source.infoHash}`, token,
        seasonNumber: context.seasonNumber, episodeNumber: context.episodeNumber, fileIdx: source.fileIdx,
        sourceFilename: source.filename, signal: controller.signal,
        sourceContext: context, embeddedTurkishSubtitle: source.embeddedTurkishSubtitle,
        subtitleIdentity: source.subtitleIdentity,
        strictEpisodeMatch: context.type === "show" && source.fileIdx === undefined, matchSource: "addon-torrent" });
      // Expiring addon references/signed URLs are never saved as RD bindings.
      return res.json(payload);
    }

    if (!token && (debridProvider === "alldebrid" || !isTrustedPlaybackRelayUrl(link))) {
      res.status(401).json({
        error: debridProvider === "alldebrid" ? "AllDebrid token gerekli. AllDebrid alanına API anahtarını ekle."
          : "REAL_DEBRID_TOKEN yok. .env.local içine ekle veya istekle token gönder."
      });
      return;
    }

    if (!link) {
      res.status(400).json({ error: "Kaynak linki boş olamaz." });
      return;
    }

    const payload = await resolveSource({ link, password, token, seasonNumber, episodeNumber, sourceContext: req.body, signal: controller.signal });
    const remembered = remember && rememberSourceBinding({
      mediaKey,
      title,
      originalTitle,
      year,
      type,
      link,
      ...(debridProvider === "alldebrid" ? { debridProvider } : {}),
      password: password || undefined,
      torrentId: payload.torrentId || undefined,
      torrentLink: payload.torrentLink || undefined,
      sourceFilename: payload.filename || undefined
    });

    res.json({ ...payload, remembered: Boolean(remembered) });
  } catch (error) {
    const addonStatus = ({ STALE_HANDLE: 410, ADDON_DISABLED: 409, CONTEXT_MISMATCH: 400,
      INVALID_CONTEXT: 400, MISSING_IMDB: 422, MISSING_EPISODE: 400, UNSUPPORTED_MEDIA: 422,
      UNSAFE_ADDRESS: 422, NETWORK_ERROR: 502, TIMEOUT: 504, HTTP_ERROR: 502 })[error.code];
    res.status(error.status || addonStatus || 500).json({
      error: error.message || "Real-Debrid çözümleme hatası.",
      detail: error.payload || null
    });
  } finally {
    req.removeListener("aborted", abort); res.removeListener("close", abort);
  }
});

app.get("/api/real-debrid/duration/:sessionId", async (req, res) => {
  const session = touchStreamSession(streamSessions.get(req.params.sessionId));
  if (!session) {
    res.status(404).json({ error: "Stream session bulunamadı veya süresi doldu." });
    return;
  }

  const media = await probeSessionMediaInfo(session);
  const durationSeconds = Number(
    media?.format?.durationSeconds
    || session.metadata?.durationSeconds
    || 0
  ) || 0;
  if (durationSeconds > 0) session.metadata.durationSeconds = durationSeconds;
  res.json({ durationSeconds });
});


app.get("/api/real-debrid/media-info/:sessionId", async (req, res) => {
  const session = touchStreamSession(streamSessions.get(req.params.sessionId));
  if (!session) {
    res.status(404).json({ error: "Stream session bulunamadı veya süresi doldu." });
    return;
  }

  const media = await probeSessionMediaInfo(session);
  if (!media?.video) {
    res.status(422).json({
      error: "Kaynağın gerçek codec bilgisi okunamadı.",
      refreshable: Boolean(session.refresh),
      session: {
        refreshCount: session.stats.refreshCount,
        lastError: session.stats.lastError
      }
    });
    return;
  }

  if (media.format.durationSeconds > 0) {
    session.metadata.durationSeconds = media.format.durationSeconds;
  }
  const detectedBitRate = Number(media.video.bitRate || media.format.bitRate || 0) || 0;
  if (detectedBitRate > 0) session.metadata.videoBitRate = detectedBitRate;
  const cacheProfile = updateStreamCacheProfile(session, detectedBitRate);

  res.json({
    media,
    source: session.metadata,
    playback: {
      videoMode: "copy",
      videoTranscode: false,
      qualityReduction: false,
      audioRemuxUrl: `/api/real-debrid/transcode-audio/${req.params.sessionId}`,
      cacheProfile
    },
    session: {
      refreshable: Boolean(session.refresh),
      refreshCount: session.stats.refreshCount,
      lastRefreshAt: session.stats.lastRefreshAt,
      lastError: session.stats.lastError
    }
  });
});

app.get("/api/real-debrid/status/:sessionId", (req, res) => {
  const session = touchStreamSession(streamSessions.get(req.params.sessionId));
  if (!session) {
    res.status(404).json({ error: "Stream session bulunamadı veya süresi doldu." });
    return;
  }

  res.json({
    refreshable: Boolean(session.refresh),
    createdAt: session.createdAt,
    lastAccessAt: session.lastAccessAt,
    stats: session.stats,
    cache: getStreamCacheProfile(session),
    source: {
      filename: session.metadata?.filename || "",
      host: session.metadata?.host || "",
      filesize: Number(session.metadata?.filesize || 0) || 0,
      mimeType: session.metadata?.mimeType || ""
    }
  });
});

app.get("/api/real-debrid/intro/:sessionId", (req, res) => {
  const sessionId = req.params.sessionId;
  const session = touchStreamSession(streamSessions.get(sessionId));
  res.setHeader("Cache-Control", "private, no-store");
  if (!session) {
    res.status(404).json({ status: "unavailable", sessionId, sourceKey: "", intro: null, reasonCode: "session-unavailable" });
    return;
  }
  res.json(getSessionEpisodeIntro(sessionId, session));
});

app.post("/api/real-debrid/prefetch/:sessionId", async (req, res) => {
  const session = touchStreamSession(streamSessions.get(req.params.sessionId));
  if (!session) {
    res.status(404).json({ error: "Stream session bulunamadı veya süresi doldu." });
    return;
  }
  if (isLocalStreamSession(session) && !isZurgMountedPath(session.url)) {
    res.json({ ok: true, local: true, targetSeconds: 0, targetBytes: 0 });
    return;
  }

  try {
    const result = await warmStreamCache(req.params.sessionId, session, {
      startSeconds: req.body?.startSeconds,
      targetSeconds: req.body?.targetSeconds
    });
    res.json(result);
  } catch (error) {
    res.status(502).json({ error: error?.message || "Kayıpsız ön buffer hazırlanamadı." });
  }
});

app.post("/api/real-debrid/refresh/:sessionId", async (req, res) => {
  const session = touchStreamSession(streamSessions.get(req.params.sessionId));
  if (!session) {
    res.status(404).json({ error: "Stream session bulunamadı veya süresi doldu." });
    return;
  }
  if (!session.refresh) {
    res.status(409).json({ error: "Bu kaynak otomatik yenilenebilir bir Real-Debrid bağlantısı değil." });
    return;
  }

  const refreshed = await refreshStreamSession(session, "player-request");
  if (!refreshed) {
    res.status(502).json({ error: session.stats.lastError || "Real-Debrid bağlantısı yenilenemedi." });
    return;
  }

  res.json({
    ok: true,
    streamUrl: `/api/real-debrid/stream/${req.params.sessionId}`,
    transcodeAudioUrl: `/api/real-debrid/transcode-audio/${req.params.sessionId}`,
    refreshCount: session.stats.refreshCount
  });
});

app.get("/api/real-debrid/subtitles/:sessionId", async (req, res) => {
  const session = touchStreamSession(streamSessions.get(req.params.sessionId));
  if (!session) {
    res.status(404).json({ error: "Stream session bulunamadı veya süresi doldu." });
    return;
  }

  const media = await probeSessionMediaInfo(session);
  const tracks = getSubtitleTracksFromMediaInfo(media);
  res.json({ tracks });
});

app.get("/api/real-debrid/audio-tracks/:sessionId", async (req, res) => {
  const session = touchStreamSession(streamSessions.get(req.params.sessionId));
  if (!session) {
    res.status(404).json({ error: "Stream session bulunamadı veya süresi doldu." });
    return;
  }

  const media = await probeSessionMediaInfo(session);
  const tracks = getAudioTracksFromMediaInfo(media);
  res.json({ tracks });
});

app.get("/api/real-debrid/subtitles/:sessionId/:streamIndex.vtt", async (req, res) => {
  const session = touchStreamSession(streamSessions.get(req.params.sessionId));
  if (!session) {
    res.status(404).send("Stream session bulunamadı veya süresi doldu.");
    return;
  }

  const streamIndex = Number(req.params.streamIndex);
  if (!Number.isFinite(streamIndex)) {
    res.status(400).send("Altyazı stream index geçersiz.");
    return;
  }

  const media = await probeSessionMediaInfo(session);
  const tracks = getSubtitleTracksFromMediaInfo(media);
  const track = tracks.find((item) => item.streamIndex === streamIndex);
  if (!track) {
    res.status(404).send("Altyazı track bulunamadı.");
    return;
  }

  if (!track.supported) {
    res.status(415).send("Bu altyazi turu metin degil. PGS/DVD image subtitle icin harici SRT/VTT gerekir.");
    return;
  }

  res.setHeader("Content-Type", "text/vtt; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Accel-Buffering", "no");

  const playbackStartSeconds = Math.max(0, Number(req.query.start || 0) || 0);
  const subtitleInputUrl = isLocalStreamSession(session)
    ? session.url
    : `http://127.0.0.1:${PORT}/api/real-debrid/stream/${encodeURIComponent(req.params.sessionId)}`;
  const releaseForeground = beginForegroundStreamRequest();

  const ffmpeg = spawn(FFMPEG_PATH, [
    "-hide_banner",
    "-loglevel",
    "error",
    ...(playbackStartSeconds > 0 ? ["-ss", playbackStartSeconds.toFixed(3)] : []),
    "-i",
    subtitleInputUrl,
    "-map",
    `0:${streamIndex}`,
    "-c:s",
    "webvtt",
    "-f",
    "webvtt",
    "pipe:1"
  ], {
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"]
  });

  let stderr = "";
  let finished = false;
  const finishSubtitleExtraction = () => {
    if (finished) return;
    finished = true;
    releaseForeground();
  };
  const cancelSubtitleExtraction = () => {
    terminateChildProcessTree(ffmpeg);
    finishSubtitleExtraction();
  };
  ffmpeg.stderr.on("data", (chunk) => {
    stderr += chunk.toString();
    if (stderr.length > 4000) stderr = stderr.slice(-4000);
  });

  ffmpeg.on("error", (error) => {
    finishSubtitleExtraction();
    if (!res.headersSent) {
      res.status(500).send(`FFmpeg baslatilamadi: ${error.message}`);
    } else {
      res.destroy(error);
    }
  });

  ffmpeg.on("close", (code) => {
    finishSubtitleExtraction();
    if (code !== 0 && !res.writableEnded && !res.destroyed) {
      res.destroy(new Error(stderr || `FFmpeg cikis kodu: ${code}`));
    }
  });

  req.once("aborted", cancelSubtitleExtraction);
  res.once("close", cancelSubtitleExtraction);

  ffmpeg.stdout.pipe(res);
});

const isLocalStreamSession = (session) => session?.metadata?.matchSource === "local-library";

const listNativeSubtitleFiles = async ({ tmdbId, seasonNumber, episodeNumber } = {}, mediaPath = "") => {
  const subtitleExtensions = new Set([".srt", ".vtt", ".ass", ".ssa"]);
  const results = [];
  const siblingDirectory = path.dirname(mediaPath);
  const mediaBaseName = path.basename(mediaPath, path.extname(mediaPath));

  if (mediaPath && !isZurgMountedPath(mediaPath)) {
    try {
      const siblingEntries = await fs.promises.readdir(siblingDirectory, { withFileTypes: true });
      for (const entry of siblingEntries) {
        if (!entry.isFile() || !subtitleExtensions.has(path.extname(entry.name).toLowerCase())) continue;
        const subtitleBaseName = path.basename(entry.name, path.extname(entry.name));
        if (subtitleBaseName.includes(mediaBaseName) || mediaBaseName.includes(subtitleBaseName)) {
          results.push(path.join(siblingDirectory, entry.name));
        }
      }
    } catch {
      // Sidecar subtitles are optional.
    }
  }

  const showId = Number(tmdbId || 0);
  const season = Number(seasonNumber || 0);
  const episode = Number(episodeNumber || 0);
  if (showId > 0 && season > 0 && episode > 0) {
    const prefix = `tmdb-tv-${showId}-S${String(season).padStart(2, "0")}E${String(episode).padStart(2, "0")}`;
    const showPrefix = `tmdb-tv-${showId}`;
    const episodePattern = new RegExp(
      `(?:s0*${season}[^a-z0-9]*e0*${episode}|0*${season}x0*${episode})(?:[^0-9]|$)`,
      "i"
    );

    try {
      const cacheDirectories = await fs.promises.readdir(SUBTITLE_CACHE_PATH, { withFileTypes: true });
      for (const directory of cacheDirectories) {
        if (!directory.isDirectory() || !directory.name.startsWith(showPrefix)) continue;
        const directoryPath = path.join(SUBTITLE_CACHE_PATH, directory.name);
        const subtitleEntries = await fs.promises.readdir(directoryPath, { withFileTypes: true });
        for (const entry of subtitleEntries) {
          if (!entry.isFile() || !subtitleExtensions.has(path.extname(entry.name).toLowerCase())) continue;
          const exactEpisodeDirectory = directory.name.startsWith(prefix);
          if (!exactEpisodeDirectory && !episodePattern.test(entry.name)) continue;
          results.push(path.join(directoryPath, entry.name));
        }
      }
    } catch {
      // Cached subtitles are optional.
    }
  }

  return [...new Set(results)].slice(0, 12);
};

const resolveNativePlaybackSource = async (sessionId, context = {}) => {
  const session = touchStreamSession(streamSessions.get(String(sessionId || "").trim()));
  if (!session) return null;
  // Bind native observations before playback opens its stable relay URL. A
  // later upstream refresh cannot relabel old buffered chapters as new media.
  session.nativeIntroRunSourceKey = getSessionEpisodeIntroSource(String(sessionId), session).sourceKey || "";
  session.nativeIntroMedia = null;
  episodeIntroEngine.touchPlayback();

  if (isLocalStreamSession(session)) {
    const isMountedZurgSource = isZurgMountedPath(session.url);
    const stat = isMountedZurgSource
      ? { size: Number(session.metadata?.filesize || 0) || 0, isFile: () => true }
      : await fs.promises.stat(session.url).catch(() => null);
    if (!stat?.isFile()) return null;
    const directUrl = isZurgMountedPath(session.url)
      ? await resolveZurgTransportUrl(session, { timeoutMs: 5000 })
      : "";
    const directReady = Boolean(directUrl);

    const relayPath = `http://127.0.0.1:${PORT}/api/real-debrid/stream/${encodeURIComponent(String(sessionId || ""))}`;
    const directRangeRelayPath = `${relayPath}?transport=direct`;
    return {
      // The mounted rclone file is the fastest and most reliable native path:
      // mpv can cancel/reopen ranges directly on seek without another relay
      // buffering layer. The refresh-aware relay remains the safety fallback.
      path: session.url,
      fallbackPath: isMountedZurgSource
        ? (directReady ? directUrl : directRangeRelayPath)
        : relayPath,
      filename: session.metadata?.filename || path.basename(session.url),
      filesize: stat.size,
      playbackMode: isMountedZurgSource ? "zurg-mounted-file" : "local-file",
      subtitles: await listNativeSubtitleFiles(context, session.url)
    };
  }

  if (!/^https?:\/\//i.test(String(session.url || ""))) return null;

  // Keep desktop playback on the refresh-aware continuous Range relay. Let
  // mpv fill its own seekable buffer without splitting every foreground read
  // into cache blocks; the shared disk cache remains the safety fallback.
  const relayPath = `http://127.0.0.1:${PORT}/api/real-debrid/stream/${encodeURIComponent(String(sessionId || ""))}`;

  return {
    path: `${relayPath}?transport=direct`,
    fallbackPath: `${relayPath}?transport=cache`,
    filename: session.metadata?.filename || "Sali Cinema",
    filesize: Number(session.metadata?.filesize || 0) || 0,
    playbackMode: "real-debrid-relay",
    subtitles: await listNativeSubtitleFiles(context)
  };
};

const streamLocalFile = async (filePath, req, res) => {
  const stat = await fs.promises.stat(filePath);
  const fileSize = stat.size;
  const contentType = getVideoMimeType(filePath);
  const range = req.headers.range;

  res.setHeader("Accept-Ranges", "bytes");
  res.setHeader("Content-Type", contentType);
  res.setHeader("Cache-Control", "no-store");

  if (!range) {
    res.setHeader("Content-Length", fileSize);
    const source = fs.createReadStream(filePath);
    let closed = false;
    const closeSource = () => {
      if (closed) return;
      closed = true;
      if (!source.destroyed) source.destroy();
    };
    req.once("aborted", closeSource);
    req.once("close", closeSource);
    res.once("close", closeSource);
    source.on("error", (error) => {
      if (closed || req.aborted || res.destroyed) return;
      if (!res.headersSent) {
        res.status(502).send(`Yerel medya okunamadi: ${error.message}`);
      } else {
        res.destroy(error);
      }
    });
    source.once("end", () => {
      closed = true;
    });
    source.pipe(res);
    return;
  }

  const match = String(range).match(/bytes=(\d*)-(\d*)/);
  if (!match) {
    res.status(416).setHeader("Content-Range", `bytes */${fileSize}`).end();
    return;
  }

  const start = match[1] ? Number(match[1]) : 0;
  const end = match[2] ? Math.min(Number(match[2]), fileSize - 1) : fileSize - 1;

  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= fileSize) {
    res.status(416).setHeader("Content-Range", `bytes */${fileSize}`).end();
    return;
  }

  const chunkSize = end - start + 1;
  res.status(206);
  res.setHeader("Content-Range", `bytes ${start}-${end}/${fileSize}`);
  res.setHeader("Content-Length", chunkSize);
  const source = fs.createReadStream(filePath, { start, end });
  let closed = false;
  const closeSource = () => {
    if (closed) return;
    closed = true;
    if (!source.destroyed) source.destroy();
  };
  // A seek closes mpv's previous HTTP request. Node's pipe only unpipes the
  // destination; without this explicit destroy the old rclone read continues
  // downloading hundreds of megabytes and starves the new target range.
  req.once("aborted", closeSource);
  req.once("close", closeSource);
  res.once("close", closeSource);
  source.on("error", (error) => {
    if (closed || req.aborted || res.destroyed) return;
    if (!res.headersSent) {
      res.status(502).send(`Yerel medya okunamadi: ${error.message}`);
    } else {
      res.destroy(error);
    }
  });
  source.once("end", () => {
    closed = true;
  });
  source.pipe(res);
};

const serveStreamRangePassthrough = async (session, req, res) => {
  const requestedRange = String(req.headers.range || "").trim();
  if (!requestedRange) return false;

  if (!(session.passthroughControllers instanceof Map)) {
    session.passthroughControllers = new Map();
  }

  // mpv opens a new Range when the user seeks. Abort every abandoned read
  // synchronously; otherwise the old multi-gigabyte request keeps consuming
  // the 90 Mbps line while the requested frame waits behind it.
  const clientKey = streamRequestClientKey(req);
  for (const [staleController, staleClientKey] of session.passthroughControllers) {
    if (staleClientKey !== clientKey) continue;
    staleController.abort();
    session.passthroughControllers.delete(staleController);
  }

  const controller = new AbortController();
  session.passthroughControllers.set(controller, clientKey);
  const releaseForeground = beginForegroundStreamRequest();
  const abort = () => controller.abort();
  req.once("aborted", abort);
  req.once("close", abort);
  res.once("close", abort);

  let upstream = null;
  let upstreamTransport = null;
  const startedAt = Date.now();
  let transferredBytes = 0;
  try {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (controller.signal.aborted) return true;
      if (isLocalStreamSession(session) && isZurgMountedPath(session.url)) {
        await resolveZurgTransportUrl(session, { force: attempt > 0, timeoutMs: 5000 });
      }

      upstreamTransport?.dispose?.();
      upstreamTransport = await fetchWithHeaderTimeout(getStreamTransportUrl(session), {
        headers: {
          Range: requestedRange,
          "Accept-Encoding": "identity",
          "User-Agent": "SaliCinema-Desktop-Range"
        },
        redirect: "follow"
      }, controller.signal, UPSTREAM_HEADER_TIMEOUT_MS);
      upstream = upstreamTransport.response;

      const contentType = upstream.headers.get("content-type") || "";
      if ((upstream.status === 200 || upstream.status === 206) && upstream.body && !/text\/|html|json|xml/i.test(contentType)) {
        await validateUpstreamRangeRequest(upstream, requestedRange, session.metadata?.filesize);
        break;
      }

      const body = await upstream.text().catch(() => "");
      upstreamTransport.dispose();
      upstreamTransport = null;
      if (attempt === 0 && !controller.signal.aborted) {
        if (isLocalStreamSession(session) && isZurgMountedPath(session.url)) continue;
        if (await refreshStreamSession(session, `desktop-range-${upstream.status}`)) continue;
      }
      throw new Error(normalizeStreamProxyError(body, contentType).message || `Desktop Range HTTP ${upstream.status}`);
    }

    if (!upstream?.body || upstream.status !== 206 || controller.signal.aborted) return true;
    res.status(206);
    for (const headerName of [
      "accept-ranges",
      "content-length",
      "content-range",
      "content-type",
      "etag",
      "last-modified"
    ]) {
      const value = upstream.headers.get(headerName);
      if (value) res.setHeader(headerName, value);
    }
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Sali-Transport", "direct-range-passthrough");
    res.flushHeaders?.();

    for await (const rawChunk of upstream.body) {
      if (controller.signal.aborted || res.destroyed || res.writableEnded) break;
      const chunk = Buffer.from(rawChunk);
      transferredBytes += chunk.length;
      if (!res.write(chunk)) {
        await new Promise((resolve) => {
          const finish = () => {
            res.off("drain", finish);
            res.off("close", finish);
            resolve();
          };
          res.once("drain", finish);
          res.once("close", finish);
        });
      }
    }
    if (!res.destroyed && !res.writableEnded) res.end();
    return true;
  } catch (error) {
    if (controller.signal.aborted || req.aborted || res.destroyed) return true;
    throw error;
  } finally {
    const cancelledByPlayer = controller.signal.aborted;
    controller.abort();
    // Aborting the upstream fetch is not enough: keep-alive can leave mpv's
    // abandoned response pending forever. Close that downstream response too
    // so the demuxer immediately commits to the replacement Range.
    if ((res.headersSent || cancelledByPlayer) && !res.destroyed && !res.writableEnded) {
      res.destroy();
    }
    session.passthroughControllers.delete(controller);
    upstreamTransport?.dispose?.();
    releaseForeground();
    if (transferredBytes > 0) {
      recordNetworkTransfer(session, transferredBytes, Date.now() - startedAt);
    }
  }
};

app.use("/api/real-debrid/stream/:sessionId", (_req, res, next) => {
  const release = episodeIntroEngine.holdPlayback();
  res.once("finish", release);
  res.once("close", release);
  next();
});

app.head("/api/real-debrid/stream/:sessionId", (req, res) => {
  const session = touchStreamSession(streamSessions.get(req.params.sessionId));
  if (!session) {
    res.status(404).end();
    return;
  }

  let fileSize = Number(session.metadata?.filesize || 0) || 0;
  if (fileSize <= 0 && isLocalStreamSession(session)) {
    try {
      fileSize = Number(fs.statSync(session.url).size || 0) || 0;
    } catch {
      fileSize = 0;
    }
  }

  res.status(200);
  res.setHeader("Accept-Ranges", "bytes");
  if (fileSize > 0) res.setHeader("Content-Length", String(fileSize));
  res.setHeader(
    "Content-Type",
    session.metadata?.mimeType || getVideoMimeType(session.metadata?.filename || "video.mp4")
  );
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Sali-Video-Mode", "direct-copy");
  res.setHeader("X-Sali-Seekable", "1");
  res.end();
});

app.get("/api/real-debrid/stream/:sessionId", async (req, res) => {
  const session = touchStreamSession(streamSessions.get(req.params.sessionId));
  if (!session) {
    res.status(404).send("Stream session bulunamadı veya süresi doldu.");
    return;
  }

  try {
    if (req.query.transport === "direct" && req.headers.range) {
      try {
        if (await serveStreamRangePassthrough(session, req, res)) return;
      } catch (passthroughError) {
        if (req.aborted || res.destroyed) return;
        if (passthroughError?.code === "INVALID_UPSTREAM_RANGE") throw passthroughError;
        session.stats.lastError = passthroughError?.message || "Direct Range passthrough failed.";
        if (res.headersSent) {
          res.destroy(passthroughError);
          return;
        }
      }
    }
    if (isLocalStreamSession(session)) {
      const preferCancellableMountRange = req.query.transport === "mount";
      if (isZurgMountedPath(session.url) && req.headers.range && !preferCancellableMountRange) {
        try {
          if (await serveStreamFromBlockCache(req.params.sessionId, session, req, res)) return;
        } catch (cacheError) {
          if (req.aborted || res.destroyed) return;
          if (cacheError?.code === "INVALID_UPSTREAM_RANGE") throw cacheError;
          session.stats.lastError = cacheError?.message || "Direct Zurg cache failed; rclone fallback enabled.";
          if (res.headersSent) {
            res.destroy(cacheError);
            return;
          }
        }
      }
      await streamLocalFile(session.url, req, res);
      return;
    }

    try {
      if (await serveStreamFromBlockCache(req.params.sessionId, session, req, res)) {
        return;
      }
    } catch (cacheError) {
      if (req.aborted || res.destroyed) return;
      if (cacheError?.code === "INVALID_UPSTREAM_RANGE") throw cacheError;
      if (res.headersSent) {
        res.destroy(cacheError);
        return;
      }
      session.stats.lastError = cacheError?.message || "Stream cache kullanılamadı; doğrudan akışa geçildi.";
    }

    const requestHeaders = {
      ...(req.headers.range ? { Range: req.headers.range } : {}),
      ...(req.headers["if-range"] ? { "If-Range": req.headers["if-range"] } : {}),
      "Accept-Encoding": "identity"
    };

    const fallbackController = new AbortController();
    const cancelFallback = () => fallbackController.abort();
    req.once("aborted", cancelFallback);
    res.once("close", cancelFallback);
    const cleanupFallbackListeners = () => {
      req.off("aborted", cancelFallback);
      res.off("close", cancelFallback);
    };

    let upstream = null;
    let upstreamTransport = null;
    let normalizedFailure = null;
    let upstreamTransferStartedAt = 0;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        upstreamTransferStartedAt = Date.now();
        upstreamTransport?.dispose?.();
        upstreamTransport = await fetchWithHeaderTimeout(session.url, {
          headers: requestHeaders,
          redirect: "follow"
        }, fallbackController.signal, UPSTREAM_HEADER_TIMEOUT_MS);
        upstream = upstreamTransport.response;
      } catch (error) {
        session.stats.lastError = error?.message || "Stream sunucusuna bağlanılamadı.";
        if (attempt === 0 && await refreshStreamSession(session, "network-error")) continue;
        upstreamTransport?.dispose?.();
        cleanupFallbackListeners();
        throw error;
      }

      const contentType = upstream.headers.get("content-type") || "";
      const invalidContent = /text\/|html|json|xml/i.test(contentType);
      const acceptedStatus = upstream.ok || upstream.status === 206;
      if (acceptedStatus && !invalidContent) break;

      const body = await upstream.text().catch(() => "");
      upstreamTransport?.dispose?.();
      upstreamTransport = null;
      normalizedFailure = normalizeStreamProxyError(body, contentType);
      session.stats.lastStatus = upstream.status;
      session.stats.lastError = normalizedFailure.message;
      const shouldRefresh = attempt === 0 && (
        REFRESHABLE_STREAM_STATUSES.has(upstream.status)
        || invalidContent
        || /expired|invalid|unavailable|forbidden|denied/i.test(body)
      );
      if (shouldRefresh && await refreshStreamSession(session, `upstream-${upstream.status}`)) {
        upstream = null;
        continue;
      }
      upstream = null;
      break;
    }

    if (!upstream) {
      cleanupFallbackListeners();
      upstreamTransport?.dispose?.();
      res.status(normalizedFailure?.status || 502).send(
        normalizedFailure?.message || session.stats.lastError || "Stream proxy hatası."
      );
      return;
    }

    if (req.headers.range) {
      try {
        await validateUpstreamRangeRequest(upstream, req.headers.range, session.metadata?.filesize);
      } catch (error) {
        upstreamTransport?.dispose?.();
        cleanupFallbackListeners();
        throw error;
      }
    }

    const passthroughHeaders = [
      "accept-ranges",
      "content-length",
      "content-range",
      "content-type",
      "content-disposition",
      "last-modified",
      "etag"
    ];

    passthroughHeaders.forEach((header) => {
      const value = upstream.headers.get(header);
      if (value) res.setHeader(header, value);
    });
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Sali-Video-Mode", "direct-copy");
    res.setHeader("X-Sali-Refresh-Count", String(session.stats.refreshCount));

    const contentLength = Number(upstream.headers.get("content-length") || 0) || 0;
    session.stats.requests += 1;
    session.stats.lastRequestAt = Date.now();
    session.stats.lastStatus = upstream.status;
    session.stats.lastRange = String(req.headers.range || "");
    session.stats.lastError = "";
    if (contentLength > 0) {
      res.once("finish", () => {
        session.stats.bytesServed += contentLength;
        if (upstreamTransferStartedAt > 0) {
          recordNetworkTransfer(session, contentLength, Date.now() - upstreamTransferStartedAt);
        }
      });
    }

    res.status(upstream.status);
    if (!upstream.body) {
      cleanupFallbackListeners();
      upstreamTransport?.dispose?.();
      res.end();
      return;
    }

    const source = Readable.fromWeb(upstream.body);
    let downstreamClosed = false;
    const closeUpstream = () => {
      if (downstreamClosed) return;
      downstreamClosed = true;
      fallbackController.abort();
      if (!source.destroyed) source.destroy();
      void upstream.body?.cancel?.().catch(() => undefined);
      upstreamTransport?.dispose?.();
      cleanupFallbackListeners();
    };
    req.once("aborted", closeUpstream);
    req.once("close", closeUpstream);
    res.once("close", closeUpstream);
    source.once("end", () => {
      downstreamClosed = true;
      upstreamTransport?.dispose?.();
      cleanupFallbackListeners();
    });
    source.pipe(res);
  } catch (error) {
    if (!res.headersSent) {
      res.removeHeader("Content-Length");
      res.removeHeader("Content-Range");
      res.status(502).type("text/plain").send(error.message || "Stream proxy hatası.");
    }
    else res.destroy(error);
  }
});

app.post("/api/real-debrid/segment-playback/:sessionId", async (req, res) => {
  const prepareStartedAt = Date.now();
  const session = touchStreamSession(streamSessions.get(req.params.sessionId));
  if (!session) {
    res.status(404).json({ error: "Stream session bulunamadı veya süresi doldu." });
    return;
  }

  let start = Math.max(0, Number(req.body?.start || 0) || 0);
  const operationKind = ["startup", "seek", "audio-switch", "recovery"].includes(String(req.body?.operationKind || ""))
    ? String(req.body.operationKind)
    : start > 0.5
      ? "seek"
      : "startup";
  const requestedAudioStreamIndex = req.body?.audioStreamIndex === null || req.body?.audioStreamIndex === undefined
    ? null
    : Number(req.body.audioStreamIndex);
  if (requestedAudioStreamIndex !== null && !Number.isFinite(requestedAudioStreamIndex)) {
    res.status(400).json({ error: "Ses stream index geçersiz." });
    return;
  }

  // Android can cancel and replace a prepare call while ffprobe/FFmpeg are
  // still working. Establish cancellation and foreground ownership before any
  // slow probe so abandoned work cannot compete with the newest seek.
  const previousPreparation = segmentPlaybackPreparationControllers.get(req.params.sessionId);
  previousPreparation?.abort();
  const preparationController = new AbortController();
  segmentPlaybackPreparationControllers.set(req.params.sessionId, preparationController);
  const releasePreparationForeground = beginForegroundStreamRequest();
  let foregroundLeaseTransferred = false;
  let activePlaybackId = "";
  const preparationCancelled = () => (
    preparationController.signal.aborted
    || segmentPlaybackPreparationControllers.get(req.params.sessionId) !== preparationController
  );
  const stopAbandonedPlayback = () => {
    if (activePlaybackId) void stopSegmentPlaybackSession(activePlaybackId, "prepare-request-aborted");
  };
  const cancelPreparation = () => {
    if (!preparationController.signal.aborted) preparationController.abort();
    stopAbandonedPlayback();
  };
  const finishPreparationRequest = () => {
    req.off("aborted", cancelPreparation);
    res.off("close", cancelPreparation);
    if (segmentPlaybackPreparationControllers.get(req.params.sessionId) === preparationController) {
      segmentPlaybackPreparationControllers.delete(req.params.sessionId);
    }
    if (!foregroundLeaseTransferred) releasePreparationForeground();
  };
  req.once("aborted", cancelPreparation);
  res.once("close", cancelPreparation);
  res.once("finish", finishPreparationRequest);
  preparationController.signal.addEventListener("abort", stopAbandonedPlayback, { once: true });

  session.stats.segmentPlaybackActive = true;
  session.stats.segmentPlaybackSegments = 0;
  session.stats.segmentPlaybackReadySeconds = 0;
  session.stats.segmentPlaybackWaitMs = 0;
  session.stats.segmentPlaybackReason = start > 0.5 ? "seek-probing" : "startup-probing";
  session.stats.segmentPlaybackOperationKind = operationKind;
  session.stats.segmentPlaybackAvDeltaMs = null;

  // Do not hold the first frame behind diagnostics. The media-info/audio/
  // subtitle/duration requests now share one bounded background probe. For a
  // normal startup the first audio stream can be mapped by its relative
  // specifier immediately; an explicit language switch still waits for the
  // real track table when necessary.
  let media = mediaInfoCache.get(session.url) || null;
  const inferredCodecName = inferVideoCodecFromSourceName(
    `${session.metadata?.filename || ""} ${session.url || ""}`
  );
  if (
    !media
    && (
      requestedAudioStreamIndex !== null
      || !inferredCodecName
      || isLocalStreamSession(session)
    )
  ) {
    media = await probeSessionMediaInfo(session);
  }
  let audioTracks = getAudioTracksFromMediaInfo(media);
  if (audioTracks.length === 0 && requestedAudioStreamIndex === null) {
    audioTracks = [{
      id: "embedded-audio-default",
      streamIndex: -1,
      streamSpecifier: "0:a:0",
      label: "Varsayılan ses",
      language: "",
      title: "",
      codecName: "",
      channels: 0,
      channelLayout: "",
      bitRate: 0,
      sampleRate: 0,
      isDefault: true,
      isCommentary: false
    }];
  }
  const selectedAudioTrack = requestedAudioStreamIndex === null
    ? audioTracks.find((track) => track.isDefault) || audioTracks[0]
    : audioTracks.find((track) => Number(track.streamIndex) === requestedAudioStreamIndex);
  if (!selectedAudioTrack) {
    session.stats.segmentPlaybackActive = false;
    session.stats.segmentPlaybackReason = "audio-track-missing";
    res.status(404).json({ error: "Seçilen ses parçası bulunamadı." });
    return;
  }

  const codecName = String(media?.video?.codecName || inferredCodecName || "").toLowerCase();
  if (!["hevc", "h265", "h264", "avc"].includes(codecName)) {
    session.stats.segmentPlaybackActive = false;
    session.stats.segmentPlaybackReason = "codec-ineligible";
    res.status(409).json({ error: `Segmentli oynatma bu video codec'i için etkin değil: ${codecName || "bilinmiyor"}` });
    return;
  }

  // Never let an old startup/seek/audio-switch FFmpeg compete with the new one.
  // The old V5 path kept it alive for 15 seconds and could saturate the line.
  const replacedSessions = await stopSegmentPlaybackSessionsForStream(req.params.sessionId, "replaced-by-new-session");

  const playbackId = randomUUID();
  activePlaybackId = playbackId;
  const directory = path.join(SEGMENT_PLAYBACK_CACHE_PATH, playbackId);
  await fs.promises.mkdir(directory, { recursive: true });
  const endCancelledPreparation = async () => {
    if (!preparationCancelled()) return false;
    await fs.promises.rm(directory, { recursive: true, force: true }).catch(() => undefined);
    if (!res.headersSent && !res.writableEnded) {
      res.status(409).json({ error: "Daha yeni bir ileri sarma isteği bu hazırlığın yerini aldı." });
    }
    return true;
  };
  if (await endCancelledPreparation()) return;
  // AYRIK VİDEO/SES: video copy tek rendition, her dil ayrı AAC rendition.
  // Dil değişimi hls.js'te ses parçası takasına iner — video hiç kesilmez.
  // Düz dosya düzeni (alt klasörsüz) yol çözümleme belirsizliğini sıfırlar.
  const masterFilename = "master.m3u8";
  const masterPath = path.join(directory, masterFilename);
  const variantPattern = "media_%v.m3u8";
  const videoPlaylistPath = path.join(directory, "media_0.m3u8");
  const segmentPattern = "seg_%v_%06d.m4s";
  const initPattern = "init_%v.mp4";
  const videoInitPath = path.join(directory, "init_0.mp4");

  const probedKeyframeStart = start > 0.5
    ? await probePreviousVideoKeyframe(req.params.sessionId, session, start, preparationController.signal)
    : 0;
  if (await endCancelledPreparation()) return;
  if (start > 0.5 && !Number.isFinite(probedKeyframeStart)) {
    session.stats.segmentPlaybackActive = false;
    session.stats.segmentPlaybackReason = "keyframe-probe-failed";
    res.status(504).json({
      error: "Hızlı ileri sarma için gerçek video keyframe'i bulunamadı.",
      detail: "Tahmini keyframe kullanılmadı; ses kaymasını önlemek için işlem güvenli biçimde durduruldu."
    });
    return;
  }
  let keyframeStart = Math.max(0, Number(probedKeyframeStart || 0) || 0);
  let playbackOffset = Math.max(0, start - keyframeStart);
  let snappedFromSeconds = null;
  if (start > 0.5 && playbackOffset > SEGMENT_PLAYBACK_MAX_KEYFRAME_GAP_SECONDS + 0.25) {
    // Geride güvenli keyframe yok (uzun GOP): reddetmek yerine hedefin
    // ilerisindeki ilk keyframe'e yapış — kullanıcı en yakın kareden izler.
    session.stats.segmentPlaybackReason = "seek-forward-snapping";
    const forwardUrls = [session.url];
    if (session?.metadata?.matchSource !== "local-library") {
      forwardUrls.push(`http://127.0.0.1:${PORT}/api/real-debrid/stream/${encodeURIComponent(req.params.sessionId)}`);
    }
    let forwardKeyframe = null;
    for (const forwardUrl of forwardUrls) {
      forwardKeyframe = await probeForwardVideoKeyframe(forwardUrl, start, 9_000, preparationController.signal);
      if (preparationCancelled()) break;
      if (Number.isFinite(forwardKeyframe)) break;
    }
    if (await endCancelledPreparation()) return;
    if (!Number.isFinite(forwardKeyframe)) {
      session.stats.segmentPlaybackActive = false;
      session.stats.segmentPlaybackReason = "keyframe-gap-invalid";
      res.status(409).json({
        error: "İleri sarma hedefi için güvenli keyframe bulunamadı.",
        detail: `Hedef ${start.toFixed(3)} sn, bulunan başlangıç ${keyframeStart.toFixed(3)} sn. ${playbackOffset.toFixed(3)} sn fark kabul edilmedi; ileri keyframe de bulunamadı.`
      });
      return;
    }
    snappedFromSeconds = start;
    keyframeStart = Math.max(0, Number(forwardKeyframe));
    start = keyframeStart;
    playbackOffset = 0;
    session.stats.segmentPlaybackReason = "seek-forward-snapped";
  }
  const inputSeekArgs = keyframeStart > 0.5
    ? ["-ss", keyframeStart.toFixed(3), "-noaccurate_seek"]
    : [];
  const directRemoteInput = !isLocalStreamSession(session);
  const inputUrl = session.url;
  const reconnectArgs = directRemoteInput
    ? ["-reconnect", "1", "-reconnect_streamed", "1", "-reconnect_delay_max", "5"]
    : [];
  // The target can sit many seconds after the previous keyframe. Do not cap
  // readiness below that offset: returning a playlist before the target is in
  // its completed media window produces a black spinner after a seek.
  const requiredReadySeconds = start > 0.5
    ? playbackOffset + SEGMENT_PLAYBACK_TARGET_SECONDS
    : SEGMENT_PLAYBACK_START_SEGMENTS * SEGMENT_PLAYBACK_TARGET_SECONDS;
  const requiredStartSegments = Math.max(
    SEGMENT_PLAYBACK_START_SEGMENTS,
    Math.ceil(requiredReadySeconds / SEGMENT_PLAYBACK_TARGET_SECONDS)
  );
  const videoTagArgs = ["hevc", "h265"].includes(codecName) ? ["-tag:v", "hvc1"] : [];

  // Yalnızca seçili sesi üret. Önceki yol ilk kareyi göstermek için en fazla
  // altı ayrı AAC rendition'ın init/playlist/ilk segmentini bekliyordu. Dil
  // değiştirildiğinde Android zaten aynı konumdan yeni bir segment oturumu
  // istediği için başlangıçta kullanılmayacak sesleri üretmek gereksizdir.
  const sanitizeIsoLanguage = (value = "") => {
    const lang = String(value || "").trim().toLowerCase();
    return /^[a-z]{2,3}$/.test(lang) ? lang : "";
  };
  const audioVariantTracks = [selectedAudioTrack];
  const audioMapArgs = audioVariantTracks.flatMap((track) => [
    "-map",
    String(track.streamSpecifier || `0:${track.streamIndex}`)
  ]);
  // first_pts=0 KULLANMA: keyframe kesimindeki doğal video-ses paket farkını
  // ezip kalıcı kaymaya çeviriyordu; async=1 yeterli (bkz. A/V sync notu).
  const audioFilterArgs = audioVariantTracks.flatMap((_, index) => [`-filter:a:${index}`, "aresample=async=1"]);
  const varStreamMap = [
    "v:0,agroup:aud",
    ...audioVariantTracks.map((track, index) => {
      const parts = [`a:${index}`, "agroup:aud"];
      const language = sanitizeIsoLanguage(track.language);
      if (language) parts.push(`language:${language}`);
      if (Number(track.streamIndex) === Number(selectedAudioTrack.streamIndex)) parts.push("default:yes");
      return parts.join(",");
    })
  ].join(" ");

  session.stats.segmentPlaybackReason = start > 0.5
    ? "seek-keyframe-aligning"
    : "startup-spawning-paced";

  const sourceBitRate = Number(
    media?.format?.bitRate
    || media?.video?.bitRate
    || session.metadata?.videoBitRate
    || session.metadata?.bitRate
    || 0
  ) || 0;
  const measuredNetworkMbps = Number(session.stats.averageNetworkMbps || 0) || 0;
  const usableNetworkMbps = measuredNetworkMbps > 0
    ? Math.min(SEGMENT_PLAYBACK_NETWORK_BUDGET_MBPS, measuredNetworkMbps * 0.82)
    : SEGMENT_PLAYBACK_NETWORK_BUDGET_MBPS;
  const sourceMbps = sourceBitRate > 0 ? sourceBitRate / 1_000_000 : 0;
  const adaptiveReadRate = sourceMbps > 0
    ? Math.max(1, Math.min(SEGMENT_PLAYBACK_READ_RATE, usableNetworkMbps / sourceMbps))
    : SEGMENT_PLAYBACK_READ_RATE;
  session.stats.segmentPlaybackReadRate = adaptiveReadRate;
  session.stats.segmentPlaybackNetworkBudgetMbps = usableNetworkMbps;
  if (await endCancelledPreparation()) return;

  const ffmpeg = spawn(FFMPEG_PATH, [
    "-hide_banner",
    "-loglevel", "warning",
    "-nostats",
    "-fflags", "+genpts",
    ...inputSeekArgs,
    // Kısa bir başlangıç patlamasıyla ~24 sn'lik kalıcı canlı-uç avansı kur:
    // +10/+15 kısa atlamalar bu pencereye düştüğü için native kalır. Sonrası
    // oynatma hızında akar (rolling pencere oynatıcıyla senkron kalsın diye).
    "-readrate", adaptiveReadRate.toFixed(3),
    "-readrate_initial_burst", "24",
    ...reconnectArgs,
    "-i", inputUrl,
    "-map", "0:v:0",
    ...audioMapArgs,
    "-c:v", "copy",
    ...videoTagArgs,
    "-c:a", "aac",
    "-b:a", "192k",
    "-ac", "2",
    ...audioFilterArgs,
    "-avoid_negative_ts", "make_zero",
    "-max_muxing_queue_size", "4096",
    "-f", "hls",
    "-hls_segment_type", "fmp4",
    "-hls_time", String(SEGMENT_PLAYBACK_TARGET_SECONDS),
    // Rolling live playlist: enough for 24-40 s browser buffer, without
    // writing/downloading the whole movie ahead of the viewer.
    "-hls_list_size", String(SEGMENT_PLAYBACK_LIST_SIZE),
    "-hls_delete_threshold", String(SEGMENT_PLAYBACK_DELETE_THRESHOLD),
    // Remuxed UHD episodes can have 20-25 second GOPs. Waiting for the next
    // keyframe made FFmpeg hold the very first HLS segment for the full GOP.
    // The stream already starts on a real keyframe; splitting subsequent CMAF
    // fragments by time is safe for this single continuous video rendition and
    // gets the first playable fragment out in roughly one target interval.
    "-hls_flags", "split_by_time+temp_file+delete_segments+omit_endlist",
    "-hls_fmp4_init_filename", initPattern,
    "-hls_segment_filename", segmentPattern,
    "-master_pl_name", masterFilename,
    "-var_stream_map", varStreamMap,
    variantPattern
  ], {
    windowsHide: true,
    stdio: ["ignore", "ignore", "pipe"],
    cwd: directory
  });

  const playback = {
    id: playbackId,
    sessionId: req.params.sessionId,
    directory,
    playlistPath: masterPath,
    ffmpeg,
    createdAt: Date.now(),
    lastAccessAt: Date.now(),
    start,
    keyframeStart,
    playbackOffset,
    requestedTarget: start,
    firstVideoPts: 0,
    firstAudioPts: 0,
    timelineOffset: keyframeStart,
    localTarget: playbackOffset,
    audioStreamIndex: Number(selectedAudioTrack.streamIndex),
    stopped: false,
    reason: "preparing-paced",
    operationKind,
    stderr: "",
    releaseForeground: releasePreparationForeground
  };
  segmentPlaybackSessions.set(playbackId, playback);
  foregroundLeaseTransferred = true;

  session.stats.segmentPlaybackActive = true;
  session.stats.segmentPlaybackId = playbackId;
  session.stats.segmentPlaybackSegments = 0;
  session.stats.segmentPlaybackReadySeconds = 0;
  session.stats.segmentPlaybackWaitMs = Date.now() - prepareStartedAt;
  session.stats.segmentPlaybackReason = start > 0.5
    ? "seek-preparing-keyframe-aligned"
    : "startup-preparing-paced";

  ffmpeg.stderr.on("data", (chunk) => {
    playback.stderr = `${playback.stderr}${chunk.toString()}`.slice(-8000);
  });
  ffmpeg.once("close", (code) => {
    playback.releaseForeground?.();
    playback.releaseForeground = null;
    playback.reason = playback.stopped ? playback.reason : code === 0 ? "completed" : "ffmpeg-exit";
    if (session.stats.segmentPlaybackId === playbackId) {
      session.stats.segmentPlaybackActive = false;
      session.stats.segmentPlaybackReason = playback.reason;
      if (code !== 0 && playback.stderr) session.stats.lastError = playback.stderr.slice(-500);
    }
  });
  ffmpeg.once("error", (error) => {
    playback.releaseForeground?.();
    playback.releaseForeground = null;
    playback.reason = "ffmpeg-error";
    playback.stderr = error?.message || String(error);
  });

  let readySegments = 0;
  let readySeconds = 0;
  let lastPlaylistText = "";
  let audioVariantsReady = false;
  while (Date.now() - prepareStartedAt < SEGMENT_PLAYBACK_START_TIMEOUT_MS) {
    if (preparationCancelled()) {
      await stopSegmentPlaybackSession(playbackId, "superseded-during-preparation");
      if (!res.headersSent && !res.writableEnded) {
        res.status(409).json({ error: "Daha yeni bir ileri sarma isteği bu hazırlığın yerini aldı." });
      }
      return;
    }
    if (playback.stopped) break;
    lastPlaylistText = await fs.promises.readFile(videoPlaylistPath, "utf8").catch(() => "");
    const durations = [...lastPlaylistText.matchAll(/^#EXTINF:([0-9.]+)/gm)]
      .map((match) => Number(match[1]) || 0)
      .filter((value) => value > 0);
    readySegments = durations.length;
    readySeconds = durations.reduce((sum, value) => sum + value, 0);
    session.stats.segmentPlaybackSegments = readySegments;
    session.stats.segmentPlaybackReadySeconds = readySeconds;
    session.stats.segmentPlaybackWaitMs = Date.now() - prepareStartedAt;
    const initStat = await fs.promises.stat(videoInitPath).catch(() => null);
    // Ses rendition'ları da (playlist + init + en az 1 segment) hazır olmalı;
    // aynı girdi okumasından geldikleri için videoyla aynı hızda akarlar.
    audioVariantsReady = true;
    for (let index = 0; index < audioVariantTracks.length; index += 1) {
      const audioPlaylistText = await fs.promises
        .readFile(path.join(directory, `media_${index + 1}.m3u8`), "utf8")
        .catch(() => "");
      const audioSegmentCount = [...audioPlaylistText.matchAll(/^#EXTINF:/gm)].length;
      const audioInitStat = await fs.promises.stat(path.join(directory, `init_${index + 1}.mp4`)).catch(() => null);
      if (audioSegmentCount < 1 || !audioInitStat?.isFile() || audioInitStat.size <= 0) {
        audioVariantsReady = false;
        break;
      }
    }
    const masterStat = await fs.promises.stat(masterPath).catch(() => null);
    if (
      readySegments >= requiredStartSegments
      && readySeconds + 0.01 >= requiredReadySeconds
      && initStat?.isFile() && initStat.size > 0
      && audioVariantsReady
      && masterStat?.isFile() && masterStat.size > 0
    ) break;
    if (ffmpeg.exitCode !== null && readySegments === 0) break;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }

  const finalInitStat = await fs.promises.stat(videoInitPath).catch(() => null);
  if (
    readySegments < requiredStartSegments
    || readySeconds + 0.01 < requiredReadySeconds
    || !audioVariantsReady
    || !fs.existsSync(masterPath)
    || !finalInitStat?.isFile()
    || finalInitStat.size <= 0
  ) {
    const directoryFiles = await fs.promises.readdir(directory).catch(() => []);
    const detail = playback.stderr.slice(-1200)
      || `CMAF baslatma dosyasi hazir degil. Dosyalar: ${directoryFiles.join(", ") || "yok"}`;
    await stopSegmentPlaybackSession(playbackId, "startup-failed");
    res.status(502).json({ error: "Segmentli oynatma hazırlanamadı.", detail });
    return;
  }

  playback.reason = "ready-paced";
  playback.lastAccessAt = Date.now();
  session.stats.segmentPlaybackActive = true;
  session.stats.segmentPlaybackSegments = readySegments;
  session.stats.segmentPlaybackReadySeconds = readySeconds;
  session.stats.segmentPlaybackWaitMs = Date.now() - prepareStartedAt;
  session.stats.segmentPlaybackReason = start > 0.5
    ? `ready-keyframe-aligned-${playbackOffset.toFixed(3)}s`
    : "ready-paced-rolling";

  // Ayrık rendition'larda zaman tabanı video varyantından okunur; A/V farkı
  // seçili dilin varyantıyla videonun start_time farkıdır.
  const defaultAudioVariantIndex = Math.max(
    0,
    audioVariantTracks.findIndex((track) => Number(track.streamIndex) === Number(selectedAudioTrack.streamIndex))
  );
  // Aynı yerel CMAF parçalarını okuyan iki ffprobe'u art arda çalıştırmak ilk
  // kareyi bekletiyordu. Senkron doğrulamasını koru, fakat paralel tamamla.
  const [videoStartSeconds, audioStartSeconds] = await Promise.all([
    probeVariantStartSeconds(directory, "media_0.m3u8"),
    probeVariantStartSeconds(directory, `media_${defaultAudioVariantIndex + 1}.m3u8`)
  ]);
  const firstVideoPts = Number.isFinite(Number(videoStartSeconds)) ? Number(videoStartSeconds) : 0;
  const firstAudioPts = Number.isFinite(Number(audioStartSeconds)) ? Number(audioStartSeconds) : firstVideoPts;
  const avStartDeltaMs = Number.isFinite(Number(videoStartSeconds)) && Number.isFinite(Number(audioStartSeconds))
    ? (Number(audioStartSeconds) - Number(videoStartSeconds)) * 1000
    : null;
  const timelineOffset = keyframeStart - firstVideoPts;
  const localTarget = Math.max(firstVideoPts, start - timelineOffset);
  const resolvedAbsoluteTarget = timelineOffset + localTarget;

  playback.firstVideoPts = firstVideoPts;
  playback.firstAudioPts = firstAudioPts;
  playback.timelineOffset = timelineOffset;
  playback.localTarget = localTarget;
  session.stats.segmentPlaybackAvDeltaMs = avStartDeltaMs;

  if (Math.abs(resolvedAbsoluteTarget - start) > 0.25) {
    await stopSegmentPlaybackSession(playbackId, "timeline-target-mismatch");
    res.status(409).json({
      error: "CMAF zaman çizgisi hedefle eşleşmedi.",
      detail: `İstenen ${start.toFixed(3)} sn, çözülen ${resolvedAbsoluteTarget.toFixed(3)} sn.`
    });
    return;
  }

  res.json({
    ok: true,
    playbackId,
    playlistUrl: `/api/real-debrid/segment-playback/${encodeURIComponent(playbackId)}/master.m3u8`,
    audioVariants: audioVariantTracks.map((track, index) => ({
      hlsIndex: index,
      streamIndex: Number(track.streamIndex),
      language: String(track.language || ""),
      label: String(track.label || track.title || "")
    })),
    readySegments,
    readySeconds,
    start,
    requestedTarget: start,
    snappedFrom: snappedFromSeconds,
    keyframeStart,
    playbackOffset,
    keyframeGap: playbackOffset,
    firstVideoPts,
    firstAudioPts,
    timelineOffset,
    localTarget,
    resolvedAbsoluteTarget,
    audioStreamIndex: Number(selectedAudioTrack.streamIndex),
    videoMode: "copy",
    audioMode: "aac",
    requiredStartSegments,
    requiredReadySeconds,
    readRate: adaptiveReadRate,
    networkBudgetMbps: usableNetworkMbps,
    inputMode: directRemoteInput ? "direct-real-debrid-paced" : "local-file-paced",
    rollingWindowSegments: SEGMENT_PLAYBACK_LIST_SIZE,
    replacedSessions,
    operationKind,
    avStartDeltaMs,
    prepareMs: Date.now() - prepareStartedAt
  });
});

// Oynatıcı kapanınca (sendBeacon) bu stream'in tüm FFmpeg oturumları ve
// segment klasörleri ANINDA temizlenir — 45 dk'lık süpürücüyü beklemeden.
app.post("/api/real-debrid/segment-playback/:sessionId/stop", async (req, res) => {
  const stopped = await stopSegmentPlaybackSessionsForStream(req.params.sessionId, "player-closed");
  res.json({ ok: true, stopped });
});

/* Kalıcı storyboard sistemi.
   Oynatıcı hover sırasında FFmpeg veya API çağrısı yapmaz. Kaynak çözüldüğünde
   tek işçili kuyruk gerçek kareleri üretir, 5x5 sprite sheet'lere toplar ve ancak
   bütün sayfalar hazır olduğunda atomik manifesti yayınlar. */
const PREVIEW_FRAME_CACHE_PATH = path.resolve(
  process.env.PREVIEW_FRAME_CACHE_ROOT || path.join(CACHE_ROOT, "preview-frames")
);
const STORYBOARD_CACHE_PATH = path.resolve(
  process.env.STORYBOARD_CACHE_ROOT || path.join(CACHE_ROOT, "storyboards")
);
const STORYBOARD_VERSION = 3;
const STORYBOARD_WIDTH = 640;
const STORYBOARD_HEIGHT = 360;
const STORYBOARD_COLUMNS = 5;
const STORYBOARD_ROWS = 5;
const STORYBOARD_FRAMES_PER_SHEET = STORYBOARD_COLUMNS * STORYBOARD_ROWS;
const STORYBOARD_CACHE_LIMIT_BYTES = Math.max(
  1,
  Number(process.env.STORYBOARD_CACHE_MAX_GB || 3) || 3
) * 1024 * 1024 * 1024;
const previewFrameJobs = new Map();
const storyboardQueue = [];
const storyboardQueuedIdentities = new Set();
const storyboardStates = new Map();
let storyboardWorkerRunning = false;
let storyboardActiveIdentity = "";

const getStoryboardInterval = (duration) => (Number(duration) <= 60 * 60 ? 5 : 10);

const getStoryboardIdentity = (session) => {
  const filename = String(session?.metadata?.filename || "dosya");
  const filesize = Number(session?.metadata?.filesize || 0) || 0;
  const fingerprint = createHash("sha256")
    .update(`${filename}|${filesize}`)
    .digest("hex")
    .slice(0, 16);
  const label = sanitizeSubtitleSegment(filename).slice(0, 48) || "dosya";
  return `v${STORYBOARD_VERSION}-${label}-${fingerprint}`;
};

const getStoryboardLocation = (session) => {
  const identity = getStoryboardIdentity(session);
  const directory = path.join(STORYBOARD_CACHE_PATH, identity);
  return {
    identity,
    directory,
    manifestPath: path.join(directory, "manifest.json"),
    statusPath: path.join(directory, "status.json")
  };
};

const getLegacyPreviewFrameLocation = (session, rawSeconds) => {
  const bucket = Math.floor(Math.max(0, Number(rawSeconds) || 0) / 10) * 10;
  const identity = `legacy-v2-${getStoryboardIdentity(session)}`;
  const directory = path.join(PREVIEW_FRAME_CACHE_PATH, identity);
  return { bucket, identity, directory, filePath: path.join(directory, `${bucket}.jpg`) };
};

const getStoryboardInput = (sessionId, session) => (
  sessionId
    ? `http://127.0.0.1:${PORT}/api/real-debrid/stream/${encodeURIComponent(sessionId)}?priority=background`
    : (toZurgDavUrl(session.url) || session.url)
);

const PREVIEW_EXTRACTION_ABORTED = Symbol("preview-extraction-aborted");

const waitForStoryboardOpportunity = async (signal = null) => {
  while (!signal?.aborted) {
    const quietForMs = Date.now() - lastForegroundStreamAt;
    if (
      activeForegroundStreamRequests === 0
      && quietForMs >= STORYBOARD_FOREGROUND_COOLDOWN_MS
    ) return true;
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, 180);
      timer.unref?.();
    });
  }
  return false;
};

const extractPreviewFrame = (inputUrl, seconds, videoFilter, signal = null) => new Promise((resolve) => {
  const ffmpeg = spawn(FFMPEG_PATH, [
    "-hide_banner", "-loglevel", "error", "-y",
    ...(Number(seconds) > 0 ? ["-ss", String(seconds)] : []),
    "-probesize", "2M",
    "-analyzeduration", "1000000",
    "-i", inputUrl,
    "-map", "0:v:0",
    "-an", "-sn", "-dn",
    "-frames:v", "1",
    "-vf", videoFilter,
    "-q:v", "5",
    "-f", "image2pipe",
    "-vcodec", "mjpeg",
    "pipe:1"
  ], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  const chunks = [];
  let totalBytes = 0;
  let stderr = "";
  let settled = false;
  const finish = (buffer = null) => {
    if (settled) return;
    settled = true;
    clearTimeout(timeout);
    signal?.removeEventListener?.("abort", abortExtraction);
    resolve(buffer);
  };
  const abortExtraction = () => {
    terminateChildProcessTree(ffmpeg);
    finish(PREVIEW_EXTRACTION_ABORTED);
  };
  const timeout = setTimeout(() => {
    terminateChildProcessTree(ffmpeg);
    finish(null);
  }, 15_000);
  ffmpeg.stdout.on("data", (chunk) => {
    totalBytes += chunk.length;
    if (totalBytes <= 2 * 1024 * 1024) chunks.push(chunk);
    else terminateChildProcessTree(ffmpeg);
  });
  ffmpeg.stderr.on("data", (chunk) => {
    stderr = `${stderr}${chunk.toString()}`.slice(-2000);
  });
  ffmpeg.once("close", (code) => {
    if (signal?.aborted) {
      finish(PREVIEW_EXTRACTION_ABORTED);
      return;
    }
    const buffer = code === 0 && totalBytes > 1000 && totalBytes <= 2 * 1024 * 1024
      ? Buffer.concat(chunks)
      : null;
    if (!buffer && stderr) console.warn("Storyboard frame extraction failed:", stderr.trim());
    finish(buffer);
  });
  ffmpeg.once("error", () => finish(null));
  if (signal?.aborted) abortExtraction();
  else signal?.addEventListener?.("abort", abortExtraction, { once: true });
});

const extractStoryboardFrameWithPriority = async (inputUrl, seconds, videoFilter, signal = null) => {
  while (!signal?.aborted) {
    if (!await waitForStoryboardOpportunity(signal)) return null;
    const controller = new AbortController();
    const abortFromCaller = () => controller.abort();
    if (signal?.aborted) controller.abort();
    else signal?.addEventListener?.("abort", abortFromCaller, { once: true });
    activeStoryboardControllers.add(controller);
    try {
      const result = await extractPreviewFrame(inputUrl, seconds, videoFilter, controller.signal);
      if (result !== PREVIEW_EXTRACTION_ABORTED) return result;
      if (signal?.aborted) return null;
      // A playback/seek request interrupted this disposable job. Wait for the
      // foreground to become quiet, then resume without surfacing a UI error.
    } finally {
      activeStoryboardControllers.delete(controller);
      signal?.removeEventListener?.("abort", abortFromCaller);
    }
  }
  return null;
};

const createStoryboardFrame = async (inputUrl, seconds, { signal = null } = {}) => {
  const tonemapped = await extractStoryboardFrameWithPriority(
    inputUrl,
    seconds,
    `zscale=t=linear:npl=100,tonemap=hable,zscale=p=bt709:t=bt709:m=bt709,scale=${STORYBOARD_WIDTH}:${STORYBOARD_HEIGHT}:force_original_aspect_ratio=decrease,pad=${STORYBOARD_WIDTH}:${STORYBOARD_HEIGHT}:(ow-iw)/2:(oh-ih)/2,format=yuv420p`,
    signal
  );
  if (tonemapped) return tonemapped;
  return extractStoryboardFrameWithPriority(
    inputUrl,
    seconds,
    `scale=${STORYBOARD_WIDTH}:${STORYBOARD_HEIGHT}:force_original_aspect_ratio=decrease,pad=${STORYBOARD_WIDTH}:${STORYBOARD_HEIGHT}:(ow-iw)/2:(oh-ih)/2,format=yuv420p`,
    signal
  );
};

const extractStoryboardSheet = (
  inputUrl,
  startSeconds,
  interval,
  actualFrames,
  outputPath,
  videoFilter,
  signal = null
) => new Promise((resolve) => {
  const sampledDuration = Math.max(interval, actualFrames * interval);
  const padDuration = Math.max(0, (STORYBOARD_FRAMES_PER_SHEET - actualFrames) * interval);
  const ffmpeg = spawn(FFMPEG_PATH, [
    "-hide_banner", "-loglevel", "error", "-y",
    ...(startSeconds > 0 ? ["-ss", String(startSeconds)] : []),
    "-probesize", "4M",
    "-analyzeduration", "1500000",
    "-i", inputUrl,
    "-map", "0:v:0",
    "-an", "-sn", "-dn",
    "-vf", [
      `trim=duration=${sampledDuration}`,
      ...(padDuration > 0 ? [`tpad=stop_mode=clone:stop_duration=${padDuration}`] : []),
      `fps=1/${interval}`,
      videoFilter,
      `tile=${STORYBOARD_COLUMNS}x${STORYBOARD_ROWS}:padding=0:margin=0`
    ].join(","),
    "-frames:v", "1",
    "-q:v", "5",
    outputPath
  ], { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
  let stderr = "";
  let settled = false;
  const finish = (result = false) => {
    if (settled) return;
    settled = true;
    clearTimeout(timeout);
    signal?.removeEventListener?.("abort", abortExtraction);
    resolve(result);
  };
  const abortExtraction = () => {
    terminateChildProcessTree(ffmpeg);
    finish(PREVIEW_EXTRACTION_ABORTED);
  };
  const timeout = setTimeout(() => {
    terminateChildProcessTree(ffmpeg);
    finish(false);
  }, 120_000);
  timeout.unref?.();
  ffmpeg.stderr.on("data", (chunk) => {
    stderr = `${stderr}${chunk.toString()}`.slice(-3000);
  });
  ffmpeg.once("error", () => finish(false));
  ffmpeg.once("close", async (code) => {
    if (signal?.aborted) {
      finish(PREVIEW_EXTRACTION_ABORTED);
      return;
    }
    const stat = code === 0 ? await fs.promises.stat(outputPath).catch(() => null) : null;
    const ready = Boolean(stat?.isFile() && stat.size >= 5_000);
    if (!ready && stderr) console.warn("Storyboard sheet extraction failed:", stderr.trim());
    finish(ready);
  });
  if (signal?.aborted) abortExtraction();
  else signal?.addEventListener?.("abort", abortExtraction, { once: true });
});

const createStoryboardSheetWithPriority = async (
  inputUrl,
  startSeconds,
  interval,
  actualFrames,
  outputPath
) => {
  const filters = [
    `zscale=t=linear:npl=100,tonemap=hable,zscale=p=bt709:t=bt709:m=bt709,scale=${STORYBOARD_WIDTH}:${STORYBOARD_HEIGHT}:force_original_aspect_ratio=decrease,pad=${STORYBOARD_WIDTH}:${STORYBOARD_HEIGHT}:(ow-iw)/2:(oh-ih)/2,format=yuv420p`,
    `scale=${STORYBOARD_WIDTH}:${STORYBOARD_HEIGHT}:force_original_aspect_ratio=decrease,pad=${STORYBOARD_WIDTH}:${STORYBOARD_HEIGHT}:(ow-iw)/2:(oh-ih)/2,format=yuv420p`
  ];
  for (const filter of filters) {
    while (true) {
      if (!await waitForStoryboardOpportunity()) return false;
      const controller = new AbortController();
      activeStoryboardControllers.add(controller);
      try {
        const result = await extractStoryboardSheet(
          inputUrl,
          startSeconds,
          interval,
          actualFrames,
          outputPath,
          filter,
          controller.signal
        );
        if (result === PREVIEW_EXTRACTION_ABORTED) {
          await fs.promises.rm(outputPath, { force: true }).catch(() => undefined);
          continue;
        }
        if (result) return true;
        break;
      } finally {
        activeStoryboardControllers.delete(controller);
      }
    }
  }
  return false;
};

const combineStoryboardSheet = (frameDirectory, outputPath) => new Promise((resolve, reject) => {
  const ffmpeg = spawn(FFMPEG_PATH, [
    "-hide_banner", "-loglevel", "error", "-y",
    "-framerate", "1",
    "-start_number", "0",
    "-i", path.join(frameDirectory, "frame-%03d.jpg"),
    "-vf", `tile=${STORYBOARD_COLUMNS}x${STORYBOARD_ROWS}:padding=0:margin=0`,
    "-frames:v", "1",
    "-q:v", "5",
    outputPath
  ], { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
  let stderr = "";
  let settled = false;
  const finish = (error = null) => {
    if (settled) return;
    settled = true;
    clearTimeout(timeout);
    if (error) reject(error);
    else resolve();
  };
  const timeout = setTimeout(() => {
    terminateChildProcessTree(ffmpeg);
    finish(new Error("Storyboard sprite oluşturma zaman aşımı."));
  }, 60_000);
  ffmpeg.stderr.on("data", (chunk) => {
    stderr = `${stderr}${chunk.toString()}`.slice(-3000);
  });
  ffmpeg.once("error", finish);
  ffmpeg.once("close", (code) => {
    if (code === 0) finish();
    else finish(new Error(stderr.trim() || `Storyboard sprite FFmpeg kodu: ${code}`));
  });
});

const writeJsonAtomic = async (targetPath, payload) => {
  const temporaryPath = `${targetPath}.${process.pid}.tmp`;
  await fs.promises.writeFile(temporaryPath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  await fs.promises.rm(targetPath, { force: true }).catch(() => undefined);
  await fs.promises.rename(temporaryPath, targetPath);
};

const readStoryboardJson = async (targetPath) => {
  try {
    return JSON.parse(await fs.promises.readFile(targetPath, "utf8"));
  } catch {
    return null;
  }
};

const readStoryboardManifest = async (session) => {
  const location = getStoryboardLocation(session);
  const manifest = await readStoryboardJson(location.manifestPath);
  if (
    !manifest
    || manifest.version !== STORYBOARD_VERSION
    || manifest.identity !== location.identity
    || !manifest.ready
    || !Array.isArray(manifest.sheets)
    || manifest.sheets.length === 0
    || manifest.sheets.some((sheet) => !fs.existsSync(path.join(location.directory, sheet.file)))
  ) return null;
  await fs.promises.utimes(location.directory, new Date(), new Date()).catch(() => undefined);
  return { ...manifest, directory: location.directory };
};

const setStoryboardState = async (location, state) => {
  const cleanState = { ...state, identity: location.identity, updatedAt: Date.now() };
  storyboardStates.set(location.identity, cleanState);
  await fs.promises.mkdir(location.directory, { recursive: true });
  await writeJsonAtomic(location.statusPath, cleanState).catch(() => undefined);
  return cleanState;
};

const getDirectorySize = async (directory) => {
  const entries = await fs.promises.readdir(directory, { withFileTypes: true }).catch(() => []);
  let total = 0;
  for (const entry of entries) {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) total += await getDirectorySize(target);
    else if (entry.isFile()) total += Number((await fs.promises.stat(target).catch(() => null))?.size || 0);
  }
  return total;
};

const pruneStoryboardCache = async (protectedIdentity = "") => {
  const root = path.resolve(STORYBOARD_CACHE_PATH);
  const entries = await fs.promises.readdir(root, { withFileTypes: true }).catch(() => []);
  const directories = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name === protectedIdentity) continue;
    const directory = path.resolve(root, entry.name);
    if (!directory.startsWith(`${root}${path.sep}`)) continue;
    const stat = await fs.promises.stat(directory).catch(() => null);
    if (!stat) continue;
    directories.push({ directory, size: await getDirectorySize(directory), usedAt: stat.mtimeMs });
  }
  let total = directories.reduce((sum, item) => sum + item.size, 0);
  directories.sort((a, b) => a.usedAt - b.usedAt);
  for (const item of directories) {
    if (total <= STORYBOARD_CACHE_LIMIT_BYTES) break;
    await fs.promises.rm(item.directory, { recursive: true, force: true });
    total -= item.size;
  }
};

const buildStoryboard = async ({ sessionId, session, duration }) => {
  const location = getStoryboardLocation(session);
  const readyManifest = await readStoryboardManifest(session);
  if (readyManifest && Math.abs(Number(readyManifest.duration) - duration) < readyManifest.interval * 2) {
    await setStoryboardState(location, {
      status: "ready",
      progress: readyManifest.frameCount,
      total: readyManifest.frameCount
    });
    return readyManifest;
  }

  const interval = getStoryboardInterval(duration);
  const frameCount = Math.max(1, Math.floor(Math.max(0, duration - 0.01) / interval) + 1);
  const sheetCount = Math.ceil(frameCount / STORYBOARD_FRAMES_PER_SHEET);
  const inputUrl = getStoryboardInput(sessionId, session);
  await fs.promises.mkdir(location.directory, { recursive: true });
  await fs.promises.rm(location.manifestPath, { force: true }).catch(() => undefined);
  let completedFrames = 0;
  const sheets = [];

  await setStoryboardState(location, { status: "preparing", progress: 0, total: frameCount });
  for (let sheetIndex = 0; sheetIndex < sheetCount; sheetIndex += 1) {
    const sheetFile = `sheet-${String(sheetIndex).padStart(3, "0")}.jpg`;
    const sheetPath = path.join(location.directory, sheetFile);
    const sheetStart = sheetIndex * STORYBOARD_FRAMES_PER_SHEET;
    const actualFrames = Math.min(STORYBOARD_FRAMES_PER_SHEET, frameCount - sheetStart);
    const existingSheet = await fs.promises.stat(sheetPath).catch(() => null);
    if (!existingSheet?.isFile() || existingSheet.size < 5_000) {
      const temporarySheetPath = path.join(location.directory, `${sheetFile}.${process.pid}.tmp.jpg`);
      const created = await createStoryboardSheetWithPriority(
        inputUrl,
        sheetStart * interval,
        interval,
        actualFrames,
        temporarySheetPath
      );
      if (!created) throw new Error(`Storyboard sayfası üretilemedi: ${sheetIndex + 1}/${sheetCount}`);
      await fs.promises.rm(sheetPath, { force: true }).catch(() => undefined);
      await fs.promises.rename(temporarySheetPath, sheetPath);
    }
    sheets.push({ file: sheetFile, startIndex: sheetStart, frameCount: actualFrames });
    completedFrames += actualFrames;
    await setStoryboardState(location, { status: "preparing", progress: completedFrames, total: frameCount });
    await sleep(180);
  }

  const totalBytes = (await Promise.all(sheets.map(async (sheet) => (
    Number((await fs.promises.stat(path.join(location.directory, sheet.file)).catch(() => null))?.size || 0)
  )))).reduce((sum, size) => sum + size, 0);
  const manifest = {
    version: STORYBOARD_VERSION,
    identity: location.identity,
    ready: true,
    duration,
    interval,
    frameWidth: STORYBOARD_WIDTH,
    frameHeight: STORYBOARD_HEIGHT,
    columns: STORYBOARD_COLUMNS,
    rows: STORYBOARD_ROWS,
    framesPerSheet: STORYBOARD_FRAMES_PER_SHEET,
    frameCount,
    totalBytes,
    createdAt: Date.now(),
    sheets
  };
  await writeJsonAtomic(location.manifestPath, manifest);
  await setStoryboardState(location, { status: "ready", progress: frameCount, total: frameCount });
  await pruneStoryboardCache(location.identity).catch(() => undefined);
  return { ...manifest, directory: location.directory };
};

const runStoryboardWorker = async () => {
  if (storyboardWorkerRunning) return;
  storyboardWorkerRunning = true;
  try {
    while (storyboardQueue.length > 0) {
      const job = storyboardQueue.shift();
      storyboardQueuedIdentities.delete(job.identity);
      storyboardActiveIdentity = job.identity;
      try {
        await buildStoryboard(job);
      } catch (error) {
        const location = getStoryboardLocation(job.session);
        await setStoryboardState(location, {
          status: "error",
          progress: Number(storyboardStates.get(job.identity)?.progress || 0),
          total: Number(storyboardStates.get(job.identity)?.total || 0),
          error: error instanceof Error ? error.message : String(error)
        }).catch(() => undefined);
      }
      storyboardActiveIdentity = "";
    }
  } finally {
    storyboardWorkerRunning = false;
  }
};

const queueStoryboard = async (sessionId, session, duration) => {
  const location = getStoryboardLocation(session);
  const manifest = await readStoryboardManifest(session);
  if (manifest && Math.abs(Number(manifest.duration) - duration) < manifest.interval * 2) {
    return { status: "ready", manifest };
  }
  if (
    storyboardActiveIdentity !== location.identity
    && !storyboardQueuedIdentities.has(location.identity)
  ) {
    storyboardQueuedIdentities.add(location.identity);
    storyboardQueue.push({ identity: location.identity, sessionId, session, duration });
    await setStoryboardState(location, {
      status: storyboardWorkerRunning ? "queued" : "preparing",
      progress: 0,
      total: Math.max(1, Math.floor((duration - 0.01) / getStoryboardInterval(duration)) + 1)
    });
    void runStoryboardWorker();
  }
  return { status: storyboardStates.get(location.identity)?.status || "queued" };
};

const getStoryboardResponse = async (session) => {
  const location = getStoryboardLocation(session);
  const manifest = await readStoryboardManifest(session);
  if (manifest) {
    return { ok: true, ready: true, status: "ready", manifest: { ...manifest, directory: undefined } };
  }
  const diskState = await readStoryboardJson(location.statusPath);
  const state = storyboardStates.get(location.identity) || diskState || { status: "idle", progress: 0, total: 0 };
  return { ok: true, ready: false, ...state };
};

app.post("/api/real-debrid/storyboard/:sessionId/prepare", async (req, res) => {
  const session = touchStreamSession(streamSessions.get(req.params.sessionId));
  if (!session) {
    res.status(404).json({ error: "Stream session bulunamadı." });
    return;
  }
  const duration = Math.max(0, Math.min(8 * 60 * 60, Number(req.body?.duration) || 0));
  if (duration < 1) {
    res.status(400).json({ error: "Geçerli medya süresi bulunamadı." });
    return;
  }
  const result = await queueStoryboard(req.params.sessionId, session, duration);
  res.status(result.status === "ready" ? 200 : 202).json(await getStoryboardResponse(session));
});

app.get("/api/real-debrid/storyboard/:sessionId", async (req, res) => {
  const session = touchStreamSession(streamSessions.get(req.params.sessionId));
  if (!session) {
    res.status(404).json({ error: "Stream session bulunamadı." });
    return;
  }
  res.setHeader("Cache-Control", "no-store");
  res.json(await getStoryboardResponse(session));
});

app.get("/api/real-debrid/storyboard/:sessionId/sheet/:sheetFile", async (req, res) => {
  const session = touchStreamSession(streamSessions.get(req.params.sessionId));
  if (!session || !/^sheet-\d{3}\.jpg$/.test(String(req.params.sheetFile || ""))) {
    res.status(404).send("Storyboard sayfası bulunamadı.");
    return;
  }
  const manifest = await readStoryboardManifest(session);
  const sheet = manifest?.sheets?.find((item) => item.file === req.params.sheetFile);
  if (!manifest || !sheet) {
    res.status(404).send("Storyboard sayfası hazır değil.");
    return;
  }
  const sheetPath = path.join(manifest.directory, sheet.file);
  res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
  res.type("image/jpeg");
  res.sendFile(sheetPath);
});

// Tarayıcı oynatıcı için geriye dönük tek-kare uç noktası. Masaüstü hover
// sistemi bu yolu kullanmaz; yalnızca hazır sprite manifestini bellekte okur.
app.get("/api/real-debrid/preview-frame/:sessionId", async (req, res) => {
  const session = touchStreamSession(streamSessions.get(req.params.sessionId));
  if (!session) {
    res.status(404).json({ error: "Stream session bulunamadı." });
    return;
  }
  const location = getLegacyPreviewFrameLocation(session, req.query.t);
  const sendFrame = () => {
    res.setHeader("Cache-Control", "public, max-age=86400");
    res.setHeader("X-Sali-Preview-Time", String(location.bucket));
    res.setHeader("X-Sali-Preview-Exact", "1");
    res.type("image/jpeg");
    fs.createReadStream(location.filePath).pipe(res);
  };
  if (fs.existsSync(location.filePath)) {
    sendFrame();
    return;
  }
  const jobKey = `${location.identity}|${location.bucket}`;
  for (const [activeKey, activeJob] of previewFrameJobs.entries()) {
    if (activeKey !== jobKey && activeJob.identity === location.identity) {
      activeJob.controller.abort();
    }
  }
  if (!previewFrameJobs.has(jobKey)) {
    const controller = new AbortController();
    const job = { identity: location.identity, controller, promise: null };
    job.promise = (async () => {
      await fs.promises.mkdir(location.directory, { recursive: true });
      const frame = await createStoryboardFrame(
        getStoryboardInput(req.params.sessionId, session),
        location.bucket,
        { signal: controller.signal }
      );
      if (frame) await fs.promises.writeFile(location.filePath, frame);
    })().finally(() => {
      if (previewFrameJobs.get(jobKey) === job) previewFrameJobs.delete(jobKey);
    });
    previewFrameJobs.set(jobKey, job);
  }
  await previewFrameJobs.get(jobKey).promise;
  if (fs.existsSync(location.filePath)) sendFrame();
  else res.status(504).json({ error: "Önizleme karesi üretilemedi." });
});

app.get("/api/real-debrid/segment-playback/:playbackId/:fileName", async (req, res) => {
  const playback = segmentPlaybackSessions.get(req.params.playbackId);
  if (!playback) {
    res.status(404).send("Segmentli oynatma oturumu bulunamadı.");
    return;
  }
  const fileName = String(req.params.fileName || "");
  // Yeni düz düzen (master + media_N + init_N + seg_N_XXXXXX) ve eski tekli
  // düzen adları birlikte kabul edilir.
  if (!/^(master\.m3u8|media_\d{1,2}\.m3u8|init_\d{1,2}\.mp4|seg_\d{1,2}_\d{6}\.m4s|index\.m3u8|init\.mp4|segment_\d{6}\.m4s)$/.test(fileName)) {
    res.status(400).send("Geçersiz segment dosyası.");
    return;
  }
  const filePath = path.join(playback.directory, fileName);
  let stat = await fs.promises.stat(filePath).catch(() => null);
  if (!stat?.isFile() || stat.size <= 0) {
    const waitLimitMs = fileName.endsWith(".m4s")
      ? 12_000
      : fileName === "init.mp4"
        ? 8_000
        : 2_000;
    const waitStartedAt = Date.now();
    while (Date.now() - waitStartedAt < waitLimitMs) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      stat = await fs.promises.stat(filePath).catch(() => null);
      if (stat?.isFile() && stat.size > 0) break;
      if (playback.ffmpeg?.exitCode !== null && playback.reason !== "ready") break;
    }
  }
  if (!stat?.isFile() || stat.size <= 0) {
    playback.lastAccessAt = Date.now();
    res.setHeader("Cache-Control", "no-store");
    res.status(404).send("Segment henüz hazır değil; kısa süre sonra yeniden dene.");
    return;
  }
  playback.lastAccessAt = Date.now();
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Access-Control-Allow-Origin", "*");
  if (fileName.endsWith(".m3u8")) res.type("application/vnd.apple.mpegurl");
  else if (fileName.endsWith(".m4s")) res.type("video/iso.segment");
  else res.type("video/mp4");
  res.sendFile(filePath);
});

app.delete("/api/real-debrid/segment-playback/:playbackId", async (req, res) => {
  const stopped = await stopSegmentPlaybackSession(req.params.playbackId, "client-stop");
  res.json({ ok: true, stopped });
});

app.get("/api/real-debrid/transcode-audio/:sessionId", async (req, res) => {
  const session = touchStreamSession(streamSessions.get(req.params.sessionId));
  if (!session) {
    res.status(404).send("Stream session bulunamadı veya süresi doldu.");
    return;
  }
  const audioTranscodeKey = String(req.params.sessionId);
  const transcodeRequestAt = Date.now();
  session.stats.transcodeRequestCount += 1;
  session.stats.transcodeFirstRequestAt = session.stats.transcodeFirstRequestAt || transcodeRequestAt;
  session.stats.transcodeLastRequestAt = transcodeRequestAt;

  const start = Math.max(0, Number(req.query.start || 0) || 0);
  // A short keyframe window is enough for ordinary Blu-ray/REMUX GOPs. The old
  // six-second accurate-trim window made FFmpeg
  // read and discard six seconds after every mobile seek before producing a
  // single frame.
  const seekWindowSeconds = 1.25;
  const fastSeekStart = start > seekWindowSeconds + 0.5 ? Math.max(0, start - seekWindowSeconds) : 0;
  const accurateTrimStart = start > 0.5 ? start - fastSeekStart : 0;
  const inputSeekArgs = fastSeekStart > 0.5 ? ["-ss", fastSeekStart.toFixed(3)] : [];
  const outputTrimArgs = accurateTrimStart > 0.001 ? ["-ss", accurateTrimStart.toFixed(3)] : [];

  const requestedAudioStreamIndex = req.query.audioStreamIndex === undefined
    ? null
    : Number(req.query.audioStreamIndex);

  if (requestedAudioStreamIndex !== null && !Number.isFinite(requestedAudioStreamIndex)) {
    res.status(400).send("Ses stream index geçersiz.");
    return;
  }

  // İlk açılışta varsayılan sesi seçmek için uzak 4K dosyayı ayrıca ffprobe
  // etmemize gerek yok: 0:a:0 aynı seçimi doğrudan FFmpeg'e yaptırır. Parça
  // listesini yalnızca kullanıcı belirli bir ses akışı seçtiğinde bekle.
  // Böylece medya-info ve ses probe'u aynı 7 GB kaynağı yarış halinde okumaz.
  let selectedAudioTrack = {
    streamIndex: -1,
    streamSpecifier: "0:a:0",
    isDefault: true
  };
  if (requestedAudioStreamIndex !== null) {
    const media = await probeSessionMediaInfo(session);
    let audioTracks = getAudioTracksFromMediaInfo(media);
    if (audioTracks.length === 0) {
      audioTracks = await probeAudioTracks(session.url);
    }
    selectedAudioTrack = audioTracks.find(
      (track) => Number(track.streamIndex) === requestedAudioStreamIndex
    );
  }

  if (!selectedAudioTrack) {
    res.status(404).send("Seçilen ses parçası bulunamadı.");
    return;
  }

  const sourceBitRate = Number(
    session.metadata?.videoBitRate
    || session.metadata?.bitRate
    || 0
  ) || 0;
  const requestedPrerollSeconds = Math.max(0, Math.min(Number(req.query.preroll || 0) || 0, 20));
  const defaultPrerollSeconds = start <= 0.5
    // Fragmented MP4'ün ilk iki parçası oynatma için yeterli. 4K bölümde
    // 12 saniyeyi tamamen diske yazıp kapıyı sonra açmak ilk kareyi gereksiz
    // yere geciktiriyordu; devam tamponu açık bağlantıda büyümeye devam eder.
    ? sourceBitRate > 0 && sourceBitRate < 15_000_000 ? 3 : 4
    : sourceBitRate >= 35_000_000 ? 1 : 0.75;
  const prerollSeconds = requestedPrerollSeconds > 0
    ? requestedPrerollSeconds
    : defaultPrerollSeconds;

  session.stats.audioPrerollSeconds = 0;
  session.stats.audioPrerollTargetSeconds = prerollSeconds;
  session.stats.audioPrerollWaitMs = 0;
  session.stats.audioPrerollReason = "preparing-disk-spool";
  session.stats.audioSpoolActive = true;
  session.stats.audioSpoolBytes = 0;
  session.stats.audioSpoolServedBytes = 0;
  session.stats.audioSpoolLeadSeconds = 0;
  session.stats.audioSpoolSegmentCount = 0;
  session.stats.audioSpoolMode = "segmented-disk";

  res.setHeader("Content-Type", "video/mp4");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Accel-Buffering", "no");
  res.setHeader("X-Sali-Audio-Preroll-Target", String(prerollSeconds));
  res.setHeader("X-Sali-Audio-Spool", "segmented-disk");
  res.setHeader("X-Sali-Video-Mode", "video-copy-audio-aac");

  // For Zurg, the mounted range reader is measurably faster than the block
  // relay during FFmpeg keyframe seeks. Keep it behind the loopback endpoint:
  // when Media3 abandons the old seek, streamLocalFile destroys that exact
  // rclone read immediately instead of letting it starve the new position.
  const audioInputUrl = isLocalStreamSession(session) && !isZurgMountedPath(session.url)
    ? session.url
    : `http://127.0.0.1:${PORT}/api/real-debrid/stream/${encodeURIComponent(req.params.sessionId)}`
      + (isZurgMountedPath(session.url) ? "?transport=mount" : "");
  const reconnectArgs = isLocalStreamSession(session)
    ? []
    : ["-reconnect", "1", "-reconnect_streamed", "1", "-reconnect_delay_max", "5"];

  const spoolId = `${String(req.params.sessionId).replace(/[^a-zA-Z0-9_-]/g, "_")}-${randomUUID()}`;
  const spoolDirectory = path.join(AUDIO_REMUX_CACHE_PATH, spoolId);
  await fs.promises.mkdir(spoolDirectory, { recursive: true });

  // Validate the requested track and create the new spool before replacing a
  // currently healthy stream. The previous implementation killed playback at
  // route entry, then discovered an invalid track and returned an error.
  activeAudioTranscodes.get(audioTranscodeKey)?.();
  const releaseAudioForeground = beginForegroundStreamRequest();

  session.stats.transcodeSpawnAt = Date.now();
  let ffmpeg;
  try {
    ffmpeg = spawn(FFMPEG_PATH, [
    "-hide_banner",
    "-loglevel",
    "error",
    "-nostats",
    "-fflags",
    "+genpts",
    ...inputSeekArgs,
    ...reconnectArgs,
    "-i",
    audioInputUrl,
    ...outputTrimArgs,
    "-map",
    "0:v:0",
    "-map",
    String(selectedAudioTrack.streamSpecifier || `0:${selectedAudioTrack.streamIndex}`),
    "-c:v",
    "copy",
    "-c:a",
    "aac",
    "-b:a",
    "192k",
    "-ac",
    "2",
    "-af",
    "aresample=async=1:first_pts=0",
    "-avoid_negative_ts",
    "make_zero",
    "-muxpreload",
    "0",
    "-muxdelay",
    "0",
    "-movflags",
    "frag_keyframe+empty_moov+default_base_moof+omit_tfhd_offset",
    "-frag_duration",
    "2000000",
    "-flush_packets",
    "1",
    "-progress",
    "pipe:3",
    "-f",
    "mp4",
    "pipe:1"
    ], {
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe", "pipe"]
    });
  } catch (error) {
    releaseAudioForeground();
    await fs.promises.rm(spoolDirectory, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }

  let stderr = "";
  let progressBuffer = "";
  let producedSeconds = 0;
  let totalWrittenBytes = 0;
  let totalServedBytes = 0;
  let currentSegmentHandle = null;
  let currentSegmentPath = "";
  let currentSegmentBytes = 0;
  let segmentIndex = 0;
  let writerDone = false;
  let ffmpegClosed = false;
  let ffmpegExitCode = null;
  let ffmpegFailure = null;
  let resolveFfmpegClose = null;
  const ffmpegClosePromise = new Promise((resolve) => {
    resolveFfmpegClose = resolve;
  });
  let aborted = false;
  let gateOpened = false;
  let gateReason = "";
  let prerollTimeout = null;
  const completedSegments = [];
  const waiters = new Set();
  const prerollStartedAt = Date.now();

  const notifyWaiters = () => {
    for (const resolve of waiters) resolve();
    waiters.clear();
  };

  const waitForSpoolChange = (timeoutMs = 250) => new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      waiters.delete(finish);
      resolve();
    };
    const timer = setTimeout(finish, timeoutMs);
    waiters.add(finish);
  });

  const getEffectiveProducedSeconds = () => {
    const estimatedFromBytes = sourceBitRate > 0
      ? (totalWrittenBytes * 8) / sourceBitRate
      : 0;
    return Math.max(producedSeconds, estimatedFromBytes);
  };

  const updateSpoolStats = () => {
    const effectiveProducedSeconds = getEffectiveProducedSeconds();
    const estimatedServedSeconds = totalWrittenBytes > 0
      ? effectiveProducedSeconds * Math.min(1, totalServedBytes / totalWrittenBytes)
      : 0;
    const leadSeconds = Math.max(0, effectiveProducedSeconds - estimatedServedSeconds);

    session.stats.audioSpoolBytes = Math.max(0, totalWrittenBytes - totalServedBytes);
    session.stats.audioSpoolServedBytes = totalServedBytes;
    session.stats.audioSpoolLeadSeconds = leadSeconds;
    session.stats.audioSpoolSegmentCount = completedSegments.length + (currentSegmentBytes > 0 ? 1 : 0);
    notifyWaiters();
    return leadSeconds;
  };

  const openPrerollGate = (reason) => {
    if (gateOpened || aborted) return;
    gateOpened = true;
    gateReason = reason;
    if (prerollTimeout) {
      clearTimeout(prerollTimeout);
      prerollTimeout = null;
    }

    const effectiveProducedSeconds = getEffectiveProducedSeconds();
    session.stats.audioPrerollCount += 1;
    session.stats.audioPrerollBytes = totalWrittenBytes;
    session.stats.audioPrerollWaitMs = Math.max(1, Date.now() - prerollStartedAt);
    session.stats.audioPrerollSeconds = effectiveProducedSeconds;
    session.stats.audioPrerollReason = reason;
    updateSpoolStats();
  };

  const openCurrentSegment = async () => {
    if (currentSegmentHandle) return;
    currentSegmentPath = path.join(
      spoolDirectory,
      `${String(segmentIndex).padStart(6, "0")}.bin`
    );
    currentSegmentHandle = await fs.promises.open(currentSegmentPath, "w");
    currentSegmentBytes = 0;
  };

  const finalizeCurrentSegment = async () => {
    if (!currentSegmentHandle) return;
    const handle = currentSegmentHandle;
    const filePath = currentSegmentPath;
    const size = currentSegmentBytes;
    currentSegmentHandle = null;
    currentSegmentPath = "";
    currentSegmentBytes = 0;
    await handle.close();

    if (size > 0) {
      completedSegments.push({ filePath, size });
      segmentIndex += 1;
    } else {
      await fs.promises.unlink(filePath).catch(() => undefined);
    }
    updateSpoolStats();
  };

  const waitForLeadBudget = async () => {
    if (updateSpoolStats() < AUDIO_SPOOL_MAX_LEAD_SECONDS) return;
    while (!aborted && updateSpoolStats() > AUDIO_SPOOL_RESUME_LEAD_SECONDS) {
      await waitForSpoolChange(300);
    }
  };

  const appendToSpool = async (chunk) => {
    let offset = 0;
    while (!aborted && offset < chunk.length) {
      await openCurrentSegment();
      const available = AUDIO_SPOOL_SEGMENT_BYTES - currentSegmentBytes;
      const writeLength = Math.min(available, chunk.length - offset);
      const part = chunk.subarray(offset, offset + writeLength);
      await currentSegmentHandle.write(part, 0, part.length, null);
      currentSegmentBytes += part.length;
      totalWrittenBytes += part.length;
      offset += part.length;
      updateSpoolStats();

      if (currentSegmentBytes >= AUDIO_SPOOL_SEGMENT_BYTES) {
        await finalizeCurrentSegment();
      }
    }
  };

  const writeResponseChunk = (chunk) => new Promise((resolve, reject) => {
    if (aborted || res.destroyed || res.writableEnded) {
      resolve();
      return;
    }
    if (res.write(chunk)) {
      resolve();
      return;
    }
    const onDrain = () => {
      cleanup();
      resolve();
    };
    const onClose = () => {
      cleanup();
      resolve();
    };
    const onError = (error) => {
      cleanup();
      reject(error);
    };
    const cleanup = () => {
      res.off("drain", onDrain);
      res.off("close", onClose);
      res.off("error", onError);
    };
    res.once("drain", onDrain);
    res.once("close", onClose);
    res.once("error", onError);
  });

  const abortSpool = () => {
    if (aborted) return;
    aborted = true;
    releaseAudioForeground();
    if (prerollTimeout) clearTimeout(prerollTimeout);
    terminateChildProcessTree(ffmpeg);
    notifyWaiters();
  };
  activeAudioTranscodes.set(audioTranscodeKey, abortSpool);

  ffmpeg.stderr.on("data", (chunk) => {
    stderr += chunk.toString();
    if (stderr.length > 4000) stderr = stderr.slice(-4000);
  });

  ffmpeg.stdio[3]?.on("data", (chunk) => {
    progressBuffer += chunk.toString();
    const lines = progressBuffer.split(/\r?\n/);
    progressBuffer = lines.pop() || "";

    for (const line of lines) {
      const separatorIndex = line.indexOf("=");
      if (separatorIndex < 0) continue;
      const key = line.slice(0, separatorIndex);
      const value = line.slice(separatorIndex + 1);

      if (key === "out_time_us" || key === "out_time_ms") {
        const microseconds = Number(value || 0) || 0;
        producedSeconds = Math.max(producedSeconds, microseconds / 1_000_000);
      } else if (key === "out_time") {
        const match = value.match(/^(\d+):(\d+):(\d+(?:\.\d+)?)$/);
        if (match) {
          producedSeconds = Math.max(
            producedSeconds,
            Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3])
          );
        }
      }
    }

    updateSpoolStats();
    if (!gateOpened && getEffectiveProducedSeconds() >= prerollSeconds) {
      openPrerollGate("disk-media-time-target");
    }
  });

  ffmpeg.on("error", (error) => {
    ffmpegFailure = error;
    ffmpegClosed = true;
    writerDone = true;
    resolveFfmpegClose?.();
    notifyWaiters();
  });

  ffmpeg.on("close", (code) => {
    ffmpegClosed = true;
    ffmpegExitCode = code;
    resolveFfmpegClose?.();
    notifyWaiters();
  });

  prerollTimeout = setTimeout(() => {
    openPrerollGate("disk-timeout");
  }, AUDIO_PREROLL_MAX_WAIT_MS);

  const writerTask = (async () => {
    try {
      for await (const rawChunk of ffmpeg.stdout) {
        if (aborted) break;
        session.stats.transcodeFirstOutputAt = session.stats.transcodeFirstOutputAt || Date.now();
        await waitForLeadBudget();
        if (aborted) break;
        await appendToSpool(Buffer.from(rawChunk));
        if (!gateOpened && getEffectiveProducedSeconds() >= prerollSeconds) {
          openPrerollGate("disk-media-time-target");
        }
      }
      await finalizeCurrentSegment();
    } catch (error) {
      ffmpegFailure = error;
    } finally {
      writerDone = true;
      if (!gateOpened && totalWrittenBytes > 0) openPrerollGate("disk-writer-end");
      notifyWaiters();
    }
  })();

  const tailTask = (async () => {
    while (!aborted && !gateOpened) {
      if (writerDone && totalWrittenBytes <= 0) break;
      await waitForSpoolChange(200);
    }

    while (!aborted) {
      const segment = completedSegments.shift();
      if (!segment) {
        if (writerDone) break;
        await waitForSpoolChange(150);
        continue;
      }

      for await (const chunk of fs.createReadStream(segment.filePath, {
        highWaterMark: 1024 * 1024
      })) {
        if (aborted) break;
        await writeResponseChunk(chunk);
        totalServedBytes += chunk.length;
        updateSpoolStats();
      }

      await fs.promises.unlink(segment.filePath).catch(() => undefined);
      updateSpoolStats();
    }

    await writerTask;
    if (!ffmpegClosed) {
      await Promise.race([
        ffmpegClosePromise,
        new Promise((resolve) => setTimeout(resolve, 1500))
      ]);
    }

    if (aborted) return;
    if (ffmpegFailure) throw ffmpegFailure;
    if (ffmpegClosed && ffmpegExitCode !== 0) {
      throw new Error(stderr || `FFmpeg cikis kodu: ${ffmpegExitCode}`);
    }
    if (!res.writableEnded && !res.destroyed) res.end();
  })();

  req.on("aborted", abortSpool);
  res.on("close", () => {
    if (!res.writableEnded) abortSpool();
  });

  try {
    await tailTask;
  } catch (error) {
    if (!res.headersSent) {
      res.status(500).send(`AAC akisi hazirlanamadi: ${error.message}`);
    } else if (!res.destroyed && !res.writableEnded) {
      res.destroy(error);
    }
  } finally {
    abortSpool();
    if (activeAudioTranscodes.get(audioTranscodeKey) === abortSpool) {
      activeAudioTranscodes.delete(audioTranscodeKey);
    }
    await writerTask.catch(() => undefined);
    if (currentSegmentHandle) {
      await currentSegmentHandle.close().catch(() => undefined);
      currentSegmentHandle = null;
    }
    session.stats.audioSpoolActive = false;
    session.stats.audioSpoolLeadSeconds = Math.max(0, session.stats.audioSpoolLeadSeconds || 0);
    session.stats.audioPrerollReason = gateReason || session.stats.audioPrerollReason;
    await fs.promises.rm(spoolDirectory, { recursive: true, force: true }).catch(() => undefined);
  }
});

// Final API error boundary. Express 4 receives rejected promises through the
// registration wrapper at startup, so every unexpected backend failure ends
// with one bounded response instead of an unhandled rejection/hung socket.
app.use((error, req, res, _next) => {
  const message = String(error?.message || "Beklenmeyen sunucu hatası.");
  const aborted = error?.name === "AbortError" || /aborted|cancelled/i.test(message);
  const timedOut = /timed out|timeout/i.test(message);
  const requestedStatus = Number(error?.status || error?.statusCode || 0);
  const status = Number.isInteger(requestedStatus) && requestedStatus >= 400 && requestedStatus <= 599
    ? requestedStatus
    : timedOut
      ? 504
      : aborted
        ? 499
        : 500;

  if (!aborted || !req.aborted) {
    console.error("Unhandled request error:", req.method, canonicalizeRequestPath(req.path), message);
  }
  if (res.headersSent) {
    if (!res.writableEnded && !res.destroyed) res.destroy(error);
    return;
  }
  res.status(status).json({
    ok: false,
    error: status >= 500 ? "Sunucu isteği tamamlayamadı." : message,
    ...(process.env.NODE_ENV !== "production" && status >= 500 ? { detail: message } : {})
  });
});

if (process.env.NODE_ENV === "production") {
  const distPath = path.join(__dirname, "dist");
  app.use(express.static(distPath, {
    setHeaders: (res, filePath) => {
      const normalizedPath = filePath.replace(/\\/g, "/");

      if (normalizedPath.endsWith("/index.html") || normalizedPath.endsWith("/sw.js")) {
        res.setHeader("Cache-Control", "no-cache");
        return;
      }

      if (normalizedPath.includes("/assets/")) {
        res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
        return;
      }

      res.setHeader("Cache-Control", "public, max-age=86400");
    }
  }));
  app.get("*", (_req, res) => {
    res.setHeader("Cache-Control", "no-cache");
    res.sendFile(path.join(distPath, "index.html"));
  });
} else {
  const { createServer: createViteServer } = await import("vite");
  const hmrPort = await findAvailablePort(Number(process.env.HMR_PORT || 24678));
  const vite = await createViteServer({
    server: {
      middlewareMode: true,
      hmr: process.env.DISABLE_HMR === "true" ? false : { port: hmrPort },
      watch: process.env.DISABLE_HMR === "true" ? null : {
        ignored: ["**/data/**", "**/.cache/**"]
      }
    },
    appType: "spa"
  });
  app.use(vite.middlewares);
}

const httpServer = HOST
  ? app.listen(PORT, HOST, () => {
      console.log(`Sali Cinema RD server ready: http://${HOST}:${PORT}`);
    })
  : app.listen(PORT, () => {
      console.log(`Sali Cinema RD server ready: http://localhost:${PORT}`);
    });

httpServer.once("close", stopEpisodeIntroAnalysis);
process.once("exit", stopEpisodeIntroAnalysis);

export {
  app,
  httpServer,
  HOST,
  PORT,
  SYSTEM_CONTRACT_VERSION,
  SYSTEM_VERSION,
  createStreamSession,
  resolveNativePlaybackSource,
  recordNativeSourceSubtitles,
  recordNativeEpisodeIntro,
  stopEpisodeIntroAnalysis,
  touchEpisodeIntroPlayback,
  personalMediaLibrary,
  savePersonalMediaProgress,
  canonicalizeRequestPath,
  inspectAndroidApkCandidate,
  selectNewestAndroidApkCandidate,
  resolveAndroidDebugApk
};
