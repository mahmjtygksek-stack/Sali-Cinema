/** Title identities are shared across shelves, regardless of display language. */
export type SearchableCatalogItem = {
  id?: string; tmdbId?: number; type?: string; title?: string; name?: string;
  originalTitle?: string; localizedTitle?: string; englishTitle?: string; searchTitles?: string[];
  imageUrl?: string;
  mediaIds?: string[]; mediaItems?: SearchableCatalogItem[];
};
const aliases = new Map<string, string[]>();
const related = new Map<string, string[]>();
export const normalizeCatalogSearch = (value: unknown) => String(value ?? "")
  .toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
  .replace(/ı/g, "i").replace(/&/g, " and ")
  .replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ");

export const catalogSearchKey = (item: SearchableCatalogItem) => item.imageUrl && item.name
  ? `director-${item.id}` : item.tmdbId
  ? `${Array.isArray(item.mediaIds) ? "collection" : item.type === "show" || item.type === "tv" ? "show" : "movie"}-${item.tmdbId}`
  : item.id || "";

export function registerSearchTitles(entries: Record<string, string[]>) {
  for (const [key, titles] of Object.entries(entries)) {
    if (!Array.isArray(titles)) continue;
    aliases.set(key, [...new Set([...(aliases.get(key) || []), ...titles.filter(title => typeof title === "string" && title.trim())])]);
  }
}
export function registerSearchRelations(entries: Record<string, string[]>) {
  for (const [key, members] of Object.entries(entries)) {
    if (Array.isArray(members)) related.set(key, members.filter(member => typeof member === "string"));
  }
}

export const getCatalogTitles = (item: SearchableCatalogItem): string[] => [
  item.title, item.name, item.originalTitle, item.localizedTitle, item.englishTitle,
  ...(item.searchTitles || []), ...(aliases.get(catalogSearchKey(item)) || []),
].filter((title): title is string => typeof title === "string" && Boolean(title.trim()));

export function titleMatchesQuery(value: unknown, query: string) {
  const text = normalizeCatalogSearch(value);
  const normalized = normalizeCatalogSearch(query);
  if (!normalized) return true;
  return text.includes(normalized) || text.replace(/ /g, "").includes(normalized.replace(/ /g, ""))
    || normalized.split(" ").every(token => text.split(" ").some(word => word.startsWith(token)));
}

export function matchesCatalogSearch(item: SearchableCatalogItem, query: string, resolved: ReadonlySet<string> = new Set()): boolean {
  if (!normalizeCatalogSearch(query)) return true;
  if (resolved.has(catalogSearchKey(item)) || getCatalogTitles(item).some(title => titleMatchesQuery(title, query))) return true;
  if ((related.get(catalogSearchKey(item)) || []).some(key => resolved.has(key)
    || (aliases.get(key) || []).some(title => titleMatchesQuery(title, query)))) return true;
  return (item.mediaItems || []).some(movie => matchesCatalogSearch(movie, query, resolved));
}
