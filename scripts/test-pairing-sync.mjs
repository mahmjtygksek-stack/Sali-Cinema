import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const runtimeRoot = fs.mkdtempSync(path.join(os.tmpdir(), "sali-pairing-test-"));
const port = 33219;
process.env.NODE_ENV = "production";
process.env.PORT = String(port);
process.env.HOST = "0.0.0.0";
process.env.SALI_RUNTIME_ROOT = runtimeRoot;
process.env.SALI_BACKEND_MODE = "desktop-unified";

const backend = await import(`../server.mjs?pairing-test=${Date.now()}`);
const baseUrl = `http://127.0.0.1:${port}`;
const lanAddress = Object.values(os.networkInterfaces())
  .flatMap((entries) => entries || [])
  .find((entry) => entry.family === "IPv4" && !entry.internal)?.address;
const phoneBaseUrl = lanAddress ? `http://${lanAddress}:${port}` : baseUrl;

try {
  const pairing = await fetch(`${baseUrl}/api/pairing/status`).then((response) => response.json());
  assert.equal(pairing.ok, true);
  assert.match(pairing.code, /^\d{6}$/);

  const claim = await fetch(`${phoneBaseUrl}/api/pairing/claim`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      code: pairing.code,
      deviceId: "test-phone",
      deviceName: "Test Telefon"
    })
  }).then((response) => response.json());
  assert.equal(claim.ok, true);
  assert.ok(claim.token.length > 40);

  if (lanAddress) {
    const denied = await fetch(`${phoneBaseUrl}/api/sync/state`);
    assert.equal(denied.status, 401);

    // Stream/session ids are routing ids, never remote access credentials.
    // Canonicalization must also stop case/slash variants from bypassing this.
    const deniedMedia = await fetch(`${phoneBaseUrl}/api//REAL-DEBRID//status//missing`);
    assert.equal(deniedMedia.status, 401);

    const authorizedMissingMedia = await fetch(`${phoneBaseUrl}/api/real-debrid/status/missing`, {
      headers: { Authorization: `Bearer ${claim.token}` }
    });
    assert.notEqual(authorizedMissingMedia.status, 401);
  }

  const operationId = "test-phone-op-1";
  const operationTimestamp = Date.now();
  const operationPatch = {
    watchlistEntries: [{ mediaId: "tmdb-movie-27205", added: true, updatedAt: operationTimestamp }],
    continueWatching: [{
      mediaKey: "tmdb-tv-1668-s4-e8",
      tmdbId: 1668,
      type: "tv",
      title: "Friends",
      seasonNumber: 4,
      episodeNumber: 8,
      progressMs: 420000,
      durationMs: 1320000,
      updatedAt: operationTimestamp
    }]
  };
  const merged = await fetch(`${phoneBaseUrl}/api/sync/merge`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${claim.token}`
    },
    body: JSON.stringify({
      protocolVersion: 2,
      clientId: "test-phone",
      operationId,
      baseRevision: 0,
      patch: operationPatch
    })
  }).then((response) => response.json());
  assert.equal(merged.ok, true);
  assert.equal(merged.protocolVersion, 2);
  assert.equal(merged.sync.operationId, operationId);
  assert.equal(merged.sync.acknowledged, true);
  assert.equal(merged.sync.duplicate, false);
  assert.equal(merged.watchlistEntries[0].mediaId, "tmdb-movie-27205");
  assert.equal(merged.continueWatching[0].progressMs, 420000);

  // A retry after a lost response must acknowledge the same durable operation
  // without applying a mutated/repeated payload or increasing the revision.
  const duplicate = await fetch(`${phoneBaseUrl}/api/sync/merge`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${claim.token}`
    },
    body: JSON.stringify({
      protocolVersion: 2,
      clientId: "test-phone",
      operationId,
      baseRevision: 0,
      patch: {
        watchlistEntries: [{
          mediaId: "tmdb-movie-27205",
          added: false,
          updatedAt: operationTimestamp + 1000
        }]
      }
    })
  }).then((response) => response.json());
  assert.equal(duplicate.sync.duplicate, true);
  assert.equal(duplicate.revision, merged.revision);
  assert.equal(duplicate.watchlistEntries[0].added, true);

  const restored = await fetch(`${phoneBaseUrl}/api/sync/state`, {
    headers: { Authorization: `Bearer ${claim.token}` }
  }).then((response) => response.json());
  assert.equal(restored.revision, merged.revision);
  assert.equal(restored.continueWatching[0].mediaKey, "tmdb-tv-1668-s4-e8");

  if (lanAddress) {
    const revoked = await fetch(`${phoneBaseUrl}/api/pairing/devices/test-phone`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${claim.token}` }
    }).then((response) => response.json());
    assert.equal(revoked.ok, true);
  }

  console.log(JSON.stringify({
    ok: true,
    pairedDevice: claim.device.name,
    revision: restored.revision,
    watchlist: restored.watchlistEntries.length,
    continueWatching: restored.continueWatching.length
  }, null, 2));
} finally {
  backend.httpServer.closeAllConnections?.();
  await new Promise((resolve) => backend.httpServer.close(resolve));
  fs.rmSync(runtimeRoot, { recursive: true, force: true });
}
