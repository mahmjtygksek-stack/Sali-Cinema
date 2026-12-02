import { useCallback, useEffect, useState } from "react";
import { matchesCatalogSearch, normalizeCatalogSearch, type SearchableCatalogItem } from "./catalogSearch";
import { resolveCatalogSearch } from "./catalogSearchRemote";

const cache = new Map<string, Set<string>>();
const empty = new Set<string>();
export function useCatalogSearch(query: string) {
  const key = normalizeCatalogSearch(query);
  const [result, setResult] = useState<{ key: string; ids: Set<string> }>({ key: "", ids: empty });
  useEffect(() => {
    if (key.length < 2 || cache.has(key)) return;
    const controller = new AbortController();
    let timeout: ReturnType<typeof setTimeout>;
    const timer = setTimeout(() => {
      timeout = setTimeout(() => controller.abort(), 7000);
      void resolveCatalogSearch(query.trim(), controller.signal).then(ids => {
        if (controller.signal.aborted) return;
        if (cache.size >= 100) cache.delete(cache.keys().next().value!);
        cache.set(key, ids);
        setResult({ key, ids });
      }).catch(() => { /* Existing local matches remain usable offline. */ }).finally(() => clearTimeout(timeout));
    }, 280);
    return () => { clearTimeout(timer); clearTimeout(timeout); controller.abort(); };
  }, [query, key]);
  const ids = cache.get(key) || (result.key === key ? result.ids : empty);
  return useCallback((item: SearchableCatalogItem) => matchesCatalogSearch(item, key, ids), [key, ids]);
}
