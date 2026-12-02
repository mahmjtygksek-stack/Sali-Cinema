import React, { useLayoutEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { Collection } from "../types";
import { wrapSeriesIndex } from "./filmSeriesOrbit";
import { SeriesFilters } from "./SeriesFilters";
import { SeriesEmblemCard } from "./SeriesEmblemCard";
import { seriesEmptyMessage, type SeriesFilter, type SeriesProgress } from "../services/seriesProgress";
import "./FilmSeriesOrbitGallery.css";
import "./FilmSeriesMotion.css";

type Props = {
  items: Collection[];
  filter: SeriesFilter;
  counts: Record<SeriesFilter, number>;
  progress: Record<string, SeriesProgress>;
  catalogNumbers: Record<string, number>;
  onFilterChange: (filter: SeriesFilter) => void;
  focusedIndex: number;
  isRowFocused: boolean;
  onFocusIndex: (index: number) => void;
  onSelectCollection: (collection: Collection, index: number) => void;
  onOpenAll: (index: number) => void;
};

export const FilmSeriesOrbitGallery: React.FC<Props> = ({
  items, focusedIndex, isRowFocused, onFocusIndex, onSelectCollection, onOpenAll,
  filter, counts, progress, onFilterChange,
}: Props) => {
  const rootRef = useRef<HTMLElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const latched = useRef({ filter, index: 0 });
  const nativeCardFocus = useRef(false);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const suppressClickUntil = useRef(0);
  const [columns, setColumns] = useState(3);
  const total = items.length;
  const remembered = latched.current.filter === filter ? latched.current.index : 0;
  const index = Math.max(0, Math.min(isRowFocused ? focusedIndex : remembered, total - 1));
  const pageSize = columns * 2;
  const page = Math.floor(index / pageSize);
  const pages = Math.ceil(total / pageSize);
  const start = page * pageSize;
  const prevPage = useRef(page);

  useLayoutEffect(() => {
    const root = rootRef.current;
    const grid = gridRef.current;
    if (!root || !grid) return;
    const viewport = root.closest<HTMLElement>("#launcher-scroll-viewport");
    const measure = () => {
      // Read the CSS breakpoint and the launcher's actual (possibly zoomed) viewport.
      setColumns(Number(getComputedStyle(grid).getPropertyValue("--fso-columns")) || 3);
      root.style.setProperty("--fso-height", `${viewport?.clientHeight || window.innerHeight}px`);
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
    // React removes the previously focused button when paging across the grid boundary.
    if (nativeCardFocus.current) {
      gridRef.current?.querySelector<HTMLButtonElement>(`[data-film-series-card="${index}"]`)?.focus({ preventScroll: true });
    }
  }, [isRowFocused, index, filter, pageSize]);

  // Motion only: tells the CSS which way the page turned (film-strip direction).
  useLayoutEffect(() => {
    const root = rootRef.current;
    const before = prevPage.current;
    prevPage.current = page;
    if (!root || before === page) return;
    let forward = page > before;
    if (pages > 2 && before === pages - 1 && page === 0) forward = true;
    if (pages > 2 && before === 0 && page === pages - 1) forward = false;
    root.dataset.dir = forward ? "next" : "prev";
  }, [page, pages]);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root || !isRowFocused) return;
    const onVertical = (event: Event) => {
      const down = (event as CustomEvent<string>).detail === "ArrowDown";
      const inToolbar = root.querySelector(".fso-tools")?.contains(document.activeElement);
      if (inToolbar) {
        if (!down || !total) return;
        gridRef.current?.querySelector<HTMLButtonElement>(`[data-film-series-card="${index}"]`)?.focus({ preventScroll: true });
      } else {
        const secondRow = index - start >= columns;
        if (down ? secondRow || total <= start + columns : !secondRow) return;
        onFocusIndex(down ? Math.min(index + columns, total - 1) : index - columns);
      }
      event.preventDefault();
    };
    root.addEventListener("sali:film-series-vertical", onVertical);
    return () => root.removeEventListener("sali:film-series-vertical", onVertical);
  }, [isRowFocused, onFocusIndex, index, columns, start, total]);

  const changePage = (direction: number) => {
    if (pages <= 1) return;
    const nextStart = wrapSeriesIndex(page + direction, pages) * pageSize;
    onFocusIndex(Math.min(nextStart + index - start, total - 1));
  };

  return (
    <section ref={rootRef} className={`fso fse-surface${isRowFocused ? " is-focused" : ""}`}
      data-film-series-gallery="true" aria-label="Film Serileri">
      <header className="fse-header">
        <h2 className="fse-heading" data-film-series-title="true">Film Serileri</h2>
        <span className="fse-count">{counts.all} seri</span>
      </header>
      <div className="fso-tools" onFocus={() => { nativeCardFocus.current = false; onFocusIndex(index); }}>
        <SeriesFilters value={filter} counts={counts} onChange={onFilterChange} />
        <div className="fso-paging" data-film-series-controls="true" onKeyDown={event => {
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
          const buttons = Array.from((event.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
          const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
          buttons[wrapSeriesIndex(current + (event.key === "ArrowRight" ? 1 : -1), buttons.length)]?.focus();
          event.preventDefault();
        }}>
          <button className="fso-all" onClick={() => onOpenAll(index)} type="button">Tümünü gör</button>
          {pages > 1 && <>
            <button type="button" aria-label="Önceki sayfa" onClick={() => changePage(-1)}><ChevronLeft aria-hidden="true" /></button>
            <span aria-label={`${pages} sayfadan ${page + 1}.`} data-film-series-counter="true">{page + 1} / {pages}</span>
            <button type="button" aria-label="Sonraki sayfa" onClick={() => changePage(1)}><ChevronRight aria-hidden="true" /></button>
          </>}
        </div>
      </div>
      <div className="fso-grid" ref={gridRef}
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
            changePage(dx < 0 ? 1 : -1);
          }
        }}
        onClickCapture={event => {
          if (Date.now() >= suppressClickUntil.current) return;
          event.preventDefault();
          event.stopPropagation();
        }}>
        {items.slice(start, start + pageSize).map((collection, offset) => {
          const cardIndex = start + offset;
          return (
            <SeriesEmblemCard key={collection.id} collection={collection} progress={progress[collection.id]}
              index={cardIndex} selected={index === cardIndex} eager={isRowFocused}
              onFocus={() => { nativeCardFocus.current = true; onFocusIndex(cardIndex); }}
              onSelect={() => onSelectCollection(collection, cardIndex)} />
          );
        })}
        {!total && <p className="fse-empty" role="status" >{counts.all ? seriesEmptyMessage(filter) : "Seriler yükleniyor…"}</p>}
      </div>
    </section>
  );
};
