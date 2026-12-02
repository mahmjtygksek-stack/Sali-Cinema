import React, { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { ArrowLeft, Bookmark, Check, ChevronLeft, ChevronRight, Clock, Film, Play } from "lucide-react";
import type { Collection, Media } from "../types";
import { FILM_SERIES_ACCENTS } from "../filmSeriesAccents";
import { getWatchedSnapshot, subscribeWatched, toggleWatched, watchedKeyOf } from "../services/watchedStore";
import { daysUntil, galaCountText, galaDateText, isReleasedOn, releaseDateOf, runtimeMinutes } from "../services/seriesSalon";
import { fetchTmdbJson } from "../services/tmdbTransport";
import { cleanCollectionTitle, getChapterTitle, getCollectionYears } from "./atlasLayout";
import "./FilmSeriesAtlas.css";

type Props = {
  collection: Collection;
  items: Media[];
  focusedIndex: number;
  isLoading: boolean;
  watchlistIds: string[];
  onBack: () => void;
  onFocusIndex: (index: number) => void;
  onSelectMedia: (media: Media) => void;
  onToggleWatchlist: (id: string) => void;
};

/* ---------- Lobi ----------
   Seri bir sinema lobisi: duvarda her film için ışıklı afiş vitrini, üstte
   seri adını harf harf gösteren marki, altta gişe camı (bugünkü seanslar ya da
   maraton planı), solda koparılan bilet koçanları. Geçişler yalnız
   transform/opacity: vitrinler CSS geçişi, bilet ve plaket WAAPI. */

const CAST_LIMIT = 12;
const TMDB_TOKEN = import.meta.env.VITE_TMDB_TOKEN || import.meta.env.TMDB_TOKEN || "";

/** Gişedeki TMDB künyesi: slogan, başroller (fotoğraf + filmdeki adı), yönetmen. Film başına tek istek, önbellekli. */
type LobbyStar = { name: string; character: string; photo: string };
type LobbyCredits = { tagline: string; cast: LobbyStar[]; directors: string[] };
const creditsCache = new Map<number, LobbyCredits>();
const creditsInflight = new Map<number, Promise<LobbyCredits | null>>();
const loadCredits = (tmdbId: number) => {
  const known = creditsCache.get(tmdbId);
  if (known) return Promise.resolve(known);
  let request = creditsInflight.get(tmdbId);
  if (!request) {
    request = fetchTmdbJson<{
      tagline?: string;
      credits?: { cast?: Array<{ name?: string; order?: number; character?: string; profile_path?: string | null }>; crew?: Array<{ name?: string; job?: string }> };
    }>(`/movie/${tmdbId}?language=tr-TR&append_to_response=credits`, TMDB_TOKEN)
      .then(detail => {
        const value: LobbyCredits = {
          tagline: (detail.tagline || "").trim(),
          cast: (detail.credits?.cast || []).filter(person => person.name)
            .sort((a, b) => (a.order || 0) - (b.order || 0)).slice(0, CAST_LIMIT).map(person => ({
              name: person.name || "",
              character: (person.character || "").replace(/\s*\((?:voice|uncredited)\)\s*$/i, "").split(" / ")[0].trim(),
              photo: person.profile_path ? `https://image.tmdb.org/t/p/w185${person.profile_path}` : "",
            })),
          directors: (detail.credits?.crew || []).filter(person => person.job === "Director" && person.name)
            .slice(0, 2).map(person => person.name || ""),
        };
        creditsCache.set(tmdbId, value);
        return value;
      })
      .catch(() => null)
      .finally(() => creditsInflight.delete(tmdbId));
    creditsInflight.set(tmdbId, request);
  }
  return request;
};

const CaseArt = ({ media, collection }: { media: Media; collection: Collection }) => {
  const sources = [...new Set([media.posterUrl, media.backdropUrl, collection.posterUrl].filter(Boolean))];
  const [attempt, setAttempt] = useState(0);
  return sources[attempt]
    ? <img src={sources[attempt]} alt="" decoding="async" loading="eager" referrerPolicy="no-referrer" draggable={false} onError={() => setAttempt(value => value + 1)} />
    : <span className="fsa-art-fallback" aria-hidden="true"><Film size={36} /></span>;
};

const ROMAN: [number, string][] = [[50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
const roman = (value: number) => {
  let out = "";
  for (const [step, mark] of ROMAN) while (value >= step) { out += mark; value -= step; }
  return out;
};
const durationText = (minutes: number) => {
  if (!minutes) return "";
  const hours = Math.floor(minutes / 60), rest = minutes % 60;
  return hours ? `${hours} sa${rest ? ` ${String(rest).padStart(2, "0")} dk` : ""}` : `${rest} dk`;
};
const accentOf = (collection: Collection) => {
  const id = Number(collection.tmdbId || /^tmdb-collection-(\d+)$/.exec(collection.id)?.[1] || 0);
  const hex = FILM_SERIES_ACCENTS[id] || "f0d9a8";
  return `${parseInt(hex.slice(0, 2), 16)} ${parseInt(hex.slice(2, 4), 16)} ${parseInt(hex.slice(4, 6), 16)}`;
};
const prefersReducedMotion = () => typeof window.matchMedia === "function"
  && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const DAYS = ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"];
const dayStart = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
const clockText = (date: Date) => `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
/** Bugüne göre gün adı: aynı gün boş, ertesi gün "Yarın", hafta içinde gün adı. */
const dayWord = (date: Date, now: Date) => {
  const days = Math.round((dayStart(date) - dayStart(now)) / 86_400_000);
  return days <= 0 ? "" : days === 1 ? "Yarın" : days < 7 ? DAYS[date.getDay()] : `${days} gün sonra`;
};
/** Bugünkü seanslar: en erken 10 dk sonraki çeyrek saat, ardından film süresi + 25 dk arayla. */
const seansTimes = (minutes: number, now: Date) => {
  const out: { time: string; day: string; end: string }[] = [];
  const at = new Date(now);
  at.setSeconds(0, 0);
  at.setMinutes(Math.ceil((at.getMinutes() + 10) / 15) * 15);
  for (let index = 0; index < 3; index++) {
    const end = new Date(at.getTime() + (minutes || 120) * 60_000);
    out.push({ time: clockText(at), day: dayWord(at, now).toLocaleUpperCase("tr-TR"), end: `${dayWord(end, now) ? `${dayWord(end, now)} ` : ""}${clockText(end)}`.toLocaleUpperCase("tr-TR") });
    at.setTime(at.getTime() + ((minutes || 120) + 25) * 60_000);
    at.setMinutes(Math.ceil(at.getMinutes() / 15) * 15, 0, 0);
  }
  return out;
};
/** Uçan bilet: ana gövde (seri, film, koltuk) + koparılacak koçan. */
const buildTicket = (media: Media, index: number) => {
  const ticket = document.createElement("div");
  ticket.className = "fsa-flyticket";
  ticket.setAttribute("aria-hidden", "true");
  const main = document.createElement("div");
  main.className = "fsa-flyticket-main";
  const label = document.createElement("span");
  label.textContent = `SALİ SİNEMA · ${roman(index + 1)}. FİLM`;
  const name = document.createElement("b");
  name.textContent = media.title;
  const seat = document.createElement("span");
  seat.textContent = `KOLTUK ${String(index + 1).padStart(2, "0")} · ${clockText(new Date())}`;
  main.append(label, name, seat);
  const stub = document.createElement("div");
  stub.className = "fsa-flyticket-stub";
  stub.textContent = roman(index + 1);
  ticket.append(main, stub);
  return { ticket, main, stub };
};
const MARATHON_BREAK = 10;
const PLAN_ROWS = 8;

type CaseState = "seen" | "next" | "open" | "soon";
const warmedPosters = new Set<string>();

export const FilmSeriesAtlas: React.FC<Props> = ({ collection, items, focusedIndex, isLoading, watchlistIds, onBack, onFocusIndex, onSelectMedia, onToggleWatchlist }) => {
  const rootRef = useRef<HTMLElement>(null);
  const mapRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const plaqueRef = useRef<HTMLSpanElement>(null);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const suppressClickUntil = useRef(0);
  const postersShown = useRef(new Set<string>());
  const tearFor = useRef<string | null>(null);
  const tearing = useRef<(() => void) | null>(null);
  const wasComplete = useRef<boolean | null>(null);
  const [compact, setCompact] = useState(false);
  const [view, setView] = useState<"box" | "marathon">("box");
  const [seansPick, setSeansPick] = useState<{ id: string; index: number } | null>(null);
  const [castPage, setCastPage] = useState<{ id: string; start: number } | null>(null);
  const [castVisible, setCastVisible] = useState(4);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const flicker = useRef<Animation | null>(null);
  const flickerFor = useRef<number | null>(null);
  const watched = useSyncExternalStore(subscribeWatched, getWatchedSnapshot, getWatchedSnapshot);
  const total = items.length;
  const selected = Math.max(0, Math.min(focusedIndex, total - 1));
  const current = items[selected];
  const title = cleanCollectionTitle(collection.title)
    .replace(/\s*(?:\[(?:Seri|Koleksiyon)\]| Koleksiyonu| Collection| Serisi)\s*$/i, "").trim() || collection.title;
  const titles = items.map(media => media.title);
  const years = getCollectionYears(items);
  const marquee = title.toLocaleUpperCase("tr-TR");
  const tiles = Array.from(marquee).length <= 26;

  const today = new Date();
  const facts = items.map(media => ({
    minutes: runtimeMinutes(media),
    release: releaseDateOf(media),
    released: isReleasedOn(media, today),
    watched: watched.has(watchedKeyOf(media)),
  }));
  const next = facts.findIndex(fact => fact.released && !fact.watched);
  const stateAt = (index: number): CaseState => facts[index].watched ? "seen"
    : !facts[index].released ? "soon" : index === next ? "next" : "open";
  const stampAt = (index: number) => {
    const state = stateAt(index), fact = facts[index];
    if (state === "seen") return "İZLENDİ";
    if (state === "soon") {
      if (!fact.release) return "YAKINDA";
      const days = daysUntil(fact.release, today);
      return days <= 0 ? galaCountText(days) : `GALA · ${galaCountText(days)}`;
    }
    return state === "next" ? "SIRADAKİ" : "VİZYONDA";
  };
  const plateAt = (index: number) => {
    const state = stateAt(index), fact = facts[index];
    if (state === "seen") return "GÖSTERİLDİ";
    if (state === "soon") return fact.release ? galaDateText(fact.release, true) : "YAKINDA";
    return "ŞİMDİ GÖSTERİMDE";
  };
  const watchedCount = facts.filter(fact => fact.watched).length;
  const complete = total > 0 && watchedCount === total;
  const fact = current ? facts[selected] : null;
  const state = current ? stateAt(selected) : "open";
  const stamp = current ? stampAt(selected) : "";
  const saved = current ? watchlistIds.includes(current.id) : false;

  /* Maraton: vizyondaki izlenmemiş filmler şimdi başlar, aralarda 10 dk ara. */
  const plan: { index: number; media: Media; minutes: number; start: Date }[] = [];
  {
    const at = new Date(today);
    at.setSeconds(0, 0);
    items.forEach((media, index) => {
      if (!facts[index].released || facts[index].watched) return;
      const minutes = facts[index].minutes || 120;
      plan.push({ index, media, minutes, start: new Date(at) });
      at.setTime(at.getTime() + (minutes + MARATHON_BREAK) * 60_000);
    });
  }
  const planMinutes = plan.reduce((sum, row) => sum + row.minutes, 0);
  const planEnd = plan.length ? new Date(plan[plan.length - 1].start.getTime() + plan[plan.length - 1].minutes * 60_000) : null;

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const measure = () => {
      setCompact(root.clientWidth <= 760);
      const scale = root.offsetWidth ? root.getBoundingClientRect().width / root.offsetWidth : 1;
      root.style.setProperty("--fsa-height", `${window.innerHeight / Math.max(.5, scale)}px`);
      const row = rowRef.current;
      if (row?.offsetHeight) root.style.setProperty("--fsa-wh", `${row.offsetHeight}px`);
      const box = boxRef.current;
      if (box) setCastVisible(Math.max(1, Number(getComputedStyle(box).getPropertyValue("--fsa-cast-n")) || 4));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    if (rowRef.current) observer.observe(rowRef.current);
    window.addEventListener("resize", measure);
    return () => { observer.disconnect(); window.removeEventListener("resize", measure); };
  }, [Boolean(current)]);

  useEffect(() => {
    const focused = document.activeElement as HTMLElement | null;
    if (rootRef.current?.contains(focused) && focused?.hasAttribute("data-atlas-chapter")) {
      rootRef.current.querySelector<HTMLButtonElement>(`[data-atlas-chapter="${selected}"]`)?.focus({ preventScroll: true });
    }
  }, [selected]);

  // Komşu afişler önceden çözülsün: öne dönen vitrin boş açılmasın.
  useEffect(() => {
    for (let index = selected - 3; index <= selected + 3; index++) {
      const src = items[index]?.posterUrl;
      if (!src || warmedPosters.has(src)) continue;
      warmedPosters.add(src);
      const image = new Image();
      image.decoding = "async";
      image.src = src;
      image.decode?.().catch(() => {});
    }
  }, [selected, items]);

  // Künye, seçim durulunca istenir: hızlı geçişte ara filmler için istek açılmaz.
  const currentTmdb = current && current.type !== "show" ? Number(current.tmdbId) || 0 : 0;
  const [, setCreditsTick] = useState(0);
  useEffect(() => {
    if (!currentTmdb || creditsCache.has(currentTmdb)) return;
    let live = true;
    const timer = window.setTimeout(() => {
      loadCredits(currentTmdb).then(value => { if (live && value) setCreditsTick(tick => tick + 1); });
    }, 220);
    return () => { live = false; window.clearTimeout(timer); };
  }, [currentTmdb]);
  const credits = currentTmdb ? creditsCache.get(currentTmdb) : undefined;

  /* Bilet koparma: "İzledim" sonrası gişe camının arkasından bilet yükselir,
     koçanı koparılıp şeritteki yuvasına uçar, ana bilet geri iner. Yuva uçuş
     bitene kadar gizli kalır. Yeni bir koparma süreni anında bitirir. */
  useLayoutEffect(() => {
    const id = tearFor.current;
    if (!id) return;
    const index = items.findIndex(media => media.id === id);
    if (index < 0 || !facts[index]?.watched) return;
    tearFor.current = null;
    tearing.current?.();
    const map = mapRef.current, box = boxRef.current;
    const slot = map?.querySelector<HTMLElement>(`[data-stub="${index}"]`);
    if (!map || !box || !slot || prefersReducedMotion()) return;
    const { ticket, main, stub } = buildTicket(items[index], index);
    map.append(ticket);
    const mapRect = map.getBoundingClientRect(), boxRect = box.getBoundingClientRect();
    const width = ticket.offsetWidth, height = ticket.offsetHeight;
    ticket.style.left = `${Math.max(8, boxRect.left - mapRect.left + boxRect.width * .6 - width / 2)}px`;
    ticket.style.top = `${boxRect.top - mapRect.top - height - 12}px`;
    const stubRect = stub.getBoundingClientRect(), slotRect = slot.getBoundingClientRect();
    const dx = slotRect.left + slotRect.width / 2 - (stubRect.left + stubRect.width / 2);
    const dy = slotRect.top + slotRect.height / 2 - (stubRect.top + stubRect.height / 2);
    const scale = slotRect.height / Math.max(1, stubRect.height);
    slot.classList.add("is-arriving");
    const rise = ticket.animate([{ transform: `translateY(${height + 24}px)` }, { transform: "none", offset: .3 }, { transform: "none" }],
      { duration: 900, easing: "cubic-bezier(.2, .8, .2, 1)", fill: "both" });
    const sink = main.animate([{ transform: "none", opacity: 1 }, { transform: "none", opacity: 1, offset: .55 }, { transform: "translate(-6px, 10px) rotate(-2deg)", opacity: 1, offset: .7 }, { transform: `translateY(${height + 30}px) rotate(-2deg)`, opacity: 0 }],
      { duration: 1500, easing: "ease-in", fill: "both" });
    const fly = stub.animate([
      { transform: "none" },
      { transform: "none", offset: .4 },
      { transform: "translate(14px, -8px) rotate(9deg)", offset: .5 },
      { transform: `translate(${dx}px, ${dy}px) rotate(${(index % 3 - 1) * 3}deg) scale(${scale})` },
    ], { duration: 1500, easing: "cubic-bezier(.45, .05, .3, 1)", fill: "both" });
    let done = false;
    const stop = () => {
      if (done) return;
      done = true;
      rise.cancel(); sink.cancel(); fly.cancel();
      ticket.remove();
      slot.classList.remove("is-arriving");
      if (tearing.current === stop) tearing.current = null;
    };
    tearing.current = stop;
    fly.finished.then(() => {
      if (done) return;
      stop();
      slot.animate([{ transform: "scale(1.25)" }, { transform: "none" }], { duration: 260, easing: "cubic-bezier(.2, .8, .2, 1)" });
    }, () => {});
  });
  useEffect(() => () => tearing.current?.(), []);
  /* Isınma: ilk koparmadaki tek seferlik maliyet (yazı rasterı, katman, WAAPI)
     ekran açıldıktan sonra boşta, görünmez bir biletle önceden ödenir. */
  const hasItems = total > 0;
  useEffect(() => {
    if (!hasItems || prefersReducedMotion()) return;
    let warm: { ticket: HTMLDivElement; stop: () => void } | null = null;
    const timer = window.setTimeout(() => {
      const map = mapRef.current, media = items[0];
      if (!map || !media) return;
      const { ticket, main, stub } = buildTicket(media, 0);
      ticket.style.cssText = "left:0;top:0;opacity:0.001";
      map.append(ticket);
      const runs = [ticket, main, stub].map(element => element.animate([{ transform: "translateY(1px)" }, { transform: "none" }], { duration: 120 }));
      const stop = () => { runs.forEach(run => run.cancel()); ticket.remove(); };
      warm = { ticket, stop };
      runs[0].finished.then(stop, () => {});
    }, 1400);
    return () => { window.clearTimeout(timer); warm?.stop(); };
  }, [hasItems]);

  // Seri tamamlanınca plaket sallanarak iner (yalnız bu ekranda tamamlanırsa).
  useLayoutEffect(() => {
    const before = wasComplete.current;
    wasComplete.current = complete;
    if (before === false && complete && plaqueRef.current && !prefersReducedMotion()) {
      plaqueRef.current.animate([
        { transform: "translateY(-40px) rotate(-14deg)", opacity: 0 },
        { transform: "translateY(4px) rotate(7deg)", opacity: 1, offset: .45 },
        { transform: "rotate(-4deg)", offset: .7 },
        { transform: "rotate(2deg)", offset: .86 },
        { transform: "none" },
      ], { duration: 1200, delay: 900, easing: "ease-out", fill: "backwards" });
    }
  }, [complete]);

  // Neon: film değişince başlık kısa bir titremeyle yeniden yanar (yalnız opaklık, iptal + taze başlangıç).
  useEffect(() => {
    const before = flickerFor.current;
    flickerFor.current = selected;
    flicker.current?.cancel();
    flicker.current = null;
    if (before === null || before === selected || !titleRef.current || prefersReducedMotion()) return;
    flicker.current = titleRef.current.animate([
      { opacity: .1 }, { opacity: 1, offset: .2 }, { opacity: .3, offset: .34 }, { opacity: 1, offset: .5 }, { opacity: .6, offset: .66 }, { opacity: 1 },
    ], { duration: 520, easing: "steps(1, end)" });
  }, [selected]);

  const move = (direction: number) => {
    if (total) onFocusIndex(Math.max(0, Math.min(selected + direction, total - 1)));
  };

  const facts1 = current && fact
    ? [current.year || "", durationText(fact.minutes), current.rating ? `TMDB ${current.rating.toFixed(1)}` : ""].filter(Boolean).join(" · ")
    : "";
  const seanses = fact ? seansTimes(fact.minutes, today) : [];
  const seansIndex = seansPick && current && seansPick.id === current.id ? seansPick.index : 0;
  const stars = credits?.cast.length ? credits.cast : null;
  const castMax = stars ? Math.max(0, stars.length - castVisible) : 0;
  const castStart = castPage && current && castPage.id === current.id ? Math.min(castPage.start, castMax) : 0;
  const pageCast = (direction: number) => { if (current) setCastPage({ id: current.id, start: Math.max(0, Math.min(castStart + direction * castVisible, castMax)) }); };
  const reach = compact ? 2 : 4;
  const planShown = plan.slice(0, PLAN_ROWS);

  return (
    <section ref={rootRef} className={`fsa${compact ? " is-compact" : ""}${complete ? " is-complete" : ""}`} data-film-series-interior={collection.id}
      style={{ "--fsa-a": accentOf(collection) } as React.CSSProperties} aria-label={`${title} lobisi`}>
      <header className="fsa-header">
        <button type="button" className="fsa-back" onClick={onBack}><ArrowLeft size={21} /> Film Serilerine Dön</button>
        <div className="fsa-marquee">
          <i className="fsa-marquee-bulbs" aria-hidden="true" />
          <small>{complete ? <><span className="fsa-marquee-done">SERİ TAMAMLANDI · </span><span className="fsa-marquee-now">ŞİMDİ GÖSTERİMDE · </span></> : "ŞİMDİ GÖSTERİMDE · "}SALİ SİNEMA</small>
          <h1 title={title} aria-label={title} className={tiles ? "" : "is-plain"} style={{ "--fsa-n": String(Array.from(marquee).length) } as React.CSSProperties}>
            {tiles
              ? Array.from(marquee).map((char, index) => <span key={index} aria-hidden="true" className={char === " " ? "is-space" : undefined}>{char === " " ? "" : char}</span>)
              : <span aria-hidden="true">{marquee}</span>}
          </h1>
          {complete && <span ref={plaqueRef} className="fsa-plaque">SERİ TAMAMLANDI<small>{total} / {total} FİLM</small></span>}
        </div>
        <div className="fsa-meta"><span>{total} FİLM</span>{years && <span>{years}</span>}</div>
      </header>
      {current && fact ? <div ref={mapRef} className="fsa-map" aria-label="Serideki filmler"
        onPointerDown={event => { if (event.pointerType === "touch") touchStart.current = { x: event.clientX, y: event.clientY }; }}
        onPointerCancel={() => { touchStart.current = null; }}
        onPointerUp={event => {
          const start = touchStart.current;
          touchStart.current = null;
          if (!start) return;
          const dx = event.clientX - start.x;
          if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(event.clientY - start.y) * 1.5) { suppressClickUntil.current = Date.now() + 400; move(dx < 0 ? 1 : -1); }
        }}
        onClickCapture={event => { if (Date.now() < suppressClickUntil.current) { event.preventDefault(); event.stopPropagation(); } }}
      >
        <i className="fsa-floor" aria-hidden="true" />
        <div className="fsa-wall">
          <div ref={rowRef} className="fsa-row" aria-label="Tüm filmler">
            {items.map((media, index) => {
              const offset = index - selected, away = Math.abs(offset), side = offset < 0 ? -1 : 1;
              const step = Math.min(away, reach + 1);
              const caseState = stateAt(index);
              if (away <= reach + 1) postersShown.current.add(media.id);
              const x = offset === 0 ? 0 : side * ((compact ? .62 : .82) + (step - 1) * (compact ? .32 : .46));
              const z = offset === 0 ? .1 : -(.23 + (step - 1) * .12);
              return <button type="button" key={media.id} data-atlas-chapter={index}
                className={`fsa-case is-${caseState}${offset === 0 ? " is-active" : ""}${away > reach ? " is-away" : ""}`}
                style={{ "--x": String(x), "--z": String(z), "--ry": `${offset === 0 ? 0 : -side * 46}deg`, zIndex: 40 - step } as React.CSSProperties}
                tabIndex={offset === 0 ? 0 : -1}
                aria-label={`${index + 1}. ${media.title}${caseState === "seen" ? ", izlendi" : ""}`}
                aria-current={offset === 0 ? "step" : undefined}
                onClick={() => (offset === 0 ? onSelectMedia(media) : onFocusIndex(index))}
                onKeyDown={event => { if (event.key === "Enter" && offset === 0) { event.preventDefault(); onSelectMedia(media); } }}>
                <span className="fsa-case-spot" aria-hidden="true" />
                <span className="fsa-case-frame">
                  {postersShown.current.has(media.id) ? <CaseArt media={media} collection={collection} /> : <span className="fsa-art-fallback" aria-hidden="true" />}
                  <span className="fsa-case-dim" aria-hidden="true" />
                  <span className="fsa-case-bulbs" aria-hidden="true" />
                </span>
                <span className={`fsa-case-plate is-${caseState}`} aria-hidden="true">{plateAt(index)}</span>
              </button>;
            })}
          </div>
        </div>
        <div className="fsa-stubs" aria-label={`Bilet koçanları: ${watchedCount} / ${total}`} style={{ "--fsa-n": String(total) } as React.CSSProperties}>
          <span className="fsa-stubs-label">KOÇANLAR · {watchedCount}/{total}</span>
          <span className="fsa-stubs-row">
            {items.map((media, index) => <span key={media.id} data-stub={index} aria-hidden="true"
              className={`fsa-stub${facts[index].watched ? " is-torn" : ""}${index === selected ? " is-current" : ""}`}
              style={{ "--tilt": `${(index % 3 - 1) * 3}deg` } as React.CSSProperties}>{total > 14 ? index + 1 : roman(index + 1)}</span>)}
          </span>
        </div>
        <div ref={boxRef} className={`fsa-box${view === "marathon" ? " is-marathon" : ""}`}>
          <div className="fsa-neon" aria-hidden="true">
            <span className="fsa-neon-word">{view === "marathon" ? "MARATON" : "GİŞE"}</span>
            <span className={`fsa-neon-open${complete ? " is-done" : ""}`}>{complete ? "SERİ BİTTİ" : "AÇIK"}</span>
          </div>
          {view === "marathon" ? <>
            <div className="fsa-box-main">
              <h2>Maraton planı</h2>
              {plan.length
                ? <ol className={`fsa-plan${planShown.length > 4 ? " is-two" : ""}`} style={{ "--fsa-rows": String(Math.ceil(planShown.length / 2)) } as React.CSSProperties}>
                  {planShown.map(row => <li key={row.media.id} className={row.index === selected ? "is-current" : undefined}>
                    <span>{roman(row.index + 1)}</span>
                    <b title={row.media.title}>{getChapterTitle(row.media.title, titles)}</b>
                    <time>{dayWord(row.start, today) ? `${dayWord(row.start, today)} ` : ""}{clockText(row.start)}</time>
                  </li>)}
                </ol>
                : <p className="fsa-overview">Planlanacak film kalmadı: serinin vizyondaki bütün filmlerini izledin.</p>}
              {plan.length > PLAN_ROWS && <p className="fsa-plan-more">ve {plan.length - PLAN_ROWS} film daha</p>}
            </div>
            <div className="fsa-box-side">
              {planEnd ? <div className="fsa-seans">
                <span>ŞİMDİ BAŞLARSAN · ARALAR {MARATHON_BREAK} DK</span>
                <div className="fsa-gala"><b>Bitiş {dayWord(planEnd, today) ? `${dayWord(planEnd, today)} ` : "bugün "}{clockText(planEnd)}</b>
                  <small>{plan.length} FİLM · {durationText(planMinutes).toLocaleUpperCase("tr-TR")}{plan.length > 1 ? ` · ${plan.length - 1} ARA` : ""}</small></div>
              </div> : <div className="fsa-seans"><span>MARATON</span><div className="fsa-gala"><b>Seri tamamlandı</b></div></div>}
              <div className="fsa-actions">
                {plan[0] && <button type="button" className="fsa-play" onClick={() => onSelectMedia(plan[0].media)}><Play size={18} fill="currentColor" /> Maratonu Başlat</button>}
                <button type="button" className="fsa-save fsa-marathon-toggle" aria-pressed onClick={() => setView("box")}><Clock size={18} /><span>Gişeye Dön</span></button>
              </div>
            </div>
          </> : <>
            <div className="fsa-box-main">
              <span className="fsa-eye">{state === "soon" ? "YAKINDA" : "ŞİMDİ GÖSTERİMDE"} · {roman(selected + 1)}. FİLM</span>
              <h2 ref={titleRef} title={current.title}>{getChapterTitle(current.title, titles)}</h2>
              <div className="fsa-facts"><span>{facts1}</span><span className={`fsa-stamp is-${state}`}>{stamp}</span></div>
              <p className="fsa-tagline">{credits?.tagline ? `“${credits.tagline}”` : ""}</p>
              <p className="fsa-overview">{current.overview || collection.description}</p>
            </div>
            <div className="fsa-stars" aria-label="Başrol oyuncuları">
              <div className="fsa-stars-head"><em>YILDIZLAR</em>{credits?.directors.length ? <span className="fsa-director"><em>YÖNETMEN</em>{credits.directors.join(", ")}</span> : null}
                {stars && stars.length > castVisible ? <span className="fsa-stars-count">{castStart + 1}–{Math.min(castStart + castVisible, stars.length)} / {stars.length}</span> : null}</div>
              <div className="fsa-stars-body">
              <button type="button" className="fsa-stars-nav" aria-label="Önceki oyuncular" disabled={!stars || castStart <= 0} onClick={() => pageCast(-1)}><ChevronLeft size={20} /></button>
              <div className="fsa-stars-view">
              <div className="fsa-stars-row" style={{ "--fsa-cast-start": String(castStart) } as React.CSSProperties}>
                {(stars || [0, 1, 2, 3].map(() => null)).map((star, index) => <figure key={star ? `${star.name}-${index}` : index} className={`fsa-star${star ? "" : " is-empty"}`}>
                  <span className="fsa-star-photo">{star?.photo ? <img src={star.photo} alt="" decoding="async" loading="eager" referrerPolicy="no-referrer" draggable={false} /> : star ? <b>{star.name.split(/\s+/).map(part => part[0]).slice(0, 2).join("")}</b> : null}</span>
                  <figcaption>{star && <><b>{star.name}</b>{star.character && <small>{star.character}</small>}</>}</figcaption>
                </figure>)}
              </div>
              </div>
              <button type="button" className="fsa-stars-nav" aria-label="Sonraki oyuncular" disabled={!stars || castStart >= castMax} onClick={() => pageCast(1)}><ChevronRight size={20} /></button>
              </div>
            </div>
            <div className="fsa-box-side">
              {state === "soon"
                ? <div className="fsa-seans"><span>GALA</span><div className="fsa-gala"><b>{fact.release ? galaDateText(fact.release) : "Tarih bekleniyor"}</b>{fact.release && <small>{galaCountText(daysUntil(fact.release, today))}</small>}</div></div>
                : <div className="fsa-seans"><span>BUGÜNKÜ SEANSLAR · BİTİŞ {seanses[seansIndex]?.end}</span>
                  <div className="fsa-leds">{seanses.map((seans, index) => <button type="button" key={index} className={`fsa-led${index === seansIndex ? " is-on" : ""}`} aria-pressed={index === seansIndex}
                    aria-label={`Seans ${seans.day ? `${seans.day} ` : ""}${seans.time}, bitiş ${seans.end}`} onClick={() => setSeansPick({ id: current.id, index })}>
                    {seans.time}<small>{seans.day}</small></button>)}</div></div>}
              <div className="fsa-actions">
                <button type="button" className="fsa-play" onClick={() => onSelectMedia(current)}><Play size={18} fill="currentColor" /> İzlemeye Başla</button>
                <button type="button" className="fsa-save" aria-label={saved ? "Listemden çıkar" : "Listeme ekle"} title={saved ? "Listemden çıkar" : "Listeme ekle"} aria-pressed={saved} onClick={() => onToggleWatchlist(current.id)}><Bookmark size={18} fill={saved ? "currentColor" : "none"} /><span>{saved ? "Listemde" : "Listeme Ekle"}</span></button>
                <button type="button" className="fsa-save fsa-marathon-toggle" aria-label="Maraton planı" title="Maraton planı" aria-pressed={false} onClick={() => setView("marathon")}><Clock size={18} /><span>Maraton</span></button>
                <button type="button" className={`fsa-watch-toggle${fact.watched ? " is-watched" : ""}`} aria-label={fact.watched ? "İzlendi işaretini kaldır" : "İzlendi olarak işaretle"} aria-pressed={fact.watched}
                  onClick={() => { if (!fact.watched) tearFor.current = current.id; toggleWatched(current); }}>
                  <span className="fsa-watch-check"><Check size={13} strokeWidth={2.5} /></span>
                  <span>{fact.watched ? "İzlendi" : "İzledim"}</span>
                </button>
              </div>
            </div>
          </>}
        </div>
      </div> : <div className="fsa-map fsa-empty" role="status"><Film size={38} /><h2>{isLoading ? "Lobi hazırlanıyor…" : "Bu seride henüz film bulunamadı."}</h2><p>{isLoading ? "Serinin afişleri ve film bilgileri yükleniyor." : "Film serilerine dönerek başka bir koleksiyon seçebilirsin."}</p></div>}
      {total > 0 && <footer className="fsa-bottom">
        <span>← → VİTRİN · ENTER İZLE</span>
        <span className={`fsa-progress${complete ? " is-complete" : ""}`}><span className="fsa-progress-track" aria-hidden="true"><i style={{ width: `${watchedCount / total * 100}%` }} /></span>{complete && <Check size={12} />} {watchedCount} / {total} İZLENDİ{complete && " · SERİ TAMAMLANDI"}</span>
        <span className="fsa-sr" role="status">{current?.title}, {selected + 1} / {total}{fact?.watched ? ", izlendi" : ""}</span>
      </footer>}
    </section>
  );
};
