import { spawn } from "node:child_process";
import net from "node:net";

const baseUrl = process.env.SALI_TEST_BASE_URL || "http://127.0.0.1:3002";
const mpvPath = process.env.MPV_PATH || "C:\\Program Files\\MPV Player\\mpv.exe";
const ipcPath = `\\\\.\\pipe\\sali-inception-seek-test-${process.pid}-${Date.now()}`;
let requestId = 0;

const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

const command = (payload, timeoutMs = 1_500) => new Promise((resolve, reject) => {
  const id = ++requestId;
  const socket = net.createConnection(ipcPath);
  let buffer = "";
  let settled = false;
  const timer = setTimeout(() => {
    if (settled) return;
    settled = true;
    socket.destroy();
    reject(new Error("mpv IPC timeout"));
  }, timeoutMs);
  const finish = (callback) => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    socket.destroy();
    callback();
  };
  socket.once("error", (error) => finish(() => reject(error)));
  socket.once("connect", () => {
    socket.write(`${JSON.stringify({ command: payload, request_id: id })}\n`);
  });
  socket.on("data", (chunk) => {
    buffer += chunk.toString();
    for (const line of buffer.split(/\r?\n/)) {
      if (!line.trim()) continue;
      let response;
      try {
        response = JSON.parse(line);
      } catch {
        continue;
      }
      if (response.request_id !== id) continue;
      finish(() => response.error === "success"
        ? resolve(response.data)
        : reject(new Error(String(response.error || "mpv command failed"))));
      return;
    }
  });
});

const waitForPipe = async () => {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    try {
      await command(["get_property", "idle-active"], 500);
      return;
    } catch {
      await delay(100);
    }
  }
  throw new Error("mpv IPC pipe did not open");
};

const snapshot = async () => {
  const [position, buffering, cache] = await Promise.all([
    command(["get_property", "time-pos"]).catch(() => 0),
    command(["get_property", "paused-for-cache"]).catch(() => true),
    command(["get_property", "demuxer-cache-duration"]).catch(() => 0)
  ]);
  return {
    position: Number(position || 0),
    buffering: Boolean(buffering),
    cache: Number(cache || 0)
  };
};

const waitForLanding = async (target, timeoutMs = 30_000) => {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const state = await snapshot();
    if (!state.buffering && state.position >= target - 3 && state.cache >= 0.5) {
      return { ...state, landingMs: Date.now() - startedAt };
    }
    await delay(200);
  }
  throw new Error(`seek did not land at ${target}s`);
};

const search = await fetch(`${baseUrl}/api/real-debrid/search`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    title: "Inception",
    originalTitle: "Inception",
    year: 2010,
    mediaKey: "movie-27205"
  })
}).then((response) => response.json());

if (!search?.streamUrl) throw new Error(search?.error || "Inception source was not resolved");
const sourceUrl = new URL(search.streamUrl, baseUrl).href;
const player = spawn(mpvPath, [
  "--no-config",
  "--force-window=no",
  "--vo=null",
  "--ao=null",
  "--hwdec=d3d11va-copy",
  "--cache=yes",
  "--cache-on-disk=no",
  "--demuxer-max-bytes=384MiB",
  "--demuxer-readahead-secs=30",
  "--cache-pause=yes",
  "--cache-pause-initial=yes",
  "--cache-pause-wait=2",
  `--input-ipc-server=${ipcPath}`,
  "--start=60",
  sourceUrl
], {
  windowsHide: true,
  stdio: ["ignore", "ignore", "pipe"]
});

let stderr = "";
player.stderr.on("data", (chunk) => {
  stderr = `${stderr}${chunk.toString()}`.slice(-4_000);
});

try {
  await waitForPipe();
  const startup = await waitForLanding(60, 30_000);
  await command(["seek", 264, "absolute+keyframes"]);
  const shortSeek = await waitForLanding(264, 30_000);
  await command(["seek", 4_320, "absolute+keyframes"]);
  const coldSeek = await waitForLanding(4_320, 30_000);
  const relayStatus = search.nativeSessionId
    ? await fetch(`${baseUrl}/api/real-debrid/status/${search.nativeSessionId}`).then((response) => response.json()).catch(() => null)
    : null;
  console.log(JSON.stringify({
    ok: true,
    source: search.filename,
    startup,
    shortSeek,
    coldSeek,
    relayStatus
  }, null, 2));
} catch (error) {
  console.error(JSON.stringify({
    ok: false,
    error: error instanceof Error ? error.message : String(error),
    stderr
  }, null, 2));
  process.exitCode = 1;
} finally {
  await command(["quit"]).catch(() => undefined);
  await Promise.race([
    new Promise((resolve) => player.once("close", resolve)),
    delay(1_500)
  ]);
  if (player.exitCode === null) player.kill();
}
