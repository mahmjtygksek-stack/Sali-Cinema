import { Media } from "./types";

/**
 * DC Zaman Hattı küratör verisi (mcuStoryYears'ın DC karşılığı).
 *
 * storyLabel = içeriğin GEÇTİĞİ yıl (vizyon yılı değil); chapter = evren bölümü
 * (dceu: 2013-2023 dönemi + Snyderverse, dcu: Gods and Monsters yeni evreni).
 * Anahtar: `${type}-${tmdbId}` — dcChronologyPreloaded'daki kimliklere göre.
 * (Preload 2026-07-26'da düzeltilmiş eşleştiriciyle yeniden üretildi;
 * eski hatalı kimlikler geriye dönük uyumluluk için haritada tutuluyor.)
 */

export type DcStoryInfo = {
  storyLabel: string;
  chapter: "dceu" | "dcu";
};

const DC_STORY_MAP: Record<string, DcStoryInfo> = {
  "movie-297762": { storyLabel: "1918", chapter: "dceu" }, // Wonder Woman
  "movie-464052": { storyLabel: "1984", chapter: "dceu" }, // Wonder Woman 1984
  "movie-49521": { storyLabel: "2013", chapter: "dceu" }, // Man of Steel
  "movie-1097217": { storyLabel: "2013", chapter: "dceu" }, // (eski hatalı eşleşme — geriye dönük)
  "movie-209112": { storyLabel: "2015", chapter: "dceu" }, // Batman v Superman
  "movie-297761": { storyLabel: "2016", chapter: "dceu" }, // Suicide Squad
  "movie-193050": { storyLabel: "2016", chapter: "dceu" }, // (eski hatalı eşleşme — geriye dönük)
  "movie-287947": { storyLabel: "2019", chapter: "dceu" }, // Shazam!
  "movie-495764": { storyLabel: "2020", chapter: "dceu" }, // Birds of Prey
  "movie-141052": { storyLabel: "2017", chapter: "dceu" }, // Justice League
  "movie-791373": { storyLabel: "2017", chapter: "dceu" }, // Zack Snyder's Justice League
  "movie-297802": { storyLabel: "2018", chapter: "dceu" }, // Aquaman
  "movie-436969": { storyLabel: "2021", chapter: "dceu" }, // The Suicide Squad
  "show-110492": { storyLabel: "2021", chapter: "dceu" }, // Peacemaker (TSS'den haftalar sonra)
  "movie-436270": { storyLabel: "2022", chapter: "dceu" }, // Black Adam
  "movie-594767": { storyLabel: "2023", chapter: "dceu" }, // Shazam! Tanrıların Öfkesi
  "movie-298618": { storyLabel: "2023", chapter: "dceu" }, // The Flash (çizgi kırılır)
  "movie-565770": { storyLabel: "2023", chapter: "dceu" }, // Blue Beetle
  "movie-572802": { storyLabel: "2023", chapter: "dceu" }, // Aquaman ve Kayıp Krallık
  "show-219543": { storyLabel: "2025", chapter: "dcu" }, // Creature Commandos
  "movie-1061474": { storyLabel: "2025", chapter: "dcu" } // Superman
};

/* DC kronolojisi App'te başlık listesinden ÇALIŞMA ANINDA çözülür; tmdbId
   çözüme göre değişebilir. Bu yüzden id eşleşmezse normalize edilmiş
   orijinal başlıkla eşleşiriz — id değişse de hikâye yılı kaybolmaz. */
const normalizeTitle = (value: string) =>
  value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const DC_TITLE_MAP: Record<string, DcStoryInfo> = {
  "wonder woman": { storyLabel: "1918", chapter: "dceu" },
  "wonder woman 1984": { storyLabel: "1984", chapter: "dceu" },
  "man of steel": { storyLabel: "2013", chapter: "dceu" },
  "batman v superman dawn of justice": { storyLabel: "2015", chapter: "dceu" },
  "suicide squad": { storyLabel: "2016", chapter: "dceu" },
  "justice league": { storyLabel: "2017", chapter: "dceu" },
  "zack snyder s justice league": { storyLabel: "2017", chapter: "dceu" },
  "aquaman": { storyLabel: "2018", chapter: "dceu" },
  "shazam": { storyLabel: "2019", chapter: "dceu" },
  "birds of prey": { storyLabel: "2020", chapter: "dceu" },
  "birds of prey and the fantabulous emancipation of one harley quinn": { storyLabel: "2020", chapter: "dceu" },
  "the suicide squad": { storyLabel: "2021", chapter: "dceu" },
  "peacemaker": { storyLabel: "2021", chapter: "dceu" },
  "black adam": { storyLabel: "2022", chapter: "dceu" },
  "shazam fury of the gods": { storyLabel: "2023", chapter: "dceu" },
  "the flash": { storyLabel: "2023", chapter: "dceu" },
  "blue beetle": { storyLabel: "2023", chapter: "dceu" },
  "aquaman and the lost kingdom": { storyLabel: "2023", chapter: "dceu" },
  "creature commandos": { storyLabel: "2025", chapter: "dcu" },
  "superman": { storyLabel: "2025", chapter: "dcu" }
};

export const getDcStoryInfo = (media: Media): DcStoryInfo | null =>
  DC_STORY_MAP[`${media.type}-${media.tmdbId}`] ||
  DC_TITLE_MAP[normalizeTitle(media.originalTitle || "")] ||
  DC_TITLE_MAP[normalizeTitle(media.title || "")] ||
  null;

export type DcEra = {
  key: string;
  name: string;
  desc: string;
  color: string;
  colorRgb: string;
};

export const DC_ERAS: DcEra[] = [
  { key: "myth", name: "EFSANE ÇAĞI", desc: "Amazonlar ve ilk mucizeler; tanrılar insanların arasında.", color: "#d8b04a", colorRgb: "216,176,74" },
  { key: "steel", name: "ÇELİK ÇAĞI", desc: "Çelik Adam düşer, kalkar; Adalet Birliği doğar.", color: "#4f7bb8", colorRgb: "79,123,184" },
  { key: "kingdoms", name: "KRALLIKLAR", desc: "Atlantis yükselir; kirli takımlar sahaya iner.", color: "#2f9d8f", colorRgb: "47,157,143" },
  { key: "fracture", name: "KIRILMA", desc: "Şimşek çizgiyi kırar; evren yeniden yazılır.", color: "#8a5ad8", colorRgb: "138,90,216" },
  { key: "dcu", name: "YENİ DCU", desc: "Gods and Monsters: yepyeni bir DC şafağı.", color: "#3b82f6", colorRgb: "59,130,246" }
];

export const getDcEraIndex = (storyLabel: string): number => {
  const year = Number(storyLabel);
  if (!Number.isFinite(year)) return 4;
  if (year < 1990) return 0;
  if (year <= 2017) return 1;
  if (year <= 2021) return 2;
  if (year <= 2023) return 3;
  return 4;
};
