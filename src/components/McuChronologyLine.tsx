import React, { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Media } from "../types";
import { sortByStoryYear, UniverseTimelineTheme } from "../universeTimeline";
import { getWatchedSnapshot, subscribeWatched, toggleWatched, watchedKeyOf } from "../services/watchedStore";

/**
 * Sonsuzluk / Zaman Hattı — kronoloji istasyonlu zaman hattı olarak.
 * Evrenden bağımsızdır: taşlar/bölümler, renkler ve köprü olayı temadan gelir
 * (universeTimeline.ts — Marvel: 6 Sonsuzluk Taşı, DC: DCEU/DCU bölümleri).
 *
 * App'in stüdyo-hub klavye sözleşmesini birebir korur:
 *  - kaydırıcı elemanda "overflow-x-auto" sınıfı
 *  - her kart sarmalayıcısında `focused-card-index-${idx}`
 *  - odaklı kartta id="is-focused-card"
 *
 * Kasma sözleşmesi: filtre yalnız opaklıkla söner (layout sabit),
 * parlama/halkalar önceden boyalı overlay'lerdir, hat kaydırması üstel
 * retarget animatörüyle yapılır.
 */

interface UniverseChronologyLineProps {
  theme: UniverseTimelineTheme;
  items: Media[];
  /** Filtresiz tam kronoloji: istasyon numaraları HER ZAMAN buradaki
      konumdan gelir — arama filtresi numaraları kaydırmaz. */
  allItems?: Media[];
  focusedIndex: number;
  isRowFocused: boolean;
  onSelectMedia: (media: Media) => void;
}

/* İstasyon memo'lu: her tuşta 56 istasyonun tamamı değil, yalnız odağı
   değişen 2 istasyon yeniden render olur (atlas AtlasCard deseni). */
interface LineStationProps {
  media: Media;
  index: number;
  no: string;
  storyLabel: string;
  stoneShort: string | null;
  stoneColor: string;
  isFocused: boolean;
  isWatched: boolean;
  isNextUp: boolean;
  inPhase: boolean;
  onSelect: (media: Media) => void;
}

const LineStation = memo(function LineStation({
  media,
  index,
  no,
  storyLabel,
  stoneShort,
  stoneColor,
  isFocused,
  isWatched,
  isNextUp,
  inPhase,
  onSelect
}: LineStationProps) {
  return (
    <div
      className={`focused-card-index-${index} mcu-station${inPhase ? " in-phase" : ""}${
        isWatched ? " watched" : ""
      }${isNextUp ? " next-up" : ""}${isFocused ? " is-focus" : ""}`}
      style={{ "--pc": stoneColor } as React.CSSProperties}
    >
      <span className="mcu-num" data-no={no} aria-hidden="true">{no}</span>
      <button
        type="button"
        id={isFocused ? "is-focused-card" : undefined}
        className={`mcu-poster${isFocused ? " is-focused" : ""}`}
        onClick={() => onSelect(media)}
        aria-label={`${no}. sıra: ${media.title}`}
      >
        {media.posterUrl && (
          <img
            src={media.posterUrl}
            alt=""
            width={342}
            height={513}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
          />
        )}
        {stoneShort && <span className="mcu-pchip">{stoneShort}</span>}
        {media.rating > 0 && <span className="mcu-rate">{media.rating.toFixed(1)}</span>}
        <span
          className={`mcu-check${isWatched ? " is-done" : ""}`}
          role="button"
          tabIndex={-1}
          aria-label={isWatched ? "İzlendi işaretini kaldır" : "İzlendi işaretle"}
          onClick={(event) => {
            event.stopPropagation();
            toggleWatched(media);
          }}
        >
          ✓
        </span>
        <span className="mcu-ring" />
      </button>
      <span className="mcu-node" />
      {isNextUp && <span className="mcu-nextchip">SIRADAKİN</span>}
      <span className="mcu-story">{storyLabel}</span>
      <span className="mcu-title">{media.title}</span>
      <span className="mcu-rel">VİZYON {media.year || "—"}</span>
    </div>
  );
});

const UniverseChronologyLineComponent: React.FC<UniverseChronologyLineProps> = ({
  theme,
  items: rawItems,
  allItems: rawAllItems,
  focusedIndex,
  isRowFocused,
  onSelectMedia
}) => {
  // Hat "hikâye yılına göre" vaat ediyor: görüntü sırası da numaralar da
  // hikâye yılından türetilir (preload'un vizyon-karışık sırası düzelir).
  const items = useMemo(() => sortByStoryYear(rawItems, theme), [rawItems, theme]);
  const allItems = useMemo(
    () => (rawAllItems && rawAllItems.length > 0 ? sortByStoryYear(rawAllItems, theme) : undefined),
    [rawAllItems, theme]
  );
  const railRef = useRef<HTMLDivElement>(null);
  const [activeStone, setActiveStone] = useState<number>(-1);

  const watched = useSyncExternalStore(subscribeWatched, getWatchedSnapshot, getWatchedSnapshot);

  // İstasyon memo'sunun bozulmaması için sabit kimlikli seçim callback'i
  // (parent prop'u saf setState — bayat kopya davranışsal olarak özdeş).
  const onSelectRef = useRef(onSelectMedia);
  onSelectRef.current = onSelectMedia;
  const handleStationSelect = useCallback((media: Media) => onSelectRef.current(media), []);

  const chronoOrder = useMemo(() => {
    const source = allItems && allItems.length > 0 ? allItems : items;
    return new Map(source.map((media, index) => [media.id, index]));
  }, [allItems, items]);

  const stations = useMemo(
    () =>
      items.map((media, index) => {
        const info = theme.storyInfoOf(media);
        return {
          media,
          index,
          no: String((chronoOrder.get(media.id) ?? index) + 1).padStart(2, "0"),
          storyLabel: info?.storyLabel || String(media.year || "—"),
          stoneId: info?.stoneId ?? null,
          stoneShort: info?.stoneShort ?? null,
          watchedKey: watchedKeyOf(media)
        };
      }),
    [chronoOrder, items, theme]
  );

  const stone = activeStone >= 0 ? theme.stones[activeStone] : null;

  // Taş seçiliyken YALNIZ o fazın istasyonları render edilir (söndürme değil,
  // gizleme). Numara gerçek kronoloji numarası kalır; klavye/odak indeksleri
  // görünen sıraya göre yeniden akar.
  const displayStations = useMemo(
    () => (stone ? stations.filter((station) => station.stoneId === stone.id) : stations),
    [stations, stone]
  );

  // Kronolojide sıradaki: görünenler içinde izlenmemiş ilk istasyon
  const nextUpIndex = useMemo(
    () => displayStations.findIndex((station) => !watched.has(station.watchedKey)),
    [displayStations, watched]
  );

  const watchedCount = useMemo(
    () => displayStations.reduce((count, station) => count + (watched.has(station.watchedKey) ? 1 : 0), 0),
    [displayStations, watched]
  );
  const stoneColorOf = useMemo(() => {
    const map = new Map(theme.stones.map((item) => [item.id, item.color]));
    return (stoneId: string | null) => (stoneId ? map.get(stoneId) || "#8a8f98" : "#8a8f98");
  }, [theme.stones]);

  // Üstel retarget kaydırma animatörü (atlas ile aynı desen)
  const railAnimRef = useRef<{ frame: number; target: number; lastTime: number } | null>(null);
  const animateRailTo = useCallback((rail: HTMLElement, targetScrollLeft: number) => {
    // Askıda kare kaydı "canlı" görünebilir — retarget yerine iptal + taze başlangıç.
    if (railAnimRef.current) {
      window.cancelAnimationFrame(railAnimRef.current.frame);
      railAnimRef.current = null;
    }
    if (Math.abs(targetScrollLeft - rail.scrollLeft) < 1) return;
    const state = { frame: 0, target: targetScrollLeft, lastTime: performance.now() };
    const step = (now: number) => {
      const delta = Math.max(1, Math.min(2.2, (now - state.lastTime) / 16.67));
      state.lastTime = now;
      const distance = state.target - rail.scrollLeft;
      if (Math.abs(distance) < 0.65) {
        rail.scrollLeft = state.target;
        railAnimRef.current = null;
        return;
      }
      rail.scrollLeft += distance * (1 - Math.pow(1 - 0.19, delta));
      state.frame = window.requestAnimationFrame(step);
      railAnimRef.current = state;
    };
    state.frame = window.requestAnimationFrame(step);
    railAnimRef.current = state;
  }, []);

  useEffect(() => () => {
    if (railAnimRef.current) window.cancelAnimationFrame(railAnimRef.current.frame);
  }, []);

  // Zaman Makinesi köprüsü: hero'daki kadran tema olayını yayınlar,
  // hat o istasyona üstel animatörle kayar.
  useEffect(() => {
    const onJump = (event: Event) => {
      const chronoIndex = (event as CustomEvent).detail?.chronoIndex;
      if (typeof chronoIndex !== "number") return;
      // Kadran tam listeye göre konuşur: taş filtresi açıksa kaldır.
      // Ray kaydırması BURADA yapılmaz — App satır/istasyon odağını alınca
      // kendi ray mantığıyla kaydırır (iki animatörün çekişmesi olmasın).
      setActiveStone(-1);
    };
    window.addEventListener(theme.jumpEvent, onJump);
    return () => window.removeEventListener(theme.jumpEvent, onJump);
  }, [theme.jumpEvent]);

  const handleStoneClick = (stoneIndex: number) => {
    const next = stoneIndex === activeStone ? -1 : stoneIndex;
    setActiveStone(next);
    // Liste daralıp genişlediği için ray başa alınır (tek seferlik, kullanıcı jesti)
    window.requestAnimationFrame(() => {
      const rail = railRef.current;
      if (rail) animateRailTo(rail, 0);
    });
  };

  // W tuşu: odaklı istasyonu izlendi işaretle/kaldır — klavye kullanıcısının
  // ilerleme girişi. App'in gezinme tuşlarına (ok/enter) dokunmaz.
  useEffect(() => {
    if (!isRowFocused) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "w" && event.key !== "W") return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
      const station = displayStations[focusedIndex];
      if (!station) return;
      event.preventDefault();
      toggleWatched(station.media);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [displayStations, focusedIndex, isRowFocused]);

  // Afiş ısıtma: odak değişince ±6 komşuyu boşta decode et
  const warmedRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!isRowFocused || displayStations.length === 0) return;
    const warm = () => {
      for (let offset = -6; offset <= 6; offset++) {
        const station = displayStations[focusedIndex + offset];
        const url = station?.media.posterUrl;
        if (!url || warmedRef.current.has(url)) continue;
        warmedRef.current.add(url);
        const img = new Image();
        img.decoding = "async";
        img.referrerPolicy = "no-referrer";
        img.src = url;
      }
    };
    if (typeof window.requestIdleCallback === "function") {
      const handle = window.requestIdleCallback(warm, { timeout: 500 });
      return () => window.cancelIdleCallback(handle);
    }
    const handle = window.setTimeout(warm, 120);
    return () => window.clearTimeout(handle);
  }, [displayStations, focusedIndex, isRowFocused]);

  const rootStyle = {
    "--mcu-stone": stone ? stone.color : theme.brandColor,
    "--mcu-stone-rgb": stone ? stone.colorRgb : theme.brandRgb
  } as React.CSSProperties;

  return (
    <div
      className={`mcu-line${stone ? " mcu-line--filtered" : ""}`}
      data-universe={theme.key}
      style={rootStyle}
    >
      {/* Taş / bölüm navigatörü */}
      <div className="mcu-gauntlet">
        <div className="mcu-glabel">
          <b>{theme.gauntletLabel}</b>
          <span className="mcu-gread">
            {stone ? `${stone.fullLabel} · SEÇİLİ` : theme.gauntletHint}
          </span>
          {isRowFocused && <span className="mcu-keyhint">W · İZLENDİ İŞARETLE</span>}
          <span className="mcu-gprogress">{watchedCount}/{displayStations.length} İZLENDİ</span>
        </div>
        <div className="mcu-stones">
          {theme.stones.map((item, index) => (
            <button
              key={item.id}
              type="button"
              className={`mcu-stone${index === activeStone ? " is-on" : ""}`}
              style={{ "--c": item.color, "--c-rgb": item.colorRgb } as React.CSSProperties}
              onClick={() => handleStoneClick(index)}
              aria-pressed={index === activeStone}
              aria-label={`${item.fullLabel} filtresi`}
            >
              <span className="mcu-gem" />
              <strong>{item.short}</strong>
              <span className="mcu-sname">{item.name}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Hat */}
      <div
        ref={railRef}
        className="mcu-rail overflow-x-auto no-scrollbar relative z-10 -mr-[5.2vw] pr-[5.2vw]"
      >
        <div className="mcu-track">
          {displayStations.map((station, displayIndex) => (
            <LineStation
              key={station.media.id}
              media={station.media}
              index={displayIndex}
              no={station.no}
              storyLabel={station.storyLabel}
              stoneShort={station.stoneShort}
              stoneColor={stoneColorOf(station.stoneId)}
              isFocused={isRowFocused && focusedIndex === displayIndex}
              isWatched={watched.has(station.watchedKey)}
              isNextUp={displayIndex === nextUpIndex}
              inPhase={stone !== null && station.stoneId === stone.id}
              onSelect={handleStationSelect}
            />
          ))}
        </div>
      </div>
      <div className="mcu-note">
        İZLEDİKÇE DÜĞÜMLER DOLAR (FİLMLER %90'DA OTOMATİK) · W = İŞARETLE · ALTIN DÜĞÜM = SIRADAKİ · ROZETLER HİKÂYE YILI
      </div>
    </div>
  );
};

export const UniverseChronologyLine = memo(UniverseChronologyLineComponent, (prev, next) => (
  prev.items === next.items &&
  prev.allItems === next.allItems &&
  prev.theme === next.theme &&
  ((!prev.isRowFocused && !next.isRowFocused) || prev.focusedIndex === next.focusedIndex) &&
  prev.isRowFocused === next.isRowFocused
));
