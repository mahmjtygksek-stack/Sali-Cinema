export type SharedWatchlistEntry = {
  mediaId: string;
  added: boolean;
  updatedAt: number;
};

export type SharedWatchedEntry = {
  mediaKey: string;
  watched: boolean;
  tmdbId?: number;
  seasonNumber?: number | null;
  episodeNumber?: number | null;
  updatedAt: number;
};

export type SharedResumePoint = {
  tmdbId: number;
  season: number;
  episode: number;
  updatedAt: number;
};

export type SharedContinueWatchingItem = {
  mediaKey: string;
  tmdbId: number;
  type: "movie" | "tv" | "show";
  title: string;
  originalTitle?: string;
  year?: number | null;
  posterUrl?: string;
  backdropUrl?: string;
  seasonNumber?: number | null;
  episodeNumber?: number | null;
  episodeName?: string;
  runtimeMinutes?: number;
  progressMs: number;
  durationMs: number;
  removed?: boolean;
  updatedAt: number;
};

export type SharedUserState = {
  ok: boolean;
  version?: number;
  protocolVersion?: number;
  revision: number;
  updatedAt: number;
  watchlistEntries: SharedWatchlistEntry[];
  watchedEntries: SharedWatchedEntry[];
  resumePoints: SharedResumePoint[];
  continueWatching: SharedContinueWatchingItem[];
  sync?: {
    operationId?: string;
    acknowledged?: boolean;
    duplicate?: boolean;
    appliedRevision?: number;
    rebased?: boolean;
  };
};

export type SharedStatePatch = Partial<Pick<
  SharedUserState,
  "watchlistEntries" | "watchedEntries" | "resumePoints" | "continueWatching"
>>;

type SyncOperation = {
  operationId: string;
  clientId: string;
  baseRevision: number;
  createdAt: number;
  attempts: number;
  patch: SharedStatePatch;
};

const EMPTY_STATE: SharedUserState = {
  ok: true,
  version: 2,
  protocolVersion: 2,
  revision: 0,
  updatedAt: 0,
  watchlistEntries: [],
  watchedEntries: [],
  resumePoints: [],
  continueWatching: []
};

const SNAPSHOT_KEY = "sali-sync-server-snapshot-v2";
const OUTBOX_KEY = "sali-sync-outbox-v2";
const CLIENT_ID_KEY = "sali-sync-client-id-v2";
const MAX_OUTBOX_OPERATIONS = 500;

const safeStorage = {
  get(key: string) {
    try { return window.localStorage.getItem(key); } catch { return null; }
  },
  set(key: string, value: string) {
    try { window.localStorage.setItem(key, value); } catch { /* best effort */ }
  }
};

const parseJson = <T>(raw: string | null, fallback: T): T => {
  if (!raw) return fallback;
  try { return JSON.parse(raw) as T; } catch { return fallback; }
};

const createOperationId = () => {
  if (typeof crypto?.randomUUID === "function") return crypto.randomUUID();
  return `op-${Date.now()}-${Math.random().toString(36).slice(2)}`;
};

const getClientId = () => {
  const existing = safeStorage.get(CLIENT_ID_KEY)?.trim();
  if (existing) return existing;
  const created = `desktop-${createOperationId()}`;
  safeStorage.set(CLIENT_ID_KEY, created);
  return created;
};

const normalizeState = (value?: Partial<SharedUserState> | null): SharedUserState => ({
  ...EMPTY_STATE,
  ...(value || {}),
  ok: value?.ok !== false,
  revision: Math.max(0, Number(value?.revision || 0) || 0),
  updatedAt: Math.max(0, Number(value?.updatedAt || 0) || 0),
  watchlistEntries: Array.isArray(value?.watchlistEntries) ? value.watchlistEntries : [],
  watchedEntries: Array.isArray(value?.watchedEntries) ? value.watchedEntries : [],
  resumePoints: Array.isArray(value?.resumePoints) ? value.resumePoints : [],
  continueWatching: Array.isArray(value?.continueWatching) ? value.continueWatching : []
});

const newestBy = <T>(items: T[], keyOf: (item: T) => string, timestampOf: (item: T) => number) => {
  const result = new Map<string, T>();
  for (const item of items) {
    const key = keyOf(item);
    if (!key) continue;
    const current = result.get(key);
    if (!current || timestampOf(item) >= timestampOf(current)) result.set(key, item);
  }
  return [...result.values()];
};

const mergePatches = (...patches: SharedStatePatch[]): SharedStatePatch => ({
  watchlistEntries: newestBy(
    patches.flatMap((patch) => patch.watchlistEntries || []),
    (entry) => entry.mediaId,
    (entry) => entry.updatedAt
  ),
  watchedEntries: newestBy(
    patches.flatMap((patch) => patch.watchedEntries || []),
    (entry) => entry.tmdbId && entry.seasonNumber && entry.episodeNumber
      ? `${entry.tmdbId}:${entry.seasonNumber}:${entry.episodeNumber}`
      : entry.mediaKey,
    (entry) => entry.updatedAt
  ),
  resumePoints: newestBy(
    patches.flatMap((patch) => patch.resumePoints || []),
    (entry) => String(entry.tmdbId),
    (entry) => entry.updatedAt
  ),
  continueWatching: newestBy(
    patches.flatMap((patch) => patch.continueWatching || []),
    (entry) => entry.mediaKey,
    (entry) => entry.updatedAt
  )
});

const applyPatch = (state: SharedUserState, patch: SharedStatePatch): SharedUserState => {
  const merged = mergePatches({
    watchlistEntries: state.watchlistEntries,
    watchedEntries: state.watchedEntries,
    resumePoints: state.resumePoints,
    continueWatching: state.continueWatching
  }, patch);
  const newestTimestamp = [
    ...(merged.watchlistEntries || []),
    ...(merged.watchedEntries || []),
    ...(merged.resumePoints || []),
    ...(merged.continueWatching || [])
  ].reduce((latest, entry) => Math.max(latest, Number(entry.updatedAt || 0)), state.updatedAt);
  return normalizeState({ ...state, ...merged, updatedAt: newestTimestamp });
};

const normalizeOutbox = (value: unknown): SyncOperation[] => {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is SyncOperation => Boolean(
    entry && typeof entry === "object"
    && typeof (entry as SyncOperation).operationId === "string"
    && (entry as SyncOperation).patch
  )).slice(-MAX_OUTBOX_OPERATIONS);
};

const clientId = getClientId();
let serverSnapshot = normalizeState(parseJson(safeStorage.get(SNAPSHOT_KEY), EMPTY_STATE));
let outbox = normalizeOutbox(parseJson<unknown>(safeStorage.get(OUTBOX_KEY), []));
let snapshot = outbox.reduce((state, operation) => applyPatch(state, operation.patch), serverSnapshot);
const listeners = new Set<(state: SharedUserState) => void>();
let flushPromise: Promise<SharedUserState> | null = null;
let retryTimer = 0;

const persistServerSnapshot = () => safeStorage.set(SNAPSHOT_KEY, JSON.stringify(serverSnapshot));
const persistOutbox = () => safeStorage.set(OUTBOX_KEY, JSON.stringify(outbox));

const publishComposedState = () => {
  snapshot = outbox.reduce((state, operation) => applyPatch(state, operation.patch), serverSnapshot);
  listeners.forEach((listener) => listener(snapshot));
  return snapshot;
};

const acceptServerState = (value: SharedUserState) => {
  const next = normalizeState(value);
  if (
    next.revision > serverSnapshot.revision
    || (next.revision === serverSnapshot.revision && next.updatedAt >= serverSnapshot.updatedAt)
  ) {
    serverSnapshot = next;
    persistServerSnapshot();
  }
  return publishComposedState();
};

const requestJson = async (url: string, init?: RequestInit) => {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 12_000);
  try {
    const response = await fetch(url, {
      cache: "no-store",
      ...init,
      signal: controller.signal,
      headers: {
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
        ...(init?.headers || {})
      }
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || payload?.ok === false) {
      throw new Error(payload?.error || `Senkronizasyon hatasi (${response.status})`);
    }
    return normalizeState(payload);
  } finally {
    window.clearTimeout(timeout);
  }
};

const scheduleRetry = (attempts: number) => {
  window.clearTimeout(retryTimer);
  const delay = Math.min(60_000, 1_000 * (2 ** Math.min(6, Math.max(0, attempts - 1))));
  retryTimer = window.setTimeout(() => {
    void flushSharedStateOutbox().catch(() => undefined);
  }, delay);
};

const compactOutboxIfNeeded = () => {
  if (outbox.length <= MAX_OUTBOX_OPERATIONS) return;
  const compactedPatch = mergePatches(...outbox.map((operation) => operation.patch));
  outbox = [{
    operationId: createOperationId(),
    clientId,
    baseRevision: serverSnapshot.revision,
    createdAt: Date.now(),
    attempts: 0,
    patch: compactedPatch
  }];
};

export const getSharedStateSnapshot = () => snapshot;

export const getSharedStateOutboxSize = () => outbox.length;

export const subscribeSharedState = (listener: (state: SharedUserState) => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const flushSharedStateOutbox = (): Promise<SharedUserState> => {
  if (flushPromise) return flushPromise;
  flushPromise = (async () => {
    while (outbox.length > 0) {
      const operation = outbox[0];
      operation.attempts += 1;
      persistOutbox();
      try {
        const state = await requestJson("/api/sync/merge", {
          method: "POST",
          body: JSON.stringify({
            protocolVersion: 2,
            clientId: operation.clientId,
            operationId: operation.operationId,
            baseRevision: operation.baseRevision,
            patch: operation.patch
          })
        });
        acceptServerState(state);
        outbox = outbox.filter((entry) => entry.operationId !== operation.operationId);
        persistOutbox();
        publishComposedState();
      } catch (error) {
        scheduleRetry(operation.attempts);
        throw error;
      }
    }
    window.clearTimeout(retryTimer);
    return snapshot;
  })().finally(() => {
    flushPromise = null;
  });
  return flushPromise;
};

export const pullSharedState = async () => {
  await flushSharedStateOutbox().catch(() => undefined);
  const state = await requestJson("/api/sync/state");
  return acceptServerState(state);
};

export const mergeSharedState = (patch: SharedStatePatch) => {
  const operation: SyncOperation = {
    operationId: createOperationId(),
    clientId,
    baseRevision: serverSnapshot.revision,
    createdAt: Date.now(),
    attempts: 0,
    patch: mergePatches(patch)
  };
  outbox.push(operation);
  compactOutboxIfNeeded();
  persistOutbox();
  const optimistic = publishComposedState();
  void flushSharedStateOutbox().catch((error) => {
    console.warn("Shared state outbox flush failed; operation retained", error);
  });
  return Promise.resolve(optimistic);
};

export const syncWatchlistEntry = (mediaId: string, added: boolean) => mergeSharedState({
  watchlistEntries: [{ mediaId, added, updatedAt: Date.now() }]
});

export const syncWatchedEntry = (mediaKey: string, watched: boolean) => mergeSharedState({
  watchedEntries: [{ mediaKey, watched, updatedAt: Date.now() }]
});

export const syncResumePoint = (tmdbId: number, season: number, episode: number) => mergeSharedState({
  resumePoints: [{ tmdbId, season, episode, updatedAt: Date.now() }]
});

export const syncPlaybackProgress = (
  source: {
    type?: string;
    tmdbId?: number;
    title?: string;
    originalTitle?: string;
    year?: number;
    poster?: string;
    seasonNumber?: number;
    episodeNumber?: number;
    runtimeSeconds?: number;
  },
  positionSeconds: number,
  durationSeconds: number,
  removed = false
) => {
  const mediaKey = canonicalPlaybackKey(source);
  if (!mediaKey) return Promise.resolve(snapshot);
  const durationMs = Math.max(0, Math.round((durationSeconds || source.runtimeSeconds || 0) * 1000));
  return mergeSharedState({
    continueWatching: [{
      mediaKey,
      tmdbId: Number(source.tmdbId || 0),
      type: source.type === "show" ? "tv" : (source.type as "movie" | "tv" | undefined) || "movie",
      title: source.title || "Sali Cinema",
      originalTitle: source.originalTitle || "",
      year: source.year || null,
      posterUrl: source.poster || "",
      backdropUrl: source.poster || "",
      seasonNumber: source.seasonNumber || null,
      episodeNumber: source.episodeNumber || null,
      episodeName: "",
      runtimeMinutes: Math.round(durationMs / 60_000),
      progressMs: Math.max(0, Math.round(positionSeconds * 1000)),
      durationMs,
      removed,
      updatedAt: Date.now()
    }]
  });
};

export const canonicalPlaybackKey = ({
  type,
  tmdbId,
  seasonNumber,
  episodeNumber
}: {
  type?: string;
  tmdbId?: number;
  seasonNumber?: number;
  episodeNumber?: number;
}) => {
  const id = Math.max(0, Number(tmdbId || 0) || 0);
  if (!id) return "";
  const mediaType = type === "show" || type === "tv" ? "tv" : "movie";
  const episodeSuffix = seasonNumber && episodeNumber
    ? `-s${seasonNumber}-e${episodeNumber}`
    : "";
  return `tmdb-${mediaType}-${id}${episodeSuffix}`;
};

export const getSharedResumeSeconds = (source: {
  type?: string;
  tmdbId?: number;
  seasonNumber?: number;
  episodeNumber?: number;
}) => {
  const key = canonicalPlaybackKey(source);
  if (!key) return 0;
  const item = snapshot.continueWatching.find((entry) => entry.mediaKey === key && !entry.removed);
  if (!item || item.progressMs < 15_000) return 0;
  if (item.durationMs > 0 && item.progressMs >= item.durationMs * 0.95) return 0;
  return Math.floor(item.progressMs / 1000);
};

export const startSharedStatePolling = (onState: (state: SharedUserState) => void) => {
  let stopped = false;
  let timer = 0;
  const unsubscribe = subscribeSharedState(onState);
  const retryOnline = () => void pullSharedState().catch(() => undefined);
  window.addEventListener("online", retryOnline);
  const poll = async () => {
    try {
      await pullSharedState();
    } catch (error) {
      console.warn("Shared state pull failed", error);
    } finally {
      if (!stopped) timer = window.setTimeout(poll, 12_000);
    }
  };
  void poll();
  return () => {
    stopped = true;
    window.clearTimeout(timer);
    window.removeEventListener("online", retryOnline);
    unsubscribe();
  };
};
