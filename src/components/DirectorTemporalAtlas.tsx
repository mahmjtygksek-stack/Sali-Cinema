import React, { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ArrowLeft, Play, Search } from "lucide-react";
import { Director, Media } from "../types";
import { getWatchedSnapshot, subscribeWatched, watchedKeyOf } from "../services/watchedStore";
import "./DirectorProjectionRoom.css";

/*
 * Yönetmen filmografisi · Projeksiyon Odası
 * Filmler raftaki makara kutuları; seçili makara projektörde döner, ışık
 * hüzmesi filmin karesini perdeye yansıtır. Dönem bölmesi yok, filmler yıl
 * sırasıyla. Raf, perde ve makara yalnızca transform/opaklık ile hareket eder;
 * perde karesi decode edildikten sonra değişir.
 */

interface DirectorTemporalAtlasProps {
  director: Director;
  movies: Media[];
  allMovies: Media[];
  focusedIndex: number;
  query: string;
  loading: boolean;
  error: string | null;
  onQueryChange: (value: string) => void;
  onFocusIndex: (index: number) => void;
  onOpen: (media: Media) => void;
  onBack: () => void;
}

const getYear = (media: Media) => Number(media.year) || 0;
const pad2 = (value: number) => String(value).padStart(2, "0");
const getBackdropUrl = (movie: Media | null, director: Director) =>
  movie ? movie.heroBackdropUrl || movie.backdropUrl || movie.posterUrl : director.imageUrl;

// Makara: 6 delikli jant + kenarda film şeridi. Bir kez üretilir.
const REEL_HOLES = Array.from({ length: 6 }, (_, k) => {
  const angle = (k / 6) * Math.PI * 2;
  return { cx: 118 + Math.cos(angle) * 70, cy: 118 + Math.sin(angle) * 70 };
});

const DUST = Array.from({ length: 10 }, (_, k) => ({
  left: `${8 + ((k * 37) % 70)}%`,
  top: `${30 + ((k * 53) % 46)}%`,
  duration: `${5 + (k % 5)}s`,
  delay: `${-k * 0.7}s`,
}));

// "13 makaradan 4'ü gösterildi": sayının okunuşuna göre belirtme eki.
const ONES_SUFFIX = ["", "'i", "'si", "'ü", "'ü", "'i", "'sı", "'si", "'i", "'u"];
const TENS_SUFFIX = ["", "'u", "'si", "'u", "'ı", "'si", "'ı", "'i", "'i", "'ı"];
const accusative = (value: number) => {
  if (value % 10) return `${value}${ONES_SUFFIX[value % 10]}`;
  if (value % 100) return `${value}${TENS_SUFFIX[(value % 100) / 10]}`;
  return value === 0 ? "0'ı" : `${value}'ü`;
};

interface CanProps {
  movie: Media;
  index: number;
  isActive: boolean;
  watched: boolean;
  onPick: (index: number) => void;
  onOpen: (media: Media) => void;
}

const FilmCan = memo(function FilmCan({ movie, index, isActive, watched, onPick, onOpen }: CanProps) {
  // Damga yalnızca ekran açıkken yeni işaretlenen filmde basılma animasyonu oynatır.
  const wasWatchedRef = useRef(watched);
  const justStamped = watched && !wasWatchedRef.current;
  wasWatchedRef.current = watched;
  return (
    <button
      type="button"
      role="option"
      aria-selected={isActive}
      id={isActive ? "is-focused-card" : undefined}
      data-sali-atlas-card={movie.id}
      className={`dpr-can${isActive ? " is-on" : ""}${watched ? " is-watched" : ""}${justStamped ? " stamp-now" : ""}`}
      onClick={() => (isActive ? onOpen(movie) : onPick(index))}
      onDoubleClick={() => onOpen(movie)}
      aria-label={`${movie.title} (${movie.year})${watched ? ", gösterildi" : ""}`}
    >
      <span className="dpr-can-center">
        {movie.posterUrl && (
          <img src={movie.posterUrl} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
        )}
      </span>
      <span className="dpr-can-year">{movie.year || "—"}</span>
      <span className="dpr-can-tape">{movie.title}</span>
      {watched && <span className="dpr-stamp" aria-hidden="true">GÖSTERİLDİ</span>}
    </button>
  );
});

export function DirectorTemporalAtlas({
  director,
  movies,
  allMovies,
  focusedIndex,
  query,
  loading,
  error,
  onQueryChange,
  onFocusIndex,
  onOpen,
  onBack,
}: DirectorTemporalAtlasProps) {
  const safeIndex = movies.length > 0 ? Math.min(Math.max(focusedIndex, 0), movies.length - 1) : 0;
  const selectedMovie = movies[safeIndex] ?? null;

  // Parent inline arrow geçiriyor; FilmCan memo'su bozulmasın diye sabit kimlik.
  const onFocusIndexRef = useRef(onFocusIndex);
  const onOpenRef = useRef(onOpen);
  onFocusIndexRef.current = onFocusIndex;
  onOpenRef.current = onOpen;
  const handlePick = useCallback((index: number) => onFocusIndexRef.current(index), []);
  const handleOpen = useCallback((media: Media) => onOpenRef.current(media), []);

  useEffect(() => {
    if (movies.length > 0 && focusedIndex >= movies.length) onFocusIndex(0);
  }, [focusedIndex, movies.length, onFocusIndex]);

  const filmography = useMemo(
    () => [...allMovies].sort((a, b) => getYear(a) - getYear(b)),
    [allMovies],
  );
  const yearStart = filmography[0]?.year;
  const yearEnd = filmography[filmography.length - 1]?.year;
  const span = yearStart && yearEnd ? (yearStart === yearEnd ? `${yearStart}` : `${yearStart}–${yearEnd}`) : "";

  // Perde: yeni kare tam decode edilince üst katman olarak gelir, eskisi altta kalır.
  const initialFrame = getBackdropUrl(selectedMovie, director);
  const [frames, setFrames] = useState<{ url: string; gen: number }[]>(() =>
    initialFrame ? [{ url: initialFrame, gen: 0 }] : [],
  );
  const frameGenRef = useRef(0);
  const nextFrame = getBackdropUrl(selectedMovie, director);
  const commitFrame = useCallback((url: string) => {
    setFrames((layers) => {
      if (layers[layers.length - 1]?.url === url) return layers;
      frameGenRef.current += 1;
      return [...layers.slice(-1), { url, gen: frameGenRef.current }];
    });
  }, []);
  const handleFrameFadeEnd = useCallback(() => {
    setFrames((layers) => (layers.length > 1 ? layers.slice(-1) : layers));
  }, []);

  // Makara değişimi: makara kalkar, lamba kısılır, perdede geri sayım karesi.
  // Tuş basılı tutulurken makara havada bekler; 230 ms sessizlikte yeni makara
  // takılır, 3-2-1 sayılır, kare decode edilince lamba açılır. Sınıflar ve
  // sayı doğrudan DOM'a yazılır: sayım adımları bileşeni yeniden çizdirmez.
  // Film adı ve bilgiler (React tarafı) hiç beklemeden değişir.
  const reelRef = useRef<HTMLDivElement | null>(null);
  const hubRef = useRef<HTMLImageElement | null>(null);
  const beamRef = useRef<HTMLDivElement | null>(null);
  const leaderRef = useRef<HTMLDivElement | null>(null);
  const leaderNumRef = useRef<HTMLSpanElement | null>(null);
  const leaderTagRef = useRef<HTMLSpanElement | null>(null);
  const reelSeqRef = useRef<{ id: number; timers: number[]; out: boolean; shownId: string | null }>({
    id: 0,
    timers: [],
    out: false,
    shownId: null,
  });
  const selectedId = selectedMovie?.id ?? null;
  const selectedPoster = selectedMovie?.posterUrl || "";
  const selectedYear = selectedMovie?.year || 0;

  useEffect(() => {
    const seq = reelSeqRef.current;
    if (!selectedId || !nextFrame || seq.shownId === selectedId) return;
    const firstShow = seq.shownId === null;
    seq.shownId = selectedId;
    const id = ++seq.id;
    seq.timers.forEach((timer) => window.clearTimeout(timer));
    seq.timers = [];

    const setHub = () => {
      const hub = hubRef.current;
      if (!hub) return;
      if (selectedPoster) hub.src = selectedPoster;
      else hub.removeAttribute("src");
    };
    const frameReady = () => {
      const probe = new Image();
      probe.referrerPolicy = "no-referrer";
      probe.src = nextFrame;
      const decoded = typeof probe.decode === "function"
        ? probe.decode().catch(() => undefined)
        : new Promise<void>((resolve) => { probe.onload = () => resolve(); probe.onerror = () => resolve(); });
      // Yavaş ağda geri sayım sonsuza kadar perdeyi tutmasın.
      return Promise.race([decoded, new Promise<void>((resolve) => window.setTimeout(resolve, 3000))]);
    };

    const reel = reelRef.current;
    const beam = beamRef.current;
    const leader = leaderRef.current;
    const num = leaderNumRef.current;
    const reduceMotion = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (firstShow || reduceMotion || !reel || !beam || !leader || !num) {
      setHub();
      frameReady().then(() => { if (seq.id === id) commitFrame(nextFrame); });
      return;
    }

    if (!seq.out) {
      reel.classList.remove("is-in");
      reel.classList.add("is-out");
      seq.out = true;
    }
    beam.classList.add("is-dim");
    leader.classList.add("is-on");
    num.textContent = pad2(safeIndex + 1);
    if (leaderTagRef.current) leaderTagRef.current.textContent = `MAKARA ${pad2(safeIndex + 1)}${selectedYear ? ` · ${selectedYear}` : ""}`;

    seq.timers.push(window.setTimeout(() => {
      if (seq.id !== id) return;
      setHub();
      reel.classList.add("is-in");
      reel.classList.remove("is-out");
      seq.out = false;
      const ready = frameReady();
      ["3", "2", "1"].forEach((value, step) => {
        seq.timers.push(window.setTimeout(() => { if (seq.id === id) num.textContent = value; }, step * 110));
      });
      seq.timers.push(window.setTimeout(() => {
        ready.then(() => {
          if (seq.id !== id) return;
          commitFrame(nextFrame);
          leader.classList.remove("is-on");
          beam.classList.remove("is-dim");
        });
      }, 330));
    }, 230));
  }, [selectedId, nextFrame, selectedPoster, selectedYear, safeIndex, commitFrame]);

  useEffect(() => () => {
    reelSeqRef.current.timers.forEach((timer) => window.clearTimeout(timer));
    reelSeqRef.current.id += 1;
  }, []);

  // Gösterildi: mevcut izleme kaydı (yeni istek yok).
  const watchedSet = useSyncExternalStore(subscribeWatched, getWatchedSnapshot);
  const watchedFlags = useMemo(() => filmography.map((movie) => watchedSet.has(watchedKeyOf(movie))), [filmography, watchedSet]);
  const watchedCount = watchedFlags.filter(Boolean).length;
  const filmographyIndex = selectedMovie ? filmography.findIndex((movie) => movie.id === selectedMovie.id) : -1;
  const selectedWatched = selectedMovie ? watchedSet.has(watchedKeyOf(selectedMovie)) : false;
  // Yakın makaraların afişlerini boşta ısıt.
  const warmedRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (movies.length === 0) return;
    const warm = () => {
      for (let offset = -6; offset <= 6; offset++) {
        const url = movies[safeIndex + offset]?.posterUrl;
        if (!url || warmedRef.current.has(url)) continue;
        warmedRef.current.add(url);
        const img = new Image();
        img.decoding = "async";
        img.referrerPolicy = "no-referrer";
        img.src = url;
      }
    };
    if (typeof window.requestIdleCallback === "function") {
      const handle = window.requestIdleCallback(warm, { timeout: 600 });
      return () => window.cancelIdleCallback(handle);
    }
    const handle = window.setTimeout(warm, 180);
    return () => window.clearTimeout(handle);
  }, [safeIndex, movies]);

  // Raf: ölçüler yalnızca boyut değişince okunur; tuş başına sadece transform yazılır.
  const shelfRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [shelfMetrics, setShelfMetrics] = useState({ view: 0, step: 0, can: 0 });
  useLayoutEffect(() => {
    const shelf = shelfRef.current;
    const track = trackRef.current;
    if (!shelf || !track) return;
    const measure = () => {
      const first = track.firstElementChild as HTMLElement | null;
      const second = first?.nextElementSibling as HTMLElement | null;
      const can = first?.offsetWidth || 0;
      const step = second && first ? second.offsetLeft - first.offsetLeft : can;
      const view = shelf.clientWidth;
      setShelfMetrics((current) =>
        current.view === view && current.step === step && current.can === can ? current : { view, step, can },
      );
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(shelf);
    return () => observer.disconnect();
  }, [movies.length > 0, loading]);

  const trackShift = useMemo(() => {
    const { view, step, can } = shelfMetrics;
    if (!view || !step) return 0;
    const total = (movies.length - 1) * step + can;
    const want = safeIndex * step + can / 2 - view / 2;
    return Math.max(0, Math.min(want, total - view));
  }, [shelfMetrics, movies.length, safeIndex]);

  // Hızlı atlama izi: birden fazla makara atlanınca iki kutu arasında kısa ışık çizgisi.
  const trailRef = useRef<HTMLSpanElement | null>(null);
  const prevIndexRef = useRef(safeIndex);
  useEffect(() => {
    const from = prevIndexRef.current;
    prevIndexRef.current = safeIndex;
    const trail = trailRef.current;
    const { step, can } = shelfMetrics;
    if (!trail || !step || Math.abs(safeIndex - from) < 2 || typeof trail.animate !== "function") return;
    const start = Math.min(from, safeIndex);
    trail.style.left = `${start * step + can / 2}px`;
    trail.style.width = `${Math.abs(safeIndex - from) * step}px`;
    trail.classList.toggle("is-rev", safeIndex < from);
    trail.animate([{ opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 0 }], { duration: 500, easing: "ease-out" });
  }, [safeIndex, shelfMetrics]);

  const rating = selectedMovie ? Number(selectedMovie.tmdbRating || selectedMovie.rating) || 0 : 0;

  return (
    <section className="dpr" aria-label={`${director.name} filmografisi`}>
      <div className="dpr-stage">
        <div className="dpr-proj">
          <header className="dpr-head">
            <button type="button" className="dpr-back" onClick={onBack}>
              <ArrowLeft size={15} />
              <span>YÖNETMENLER</span>
            </button>
            <h1 className="dpr-name">{director.name}</h1>
            <p className="dpr-sub">
              PROJEKSİYON ODASI · {filmography.length} MAKARA{span ? ` · ${span}` : ""}
            </p>
            <div className="dpr-count">
              <span>
                {watchedCount > 0
                  ? <>{filmography.length} makaradan <b>{accusative(watchedCount)}</b> gösterildi</>
                  : "Henüz gösterilen makara yok"}
              </span>
              <span className="dpr-segs" aria-hidden="true">
                {watchedFlags.map((isSeen, index) => (
                  <i key={index} className={`${isSeen ? "w" : ""}${index === filmographyIndex ? " c" : ""}`} />
                ))}
              </span>
            </div>
            <label className="dpr-search">
              <Search size={16} />
              <input
                value={query}
                onChange={(event) => onQueryChange(event.target.value)}
                placeholder="Makaralarda ara..."
                aria-label={`${director.name} filmografisinde ara`}
              />
              {query && (
                <button type="button" onClick={() => onQueryChange("")} aria-label="Aramayı temizle">×</button>
              )}
            </label>
          </header>
          <div className="dpr-proj-box" aria-hidden="true">
            <svg className="dpr-proj-body" viewBox="0 0 360 520">
              <line x1="178" y1="128" x2="178" y2="300" stroke="#3b3631" strokeWidth="10" />
              <rect x="30" y="300" width="280" height="150" rx="16" fill="#2a2724" />
              <rect x="30" y="300" width="280" height="22" rx="10" fill="#3a3632" />
              <rect x="52" y="342" width="124" height="74" rx="8" fill="#1d1b19" />
              {[0, 1, 2, 3, 4].map((k) => (
                <rect key={k} x={62 + k * 22} y={352} width="10" height="54" rx="4" fill="#2f2b27" />
              ))}
              <rect x="194" y="342" width="90" height="40" rx="6" fill="#1d1b19" />
              <circle cx="262" cy="362" r="6" fill="#ff783c" />
              <rect x="300" y="376" width="34" height="48" rx="6" fill="#33302c" />
              <circle cx="342" cy="400" r="17" fill="#191715" stroke="#55504a" strokeWidth="4" />
              <circle cx="342" cy="400" r="8.5" fill="#ffecbe" />
              <rect x="52" y="450" width="22" height="70" fill="#1f1c19" />
              <rect x="266" y="450" width="22" height="70" fill="#1f1c19" />
            </svg>
            <div className="dpr-reel" ref={reelRef}>
              <svg className="dpr-reel-spin" viewBox="0 0 236 236">
                <circle cx="118" cy="118" r="116" fill="#8d8a84" />
                <circle cx="118" cy="118" r="110" fill="#2d241b" />
                <circle cx="118" cy="118" r="100" fill="none" stroke="#3d3126" strokeWidth="2" />
                <circle cx="118" cy="118" r="88" fill="none" stroke="#3d3126" strokeWidth="2" />
                <circle cx="118" cy="118" r="104" fill="none" stroke="#b5b0a6" strokeWidth="3" strokeDasharray="2 10" />
                {REEL_HOLES.map((hole, k) => (
                  <circle key={k} cx={hole.cx} cy={hole.cy} r="24" fill="#120f0c" />
                ))}
                <circle cx="118" cy="118" r="44" fill="#a7a39b" />
              </svg>
              <span className="dpr-reel-hub">
                <img ref={hubRef} alt="" decoding="async" referrerPolicy="no-referrer" />
              </span>
            </div>
          </div>
        </div>

        <div className="dpr-beam" aria-hidden="true" ref={beamRef}>
          {DUST.map((dust, k) => (
            <i
              key={k}
              style={{ left: dust.left, top: dust.top, animationDuration: dust.duration, animationDelay: dust.delay }}
            />
          ))}
        </div>

        <div className="dpr-screen">
          {!loading && selectedMovie && frames.map((layer, layerIndex) => (
            <div
              key={layer.gen}
              className={`dpr-frame${layer.gen > 0 ? " is-new" : ""}`}
              style={{ backgroundImage: `url(${layer.url})` }}
              onAnimationEnd={layerIndex === frames.length - 1 ? handleFrameFadeEnd : undefined}
            />
          ))}
          <span className="dpr-flicker" aria-hidden="true" />
          <div className="dpr-leader" ref={leaderRef} aria-hidden="true">
            <span className="dpr-leader-cross" />
            <span className="dpr-leader-ring"><span className="dpr-leader-sweep" /></span>
            <span className="dpr-leader-num" ref={leaderNumRef} />
            <span className="dpr-leader-tag" ref={leaderTagRef} />
          </div>
          {loading ? (
            <div className="dpr-state">
              <span className="dpr-loader" />
              <strong>Makaralar raftan indiriliyor</strong>
            </div>
          ) : selectedMovie ? (
            <div className="dpr-info" aria-live="polite">
              <div className="dpr-copy">
                <p className="dpr-meta">
                  <span>MAKARA {pad2(safeIndex + 1)} / {pad2(movies.length)}</span>
                  {selectedMovie.year ? <span>{selectedMovie.year}</span> : null}
                  {selectedMovie.runtime ? <span>{selectedMovie.runtime}</span> : null}
                  {selectedMovie.genres?.length ? <span>{selectedMovie.genres.slice(0, 2).join(", ")}</span> : null}
                  {rating > 0 ? <span>★ {rating.toFixed(1)}</span> : null}
                  {selectedWatched ? <span className="dpr-seen">✓ GÖSTERİLDİ</span> : null}
                </p>
                <h2 className="dpr-title">{selectedMovie.title}</h2>
                {selectedMovie.overview && <p className="dpr-overview">{selectedMovie.overview}</p>}
              </div>
              <div className="dpr-actions">
                <button
                  type="button"
                  className="dpr-btn dpr-btn--main"
                  onClick={() => onOpen(selectedMovie)}
                  aria-label={`${selectedMovie.title} filmini aç`}
                >
                  <Play size={15} fill="currentColor" />
                  {selectedWatched ? "Yeniden Göster" : "Gösterime Başla"}
                </button>
                <button type="button" className="dpr-btn" onClick={() => onOpen(selectedMovie)}>
                  Detaylar
                </button>
              </div>
            </div>
          ) : (
            <div className="dpr-state">
              <Search size={26} />
              <strong>{error || "Bu aramada makara bulunamadı"}</strong>
              <p>Başka bir film adı deneyebilir veya aramayı temizleyebilirsin.</p>
            </div>
          )}
        </div>
      </div>

      {!loading && movies.length > 0 && (
        <div className="dpr-shelf" ref={shelfRef}>
          <div
            className="dpr-track"
            role="listbox"
            aria-label="Kronolojik filmografi"
            ref={trackRef}
            style={{ transform: `translate3d(${-trackShift}px,0,0)` }}
          >
            {movies.map((movie, index) => (
              <FilmCan
                key={movie.id}
                movie={movie}
                index={index}
                isActive={index === safeIndex}
                watched={watchedSet.has(watchedKeyOf(movie))}
                onPick={handlePick}
                onOpen={handleOpen}
              />
            ))}
            <span className="dpr-trail" ref={trailRef} aria-hidden="true" />
          </div>
          <div className="dpr-jump" aria-hidden="true"><kbd>↑</kbd><kbd>↓</kbd> 5 MAKARA ATLA</div>
        </div>
      )}
    </section>
  );
}