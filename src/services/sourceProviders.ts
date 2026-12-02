export type DebridProvider = "realdebrid" | "alldebrid";

export type SourceAddon = {
  id: string;
  name: string;
  version: string;
  enabled: boolean;
  host: string;
  types: string[];
};

export type RealDebridAccountStatus = {
  configured: boolean;
  valid?: boolean;
  accountType?: "premium" | "free";
  premiumActive?: boolean;
  expiresAt?: string;
  remainingDays?: number;
};

export type EmbeddedTurkishSubtitleInfo = {
  status: "verified" | "reported";
  evidence: "media-info" | "native-track" | "provider-metadata" | "provider-label" | "playback-history";
  forcedOnly?: boolean;
};

export type SourceSubtitleMetadata = {
  embeddedTurkishSubtitle?: EmbeddedTurkishSubtitleInfo;
  subtitleCheckStatus?: "checking" | "unknown";
};

export const getEmbeddedTurkishSubtitleInfo = (source: SourceSubtitleMetadata): EmbeddedTurkishSubtitleInfo | null => {
  const info = source?.embeddedTurkishSubtitle;
  if (!info || typeof info !== "object") return null;
  if (info.status === "verified" && (info.evidence === "media-info" || info.evidence === "native-track")) return info;
  if (info.status === "reported" && (info.evidence === "provider-metadata" || info.evidence === "provider-label" || info.evidence === "playback-history")) return info;
  return null;
};

type SubtitleCheckSource = SourceSubtitleMetadata & { sourceLink?: string; nativeSessionId?: string };
type SubtitleCheckResult = { sourceLink?: string; nativeSessionId?: string; status: "verified" | "unknown";
  embeddedTurkishSubtitle?: EmbeddedTurkishSubtitleInfo };
export const getSourceSubtitleCheckKey = (source: SubtitleCheckSource): string => {
  if (/^(?:addon|personal):[^\s]{1,160}$/.test(source.sourceLink || "")) return source.sourceLink!;
  if (typeof source.nativeSessionId === "string" && /^[A-Za-z0-9_-]{1,160}$/.test(source.nativeSessionId))
    return `session:${source.nativeSessionId}`;
  return "";
};

// The open Source Center owns this scope; closing or starting playback aborts it.
export const createSourceSubtitleCheckScope = ({ context, onPending, onResult, request = fetch }: {
  context: { mediaKey: string; tmdbId?: number; type?: string; seasonNumber?: number; episodeNumber?: number;
    title?: string; originalTitle?: string; year?: number };
  onPending: (key: string) => void;
  onResult: (key: string, result: SubtitleCheckResult) => void;
  request?: typeof fetch;
}) => {
  let active = true;
  const queue: SubtitleCheckSource[] = [];
  const queued = new Set<string>();
  const controllers = new Set<AbortController>();
  const pump = () => {
    while (active && controllers.size < 2 && queue.length) {
      const source = queue.shift()!;
      const key = getSourceSubtitleCheckKey(source);
      const controller = new AbortController();
      controllers.add(controller);
      onPending(key);
      void (async () => {
        let result: SubtitleCheckResult = { sourceLink: source.sourceLink, nativeSessionId: source.nativeSessionId, status: "unknown" };
        try {
          const response = await request("/api/source-subtitles/check", {
            method: "POST", headers: { "Content-Type": "application/json" }, signal: controller.signal,
            body: JSON.stringify({ ...context, sources: [{
              ...(source.sourceLink && /^(?:addon|personal):/.test(source.sourceLink) ? { sourceLink: source.sourceLink } : {}),
              ...(source.nativeSessionId ? { nativeSessionId: source.nativeSessionId } : {})
            }] })
          });
          const data = response.ok ? await response.json() : null;
          const observed = Array.isArray(data?.results) ? data.results.find((entry: SubtitleCheckSource) => getSourceSubtitleCheckKey(entry) === key) : null;
          const info = getEmbeddedTurkishSubtitleInfo(observed || {});
          if (observed?.status === "verified" && info?.status === "verified") result = { ...result, status: "verified", embeddedTurkishSubtitle: info };
        } catch { /* A failed metadata check is unknown, never a negative subtitle claim. */ }
        if (active && !controller.signal.aborted) onResult(key, result);
      })().finally(() => { controllers.delete(controller); pump(); });
    }
  };
  return {
    enqueue(source: SubtitleCheckSource) {
      const key = getSourceSubtitleCheckKey(source);
      if (!active || !key || queued.has(key) || getEmbeddedTurkishSubtitleInfo(source)?.status === "verified") return;
      queued.add(key); queue.push(source); pump();
    },
    close() {
      active = false; queue.length = 0;
      controllers.forEach(controller => controller.abort()); controllers.clear();
    }
  };
};

type SourceSuggestionIdentity = { sourceLink?: string; streamUrl?: string; filesize?: number; debridProvider?: DebridProvider };

export const mergeSourceSuggestions = <T extends SourceSuggestionIdentity>(...groups: T[][]): T[] => {
  const links = new Set<string>();
  const streams = new Set<string>();
  const sources: T[] = [];
  for (const source of groups.flat()) {
    // The same manual link can be saved for both accounts. Opaque addon and
    // personal identifiers still refer to one provider-independent source.
    const providerIndependent = /^(?:addon|personal):/i.test(source.sourceLink || "");
    const provider = providerIndependent ? "realdebrid" : source.debridProvider || "realdebrid";
    const linkKey = source.sourceLink ? `${providerIndependent ? "" : provider}:${source.sourceLink}` : "";
    const streamKey = source.streamUrl ? `${provider}:${source.streamUrl}` : "";
    if ((linkKey && links.has(linkKey)) || (streamKey && streams.has(streamKey))) continue;
    if (linkKey) links.add(linkKey);
    if (streamKey) streams.add(streamKey);
    sources.push(source);
  }
  return sources.sort((left, right) => {
    const leftSize = typeof left.filesize === "number" && Number.isFinite(left.filesize) && left.filesize > 0 ? left.filesize : 0;
    const rightSize = typeof right.filesize === "number" && Number.isFinite(right.filesize) && right.filesize > 0 ? right.filesize : 0;
    return rightSize - leftSize;
  });
};

export const isManualSourceLink = (link?: string) => Boolean(link && !/^(?:personal|addon):/i.test(link));

export const getSourceProviderWarnings = (providers: unknown): string[] => {
  const entries = Array.isArray(providers)
    ? providers
    : providers && typeof providers === "object"
      ? Object.entries(providers).flatMap(([name, value]) => Array.isArray(value)
        ? value
        : [{ name, ...(value && typeof value === "object" ? value : {}) }])
      : [];
  return Array.from(new Set(entries.filter((entry) => entry && (
    entry.ok === false || entry.error || /^(?:error|failed|timeout|unavailable|unsupported)$/i.test(String(entry.status || ""))
  )).map((entry) => {
    const name = String(entry.name || entry.provider || "Bir sağlayıcı")
      .replace(/(?:https?|stremio):\/\/\S+/gi, "Sağlayıcı")
      .slice(0, 80);
    // Remote diagnostics may contain a configured URL or account key. Only
    // display the public provider name and our own actionable message.
    return `${name}: Kaynaklar şu anda alınamadı. Diğer kaynakları kullanabilirsin.`;
  })));
};

export const createSourceProviderRequestScope = () => {
  let active = true;
  const controllers = new Set<AbortController>();
  return {
    async run<T>(request: (signal: AbortSignal) => Promise<T>): Promise<T | undefined> {
      if (!active) return undefined;
      const controller = new AbortController();
      controllers.add(controller);
      try {
        const result = await request(controller.signal);
        return active && !controller.signal.aborted ? result : undefined;
      } catch (error) {
        if (!active || controller.signal.aborted) return undefined;
        throw error;
      } finally {
        controllers.delete(controller);
      }
    },
    close() {
      active = false;
      controllers.forEach((controller) => controller.abort());
      controllers.clear();
    }
  };
};

const providerRequest = async (url: string, signal: AbortSignal, init: RequestInit = {}) => {
  const response = await fetch(url, { ...init, signal, cache: "no-store" });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload?.ok !== true) {
    if (response.status === 403) throw new Error("Sağlayıcı yönetimi bu bilgisayardan yapılabilir.");
    throw new Error("Sağlayıcı işlemi tamamlanamadı. Adresi veya bağlantını kontrol edip tekrar dene.");
  }
  return Array.isArray(payload.addons) ? payload.addons as SourceAddon[] : [];
};

export const loadSourceAddons = (signal: AbortSignal) => providerRequest("/api/addons", signal);

export const addSourceAddon = (manifestUrl: string, signal: AbortSignal) => providerRequest("/api/addons", signal, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ manifestUrl: manifestUrl.trim() })
});

export const updateSourceAddon = (id: string, enabled: boolean, signal: AbortSignal) => providerRequest(`/api/addons/${encodeURIComponent(id)}`, signal, {
  method: "PATCH",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ enabled })
});

export const removeSourceAddon = (id: string, signal: AbortSignal) => providerRequest(`/api/addons/${encodeURIComponent(id)}`, signal, { method: "DELETE" });

export const isAddonManifestAddress = (value: string) => {
  try {
    const url = new URL(value.trim().replace(/^stremio:\/\//i, "https://"));
    return url.protocol === "https:" && Boolean(url.hostname) && !url.username && !url.password;
  } catch {
    return false;
  }
};

export const checkRealDebridAccount = async (token: string, signal: AbortSignal): Promise<RealDebridAccountStatus> => {
  const response = await fetch("/api/real-debrid/account", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    cache: "no-store",
    signal,
    body: JSON.stringify({ token: token.trim() || undefined })
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload?.ok !== true) throw new Error("Real-Debrid hesabı kontrol edilemedi. Bağlantını kontrol edip tekrar dene.");
  // Copy only public account status; never retain a token or remote error text.
  return {
    configured: payload.configured === true,
    valid: typeof payload.valid === "boolean" ? payload.valid : undefined,
    accountType: payload.accountType === "premium" || payload.accountType === "free" ? payload.accountType : undefined,
    premiumActive: typeof payload.premiumActive === "boolean" ? payload.premiumActive : undefined,
    expiresAt: typeof payload.expiresAt === "string" && Number.isFinite(Date.parse(payload.expiresAt)) ? payload.expiresAt : undefined,
    remainingDays: typeof payload.remainingDays === "number" && Number.isFinite(payload.remainingDays) ? Math.max(0, Math.floor(payload.remainingDays)) : undefined
  };
};

export const getRealDebridAccountMessage = (account: RealDebridAccountStatus) => {
  if (!account.configured) return "RD token tanımlı değil. Kaynak Merkezi’ndeki RD Token alanına anahtarını girebilirsin.";
  if (account.valid === false) return "RD token geçersiz. Kaynak Merkezi’ndeki anahtarını kontrol et.";
  if (account.premiumActive) {
    const expiry = account.expiresAt ? ` · ${new Date(account.expiresAt).toLocaleDateString("tr-TR")} tarihine kadar` : "";
    const days = account.remainingDays !== undefined ? ` · ${account.remainingDays} gün kaldı` : "";
    return `Premium etkin${expiry}${days}.`;
  }
  if (account.accountType === "free") return "Free hesap. Real-Debrid üzerinden kaynak çözümlemek için etkin Premium gerekir.";
  if (account.accountType === "premium") return "Premium süresi dolmuş. Real-Debrid üzerinden kaynak çözümlemek için etkin Premium gerekir.";
  return "Hesap durumu doğrulanamadı. Tekrar kontrol et.";
};

export const handleSourceProvidersKeyDown = (event: KeyboardEvent, panel: HTMLElement, onClose: () => void) => {
  event.stopPropagation();
  event.stopImmediatePropagation();
  const target = event.target as HTMLElement | null;
  const isTyping = Boolean(target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable));
  if (event.key === "Escape" || (event.key === "Backspace" && !isTyping)) {
    event.preventDefault();
    onClose();
  } else if (event.key === "Tab") {
    event.preventDefault();
    const items = Array.from(panel.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), [tabindex="0"]'));
    if (!items.length) {
      panel.focus();
      return;
    }
    const index = items.indexOf(panel.ownerDocument.activeElement as HTMLElement);
    const next = index < 0 ? (event.shiftKey ? items.length - 1 : 0) : (index + (event.shiftKey ? -1 : 1) + items.length) % items.length;
    items[next].focus();
  }
};
