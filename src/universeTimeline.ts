import { Media } from "./types";
import { getMcuStoryInfo, getMcuEraIndex, MCU_ERAS, MCU_STONES } from "./mcuStoryYears";
import { getDcStoryInfo, getDcEraIndex, DC_ERAS } from "./dcStoryYears";

/**
 * Zaman Makinesi + kronoloji hattının evren temaları.
 * Bileşenler (UniverseTimeMachineHero / UniverseChronologyLine) evrenden
 * bağımsızdır; Marvel/DC farkı tamamen bu tema nesnelerinde yaşar.
 */

export type UniverseEra = {
  key: string;
  name: string;
  desc: string;
  color: string;
  colorRgb: string;
};

export type UniverseStone = {
  id: string;
  short: string;
  name: string;
  fullLabel: string;
  color: string;
  colorRgb: string;
};

export type UniverseStoryInfo = {
  storyLabel: string;
  stoneId: string | null;
  stoneShort: string | null;
};

export type UniverseSaga = {
  roman: string;
  name: string;
  range: string;
  stoneIds: string[];
};

export type UniverseTimelineTheme = {
  key: "marvel" | "dc";
  jumpEvent: string;
  lineSelector: string;
  crumb: string;
  studioId: string;
  heroTitle: string;
  brandColor: string;
  brandRgb: string;
  eras: UniverseEra[];
  eraIndexOf: (storyLabel: string) => number;
  storyInfoOf: (media: Media) => UniverseStoryInfo | null;
  stones: UniverseStone[];
  gauntletLabel: string;
  gauntletHint: string;
  railAnchors: string[];
  sagas: UniverseSaga[];
};

export const MARVEL_TIMELINE_THEME: UniverseTimelineTheme = {
  key: "marvel",
  jumpEvent: "sali-mcu-jump",
  lineSelector: ".mcu-line[data-universe='marvel']",
  crumb: "MARVEL STUDIOS HUB",
  studioId: "marvel_studios",
  heroTitle: "Marvel Sinematik Evreni",
  brandColor: "#e8323c",
  brandRgb: "232,50,60",
  eras: MCU_ERAS,
  eraIndexOf: getMcuEraIndex,
  storyInfoOf: (media) => {
    const info = getMcuStoryInfo(media);
    if (!info) return null;
    return { storyLabel: info.storyLabel, stoneId: `p${info.phase}`, stoneShort: `P${info.phase}` };
  },
  stones: MCU_STONES.map((stone) => ({
    id: `p${stone.phase}`,
    short: `P${stone.phase}`,
    name: stone.name,
    fullLabel: `${stone.fullLabel}`,
    color: stone.color,
    colorRgb: stone.colorRgb
  })),
  gauntletLabel: "ELDİVEN NAVİGATÖRÜ",
  gauntletHint: "HER FAZ BİR TAŞ — TAŞA TIKLA, FAZI HATTA GÖR",
  railAnchors: ["1943", "1995", "2010'LAR", "BLIP", "YENİ ÇAĞ", "∞"],
  sagas: [
    { roman: "I", name: "Sonsuzluk Destanı", range: "2008 — 2019 · PHASE 1-3", stoneIds: ["p1", "p2", "p3"] },
    { roman: "II", name: "Çoklu Evren Destanı", range: "2021 — 2027 · PHASE 4-6", stoneIds: ["p4", "p5", "p6"] }
  ]
};

const DC_CHAPTER_STONES: UniverseStone[] = [
  { id: "dceu", short: "DCEU", name: "SNYDERVERSE", fullLabel: "DCEU — 2013-2023 DÖNEMİ", color: "#4f7bb8", colorRgb: "79,123,184" },
  { id: "dcu", short: "DCU", name: "GODS & MONSTERS", fullLabel: "DCU — CHAPTER 1", color: "#3b82f6", colorRgb: "59,130,246" }
];

/** Hattın vaadi "hikâye yılına göre": içerikler burada yıla göre sıralanır.
    Aynı yıl içinde küratör sırası korunur (kararlı sıralama); zaman-dışı /
    çoklu-evren içerikleri en sona gider. Hat, hero ve kadran aynı sıralamayı
    kullanır — numaralar, SIRADAKİN ve köprüler hep tutarlı kalır. */
export const sortByStoryYear = (items: Media[], theme: UniverseTimelineTheme): Media[] =>
  items
    .map((media, index) => {
      const label = theme.storyInfoOf(media)?.storyLabel || String(media.year || "");
      const year = /^\d{4}$/.test(label) ? Number(label) : Number.POSITIVE_INFINITY;
      return { media, index, year };
    })
    .sort((a, b) => a.year - b.year || a.index - b.index)
    .map((entry) => entry.media);

export const DC_TIMELINE_THEME: UniverseTimelineTheme = {
  key: "dc",
  jumpEvent: "sali-dc-jump",
  lineSelector: ".mcu-line[data-universe='dc']",
  crumb: "DC STUDIOS HUB",
  studioId: "dc_studios",
  heroTitle: "DC Evreni",
  brandColor: "#3b82f6",
  brandRgb: "59,130,246",
  eras: DC_ERAS,
  eraIndexOf: getDcEraIndex,
  storyInfoOf: (media) => {
    const info = getDcStoryInfo(media);
    if (!info) return null;
    const stone = DC_CHAPTER_STONES.find((item) => item.id === info.chapter) || null;
    return { storyLabel: info.storyLabel, stoneId: stone?.id ?? null, stoneShort: stone?.short ?? null };
  },
  stones: DC_CHAPTER_STONES,
  gauntletLabel: "EVREN NAVİGATÖRÜ",
  gauntletHint: "BÖLÜME TIKLA — DÖNEMİ HATTA GÖR",
  railAnchors: ["1918", "1984", "ÇELİK", "KRALLIK", "KIRILMA", "DCU"],
  sagas: [
    { roman: "I", name: "DCEU Destanı", range: "2013 — 2023 · SNYDERVERSE & SONRASI", stoneIds: ["dceu"] },
    { roman: "II", name: "Yeni DCU", range: "2024 — ∞ · CHAPTER 1: GODS AND MONSTERS", stoneIds: ["dcu"] }
  ]
};
