import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";

const MB = 1024 * 1024;
const runtimeRoot = fs.mkdtempSync(path.join(os.tmpdir(), "sali-native-transport-"));
const data = Buffer.alloc(24 * MB);
for (let index = 0; index < 24; index++) data.fill(index, index * MB, (index + 1) * MB);
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const requests = [];
const realFetch = globalThis.fetch;
let refreshRequests = 0;
let backend;
let cases = 0;
const test = async (name, verify) => { await verify(); cases++; console.log(`PASS ${name}`); };
const waitUntil = async (predicate, message) => {
  const deadline = Date.now() + 3000;
  while (!predicate() && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 15));
  assert.ok(predicate(), message);
};

const upstream = http.createServer((req, res) => {
  if (req.url === "/rd-unrestrict") {
    assert.equal(req.method, "POST");
    let body = "";
    req.on("data", chunk => { body += chunk; });
    req.on("end", () => {
      assert.equal(new URLSearchParams(body).get("link"), "https://fixture.invalid/expired-link");
      refreshRequests++;
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ download: `${origin}/renewed.mkv`, filename: "renewed.mkv", filesize: data.length }));
    });
    return;
  }
  if (req.url.startsWith("/dav/")) {
    res.writeHead(302, { Location: `${origin}/zurg.mkv` });
    res.end();
    return;
  }
  const match = String(req.headers.range || "").match(/^bytes=(\d+)-(\d*)$/);
  const start = Number(match?.[1] || 0);
  const end = Math.min(data.length - 1, Number(match?.[2] || data.length - 1));
  const record = { url: req.url, range: req.headers.range || "", start, end, closed: false, finished: false };
  requests.push(record);
  res.once("close", () => { record.closed = true; });
  res.once("finish", () => { record.finished = true; });
  if (req.url === "/expired.mkv") {
    res.writeHead(403, { "Content-Type": "text/plain" });
    res.end("expired fixture link");
    return;
  }
  const ignored = req.url === "/ignored.mkv";
  const wrong = req.url === "/wrong.mkv";
  const wrongSize = req.url === "/size.mkv";
  const missing = req.url === "/missing.mkv";
  res.writeHead(ignored ? 200 : 206, {
    "Content-Type": "video/x-matroska", "Accept-Ranges": "bytes",
    "Content-Length": ignored ? data.length : end - start + 1,
    ...(!ignored && !missing ? { "Content-Range": `bytes ${wrong ? start + 1 : start}-${end}/${wrongSize ? data.length + 1 : data.length}` } : {})
  });
  const bytes = ignored ? data : data.subarray(start, end + 1);
  if (req.url === "/streaming.mkv" || (req.url === "/held.mkv" && start === 0)) {
    res.write(bytes.subarray(0, 64 * 1024));
    record.release = () => { if (!res.destroyed) res.end(bytes.subarray(64 * 1024)); };
    return;
  }
  res.end(bytes);
});
let origin = "";

try {
  await new Promise(resolve => upstream.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${upstream.address().port}`;
  const portProbe = http.createServer();
  await new Promise(resolve => portProbe.listen(0, "127.0.0.1", resolve));
  const backendPort = portProbe.address().port;
  await new Promise(resolve => portProbe.close(resolve));
  Object.assign(process.env, {
    NODE_ENV: "production", HOST: "127.0.0.1", PORT: String(backendPort),
    SALI_RUNTIME_ROOT: runtimeRoot, SALI_CACHE_ROOT: path.join(runtimeRoot, "cache"),
    STREAM_CACHE_ROOT: path.join(runtimeRoot, "cache", "blocks"), LOCAL_LIBRARY_ENABLED: "0",
    ZURG_DAV_BASE_URL: `${origin}/dav`, REAL_DEBRID_TOKEN: "native-policy-fixture", DOTENV_CONFIG_QUIET: "true"
  });
  // Exercise the real URL-refresh code against a local RD API fixture only.
  // Every other external URL is rejected so the test cannot use an account.
  globalThis.fetch = (input, init) => {
    const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
    if (url.href === "https://api.real-debrid.com/rest/1.0/unrestrict/link") {
      return realFetch(`${origin}/rd-unrestrict`, init);
    }
    if (url.hostname !== "127.0.0.1") throw new Error("Native transport test allows only local HTTP fixtures.");
    return realFetch(input, init);
  };
  backend = await import(`../server.mjs?native-transport-policy=${Date.now()}`);
  const streamUrl = sessionId => `http://127.0.0.1:${backendPort}/api/real-debrid/stream/${sessionId}`;
  const create = (filename, refresh = null) => backend.createStreamSession(`${origin}/${filename}`, {
    filename, filesize: data.length, matchSource: "native-policy-fixture", videoBitRate: 20_000_000
  }, refresh);
  const read = async (url, start, end, agent = "Sali-Native-Policy", signal = AbortSignal.timeout(8000)) => {
    const response = await fetch(url, { headers: { Range: `bytes=${start}-${end}`, "User-Agent": agent }, signal });
    return { response, bytes: Buffer.from(await response.arrayBuffer()) };
  };
  const expectBytes = (result, start, end) => {
    assert.equal(result.response.status, 206);
    assert.equal(result.bytes.length, end - start + 1);
    assert.equal(hash(result.bytes), hash(data.subarray(start, end + 1)));
  };

  await test("remote native primary uses the continuous relay and retains session-bound subtitle proof", async () => {
    const sessionId = create("policy.mkv");
    const source = await backend.resolveNativePlaybackSource(sessionId);
    assert.equal(source.path, `${streamUrl(sessionId)}?transport=direct`);
    assert.equal(source.fallbackPath, `${streamUrl(sessionId)}?transport=cache`);
    assert.equal(source.playbackMode, "real-debrid-relay");
    assert.equal(source.filesize, data.length);
    const snapshot = { active: true, tracksLoaded: true, pathStable: true, observedAt: Date.now(), mediaPath: source.path,
      tracks: [{ id: 1, type: "video", external: false }, { id: 2, type: "sub", lang: "tur", external: false, forced: false }] };
    assert.equal(backend.recordNativeSourceSubtitles(sessionId, snapshot).accepted, true);
    assert.equal(backend.recordNativeSourceSubtitles(sessionId, { ...snapshot, mediaPath: `${origin}/policy.mkv` }).accepted, false);
    assert.equal(backend.recordNativeSourceSubtitles(sessionId, { ...snapshot, mediaPath: source.fallbackPath }).accepted, true);
  });

  await test("addon loopback sources remain behind the native session relay", async () => {
    const addonRelay = `http://127.0.0.1:${backendPort}/api/addons/playback/fixture-addon`;
    const sessionId = backend.createStreamSession(addonRelay, {
      filename: "addon.mkv", filesize: data.length, matchSource: "addon", addonId: "fixture-addon"
    });
    const source = await backend.resolveNativePlaybackSource(sessionId);
    assert.equal(source.path, `${streamUrl(sessionId)}?transport=direct`);
    assert.equal(source.fallbackPath, `${streamUrl(sessionId)}?transport=cache`);
    assert.ok(!JSON.stringify(source).includes("/api/addons/playback/"), "native transport must retain the outer session relay");
  });

  await test("local and Zurg native primary paths remain unchanged", async () => {
    const localPath = path.join(runtimeRoot, "local.mkv");
    fs.writeFileSync(localPath, data.subarray(0, 1024));
    const localId = backend.createStreamSession(localPath, { filename: "local.mkv", matchSource: "local-library" });
    const local = await backend.resolveNativePlaybackSource(localId);
    assert.equal(local.path, localPath);
    assert.equal(local.fallbackPath, streamUrl(localId));
    assert.equal(local.playbackMode, "local-file");
    const mountedPath = "Z:\\__all__\\fixture\\zurg.mkv";
    const mountedId = backend.createStreamSession(mountedPath, { filename: "zurg.mkv", filesize: data.length, matchSource: "local-library" });
    const mounted = await backend.resolveNativePlaybackSource(mountedId);
    assert.equal(mounted.path, mountedPath);
    assert.equal(mounted.fallbackPath, `${origin}/zurg.mkv`);
    assert.equal(mounted.playbackMode, "zurg-mounted-file");
  });

  await test("a large native range streams immediately through exactly one origin request", async () => {
    const sessionId = create("streaming.mkv");
    const source = await backend.resolveNativePlaybackSource(sessionId);
    const start = 37, end = 13 * MB + 123;
    const before = requests.length;
    const response = await fetch(source.path, { headers: { Range: `bytes=${start}-${end}` }, signal: AbortSignal.timeout(8000) });
    assert.equal(response.headers.get("x-sali-transport"), "direct-range-passthrough");
    const reader = response.body.getReader();
    const first = await reader.read();
    assert.ok(first.value?.length > 0, "MPV must receive bytes while the origin response is still incomplete");
    const record = requests[before];
    assert.equal(record.finished, false);
    assert.equal(record.range, `bytes=${start}-${end}`);
    assert.equal(requests.length - before, 1, "native foreground must not split its range into 2 MiB origin requests");
    record.release();
    const chunks = [Buffer.from(first.value)];
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      chunks.push(Buffer.from(chunk.value));
    }
    expectBytes({ response, bytes: Buffer.concat(chunks) }, start, end);
    assert.equal(requests.length - before, 1);
  });

  await test("player cancellation closes the in-flight origin range", async () => {
    const sessionId = create("held.mkv");
    const source = await backend.resolveNativePlaybackSource(sessionId);
    const controller = new AbortController();
    const before = requests.length;
    const response = await fetch(source.path, { headers: { Range: `bytes=0-${8 * MB - 1}`, "User-Agent": "Sali-Cancel" }, signal: controller.signal });
    const reader = response.body.getReader();
    await reader.read();
    controller.abort();
    await reader.cancel().catch(() => undefined);
    await waitUntil(() => requests[before].closed, "cancelled native range must close upstream");
    assert.equal(requests[before].finished, false);
  });

  await test("replacement seek terminates its old range and preserves an independent client", async () => {
    const sessionId = create("held.mkv");
    const source = await backend.resolveNativePlaybackSource(sessionId);
    const before = requests.length;
    const open = agent => fetch(source.path, { headers: { Range: `bytes=0-${8 * MB - 1}`, "User-Agent": agent }, signal: AbortSignal.timeout(8000) });
    const old = await open("Sali-Seek-A");
    const oldReader = old.body.getReader();
    await oldReader.read();
    const independent = await open("Sali-Seek-B");
    const independentReader = independent.body.getReader();
    const independentFirst = await independentReader.read();
    const replacement = await read(source.path, 5 * MB, 5 * MB + 65535, "Sali-Seek-A");
    expectBytes(replacement, 5 * MB, 5 * MB + 65535);
    await waitUntil(() => requests[before].closed, "replacement seek must close the old origin request");
    assert.equal(requests[before + 1].closed, false, "seeking client must not cancel another device");
    const oldEnded = await oldReader.read().then(chunk => chunk.done, () => true);
    assert.equal(oldEnded, true, "abandoned downstream response must also terminate");
    requests[before + 1].release();
    const chunks = [Buffer.from(independentFirst.value)];
    while (true) {
      const chunk = await independentReader.read();
      if (chunk.done) break;
      chunks.push(Buffer.from(chunk.value));
    }
    expectBytes({ response: independent, bytes: Buffer.concat(chunks) }, 0, 8 * MB - 1);
  });

  await test("invalid upstream ranges are rejected by the native primary", async () => {
    for (const filename of ["ignored.mkv", "wrong.mkv", "size.mkv", "missing.mkv"]) {
      const source = await backend.resolveNativePlaybackSource(create(filename));
      const result = await read(source.path, 4 * MB, 4 * MB + 65535);
      assert.equal(result.response.status, 502, filename);
      assert.notEqual(hash(result.bytes), hash(data.subarray(4 * MB, 4 * MB + 65536)), filename);
    }
  });

  await test("expired upstream status refreshes the session and retries the exact requested range", async () => {
    const sessionId = create("expired.mkv", { kind: "link", link: "https://fixture.invalid/expired-link", token: "native-policy-fixture" });
    const source = await backend.resolveNativePlaybackSource(sessionId);
    const before = requests.length;
    const result = await read(source.path, 3 * MB, 3 * MB + 65535);
    expectBytes(result, 3 * MB, 3 * MB + 65535);
    assert.equal(refreshRequests, 1);
    assert.deepEqual(requests.slice(before).map(record => [record.url, record.range]), [
      ["/expired.mkv", `bytes=${3 * MB}-${3 * MB + 65535}`],
      ["/renewed.mkv", `bytes=${3 * MB}-${3 * MB + 65535}`]
    ]);
    const status = await fetch(`http://127.0.0.1:${backendPort}/api/real-debrid/status/${sessionId}`).then(response => response.json());
    assert.equal(status.stats.refreshCount, 1);
    assert.equal(status.source.filename, "renewed.mkv");
  });

  await test("the disk-cache fallback remains usable and reuses its validated bytes", async () => {
    const source = await backend.resolveNativePlaybackSource(create("cached.mkv"));
    const start = 4 * MB, end = 8 * MB - 1;
    const before = requests.length;
    const first = await read(source.fallbackPath, start, end);
    expectBytes(first, start, end);
    assert.equal(first.response.headers.get("x-sali-stream-cache"), "shared-blocks-v5");
    assert.ok(requests.length > before);
    const fetched = requests.length;
    expectBytes(await read(source.fallbackPath, start, end), start, end);
    assert.equal(requests.length, fetched, "cache fallback must reuse stored blocks on repeat");
  });
  console.log(JSON.stringify({ ok: true, cases, fixtureBytes: data.length, refreshRequests }, null, 2));
} finally {
  backend?.httpServer?.closeAllConnections?.();
  if (backend?.httpServer) await new Promise(resolve => backend.httpServer.close(resolve));
  upstream.closeAllConnections?.();
  await new Promise(resolve => upstream.close(resolve));
  globalThis.fetch = realFetch;
  const relativeRuntime = path.relative(os.tmpdir(), runtimeRoot);
  assert.ok(relativeRuntime.startsWith("sali-native-transport-") && !relativeRuntime.includes(path.sep));
  fs.rmSync(runtimeRoot, { recursive: true, force: true });
}
