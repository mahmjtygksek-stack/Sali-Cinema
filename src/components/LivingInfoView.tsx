import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Media } from "../types";
import { AnimatePresence, motion } from "motion/react";
import { DetailView } from "./DetailView";
import { PlayerSource } from "./EmbyPlayer";
import {
  fetchLivingInfoDetails,
  fetchLivingSeasonEpisodes,
  getCachedLivingInfoDetails,
  getCachedSeasonEpisodes,
  LivingEpisode,
  LivingInfoDetails,
  LivingSimilarItem
} from "../services/livingInfo";
import {
  episodeWatchedKey,
  getEpisodeResumeSnapshot,
  getWatchedSnapshot,
  markEpisodeStarted,
  subscribeEpisodeResume,
  subscribeWatched
} from "../services/watchedStore";

interface LivingInfoViewProps {
  media: Media;
  isWatchlisted: boolean;
  onToggleWatchlist: () => void;
  onClose: () => void;
  /** Film serisi içinden "İzle": bilgi ekranı atlanır, oynatma kabuğu hemen açılır; kabuk kapanınca bilgi ekranı da kapanır. */
  startInPlayback?: boolean;
  onOpenPlayer?: (source: PlayerSource) => void;
  onResolveRealDebrid?: (request: {
    media: Media;
    link: string;
    password?: string;
    token?: string;
    seasonNumber?: number;
    episodeNumber?: number;
  }) => Promise<{ ok: boolean; error?: string }>;
  isExternalPlayerOpen?: boolean;
}

type Chapter = {
  no: string;
  name: string;
  desc: string;
  glow: [number, number, number];
  mid: [number, number, number];
  acc: [number, number, number];
  hue: number;
};

const ACT_LABELS: Array<{ no: string; name: string; desc: string }> = [
  { no: "I. PERDE", name: "AÇILIŞ", desc: "Dünya kuruluyor; her şey sakin görünüyor." },
  { no: "II. PERDE", name: "YÜKSELİŞ", desc: "Dengeler bozuldu; geri dönüş yok." },
  { no: "III. PERDE", name: "DORUK", desc: "Her şey aynı anda patlıyor." },
  { no: "IV. PERDE", name: "FİNAL", desc: "Toz duman dağılıyor; kalan ne varsa o." }
];

type PaletteStop = { glow: [number, number, number]; mid: [number, number, number]; acc: [number, number, number]; hue: number };

const PALETTES: Record<string, PaletteStop[]> = {
  ember: [
    { glow: [255, 122, 40], mid: [122, 44, 12], acc: [255, 154, 60], hue: 24 },
    { glow: [62, 166, 210], mid: [14, 62, 96], acc: [92, 198, 235], hue: 197 },
    { glow: [226, 64, 64], mid: [110, 20, 26], acc: [255, 110, 96], hue: 4 },
    { glow: [255, 198, 98], mid: [150, 98, 34], acc: [255, 212, 124], hue: 44 }
  ],
  scifi: [
    { glow: [64, 140, 255], mid: [18, 44, 110], acc: [110, 170, 255], hue: 218 },
    { glow: [64, 220, 200], mid: [10, 84, 80], acc: [120, 240, 214], hue: 172 },
    { glow: [168, 96, 255], mid: [64, 26, 120], acc: [196, 140, 255], hue: 268 },
    { glow: [235, 235, 255], mid: [90, 100, 150], acc: [220, 226, 255], hue: 228 }
  ],
  dark: [
    { glow: [140, 150, 170], mid: [40, 46, 60], acc: [170, 182, 205], hue: 220 },
    { glow: [96, 60, 160], mid: [40, 20, 70], acc: [150, 110, 220], hue: 265 },
    { glow: [220, 40, 50], mid: [90, 10, 20], acc: [255, 90, 90], hue: 355 },
    { glow: [255, 140, 60], mid: [110, 60, 20], acc: [255, 170, 100], hue: 28 }
  ],
  warm: [
    { glow: [255, 170, 120], mid: [130, 70, 40], acc: [255, 190, 140], hue: 25 },
    { glow: [230, 120, 160], mid: [110, 40, 70], acc: [255, 150, 190], hue: 340 },
    { glow: [180, 80, 220], mid: [80, 30, 110], acc: [210, 130, 255], hue: 280 },
    { glow: [255, 200, 120], mid: [140, 100, 40], acc: [255, 220, 150], hue: 40 }
  ],
  fun: [
    { glow: [255, 200, 60], mid: [140, 100, 20], acc: [255, 215, 90], hue: 45 },
    { glow: [80, 200, 255], mid: [20, 90, 130], acc: [130, 220, 255], hue: 197 },
    { glow: [255, 110, 180], mid: [130, 40, 80], acc: [255, 150, 205], hue: 330 },
    { glow: [130, 230, 140], mid: [40, 110, 60], acc: [170, 255, 180], hue: 130 }
  ]
};

const GENRE_TO_PALETTE: Array<[RegExp, keyof typeof PALETTES]> = [
  [/bilim|kurgu|sci-?fi|science|fantastik|fantasy/i, "scifi"],
  [/korku|gerilim|suç|suc|horror|thriller|crime|gizem|mystery/i, "dark"],
  [/romantik|dram|romance|drama|müzik|muzik|music/i, "warm"],
  [/komedi|animasyon|aile|comedy|animation|family/i, "fun"]
];

function pickChapters(genres: string[]): Chapter[] {
  let paletteKey: keyof typeof PALETTES = "ember";
  outer: for (const genre of genres) {
    for (const [pattern, key] of GENRE_TO_PALETTE) {
      if (pattern.test(genre)) {
        paletteKey = key;
        break outer;
      }
    }
  }
  const stops = PALETTES[paletteKey];
  return ACT_LABELS.map((act, index) => ({ ...act, ...stops[index] }));
}

const AVATAR_CLASSES = ["li-av1", "li-av2", "li-av3", "li-av4", "li-av5", "li-av6"];

const formatRating = (value?: number) => {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return "—";
  return value.toFixed(1);
};

// Oturum boyunca decode edilmiş / başarısız logolar: tekrar açılışta bekletme olmaz
const decodedLogoUrls = new Set<string>();
const failedLogoUrls = new Set<string>();

const similarToMedia = (item: LivingSimilarItem, base: Media): Media => ({
  id: `living-similar-${item.type}-${item.tmdbId}`,
  tmdbId: item.tmdbId,
  title: item.title,
  originalTitle: item.title,
  type: item.type,
  year: item.year,
  genres: [],
  rating: item.rating,
  runtime: item.type === "show" ? "Dizi" : "Film",
  overview: "",
  backdropUrl: item.posterUrl,
  posterUrl: item.posterUrl,
  studio: base.studio,
  cast: [],
  popularityScore: Math.round(item.rating * 10)
});

const titleFontSize = (title: string) => {
  const longest = Math.max(...title.split(/\s+/).map((word) => word.length), 1);
  if (longest <= 8 && title.length <= 18) return "clamp(50px, 7.8vw, 124px)";
  if (longest <= 12 && title.length <= 26) return "clamp(38px, 5.8vw, 94px)";
  if (longest <= 16 && title.length <= 36) return "clamp(30px, 4.4vw, 74px)";
  return "clamp(22px, 3.4vw, 54px)";
};

/* Bölüm Seç ("Ön Gösterim + Nabız") geometrisi: 1600×900 tasarım birimi, --u ile ölçeklenir. */
const EP_STEP = 224;
const EP_TILE = 208;
const EP_CURVE_H = 150;
const EP_BAND_TOP = 50;
const EP_BAND_BOT = 128;
type EpCurvePoint = [number, number];
const pad2 = (value: number) => String(value).padStart(2, "0");
const smoothCurve = (points: EpCurvePoint[]) => points.reduce((path, point, index, all) => {
  if (index === 0) return `M${point[0].toFixed(1)},${point[1].toFixed(1)}`;
  const before = all[index - 2] || all[index - 1];
  const from = all[index - 1];
  const after = all[index + 1] || point;
  const c1x = from[0] + (point[0] - before[0]) / 6;
  const c1y = from[1] + (point[1] - before[1]) / 6;
  const c2x = point[0] - (after[0] - from[0]) / 6;
  const c2y = point[1] - (after[1] - from[1]) / 6;
  return `${path} C${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${point[0].toFixed(1)},${point[1].toFixed(1)}`;
}, "");
/** Puan → dikey konum. Sezonun kendi aralığına göre (farklar görünsün); puansız bölüm ortalamada durur. */
const ratingBand = (episodes: LivingEpisode[], top: number, bottom: number) => {
  const rated = episodes.map((episode) => episode.rating).filter((rating) => rating > 0);
  if (rated.length === 0) return () => (top + bottom) / 2;
  const lo = Math.min(...rated) - 0.25;
  const hi = Math.max(...rated) + 0.1;
  const avg = rated.reduce((sum, rating) => sum + rating, 0) / rated.length;
  return (rating: number) => bottom - (((rating > 0 ? rating : avg) - lo) / (hi - lo)) * (bottom - top);
};
const longEpDate = (iso: string) => {
  if (!iso) return "";
  const date = new Date(`${iso.slice(0, 10)}T12:00:00`);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric" });
};

const LIVING_INFO_CSS = `
.living-info{position:fixed;inset:0;z-index:999;overflow-y:auto;overflow-x:hidden;background:var(--li-bg);color:var(--li-ink);font-family:inherit;-webkit-font-smoothing:antialiased;scrollbar-width:none}
/* Seri içinden doğrudan oynatma: bilgi sahnesi hiç çizilmez, arkada seri ekranı görünür; yalnız oynatma kabuğu kalır. */
.living-info.li-direct{background:transparent;overflow:hidden;pointer-events:none}
.living-info.li-direct>:not(.sali-detail-kinetic){display:none !important}
.living-info.li-direct>.sali-detail-kinetic{pointer-events:auto}
.living-info.li-direct [data-sali-rd-modal="true"]{background:rgba(6,3,5,.42);-webkit-backdrop-filter:blur(3px);backdrop-filter:blur(3px)}
.living-info.li-direct [data-sali-rd-search-overlay="true"]{background:rgba(6,3,5,.3);-webkit-backdrop-filter:blur(2px);backdrop-filter:blur(2px)}
.living-info::-webkit-scrollbar{display:none}
.living-info ::selection{background:rgba(var(--li-accentRGB),.35)}
@media (hover:hover) and (pointer:fine){.living-info,.living-info a,.living-info button,.living-info [data-hover]{cursor:none}}
/* Sıfırlama SADECE info ekranının kendi öğeleri için: kabuk (DetailView /
   Kaynak Merkezi) alt-ağacı muaf — bu katmansız kural Tailwind'in
   @layer'daki margin/padding sınıflarını orada eziyordu ("basık" görünümün
   köküydü). */
.living-info *:not([data-sali-detail-screen], [data-sali-detail-screen] *){margin:0;padding:0;box-sizing:border-box}
.living-info button{font-family:inherit;background:none;border:none;color:inherit}
.living-info button:focus-visible,.living-info [tabindex]:focus-visible{outline:2px solid var(--li-accent);outline-offset:3px}

.living-info .li-stage{position:fixed;inset:-6%;z-index:0;will-change:transform;pointer-events:none}
.living-info .li-sky{position:absolute;inset:0;background:radial-gradient(56% 64% at 72% 12%,rgba(var(--li-glow),.30),transparent 62%),radial-gradient(44% 52% at 12% 88%,rgba(var(--li-mid),.34),transparent 64%),radial-gradient(120% 90% at 50% 118%,rgba(var(--li-mid),.5),transparent 60%),linear-gradient(196deg,#0d0906 0%,var(--li-bg) 55%,#020101 100%)}
.living-info .li-backdrop{position:absolute;inset:0;background-size:cover;background-position:center 22%;opacity:.16;filter:saturate(.85) brightness(.8)}
.living-info .li-backdrop--fade{animation:li-bd-in .7s ease both}
@keyframes li-bd-in{from{opacity:0}to{opacity:.16}}
.living-info .li-horizon{position:absolute;left:0;right:0;top:62%;height:1px;background:linear-gradient(90deg,transparent,rgba(var(--li-accentRGB),.35),transparent);filter:blur(.4px)}
.living-info .li-dust{position:absolute;inset:0;width:100%;height:100%}
.living-info .li-grain{position:fixed;inset:0;z-index:3;pointer-events:none;opacity:.07;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='260' height='260'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='0.55'/%3E%3C/svg%3E")}
.living-info .li-vignette{position:fixed;inset:0;z-index:2;pointer-events:none;background:linear-gradient(180deg,rgba(4,3,2,.7) 0%,transparent 18%,transparent 55%,rgba(4,3,2,.9) 100%),radial-gradient(130% 110% at 50% 40%,transparent 50%,rgba(4,3,2,.8) 100%)}

.living-info .li-cursor-dot,.living-info .li-cursor-ring{position:fixed;top:0;left:0;z-index:60;pointer-events:none;border-radius:50%;display:none}
@media (hover:hover) and (pointer:fine){.living-info .li-cursor-dot,.living-info .li-cursor-ring{display:block}}
.living-info .li-cursor-dot{width:6px;height:6px;background:var(--li-accent);transform:translate(-50%,-50%)}
.living-info .li-cursor-ring{width:34px;height:34px;border:1px solid rgba(246,239,226,.4);transform:translate(-50%,-50%);transition:width .25s,height .25s,border-color .25s}
.living-info .li-cursor-ring.li-hot{width:56px;height:56px;border-color:rgba(var(--li-accentRGB),.9)}

.living-info .li-hero{position:relative;z-index:4;display:grid;grid-template-columns:minmax(0,1.05fr) minmax(0,1fr);align-items:start;gap:28px clamp(40px,4vw,72px);height:auto;min-height:540px;padding:26px clamp(22px,4.5vw,64px) 40px}
.living-info .li-side{position:relative;min-width:0;width:100%;z-index:5}
.living-info .li-topbar{grid-column:1/-1;display:flex;align-items:center;flex-wrap:wrap;gap:10px;min-width:0}
.living-info .li-badge{font-size:10.5px;font-weight:700;letter-spacing:.18em;padding:8px 14px;border-radius:9px;border:1px solid var(--li-line);color:var(--li-muted);background:rgba(18,12,8,.55);white-space:nowrap}
.living-info .li-badge--solid{background:var(--li-ink);color:#0d0805;border-color:transparent}
.living-info .li-badge--live{color:var(--li-accent);border-color:rgba(var(--li-accentRGB),.4);background:rgba(var(--li-accentRGB),.07);transition:color .2s,border-color .2s}
.living-info .li-cluster{margin-left:auto;display:flex;align-items:center;gap:10px}
.living-info .li-rbadge{display:inline-flex;align-items:center;gap:7px;padding:8px 13px;border-radius:9px;border:1px solid var(--li-line);background:rgba(18,12,8,.55);color:var(--li-faint);font-size:10px;font-weight:800;letter-spacing:.18em;white-space:nowrap}
.living-info .li-rbadge b{color:var(--li-ink);font-size:11.5px;letter-spacing:.04em}
.living-info .li-close{width:44px;height:44px;border-radius:50%;display:grid;place-items:center;border:1px solid var(--li-line);background:rgba(246,239,226,.05);color:var(--li-muted);transition:.22s}
.living-info .li-close:hover{background:rgba(246,239,226,.12);color:var(--li-ink);transform:rotate(90deg)}

.living-info .li-lead{min-width:0;max-width:100%}
.living-info .li-meta{display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px;font-size:12.5px;font-weight:700;letter-spacing:.16em;color:var(--li-muted);text-transform:uppercase;animation:li-fadeup .46s .06s both}
.living-info .li-dot{width:3px;height:3px;border-radius:50%;background:var(--li-faint)}
.living-info .li-age{border:1px solid var(--li-line);border-radius:6px;padding:2px 8px;font-size:11px}
.living-info .li-gsep{color:rgba(var(--li-accentRGB),.8);transition:color .2s}
.living-info .li-title{margin:22px 0 4px;text-transform:uppercase;user-select:none;font-weight:900;line-height:.9;letter-spacing:-.04em;color:var(--li-ink);will-change:text-shadow}
.living-info .li-title--hold{visibility:hidden}
.living-info .li-title .li-w{display:inline-block;white-space:nowrap;margin-right:.22em}
.living-info .li-title .li-l{display:inline-block;transform:translateY(0);transition:transform .3s cubic-bezier(.2,.8,.2,1);animation:li-rise .56s cubic-bezier(.2,.8,.2,1) both}
.living-info .li-title .li-l:hover{transform:translateY(-7px)}
/* blur() kaldırıldı: harf başına filter animasyonu boyama maliyeti yaratıyordu */
@keyframes li-rise{from{opacity:0;transform:translateY(34px)}to{opacity:1;transform:translateY(0)}}
.living-info .li-titlelogo{display:block;max-width:min(560px,86%);max-height:clamp(84px,16vh,150px);margin:24px 0 4px;object-fit:contain;object-position:left center;filter:drop-shadow(0 18px 40px rgba(0,0,0,.6));animation:li-fadeup .56s .18s both}
.living-info .li-tagline{margin-top:12px;font-size:13.5px;font-style:italic;letter-spacing:.02em;color:rgba(var(--li-accentRGB),.88);transition:color .2s;animation:li-fadeup .46s .31s both}
.living-info .li-desc{margin-top:16px;max-width:46ch;font-size:14.5px;line-height:1.7;color:rgba(246,239,226,.72);animation:li-fadeup .46s .36s both;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
@keyframes li-fadeup{from{opacity:0;transform:translateY(18px)}to{opacity:1;transform:none}}
.living-info .li-actions{display:flex;align-items:center;gap:14px;margin-top:24px;flex-wrap:wrap;animation:li-fadeup .46s .42s both}
/* box-shadow geçiş listesinde YOK: durum değişimi tek seferlik boyamadır,
   kare kare shadow interpolasyonu ana iş parçacığını yiyordu */
.living-info .li-btn{display:inline-flex;align-items:center;gap:12px;height:54px;padding:0 30px;border-radius:16px;font-size:13px;font-weight:800;letter-spacing:.16em;transition:background .2s,border-color .2s;will-change:transform}
.living-info .li-btn-play{color:#160b03;position:relative;overflow:hidden;background:linear-gradient(135deg,rgba(var(--li-accentRGB),1),rgba(var(--li-glow),1));box-shadow:0 14px 44px rgba(var(--li-accentRGB),.35),inset 0 1px 0 rgba(255,255,255,.5)}
.living-info .li-btn-play::after{content:"";position:absolute;top:0;bottom:0;width:40%;left:-60%;background:linear-gradient(105deg,transparent,rgba(255,255,255,.55),transparent);animation:li-shine 3.4s ease-in-out infinite 1.6s}
@keyframes li-shine{0%,55%{left:-60%}75%,100%{left:130%}}
.living-info .li-btn-ghost{color:var(--li-ink);border:1px solid var(--li-line);background:rgba(246,239,226,.08)}
.living-info .li-btn-ghost:hover{background:rgba(246,239,226,.12)}
.living-info .li-btn[data-li-active="true"]{box-shadow:0 0 0 2.5px var(--li-accent),0 14px 44px rgba(var(--li-accentRGB),.4)}

.living-info .li-constellation{position:relative;width:100%;animation:li-fadeup 1.2s 1.15s both}
.living-info .li-chead{display:flex;align-items:center;gap:13px;margin-bottom:6px}
.living-info .li-chead>svg{color:var(--li-accent);flex:0 0 auto;transition:color .2s}
.living-info .li-chead h2{font-size:12px;font-weight:800;letter-spacing:.3em}
.living-info .li-chead .li-csub{margin-top:4px;font-size:10.5px;color:var(--li-faint);letter-spacing:.05em}
.living-info .li-chead .li-ccount{margin-left:auto;font-size:10px;font-weight:700;letter-spacing:.16em;color:var(--li-faint);border:1px solid var(--li-line);border-radius:99px;padding:6px 12px;white-space:nowrap}
.living-info .li-ensemble{position:relative;padding-top:8px}
.living-info .li-bav{position:relative;width:46px;height:46px;margin:0 auto;border-radius:50%;display:grid;place-items:center;font-size:12px;font-weight:800;color:#1a1008;overflow:hidden;background-size:cover;background-position:50% 18%;box-shadow:0 0 0 2px rgba(6,4,3,.95),0 0 0 3px rgba(var(--li-accentRGB),.5),0 8px 20px rgba(0,0,0,.45);transition:transform .22s}
.living-info .li-castdetail{flex-basis:100%;min-width:0;min-height:56px;padding:8px 12px;border-radius:10px;font-size:11px;line-height:1.5;background:rgba(14,9,6,.72);border:1px solid rgba(var(--li-accentRGB),.2)}
.living-info .li-castdetail:empty{visibility:hidden}
.living-info .li-castdetail b,.living-info .li-castdetail span{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.living-info .li-castdetail span{color:var(--li-accent)}
.living-info .li-medrow{position:relative;display:flex;flex-wrap:wrap;align-items:flex-start;gap:20px 15px;margin-top:16px;z-index:2}
.living-info .li-leadm{position:relative;flex:0 0 auto;width:92px;text-align:center;animation:li-rise .56s cubic-bezier(.2,.8,.2,1) both;animation-delay:calc(.26s + var(--i)*70ms)}
.living-info .li-lav{position:relative;width:74px;height:74px;margin:0 auto;border-radius:50%;display:grid;place-items:center;font-size:19px;font-weight:800;color:#1a1008;overflow:hidden;background-size:cover;background-position:50% 18%;box-shadow:0 0 0 2px rgba(6,4,3,.95),0 0 0 3.5px rgba(var(--li-accentRGB),.8),0 0 26px rgba(var(--li-accentRGB),.35),0 12px 28px rgba(0,0,0,.5);transition:transform .25s}
.living-info .li-leadm.li-first .li-lav{width:82px;height:82px;font-size:21px}
.living-info .li-lav::before{content:"";position:absolute;inset:-9px;border-radius:50%;border:1px solid rgba(var(--li-accentRGB),.45);opacity:0;animation:li-pulse 2.8s ease-out infinite}
@keyframes li-pulse{0%{transform:scale(.55);opacity:.8}70%,100%{transform:scale(1.35);opacity:0}}
.living-info .li-lnm{margin-top:9px;font-size:10.5px;font-weight:800;letter-spacing:.1em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-transform:uppercase}
.living-info .li-lrl{margin-top:3px;font-size:10.5px;font-style:italic;color:var(--li-accent);transition:color .2s;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.living-info .li-leadm:hover .li-lav,.living-info .li-leadm:focus-visible .li-lav{transform:translateY(-6px) scale(1.05)}
.living-info .li-btag{position:absolute;top:-11px;left:50%;transform:translateX(-50%);font-size:8.5px;font-weight:800;letter-spacing:.18em;padding:3px 10px;border-radius:99px;background:var(--li-accent);color:#1a1008;transition:background .2s;white-space:nowrap;z-index:3}
.living-info .li-morechip .li-lav{background:rgba(246,239,226,.06);color:var(--li-muted);font-size:15px;border:1.5px dashed rgba(var(--li-accentRGB),.55);box-shadow:0 8px 20px rgba(0,0,0,.4)}
.living-info .li-morechip .li-lav::before{display:none}
.living-info .li-castmore{display:none;flex-wrap:wrap;gap:18px 14px;margin-top:24px}
.living-info .li-castmore.is-open{display:flex;animation:li-fadeup .4s both}
.living-info .li-emem{position:relative;width:62px;text-align:center}
.living-info .li-emem:hover .li-bav,.living-info .li-emem:focus-visible .li-bav{transform:translateY(-4px) scale(1.1)}
.living-info .li-enm{margin-top:6px;font-size:8.5px;font-weight:800;letter-spacing:.07em;color:var(--li-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-transform:uppercase}
.living-info .li-av1{background-image:linear-gradient(140deg,#ecd9ba,#a9865a)}
.living-info .li-av2{background-image:linear-gradient(140deg,#dde1e6,#8d97a3)}
.living-info .li-av3{background-image:linear-gradient(140deg,#ecccc2,#aa7a68)}
.living-info .li-av4{background-image:linear-gradient(140deg,#ccd4dc,#73808c)}
.living-info .li-av5{background-image:linear-gradient(140deg,#e6d2c2,#987a5e)}
.living-info .li-av6{background-image:linear-gradient(140deg,#d2dcd6,#7e9488)}

.living-info .li-journey{position:relative;width:100%;margin-top:30px;z-index:6;animation:li-fadeup 1.2s 1.3s both}
.living-info .li-jhead{display:flex;align-items:baseline;gap:16px;margin-bottom:16px}
.living-info .li-jhead .li-tag{font-size:9.5px;font-weight:800;letter-spacing:.34em;color:var(--li-faint)}
.living-info .li-jhead .li-no{font-size:12px;font-weight:800;letter-spacing:.2em;color:var(--li-accent);transition:color .2s}
.living-info .li-jhead .li-cname{font-size:13px;font-weight:800;letter-spacing:.26em}
.living-info .li-jhead .li-cdesc{margin-left:auto;font-size:11.5px;color:var(--li-muted);font-style:italic;letter-spacing:.04em}
.living-info .li-jinfo{transition:opacity .2s}
.living-info .li-jinfo.li-swap,.living-info .li-cdesc.li-swap{opacity:0}
/* Segmentli perde çubuğu: dolgu scaleX ile (compositor) — width animasyonu yok */
.living-info .li-jtrack{position:relative;display:flex;align-items:center;gap:6px;height:34px;touch-action:none;cursor:pointer}
.living-info .li-jseg{position:relative;flex:1;height:5px;border-radius:99px;background:rgba(246,239,226,.12);overflow:hidden}
.living-info .li-jseg i{position:absolute;inset:0;border-radius:99px;background:linear-gradient(90deg,rgba(var(--li-accentRGB),.3),var(--li-accent));box-shadow:0 0 14px rgba(var(--li-accentRGB),.55);transform:scaleX(0);transform-origin:0 50%;will-change:transform}
.living-info .li-jnote{margin-top:12px;font-size:9.5px;letter-spacing:.26em;color:var(--li-faint);font-weight:700;text-align:center}
.living-info .li-exit-hint{position:fixed;left:clamp(22px,4.5vw,64px);bottom:16px;font-size:9.5px;font-weight:700;letter-spacing:.26em;color:var(--li-faint);z-index:5;pointer-events:none}

.living-info .li-similar{position:relative;z-index:4;clear:both;padding:30px clamp(22px,4.5vw,64px) 90px;background:linear-gradient(180deg,transparent 0%,rgba(3,2,1,.82) 26%,rgba(3,2,1,.94) 100%);animation:li-fadeup .46s .5s both}
.living-info .li-rhead{display:flex;flex-wrap:wrap;align-items:baseline;gap:10px 16px;max-width:1500px;margin:0 auto 16px}
.living-info .li-rhead h2{font-size:12px;font-weight:800;letter-spacing:.32em;color:var(--li-muted)}
.living-info .li-rhead .li-sub{flex:1 1 180px;min-width:0;font-size:11px;line-height:1.6;color:var(--li-faint);letter-spacing:.06em}
.living-info .li-rhead .li-cnt{margin-left:auto;font-size:10px;font-weight:700;letter-spacing:.16em;color:var(--li-faint);border:1px solid var(--li-line);border-radius:99px;padding:6px 12px;white-space:nowrap}
.living-info .li-deck{display:grid;grid-auto-flow:column;grid-auto-columns:148px;gap:18px;overflow-x:auto;padding:18px 4px 10px;scrollbar-width:none;max-width:1500px;margin:0 auto}
.living-info .li-deck::-webkit-scrollbar{display:none}
.living-info .li-tcard{perspective:700px}
/* box-shadow geçişi yok: aktif kart halkası tek seferlik stil değişimi */
.living-info .li-tin{position:relative;aspect-ratio:2/3;border-radius:16px;overflow:hidden;transform-style:preserve-3d;transition:transform .4s cubic-bezier(.2,.8,.2,1);box-shadow:inset 0 0 0 1px rgba(255,255,255,.07);background:linear-gradient(165deg,#241a12,#0d0805)}
.living-info .li-tcard:hover .li-tin{box-shadow:0 26px 50px rgba(0,0,0,.55),inset 0 0 0 1px rgba(var(--li-accentRGB),.6)}
/* Klavye odağı NET görünür: parlak halka (önceden boyalı, yalnız opaklık) +
   kompozitörde kalkma + başlık vurgusu — "geçiş belli olmuyor" şikayetinin çözümü */
.living-info .li-ring{position:absolute;inset:0;z-index:3;border-radius:16px;border:2.5px solid var(--li-accent);box-shadow:inset 0 0 0 1.5px rgba(6,4,2,.6),inset 0 0 30px rgba(var(--li-accentRGB),.30);opacity:0;transition:opacity .18s;pointer-events:none;will-change:opacity}
.living-info .li-tcard[data-li-active="true"] .li-ring{opacity:1}
.living-info .li-tcard[data-li-active="true"] .li-tin{transform:translateY(-8px) scale(1.05);box-shadow:0 30px 56px rgba(0,0,0,.6)}
.living-info .li-tcard[data-li-active="true"] .li-tmeta b{color:var(--li-accent)}
.living-info .li-tin img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.living-info .li-tin::before{content:"";position:absolute;inset:0;z-index:1;background:linear-gradient(180deg,transparent 45%,rgba(0,0,0,.6))}
.living-info .li-glare{position:absolute;inset:-40%;z-index:2;pointer-events:none;opacity:0;transition:opacity .3s;background:radial-gradient(38% 32% at var(--li-gx,50%) var(--li-gy,50%),rgba(255,255,255,.35),transparent 65%)}
.living-info .li-tcard:hover .li-glare{opacity:1}
.living-info .li-tmeta{margin-top:12px}
.living-info .li-tmeta b{display:block;font-size:13.5px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.living-info .li-tmeta span{display:block;margin-top:4px;font-size:12px;color:var(--li-faint)}
.living-info .li-prate{position:absolute;right:8px;bottom:8px;z-index:2;padding:4px 8px;border-radius:7px;background:rgba(6,4,2,.84);color:var(--li-ink);font-size:10.5px;font-weight:800;letter-spacing:.04em}
.living-info .li-ordchip{position:absolute;left:8px;top:8px;z-index:2;padding:4px 9px;border-radius:7px;background:rgba(6,4,2,.8);color:var(--li-muted);font-size:9px;font-weight:800;letter-spacing:.14em}
.living-info .li-ordchip--next{background:var(--li-accent);color:#160b03}
.living-info .li-donechip{position:absolute;right:8px;top:8px;z-index:2;padding:4px 8px;border-radius:7px;background:rgba(47,174,98,.92);color:#06130b;font-size:8.5px;font-weight:800;letter-spacing:.1em}
/* Alt pay + üst katman: kart başlıkları hiçbir koşulda sonraki bölümün
   başlığıyla çakışamaz (bindirme şikayetine yapısal emniyet). */
.living-info .li-seq{padding-bottom:34px;z-index:5;background:linear-gradient(180deg,transparent 0%,rgba(3,2,1,.7) 60%);animation-delay:.44s}
.living-info .li-seq .li-deck{grid-auto-columns:158px}
.living-info .li-related{position:relative;z-index:4;display:grid;grid-template-columns:minmax(0,1fr);gap:36px;padding:30px clamp(22px,4.5vw,64px) 72px;background:linear-gradient(180deg,transparent,rgba(3,2,1,.9))}
.living-info .li-related>.li-similar{min-width:0;padding:0;background:none}
.living-info .li-related .li-deck{position:relative;width:100%;min-width:0}
@media (min-width:1200px){
  .living-info .li-related--split{grid-template-columns:minmax(0,1fr) minmax(0,1.2fr);column-gap:clamp(32px,4vw,64px)}
  .living-info .li-related--split .li-rhead{display:grid;grid-template-columns:minmax(0,1fr) auto;align-content:start;align-items:center;gap:8px 16px;min-height:62px}
  .living-info .li-related--split .li-rhead h2{min-width:0;line-height:1.5;overflow-wrap:anywhere}
  .living-info .li-related--split .li-rhead .li-cnt{grid-column:2;grid-row:1}
  .living-info .li-related--split .li-rhead .li-sub{grid-column:1/-1;grid-row:2;overflow-wrap:anywhere}
  .living-info .li-related--split .li-deck{grid-auto-columns:clamp(128px,9.3vw,158px)}
}

@media (max-width:1100px){
  .living-info .li-side{max-width:100%;margin-top:12px}
  .living-info .li-hero{grid-template-columns:minmax(0,1fr);min-height:0}
}
@media (max-width:640px){
  .living-info .li-cluster .li-rbadge{display:none}
  .living-info .li-desc{max-width:100%}
  .living-info .li-jhead .li-cdesc{display:none}
  .living-info .li-exit-hint{display:none}
  .living-info .li-bav{width:34px;height:34px;font-size:10px}
  .living-info .li-lav{width:56px;height:56px;font-size:16px}
  .living-info .li-leadm{width:72px}
  .living-info .li-leadm.li-first .li-lav{width:62px;height:62px;font-size:18px}
  .living-info .li-lnm{font-size:9px;letter-spacing:.08em}
}
/* ---- Bölüm Seç paneli (dizi) — sinematik iki sütun ---- */
.living-info .li-epshell{position:fixed;inset:0;z-index:55;overflow:hidden;background:#050504;color:#f6efe2;--u:1px}
.living-info .li-ep-bg{position:absolute;inset:0;pointer-events:none}
.living-info .li-ep-bg img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}
.living-info .li-ep-bg img.is-cur{animation:li-epbg .5s ease both}
.living-info .li-ep-shade{position:absolute;inset:0;pointer-events:none;background:linear-gradient(90deg,rgba(5,5,4,.94) 0%,rgba(5,5,4,.76) 34%,rgba(5,5,4,.1) 70%),linear-gradient(0deg,rgba(5,5,4,.99) 0%,rgba(5,5,4,.82) 30%,rgba(5,5,4,.2) 52%,transparent 64%),linear-gradient(180deg,rgba(5,5,4,.72),transparent 22%)}
.living-info .li-ep-head{position:absolute;left:calc(var(--u)*64);right:calc(var(--u)*64);top:calc(var(--u)*34);display:flex;align-items:center;justify-content:space-between;gap:calc(var(--u)*32)}
.living-info .li-ep-brand{display:flex;align-items:center;gap:calc(var(--u)*18);flex:none;padding:0;border:0;background:none;color:inherit;text-align:left}
.living-info .li-ep-back{flex:none;display:grid;place-items:center;width:calc(var(--u)*44);height:calc(var(--u)*44);border-radius:50%;border:1px solid rgba(246,239,226,.22);background:rgba(8,8,6,.55);font-size:calc(var(--u)*20);line-height:1;transition:border-color .18s,background-color .18s}
.living-info .li-ep-brand:hover .li-ep-back{border-color:rgba(var(--li-accentRGB),0.8);background:rgba(var(--li-accentRGB),0.16)}
.living-info .li-ep-logo{height:calc(var(--u)*58);width:auto;max-width:calc(var(--u)*300);object-fit:contain;object-position:left center}
.living-info .li-ep-name{font-size:calc(var(--u)*28);font-weight:800;letter-spacing:-.01em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:calc(var(--u)*420)}
.living-info .li-ep-seas{display:flex;align-items:center;gap:calc(var(--u)*6);min-width:0;flex:0 1 auto;margin-left:auto;overflow-x:auto;scrollbar-width:none;padding:calc(var(--u)*4)}
.living-info .li-ep-seas::-webkit-scrollbar{display:none}
.living-info .li-ep-seashead{flex:none;margin-right:calc(var(--u)*4);font-size:calc(var(--u)*11);font-weight:800;letter-spacing:.32em;color:rgba(246,239,226,.42);writing-mode:vertical-rl;transform:rotate(180deg)}
.living-info .li-ep-sealoading{font-size:calc(var(--u)*12);font-weight:800;letter-spacing:.22em;color:rgba(246,239,226,.5)}
.living-info .li-ep-sea{flex:none;display:grid;grid-template-columns:calc(var(--u)*50) calc(var(--u)*128);grid-template-rows:auto auto auto;gap:calc(var(--u)*5) calc(var(--u)*12);align-items:center;padding:calc(var(--u)*8) calc(var(--u)*12) calc(var(--u)*8) calc(var(--u)*8);border-radius:calc(var(--u)*14);border:1px solid transparent;background:none;color:rgba(246,239,226,.42);text-align:left;transition:border-color .2s,background-color .2s,color .2s}
.living-info .li-ep-ring{grid-row:1/4;grid-column:1;width:calc(var(--u)*50);height:calc(var(--u)*50);transform:rotate(-90deg)}
.living-info .li-ep-ring circle{fill:none;stroke-width:3}
.living-info .li-ep-ring .bgc{stroke:rgba(246,239,226,.14)}
.living-info .li-ep-ring .fgc{stroke:rgba(246,239,226,.45);stroke-linecap:round}
.living-info .li-ep-seanum{grid-row:1/4;grid-column:1;display:grid;place-items:center;width:calc(var(--u)*50);height:calc(var(--u)*50);font:900 calc(var(--u)*27)/1 "Big Shoulders Display","Outfit",Impact,sans-serif}
.living-info .li-ep-sealab{grid-column:2;grid-row:1;font-size:calc(var(--u)*14);font-weight:800;line-height:1;letter-spacing:.18em;white-space:nowrap;color:rgba(246,239,226,.72)}
.living-info .li-ep-seasp{grid-column:2;grid-row:2;width:calc(var(--u)*128);height:calc(var(--u)*18);overflow:visible}
.living-info .li-ep-seasp path{fill:none;stroke:rgba(246,239,226,.45);stroke-width:1.8}
.living-info .li-ep-seasub{grid-column:2;grid-row:3;display:flex;justify-content:space-between;gap:calc(var(--u)*8);font:600 calc(var(--u)*10.5)/1 "JetBrains Mono",ui-monospace,Consolas,monospace;white-space:nowrap}
.living-info .li-ep-sea.is-on{color:#fff;border-color:rgba(var(--li-accentRGB),0.45);background:rgba(8,8,6,.58)}
.living-info .li-ep-sea.is-on .fgc{stroke:rgba(var(--li-accentRGB),1)}
.living-info .li-ep-sea.is-on .bgc{stroke:rgba(var(--li-accentRGB),0.22)}
.living-info .li-ep-sea.is-on .li-ep-sealab{color:rgba(var(--li-accentRGB),1)}
.living-info .li-ep-sea.is-on .li-ep-seasp path{stroke:rgba(var(--li-accentRGB),1)}
.living-info .li-ep-sea:hover:not(.is-on){color:rgba(246,239,226,.75)}
.living-info .li-ep-info{position:absolute;left:calc(var(--u)*64);bottom:calc(var(--u)*330);width:min(calc(var(--u)*980),calc(100% - calc(var(--u)*128)));display:flex;gap:calc(var(--u)*30);align-items:flex-end}
.living-info .li-ep-num{flex:none;min-width:calc(var(--u)*250);font:900 calc(var(--u)*250)/.74 "Big Shoulders Display","Outfit",Impact,sans-serif;letter-spacing:-.02em;color:transparent;-webkit-text-stroke:calc(var(--u)*2) rgba(var(--li-accentRGB),0.85);font-variant-numeric:tabular-nums}
.living-info .li-ep-txt{display:flex;flex-direction:column;gap:calc(var(--u)*12);min-width:0;padding-bottom:calc(var(--u)*4)}
.living-info .li-ep-code{display:flex;align-items:center;gap:calc(var(--u)*12);font-size:calc(var(--u)*12);font-weight:800;line-height:1;letter-spacing:.3em;color:rgba(var(--li-accentRGB),1)}
.living-info .li-ep-chip{display:inline-flex;align-items:center;height:calc(var(--u)*24);padding:0 calc(var(--u)*10);border-radius:calc(var(--u)*6);font-size:calc(var(--u)*11);font-weight:800;letter-spacing:.16em}
.living-info .li-ep-chip.is-next{background:rgba(var(--li-accentRGB),0.16);color:rgba(var(--li-accentRGB),1);border:1px solid rgba(var(--li-accentRGB),0.5)}
.living-info .li-ep-chip.is-done{background:rgba(52,199,130,.14);color:#5fe0a2;border:1px solid rgba(95,224,162,.45)}
.living-info .li-ep-chip.is-soon{background:rgba(246,239,226,.07);color:rgba(246,239,226,.66);border:1px solid rgba(246,239,226,.16)}
.living-info .li-ep-title{margin:0;font-size:calc(var(--u)*54);line-height:1.02;font-weight:800;letter-spacing:-.02em;text-wrap:balance;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;padding-bottom:.06em}
.living-info .li-ep-meta{display:flex;flex-wrap:wrap;gap:calc(var(--u)*18);font:600 calc(var(--u)*15)/1 "JetBrains Mono",ui-monospace,Consolas,monospace;color:rgba(246,239,226,.66)}
.living-info .li-ep-star{color:#eec06a}
.living-info .li-ep-ov{margin:0;max-width:calc(var(--u)*620);font-size:calc(var(--u)*17);line-height:1.55;color:rgba(246,239,226,.78);display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.living-info .li-ep-play{align-self:flex-start;display:inline-flex;align-items:center;gap:calc(var(--u)*10);height:calc(var(--u)*52);padding:0 calc(var(--u)*26);border:0;border-radius:calc(var(--u)*12);background:rgba(var(--li-accentRGB),1);color:#0b0a08;font-size:calc(var(--u)*16);font-weight:700;transition:transform .18s}
.living-info .li-ep-play svg{width:calc(var(--u)*16);height:calc(var(--u)*16)}
.living-info .li-ep-play:hover:not(:disabled){transform:translateY(-1px)}
.living-info .li-ep-play:disabled{background:rgba(246,239,226,.1);color:rgba(246,239,226,.5)}
.living-info .li-ep-rail{position:absolute;left:0;right:0;bottom:calc(var(--u)*36);height:calc(var(--u)*286);overflow:hidden}
.living-info .li-ep-track{position:absolute;left:calc(var(--u)*64);top:0;height:100%;transition:transform .45s cubic-bezier(.2,.8,.2,1),opacity .18s;will-change:transform}
.living-info .li-epshell.is-switching .li-ep-track{opacity:.55;pointer-events:none}
.living-info .li-ep-curve{position:absolute;left:0;top:0;overflow:visible}
.living-info .li-ep-curve text{font-family:"JetBrains Mono",ui-monospace,Consolas,monospace}
.living-info .li-ep-curve g{cursor:pointer}
.living-info .li-ep-pulse{transform-box:fill-box;transform-origin:center;animation:li-eppulse2 1.4s ease-out infinite}
.living-info .li-ep-pulse{fill:none;stroke:rgba(var(--li-accentRGB),1);stroke-width:2}
.living-info .li-ep-cglow{fill:none;stroke:rgba(var(--li-accentRGB),0.16);stroke-width:12;stroke-linecap:round}
.living-info .li-ep-clit{fill:none;stroke:rgba(var(--li-accentRGB),1);stroke-width:3.5}
.living-info .li-ep-pt{fill:#0a0a08;stroke:rgba(246,239,226,.7);stroke-width:2.5;transition:r .2s}
.living-info .li-ep-pt.is-w{fill:rgba(var(--li-accentRGB),1);stroke:rgba(var(--li-accentRGB),1)}
.living-info .li-ep-pt.is-n{stroke:rgba(var(--li-accentRGB),1)}
.living-info .li-ep-tiles{position:absolute;left:0;top:calc(var(--u)*150);display:flex;gap:calc(var(--u)*16)}
.living-info .li-ep-tile{position:relative;flex:none;width:calc(var(--u)*208);height:calc(var(--u)*117);padding:0;border:0;border-radius:calc(var(--u)*12);overflow:hidden;background:rgba(246,239,226,.06);opacity:.72;transform-origin:50% 100%;transition:transform .3s cubic-bezier(.2,.8,.2,1),opacity .3s}
.living-info .li-ep-tile img{width:100%;height:100%;object-fit:cover;display:block}
.living-info .li-ep-tile::after{content:"";position:absolute;inset:0;border-radius:inherit;box-shadow:inset 0 0 0 1px rgba(246,239,226,.12);pointer-events:none}
.living-info .li-ep-tile.is-watched{opacity:.5}
.living-info .li-ep-tile.is-focus{opacity:1;transform:scale(1.16)}
.living-info .li-ep-tile.is-focus::after{box-shadow:inset 0 0 0 calc(var(--u)*3) rgba(var(--li-accentRGB),1)}
.living-info .li-ep-tile.is-upcoming img{opacity:.45}
.living-info .li-ep-tno{position:absolute;left:calc(var(--u)*10);bottom:calc(var(--u)*9);font:900 calc(var(--u)*34)/.8 "Big Shoulders Display","Outfit",Impact,sans-serif;color:#fff;text-shadow:0 2px 10px rgba(0,0,0,.8)}
.living-info .li-ep-tile.is-blank .li-ep-tno{left:50%;bottom:50%;transform:translate(-50%,50%);color:rgba(246,239,226,.42);text-shadow:none}
.living-info .li-ep-tck{position:absolute;right:calc(var(--u)*8);top:calc(var(--u)*8);width:calc(var(--u)*22);height:calc(var(--u)*22);border-radius:50%;display:grid;place-items:center;background:rgba(10,9,7,.8);color:#5fe0a2;font-size:calc(var(--u)*13);font-weight:900}
.living-info .li-ep-tsoon{position:absolute;right:calc(var(--u)*8);top:calc(var(--u)*8);padding:calc(var(--u)*4) calc(var(--u)*7);border-radius:calc(var(--u)*5);background:rgba(10,9,7,.82);font-size:calc(var(--u)*9.5);font-weight:800;letter-spacing:.16em;color:rgba(246,239,226,.78)}
.living-info .li-ep-tbar{position:absolute;left:0;right:0;bottom:0;height:calc(var(--u)*4);background:#5fe0a2}
.living-info .li-ep-tile--ghost{background:rgba(246,239,226,.06);animation:li-eppulse 1.2s ease-in-out infinite}
.living-info .li-ep-empty{position:absolute;left:calc(var(--u)*64);top:calc(var(--u)*150);height:calc(var(--u)*117);display:flex;align-items:center;font-size:calc(var(--u)*13);font-weight:800;letter-spacing:.22em;color:rgba(246,239,226,.45)}
.living-info .li-ep-switch{position:absolute;left:calc(var(--u)*64);bottom:calc(var(--u)*330);display:none}
.living-info .li-ep-sum{position:absolute;left:calc(var(--u)*64);bottom:calc(var(--u)*14);display:flex;gap:calc(var(--u)*22);font:600 calc(var(--u)*12.5)/1 "JetBrains Mono",ui-monospace,Consolas,monospace;letter-spacing:.04em;color:rgba(246,239,226,.62);white-space:nowrap}
.living-info .li-ep-sum b{font-weight:600;color:#f6efe2}
.living-info .li-ep-hint{position:absolute;right:calc(var(--u)*64);bottom:calc(var(--u)*14);font:600 calc(var(--u)*11)/1 "JetBrains Mono",ui-monospace,Consolas,monospace;letter-spacing:.14em;color:rgba(246,239,226,.42);white-space:nowrap}
@keyframes li-epbg{from{opacity:0}to{opacity:1}}
@keyframes li-eppulse{0%,100%{opacity:.4}50%{opacity:.8}}
@keyframes li-eppulse2{0%{transform:scale(1);opacity:.9}100%{transform:scale(3.2);opacity:0}}
/* Bölüm Seç / Kaynak Merkezi açıkken özel imleç (nokta+halka) duraklar;
   cursor:none kalırsa fare tamamen kaybolur. Bu sınıf sistem imlecini geri
   getirir, tıklanabilirlere el imleci verir, özel imleci gizler. */
.living-info.li-sys-cursor,.living-info.li-sys-cursor a,.living-info.li-sys-cursor button,.living-info.li-sys-cursor [data-hover]{cursor:auto}
.living-info.li-sys-cursor a,.living-info.li-sys-cursor button,.living-info.li-sys-cursor [data-hover],.living-info.li-sys-cursor [class*="cursor-pointer"]{cursor:pointer}
.living-info.li-sys-cursor .li-cursor-dot,.living-info.li-sys-cursor .li-cursor-ring{display:none}
@media (prefers-reduced-motion:reduce){
  .living-info *,.living-info *::before,.living-info *::after{animation:none !important;transition:none !important}
}
`;

export const LivingInfoView: React.FC<LivingInfoViewProps> = ({
  media,
  isWatchlisted,
  onToggleWatchlist,
  onClose,
  startInPlayback = false,
  onOpenPlayer,
  onResolveRealDebrid,
  isExternalPlayerOpen = false
}) => {
  const directPlaybackRef = useRef(startInPlayback && media.type === "movie");
  const [activeItem, setActiveItem] = useState<Media>(media);
  // Önbellek senkron okunur: tekrar açılışta logo/tagline ilk boyamada hazır
  const [details, setDetails] = useState<LivingInfoDetails | null>(() => getCachedLivingInfoDetails(media));
  const [shellMode, setShellMode] = useState<null | "source" | "full">(() => (startInPlayback && media.type === "movie" ? "source" : null));
  const [castOpen, setCastOpen] = useState(false);
  const [castPreview, setCastPreview] = useState<{ name: string; character?: string } | null>(null);
  // Bölüm Seç paneli (dizi): Oynat artık eski tam ekran detaya atmaz —
  // burada sezon/bölüm seçilir, seçim filmlerdeki görünmez kabuk akışına gider.
  const [epOpen, setEpOpen] = useState(false);
  const [epSeason, setEpSeason] = useState(1);
  const [epEpisodes, setEpEpisodes] = useState<LivingEpisode[] | null>(null);
  const [epContentSeason, setEpContentSeason] = useState<number | null>(null);
  const [epLoading, setEpLoading] = useState(false);
  const [epFocus, setEpFocus] = useState(0);
  const [shellEpisode, setShellEpisode] = useState<LivingEpisode | null>(null);
  // Tam ekran bölüm karesi: yeni kare decode edilince önceki altta kalır, yenisi opaklıkla gelir.
  const [epBg, setEpBg] = useState<{ cur: string; prev: string }>({ cur: "", prev: "" });
  // --u: 1600×900 tasarım biriminin piksel karşılığı; w: ekran genişliği tasarım biriminde.
  const [epUnit, setEpUnit] = useState({ u: 1, w: 1600 });
  const [epCurveTick, setEpCurveTick] = useState(0);
  const epShellRef = useRef<HTMLDivElement>(null);
  const epSeasonsRef = useRef<HTMLDivElement>(null);
  // Panel açılışında odaklanılacak bölüm numarası (devam noktası) — liste
  // yüklendiğinde indekse çevrilir.
  const epPendingFocusRef = useRef<number | null>(null);
  // Kabuk oturumunda oynatıcı gerçekten açıldı mı? Açılmadıysa (kaynaktan
  // vazgeçildi) kabuk kapanınca Bölüm Seç paneli geri gelir.
  const shellPlayedRef = useRef(false);
  const watchedSet = useSyncExternalStore(subscribeWatched, getWatchedSnapshot, getWatchedSnapshot);
  const episodeResumeSnapshot = useSyncExternalStore(
    subscribeEpisodeResume,
    getEpisodeResumeSnapshot,
    getEpisodeResumeSnapshot
  );
  // Logo ancak TAM decode olduktan sonra gösterilir; o ana kadar başlık alanı
  // görünmez tutulur — metin→logo takası ("düz yazı sonra logo") yaşanmaz.
  const [decodedLogoUrl, setDecodedLogoUrl] = useState<string>(() => {
    const cached = getCachedLivingInfoDetails(media);
    return cached?.logoUrl && decodedLogoUrls.has(cached.logoUrl) ? cached.logoUrl : "";
  });

  const historyRef = useRef<Media[]>([]);
  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const dustRef = useRef<HTMLCanvasElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const dotRef = useRef<HTMLDivElement>(null);
  const ringRef = useRef<HTMLDivElement>(null);
  const jsegsRef = useRef<HTMLElement[]>([]);
  const jtrackRef = useRef<HTMLDivElement>(null);
  const jinfoRef = useRef<HTMLSpanElement>(null);
  const jnoRef = useRef<HTMLSpanElement>(null);
  const jnameRef = useRef<HTMLSpanElement>(null);
  const jdescRef = useRef<HTMLSpanElement>(null);
  const actionsRef = useRef<HTMLDivElement>(null);
  const deckRef = useRef<HTMLDivElement>(null);

  // Ray kaydırma animatörleri (atlas'taki desen): hedef güncellenir,
  // animasyon hiç kesilip yeniden başlamaz.
  const deckAnimsRef = useRef(new Map<HTMLElement, { frame: number; target: number; lastTime: number }>());

  useEffect(() => () => {
    deckAnimsRef.current.forEach((anim) => window.cancelAnimationFrame(anim.frame));
    deckAnimsRef.current.clear();
  }, []);

  // Başlık değişince genişletilmiş kadro ve bölüm paneli kapansın
  useEffect(() => {
    setCastOpen(false);
    setCastPreview(null);
    setEpOpen(false);
    setEpEpisodes(null);
    setEpContentSeason(null);
    setEpLoading(false);
    setShellEpisode(null);
  }, [activeItem.id]);

  // Tam ekran arka plan: yeni görsel TAM ÇÖZÜLDÜKTEN sonra ayrı katman
  // olarak binip yalnız opaklıkla solar — decode'suz takas, benzer yapıma
  // geçişte ana iş parçacığına tam ekran raster vuruşu bindiriyordu.
  const initialBdUrl = media.heroBackdropUrl || media.backdropUrl || "";
  const [bdLayers, setBdLayers] = useState<{ url: string; gen: number }[]>(() =>
    initialBdUrl ? [{ url: initialBdUrl, gen: 0 }] : []
  );
  const bdGenRef = useRef(0);
  const nextBdUrl = activeItem.heroBackdropUrl || activeItem.backdropUrl || "";

  useEffect(() => {
    if (!nextBdUrl) return;
    let cancelled = false;
    const probe = new Image();
    probe.referrerPolicy = "no-referrer";
    probe.src = nextBdUrl;
    const commit = () => {
      if (cancelled) return;
      setBdLayers((layers) => {
        if (layers[layers.length - 1]?.url === nextBdUrl) return layers;
        bdGenRef.current += 1;
        return [...layers.slice(-1), { url: nextBdUrl, gen: bdGenRef.current }];
      });
    };
    if (typeof probe.decode === "function") probe.decode().then(commit, commit);
    else {
      probe.onload = commit;
      probe.onerror = commit;
    }
    return () => {
      cancelled = true;
    };
  }, [nextBdUrl]);

  const handleBdFadeEnd = useCallback(() => {
    setBdLayers((layers) => (layers.length > 1 ? layers.slice(-1) : layers));
  }, []);

  const chapters = useMemo(
    () => pickChapters(activeItem.genres?.length ? activeItem.genres : details?.genres || []),
    [activeItem.genres, details?.genres]
  );
  const chaptersRef = useRef<Chapter[]>(chapters);
  chaptersRef.current = chapters;

  const pausedRef = useRef(false);
  pausedRef.current = Boolean(shellMode) || isExternalPlayerOpen || epOpen;
  const syncSceneFrameRef = useRef<() => void>(() => {});
  useEffect(() => { syncSceneFrameRef.current(); }, [shellMode, isExternalPlayerOpen, epOpen]);
  const shellOpenRef = useRef(false);
  shellOpenRef.current = Boolean(shellMode) || isExternalPlayerOpen || epOpen;

  const journeyResetRef = useRef<() => void>(() => {});

  const isOriginalItem = activeItem.id === media.id;

  /* ---------- TMDB verisi (önbellekli, tek istek) ---------- */
  useEffect(() => {
    const cached = getCachedLivingInfoDetails(activeItem);
    setDetails(cached);
    if (cached) return;

    let cancelled = false;
    const controller = new AbortController();
    fetchLivingInfoDetails(activeItem, controller.signal)
      .then((data) => {
        if (!cancelled) setDetails(data);
      })
      .catch(() => {
        if (!cancelled) setDetails(null);
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [activeItem]);

  /* ---------- Bölüm Seç paneli (dizi) ---------- */
  const todayISO = new Date().toISOString().slice(0, 10);

  // Devam noktası: izlenme deposundaki show-ID-SxxEyy anahtarlarının en
  // ilerisi + sezon bölüm sayılarından "sıradaki bölüm" hesaplanır.
  // Hiç izlenmemişse null — panele rozet/etiket dayatılmaz.
  const resumePoint = useMemo(() => {
    const tmdbId = activeItem.tmdbId;
    const seasons = details?.seasons || [];
    if (!tmdbId || activeItem.type !== "show" || seasons.length === 0) return null;
    const openedEpisode = episodeResumeSnapshot[String(tmdbId)];
    if (
      openedEpisode
      && seasons.some((season) => season.number === openedEpisode.season)
      && !watchedSet.has(episodeWatchedKey(tmdbId, openedEpisode.season, openedEpisode.episode))
    ) {
      return { season: openedEpisode.season, episode: openedEpisode.episode };
    }
    const pattern = new RegExp(`^show-${tmdbId}-S(\\d+)E(\\d+)$`);
    let last: { season: number; episode: number } | null = null;
    watchedSet.forEach((key) => {
      const match = key.match(pattern);
      if (!match) return;
      const season = Number(match[1]);
      const episode = Number(match[2]);
      if (!last || season > last.season || (season === last.season && episode > last.episode)) {
        last = { season, episode };
      }
    });
    if (!last) return null;
    const found: { season: number; episode: number } = last;
    const index = seasons.findIndex((season) => season.number === found.season);
    if (index >= 0 && found.episode < seasons[index].episodeCount) {
      return { season: found.season, episode: found.episode + 1 };
    }
    if (index >= 0 && index + 1 < seasons.length) return { season: seasons[index + 1].number, episode: 1 };
    return found; // dizi bitmiş: son izlenen noktada kal
  }, [watchedSet, episodeResumeSnapshot, details?.seasons, activeItem.tmdbId, activeItem.type]);

  const openEpisodePicker = () => {
    const seasons = details?.seasons || [];
    if (!activeItem.tmdbId) {
      if (window.saliDesktop?.choosePersonalMedia) {
        setShellEpisode(null);
        setShellMode("source");
      }
      return;
    }
    const target = resumePoint && seasons.some((season) => season.number === resumePoint.season) ? resumePoint : null;
    const targetSeason = target ? target.season : (seasons[0]?.number || 1);
    const cachedEpisodes = getCachedSeasonEpisodes(activeItem.tmdbId, targetSeason);
    // Detay isteği henüz bitmediyse de bölüm panelini hemen aç. Sezonlar
    // geldiğinde aşağıdaki uzlaştırma effect'i doğru sezona taşır; eski tam
    // detay ekranına hiçbir zaman kaçılmaz.
    setEpSeason(targetSeason);
    setEpEpisodes(cachedEpisodes);
    setEpContentSeason(cachedEpisodes ? targetSeason : null);
    epPendingFocusRef.current = target ? target.episode : null;
    setEpFocus(0);
    setEpBg({ cur: "", prev: "" });
    setEpOpen(true);
  };

  // Kullanıcı BÖLÜMLER'e TMDb detayları tamamlanmadan bastıysa panel açık
  // kalır ve sezon verisi geldiği anda mevcut seçimi güvenle uzlaştırır.
  useEffect(() => {
    if (!epOpen) return;
    const seasons = details?.seasons || [];
    if (seasons.length === 0) return;

    setEpSeason((currentSeason) => {
      if (seasons.some((season) => season.number === currentSeason)) return currentSeason;
      const target = resumePoint && seasons.some((season) => season.number === resumePoint.season)
        ? resumePoint
        : null;
      epPendingFocusRef.current = target ? target.episode : null;
      return target ? target.season : seasons[0].number;
    });
  }, [epOpen, details?.seasons, resumePoint]);

  const selectEpisode = (episode: LivingEpisode) => {
    // Yayınlanmamış bölüm (YAKINDA) oynatılamaz — boş kaynak araması yaşatma
    if (episode.airDate && episode.airDate.slice(0, 10) > todayISO) return;
    shellPlayedRef.current = false;
    if (activeItem.tmdbId) {
      markEpisodeStarted(activeItem.tmdbId, episode.seasonNumber, episode.number);
    }
    setShellEpisode(episode);
    setEpOpen(false);
    setShellMode("source");
  };

  // Aktif sezonun bölümleri: önbellekten senkron, yoksa TMDB'den.
  // Bekleyen devam-noktası odağı liste gelince indekse çevrilir.
  useEffect(() => {
    if (!epOpen || !activeItem.tmdbId) return;
    const applyPendingFocus = (list: LivingEpisode[]) => {
      const pending = epPendingFocusRef.current;
      if (pending == null) return;
      epPendingFocusRef.current = null;
      const index = list.findIndex((episode) => episode.number === pending);
      if (index > 0) setEpFocus(index);
    };
    const cached = getCachedSeasonEpisodes(activeItem.tmdbId, epSeason);
    if (cached) {
      setEpEpisodes(cached);
      setEpContentSeason(epSeason);
      setEpLoading(false);
      applyPendingFocus(cached);
      return;
    }
    let cancelled = false;
    const controller = new AbortController();
    setEpLoading(true);
    fetchLivingSeasonEpisodes(activeItem.tmdbId, epSeason, controller.signal)
      .then((episodes) => {
        if (cancelled) return;
        setEpEpisodes(episodes);
        setEpContentSeason(epSeason);
        setEpLoading(false);
        applyPendingFocus(episodes);
      })
      .catch(() => {
        if (cancelled) return;
        // Önceki sezon görünür durumdaysa ağ hatasında da paneli boşaltma.
        // İlk yükleme başarısızsa ancak o zaman boş durumu göster.
        setEpEpisodes((current) => current || []);
        setEpContentSeason((current) => current ?? epSeason);
        setEpLoading(false);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [epOpen, epSeason, activeItem.tmdbId]);

  // Aktif sezonun iki yanını düşük maliyetli metadata istekleriyle önceden
  // hazırla. Hızlı ←→ gezinmesinde çoğu sezon geçişi ağ beklemeden tamamlanır;
  // çok sezonlu dizilerde bütün arşiv bir anda yüklenmez.
  useEffect(() => {
    if (!epOpen || !activeItem.tmdbId) return;
    const seasons = details?.seasons || [];
    const activeIndex = seasons.findIndex((season) => season.number === epSeason);
    if (activeIndex < 0) return;
    const nearby = seasons.filter((season, index) => (
      index !== activeIndex
      && Math.abs(index - activeIndex) <= 2
      && !getCachedSeasonEpisodes(activeItem.tmdbId as number, season.number)
    ));
    if (nearby.length === 0) return;

    const timer = window.setTimeout(() => {
      nearby.forEach((season) => {
        void fetchLivingSeasonEpisodes(activeItem.tmdbId as number, season.number).catch(() => {});
      });
    }, 40);
    return () => window.clearTimeout(timer);
  }, [epOpen, epSeason, activeItem.tmdbId, details?.seasons]);

  // Panel klavyesi: ana handler shellOpenRef ile susar, olay buraya düşer.
  useEffect(() => {
    if (!epOpen) return;
    const handleEpKeys = (event: KeyboardEvent) => {
      const key = event.key;
      const handled = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Enter", "Escape", "Backspace", "Home", "End"];
      if (!handled.includes(key)) return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();

      if (key === "Escape" || key === "Backspace") {
        setEpOpen(false);
        return;
      }
      const seasons = details?.seasons || [];
      if (key === "ArrowUp" || key === "ArrowDown") {
        if (seasons.length < 2) return;
        const seasonIndex = seasons.findIndex((season) => season.number === epSeason);
        const nextIndex = Math.max(0, Math.min(seasons.length - 1, seasonIndex + (key === "ArrowDown" ? 1 : -1)));
        if (nextIndex !== seasonIndex) {
          setEpSeason(seasons[nextIndex].number);
          setEpFocus(0);
        }
        return;
      }
      const count = epEpisodes?.length || 0;
      if (key === "ArrowLeft" || key === "ArrowRight") {
        if (count > 0) {
          const nextFocus = Math.max(0, Math.min(count - 1, epFocus + (key === "ArrowRight" ? 1 : -1)));
          if (nextFocus !== epFocus) setEpFocus(nextFocus);
        }
        return;
      }
      if (key === "Home") {
        setEpFocus(0);
        return;
      }
      if (key === "End") {
        if (count > 0) setEpFocus(count - 1);
        return;
      }
      if (key === "Enter") {
        const episode = epEpisodes?.[epFocus];
        if (episode && !epLoading && episode.seasonNumber === epSeason) selectEpisode(episode);
      }
    };
    window.addEventListener("keydown", handleEpKeys, { capture: true });
    return () => window.removeEventListener("keydown", handleEpKeys, { capture: true });
  }, [epOpen, epSeason, epFocus, epEpisodes, details]);

  // Ekran ölçüsü → tasarım birimi. Pencere/ölçek değişince yeniden hesaplanır.
  useEffect(() => {
    if (!epOpen) return;
    const shell = epShellRef.current;
    if (!shell) return;
    const measure = () => {
      const width = shell.clientWidth || window.innerWidth;
      const height = shell.clientHeight || window.innerHeight;
      const u = Math.max(0.2, Math.min(width / 1600, height / 900));
      setEpUnit((current) => (Math.abs(current.u - u) < 0.0005 && Math.abs(current.w - width / u) < 0.5 ? current : { u, w: width / u }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(shell);
    return () => observer.disconnect();
  }, [epOpen]);

  // Üstteki sezon eğrileri: her sezonun bölüm listesi (sezon başına bir TMDB
  // isteği, önbellekli). Aktif sezon önce yüklensin diye kısa gecikme; ikişer
  // paralel. Çok sezonlu dizilerde yalnız aktif sezonun ±4 komşusu.
  useEffect(() => {
    if (!epOpen || !activeItem.tmdbId) return;
    const tmdbId = activeItem.tmdbId;
    const seasons = details?.seasons || [];
    if (seasons.length === 0) return;
    const activeIndex = Math.max(0, seasons.findIndex((season) => season.number === epSeason));
    const queue = seasons
      .map((season, index) => ({ season, distance: Math.abs(index - activeIndex) }))
      .filter(({ season, distance }) => (seasons.length <= 15 || distance <= 4) && !getCachedSeasonEpisodes(tmdbId, season.number))
      .sort((a, b) => a.distance - b.distance)
      .map(({ season }) => season.number);
    if (queue.length === 0) return;
    let cancelled = false;
    let frame = 0;
    const bump = () => {
      if (cancelled || frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        if (!cancelled) setEpCurveTick((tick) => tick + 1);
      });
    };
    const worker = async () => {
      while (!cancelled && queue.length > 0) {
        const seasonNumber = queue.shift() as number;
        try {
          await fetchLivingSeasonEpisodes(tmdbId, seasonNumber);
          bump();
        } catch {
          /* eğri olmadan da sezon seçilebilir */
        }
      }
    };
    const timer = window.setTimeout(() => {
      void worker();
      void worker();
    }, 260);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [epOpen, activeItem.tmdbId, details?.seasons, epSeason]);

  const focusedEpisode = epEpisodes?.[epFocus] ?? null;
  const isEpTransitioning = Boolean(epLoading && epEpisodes?.length && epContentSeason !== epSeason);

  // Tam ekran kare yalnızca tamamen decode edildikten sonra takas edilir; o ana
  // kadar önceki kare (ya da dizinin arka planı) ekranda kalır, siyah kare olmaz.
  useEffect(() => {
    if (!epOpen) return;
    const url = focusedEpisode?.previewStillUrl || "";
    if (!url) {
      setEpBg((current) => (current.cur ? { cur: "", prev: current.cur } : current));
      return;
    }

    let cancelled = false;
    const image = new Image();
    image.decoding = "async";
    image.referrerPolicy = "no-referrer";

    const commit = () => {
      if (!cancelled) setEpBg((current) => (current.cur === url ? current : { cur: url, prev: current.cur }));
    };
    const decodeAndCommit = () => {
      if (typeof image.decode === "function") {
        void image.decode().then(commit).catch(commit);
      } else {
        commit();
      }
    };

    image.addEventListener("load", decodeAndCommit, { once: true });
    image.src = url;
    if (image.complete && image.naturalWidth > 0) decodeAndCommit();

    return () => {
      cancelled = true;
      image.removeEventListener("load", decodeAndCommit);
    };
  }, [epOpen, focusedEpisode?.previewStillUrl]);

  // Şerit kareleri hemen; büyük kareler yalnız odağın komşuları için boşta ısıtılır.
  useEffect(() => {
    if (!epOpen || !epEpisodes?.length) return;
    epEpisodes.forEach((episode) => {
      if (!episode.stillUrl) return;
      const image = new Image();
      image.decoding = "async";
      image.referrerPolicy = "no-referrer";
      image.src = episode.stillUrl;
    });
  }, [epOpen, epEpisodes]);

  useEffect(() => {
    if (!epOpen || !epEpisodes?.length) return;
    const warm = () => {
      epEpisodes.slice(Math.max(0, epFocus - 1), epFocus + 3).forEach((episode) => {
        if (!episode.previewStillUrl) return;
        const img = new Image();
        img.decoding = "async";
        img.referrerPolicy = "no-referrer";
        img.src = episode.previewStillUrl;
      });
    };
    let idle = 0;
    let timer = 0;
    if (typeof window.requestIdleCallback === "function") idle = window.requestIdleCallback(warm, { timeout: 400 });
    else timer = window.setTimeout(warm, 120);
    return () => {
      if (idle && typeof window.cancelIdleCallback === "function") window.cancelIdleCallback(idle);
      if (timer) window.clearTimeout(timer);
    };
  }, [epOpen, epEpisodes, epFocus]);

  // Sezon başına izlenen bölüm sayısı (halkalar için)
  const epWatchedBySeason = useMemo(() => {
    const counts = new Map<number, number>();
    const tmdbId = activeItem.tmdbId;
    if (!tmdbId) return counts;
    const pattern = new RegExp(`^show-${tmdbId}-S(\\d+)E(\\d+)$`);
    watchedSet.forEach((key) => {
      const match = key.match(pattern);
      if (match) counts.set(Number(match[1]), (counts.get(Number(match[1])) || 0) + 1);
    });
    return counts;
  }, [watchedSet, activeItem.tmdbId]);

  // Aktif sezonun nabız çizgisi: noktalar şerit karelerinin ortasında, yükseklik puan.
  const epCurve = useMemo(() => {
    const episodes = epEpisodes || [];
    if (episodes.length === 0) return null;
    const tmdbId = activeItem.tmdbId || 0;
    const yOf = ratingBand(episodes, EP_BAND_TOP, EP_BAND_BOT);
    const points = episodes.map((episode, index): EpCurvePoint => [index * EP_STEP + EP_TILE / 2, yOf(episode.rating)]);
    const watched = episodes.map((episode) => watchedSet.has(episodeWatchedKey(tmdbId, episode.seasonNumber, episode.number)));
    const lastWatched = watched.lastIndexOf(true);
    const nextIndex = resumePoint
      ? episodes.findIndex((episode, index) => !watched[index] && episode.seasonNumber === resumePoint.season && episode.number === resumePoint.episode)
      : -1;
    let litX = lastWatched >= 0 ? points[lastWatched][0] : -60;
    if (nextIndex >= 0 && nextIndex === lastWatched + 1) litX += (points[nextIndex][0] - litX) * 0.5;
    const rated = episodes.filter((episode) => episode.rating > 0);
    const peak = rated.length > 1 ? episodes.indexOf(rated.reduce((best, episode) => (episode.rating > best.rating ? episode : best))) : -1;
    const avg = rated.length ? rated.reduce((sum, episode) => sum + episode.rating, 0) / rated.length : 0;
    return {
      points,
      width: episodes.length * EP_STEP - 16,
      path: smoothCurve(points),
      watched,
      watchedCount: watched.filter(Boolean).length,
      nextIndex,
      litX,
      peak,
      avg
    };
  }, [epEpisodes, watchedSet, resumePoint, activeItem.tmdbId]);

  // Sezon seçicideki küçük eğriler (önbellekte olan sezonlar)
  const epSeasonSparks = useMemo(() => {
    const tmdbId = activeItem.tmdbId;
    return (details?.seasons || []).map((season) => {
      const episodes = tmdbId ? getCachedSeasonEpisodes(tmdbId, season.number) : null;
      if (!episodes || episodes.length === 0) return "";
      const yOf = ratingBand(episodes, 1, 19);
      return smoothCurve(episodes.map((episode, index): EpCurvePoint => [
        episodes.length === 1 ? 64 : 1 + (index * 126) / (episodes.length - 1),
        yOf(episode.rating)
      ]));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [details?.seasons, activeItem.tmdbId, epCurveTick, epEpisodes]);

  // Aktif sezon sekmesi görünür kalsın (←→ ile uzak sezonlara giderken)
  useEffect(() => {
    if (!epOpen) return;
    const frame = window.requestAnimationFrame(() => {
      const rail = epSeasonsRef.current;
      const chip = rail?.querySelector<HTMLElement>(`[data-season="${epSeason}"]`);
      if (!rail || !chip) return;
      const left = chip.offsetLeft;
      const right = left + chip.offsetWidth;
      if (left < rail.scrollLeft + 14) rail.scrollLeft = Math.max(0, left - 14);
      else if (right > rail.scrollLeft + rail.clientWidth - 14) rail.scrollLeft = right - rail.clientWidth + 14;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [epSeason, epOpen]);

  // Oynatıcı gerçekten açıldıysa bu kabuk oturumu "oynatıldı" sayılır
  useEffect(() => {
    if (shellMode === "source" && isExternalPlayerOpen) shellPlayedRef.current = true;
  }, [shellMode, isExternalPlayerOpen]);

  // Oynatıcıdan "sıradaki bölüm" isteği (son 45 sn kartı veya bölüm bitişi):
  // sıradakini çöz (sezon sonu → sonraki sezonun ilki), yayınlanmamışsa
  // dokunma; kabuğu taze bölümle yeniden kur (auto-start tek sefer kilitli).
  useEffect(() => {
    const onNextEpisode = (event: Event) => {
      const detail = (event as CustomEvent).detail as
        | { tmdbId?: number; seasonNumber?: number; episodeNumber?: number }
        | undefined;
      if (!detail?.tmdbId || detail.tmdbId !== activeItem.tmdbId) return;
      if (!detail.seasonNumber || !detail.episodeNumber) return;
      void (async () => {
        const tmdbId = detail.tmdbId as number;
        const seasons = details?.seasons || [];
        let season = detail.seasonNumber as number;
        let episodes =
          getCachedSeasonEpisodes(tmdbId, season) ||
          (await fetchLivingSeasonEpisodes(tmdbId, season).catch(() => [] as LivingEpisode[]));
        let next = episodes.find((episode) => episode.number === (detail.episodeNumber as number) + 1) || null;
        if (!next) {
          const index = seasons.findIndex((item) => item.number === season);
          const nextSeason = index >= 0 ? seasons[index + 1] : undefined;
          if (!nextSeason) return;
          season = nextSeason.number;
          episodes =
            getCachedSeasonEpisodes(tmdbId, season) ||
            (await fetchLivingSeasonEpisodes(tmdbId, season).catch(() => [] as LivingEpisode[]));
          next = episodes[0] || null;
        }
        if (!next) return;
        if (next.airDate && next.airDate.slice(0, 10) > new Date().toISOString().slice(0, 10)) return;
        const chosen = next;
        const chosenSeason = season;
        const focusIndex = Math.max(0, episodes.findIndex((episode) => episode.number === chosen.number));
        setShellMode(null);
        setShellEpisode(null);
        window.requestAnimationFrame(() => {
          shellPlayedRef.current = false;
          setEpSeason(chosenSeason);
          setEpFocus(focusIndex);
          setShellEpisode(chosen);
          setShellMode("source");
        });
      })();
    };
    window.addEventListener("sali-next-episode", onNextEpisode);
    return () => window.removeEventListener("sali-next-episode", onNextEpisode);
  }, [activeItem.tmdbId, details]);

  // Seri filmleri — oynatıcıya "sıradaki film" uygunluğunu yayınla: kart
  // filmin son dakikasında çıkar. Küçük gecikme, oynatıcının dinleyicisinin
  // aynı commit'te henüz bağlanmamış olma yarışını eler.
  useEffect(() => {
    if (!isExternalPlayerOpen || activeItem.type !== "movie" || !activeItem.tmdbId) return;
    const col = details?.collection;
    const next = col ? col.parts[col.currentIndex + 1] : undefined;
    if (!next) return;
    const timer = window.setTimeout(() => {
      window.dispatchEvent(new CustomEvent("sali-next-movie-available", {
        detail: {
          tmdbId: activeItem.tmdbId,
          nextTitle: `${next.title}${next.year ? ` (${next.year})` : ""}`
        }
      }));
    }, 600);
    return () => window.clearTimeout(timer);
  }, [isExternalPlayerOpen, activeItem.tmdbId, activeItem.type, details?.collection]);

  // Oynatıcıdan "sıradaki filme geç" (kart tıklaması ya da film bitişi):
  // info sıradaki filme geçer, kaynak akışını başlatır; hazır olunca
  // oynatıcının kaynağı yerinde takas edilir (bölüm akışıyla aynı his).
  // Bağımlılıksız effect: her render'da taze closure (openSimilar dahil).
  useEffect(() => {
    const onNextMovie = (event: Event) => {
      const detail = (event as CustomEvent).detail as { tmdbId?: number } | undefined;
      if (!detail?.tmdbId || detail.tmdbId !== activeItem.tmdbId) return;
      const col = details?.collection;
      const next = col ? col.parts[col.currentIndex + 1] : undefined;
      if (!next) return;
      openSimilar({
        tmdbId: next.tmdbId,
        title: next.title,
        year: next.year,
        rating: next.rating,
        posterUrl: next.posterUrl,
        type: "movie"
      });
      window.setTimeout(() => {
        shellPlayedRef.current = false;
        setShellMode("source");
      }, 600);
    };
    window.addEventListener("sali-next-movie", onNextMovie);
    return () => window.removeEventListener("sali-next-movie", onNextMovie);
  });

  /* ---------- logo decode kapısı ---------- */
  const pendingLogoUrl = details?.logoUrl || "";
  useEffect(() => {
    if (!pendingLogoUrl || decodedLogoUrls.has(pendingLogoUrl) || failedLogoUrls.has(pendingLogoUrl)) return;
    let cancelled = false;
    const probe = new Image();
    probe.referrerPolicy = "no-referrer";
    probe.src = pendingLogoUrl;
    const done = () => {
      if (cancelled) return;
      window.clearTimeout(safetyTimer);
      decodedLogoUrls.add(pendingLogoUrl);
      setDecodedLogoUrl(pendingLogoUrl);
    };
    const fail = () => {
      if (cancelled) return;
      window.clearTimeout(safetyTimer);
      failedLogoUrls.add(pendingLogoUrl);
      setDecodedLogoUrl(pendingLogoUrl); // render'ı tetikler; mod 'text'e düşer
    };
    // Emniyet: decode gecikirse (yavaş ağ / arka plan sekmesi) logoyu yine de
    // bas — görsel hazır olunca boyanır; metin→logo takası yine yaşanmaz.
    const safetyTimer = window.setTimeout(done, 900);
    if (typeof probe.decode === "function") {
      probe.decode().then(done, () => {
        // decode reddi: görsel gerçekten bozuksa harflere düş, değilse göster
        if (probe.naturalWidth > 0) done();
        else fail();
      });
    } else {
      probe.onload = done;
      probe.onerror = fail;
    }
    return () => {
      cancelled = true;
      window.clearTimeout(safetyTimer);
    };
  }, [pendingLogoUrl]);

  // Başlık hangi halde? Detay bekleniyor ya da logo decode oluyor → tut (görünmez
  // yer tutucu); logo hazır → logo; logo yok/bozuk → harf animasyonu.
  const logoFailed = pendingLogoUrl !== "" && failedLogoUrls.has(pendingLogoUrl);
  const logoShown = pendingLogoUrl !== "" && !logoFailed &&
    (decodedLogoUrls.has(pendingLogoUrl) || decodedLogoUrl === pendingLogoUrl);
  const titleMode: "hold" | "logo" | "text" =
    details === null ? "hold"
    : !pendingLogoUrl || logoFailed ? "text"
    : logoShown ? "logo"
    : "hold";

  /* ---------- benzer yapıma geçiş ---------- */
  const openSimilar = (item: LivingSimilarItem) => {
    historyRef.current.push(activeItem);
    setActiveItem(similarToMedia(item, media));
    journeyResetRef.current();
    rootRef.current?.scrollTo({ top: 0, behavior: "auto" });
  };

  const goBack = () => {
    const previous = historyRef.current.pop();
    if (previous) {
      setActiveItem(previous);
      journeyResetRef.current();
      rootRef.current?.scrollTo({ top: 0, behavior: "auto" });
      return;
    }
    onClose();
  };
  const goBackRef = useRef(goBack);
  goBackRef.current = goBack;

  /* ---------- klavye navigasyonu ---------- */
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    let zone: "actions" | "deck" = "actions";
    let actionIndex = 0;
    let deckIndex = 0;
    let cardIndex = 0;
    let lastDeck: HTMLElement | null = null;

    const getActions = (): HTMLElement[] => [...root.querySelectorAll<HTMLElement>("[data-li-action='true']")];
    const getDecks = (): HTMLElement[] =>
      [...root.querySelectorAll<HTMLElement>(".li-deck")].filter((deck) =>
        Boolean(deck.querySelector("[data-li-card='true']"))
      );
    const getDeckCards = (deck: HTMLElement): HTMLElement[] =>
      [...deck.querySelectorAll<HTMLElement>("[data-li-card='true']")];

    const clearActive = () => {
      root.querySelectorAll<HTMLElement>("[data-li-active='true']").forEach((el) => {
        el.dataset.liActive = "false";
      });
    };

    // scrollIntoView yok: her tuşta smooth scroll'u baştan başlatıp hem rayı
    // hem dikey kaydırmayı sürünme moduna sokuyordu. Ray, atlas'taki üstel
    // retarget animatörüyle kayar; dikey kaydırma yalnız bölge değişince.
    const animateDeckTo = (deck: HTMLElement, targetScrollLeft: number) => {
      const anims = deckAnimsRef.current;
      // Askıda kare zehirlenmesine karşı retarget yok: iptal + taze başlangıç.
      const running = anims.get(deck);
      if (running) {
        window.cancelAnimationFrame(running.frame);
        anims.delete(deck);
      }
      if (Math.abs(targetScrollLeft - deck.scrollLeft) < 1) return;
      const state = { frame: 0, target: targetScrollLeft, lastTime: performance.now() };
      const step = (now: number) => {
        const delta = Math.max(1, Math.min(2.2, (now - state.lastTime) / 16.67));
        state.lastTime = now;
        const distance = state.target - deck.scrollLeft;
        if (Math.abs(distance) < 0.65) {
          deck.scrollLeft = state.target;
          anims.delete(deck);
          return;
        }
        deck.scrollLeft += distance * (1 - Math.pow(1 - 0.19, delta));
        state.frame = window.requestAnimationFrame(step);
        anims.set(deck, state);
      };
      state.frame = window.requestAnimationFrame(step);
      anims.set(deck, state);
    };

    // Komşu afişleri boşta ısıt: gezinme sırasında ağ/decode başlamasın
    const warmed = new Set<string>();
    const warmNeighbors = (cards: HTMLElement[], center: number) => {
      const warm = () => {
        for (let offset = -6; offset <= 6; offset++) {
          const src = cards[center + offset]?.querySelector("img")?.src;
          if (!src || warmed.has(src)) continue;
          warmed.add(src);
          const img = new Image();
          img.decoding = "async";
          img.referrerPolicy = "no-referrer";
          img.src = src;
        }
      };
      if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(warm, { timeout: 500 });
      else window.setTimeout(warm, 120);
    };

    const activate = (element: HTMLElement | null) => {
      if (!element) return;
      clearActive();
      element.dataset.liActive = "true";
    };

    const activateAction = (index: number) => {
      const actions = getActions();
      if (!actions.length) return;
      actionIndex = Math.max(0, Math.min(index, actions.length - 1));
      zone = "actions";
      activate(actions[actionIndex]);
    };

    const activateCard = (nextDeckIndex: number, nextCardIndex: number, entering = false) => {
      const decks = getDecks();
      if (!decks.length) {
        activateAction(actionIndex);
        return;
      }

      deckIndex = Math.max(0, Math.min(nextDeckIndex, decks.length - 1));
      const deck = decks[deckIndex];
      const cards = getDeckCards(deck);
      if (!cards.length) {
        activateAction(actionIndex);
        return;
      }

      cardIndex = Math.max(0, Math.min(nextCardIndex, cards.length - 1));
      zone = "deck";
      const element = cards[cardIndex];
      activate(element);
      // Geometri okumaları rAF'ta: commit sonrası zorla layout tetiklenmesin
      window.requestAnimationFrame(() => {
        const target = element.offsetLeft + element.offsetWidth / 2 - deck.clientWidth / 2;
        animateDeckTo(deck, Math.max(0, Math.min(target, deck.scrollWidth - deck.clientWidth)));
        const section = deck.closest<HTMLElement>("section");
        if (section && (entering || deck !== lastDeck)) {
          const sectionTop = root.scrollTop + section.getBoundingClientRect().top - root.getBoundingClientRect().top;
          root.scrollTo({ top: Math.max(0, sectionTop - 10), behavior: "smooth" });
        }
        lastDeck = deck;
      });
      warmNeighbors(cards, cardIndex);
    };

    const bootTimer = window.setTimeout(() => activateAction(0), 150);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (shellOpenRef.current) return;

      const key = event.key;
      const handled = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Enter", "Home", "End", "Escape", "Backspace"];
      if (!handled.includes(key)) return;

      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();

      if (key === "Escape" || key === "Backspace") {
        goBackRef.current();
        return;
      }

      if (key === "Home") {
        root.scrollTo({ top: 0, behavior: "auto" });
        activateAction(0);
        return;
      }

      if (key === "End") {
        const decks = getDecks();
        const lastDeckIndex = decks.length - 1;
        if (lastDeckIndex >= 0) {
          const lastCards = getDeckCards(decks[lastDeckIndex]);
          activateCard(lastDeckIndex, Math.max(0, lastCards.length - 1), true);
        }
        return;
      }

      if (key === "ArrowDown") {
        if (zone === "actions") {
          activateCard(0, cardIndex, true);
        } else {
          const decks = getDecks();
          if (deckIndex < decks.length - 1) activateCard(deckIndex + 1, cardIndex, true);
        }
        return;
      }

      if (key === "ArrowUp") {
        if (zone === "deck" && deckIndex > 0) {
          activateCard(deckIndex - 1, cardIndex, true);
        } else if (zone === "deck") {
          root.scrollTo({ top: 0, behavior: "auto" });
          activateAction(actionIndex);
        }
        return;
      }

      if (key === "ArrowRight") {
        if (zone === "actions") activateAction(actionIndex + 1);
        else {
          const decks = getDecks();
          const deck = decks[deckIndex];
          const nextDeck = decks[deckIndex + 1];
          const split = deck?.closest(".li-related--split");
          if (deck && nextDeck && split && nextDeck.closest(".li-related--split") === split
            && window.matchMedia("(min-width:1200px)").matches
            && cardIndex === getDeckCards(deck).length - 1) {
            activateCard(deckIndex + 1, 0, true);
          } else activateCard(deckIndex, cardIndex + 1);
        }
        return;
      }

      if (key === "ArrowLeft") {
        if (zone === "actions") activateAction(actionIndex - 1);
        else {
          const decks = getDecks();
          const deck = decks[deckIndex];
          const previousDeck = decks[deckIndex - 1];
          const split = deck?.closest(".li-related--split");
          if (previousDeck && split && previousDeck.closest(".li-related--split") === split
            && window.matchMedia("(min-width:1200px)").matches && cardIndex === 0) {
            activateCard(deckIndex - 1, getDeckCards(previousDeck).length - 1, true);
          } else activateCard(deckIndex, cardIndex - 1);
        }
        return;
      }

      if (key === "Enter") {
        const active = root.querySelector<HTMLElement>("[data-li-active='true']");
        active?.click();
      }
    };

    window.addEventListener("keydown", handleKeyDown, { capture: true });
    return () => {
      window.clearTimeout(bootTimer);
      window.removeEventListener("keydown", handleKeyDown, { capture: true });
    };
  }, [activeItem.id]);

  /* ---------- sahne motoru: palet, paralaks, parçacıklar, imleç ---------- */
  useEffect(() => {
    const root = rootRef.current;
    const stage = stageRef.current;
    const canvas = dustRef.current;
    if (!root || !stage || !canvas) return;

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const fine = window.matchMedia("(hover:hover) and (pointer:fine)").matches;
    const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
    const rootStyle = root.style;

    rootStyle.setProperty("--li-bg", "#060403");
    rootStyle.setProperty("--li-ink", "#f6efe2");
    rootStyle.setProperty("--li-muted", "rgba(246,239,226,.62)");
    rootStyle.setProperty("--li-faint", "rgba(246,239,226,.36)");
    rootStyle.setProperty("--li-line", "rgba(246,239,226,.12)");

    let curT = 0;
    let tgtT = 0;
    let hueNow = chaptersRef.current[0].hue;
    let lastIdx = -1;
    let userLocked = false;
    let autoDir = 1;
    let accStr = chaptersRef.current[0].acc.join(",");
    let tick = 0;
    let lsx = 9;
    let lsy = 9;
    let swapTimer = 0;
    let rafId = 0;
    let disposed = false;

    const jtrack = jtrackRef.current;
    jsegsRef.current = jtrack ? ([...jtrack.querySelectorAll<HTMLElement>(".li-jseg i")] as HTMLElement[]) : [];
    const jinfo = jinfoRef.current;
    const jno = jnoRef.current;
    const jname = jnameRef.current;
    const jdesc = jdescRef.current;
    const title = titleRef.current;

    const lerpHue = (a: number, b: number, u: number) => {
      let d = b - a;
      if (d > 180) d -= 360;
      if (d < -180) d += 360;
      return (a + d * u + 360) % 360;
    };

    const titleShadow = () => {
      if (!title) return;
      const sx = -smx * 2.1;
      const sy = 1.6 - smy * 1.4;
      let s = "";
      // 6 katman: derinlik hissi korunur, dev metnin yeniden boyama maliyeti düşer
      for (let i = 1; i <= 6; i++) s += `${(sx * i * 1.5).toFixed(1)}px ${(sy * i * 1.5).toFixed(1)}px 0 rgba(10,6,4,.6),`;
      s += `0 26px 60px rgba(0,0,0,.55), 0 0 70px rgba(${accStr},.22)`;
      title.style.textShadow = s;
    };

    const applyT = (t: number) => {
      const CH = chaptersRef.current;
      const seg = Math.min(2, Math.floor(t * 3));
      const u = t * 3 - seg;
      const A = CH[seg];
      const B = CH[seg + 1];
      const mix = (ka: "glow" | "mid" | "acc") =>
        [0, 1, 2].map((i) => Math.round(lerp(A[ka][i], B[ka][i], u)));
      const g = mix("glow");
      const m = mix("mid");
      const a = mix("acc");
      accStr = a.join(",");
      rootStyle.setProperty("--li-glow", g.join(","));
      rootStyle.setProperty("--li-mid", m.join(","));
      rootStyle.setProperty("--li-accentRGB", a.join(","));
      rootStyle.setProperty("--li-accent", `rgb(${a.join(",")})`);
      hueNow = lerpHue(A.hue, B.hue, u);

      // Segment dolguları scaleX ile: her karede layout değil, yalnız compositor
      const segs = jsegsRef.current;
      for (let k = 0; k < segs.length; k++) {
        const fill = Math.max(0, Math.min(1, t * 4 - k));
        segs[k].style.transform = `scaleX(${fill.toFixed(3)})`;
      }
      jtrack?.setAttribute("aria-valuenow", String(Math.round(t * 100)));

      const idx = Math.min(3, Math.floor(t * 4));
      if (idx !== lastIdx) {
        lastIdx = idx;
        jinfo?.classList.add("li-swap");
        jdesc?.classList.add("li-swap");
        window.clearTimeout(swapTimer);
        swapTimer = window.setTimeout(() => {
          if (disposed) return;
          const chapter = chaptersRef.current[idx];
          if (jno) jno.textContent = chapter.no;
          if (jname) jname.textContent = chapter.name;
          if (jdesc) jdesc.textContent = chapter.desc;
          jinfo?.classList.remove("li-swap");
          jdesc?.classList.remove("li-swap");
          titleShadow();
        }, 180);
      }
    };
    applyT(0);

    journeyResetRef.current = () => {
      curT = 0;
      tgtT = 0;
      userLocked = false;
      autoDir = 1;
      lastIdx = -1;
      applyT(0);
    };

    const cleanups: Array<() => void> = [];
    const on = <K extends keyof WindowEventMap>(
      target: Window | Document | HTMLElement,
      type: string,
      handler: (event: any) => void,
      options?: AddEventListenerOptions
    ) => {
      target.addEventListener(type, handler, options);
      cleanups.push(() => target.removeEventListener(type, handler, options));
    };

    /* yolculuk kaydırıcısı */
    let dragging = false;
    const setFromX = (clientX: number) => {
      if (!jtrack) return;
      const r = jtrack.getBoundingClientRect();
      tgtT = Math.min(1, Math.max(0, (clientX - r.left) / r.width));
      userLocked = true;
    };
    if (jtrack) {
      on(jtrack, "pointerdown", (e: PointerEvent) => {
        dragging = true;
        jtrack.setPointerCapture(e.pointerId);
        setFromX(e.clientX);
      });
      on(jtrack, "pointermove", (e: PointerEvent) => {
        if (dragging) setFromX(e.clientX);
      });
      on(window, "pointerup", () => {
        dragging = false;
      });
    }

    /* paralaks + imleç konumu */
    let mx = 0, my = 0, smx = 0, smy = 0;
    let mpx = 0.5, mpy = 0.5;
    let cxp = 0, cyp = 0, rxp = 0, ryp = 0;
    on(window, "mousemove", (e: MouseEvent) => {
      mx = (e.clientX / window.innerWidth) * 2 - 1;
      my = (e.clientY / window.innerHeight) * 2 - 1;
      mpx = e.clientX / window.innerWidth;
      mpy = e.clientY / window.innerHeight;
      cxp = e.clientX;
      cyp = e.clientY;
    });

    /* imleç halkası: data-hover delegasyonu */
    const ring = ringRef.current;
    const dot = dotRef.current;
    on(root, "mouseover", (e: MouseEvent) => {
      if ((e.target as HTMLElement).closest?.("[data-hover]")) ring?.classList.add("li-hot");
    });
    on(root, "mouseout", (e: MouseEvent) => {
      if ((e.target as HTMLElement).closest?.("[data-hover]")) ring?.classList.remove("li-hot");
    });

    /* manyetik butonlar: delegasyon */
    on(root, "mousemove", (e: MouseEvent) => {
      const btn = (e.target as HTMLElement).closest?.<HTMLElement>(".li-btn");
      if (!btn) return;
      const r = btn.getBoundingClientRect();
      const dx = e.clientX - (r.left + r.width / 2);
      const dy = e.clientY - (r.top + r.height / 2);
      btn.style.transform = `translate(${Math.max(-9, Math.min(9, dx * 0.22))}px, ${Math.max(-7, Math.min(7, dy * 0.28))}px)`;
    });
    on(root, "mouseout", (e: MouseEvent) => {
      const btn = (e.target as HTMLElement).closest?.<HTMLElement>(".li-btn");
      if (btn && !btn.contains(e.relatedTarget as Node)) btn.style.transform = "translate(0,0)";
    });

    /* 3B eğilen kartlar: delegasyon (dinamik kartlar için) */
    let tiltedCard: HTMLElement | null = null;
    const resetTilt = () => {
      if (!tiltedCard) return;
      const inner = tiltedCard.querySelector<HTMLElement>(".li-tin");
      // Inline transform'u TEMİZLE (identity yazma): identity kalırsa klavye
      // odağının sınıf tabanlı kalkma efektini sonsuza dek bloklar.
      if (inner) inner.style.transform = "";
      tiltedCard = null;
    };
    on(root, "mousemove", (e: MouseEvent) => {
      const card = (e.target as HTMLElement).closest?.<HTMLElement>(".li-tcard");
      if (!card) {
        resetTilt();
        return;
      }
      if (tiltedCard && tiltedCard !== card) resetTilt();
      tiltedCard = card;
      const inner = card.querySelector<HTMLElement>(".li-tin");
      const glare = card.querySelector<HTMLElement>(".li-glare");
      const r = card.getBoundingClientRect();
      const px = (e.clientX - r.left) / r.width;
      const py = (e.clientY - r.top) / r.height;
      if (inner) inner.style.transform = `rotateX(${(py - 0.5) * -13}deg) rotateY(${(px - 0.5) * 13}deg) translateY(-6px)`;
      if (glare) {
        glare.style.setProperty("--li-gx", px * 100 + "%");
        glare.style.setProperty("--li-gy", py * 100 + "%");
      }
    });
    on(root, "mouseleave", resetTilt);

    /* parçacıklar */
    const cx = canvas.getContext("2d");
    let W = 0, H = 0, DPR = 1;
    const size = () => {
      DPR = Math.min(1.25, window.devicePixelRatio || 1);
      W = canvas.width = stage.clientWidth * DPR;
      H = canvas.height = stage.clientHeight * DPR;
    };
    size();
    on(window, "resize", size);

    type Particle = { x: number; y: number; r: number; vy: number; vx: number; ph: number; star: boolean };
    const P: Particle[] = [];
    const N = fine ? 90 : 50;
    for (let i = 0; i < N; i++) {
      const star = Math.random() < 0.45;
      P.push({
        x: Math.random(),
        y: Math.random(),
        r: star ? 0.6 + Math.random() * 1.1 : 0.8 + Math.random() * 1.8,
        vy: star ? 0.00002 + Math.random() * 0.00004 : 0.00012 + Math.random() * 0.00035,
        vx: (Math.random() - 0.5) * 0.00006,
        ph: Math.random() * 6.28,
        star
      });
    }

    const drawDust = (now: number) => {
      if (!cx) return;
      cx.clearRect(0, 0, W, H);
      for (const p of P) {
        p.y -= p.vy;
        p.x += p.vx + Math.sin(now * 0.0004 + p.ph) * 0.00004;
        if (p.y < -0.02) {
          p.y = 1.02;
          p.x = Math.random();
        }
        if (p.x < -0.02) p.x = 1.02;
        if (p.x > 1.02) p.x = -0.02;

        const dx = p.x - mpx;
        const dy = p.y - mpy;
        const d2 = dx * dx + dy * dy;
        let ox = 0, oy = 0;
        if (fine && d2 < 0.012) {
          const f = (1 - d2 / 0.012) * 0.014;
          ox = (dx / Math.sqrt(d2 + 1e-6)) * f;
          oy = (dy / Math.sqrt(d2 + 1e-6)) * f;
        }

        const tw = p.star ? 0.35 + 0.3 * Math.sin(now * 0.002 + p.ph) : 0.5 + 0.25 * Math.sin(now * 0.0012 + p.ph);
        cx.beginPath();
        cx.arc((p.x + ox) * W, (p.y + oy) * H, p.r * DPR, 0, 6.28);
        cx.fillStyle = p.star
          ? `hsla(40, 30%, 90%, ${tw * 0.8})`
          : `hsla(${(hueNow + ((p.ph * 8) % 24) - 12) | 0}, 88%, 62%, ${tw})`;
        cx.fill();
      }
    };

    /* ana döngü */
    const depths: HTMLElement[] = [...root.querySelectorAll<HTMLElement>("[data-li-depth]")];
    const loop = (now: number) => {
      rafId = 0;
      if (disposed) return;
      if (pausedRef.current || document.hidden) return;
      rafId = window.requestAnimationFrame(loop);

      if (!userLocked && !reduce) {
        tgtT += 0.00035 * autoDir;
        if (tgtT >= 1) {
          tgtT = 1;
          autoDir = -1;
        }
        if (tgtT <= 0) {
          tgtT = 0;
          autoDir = 1;
        }
      }
      const dT = tgtT - curT;
      if (Math.abs(dT) > 0.0005) {
        curT += dT * 0.08;
        // tam ekran gradyan boyaması pahalı: otomatik akışta ~10Hz yeter,
        // kullanıcı kaydırıcıyı sürüklerken 30Hz'e çık
        if (Math.abs(dT) > 0.012 ? (tick & 1) === 0 : tick % 6 === 0) applyT(curT);
      }
      tick++;

      if (fine && !reduce) {
        smx += (mx - smx) * 0.06;
        smy += (my - smy) * 0.06;
        stage.style.transform = `perspective(1300px) rotateX(${(-smy * 1.3).toFixed(2)}deg) rotateY(${(smx * 1.7).toFixed(2)}deg)`;
        depths.forEach((el) => {
          const d = Number(el.dataset.liDepth);
          el.style.transform = `translate3d(${(smx * d).toFixed(1)}px, ${(smy * d * 0.7).toFixed(1)}px, 0)`;
        });
        if (Math.abs(smx - lsx) > 0.006 || Math.abs(smy - lsy) > 0.006) {
          titleShadow();
          lsx = smx;
          lsy = smy;
        }
        if (dot) dot.style.transform = `translate(${cxp}px,${cyp}px) translate(-50%,-50%)`;
        rxp += (cxp - rxp) * 0.16;
        ryp += (cyp - ryp) * 0.16;
        if (ring) ring.style.transform = `translate(${rxp}px,${ryp}px) translate(-50%,-50%)`;
      }
      if (!reduce) drawDust(now);
    };

    const syncSceneFrame = () => {
      const enabled = !reduce && !disposed && !document.hidden && !pausedRef.current;
      if (enabled && !rafId) rafId = window.requestAnimationFrame(loop);
      if (!enabled && rafId) { window.cancelAnimationFrame(rafId); rafId = 0; }
    };
    syncSceneFrameRef.current = syncSceneFrame;
    on(document, "visibilitychange", syncSceneFrame);
    syncSceneFrame();
    if (reduce) {
      titleShadow();
    }

    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(swapTimer);
      cleanups.forEach((dispose) => dispose());
      syncSceneFrameRef.current = () => {};
      journeyResetRef.current = () => {};
    };
  }, []);

  /* ---------- türev görüntü verileri ---------- */
  const tmdbRating = details?.tmdbRating || activeItem.tmdbRating || activeItem.rating || 0;
  const genres = (activeItem.genres?.length ? activeItem.genres : details?.genres || []).slice(0, 3);
  const overview = details?.overview || activeItem.overview || "";
  const runtimeLabel = details?.runtimeLabel || activeItem.runtime || "";
  const certification = activeItem.certification || (activeItem.type === "show" ? "TV" : "16+");
  const leads = details?.leads || [];
  const ensemble = details?.ensemble || [];
  const castCount = leads.length + ensemble.length;
  const similar = details?.similar || [];
  // Devam filmleri: seri yoksa (veya seriden geriye başka film kalmıyorsa)
  // satır hiç render edilmez — boş başlık/boş alan bırakılmaz.
  const collectionRow = useMemo(() => {
    const col = details?.collection;
    if (!col) return null;
    const rest = col.parts.filter((part) => part.tmdbId !== activeItem.tmdbId);
    if (!rest.length) return null;
    return {
      name: col.name,
      currentIndex: col.currentIndex,
      parts: col.parts,
      rest,
      nextId: col.parts[col.currentIndex + 1]?.tmdbId
    };
  }, [details?.collection, activeItem.tmdbId]);
  const titleWords = (activeItem.title || "").split(/\s+/).filter(Boolean);
  let letterDelay = 0;

  return (
    <motion.div
      ref={rootRef}
      className={`living-info${epOpen || shellMode ? " li-sys-cursor" : ""}${directPlaybackRef.current ? " li-direct" : ""}`}
      data-sali-detail-screen="true"
      tabIndex={-1}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.36, ease: [0.16, 1, 0.3, 1] }}
    >
      <style>{LIVING_INFO_CSS}</style>

      {/* sahne */}
      <div className="li-stage" ref={stageRef}>
        <div className="li-sky" />
        {bdLayers.map((layer, layerIndex) => (
          <div
            key={layer.gen}
            className={`li-backdrop ${layer.gen > 0 ? "li-backdrop--fade" : ""}`}
            style={{ backgroundImage: `url("${layer.url}")` }}
            onAnimationEnd={layerIndex === bdLayers.length - 1 ? handleBdFadeEnd : undefined}
          />
        ))}
        <div className="li-horizon" data-li-depth="10" />
        <canvas className="li-dust" ref={dustRef} />
      </div>
      <div className="li-vignette" />
      <div className="li-grain" />

      {/* özel imleç */}
      <div className="li-cursor-ring" ref={ringRef} />
      <div className="li-cursor-dot" ref={dotRef} />

      {/* ============ HERO ============ */}
      <section className="li-hero">
        <header className="li-topbar">
          <span className="li-badge li-badge--solid">{activeItem.type === "show" ? "DİZİ" : "FİLM"}</span>
          {activeItem.studioName && <span className="li-badge">{activeItem.studioName.toUpperCase()}</span>}
          <span className="li-badge li-badge--live">● CANLI REJİ</span>

          <div className="li-cluster">
            {tmdbRating > 0 && (
              <span className="li-rbadge">TMDB <b>{formatRating(tmdbRating)}</b></span>
            )}
            <button type="button" className="li-close" data-hover aria-label="Kapat" onClick={goBack}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
          </div>
        </header>

        <div className="li-lead" data-li-depth="16" key={`lead-${activeItem.id}`}>
          <div className="li-meta">
            {activeItem.year > 0 && (
              <>
                <span>{activeItem.year}</span>
                <span className="li-dot" />
              </>
            )}
            <span>{activeItem.type === "show" ? "DİZİ" : "FİLM"}</span>
            <span className="li-dot" />
            <span className="li-age">{certification}</span>
            {runtimeLabel && (
              <>
                <span className="li-dot" />
                <span>{runtimeLabel}</span>
              </>
            )}
            {genres.length > 0 && <span className="li-gsep">◆</span>}
            {genres.map((genre, index) => (
              <React.Fragment key={genre}>
                {index > 0 && <span className="li-dot" />}
                <span>{genre}</span>
              </React.Fragment>
            ))}
          </div>

          <h1
            ref={titleRef}
            className={`li-title${titleMode === "hold" ? " li-title--hold" : ""}`}
            aria-label={activeItem.title}
            style={{ fontSize: titleFontSize(activeItem.title || "") }}
          >
            {titleMode === "logo" ? (
              <img
                className="li-titlelogo"
                src={pendingLogoUrl}
                alt={activeItem.title}
                decoding="async"
                referrerPolicy="no-referrer"
              />
            ) : titleMode === "hold" ? (
              /* Görünmez yer tutucu: yükseklik ayrılır, harf animasyonu OYNAMAZ —
                 logo gelince "düz yazı sonra logo" takası yaşanmasın */
              titleWords.map((word, wordIndex) => (
                <span className="li-w" key={`hold-${word}-${wordIndex}`}>{word}</span>
              ))
            ) : (
              titleWords.map((word, wordIndex) => (
                <span className="li-w" key={`${word}-${wordIndex}`}>
                  {Array.from(word).map((letter, letterIndex) => {
                    letterDelay += 0.022;
                    return (
                      <span className="li-l" key={letterIndex} style={{ animationDelay: `${(0.06 + letterDelay).toFixed(2)}s` }}>
                        {letter}
                      </span>
                    );
                  })}
                </span>
              ))
            )}
          </h1>

          {details?.tagline && <p className="li-tagline">“{details.tagline}”</p>}

          {overview && <p className="li-desc">{overview}</p>}

          <div className="li-actions" ref={actionsRef}>
            <button type="button" className="li-btn li-btn-play" data-hover data-li-action="true" onClick={() => (activeItem.type === "show" ? openEpisodePicker() : setShellMode("source"))}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                <path d="M8 5v14l11-7z" />
              </svg>
              {activeItem.type === "show"
                ? resumePoint
                  ? `DEVAM ET · S${String(resumePoint.season).padStart(2, "0")}E${String(resumePoint.episode).padStart(2, "0")}`
                  : "BÖLÜMLER"
                : "OYNAT"}
            </button>
            {details?.trailerKey && (
              <button
                type="button"
                className="li-btn li-btn-ghost"
                data-hover
                data-li-action="true"
                onClick={() => window.open(`https://www.youtube.com/watch?v=${details.trailerKey}`, "_blank", "noopener")}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <rect x="2.5" y="5" width="19" height="14" rx="3" />
                  <path d="m10 9.5 5 2.5-5 2.5z" fill="currentColor" stroke="none" />
                </svg>
                FRAGMAN
              </button>
            )}
            {isOriginalItem && (
              <button type="button" className="li-btn li-btn-ghost" data-hover data-li-action="true" onClick={onToggleWatchlist}>
                {isWatchlisted ? (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                    <path d="M20 6 9 17l-5-5" />
                  </svg>
                ) : (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                )}
                {isWatchlisted ? "LİSTEDE" : "LİSTEYE EKLE"}
              </button>
            )}
          </div>
        </div>

        {/* sağ kolon: kadro + yolculuk haritası */}
        <div className="li-side" data-li-depth="30">
        {castCount > 0 && (
          <div className="li-constellation" aria-label="Oyuncu kadrosu" key={`cast-${activeItem.id}`}>
            <div className="li-chead">
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                <circle cx="9" cy="8" r="3.4" />
                <path d="M3.5 20c.6-3.4 2.9-5.2 5.5-5.2S13.9 16.6 14.5 20" />
                <circle cx="17" cy="9" r="2.6" />
                <path d="M15.8 14.6c2.4.2 4.2 1.9 4.7 4.6" />
              </svg>
              <div>
                <h2>OYUNCULAR</h2>
                <div className="li-csub">Tüm kadro sahnede · başroller önde</div>
              </div>
              <span className="li-ccount">{castCount} KİŞİ</span>
            </div>

            <div className="li-ensemble">
              {leads.length > 0 && (
                <div className="li-medrow">
                  {leads.map((person, index) => (
                    <div
                      key={person.id}
                      className={`li-leadm${index === 0 ? " li-first" : ""}`}
                      style={{ ["--i" as string]: index }}
                      tabIndex={0}
                      data-hover
                    >
                      <div
                        className={`li-lav ${AVATAR_CLASSES[index % AVATAR_CLASSES.length]}`}
                        style={person.photoUrl ? { backgroundImage: `url("${person.photoUrl}")` } : undefined}
                      >
                        {index === 0 && <span className="li-btag">BAŞROL</span>}
                        {!person.photoUrl && person.initials}
                      </div>
                      <div className="li-lnm">{person.name}</div>
                      {person.character && <div className="li-lrl">{person.character}</div>}
                    </div>
                  ))}
                  {ensemble.length > 0 && (
                    <button
                      type="button"
                      className="li-leadm li-morechip"
                      style={{ ["--i" as string]: leads.length }}
                      data-hover
                      aria-expanded={castOpen}
                      onClick={() => { setCastOpen((open) => !open); setCastPreview(null); }}
                    >
                      <span className="li-lav">+{ensemble.length}</span>
                      <span className="li-lnm">{castOpen ? "GİZLE" : "TÜM KADRO"}</span>
                    </button>
                  )}
                </div>
              )}

              {ensemble.length > 0 && (
                <div className={`li-castmore${castOpen ? " is-open" : ""}`}>
                  {ensemble.map((person, index) => {
                    const surname = person.name.split(/\s+/).slice(-1)[0] || person.name;
                    return (
                      <div key={person.id} className="li-emem" tabIndex={castOpen ? 0 : -1} data-hover
                        aria-label={`${person.name}${person.character ? ` · ${person.character}` : ""}`}
                        onMouseEnter={() => setCastPreview(person)}
                        onMouseLeave={() => setCastPreview(null)}
                        onFocus={() => setCastPreview(person)}
                        onBlur={() => setCastPreview(null)}>
                        <div
                          className={`li-bav ${AVATAR_CLASSES[index % AVATAR_CLASSES.length]}`}
                          style={person.photoUrl ? { backgroundImage: `url("${person.photoUrl}")` } : undefined}
                        >
                          {!person.photoUrl && person.initials}
                        </div>
                        <div className="li-enm">{surname}</div>
                      </div>
                    );
                  })}
                  <div className="li-castdetail" aria-live="polite">
                    {castPreview && <><b title={castPreview.name}>{castPreview.name}</b><span title={castPreview.character}>{castPreview.character}</span></>}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* yolculuk kaydırıcısı */}
        <div className="li-journey">
          <div className="li-jhead">
            <span className="li-tag">YOLCULUK HARİTASI</span>
            <span className="li-jinfo" ref={jinfoRef}>
              <span className="li-no" ref={jnoRef}>{chapters[0].no}</span>&nbsp;&nbsp;
              <span className="li-cname" ref={jnameRef}>{chapters[0].name}</span>
            </span>
            <span className="li-cdesc" ref={jdescRef}>{chapters[0].desc}</span>
          </div>
          <div
            className="li-jtrack"
            ref={jtrackRef}
            role="slider"
            data-hover
            aria-label="Filmin perdeleri arasında gezin"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={0}
          >
            <span className="li-jseg"><i /></span>
            <span className="li-jseg"><i /></span>
            <span className="li-jseg"><i /></span>
            <span className="li-jseg"><i /></span>
          </div>
          <div className="li-jnote">SÜRÜKLE / TIKLA — SAHNENİN RENK REJİSİ FİLMİN PERDELERİYLE BİRLİKTE DEĞİŞİR</div>
        </div>
        </div>

        <div className="li-exit-hint">ESC / BACKSPACE İLE ÇIK</div>
      </section>

      {(collectionRow || similar.length > 0) && <div className={`li-related${collectionRow && similar.length > 0 ? " li-related--split" : ""}`}>
      {/* ============ DEVAM FİLMLERİ (yalnız seri varsa) ============ */}
      {collectionRow && (
        <section className="li-similar li-seq" key={`seq-${activeItem.id}`}>
          <div className="li-rhead">
            <h2>DEVAM FİLMLERİ</h2>
            <span className="li-sub">
              {collectionRow.name} · {collectionRow.currentIndex + 1}. filmdesin
            </span>
            <span className="li-cnt">{collectionRow.parts.length} FİLM</span>
          </div>
          <div className="li-deck">
            {collectionRow.rest.map((part) => (
              <button
                type="button"
                className="li-tcard"
                key={`col-${part.tmdbId}`}
                data-hover
                data-li-card="true"
                onClick={() =>
                  openSimilar({
                    tmdbId: part.tmdbId,
                    title: part.title,
                    year: part.year,
                    rating: part.rating,
                    posterUrl: part.posterUrl,
                    type: "movie"
                  })
                }
              >
                <div className="li-tin">
                  {part.posterUrl && (
                    <img src={part.posterUrl} alt={part.title} loading="lazy" decoding="async" referrerPolicy="no-referrer" />
                  )}
                  <span className={`li-ordchip${part.tmdbId === collectionRow.nextId ? " li-ordchip--next" : ""}`}>
                    {part.tmdbId === collectionRow.nextId ? "SIRADAKİ" : `${part.order}. FİLM`}
                  </span>
                  {watchedSet.has(`movie-${part.tmdbId}`) && (
                    <span className="li-donechip">✓ İZLENDİ</span>
                  )}
                  {part.rating > 0 && <span className="li-prate">{formatRating(part.rating)}</span>}
                  <div className="li-glare" />
                  <span className="li-ring" />
                </div>
                <div className="li-tmeta">
                  <b>{part.title}</b>
                  <span>{part.year > 0 ? part.year : "Yakında"}</span>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* ============ BENZER YAPIMLAR ============ */}
      {similar.length > 0 && (
        <section className="li-similar" key={`sim-${activeItem.id}`}>
          <div className="li-rhead">
            <h2>BENZER YAPIMLAR</h2>
            <span className="li-sub">kartlar imlece doğru eğilir</span>
            <span className="li-cnt">{similar.length} İÇERİK</span>
          </div>
          <div className="li-deck" ref={deckRef}>
            {similar.map((item) => (
              <button
                type="button"
                className="li-tcard"
                key={`${item.type}-${item.tmdbId}`}
                data-hover
                data-li-card="true"
                onClick={() => openSimilar(item)}
              >
                <div className="li-tin">
                  <img src={item.posterUrl} alt={item.title} loading="lazy" decoding="async" referrerPolicy="no-referrer" />
                  {item.rating > 0 && <span className="li-prate">{formatRating(item.rating)}</span>}
                  <div className="li-glare" />
                  <span className="li-ring" />
                </div>
                <div className="li-tmeta">
                  <b>{item.title}</b>
                  <span>{item.year > 0 ? item.year : "—"}</span>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      </div>}

      {/* ============ BÖLÜM SEÇ (dizi): Ön Gösterim + Nabız ============ */}
      <AnimatePresence>
        {epOpen && (() => {
          const seasons = details?.seasons || [];
          const episodes = epEpisodes || [];
          const tmdbId = activeItem.tmdbId || 0;
          const curve = epCurve;
          const fallbackBg = activeItem.backdropUrl || "";
          const viewWidth = Math.max(200, epUnit.w - 128);
          const trackShift = curve
            ? Math.max(0, Math.min(epFocus * EP_STEP - viewWidth / 2 + EP_TILE / 2, curve.width - viewWidth))
            : 0;
          const focusWatched = Boolean(focusedEpisode && watchedSet.has(episodeWatchedKey(tmdbId, focusedEpisode.seasonNumber, focusedEpisode.number)));
          const focusUpcoming = Boolean(focusedEpisode?.airDate && focusedEpisode.airDate.slice(0, 10) > todayISO);
          const focusNext = Boolean(curve && curve.nextIndex === epFocus && !focusWatched);
          const ghostCount = Math.min(seasons.find((season) => season.number === epSeason)?.episodeCount || 8, 12);
          return (
          <motion.div
            key="li-episodes"
            ref={epShellRef}
            className={`li-epshell${isEpTransitioning ? " is-switching" : ""}`}
            style={{ "--u": `${epUnit.u}px` } as React.CSSProperties}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            aria-busy={epLoading}
            role="dialog"
            aria-label={`${activeItem.title} bölümleri`}
          >
            <div className="li-ep-bg" aria-hidden="true">
              {(epBg.prev || fallbackBg) && (
                <img className="is-prev" src={epBg.prev || fallbackBg} alt="" decoding="async" referrerPolicy="no-referrer" />
              )}
              {(epBg.cur || fallbackBg) && (
                <img key={epBg.cur || "fallback"} className="is-cur" src={epBg.cur || fallbackBg} alt="" decoding="async" referrerPolicy="no-referrer" />
              )}
            </div>
            <div className="li-ep-shade" aria-hidden="true" />

            <div className="li-ep-head">
              <button type="button" className="li-ep-brand" aria-label="Geri" onClick={() => setEpOpen(false)}>
                <span className="li-ep-back" aria-hidden="true">←</span>
                {details?.logoUrl ? (
                  <img className="li-ep-logo" src={details.logoUrl} alt={activeItem.title} decoding="async" referrerPolicy="no-referrer" />
                ) : (
                  <span className="li-ep-name">{activeItem.title}</span>
                )}
              </button>
              <div className="li-ep-seas" ref={epSeasonsRef}>
                <span className="li-ep-seashead" aria-hidden="true">SEZONLAR</span>
                {seasons.length === 0 && <span className="li-ep-sealoading" aria-live="polite">YÜKLENİYOR</span>}
                {seasons.map((season, index) => {
                  const done = Math.min(season.episodeCount, epWatchedBySeason.get(season.number) || 0);
                  const radius = 22;
                  const circumference = 2 * Math.PI * radius;
                  const fraction = season.episodeCount > 0 ? done / season.episodeCount : 0;
                  return (
                    <button
                      key={season.number}
                      type="button"
                      data-season={season.number}
                      className={`li-ep-sea${season.number === epSeason ? " is-on" : ""}`}
                      aria-pressed={season.number === epSeason}
                      onClick={() => {
                        if (season.number === epSeason) return;
                        setEpSeason(season.number);
                        setEpFocus(0);
                      }}
                    >
                      <svg className="li-ep-ring" viewBox="0 0 50 50" aria-hidden="true">
                        <circle className="bgc" cx="25" cy="25" r={radius} />
                        {fraction > 0 && (
                          <circle className="fgc" cx="25" cy="25" r={radius} strokeDasharray={`${(circumference * fraction).toFixed(1)} ${circumference.toFixed(1)}`} />
                        )}
                      </svg>
                      <b className="li-ep-seanum">{season.number}</b>
                      <span className="li-ep-sealab">SEZON {season.number}</span>
                      <svg className="li-ep-seasp" viewBox="0 0 128 20" preserveAspectRatio="none" aria-hidden="true">
                        {epSeasonSparks[index] && <path d={epSeasonSparks[index]} vectorEffect="non-scaling-stroke" />}
                      </svg>
                      <span className="li-ep-seasub">
                        <span>{season.year > 0 ? season.year : ""}</span>
                        <span>{done}/{season.episodeCount} izlendi</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="li-ep-info">
              <div className="li-ep-num" aria-hidden="true">{focusedEpisode ? pad2(focusedEpisode.number) : ""}</div>
              <div className="li-ep-txt">
                {focusedEpisode ? (
                  <>
                    <div className="li-ep-code">
                      SEZON {focusedEpisode.seasonNumber} · BÖLÜM {focusedEpisode.number}
                      {focusWatched ? (
                        <span className="li-ep-chip is-done">İZLENDİ</span>
                      ) : focusUpcoming ? (
                        <span className="li-ep-chip is-soon">YAKINDA</span>
                      ) : focusNext ? (
                        <span className="li-ep-chip is-next">SIRADAKİ</span>
                      ) : null}
                    </div>
                    <h2 className="li-ep-title">{focusedEpisode.title}</h2>
                    <div className="li-ep-meta">
                      {focusedEpisode.runtimeMin > 0 && <span>{focusedEpisode.runtimeMin} dk</span>}
                      {focusedEpisode.airDate && <span>{longEpDate(focusedEpisode.airDate)}</span>}
                      {focusedEpisode.rating > 0 && <span><span className="li-ep-star">★</span> {focusedEpisode.rating.toFixed(1)}</span>}
                    </div>
                    {focusedEpisode.overview && <p className="li-ep-ov">{focusedEpisode.overview}</p>}
                    <button
                      type="button"
                      className="li-ep-play"
                      disabled={focusUpcoming || epLoading || focusedEpisode.seasonNumber !== epSeason}
                      onClick={() => selectEpisode(focusedEpisode)}
                    >
                      <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M4 2.5v11l9-5.5z" /></svg>
                      {focusUpcoming ? "Henüz yayınlanmadı" : focusNext ? "Devam Et" : focusWatched ? "Tekrar İzle" : "Oynat"}
                    </button>
                  </>
                ) : (
                  <>
                    <div className="li-ep-code">SEZON {epSeason}</div>
                    <h2 className="li-ep-title">{activeItem.title}</h2>
                    <div className="li-ep-meta"><span>{epLoading ? "Bölümler yükleniyor" : "Bölüm verisi bulunamadı"}</span></div>
                  </>
                )}
              </div>
            </div>

            <div className="li-ep-rail">
              {episodes.length === 0 && !epLoading ? (
                <div className="li-ep-empty">BÖLÜM VERİSİ BULUNAMADI</div>
              ) : (
                <div
                  className="li-ep-track"
                  style={{ width: `calc(var(--u) * ${curve ? curve.width : ghostCount * EP_STEP})`, transform: `translateX(${(-trackShift * epUnit.u).toFixed(2)}px)` }}
                >
                  {curve && (
                    <svg
                      className="li-ep-curve"
                      viewBox={`0 0 ${curve.width} ${EP_CURVE_H}`}
                      width={curve.width * epUnit.u}
                      height={EP_CURVE_H * epUnit.u}
                      aria-hidden="true"
                    >
                      <defs>
                        <linearGradient id="li-ep-fill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0" style={{ stopColor: "rgb(var(--li-accentRGB))", stopOpacity: 0.32 }} />
                          <stop offset="1" style={{ stopColor: "rgb(var(--li-accentRGB))", stopOpacity: 0 }} />
                        </linearGradient>
                        <clipPath id="li-ep-lit">
                          <rect x="-60" y="-40" width={Math.max(0, curve.litX + 60)} height={EP_CURVE_H + 80} />
                        </clipPath>
                      </defs>
                      <path
                        d={`${curve.path} L${curve.points[curve.points.length - 1][0]},${EP_CURVE_H} L${curve.points[0][0]},${EP_CURVE_H} Z`}
                        fill="url(#li-ep-fill)"
                        clipPath="url(#li-ep-lit)"
                      />
                      <path d={curve.path} fill="none" stroke="rgba(246,239,226,.34)" strokeWidth="2.5" />
                      <path className="li-ep-cglow" d={curve.path} clipPath="url(#li-ep-lit)" />
                      <path className="li-ep-clit" d={curve.path} clipPath="url(#li-ep-lit)" />
                      {curve.peak >= 0 && (
                        <g transform={`translate(${curve.points[curve.peak][0]},${curve.points[curve.peak][1] - 40})`} style={{ pointerEvents: "none" }}>
                          <rect x="-40" y="-13" width="80" height="22" rx="6" fill="#eec06a" />
                          <text y="3" fill="#0b0a08" fontSize="11" fontWeight="600" textAnchor="middle" letterSpacing="1.5">ZİRVE</text>
                        </g>
                      )}
                      {curve.points.map((point, index) => {
                        const episode = episodes[index];
                        const isFocus = index === epFocus;
                        const isWatchedPoint = curve.watched[index];
                        const isNextPoint = index === curve.nextIndex;
                        return (
                          <g
                            key={`${episode.seasonNumber}-${episode.number}`}
                            onMouseEnter={() => { if (epFocus !== index) setEpFocus(index); }}
                            onClick={() => { if (!epLoading && episode.seasonNumber === epSeason) selectEpisode(episode); }}
                          >
                            <line x1={point[0]} x2={point[0]} y1={point[1] + 10} y2={EP_CURVE_H} stroke="rgba(246,239,226,.16)" strokeDasharray="2 4" />
                            {isNextPoint && (
                              <circle className="li-ep-pulse" cx={point[0]} cy={point[1]} r="7" />
                            )}
                            <circle
                              className={`li-ep-pt${isWatchedPoint ? " is-w" : ""}${isNextPoint ? " is-n" : ""}`}
                              cx={point[0]}
                              cy={point[1]}
                              r={isFocus ? 10 : 6}
                            />
                            <text
                              x={point[0]}
                              y={point[1] - 15}
                              fill={isFocus ? "#fff" : "rgba(246,239,226,.7)"}
                              fontSize={isFocus ? 16 : 13}
                              textAnchor="middle"
                            >
                              {episode.rating > 0 ? episode.rating.toFixed(1) : "–"}
                            </text>
                            <rect x={point[0] - EP_TILE / 2} y="0" width={EP_TILE} height={EP_CURVE_H} fill="transparent" />
                          </g>
                        );
                      })}
                    </svg>
                  )}
                  <div className="li-ep-tiles">
                    {episodes.length === 0
                      ? Array.from({ length: ghostCount }, (_, index) => <div key={index} className="li-ep-tile li-ep-tile--ghost" />)
                      : episodes.map((episode, index) => {
                          const isWatchedTile = Boolean(curve?.watched[index]);
                          const isUpcomingTile = Boolean(episode.airDate && episode.airDate.slice(0, 10) > todayISO);
                          return (
                            <button
                              key={`${episode.seasonNumber}-${episode.number}`}
                              type="button"
                              data-ep-index={index}
                              className={`li-ep-tile${index === epFocus ? " is-focus" : ""}${isWatchedTile ? " is-watched" : ""}${isUpcomingTile ? " is-upcoming" : ""}${episode.stillUrl ? "" : " is-blank"}`}
                              aria-label={`${episode.number}. bölüm: ${episode.title}`}
                              onMouseMove={() => { if (epFocus !== index) setEpFocus(index); }}
                              onClick={() => { if (!epLoading && episode.seasonNumber === epSeason) selectEpisode(episode); }}
                            >
                              {episode.stillUrl && (
                                <img src={episode.stillUrl} alt="" loading={index < 12 ? "eager" : "lazy"} decoding="async" referrerPolicy="no-referrer" />
                              )}
                              <span className="li-ep-tno">{pad2(episode.number)}</span>
                              {isWatchedTile && <span className="li-ep-tck" aria-hidden="true">✓</span>}
                              {isUpcomingTile && <span className="li-ep-tsoon">YAKINDA</span>}
                              {isWatchedTile && <span className="li-ep-tbar" aria-hidden="true" />}
                            </button>
                          );
                        })}
                  </div>
                </div>
              )}
            </div>

            {curve && (
              <div className="li-ep-sum">
                <span>SEZON <b>{epSeason}</b></span>
                {curve.avg > 0 && <span>ORTALAMA <b className="li-ep-star">★ {curve.avg.toFixed(1)}</b></span>}
                {curve.peak >= 0 && <span>ZİRVE <b>B{pad2(episodes[curve.peak].number)} · {episodes[curve.peak].rating.toFixed(1)}</b></span>}
                <span>İZLENDİ <b>{curve.watchedCount}/{episodes.length}</b></span>
              </div>
            )}
            <div className="li-ep-hint">← → BÖLÜM · ↑ ↓ SEZON · ENTER OYNAT · ESC GERİ</div>
          </motion.div>
          );
        })()}
      </AnimatePresence>

      {/* ============ OYNATMA KABUĞU ============ */}
      <AnimatePresence>
        {shellMode && (
          <DetailView
            media={activeItem}
            isWatchlisted={isOriginalItem ? isWatchlisted : false}
            onToggleWatchlist={isOriginalItem ? onToggleWatchlist : () => {}}
            onClose={() => {
              // Seri içinden doğrudan oynatıldıysa bilgi ekranına düşme: kabuk
              // üstte kalırken bütün katman kapanır, kullanıcı seriye döner.
              if (directPlaybackRef.current) { onClose(); return; }
              // Bölüm seçilmiş ama oynatıcı hiç açılmamışsa (kaynaktan
              // vazgeçildi) panele geri dön — akış kopmasın.
              const cameFromPicker = shellMode === "source" && Boolean(shellEpisode);
              const played = shellPlayedRef.current;
              setShellMode(null);
              setShellEpisode(null);
              if (cameFromPicker && !played) setEpOpen(true);
            }}
            onOpenPlayer={onOpenPlayer}
            onResolveRealDebrid={onResolveRealDebrid}
            isExternalPlayerOpen={isExternalPlayerOpen}
            sourceCenterOnly={shellMode === "source"}
            initialEpisode={
              shellMode === "source" && shellEpisode
                ? {
                    seasonNumber: shellEpisode.seasonNumber,
                    episodeNumber: shellEpisode.number,
                    episodeTitle: shellEpisode.title,
                    stillUrl: shellEpisode.stillUrl,
                    airDate: shellEpisode.airDate,
                    runtimeMin: shellEpisode.runtimeMin
                  }
                : undefined
            }
          />
        )}
      </AnimatePresence>
    </motion.div>
  );
};

export default LivingInfoView;
