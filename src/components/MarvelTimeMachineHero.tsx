import React, { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Media } from "../types";
import { sortByStoryYear, UniverseTimelineTheme } from "../universeTimeline";
import { getWatchedSnapshot, subscribeWatched, watchedKeyOf } from "../services/watchedStore";
import { StudioLogo } from "./StudioLogo";

/**
 * Zaman Makinesi — evren hub'ı hero'su (Marvel/DC farkı temadadır).
 *
 * Hero, dev bir hikâye-yılı kadranıdır: duraklar takvime değil İÇERİĞE göre
 * dizilir, ∞ durağı zaman-dışı içerikleri toplar. Kadran gezdikçe önceden
 * boyanmış dönem katmanları yalnız opaklıkla değişir ve "bu yılda geçenler"
 * şeridi istasyon numaralarıyla dolar.
 *
 * Kasma sözleşmesi: sürüklemede React state yalnız durak DEĞİŞİNCE güncellenir;
 * ray dolumu scaleX, dönem geçişi katman opaklığı; şerit sabit min-height ile
 * yer ayırır. Hat köprüsü tema olayı (CustomEvent) ile kurulur.
 */

type StopEntry = { media: Media; chronoIndex: number; no: string };
type TimeStop = { label: string; eraIndex: number; entries: StopEntry[] };

const buildStops = (items: Media[], theme: UniverseTimelineTheme): TimeStop[] => {
  const byYear = new Map<string, StopEntry[]>();
  const timeless: StopEntry[] = [];
  items.forEach((media, index) => {
    const info = theme.storyInfoOf(media);
    const label = info?.storyLabel || String(media.year || "");
    const entry: StopEntry = { media, chronoIndex: index, no: String(index + 1).padStart(2, "0") };
    if (/^\d{4}$/.test(label)) {
      const list = byYear.get(label) || [];
      list.push(entry);
      byYear.set(label, list);
    } else {
      timeless.push(entry);
    }
  });
  const stops: TimeStop[] = [...byYear.entries()]
    .sort((a, b) => Number(a[0]) - Number(b[0]))
    .map(([label, entries]) => ({ label, eraIndex: theme.eraIndexOf(label), entries }));
  if (timeless.length > 0) stops.push({ label: "∞", eraIndex: theme.eras.length - 1, entries: timeless });
  return stops;
};

/* Atlama akışı — tek dikey yazar App'tir: buradan yalnız iki olay yayınlanır.
   1) theme.jumpEvent → hat taş filtresini temizler,
   2) sali-hub-focus-row → App satır 2 + istasyon odağını kurar; dikey kaydırmayı
      App'in hız-tavanlı dikey animatörü, rayı App'in ray mantığı yapar.
   (Nonce sayesinde odak zaten hedefteyken de — tekrar tıklama — kaydırma çalışır.
   Buradaki eski yerel sayfa animatörü çift-yazar çekişmesi yaratıyordu; kaldırıldı.) */
const jumpToLine = (theme: UniverseTimelineTheme, chronoIndex: number) => {
  window.dispatchEvent(new CustomEvent(theme.jumpEvent, { detail: { chronoIndex } }));
  window.dispatchEvent(new CustomEvent("sali-hub-focus-row", { detail: { row: 2, col: chronoIndex } }));
};

interface UniverseTimeMachineHeroProps {
  theme: UniverseTimelineTheme;
  items: Media[];
  onSelectMedia: (media: Media) => void;
}

const UniverseTimeMachineHeroComponent: React.FC<UniverseTimeMachineHeroProps> = ({ theme, items: rawItems, onSelectMedia }) => {
  const watched = useSyncExternalStore(subscribeWatched, getWatchedSnapshot, getWatchedSnapshot);
  // Hat ile birebir aynı sıralama: numaralar, SIRADAKİN ve köprü indeksleri tutarlı
  const items = useMemo(() => sortByStoryYear(rawItems, theme), [rawItems, theme]);
  const stops = useMemo(() => buildStops(items, theme), [items, theme]);

  const nextUp = useMemo(() => {
    const index = items.findIndex((media) => !watched.has(watchedKeyOf(media)));
    if (index < 0) return null;
    const info = theme.storyInfoOf(items[index]);
    return {
      media: items[index],
      chronoIndex: index,
      no: String(index + 1).padStart(2, "0"),
      storyLabel: info?.storyLabel || String(items[index].year || "—"),
      stoneShort: info?.stoneShort ?? null
    };
  }, [items, theme, watched]);

  // Kadran, açılışta sıradaki filmin yılında uyanır; sonrasında kullanıcıya aittir.
  const [stopIndex, setStopIndex] = useState(() => {
    if (!nextUp) return 0;
    const found = stops.findIndex((stop) => stop.entries.some((entry) => entry.chronoIndex === nextUp.chronoIndex));
    return Math.max(0, found);
  });
  const stopIndexRef = useRef(stopIndex);
  stopIndexRef.current = stopIndex;

  const railRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);

  const setStop = (index: number) => {
    const clamped = Math.max(0, Math.min(stops.length - 1, index));
    // Sürüklemede state fırtınası yok: yalnız durak gerçekten değişince render
    if (clamped !== stopIndexRef.current) setStopIndex(clamped);
  };

  const stopFromClientX = (clientX: number) => {
    const rail = railRef.current;
    if (!rail || stops.length < 2) return;
    const rect = rail.getBoundingClientRect();
    setStop(Math.round(((clientX - rect.left) / rect.width) * (stops.length - 1)));
  };

  const stop = stops[Math.min(stopIndex, stops.length - 1)];
  const era = theme.eras[Math.min(stop?.eraIndex ?? 0, theme.eras.length - 1)];
  const progress = stops.length > 1 ? stopIndex / (stops.length - 1) : 0;
  const watchedCount = useMemo(
    () => items.reduce((count, media) => count + (watched.has(watchedKeyOf(media)) ? 1 : 0), 0),
    [items, watched]
  );

  // Q / E: kadranı klavyeden gezdir — App'in ok tuşları satır gezintisine ait,
  // bu yüzden kadran kendi serbest tuşlarını kullanır.
  const stopsLengthRef = useRef(stops.length);
  stopsLengthRef.current = stops.length;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
      if (event.key === "q" || event.key === "Q") {
        event.preventDefault();
        const next = Math.max(0, stopIndexRef.current - 1);
        if (next !== stopIndexRef.current) setStopIndex(next);
      } else if (event.key === "e" || event.key === "E") {
        event.preventDefault();
        const next = Math.min(stopsLengthRef.current - 1, stopIndexRef.current + 1);
        if (next !== stopIndexRef.current) setStopIndex(next);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Dönem-küratörlü arka plan: her dönemin İLK istasyonunun gerçek TMDB
  // backdrop'u kullanılır (uydurma URL yok). Yeni görsel TAM decode olduktan
  // sonra ayrı katman olarak binip yalnız opaklıkla solar (atlas deseni).
  const eraBackdropUrl = useMemo(() => {
    const match = items.find((media) => {
      const info = theme.storyInfoOf(media);
      const label = info?.storyLabel || String(media.year || "");
      const idx = /^\d{4}$/.test(label) ? theme.eraIndexOf(label) : theme.eras.length - 1;
      return idx === stop.eraIndex && Boolean(media.heroBackdropUrl || media.backdropUrl);
    });
    return match ? match.heroBackdropUrl || match.backdropUrl || "" : "";
  }, [items, theme, stop.eraIndex]);

  const [bdLayers, setBdLayers] = useState<{ url: string; gen: number }[]>([]);
  const bdGenRef = useRef(0);
  useEffect(() => {
    if (!eraBackdropUrl) return;
    let cancelled = false;
    const probe = new Image();
    probe.referrerPolicy = "no-referrer";
    probe.src = eraBackdropUrl;
    const commit = () => {
      if (cancelled) return;
      window.clearTimeout(safetyTimer);
      setBdLayers((layers) => {
        if (layers[layers.length - 1]?.url === eraBackdropUrl) return layers;
        bdGenRef.current += 1;
        return [...layers.slice(-1), { url: eraBackdropUrl, gen: bdGenRef.current }];
      });
    };
    // Emniyet: decode gecikirse (yavaş ağ / arka plan sekmesi) katmanı yine
    // de bas — görsel hazır olunca boyanır, takas gecikmesi kalıcı olmaz.
    const safetyTimer = window.setTimeout(commit, 900);
    if (typeof probe.decode === "function") probe.decode().then(commit, commit);
    else {
      probe.onload = commit;
      probe.onerror = commit;
    }
    return () => {
      cancelled = true;
      window.clearTimeout(safetyTimer);
    };
  }, [eraBackdropUrl]);

  const handleBdFadeEnd = useCallback(() => {
    setBdLayers((layers) => (layers.length > 1 ? layers.slice(-1) : layers));
  }, []);

  if (!stop) return null;

  return (
    <>
      {/* Dönem backdrop'u: kadran hangi çağdaysa o çağın ilk istasyonunun
          gerçek görseli — decode kapılı çift katman crossfade */}
      <div className="mtm-erabds" aria-hidden="true">
        {bdLayers.map((layer, layerIndex) => (
          <div
            key={layer.gen}
            className={`mtm-erabd${layer.gen > 1 || layerIndex > 0 ? " mtm-erabd--fade" : ""}`}
            style={{ backgroundImage: `url("${layer.url}")` }}
            onAnimationEnd={layerIndex === bdLayers.length - 1 ? handleBdFadeEnd : undefined}
          />
        ))}
      </div>

      {/* Dönem katmanları: önceden boyalı (CSS sınıfları), geçiş yalnız opaklık */}
      <div className="mtm-grades" aria-hidden="true">
        {theme.eras.map((item, index) => (
          <div key={item.key} className={`mtm-grade mtm-g-${item.key}${index === stop.eraIndex ? " is-on" : ""}`} />
        ))}
      </div>

      <div
        className="mtm-hero"
        style={{ "--mtm-era": era.color, "--mtm-era-rgb": era.colorRgb } as React.CSSProperties}
      >
        <div className="mtm-left">
          <div className="mtm-reveal" style={{ "--d": "40ms" } as React.CSSProperties}>
            <span className="mtm-crumb">{theme.crumb}</span>
          </div>
          <StudioLogo
            studioId={theme.studioId}
            size="lg"
            className="mtm-reveal max-h-12 max-w-[min(15rem,38vw)] drop-shadow-[0_12px_34px_rgba(0,0,0,0.9)]"
          />
          <h2 className="mtm-title mtm-reveal" style={{ "--d": "120ms" } as React.CSSProperties}>
            {theme.heroTitle}
          </h2>

          <div className="mtm-dial mtm-reveal" style={{ "--d": "190ms" } as React.CSSProperties}>
            <span className="mtm-year">{stop.label}</span>
            <span className="mtm-era-chip">
              <b>{era.name}</b>
              <span>{era.desc}</span>
            </span>
          </div>

          <div
            ref={railRef}
            className="mtm-rail mtm-reveal"
            style={{ "--d": "260ms" } as React.CSSProperties}
            role="slider"
            aria-label="Hikâye yılı kadranı"
            aria-valuemin={0}
            aria-valuemax={stops.length - 1}
            aria-valuenow={stopIndex}
            aria-valuetext={stop.label}
            onPointerDown={(event) => {
              draggingRef.current = true;
              try {
                event.currentTarget.setPointerCapture(event.pointerId);
              } catch {
                /* bazı sürücüler/sentetik olaylar geçersiz pointerId verebilir */
              }
              stopFromClientX(event.clientX);
            }}
            onPointerMove={(event) => {
              if (draggingRef.current) stopFromClientX(event.clientX);
            }}
            onPointerUp={() => {
              draggingRef.current = false;
            }}
          >
            <div className="mtm-tline" />
            <div className="mtm-tfill" style={{ transform: `scaleX(${progress.toFixed(4)})` }} />
            {stops.map((item, index) => (
              <span
                key={item.label}
                className={`mtm-tstop${index <= stopIndex ? " done" : ""}`}
                style={{ left: `${stops.length > 1 ? (index / (stops.length - 1)) * 100 : 0}%` }}
              />
            ))}
            <div className="mtm-thandle" style={{ left: `${(progress * 100).toFixed(2)}%` }} />
          </div>
          <div className="mtm-tlabels mtm-reveal" style={{ "--d": "300ms" } as React.CSSProperties}>
            {theme.railAnchors.map((anchor) => (
              <span key={anchor}>{anchor}</span>
            ))}
          </div>

          <div className="mtm-inyear mtm-reveal" style={{ "--d": "340ms" } as React.CSSProperties}>
            <div className="mtm-iy-label">
              BU YILDA GEÇENLER · <b>{stop.entries.length} İÇERİK</b>
              <span className="mtm-keys"><i>Q</i><i>E</i> KADRAN</span>
              <button
                type="button"
                className="mtm-linecta"
                onClick={() => jumpToLine(theme, nextUp?.chronoIndex ?? stop.entries[0].chronoIndex)}
              >
                ↓ İZLEME SIRASI · {items.length} İSTASYON
              </button>
            </div>
            {/* key={stopIndex}: şerit durak başına bir kez tazelenir; min-height
                CSS'te ayrılır — yıl gezerken layout zıplamaz */}
            <div className="mtm-iy-strip" key={stopIndex}>
              {stop.entries.map((entry) => (
                <button
                  key={entry.media.id}
                  type="button"
                  className="mtm-iy-chip"
                  onClick={() => onSelectMedia(entry.media)}
                >
                  <span className="no">{entry.no}</span>
                  {entry.media.title}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="mtm-next mtm-reveal" style={{ "--d": "280ms" } as React.CSSProperties}>
          {nextUp ? (
            <>
              <div className="mtm-nk"><i />KRONOLOJİDE SIRADAKİN</div>
              <div className="mtm-next-body">
                <div className="mtm-next-poster">
                  {nextUp.media.posterUrl && (
                    <img
                      src={nextUp.media.posterUrl}
                      alt=""
                      width={342}
                      height={513}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                    />
                  )}
                  <span className="mtm-next-num">{nextUp.no}</span>
                </div>
                <div className="mtm-next-meta">
                  <span className="mtm-next-story">{nextUp.storyLabel}</span>
                  <span className="mtm-next-title">{nextUp.media.title}</span>
                  <span className="mtm-next-sub">
                    VİZYON {nextUp.media.year || "—"}{nextUp.stoneShort ? ` · ${nextUp.stoneShort}` : ""} · {watchedCount}/{items.length} İZLENDİ
                  </span>
                </div>
              </div>
              <div className="mtm-next-actions">
                <button type="button" className="mtm-nbtn play" onClick={() => onSelectMedia(nextUp.media)}>
                  ▶ DEVAM ET
                </button>
                <button
                  type="button"
                  className="mtm-nbtn ghost"
                  onClick={() => {
                    const found = stops.findIndex((item) =>
                      item.entries.some((entry) => entry.chronoIndex === nextUp.chronoIndex)
                    );
                    if (found >= 0) setStop(found);
                    jumpToLine(theme, nextUp.chronoIndex);
                  }}
                >
                  ⌖ KADRANA AL
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="mtm-nk"><i />KRONOLOJİ TAMAM</div>
              <p className="mtm-next-done">Hattaki tüm istasyonlar izlendi — zaman çizgisi güvende. Kadrandan istediğin yıla dönebilirsin.</p>
            </>
          )}
        </div>
      </div>
    </>
  );
};

/* Hero yalnız tema/veri değişince dışarıdan render olur; App'in her tuş
   basışındaki render fırtınasından muaf. onSelectMedia bilerek kıyaslanmaz —
   saf setState sarmalayıcısı, bayat kopya davranışsal olarak özdeş. */
export const UniverseTimeMachineHero = memo(
  UniverseTimeMachineHeroComponent,
  (prev, next) => prev.theme === next.theme && prev.items === next.items
);

/** Destan bandı: kronoloji, temadaki iki perde olarak özetlenir;
    ilerleme çubukları watchedStore'dan dolar (scaleX, layout yok). */
const UniverseSagaBandComponent: React.FC<{ theme: UniverseTimelineTheme; items: Media[] }> = ({ theme, items }) => {
  const watched = useSyncExternalStore(subscribeWatched, getWatchedSnapshot, getWatchedSnapshot);
  const sorted = useMemo(() => sortByStoryYear(items, theme), [items, theme]);
  const sagas = useMemo(
    () =>
      theme.sagas.map((saga) => {
        let total = 0;
        let done = 0;
        items.forEach((media) => {
          const stoneId = theme.storyInfoOf(media)?.stoneId;
          if (!stoneId || !saga.stoneIds.includes(stoneId)) return;
          total += 1;
          if (watched.has(watchedKeyOf(media))) done += 1;
        });
        return { ...saga, total, done };
      }),
    [items, theme, watched]
  );

  // Bant tıklanınca hatta in ve o destanın ilk istasyonuna kay —
  // ilk ziyaretçi izleme sırasını iki ayrı yerden keşfeder.
  const jumpToSaga = (stoneIds: string[]) => {
    const index = sorted.findIndex((media) => {
      const stoneId = theme.storyInfoOf(media)?.stoneId;
      return stoneId ? stoneIds.includes(stoneId) : false;
    });
    jumpToLine(theme, Math.max(0, index));
  };

  return (
    <div className="mtm-sagaband">
      {sagas.map((saga) => (
        <button
          key={saga.roman}
          type="button"
          className="mtm-saga"
          onClick={() => jumpToSaga(saga.stoneIds)}
          aria-label={`${saga.name} — izleme sırasına git`}
        >
          <span className="mtm-roman">{saga.roman}</span>
          <div className="mtm-saga-meta">
            <div className="mtm-saga-top">
              <b>{saga.name}</b>
              <span>{saga.range}</span>
              <i>{saga.done}/{saga.total} İZLENDİ</i>
              <span className="mtm-saga-goto">İZLEME SIRASI ↓</span>
            </div>
            <div className="mtm-sprog">
              <i style={{ transform: `scaleX(${saga.total > 0 ? saga.done / saga.total : 0})` }} />
            </div>
          </div>
        </button>
      ))}
    </div>
  );
};

export const UniverseSagaBand = memo(
  UniverseSagaBandComponent,
  (prev, next) => prev.theme === next.theme && prev.items === next.items
);
