import React, { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { Collection, Media } from "../types";
import { wrapSeriesIndex } from "./filmSeriesOrbit";
import { SeriesFilters } from "./SeriesFilters";
import { seriesEmptyMessage, type SeriesFilter, type SeriesProgress } from "../services/seriesProgress";
import { getWatchedSnapshot, subscribeWatched } from "../services/watchedStore";
import { buildSalonSeries, galaCountText, galaDateText, SALON_HALL_SIZE, seansFinish, type SalonSeries } from "../services/seriesSalon";
import { FILM_SERIES_ACCENTS } from "../filmSeriesAccents";
import "./SeriesEmblemCard.css";
import "./FilmSeriesSalonPlan.css";

type Props = {
  items: Collection[];
  filter: SeriesFilter;
  counts: Record<SeriesFilter, number>;
  progress: Record<string, SeriesProgress>;
  catalogNumbers: Record<string, number>;
  /** Seri içi ekranda yüklenen tam film listeleri (getSeriesProgress ile aynı kaynak). */
  loadedItems?: Record<string, Media[]>;
  onFilterChange: (filter: SeriesFilter) => void;
  focusedIndex: number;
  isRowFocused: boolean;
  /** Satır ekranda görünüyor mu (yan menü odaklıyken de görünür). */
  isVisible?: boolean;
  onFocusIndex: (index: number) => void;
  onSelectCollection: (collection: Collection, index: number) => void;
  onOpenAll: (index: number) => void;
};

const FALLBACK_ACCENT = "f0d9a8";
const POP_MS = 1800;

const displayTitle = (title: string) =>
  title.replace(/\s*(?:\[(?:Seri|Koleksiyon)\]| Koleksiyonu| Collection| Serisi)\s*$/i, "").trim() || title;
const accentRgb = (collection: Collection) => {
  const hex = FILM_SERIES_ACCENTS[Number(collection.tmdbId)] || FALLBACK_ACCENT;
  return `${parseInt(hex.slice(0, 2), 16)} ${parseInt(hex.slice(2, 4), 16)} ${parseInt(hex.slice(4, 6), 16)}`;
};
const yearsOf = (series: SalonSeries) => !series.firstYear ? "Yakında"
  : series.firstYear === series.lastYear ? String(series.firstYear) : `${series.firstYear}–${series.lastYear}`;
const artOf = (collection?: Collection) => collection?.backdropUrl || collection?.posterUrl || "";
const pad = (value: number) => String(value).padStart(2, "0");
const stampOf = (series: SalonSeries) => series.completed ? "sold" : series.caughtUp ? "wait" : "";
const tmdbIdOf = (collection?: Collection) =>
  collection?.tmdbId || /^tmdb-collection-(\d+)$/.exec(collection?.id || "")?.[1] || "";
const emblemOf = (collection?: Collection) => {
  const id = tmdbIdOf(collection);
  return id ? `/film-series/emblems/${id}.webp` : "";
};

/* ---------- Kağıt Tiyatro sahnesi ----------
   Perde bir kâğıt tiyatro: arkada boyalı fon (seri görseli), önünde seriye özgü
   kesik kâğıt tepeler (TMDB kimliğiyle tohumlanır, her açılışta aynı), çubuklu
   amblem kuklası, sahne önünde film başına bir lamba. */
const sceneryCache = new Map<string, { hills: string; peaks: string }>();
function sceneryOf(collection: Collection) {
  const cached = sceneryCache.get(collection.id);
  if (cached) return cached;
  let seed = Number(tmdbIdOf(collection));
  if (!seed) for (const ch of collection.id) seed = (seed * 31 + ch.charCodeAt(0)) % 2147483647;
  let x = seed % 2147483647;
  if (x <= 0) x += 2147483646;
  const r = () => { x = (x * 16807) % 2147483647; return (x - 1) / 2147483646; };
  const a = r() * 6, b = r() * 6, f1 = .05 + r() * .05, f2 = .14 + r() * .1;
  const hills = ["0% 100%"];
  for (let at = 0; at <= 100; at += 2) hills.push(`${at}% ${(44 + 20 * Math.sin(at * f1 + a) + 9 * Math.sin(at * f2 + b)).toFixed(1)}%`);
  hills.push("100% 100%");
  const peaks = ["0% 100%", "0% 72%"];
  for (let at = 0; at < 100;) {
    const w = 3 + r() * 8, h = 22 + r() * 60;
    peaks.push(`${Math.min(100, at + w / 2).toFixed(1)}% ${(100 - h).toFixed(1)}%`);
    at += w;
    peaks.push(`${Math.min(100, at).toFixed(1)}% ${(66 + r() * 16).toFixed(1)}%`);
  }
  peaks.push("100% 100%");
  const scene = { hills: `polygon(${hills.join(",")})`, peaks: `polygon(${peaks.join(",")})` };
  sceneryCache.set(collection.id, scene);
  return scene;
}

/* Seyircinin gördüğü son durum modül düzeyinde tutulur: ana sayfa seri içi
   ekranda kapanır, oynatıcı %90'da filmi işaretler; salona dönüldüğünde yalnız
   yeni dolan koltuk oturma animasyonu alır. Açılışta mevcut izlenenler sessizdir. */
const seenSeats = new Set<string>(getWatchedSnapshot());
const seatPopUntil = new Map<string, number>();
const seenStamps = new Map<string, string>();
const stampPopUntil = new Map<string, number>();
const warmedArt = new Set<string>();

function claimSeat(key: string, watched: boolean, now: number, live: boolean) {
  if (!key) return false;
  if (!watched) {
    if (live) seenSeats.delete(key);
    return false;
  }
  if (live && !seenSeats.has(key)) {
    seenSeats.add(key);
    seatPopUntil.set(key, now + POP_MS);
  }
  return (seatPopUntil.get(key) ?? 0) > now;
}

function claimStamp(id: string, stamp: string, now: number, live: boolean) {
  if (live) {
    const before = seenStamps.get(id);
    seenStamps.set(id, stamp);
    if (stamp && before !== undefined && before !== stamp) stampPopUntil.set(id, now + POP_MS);
  }
  return (stampPopUntil.get(id) ?? 0) > now;
}

/* ---------- Perdeye yürüyüş ----------
   Giriş: ışıklar kararır, kamera perdenin merkezine ilerler (yalnız transform),
   perdedeki görsel tam ekran perdeye dönüşür; seri içi ekran onun altında açılır.
   Dönüş: salon perdeye yakın başlar, geri çekilir ve aynı koltuk bloğuna iner. */
let walkReturn: { id: string } | null = null;
const prefersReducedMotion = () => typeof window.matchMedia === "function"
  && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function screenPush(root: HTMLElement) {
  const screen = root.querySelector<HTMLElement>(".fsp-screen");
  if (!screen) return null;
  const box = root.getBoundingClientRect();
  const rect = screen.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const scale = Math.max(window.innerWidth / rect.width, (window.innerHeight * 0.62) / rect.height) * 1.08;
  return {
    origin: `${(cx - box.left).toFixed(1)}px ${(cy - box.top).toFixed(1)}px`,
    transform: `translate(${(window.innerWidth / 2 - cx).toFixed(1)}px, ${(window.innerHeight / 2 - cy).toFixed(1)}px) scale(${scale.toFixed(3)})`,
  };
}

function raiseCurtain(src: string, accent: string) {
  const curtain = document.createElement("div");
  curtain.className = "fsp-curtain";
  curtain.setAttribute("aria-hidden", "true");
  curtain.style.setProperty("--fsp-a", accent);
  if (src) {
    const image = document.createElement("img");
    image.alt = "";
    image.decoding = "async";
    image.src = src;
    curtain.appendChild(image);
  }
  document.body.appendChild(curtain);
  void curtain.offsetWidth;
  curtain.classList.add("is-on");
  return curtain;
}

function lowerCurtain(curtain: HTMLElement, after: () => void) {
  // Önce seri içi ekranın kararmış dünyasına benzer, sonra çekilir.
  curtain.classList.add("is-atlas");
  window.setTimeout(() => {
    curtain.classList.add("is-off");
    window.setTimeout(() => { curtain.remove(); after(); }, 460);
  }, 260);
}

const durationParts = (minutes: number) => {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return <>{hours > 0 && <>{hours}<small>sa</small></>}{(rest > 0 || !hours) && <>{hours ? String(rest).padStart(2, "0") : rest}<small>dk</small></>}</>;
};

/* Perde görselleri ve amblemler önceden indirilip çözülür; çözülmüş olanlar tuşla
   aynı anda sahneye çıkar. Yalnız son ~40 görselin referansı tutulur (bellek sınırı). */
const artReady = new Map<string, HTMLImageElement>();
function warmArt(src: string) {
  if (!src || warmedArt.has(src)) return;
  warmedArt.add(src);
  const image = new Image();
  image.decoding = "async";
  image.src = src;
  image.decode().then(() => {
    artReady.set(src, image);
    if (artReady.size > 40) artReady.delete(artReady.keys().next().value as string);
  }, () => warmedArt.delete(src));
}

/** İki katmanlı perde: yeni görsel üstte kısa bir geçişle belirir, eskisi altında
 *  tam görünür kalır. Ölçüm (kurulu uygulama, yavaş basış): başlık ~50 ms'de
 *  değişirken görsel 140–600 ms eski seride kalıyordu; perde "donmuş" görünüyordu.
 *  Artık çözülmüş görsel aynı karede gelir; çözülmemişse çözülür çözülmez gelir.
 *  Yalnız çok hızlı basışta ve görsel hazır değilse 90 ms beklenir. Yarıda kalan
 *  geçişte taban tam görünen katman olarak kalır (perde kararmaz). */
function SalonScreenArt({ src: requested }: { src: string }) {
  const [src, setSrc] = useState(requested);
  const [shown, setShown] = useState(requested);
  const [previous, setPrevious] = useState<string>();
  // Geçiş sürerken tabandaki görsele geri dönülürse o katman yeniden açılmaz (anında).
  // İlk açılışta da (ör. seri içinden dönüş) perde siyahtan açılmaz.
  const [instant, setInstant] = useState<string | undefined>(requested);
  const live = useRef({ src, shown, previous });
  live.current = { src, shown, previous };
  const lastAsk = useRef(0);

  const reveal = (value: string) => {
    const { src: wanted, shown: current, previous: base } = live.current;
    if (value !== wanted || value === current) return;
    if (value === base) {
      setPrevious(undefined);
      setInstant(value);
    } else {
      setPrevious(base ?? current);
      setInstant(undefined);
    }
    setShown(value);
    live.current = { ...live.current, shown: value, previous: value === base ? undefined : base ?? current };
  };

  useLayoutEffect(() => {
    if (requested === src) return;
    const now = performance.now();
    const rapid = now - lastAsk.current < 140;
    lastAsk.current = now;
    const go = () => {
      setSrc(requested);
      live.current = { ...live.current, src: requested };
      if (artReady.has(requested)) reveal(requested);
    };
    if (!rapid || artReady.has(requested)) { go(); return; }
    const timer = window.setTimeout(go, 90);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requested, src]);

  const layers = [previous, shown, src].filter((value, i, all): value is string => Boolean(value) && all.indexOf(value) === i);
  return <>{layers.map(value => (
    <img key={value} src={value} alt="" decoding="async" draggable={false}
      className={value === shown ? `is-on is-top${value === instant ? " is-instant" : ""}` : value === previous ? "is-on" : undefined}
      onLoad={event => { event.currentTarget.decode().then(() => reveal(value), () => reveal(value)); }}
      onError={() => reveal(value)}
      onAnimationEnd={value === shown ? () => setPrevious(undefined) : undefined} />
  ))}</>;
}

export const FilmSeriesSalonPlan: React.FC<Props> = ({
  items, filter, counts, loadedItems, onFilterChange, focusedIndex, isRowFocused, isVisible,
  onFocusIndex, onSelectCollection, onOpenAll,
}: Props) => {
  const rootRef = useRef<HTMLElement>(null);
  const planRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const latched = useRef({ filter, index: 0 });
  const nativeCardFocus = useRef(false);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const suppressClickUntil = useRef(0);
  const [columns, setColumns] = useState(4);
  const [failedEmblem, setFailedEmblem] = useState<string>();
  const watched = useSyncExternalStore(subscribeWatched, getWatchedSnapshot, getWatchedSnapshot);

  const total = items.length;
  const remembered = latched.current.filter === filter ? latched.current.index : 0;
  const index = Math.max(0, Math.min(isRowFocused ? focusedIndex : remembered, total - 1));
  const halls = Math.ceil(total / SALON_HALL_SIZE);
  const hall = Math.floor(index / SALON_HALL_SIZE);
  const hallStart = hall * SALON_HALL_SIZE;
  const hallItems = items.slice(hallStart, hallStart + SALON_HALL_SIZE);
  const live = isVisible ?? isRowFocused;
  const now = Date.now();

  // Gün değişince gala sayaçları ve vizyon durumu yenilenir.
  const day = new Date().toDateString();
  const allSeries = useMemo(
    () => items.map(collection => buildSalonSeries(collection, watched, loadedItems?.[collection.id])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [items, watched, loadedItems, day],
  );
  const hallStats = useMemo(() => Array.from({ length: halls }, (_, h) => {
    const slice = allSeries.slice(h * SALON_HALL_SIZE, (h + 1) * SALON_HALL_SIZE);
    return {
      seats: slice.reduce((sum, series) => sum + series.total, 0),
      full: slice.reduce((sum, series) => sum + series.watched, 0),
      count: slice.length,
    };
  }), [allSeries, halls]);
  const occupied = hallStats.reduce((sum, stat) => sum + stat.full, 0);
  const current = items[index];
  const currentSeries = allSeries[index];
  const emblem = emblemOf(current);

  useLayoutEffect(() => {
    const root = rootRef.current;
    const plan = planRef.current;
    if (!root || !plan) return;
    const viewport = root.closest<HTMLElement>("#launcher-scroll-viewport");
    const measure = () => {
      setColumns(Number(getComputedStyle(plan).getPropertyValue("--fsp-columns")) || 4);
      root.style.setProperty("--fsp-height", `${viewport?.clientHeight || window.innerHeight}px`);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    if (viewport) observer.observe(viewport);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);

  useLayoutEffect(() => {
    if (!isRowFocused) {
      nativeCardFocus.current = false;
      if (rootRef.current?.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
      return;
    }
    latched.current = { filter, index };
    // Salon değişince bloklar yeniden kurulur; odak yeni seçili bloğa taşınır.
    if (nativeCardFocus.current) {
      rootRef.current?.querySelector<HTMLButtonElement>(`[data-film-series-card="${index}"]`)?.focus({ preventScroll: true });
    }
  }, [isRowFocused, index, filter, columns]);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root || !isRowFocused) return;
    const onVertical = (event: Event) => {
      const down = (event as CustomEvent<string>).detail === "ArrowDown";
      const inTools = root.querySelector(".fsp-tools")?.contains(document.activeElement);
      if (inTools) {
        if (!down || !total) return;
        root.querySelector<HTMLButtonElement>(`[data-film-series-card="${index}"]`)?.focus({ preventScroll: true });
      } else {
        const local = index - hallStart;
        const row = Math.floor(local / columns);
        if (down) {
          if ((row + 1) * columns >= hallItems.length) return;
          onFocusIndex(hallStart + Math.min(local + columns, hallItems.length - 1));
        } else {
          if (row === 0) return;
          onFocusIndex(index - columns);
        }
      }
      event.preventDefault();
    };
    root.addEventListener("sali:film-series-vertical", onVertical);
    return () => root.removeEventListener("sali:film-series-vertical", onVertical);
  }, [isRowFocused, onFocusIndex, index, columns, hallStart, hallItems.length, total]);

  // Etkin salon sekmesini şeridin ortasına getir (yalnız şeridin kendisi kayar).
  const trackPlaced = useRef(false);
  useLayoutEffect(() => {
    const track = trackRef.current;
    const tab = track?.children[hall] as HTMLElement | undefined;
    if (!track || !tab) return;
    const left = Math.max(0, tab.offsetLeft - (track.clientWidth - tab.offsetWidth) / 2);
    if (Math.abs(track.scrollLeft - left) > 1) track.scrollTo({ left, behavior: trackPlaced.current ? "smooth" : "auto" });
    trackPlaced.current = true;
  }, [hall, halls]);

  // Seçilinin komşularının perde görsellerini önceden çöz (salon sınırını aşarak).
  useEffect(() => {
    if (!live) return;
    // Yan komşular önce; ±4 aşağı/yukarı satırı da kapsar.
    for (const step of [1, -1, 2, -2, 3, -3, 4, -4]) {
      const collection = items[wrapSeriesIndex(index + step, items.length)];
      if (collection) { warmArt(artOf(collection)); warmArt(emblemOf(collection)); }
    }
  }, [items, index, live]);

  // Sahne değişimi: tepeler kulisten kayar, amblem pop-up kitap gibi kalkar, afiş
  // salınır. Hepsi transform. Her değişimde koşan hareketler iptal edilip taze
  // başlar; basılı tutmada (160 ms altı) yalnız tepeler kısa kayar.
  const sceneRef = useRef<HTMLDivElement>(null);
  const sceneShown = useRef<{ id: string; index: number; at: number } | null>(null);
  const sceneMotion = useRef<Animation[]>([]);
  const currentId = current?.id;
  useLayoutEffect(() => {
    const scene = sceneRef.current;
    const before = sceneShown.current;
    if (!scene || !currentId) return;
    const at = performance.now();
    sceneShown.current = { id: currentId, index, at };
    if (!before || before.id === currentId || prefersReducedMotion() || typeof scene.animate !== "function") return;
    let dir = index >= before.index ? 1 : -1;
    if (Math.abs(index - before.index) > total / 2) dir = -dir; // sondan başa sarma
    const rapid = at - before.at < 160;
    sceneMotion.current.forEach(animation => animation.cancel());
    sceneMotion.current = [];
    const ease = "cubic-bezier(.2, .8, .2, 1)";
    const run = (selector: string, keyframes: Keyframe[], options: KeyframeAnimationOptions) => {
      const element = scene.querySelector<HTMLElement>(selector);
      if (element) sceneMotion.current.push(element.animate(keyframes, options));
    };
    const reach = rapid ? .3 : 1;
    run(".fsp-hills.is-back", [{ transform: `translateX(${dir * 26 * reach}%)` }, { transform: "none" }],
      { duration: rapid ? 240 : 520, easing: ease });
    run(".fsp-hills.is-front", [{ transform: `translateX(${dir * 40 * reach}%)` }, { transform: "none" }],
      { duration: rapid ? 240 : 520, delay: rapid ? 0 : 50, easing: ease, fill: "backwards" });
    if (rapid) return;
    run(".fsp-puppet-pop", [{ transform: "rotateX(86deg)" }, { transform: "rotateX(-9deg)", offset: .7 }, { transform: "none" }],
      { duration: 520, delay: 80, easing: ease, fill: "backwards" });
    run(".fsp-banner", [
      { transform: `rotate(${dir * -6}deg)` }, { transform: `rotate(${dir * 2.5}deg)`, offset: .5 },
      { transform: `rotate(${dir * -.8}deg)`, offset: .8 }, { transform: "none" },
    ], { duration: 680, easing: "ease-out" });
  }, [currentId, index, total]);

  const walking = useRef(false);
  const startWalk = (collection: Collection, cardIndex: number) => {
    if (walking.current) return;
    const root = rootRef.current;
    const push = root && !prefersReducedMotion() ? screenPush(root) : null;
    if (!root || !push) {
      onSelectCollection(collection, cardIndex);
      return;
    }
    walking.current = true;
    walkReturn = { id: collection.id };
    root.style.transformOrigin = push.origin;
    root.classList.add("is-walking");
    requestAnimationFrame(() => { root.style.transform = push.transform; });
    const src = artOf(collection);
    const accent = accentRgb(collection);
    window.setTimeout(() => {
      const curtain = raiseCurtain(src, accent);
      window.setTimeout(() => {
        onSelectCollection(collection, cardIndex);
        // Seri içi ekran ilk karesini boyasın, perde sonra çekilsin.
        requestAnimationFrame(() => requestAnimationFrame(() => window.setTimeout(() => lowerCurtain(curtain, () => {
          if (!root.isConnected) return;
          // Seçim bir nedenle açılmadıysa salon eski haline döner.
          root.classList.remove("is-walking");
          root.style.transform = "";
          walking.current = false;
          walkReturn = null;
        }), 200)));
      }, 340);
    }, 380);
  };

  // App'in klavye yolu (odakta DOM düğmesi yokken Enter) önce galeriye sorar.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const onOpen = (event: Event) => {
      const at = Number((event as CustomEvent<number>).detail);
      const collection = items[at];
      if (!collection) return;
      event.preventDefault();
      startWalk(collection, at);
    };
    root.addEventListener("sali:film-series-open", onOpen);
    return () => root.removeEventListener("sali:film-series-open", onOpen);
  });

  // Seri içinden dönüş: salon perdeye yakın başlar ve geri çekilir.
  useLayoutEffect(() => {
    const back = walkReturn;
    const root = rootRef.current;
    if (!back || !root || items[index]?.id !== back.id || prefersReducedMotion()) {
      walkReturn = null;
      return;
    }
    const push = screenPush(root);
    if (!push) { walkReturn = null; return; }
    root.style.transformOrigin = push.origin;
    root.style.transform = push.transform;
    root.classList.add("is-dimmed");
    void root.offsetWidth;
    const frame = requestAnimationFrame(() => {
      root.classList.add("is-returning");
      root.classList.remove("is-dimmed");
      root.style.transform = "";
    });
    const done = window.setTimeout(() => {
      walkReturn = null;
      root.classList.remove("is-returning");
      root.querySelector<HTMLElement>(`[data-film-series-card="${index}"]`)?.classList.add("is-landed");
    }, 860);
    return () => {
      // StrictMode'un deneme temizliğinde salon yakınlaştırılmış kalmasın.
      cancelAnimationFrame(frame);
      window.clearTimeout(done);
      root.classList.remove("is-dimmed", "is-returning");
      root.style.transform = "";
    };
    // Yalnız ilk çizimde: dönüş anını yakalar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const goHall = (target: number, keepOffset: boolean) => {
    if (halls <= 1) return;
    const nextHall = wrapSeriesIndex(target, halls);
    const offset = keepOffset ? index - hallStart : 0;
    onFocusIndex(Math.min(nextHall * SALON_HALL_SIZE + offset, total - 1));
  };

  const rows: number[][] = [];
  for (let i = 0; i < hallItems.length; i += columns) {
    rows.push(Array.from({ length: Math.min(columns, hallItems.length - i) }, (_, c) => hallStart + i + c));
  }

  const progressPill = (() => {
    if (!currentSeries) return null;
    const { watched: count, total: seats, next } = currentSeries;
    if (currentSeries.completed) return <span className="fsp-pill is-done">KAPALI GİŞE · SERİ TAMAMLANDI</span>;
    const bar = <span className="fsp-pill-bar" aria-hidden="true"><i style={{ transform: `scaleX(${seats ? count / seats : 0})` }} /></span>;
    if (currentSeries.caughtUp) return <span className="fsp-pill">{bar}{count}/{seats} · YENİ FİLM BEKLENİYOR</span>;
    if (count) return <span className="fsp-pill">{bar}{count}/{seats} İZLENDİ · SIRADAKİ KOLTUK {next + 1}</span>;
    return <span className="fsp-pill">{bar}HENÜZ BAŞLANMADI</span>;
  })();

  // Seans saati: TMDB süreleri, yalnız vizyondaki filmler.
  const seansClock = (() => {
    if (!currentSeries) return null;
    const series = currentSeries;
    let label: string, minutes: number, note: React.ReactNode;
    if (series.completed) {
      [label, minutes, note] = ["SEANS TAMAMLANDI", series.minutes, "salonda geçen süre"];
    } else if (series.caughtUp && series.galaDays !== null) {
      // Vizyondakiler bitti: saat gala geri sayımına döner.
      return (
        <span className="fsp-clock">
          <span className="fsp-clock-label">SIRADAKİ GALA</span>
          <span className="fsp-clock-value">{series.galaDays <= 0 ? "Bugün" : <>{series.galaDays}<small>gün</small></>}</span>
          <span className="fsp-clock-note"><b>{galaDateText(series.galaDate)}</b> · {series.upcoming} film yolda</span>
        </span>
      );
    } else if (series.caughtUp) {
      [label, minutes, note] = ["VİZYONDAKİLER BİTTİ", series.minutes, `${series.upcoming} film yolda · tarih bekleniyor`];
    } else {
      label = `${series.watched ? "KALAN" : "TOPLAM"} SEANS · ${series.filmsLeft} FİLM`;
      minutes = series.minutesLeft;
      note = <>Şimdi başlarsan bitiş · <b>{seansFinish(series.minutesLeft)}</b></>;
    }
    if (!minutes) return null;
    const galaLine = !series.caughtUp && !series.completed && (series.galaDays !== null
      ? <span className="fsp-gala-line"><i />SIRADAKİ GALA · <b>{galaCountText(series.galaDays)}</b> · {galaDateText(series.galaDate)}</span>
      : series.undated ? <span className="fsp-gala-line"><i />YENİ FİLM YOLDA · TARİH BEKLENİYOR</span> : null);
    return (
      <span className="fsp-clock">
        <span className="fsp-clock-label">{label}</span>
        <span className="fsp-clock-value">{durationParts(minutes)}</span>
        <span className="fsp-clock-note">{note}</span>
        {galaLine}
      </span>
    );
  })();

  return (
    <section ref={rootRef} className={`fsp fse-surface${isRowFocused ? " is-focused" : ""}`}
      data-film-series-gallery="true" aria-label="Film Serileri"
      style={current ? { "--fsp-a": accentRgb(current) } as React.CSSProperties : undefined}>
      <header className="fse-header">
        <h2 className="fse-heading" data-film-series-title="true">Film Serileri</h2>
        <span className="fse-count">{counts.all} seri{occupied ? <> · <em className="fsp-occupied">{occupied} dolu koltuk</em></> : null}</span>
      </header>

      <div className="fsp-tools" onFocus={() => { nativeCardFocus.current = false; onFocusIndex(index); }}>
        <SeriesFilters value={filter} counts={counts} onChange={onFilterChange} />
        <div className="fsp-halls" data-film-series-controls="true" onKeyDown={event => {
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
          const buttons = Array.from((event.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
          const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
          buttons[wrapSeriesIndex(at + (event.key === "ArrowRight" ? 1 : -1), buttons.length)]?.focus();
          event.preventDefault();
        }}>
          {halls > 1 && <button type="button" className="fsp-walk" aria-label="Önceki salon" onClick={() => goHall(hall - 1, true)}><ChevronLeft aria-hidden="true" /></button>}
          <div className="fsp-hall-track" ref={trackRef}>
            {hallStats.map((stat, h) => (
              <button key={h} type="button" className={`fsp-hall${h === hall ? " is-on" : ""}`} aria-pressed={h === hall}
                aria-label={`Salon ${pad(h + 1)}, ${stat.count} seri, ${stat.full} dolu koltuk`}
                onClick={() => goHall(h, false)}>
                <span className="fsp-hall-no">{pad(h + 1)}</span>
                <span className="fsp-hall-label"><span>Salon</span><span>{stat.count} SERİ{stat.full ? <> · <em>{stat.full} DOLU</em></> : null}</span></span>
                <span className="fsp-hall-fill" aria-hidden="true" style={{ transform: `scaleX(${stat.seats ? stat.full / stat.seats : 0})` }} />
              </button>
            ))}
          </div>
          {halls > 1 && <button type="button" className="fsp-walk" aria-label="Sonraki salon" onClick={() => goHall(hall + 1, true)}><ChevronRight aria-hidden="true" /></button>}
          <span className="fsp-counter" aria-label={`${halls} salondan ${hall + 1}.`} data-film-series-counter="true">{total ? `${hall + 1} / ${halls}` : "0 / 0"}</span>
          <button className="fso-all fsp-all" onClick={() => onOpenAll(index)} type="button">Tümünü gör</button>
        </div>
      </div>

      <div className="fsp-stage">
        {current && currentSeries ? (
          <div className="fsp-screen" ref={sceneRef} aria-hidden="true">
            {/* Boyalı fon: yeni görsel tavandan iner; izledikçe sahne lambaları fonu aydınlatır. */}
            <span className="fsp-flat">
              <SalonScreenArt src={artOf(current)} />
              <span className="fsp-footglow" style={{ opacity: (.12 + .88 * (currentSeries.total ? currentSeries.watched / currentSeries.total : 0)).toFixed(2) }} />
            </span>
            <span className="fsp-hills is-back"><i style={{ clipPath: sceneryOf(current).hills }} /></span>
            {emblem && failedEmblem !== emblem && (
              <span className="fsp-puppet">
                <span className="fsp-puppet-pop">
                  <span className="fsp-puppet-swing">
                    <i className="fsp-puppet-stick" />
                    <img src={emblem} alt="" draggable={false} onError={() => setFailedEmblem(emblem)} />
                  </span>
                </span>
              </span>
            )}
            <span className="fsp-hills is-front"><i style={{ clipPath: sceneryOf(current).peaks }} /></span>
            <span className="fsp-drape is-left" />
            <span className="fsp-drape is-right" />
            <span className="fsp-cord is-left" />
            <span className="fsp-cord is-right" />
            <span className="fsp-valance" />
            <span className="fsp-banner">
              <span className="fsp-now">SALON {pad(hall + 1)} · POPÜLERLİK #{index + 1}</span>
              <span className="fsp-screen-title">{displayTitle(current.title)}</span>
            </span>
            <span className="fsp-apron">
              {/* Her lamba bir film: yanan izlendi, çizgili yolda, nabız atan sıradaki. */}
              <span className="fsp-lamps">
                {currentSeries.seats.map((seat, k) => (
                  <i key={seat.key || `u${k}`} className={`fsp-lamp${seat.watched ? " is-full" : seat.released ? "" : " is-soon"}${k === currentSeries.next ? " is-next" : ""}${k === currentSeries.gala && currentSeries.galaDays !== null ? " is-gala" : ""}`} />
                ))}
              </span>
              <span className="fsp-apron-info">
                {progressPill}
                <span className="fsp-meta">{currentSeries.total} FİLM · {yearsOf(currentSeries)}{currentSeries.rating ? ` · TMDB ORT. ${currentSeries.rating.toFixed(1)}` : ""}</span>
              </span>
              {seansClock && <span className="fsp-ticket">{seansClock}</span>}
            </span>
          </div>
        ) : <div className="fsp-screen is-empty" aria-hidden="true" />}

        <div className="fsp-plan" ref={planRef}
          onPointerDown={event => {
            if (event.pointerType === "touch") touchStart.current = { x: event.clientX, y: event.clientY };
          }}
          onPointerCancel={() => { touchStart.current = null; }}
          onPointerUp={event => {
            const first = touchStart.current;
            touchStart.current = null;
            if (!first) return;
            const dx = event.clientX - first.x;
            if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(event.clientY - first.y) * 1.5) {
              suppressClickUntil.current = Date.now() + 400;
              goHall(hall + (dx < 0 ? 1 : -1), true);
            }
          }}
          onClickCapture={event => {
            if (Date.now() >= suppressClickUntil.current) return;
            event.preventDefault();
            event.stopPropagation();
          }}>
          {total ? (
            <div className="fsp-rows" key={hall}>
              {rows.map(row => (
                <div className="fsp-row" key={row[0]}>
                  {row.map((cardIndex, column) => {
                    const collection = items[cardIndex];
                    const series = allSeries[cardIndex];
                    const selected = cardIndex === index;
                    const title = displayTitle(collection.title);
                    const offset = column - (row.length - 1) / 2;
                    const stamp = stampOf(series);
                    const stampPop = claimStamp(collection.id, stamp, now, live);
                    const status = series.completed ? ", seri tamamlandı" : series.caughtUp ? ", yeni film bekleniyor" : "";
                    return (
                      <button key={collection.id} type="button"
                        className={`fsp-block focused-card-index-${cardIndex}${selected ? " is-selected" : ""}`}
                        data-film-series-card={cardIndex}
                        data-film-series-selected={selected ? "true" : undefined}
                        aria-label={`${title} serisini aç, ${series.total} film, ${series.watched} izlendi${status}`}
                        aria-current={selected ? "true" : undefined}
                        // Sabit tabIndex: her tuşta tabindex değiştirmek Chromium'da
                        // eşzamanlı stil işi tetikliyor (ölçüm: tuş başı ~1,8 ms).
                        tabIndex={0}
                        style={{
                          "--fsp-a": accentRgb(collection),
                          "--fsp-tf": `translateY(${Math.round(offset * offset * 7)}px) rotate(${(offset * 2.2).toFixed(2)}deg)`,
                        } as React.CSSProperties}
                        onFocus={() => { nativeCardFocus.current = true; onFocusIndex(cardIndex); }}
                        onClick={() => startWalk(collection, cardIndex)}>
                        {stamp && <span className={`fsp-stamp is-${stamp}${stampPop ? " is-pop" : ""}`} aria-hidden="true">
                          {stamp === "sold" ? "KAPALI GİŞE"
                            : series.galaDays === null ? "TARİH BEKLENİYOR"
                            : `GALA · ${series.galaDays <= 0 ? "BUGÜN" : galaDateText(series.galaDate, true)}`}
                        </span>}
                        <span className="fsp-name">{title}</span>
                        <span className="fsp-years">{yearsOf(series)}</span>
                        <span className="fsp-seats" aria-hidden="true">
                          {series.seats.map((seat, k) => {
                            const pop = claimSeat(seat.key, seat.watched, now, live);
                            const state = seat.watched ? " is-full" : seat.released ? "" : " is-soon";
                            const gala = k === series.gala && series.galaDays !== null;
                            return <i key={seat.key || `u${k}`}
                              data-gala={gala ? galaCountText(series.galaDays!) : undefined}
                              className={`fsp-seat${state}${k === series.next ? " is-next" : ""}${pop ? " is-pop" : ""}${gala ? " is-gala" : ""}`}><b /></i>;
                          })}
                        </span>
                        <span className="fsp-tally">{series.watched ? <><b>{series.watched}/{series.total}</b> İZLENDİ</> : `${series.total} FİLM`}</span>
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          ) : <p className="fse-empty" role="status">{counts.all ? seriesEmptyMessage(filter) : "Seriler yükleniyor…"}</p>}
        </div>
      </div>
    </section>
  );
};
