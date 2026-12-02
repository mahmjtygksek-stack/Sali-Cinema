import React, {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  Check,
  Film,
  Play,
  Sparkles,
  Star,
} from "lucide-react";
import { Collection, Media } from "../types";
import {
  getWatchedSnapshot,
  subscribeWatched,
  watchedKeyOf,
} from "../services/watchedStore";

type FilmSeriesLivingArchiveProps = {
  items: Collection[];
  focusedIndex: number;
  focusedFilmIndex: number;
  isRowFocused: boolean;
  onFocusIndex: (index: number) => void;
  onFocusFilmIndex: (index: number) => void;
  onSelectCollection: (collection: Collection, index: number) => void;
  onOpenAll: () => void;
};

const BACKDROP_SETTLE_DELAY_MS = 110;

const collectionFilms = (collection: Collection): Media[] => (
  Array.isArray(collection.mediaItems) ? collection.mediaItems : []
);

const collectionYears = (films: Media[]) => {
  const years = films
    .map((film) => Number(film.year || 0))
    .filter((year) => Number.isFinite(year) && year > 0)
    .sort((a, b) => a - b);
  if (!years.length) return "ARŞİV";
  if (years[0] === years[years.length - 1]) return String(years[0]);
  return `${years[0]}—${years[years.length - 1]}`;
};

const collectionAverage = (films: Media[]) => {
  const ratings = films
    .map((film) => Number(film.rating || 0))
    .filter((rating) => Number.isFinite(rating) && rating > 0);
  if (!ratings.length) return 0;
  return ratings.reduce((total, rating) => total + rating, 0) / ratings.length;
};

const formatRating = (rating?: number) => (
  rating && Number.isFinite(rating) ? rating.toFixed(1) : "—"
);

const imageVariant = (
  url: string | undefined,
  kind: "poster" | "backdrop" | "part",
) => {
  if (!url) return "";
  if (kind === "poster" && url.startsWith("/film-series/posters/")) {
    return url.replace("/film-series/posters/", "/film-series/thumbs/posters/");
  }
  if (kind === "backdrop" && url.startsWith("/film-series/backdrops/")) {
    return url.replace("/film-series/backdrops/", "/film-series/thumbs/backdrops/");
  }
  if (kind === "part" && url.startsWith("/film-series/parts/posters/")) {
    return url.replace("/film-series/parts/posters/", "/film-series/thumbs/parts/");
  }
  return url;
};

const FILM_SERIES_FOCUS_CSS = `
@keyframes sc-focus-in {
  from { opacity: .38; transform: translateY(8px) scale(.995); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}
@keyframes sc-poster-in {
  from { opacity: .32; transform: translate(calc(-50% + var(--sc-poster-shift, 0px)), 5px) scale(.955); filter: saturate(.48) brightness(.7); }
  to { opacity: 1; transform: translate(-50%, 0) scale(1); filter: saturate(1); }
}
@keyframes sc-navigation-status {
  0% { opacity: 0; transform: translate(-50%, -14px) scale(.92); }
  16%, 72% { opacity: 1; transform: translate(-50%, 0) scale(1); }
  100% { opacity: 0; transform: translate(-50%, 5px) scale(.98); }
}
@keyframes sc-swipe-flash {
  0% { opacity: 0; transform: translateX(var(--sc-swipe-from)) scaleX(.65); }
  18% { opacity: .9; }
  100% { opacity: 0; transform: translateX(var(--sc-swipe-to)) scaleX(1.08); }
}
@keyframes sc-active-film-line {
  from { transform: scaleX(.18); opacity: .35; }
  to { transform: scaleX(1); opacity: 1; }
}

.sc {
  --sc-mint: #55e7d0;
  --sc-mint-rgb: 85, 231, 208;
  --sc-gold: #c8a86b;
  --sc-ivory: #efece4;
  position: relative;
  isolation: isolate;
  min-height: 720px;
  overflow: hidden;
  border: 1px solid rgba(112, 181, 166, .17);
  border-radius: 25px;
  color: var(--sc-ivory);
  background: #020706;
  box-shadow: inset 0 1px rgba(255,255,255,.025), 0 30px 90px rgba(0,0,0,.34);
  contain: layout paint;
}
.sc * { box-sizing: border-box; }
.sc::before {
  content: "";
  position: absolute;
  inset: 0;
  z-index: -2;
  pointer-events: none;
  background:
    radial-gradient(ellipse at 57% 49%, rgba(var(--sc-mint-rgb),.085), transparent 25%),
    linear-gradient(90deg, #020706 0%, rgba(2,7,6,.72) 28%, rgba(2,7,6,.28) 58%, #020706 100%);
}
.sc::after {
  content: "";
  position: absolute;
  inset: 0;
  z-index: 30;
  pointer-events: none;
  border: 1px solid transparent;
  border-radius: inherit;
  transition: border-color .2s ease, box-shadow .2s ease;
}
.sc.is-focused::after {
  border-color: rgba(var(--sc-mint-rgb),.22);
  box-shadow: inset 0 0 76px rgba(var(--sc-mint-rgb),.025);
}
.sc-world {
  position: absolute;
  inset: 0;
  z-index: -4;
  opacity: .12;
  transition: opacity .44s ease;
}
.sc-world.is-active { opacity: .26; }
.sc-world img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center 30%;
  filter: saturate(.62) contrast(1.16) brightness(.48);
}
.sc-world::after {
  content: "";
  position: absolute;
  inset: 0;
  background:
    linear-gradient(90deg, #020706 0%, rgba(2,7,6,.78) 31%, rgba(2,7,6,.32) 59%, #020706 100%),
    linear-gradient(0deg, #020706 0%, transparent 48%, rgba(2,7,6,.82) 100%);
}
.sc-architecture {
  position: absolute;
  inset: 54px 13% 108px 23%;
  z-index: -1;
  opacity: .34;
  pointer-events: none;
  border-top: 1px solid rgba(196,183,145,.12);
  background:
    linear-gradient(90deg, transparent 0 8%, rgba(189,176,139,.13) 8.1% 8.35%, transparent 8.5% 91%, rgba(189,176,139,.13) 91.1% 91.35%, transparent 91.5%),
    repeating-linear-gradient(90deg, transparent 0 13%, rgba(255,255,255,.027) 13.1% 13.35%);
  mask-image: linear-gradient(180deg, transparent, #000 14%, #000 86%, transparent);
}

.sc-top {
  position: absolute;
  z-index: 16;
  top: 20px;
  right: 22px;
  display: flex;
  align-items: center;
  gap: 12px;
}
.sc-top-meta {
  display: flex;
  min-height: 40px;
  align-items: center;
  gap: 12px;
  border: 1px solid rgba(255,255,255,.1);
  border-radius: 12px;
  background: rgba(4,10,9,.76);
  padding: 0 14px;
  color: rgba(255,255,255,.5);
  font-size: 8px;
  font-weight: 900;
  letter-spacing: .1em;
  backdrop-filter: blur(15px);
}
.sc-top-meta b {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: rgba(255,255,255,.82);
  font-size: 9px;
}
.sc-collection {
  min-width: 176px;
  min-height: 40px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  border: 1px solid rgba(var(--sc-mint-rgb),.38);
  border-radius: 9px;
  background: linear-gradient(100deg, rgba(7,36,31,.82), rgba(3,15,13,.88));
  padding: 0 15px;
  color: #effffb;
  font: inherit;
  font-size: 8px;
  font-weight: 950;
  letter-spacing: .13em;
  cursor: pointer;
  transition: border-color .18s ease, background .18s ease, box-shadow .18s ease;
}
.sc-collection:hover,
.sc-collection:focus-visible {
  border-color: var(--sc-mint);
  background: rgba(8,51,42,.9);
  box-shadow: 0 0 30px rgba(var(--sc-mint-rgb),.1);
  outline: none;
}

.sc-focus {
  position: absolute;
  z-index: 8;
  inset: 64px 22px 116px;
  display: grid;
  grid-template-columns: minmax(250px, 27%) minmax(300px, 1fr) minmax(245px, 28%);
  gap: clamp(18px, 2vw, 34px);
  animation: sc-focus-in .34s cubic-bezier(.22,1,.36,1) both;
}
.sc-copy {
  min-width: 0;
  align-self: center;
  padding: 26px 0 0 18px;
  text-shadow: 0 4px 22px rgba(0,0,0,.86);
}
.sc-kicker {
  display: flex;
  align-items: center;
  gap: 8px;
  color: rgba(var(--sc-mint-rgb),.74);
  font-size: 8px;
  font-weight: 950;
  letter-spacing: .18em;
}
.sc-kicker-row {
  display: flex;
  max-width: 430px;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.sc-nav-telemetry {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 6px;
  border: 1px solid rgba(var(--sc-mint-rgb),.14);
  border-radius: 999px;
  background: rgba(2,12,10,.58);
  padding: 5px 8px;
  color: rgba(255,255,255,.35);
  font: 850 6px/1 ui-monospace, SFMono-Regular, Menlo, monospace;
  letter-spacing: .07em;
}
.sc-nav-telemetry b {
  color: var(--sc-mint);
  font: inherit;
}
.sc-nav-telemetry i {
  width: 2px;
  height: 2px;
  border-radius: 50%;
  background: rgba(255,255,255,.26);
}
.sc-kicker::before {
  content: "✦";
  color: var(--sc-mint);
}
.sc-title {
  max-width: 430px;
  margin: 16px 0 0;
  color: #f1eee7;
  font-family: Georgia, "Times New Roman", serif;
  font-size: clamp(35px, 3.15vw, 58px);
  font-weight: 400;
  line-height: .98;
  letter-spacing: -.04em;
}
.sc-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 15px;
  color: rgba(255,255,255,.48);
  font-size: 8px;
  font-weight: 900;
  letter-spacing: .08em;
}
.sc-meta span {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.sc-meta .rating { color: var(--sc-mint); }
.sc-meta i {
  width: 3px;
  height: 3px;
  border-radius: 50%;
  background: rgba(255,255,255,.2);
}
.sc-description {
  display: -webkit-box;
  overflow: hidden;
  max-width: 390px;
  margin: 18px 0 0;
  color: rgba(255,255,255,.47);
  font-size: 10px;
  line-height: 1.68;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 4;
}
.sc-progress-copy {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 24px;
  color: rgba(255,255,255,.35);
  font-size: 7px;
  font-weight: 950;
  letter-spacing: .14em;
}
.sc-progress-copy b { color: rgba(255,255,255,.65); }
.sc-progress {
  height: 2px;
  margin-top: 9px;
  overflow: hidden;
  border-radius: 99px;
  background: rgba(255,255,255,.09);
}
.sc-progress span {
  display: block;
  height: 100%;
  background: var(--sc-mint);
  box-shadow: 0 0 11px rgba(var(--sc-mint-rgb),.7);
}
.sc-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 19px;
}
.sc-start {
  min-width: 180px;
  min-height: 42px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  border: 1px solid rgba(var(--sc-mint-rgb),.57);
  border-radius: 8px;
  background: linear-gradient(100deg, rgba(10,57,47,.83), rgba(3,22,18,.88));
  color: #edfffa;
  font: inherit;
  font-size: 8px;
  font-weight: 950;
  letter-spacing: .14em;
  cursor: pointer;
}
.sc-start:hover,
.sc-start:focus-visible {
  border-color: var(--sc-mint);
  box-shadow: 0 0 27px rgba(var(--sc-mint-rgb),.12);
  outline: none;
}
.sc-bookmark {
  width: 42px;
  height: 42px;
  display: grid;
  place-items: center;
  border: 1px solid rgba(255,255,255,.1);
  border-radius: 8px;
  color: rgba(255,255,255,.55);
  background: rgba(3,8,7,.72);
}

.sc-monument {
  position: relative;
  min-width: 0;
  align-self: stretch;
}
.sc-nav-key {
  position: absolute;
  z-index: 11;
  top: 45%;
  left: 1%;
  width: 66px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 7px;
  color: rgba(255,255,255,.45);
  transform: translateY(-50%);
  pointer-events: none;
  transition: color .16s ease, transform .16s ease;
}
.sc-nav-key.is-right {
  right: 1%;
  left: auto;
}
.sc-nav-key kbd {
  width: 50px;
  height: 50px;
  display: grid;
  place-items: center;
  border: 1px solid rgba(var(--sc-mint-rgb),.34);
  border-radius: 12px;
  color: rgba(var(--sc-mint-rgb),.72);
  background: linear-gradient(145deg, rgba(7,31,27,.9), rgba(2,10,9,.94));
  box-shadow: 0 6px 20px rgba(0,0,0,.4), inset 0 1px rgba(255,255,255,.05);
}
.sc-nav-key span {
  font: 950 6.3px/1 ui-monospace, SFMono-Regular, Menlo, monospace;
  letter-spacing: .12em;
}
.sc-nav-key.is-pulsing {
  color: var(--sc-mint);
  transform: translateY(-50%) scale(1.13);
}
.sc-nav-key.is-pulsing kbd {
  border-color: var(--sc-mint);
  color: #03110e;
  background: var(--sc-mint);
  box-shadow: 0 0 0 8px rgba(var(--sc-mint-rgb),.08), 0 0 40px rgba(var(--sc-mint-rgb),.48);
}
.sc-navigation-status {
  position: absolute;
  z-index: 15;
  top: 4px;
  left: 50%;
  width: min(390px, 94%);
  min-height: 68px;
  display: grid;
  grid-template-columns: 42px minmax(0,1fr) auto;
  align-items: center;
  gap: 12px;
  border: 1px solid rgba(var(--sc-mint-rgb),.72);
  border-radius: 13px;
  color: #edfff9;
  background: linear-gradient(100deg, rgba(5,55,45,.97), rgba(2,17,14,.97));
  padding: 9px 13px;
  box-shadow: 0 0 0 6px rgba(var(--sc-mint-rgb),.055), 0 14px 40px rgba(0,0,0,.68), 0 0 40px rgba(var(--sc-mint-rgb),.22);
  pointer-events: none;
  animation: sc-navigation-status .9s cubic-bezier(.22,1,.36,1) both;
}
.sc-navigation-status > svg {
  width: 38px;
  height: 38px;
  border: 1px solid rgba(255,255,255,.25);
  border-radius: 10px;
  background: rgba(255,255,255,.08);
  padding: 9px;
}
.sc-navigation-copy {
  min-width: 0;
}
.sc-navigation-copy small,
.sc-navigation-copy b {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sc-navigation-copy small {
  color: rgba(var(--sc-mint-rgb),.82);
  font-size: 6.5px;
  font-weight: 950;
  letter-spacing: .16em;
}
.sc-navigation-copy b {
  margin-top: 6px;
  color: #fff;
  font-size: 10px;
  letter-spacing: .025em;
}
.sc-navigation-count {
  color: #fff;
  font: 950 18px/1 ui-monospace, SFMono-Regular, Menlo, monospace;
  text-shadow: 0 0 20px rgba(var(--sc-mint-rgb),.45);
}
.sc-navigation-count i {
  margin: 0 3px;
  color: rgba(255,255,255,.28);
  font-size: .62em;
  font-style: normal;
}
.sc-swipe-flash {
  --sc-swipe-from: -34%;
  --sc-swipe-to: 56%;
  position: absolute;
  z-index: 10;
  inset: 16% 0 18%;
  opacity: 0;
  border-left: 3px solid var(--sc-mint);
  background: linear-gradient(90deg, rgba(var(--sc-mint-rgb),.26), transparent 48%);
  filter: blur(.2px);
  pointer-events: none;
  animation: sc-swipe-flash .52s ease-out both;
}
.sc-swipe-flash.is-left {
  --sc-swipe-from: 34%;
  --sc-swipe-to: -56%;
  border-right: 3px solid var(--sc-mint);
  border-left: 0;
  background: linear-gradient(270deg, rgba(var(--sc-mint-rgb),.26), transparent 48%);
}
.sc-stage-glow {
  position: absolute;
  left: 50%;
  bottom: 48px;
  width: 88%;
  height: 70%;
  transform: translateX(-50%);
  background: radial-gradient(ellipse at 50% 66%, rgba(var(--sc-mint-rgb),.14), transparent 54%);
  filter: blur(18px);
  pointer-events: none;
}
.sc-poster-shell {
  --sc-poster-shift: 0px;
  position: absolute;
  z-index: 4;
  top: 54px;
  left: 50%;
  width: clamp(220px, 20vw, 330px);
  height: calc(100% - 126px);
  max-height: 460px;
  min-height: 340px;
  transform: translateX(-50%);
  padding: 9px;
  border: 1px solid rgba(211,195,151,.62);
  clip-path: polygon(7% 0, 93% 0, 100% 5%, 100% 95%, 93% 100%, 7% 100%, 0 95%, 0 5%);
  background:
    linear-gradient(145deg, rgba(210,195,151,.22), rgba(20,27,23,.94) 15%, rgba(10,16,14,.98) 84%, rgba(194,177,133,.18));
  box-shadow: 0 0 0 5px rgba(3,8,7,.82), 0 22px 54px rgba(0,0,0,.72), 0 0 33px rgba(var(--sc-mint-rgb),.13);
  animation: sc-poster-in .54s cubic-bezier(.22,1,.36,1) both;
}
.sc-monument.nav-left .sc-poster-shell { --sc-poster-shift: -58px; }
.sc-monument.nav-right .sc-poster-shell { --sc-poster-shift: 58px; }
.sc-poster-shell::before {
  content: "";
  position: absolute;
  inset: 3px;
  z-index: 2;
  pointer-events: none;
  border: 1px solid rgba(var(--sc-mint-rgb),.3);
  clip-path: inherit;
  box-shadow: inset 0 0 30px rgba(var(--sc-mint-rgb),.06);
}
.sc-poster-shell img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center;
  filter: saturate(.84) contrast(1.05) brightness(.86);
}
.sc-poster-shell.is-watched::after {
  content: "✓";
  position: absolute;
  z-index: 5;
  top: 17px;
  right: 17px;
  width: 24px;
  height: 24px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  color: #02100d;
  background: var(--sc-mint);
  font-size: 12px;
  font-weight: 950;
}
.sc-pedestal {
  position: absolute;
  z-index: 3;
  right: 2%;
  bottom: 24px;
  left: 2%;
  height: 83px;
  border: 1px solid rgba(190,173,131,.25);
  border-radius: 50%;
  background:
    radial-gradient(ellipse at center, rgba(var(--sc-mint-rgb),.18) 0 20%, transparent 47%),
    linear-gradient(0deg, #030706, #151a16 37%, #070b09 40% 62%, #1a1d18 64%, #050807);
  box-shadow: 0 18px 35px rgba(0,0,0,.82), inset 0 2px rgba(226,207,156,.17), 0 0 32px rgba(var(--sc-mint-rgb),.08);
}
.sc-pedestal::before {
  content: "";
  position: absolute;
  top: 6px;
  right: 12%;
  left: 12%;
  height: 27px;
  border: 1px solid rgba(var(--sc-mint-rgb),.28);
  border-radius: 50%;
  background: radial-gradient(ellipse, rgba(var(--sc-mint-rgb),.14), rgba(2,7,6,.7) 70%);
  box-shadow: 0 0 18px rgba(var(--sc-mint-rgb),.12);
}

.sc-side {
  position: relative;
  min-width: 0;
  align-self: stretch;
  display: flex;
  flex-direction: column;
  padding: 92px 0 2px;
}
.sc-side::before {
  content: "";
  position: absolute;
  top: 62px;
  bottom: 2px;
  left: -15px;
  width: 1px;
  background: linear-gradient(180deg, transparent, rgba(255,255,255,.08) 18%, rgba(255,255,255,.08) 82%, transparent);
}
.sc-side-details {
  display: grid;
  grid-template-columns: repeat(2, minmax(0,1fr));
  gap: 11px 16px;
  padding: 0 2px 15px;
  border-bottom: 1px solid rgba(255,255,255,.075);
}
.sc-side-title {
  grid-column: 1 / -1;
  color: rgba(var(--sc-mint-rgb),.68);
  font-size: 7.6px;
  font-weight: 950;
  letter-spacing: .18em;
}
.sc-detail {
  min-width: 0;
}
.sc-detail b,
.sc-detail span { display: block; }
.sc-detail b {
  color: rgba(var(--sc-mint-rgb),.52);
  font-size: 6.7px;
  font-weight: 950;
  letter-spacing: .15em;
}
.sc-detail span {
  overflow: hidden;
  margin-top: 5px;
  color: rgba(255,255,255,.48);
  font-size: 9px;
  line-height: 1.35;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sc-other-series {
  min-height: 0;
  display: flex;
  flex: 1;
  flex-direction: column;
  margin: 14px -5px 0;
  border: 1px solid rgba(var(--sc-mint-rgb),.12);
  border-radius: 12px;
  background: linear-gradient(145deg, rgba(4,20,17,.62), rgba(2,8,7,.34));
  padding: 9px;
  box-shadow: inset 0 1px rgba(255,255,255,.025);
}
.sc-other-head {
  display: flex;
  min-height: 25px;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.sc-other-heading {
  display: flex;
  min-width: 0;
  align-items: baseline;
  gap: 7px;
}
.sc-other-heading b {
  overflow: hidden;
  color: rgba(var(--sc-mint-rgb),.68);
  font-size: 7px;
  font-weight: 950;
  letter-spacing: .15em;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sc-other-heading span {
  flex: 0 0 auto;
  color: rgba(255,255,255,.32);
  font: 850 6.5px/1 ui-monospace, SFMono-Regular, Menlo, monospace;
  letter-spacing: .08em;
}
.sc-other-all {
  flex: 0 0 auto;
  border: 0;
  background: transparent;
  padding: 3px 0;
  color: rgba(255,255,255,.37);
  font: inherit;
  font-size: 6.1px;
  font-weight: 950;
  letter-spacing: .1em;
  cursor: pointer;
}
.sc-other-all:hover,
.sc-other-all:focus-visible {
  color: var(--sc-mint);
  outline: none;
}
.sc-other-list {
  min-height: 0;
  display: grid;
  flex: 1;
  grid-template-rows: repeat(4, minmax(0,1fr));
  gap: 8px;
  margin-top: 9px;
}
.sc-other-option {
  min-height: 0;
  display: grid;
  grid-template-columns: 66px minmax(0,1fr) 12px;
  align-items: center;
  gap: 10px;
  overflow: hidden;
  border: 1px solid rgba(255,255,255,.075);
  border-radius: 9px;
  background: linear-gradient(90deg, rgba(5,15,13,.84), rgba(2,9,8,.76));
  padding: 6px 8px 6px 6px;
  color: rgba(255,255,255,.58);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: border-color .18s ease, background .18s ease, color .18s ease, transform .18s ease;
}
.sc-other-option:hover,
.sc-other-option:focus-visible {
  transform: translateX(-2px);
  border-color: rgba(var(--sc-mint-rgb),.58);
  background: linear-gradient(90deg, rgba(9,51,43,.75), rgba(3,17,14,.88));
  color: #ecfffa;
  outline: none;
  box-shadow: 0 0 24px rgba(var(--sc-mint-rgb),.08);
}
.sc-other-thumb {
  position: relative;
  width: 66px;
  height: 42px;
  overflow: hidden;
  border-radius: 6px;
  background:
    radial-gradient(circle at 68% 36%, rgba(var(--sc-mint-rgb),.16), transparent 32%),
    linear-gradient(145deg, #17221d, #080c0a);
  box-shadow: inset 0 0 17px rgba(0,0,0,.4);
}
.sc-other-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  filter: saturate(.72) contrast(1.06) brightness(.7);
}
.sc-other-thumb span {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  color: rgba(255,255,255,.46);
  font-family: Georgia, "Times New Roman", serif;
  font-size: 13px;
}
.sc-other-copy {
  min-width: 0;
}
.sc-other-copy b,
.sc-other-copy span {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sc-other-copy b {
  color: inherit;
  font-size: 7.5px;
  line-height: 1.2;
  font-weight: 950;
  letter-spacing: .035em;
}
.sc-other-copy span {
  margin-top: 4px;
  color: rgba(255,255,255,.29);
  font: 800 6.1px/1 ui-monospace, SFMono-Regular, Menlo, monospace;
  letter-spacing: .04em;
}
.sc-other-option > svg {
  color: rgba(var(--sc-mint-rgb),.26);
}
.sc-other-option:hover > svg,
.sc-other-option:focus-visible > svg {
  color: var(--sc-mint);
}
.sc-shortcuts {
  display: grid;
  grid-template-columns: repeat(3, minmax(0,1fr));
  gap: 6px;
  margin: 8px 0 0;
  border: 1px solid rgba(255,255,255,.09);
  border-radius: 8px;
  background: rgba(2,8,7,.72);
  padding: 7px;
  backdrop-filter: blur(12px);
}
.sc-shortcuts-title {
  grid-column: 1 / -1;
  color: rgba(var(--sc-mint-rgb),.59);
  font-size: 5.5px;
  font-weight: 950;
  letter-spacing: .16em;
}
.sc-shortcut {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 5px;
  color: rgba(255,255,255,.34);
  font-size: 5px;
  font-weight: 900;
  letter-spacing: .06em;
}
.sc-shortcut kbd {
  min-width: 27px;
  min-height: 17px;
  display: inline-grid;
  place-items: center;
  border: 1px solid rgba(255,255,255,.11);
  border-radius: 4px;
  color: rgba(255,255,255,.66);
  background: rgba(255,255,255,.025);
  font: 900 5.7px/1 ui-monospace, SFMono-Regular, Menlo, monospace;
}
.sc-shortcut .arrows { letter-spacing: 2px; }

.sc-filmrail {
  position: absolute;
  z-index: 17;
  right: 22px;
  bottom: 17px;
  left: 22px;
  height: 104px;
  display: grid;
  grid-template-columns: 112px minmax(0,1fr);
  align-items: center;
  gap: 12px;
  overflow: hidden;
  border: 1px solid rgba(var(--sc-mint-rgb),.13);
  border-radius: 11px;
  background: linear-gradient(90deg, rgba(3,18,15,.94), rgba(3,9,8,.76));
  padding: 10px 15px;
  backdrop-filter: blur(17px);
}
.sc-filmrail-label {
  display: flex;
  flex-direction: column;
  gap: 7px;
  color: rgba(var(--sc-mint-rgb),.63);
  white-space: nowrap;
}
.sc-filmrail-label b {
  font-size: 7px;
  font-weight: 950;
  letter-spacing: .14em;
}
.sc-filmrail-label span {
  color: rgba(255,255,255,.48);
  font: 850 6.5px/1 ui-monospace, SFMono-Regular, Menlo, monospace;
  letter-spacing: .08em;
}
.sc-filmtrack {
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  overflow-x: auto;
  padding: 5px 2px;
  scrollbar-width: none;
  overscroll-behavior-x: contain;
}
.sc-filmtrack::-webkit-scrollbar { display: none; }
.sc-film {
  position: relative;
  flex: 0 0 clamp(154px, 17vw, 245px);
  min-width: 0;
  min-height: 58px;
  display: grid;
  grid-template-columns: 27px minmax(0,1fr);
  align-items: center;
  gap: 9px;
  overflow: hidden;
  border: 1px solid transparent;
  border-left-color: rgba(255,255,255,.06);
  border-radius: 8px;
  background: transparent;
  padding: 6px 9px;
  color: rgba(255,255,255,.4);
  text-align: left;
  cursor: pointer;
  transition: color .18s ease, background .18s ease, border-color .18s ease, box-shadow .18s ease, transform .18s ease;
}
.sc-film:first-child:not(.is-active) { border-left: 0; }
.sc-film:hover { color: rgba(255,255,255,.72); }
.sc-film.is-active {
  color: #effffb;
  transform: translateY(-1px) scale(1.035);
  border-color: rgba(var(--sc-mint-rgb),.82);
  background: linear-gradient(110deg, rgba(var(--sc-mint-rgb),.32), rgba(var(--sc-mint-rgb),.1) 72%, rgba(var(--sc-mint-rgb),.025));
  box-shadow: 0 0 0 3px rgba(var(--sc-mint-rgb),.07), 0 0 34px rgba(var(--sc-mint-rgb),.27), inset 0 0 28px rgba(var(--sc-mint-rgb),.07);
}
.sc-film.is-active::after {
  content: "";
  position: absolute;
  right: 10px;
  bottom: 0;
  left: 10px;
  height: 2px;
  border-radius: 2px 2px 0 0;
  background: var(--sc-mint);
  box-shadow: 0 0 12px rgba(var(--sc-mint-rgb),.72);
  transform-origin: center;
  animation: sc-active-film-line .24s ease-out both;
}
.sc-film-number {
  width: 25px;
  height: 25px;
  display: grid;
  place-items: center;
  border: 1px solid rgba(255,255,255,.1);
  border-radius: 50%;
  color: rgba(255,255,255,.38);
  font-size: 8px;
  font-weight: 950;
  transition: transform .18s ease, border-color .18s ease, color .18s ease, background .18s ease, box-shadow .18s ease;
}
.sc-film.is-active .sc-film-number {
  transform: scale(1.08);
  border-color: rgba(var(--sc-mint-rgb),.72);
  color: var(--sc-mint);
  background: rgba(var(--sc-mint-rgb),.09);
  box-shadow: 0 0 18px rgba(var(--sc-mint-rgb),.22);
}
.sc-film-copy { min-width: 0; }
.sc-film-copy b {
  display: block;
  overflow: hidden;
  font-size: 8px;
  line-height: 1.25;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sc-film.is-active .sc-film-copy b {
  color: #fff;
  font-size: 9px;
  text-shadow: 0 0 16px rgba(var(--sc-mint-rgb),.25);
}
.sc-film-copy span {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-top: 5px;
  color: rgba(255,255,255,.31);
  font: 800 6.5px/1 ui-monospace, SFMono-Regular, Menlo, monospace;
}
.sc-film-copy .rating { color: var(--sc-gold); }
.sc-film-watched {
  margin-left: auto;
  color: var(--sc-mint);
}
.sc-empty {
  position: absolute;
  inset: 40% 10% auto;
  color: rgba(255,255,255,.42);
  text-align: center;
  font-size: 10px;
  font-weight: 900;
  letter-spacing: .15em;
}
.sc-all {
  position: absolute;
  z-index: 18;
  top: 20px;
  left: 22px;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  border: 0;
  background: transparent;
  padding: 8px;
  color: rgba(255,255,255,.3);
  font: inherit;
  font-size: 7px;
  font-weight: 950;
  letter-spacing: .14em;
  cursor: pointer;
}
.sc-all:hover { color: var(--sc-mint); }

@media (max-width: 1180px) {
  .sc { min-height: 680px; }
  .sc-focus { grid-template-columns: minmax(220px,28%) minmax(270px,1fr) minmax(220px,27%); gap: 15px; }
  .sc-copy { padding-left: 5px; }
  .sc-title { font-size: clamp(31px,3.4vw,48px); }
  .sc-poster-shell { width: clamp(205px,23vw,280px); }
  .sc-side { padding-top: 84px; }
  .sc-side-details { gap: 8px; }
  .sc-other-option { grid-template-columns: 55px minmax(0,1fr) 10px; gap: 7px; }
  .sc-other-thumb { width: 55px; height: 37px; }
  .sc-nav-key { width: 54px; }
  .sc-nav-key kbd { width: 43px; height: 43px; }
  .sc-shortcuts { display: none; }
  .sc-side::before { bottom: 0; }
}
@media (max-width: 900px) {
  .sc { min-height: 760px; border-radius: 19px; }
  .sc-top { right: 14px; }
  .sc-top-meta { display: none; }
  .sc-all { left: 8px; }
  .sc-focus {
    inset: 62px 16px 111px;
    grid-template-columns: minmax(185px,43%) minmax(0,1fr);
    grid-template-rows: 1fr auto;
  }
  .sc-copy { align-self: center; }
  .sc-title { font-size: clamp(28px,7vw,45px); }
  .sc-description { -webkit-line-clamp: 3; }
  .sc-monument { grid-column: 2; grid-row: 1; }
  .sc-poster-shell { top: 22px; width: min(76%,250px); min-height: 350px; }
  .sc-side { grid-column: 1 / -1; grid-row: 2; display: block; padding: 0 0 8px; }
  .sc-side::before, .sc-side-details { display: none; }
  .sc-other-series { margin: 0; }
  .sc-other-list { min-height: 78px; grid-template-columns: repeat(2,minmax(0,1fr)); grid-template-rows: repeat(2,minmax(0,1fr)); }
  .sc-other-option { min-height: 35px; }
  .sc-other-option:nth-child(n+3) { display: none; }
  .sc-nav-key { display: none; }
  .sc-shortcuts { display: none; }
  .sc-filmrail { right: 14px; bottom: 14px; left: 14px; grid-template-columns: 86px minmax(0,1fr); }
  .sc-film { flex-basis: 165px; }
}
@media (prefers-reduced-motion: reduce) {
  .sc *, .sc *::before, .sc *::after { animation: none !important; transition: none !important; scroll-behavior: auto !important; }
}
`;

export const FilmSeriesLivingArchive: React.FC<FilmSeriesLivingArchiveProps> = ({
  items,
  focusedIndex,
  focusedFilmIndex,
  isRowFocused,
  onFocusIndex,
  onFocusFilmIndex,
  onSelectCollection,
  onOpenAll,
}) => {
  const watchedSet = useSyncExternalStore(
    subscribeWatched,
    getWatchedSnapshot,
    getWatchedSnapshot,
  );
  const incomingIndex = items.length
    ? Math.min(Math.max(focusedIndex, 0), items.length - 1)
    : 0;
  const latchedIndexRef = useRef(incomingIndex);
  const selectedIndex = isRowFocused
    ? incomingIndex
    : items.length
      ? Math.min(Math.max(latchedIndexRef.current, 0), items.length - 1)
      : 0;

  useLayoutEffect(() => {
    if (isRowFocused) latchedIndexRef.current = incomingIndex;
  }, [incomingIndex, isRowFocused]);

  const selected = items[selectedIndex];
  const films = useMemo(() => selected ? collectionFilms(selected) : [], [selected]);
  const safeFilmIndex = Math.min(
    Math.max(focusedFilmIndex, 0),
    Math.max(0, films.length - 1),
  );
  const activeFilm = films[safeFilmIndex];
  const totalFilms = films.length || selected?.mediaIds?.length || 0;
  const otherSeries = useMemo(() => {
    if (items.length <= 1) return [];

    return Array.from({ length: Math.min(4, items.length - 1) }, (_, offset) => {
      const index = (selectedIndex + offset + 1) % items.length;
      const collection = items[index];
      const seriesFilms = collectionFilms(collection);
      const firstFilm = seriesFilms[0];
      const backdrop = collection.backdropUrl || firstFilm?.backdropUrl;
      const poster = collection.posterUrl || firstFilm?.posterUrl;
      const thumbnailUrl = backdrop
        ? imageVariant(backdrop, "backdrop")
        : poster?.startsWith("/film-series/parts/posters/")
          ? imageVariant(poster, "part")
          : imageVariant(poster, "poster");
      const initials = collection.title
        .replace(/\[[^\]]+\]/g, "")
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((part) => part[0]?.toLocaleUpperCase("tr-TR") || "")
        .join("");

      return {
        collection,
        index,
        thumbnailUrl,
        initials,
        filmCount: seriesFilms.length || collection.mediaIds?.length || 0,
        years: collectionYears(seriesFilms),
      };
    });
  }, [items, selectedIndex]);
  const watchedCount = films.filter((film) => watchedSet.has(watchedKeyOf(film))).length;
  const progressPercent = totalFilms ? Math.round((watchedCount / totalFilms) * 100) : 0;
  const rating = collectionAverage(films);
  const years = collectionYears(films);
  const genreLabel = activeFilm?.genres?.filter((genre) => genre !== "Film Serisi").slice(0, 2).join(", ")
    || "Fantastik, Macera";
  const requestedBackdrop = imageVariant(
    activeFilm?.backdropUrl || selected?.backdropUrl || selected?.posterUrl,
    "backdrop",
  );
  // The monument is the visual focal point; keep the full poster here rather
  // than the lightweight rail thumbnail so the framed artwork stays crisp at
  // fullscreen/150% launcher scale.
  const requestedPoster = activeFilm?.posterUrl
    || selected?.posterUrl
    || activeFilm?.backdropUrl
    || "";
  const [settledBackdrop, setSettledBackdrop] = useState(requestedBackdrop);
  const [backdropActive, setBackdropActive] = useState(Boolean(requestedBackdrop));
  const filmTrackRef = useRef<HTMLDivElement>(null);
  const [navPulse, setNavPulse] = useState<{ direction: "left" | "right"; nonce: number } | null>(null);
  const navPulseNonceRef = useRef(0);
  const navPulseTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!requestedBackdrop || requestedBackdrop === settledBackdrop) {
      setBackdropActive(Boolean(requestedBackdrop));
      return;
    }
    setBackdropActive(false);
    const timer = window.setTimeout(() => {
      setSettledBackdrop(requestedBackdrop);
      setBackdropActive(true);
    }, BACKDROP_SETTLE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [requestedBackdrop, settledBackdrop]);

  useEffect(() => {
    const track = filmTrackRef.current;
    const card = track?.querySelector<HTMLElement>(`[data-sc-film="${safeFilmIndex}"]`);
    if (!track || !card) return;
    const frame = window.requestAnimationFrame(() => {
      const target = Math.max(
        0,
        Math.min(
          track.scrollWidth - track.clientWidth,
          card.offsetLeft - (track.clientWidth - card.offsetWidth) / 2,
        ),
      );
      track.scrollTo({
        left: target,
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [safeFilmIndex, films.length]);

  useEffect(() => {
    if (!isRowFocused) return undefined;
    const handleDirectionKey = (event: KeyboardEvent) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      if (navPulseTimerRef.current !== null) window.clearTimeout(navPulseTimerRef.current);
      const pulse = {
        direction: event.key === "ArrowLeft" ? "left" : "right",
        nonce: ++navPulseNonceRef.current,
      } as const;
      setNavPulse(pulse);
      navPulseTimerRef.current = window.setTimeout(() => {
        setNavPulse((current) => current?.nonce === pulse.nonce ? null : current);
        navPulseTimerRef.current = null;
      }, 950);
    };
    window.addEventListener("keydown", handleDirectionKey, true);
    return () => window.removeEventListener("keydown", handleDirectionKey, true);
  }, [isRowFocused]);

  useEffect(() => () => {
    if (navPulseTimerRef.current !== null) window.clearTimeout(navPulseTimerRef.current);
  }, []);

  if (!selected) {
    return <section className="sc"><style>{FILM_SERIES_FOCUS_CSS}</style><div className="sc-empty">FİLM SERİLERİ HAZIRLANIYOR…</div></section>;
  }

  const openSelected = () => onSelectCollection(selected, selectedIndex);

  return (
    <section
      className={`sc${isRowFocused ? " is-focused" : ""}`}
      aria-label={`${selected.title} sinematik seri odağı`}
      onMouseEnter={() => onFocusIndex(selectedIndex)}
    >
      <style>{FILM_SERIES_FOCUS_CSS}</style>
      {settledBackdrop && (
        <div className={`sc-world${backdropActive ? " is-active" : ""}`} aria-hidden="true">
          <img src={settledBackdrop} alt="" loading="eager" decoding="async" fetchPriority="high" referrerPolicy="no-referrer" />
        </div>
      )}
      <div className="sc-architecture" aria-hidden="true" />

      <button type="button" className="sc-all" onClick={onOpenAll}>
        <Sparkles size={11} /> TÜM SERİLER
      </button>

      <div className="sc-top">
        <div className="sc-top-meta">
          <b><Film size={12} /> {totalFilms} FİLM</b>
          <span>{years}</span>
        </div>
        <button type="button" className="sc-collection" onClick={openSelected}>
          KOLEKSİYONA GİT <ArrowRight size={13} />
        </button>
      </div>

      <div className="sc-focus" key={selected.id}>
        <article className="sc-copy">
          <div className="sc-kicker-row">
            <div className="sc-kicker">SİNEMATİK SERİ ARŞİVİ</div>
            <div
              className="sc-nav-telemetry"
              aria-label={`Seri ${selectedIndex + 1}/${items.length}, film ${safeFilmIndex + 1}/${Math.max(totalFilms, 1)}`}
            >
              <span>SERİ <b>{String(selectedIndex + 1).padStart(2, "0")}/{String(items.length).padStart(2, "0")}</b></span>
              <i />
              <span>FİLM <b>{String(safeFilmIndex + 1).padStart(2, "0")}/{String(Math.max(totalFilms, 1)).padStart(2, "0")}</b></span>
            </div>
          </div>
          <h2 className="sc-title">{selected.title}</h2>
          <div className="sc-meta">
            <span className="rating"><Star size={9} fill="currentColor" /> {formatRating(rating)}</span>
            <i />
            <span>{totalFilms} FİLM</span>
            <i />
            <span>{totalFilms ? `${totalFilms * 9}+ SAAT` : "ARŞİV"}</span>
          </div>
          {selected.description && <p className="sc-description">{selected.description}</p>}
          <div className="sc-progress-copy"><span>SERİ İLERLEMESİ</span><b>{watchedCount}/{totalFilms} İZLENDİ</b></div>
          <div className="sc-progress"><span style={{ width: `${progressPercent}%` }} /></div>
          <div className="sc-actions">
            <button type="button" className="sc-start" onClick={openSelected}>
              <Play size={12} fill="currentColor" /> SERİYE BAŞLA
            </button>
            <span className="sc-bookmark" aria-hidden="true"><Bookmark size={15} /></span>
          </div>
        </article>

        <div className={`sc-monument${navPulse ? ` nav-${navPulse.direction}` : ""}`} aria-live="polite">
          <div className={`sc-nav-key is-left${navPulse?.direction === "left" ? " is-pulsing" : ""}`} aria-hidden="true">
            <kbd><ArrowLeft size={23} strokeWidth={2.4} /></kbd>
            <span>ÖNCEKİ FİLM</span>
          </div>
          <div className={`sc-nav-key is-right${navPulse?.direction === "right" ? " is-pulsing" : ""}`} aria-hidden="true">
            <kbd><ArrowRight size={23} strokeWidth={2.4} /></kbd>
            <span>SONRAKİ FİLM</span>
          </div>
          {isRowFocused && navPulse && (
            <React.Fragment key={navPulse.nonce}>
              <div className={`sc-swipe-flash is-${navPulse.direction}`} aria-hidden="true" />
              <div className={`sc-navigation-status is-${navPulse.direction}`}>
                {navPulse.direction === "left" ? <ArrowLeft /> : <ArrowRight />}
                <span className="sc-navigation-copy">
                  <small>{navPulse.direction === "left" ? "ÖNCEKİ FİLME GEÇİLDİ" : "SONRAKİ FİLME GEÇİLDİ"}</small>
                  <b>{activeFilm?.title || selected.title}</b>
                </span>
                <strong className="sc-navigation-count">
                  {String(safeFilmIndex + 1).padStart(2, "0")}<i>/</i>{String(Math.max(totalFilms, 1)).padStart(2, "0")}
                </strong>
              </div>
            </React.Fragment>
          )}
          <div className="sc-stage-glow" aria-hidden="true" />
          <div
            key={`${selected.id}-${safeFilmIndex}`}
            className={`sc-poster-shell${activeFilm && watchedSet.has(watchedKeyOf(activeFilm)) ? " is-watched" : ""}`}
          >
            {requestedPoster
              ? <img key={requestedPoster} src={requestedPoster} alt="" loading="eager" decoding="async" fetchPriority="high" referrerPolicy="no-referrer" />
              : <div className="sc-empty">AFİŞ HAZIRLANIYOR</div>}
          </div>
          <div className="sc-pedestal" aria-hidden="true" />
        </div>

        <aside className="sc-side" aria-label="Seri detayları ve diğer film serileri">
          <div className="sc-side-details">
            <div className="sc-side-title">SERİ DETAYLARI</div>
            <div className="sc-detail"><b>TÜR</b><span>{genreLabel}</span></div>
            <div className="sc-detail"><b>YAPIM YILLARI</b><span>{years}</span></div>
            <div className="sc-detail"><b>KOLEKSİYON</b><span>{totalFilms} filmlik seçki</span></div>
            <div className="sc-detail"><b>SEÇİLİ FİLM</b><span>{activeFilm?.title || "Arşiv girişi"}</span></div>
          </div>

          <div className="sc-other-series">
            <div className="sc-other-head">
              <div className="sc-other-heading">
                <b>DİĞER FİLM SERİLERİ</b>
                <span>{selectedIndex + 1} / {items.length}</span>
              </div>
              <button type="button" className="sc-other-all" tabIndex={-1} onClick={onOpenAll}>TÜMÜNÜ GÖR</button>
            </div>
            <div className="sc-other-list" role="list" aria-label="Diğer film serileri">
              {otherSeries.map(({ collection, index, thumbnailUrl, initials, filmCount, years: seriesYears }) => (
                <button
                  type="button"
                  tabIndex={-1}
                  key={collection.id}
                  data-sc-series={index}
                  className="sc-other-option"
                  onClick={() => onFocusIndex(index)}
                  aria-label={`${collection.title} serisine geç`}
                >
                  <span className="sc-other-thumb" aria-hidden="true">
                    {thumbnailUrl
                      ? <img src={thumbnailUrl} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
                      : <span>{initials || "SC"}</span>}
                  </span>
                  <span className="sc-other-copy">
                    <b>{collection.title}</b>
                    <span>{filmCount} FİLM · {seriesYears}</span>
                  </span>
                  <ArrowRight size={10} aria-hidden="true" />
                </button>
              ))}
            </div>
          </div>

          <div className="sc-shortcuts" aria-label="Klavye kısayolları">
            <div className="sc-shortcuts-title">KLAVYE KISAYOLLARI</div>
            <div className="sc-shortcut"><kbd className="arrows">← →</kbd><span>FİLM / SERİ</span></div>
            <div className="sc-shortcut"><kbd>ENTER</kbd><span>SEÇ / AÇ</span></div>
            <div className="sc-shortcut"><kbd>B</kbd><span>GERİ</span></div>
          </div>
        </aside>
      </div>

      <div className="sc-filmrail">
        <div className="sc-filmrail-label">
          <b>BU SERİDE</b>
          <span>FİLM {safeFilmIndex + 1} / {Math.max(totalFilms, 1)}</span>
        </div>
        <div className="sc-filmtrack" ref={filmTrackRef}>
          {films.length > 0 ? films.map((film, index) => {
            const active = index === safeFilmIndex;
            const watched = watchedSet.has(watchedKeyOf(film));
            return (
              <button
                type="button"
                tabIndex={-1}
                key={film.id}
                data-sc-film={index}
                className={`sc-film focused-card-index-${index}${active ? " is-active" : ""}`}
                onClick={() => onFocusFilmIndex(index)}
                aria-current={active ? "true" : undefined}
                aria-label={`${film.title} filmine odaklan`}
              >
                <span className="sc-film-number">{String(index + 1).padStart(2, "0")}</span>
                <span className="sc-film-copy">
                  <b>{film.title}</b>
                  <span>{film.year || "—"}{film.rating > 0 && <span className="rating">★ {formatRating(film.rating)}</span>}{watched && <Check className="sc-film-watched" size={10} />}</span>
                </span>
              </button>
            );
          }) : <span className="sc-film-copy">SERİ FİLMLERİ HAZIRLANIYOR…</span>}
        </div>
      </div>
    </section>
  );
};

export default FilmSeriesLivingArchive;
