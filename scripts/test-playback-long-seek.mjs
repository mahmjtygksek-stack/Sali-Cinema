import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import ffmpegPath from "ffmpeg-static";
const { MediaBridgeController } = createRequire(import.meta.url)("../desktop/media-bridge.cjs");
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

const mpvPath = [
  process.env.MPV_CLI_PATH,
  "C:\\Program Files\\MPV Player\\mpv.com",
  "C:\\Program Files\\mpv\\mpv.com",
  "C:\\Program Files\\MPV Player\\mpv.exe"
].find((candidate) => candidate && fs.existsSync(candidate));
if (!mpvPath) throw new Error("MPV is required for the long-seek playback test.");

const runtimeRoot = fs.mkdtempSync(path.join(os.tmpdir(), "sali-long-seek-"));
const basePath = path.join(runtimeRoot, "base.mkv");
const fixturePath = path.join(runtimeRoot, "long-seek.mkv");
const runFfmpeg = (args) => {
  const result = spawnSync(ffmpegPath, ["-hide_banner", "-loglevel", "error", "-y", ...args], {
    windowsHide: true, encoding: "utf8", timeout: 120_000
  });
  if (result.status !== 0 || result.error) throw result.error || new Error(result.stderr);
};

let upstream;
let backend;
let continuousPlayer;
let bridge;
try {
  runFfmpeg([
    "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=24",
    "-t", "12", "-c:v", "libx264", "-preset", "ultrafast", "-crf", "19",
    "-g", "48", "-an", basePath
  ]);
  runFfmpeg(["-stream_loop", "54", "-i", basePath, "-t", "650", "-c", "copy", fixturePath]);
  const fixtureSize = fs.statSync(fixturePath).size;
  const upstreamRanges = [];
  upstream = http.createServer((req, res) => {
    const range = String(req.headers.range || "");
    upstreamRanges.push(range || "full");
    const match = range.match(/bytes=(\d+)-(\d*)/);
    const start = match ? Number(match[1]) : 0;
    const end = match?.[2] ? Math.min(Number(match[2]), fixtureSize - 1) : fixtureSize - 1;
    if (start < 0 || start > end || start >= fixtureSize) {
      res.writeHead(416, { "Content-Range": `bytes */${fixtureSize}` });
      res.end();
      return;
    }
    res.writeHead(match ? 206 : 200, {
      "Accept-Ranges": "bytes",
      "Content-Type": "video/x-matroska",
      "Content-Length": end - start + 1,
      ...(match ? { "Content-Range": `bytes ${start}-${end}/${fixtureSize}` } : {})
    });
    const source = fs.createReadStream(fixturePath, { start, end, highWaterMark: 64 * 1024 });
    source.on("data", () => {
      source.pause();
      setTimeout(() => source.resume(), 2);
    });
    source.pipe(res);
  });
  await new Promise((resolve) => upstream.listen(0, "127.0.0.1", resolve));

  process.env.NODE_ENV = "production";
  process.env.PORT = "33432";
  process.env.HOST = "127.0.0.1";
  process.env.SALI_RUNTIME_ROOT = runtimeRoot;
  process.env.SALI_CACHE_ROOT = path.join(runtimeRoot, "cache");
  process.env.STREAM_CACHE_ROOT = path.join(runtimeRoot, "cache", "stream-blocks");
  process.env.LOCAL_LIBRARY_ENABLED = "0";
  backend = await import(`../server.mjs?long-seek=${Date.now()}`);
  const sessionId = backend.createStreamSession(`http://127.0.0.1:${upstream.address().port}/long-seek.mkv`, {
    filename: "long-seek.mkv", filesize: fixtureSize, duration: 650,
    videoBitRate: fixtureSize * 8 / 650, matchSource: "long-seek-gate"
  });
  const nativeSource = await backend.resolveNativePlaybackSource(sessionId);
  assert.match(nativeSource.path, /transport=direct$/);
  assert.match(nativeSource.fallbackPath, /transport=cache$/);

  const frameAt = (seconds, url) => new Promise((resolve) => {
    const startedAt = Date.now();
    const child = spawn(mpvPath, [
      "--no-config", "--really-quiet", "--cache=yes", "--cache-on-disk=no",
      "--network-timeout=12", "--vo=null", "--ao=null", "--hwdec=no",
      `--start=${seconds}`, "--frames=1", url
    ], { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    child.stderr.on("data", (chunk) => { stderr = `${stderr}${chunk}`.slice(-1000); });
    const timeout = setTimeout(() => child.kill(), 30_000);
    child.once("close", (code) => {
      clearTimeout(timeout);
      resolve({ ok: code === 0, elapsedMs: Date.now() - startedAt, stderr });
    });
  });

  const early = await frameAt(60, nativeSource.path);
  const firstTenMinute = await frameAt(600, nativeSource.path);
  const repeatedTenMinute = await frameAt(600, nativeSource.path);
  const backward = await frameAt(60, nativeSource.path);
  const cachedTenMinute = await frameAt(600, nativeSource.fallbackPath);
  for (const [name, result] of Object.entries({ early, firstTenMinute, repeatedTenMinute, backward, cachedTenMinute })) {
    assert.equal(result.ok, true, `${name}: ${result.stderr}`);
    assert.ok(result.elapsedMs < 20_000, `${name} exceeded 20 seconds: ${result.elapsedMs}ms`);
  }

  const ipcPath = `\\\\.\\pipe\\sali-continuous-seek-${process.pid}-${Date.now()}`;
  continuousPlayer = spawn(mpvPath, [
    "--no-config", "--really-quiet", "--force-window=no", "--vo=null", "--ao=null",
    "--cache=yes", "--demuxer-max-bytes=128MiB", "--cache-pause-wait=2",
    `--input-ipc-server=${ipcPath}`, "--start=60", nativeSource.path
  ], { windowsHide: true, stdio: "ignore" });
  bridge = new MediaBridgeController({ runtimeRoot });
  bridge.mpvProcess = continuousPlayer;
  bridge.mpvIpcPath = ipcPath;
  let ready = false;
  for (let attempt = 0; attempt < 40; attempt++) {
    try {
      const position = await bridge.sendNativePlayerCommand(["get_property", "time-pos"]);
      if (typeof position === "number") { ready = true; break; }
    } catch {}
    await delay(250);
  }
  assert.equal(ready, true, "continuous MPV must become ready");
  const observeSeek = async target => {
    await bridge.seekNativePlayer(target, "absolute+keyframes");
    const deadline = Date.now() + 30_000;
    let landedAt = 0;
    let firstPosition = 0;
    let lastPosition = null;
    let bufferingSamples = 0;
    while (Date.now() < deadline) {
      await delay(250);
      const [position, buffering] = await bridge.sendNativePlayerCommands([
        ["get_property", "time-pos"], ["get_property", "paused-for-cache"]
      ]);
      if (typeof position !== "number") continue;
      if (!landedAt) {
        if (!buffering && Math.abs(position - target) <= 3) {
          landedAt = Date.now(); firstPosition = position; lastPosition = position;
        }
        continue;
      }
      assert.ok(position >= lastPosition - 0.25, `unexpected rewind: ${lastPosition} -> ${position}`);
      lastPosition = position;
      if (buffering) bufferingSamples++;
      if (Date.now() - landedAt >= 12_000) {
        assert.ok(position - firstPosition >= 9, "playback must keep advancing after the watchdog deadline");
        return { target, observedSeconds: 12, firstPosition, lastPosition, bufferingSamples };
      }
    }
    throw new Error(`continuous seek at ${target}s did not advance`);
  };
  const continuousForward = await observeSeek(600);
  const continuousBackward = await observeSeek(60);
  console.log(JSON.stringify({ ok: true, fixtureBytes: fixtureSize, early, firstTenMinute,
    repeatedTenMinute, backward, cachedTenMinute, continuousForward, continuousBackward,
    upstreamRangeRequests: upstreamRanges.length }, null, 2));
} finally {
  if (bridge) {
    bridge.nativeSeekGeneration++;
    await bridge.sendNativePlayerCommand(["quit"]).catch(() => undefined);
    bridge.mpvProcess = null;
  }
  if (continuousPlayer?.exitCode === null) continuousPlayer.kill();
  if (backend?.httpServer) {
    backend.httpServer.closeAllConnections?.();
    await new Promise((resolve) => backend.httpServer.close(resolve));
  }
  if (upstream) {
    upstream.closeAllConnections?.();
    await new Promise((resolve) => upstream.close(resolve));
  }
  fs.rmSync(runtimeRoot, { recursive: true, force: true });
}
