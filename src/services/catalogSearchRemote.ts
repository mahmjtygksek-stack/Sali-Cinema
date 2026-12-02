import { fetchTmdbJson } from "./tmdbTransport";
import { registerSearchTitles, titleMatchesQuery } from "./catalogSearch";

type SearchResult = { id: number; media_type?: string; adult?: boolean; title?: string; name?: string; original_title?: string; original_name?: string };

export async function resolveCatalogSearch(query: string, signal: AbortSignal): Promise<Set<string>> {
  const results = await Promise.allSettled(["tr-TR", "en-US"].flatMap(language => ["multi", "collection"].map(async kind => {
    const response = await fetchTmdbJson<{ results: SearchResult[] }>(`/search/${kind}?language=${language}&query=${encodeURIComponent(query)}&include_adult=false&page=1`, "", { signal });
    return response.results.map(item => ({ ...item, kind }));
  })));
  if (signal.aborted) throw new DOMException("Search cancelled", "AbortError");
  if (results.every(result => result.status === "rejected")) throw new Error("Title lookup unavailable");
  const keys = new Set<string>();
  for (const result of results) {
    if (result.status !== "fulfilled") continue;
    for (const item of result.value) {
      if (item.adult || !item.id || (item.kind === "multi" && !["movie", "tv"].includes(item.media_type || ""))) continue;
      const names = [item.title, item.name, item.original_title, item.original_name].filter((name): name is string => Boolean(name));
      const key = `${item.kind === "collection" ? "collection" : item.media_type === "tv" ? "show" : "movie"}-${item.id}`;
      registerSearchTitles({ [key]: names });
      if (names.some(name => titleMatchesQuery(name, query))) keys.add(key);
    }
  }
  return keys;
}
