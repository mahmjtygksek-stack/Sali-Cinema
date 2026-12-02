import React, {
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Film,
  Sparkles,
  Star,
} from "lucide-react";
import { Collection, Media } from "../types";
import {
  getWatchedSnapshot,
  subscribeWatched,
  watchedKeyOf,
} from "../services/watchedStore";

type FilmSeriesCollectionChronicleProps = {
  collection: Collection;
  items: Media[];
  focusedIndex: number;
  isLoading: boolean;
  onBack: () => void;
  onSelectMedia: (media: Media) => void;
};

const formatRating = (rating?: number) => (
  rating && Number.isFinite(rating) ? rating.toFixed(1) : "—"
);

const collectionYears = (items: Media[]) => {
  const years = items
    .map((item) => Number(item.year || 0))
    .filter((year) => Number.isFinite(year) && year > 0)
    .sort((a, b) => a - b);
  if (!years.length) return "ARŞİV";
  return years[0] === years[years.length - 1]
    ? String(years[0])
    : `${years[0]}—${years[years.length - 1]}`;
};

const collectionSpanLabel = (items: Media[]) => {
  const years = items
    .map((item) => Number(item.year || 0))
    .filter((year) => Number.isFinite(year) && year > 0)
    .sort((a, b) => a - b);
  if (years.length < 2) return "TEK DÖNEM";
  return `${Math.max(1, years[years.length - 1] - years[0])} YIL`;
};

const averageRating = (items: Media[]) => {
  const ratings = items
    .map((item) => Number(item.rating || 0))
    .filter((rating) => Number.isFinite(rating) && rating > 0);
  if (!ratings.length) return 0;
  return ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length;
};

const posterVariant = (url: string | undefined) => {
  if (!url) return "";
  if (url.startsWith("/film-series/parts/posters/")) {
    return url.replace("/film-series/parts/posters/", "/film-series/thumbs/parts/");
  }
  return url;
};

const COLLECTION_ARCHIVE_SHELF_CSS = `
@keyframes fscc-enter {
  from { opacity: .4; transform: translateY(10px); }
  to { opacity: 1; transform: translateY(0); }
}
@keyframes fscc-card-in {
  from { opacity: 0; transform: translateY(12px); }
  to { opacity: 1; transform: translateY(0); }
}

.fscc {
  --fscc-mint: #58e7d2;
  --fscc-mint-rgb: 88, 231, 210;
  --fscc-gold: #b99a62;
  --fscc-ivory: #eeeae1;
  position: relative;
  width: 100%;
  padding: 18px clamp(22px,3.1vw,50px) 68px clamp(88px,6.7vw,132px);
  color: var(--fscc-ivory);
}
.fscc * { box-sizing: border-box; }
.fscc-shell {
  position: relative;
  isolation: isolate;
  height: clamp(650px, calc(100vh - 148px), 780px);
  min-height: 650px;
  overflow: hidden;
  border: 1px solid rgba(109,174,160,.18);
  border-radius: 25px;
  background: #020706;
  box-shadow: 0 34px 110px rgba(0,0,0,.48), inset 0 1px rgba(255,255,255,.025);
  animation: fscc-enter .4s cubic-bezier(.22,1,.36,1) both;
}
.fscc-world {
  position: absolute;
  inset: 0;
  z-index: -4;
}
.fscc-world img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center 35%;
  filter: saturate(.58) contrast(1.14) brightness(.42);
  opacity: .33;
}
.fscc-world::after {
  content: "";
  position: absolute;
  inset: 0;
  background:
    linear-gradient(90deg, #020706 0%, rgba(2,7,6,.79) 27%, rgba(2,7,6,.38) 65%, #020706 100%),
    linear-gradient(0deg, #020706 0%, rgba(2,7,6,.45) 38%, rgba(2,7,6,.72) 100%);
}
.fscc-runes {
  position: absolute;
  z-index: -1;
  inset: 20% 0 8%;
  pointer-events: none;
  opacity: .22;
  background:
    radial-gradient(ellipse at 50% 62%, rgba(var(--fscc-mint-rgb),.11), transparent 33%),
    repeating-linear-gradient(90deg, transparent 0 13%, rgba(255,255,255,.022) 13.1% 13.25%);
  mask-image: linear-gradient(180deg, transparent, #000 20%, #000 83%, transparent);
}

.fscc-top {
  position: absolute;
  z-index: 15;
  top: 20px;
  right: 25px;
  left: 25px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
}
.fscc-back {
  min-height: 34px;
  display: inline-flex;
  align-items: center;
  gap: 9px;
  border: 1px solid rgba(255,255,255,.09);
  border-radius: 8px;
  background: rgba(2,8,7,.7);
  padding: 0 12px;
  color: rgba(255,255,255,.45);
  font: inherit;
  font-size: 7px;
  font-weight: 950;
  letter-spacing: .13em;
  cursor: pointer;
  transition: border-color .18s ease, color .18s ease, background .18s ease;
}
.fscc-back:hover,
.fscc-back:focus-visible {
  border-color: rgba(var(--fscc-mint-rgb),.42);
  color: #fff;
  background: rgba(var(--fscc-mint-rgb),.06);
  outline: none;
}
.fscc-top-meta {
  display: flex;
  align-items: center;
  gap: 8px;
}
.fscc-pill {
  min-height: 28px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border: 1px solid rgba(255,255,255,.09);
  border-radius: 999px;
  background: rgba(2,8,7,.64);
  padding: 0 11px;
  color: rgba(255,255,255,.45);
  font-size: 7px;
  font-weight: 950;
  letter-spacing: .1em;
}
.fscc-pill.current {
  border-color: rgba(var(--fscc-mint-rgb),.25);
  color: var(--fscc-mint);
}

.fscc-intro {
  position: absolute;
  z-index: 8;
  top: 76px;
  right: 39px;
  left: 39px;
  min-height: 167px;
  display: grid;
  grid-template-columns: minmax(360px,1fr) minmax(270px,36%);
  gap: clamp(30px,5vw,90px);
}
.fscc-copy {
  min-width: 0;
  padding-left: 9px;
}
.fscc-kicker {
  display: flex;
  align-items: center;
  gap: 8px;
  color: rgba(var(--fscc-mint-rgb),.7);
  font-size: 7px;
  font-weight: 950;
  letter-spacing: .18em;
}
.fscc-kicker::before,
.fscc-kicker::after {
  content: "";
  width: 34px;
  height: 1px;
  background: linear-gradient(90deg, transparent, currentColor);
}
.fscc-kicker::after { transform: scaleX(-1); }
.fscc-title {
  overflow: hidden;
  margin: 12px 0 0;
  color: #f2eee6;
  font-family: Georgia, "Times New Roman", serif;
  font-size: clamp(32px,3.1vw,54px);
  font-weight: 400;
  line-height: .98;
  letter-spacing: -.04em;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.fscc-description {
  display: -webkit-box;
  overflow: hidden;
  max-width: 600px;
  margin: 13px 0 0;
  color: rgba(255,255,255,.43);
  font-size: 9px;
  line-height: 1.62;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}
.fscc-metrics {
  max-width: 610px;
  display: grid;
  grid-template-columns: repeat(4,minmax(0,1fr));
  gap: 9px;
  margin-top: 16px;
}
.fscc-metric {
  min-width: 0;
  border: 1px solid rgba(255,255,255,.07);
  border-radius: 9px;
  background: rgba(2,8,7,.53);
  padding: 10px 12px;
}
.fscc-metric b {
  display: block;
  overflow: hidden;
  color: rgba(255,255,255,.82);
  font-size: 13px;
  font-weight: 950;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.fscc-metric span {
  display: block;
  margin-top: 5px;
  color: rgba(255,255,255,.26);
  font-size: 5.5px;
  font-weight: 950;
  letter-spacing: .12em;
  white-space: nowrap;
}

.fscc-curator {
  position: relative;
  align-self: start;
  min-height: 116px;
  display: grid;
  grid-template-columns: 92px minmax(0,1fr);
  overflow: hidden;
  border: 1px solid rgba(189,164,104,.36);
  clip-path: polygon(4% 0,96% 0,100% 10%,100% 90%,96% 100%,4% 100%,0 90%,0 10%);
  background: linear-gradient(110deg, rgba(12,15,12,.94), rgba(4,10,8,.86));
  box-shadow: 0 16px 35px rgba(0,0,0,.32);
}
.fscc-curator-media {
  position: relative;
  overflow: hidden;
}
.fscc-curator-media img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center 22%;
  filter: sepia(.18) saturate(.7) contrast(1.08) brightness(.68);
}
.fscc-curator-media::after {
  content: "";
  position: absolute;
  inset: 0;
  background: linear-gradient(90deg, transparent 52%, rgba(6,10,8,.9));
}
.fscc-curator-copy {
  min-width: 0;
  padding: 18px 18px 14px 10px;
}
.fscc-curator-copy small {
  color: rgba(var(--fscc-mint-rgb),.58);
  font-size: 6px;
  font-weight: 950;
  letter-spacing: .17em;
}
.fscc-curator-copy p {
  display: -webkit-box;
  overflow: hidden;
  margin: 10px 0 0;
  color: rgba(255,255,255,.45);
  font-family: Georgia, "Times New Roman", serif;
  font-size: 9px;
  font-style: italic;
  line-height: 1.48;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
}
.fscc-signature {
  display: block;
  margin-top: 8px;
  color: rgba(194,163,99,.6);
  font-family: Georgia, serif;
  font-size: 8px;
  font-style: italic;
  text-align: right;
}

.fscc-shelf {
  position: absolute;
  z-index: 9;
  top: 258px;
  bottom: 57px;
  left: 50%;
  width: min(calc(100% - 76px), 1050px);
  transform: translateX(-50%);
}
.fscc-case {
  position: absolute;
  inset: 0 0 34px;
  overflow: visible;
  border: 1px solid rgba(187,159,96,.42);
  border-radius: 28px 28px 9px 9px;
  background:
    linear-gradient(90deg, rgba(143,113,58,.1), transparent 8% 92%, rgba(143,113,58,.1)),
    linear-gradient(0deg, rgba(4,9,7,.96), rgba(5,11,9,.75));
  box-shadow:
    inset 0 0 0 5px rgba(14,13,9,.84),
    inset 0 0 0 7px rgba(173,143,79,.13),
    0 22px 50px rgba(0,0,0,.55);
}
.fscc-case::before {
  content: "";
  position: absolute;
  right: 19px;
  bottom: 17px;
  left: 19px;
  height: 10px;
  border: 1px solid rgba(var(--fscc-mint-rgb),.22);
  border-radius: 50%;
  background: radial-gradient(ellipse, rgba(var(--fscc-mint-rgb),.14), rgba(2,8,7,.72) 72%);
  box-shadow: 0 0 17px rgba(var(--fscc-mint-rgb),.11);
}
.fscc-case::after {
  content: "";
  position: absolute;
  z-index: -1;
  right: 3%;
  bottom: -29px;
  left: 3%;
  height: 42px;
  border: 1px solid rgba(161,135,79,.27);
  border-radius: 0 0 48% 48% / 0 0 80% 80%;
  background: linear-gradient(0deg, #030604, #15140f 36%, #050706 39% 67%, #18150f 70%, #050706);
  box-shadow: 0 16px 28px rgba(0,0,0,.68), inset 0 2px rgba(211,183,115,.12);
}
.fscc-rail {
  position: absolute;
  inset: 22px 25px 33px;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
  overscroll-behavior-x: contain;
}
.fscc-rail::-webkit-scrollbar { display: none; }
.fscc-track {
  min-width: 100%;
  width: max-content;
  height: 100%;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  gap: clamp(14px,2vw,27px);
  padding: 3px 18px 8px;
}
.fscc-card {
  position: relative;
  flex: 0 0 clamp(158px,15.2vw,218px);
  height: calc(100% - 4px);
  max-height: 328px;
  min-height: 245px;
  margin: 0;
  border: 0;
  background: transparent;
  padding: 0;
  color: white;
  text-align: left;
  cursor: pointer;
  animation: fscc-card-in .38s cubic-bezier(.22,1,.36,1) both;
  animation-delay: calc(var(--fscc-index) * 45ms);
}
.fscc-frame {
  position: absolute;
  inset: 0;
  overflow: hidden;
  border: 1px solid rgba(187,158,96,.45);
  clip-path: polygon(7% 0,93% 0,100% 5%,100% 96%,94% 100%,6% 100%,0 96%,0 5%);
  background: #080a08;
  box-shadow: 0 17px 36px rgba(0,0,0,.58), 0 0 0 5px rgba(11,12,9,.82);
  transition: border-color .18s ease, box-shadow .18s ease, transform .18s ease, filter .18s ease;
}
.fscc-frame::before {
  content: "";
  position: absolute;
  inset: 4px;
  z-index: 4;
  pointer-events: none;
  border: 1px solid rgba(255,255,255,.08);
  clip-path: inherit;
}
.fscc-card img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center;
  filter: saturate(.7) contrast(1.07) brightness(.72);
  transition: filter .18s ease;
}
.fscc-shade {
  position: absolute;
  inset: 0;
  background: linear-gradient(180deg, transparent 58%, rgba(2,5,4,.3) 71%, rgba(2,5,4,.94));
}
.fscc-order {
  position: absolute;
  z-index: 5;
  top: 13px;
  left: 14px;
  display: grid;
  width: 26px;
  height: 26px;
  place-items: center;
  border: 1px solid rgba(190,161,99,.35);
  border-radius: 50%;
  color: rgba(225,205,159,.75);
  background: rgba(3,7,5,.62);
  font: 900 8px/1 ui-monospace, SFMono-Regular, Menlo, monospace;
}
.fscc-card-copy {
  position: absolute;
  z-index: 5;
  right: 14px;
  bottom: 13px;
  left: 14px;
}
.fscc-card-copy b {
  display: -webkit-box;
  overflow: hidden;
  color: rgba(255,255,255,.84);
  font-size: 8px;
  font-weight: 900;
  line-height: 1.22;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}
.fscc-card-copy span {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 6px;
  color: rgba(255,255,255,.39);
  font: 800 6.5px/1 ui-monospace, SFMono-Regular, Menlo, monospace;
}
.fscc-card-copy .rating { color: var(--fscc-gold); }
.fscc-watched {
  position: absolute;
  z-index: 6;
  top: 13px;
  right: 13px;
  width: 22px;
  height: 22px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  color: #02100d;
  background: var(--fscc-mint);
}
.fscc-card:hover .fscc-frame { border-color: rgba(var(--fscc-mint-rgb),.55); }
.fscc-card:hover img { filter: saturate(.9) brightness(.83); }
.fscc-card.is-focused .fscc-frame {
  border-color: var(--fscc-mint);
  box-shadow:
    0 0 0 2px rgba(var(--fscc-mint-rgb),.19),
    0 0 32px rgba(var(--fscc-mint-rgb),.2),
    0 20px 42px rgba(0,0,0,.72);
  transform: translateY(-4px);
}
.fscc-card.is-focused img { filter: saturate(.96) contrast(1.04) brightness(.88); }
.fscc-card.is-focused .fscc-order {
  border-color: rgba(var(--fscc-mint-rgb),.55);
  color: var(--fscc-mint);
  box-shadow: 0 0 14px rgba(var(--fscc-mint-rgb),.14);
}
.fscc-card.is-focused .fscc-card-copy b { color: #fff; }
.fscc-card.is-focused .fscc-card-copy span { color: var(--fscc-mint); }

.fscc-legend {
  position: absolute;
  z-index: 14;
  right: 31px;
  bottom: 14px;
  left: 31px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 16px;
  color: rgba(255,255,255,.31);
  font-size: 6px;
  font-weight: 950;
  letter-spacing: .13em;
}
.fscc-legend kbd {
  min-width: 27px;
  min-height: 22px;
  display: inline-grid;
  place-items: center;
  border: 1px solid rgba(255,255,255,.1);
  border-radius: 4px;
  color: rgba(255,255,255,.62);
  background: rgba(2,7,6,.72);
  font: 900 7px/1 ui-monospace, SFMono-Regular, Menlo, monospace;
}
.fscc-legend .mint { color: rgba(var(--fscc-mint-rgb),.65); }
.fscc-loading,
.fscc-empty {
  position: absolute;
  z-index: 20;
  top: 47%;
  right: 10%;
  left: 10%;
  border: 1px solid rgba(255,255,255,.07);
  border-radius: 15px;
  background: rgba(2,8,7,.86);
  padding: 28px;
  color: rgba(255,255,255,.43);
  text-align: center;
  font-size: 9px;
  font-weight: 900;
  letter-spacing: .1em;
}
.fscc-loading {
  background: linear-gradient(100deg,rgba(2,8,7,.82) 35%,rgba(var(--fscc-mint-rgb),.09) 50%,rgba(2,8,7,.82) 65%);
  background-size: 220% 100%;
  animation: fscc-shimmer 1.35s ease infinite;
}
@keyframes fscc-shimmer { to { background-position: -120% 0; } }

@media (max-width: 1180px) {
  .fscc { padding-right: 18px; padding-left: 90px; }
  .fscc-shell { height: 680px; min-height: 680px; }
  .fscc-intro { grid-template-columns: minmax(330px,1fr) minmax(240px,34%); gap: 28px; }
  .fscc-title { font-size: clamp(30px,3.4vw,46px); }
  .fscc-curator { grid-template-columns: 76px minmax(0,1fr); }
  .fscc-shelf { top: 250px; width: min(calc(100% - 56px),930px); }
  .fscc-card { flex-basis: clamp(150px,16vw,198px); }
}
@media (max-width: 900px) {
  .fscc { padding: 12px 12px 52px; }
  .fscc-shell { height: 840px; min-height: 840px; border-radius: 19px; }
  .fscc-top { top: 13px; right: 14px; left: 14px; }
  .fscc-top-meta .fscc-pill:not(.current) { display: none; }
  .fscc-intro {
    top: 62px;
    right: 19px;
    left: 19px;
    grid-template-columns: 1fr;
    gap: 12px;
  }
  .fscc-title { font-size: clamp(28px,7vw,43px); }
  .fscc-description { -webkit-line-clamp: 2; }
  .fscc-metrics { grid-template-columns: repeat(3,1fr); }
  .fscc-metric:last-child { display: none; }
  .fscc-curator { display: none; }
  .fscc-shelf { top: 265px; bottom: 55px; width: calc(100% - 30px); }
  .fscc-track { justify-content: flex-start; }
  .fscc-card { flex-basis: 190px; max-height: 390px; }
}
@media (prefers-reduced-motion: reduce) {
  .fscc *, .fscc *::before, .fscc *::after { animation: none !important; transition: none !important; scroll-behavior: auto !important; }
}
`;

export const FilmSeriesCollectionChronicle: React.FC<FilmSeriesCollectionChronicleProps> = ({
  collection,
  items,
  focusedIndex,
  isLoading,
  onBack,
  onSelectMedia,
}) => {
  const watchedSet = useSyncExternalStore(
    subscribeWatched,
    getWatchedSnapshot,
    getWatchedSnapshot,
  );
  const safeFocusedIndex = Math.min(
    Math.max(focusedIndex, 0),
    Math.max(0, items.length - 1),
  );
  const railRef = useRef<HTMLDivElement>(null);
  const years = useMemo(() => collectionYears(items), [items]);
  const spanLabel = useMemo(() => collectionSpanLabel(items), [items]);
  const rating = useMemo(() => averageRating(items), [items]);
  const backdrop = collection.backdropUrl || items[0]?.backdropUrl || collection.posterUrl || "";
  const curatorImage = items[0]?.posterUrl || collection.posterUrl || backdrop;

  useLayoutEffect(() => {
    const rail = railRef.current;
    const card = rail?.querySelector<HTMLElement>(`[data-fscc-index="${safeFocusedIndex}"]`);
    if (!rail || !card) return;
    const frame = window.requestAnimationFrame(() => {
      const target = Math.max(
        0,
        Math.min(
          rail.scrollWidth - rail.clientWidth,
          card.offsetLeft - (rail.clientWidth - card.offsetWidth) / 2,
        ),
      );
      rail.scrollTo({
        left: target,
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [safeFocusedIndex, items.length]);

  return (
    <section className="fscc" aria-label={`${collection.title} arşiv rafı`}>
      <style>{COLLECTION_ARCHIVE_SHELF_CSS}</style>
      <div className="fscc-shell">
        {backdrop && <div className="fscc-world" aria-hidden="true"><img src={backdrop} alt="" loading="eager" decoding="async" fetchPriority="high" referrerPolicy="no-referrer" /></div>}
        <div className="fscc-runes" aria-hidden="true" />

        <header className="fscc-top">
          <button type="button" className="fscc-back" onClick={onBack}><ArrowLeft size={12} /> ANA SAYFAYA DÖN</button>
          <div className="fscc-top-meta">
            <span className="fscc-pill current"><Film size={9} /> {items.length} FİLM</span>
            <span className="fscc-pill">{years}</span>
            <span className="fscc-pill">KRONOLOJİK</span>
          </div>
        </header>

        <div className="fscc-intro">
          <div className="fscc-copy">
            <div className="fscc-kicker"><Sparkles size={9} /> ORTA DÜNYA ARŞİVİ</div>
            <h1 className="fscc-title">{collection.title}</h1>
            {collection.description && <p className="fscc-description">{collection.description}</p>}
            <div className="fscc-metrics">
              <div className="fscc-metric"><b>{items.length}</b><span>FİLM</span></div>
              <div className="fscc-metric"><b>{items.length ? `${items.length * 9}+` : "—"}</b><span>SAAT İÇERİK</span></div>
              <div className="fscc-metric"><b>{years}</b><span>SİNEMA DÖNEMİ</span></div>
              <div className="fscc-metric"><b>{formatRating(rating)}</b><span>SERİ PUANI</span></div>
            </div>
          </div>

          <aside className="fscc-curator">
            <div className="fscc-curator-media">{curatorImage && <img src={curatorImage} alt="" loading="eager" decoding="async" referrerPolicy="no-referrer" />}</div>
            <div className="fscc-curator-copy">
              <small>KÜRATÖRÜN NOTU</small>
              <p>“Büyük eserler, izleyenleri değil; onları zamanın dışına taşıyanları arar.”</p>
              <span className="fscc-signature">Sali Cinema Arşivi</span>
            </div>
          </aside>
        </div>

        {items.length > 0 ? (
          <div className="fscc-shelf">
            <div className="fscc-case">
              <div className="fscc-rail" ref={railRef}>
                <div className="fscc-track">
                  {items.map((media, index) => {
                    const focused = index === safeFocusedIndex;
                    const watched = watchedSet.has(watchedKeyOf(media));
                    const poster = posterVariant(media.posterUrl || media.backdropUrl || collection.posterUrl);
                    return (
                      <button
                        type="button"
                        tabIndex={-1}
                        key={media.id}
                        id={focused ? "is-focused-card" : undefined}
                        data-fscc-index={index}
                        className={`fscc-card focused-card-index-${index}${focused ? " is-focused" : ""}`}
                        style={{ ["--fscc-index" as string]: index }}
                        onClick={() => onSelectMedia(media)}
                        aria-current={focused ? "true" : undefined}
                        aria-label={`${media.title} filmini aç`}
                      >
                        <span className="fscc-frame">
                          {poster && <img src={poster} alt="" loading={Math.abs(index - safeFocusedIndex) <= 5 ? "eager" : "lazy"} decoding="async" fetchPriority={Math.abs(index - safeFocusedIndex) <= 1 ? "high" : "auto"} referrerPolicy="no-referrer" />}
                          <span className="fscc-shade" />
                          <span className="fscc-order">{String(index + 1).padStart(2, "0")}</span>
                          {watched && <span className="fscc-watched"><Check size={10} strokeWidth={3} /></span>}
                          <span className="fscc-card-copy">
                            <b>{media.title}</b>
                            <span>{media.year || "—"}{media.rating > 0 && <span className="rating"><Star size={7} fill="currentColor" /> {formatRating(media.rating)}</span>}</span>
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        ) : isLoading ? (
          <div className="fscc-loading">KOLEKSİYON AFİŞLERİ HAZIRLANIYOR…</div>
        ) : (
          <div className="fscc-empty">BU KOLEKSİYONDA GÖSTERİLECEK FİLM BULUNAMADI.</div>
        )}

        <div className="fscc-legend">
          <kbd>← →</kbd><span className="mint">RAF ARASINDA GEZİN</span>
          <kbd>ENTER</kbd><span>SEÇ / AÇ</span>
          <span>{spanLabel} SİNEMA YOLCULUĞU</span>
          <ArrowRight size={10} />
        </div>
      </div>
    </section>
  );
};

export default FilmSeriesCollectionChronicle;
