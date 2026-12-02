import type { Collection, Media } from "../types";
import { registerSearchTitles, registerSearchRelations } from "./catalogSearch";

type CatalogName = "film-series" | "hbo" | "a24" | "disney" | "netflix" | "director-filmographies";

export type FilmSeriesCatalog = { version: number; collections: Collection[] };
export type BrandCatalog = { version: number; films: Media[]; series: Media[] };
export type HboCatalog = { version: number; series: Media[]; filmsAndDocs: Media[] };
export type DirectorFilmographyCatalog = { version: number; filmographies: Record<string, Media[]> };

const catalogRequests = new Map<CatalogName, Promise<unknown>>();
const catalogSnapshots = new Map<CatalogName, unknown>();

const loadCatalog = <T,>(name: CatalogName): Promise<T> => {
  const cached = catalogRequests.get(name);
  if (cached) return cached as Promise<T>;

  const request = fetch(`/catalogs/${name}.json`, {
    cache: "force-cache",
    headers: { Accept: "application/json" }
  })
    .then(async (response) => {
      if (!response.ok) throw new Error(`${name} kataloğu HTTP ${response.status}`);
      const catalog = await response.json() as T;
      catalogSnapshots.set(name, catalog);
      return catalog;
    })
    .catch((error) => {
      catalogRequests.delete(name);
      throw error;
    });

  catalogRequests.set(name, request);
  return request;
};

export const loadFilmSeriesCatalog = () => loadCatalog<FilmSeriesCatalog>("film-series");
export const loadHboCatalog = () => loadCatalog<HboCatalog>("hbo");
export const loadA24Catalog = () => loadCatalog<BrandCatalog>("a24");
export const loadDisneyCatalog = () => loadCatalog<BrandCatalog>("disney");
export const loadNetflixCatalog = () => loadCatalog<BrandCatalog>("netflix");
export const loadDirectorFilmographyCatalog = () => (
  loadCatalog<DirectorFilmographyCatalog>("director-filmographies")
);

export const getFilmSeriesCatalogSnapshot = () => (
  catalogSnapshots.get("film-series") as FilmSeriesCatalog | undefined
);

export const primeInterfaceCatalogs = async () => {
  // Ana ekrandaki Film Serileri satırı düzenin ortasında yer alıyor. Bu küçük
  // yerel JSON hazır olmadan React'i çizmek satırın sonradan araya girip bütün
  // ekranı aşağı kaydırmasına neden oluyordu. Veri hâlâ ayrı dosyada; sadece
  // ilk yerleşimden hemen önce belleğe alınıyor.
  await Promise.all([
    loadFilmSeriesCatalog(),
    fetch("/catalogs/search-titles.json").then(response => response.ok ? response.json() : {}).then(registerSearchTitles).catch(() => undefined),
    fetch("/catalogs/director-search.json").then(response => response.ok ? response.json() : {}).then(registerSearchRelations).catch(() => undefined),
  ]);
};

export const prefetchCatalog = (name: CatalogName) => {
  void loadCatalog(name).catch(() => {
    // Prefetch is opportunistic; the foreground loader exposes the real error.
  });
};
