import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ffmpegPath from "ffmpeg-static";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const runtimeRoot = fs.mkdtempSync(path.join(os.tmpdir(), "sali-playback-release-"));
const fixturePath = path.join(runtimeRoot, "release-gate.mkv");
const subtitlePath = path.join(runtimeRoot, "release-gate.srt");
const reportPath = path.join(root, "release", "diagnostics", "playback-release-gate.json");
const backendPort = 33431;
const upstreamRequests = [];

const firstExistingFile = (candidates) => candidates.find((candidate) => candidate && fs.existsSync(candidate)) || "";
const mpvPath = firstExistingFile([
  process.env.MPV_CLI_PATH,
  "C:\\Program Files\\MPV Player\\mpv.com",
  "C:\\Program Files\\mpv\\mpv.com",
  "C:\\Program Files\\MPV Player\\mpv.exe",
  "C:\\Program Files\\mpv\\mpv.exe"
]);
if (!mpvPath) throw new Error("Release oynatma kapısı için MPV bulunamadı.");

fs.writeFileSync(subtitlePath, [
  "1", "00:00:01,000 --> 00:00:04,000", "Sali Cinema altyazı kapısı", "",
  "2", "00:00:20,000 --> 00:00:24,000", "İleri sarma sonrası altyazı", ""
].join("\n"), "utf8");

const generated = spawnSync(ffmpegPath, [
  "-hide_banner", "-loglevel", "error", "-y",
  "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=24",
  "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000",
  "-f", "lavfi", "-i", "sine=frequency=880:sample_rate=48000",
  "-i", subtitlePath,
  "-map", "0:v:0", "-map", "1:a:0", "-map", "2:a:0", "-map", "3:s:0",
  "-t", "40", "-c:v", "libx264", "-preset", "ultrafast", "-crf", "20",
  "-g", "48", "-keyint_min", "48", "-sc_threshold", "0",
  "-c:a", "aac", "-b:a", "128k", "-c:s", "srt",
  "-metadata:s:a:0", "language=eng", "-metadata:s:a:1", "language=tur",
  "-metadata:s:s:0", "language=tur", fixturePath
], { cwd: root, encoding: "utf8", windowsHide: true, shell: false, timeout: 120_000 });
if (generated.error || generated.status !== 0) {
  throw generated.error || new Error(`Test medyası üretilemedi: ${generated.stderr}`);
}

const fixtureSize = fs.statSync(fixturePath).size;
const upstream = http.createServer((req, res) => {
  const range = String(req.headers.range || "");
  upstreamRequests.push(range || "full");
  const match = range.match(/bytes=(\d+)-(\d*)/);
  const start = match ? Number(match[1]) : 0;
  const end = match?.[2] ? Math.min(Number(match[2]), fixtureSize - 1) : fixtureSize - 1;
  if (!Number.isFinite(start) || start < 0 || start > end || start >= fixtureSize) {
    res.writeHead(416, { "Content-Range": `bytes */${fixtureSize}` });
    return res.end();
  }
  res.writeHead(match ? 206 : 200, {
    "Accept-Ranges": "bytes",
    "Content-Type": "video/x-matroska",
    "Content-Length": end - start + 1,
    ...(match ? { "Content-Range": `bytes ${start}-${end}/${fixtureSize}` } : {})
  });
  const stream = fs.createReadStream(fixturePath, { start, end, highWaterMark: 64 * 1024 });
  stream.on("data", () => {
    stream.pause();
    setTimeout(() => stream.resume(), 4);
  });
  stream.pipe(res);
});
await new Promise((resolve) => upstream.listen(0, "127.0.0.1", resolve));
const upstreamPort = upstream.address().port;

process.env.NODE_ENV = "production";
process.env.PORT = String(backendPort);
process.env.HOST = "127.0.0.1";
process.env.SALI_RUNTIME_ROOT = runtimeRoot;
process.env.SALI_CACHE_ROOT = path.join(runtimeRoot, "cache");
process.env.STREAM_CACHE_ROOT = path.join(runtimeRoot, "cache", "stream-blocks");
process.env.STREAM_CACHE_LEAD_MB = "2";
process.env.STREAM_CACHE_LEAD_PART_MB = "1";
process.env.STREAM_CACHE_FOREGROUND_CONCURRENCY = "4";
process.env.LOCAL_LIBRARY_ENABLED = "0";

const backend = await import(`../server.mjs?playback-release=${Date.now()}`);
const sessionId = backend.createStreamSession(`http://127.0.0.1:${upstreamPort}/release-gate.mkv`, {
  filename: "release-gate.mkv",
  filesize: fixtureSize,
  duration: 40,
  videoBitRate: 4_000_000,
  matchSource: "release-gate"
});
const streamUrl = `http://127.0.0.1:${backendPort}/api/real-debrid/stream/${sessionId}`;
const nativeSource = await backend.resolveNativePlaybackSource(sessionId);
assert.equal(nativeSource?.path, `${streamUrl}?transport=direct`);
assert.equal(nativeSource?.fallbackPath, `${streamUrl}?transport=cache`);

const runMpv = (args, timeoutMs = 30_000) => new Promise((resolve) => {
  const startedAt = Date.now();
  const child = spawn(mpvPath, [
    "--no-config", "--really-quiet", "--cache=yes", "--cache-on-disk=no",
    "--network-timeout=8", "--vo=null", "--ao=null", ...args, nativeSource.path
  ], { cwd: root, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  let stderr = "";
  child.stderr.on("data", (chunk) => { stderr += chunk.toString(); });
  const timeout = setTimeout(() => child.kill(), timeoutMs);
  child.once("close", (code) => {
    clearTimeout(timeout);
    resolve({
      ok: code === 0,
      exitCode: code,
      elapsedMs: Date.now() - startedAt,
      stderr: stderr.slice(-500)
    });
  });
});

try {
  const infoResponse = await fetch(`http://127.0.0.1:${backendPort}/api/real-debrid/media-info/${sessionId}`);
  assert.equal(infoResponse.ok, true);
  const info = await infoResponse.json();
  const audioPayload = await fetch(
    `http://127.0.0.1:${backendPort}/api/real-debrid/audio-tracks/${sessionId}`
  ).then((response) => response.json());
  const subtitlePayload = await fetch(
    `http://127.0.0.1:${backendPort}/api/real-debrid/subtitles/${sessionId}`
  ).then((response) => response.json());
  assert.ok(audioPayload.tracks?.length >= 2, "iki ses track'i algılanmalı");
  assert.ok(subtitlePayload.tracks?.length >= 1, "altyazı track'i algılanmalı");

  const subtitleIndex = subtitlePayload.tracks[0].streamIndex;
  const subtitleResponse = await fetch(
    `http://127.0.0.1:${backendPort}/api/real-debrid/subtitles/${sessionId}/${subtitleIndex}.vtt`
  );
  const subtitleText = await subtitleResponse.text();
  assert.equal(subtitleResponse.ok, true, `altyazı HTTP ${subtitleResponse.status}: ${subtitleText.slice(0, 300)}`);
  assert.match(subtitleText, /WEBVTT/);
  assert.match(subtitleText, /İleri sarma sonrası altyazı/);

  const opening = await runMpv(["--start=1", "--frames=1", "--audio=no"]);
  const firstSeek = await runMpv(["--start=30", "--frames=1", "--audio=no"]);
  const repeatedSeek = await runMpv(["--start=30", "--frames=1", "--audio=no"]);
  const audioOne = await runMpv(["--start=8", "--length=1", "--video=no", "--aid=1"]);
  const audioTwo = await runMpv(["--start=8", "--length=1", "--video=no", "--aid=2"]);
  const reentry = await runMpv(["--start=30", "--frames=1", "--audio=no"]);

  for (const [label, result] of Object.entries({ opening, firstSeek, repeatedSeek, audioOne, audioTwo, reentry })) {
    assert.equal(result.ok, true, `${label} oynatma işlemi başarısız: ${result.stderr}`);
    assert.ok(result.elapsedMs <= 8_000, `${label} ${result.elapsedMs}ms ile release sınırını aştı`);
  }

  const twoDeviceStartedAt = Date.now();
  const [clientA, clientB] = await Promise.all([
    fetch(streamUrl, { headers: { Range: "bytes=0-1048575", "User-Agent": "Sali-PC-Release-Gate" } }),
    fetch(streamUrl, { headers: { Range: "bytes=524288-1572863", "User-Agent": "Sali-Android-Release-Gate" } })
  ]);
  const [bytesA, bytesB] = await Promise.all([
    clientA.arrayBuffer().then((buffer) => buffer.byteLength),
    clientB.arrayBuffer().then((buffer) => buffer.byteLength)
  ]);
  const twoDeviceElapsedMs = Date.now() - twoDeviceStartedAt;
  assert.equal(clientA.status, 206);
  assert.equal(clientB.status, 206);
  assert.ok(bytesA > 0 && bytesB > 0);
  assert.ok(twoDeviceElapsedMs <= 8_000, `iki cihaz yükü ${twoDeviceElapsedMs}ms ile sınırı aştı`);

  const directRangeEnd = Math.min(fixtureSize - 1, 8 * 1024 * 1024 - 1);
  const directRangeLength = directRangeEnd + 1;
  const directClients = await Promise.all([
    fetch(`${streamUrl}?transport=direct`, { headers: { Range: `bytes=0-${directRangeEnd}`, "User-Agent": "Sali-PC-Release-Gate" } })
      .then(async (response) => ({ status: response.status, bytes: (await response.arrayBuffer()).byteLength })),
    fetch(`${streamUrl}?transport=direct`, { headers: { Range: `bytes=0-${directRangeEnd}`, "User-Agent": "Sali-Android-Release-Gate" } })
      .then(async (response) => ({ status: response.status, bytes: (await response.arrayBuffer()).byteLength }))
  ]);
  for (const client of directClients) {
    assert.equal(client.status, 206);
    assert.equal(client.bytes, directRangeLength, "bir cihazın sarma isteği diğer cihazın akışını kesmemeli");
  }

  const report = {
    ok: true,
    fixtureBytes: fixtureSize,
    audioTracks: audioPayload.tracks.length,
    subtitleTracks: subtitlePayload.tracks.length,
    opening,
    firstSeek,
    repeatedSeek,
    audioOne,
    audioTwo,
    reentry,
    twoDevice: { elapsedMs: twoDeviceElapsedMs, bytesA, bytesB },
    directClients,
    upstreamRangeRequests: upstreamRequests.length
  };
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  console.log(JSON.stringify(report, null, 2));
} finally {
  backend.httpServer.closeAllConnections?.();
  await new Promise((resolve) => backend.httpServer.close(resolve));
  await new Promise((resolve) => upstream.close(resolve));
  fs.rmSync(runtimeRoot, { recursive: true, force: true });
}
