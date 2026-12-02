import assert from "node:assert/strict";

class MemoryStorage {
  values = new Map();
  getItem(key) { return this.values.has(key) ? this.values.get(key) : null; }
  setItem(key, value) { this.values.set(key, String(value)); }
  removeItem(key) { this.values.delete(key); }
}

const localStorage = new MemoryStorage();
globalThis.window = {
  localStorage,
  setTimeout: () => 1,
  clearTimeout: () => undefined,
  addEventListener: () => undefined,
  removeEventListener: () => undefined
};

globalThis.fetch = async () => {
  throw new Error("offline-release-gate");
};

const firstRun = await import(`../src/services/syncStore.ts?outbox-first=${Date.now()}`);
const originalWarn = console.warn;
console.warn = () => undefined;
try {
  await firstRun.mergeSharedState({
    watchlistEntries: [{ mediaId: "tmdb-movie-27205", added: true, updatedAt: 100 }]
  });
  await new Promise((resolve) => globalThis.setTimeout(resolve, 0));
} finally {
  console.warn = originalWarn;
}

assert.equal(firstRun.getSharedStateOutboxSize(), 1, "çevrimdışı işlem outbox'ta kalmalı");
const persisted = JSON.parse(localStorage.getItem("sali-sync-outbox-v2"));
assert.equal(persisted.length, 1, "outbox kalıcı depoya yazılmalı");
const persistedOperationId = persisted[0].operationId;

let deliveredOperationId = "";
globalThis.fetch = async (_url, init) => {
  const envelope = JSON.parse(String(init?.body || "{}"));
  deliveredOperationId = envelope.operationId;
  return {
    ok: true,
    status: 200,
    json: async () => ({
      ok: true,
      version: 2,
      protocolVersion: 2,
      revision: 1,
      updatedAt: 100,
      watchlistEntries: envelope.patch.watchlistEntries,
      watchedEntries: [],
      resumePoints: [],
      continueWatching: [],
      sync: { operationId: envelope.operationId, acknowledged: true, appliedRevision: 1 }
    })
  };
};

const restarted = await import(`../src/services/syncStore.ts?outbox-restart=${Date.now()}`);
assert.equal(restarted.getSharedStateOutboxSize(), 1, "yeniden açılışta outbox geri yüklenmeli");
const synchronized = await restarted.flushSharedStateOutbox();

assert.equal(deliveredOperationId, persistedOperationId, "yeniden denemede aynı operationId kullanılmalı");
assert.equal(restarted.getSharedStateOutboxSize(), 0, "ack sonrası outbox temizlenmeli");
assert.equal(synchronized.watchlistEntries[0]?.mediaId, "tmdb-movie-27205");
assert.equal(JSON.parse(localStorage.getItem("sali-sync-outbox-v2")).length, 0);

console.log(JSON.stringify({
  ok: true,
  restoredOperationId: persistedOperationId,
  revision: synchronized.revision
}, null, 2));
