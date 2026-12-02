const { spawn, spawnSync } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");

const DEFAULT_ROOT = "D:\\SaliCinema";
const ZURG_PORT = 9999;
const RCLONE_RC_PORT = 5572;
const MOUNT_PATH = "Z:";
const INITIAL_CACHE_PAUSE_SECONDS = 8;
const SEEK_CACHE_PAUSE_SECONDS = 2;
const SEEK_STABLE_BUFFER_SECONDS = 15;
const HEALTH_CONSTRAINED_CACHE_PAUSE_SECONDS = 16;
const HEALTH_CRITICAL_CACHE_PAUSE_SECONDS = 24;
const HEALTH_SAMPLE_INTERVAL_MS = 1_000;
const HEALTH_BUFFER_WARNING_SECONDS = 12;
const HEALTH_BUFFER_CRITICAL_SECONDS = 6;
const SUBTITLE_REST_MARGIN = 48;
const SUBTITLE_CONTROLS_MARGIN = 170;
const DEFAULT_TOTAL_CACHE_GB = 80;
const DEFAULT_RCLONE_CACHE_GB = 56;
const DEFAULT_MIN_FREE_GB = 50;
const CHILD_LOG_MAX_BYTES = 8 * 1024 * 1024;
const CHILD_LOG_SANITIZE_MAX_BYTES = 32 * 1024 * 1024;
const NATIVE_VIDEO_COLOR_PROPERTIES = ["saturation", "hue", "brightness", "contrast"];
const DEFAULT_NATIVE_VIDEO_COLOR = Object.freeze({ saturation: 0, hue: 0, brightness: 0, contrast: 0 });

const validateNativeVideoColor = (value) => {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || Reflect.ownKeys(value).length !== NATIVE_VIDEO_COLOR_PROPERTIES.length
    || !NATIVE_VIDEO_COLOR_PROPERTIES.every((property) => (
      Object.prototype.hasOwnProperty.call(value, property)
      && typeof value[property] === "number" && Number.isFinite(value[property])
      && value[property] >= -100 && value[property] <= 100
    ))) {
    throw new Error("Geçersiz görüntü renk ayarı.");
  }
  return Object.fromEntries(NATIVE_VIDEO_COLOR_PROPERTIES.map((property) => [property, value[property]]));
};

const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));
const fetchWithDeadline = (url, init = {}, timeoutMs = 5_000) => {
  const timeoutSignal = AbortSignal.timeout(Math.max(500, Number(timeoutMs) || 5_000));
  const parentSignal = init.signal || null;
  const signal = parentSignal
    ? AbortSignal.any([parentSignal, timeoutSignal])
    : timeoutSignal;
  return fetch(url, { ...init, signal });
};
let nativeIpcRequestSerial = 0;

const stableHash = (value) => crypto
  .createHash("sha256")
  .update(String(value || ""), "utf8")
  .digest("hex");

const normalizeCommandLine = (value) => String(value || "")
  .replace(/["']/g, "")
  .replace(/\\/g, "/")
  .replace(/\s+/g, " ")
  .trim()
  .toLowerCase();

const commandLineMatches = (commandLine, executablePath, args) => {
  const actual = normalizeCommandLine(commandLine);
  const expected = normalizeCommandLine([executablePath, ...args].join(" "));
  const expectedArgs = normalizeCommandLine(args.join(" "));
  return actual === expected || (expectedArgs && actual.endsWith(expectedArgs));
};

const queryWindowsMediaProcesses = () => {
  if (process.platform !== "win32") return { available: false, processes: [] };
  const script = [
    "$items = Get-CimInstance Win32_Process | Where-Object { $_.Name -in @('rclone.exe','zurg.exe') } | Select-Object ProcessId,Name,ExecutablePath,CommandLine",
    "@($items) | ConvertTo-Json -Compress"
  ].join("; ");
  const result = spawnSync("powershell.exe", [
    "-NoProfile",
    "-NonInteractive",
    "-ExecutionPolicy", "Bypass",
    "-Command", script
  ], {
    windowsHide: true,
    encoding: "utf8",
    timeout: 8_000,
    maxBuffer: 2 * 1024 * 1024
  });
  if (result.status !== 0 || result.error) return { available: false, processes: [] };
  try {
    const parsed = JSON.parse(String(result.stdout || "[]").trim() || "[]");
    return {
      available: true,
      processes: (Array.isArray(parsed) ? parsed : [parsed]).map((entry) => ({
        pid: Math.max(0, Number(entry?.ProcessId) || 0),
        name: String(entry?.Name || "").toLowerCase(),
        executablePath: String(entry?.ExecutablePath || ""),
        commandLine: String(entry?.CommandLine || "")
      })).filter((entry) => entry.pid > 0)
    };
  } catch {
    return { available: false, processes: [] };
  }
};

const isProcessAlive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

const waitForProcessesToExit = async (pids, timeoutMs = 4_000) => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (pids.every((pid) => !isProcessAlive(pid))) return true;
    await delay(120);
  }
  return pids.every((pid) => !isProcessAlive(pid));
};

const stopWindowsProcess = (pid, force = false) => {
  if (process.platform !== "win32" || !Number.isInteger(pid) || pid < 1) return;
  spawnSync("taskkill.exe", ["/PID", String(pid), "/T", ...(force ? ["/F"] : [])], {
    windowsHide: true,
    stdio: "ignore",
    timeout: 5_000
  });
};

const stopChildProcessTree = (child, force = true) => {
  if (!child || child.exitCode !== null) return;
  const pid = Number(child.pid || 0);
  if (process.platform === "win32" && pid > 0) {
    stopWindowsProcess(pid, force);
    return;
  }
  try {
    child.kill(force ? "SIGKILL" : "SIGTERM");
  } catch {
    // Already gone.
  }
};

const waitForPathAbsence = async (filePath, timeoutMs) => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!fs.existsSync(filePath)) return true;
    await delay(150);
  }
  return !fs.existsSync(filePath);
};

const firstExistingPath = (candidates) => candidates.find((candidate) => (
  candidate && fs.existsSync(candidate)
)) || "";

const resolveMediaBridgeRoot = (runtimeRoot) => {
  if (process.env.SALI_MEDIA_BRIDGE_ROOT) return path.resolve(process.env.SALI_MEDIA_BRIDGE_ROOT);
  // Keep an existing installation and its caches in place. Fresh machines do
  // not need a D: drive or write access beside the installed application.
  if (fs.existsSync(DEFAULT_ROOT)) return path.resolve(DEFAULT_ROOT);
  const userDataRoot = runtimeRoot || process.env.SALI_RUNTIME_ROOT
    || path.join(process.env.APPDATA || os.homedir(), "sali-cinema");
  return path.resolve(userDataRoot, "media-bridge");
};

const findRcloneExecutable = () => {
  const localAppData = process.env.LOCALAPPDATA || "";
  const packageRoot = path.join(localAppData, "Microsoft", "WinGet", "Packages");
  const candidates = [
    process.env.RCLONE_PATH,
    path.join(localAppData, "Microsoft", "WinGet", "Links", "rclone.exe"),
    "C:\\Program Files\\rclone\\rclone.exe"
  ];

  try {
    const packageDirectories = fs.readdirSync(packageRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && /^Rclone\.Rclone_/i.test(entry.name))
      .map((entry) => path.join(packageRoot, entry.name));

    for (const packageDirectory of packageDirectories) {
      const versionDirectories = fs.readdirSync(packageDirectory, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => path.join(packageDirectory, entry.name));

      for (const versionDirectory of versionDirectories) {
        candidates.push(path.join(versionDirectory, "rclone.exe"));
      }
    }
  } catch {
    // Winget package root is optional.
  }

  return firstExistingPath(candidates);
};

const findZurgExecutable = (bridgeRoot) => firstExistingPath([
  process.env.ZURG_PATH,
  path.join(bridgeRoot, "tools", "zurg-v0.9.3-final", "zurg.exe"),
  "C:\\zurg\\zurg.exe"
]);

const findMpvExecutable = () => firstExistingPath([
  process.env.MPV_PATH,
  process.resourcesPath && path.join(process.resourcesPath, "tools", "mpv", "mpv.exe"),
  "C:\\Program Files\\MPV Player\\mpv.exe",
  "C:\\Program Files\\mpv\\mpv.exe",
  path.join(process.env.LOCALAPPDATA || "", "Programs", "mpv", "mpv.exe")
]);

const normalizeNativeMediaSource = (sourceValue) => {
  const value = String(sourceValue || "").trim();
  if (/^https?:\/\//i.test(value)) {
    const parsed = new URL(value);
    if (!["http:", "https:"].includes(parsed.protocol)) {
      throw new Error("Yerel oynatıcıya geçersiz ağ kaynağı gönderildi.");
    }
    return {
      value: parsed.href,
      extension: path.extname(parsed.pathname).toLowerCase(),
      title: path.basename(parsed.pathname)
    };
  }

  const resolvedPath = path.resolve(value);
  return {
    value: resolvedPath,
    extension: path.extname(resolvedPath).toLowerCase(),
    title: path.basename(resolvedPath)
  };
};

const yamlQuoted = (value) => JSON.stringify(String(value || ""));

const writeFileIfChanged = (filePath, content) => {
  const current = fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : "";
  if (current === content) return false;
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, "utf8");
  return true;
};

const restrictSecretFile = (filePath) => {
  if (process.platform !== "win32" || !fs.existsSync(filePath)) return;
  const account = [process.env.USERDOMAIN, process.env.USERNAME].filter(Boolean).join("\\");
  if (!account) return;

  spawnSync("icacls.exe", [
    filePath,
    "/inheritance:r",
    "/grant:r",
    `${account}:(R,W)`
  ], {
    windowsHide: true,
    stdio: "ignore"
  });
};

const redactSensitiveLogContent = (value) => String(value || "")
  .replace(/https?:\/\/[^\s"'<>]*real-debrid\.com[^\s"'<>]*/gi, "[real-debrid-url-redacted]")
  .replace(/(authorization\s*:\s*(?:bearer\s+)?)[^\s]+/gi, "$1[redacted]")
  .replace(/([?&](?:access_token|api_?key|token)=)[^&\s]+/gi, "$1[redacted]")
  .replace(/(\btoken\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s]+)/gi, "$1[redacted]");

const sanitizeExistingLogFile = (logPath) => {
  try {
    if (!fs.existsSync(logPath)) return;
    const size = fs.statSync(logPath).size;
    // Never load an unexpectedly large legacy log into memory. Rotation will
    // discard it instead of retaining a file that may contain signed RD URLs.
    if (size > CHILD_LOG_SANITIZE_MAX_BYTES) {
      fs.rmSync(logPath, { force: true });
      return;
    }
    const current = fs.readFileSync(logPath, "utf8");
    const sanitized = redactSensitiveLogContent(current);
    if (sanitized !== current) fs.writeFileSync(logPath, sanitized, "utf8");
  } catch {
    // Logging is diagnostic-only and must never block playback startup.
  }
};

const rotateLogFile = (logPath, maxBytes = CHILD_LOG_MAX_BYTES) => {
  try {
    if (!fs.existsSync(logPath) || fs.statSync(logPath).size < maxBytes) return false;
    sanitizeExistingLogFile(logPath);
    if (!fs.existsSync(logPath)) return true;
    const previousPath = `${logPath}.1`;
    fs.rmSync(previousPath, { force: true });
    fs.renameSync(logPath, previousPath);
    return true;
  } catch {
    return false;
  }
};

const appendChildLogs = (child, logPath, label) => {
  fs.mkdirSync(path.dirname(logPath), { recursive: true });
  sanitizeExistingLogFile(logPath);
  rotateLogFile(logPath);
  let stream = fs.createWriteStream(logPath, { flags: "a" });
  let writtenBytes = fs.existsSync(logPath) ? fs.statSync(logPath).size : 0;
  const prefix = () => `[${new Date().toISOString()}] [${label}] `;
  const write = (value) => {
    const content = `${prefix()}${redactSensitiveLogContent(value)}`;
    const contentBytes = Buffer.byteLength(content);
    if (writtenBytes + contentBytes >= CHILD_LOG_MAX_BYTES) {
      stream.end();
      rotateLogFile(logPath);
      stream = fs.createWriteStream(logPath, { flags: "a" });
      writtenBytes = 0;
    }
    stream.write(content);
    writtenBytes += contentBytes;
  };

  child.stdout?.on("data", (chunk) => write(chunk.toString()));
  child.stderr?.on("data", (chunk) => write(chunk.toString()));
  child.once("close", (code) => {
    write(`process exited with code ${code}\n`);
    stream.end();
  });
};

const waitForHttp = async (url, timeoutMs) => {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;

  while (Date.now() < deadline) {
    try {
      const response = await fetchWithDeadline(url, { cache: "no-store" }, 2_000);
      if (response.ok) return true;
      lastError = new Error(`HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await delay(250);
  }

  throw new Error(lastError?.message || `${url} zaman aşımına uğradı.`);
};

const waitForPath = async (filePath, timeoutMs) => {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    if (fs.existsSync(filePath)) return true;
    await delay(250);
  }

  throw new Error(`${filePath} bağlanamadı.`);
};

const waitForDirectoryPopulation = async (directoryPath, timeoutMs) => {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    try {
      if (fs.readdirSync(directoryPath).length > 0) return true;
    } catch {
      // The mount can exist a few seconds before Zurg finishes its first sync.
    }
    await delay(500);
  }

  return false;
};

class MediaBridgeController {
  constructor({ runtimeRoot, onStateChanged } = {}) {
    this.runtimeRoot = runtimeRoot;
    this.bridgeRoot = resolveMediaBridgeRoot(runtimeRoot);
    this.configRoot = path.join(this.bridgeRoot, "config");
    this.nativeVideoColorPath = path.join(this.configRoot, "video-color.json");
    this.nativeVideoColorPreferences = this.readNativeVideoColorPreferences();
    this.nativeVideoColorWrite = null;
    this.cacheRoot = path.join(this.bridgeRoot, "cache", "rclone-vfs");
    this.logRoot = path.join(this.bridgeRoot, "logs");
    this.watchLaterRoot = path.join(this.bridgeRoot, "player", "watch-later");
    this.serviceFingerprintPath = path.join(this.configRoot, "service-process-fingerprint.json");
    this.onStateChanged = typeof onStateChanged === "function" ? onStateChanged : () => {};
    this.zurgProcess = null;
    this.rcloneProcess = null;
    this.mpvProcess = null;
    this.mpvIpcPath = "";
    this.nativeMediaSource = null;
    this.lastNativePositionSeconds = 0;
    this.nativeSeekGeneration = 0;
    this.startPromise = null;
    this.stopRequested = false;
    this.serviceRecoveryTimer = null;
    this.serviceRecoveryAttempts = 0;
    this.serviceHealthTimer = null;
    this.serviceHealthFailures = 0;
    this.serviceGeneration = 0;
    this.configuredTokenFingerprint = "";
    this.nativeHealthTimer = null;
    this.nativeHealthGeneration = 0;
    this.nativeHealthSample = null;
    this.nativeHealthState = null;
    this.nativeHealthLastDrops = 0;
    this.nativeHealthLastMistimed = 0;
    this.nativeAdaptiveCachePauseSeconds = INITIAL_CACHE_PAUSE_SECONDS;
    this.nativeCachePauseWrite = null;
    this.nativeSeekGuardUntil = 0;
    this.mediaSupervisorConfigPath = path.join(this.configRoot, "media-supervisor.json");
    this.mediaSupervisorScriptPath = path.join(this.bridgeRoot, "tools", "media-service-supervisor.ps1");
    this.state = {
      status: "idle",
      tokenConfigured: false,
      zurgReady: false,
      mountReady: false,
      nativePlayerReady: Boolean(findMpvExecutable()),
      nativePlayerEmbedded: false,
      cacheRoot: this.cacheRoot,
      cacheMaxGb: Math.max(
        8,
        Number(process.env.RCLONE_CACHE_MAX_GB || DEFAULT_RCLONE_CACHE_GB) || DEFAULT_RCLONE_CACHE_GB
      ),
      totalCacheMaxGb: Math.max(
        16,
        Number(process.env.SALI_CACHE_TOTAL_GB || DEFAULT_TOTAL_CACHE_GB) || DEFAULT_TOTAL_CACHE_GB
      ),
      minFreeGb: Math.max(
        10,
        Number(process.env.SALI_CACHE_MIN_FREE_GB || DEFAULT_MIN_FREE_GB) || DEFAULT_MIN_FREE_GB
      ),
      mountPath: MOUNT_PATH,
      error: ""
    };
  }

  getState() {
    return { ...this.state };
  }

  readNativeVideoColorPreferences() {
    try {
      return validateNativeVideoColor(JSON.parse(fs.readFileSync(this.nativeVideoColorPath, "utf8")));
    } catch {
      // Missing, older or corrupt preferences leave the original neutral image.
      return { ...DEFAULT_NATIVE_VIDEO_COLOR };
    }
  }

  async setNativeVideoColor(value) {
    const videoColor = validateNativeVideoColor(value);
    const player = this.mpvProcess;
    const ipcPath = this.mpvIpcPath;
    const isCurrent = () => Boolean(player && player === this.mpvProcess && player.exitCode === null
      && ipcPath && ipcPath === this.mpvIpcPath);
    const previousWrite = this.nativeVideoColorWrite;
    const write = (async () => {
      if (previousWrite) await previousWrite.catch(() => {});
      if (!isCurrent()) throw new Error("Yerel oynatıcı oturumu değişti.");
      const results = await this.sendNativePlayerCommands([
        ...NATIVE_VIDEO_COLOR_PROPERTIES.map((property) => ["set_property", property, videoColor[property]]),
        ...NATIVE_VIDEO_COLOR_PROPERTIES.map((property) => ["get_property", property])
      ], { rejectOnError: true });
      if (!isCurrent()) throw new Error("Yerel oynatıcı oturumu değişti.");
      const acknowledgedColor = validateNativeVideoColor(Object.fromEntries(
        NATIVE_VIDEO_COLOR_PROPERTIES.map((property, index) => [property, results[index + NATIVE_VIDEO_COLOR_PROPERTIES.length]])
      ));
      // Synchronous atomic replacement keeps a session change or a newer reset
      // from interleaving between the acknowledgement and preference commit.
      const temporaryPath = `${this.nativeVideoColorPath}.${process.pid}.${crypto.randomUUID()}.tmp`;
      try {
        fs.mkdirSync(this.configRoot, { recursive: true });
        fs.writeFileSync(temporaryPath, `${JSON.stringify(acknowledgedColor, null, 2)}\n`, { encoding: "utf8", flag: "wx" });
        fs.renameSync(temporaryPath, this.nativeVideoColorPath);
      } catch (error) {
        try { fs.unlinkSync(temporaryPath); } catch {}
        throw new Error("Görüntü renk ayarı kaydedilemedi.", { cause: error });
      }
      this.nativeVideoColorPreferences = acknowledgedColor;
      return { ok: true, videoColor: { ...acknowledgedColor } };
    })();
    this.nativeVideoColorWrite = write;
    try {
      return await write;
    } finally {
      if (this.nativeVideoColorWrite === write) this.nativeVideoColorWrite = null;
    }
  }

  updateState(patch) {
    this.state = { ...this.state, ...patch };
    this.onStateChanged(this.getState());
    return this.getState();
  }

  buildZurgArguments(config) {
    return ["--config", config.zurgConfigPath];
  }

  buildRcloneArguments(config) {
    return [
      "mount",
      "zurg:",
      MOUNT_PATH,
      "--config", config.rcloneConfigPath,
      "--cache-dir", this.cacheRoot,
      "--vfs-cache-mode", "full",
      "--vfs-cache-max-size", `${this.state.cacheMaxGb}G`,
      "--vfs-cache-min-free-space", `${this.state.minFreeGb}G`,
      "--vfs-cache-max-age", "168h",
      "--vfs-cache-poll-interval", "30s",
      "--vfs-read-chunk-size", "16M",
      "--vfs-read-chunk-size-limit", "1G",
      "--vfs-read-chunk-streams", "2",
      "--vfs-read-ahead", "256M",
      "--buffer-size", "64M",
      "--dir-cache-time", "10s",
      "--attr-timeout", "1s",
      "--network-mode",
      "--volname", "Sali Cinema Zurg",
      "--rc",
      "--rc-addr", `127.0.0.1:${RCLONE_RC_PORT}`,
      "--rc-no-auth",
      "--log-file", path.join(this.logRoot, "rclone.log"),
      "--log-level", "INFO",
      "--no-console"
    ];
  }

  writeMediaSupervisorFiles({ zurgPath, rclonePath, zurgArguments, rcloneArguments }) {
    fs.mkdirSync(this.logRoot, { recursive: true });
    const supervisorConfig = {
      version: 1,
      enabled: true,
      ownerPid: process.pid,
      ownerStartedAt: new Date(Date.now() - Math.max(0, process.uptime()) * 1_000).toISOString(),
      zurgPath,
      zurgArguments,
      rclonePath,
      rcloneArguments,
      bridgeRoot: this.bridgeRoot,
      zurgHealthUrl: `http://127.0.0.1:${ZURG_PORT}/http/version.txt`,
      rcloneRcUrl: `http://127.0.0.1:${RCLONE_RC_PORT}`,
      mountCheckPath: `${MOUNT_PATH}\\__all__`,
      zurgConfigPath: path.join(this.configRoot, "zurg.yml"),
      rcloneConfigPath: path.join(this.configRoot, "rclone.conf"),
      logPath: path.join(this.logRoot, "media-supervisor.log")
    };
    writeFileIfChanged(
      this.mediaSupervisorConfigPath,
      `${JSON.stringify(supervisorConfig, null, 2)}\n`
    );

    const script = [
      "$ErrorActionPreference = 'SilentlyContinue'",
      "$mutex = $null",
      "try { $mutex = New-Object System.Threading.Mutex($false, 'Global\\SaliCinemaMediaSupervisor') } catch { exit 0 }",
      "$mutexAcquired = $false",
      "try { $mutexAcquired = $mutex.WaitOne(0) } catch [System.Threading.AbandonedMutexException] { $mutexAcquired = $true } catch { try { $mutex.Dispose() } catch {}; exit 0 }",
      "if (-not $mutex -or -not $mutexAcquired) { try { $mutex.Dispose() } catch {}; exit 0 }",
      "$configPath = $args[0]",
      "$mountFailures = 0",
      "$zurgFailures = 0",
      "$zurgBackoffSeconds = 8",
      "$nextZurgRestartAt = [DateTime]::MinValue",
      "$mountOccupiedLogged = $false",
      "$configReadFailures = 0",
      "function Read-Config {",
      "  if (-not (Test-Path -LiteralPath $configPath)) { return $null }",
      "  try { return (Get-Content -LiteralPath $configPath -Raw | ConvertFrom-Json) } catch { return $null }",
      "}",
      "function Log-Action([string]$message, $cfg) {",
      "  if (-not $cfg -or -not $cfg.logPath) { return }",
      "  $line = ('{0:o} {1}' -f (Get-Date), $message)",
      "  Add-Content -LiteralPath $cfg.logPath -Value $line -Encoding UTF8",
      "}",
      "function Test-Http([string]$url) {",
      "  try { $r = Invoke-WebRequest -UseBasicParsing -Uri $url -TimeoutSec 2; return [bool]$r.StatusCode } catch { return $false }",
      "}",
      "function Test-ProcessAlive([int]$processId) {",
      "  if ($processId -lt 1) { return $false }",
      "  try { $p = Get-Process -Id $processId -ErrorAction Stop; return -not $p.HasExited } catch { return $false }",
      "}",
      "function Test-OwnerAlive($cfg) {",
      "  $processId = [int]$cfg.ownerPid",
      "  if (-not (Test-ProcessAlive $processId)) { return $false }",
      "  if (-not $cfg.ownerStartedAt) { return $true }",
      "  try {",
      "    $p = Get-Process -Id $processId -ErrorAction Stop",
      "    $expected = ([DateTimeOffset]::Parse([string]$cfg.ownerStartedAt)).UtcDateTime",
      "    $actual = $p.StartTime.ToUniversalTime()",
      "    return [Math]::Abs(($actual - $expected).TotalSeconds) -lt 8",
      "  } catch { return $false }",
      "}",
      "function Join-Arguments($items) {",
      "  (($items | ForEach-Object { $s = [string]$_; if ($s -match '\\s') { '\"' + ($s -replace '\"', '\\\"') + '\"' } else { $s } }) -join ' ')",
      "}",
      "function Get-ManagedProcesses([string]$name, [string]$needle) {",
      "  @(Get-CimInstance Win32_Process | Where-Object { $_.Name -eq $name -and [string]$_.CommandLine -like ('*' + $needle + '*') })",
      "}",
      "function Stop-ManagedProcesses($items) {",
      "  foreach ($item in @($items)) { if ($item.ProcessId) { & taskkill.exe /PID $item.ProcessId /T /F | Out-Null } }",
      "}",
      "function Stop-RcloneIfZurgUnavailable($cfg) {",
      "  $stopped = $false",
      "  try {",
      "    $stats = Invoke-RestMethod -Method Post -Uri (([string]$cfg.rcloneRcUrl) + '/vfs/stats') -TimeoutSec 2",
      "    $cacheNeedle = ([string](Join-Path ([string]$cfg.bridgeRoot) 'cache\\rclone-vfs')).ToLowerInvariant()",
      "    $cachePath = ([string]$stats.diskCache.path).ToLowerInvariant()",
      "    if ($stats.fs -eq 'zurg:' -and $cachePath.Contains($cacheNeedle)) {",
      "      try { Invoke-WebRequest -UseBasicParsing -Method Post -Uri (([string]$cfg.rcloneRcUrl) + '/core/quit') -TimeoutSec 2 | Out-Null } catch {}",
      "      $stopped = $true",
      "      Start-Sleep -Milliseconds 500",
      "    }",
      "  } catch {}",
      "  $managedRclone = Get-ManagedProcesses 'rclone.exe' ([string]$cfg.rcloneConfigPath)",
      "  if ($managedRclone.Count -gt 0) { Stop-ManagedProcesses $managedRclone; $stopped = $true }",
      "  if ($stopped) { Log-Action 'rclone paused while zurg is unavailable' $cfg }",
      "}",
      "try {",
      "  while ($true) {",
      "    $cfg = Read-Config",
      "    if (-not $cfg) {",
      "      $configReadFailures += 1",
      "      if ($configReadFailures -ge 12) { break }",
      "      Start-Sleep -Milliseconds 750",
      "      continue",
      "    }",
      "    $configReadFailures = 0",
      "    if ($cfg.enabled -ne $true) { break }",
      "    if (Test-OwnerAlive $cfg) {",
      "      $mountFailures = 0",
      "      $zurgFailures = 0",
      "      $zurgBackoffSeconds = 8",
      "      $nextZurgRestartAt = [DateTime]::MinValue",
      "      Start-Sleep -Seconds 8",
      "      continue",
      "    }",
      "    $zurgHealthy = Test-Http ([string]$cfg.zurgHealthUrl)",
      "    if (-not $zurgHealthy) {",
      "      $zurgFailures += 1",
      "      if ($zurgFailures -ge 2) { Stop-RcloneIfZurgUnavailable $cfg }",
      "      if ((Get-Date) -lt $nextZurgRestartAt) { Start-Sleep -Seconds 8; continue }",
      "      if ($zurgFailures -lt 2) { Start-Sleep -Seconds 4; continue }",
      "      $managedZurg = Get-ManagedProcesses 'zurg.exe' ([string]$cfg.zurgConfigPath)",
      "      if ($managedZurg.Count -gt 0) { Stop-ManagedProcesses $managedZurg }",
      "      Start-Process -FilePath ([string]$cfg.zurgPath) -ArgumentList (Join-Arguments @($cfg.zurgArguments)) -WorkingDirectory ([string]$cfg.bridgeRoot) -WindowStyle Hidden",
      "      Log-Action ('zurg restarted; retry backoff ' + $zurgBackoffSeconds + 's') $cfg",
      "      $nextZurgRestartAt = (Get-Date).AddSeconds($zurgBackoffSeconds)",
      "      $zurgBackoffSeconds = [Math]::Min(300, $zurgBackoffSeconds * 2)",
      "      Start-Sleep -Seconds 3",
      "      $zurgFailures = 0",
      "      $mountFailures = 0",
      "      continue",
      "    }",
      "    $zurgFailures = 0",
      "    $zurgBackoffSeconds = 8",
      "    $nextZurgRestartAt = [DateTime]::MinValue",
      "    if (Test-Path -LiteralPath ([string]$cfg.mountCheckPath)) {",
      "      $mountFailures = 0",
      "      $mountOccupiedLogged = $false",
      "      Start-Sleep -Seconds 8",
      "      continue",
      "    }",
      "    $managedRclone = Get-ManagedProcesses 'rclone.exe' ([string]$cfg.rcloneConfigPath)",
      "    $mountRoot = Split-Path -Parent ([string]$cfg.mountCheckPath)",
      "    if ($mountRoot -and (Test-Path -LiteralPath $mountRoot) -and $managedRclone.Count -eq 0) {",
      "      $mountFailures = 0",
      "      if (-not $mountOccupiedLogged) { Log-Action ('mount occupied by another filesystem: ' + $mountRoot) $cfg; $mountOccupiedLogged = $true }",
      "      Start-Sleep -Seconds 15",
      "      continue",
      "    }",
      "    $mountOccupiedLogged = $false",
      "    $mountFailures += 1",
      "    if ($mountFailures -ge 3) {",
      "      if ($managedRclone.Count -gt 0) {",
      "        try { Invoke-WebRequest -UseBasicParsing -Method Post -Uri (([string]$cfg.rcloneRcUrl) + '/core/quit') -TimeoutSec 2 | Out-Null } catch {}",
      "        Start-Sleep -Milliseconds 500",
      "        $managedRclone = Get-ManagedProcesses 'rclone.exe' ([string]$cfg.rcloneConfigPath)",
      "        if ($managedRclone.Count -gt 0) { Stop-ManagedProcesses $managedRclone }",
      "      }",
      "      Start-Process -FilePath ([string]$cfg.rclonePath) -ArgumentList (Join-Arguments @($cfg.rcloneArguments)) -WorkingDirectory (Split-Path -Parent ([string]$cfg.rclonePath)) -WindowStyle Hidden",
      "      Log-Action 'rclone mount restarted' $cfg",
      "      $mountFailures = 0",
      "      Start-Sleep -Seconds 4",
      "      continue",
      "    }",
      "    Start-Sleep -Seconds 8",
      "  }",
      "} finally {",
      "  try { $mutex.ReleaseMutex() } catch {}",
      "  $mutex.Dispose()",
      "}",
      ""
    ].join("\r\n");
    writeFileIfChanged(this.mediaSupervisorScriptPath, script);
  }

  ensureMediaServiceSupervisor(options) {
    if (process.platform !== "win32") return;
    this.writeMediaSupervisorFiles(options);
    const child = spawn("powershell.exe", [
      "-NoProfile",
      "-NonInteractive",
      "-ExecutionPolicy", "Bypass",
      "-File", this.mediaSupervisorScriptPath,
      this.mediaSupervisorConfigPath
    ], {
      detached: true,
      windowsHide: true,
      stdio: "ignore"
    });
    child.unref();
  }

  createServiceFingerprints({ zurgPath, rclonePath, zurgArguments, rcloneArguments, config }) {
    const readConfig = (filePath) => {
      try {
        return fs.readFileSync(filePath, "utf8");
      } catch {
        return "";
      }
    };
    return {
      version: 1,
      zurg: stableHash(JSON.stringify({
        executable: normalizeCommandLine(zurgPath),
        arguments: zurgArguments.map(normalizeCommandLine),
        configuration: readConfig(config.zurgConfigPath)
      })),
      rclone: stableHash(JSON.stringify({
        executable: normalizeCommandLine(rclonePath),
        arguments: rcloneArguments.map(normalizeCommandLine),
        configuration: readConfig(config.rcloneConfigPath)
      }))
    };
  }

  readServiceFingerprints() {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.serviceFingerprintPath, "utf8"));
      if (parsed?.version !== 1) return null;
      if (typeof parsed.zurg !== "string" || typeof parsed.rclone !== "string") return null;
      return parsed;
    } catch {
      return null;
    }
  }

  writeServiceFingerprints(fingerprints) {
    writeFileIfChanged(
      this.serviceFingerprintPath,
      `${JSON.stringify({ ...fingerprints, reconciledAt: new Date().toISOString() }, null, 2)}\n`
    );
  }

  async stopManagedRclone(processes) {
    const pids = processes.map((entry) => entry.pid);
    if (pids.length === 0) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 1_500);
    await fetchWithDeadline(`http://127.0.0.1:${RCLONE_RC_PORT}/core/quit`, {
      method: "POST",
      signal: controller.signal
    }, 1_500).catch(() => undefined).finally(() => clearTimeout(timeout));
    if (await waitForProcessesToExit(pids, 3_000)) return;
    pids.forEach((pid) => stopWindowsProcess(pid, false));
    if (await waitForProcessesToExit(pids, 1_500)) return;
    pids.forEach((pid) => stopWindowsProcess(pid, true));
    await waitForProcessesToExit(pids, 2_000);
  }

  async stopManagedZurg(processes) {
    const pids = processes.map((entry) => entry.pid);
    if (pids.length === 0) return;
    pids.forEach((pid) => stopWindowsProcess(pid, false));
    if (await waitForProcessesToExit(pids, 2_000)) return;
    pids.forEach((pid) => stopWindowsProcess(pid, true));
    await waitForProcessesToExit(pids, 2_000);
  }

  async quiesceManagedRclone() {
    const rcUrl = `http://127.0.0.1:${RCLONE_RC_PORT}`;
    let ownsRcMount = false;
    try {
      const response = await fetchWithDeadline(`${rcUrl}/vfs/stats`, { method: "POST" }, 1_500);
      if (response.ok) {
        const stats = await response.json();
        const cachePath = normalizeCommandLine(stats?.diskCache?.path);
        ownsRcMount = stats?.fs === "zurg:"
          && cachePath.includes(normalizeCommandLine(this.cacheRoot));
      }
    } catch {
      // Process inventory below still works when rclone RC is unavailable.
    }
    if (ownsRcMount) {
      this.serviceGeneration += 1;
      await fetchWithDeadline(`${rcUrl}/core/quit`, { method: "POST" }, 1_500).catch(() => undefined);
      this.rcloneProcess = null;
      this.updateState({ mountReady: false });
    }
    const inventory = queryWindowsMediaProcesses();
    if (!inventory.available) return;
    const expectedConfig = normalizeCommandLine(path.join(this.configRoot, "rclone.conf"));
    const managedRclone = inventory.processes.filter((entry) => {
      const commandLine = normalizeCommandLine(entry.commandLine);
      return entry.name === "rclone.exe"
        && commandLine.includes("mount zurg: z:")
        && commandLine.includes(expectedConfig);
    });
    if (managedRclone.length === 0) return;
    // Only stop our own mount. Leaving it alive after Zurg disappears makes
    // every directory probe retry and can fill the log indefinitely.
    if (!ownsRcMount) this.serviceGeneration += 1;
    await this.stopManagedRclone(managedRclone);
    this.rcloneProcess = null;
    this.updateState({ mountReady: false });
  }

  async reconcileExternalServices({
    zurgPath,
    rclonePath,
    zurgArguments,
    rcloneArguments,
    config,
    desiredFingerprints
  }) {
    const inventory = queryWindowsMediaProcesses();
    if (!inventory.available) return;

    const expectedZurgConfig = normalizeCommandLine(config.zurgConfigPath);
    const expectedRcloneConfig = normalizeCommandLine(config.rcloneConfigPath);
    const managedZurg = inventory.processes.filter((entry) => (
      entry.name === "zurg.exe"
      && normalizeCommandLine(entry.commandLine).includes(expectedZurgConfig)
    ));
    const managedRclone = inventory.processes.filter((entry) => {
      const commandLine = normalizeCommandLine(entry.commandLine);
      return entry.name === "rclone.exe"
        && commandLine.includes("mount zurg: z:")
        && commandLine.includes(expectedRcloneConfig);
    });
    const previousFingerprints = this.readServiceFingerprints();
    const zurgCompatible = managedZurg.length === 1
      && commandLineMatches(managedZurg[0].commandLine, zurgPath, zurgArguments)
      && previousFingerprints?.zurg === desiredFingerprints.zurg;
    const rcloneCompatible = managedRclone.length === 1
      && commandLineMatches(managedRclone[0].commandLine, rclonePath, rcloneArguments)
      && previousFingerprints?.rclone === desiredFingerprints.rclone;

    const restartZurg = managedZurg.length > 0 && !zurgCompatible;
    const restartRclone = managedRclone.length > 0 && (!rcloneCompatible || restartZurg);
    if (!restartZurg && !restartRclone) return;

    // A generation bump makes close callbacks from intentionally replaced
    // children harmless. Ordinary app shutdown still keeps both services alive.
    this.serviceGeneration += 1;
    this.updateState({
      status: "reconciling",
      mountReady: false,
      error: "Medya servis ayarları güncelleniyor."
    });
    if (restartRclone) {
      await this.stopManagedRclone(managedRclone);
      this.rcloneProcess = null;
      await waitForPathAbsence(`${MOUNT_PATH}\\__all__`, 5_000);
    }
    if (restartZurg) {
      await this.stopManagedZurg(managedZurg);
      this.zurgProcess = null;
    }
  }


  scheduleServiceRecovery(reason = "media-service-unavailable") {
    if (this.stopRequested || this.serviceRecoveryTimer) return;
    const token = this.readConfiguredToken();
    if (!token) return;
    const attempt = Math.min(9, this.serviceRecoveryAttempts + 1);
    this.serviceRecoveryAttempts = attempt;
    const waitMs = Math.min(300_000, 1_500 * (2 ** (attempt - 1)));
    this.updateState({ status: "recovering", error: `${reason} · yeniden bağlanıyor` });
    this.serviceRecoveryTimer = setTimeout(async () => {
      this.serviceRecoveryTimer = null;
      if (this.stopRequested) return;
      const state = await this.start(token);
      if (state?.status === "ready" && state?.mountReady) {
        this.serviceRecoveryAttempts = 0;
        this.serviceHealthFailures = 0;
        return;
      }
      this.scheduleServiceRecovery(reason);
    }, waitMs);
    this.serviceRecoveryTimer.unref?.();
  }

  ensureServiceWatchdog() {
    if (this.serviceHealthTimer) return;
    this.serviceHealthTimer = setInterval(async () => {
      if (this.stopRequested || this.state.status !== "ready") return;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 1_500);
      const zurgHealthy = await fetchWithDeadline(`http://127.0.0.1:${ZURG_PORT}/http/version.txt`, {
        cache: "no-store",
        signal: controller.signal
      }, 1_500).then((response) => response.ok).catch(() => false).finally(() => clearTimeout(timeout));
      const mountHealthy = fs.existsSync(`${MOUNT_PATH}\\__all__`);
      if (zurgHealthy && mountHealthy) {
        this.serviceHealthFailures = 0;
        return;
      }
      this.serviceHealthFailures += 1;
      if (this.serviceHealthFailures < 2) return;
      this.updateState({
        zurgReady: zurgHealthy,
        mountReady: mountHealthy,
        status: "recovering",
        error: "Medya bağlantısı kesildi; otomatik onarım başlatıldı."
      });
      if (!zurgHealthy) await this.quiesceManagedRclone();
      this.scheduleServiceRecovery("medya bağlantısı kesildi");
    }, 10_000);
    this.serviceHealthTimer.unref?.();
  }

  ensureDirectories() {
    [
      this.bridgeRoot,
      this.configRoot,
      this.cacheRoot,
      this.logRoot,
      this.watchLaterRoot
    ].forEach((directory) => fs.mkdirSync(directory, { recursive: true }));
  }

  writeConfiguration(token) {
    this.ensureDirectories();

    const zurgConfigPath = path.join(this.configRoot, "zurg.yml");
    const rcloneConfigPath = path.join(this.configRoot, "rclone.conf");
    const inputConfigPath = path.join(this.configRoot, "mpv-input.conf");
    const mpvConfigPath = path.join(this.configRoot, "mpv.conf");

    const zurgConfig = [
      "zurg: v1",
      `token: ${yamlQuoted(token)}`,
      'host: "127.0.0.1"',
      `port: ${ZURG_PORT}`,
      "concurrent_workers: 16",
      "check_for_changes_every_secs: 10",
      "retain_rd_torrent_name: true",
      "retain_folder_name_extension: true",
      "expose_full_path: true",
      "enable_repair: true",
      "auto_delete_rar_torrents: false",
      "api_timeout_secs: 20",
      "download_timeout_secs: 20",
      "rate_limit_sleep_secs: 6",
      "retries_until_failed: 3",
      "network_buffer_size: 4194304",
      "serve_from_rclone: true",
      "verify_download_link: true",
      "directories:",
      "  shows:",
      "    group: media",
      "    group_order: 10",
      "    filters:",
      "      - has_episodes: true",
      "  movies:",
      "    group: media",
      "    group_order: 20",
      "    only_show_the_biggest_file: true",
      "    filters:",
      "      - regex: /.*/",
      ""
    ].join("\n");

    const rcloneConfig = [
      "[zurg]",
      "type = webdav",
      `url = http://127.0.0.1:${ZURG_PORT}/dav`,
      "vendor = other",
      "pacer_min_sleep = 0",
      ""
    ].join("\n");

    const inputConfig = [
      "SPACE cycle pause",
      "ENTER cycle pause",
      "LEFT seek -10 keyframes",
      "RIGHT seek 10 keyframes",
      "UP seek 60 keyframes",
      "DOWN seek -60 keyframes",
      "MBTN_BACK seek -10 keyframes",
      "MBTN_FORWARD seek 10 keyframes",
      "a cycle audio",
      "A cycle audio down",
      "s cycle sub",
      "S cycle sub down",
      "v cycle sub-visibility",
      "ESC quit-watch-later",
      "q quit-watch-later",
      "f cycle fullscreen",
      ""
    ].join("\n");

    const mpvConfig = [
      "hwdec=auto-safe",
      "vo=gpu-next",
      "gpu-api=d3d11",
      "gpu-context=d3d11",
      "fullscreen=yes",
      "force-window=yes",
      "keep-open=no",
      "alang=tr,tur,en,eng",
      "slang=tr,tur,und,en,eng",
      "sub-auto=fuzzy",
      "audio-file-auto=fuzzy",
      "cache=yes",
      "cache-on-disk=no",
      "demuxer-max-bytes=768MiB",
      "demuxer-max-back-bytes=256MiB",
      "demuxer-readahead-secs=60",
      "demuxer-seekable-cache=yes",
      "cache-pause=yes",
      // A one-second resume threshold caused a repeatable play/freeze loop on
      // UHD REMUX sources whenever the RD route dipped below source bitrate.
      "cache-pause-initial=yes",
      `cache-pause-wait=${INITIAL_CACHE_PAUSE_SECONDS}`,
      "network-timeout=12",
      "osd-on-seek=msg-bar",
      "osd-duration=1800",
      "save-position-on-quit=yes",
      "write-filename-in-watch-later-config=yes",
      ""
    ].join("\n");

    writeFileIfChanged(zurgConfigPath, zurgConfig);
    writeFileIfChanged(rcloneConfigPath, rcloneConfig);
    writeFileIfChanged(inputConfigPath, inputConfig);
    writeFileIfChanged(mpvConfigPath, mpvConfig);
    restrictSecretFile(zurgConfigPath);

    return { zurgConfigPath, rcloneConfigPath, inputConfigPath, mpvConfigPath };
  }

  async start(token) {
    const cleanToken = String(token || "").trim();
    if (!cleanToken) {
      return this.updateState({
        status: "waiting-token",
        tokenConfigured: false,
        error: "Real-Debrid anahtarı bekleniyor."
      });
    }

    const tokenFingerprint = stableHash(cleanToken);
    if (
      this.state.mountReady
      && fs.existsSync(`${MOUNT_PATH}\\__all__`)
      && this.configuredTokenFingerprint === tokenFingerprint
    ) {
      return this.updateState({ tokenConfigured: true, status: "ready", error: "" });
    }

    if (this.startPromise) return this.startPromise;

    this.startPromise = this.startInternal(cleanToken)
      .catch(async (error) => {
        const zurgHealthy = await fetchWithDeadline(`http://127.0.0.1:${ZURG_PORT}/http/version.txt`, {}, 1_500)
          .then((response) => response.ok).catch(() => false);
        if (!zurgHealthy) await this.quiesceManagedRclone();
        return this.updateState({
          status: "error",
          mountReady: false,
          error: error instanceof Error ? error.message : String(error)
        });
      })
      .finally(() => {
        this.startPromise = null;
      });

    return this.startPromise;
  }

  async startInternal(token) {
    this.stopRequested = false;
    this.updateState({ status: "starting", tokenConfigured: true, error: "" });

    const zurgPath = findZurgExecutable(this.bridgeRoot);
    const rclonePath = findRcloneExecutable();
    const mpvPath = findMpvExecutable();

    if (!zurgPath) throw new Error("Zurg bulunamadı. D:\\SaliCinema\\tools altındaki kurulum eksik.");
    if (!rclonePath) throw new Error("rclone bulunamadı.");
    if (!mpvPath) throw new Error("mpv bulunamadı.");

    const config = this.writeConfiguration(token);
    const zurgArguments = this.buildZurgArguments(config);
    const rcloneArguments = this.buildRcloneArguments(config);
    const desiredFingerprints = this.createServiceFingerprints({
      zurgPath,
      rclonePath,
      zurgArguments,
      rcloneArguments,
      config
    });
    // Publish ownership before touching the services. An already-running
    // detached supervisor then becomes passive immediately while this app
    // instance performs reconciliation/startup, avoiding double restarts.
    this.ensureMediaServiceSupervisor({
      zurgPath,
      rclonePath,
      zurgArguments,
      rcloneArguments
    });
    await this.reconcileExternalServices({
      zurgPath,
      rclonePath,
      zurgArguments,
      rcloneArguments,
      config,
      desiredFingerprints
    });
    const zurgHealthUrl = `http://127.0.0.1:${ZURG_PORT}/http/version.txt`;

    let zurgAlreadyRunning = false;
    try {
      await waitForHttp(zurgHealthUrl, 900);
      zurgAlreadyRunning = true;
    } catch {
      zurgAlreadyRunning = false;
    }

    if (!zurgAlreadyRunning) {
      await this.quiesceManagedRclone();
      const serviceGeneration = this.serviceGeneration;
      this.zurgProcess = spawn(zurgPath, zurgArguments, {
        cwd: this.bridgeRoot,
        detached: true,
        windowsHide: true,
        stdio: "ignore"
      });
      this.zurgProcess.unref();
      this.zurgProcess.once("close", () => {
        this.zurgProcess = null;
        if (!this.stopRequested && serviceGeneration === this.serviceGeneration) {
          this.updateState({ zurgReady: false, mountReady: false, status: "recovering", error: "Zurg beklenmedik biçimde kapandı." });
          void this.quiesceManagedRclone();
          this.scheduleServiceRecovery("Zurg kapandı");
        }
      });
    }

    await waitForHttp(zurgHealthUrl, 45_000);
    if (!zurgAlreadyRunning) {
      // Zurg can answer /http/version.txt briefly and then exit after its
      // account check. Do not mount rclone against that transient HTTP window.
      await delay(2_000);
      await waitForHttp(zurgHealthUrl, 1_500);
    }
    this.updateState({ zurgReady: true, status: "mounting" });

    if (fs.existsSync(`${MOUNT_PATH}\\`) && !fs.existsSync(`${MOUNT_PATH}\\__all__`)) {
      throw new Error("Z: başka bir disk tarafından kullanılıyor.");
    }

    if (!fs.existsSync(`${MOUNT_PATH}\\__all__`)) {
      const serviceGeneration = this.serviceGeneration;
      const rcloneLogPath = path.join(this.logRoot, "rclone.log");
      sanitizeExistingLogFile(rcloneLogPath);
      rotateLogFile(rcloneLogPath);
      this.rcloneProcess = spawn(rclonePath, rcloneArguments, {
        detached: true,
        windowsHide: true,
        stdio: ["ignore", "ignore", "ignore"]
      });
      this.rcloneProcess.unref();
      this.rcloneProcess.once("close", () => {
        this.rcloneProcess = null;
        if (!this.stopRequested && serviceGeneration === this.serviceGeneration) {
          this.updateState({ mountReady: false, status: "recovering", error: "rclone bağlantısı beklenmedik biçimde kapandı." });
          this.scheduleServiceRecovery("rclone kapandı");
        }
      });
    }

    await waitForPath(`${MOUNT_PATH}\\__all__`, 45_000);
    await waitForDirectoryPopulation(`${MOUNT_PATH}\\__all__`, 45_000);
    const readyState = this.updateState({
      status: "ready",
      zurgReady: true,
      mountReady: true,
      nativePlayerReady: true,
      error: ""
    });
    this.serviceRecoveryAttempts = 0;
    this.serviceHealthFailures = 0;
    this.configuredTokenFingerprint = stableHash(token);
    this.writeServiceFingerprints(desiredFingerprints);
    this.ensureServiceWatchdog();
    return readyState;
  }

  async playNative({
    sourcePath,
    title = "",
    subtitles = [],
    preferredSubtitle = "",
    subtitleDisabled = false,
    subtitleDelay = 0,
    startSeconds = 0,
    parentWindowHandle = "",
    muted = false,
    safeVideoMode = false
  } = {}) {
    const mpvPath = findMpvExecutable();
    const source = normalizeNativeMediaSource(sourcePath);
    const cleanSourcePath = source.value;
    const isNetworkSource = /^https?:\/\//i.test(cleanSourcePath);
    const cleanParentWindowHandle = String(parentWindowHandle || "").trim();
    const allowedExtensions = new Set([".mkv", ".mp4", ".m4v", ".mov", ".avi", ".webm", ".ts", ".m2ts"]);

    if (!mpvPath) throw new Error("Yerel mpv oynatıcısı bulunamadı.");
    if (typeof subtitleDelay !== "number" || !Number.isFinite(subtitleDelay) || Math.abs(subtitleDelay) > 120) {
      throw new Error("Geçersiz altyazı zaman ayarı.");
    }
    if (process.platform === "win32" && !/^[1-9]\d{0,9}$/.test(cleanParentWindowHandle)) {
      throw new Error("Sali Cinema oynatıcı penceresi geçersiz.");
    }
    if ((!isNetworkSource || source.extension) && !allowedExtensions.has(source.extension)) {
      throw new Error("Yerel oynatıcıya geçersiz dosya gönderildi.");
    }
    if (!isNetworkSource && !fs.existsSync(cleanSourcePath)) {
      throw new Error("Yerel medya dosyası artık erişilebilir değil.");
    }

    await this.stopNativePlayer();
    this.lastNativePositionSeconds = Math.max(0, Number(startSeconds) || 0);
    const config = this.writeConfiguration(this.readConfiguredToken());
    const safeSubtitles = subtitles
      .map((subtitlePath) => path.resolve(String(subtitlePath || "")))
      .filter((subtitlePath) => (
        fs.existsSync(subtitlePath)
        && [".srt", ".vtt", ".ass", ".ssa"].includes(path.extname(subtitlePath).toLowerCase())
      ));
    const normalizedPathKey = (value) => {
      const resolved = path.resolve(String(value || ""));
      return process.platform === "win32" ? resolved.toLowerCase() : resolved;
    };
    const preferredSubtitlePath = safeSubtitles.find((subtitlePath) => (
      normalizedPathKey(subtitlePath) === normalizedPathKey(preferredSubtitle)
    )) || "";

    const args = [
      "--no-config",
      `--config-dir=${this.configRoot}`,
      `--input-conf=${config.inputConfigPath}`,
      `--include=${config.mpvConfigPath}`,
      `--watch-later-directory=${this.watchLaterRoot}`,
      `--watch-later-options-remove=${NATIVE_VIDEO_COLOR_PROPERTIES.join(",")}`,
      ...NATIVE_VIDEO_COLOR_PROPERTIES.map((property) => (
        `--${property}=${(this.nativeVideoColorPreferences || DEFAULT_NATIVE_VIDEO_COLOR)[property]}`
      )),
      `--title=${String(title || source.title || "Sali Cinema")}`,
      `--input-ipc-server=${this.mpvIpcPath = `\\\\.\\pipe\\sali-cinema-mpv-${process.pid}-${Date.now()}`}`,
      "--sub-ass-override=force",
      "--sub-color=#FFFFFFFF",
      "--sub-border-color=#FF000000",
      "--sub-border-size=2.2",
      "--sub-shadow-color=#D9000000",
      "--sub-shadow-offset=1.2",
      "--sub-font-size=30",
      "--sub-scale=0.72",
      "--sub-scale-by-window=yes",
      "--sub-use-margins=yes",
      "--sub-ass-force-margins=yes",
      "--sub-pos=96",
      `--sub-margin-y=${SUBTITLE_REST_MARGIN}`,
      `--sub-delay=${subtitleDelay}`,
      ...(cleanParentWindowHandle ? [
        `--wid=${cleanParentWindowHandle}`,
        "--fullscreen=no",
        "--force-window=immediate",
        "--border=no",
        "--title-bar=no",
        "--show-in-taskbar=no",
        "--media-controls=no",
        "--taskbar-progress=no",
        "--window-dragging=no",
        "--keepaspect=yes",
        "--keepaspect-window=no",
        "--osc=no",
        "--input-default-bindings=no",
        "--input-cursor=no",
        "--cursor-autohide=always"
      ] : []),
      ...(Number(startSeconds) > 0 ? [`--start=${Math.max(0, Number(startSeconds))}`] : []),
      "--volume-max=200",
      ...(muted ? ["--mute=yes"] : []),
      // One crash-recovery attempt disables hardware decoding. This avoids
      // repeating a driver/Dolby Vision HEVC access violation at the same
      // frame while keeping the existing GPU output and UI surface.
      ...(safeVideoMode ? ["--hwdec=no"] : []),
      ...(isNetworkSource ? [
        "--cache=yes",
        "--cache-on-disk=no",
        "--demuxer-seekable-cache=yes"
      ] : []),
      ...safeSubtitles.map((subtitlePath) => `--sub-file=${subtitlePath}`),
      ...(subtitleDisabled ? ["--sid=no"] : []),
      cleanSourcePath
    ];

    this.mpvProcess = spawn(mpvPath, args, {
      cwd: path.dirname(mpvPath),
      windowsHide: false,
      stdio: ["ignore", "pipe", "pipe"]
    });
    this.nativeMediaSource = { player: this.mpvProcess, ipcPath: this.mpvIpcPath, path: cleanSourcePath };
    this.startNativeHealthController();
    appendChildLogs(this.mpvProcess, path.join(this.logRoot, "mpv.log"), "mpv");
    this.updateState({
      nativePlayerActive: true,
      nativePlayerEmbedded: Boolean(cleanParentWindowHandle)
    });
    if (preferredSubtitlePath) {
      const expectedProcess = this.mpvProcess;
      const expectedIpcPath = this.mpvIpcPath;
      void this.selectNativeSubtitlePath(preferredSubtitlePath, {
        expectedProcess,
        expectedIpcPath
      });
    }

    return new Promise((resolve, reject) => {
      const child = this.mpvProcess;
      let settled = false;

      child.once("error", (error) => {
        if (settled) return;
        settled = true;
        if (this.mpvProcess === child) {
          this.stopNativeHealthController();
          this.mpvProcess = null;
          this.mpvIpcPath = "";
          this.nativeMediaSource = null;
          this.updateState({ nativePlayerActive: false, nativePlayerEmbedded: false });
        }
        reject(error);
      });

      child.once("close", (code) => {
        if (settled) return;
        settled = true;
        if (this.mpvProcess === child) {
          this.stopNativeHealthController();
          this.mpvProcess = null;
          this.mpvIpcPath = "";
          this.nativeMediaSource = null;
          this.updateState({ nativePlayerActive: false, nativePlayerEmbedded: false });
        }
        resolve({
          ok: code === 0 || code === 4,
          code,
          embedded: Boolean(cleanParentWindowHandle),
          lastPositionSeconds: this.lastNativePositionSeconds,
          safeVideoMode: Boolean(safeVideoMode)
        });
      });
    });
  }

  readConfiguredToken() {
    const configPath = path.join(this.configRoot, "zurg.yml");
    if (!fs.existsSync(configPath)) return "";
    const match = fs.readFileSync(configPath, "utf8").match(/^token:\s*("(?:[^"\\]|\\.)*"|\S+)\s*$/m);
    if (!match) return "";
    try {
      return JSON.parse(match[1]);
    } catch {
      return match[1];
    }
  }

  async sendNativePlayerCommand(command, { timeoutMs = 1_500 } = {}) {
    const ipcPath = this.mpvIpcPath;
    if (!ipcPath || !this.mpvProcess || this.mpvProcess.exitCode !== null) {
      throw new Error("Yerel oynatıcı hazır değil.");
    }

    const requestId = ++nativeIpcRequestSerial;
    return new Promise((resolve, reject) => {
      let settled = false;
      let responseBuffer = "";
      const socket = net.createConnection(ipcPath);
      const timeout = setTimeout(() => {
        if (settled) return;
        settled = true;
        socket.destroy();
        reject(new Error("Yerel oynatıcı komutu zaman aşımına uğradı."));
      }, timeoutMs);

      const finish = (callback) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        socket.destroy();
        callback();
      };

      socket.once("error", (error) => finish(() => reject(error)));
      socket.once("connect", () => {
        socket.write(`${JSON.stringify({ command, request_id: requestId })}\n`);
      });
      socket.on("data", (chunk) => {
        responseBuffer += chunk.toString();
        const lines = responseBuffer.split(/\r?\n/);
        responseBuffer = lines.pop() || "";
        for (const line of lines) {
          if (!line.trim()) continue;
          let payload;
          try {
            payload = JSON.parse(line);
          } catch {
            continue;
          }
          if (Number(payload?.request_id) !== requestId) continue;
          if (payload?.error && payload.error !== "success") {
            finish(() => reject(new Error(String(payload.error))));
            return;
          }
          finish(() => resolve(payload?.data));
          return;
        }
      });
    });
  }

  async selectNativeSubtitlePath(subtitlePath, {
    expectedProcess = this.mpvProcess,
    expectedIpcPath = this.mpvIpcPath
  } = {}) {
    const normalizePathKey = (value) => {
      const resolved = path.resolve(String(value || ""));
      return process.platform === "win32" ? resolved.toLowerCase() : resolved;
    };
    const expectedPathKey = normalizePathKey(subtitlePath);
    for (let attempt = 0; attempt < 36; attempt += 1) {
      if (
        !expectedProcess
        || expectedProcess.exitCode !== null
        || this.mpvProcess !== expectedProcess
        || this.mpvIpcPath !== expectedIpcPath
      ) return false;
      try {
        const tracks = await this.sendNativePlayerCommand(["get_property", "track-list"], { timeoutMs: 650 });
        const preferredTrack = (Array.isArray(tracks) ? tracks : []).find((track) => (
          track?.type === "sub"
          && track?.["external-filename"]
          && normalizePathKey(track["external-filename"]) === expectedPathKey
        ));
        const trackId = Number(preferredTrack?.id);
        if (Number.isInteger(trackId) && trackId > 0) {
          await this.sendNativePlayerCommands([
            ["set_property", "sid", trackId],
            ["set_property", "sub-visibility", true]
          ]);
          return true;
        }
      } catch {}
      await delay(140);
    }
    return false;
  }

  async sendNativePlayerCommands(commands, { timeoutMs = 1_200, rejectOnError = false } = {}) {
    const ipcPath = this.mpvIpcPath;
    if (!ipcPath || !this.mpvProcess || this.mpvProcess.exitCode !== null) {
      throw new Error("Yerel oynatıcı hazır değil.");
    }

    const requests = commands.map((command, index) => ({
      command,
      index,
      requestId: ++nativeIpcRequestSerial
    }));
    return new Promise((resolve, reject) => {
      let settled = false;
      let responseBuffer = "";
      const results = new Array(requests.length).fill(null);
      const pending = new Map(requests.map((request) => [request.requestId, request.index]));
      const socket = net.createConnection(ipcPath);
      const timeout = setTimeout(() => {
        if (settled) return;
        settled = true;
        socket.destroy();
        reject(new Error("Yerel oynatıcı durum sorgusu zaman aşımına uğradı."));
      }, timeoutMs);

      const finish = (callback) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        socket.destroy();
        callback();
      };

      socket.once("error", (error) => finish(() => reject(error)));
      socket.once("connect", () => {
        socket.write(requests.map((request) => JSON.stringify({
          command: request.command,
          request_id: request.requestId
        })).join("\n") + "\n");
      });
      socket.on("data", (chunk) => {
        responseBuffer += chunk.toString();
        const lines = responseBuffer.split(/\r?\n/);
        responseBuffer = lines.pop() || "";
        for (const line of lines) {
          if (!line.trim()) continue;
          let payload;
          try {
            payload = JSON.parse(line);
          } catch {
            continue;
          }
          const requestId = Number(payload?.request_id);
          if (!pending.has(requestId)) continue;
          if (rejectOnError && payload?.error !== "success") {
            finish(() => reject(new Error(String(payload?.error || "Yerel oynatıcı komutu başarısız oldu."))));
            return;
          }
          const index = pending.get(requestId);
          results[index] = payload?.error === "success" ? payload?.data : null;
          pending.delete(requestId);
        }
        if (pending.size === 0) finish(() => resolve(results));
      });
    });
  }

  async controlNativePlayer(action, value) {
    switch (String(action || "")) {
      case "set-video-color":
        return this.setNativeVideoColor(value);
      case "toggle-pause":
        await this.sendNativePlayerCommand(["cycle", "pause"]);
        break;
      case "set-volume": {
        if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 200) {
          throw new Error("Geçersiz ses düzeyi.");
        }
        await this.sendNativePlayerCommands([
          ["set_property", "volume", value],
          ...(value > 0 ? [["set_property", "mute", false]] : [])
        ], { rejectOnError: true });
        break;
      }
      case "toggle-mute":
        await this.sendNativePlayerCommand(["cycle", "mute"]);
        break;
      case "set-video-fit": {
        if (value !== "contain" && value !== "cover") {
          throw new Error("Geçersiz görüntü boyutlandırması.");
        }
        await this.sendNativePlayerCommand(["set_property", "panscan", value === "cover" ? 1 : 0]);
        break;
      }
      case "seek-relative": {
        const seconds = Math.max(-600, Math.min(600, Number(value) || 0));
        await this.seekNativePlayer(seconds, "relative+keyframes");
        break;
      }
      case "seek-absolute": {
        const seconds = Math.max(0, Number(value) || 0);
        await this.seekNativePlayer(seconds, "absolute+keyframes");
        break;
      }
      case "seek-intro": {
        const seconds = Math.max(0, Number(value) || 0);
        await this.seekNativePlayer(seconds, "absolute+exact");
        break;
      }
      case "cycle-audio":
        await this.sendNativePlayerCommand(["cycle", "audio"]);
        break;
      case "set-audio": {
        const trackId = Number(value);
        if (!Number.isInteger(trackId) || trackId <= 0) {
          throw new Error("Geçersiz ses parçası.");
        }
        await this.sendNativePlayerCommand(["set_property", "aid", trackId]);
        break;
      }
      case "cycle-subtitle":
        await this.sendNativePlayerCommand(["cycle", "sub"]);
        break;
      case "set-subtitle-delay": {
        if (typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) > 120) {
          throw new Error("Geçersiz altyazı zaman ayarı.");
        }
        await this.sendNativePlayerCommands([["set_property", "sub-delay", value]], { rejectOnError: true });
        break;
      }
      case "set-subtitle": {
        if (value === "no" || value === false || value === null) {
          await this.sendNativePlayerCommand(["set_property", "sid", "no"]);
          break;
        }
        const trackId = Number(value);
        if (!Number.isInteger(trackId) || trackId <= 0) {
          throw new Error("Geçersiz altyazı parçası.");
        }
        await this.sendNativePlayerCommands([
          ["set_property", "sid", trackId],
          ["set_property", "sub-visibility", true]
        ]);
        break;
      }
      case "cycle-speed":
        await this.sendNativePlayerCommand([
          "cycle-values",
          "speed",
          "1",
          "1.25",
          "1.5",
          "2",
          "0.5",
          "0.75"
        ]);
        break;
      case "toggle-subtitle":
        await this.sendNativePlayerCommand(["cycle", "sub-visibility"]);
        break;
      case "set-subtitle-lifted": {
        let margin;
        if (typeof value === "boolean") {
          margin = value ? SUBTITLE_CONTROLS_MARGIN : SUBTITLE_REST_MARGIN;
        } else if (value && typeof value === "object" && !Array.isArray(value)
          && typeof value.lifted === "boolean") {
          margin = SUBTITLE_REST_MARGIN;
          if (value.lifted) {
            const ratio = value.clearanceRatio;
            if (typeof ratio !== "number" || !Number.isFinite(ratio) || ratio <= 0 || ratio > 1) {
              throw new Error("Geçersiz altyazı boşluğu.");
            }
            // MPV margins use a 720px reference and the configured 0.72 subtitle scale.
            margin = Math.min(1_000, Math.max(SUBTITLE_CONTROLS_MARGIN, Math.ceil(720 * ratio / 0.72)));
          }
        } else {
          throw new Error("Geçersiz altyazı boşluğu.");
        }
        await this.sendNativePlayerCommand([
          "set_property",
          "sub-margin-y",
          margin
        ]);
        break;
      }
      case "quit":
        await this.sendNativePlayerCommand(["quit-watch-later"]);
        break;
      default:
        throw new Error("Geçersiz oynatıcı komutu.");
    }
    return true;
  }

  async addNativeSubtitle(filePath, { title = "", language = "" } = {}) {
    const resolvedPath = path.resolve(String(filePath || ""));
    const allowedExtensions = new Set([".srt", ".vtt", ".ass", ".ssa"]);
    const extension = path.extname(resolvedPath).toLowerCase();
    if (!allowedExtensions.has(extension)) {
      throw new Error("Desteklenmeyen altyazı dosyası.");
    }

    let stat;
    try {
      stat = fs.statSync(resolvedPath);
    } catch {
      throw new Error("Altyazı dosyasına erişilemiyor.");
    }
    if (!stat.isFile() || stat.size < 1 || stat.size > 6 * 1024 * 1024) {
      throw new Error("Altyazı dosyası boş veya 6 MB sınırını aşıyor.");
    }

    const safeTitle = String(title || path.basename(resolvedPath, extension)).trim().slice(0, 180);
    const safeLanguage = String(language || "").trim().toLowerCase().slice(0, 12);
    await this.sendNativePlayerCommands([
      ["sub-add", resolvedPath, "select", safeTitle || "Dış altyazı", safeLanguage],
      ["set_property", "sub-visibility", true]
    ], { timeoutMs: 3_000, rejectOnError: true });

    return this.getNativePlayerSnapshot();
  }

  captureNativeBufferContext() {
    return {
      player: this.mpvProcess,
      ipcPath: this.mpvIpcPath,
      source: this.nativeMediaSource,
      healthGeneration: this.nativeHealthGeneration,
      seekGeneration: this.nativeSeekGeneration
    };
  }

  isNativeBufferContextCurrent(context) {
    return context.healthGeneration === this.nativeHealthGeneration
      && context.seekGeneration === this.nativeSeekGeneration
      && context.player && context.player === this.mpvProcess && context.player.exitCode === null
      && context.ipcPath && context.ipcPath === this.mpvIpcPath
      && context.source === this.nativeMediaSource;
  }

  async setNativeCachePauseThreshold(seconds, context = this.captureNativeBufferContext()) {
    const previousWrite = this.nativeCachePauseWrite;
    const write = { context, seconds, promise: null };
    write.promise = (async () => {
      // An already-sent health/restore write must finish before a newer seek
      // writes its landing threshold on the same player pipe.
      if (previousWrite?.context.player === context.player
        && previousWrite.context.ipcPath === context.ipcPath) {
        await previousWrite.promise.catch(() => {});
      }
      if (!this.isNativeBufferContextCurrent(context)) return false;
      try {
        await this.sendNativePlayerCommand(["set_property", "cache-pause-wait", seconds]);
      } catch (error) {
        // A timeout can lose the acknowledgement after MPV applied the write.
        // Unknown state forces the next current owner to retry its threshold.
        if (this.isNativeBufferContextCurrent(context)) this.nativeAdaptiveCachePauseSeconds = null;
        throw error;
      }
      if (!this.isNativeBufferContextCurrent(context)) return false;
      this.nativeAdaptiveCachePauseSeconds = seconds;
      return true;
    })();
    this.nativeCachePauseWrite = write;
    try {
      return await write.promise;
    } finally {
      if (this.nativeCachePauseWrite === write) this.nativeCachePauseWrite = null;
    }
  }

  async getNativeSeekCachePauseThreshold(targetSeconds, context) {
    const source = context.source;
    const knownSource = source?.player === context.player && source.ipcPath === context.ipcPath
      && typeof source.path === "string" && source.path.length > 0;
    if (knownSource && !/^https?:\/\//i.test(source.path)) return SEEK_CACHE_PAUSE_SECONDS;

    const safetyThresholds = () => [
      INITIAL_CACHE_PAUSE_SECONDS,
      this.nativeAdaptiveCachePauseSeconds,
      this.nativeHealthState?.targetCachePauseSeconds,
      this.nativeCachePauseWrite?.context.player === context.player
        && this.nativeCachePauseWrite.context.ipcPath === context.ipcPath
        ? this.nativeCachePauseWrite.seconds : null
    ].filter((value) => [INITIAL_CACHE_PAUSE_SECONDS, HEALTH_CONSTRAINED_CACHE_PAUSE_SECONDS,
      HEALTH_CRITICAL_CACHE_PAUSE_SECONDS].includes(value));
    // Keep an in-flight health threshold even if its old seek generation loses
    // ownership before the acknowledgement arrives.
    const pendingSafetyThresholds = safetyThresholds();
    if (knownSource && typeof targetSeconds === "number" && Number.isFinite(targetSeconds)) {
      try {
        const [playingPath, cacheState] = await this.sendNativePlayerCommands([
          ["get_property", "path"],
          ["get_property", "demuxer-cache-state"]
        ], { timeoutMs: 900 });
        const ranges = cacheState?.["seekable-ranges"];
        if (this.isNativeBufferContextCurrent(context) && playingPath === source.path
          && Array.isArray(ranges) && ranges.some((range) => (
            typeof range?.start === "number" && Number.isFinite(range.start) && range.start >= 0
            && typeof range?.end === "number" && Number.isFinite(range.end)
            && range.end > range.start
            && targetSeconds >= range.start
            && targetSeconds + SEEK_STABLE_BUFFER_SECONDS <= range.end
          ))) return SEEK_CACHE_PAUSE_SECONDS;
      } catch {
        // Missing or stale range evidence cannot establish a warm remote seek.
      }
    }
    return Math.max(...pendingSafetyThresholds, ...safetyThresholds());
  }

  async seekNativePlayer(seconds, mode) {
    const generation = ++this.nativeSeekGeneration;
    const context = this.captureNativeBufferContext();
    this.nativeSeekGuardUntil = Date.now() + 60_000;
    let targetSeconds = Math.max(0, Number(seconds) || 0);
    let cachePauseSeconds = INITIAL_CACHE_PAUSE_SECONDS;
    try {
      if (!context.player || context.player.exitCode !== null || !context.ipcPath) {
        throw new Error("Yerel oynatıcı hazır değil.");
      }
      if (String(mode || "").startsWith("relative")) {
        const currentPosition = await this.sendNativePlayerCommand(["get_property", "time-pos"])
          .catch(() => null);
        targetSeconds = typeof currentPosition === "number" && Number.isFinite(currentPosition)
          ? Math.max(0, currentPosition + Number(seconds || 0)) : null;
      }
      cachePauseSeconds = await this.getNativeSeekCachePauseThreshold(targetSeconds, context);
      if (!this.isNativeBufferContextCurrent(context)) return;
      const applied = await this.setNativeCachePauseThreshold(cachePauseSeconds, context);
      if (!applied || !this.isNativeBufferContextCurrent(context)) return;
      await this.sendNativePlayerCommand(["seek", seconds, mode]);
    } catch (error) {
      if (this.isNativeBufferContextCurrent(context)) {
        this.nativeSeekGuardUntil = Date.now() + 1_000;
        void this.setNativeCachePauseThreshold(Math.max(INITIAL_CACHE_PAUSE_SECONDS, cachePauseSeconds), context)
          .catch(() => {});
      }
      throw error;
    }

    if (!this.isNativeBufferContextCurrent(context)) return;
    if (cachePauseSeconds === SEEK_CACHE_PAUSE_SECONDS) {
      void this.restoreNativeBufferThresholdAfterSeek(generation);
    } else {
      // Cold/unknown remote seeks retain the safety margin and hand ownership
      // to health immediately after the seek ACK, instead of waiting 60 seconds.
      this.nativeSeekGuardUntil = 0;
    }
    if (targetSeconds !== null) void this.recoverNativeSeekIfStalled(generation, targetSeconds);
  }

  async recoverNativeSeekIfStalled(generation, targetSeconds) {
    const context = this.captureNativeBufferContext();
    const isCurrent = () => generation === context.seekGeneration
      && this.isNativeBufferContextCurrent(context);
    if (!isCurrent()) return;
    const deadline = Date.now() + 8_000;
    let previousPosition = null;
    let waitingForData = false;
    let previousBuffer = null;
    let comparableBuffer = false;
    let bufferStatsKnown = true;
    let bufferGrew = false;
    try {
      while (Date.now() < deadline) {
        await delay(500);
        if (!isCurrent()) return;
        const [position, pausedForCache, seeking, paused, eof, bufferedSeconds] = await this.sendNativePlayerCommands([
          ["get_property", "time-pos"],
          ["get_property", "paused-for-cache"],
          ["get_property", "seeking"],
          ["get_property", "pause"],
          ["get_property", "eof-reached"],
          ["get_property", "demuxer-cache-duration"]
        ], { timeoutMs: 1_000 });
        if (!isCurrent() || paused || eof) return;
        const currentPosition = typeof position === "number" && Number.isFinite(position) ? position : null;
        waitingForData = pausedForCache === true || seeking === true;
        const currentBuffer = typeof bufferedSeconds === "number" && Number.isFinite(bufferedSeconds)
          && bufferedSeconds >= 0 ? bufferedSeconds : null;
        if (currentBuffer === null) {
          bufferStatsKnown = false;
        } else if (previousBuffer !== null) {
          comparableBuffer = true;
          if (currentBuffer > previousBuffer) bufferGrew = true;
        }
        previousBuffer = currentBuffer;
        // Successful playback moves away from the seek target. Once playback
        // advances, this seek's watchdog is finished and must never rewind it.
        if (!waitingForData && currentPosition !== null && previousPosition !== null
          && Math.abs(currentPosition - previousPosition) >= 0.05) return;
        previousPosition = currentPosition;
      }
      // A user pause, EOF, or decoder/display issue is not a wedged read.
      // A growing buffer is a slow read, not a wedge. Missing cache statistics
      // cannot establish a wedge either, so preserve those buffers too.
      if (!isCurrent() || !waitingForData || !bufferStatsKnown || !comparableBuffer || bufferGrew) return;
      await this.sendNativePlayerCommand(["drop-buffers"]).catch(() => undefined);
      if (!isCurrent()) return;
      await this.sendNativePlayerCommand(["seek", targetSeconds, "absolute+keyframes"]);
    } catch {
      // A closing player or a newer seek owns recovery from this point.
    }
  }

  async restoreNativeBufferThresholdAfterSeek(generation) {
    const context = this.captureNativeBufferContext();
    const isCurrent = () => generation === context.seekGeneration
      && this.isNativeBufferContextCurrent(context);
    const startedAt = Date.now();
    const earliestRestoreAt = startedAt + 1_800;
    const deadline = startedAt + 60_000;

    try {
      while (
        isCurrent()
        && Date.now() < deadline
      ) {
        await delay(250);
        if (!isCurrent()) return;
        const [pausedForCache, bufferedSeconds] = await this.sendNativePlayerCommands([
          ["get_property", "paused-for-cache"],
          ["get_property", "demuxer-cache-duration"]
        ], { timeoutMs: 900 });
        if (!isCurrent()) return;
        // Do not restore the eight-second safety threshold as soon as the
        // first frame resumes. Rapid follow-up seeks were alternating between
        // short and eight-second waits because the landing cache was still
        // shallow. Keep fast-seek mode until rclone has rebuilt a real
        // forward cushion.
        const forwardBufferStable = Number(bufferedSeconds) >= SEEK_STABLE_BUFFER_SECONDS;
        if (Date.now() >= earliestRestoreAt && !pausedForCache && forwardBufferStable) break;
      }

      if (isCurrent()) {
        const applied = await this.setNativeCachePauseThreshold(INITIAL_CACHE_PAUSE_SECONDS, context);
        if (applied && isCurrent()) this.nativeSeekGuardUntil = Date.now() + 500;
      }
    } catch {
      // A closing player or a replaced seek owns the next threshold update.
      if (isCurrent()) {
        this.nativeSeekGuardUntil = Date.now() + 1_000;
      }
    }
  }

  stopNativeHealthController() {
    this.nativeHealthGeneration += 1;
    if (this.nativeHealthTimer) clearInterval(this.nativeHealthTimer);
    this.nativeHealthTimer = null;
    this.nativeHealthSample = null;
    this.nativeHealthState = null;
    this.nativeHealthLastDrops = 0;
    this.nativeHealthLastMistimed = 0;
    this.nativeAdaptiveCachePauseSeconds = INITIAL_CACHE_PAUSE_SECONDS;
    this.nativeSeekGuardUntil = 0;
  }

  startNativeHealthController() {
    this.stopNativeHealthController();
    const generation = this.nativeHealthGeneration;
    const sample = () => void this.sampleNativePlaybackHealth(generation);
    this.nativeHealthTimer = setInterval(sample, HEALTH_SAMPLE_INTERVAL_MS);
    this.nativeHealthTimer.unref?.();
    setTimeout(sample, 1_200).unref?.();
  }

  async sampleNativePlaybackHealth(generation) {
    if (
      generation !== this.nativeHealthGeneration
      || !this.mpvProcess
      || this.mpvProcess.exitCode !== null
      || !this.mpvIpcPath
      || this.nativeHealthSample?.generation === generation
    ) return;

    const sample = { generation, context: this.captureNativeBufferContext() };
    this.nativeHealthSample = sample;
    try {
      await this.sampleNativePlaybackHealthOnce(sample.context);
    } finally {
      if (this.nativeHealthSample === sample) this.nativeHealthSample = null;
    }
  }

  async sampleNativePlaybackHealthOnce(context) {
    const propertyNames = [
      "pause",
      "paused-for-cache",
      "demuxer-cache-duration",
      "cache-speed",
      "video-bitrate",
      "audio-bitrate",
      "frame-drop-count",
      "decoder-frame-drop-count",
      "mistimed-frame-count",
      "vsync-jitter",
      "estimated-vf-fps",
      "display-fps",
      "estimated-display-fps",
      "hwdec-current",
      "avsync"
    ];

    let values;
    try {
      values = await this.sendNativePlayerCommands(
        propertyNames.map((propertyName) => ["get_property", propertyName]),
        { timeoutMs: 900 }
      );
    } catch {
      return;
    }
    if (!this.isNativeBufferContextCurrent(context)) return;

    const properties = Object.fromEntries(propertyNames.map((propertyName, index) => (
      [propertyName, values[index]]
    )));
    const bufferedSeconds = Math.max(0, Number(properties["demuxer-cache-duration"]) || 0);
    const cacheSpeedBytesPerSecond = Math.max(0, Number(properties["cache-speed"]) || 0);
    const videoBitrate = Math.max(0, Number(properties["video-bitrate"]) || 0);
    const audioBitrate = Math.max(0, Number(properties["audio-bitrate"]) || 0);
    const requiredBytesPerSecond = (videoBitrate + audioBitrate) / 8;
    const headroomRatio = requiredBytesPerSecond > 0 && cacheSpeedBytesPerSecond > 0
      ? cacheSpeedBytesPerSecond / requiredBytesPerSecond
      : null;
    const droppedFrames = Math.max(
      0,
      Number(properties["frame-drop-count"]) || 0,
      Number(properties["decoder-frame-drop-count"]) || 0
    );
    const mistimedFrames = Math.max(0, Number(properties["mistimed-frame-count"]) || 0);
    const droppedDelta = Math.max(0, droppedFrames - this.nativeHealthLastDrops);
    const mistimedDelta = Math.max(0, mistimedFrames - this.nativeHealthLastMistimed);
    const previousBuffer = Number(this.nativeHealthState?.bufferedSeconds);
    const bufferDelta = Number.isFinite(previousBuffer) ? bufferedSeconds - previousBuffer : 0;
    const buffering = Boolean(properties["paused-for-cache"]);
    const paused = Boolean(properties.pause);

    let mode = "balanced";
    let targetCachePauseSeconds = INITIAL_CACHE_PAUSE_SECONDS;
    if (!paused) {
      const criticalHeadroom = headroomRatio !== null && headroomRatio < 1.05;
      const constrainedHeadroom = headroomRatio !== null && headroomRatio < 1.3;
      const rapidlyDraining = bufferDelta <= -3 && bufferedSeconds < HEALTH_BUFFER_WARNING_SECONDS;
      if (
        (buffering && criticalHeadroom)
        || (bufferedSeconds < HEALTH_BUFFER_CRITICAL_SECONDS && criticalHeadroom)
      ) {
        mode = "critical";
        targetCachePauseSeconds = HEALTH_CRITICAL_CACHE_PAUSE_SECONDS;
      } else if (
        buffering
        || rapidlyDraining
        || (bufferedSeconds < HEALTH_BUFFER_WARNING_SECONDS && constrainedHeadroom)
      ) {
        mode = "constrained";
        targetCachePauseSeconds = HEALTH_CONSTRAINED_CACHE_PAUSE_SECONDS;
      } else if (
        headroomRatio !== null
        && headroomRatio >= 1.65
        && bufferedSeconds >= SEEK_STABLE_BUFFER_SECONDS
        && droppedDelta === 0
        && mistimedDelta === 0
      ) {
        mode = "headroom";
      }
    }
    const previousMode = String(this.nativeHealthState?.mode || "");
    if (
      previousMode === "critical"
      && mode !== "critical"
      && bufferedSeconds < HEALTH_CONSTRAINED_CACHE_PAUSE_SECONDS
    ) {
      mode = "constrained";
      targetCachePauseSeconds = HEALTH_CONSTRAINED_CACHE_PAUSE_SECONDS;
    } else if (
      previousMode === "constrained"
      && ["balanced", "headroom"].includes(mode)
      && bufferedSeconds < 20
      && (headroomRatio === null || headroomRatio < 1.5)
    ) {
      mode = "constrained";
      targetCachePauseSeconds = HEALTH_CONSTRAINED_CACHE_PAUSE_SECONDS;
    }
    const renderMode = droppedDelta >= 3 || mistimedDelta >= 8
      ? "degraded"
      : droppedDelta > 0 || mistimedDelta >= 3
        ? "warning"
        : "stable";

    const healthState = {
      mode,
      renderMode,
      targetCachePauseSeconds,
      bufferedSeconds,
      bufferDeltaSeconds: Number(bufferDelta.toFixed(2)),
      cacheSpeedBytesPerSecond,
      videoBitrate,
      audioBitrate,
      readMbps: Number((cacheSpeedBytesPerSecond * 8 / 1_000_000).toFixed(2)),
      sourceMbps: Number(((videoBitrate + audioBitrate) / 1_000_000).toFixed(2)),
      headroomRatio: headroomRatio === null ? null : Number(headroomRatio.toFixed(2)),
      droppedFrames,
      droppedDelta,
      mistimedFrames,
      mistimedDelta,
      vsyncJitter: Number(properties["vsync-jitter"]) || 0,
      sourceFps: Number(properties["estimated-vf-fps"]) || 0,
      displayFps: Number(properties["display-fps"] || properties["estimated-display-fps"]) || 0,
      hwdec: String(properties["hwdec-current"] || ""),
      avSync: Number(properties.avsync) || 0,
      sampledAt: Date.now()
    };

    if (
      Date.now() >= this.nativeSeekGuardUntil
      && targetCachePauseSeconds !== this.nativeAdaptiveCachePauseSeconds
      && this.isNativeBufferContextCurrent(context)
    ) {
      try {
        await this.setNativeCachePauseThreshold(targetCachePauseSeconds, context);
      } catch {
        // The next health sample retries after transient IPC/player churn.
      }
    }
    if (!this.isNativeBufferContextCurrent(context)) return;
    this.nativeHealthLastDrops = droppedFrames;
    this.nativeHealthLastMistimed = mistimedFrames;
    this.nativeHealthState = healthState;
  }

  async getNativePlayerSnapshot() {
    const state = this.getState();
    if (!state.nativePlayerActive || !this.mpvIpcPath) {
      return { active: false, videoColor: { ...(this.nativeVideoColorPreferences || DEFAULT_NATIVE_VIDEO_COLOR) } };
    }

    const sampledProcess = this.mpvProcess;
    const sampledIpcPath = this.mpvIpcPath;

    const propertyNames = [
      "time-pos",
      "duration",
      "pause",
      "aid",
      "sid",
      "sub-visibility",
      "sub-delay",
      "speed",
      "volume",
      "mute",
      "panscan",
      ...NATIVE_VIDEO_COLOR_PROPERTIES,
      "track-list",
      "chapter-list",
      "media-title",
      "path",
      "video-format",
      "video-params/w",
      "video-params/h",
      "demuxer-cache-duration",
      "paused-for-cache",
      "cache-speed"
    ];
    let values;
    let pathBefore = "";
    let pathAfter = "";
    try {
      const sampledValues = await this.sendNativePlayerCommands(
        [["get_property", "path"], ...propertyNames.map((propertyName) => ["get_property", propertyName]), ["get_property", "path"]],
        { timeoutMs: 900 }
      );
      pathBefore = String(sampledValues[0] || "");
      pathAfter = String(sampledValues[sampledValues.length - 1] || "");
      values = sampledValues.slice(1, -1);
    } catch {
      values = new Array(propertyNames.length).fill(null);
    }

    const properties = Object.fromEntries(propertyNames.map((propertyName, index) => (
      [propertyName, values[index]]
    )));
    const tracks = Array.isArray(properties["track-list"])
      ? properties["track-list"].map((track) => ({
          id: track?.id,
          type: String(track?.type || ""),
          title: String(track?.title || ""),
          lang: String(track?.lang || ""),
          selected: Boolean(track?.selected),
          external: typeof track?.external === "boolean" ? track.external : undefined,
          ...(typeof track?.forced === "boolean" ? { forced: track.forced } : {}),
          externalFilename: String(track?.["external-filename"] || ""),
          codec: String(track?.codec || ""),
          codecProfile: String(track?.["codec-profile"] || "")
        }))
      : [];
    const chapters = Array.isArray(properties["chapter-list"])
      ? properties["chapter-list"].map((chapter) => ({
          time: Math.max(0, Number(chapter?.time) || 0),
          title: String(chapter?.title || "")
        }))
      : [];
    const position = Number(properties["time-pos"]) || 0;
    if (position > 0) this.lastNativePositionSeconds = position;
    return {
      active: Boolean(this.mpvProcess && this.mpvProcess.exitCode === null),
      position,
      duration: Number(properties.duration) || 0,
      paused: Boolean(properties.pause),
      audioId: properties.aid,
      subtitleId: properties.sid,
      subtitleVisible: properties["sub-visibility"] !== false,
      subtitleDelay: typeof properties["sub-delay"] === "number" && Number.isFinite(properties["sub-delay"])
        ? properties["sub-delay"] : null,
      speed: Number(properties.speed) || 1,
      volume: typeof properties.volume === "number" && Number.isFinite(properties.volume)
        ? Math.max(0, Math.min(200, properties.volume)) : null,
      muted: typeof properties.mute === "boolean" ? properties.mute : null,
      videoFit: properties.panscan === 0 ? "contain" : properties.panscan === 1 ? "cover" : null,
      videoColor: Object.fromEntries(NATIVE_VIDEO_COLOR_PROPERTIES.map((property) => [
        property,
        sampledProcess === this.mpvProcess && sampledIpcPath === this.mpvIpcPath
          && typeof properties[property] === "number" && Number.isFinite(properties[property])
          && properties[property] >= -100 && properties[property] <= 100
          ? properties[property] : (this.nativeVideoColorPreferences || DEFAULT_NATIVE_VIDEO_COLOR)[property]
      ])),
      tracks,
      tracksLoaded: Array.isArray(properties["track-list"]),
      pathStable: Boolean(pathBefore && pathBefore === pathAfter && pathBefore === properties.path
        && sampledProcess && sampledProcess === this.mpvProcess && sampledProcess.exitCode === null
        && sampledIpcPath === this.mpvIpcPath),
      observedAt: Date.now(),
      chapters,
      mediaTitle: String(properties["media-title"] || ""),
      mediaPath: String(properties.path || ""),
      videoFormat: String(properties["video-format"] || ""),
      videoWidth: Number(properties["video-params/w"]) || 0,
      videoHeight: Number(properties["video-params/h"]) || 0,
      bufferedSeconds: Number.isFinite(Number(properties["demuxer-cache-duration"]))
        ? Math.max(0, Number(properties["demuxer-cache-duration"]))
        : null,
      buffering: Boolean(properties["paused-for-cache"]),
      cacheSpeedBytesPerSecond: Number(properties["cache-speed"]) || 0,
      videoBitrate: Number(this.nativeHealthState?.videoBitrate) || 0,
      audioBitrate: Number(this.nativeHealthState?.audioBitrate) || 0,
      droppedFrames: Number(this.nativeHealthState?.droppedFrames) || 0,
      mistimedFrames: Number(this.nativeHealthState?.mistimedFrames) || 0,
      vsyncJitter: Number(this.nativeHealthState?.vsyncJitter) || 0,
      sourceFps: Number(this.nativeHealthState?.sourceFps) || 0,
      displayFps: Number(this.nativeHealthState?.displayFps) || 0,
      hwdec: String(this.nativeHealthState?.hwdec || ""),
      avSync: Number(this.nativeHealthState?.avSync) || 0,
      playbackHealth: this.nativeHealthState ? { ...this.nativeHealthState } : null
    };
  }

  async stopNativePlayer() {
    this.stopNativeHealthController();
    this.nativeMediaSource = null;
    if (!this.mpvProcess) return;
    this.nativeSeekGeneration += 1;
    const child = this.mpvProcess;
    this.mpvProcess = null;
    this.mpvIpcPath = "";
    child.kill();
    await delay(150);
    this.updateState({ nativePlayerActive: false, nativePlayerEmbedded: false });
  }

  async stop({ keepServices = false } = {}) {
    this.stopRequested = true;
    this.stopNativeHealthController();
    if (this.serviceRecoveryTimer) clearTimeout(this.serviceRecoveryTimer);
    this.serviceRecoveryTimer = null;
    if (this.serviceHealthTimer) clearInterval(this.serviceHealthTimer);
    this.serviceHealthTimer = null;
    stopChildProcessTree(this.mpvProcess);
    this.mpvProcess = null;
    this.nativeMediaSource = null;
    if (keepServices) {
      this.updateState({ nativePlayerActive: false, nativePlayerEmbedded: false });
      return;
    }
    try {
      if (fs.existsSync(this.mediaSupervisorConfigPath)) {
        const supervisorConfig = JSON.parse(fs.readFileSync(this.mediaSupervisorConfigPath, "utf8"));
        writeFileIfChanged(
          this.mediaSupervisorConfigPath,
          `${JSON.stringify({ ...supervisorConfig, enabled: false }, null, 2)}\n`
        );
      }
    } catch {
      // Explicit service shutdown still proceeds even if supervisor state is unreadable.
    }
    stopChildProcessTree(this.rcloneProcess);
    this.rcloneProcess = null;
    stopChildProcessTree(this.zurgProcess);
    this.zurgProcess = null;
    this.mpvIpcPath = "";

    void fetchWithDeadline(
      `http://127.0.0.1:${RCLONE_RC_PORT}/core/quit`,
      { method: "POST" },
      1_500
    ).catch(() => undefined);
    this.updateState({
      status: "stopped",
      zurgReady: false,
      mountReady: false,
      nativePlayerActive: false,
      nativePlayerEmbedded: false
    });
  }
}

module.exports = { MediaBridgeController };
