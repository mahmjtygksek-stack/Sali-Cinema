import React, { useMemo } from "react";
import { Film, Search, Star, Tv, X } from "lucide-react";
import type { Media } from "../types";

type SearchSection = "movie" | "show";

type GlobalSearchAtlasProps = {
  query: string;
  inputRef: React.RefObject<HTMLInputElement | null>;
  isSearching: boolean;
  error: string | null;
  movieResults: Media[];
  showResults: Media[];
  focusedSection: SearchSection;
  focusedIndex: number;
  onQueryChange: (value: string) => void;
  onFocus: (section: SearchSection, index: number) => void;
  onSelect: (media: Media) => void;
  onClose: () => void;
};

const resultImage = (media: Media) => media.posterUrl || media.cardBackdropUrl || media.backdropUrl;
const heroImage = (media: Media | null) => media?.heroBackdropUrl || media?.backdropUrl || media?.cardBackdropUrl || media?.posterUrl || "";

const mediaKind = (media: Media) => media.type === "show" ? "Dizi" : "Film";

const AtlasResultCard = ({
  media,
  isFocused,
  id,
  onFocus,
  onSelect
}: {
  key?: React.Key;
  media: Media;
  isFocused: boolean;
  id?: string;
  onFocus: () => void;
  onSelect: () => void;
}) => (
  <button
    id={id}
    type="button"
    className={`search-atlas-card ${isFocused ? "is-focused" : ""}`}
    onPointerEnter={onFocus}
    onFocus={onFocus}
    onClick={onSelect}
    aria-label={`${media.title} detaylarını aç`}
  >
    <img src={resultImage(media)} alt="" referrerPolicy="no-referrer" loading={isFocused ? "eager" : "lazy"} decoding="async" />
    <span className="search-atlas-card-shade" />
    <span className="search-atlas-card-copy">
      <strong>{media.title}</strong>
      <small>
        <span>{media.year || "—"}</span>
        <span><Star size={10} fill="currentColor" /> {media.rating?.toFixed(1) || "—"}</span>
      </small>
    </span>
  </button>
);

export const GlobalSearchAtlas = ({
  query,
  inputRef,
  isSearching,
  error,
  movieResults,
  showResults,
  focusedSection,
  focusedIndex,
  onQueryChange,
  onFocus,
  onSelect,
  onClose
}: GlobalSearchAtlasProps) => {
  const allResults = useMemo(() => [...movieResults, ...showResults], [movieResults, showResults]);
  const focusedPool = focusedSection === "movie" ? movieResults : showResults;
  const selected = focusedPool[focusedIndex] || allResults[0] || null;
  const cleanQuery = query.trim();
  const hasSearch = cleanQuery.length >= 2;
  const total = allResults.length;

  const focusBestMatch = () => {
    if (!selected) return;
    const section: SearchSection = selected.type === "show" ? "show" : "movie";
    const pool = section === "show" ? showResults : movieResults;
    onFocus(section, Math.max(0, pool.findIndex((media) => media.id === selected.id)));
  };

  return (
    <div className="search-atlas-shell">
      <div
        className="search-atlas-backdrop"
        style={selected ? { backgroundImage: `url(${heroImage(selected)})` } : undefined}
      />
      <div className="search-atlas-grain" />

      <button type="button" className="search-atlas-close" onClick={onClose} data-sali-global-search-close="true">
        <kbd>ESC</kbd><span>Kapat</span><X size={18} />
      </button>

      <aside className="search-atlas-identity">
        <div className="search-atlas-kicker"><span /> SALI SEARCH ATLAS</div>
        <label className="search-atlas-query-wrap">
          <Search size={23} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder="ara"
            aria-label="Film, dizi ve animasyon ara"
          />
          {query && (
            <button type="button" onClick={() => onQueryChange("")} aria-label="Aramayı temizle">×</button>
          )}
        </label>

        <div className={`search-atlas-status ${error ? "is-error" : ""}`}>
          {!hasSearch
            ? "Film, dizi veya animasyon adı yaz"
            : isSearching
              ? "Arşiv taranıyor…"
              : error || `${total} sonuç`}
        </div>

        <div className="search-atlas-filters" aria-label="Arama sonuç türleri">
          <button type="button" className="is-active" onClick={focusBestMatch}>
            <span>Tümü</span><strong>{total}</strong>
          </button>
          <button
            type="button"
            className={focusedSection === "movie" && movieResults.length ? "is-current" : ""}
            onClick={() => movieResults.length && onFocus("movie", 0)}
          >
            <Film size={15} /><span>Film</span><strong>{movieResults.length}</strong>
          </button>
          <button
            type="button"
            className={focusedSection === "show" && showResults.length ? "is-current" : ""}
            onClick={() => showResults.length && onFocus("show", 0)}
          >
            <Tv size={15} /><span>Dizi</span><strong>{showResults.length}</strong>
          </button>
        </div>

        <div className="search-atlas-key-hint">
          <span><kbd>←</kbd><kbd>→</kbd> Gezin</span>
          <span><kbd>Enter</kbd> Detaylar</span>
        </div>
      </aside>

      <main className="search-atlas-stage">
        {!hasSearch ? (
          <div className="search-atlas-empty">
            <div className="search-atlas-empty-orbit"><Search size={30} /></div>
            <div>
              <span>Tek arama · bütün arşiv</span>
              <h2>Hikâyeyi, karakteri<br />ya da evreni bul.</h2>
              <p>Sonuçlar yazarken canlı gelir. En güçlü eşleşme merkez sahneye yerleşir.</p>
            </div>
          </div>
        ) : isSearching && total === 0 ? (
          <div className="search-atlas-loading" aria-label="Aranıyor">
            <div className="search-atlas-loading-rail" />
            <div className="search-atlas-loading-hero" />
            <div className="search-atlas-loading-rail" />
          </div>
        ) : total === 0 ? (
          <div className="search-atlas-empty search-atlas-no-result">
            <div className="search-atlas-empty-orbit">0</div>
            <div>
              <span>Sonuç bulunamadı</span>
              <h2>Başka bir adla<br />tekrar deneyebilirsin.</h2>
              <p>{error || "Yazımı kontrol et veya özgün adıyla ara."}</p>
            </div>
          </div>
        ) : (
          <>
            <section className={`search-atlas-rail ${focusedSection === "movie" ? "is-active" : ""}`}>
              <header><Film size={15} /><span>Filmler</span><b>{movieResults.length}</b></header>
              <div className="search-atlas-card-track">
                {movieResults.map((media, index) => {
                  const isFocused = focusedSection === "movie" && focusedIndex === index;
                  return (
                    <AtlasResultCard
                      key={media.id}
                      id={isFocused ? "global-search-focused-card" : undefined}
                      media={media}
                      isFocused={isFocused}
                      onFocus={() => onFocus("movie", index)}
                      onSelect={() => onSelect(media)}
                    />
                  );
                })}
              </div>
            </section>

            {selected && (
              <button type="button" className="search-atlas-hero" onClick={() => onSelect(selected)}>
                <span className="search-atlas-hero-image">
                  <img src={heroImage(selected)} alt="" referrerPolicy="no-referrer" decoding="async" />
                  <span />
                </span>
                <span className="search-atlas-hero-copy">
                  <small>En iyi eşleşme · {mediaKind(selected)}</small>
                  <strong>{selected.title}</strong>
                  <span className="search-atlas-meta">
                    {selected.year || "—"} <i /> {selected.runtime || selected.genres.slice(0, 2).join(" · ") || mediaKind(selected)}
                  </span>
                  <span className="search-atlas-rating"><Star size={19} fill="currentColor" /> {selected.rating?.toFixed(1) || "—"}</span>
                  <span className="search-atlas-enter"><kbd>Enter</kbd> Detaylar</span>
                </span>
              </button>
            )}

            <section className={`search-atlas-rail ${focusedSection === "show" ? "is-active" : ""}`}>
              <header><Tv size={15} /><span>Diziler</span><b>{showResults.length}</b></header>
              <div className="search-atlas-card-track">
                {showResults.map((media, index) => {
                  const isFocused = focusedSection === "show" && focusedIndex === index;
                  return (
                    <AtlasResultCard
                      key={media.id}
                      id={isFocused ? "global-search-focused-card" : undefined}
                      media={media}
                      isFocused={isFocused}
                      onFocus={() => onFocus("show", index)}
                      onSelect={() => onSelect(media)}
                    />
                  );
                })}
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
};
