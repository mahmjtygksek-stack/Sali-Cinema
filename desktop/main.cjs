const {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  Tray,
  powerSaveBlocker,
  screen,
  shell
} = require("electron");
const { autoUpdater } = require("electron-updater");
const { spawn, spawnSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const dotenv = require("dotenv");
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { MediaBridgeController } = require("./media-bridge.cjs");
const DESKTOP_PACKAGE = require("../package.json");

// A packaged GUI process can inherit a pipe that closes immediately after a
// silent/startup launch. Electron's console then emits EPIPE and used to crash
// the whole backend before port 3210 opened. Swallow only that transport error;
// real startup failures are still written to the persistent startup log below.
for (const stream of [process.stdout, process.stderr]) {
  stream?.on?.("error", (error) => {
    if (error?.code !== "EPIPE") throw error;
  });
}

const APP_ID = "com.salicinema.desktop";
let DESKTOP_PORT = Number(process.env.SALI_DESKTOP_PORT || 3210);
const LOOPBACK_HOST = "127.0.0.1";
const UNIFIED_BACKEND_HOST = String(process.env.SALI_DESKTOP_HOST || "0.0.0.0").trim();
const SMOKE_MODE = process.env.SALI_DESKTOP_SMOKE === "1";
const SMOKE_OUTPUT = String(process.env.SALI_DESKTOP_SMOKE_OUTPUT || "").trim();
const SMOKE_SCREENSHOT = String(process.env.SALI_DESKTOP_SMOKE_SCREENSHOT || "").trim();
const NATIVE_SMOKE_MEDIA = String(process.env.SALI_DESKTOP_NATIVE_SMOKE_MEDIA || "").trim();
const NATIVE_SMOKE_SUBTITLE = String(process.env.SALI_DESKTOP_NATIVE_SMOKE_SUBTITLE || "").trim();
const NATIVE_SMOKE_PREVIEW = process.env.SALI_DESKTOP_NATIVE_SMOKE_PREVIEW === "1";
const NATIVE_SMOKE_OUTPUT = String(process.env.SALI_DESKTOP_NATIVE_SMOKE_OUTPUT || "").trim();
const NATIVE_SMOKE_HOLD_MS = Math.max(
  1_000,
  Number(process.env.SALI_DESKTOP_NATIVE_SMOKE_HOLD_MS || 6_000) || 6_000
);
const USER_DATA_OVERRIDE = String(process.env.SALI_DESKTOP_USER_DATA || "").trim();
const START_IN_BACKGROUND = process.argv.includes("--sali-background");

console.log("SALI_DESKTOP_BOOT main-loaded", {
  packaged: app.isPackaged,
  smoke: SMOKE_MODE,
  appPath: app.getAppPath()
});

let mainWindow = null;
let mainWindowReadyForDisplay = false;
let mainWindowShowRequested = false;
let tray = null;
let backendModule = null;
let desktopEnvironmentPath = "";
let mediaPowerBlockerId = null;
let quitting = false;
let currentZoomFactor = 1;
let mediaBridge = null;
let localLibraryReindexTimer = null;
let nativePlayerHostProcess = null;
let nativePlayerHostHandle = "";
let nativePlayerOverlayWindow = null;
let nativePlayerOverlayCleanup = null;
let nativePlayerOverlaySessionId = "";
let nativePlayerOverlayContext = null;
let nativePlayerWindowMode = null;
let nativePlayerWindowCommand = Promise.resolve();
let nativePlayerRun = null;
const intentionallyClosedNativeOverlays = new WeakSet();
let desktopUpdateTimer = null;
let desktopUpdateState = {
  status: "disabled",
  version: "",
  percent: 0,
  error: ""
};

app.enableSandbox();
app.commandLine.appendSwitch("disable-renderer-backgrounding");
app.commandLine.appendSwitch("disable-background-timer-throttling");
if (USER_DATA_OVERRIDE) {
  app.setPath("userData", path.resolve(USER_DATA_OVERRIDE));
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}

const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

const NATIVE_SUBTITLE_EXTENSIONS = new Set([".srt", ".vtt", ".ass", ".ssa"]);
const NATIVE_SUBTITLE_MANIFEST_NAME = "subtitle-manifest.json";
const normalizeNativeSubtitleDelay = (value) => typeof value === "number" && Number.isFinite(value)
  && Math.abs(value) <= 120 ? value : 0;
const isNativeSubtitleKey = (value) => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const hashNativeSubtitleIdentity = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const normalizeNativeSubtitleScopes = (value) => Object.fromEntries(
  Object.entries(value && typeof value === "object" && !Array.isArray(value) ? value : {})
    .filter(([key, seconds]) => isNativeSubtitleKey(key) && typeof seconds === "number"
      && Number.isFinite(seconds) && Math.abs(seconds) <= 120)
);
const normalizeNativeSubtitleSelections = (value) => Object.fromEntries(
  Object.entries(value && typeof value === "object" && !Array.isArray(value) ? value : {})
    .filter(([key, selection]) => isNativeSubtitleKey(key) && selection && typeof selection === "object"
      && typeof selection.disabled === "boolean" && (selection.disabled || isNativeSubtitleKey(selection.trackKey)))
    .map(([key, selection]) => [key, {
      disabled: selection.disabled,
      ...(isNativeSubtitleKey(selection.trackKey) ? { trackKey: selection.trackKey } : {}),
      ...(Number.isSafeInteger(selection.embeddedId) && selection.embeddedId > 0 ? { embeddedId: selection.embeddedId } : {}),
      ...(typeof selection.externalName === "string" && selection.externalName === path.basename(selection.externalName)
        && selection.externalName ? { externalName: selection.externalName } : {})
    }])
);

// Relay URLs contain a new session ID on every play. Use release metadata, and
// include the actual file version for local files, without persisting paths.
const getNativeSubtitleSourceKey = (source = {}) => {
  const filename = String(source.filename || "").trim();
  const size = source.filesize;
  if (!filename || filename.length > 4096 || !Number.isSafeInteger(size) || size <= 0) return "";
  const identity = [filename, size];
  if (source.playbackMode === "local-file") {
    try {
      const file = path.resolve(String(source.path || ""));
      const stat = fs.statSync(file);
      if (!stat.isFile() || stat.size !== size || !Number.isFinite(stat.mtimeMs)) return "";
      identity.push(process.platform === "win32" ? file.toLowerCase() : file, stat.mtimeMs);
    } catch { return ""; }
  }
  return hashNativeSubtitleIdentity(identity);
};

const sanitizeNativeSubtitleSegment = (value = "") => String(value || "")
  .normalize("NFKD")
  .replace(/[\u0300-\u036f]/g, "")
  .replace(/[^a-z0-9._-]+/gi, "-")
  .replace(/-+/g, "-")
  .replace(/^[-_.]+|[-_.]+$/g, "")
  .slice(0, 96) || "media";

const getNativeSubtitleIdentity = (context = {}) => {
  const mediaType = String(context.mediaType || context.type || "movie").toLowerCase() === "show" ? "show" : "movie";
  const tmdbId = Math.max(0, Number(context.tmdbId || 0) || 0);
  if (mediaType === "show") {
    const season = Math.max(0, Number(context.seasonNumber || 0) || 0);
    const episode = Math.max(0, Number(context.episodeNumber || 0) || 0);
    return `show-${tmdbId || sanitizeNativeSubtitleSegment(context.title)}-s${String(season).padStart(2, "0")}-e${String(episode).padStart(2, "0")}`;
  }
  return `movie-${tmdbId || sanitizeNativeSubtitleSegment(context.title)}-${Math.max(0, Number(context.year || 0) || 0)}`;
};

const getNativeSubtitleDirectory = (context = {}) => path.join(
  app.getPath("userData"),
  "external-subtitles",
  sanitizeNativeSubtitleSegment(getNativeSubtitleIdentity(context))
);

const getNativeSubtitleManifestPath = (context = {}) => path.join(
  getNativeSubtitleDirectory(context),
  NATIVE_SUBTITLE_MANIFEST_NAME
);

const readNativeSubtitleManifest = (context = {}) => {
  const manifestPath = getNativeSubtitleManifestPath(context);
  try {
    const parsed = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    const preferredName = path.basename(String(parsed?.preferred || ""));
    return {
      version: 2,
      preferred: preferredName ? sanitizeNativeSubtitleSegment(preferredName) : "",
      disabled: Boolean(parsed?.disabled),
      delaySeconds: normalizeNativeSubtitleDelay(parsed?.delaySeconds),
      entries: parsed?.entries && typeof parsed.entries === "object" ? parsed.entries : {},
      scopedDelays: normalizeNativeSubtitleScopes(parsed?.scopedDelays),
      sourceSelections: normalizeNativeSubtitleSelections(parsed?.sourceSelections)
    };
  } catch {
    return { version: 2, preferred: "", disabled: false, delaySeconds: 0, entries: {}, scopedDelays: {}, sourceSelections: {} };
  }
};

const writeNativeSubtitleManifest = (context = {}, manifest = {}) => {
  const directory = getNativeSubtitleDirectory(context);
  fs.mkdirSync(directory, { recursive: true });
  const manifestPath = getNativeSubtitleManifestPath(context);
  const temporaryPath = `${manifestPath}.${process.pid}.${Date.now()}.tmp`;
  const preferredName = path.basename(String(manifest.preferred || ""));
  const payload = {
    version: 2,
    preferred: preferredName ? sanitizeNativeSubtitleSegment(preferredName) : "",
    disabled: Boolean(manifest.disabled),
    delaySeconds: normalizeNativeSubtitleDelay(manifest.delaySeconds),
    entries: manifest.entries && typeof manifest.entries === "object" ? manifest.entries : {},
    scopedDelays: normalizeNativeSubtitleScopes(manifest.scopedDelays),
    sourceSelections: normalizeNativeSubtitleSelections(manifest.sourceSelections)
  };
  fs.writeFileSync(temporaryPath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  fs.renameSync(temporaryPath, manifestPath);
  return payload;
};

const decodeNativeSubtitleBuffer = (buffer) => {
  const source = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || "");
  if (source.length >= 2 && source[0] === 0xff && source[1] === 0xfe) {
    return source.subarray(2).toString("utf16le");
  }
  if (source.length >= 2 && source[0] === 0xfe && source[1] === 0xff) {
    const body = Buffer.from(source.subarray(2));
    for (let index = 0; index + 1 < body.length; index += 2) {
      const first = body[index];
      body[index] = body[index + 1];
      body[index + 1] = first;
    }
    return body.toString("utf16le");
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

const normalizeNativeSubtitleFile = (filePath) => {
  const resolvedPath = path.resolve(String(filePath || ""));
  const extension = path.extname(resolvedPath).toLowerCase();
  if (!NATIVE_SUBTITLE_EXTENSIONS.has(extension)) {
    throw new Error("Yalnız SRT, VTT, ASS veya SSA altyazı dosyası eklenebilir.");
  }
  const stat = fs.statSync(resolvedPath);
  if (!stat.isFile() || stat.size < 1 || stat.size > 6 * 1024 * 1024) {
    throw new Error("Altyazı dosyası boş veya 6 MB sınırını aşıyor.");
  }
  const normalizedText = decodeNativeSubtitleBuffer(fs.readFileSync(resolvedPath))
    .replace(/^\uFEFF/, "")
    .replace(/\u0000/g, "")
    .replace(/\r\n?/g, "\n")
    .trim();
  const hasTimedCue = /(?:^|\n)\s*(?:\d+\s*\n\s*)?\d{1,2}:\d{2}(?::\d{2})?[,.]\d{2,3}\s*-->\s*\d{1,2}:\d{2}(?::\d{2})?[,.]\d{2,3}/m.test(normalizedText);
  const hasAssEvents = /(?:^|\n)\s*\[Events\]\s*(?:\n|$)/i.test(normalizedText)
    && /(?:^|\n)\s*Dialogue\s*:/i.test(normalizedText);
  if ((extension === ".srt" || extension === ".vtt") ? !hasTimedCue : !hasAssEvents) {
    throw new Error("Seçilen dosyada geçerli altyazı zaman kodları bulunamadı.");
  }
  const bytes = Buffer.from(`${normalizedText}\n`, "utf8");
  return {
    bytes,
    extension,
    hash: createHash("sha256").update(bytes).digest("hex")
  };
};

const listPersistedNativeSubtitles = (context = {}) => {
  const directory = getNativeSubtitleDirectory(context);
  if (!fs.existsSync(directory)) return [];
  return fs.readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && NATIVE_SUBTITLE_EXTENSIONS.has(path.extname(entry.name).toLowerCase()))
    .map((entry) => path.join(directory, entry.name))
    .filter((filePath) => {
      try {
        const stat = fs.statSync(filePath);
        return stat.isFile() && stat.size > 0 && stat.size <= 6 * 1024 * 1024;
      } catch {
        return false;
      }
    });
};

const getPreferredPersistedNativeSubtitle = (context = {}) => {
  const manifest = readNativeSubtitleManifest(context);
  const selection = manifest.sourceSelections[context.sourceKey];
  // An unscoped legacy preference may belong to another cut of the movie.
  if (!selection || selection.disabled || !selection.externalName) return "";
  const candidate = path.join(getNativeSubtitleDirectory(context), path.basename(selection.externalName));
  try {
    const stat = fs.statSync(candidate);
    return stat.isFile() && stat.size > 0 && NATIVE_SUBTITLE_EXTENSIONS.has(path.extname(candidate).toLowerCase())
      ? candidate
      : "";
  } catch {
    return "";
  }
};

const nativeSubtitleTrackHashCache = new Map();
const getNativeSubtitleTrackKey = (context = {}, track) => {
  if (!track || track.type !== "sub" || !Number.isSafeInteger(track.id) || track.id <= 0) return "";
  if (track.external === false && !track.externalFilename) {
    return hashNativeSubtitleIdentity(["embedded", track.id, String(track.lang || ""), String(track.title || ""), String(track.codec || "")]);
  }
  if (!track.externalFilename) return "";
  try {
    const file = path.resolve(track.externalFilename);
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size < 1 || stat.size > 6 * 1024 * 1024) return "";
    const directory = path.resolve(getNativeSubtitleDirectory(context));
    const relative = path.relative(directory, file);
    const imported = relative && !relative.startsWith("..") && !path.isAbsolute(relative)
      ? readNativeSubtitleManifest(context).entries[path.basename(file)] : null;
    let contentHash = isNativeSubtitleKey(imported?.hash) ? imported.hash : "";
    if (!contentHash) {
      const cacheKey = process.platform === "win32" ? file.toLowerCase() : file;
      const cached = nativeSubtitleTrackHashCache.get(cacheKey);
      contentHash = cached?.size === stat.size && cached?.modifiedAt === stat.mtimeMs ? cached.hash : "";
      if (!contentHash) {
        contentHash = normalizeNativeSubtitleFile(file).hash;
        if (nativeSubtitleTrackHashCache.size >= 128) nativeSubtitleTrackHashCache.clear();
        nativeSubtitleTrackHashCache.set(cacheKey, { size: stat.size, modifiedAt: stat.mtimeMs, hash: contentHash });
      }
    }
    return hashNativeSubtitleIdentity(["external", contentHash]);
  } catch { return ""; }
};

const getNativeSubtitleSyncKey = (context = {}, snapshot) => {
  if (!isNativeSubtitleKey(context.sourceKey) || snapshot?.active !== true || snapshot.pathStable !== true
    || snapshot.tracksLoaded !== true || !Array.isArray(snapshot.tracks)) return "";
  const track = snapshot.tracks.find((entry) => entry?.type === "sub" && String(entry.id) === String(snapshot.subtitleId));
  const trackKey = getNativeSubtitleTrackKey(context, track);
  return trackKey ? hashNativeSubtitleIdentity([context.sourceKey, trackKey]) : "";
};

const inferNativeSubtitleLanguage = (fileName = "") => {
  const normalized = String(fileName || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  if (/(?:^|[._\s-])(tr|tur|turkce|turkish)(?:[._\s-]|$)/.test(normalized)) return "tr";
  if (/(?:^|[._\s-])(en|eng|english)(?:[._\s-]|$)/.test(normalized)) return "en";
  return "";
};
const fetchWithDeadline = (url, init = {}, timeoutMs = 15_000) => {
  const timeoutSignal = AbortSignal.timeout(Math.max(1_000, Number(timeoutMs) || 15_000));
  const parentSignal = init.signal || null;
  const signal = parentSignal
    ? AbortSignal.any([parentSignal, timeoutSignal])
    : timeoutSignal;
  return fetch(url, { ...init, signal });
};

const setFullScreenAndWait = async (window, value) => {
  if (!window || window.isDestroyed() || window.isFullScreen() === value) return;
  const eventName = value ? "enter-full-screen" : "leave-full-screen";
  const transition = new Promise((resolve) => window.once(eventName, resolve));
  window.setFullScreen(value);
  await Promise.race([transition, delay(1_200)]);
};

const setKioskAndWait = async (window, value) => {
  if (!window || window.isDestroyed() || window.isKiosk() === value) return;
  window.setKiosk(value);
  await delay(180);
};

// Window controls retain the same player/pipe; only its existing host bounds change.
const isNativePlayerForeground = (parent, overlay = nativePlayerOverlayWindow) => {
  if (!parent || parent.isDestroyed() || !parent.isVisible() || parent.isMinimized()) return false;
  const focused = BrowserWindow.getFocusedWindow();
  return focused === parent || Boolean(overlay && !overlay.isDestroyed() && focused === overlay);
};

const controlNativePlayerWindow = async (mode, action) => {
  const window = mode?.window;
  const assertActive = () => {
    if (quitting || mode !== nativePlayerWindowMode || !window || window.isDestroyed()) {
      throw new Error("Oynatıcı penceresi etkin değil.");
    }
  };
  assertActive();
  const leavePip = async () => {
    const saved = mode.beforePip;
    if (!mode.pip || !saved) return;
    window.setMinimumSize(...saved.minimumSize);
    window.setBounds(saved.bounds, false);
    await setFullScreenAndWait(window, saved.fullscreen);
    assertActive();
    await setKioskAndWait(window, saved.kiosk);
    assertActive();
    if (saved.maximized && !saved.fullscreen) window.maximize();
    window.setAlwaysOnTop(false);
    mode.pip = false;
    mode.beforePip = null;
  };
  mode.boundsChanged = true;
  if (action === "toggle-pip") {
    if (mode.pip) await leavePip();
    else {
      mode.beforePip = {
        fullscreen: window.isFullScreen(), kiosk: window.isKiosk(),
        bounds: window.isFullScreen() ? window.getNormalBounds() : window.getBounds(),
        minimumSize: window.getMinimumSize(), maximized: window.isMaximized()
      };
      await setKioskAndWait(window, false);
      assertActive();
      await setFullScreenAndWait(window, false);
      assertActive();
      if (window.isMaximized()) window.unmaximize();
      window.setMinimumSize(360, 203);
      const area = screen.getDisplayMatching(window.getBounds()).workArea;
      const width = Math.min(640, Math.max(360, area.width - 48));
      const height = Math.min(Math.round(width * 9 / 16), Math.max(203, area.height - 48));
      window.setBounds({ x: area.x + area.width - width - 24, y: area.y + area.height - height - 24, width, height }, false);
      window.setAlwaysOnTop(true, "floating");
      mode.pip = true;
    }
  } else if (action === "toggle-fullscreen") {
    const wasPip = mode.pip;
    if (wasPip) await leavePip();
    const fullscreen = wasPip || !window.isFullScreen();
    await setKioskAndWait(window, false);
    assertActive();
    await setFullScreenAndWait(window, fullscreen);
    assertActive();
    if (!fullscreen) window.setBounds(mode.windowedBounds, false);
    window.setAlwaysOnTop(false);
  } else throw new Error("Geçersiz pencere komutu.");
  if (isNativePlayerForeground(window)) nativePlayerOverlayWindow?.moveTop();
  return true;
};

const getMpvParentWindowHandle = (window) => {
  if (process.platform !== "win32" || !window || window.isDestroyed()) return "";
  const handle = window.getNativeWindowHandle();
  if (!Buffer.isBuffer(handle) || handle.length < 4) return "";

  // mpv's Win32 --wid contract expects the HWND value cast to uint32_t.
  return String(handle.readUInt32LE(0));
};

const nativeVideoHostExecutable = () => (
  app.isPackaged
    ? path.join(process.resourcesPath, "native-video-host", "SaliVideoHost.exe")
    : path.join(app.getAppPath(), "desktop", "native-video-host", "SaliVideoHost.exe")
);

const destroyNativePlayerHost = async () => {
  const host = nativePlayerHostProcess;
  nativePlayerHostProcess = null;
  nativePlayerHostHandle = "";
  if (!host || host.exitCode !== null) return;

  const exited = new Promise((resolve) => host.once("close", resolve));
  try {
    host.stdin?.write("close\n");
    host.stdin?.end();
  } catch {
    // The process may already be closing.
  }

  await Promise.race([exited, delay(800)]);
  if (host.exitCode === null && !host.killed) host.kill();
};

const createNativePlayerHost = async (parent) => {
  await destroyNativePlayerHost();
  if (!parent || parent.isDestroyed()) return null;

  const executablePath = nativeVideoHostExecutable();
  if (!fs.existsSync(executablePath)) {
    throw new Error("Sali Cinema yerel video yüzeyi bulunamadı.");
  }

  const ownerHandle = getMpvParentWindowHandle(parent);
  if (!ownerHandle) throw new Error("Sali Cinema ana pencere kimliği alınamadı.");

  const dipBounds = parent.getBounds();
  const hostBounds = process.platform === "win32"
    ? screen.dipToScreenRect(parent, dipBounds)
    : dipBounds;
  const host = spawn(executablePath, [
    ownerHandle,
    String(hostBounds.x),
    String(hostBounds.y),
    String(hostBounds.width),
    String(hostBounds.height)
  ], {
    windowsHide: true,
    stdio: ["pipe", "pipe", "pipe"]
  });

  nativePlayerHostProcess = host;
  const handle = await new Promise((resolve, reject) => {
    let output = "";
    let settled = false;
    const timeout = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error("Yerel video yüzeyi zamanında hazırlanamadı."));
    }, 5_000);

    const finish = (callback) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      callback();
    };

    host.once("error", (error) => finish(() => reject(error)));
    host.once("close", (code) => finish(() => {
      reject(new Error(`Yerel video yüzeyi beklenmedik biçimde kapandı (${code}).`));
    }));
    host.stdout?.on("data", (chunk) => {
      output += chunk.toString();
      const match = output.match(/HWND=(\d+)/);
      if (match) finish(() => resolve(match[1]));
    });
  }).catch(async (error) => {
    await destroyNativePlayerHost();
    throw error;
  });

  nativePlayerHostHandle = String(handle);
  host.stderr?.on("data", (chunk) => {
    const logPath = path.join(app.getPath("userData"), "native-video-host.log");
    fs.appendFile(logPath, chunk, () => {});
  });
  host.once("close", () => {
    if (nativePlayerHostProcess !== host) return;
    nativePlayerHostProcess = null;
    nativePlayerHostHandle = "";
    if (!quitting && mediaBridge?.getState().nativePlayerActive) {
      const run = nativePlayerRun;
      if (run) run.cancelled = true;
      nativePlayerWindowMode = null;
      void stopNativePlayerRun(run).catch(() => {});
    }
  });
  return { process: host, handle: nativePlayerHostHandle };
};

const destroyNativePlayerOverlay = () => {
  const overlay = nativePlayerOverlayWindow;
  nativePlayerOverlayWindow = null;
  nativePlayerOverlaySessionId = "";
  nativePlayerOverlayContext = null;
  nativePlayerOverlayCleanup?.();
  nativePlayerOverlayCleanup = null;
  if (!overlay || overlay.isDestroyed()) return;

  intentionallyClosedNativeOverlays.add(overlay);
  overlay.close();
};

const stopNativePlayerRun = (run) => {
  if (!run || nativePlayerRun !== run) return Promise.resolve();
  if (!run.stopPromise) {
    run.stopPromise = (async () => {
      try {
        await mediaBridge?.stopNativePlayer();
      } finally {
        if (nativePlayerRun === run) {
          destroyNativePlayerOverlay();
          await destroyNativePlayerHost();
        }
      }
    })();
  }
  return run.stopPromise;
};

const linkNativeVideoBelowOverlay = (overlay) => {
  if (
    !overlay
    || overlay.isDestroyed()
    || !nativePlayerHostProcess
    || nativePlayerHostProcess.exitCode !== null
  ) {
    return false;
  }
  const overlayHandle = getMpvParentWindowHandle(overlay);
  if (!overlayHandle) return false;
  try {
    nativePlayerHostProcess.stdin?.write(`overlay ${overlayHandle}\n`);
    return true;
  } catch {
    return false;
  }
};

const createNativePlayerOverlay = async (parent, {
  title = "Sali Cinema",
  sessionId = "",
  previewImage = "",
  tmdbId = 0,
  mediaType = "movie",
  originalTitle = "",
  year = 0,
  posterUrl = "",
  runtimeSeconds = 0,
  seasonNumber = 0,
  episodeNumber = 0,
  sourceLabel = "",
  sourceFilename = "",
  sourceKey = "",
  introWindow = null
} = {}) => {
  destroyNativePlayerOverlay();
  if (!parent || parent.isDestroyed()) return null;
  nativePlayerOverlaySessionId = String(sessionId || "").trim();
  nativePlayerOverlayContext = {
    title: String(title || "Sali Cinema"),
    tmdbId: Number(tmdbId || 0) || 0,
    mediaType: String(mediaType || "movie"),
    year: Number(year || 0) || 0,
    seasonNumber: Number(seasonNumber || 0) || 0,
    episodeNumber: Number(episodeNumber || 0) || 0,
    sourceKey: isNativeSubtitleKey(sourceKey) ? sourceKey : ""
  };

  const bounds = parent.getContentBounds();
  const overlay = new BrowserWindow({
    parent,
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    show: false,
    transparent: true,
    frame: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    // skipTaskbar alone does not exclude a Windows window from Alt+Tab.
    ...(process.platform === "win32" ? { type: "toolbar" } : {}),
    hasShadow: false,
    roundedCorners: false,
    backgroundColor: "#00000000",
    title: "Sali Cinema Oynatıcı",
    webPreferences: {
      preload: path.join(app.getAppPath(), "desktop", "player-overlay-preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      partition: "persist:sali-cinema",
      sandbox: true,
      webSecurity: true,
      backgroundThrottling: false,
      spellcheck: false
    }
  });

  nativePlayerOverlayWindow = overlay;
  overlay.setMenuBarVisibility(false);

  const syncBounds = () => {
    if (overlay.isDestroyed() || parent.isDestroyed()) return;
    overlay.setBounds(parent.getContentBounds(), false);
  };
  const focusWithParent = () => {
    if (overlay.isDestroyed() || !isNativePlayerForeground(parent, overlay)) return;
    if (!overlay.isVisible()) overlay.showInactive();
    if (!overlay.isFocused()) overlay.focus();
    overlay.moveTop();
    linkNativeVideoBelowOverlay(overlay);
  };
  const hideWithParent = () => {
    if (!overlay.isDestroyed()) overlay.hide();
  };
  const showWithParent = () => {
    if (overlay.isDestroyed() || parent.isDestroyed() || !parent.isVisible() || parent.isMinimized()) return;
    syncBounds();
    overlay.showInactive();
    focusWithParent();
    linkNativeVideoBelowOverlay(overlay);
  };
  parent.on("move", syncBounds);
  parent.on("resize", syncBounds);
  parent.on("minimize", hideWithParent);
  parent.on("hide", hideWithParent);
  parent.on("restore", showWithParent);
  parent.on("show", showWithParent);
  parent.on("focus", focusWithParent);
  nativePlayerOverlayCleanup = () => {
    if (parent.isDestroyed()) return;
    parent.removeListener("move", syncBounds);
    parent.removeListener("resize", syncBounds);
    parent.removeListener("minimize", hideWithParent);
    parent.removeListener("hide", hideWithParent);
    parent.removeListener("restore", showWithParent);
    parent.removeListener("show", showWithParent);
    parent.removeListener("focus", focusWithParent);
  };

  overlay.once("closed", () => {
    const current = nativePlayerOverlayWindow === overlay;
    if (current) {
      nativePlayerOverlayWindow = null;
      nativePlayerOverlaySessionId = "";
      nativePlayerOverlayContext = null;
      nativePlayerOverlayCleanup?.();
      nativePlayerOverlayCleanup = null;
    }
    if (current && !intentionallyClosedNativeOverlays.has(overlay) && mediaBridge?.getState().nativePlayerActive) {
      const run = nativePlayerRun;
      if (run) run.cancelled = true;
      nativePlayerWindowMode = null;
      void stopNativePlayerRun(run).catch(() => {});
    }
  });

  await overlay.loadFile(path.join(app.getAppPath(), "desktop", "player-overlay.html"), {
    query: {
      title: String(title || "Sali Cinema"),
      sessionId: nativePlayerOverlaySessionId,
      previewImage: String(previewImage || ""),
      previewFrameBase: nativePlayerOverlaySessionId
        ? `http://${LOOPBACK_HOST}:${DESKTOP_PORT}/api/real-debrid/preview-frame/${encodeURIComponent(nativePlayerOverlaySessionId)}?t=`
        : "",
      tmdbId: String(Number(tmdbId || 0) || 0),
      mediaType: String(mediaType || "movie"),
      originalTitle: String(originalTitle || ""),
      year: String(Number(year || 0) || 0),
      posterUrl: String(posterUrl || ""),
      runtimeSeconds: String(Number(runtimeSeconds || 0) || 0),
      seasonNumber: String(Number(seasonNumber || 0) || 0),
      episodeNumber: String(Number(episodeNumber || 0) || 0),
      sourceLabel: String(sourceLabel || "").trim().slice(0, 100),
      sourceFilename: String(sourceFilename || "").trim().slice(0, 240),
      introWindow: introWindow ? JSON.stringify(introWindow) : ""
    }
  });
  if (overlay.isDestroyed() || parent.isDestroyed() || quitting || nativePlayerOverlayWindow !== overlay) return null;
  syncBounds();
  showWithParent();
  return overlay;
};

const isPortAvailable = (port) => new Promise((resolve) => {
  const tester = net.createServer();
  tester.unref();
  tester.once("error", () => resolve(false));
  tester.listen({ host: LOOPBACK_HOST, port, exclusive: true }, () => {
    tester.close(() => resolve(true));
  });
});

const waitForServer = async (url, timeoutMs = 20_000) => {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;

  while (Date.now() < deadline) {
    try {
      const response = await fetchWithDeadline(url, { cache: "no-store" }, 2_000);
      if (response.ok) return;
      lastError = new Error(`HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await delay(150);
  }

  throw new Error(`Masaüstü sunucusu başlatılamadı: ${lastError?.message || "zaman aşımı"}`);
};

const replaceAsarWithUnpacked = (candidate) => {
  if (!candidate) return "";
  const unpacked = candidate.replace(
    `${path.sep}app.asar${path.sep}`,
    `${path.sep}app.asar.unpacked${path.sep}`
  );
  return fs.existsSync(unpacked) ? unpacked : candidate;
};

const ensureRuntimeDirectories = (runtimeRoot) => {
  [
    "data",
    "data/subtitles",
    "ai-subtitle/library/subtitles",
    "ai-subtitle/review"
  ].forEach((relativePath) => {
    fs.mkdirSync(path.join(runtimeRoot, relativePath), { recursive: true });
  });

  const bindingsPath = path.join(runtimeRoot, "data", "real-debrid-sources.json");
  if (!fs.existsSync(bindingsPath)) {
    fs.writeFileSync(bindingsPath, "{}\n", "utf8");
  }
};

const restrictUserOnlyFile = (filePath) => {
  if (process.platform !== "win32" || !filePath || !fs.existsSync(filePath)) return;
  const account = [process.env.USERDOMAIN, process.env.USERNAME].filter(Boolean).join("\\");
  if (!account) return;
  try {
    const result = require("node:child_process").spawnSync("icacls.exe", [
      filePath,
      "/inheritance:r",
      "/grant:r",
      `${account}:(F)`
    ], {
      windowsHide: true,
      stdio: "ignore",
      timeout: 5_000
    });
    if (result.error) console.warn("desktop.env izinleri daraltılamadı", result.error.message);
  } catch (error) {
    console.warn("desktop.env izinleri daraltılamadı", error);
  }
};

const loadDesktopEnvironment = (runtimeRoot) => {
  const environmentPath = path.join(runtimeRoot, "desktop.env");
  if (!fs.existsSync(environmentPath)) {
    const example = [
      "# Sali Cinema masaüstü ayarları",
      "# TMDB_TOKEN=",
      "# REAL_DEBRID_TOKEN=",
      "# LOCAL_LIBRARY_ROOTS=Z:\\\\__all__",
      "# Yeni kurulumlarda medya/cache klasörü uygulamanın veri klasöründedir.",
      "# Mevcut D:\\\\SaliCinema klasörü varsa kullanılmaya devam eder.",
      "# SALI_MEDIA_BRIDGE_ROOT=D:\\\\SaliCinema",
      "# MPV_PATH=",
      "# SALI_CACHE_TOTAL_GB=80",
      "# SALI_CACHE_MIN_FREE_GB=50",
      "# OPENSUBTITLES_API_KEY=",
      "# OPENAI_API_KEY=",
      ""
    ].join("\n");
    fs.writeFileSync(environmentPath, example, "utf8");
  }
  restrictUserOnlyFile(environmentPath);

  if (!app.isPackaged) {
    dotenv.config({
      path: path.join(app.getAppPath(), ".env.local"),
      override: false
    });
  }
  dotenv.config({ path: environmentPath, override: true });
  return environmentPath;
};

const persistDesktopEnvironmentValue = (key, value) => {
  const cleanKey = String(key || "").trim();
  const cleanValue = String(value || "").trim();
  if (!desktopEnvironmentPath || !/^[A-Z0-9_]+$/.test(cleanKey) || !cleanValue) return false;

  const current = fs.existsSync(desktopEnvironmentPath)
    ? fs.readFileSync(desktopEnvironmentPath, "utf8")
    : "";
  const line = `${cleanKey}=${cleanValue}`;
  const pattern = new RegExp(`^${cleanKey}\\s*=.*$`, "m");
  const next = pattern.test(current)
    ? current.replace(pattern, line)
    : `${current.replace(/\\s*$/, "")}\n${line}\n`;
  if (next === current) return true;

  fs.mkdirSync(path.dirname(desktopEnvironmentPath), { recursive: true });
  fs.writeFileSync(desktopEnvironmentPath, next, "utf8");
  restrictUserOnlyFile(desktopEnvironmentPath);
  return true;
};

const configureBundledMediaTools = async () => {
  const bundledMpvPath = process.resourcesPath
    && path.join(process.resourcesPath, "tools", "mpv", "mpv.exe");
  if (!process.env.MPV_PATH && bundledMpvPath && fs.existsSync(bundledMpvPath)) {
    process.env.MPV_PATH = bundledMpvPath;
  }

  if (!process.env.FFMPEG_PATH) {
    const ffmpegModule = await import("ffmpeg-static");
    process.env.FFMPEG_PATH = replaceAsarWithUnpacked(ffmpegModule.default);
  }

  if (!process.env.FFPROBE_PATH) {
    const ffprobeModule = await import("ffprobe-static");
    const ffprobeCandidate = ffprobeModule.default?.path || ffprobeModule.default;
    process.env.FFPROBE_PATH = replaceAsarWithUnpacked(ffprobeCandidate);
  }
};

const notifyMediaBridgeState = (state) => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send("media-bridge:state-changed", state);
};

const reindexLocalLibrary = async () => {
  if (!mediaBridge?.getState().mountReady) return false;

  try {
    const response = await fetchWithDeadline(`http://${LOOPBACK_HOST}:${DESKTOP_PORT}/api/local-library/reindex`, {
      method: "POST",
      headers: { "Content-Type": "application/json" }
    }, 30_000);
    return response.ok;
  } catch {
    return false;
  }
};

const startLocalLibraryRefreshLoop = () => {
  if (localLibraryReindexTimer) clearInterval(localLibraryReindexTimer);
  localLibraryReindexTimer = setInterval(() => {
    void reindexLocalLibrary();
  }, 2 * 60 * 1000);
  localLibraryReindexTimer.unref?.();
};

const startMediaBridge = async (token) => {
  if (!mediaBridge) return null;
  const state = await mediaBridge.start(token);
  if (state.mountReady) {
    await reindexLocalLibrary();
  }
  return state;
};

const startBackend = async () => {
  DESKTOP_PORT = await require("./backend-port.cjs").chooseBackendPort(DESKTOP_PORT, UNIFIED_BACKEND_HOST);
  if (!(await isPortAvailable(DESKTOP_PORT))) {
    throw new Error(
      `${DESKTOP_PORT} portu kullanımda. Açık kalan Sali Cinema sürecini kapatıp tekrar deneyin.`
    );
  }

  const runtimeRoot = app.getPath("userData");
  ensureRuntimeDirectories(runtimeRoot);
  const environmentPath = loadDesktopEnvironment(runtimeRoot);
  desktopEnvironmentPath = environmentPath;
  await configureBundledMediaTools();

  mediaBridge = new MediaBridgeController({
    runtimeRoot,
    onStateChanged: notifyMediaBridgeState
  });

  process.env.NODE_ENV = "production";
  process.env.PORT = String(DESKTOP_PORT);
  // One authoritative backend serves both the desktop window and Android.
  // The desktop still loads through loopback; phones use the PC's LAN address
  // on the same port and therefore share cache, source bindings and sessions.
  process.env.HOST = UNIFIED_BACKEND_HOST;
  process.env.SALI_DESKTOP = "1";
  process.env.SALI_BACKEND_MODE = "desktop-unified";
  process.env.SALI_RUNTIME_ROOT = runtimeRoot;
  process.env.SALI_DESKTOP_ENV_PATH = environmentPath;
  process.env.SALI_CACHE_ROOT = process.env.SALI_CACHE_ROOT
    || path.join(mediaBridge.bridgeRoot, "cache", "backend");
  process.env.STREAM_CACHE_ROOT = process.env.STREAM_CACHE_ROOT
    || path.join(process.env.SALI_CACHE_ROOT, "stream-blocks");
  process.env.AUDIO_REMUX_CACHE_ROOT = process.env.AUDIO_REMUX_CACHE_ROOT
    || path.join(process.env.SALI_CACHE_ROOT, "audio-remux");
  process.env.SEGMENT_PLAYBACK_CACHE_ROOT = process.env.SEGMENT_PLAYBACK_CACHE_ROOT
    || path.join(process.env.SALI_CACHE_ROOT, "segment-playback");
  process.env.PREVIEW_FRAME_CACHE_ROOT = process.env.PREVIEW_FRAME_CACHE_ROOT
    || path.join(process.env.SALI_CACHE_ROOT, "preview-frames");
  process.env.STORYBOARD_CACHE_ROOT = process.env.STORYBOARD_CACHE_ROOT
    || path.join(process.env.SALI_CACHE_ROOT, "storyboards");
  process.env.SALI_CACHE_TOTAL_GB = process.env.SALI_CACHE_TOTAL_GB || "80";
  process.env.SALI_CACHE_MIN_FREE_GB = process.env.SALI_CACHE_MIN_FREE_GB || "50";
  process.env.STREAM_CACHE_MAX_GB = process.env.STREAM_CACHE_MAX_GB || "20";
  process.env.STORYBOARD_CACHE_MAX_GB = process.env.STORYBOARD_CACHE_MAX_GB || "3";
  process.env.STREAM_CACHE_FOREGROUND_CONCURRENCY = process.env.STREAM_CACHE_FOREGROUND_CONCURRENCY || "8";
  process.env.LOCAL_LIBRARY_ROOTS = process.env.LOCAL_LIBRARY_ROOTS || "Z:\\__all__";
  process.env.LOCAL_LIBRARY_CACHE_MS = process.env.LOCAL_LIBRARY_CACHE_MS || "120000";
  process.env.MEDIA_PREFETCH_COUNT = process.env.MEDIA_PREFETCH_COUNT || "3";
  process.env.MEDIA_PREFETCH_MBPS = process.env.MEDIA_PREFETCH_MBPS || "12";
  process.env.MEDIA_PREFETCH_START_DELAY_MS = process.env.MEDIA_PREFETCH_START_DELAY_MS || "20000";
  process.env.MEDIA_PREFETCH_FOREGROUND_COOLDOWN_MS = process.env.MEDIA_PREFETCH_FOREGROUND_COOLDOWN_MS || "1200";
  process.env.MEDIA_PREFETCH_NEXT_OPENING_MB = process.env.MEDIA_PREFETCH_NEXT_OPENING_MB || "768";
  process.env.MEDIA_PREFETCH_SECOND_OPENING_MB = process.env.MEDIA_PREFETCH_SECOND_OPENING_MB || "320";
  process.env.MEDIA_PREFETCH_THIRD_OPENING_MB = process.env.MEDIA_PREFETCH_THIRD_OPENING_MB || "160";
  process.env.STREAM_CACHE_MAX_AGE_HOURS = process.env.STREAM_CACHE_MAX_AGE_HOURS || "0";

  const configuredToken = String(process.env.REAL_DEBRID_TOKEN || "").trim();
  if (configuredToken) {
    persistDesktopEnvironmentValue("REAL_DEBRID_TOKEN", configuredToken);
  }
  const bridgeStartPromise = configuredToken
    ? startMediaBridge(configuredToken)
    : Promise.resolve(mediaBridge.getState());

  const serverEntry = path.join(app.getAppPath(), "server.mjs");
  backendModule = await import(pathToFileURL(serverEntry).href);

  const url = `http://${LOOPBACK_HOST}:${DESKTOP_PORT}`;
  await waitForServer(url);
  startLocalLibraryRefreshLoop();

  await Promise.race([
    bridgeStartPromise,
    delay(8_000)
  ]);
  void bridgeStartPromise.then((state) => {
    if (state?.mountReady) void reindexLocalLibrary();
  });
  return url;
};

const automaticZoomForDisplay = (window) => {
  const explicitZoom = Number(process.env.SALI_DESKTOP_ZOOM || 0);
  if (Number.isFinite(explicitZoom) && explicitZoom >= 0.8 && explicitZoom <= 2) {
    return explicitZoom;
  }

  const display = screen.getDisplayMatching(window.getBounds());
  const width = display.workAreaSize.width;
  // Keep the existing display policy, at 72% of the original launcher UI scale.
  if (width >= 2350) return 1.08;
  if (width >= 1750) return 0.9;
  return 0.72;
};

const applyStableZoom = async (window) => {
  if (!window || window.isDestroyed()) return;
  const nextZoom = automaticZoomForDisplay(window);
  if (Math.abs(nextZoom - currentZoomFactor) < 0.001) return;

  currentZoomFactor = nextZoom;
  window.webContents.setZoomFactor(nextZoom);
  await window.webContents.setVisualZoomLevelLimits(1, 1);
  window.webContents.send("desktop:state-changed", getDesktopState(window));
};

const getDesktopState = (window = mainWindow) => ({
  isDesktop: true,
  isFullscreen: Boolean(window?.isFullScreen()),
  isMaximized: Boolean(window?.isMaximized()),
  zoomFactor: currentZoomFactor,
  platform: process.platform,
  version: app.getVersion(),
  dataPath: app.getPath("userData"),
  update: desktopUpdateState
});

const publishDesktopUpdateState = (patch) => {
  desktopUpdateState = { ...desktopUpdateState, ...patch };
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("desktop:state-changed", getDesktopState(mainWindow));
  }
};

const inspectDownloadedWindowsUpdate = (filePath) => {
  const expectedThumbprint = String(
    process.env.SALI_WINDOWS_SIGNING_THUMBPRINT
    || DESKTOP_PACKAGE.saliCinema?.windowsSigningCertificateThumbprint
    || ""
  ).replace(/[^a-fA-F0-9]/g, "").toLowerCase();
  if (!expectedThumbprint) {
    throw new Error("Üretim Windows sertifika parmak izi tanımlı değil.");
  }
  const script = [
    "$signature = Get-AuthenticodeSignature -LiteralPath $env:SALI_UPDATE_FILE",
    "[pscustomobject]@{ status = [string]$signature.Status; thumbprint = if ($signature.SignerCertificate) { $signature.SignerCertificate.Thumbprint } else { '' } } | ConvertTo-Json -Compress"
  ].join("\n");
  const result = spawnSync("powershell.exe", [
    "-NoProfile",
    "-NonInteractive",
    "-Command",
    script
  ], {
    env: { ...process.env, SALI_UPDATE_FILE: filePath },
    encoding: "utf8",
    windowsHide: true,
    shell: false,
    timeout: 20_000
  });
  if (result.error || result.status !== 0) {
    throw result.error || new Error("Güncelleme imzası okunamadı.");
  }
  const signature = JSON.parse(String(result.stdout || "{}"));
  const actualThumbprint = String(signature.thumbprint || "").replace(/[^a-fA-F0-9]/g, "").toLowerCase();
  if (signature.status !== "Valid" || actualThumbprint !== expectedThumbprint) {
    throw new Error("Güncelleme paketi beklenen Sali Cinema sertifikasıyla imzalanmamış.");
  }
};

const configureDesktopAutoUpdater = () => {
  const feedUrl = String(
    process.env.SALI_DESKTOP_UPDATE_URL
    || DESKTOP_PACKAGE.saliCinema?.desktopUpdateUrl
    || ""
  ).trim().replace(/\/$/, "");
  if (!app.isPackaged || SMOKE_MODE || !feedUrl) {
    publishDesktopUpdateState({ status: "disabled", error: "" });
    return;
  }

  autoUpdater.autoDownload = true;
  // A downloaded package must never install merely because Electron Updater
  // fetched it. Authenticode and the pinned certificate are checked first.
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.allowPrerelease = false;
  autoUpdater.setFeedURL({ provider: "generic", url: feedUrl });
  autoUpdater.on("checking-for-update", () => publishDesktopUpdateState({ status: "checking", error: "" }));
  autoUpdater.on("update-available", (info) => publishDesktopUpdateState({
    status: "downloading",
    version: String(info?.version || ""),
    percent: 0,
    error: ""
  }));
  autoUpdater.on("download-progress", (progress) => publishDesktopUpdateState({
    status: "downloading",
    percent: Math.max(0, Math.min(100, Number(progress?.percent || 0)))
  }));
  autoUpdater.on("update-not-available", () => publishDesktopUpdateState({
    status: "current",
    version: app.getVersion(),
    percent: 100,
    error: ""
  }));
  autoUpdater.on("error", (error) => publishDesktopUpdateState({
    status: "error",
    error: error instanceof Error ? error.message : String(error)
  }));
  autoUpdater.on("update-downloaded", async (info) => {
    try {
      inspectDownloadedWindowsUpdate(info?.downloadedFile);
      autoUpdater.autoInstallOnAppQuit = true;
      publishDesktopUpdateState({
        status: "ready",
        version: String(info?.version || ""),
        percent: 100,
        error: ""
      });
      const choice = await dialog.showMessageBox(mainWindow || undefined, {
        type: "info",
        title: "Sali Cinema güncellemesi hazır",
        message: `Sali Cinema ${String(info?.version || "")} doğrulandı ve kurulmaya hazır.`,
        detail: "Şimdi yeniden başlatırsan güncelleme güvenli biçimde kurulacak.",
        buttons: ["Şimdi yeniden başlat", "Daha sonra"],
        defaultId: 0,
        cancelId: 1,
        noLink: true
      });
      if (choice.response === 0) {
        quitting = true;
        autoUpdater.quitAndInstall(false, true);
      }
    } catch (error) {
      autoUpdater.autoInstallOnAppQuit = false;
      publishDesktopUpdateState({
        status: "rejected",
        error: error instanceof Error ? error.message : String(error)
      });
    }
  });

  const check = () => void autoUpdater.checkForUpdates().catch((error) => {
    publishDesktopUpdateState({
      status: "error",
      error: error instanceof Error ? error.message : String(error)
    });
  });
  setTimeout(check, 15_000).unref?.();
  desktopUpdateTimer = setInterval(check, 6 * 60 * 60 * 1000);
  desktopUpdateTimer.unref?.();
};

const installNavigationGuard = (window, applicationUrl) => {
  const allowedOrigin = new URL(applicationUrl).origin;

  window.webContents.on("will-navigate", (event, targetUrl) => {
    try {
      if (new URL(targetUrl).origin === allowedOrigin) return;
    } catch {
      // Invalid destinations are denied below.
    }
    event.preventDefault();
  });

  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) {
      void shell.openExternal(url);
    }
    return { action: "deny" };
  });

  window.webContents.on("will-attach-webview", (event) => {
    event.preventDefault();
  });
};

const installInputPolicy = (window) => {
  window.webContents.on("before-input-event", (event, input) => {
    const key = String(input.key || "").toLowerCase();
    const commandModifier = input.control || input.meta;
    const isZoomShortcut =
      commandModifier && (key === "+" || key === "=" || key === "-" || key === "0");
    const isReloadShortcut = key === "f5" || (commandModifier && key === "r");

    if (input.type === "keyDown" && key === "f11") {
      event.preventDefault();
      window.setFullScreen(!window.isFullScreen());
      return;
    }

    if (isZoomShortcut || isReloadShortcut) {
      event.preventDefault();
    }
  });
};

const installPowerPolicy = (window) => {
  window.webContents.on("media-started-playing", () => {
    if (mediaPowerBlockerId !== null && powerSaveBlocker.isStarted(mediaPowerBlockerId)) return;
    mediaPowerBlockerId = powerSaveBlocker.start("prevent-display-sleep");
  });

  window.webContents.on("media-paused", () => {
    if (mediaPowerBlockerId === null) return;
    if (powerSaveBlocker.isStarted(mediaPowerBlockerId)) {
      powerSaveBlocker.stop(mediaPowerBlockerId);
    }
    mediaPowerBlockerId = null;
  });
};

const prepareHomeNavigationSurfaces = async (window) => {
  if (window.isDestroyed() || window.isVisible()) return;
  const deadline = Date.now() + 4_000;
  let rowCount = 0;

  while (Date.now() < deadline && !window.isDestroyed()) {
    rowCount = await window.webContents.executeJavaScript(
      `document.querySelectorAll(".sali-home-row").length`,
      true
    );
    if (rowCount >= 5) break;
    await delay(80);
  }

  if (rowCount < 5 || window.isDestroyed()) return;

  // Görselleri hazırla; hiçbir sentetik gezinme tuşu gönderilmez. İlk odak
  // korunur. Gizli raster hazırlığı aşağıda yalnız pencere görünmeden yapılır.
  await window.webContents.executeJavaScript(`
    new Promise((resolve) => {
      const viewport = document.querySelector("#launcher-scroll-viewport");
      if (viewport) viewport.scrollTop = 0;
      window.scrollTo(0, 0);
      const images = [...document.querySelectorAll(".sali-home-row img")];
      const imageReady = Promise.allSettled(images.map((image) => {
        image.loading = "eager";
        if (image.complete && image.naturalWidth > 0) {
          return typeof image.decode === "function" ? image.decode().catch(() => undefined) : Promise.resolve();
        }
        return new Promise((imageResolve) => {
          const finish = () => imageResolve();
          image.addEventListener("load", finish, { once: true });
          image.addEventListener("error", finish, { once: true });
        });
      }));

      Promise.race([
        imageReady,
        new Promise((imageTimeout) => setTimeout(imageTimeout, 900))
      ]).finally(() => {
        if (viewport) viewport.scrollTop = 0;
        window.scrollTo(0, 0);
        requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)));
      });
    })
  `);

  // Decoding an image does not rasterize an offscreen shelf's text, masks and
  // effects. Warm the first vertical destination before the display gate opens.
  // Never move a visible window, and always restore the initial viewport even
  // if capture fails. React focus/hero/media state is untouched throughout.
  if (!window.isDestroyed() && !window.isVisible()) {
    try {
      const moved = await window.webContents.executeJavaScript(`
        new Promise((resolve) => {
          const viewport = document.querySelector("#launcher-scroll-viewport");
          const row = document.querySelectorAll(".sali-home-row")[1];
          if (!viewport || !row) { resolve(false); return; }
          const bounds = viewport.getBoundingClientRect();
          const scale = bounds.height / viewport.offsetHeight || 1;
          const top = viewport.scrollTop + (row.getBoundingClientRect().top - bounds.top) / scale;
          viewport.scrollTo({ top, behavior: "instant" });
          requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)));
        })
      `);
      if (moved && !window.isDestroyed()) await window.webContents.capturePage();
    } catch (error) {
      console.warn("Home shelf raster preparation skipped:", error?.message || String(error));
    } finally {
      if (!window.isDestroyed()) await window.webContents.executeJavaScript(`
        new Promise((resolve) => {
          document.querySelector("#launcher-scroll-viewport")?.scrollTo({ top: 0, behavior: "instant" });
          requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)));
        })
      `);
    }
  }

  if (!window.isDestroyed()) {
    const frame = await window.webContents.capturePage();
    frame.isEmpty();
  }
};

const runSmokeValidation = async (window) => {
  await delay(2_500);
  const initial = await window.webContents.executeJavaScript(`
    (() => {
      const viewport = document.querySelector("#launcher-scroll-viewport");
      const rows = [...document.querySelectorAll(".sali-home-row")];
      const series = document.querySelector("[data-film-series-gallery]");
      return {
        title: document.title,
        width: window.innerWidth,
        height: window.innerHeight,
        overflowX: document.documentElement.scrollWidth > window.innerWidth,
        rowCount: rows.length,
        seriesTitle: series?.querySelector("[data-film-series-title]")?.textContent?.trim() || "",
        seriesCounter: series?.querySelector("[data-film-series-counter]")?.textContent?.trim() || "",
        scrollTop: viewport?.scrollTop || 0
      };
    })()
  `);

  const dispatchRendererKey = (key) => window.webContents.executeJavaScript(`
    (() => {
      const key = ${JSON.stringify(key)};
      document.dispatchEvent(new KeyboardEvent("keydown", {
        key,
        code: key,
        bubbles: true,
        cancelable: true
      }));
      document.dispatchEvent(new KeyboardEvent("keyup", {
        key,
        code: key,
        bubbles: true,
        cancelable: true
      }));
    })()
  `);

  await dispatchRendererKey("ArrowDown");
  await delay(700);

  for (let index = 0; index < 12; index += 1) {
    await dispatchRendererKey("ArrowRight");
    await delay(55);
  }

  const navigationPerformance = await window.webContents.executeJavaScript(`
    new Promise((resolve) => {
      const fireKey = (key) => {
        document.dispatchEvent(new KeyboardEvent("keydown", {
          key,
          code: key,
          bubbles: true,
          cancelable: true
        }));
        document.dispatchEvent(new KeyboardEvent("keyup", {
          key,
          code: key,
          bubbles: true,
          cancelable: true
        }));
      };

      const measureKey = (key, label) => new Promise((finish) => {
        const frameDeltas = [];
        const longTasks = [];
        let previousFrame = performance.now();
        let running = true;
        let longTaskObserver = null;

        if ("PerformanceObserver" in window) {
          try {
            longTaskObserver = new PerformanceObserver((list) => {
              for (const entry of list.getEntries()) longTasks.push(entry.duration);
            });
            longTaskObserver.observe({ entryTypes: ["longtask"] });
          } catch {
            longTaskObserver = null;
          }
        }

        const watchFrames = (now) => {
          frameDeltas.push(now - previousFrame);
          previousFrame = now;
          if (running) requestAnimationFrame(watchFrames);
        };

        requestAnimationFrame((now) => {
          previousFrame = now;
          requestAnimationFrame(watchFrames);
          fireKey(key);
        });

        setTimeout(() => {
          running = false;
          longTaskObserver?.disconnect();
          const stableFrames = frameDeltas.filter((value) => Number.isFinite(value) && value < 2_000);
          const orderedFrames = [...stableFrames].sort((a, b) => a - b);
          const percentile95 = orderedFrames.length
            ? orderedFrames[Math.min(orderedFrames.length - 1, Math.floor(orderedFrames.length * 0.95))]
            : 0;
          finish({
            label,
            key,
            maxFrameGapMs: Math.round(Math.max(0, ...stableFrames) * 10) / 10,
            p95FrameGapMs: Math.round(percentile95 * 10) / 10,
            framesOver34ms: stableFrames.filter((value) => value > 34).length,
            framesOver50ms: stableFrames.filter((value) => value > 50).length,
            longTaskCount: longTasks.length,
            maxLongTaskMs: Math.round(Math.max(0, ...longTasks) * 10) / 10
          });
        }, 720);
      });

      void (async () => {
        const transitions = [];
        const sequence = [
          ["ArrowDown", "shows-to-series"],
          ["ArrowDown", "series-to-studios"],
          ["ArrowDown", "studios-to-directors"],
          ["ArrowUp", "directors-to-studios"],
          ["ArrowUp", "studios-to-series"],
          ["ArrowUp", "series-to-shows"],
          ["ArrowUp", "shows-to-movies"],
          ["ArrowDown", "movies-to-shows"]
        ];

        for (const [key, label] of sequence) {
          transitions.push(await measureKey(key, label));
        }

        const maximumGap = Math.max(0, ...transitions.map((item) => item.maxFrameGapMs));
        resolve({
          maxFrameGapMs: maximumGap,
          framesOver50ms: transitions.reduce((total, item) => total + item.framesOver50ms, 0),
          transitions
        });
      })();
    })
  `);

  if (SMOKE_SCREENSHOT) {
    await dispatchRendererKey("ArrowDown");
    await delay(360);
    const screenshot = await window.webContents.capturePage();
    fs.mkdirSync(path.dirname(SMOKE_SCREENSHOT), { recursive: true });
    fs.writeFileSync(SMOKE_SCREENSHOT, screenshot.toPNG());
    await dispatchRendererKey("ArrowUp");
    await delay(360);
  }

  const afterNavigation = await window.webContents.executeJavaScript(`
    (() => {
      const series = document.querySelector("[data-film-series-gallery]");
      const activeShowRow = [...document.querySelectorAll(".sali-home-row")][1];
      return {
        seriesTitle: series?.querySelector("[data-film-series-title]")?.textContent?.trim() || "",
        seriesCounter: series?.querySelector("[data-film-series-counter]")?.textContent?.trim() || "",
        selectedSeriesCount: series?.querySelectorAll('[data-film-series-selected="true"]').length || 0,
        activeShow: activeShowRow?.querySelector('[id="is-focused-card"]')?.textContent?.trim() || "",
        showRowOpacity: Number(getComputedStyle(activeShowRow).opacity || 0),
        scrollTop: document.querySelector("#launcher-scroll-viewport")?.scrollTop || 0,
        zoomFactor: window.devicePixelRatio
      };
    })()
  `);

  const searchAndEpisodes = await window.webContents.executeJavaScript(`
    new Promise((resolve) => {
      const waitFor = (read, timeoutMs = 12_000) => new Promise((finish) => {
        const startedAt = performance.now();
        const poll = () => {
          const value = read();
          if (value) {
            finish(value);
            return;
          }
          if (performance.now() - startedAt >= timeoutMs) {
            finish(null);
            return;
          }
          setTimeout(poll, 80);
        };
        poll();
      });
      const setInput = (input, value) => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
        setter?.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      };

      void (async () => {
        const searchButton = document.querySelector('button[aria-label="Ara"]');
        searchButton?.click();
        const searchInput = () => document.querySelector('input[aria-label="Film, dizi ve animasyon ara"]')
          || document.querySelector('input[placeholder^="Harry Potter"]');
        const input = await waitFor(searchInput);
        if (!input) {
          resolve({ ok: false, reason: "global-search-input-missing" });
          return;
        }

        // ASCII Turkish input must still resolve the localized title. This
        // protects users whose keyboard layout cannot type ş/ı/ğ directly.
        setInput(input, "Baslangic");
        const localizedHeading = await waitFor(() => [...document.querySelectorAll(".search-atlas-card strong, .search-atlas-hero-copy > strong, h3")]
          .find((heading) => heading.textContent?.trim() === "Başlangıç"));

        input.focus();
        input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
        const escapeClosed = await waitFor(() => !document.querySelector('[data-sali-global-search="true"]'));

        searchButton?.click();
        const editingInput = await waitFor(searchInput);
        setInput(editingInput, "Aramayı temizle");
        const clearButton = await waitFor(() => document.querySelector('button[aria-label="Aramayı temizle"]'));
        clearButton?.click();
        const clearButtonKeptOpen = await waitFor(() => {
          const liveInput = searchInput();
          return document.querySelector('[data-sali-global-search="true"]') && liveInput?.value === "";
        });

        editingInput.focus();
        editingInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Backspace", bubbles: true, cancelable: true }));
        editingInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true, cancelable: true }));
        await new Promise((done) => setTimeout(done, 120));
        const editingKeysKeptOpen = Boolean(document.querySelector('[data-sali-global-search="true"]'));

        const closeButton = await waitFor(() => document.querySelector('[data-sali-global-search-close="true"]'));
        closeButton?.click();
        const closeButtonClosed = await waitFor(() => !document.querySelector('[data-sali-global-search="true"]'));

        searchButton?.click();
        const finalInput = await waitFor(searchInput);

        setInput(finalInput, "The Mentalist");
        const focusedMovie = await waitFor(() => {
          const card = document.querySelector("#global-search-focused-card");
          const rail = card?.closest(".search-atlas-rail");
          return card?.textContent?.includes("The Mentalist") && rail?.textContent?.includes("Filmler") ? card : null;
        });
        finalInput.focus();
        finalInput.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
        const focusedShow = await waitFor(() => {
          const card = document.querySelector("#global-search-focused-card");
          const rail = card?.closest(".search-atlas-rail");
          return card?.textContent?.includes("The Mentalist") && rail?.textContent?.includes("Diziler") ? card : null;
        });
        focusedShow?.click();

        const livingInfo = await waitFor(() => document.querySelector(".living-info"));
        const episodesButton = await waitFor(() => livingInfo
          ? [...livingInfo.querySelectorAll("button")].find((button) => button.textContent?.trim() === "BÖLÜMLER")
          : null);
        episodesButton?.click();
        const episodePicker = await waitFor(() => document.querySelector(".li-epshell"));
        const firstEpisodeRow = await waitFor(() => document.querySelector(".li-eprow"));
        const seasonButtons = [...document.querySelectorAll(".li-epseason[data-season]")];
        const activeSeasonButton = document.querySelector(".li-epseason.is-on");
        const farSeasonButton = seasonButtons.find((button) => button !== activeSeasonButton)
          || seasonButtons[0]
          || null;
        farSeasonButton?.click();
        await new Promise((done) => setTimeout(done, 60));
        const smoothSeasonSwitch = Boolean(
          firstEpisodeRow
          && document.querySelectorAll(".li-eprow--ghost").length === 0
          && document.querySelectorAll(".li-eprow").length > 0
        );

        resolve({
          ok: Boolean(
            localizedHeading
            && escapeClosed
            && clearButtonKeptOpen
            && editingKeysKeptOpen
            && closeButtonClosed
            && focusedMovie
            && focusedShow
            && livingInfo
            && episodesButton
            && episodePicker
            && smoothSeasonSwitch
          ),
          localizedTitle: localizedHeading?.textContent?.trim() || "",
          escapeClosed: Boolean(escapeClosed),
          clearButtonKeptOpen: Boolean(clearButtonKeptOpen),
          editingKeysKeptOpen,
          closeButtonClosed: Boolean(closeButtonClosed),
          initialResultType: focusedMovie ? "movie" : "",
          focusedResult: focusedShow?.textContent?.replace(/\\s+/g, " ").trim() || "",
          episodePickerOpen: Boolean(episodePicker),
          smoothSeasonSwitch,
          legacyDetailOpen: Boolean(document.querySelector(".sali-detail-kinetic"))
        });
      })().catch((error) => resolve({ ok: false, reason: String(error?.message || error) }));
    })
  `);

  const report = {
    ok:
      initial.title.includes("Sali Cinema")
      && initial.rowCount >= 5
      && !initial.overflowX
      && initial.scrollTop === 0
      && initial.seriesTitle === afterNavigation.seriesTitle
      && initial.seriesCounter === afterNavigation.seriesCounter
      && afterNavigation.selectedSeriesCount === 1
      && afterNavigation.showRowOpacity > 0.99
      && afterNavigation.scrollTop > 0
      && Boolean(afterNavigation.activeShow)
      && searchAndEpisodes.ok
      && !searchAndEpisodes.legacyDetailOpen,
    desktop: {
      ...getDesktopState(window),
      gpuFeatures: app.getGPUFeatureStatus()
    },
    initial,
    navigationPerformance,
    afterNavigation,
    searchAndEpisodes
  };

  if (SMOKE_OUTPUT) {
    fs.mkdirSync(path.dirname(SMOKE_OUTPUT), { recursive: true });
    fs.writeFileSync(SMOKE_OUTPUT, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  }
  console.log(`SALI_DESKTOP_SMOKE ${JSON.stringify(report)}`);
  app.exit(report.ok ? 0 : 1);
};

const createMainWindow = async (applicationUrl) => {
  const preloadPath = path.join(app.getAppPath(), "desktop", "preload.cjs");
  const window = new BrowserWindow({
    width: 1600,
    height: 900,
    minWidth: 1280,
    minHeight: 720,
    show: false,
    useContentSize: true,
    backgroundColor: "#050505",
    autoHideMenuBar: true,
    title: "Sali Cinema",
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      backgroundThrottling: false,
      spellcheck: false,
      autoplayPolicy: "no-user-gesture-required",
      partition: "persist:sali-cinema"
    }
  });

  mainWindow = window;
  mainWindowReadyForDisplay = false;
  window.on("close", (event) => {
    if (quitting || SMOKE_MODE) return;
    event.preventDefault();
    window.hide();
  });
  window.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => {
    callback(false);
  });
  installNavigationGuard(window, applicationUrl);
  installInputPolicy(window);
  installPowerPolicy(window);

  let zoomTimer = null;
  const scheduleZoomRefresh = () => {
    if (zoomTimer) clearTimeout(zoomTimer);
    zoomTimer = setTimeout(() => {
      zoomTimer = null;
      void applyStableZoom(window);
    }, 180);
  };

  window.on("move", scheduleZoomRefresh);
  window.on("resize", scheduleZoomRefresh);
  window.on("enter-full-screen", () => {
    window.webContents.send("desktop:state-changed", getDesktopState(window));
  });
  window.on("leave-full-screen", () => {
    window.webContents.send("desktop:state-changed", getDesktopState(window));
  });
  window.on("closed", () => {
    mainWindow = null;
    mainWindowReadyForDisplay = false;
    mainWindowShowRequested = false;
  });

  window.webContents.once("did-finish-load", async () => {
    await applyStableZoom(window);
    await prepareHomeNavigationSurfaces(window);
    // İkinci kısayol/tray isteği de bu kapıyı bekler: gizli raster hazırlığı
    // bitmeden pencere gösterilmez; açılışta ilk kart ve scrollTop=0 korunur.
    mainWindowReadyForDisplay = true;
    if (NATIVE_SMOKE_MEDIA || NATIVE_SMOKE_PREVIEW) {
      window.show();
      window.focus();
      let playback = null;
      let report = null;
      let overlayValidation = null;
      try {
        let smokeMediaPath = NATIVE_SMOKE_MEDIA;
        let smokeSubtitles = NATIVE_SMOKE_SUBTITLE ? [NATIVE_SMOKE_SUBTITLE] : [];
        let smokePreviewSessionId = "";
        if (NATIVE_SMOKE_PREVIEW) {
          const previewSearchResponse = await fetchWithDeadline(
            `http://${LOOPBACK_HOST}:${DESKTOP_PORT}/api/real-debrid/search`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                mediaKey: "tmdb-tv-1668-S04E08",
                title: "Friends",
                originalTitle: "Friends",
                year: 1994,
                seasonNumber: 4,
                episodeNumber: 8
              })
            },
            90_000
          );
          const previewSearch = await previewSearchResponse.json();
          if (!previewSearchResponse.ok || !previewSearch?.nativeSessionId) {
            throw new Error(previewSearch?.error || "Önizleme test oturumu oluşturulamadı.");
          }
          const previewSource = await backendModule.resolveNativePlaybackSource(
            previewSearch.nativeSessionId,
            { tmdbId: 1668, seasonNumber: 4, episodeNumber: 8 }
          );
          smokePreviewSessionId = previewSearch.nativeSessionId;
          smokeMediaPath = previewSource.path;
          smokeSubtitles = Array.isArray(previewSource.subtitles) ? previewSource.subtitles : [];
        }
        if (!smokeMediaPath) throw new Error("Native test medya kaynağı bulunamadı.");

        window.setAlwaysOnTop(true, "screen-saver");
        await setKioskAndWait(window, true);
        await setFullScreenAndWait(window, true);
        const host = await createNativePlayerHost(window);
        playback = mediaBridge.playNative({
          sourcePath: smokeMediaPath,
          subtitles: smokeSubtitles,
          title: "Sali Cinema Native Surface Smoke",
          startSeconds: 600,
          parentWindowHandle: host.handle,
          muted: true
        });

        const deadline = Date.now() + 8_000;
        while (!mediaBridge.getState().nativePlayerActive && Date.now() < deadline) {
          await delay(100);
        }
        const stateDuringPlayback = mediaBridge.getState();
        if (stateDuringPlayback.nativePlayerActive) {
          await createNativePlayerOverlay(window, {
            title: "Friends S04E08 · Kutudaki Chandler",
            sessionId: smokePreviewSessionId,
            previewImage: NATIVE_SMOKE_PREVIEW
              ? "https://image.tmdb.org/t/p/w780/l0qVZIpXtIo7km9u5Yqh0nKPOr5.jpg"
              : ""
          });
          let beforeCommand = null;
          const snapshotDeadline = Date.now() + 5_000;
          while (Date.now() < snapshotDeadline) {
            beforeCommand = await mediaBridge.getNativePlayerSnapshot();
            if (beforeCommand.active && beforeCommand.duration > 0) break;
            await delay(120);
          }
          await mediaBridge.controlNativePlayer("seek-relative", 10);
          await delay(350);
          const afterSeek = await mediaBridge.getNativePlayerSnapshot();
          await mediaBridge.controlNativePlayer("toggle-pause");
          await delay(250);
          const whilePaused = await mediaBridge.getNativePlayerSnapshot();
          await mediaBridge.controlNativePlayer("toggle-pause");
          await mediaBridge.controlNativePlayer("cycle-speed");
          await delay(200);
          const afterSpeedChange = await mediaBridge.getNativePlayerSnapshot();
          const alternateAudioTrack = beforeCommand?.tracks?.find((track) => (
            track?.type === "audio" && String(track?.id) !== String(beforeCommand?.audioId)
          ));
          let afterAudioSelection = beforeCommand;
          if (alternateAudioTrack?.id) {
            await mediaBridge.controlNativePlayer("set-audio", alternateAudioTrack.id);
            await delay(220);
            afterAudioSelection = await mediaBridge.getNativePlayerSnapshot();
          }
          const subtitleTrack = beforeCommand?.tracks?.find((track) => track?.type === "sub");
          let afterSubtitleOff = beforeCommand;
          let afterSubtitleSelection = beforeCommand;
          if (subtitleTrack?.id) {
            await mediaBridge.controlNativePlayer("set-subtitle", "no");
            await delay(180);
            afterSubtitleOff = await mediaBridge.getNativePlayerSnapshot();
            await mediaBridge.controlNativePlayer("set-subtitle", subtitleTrack.id);
            await delay(220);
            afterSubtitleSelection = await mediaBridge.getNativePlayerSnapshot();
          }
          const menuValidation = await nativePlayerOverlayWindow?.webContents.executeJavaScript(`(() => {
            const audioButton = document.getElementById("audio-button");
            const subtitleButton = document.getElementById("subtitle-button");
            const audioMenu = document.getElementById("audio-menu");
            const subtitleMenu = document.getElementById("subtitle-menu");
            const subtitleImport = document.getElementById("subtitle-import-button");
            const timeline = document.getElementById("timeline");
            const hover = document.getElementById("timeline-hover");
            const arc = document.querySelector(".projection-arc");
            const playhead = document.getElementById("projection-playhead");
            const controls = document.querySelector(".controls-row");
            audioButton.click();
            const audio = {
              visible: !audioMenu.hidden,
              options: audioMenu.querySelectorAll(".track-option").length
            };
            audioButton.click();
            subtitleButton.click();
            const subtitle = {
              visible: !subtitleMenu.hidden,
              options: subtitleMenu.querySelectorAll(".track-option").length
            };
            subtitleButton.click();
            const rect = timeline.getBoundingClientRect();
            timeline.dispatchEvent(new PointerEvent("pointerenter", {
              bubbles: true,
              clientX: rect.left + rect.width * 0.5,
              clientY: rect.top + rect.height * 0.5
            }));
            const timelineHover = {
              visible: hover.classList.contains("is-visible"),
              text: hover.textContent,
              storyboardReady: timeline.dataset.storyboardReady === "true",
              previewMode: timeline.dataset.previewMode,
              hoverNetworkRequests: Number(timeline.dataset.hoverNetworkRequests || 0),
              rect: (() => {
                const bounds = hover.getBoundingClientRect();
                return {
                  x: Math.round(bounds.x),
                  y: Math.round(bounds.y),
                  width: Math.round(bounds.width),
                  height: Math.round(bounds.height),
                  viewportWidth: window.innerWidth,
                  viewportHeight: window.innerHeight
                };
              })()
            };
            const halo = {
              iceGlass: document.getElementById("player-shell")?.classList.contains("ice-glass")
                && getComputedStyle(timeline).height === "30px",
              arcVisible: Boolean(arc) && getComputedStyle(arc).display !== "none",
              playheadVisible: Boolean(playhead) && getComputedStyle(playhead).display !== "none",
              controlsLayout: controls ? getComputedStyle(controls).display : "",
              importVisible: Boolean(subtitleImport) && !subtitleImport.hidden,
              importRole: subtitleImport?.getAttribute("role") || "",
              importFormats: subtitleImport?.textContent?.replace(/\s+/g, " ").trim() || "",
              viewportWidth: window.innerWidth,
              viewportHeight: window.innerHeight
            };
            return { audio, subtitle, timelineHover, halo };
          })()`);
          if (SMOKE_SCREENSHOT && !NATIVE_SMOKE_PREVIEW && nativePlayerOverlayWindow && !nativePlayerOverlayWindow.isDestroyed()) {
            await nativePlayerOverlayWindow.webContents.executeJavaScript(`(() => {
              const button = document.getElementById("subtitle-button");
              const menu = document.getElementById("subtitle-menu");
              if (menu?.hidden) button?.click();
            })()`);
            await delay(120);
            const overlayScreenshot = await nativePlayerOverlayWindow.webContents.capturePage();
            fs.mkdirSync(path.dirname(SMOKE_SCREENSHOT), { recursive: true });
            fs.writeFileSync(SMOKE_SCREENSHOT, overlayScreenshot.toPNG());
            await nativePlayerOverlayWindow.webContents.executeJavaScript(`(() => {
              const button = document.getElementById("subtitle-button");
              const menu = document.getElementById("subtitle-menu");
              if (menu && !menu.hidden) button?.click();
            })()`);
          }
          let scenePreview = null;
          if (NATIVE_SMOKE_PREVIEW) {
            scenePreview = await nativePlayerOverlayWindow?.webContents.executeJavaScript(`new Promise((resolve) => {
              const startedAt = Date.now();
              const check = () => {
                const hover = document.getElementById("timeline-hover");
                const timeline = document.getElementById("timeline");
                const debug = window.__saliPreviewDebug?.() || {};
                const loaded = timeline.dataset.storyboardReady === "true"
                  && hover.classList.contains("is-visible")
                  && debug.activeFrame >= 0
                  && debug.hoverNetworkRequests === 0;
                if (loaded || Date.now() - startedAt >= 180_000) {
                  resolve({
                    loaded,
                    elapsedMs: Date.now() - startedAt,
                    debug
                  });
                  return;
                }
                setTimeout(check, 120);
              };
              check();
            })`);
            if (scenePreview?.loaded) {
              scenePreview.stress = await nativePlayerOverlayWindow?.webContents.executeJavaScript(`(() => {
                const timeline = document.getElementById("timeline");
                const hover = document.getElementById("timeline-hover");
                const rect = timeline.getBoundingClientRect();
                const duration = Number(timeline.max) || 0;
                const before = window.__saliPreviewDebug?.() || {};
                const startedAt = performance.now();
                let mismatches = 0;
                let blankFrames = 0;
                const seenFrames = new Set();
                for (let index = 0; index < 180; index += 1) {
                  const ratio = (index % 90) / 89;
                  timeline.dispatchEvent(new PointerEvent("pointermove", {
                    bubbles: true,
                    clientX: rect.left + rect.width * ratio,
                    clientY: rect.top + rect.height * 0.5
                  }));
                  const debug = window.__saliPreviewDebug?.() || {};
                  const expected = Math.min(
                    Math.max(0, Number(debug.frameCount || 1) - 1),
                    Math.floor((duration * ratio) / Math.max(1, Number(debug.interval) || 1))
                  );
                  if (debug.activeFrame !== expected) mismatches += 1;
                  seenFrames.add(debug.activeFrame);
                  const activeSprite = hover.querySelector(".timeline-preview-sprite.is-active");
                  if (!activeSprite?.complete || activeSprite.naturalWidth < 1) blankFrames += 1;
                }
                timeline.dispatchEvent(new PointerEvent("pointermove", {
                  bubbles: true,
                  clientX: rect.left + rect.width * 0.5,
                  clientY: rect.top + rect.height * 0.5
                }));
                const after = window.__saliPreviewDebug?.() || {};
                return {
                  ok: mismatches === 0
                    && blankFrames === 0
                    && after.requestCount === before.requestCount
                    && hover.classList.contains("is-visible"),
                  elapsedMs: Math.round((performance.now() - startedAt) * 100) / 100,
                  uniqueFrames: seenFrames.size,
                  mismatches,
                  blankFrames,
                  requestsDuringHover: Number(after.requestCount || 0) - Number(before.requestCount || 0),
                  final: after
                };
              })()`);
              if (SMOKE_SCREENSHOT && nativePlayerOverlayWindow && !nativePlayerOverlayWindow.isDestroyed()) {
                const previewScreenshot = await nativePlayerOverlayWindow.webContents.capturePage();
                fs.mkdirSync(path.dirname(SMOKE_SCREENSHOT), { recursive: true });
                fs.writeFileSync(SMOKE_SCREENSHOT, previewScreenshot.toPNG());
              }
            }
          }
          await nativePlayerOverlayWindow?.webContents.executeJavaScript(`(() => {
            const timeline = document.getElementById("timeline");
            timeline.dispatchEvent(new PointerEvent("pointerleave", { bubbles: true }));
          })()`);
          const summarizeSnapshot = (snapshot) => ({
            active: Boolean(snapshot?.active),
            position: Number(snapshot?.position) || 0,
            duration: Number(snapshot?.duration) || 0,
            paused: Boolean(snapshot?.paused),
            speed: Number(snapshot?.speed) || 1,
            audioId: snapshot?.audioId,
            subtitleId: snapshot?.subtitleId,
            subtitleVisible: snapshot?.subtitleVisible,
            videoFormat: snapshot?.videoFormat,
            videoWidth: snapshot?.videoWidth,
            videoHeight: snapshot?.videoHeight,
            audioTrackCount: snapshot?.tracks?.filter((track) => track?.type === "audio").length || 0,
            subtitleTrackCount: snapshot?.tracks?.filter((track) => track?.type === "sub").length || 0
          });
          overlayValidation = {
            ok: Boolean(
              beforeCommand?.active
              && beforeCommand.duration > 0
              && afterSeek.position >= beforeCommand.position + 7
              && whilePaused.paused
              && afterSpeedChange.speed !== beforeCommand.speed
              && beforeCommand.tracks.some((track) => track?.type === "audio")
              && beforeCommand.tracks.some((track) => track?.type === "sub")
              && (!alternateAudioTrack || String(afterAudioSelection?.audioId) === String(alternateAudioTrack.id))
              && (!subtitleTrack || (
                [false, null, undefined, "no"].includes(afterSubtitleOff?.subtitleId)
                && String(afterSubtitleSelection?.subtitleId) === String(subtitleTrack.id)
              ))
              && menuValidation?.audio?.visible
              && menuValidation.audio.options >= 1
              && menuValidation?.subtitle?.visible
              && menuValidation.subtitle.options >= 2
              && /\d+:\d{2}/.test(String(menuValidation.timelineHover.text || ""))
              && menuValidation?.timelineHover?.previewMode === "storyboard-sprite"
              && menuValidation?.timelineHover?.hoverNetworkRequests === 0
              && (!menuValidation.timelineHover.storyboardReady || menuValidation.timelineHover.visible)
              && (menuValidation?.halo?.iceGlass || (
                menuValidation?.halo?.arcVisible && menuValidation?.halo?.playheadVisible
              ))
              && menuValidation?.halo?.controlsLayout === "grid"
              && menuValidation?.halo?.importVisible
              && menuValidation?.halo?.importRole === "menuitem"
              && /SRT.*VTT.*ASS.*SSA/i.test(menuValidation?.halo?.importFormats || "")
              && (!NATIVE_SMOKE_PREVIEW || (scenePreview?.loaded && scenePreview?.stress?.ok))
            ),
            beforeCommand: summarizeSnapshot(beforeCommand),
            afterSeek: summarizeSnapshot(afterSeek),
            whilePaused: summarizeSnapshot(whilePaused),
            afterSpeedChange: summarizeSnapshot(afterSpeedChange),
            afterAudioSelection: summarizeSnapshot(afterAudioSelection),
            afterSubtitleOff: summarizeSnapshot(afterSubtitleOff),
            afterSubtitleSelection: summarizeSnapshot(afterSubtitleSelection),
            menuValidation,
            scenePreview
          };
        }
        if (NATIVE_SMOKE_OUTPUT) {
          fs.mkdirSync(path.dirname(NATIVE_SMOKE_OUTPUT), { recursive: true });
          fs.writeFileSync(`${NATIVE_SMOKE_OUTPUT}.ready`, `${JSON.stringify({
            hostHandle: host.handle,
            hostPid: host.process.pid,
            mpvPid: mediaBridge.mpvProcess?.pid || 0,
            stateDuringPlayback
          }, null, 2)}\n`, "utf8");
        }

        await delay(NATIVE_SMOKE_HOLD_MS);
        await mediaBridge.stopNativePlayer();
        const playbackResult = await playback;
        report = {
          ok: Boolean(
            stateDuringPlayback.nativePlayerActive
            && stateDuringPlayback.nativePlayerEmbedded
            && playbackResult?.embedded
            && overlayValidation?.ok
          ),
          stateDuringPlayback,
          playbackResult,
          overlayValidation
        };
      } catch (error) {
        report = {
          ok: false,
          error: error instanceof Error ? error.message : String(error)
        };
      } finally {
        await mediaBridge?.stopNativePlayer();
        destroyNativePlayerOverlay();
        await destroyNativePlayerHost();
      }

      if (NATIVE_SMOKE_OUTPUT) {
        fs.writeFileSync(NATIVE_SMOKE_OUTPUT, `${JSON.stringify(report, null, 2)}\n`, "utf8");
      }
      console.log(`SALI_DESKTOP_NATIVE_SMOKE ${JSON.stringify(report)}`);
      app.exit(report?.ok ? 0 : 1);
    } else if (!SMOKE_MODE) {
      if (!START_IN_BACKGROUND || mainWindowShowRequested) {
        mainWindowShowRequested = false;
        window.show();
        window.focus();
      }
    } else {
      await runSmokeValidation(window);
    }
  });

  // Maximize while hidden and before navigation so React gets its final viewport
  // on the first layout pass instead of visibly reflowing after first paint.
  window.maximize();
  await window.loadURL(applicationUrl);
  return window;
};

const showMainWindow = () => {
  if (!mainWindow || mainWindow.isDestroyed()) {
    mainWindowShowRequested = true;
    return;
  }
  if (!mainWindowReadyForDisplay) {
    mainWindowShowRequested = true;
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
};

const createBackgroundTray = () => {
  if (SMOKE_MODE || tray) return;
  const iconPath = path.join(app.getAppPath(), "build", "icon.ico");
  tray = new Tray(iconPath);
  tray.setToolTip("Sali Cinema · Telefon sunucusu aktif");
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "Sali Cinema'yı aç", click: showMainWindow },
    { type: "separator" },
    {
      label: "Telefon sunucusunu kapat ve çık",
      click: () => {
        quitting = true;
        app.quit();
      }
    }
  ]));
  tray.on("double-click", showMainWindow);
};

const assertTrustedMainRenderer = (event) => {
  if (
    !mainWindow
    || mainWindow.isDestroyed()
    || event.sender !== mainWindow.webContents
  ) {
    throw new Error("Yetkisiz masaüstü IPC isteği reddedildi.");
  }
};

ipcMain.handle("desktop:get-state", (event) => {
  assertTrustedMainRenderer(event);
  return getDesktopState();
});
ipcMain.handle("desktop:toggle-fullscreen", (event) => {
  assertTrustedMainRenderer(event);
  if (!mainWindow) return getDesktopState();
  mainWindow.setFullScreen(!mainWindow.isFullScreen());
  return getDesktopState();
});
ipcMain.handle("desktop:set-fullscreen", (event, value) => {
  assertTrustedMainRenderer(event);
  if (!mainWindow) return getDesktopState();
  mainWindow.setFullScreen(Boolean(value));
  return getDesktopState();
});
ipcMain.handle("desktop:minimize", (event) => {
  assertTrustedMainRenderer(event);
  mainWindow?.minimize();
  return true;
});
ipcMain.handle("desktop:quit", (event) => {
  assertTrustedMainRenderer(event);
  app.quit();
  return true;
});
ipcMain.handle("desktop:check-for-updates", async (event) => {
  assertTrustedMainRenderer(event);
  if (!app.isPackaged || desktopUpdateState.status === "disabled") return desktopUpdateState;
  await autoUpdater.checkForUpdates();
  return desktopUpdateState;
});
ipcMain.handle("media-bridge:get-state", (event) => {
  assertTrustedMainRenderer(event);
  return mediaBridge?.getState() || {
    status: "unavailable",
    mountReady: false,
    nativePlayerReady: false
  };
});
ipcMain.handle("media-bridge:configure", async (event, token) => {
  assertTrustedMainRenderer(event);
  const cleanToken = String(token || "").trim();
  if (cleanToken.length < 20 || cleanToken.length > 256) {
    throw new Error("Real-Debrid anahtarı geçersiz.");
  }
  persistDesktopEnvironmentValue("REAL_DEBRID_TOKEN", cleanToken);
  process.env.REAL_DEBRID_TOKEN = cleanToken;
  return startMediaBridge(cleanToken);
});
ipcMain.handle("native-player-overlay:get-status", async (event) => {
  if (
    !nativePlayerOverlayWindow
    || nativePlayerOverlayWindow.isDestroyed()
    || event.sender !== nativePlayerOverlayWindow.webContents
  ) {
    return { active: false };
  }
  const ownerWindow = nativePlayerOverlayWindow;
  const sessionId = nativePlayerOverlaySessionId;
  const ownerContext = nativePlayerOverlayContext;
  let snapshot = await mediaBridge?.getNativePlayerSnapshot() || { active: false };
  if (!sessionId || nativePlayerOverlayWindow !== ownerWindow || ownerWindow.isDestroyed()
    || event.sender !== ownerWindow.webContents || sessionId !== nativePlayerOverlaySessionId
    || ownerContext !== nativePlayerOverlayContext) return { active: false };
  try {
    snapshot = await ensureNativeSubtitleScope(captureNativeSubtitleOwner(event), snapshot);
  } catch {
    // A changing track or an unavailable pipe cannot expose another scope's delay.
    snapshot = { ...snapshot, subtitleSyncKey: "", subtitleDelay: null };
  }
  if (ownerContext !== nativePlayerOverlayContext || sessionId !== nativePlayerOverlaySessionId) return { active: false };
  let episodeIntro = null;
  try { backendModule?.recordNativeSourceSubtitles?.(sessionId, snapshot); }
  catch { /* Subtitle evidence must never interrupt playback status. */ }
  if (snapshot.active === true && snapshot.pathStable === true) {
    try { backendModule?.touchEpisodeIntroPlayback?.(); }
    catch { /* Every native media keeps background analysis away from playback. */ }
  }
  const episodeContext = ownerContext && ["show", "tv"].includes(ownerContext.mediaType)
    && Number.isSafeInteger(ownerContext.tmdbId) && ownerContext.tmdbId > 0
    && Number.isSafeInteger(ownerContext.seasonNumber) && ownerContext.seasonNumber >= 0
    && Number.isSafeInteger(ownerContext.episodeNumber) && ownerContext.episodeNumber >= 1;
  if (snapshot.active && snapshot.pathStable === true && episodeContext) {
    try {
      const evidence = backendModule?.recordNativeEpisodeIntro?.(sessionId, snapshot, {
        type: ownerContext.mediaType, tmdbId: ownerContext.tmdbId,
        seasonNumber: ownerContext.seasonNumber, episodeNumber: ownerContext.episodeNumber
      });
      if (evidence && typeof evidence.then === "function") {
        // This callback is intentionally synchronous. Never send a Promise
        // through Electron IPC or let an accidentally async rejection escape.
        void Promise.resolve(evidence).catch(() => {});
      } else if (evidence && ["ready", "pending", "unavailable"].includes(evidence.status)
        && evidence.sessionId === sessionId && typeof evidence.sourceKey === "string") {
        const value = evidence.intro;
        const validReady = evidence.status === "ready" && /^[a-f0-9]{64}$/i.test(evidence.sourceKey)
          && value && Number.isFinite(value.start) && Number.isFinite(value.end)
          && Number.isFinite(value.confidence) && value.confidence >= 0.9 && value.confidence <= 1
          && ["chapter", "audio-fingerprint"].includes(value.source);
        if (evidence.status !== "ready" || validReady) episodeIntro = {
          status: evidence.status, sessionId, sourceKey: evidence.sourceKey,
          intro: validReady ? { start: value.start, end: value.end, source: value.source, confidence: value.confidence } : null,
          ...(typeof evidence.reasonCode === "string" ? { reasonCode: evidence.reasonCode.slice(0, 100) } : {})
        };
      }
    }
    catch { /* Missing intro evidence must never interrupt playback status. */ }
  }
  const playerWindow = nativePlayerWindowMode?.window;
  return { ...snapshot, sessionId, episodeIntro, fullscreen: Boolean(playerWindow && !playerWindow.isDestroyed() && playerWindow.isFullScreen()), pip: Boolean(nativePlayerWindowMode?.pip) };
});

ipcMain.handle("native-player-overlay:report-progress", async (event, payload = {}) => {
  if (
    !nativePlayerOverlayWindow
    || nativePlayerOverlayWindow.isDestroyed()
    || event.sender !== nativePlayerOverlayWindow.webContents
  ) return { ok: false };

  const tmdbId = Math.max(0, Number(payload.tmdbId || 0) || 0);
  const mediaType = payload.mediaType === "show" || payload.mediaType === "tv" ? "tv" : "movie";
  const seasonNumber = Math.max(0, Number(payload.seasonNumber || 0) || 0);
  const episodeNumber = Math.max(0, Number(payload.episodeNumber || 0) || 0);
  const progressMs = Math.max(0, Math.floor((Number(payload.position || 0) || 0) * 1000));
  const durationMs = Math.max(0, Math.floor((Number(payload.duration || 0) || 0) * 1000));
  backendModule?.savePersonalMediaProgress?.(nativePlayerOverlaySessionId, progressMs, durationMs);
  if (!tmdbId || progressMs < 15_000) return { ok: true, skipped: true };

  const mediaKey = `tmdb-${mediaType}-${tmdbId}${seasonNumber && episodeNumber ? `-s${seasonNumber}-e${episodeNumber}` : ""}`;
  const finished = durationMs > 0 && (progressMs >= durationMs * 0.95 || durationMs - progressMs <= 60_000);
  const body = {
    continueWatching: [{
      mediaKey,
      tmdbId,
      type: mediaType,
      title: String(payload.title || "Sali Cinema"),
      originalTitle: String(payload.originalTitle || ""),
      year: Math.max(0, Number(payload.year || 0) || 0) || null,
      posterUrl: String(payload.posterUrl || ""),
      backdropUrl: String(payload.posterUrl || ""),
      seasonNumber: seasonNumber || null,
      episodeNumber: episodeNumber || null,
      episodeName: String(payload.episodeName || ""),
      runtimeMinutes: Math.max(0, Math.round(durationMs / 60_000)),
      progressMs,
      durationMs,
      removed: finished,
      updatedAt: Date.now()
    }],
    ...(finished ? {
      watchedEntries: [{
        mediaKey: mediaType === "tv" && seasonNumber && episodeNumber
          ? `show-${tmdbId}-S${String(seasonNumber).padStart(2, "0")}E${String(episodeNumber).padStart(2, "0")}`
          : `movie-${tmdbId}`,
        watched: true,
        tmdbId,
        seasonNumber: seasonNumber || null,
        episodeNumber: episodeNumber || null,
        updatedAt: Date.now()
      }]
    } : {})
  };

  try {
    const response = await fetchWithDeadline(`http://${LOOPBACK_HOST}:${DESKTOP_PORT}/api/sync/merge`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    }, 15_000);
    return await response.json().catch(() => ({ ok: response.ok }));
  } catch {
    return { ok: false };
  }
});

const fetchNativeStoryboard = async (sessionId, { prepare = false, duration = 0 } = {}) => {
  const cleanSessionId = String(sessionId || "").trim();
  if (!cleanSessionId) return { ok: false, status: 404, reason: "storyboard-session-missing" };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5_000);
  try {
    const response = await fetch(
      `http://${LOOPBACK_HOST}:${DESKTOP_PORT}/api/real-debrid/storyboard/${encodeURIComponent(cleanSessionId)}${prepare ? "/prepare" : ""}`,
      {
        method: prepare ? "POST" : "GET",
        cache: "no-store",
        signal: controller.signal,
        ...(prepare ? {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ duration: Math.max(0, Number(duration) || 0) })
        } : {})
      }
    );
    const payload = await response.json().catch(() => ({}));
    if (!response.ok && response.status !== 202) {
      return { ok: false, status: response.status, reason: payload?.error || "storyboard-http" };
    }
    if (payload?.ready && payload?.manifest?.sheets) {
      payload.manifest.sheets = payload.manifest.sheets.map((sheet) => ({
        ...sheet,
        url: `http://${LOOPBACK_HOST}:${DESKTOP_PORT}/api/real-debrid/storyboard/${encodeURIComponent(cleanSessionId)}/sheet/${encodeURIComponent(sheet.file)}`
      }));
    }
    return { statusCode: response.status, ...payload };
  } catch (error) {
    return {
      ok: false,
      status: error?.name === "AbortError" ? 504 : 503,
      reason: error instanceof Error ? error.message : "storyboard-fetch"
    };
  } finally {
    clearTimeout(timeout);
  }
};

const isNativeOverlaySender = (event) => Boolean(
  nativePlayerOverlayWindow
  && !nativePlayerOverlayWindow.isDestroyed()
  && event.sender === nativePlayerOverlayWindow.webContents
  && nativePlayerOverlaySessionId
);

ipcMain.handle("native-player-overlay:get-storyboard", async (event) => {
  if (!isNativeOverlaySender(event)) {
    return { ok: false, status: 410, reason: "overlay-inactive" };
  }
  return fetchNativeStoryboard(nativePlayerOverlaySessionId);
});
ipcMain.handle("native-player-overlay:prepare-storyboard", async (event, duration) => {
  if (!isNativeOverlaySender(event)) {
    return { ok: false, status: 410, reason: "overlay-inactive" };
  }
  return fetchNativeStoryboard(nativePlayerOverlaySessionId, {
    prepare: true,
    duration: Math.max(0, Number(duration) || 0)
  });
});
let nativeSubtitleDelayCommand = Promise.resolve();
let nativeSubtitleScopeState = null;
let nativeSubtitleScopeRestorePending = null;
const queueNativeSubtitleMutation = (operation) => {
  const result = nativeSubtitleDelayCommand.then(operation);
  nativeSubtitleDelayCommand = result.catch(() => {});
  return result;
};
const captureNativeSubtitleOwner = (event) => {
  const ownerWindow = nativePlayerOverlayWindow;
  const ownerSessionId = nativePlayerOverlaySessionId;
  const ownerContext = { ...nativePlayerOverlayContext };
  const ownerContextReference = nativePlayerOverlayContext;
  const ownerBridge = mediaBridge;
  const ownerProcess = ownerBridge?.mpvProcess;
  const ownerIpcPath = ownerBridge?.mpvIpcPath;
  const ownerSource = ownerBridge?.nativeMediaSource;
  const ownerMediaPath = String(ownerSource?.path || "");
  const ownerSourceKey = ownerContext.sourceKey;
  const isCurrent = () => isNativeOverlaySender(event)
    && nativePlayerOverlayWindow === ownerWindow
    && nativePlayerOverlaySessionId === ownerSessionId
    && nativePlayerOverlayContext === ownerContextReference
    && getNativeSubtitleIdentity(nativePlayerOverlayContext || {}) === getNativeSubtitleIdentity(ownerContext)
    && nativePlayerOverlayContext.sourceKey === ownerSourceKey
    && ownerBridge && ownerBridge === mediaBridge
    && ownerProcess && ownerProcess === ownerBridge.mpvProcess && ownerProcess.exitCode === null
    && ownerIpcPath && ownerIpcPath === ownerBridge.mpvIpcPath
    && ownerSource && ownerSource === ownerBridge.nativeMediaSource
    && ownerSource.player === ownerProcess && ownerSource.ipcPath === ownerIpcPath
    && ownerMediaPath && ownerMediaPath === ownerSource.path;
  const assertCurrent = (snapshot) => {
    if (!ownerContextReference || !isCurrent() || (snapshot && (
      !snapshot.active || !snapshot.pathStable || snapshot.mediaPath !== ownerMediaPath
    ))) throw new Error("Oynatma değişti; altyazı zaman ayarı kaydedilmedi.");
  };
  return { context: ownerContext, reference: ownerContextReference, bridge: ownerBridge,
    player: ownerProcess, source: ownerSource, sessionId: ownerSessionId, isCurrent, assertCurrent };
};
const getNativeSubtitleScopeState = (owner) => {
  if (!nativeSubtitleScopeState || nativeSubtitleScopeState.reference !== owner.reference
    || nativeSubtitleScopeState.player !== owner.player || nativeSubtitleScopeState.source !== owner.source) {
    nativeSubtitleScopeState = { reference: owner.reference, player: owner.player, source: owner.source,
      alternativesLoaded: false, selectionRestored: false, appliedSyncKey: null };
  }
  return nativeSubtitleScopeState;
};
const nativeSubtitleSnapshotWithScope = (owner, snapshot) => {
  const key = getNativeSubtitleSyncKey(owner.context, snapshot);
  const state = getNativeSubtitleScopeState(owner);
  return { ...snapshot, sessionId: owner.sessionId, subtitleSyncKey: state.appliedSyncKey === key ? key : "" };
};
const applyNativeSubtitleScope = async (owner, snapshot, { restoreSelection = false, force = false } = {}) => {
  owner.assertCurrent(snapshot);
  if (snapshot.tracksLoaded !== true || !Array.isArray(snapshot.tracks) || snapshot.tracks.length === 0) {
    return { ...snapshot, sessionId: owner.sessionId, subtitleSyncKey: "", subtitleDelay: null };
  }
  const state = getNativeSubtitleScopeState(owner);
  const manifest = readNativeSubtitleManifest(owner.context);
  if (!state.alternativesLoaded) {
    const pathKey = file => process.platform === "win32" ? path.resolve(file).toLowerCase() : path.resolve(file);
    const loaded = new Set(snapshot.tracks.filter(track => track?.externalFilename).map(track => pathKey(track.externalFilename)));
    const alternatives = listPersistedNativeSubtitles(owner.context).filter(file => !loaded.has(pathKey(file)));
    if (alternatives.length) {
      const selectedId = snapshot.subtitleId;
      // --sub-file makes MPV prefer an old external subtitle at launch. Add
      // retained alternatives only after MPV made its normal source selection;
      // the IPC "auto" mode keeps that selection, including explicit sid=no.
      try {
        await owner.bridge.sendNativePlayerCommands(alternatives.map(file => ["sub-add", file, "auto"]),
          { timeoutMs: 3_000 });
      } catch {
        // A missing/unreadable retained alternative must not block the active
        // track's controls or retry an entire import batch on every status poll.
      }
      owner.assertCurrent();
      snapshot = await owner.bridge.getNativePlayerSnapshot();
      owner.assertCurrent(snapshot);
      if (String(snapshot.subtitleId) !== String(selectedId) || snapshot.tracksLoaded !== true) {
        throw new Error("Altyazı seçimi değişti; zaman ayarı uygulanmadı.");
      }
    }
    state.alternativesLoaded = true;
  }
  if (restoreSelection && !state.selectionRestored) {
    const selection = manifest.sourceSelections[owner.context.sourceKey];
    const track = selection?.trackKey && snapshot.tracks.find((entry) => (
      getNativeSubtitleTrackKey(owner.context, entry) === selection.trackKey
    ));
    if (selection?.disabled || track && String(snapshot.subtitleId) !== String(track.id)) {
      await owner.bridge.controlNativePlayer("set-subtitle", selection.disabled ? "no" : track.id);
      owner.assertCurrent();
      snapshot = await owner.bridge.getNativePlayerSnapshot();
      owner.assertCurrent(snapshot);
      if (snapshot.tracksLoaded !== true || (selection.disabled
        ? ![false, null, undefined, "no"].includes(snapshot.subtitleId)
        : getNativeSubtitleTrackKey(owner.context, snapshot.tracks.find(entry => String(entry.id) === String(snapshot.subtitleId))) !== selection.trackKey)) {
        throw new Error("Altyazı seçimi doğrulanamadı.");
      }
    }
    state.selectionRestored = true;
  }
  const key = getNativeSubtitleSyncKey(owner.context, snapshot);
  if (force || state.appliedSyncKey !== key) {
    const seconds = key ? manifest.scopedDelays[key] ?? 0 : 0;
    const applied = await owner.bridge.controlNativePlayer("set-subtitle-delay", seconds);
    owner.assertCurrent();
    snapshot = await owner.bridge.getNativePlayerSnapshot();
    owner.assertCurrent(snapshot);
    if (applied !== true || getNativeSubtitleSyncKey(owner.context, snapshot) !== key
      || typeof snapshot.subtitleDelay !== "number" || !Number.isFinite(snapshot.subtitleDelay)
      || Math.abs(snapshot.subtitleDelay - seconds) > 1e-6) {
      state.appliedSyncKey = null;
      throw new Error("Altyazı zaman ayarı doğrulanamadı; kaydedilmedi.");
    }
    state.appliedSyncKey = key;
  }
  return nativeSubtitleSnapshotWithScope(owner, snapshot);
};
const ensureNativeSubtitleScope = async (owner, snapshot) => {
  owner.assertCurrent(snapshot);
  const state = getNativeSubtitleScopeState(owner);
  if (state.selectionRestored && state.appliedSyncKey === getNativeSubtitleSyncKey(owner.context, snapshot)) {
    return nativeSubtitleSnapshotWithScope(owner, snapshot);
  }
  // Status polling joins one pending restore instead of adding a write per poll.
  if (nativeSubtitleScopeRestorePending?.reference === owner.reference
    && nativeSubtitleScopeRestorePending.player === owner.player) return nativeSubtitleScopeRestorePending.promise;
  const pending = { reference: owner.reference, player: owner.player, promise: null };
  pending.promise = queueNativeSubtitleMutation(async () => {
    owner.assertCurrent();
    const current = await owner.bridge.getNativePlayerSnapshot();
    return applyNativeSubtitleScope(owner, current, { restoreSelection: true });
  });
  nativeSubtitleScopeRestorePending = pending;
  try { return await pending.promise; }
  finally { if (nativeSubtitleScopeRestorePending === pending) nativeSubtitleScopeRestorePending = null; }
};
const persistNativeSubtitleSelection = (owner, snapshot, manifest = readNativeSubtitleManifest(owner.context)) => {
  owner.assertCurrent(snapshot);
  if (!isNativeSubtitleKey(owner.context.sourceKey)) {
    writeNativeSubtitleManifest(owner.context, manifest);
    return;
  }
  const track = snapshot.tracks?.find((entry) => entry?.type === "sub" && String(entry.id) === String(snapshot.subtitleId));
  const trackKey = getNativeSubtitleTrackKey(owner.context, track);
  const disabled = snapshot.subtitleVisible === false || [false, null, undefined, "no"].includes(snapshot.subtitleId);
  if (!disabled && !trackKey) throw new Error("Altyazı seçimi doğrulanamadı; kaydedilmedi.");
  const selection = { disabled, ...(trackKey ? { trackKey } : {}) };
  if (trackKey && track.external === false) selection.embeddedId = track.id;
  if (trackKey && track.externalFilename) {
    const relative = path.relative(getNativeSubtitleDirectory(owner.context), path.resolve(track.externalFilename));
    if (relative && !relative.startsWith("..") && !path.isAbsolute(relative)) selection.externalName = path.basename(relative);
  }
  manifest.sourceSelections[owner.context.sourceKey] = selection;
  writeNativeSubtitleManifest(owner.context, manifest);
};
const setNativeSubtitleDelay = (event, value) => {
  if (!value || typeof value !== "object" || Array.isArray(value) || typeof value.seconds !== "number"
    || !Number.isFinite(value.seconds) || Math.abs(value.seconds) > 120 || !isNativeSubtitleKey(value.syncKey)) {
    throw new Error("Geçersiz altyazı zaman ayarı.");
  }
  const seconds = value.seconds, syncKey = value.syncKey;
  const owner = captureNativeSubtitleOwner(event);
  const ownerContext = owner.context;
  if (String(ownerContext.mediaType || "").toLowerCase() === "show"
    && Math.max(0, Number(ownerContext.episodeNumber || 0) || 0) < 1) {
    throw new Error("Bölüm bilgisi hazır olmadan altyazı zaman ayarı kaydedilemez.");
  }
  return queueNativeSubtitleMutation(async () => {
    owner.assertCurrent();
    const before = await owner.bridge.getNativePlayerSnapshot();
    owner.assertCurrent(before);
    if (getNativeSubtitleSyncKey(ownerContext, before) !== syncKey) {
      throw new Error("Altyazı değişti; altyazı zaman ayarı kaydedilmedi.");
    }
    const applied = await owner.bridge.controlNativePlayer("set-subtitle-delay", seconds);
    owner.assertCurrent();
    if (applied !== true) throw new Error("Altyazı zaman ayarı uygulanamadı.");
    const snapshot = await owner.bridge.getNativePlayerSnapshot();
    owner.assertCurrent(snapshot);
    if (getNativeSubtitleSyncKey(ownerContext, snapshot) !== syncKey) {
      getNativeSubtitleScopeState(owner).appliedSyncKey = null;
      throw new Error("Altyazı değişti; altyazı zaman ayarı kaydedilmedi.");
    }
    if (typeof snapshot.subtitleDelay !== "number" || !Number.isFinite(snapshot.subtitleDelay)
      || Math.abs(snapshot.subtitleDelay - seconds) > 0.000001) {
      throw new Error("Altyazı zaman ayarı doğrulanamadı; kaydedilmedi.");
    }
    const manifest = readNativeSubtitleManifest(ownerContext);
    manifest.scopedDelays[syncKey] = seconds;
    try {
      writeNativeSubtitleManifest(ownerContext, manifest);
    } catch {
      throw new Error("Altyazı zaman ayarı uygulandı ancak kaydedilemedi.");
    }
    const state = getNativeSubtitleScopeState(owner);
    state.appliedSyncKey = syncKey;
    return { ok: true, persisted: true, sessionId: owner.sessionId, snapshot: nativeSubtitleSnapshotWithScope(owner, snapshot) };
  });
};

ipcMain.handle("native-player-overlay:command", async (event, action, value) => {
  if (
    !nativePlayerOverlayWindow
    || nativePlayerOverlayWindow.isDestroyed()
    || event.sender !== nativePlayerOverlayWindow.webContents
  ) {
    throw new Error("Oynatıcı kontrol katmanı etkin değil.");
  }
  const normalizedAction = String(action || "");
  if (normalizedAction === "set-subtitle-delay") return setNativeSubtitleDelay(event, value);
  if (["set-subtitle", "cycle-subtitle", "toggle-subtitle"].includes(normalizedAction)) {
    const owner = captureNativeSubtitleOwner(event);
    return queueNativeSubtitleMutation(async () => {
      owner.assertCurrent(await owner.bridge.getNativePlayerSnapshot());
      await owner.bridge.controlNativePlayer(action, value);
      owner.assertCurrent();
      const snapshot = await owner.bridge.getNativePlayerSnapshot();
      owner.assertCurrent(snapshot);
      if (normalizedAction === "set-subtitle" && (value === "no" || value === false || value === null
        ? ![false, null, undefined, "no"].includes(snapshot.subtitleId)
        : String(snapshot.subtitleId) !== String(value))) throw new Error("Altyazı seçimi doğrulanamadı.");
      getNativeSubtitleScopeState(owner).selectionRestored = true;
      const applied = await applyNativeSubtitleScope(owner, snapshot, { force: true });
      persistNativeSubtitleSelection(owner, applied);
      return { ok: true, sessionId: owner.sessionId, snapshot: applied };
    });
  }
  if (normalizedAction === "quit") {
    const run = nativePlayerRun;
    if (run) {
      run.cancelled = true;
      run.userCancelled = true;
    }
    nativePlayerWindowMode = null;
    try {
      return await mediaBridge?.controlNativePlayer(action, value);
    } finally {
      await stopNativePlayerRun(run);
    }
  }
  if (["toggle-pip", "toggle-fullscreen"].includes(normalizedAction)) {
    const mode = nativePlayerWindowMode;
    const result = nativePlayerWindowCommand.then(() => controlNativePlayerWindow(mode, normalizedAction));
    nativePlayerWindowCommand = result.catch(() => {});
    return result;
  }
  return mediaBridge?.controlNativePlayer(action, value);
});
ipcMain.handle("native-player-overlay:import-subtitle", async (event) => {
  if (!isNativeOverlaySender(event) || !nativePlayerOverlayContext || !mediaBridge?.addNativeSubtitle) {
    throw new Error("Oynatıcı altyazı eklemeye hazır değil.");
  }

  const ownerWindow = nativePlayerOverlayWindow;
  const ownerSessionId = nativePlayerOverlaySessionId;
  const ownerContext = { ...nativePlayerOverlayContext };
  const owner = captureNativeSubtitleOwner(event);
  if (
    String(ownerContext.mediaType || "").toLowerCase() === "show"
    && Math.max(0, Number(ownerContext.episodeNumber || 0) || 0) < 1
  ) {
    throw new Error("Bölüm bilgisi hazır olmadan dış altyazı kalıcı olarak bağlanamaz.");
  }

  const selection = await dialog.showOpenDialog(ownerWindow, {
    title: "Dışarıdan altyazı ekle",
    buttonLabel: "Altyazıyı Ekle",
    properties: ["openFile"],
    filters: [
      { name: "Altyazı dosyaları", extensions: ["srt", "vtt", "ass", "ssa"] }
    ]
  });
  if (selection.canceled || !selection.filePaths?.[0]) return { ok: false, cancelled: true };

  if (
    !isNativeOverlaySender(event)
    || nativePlayerOverlayWindow !== ownerWindow
    || nativePlayerOverlaySessionId !== ownerSessionId
    || getNativeSubtitleIdentity(nativePlayerOverlayContext || {}) !== getNativeSubtitleIdentity(ownerContext)
  ) {
    return { ok: false, cancelled: true, reason: "playback-changed" };
  }

  return queueNativeSubtitleMutation(async () => {
    owner.assertCurrent(await owner.bridge.getNativePlayerSnapshot());
    const selectedPath = path.resolve(selection.filePaths[0]);
    const normalizedSubtitle = normalizeNativeSubtitleFile(selectedPath);
    const directory = getNativeSubtitleDirectory(ownerContext);
    fs.mkdirSync(directory, { recursive: true });
    const baseName = sanitizeNativeSubtitleSegment(path.basename(selectedPath, normalizedSubtitle.extension));
    const targetName = `${normalizedSubtitle.hash.slice(0, 16)}-${baseName}${normalizedSubtitle.extension}`;
    const targetPath = path.join(directory, targetName);
    const created = !fs.existsSync(targetPath);
    if (created) fs.writeFileSync(targetPath, normalizedSubtitle.bytes, { flag: "wx" });
    let added = false;
    try {
      const title = path.basename(selectedPath, normalizedSubtitle.extension);
      const language = inferNativeSubtitleLanguage(path.basename(selectedPath));
      const snapshot = await owner.bridge.addNativeSubtitle(targetPath, { title, language });
      added = true;
      owner.assertCurrent(snapshot);
      const selectedTrack = snapshot.tracks?.find(track => track?.type === "sub" && String(track.id) === String(snapshot.subtitleId));
      if (!selectedTrack?.externalFilename || path.resolve(selectedTrack.externalFilename) !== path.resolve(targetPath)) {
        throw new Error("Eklenen altyazı doğrulanamadı; kaydedilmedi.");
      }
      getNativeSubtitleScopeState(owner).selectionRestored = true;
      const applied = await applyNativeSubtitleScope(owner, snapshot, { force: true });
      const manifest = readNativeSubtitleManifest(ownerContext);
      manifest.entries[targetName] = {
        title,
        language,
        hash: normalizedSubtitle.hash,
        importedAt: new Date().toISOString()
      };
      persistNativeSubtitleSelection(owner, applied, manifest);
      return {
        ok: true,
        fileName: path.basename(selectedPath),
        persisted: true,
        deduplicated: !created,
        sessionId: owner.sessionId,
        snapshot: applied
      };
    } catch (error) {
      // Once MPV loaded it, keep the immutable copy even if persistence fails.
      if (created && !added) {
        try { fs.unlinkSync(targetPath); } catch {}
      }
      throw error;
    }
  });
});
ipcMain.handle("personal-media:choose", async (event, folder = false) => {
  assertTrustedMainRenderer(event);
  const selection = await dialog.showOpenDialog(mainWindow, {
    // Windows openDirectory hides files. Choose a file inside the folder so
    // Blu-ray index files and videos remain visible while browsing its contents.
    title: folder ? "Eklenecek klasörün içinden bir dosya seç (BDMV veya video)" : "Film veya Blu-ray dosyası aç",
    buttonLabel: folder ? "Bulunduğu klasörü ekle" : "Dosyayı ekle",
    properties: folder ? ["openFile"] : ["openFile", "multiSelections"],
    filters: folder ? [{ name: "Tüm dosyalar", extensions: ["*"] }] : [
      { name: "Filmler ve Blu-ray", extensions: ["mkv", "mp4", "m4v", "mov", "avi", "webm", "ts", "m2ts", "bdmv"] },
      { name: "Tüm dosyalar", extensions: ["*"] }
    ]
  });
  if (selection.canceled) return { cancelled: true };
  let added = 0;
  const ids = [];
  let truncated = false;
  const registeredPaths = new Set();
  for (const file of selection.filePaths) {
    const scanFolder = Boolean(folder) || /^(index|MovieObject)\.bdmv$/i.test(path.basename(file));
    const selectedPath = scanFolder ? path.dirname(file) : file;
    if (registeredPaths.has(selectedPath)) continue;
    registeredPaths.add(selectedPath);
    const result = await backendModule.personalMediaLibrary.register(selectedPath, scanFolder);
    added += result.added;
    ids.push(...result.ids);
    truncated ||= result.truncated;
  }
  return { added, ids, truncated, openId: !folder && ids.length === 1 ? ids[0] : undefined };
});
ipcMain.handle("personal-media:drop", async (event, files) => {
  assertTrustedMainRenderer(event);
  if (!Array.isArray(files) || files.length > 100) throw new Error("En fazla 100 dosya eklenebilir.");
  for (const file of files) await backendModule.personalMediaLibrary.register(String(file), false);
  return { ok: true };
});
ipcMain.handle("personal-media:refresh", async (event) => {
  assertTrustedMainRenderer(event);
  const errors = [];
  for (const root of backendModule.personalMediaLibrary.state.roots) {
    try { await backendModule.personalMediaLibrary.register(root, true); }
    catch { errors.push("Bir klasöre erişilemedi; diskin bağlı olduğunu kontrol et."); }
  }
  return { errors };
});

ipcMain.handle("native-player:play", async (event, request = {}) => {
  assertTrustedMainRenderer(event);
  const sessionId = String(request.sessionId || "").trim();
  if (!mediaBridge || !sessionId || !backendModule?.resolveNativePlaybackSource) {
    throw new Error("Yerel oynatma oturumu bulunamadı.");
  }
  if (nativePlayerRun) throw new Error("Oynatıcı zaten açılıyor veya açık.");
  const run = { cancelled: false };
  nativePlayerRun = run;
  const assertCurrentRun = () => {
    if (run.cancelled || quitting || nativePlayerRun !== run || !mainWindow || mainWindow.isDestroyed()) {
      throw new Error("Oynatma iptal edildi.");
    }
  };
  try {

    const source = await backendModule.resolveNativePlaybackSource(sessionId, {
      tmdbId: Number(request.tmdbId || 0) || undefined,
      seasonNumber: Number(request.seasonNumber || 0) || undefined,
      episodeNumber: Number(request.episodeNumber || 0) || undefined
    });
    assertCurrentRun();
    if (!source?.path) {
      throw new Error("Bu kaynak yerel REMUX oynatıcıya uygun değil.");
    }
    const nativeSubtitleContext = {
      title: String(request.title || source.filename || "Sali Cinema"),
      tmdbId: Number(request.tmdbId || 0) || 0,
      mediaType: String(request.type || "movie"),
      year: Number(request.year || 0) || 0,
      seasonNumber: Number(request.seasonNumber || 0) || 0,
      episodeNumber: Number(request.episodeNumber || 0) || 0,
      sourceKey: getNativeSubtitleSourceKey(source)
    };
    const nativeSubtitleManifest = readNativeSubtitleManifest(nativeSubtitleContext);

    // Storyboard extraction performs random reads across the same REMUX. The
    // overlay starts it only after MPV has a safe forward buffer; doing it here
    // competed with the first playback seconds and repeatedly emptied cache.

    const playerWindow = mainWindow;
    const previousWindowMode = {
      fullscreen: Boolean(playerWindow && !playerWindow.isDestroyed() && playerWindow.isFullScreen()),
      kiosk: Boolean(playerWindow && !playerWindow.isDestroyed() && playerWindow.isKiosk()),
      alwaysOnTop: Boolean(playerWindow && !playerWindow.isDestroyed() && playerWindow.isAlwaysOnTop()),
      minimumSize: playerWindow?.getMinimumSize() || [1280, 720],
      bounds: playerWindow?.getNormalBounds() || null,
      maximized: Boolean(playerWindow?.isMaximized())
    };
    const windowMode = { window: playerWindow, pip: false, beforePip: null, boundsChanged: false, windowedBounds: previousWindowMode.bounds };
    nativePlayerWindowMode = windowMode;
    const restorePlayerWindowMode = async () => {
      if (nativePlayerWindowMode === windowMode) nativePlayerWindowMode = null;
      // Revoke queued controls and drain the current transition before restoring
      // the original app window; late PiP/fullscreen work cannot resize it again.
      await nativePlayerWindowCommand.catch(() => {});
      if (quitting || !playerWindow || playerWindow.isDestroyed()) return;
      if (windowMode.boundsChanged) {
        await setKioskAndWait(playerWindow, false);
        await setFullScreenAndWait(playerWindow, false);
        if (quitting || playerWindow.isDestroyed()) return;
        playerWindow.setMinimumSize(...previousWindowMode.minimumSize);
        playerWindow.setBounds(previousWindowMode.bounds, false);
        if (previousWindowMode.maximized) playerWindow.maximize();
      }
      await setKioskAndWait(playerWindow, previousWindowMode.kiosk);
      await setFullScreenAndWait(playerWindow, previousWindowMode.fullscreen);
      if (quitting || playerWindow.isDestroyed()) return;
      playerWindow.setAlwaysOnTop(previousWindowMode.alwaysOnTop);
    };

    try {
      if (playerWindow && !playerWindow.isDestroyed()) {
        playerWindow.setAlwaysOnTop(false);
        await setKioskAndWait(playerWindow, false);
        assertCurrentRun();
        await setFullScreenAndWait(playerWindow, true);
        assertCurrentRun();
      }

      const playerHost = await createNativePlayerHost(playerWindow);
      assertCurrentRun();
      const parentWindowHandle = playerHost?.handle || "";
      if (!parentWindowHandle) {
        throw new Error("Sali Cinema oynatıcı yüzeyi hazırlanamadı.");
      }

      if (mediaPowerBlockerId === null || !powerSaveBlocker.isStarted(mediaPowerBlockerId)) {
        mediaPowerBlockerId = powerSaveBlocker.start("prevent-display-sleep");
      }

      const runPlaybackAttempt = async (sourcePath, {
        startSeconds = Number(request.startSeconds || 0) || 0,
        safeVideoMode = false
      } = {}) => {
        assertCurrentRun();
        let playbackError = null;
        const playback = mediaBridge.playNative({
          sourcePath,
          subtitles: [...new Set(Array.isArray(source.subtitles) ? source.subtitles : [])],
          // Restore by verified track identity below; a detached launch-time
          // selector could otherwise overwrite a later explicit user choice.
          preferredSubtitle: "",
          subtitleDisabled: Boolean(nativeSubtitleManifest.sourceSelections[nativeSubtitleContext.sourceKey]?.disabled),
          // Legacy media-wide offsets have no verified source/track ownership.
          subtitleDelay: 0,
          title: String(request.title || source.filename || "Sali Cinema"),
          startSeconds,
          parentWindowHandle,
          safeVideoMode
        }).catch((error) => {
          playbackError = error;
          return null;
        });
        const readyDeadline = Date.now() + 5_000;
        while (
          !playbackError
          && !run.cancelled
          && !quitting
          && !mediaBridge.getState().nativePlayerActive
          && Date.now() < readyDeadline
        ) {
          await delay(80);
        }
        assertCurrentRun();
        if (playbackError) throw playbackError;
        if (mediaBridge.getState().nativePlayerActive && !nativePlayerOverlayWindow) {
          await createNativePlayerOverlay(playerWindow, {
            title: String(request.title || source.filename || "Sali Cinema"),
            sessionId,
            previewImage: String(request.previewImage || ""),
            tmdbId: Number(request.tmdbId || 0) || 0,
            mediaType: String(request.type || "movie"),
            originalTitle: String(request.originalTitle || ""),
            year: Number(request.year || 0) || 0,
            posterUrl: String(request.previewImage || ""),
            runtimeSeconds: Number(request.runtimeSeconds || 0) || 0,
            seasonNumber: Number(request.seasonNumber || 0) || 0,
            episodeNumber: Number(request.episodeNumber || 0) || 0,
            sourceLabel: source.playbackMode === "local-file" ? "Bilgisayarımdan" : source.playbackMode === "zurg-mounted-file" ? "Yerel arşiv" : "Real-Debrid",
            sourceFilename: String(source.filename || ""),
            sourceKey: nativeSubtitleContext.sourceKey,
            introWindow: request.introWindow || null
          });
          assertCurrentRun();
        }
        const result = await playback;
        if (playbackError) throw playbackError;
        return result;
      };

      const fallbackPath = String(source.fallbackPath || "").trim();
      let result = null;
      let fallbackAttempted = false;
      try {
        result = await runPlaybackAttempt(source.path);
        if (!result?.ok) {
          result = await runPlaybackAttempt(source.path, {
            startSeconds: Math.max(
              0,
              Number(result?.lastPositionSeconds || request.startSeconds || 0) || 0
            ),
            safeVideoMode: true
          });
        }
      } catch (error) {
        if (!fallbackPath || fallbackPath === source.path) throw error;
        fallbackAttempted = true;
        result = await runPlaybackAttempt(fallbackPath);
      }
      if (!result?.ok && !fallbackAttempted && fallbackPath && fallbackPath !== source.path) {
        result = await runPlaybackAttempt(fallbackPath);
      }
      return result;
    } finally {
      await stopNativePlayerRun(run).catch(() => {});
      if (mediaPowerBlockerId !== null && powerSaveBlocker.isStarted(mediaPowerBlockerId)) {
        powerSaveBlocker.stop(mediaPowerBlockerId);
        mediaPowerBlockerId = null;
      }
      if (!quitting && playerWindow && !playerWindow.isDestroyed()) {
        const wasVisible = playerWindow.isVisible();
        const wasMinimized = playerWindow.isMinimized();
        await restorePlayerWindowMode();
        if (!quitting && !playerWindow.isDestroyed()) {
          if (!wasVisible) playerWindow.hide();
          else if (wasMinimized) playerWindow.minimize();
        }
      }
    }
  } catch (error) {
    // A user close is terminal, not a launch failure. The renderer retries
    // rejected launches, which would reopen a player the user just closed.
    if (run.userCancelled) return { ok: true, cancelled: true };
    throw error;
  } finally {
    await run.stopPromise?.catch(() => {});
    if (nativePlayerRun === run) nativePlayerRun = null;
  }
});
ipcMain.handle("native-player:stop", async (event) => {
  assertTrustedMainRenderer(event);
  const run = nativePlayerRun;
  if (run) {
    run.cancelled = true;
    run.userCancelled = true;
  }
  nativePlayerWindowMode = null;
  await stopNativePlayerRun(run);
  return true;
});

app.on("second-instance", () => {
  showMainWindow();
});

app.on("before-quit", () => {
  quitting = true;
  backendModule?.stopEpisodeIntroAnalysis?.();
  if (nativePlayerRun) nativePlayerRun.cancelled = true;
  nativePlayerWindowMode = null;
  tray?.destroy();
  tray = null;
  destroyNativePlayerOverlay();
  void destroyNativePlayerHost();
  if (localLibraryReindexTimer) {
    clearInterval(localLibraryReindexTimer);
    localLibraryReindexTimer = null;
  }
  if (desktopUpdateTimer) {
    clearInterval(desktopUpdateTimer);
    desktopUpdateTimer = null;
  }
  if (mediaPowerBlockerId !== null && powerSaveBlocker.isStarted(mediaPowerBlockerId)) {
    powerSaveBlocker.stop(mediaPowerBlockerId);
  }
  mediaPowerBlockerId = null;
  void mediaBridge?.stop({ keepServices: true });
  backendModule?.httpServer?.closeAllConnections?.();
  backendModule?.httpServer?.close?.();
});

app.on("window-all-closed", () => {
  // Keep the unified backend alive in the tray for Android clients.
});

app.on("activate", showMainWindow);

const bootDesktop = async () => {
  console.log("SALI_DESKTOP_BOOT waiting-for-ready");
  await app.whenReady();
  console.log("SALI_DESKTOP_BOOT ready");
  app.setAppUserModelId(APP_ID);
  Menu.setApplicationMenu(null);

  try {
    const applicationUrl = await startBackend();
    await createMainWindow(applicationUrl);
    createBackgroundTray();
    configureDesktopAutoUpdater();
    if (app.isPackaged && process.platform === "win32") {
      app.setLoginItemSettings({
        openAtLogin: true,
        path: process.execPath,
        args: ["--sali-background"]
      });
    }
  } catch (error) {
    const message = error instanceof Error ? error.stack || error.message : String(error);
    console.error(message);
    try {
      const logPath = path.join(app.getPath("userData"), "startup-error.log");
      fs.appendFileSync(logPath, `[${new Date().toISOString()}] ${message}\n`, "utf8");
    } catch {
      // The error dialog remains the final fallback if the data directory is unavailable.
    }
    if (SMOKE_OUTPUT) {
      fs.mkdirSync(path.dirname(SMOKE_OUTPUT), { recursive: true });
      fs.writeFileSync(
        SMOKE_OUTPUT,
        `${JSON.stringify({ ok: false, error: message }, null, 2)}\n`,
        "utf8"
      );
    }
    app.exit(1);
  }
};

if (gotSingleInstanceLock) {
  void bootDesktop();
}
