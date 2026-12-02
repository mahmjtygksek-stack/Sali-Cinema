import React from "react";
import { Check } from "lucide-react";
import { SERIES_FILTERS, type SeriesFilter, type SeriesProgress, seriesProgressLabel } from "../services/seriesProgress";
import "./SeriesFilters.css";

export function SeriesFilters({ value, counts, onChange }: {
  value: SeriesFilter; counts: Record<SeriesFilter, number>; onChange: (value: SeriesFilter) => void;
}) {
  return <div className="series-filters" role="group" aria-label="Film serilerini filtrele" data-series-filters="true"
    onKeyDown={event => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      const buttons = Array.from((event.currentTarget as HTMLDivElement).querySelectorAll<HTMLButtonElement>("button"));
      const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
      const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1
        : (current + (event.key === "ArrowRight" ? 1 : -1) + buttons.length) % buttons.length;
      buttons[next]?.focus();
      onChange(SERIES_FILTERS[next].id);
    }}>
    {SERIES_FILTERS.map(filter => <button key={filter.id} type="button" aria-pressed={value === filter.id}
      onClick={() => onChange(filter.id)}>
      {filter.id === "completed" && <Check size={14} aria-hidden="true" />}
      <span>{filter.label}</span><small>{counts[filter.id]}</small>
    </button>)}
  </div>;
}

export function SeriesProgressBadge({ progress }: { progress?: SeriesProgress }) {
  if (!progress?.total) return null;
  return <span className={`series-progress-badge${progress.completed ? " is-complete" : ""}`}>
    {progress.completed && <Check size={13} aria-hidden="true" />}
    {seriesProgressLabel(progress)}
  </span>;
}
