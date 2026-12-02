import React, { memo, useCallback, useLayoutEffect, useMemo, useRef } from "react";
import { Media } from "../types";
import { MediaCard } from "./MediaCard";

interface Props {
  items: Media[];
  columns: number;
  focusedIndex: number;
  onSelectMedia: (media: Media) => void;
}

// Fragments preserve the existing CSS grid, card dimensions and DOM order.
// A focus change now reconciles only the departing and arriving rows.
const GridRow = memo(({ items, focusedIndex, onSelectMedia }: Omit<Props, "columns">) => (
  <>
    {items.map((media, index) => (
      <MediaCard
        key={media.id}
        media={media}
        isFocused={focusedIndex === index}
        id={focusedIndex === index ? "is-focused-card" : undefined}
        onClick={() => onSelectMedia(media)}
      />
    ))}
  </>
));

export function MediaGrid({ items, columns, focusedIndex, onSelectMedia }: Props) {
  const selectRef = useRef(onSelectMedia);
  useLayoutEffect(() => { selectRef.current = onSelectMedia; }, [onSelectMedia]);
  const select = useCallback((media: Media) => selectRef.current(media), []);
  const width = Math.max(1, columns);
  const rows = useMemo(() => {
    const result: Media[][] = [];
    for (let index = 0; index < items.length; index += width) result.push(items.slice(index, index + width));
    return result;
  }, [items, width]);
  return <>{rows.map((row, index) => (
    <GridRow
      key={index}
      items={row}
      focusedIndex={Math.floor(focusedIndex / width) === index ? focusedIndex % width : -1}
      onSelectMedia={select}
    />
  ))}</>;
}
