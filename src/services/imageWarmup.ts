type WarmImage = Pick<HTMLImageElement, "src" | "referrerPolicy" | "decoding" | "fetchPriority" | "onload" | "onerror" | "decode">;

/** Prepares upcoming images without a debounce that can starve during key repeat. */
export function createImageWarmupQueue({
  concurrency = 2,
  maxEntries = 16,
  createImage = () => new Image() as WarmImage,
}: { concurrency?: number; maxEntries?: number; createImage?: () => WarmImage } = {}) {
  const cache = new Map<string, WarmImage>();
  const running = new Map<string, WarmImage>();
  let pending: string[] = [];
  let active = true;
  let disposed = false;
  const limit = Math.max(1, concurrency);
  const capacity = Math.max(1, maxEntries);

  const pump = () => {
    while (!disposed && active && running.size < limit && pending.length) {
      const url = pending.shift()!;
      if (cache.has(url) || running.has(url)) continue;
      const image = createImage();
      running.set(url, image);
      const finish = (loaded: boolean) => {
        if (disposed || running.get(url) !== image) return;
        image.onload = image.onerror = null;
        running.delete(url);
        if (loaded) {
          cache.delete(url);
          cache.set(url, image);
          while (cache.size > capacity) cache.delete(cache.keys().next().value!);
        }
        pump();
      };
      image.referrerPolicy = "no-referrer";
      image.decoding = "async";
      image.fetchPriority = "low";
      image.onload = () => {
        // Keep this slot occupied until decoding finishes, limiting CPU bursts too.
        void image.decode().catch(() => {}).then(() => finish(true));
      };
      image.onerror = () => finish(false);
      image.src = url;
    }
  };

  return {
    setSources(urls: readonly string[]) {
      if (disposed) return;
      pending = [...new Set(urls.filter(Boolean))].filter(url => {
        if (!cache.has(url)) return !running.has(url);
        const image = cache.get(url)!;
        cache.delete(url);
        cache.set(url, image);
        return false;
      });
      pump();
    },
    setActive(value: boolean) { active = value; if (active) pump(); },
    dispose() {
      disposed = true;
      pending = [];
      for (const image of running.values()) { image.onload = image.onerror = null; image.src = ""; }
      running.clear();
      cache.clear();
    },
  };
}
