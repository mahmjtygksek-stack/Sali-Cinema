import React, { useState } from "react";
import type { Collection } from "../types";
import type { SeriesProgress } from "../services/seriesProgress";
import { FILM_SERIES_ACCENTS } from "../filmSeriesAccents";
import "./SeriesEmblemCard.css";

type Props = {
  collection: Collection;
  progress?: SeriesProgress;
  index: number;
  selected: boolean;
  eager?: boolean;
  id?: string;
  onFocus: () => void;
  onSelect: () => void;
};

const displayTitle = (title: string) =>
  title.replace(/\s*(?:\[(?:Seri|Koleksiyon)\]| Koleksiyonu| Collection| Serisi)\s*$/i, "").trim() || title;

export const SeriesEmblemCard: React.FC<Props> = ({ collection, progress, index, selected, eager, id, onFocus, onSelect }: Props) => {
  const title = displayTitle(collection.title);
  const tmdbId = collection.tmdbId || /^tmdb-collection-(\d+)$/.exec(collection.id)?.[1];
  const emblem = tmdbId ? `/film-series/emblems/${tmdbId}.webp` : undefined;
  const accentHex = tmdbId ? FILM_SERIES_ACCENTS[Number(tmdbId)] : undefined;
  const fallback = [collection.backdropUrl, collection.posterUrl, collection.mediaItems?.[0]?.posterUrl]
    .find(source => source?.startsWith("/film-series/"));
  const [failedSources, setFailedSources] = useState<string[]>([]);
  const source = [emblem, fallback].find(url => url && !failedSources.includes(url));
  const total = progress?.total ?? (collection.mediaItems?.length || collection.mediaIds.length);
  const meta = progress && total ? `${progress.watched} / ${total} izlendi` : total ? `${total} film` : "";

  return (
    <button
      type="button"
      id={id}
      className={`fse-card focused-card-index-${index}${selected ? " is-selected" : ""}`}
      style={accentHex ? ({ "--fse-accent": `#${accentHex}` } as React.CSSProperties) : undefined}
      data-film-series-card={index}
      data-film-series-selected={selected ? "true" : undefined}
      aria-label={`${title} serisini aç${meta ? `, ${meta}` : ""}`}
      aria-current={selected ? "true" : undefined}
      tabIndex={selected ? 0 : -1}
      onFocus={onFocus}
      onClick={onSelect}
    >
      <span className="fse-art" aria-hidden="true">
        {source ? (
          <img
            key={source}
            src={source}
            alt=""
            className={source === emblem ? undefined : "fse-fallback-art"}
            decoding="async"
            loading={eager ? "eager" : "lazy"}
            draggable={false}
            onError={() => setFailedSources(previous => [...previous, source])}
          />
        ) : <span className="fse-initial">{Array.from(title)[0]}</span>}
      </span>
      <span className={`fse-title${title.length > 24 ? " is-long" : ""}`}>{title}</span>
      {meta && (
        <span className="fse-progress">
          {progress && total > 0 && (
            <span aria-hidden="true" className={`fse-segments${total > 10 ? " is-dense" : ""}`}
              style={{ "--fse-films": total } as React.CSSProperties}>
              {Array.from({ length: total }, (_, i) => (
                <i key={i} className={i < progress.watched ? "is-watched" : undefined}
                  style={{ "--i": i } as React.CSSProperties} />
              ))}
            </span>
          )}
          <span>{meta}</span>
        </span>
      )}
    </button>
  );
};
