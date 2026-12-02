/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { memo, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Media } from "../types";
import { MediaCard } from "./MediaCard";

export const VIRTUAL_POSTER_CARD_WIDTH = 217;
export const VIRTUAL_POSTER_CARD_GAP = 20;
export const VIRTUAL_POSTER_CARD_STEP = VIRTUAL_POSTER_CARD_WIDTH + VIRTUAL_POSTER_CARD_GAP;

export const VIRTUAL_LANDSCAPE_CARD_WIDTH = 410;
export const VIRTUAL_LANDSCAPE_CARD_GAP = 40;
export const VIRTUAL_LANDSCAPE_CARD_STEP = VIRTUAL_LANDSCAPE_CARD_WIDTH + VIRTUAL_LANDSCAPE_CARD_GAP;

const VIRTUAL_POSTER_SHELF_HEIGHT = 330;
const VIRTUAL_LANDSCAPE_SHELF_HEIGHT = 300;
const VIRTUAL_EXPANDING_SHELF_HEIGHT = 370;
const VIRTUAL_SHELF_THRESHOLD = 60;
const VIRTUAL_POSTER_SHELF_BEFORE = 10;
const VIRTUAL_POSTER_SHELF_AFTER = 14;
const VIRTUAL_LANDSCAPE_SHELF_BEFORE = 5;
const VIRTUAL_LANDSCAPE_SHELF_AFTER = 7;
const VIRTUAL_POSTER_WINDOW_STEP = 6;
const VIRTUAL_LANDSCAPE_WINDOW_STEP = 4;
const DEFAULT_SHELF_CLASS =
  "relative z-10 -mr-[5.2vw] overflow-x-auto no-scrollbar pt-4 pb-3 pl-px pr-[5.2vw]";

// One enlarged card adds a single delta to the ordinary poster rhythm.
// Keep these coordinates independent of in-flight CSS transitions.
export const getExpandingShelfGeometry = (itemCount: number, expandedIndex: number, viewportWidth: number) => {
  const availableWidth = Math.max(1, viewportWidth);
  const posterWidth = Math.min(VIRTUAL_POSTER_CARD_WIDTH, availableWidth);
  const expandedWidth = Math.min(310 * 16 / 9, availableWidth);
  const cardStep = posterWidth + VIRTUAL_POSTER_CARD_GAP;
  const hasExpandedCard = expandedIndex >= 0 && expandedIndex < itemCount;
  const delta = hasExpandedCard ? expandedWidth - posterWidth : 0;
  const left = (index: number) => index * cardStep + (hasExpandedCard && index > expandedIndex ? delta : 0);
  const indexAt = (offset: number) => {
    const expansionEnd = hasExpandedCard ? expandedIndex * cardStep + expandedWidth : 0;
    const adjusted = hasExpandedCard && offset >= expansionEnd ? offset - delta : offset;
    if (hasExpandedCard && offset >= expandedIndex * cardStep && offset < expansionEnd) return expandedIndex;
    return clampIndex(Math.floor(adjusted / cardStep), itemCount);
  };
  return {
    posterWidth, expandedWidth, cardStep, left, indexAt,
    totalWidth: itemCount * posterWidth + Math.max(0, itemCount - 1) * VIRTUAL_POSTER_CARD_GAP + delta
  };
};

interface VirtualShelfProps {
  rowId: string;
  items: Media[];
  focusedIndex: number;
  isRowFocused: boolean;
  onSelectMedia: (media: Media) => void;
  className?: string;
  threshold?: number;
  layout?: "poster" | "landscape";
  expandOnFocus?: boolean;
}

const clampIndex = (index: number, itemCount: number) => (
  Math.min(Math.max(0, index), Math.max(0, itemCount - 1))
);

const VirtualShelfComponent: React.FC<VirtualShelfProps> = ({
  rowId,
  items,
  focusedIndex,
  isRowFocused,
  onSelectMedia,
  className = DEFAULT_SHELF_CLASS,
  threshold = VIRTUAL_SHELF_THRESHOLD,
  layout = "poster",
  expandOnFocus = false
}) => {
  const [, setScrollRevision] = useState(0);
  const [hoveredCard, setHoveredCard] = useState<{
    rowId: string; items: Media[]; index: number; focusedIndex: number; isRowFocused: boolean;
  } | null>(null);
  const [viewportWidth, setViewportWidth] = useState(() => (
    typeof window === "undefined" ? 1280 : Math.max(1, window.innerWidth * 0.896 - 1)
  ));
  const parkedAnchor = useRef({ rowId, items, index: 0 });
  const shelfRef = useRef<HTMLDivElement>(null);
  const shouldVirtualize = items.length > threshold;
  const clampedFocusedIndex = clampIndex(focusedIndex, items.length);
  const parkedIndex = parkedAnchor.current.rowId === rowId && parkedAnchor.current.items === items
    ? parkedAnchor.current.index
    : 0;
  const anchor = isRowFocused ? clampedFocusedIndex : parkedIndex;
  const hoverIndex = hoveredCard?.rowId === rowId && hoveredCard.items === items &&
    hoveredCard.focusedIndex === focusedIndex && hoveredCard.isRowFocused === isRowFocused
    ? hoveredCard.index : -1;
  const expandedIndex = expandOnFocus && items.length
    ? (hoverIndex >= 0 ? hoverIndex : isRowFocused ? clampedFocusedIndex : -1) : -1;
  const expandingGeometry = getExpandingShelfGeometry(items.length, expandedIndex, viewportWidth);
  const cardWidth = expandOnFocus ? expandingGeometry.posterWidth : layout === "landscape" ? VIRTUAL_LANDSCAPE_CARD_WIDTH : VIRTUAL_POSTER_CARD_WIDTH;
  const cardGap = !expandOnFocus && layout === "landscape" ? VIRTUAL_LANDSCAPE_CARD_GAP : VIRTUAL_POSTER_CARD_GAP;
  const cardStep = cardWidth + cardGap;
  const shelfHeight = expandOnFocus ? VIRTUAL_EXPANDING_SHELF_HEIGHT : layout === "landscape" ? VIRTUAL_LANDSCAPE_SHELF_HEIGHT : VIRTUAL_POSTER_SHELF_HEIGHT;
  const beforeCount = !expandOnFocus && layout === "landscape" ? VIRTUAL_LANDSCAPE_SHELF_BEFORE : VIRTUAL_POSTER_SHELF_BEFORE;
  const afterCount = !expandOnFocus && layout === "landscape" ? VIRTUAL_LANDSCAPE_SHELF_AFTER : VIRTUAL_POSTER_SHELF_AFTER;
  const windowStep = !expandOnFocus && layout === "landscape" ? VIRTUAL_LANDSCAPE_WINDOW_STEP : VIRTUAL_POSTER_WINDOW_STEP;
  const totalWidth = expandOnFocus ? expandingGeometry.totalWidth :
    items.length * cardWidth +
    Math.max(0, items.length - 1) * cardGap;

  useLayoutEffect(() => {
    if (!expandOnFocus || !shelfRef.current) return;
    const shelf = shelfRef.current;
    const measure = () => {
      const style = window.getComputedStyle(shelf);
      setViewportWidth(Math.max(1, shelf.clientWidth - parseFloat(style.paddingLeft || "0") - parseFloat(style.paddingRight || "0")));
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(shelf);
    window.addEventListener("resize", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [expandOnFocus]);

  useLayoutEffect(() => {
    setHoveredCard(null);
  }, [focusedIndex, isRowFocused, items, rowId]);

  // A narrower shelf and returning from pointer hover must expose the focused
  // card. Leave native pointer scrolling alone during the width transition:
  // scrolling to its final bounds now would move the still-narrow hit target.
  useLayoutEffect(() => {
    if (!expandOnFocus || hoverIndex >= 0 || !isRowFocused || !shelfRef.current || !items.length) return;
    const shelf = shelfRef.current;
    const left = expandingGeometry.left(clampedFocusedIndex);
    const width = expandedIndex === clampedFocusedIndex ? expandingGeometry.expandedWidth : expandingGeometry.posterWidth;
    const maxLeft = Math.max(0, totalWidth - viewportWidth);
    shelf.scrollLeft = Math.min(maxLeft, Math.max(0, Math.min(shelf.scrollLeft, left), left + width - viewportWidth));
  }, [expandOnFocus, hoverIndex, viewportWidth]);

  // App resets the column to zero when moving vertically. Preserve this shelf's
  // last committed window, rather than remounting its first cards while it fades.
  // Keeping the anchor in a ref avoids a second render on every focused keypress.
  useLayoutEffect(() => {
    if (isRowFocused) {
      parkedAnchor.current = { rowId, items, index: clampedFocusedIndex };
    } else if (parkedAnchor.current.rowId !== rowId || parkedAnchor.current.items !== items) {
      parkedAnchor.current = { rowId, items, index: 0 };
      if (shelfRef.current) shelfRef.current.scrollLeft = 0;
    }
  }, [clampedFocusedIndex, isRowFocused, items, rowId]);

  const { start, end } = useMemo(() => {
    if (!shouldVirtualize) {
      return { start: 0, end: items.length };
    }

    const windowSize = beforeCount + afterCount + 1;
    const maxStart = Math.max(0, items.length - windowSize);
    const rawStart = Math.max(0, anchor - beforeCount);
    const steppedStart = Math.floor(rawStart / windowStep) * windowStep;
    const start = Math.min(maxStart, steppedStart);

    return {
      start,
      end: Math.min(items.length, start + windowSize)
    };
  }, [afterCount, anchor, beforeCount, items.length, shouldVirtualize, windowStep]);

  const visibleItems = shouldVirtualize ? items.slice(start, end) : items;

  if (!shouldVirtualize && !expandOnFocus) {
    return (
      <div ref={shelfRef} className={`${className} ${layout === "landscape" ? "flex gap-10" : "flex gap-5"}`}>
        {visibleItems.map((media, idx) => {
          const isFocused = isRowFocused && focusedIndex === idx;

          return (
            <div key={media.id} className={`focused-card-index-${idx} flex-shrink-0`}>
              <MediaCard
                media={media}
                layout={layout}
                isFocused={isFocused}
                id={isFocused ? "is-focused-card" : undefined}
                onClick={() => onSelectMedia(media)}
              />
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div
      ref={shelfRef}
      className={`${className}${expandOnFocus ? " sali-expanding-shelf" : ""}`}
      data-card-step={expandOnFocus ? cardStep : undefined}
      data-shelf-viewport={expandOnFocus ? viewportWidth : undefined}
      onPointerDown={expandOnFocus ? (event) => {
        if (event.pointerType === "touch") setHoveredCard(null);
      } : undefined}
      onPointerLeave={expandOnFocus ? () => setHoveredCard(null) : undefined}
      onScroll={(event) => {
        if (isRowFocused) return;

        const nextAnchor = expandOnFocus ? expandingGeometry.indexAt(event.currentTarget.scrollLeft) : Math.max(0, Math.floor(event.currentTarget.scrollLeft / cardStep));
        const viewportEnd = expandOnFocus ? Math.min(items.length, expandingGeometry.indexAt(event.currentTarget.scrollLeft + event.currentTarget.clientWidth) + 1) : Math.min(items.length, Math.ceil(
          (event.currentTarget.scrollLeft + event.currentTarget.clientWidth) / cardStep
        ));
        // A horizontal glide can finish after focus has moved to another row.
        // Its remaining scroll events must not replace an already covered window.
        if (nextAnchor >= start && viewportEnd <= end) return;
        if (parkedAnchor.current.index !== nextAnchor) {
          parkedAnchor.current = { rowId, items, index: nextAnchor };
          setScrollRevision((current) => current + 1);
        }
      }}
    >
      <div
        className="relative"
        style={{ width: totalWidth, height: shelfHeight }}
      >
        {visibleItems.map((media, visibleIndex) => {
          const idx = start + visibleIndex;
          const isFocused = isRowFocused && focusedIndex === idx;

          return (
            <div
              key={media.id}
              className={`focused-card-index-${idx} absolute top-0 z-10${expandOnFocus ? " sali-expanding-shelf-slot" : ""}`}
              data-card-left={expandOnFocus ? expandingGeometry.left(idx) : undefined}
              data-card-width={expandOnFocus ? (expandedIndex === idx ? expandingGeometry.expandedWidth : cardWidth) : undefined}
              style={{ left: expandOnFocus ? expandingGeometry.left(idx) : idx * cardStep, width: expandOnFocus && expandedIndex === idx ? expandingGeometry.expandedWidth : cardWidth }}
              onPointerEnter={expandOnFocus ? (event) => {
                if (event.pointerType !== "touch") setHoveredCard({ rowId, items, index: idx, focusedIndex, isRowFocused });
              } : undefined}
              onPointerLeave={expandOnFocus ? () => setHoveredCard((current) => current?.index === idx ? null : current) : undefined}
            >
              <MediaCard
                media={media}
                layout={layout}
                isFocused={isFocused}
                expandOnFocus={expandOnFocus}
                isExpanded={expandedIndex === idx}
                expandedWidth={expandingGeometry.expandedWidth}
                id={isFocused ? "is-focused-card" : undefined}
                onClick={() => onSelectMedia(media)}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const VirtualShelf = memo(VirtualShelfComponent, (prev, next) => {
  const focusedIndexStillRelevant = prev.isRowFocused || next.isRowFocused;

  return (
    prev.rowId === next.rowId &&
    prev.items === next.items &&
    (!(focusedIndexStillRelevant || prev.expandOnFocus || next.expandOnFocus) || prev.focusedIndex === next.focusedIndex) &&
    prev.isRowFocused === next.isRowFocused &&
    prev.className === next.className &&
    prev.threshold === next.threshold &&
    prev.layout === next.layout &&
    prev.expandOnFocus === next.expandOnFocus
  );
});
