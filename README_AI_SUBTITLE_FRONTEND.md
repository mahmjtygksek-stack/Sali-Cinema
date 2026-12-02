# AI Subtitle Frontend

This is a passive frontend availability layer for the local AI subtitle library.

- `src/services/aiSubtitles.ts` owns title slug normalization, safe SRT URL validation, and availability fetching.
- `src/components/AiSubtitleAvailabilityBadge.tsx` only displays a small badge when the backend says a clean AI Turkish subtitle is ready.
- This is not player integration.
- `EmbyPlayer.tsx` is not touched by this flow.
- AI subtitles do not replace official or human subtitles.
- The `SRT test` link is only a manual backend file test and opens in a new tab.
- Future player integration can reuse `src/services/aiSubtitles.ts` without moving fetch logic back into UI components.
