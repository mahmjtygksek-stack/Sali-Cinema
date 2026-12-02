# Film Serileri Slight Up Alignment Fix

Small parent-layout-only patch.

Changed only `src/App.tsx` home deck translate value for active Film Serileri row:

- `focusedRowIndex === 2`: `-50vh` -> `-54vh`

No changes to:

- Sinematik Evrenler / BrandHubs visual design
- hero
- MediaCard
- command strip
- keyboard navigation
- row order
- card sizes

Purpose: move Film Serileri one small step upward so it sits more neatly before transitioning to Sinematik Evrenler.
