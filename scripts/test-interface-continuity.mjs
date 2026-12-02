import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [appSource, mainSource, desktopMainSource, catalogSource, tmdbSource, livingInfoViewSource, livingInfoServiceSource, viteSource, filmSeriesRaw] = await Promise.all([
  readFile(new URL("../src/App.tsx", import.meta.url), "utf8"),
  readFile(new URL("../src/main.tsx", import.meta.url), "utf8"),
  readFile(new URL("../desktop/main.cjs", import.meta.url), "utf8"),
  readFile(new URL("../src/services/catalogStore.ts", import.meta.url), "utf8"),
  readFile(new URL("../src/services/tmdb.ts", import.meta.url), "utf8"),
  readFile(new URL("../src/components/LivingInfoView.tsx", import.meta.url), "utf8"),
  readFile(new URL("../src/services/livingInfo.ts", import.meta.url), "utf8"),
  readFile(new URL("../vite.config.ts", import.meta.url), "utf8"),
  readFile(new URL("../public/catalogs/film-series.json", import.meta.url), "utf8")
]);

const filmSeries = JSON.parse(filmSeriesRaw);

assert.ok(
  mainSource.includes("primeInterfaceCatalogs()"),
  "Ana sayfa çizilmeden önce arayüz kataloğu hazırlanmalı"
);
assert.ok(
  mainSource.includes("import('./components/FilmSeriesSalonPlan.tsx')"),
  "Ana sayfadaki seri sahnesi ilk çizimden önce hazır olmalı"
);
assert.ok(
  appSource.includes("getFilmSeriesCatalogSnapshot()?.collections"),
  "İlk React durumu hazırlanmış katalog görüntüsünden başlamalı"
);
assert.ok(
  appSource.includes("const warmVisualRoutes"),
  "Ağır görsel rotalar boş zamanda ısıtılmalı"
);
assert.ok(
  (appSource.match(/React\.startTransition/g) || []).length >= 8,
  "Ekran değişimleri mevcut görüntüyü koruyan transition ile yapılmalı"
);
assert.ok(
  catalogSource.includes("catalogSnapshots.set(name, catalog)"),
  "Veri katmanı ilk yerleşim için senkron katalog görüntüsü saklamalı"
);
assert.ok(
  Array.isArray(filmSeries.collections) && filmSeries.collections.length >= 20,
  "Film Serileri kataloğu ilk yerleşimi eksiksiz kuracak içeriğe sahip olmalı"
);
assert.ok(
  appSource.includes("globalSearchAbortRef") && appSource.includes("searchMultiFromTmdb(cleanQuery, 24, controller.signal)"),
  "Global aramada eski ağ isteği iptal edilerek yeni sorgunun önüne geçmemeli"
);
assert.ok(
  appSource.includes('if (event.key !== "Escape") return;')
    && !appSource.includes('event.key === "Delete"\n        || (event.key === "Backspace"'),
  "Arama metnini Delete/Backspace ile temizlemek paneli kapatmamalı"
);
assert.ok(
  desktopMainSource.includes("mainWindowReadyForDisplay")
    && desktopMainSource.includes("mainWindowShowRequested")
    && desktopMainSource.indexOf("mainWindowReadyForDisplay = true") > desktopMainSource.indexOf("await prepareHomeNavigationSurfaces(window)")
    && !desktopMainSource.includes("dispatchWarmupKey")
    && !desktopMainSource.includes('viewport.scrollTop = Math.max(0, row.offsetTop'),
  "Masaüstü penceresi hazırlık tamamlanmadan gösterilmemeli ve açılış hazırlığı sahte gezinme yapmamalı"
);
assert.ok(
  appSource.includes("handleSelectMedia(currentItem)") && (appSource.match(/handleSelectMedia\(media\)/g) || []).length >= 2,
  "Arama sonucu film/dizi ortak ve güvenli detay geçişini kullanmalı"
);
assert.ok(
  tmdbSource.includes('.replace(/[ıiİ]/g, "i")'),
  "Türkçe karakterler farklı klavye düzenlerinde de eşleşmeli"
);
const globalSearchSource = tmdbSource.slice(
  tmdbSource.indexOf("export async function searchMultiFromTmdb("),
  tmdbSource.indexOf("function isRelaxedSearchableMovie")
);
assert.ok(
  globalSearchSource.includes("signal?: AbortSignal") && !globalSearchSource.includes("append_to_response"),
  "Arama listesi iptal edilebilir olmalı ve bütün kartlar için detay isteği beklememeli"
);
assert.ok(
  viteSource.includes("target: 'http://127.0.0.1:3001'"),
  "Yerel geliştirmede global arama metadata köprüsüne yönlenmeli"
);
const seasonSwitchSource = livingInfoViewSource.slice(
  livingInfoViewSource.indexOf("// Aktif sezonun bölümleri:"),
  livingInfoViewSource.indexOf("// Panel klavyesi:")
);
assert.ok(
  !seasonSwitchSource.includes("setEpEpisodes(null)")
    && livingInfoViewSource.includes("isEpTransitioning")
    && livingInfoViewSource.includes("Math.abs(index - activeIndex) <= 2"),
  "Sezon geçişi mevcut bölümleri boşaltmadan atomik takas yapmalı ve komşu sezonları ısıtmalı"
);
assert.ok(
  livingInfoServiceSource.includes("seasonEpisodeInflight"),
  "Aynı sezon için eşzamanlı metadata istekleri tek ağ isteğinde birleşmeli"
);
assert.ok(
  appSource.includes("<FilmSeriesSalonPlan")
    && !appSource.includes("focusedSeriesFilmIndex")
    && appSource.includes("current >= maxSeriesIndex ? 0 : current + 1"),
  "Ana sayfadaki yörünge yalnız seri afişlerini gezmeli ve son seriden ilk seriye dönebilmeli"
);

console.log("Interface continuity gate passed");
