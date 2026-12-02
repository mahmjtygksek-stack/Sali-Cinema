/** Circular windows keep every series reachable without duplicating small catalogs. */
export const wrapSeriesIndex = (index: number, total: number) => (
  total > 0 ? ((index % total) + total) % total : 0
);

export const getOrbitIndices = (anchor: number, total: number, capacity: number) => (
  Array.from({ length: Math.max(0, Math.min(total, capacity)) }, (_, offset) => (
    wrapSeriesIndex(anchor + offset, total)
  ))
);

export const getOrbitCapacity = (width: number) => width < 620 ? 4 : 8;
