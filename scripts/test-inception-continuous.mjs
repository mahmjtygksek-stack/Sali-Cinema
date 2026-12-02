import { spawn } from "node:child_process";
import net from "node:net";

const baseUrl = process.env.SALI_TEST_BASE_URL || "http://127.0.0.1:3002";
const mpvPath = process.env.MPV_PATH || "C:\\Program Files\\MPV Player\\mpv.exe";
const ipcPath = `\\\\.\\pipe\\sali-inception-continuous-${process.pid}-${Date.now()}`;
let requestId = 0;
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const command = (payload, timeoutMs = 1500) => new Promise((resolve, reject) => {
  const socket = net.createConnection(ipcPath);
  const id = ++requestId;
  let buffer = "";
  const timer = setTimeout(() => {
    socket.destroy();
    reject(new Error("mpv IPC timeout"));
  }, timeoutMs);
  socket.once("error", (error) => {
    clearTimeout(timer);
    reject(error);
  });
  socket.once("connect", () => socket.write(`${JSON.stringify({ command: payload, request_id: id })}\n`));
  socket.on("data", (chunk) => {
    buffer += chunk.toString();
    for (const line of buffer.split(/\r?\n/)) {
      if (!line.trim()) continue;
      let response;
      try { response = JSON.parse(line); } catch { continue; }
      if (response.request_id !== id) continue;
      clearTimeout(timer);
      socket.destroy();
      if (response.error === "success") resolve(response.data);
      else reject(new Error(String(response.error || "mpv command failed")));
      return;
    }
  });
});

const search = await fetch(`${baseUrl}/api/real-debrid/search`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ title: "Inception", originalTitle: "Inception", year: 2010, mediaKey: "movie-27205" })
}).then((response) => response.json());
if (!search?.streamUrl) throw new Error(search?.error || "Inception source was not resolved");

const player = spawn(mpvPath, [
  "--no-config", "--force-window=no", "--vo=null", "--ao=null",
  "--cache=yes", "--cache-on-disk=no", "--demuxer-max-bytes=384MiB",
  "--demuxer-readahead-secs=30", "--cache-pause=yes", "--cache-pause-initial=yes",
  "--cache-pause-wait=8", `--input-ipc-server=${ipcPath}`, "--start=60",
  new URL(search.streamUrl, baseUrl).href
], { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });

try {
  const pipeDeadline = Date.now() + 15_000;
  while (Date.now() < pipeDeadline) {
    try { await command(["get_property", "idle-active"], 500); break; } catch { await delay(100); }
  }

  const startedAt = Date.now();
  let playbackStartedAt = 0;
  let bufferingSamples = 0;
  let samples = 0;
  let minimumCache = Number.POSITIVE_INFINITY;
  let finalPosition = 0;
  while (Date.now() - startedAt < 45_000) {
    const [position, buffering, cacheDuration] = await Promise.all([
      command(["get_property", "time-pos"]).catch(() => 0),
      command(["get_property", "paused-for-cache"]).catch(() => true),
      command(["get_property", "demuxer-cache-duration"]).catch(() => 0)
    ]);
    finalPosition = Number(position || 0);
    if (!playbackStartedAt && !buffering && finalPosition >= 59) playbackStartedAt = Date.now();
    if (playbackStartedAt) {
      samples += 1;
      if (buffering) bufferingSamples += 1;
      minimumCache = Math.min(minimumCache, Number(cacheDuration || 0));
      if (finalPosition >= 90) break;
    }
    await delay(250);
  }
  const relayStatus = await fetch(`${baseUrl}/api/real-debrid/status/${search.nativeSessionId}`).then((response) => response.json());
  console.log(JSON.stringify({
    ok: finalPosition >= 90,
    startupMs: playbackStartedAt ? playbackStartedAt - startedAt : null,
    playedSeconds: Math.max(0, finalPosition - 60),
    bufferingSamples,
    samples,
    minimumCache: Number.isFinite(minimumCache) ? minimumCache : 0,
    relayStats: relayStatus.stats
  }, null, 2));
  if (finalPosition < 90 || bufferingSamples > 0) process.exitCode = 1;
} finally {
  await command(["quit"]).catch(() => undefined);
  await delay(300);
  if (player.exitCode === null) player.kill();
}
