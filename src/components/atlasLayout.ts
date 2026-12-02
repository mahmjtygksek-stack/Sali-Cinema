/** Keep the selected atlas chapter visible, including the ends of long collections. */
export const getAtlasIndices = (selected: number, total: number, capacity = 3) => {
  const count = Math.max(0, Math.min(total, capacity));
  const current = Math.max(0, Math.min(selected, total - 1));
  const start = Math.max(0, Math.min(current - Math.floor(count / 2), total - count));
  return Array.from({ length: count }, (_, offset) => start + offset);
};

export const getCollectionYears = (items: { year: number }[]) => {
  const years = items.map(({ year }) => year).filter(year => Number.isFinite(year) && year > 0);
  if (!years.length) return "";
  const first = Math.min(...years);
  const last = Math.max(...years);
  return first === last ? String(first) : `${first}—${last}`;
};

export const cleanCollectionTitle = (title: string) => title.replace(/\s*\[Seri\]\s*/gi, "").trim();

// A repeated franchise prefix isn't useful inside its own collection.
export const getChapterTitle = (title: string, titles: string[]) => {
  const colon = title.indexOf(":");
  const prefix = colon >= 0 ? title.slice(0, colon + 1) : "";
  return prefix && titles.length > 1 && titles.every(item => item.startsWith(prefix))
    ? title.slice(colon + 1).trim() : title;
};
