import React, { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import type { Director, Media } from "../types";
import { loadDirectorFilmographyCatalog } from "../services/catalogStore";
import "./DirectorContactSheet.css";

/*
 * Yönetmenler · Kontakt Baskı
 * Her hücre bir film şeridi parçasıdır (üst delik bandı + kare + kenar baskısı);
 * yan yana gelen hücreler kesintisiz şerit oluşturur. Izgara gerçek bir CSS grid
 * olarak kalır: App sütun sayısını grid-template-columns'tan ölçer ve klavye
 * odağı (`#is-focused-card`) eskisi gibi offsetTop ile kaydırılır, bu yüzden
 * hücrelerin üstünde konumlandırılmış (position) bir kapsayıcı yoktur.
 */

type Props = {
  directors: Director[];
  allDirectors: Director[];
  filteredCount: number;
  columns: number;
  focusedIndex: number;
  searchQuery: string;
  onSearchChange: (value: string) => void;
  onSelect: (director: Director) => void;
  children?: React.ReactNode;
};

const RING_PATH = "M92 10 C140 8 176 46 176 108 C178 170 146 214 90 216 C36 218 8 176 8 112 C6 52 40 14 96 12 C116 12 132 18 144 28";
const pad3 = (value: number) => String(value).padStart(3, "0");
const sized = (url: string, size: string) => url.replace(/\/t\/p\/[^/]+\//, `/t/p/${size}/`);

type Stats = { count: number; first: number; last: number; avg: number; genres: string[] };
const statsOf = (films: Media[] | undefined): Stats | null => {
  if (!films || films.length === 0) return null;
  const dated = films.filter((film) => film.year > 0);
  const rated = films.filter((film) => film.rating > 0);
  const genreCount = new Map<string, number>();
  films.forEach((film) => (film.genres || []).slice(0, 2).forEach((genre) => genreCount.set(genre, (genreCount.get(genre) || 0) + 1)));
  return {
    count: films.length,
    first: dated.length ? Math.min(...dated.map((film) => film.year)) : 0,
    last: dated.length ? Math.max(...dated.map((film) => film.year)) : 0,
    avg: rated.length ? rated.reduce((sum, film) => sum + film.rating, 0) / rated.length : 0,
    genres: [...genreCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([genre]) => genre)
  };
};

/*
 * Ana sayfa Yönetmenler rafı için tek şerit karesi: yan yana dizilince
 * kesintisiz bir film şeridi olur (Kontakt Baskı sayfasıyla aynı görünüm).
 * Odaktaki karenin etrafına yağlı kalem halkası çizilir.
 */
export function DirectorStripFrame({
  director,
  rank,
  isFocused,
  isStart,
  isEnd,
  rollLabel,
  onSelect,
}: {
  director: Director;
  rank: number;
  isFocused: boolean;
  isStart: boolean;
  isEnd: boolean;
  rollLabel?: string;
  onSelect: (director: Director) => void;
}) {
  return (
    <div
      data-sali-director-card={director.id}
      className={`dcs-cell dcs-cell--strip${isFocused ? " is-on" : ""}${isStart ? " is-start" : ""}${isEnd ? " is-end" : ""}`}
      onClick={() => onSelect(director)}
    >
      <div className="dcs-band dcs-band--top">
        {rollLabel && <span className="dcs-roll">{rollLabel}</span>}
      </div>
      <div className="dcs-frame">
        <img
          src={sized(director.imageUrl, "w342")}
          alt={director.name}
          referrerPolicy="no-referrer"
          loading={isFocused || rank <= 8 ? "eager" : "lazy"}
          decoding="async"
        />
        <span className="dcs-name">{director.name}</span>
        {rank <= 20 && <span className="dcs-star" aria-hidden="true">★</span>}
        {isFocused && (
          <svg key={director.id} className="dcs-ring" viewBox="0 0 184 226" aria-hidden="true">
            <path d={RING_PATH} pathLength={1} />
          </svg>
        )}
      </div>
      <div className="dcs-band dcs-band--bottom">
        <span className="dcs-edge">▸ {rank}&nbsp;&nbsp;{rank}A</span>
      </div>
    </div>
  );
}

export function DirectorContactSheet({
  directors,
  allDirectors,
  filteredCount,
  columns,
  focusedIndex,
  searchQuery,
  onSearchChange,
  onSelect,
  children
}: Props) {
  const rankById = useMemo(() => {
    const ranks = new Map<string, number>();
    allDirectors.forEach((director, index) => ranks.set(director.id, index + 1));
    return ranks;
  }, [allDirectors]);

  // Filmografiler yerel katalogdan (yeni TMDB isteği yok); aynı dosya yönetmen
  // açılırken de kullanıldığı için burada yüklemek açılışı da hızlandırır.
  const [filmographies, setFilmographies] = useState<Record<string, Media[]> | null>(null);
  useEffect(() => {
    let alive = true;
    loadDirectorFilmographyCatalog()
      .then((catalog) => { if (alive) setFilmographies(catalog.filmographies); })
      .catch(() => { /* panel istatistiksiz de çalışır */ });
    return () => { alive = false; };
  }, []);

  // Fare bir karenin üstündeyken büyüteç onu gösterir; klavye odağı değişince odağa döner.
  const [hoverId, setHoverId] = useState<string | null>(null);
  useEffect(() => { setHoverId(null); }, [focusedIndex]);

  const focused = directors[focusedIndex] || directors[0] || null;
  const shown = (hoverId && directors.find((director) => director.id === hoverId)) || focused;
  const shownRank = shown ? rankById.get(shown.id) || 0 : 0;
  const stats = useMemo(() => (shown && filmographies ? statsOf(filmographies[shown.id]) : null), [shown, filmographies]);

  // Büyüteç: yeni portre decode edilince önceki altta kalır, yenisi opaklıkla gelir.
  const [loupe, setLoupe] = useState<{ cur: string; prev: string }>({ cur: "", prev: "" });
  const loupeUrl = shown?.imageUrl || "";
  useEffect(() => {
    if (!loupeUrl) return;
    let cancelled = false;
    const image = new Image();
    image.decoding = "async";
    image.referrerPolicy = "no-referrer";
    const commit = () => { if (!cancelled) setLoupe((current) => (current.cur === loupeUrl ? current : { cur: loupeUrl, prev: current.cur })); };
    image.onload = () => { (image.decode ? image.decode() : Promise.resolve()).then(commit, commit); };
    image.onerror = commit;
    image.src = loupeUrl;
    return () => { cancelled = true; image.onload = null; image.onerror = null; };
  }, [loupeUrl]);

  const cols = Math.max(1, columns);
  const totalStrips = Math.ceil(Math.max(1, filteredCount) / cols);
  const focusStrip = Math.floor(Math.max(0, focusedIndex) / cols) + 1;
  const masterpieces = shown ? shown.masterpieces.split(",").map((title) => title.trim()).filter(Boolean).slice(0, 3) : [];

  return (
    <div className="dcs">
      <header className="dcs-head">
        <div className="dcs-headtext">
          <div className="dcs-kick">KONTAKT BASKI · ŞERİT {String(focusStrip).padStart(2, "0")} / {String(totalStrips).padStart(2, "0")}{focused ? ` · KARE ${pad3(rankById.get(focused.id) || 0)}` : ""}</div>
          <h1 className="dcs-title">300 Büyük Yönetmen</h1>
          <p className="dcs-sub">İlk 20 efsane ana ekrandaki sırasıyla sabit (sarı yıldız). Devamı filmlerinin puanı ve kalıcı popülerliğiyle hesaplanan başarı sırası.</p>
        </div>
        <div className="dcs-search">
          <Search size={17} className="dcs-search-icon" aria-hidden="true" />
          <input
            type="text"
            value={searchQuery}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder="Yönetmen veya film ara..."
            aria-label="Yönetmen veya film ara"
          />
          {searchQuery && (
            <button type="button" onClick={() => onSearchChange("")} aria-label="Aramayı temizle">×</button>
          )}
          <span className="dcs-count">{searchQuery ? `${filteredCount} sonuç` : `${allDirectors.length} yönetmen · ilk 20 sabit`}</span>
        </div>
      </header>

      <div className="dcs-body">
        <div className="dcs-sheet" onMouseLeave={() => setHoverId(null)}>
          {directors.length === 0 ? (
            <p className="dcs-empty">Bu aramayla eşleşen yönetmen yok. Aramayı temizleyip yeniden dene.</p>
          ) : (
            <div data-sali-directors-grid="true" data-sali-responsive-grid="directors" className="dcs-grid">
              {directors.map((director, index) => {
                const rank = rankById.get(director.id) || index + 1;
                const isFocused = index === focusedIndex;
                const isShown = shown?.id === director.id;
                const col = index % cols;
                return (
                  <div
                    key={director.id}
                    data-sali-director-card={director.id}
                    id={isFocused ? "is-focused-card" : undefined}
                    className={`dcs-cell${isShown ? " is-on" : ""}${isFocused ? " is-focus" : ""}${col === 0 ? " is-start" : ""}${col === cols - 1 ? " is-end" : ""}`}
                    onClick={() => onSelect(director)}
                    onMouseEnter={() => { if (hoverId !== director.id) setHoverId(director.id); }}
                  >
                    <div className="dcs-band dcs-band--top">
                      {col === 0 && <span className="dcs-roll">SALI 400 TX · ŞERİT {String(Math.floor(index / cols) + 1).padStart(2, "0")}</span>}
                    </div>
                    <div className="dcs-frame">
                      <img
                        src={sized(director.imageUrl, "w342")}
                        alt={director.name}
                        referrerPolicy="no-referrer"
                        loading={index < 24 || isFocused ? "eager" : "lazy"}
                        decoding="async"
                      />
                      <span className="dcs-name">{director.name}</span>
                      {rank <= 20 && <span className="dcs-star" aria-hidden="true">★</span>}
                      {isShown && (
                        <svg key={director.id} className="dcs-ring" viewBox="0 0 184 226" aria-hidden="true">
                          <path d={RING_PATH} pathLength={1} />
                        </svg>
                      )}
                    </div>
                    <div className="dcs-band dcs-band--bottom">
                      <span className="dcs-edge">▸ {rank}&nbsp;&nbsp;{rank}A</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {children}
        </div>

        {shown && (
          <aside className="dcs-panel" aria-live="polite">
            <div className="dcs-loupe" aria-hidden="true">
              <div className="dcs-lens">
                {loupe.prev && <img src={loupe.prev} alt="" referrerPolicy="no-referrer" />}
                {loupe.cur && <img key={loupe.cur} className="is-cur" src={loupe.cur} alt="" referrerPolicy="no-referrer" />}
              </div>
              <div className="dcs-glass" />
            </div>
            <div className="dcs-card">
              <div className="dcs-card-k">KARE {pad3(shownRank)} · {shownRank <= 20 ? "EFSANE" : "BAŞARI SIRASI"}</div>
              <h2 className="dcs-card-name">{shown.name}</h2>
              <div className="dcs-card-s">
                {stats ? (
                  <>
                    {stats.count} film{stats.first ? ` · ${stats.first === stats.last ? stats.first : `${stats.first}–${stats.last}`}` : ""}{stats.avg ? ` · ★ ${stats.avg.toFixed(1)}` : ""}
                    {stats.genres.length > 0 && <><br />{stats.genres.join(", ")}</>}
                  </>
                ) : (
                  <span className="dcs-card-wait">Filmografi okunuyor…</span>
                )}
              </div>
              {shownRank <= 20 && shown.awards && <div className="dcs-card-a">{shown.awards}</div>}
            </div>
            {masterpieces.length > 0 && <div className="dcs-tape">{masterpieces.join(" / ")}</div>}
            <div className="dcs-hint">ENTER · FİLMOGRAFİYİ AÇ</div>
          </aside>
        )}
      </div>
    </div>
  );
}
