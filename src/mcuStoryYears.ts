import { Media } from "./types";

/**
 * MCU Sonsuzluk Hattı küratör verisi.
 *
 * TMDB'de bulunmayan iki bilgi burada yaşar:
 *  - storyLabel: filmin/dizinin GEÇTİĞİ yıl (vizyon yılı değil) — kanonik
 *    MCU zaman çizelgesinden (Marvel Studios resmî sıralama geleneği).
 *    Zaman dışı / çoklu evren içerikleri metin etiketi taşır.
 *  - phase: resmî Marvel Studios faz numarası (1-6). Eldiven Navigatörü'nde
 *    her faz bir Sonsuzluk Taşı rengiyle temsil edilir.
 *
 * Anahtar: `${type}-${tmdbId}`. Aynı tmdbId'yi paylaşan girişler (ör. Loki
 * sezonları) için başlık istisnaları TITLE_OVERRIDES'ta tutulur.
 * Endgame sonrası dönemin yılları kaynaklar arasında oynayabilir — tek
 * düzenleme noktası bu dosyadır.
 */

export type McuStoryInfo = {
  storyLabel: string;
  phase: 1 | 2 | 3 | 4 | 5 | 6;
};

const TIMELESS = "ZAMAN DIŞI";
const MULTIVERSE = "ÇOKLU EVREN";

const STORY_MAP: Record<string, McuStoryInfo> = {
  /* ---- Phase 1 ---- */
  "movie-1771": { storyLabel: "1943", phase: 1 }, // İlk Yenilmez: Kaptan Amerika
  "movie-1726": { storyLabel: "2010", phase: 1 }, // Demir Adam
  "movie-10138": { storyLabel: "2011", phase: 1 }, // Demir Adam 2
  "movie-1724": { storyLabel: "2011", phase: 1 }, // The Incredible Hulk
  "movie-10195": { storyLabel: "2011", phase: 1 }, // Thor
  "movie-24428": { storyLabel: "2012", phase: 1 }, // Yenilmezler

  /* ---- Phase 2 ---- */
  "movie-68721": { storyLabel: "2012", phase: 2 }, // Demir Adam 3 (Noel 2012)
  "movie-76338": { storyLabel: "2013", phase: 2 }, // Thor: Karanlık Dünya
  "movie-100402": { storyLabel: "2014", phase: 2 }, // Kış Askeri
  "movie-118340": { storyLabel: "2014", phase: 2 }, // Guardians of the Galaxy
  "movie-99861": { storyLabel: "2015", phase: 2 }, // Ultron Çağı
  "movie-102899": { storyLabel: "2015", phase: 2 }, // Ant-Man

  /* ---- Phase 3 ---- */
  "movie-271110": { storyLabel: "2016", phase: 3 }, // İç Savaş
  "movie-284052": { storyLabel: "2016", phase: 3 }, // Doktor Strange
  "movie-283995": { storyLabel: "2014", phase: 3 }, // Galaksinin Koruyucuları 2
  "movie-315635": { storyLabel: "2016", phase: 3 }, // Eve Dönüş
  "movie-284053": { storyLabel: "2017", phase: 3 }, // Ragnarok
  "movie-284054": { storyLabel: "2016", phase: 3 }, // Black Panther
  "movie-299536": { storyLabel: "2018", phase: 3 }, // Sonsuzluk Savaşı
  "movie-363088": { storyLabel: "2018", phase: 3 }, // Ant-Man ve Wasp
  "movie-299537": { storyLabel: "1995", phase: 3 }, // Captain Marvel
  "movie-299534": { storyLabel: "2023", phase: 3 }, // Son Oyun (beş yıllık sıçrama)
  "movie-429617": { storyLabel: "2024", phase: 3 }, // Evden Uzakta

  /* ---- Phase 4 ---- */
  "show-85271": { storyLabel: "2023", phase: 4 }, // WandaVision
  "show-88396": { storyLabel: "2024", phase: 4 }, // Falcon ve Kış Askeri
  "show-84958": { storyLabel: TIMELESS, phase: 4 }, // Loki (TVA)
  "show-91363": { storyLabel: MULTIVERSE, phase: 4 }, // What If...?
  "movie-497698": { storyLabel: "2016", phase: 4 }, // Black Widow (İç Savaş sonrası)
  "movie-566525": { storyLabel: "2024", phase: 4 }, // Shang-Chi
  "movie-524434": { storyLabel: "2024", phase: 4 }, // Eternals
  "movie-634649": { storyLabel: "2024", phase: 4 }, // Eve Dönüş Yok
  "movie-453395": { storyLabel: "2024", phase: 4 }, // Çoklu Evren Çılgınlığında
  "show-92782": { storyLabel: "2025", phase: 4 }, // Ms. Marvel
  "movie-616037": { storyLabel: "2025", phase: 4 }, // Aşk ve Gök Gürültüsü
  "show-92783": { storyLabel: "2025", phase: 4 }, // She-Hulk
  "movie-894205": { storyLabel: "2025", phase: 4 }, // Werewolf By Night
  "movie-505642": { storyLabel: "2025", phase: 4 }, // Yaşasın Wakanda
  "movie-774752": { storyLabel: "2025", phase: 4 }, // Galaksinin Koruyucuları Tatil Özel
  "show-88329": { storyLabel: "2024", phase: 4 }, // Hawkeye (Noel 2024)
  "show-92749": { storyLabel: "2025", phase: 4 }, // Ay Şövalyesi
  "show-232125": { storyLabel: "2014", phase: 4 }, // I Am Groot (Vol. 2 sonrası)

  /* ---- Phase 5 ---- */
  "movie-640146": { storyLabel: "2025", phase: 5 }, // Quantumania
  "movie-447365": { storyLabel: "2026", phase: 5 }, // Galaksinin Koruyucuları 3
  "show-114472": { storyLabel: "2026", phase: 5 }, // Secret Invasion
  "movie-609681": { storyLabel: "2026", phase: 5 }, // The Marvels
  "show-122226": { storyLabel: "2025", phase: 5 }, // Echo
  "show-138501": { storyLabel: "2026", phase: 5 }, // Agatha All Along
  "movie-533535": { storyLabel: "2024", phase: 5 }, // Deadpool & Wolverine (TVA çapası)
  "movie-822119": { storyLabel: "2026", phase: 5 }, // Cesur Yeni Dünya
  "movie-986056": { storyLabel: "2027", phase: 5 }, // Thunderbolts*
  "show-202555": { storyLabel: "2027", phase: 5 }, // Daredevil: Born Again
  "show-114471": { storyLabel: "2026", phase: 5 }, // Ironheart
  "show-138503": { storyLabel: MULTIVERSE, phase: 5 }, // Your Friendly Neighborhood Spider-Man
  "show-138505": { storyLabel: MULTIVERSE, phase: 5 }, // Marvel Zombies

  /* ---- Phase 6 ---- */
  "movie-617126": { storyLabel: MULTIVERSE, phase: 6 } // Fantastik Dörtlü: İlk Adımlar (Earth-828)
};

/* Aynı tmdbId'yi paylaşan girişler için başlık istisnaları */
const TITLE_OVERRIDES: Array<{ pattern: RegExp; info: McuStoryInfo }> = [
  { pattern: /loki.*2\.?\s*sezon/i, info: { storyLabel: TIMELESS, phase: 5 } }
];

export const getMcuStoryInfo = (media: Media): McuStoryInfo | null => {
  for (const override of TITLE_OVERRIDES) {
    if (override.pattern.test(media.title || "")) return override.info;
  }
  return STORY_MAP[`${media.type}-${media.tmdbId}`] || null;
};

export type McuStone = {
  phase: 1 | 2 | 3 | 4 | 5 | 6;
  name: string;
  fullLabel: string;
  color: string;
  colorRgb: string;
};

/* Zaman Makinesi dönemleri: hikâye yılına göre sayfanın renk rejisi.
   Kadran hangi durakta olursa olsun dönem bu tablodan çözülür. */
export type McuEra = {
  key: string;
  name: string;
  desc: string;
  color: string;
  colorRgb: string;
};

export const MCU_ERAS: McuEra[] = [
  { key: "war", name: "SAVAŞ YILLARI", desc: "Süper asker serumu ve ilk kalkan; dünya savaşın gölgesinde.", color: "#c9a06a", colorRgb: "201,160,106" },
  { key: "neon", name: "NEON 90'LAR", desc: "Blockbuster rafları, çift kasetli walkman ve Kree savaşı.", color: "#ff4fa3", colorRgb: "255,79,163" },
  { key: "founding", name: "KURULUŞ ÇAĞI", desc: "Demir zırhın ilk ateşi; kahramanlar tek tek sahneye çıkıyor.", color: "#4f86c9", colorRgb: "79,134,201" },
  { key: "expansion", name: "GENİŞLEME", desc: "Takım kuruldu; galaksinin kapıları açılıyor.", color: "#d8322f", colorRgb: "216,50,47" },
  { key: "blip", name: "BLIP", desc: "Yarım evren kül oldu; beş yıllık sessizlik.", color: "#6f5aa8", colorRgb: "111,90,168" },
  { key: "dawn", name: "YENİ ÇAĞ", desc: "Şafak söküyor: yeni kahramanlar, yeni destan.", color: "#f0b35c", colorRgb: "240,179,92" },
  { key: "tva", name: "∞ · TVA", desc: "Kutsal zaman çizgisinin dışı: TVA, What If, alternatif evrenler.", color: "#2fae62", colorRgb: "47,174,98" }
];

export const getMcuEraIndex = (storyLabel: string): number => {
  const year = Number(storyLabel);
  if (!Number.isFinite(year)) return 6;
  if (year < 1950) return 0;
  if (year < 2008) return 1;
  if (year <= 2012) return 2;
  if (year <= 2017) return 3;
  if (year <= 2023) return 4;
  return 5;
};

/* Her faz bir Sonsuzluk Taşı: taş rengi, faz seçiliyken hattın vurgu rengi olur */
export const MCU_STONES: McuStone[] = [
  { phase: 1, name: "UZAY", fullLabel: "UZAY TAŞI — PHASE 1", color: "#2f6fd8", colorRgb: "47,111,216" },
  { phase: 2, name: "GERÇEKLİK", fullLabel: "GERÇEKLİK TAŞI — PHASE 2", color: "#d8322f", colorRgb: "216,50,47" },
  { phase: 3, name: "ZİHİN", fullLabel: "ZİHİN TAŞI — PHASE 3", color: "#f2c14e", colorRgb: "242,193,78" },
  { phase: 4, name: "GÜÇ", fullLabel: "GÜÇ TAŞI — PHASE 4", color: "#8a3fd8", colorRgb: "138,63,216" },
  { phase: 5, name: "ZAMAN", fullLabel: "ZAMAN TAŞI — PHASE 5", color: "#2fae62", colorRgb: "47,174,98" },
  { phase: 6, name: "RUH", fullLabel: "RUH TAŞI — PHASE 6", color: "#e8763a", colorRgb: "232,118,58" }
];
