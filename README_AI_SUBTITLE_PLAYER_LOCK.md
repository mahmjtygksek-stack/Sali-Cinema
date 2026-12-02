# AI Subtitle Player Lock

Checkpoint: `AI-SUBTITLE-PLAYER-MANUAL-FALLBACK-WORKING`

## Scope

This document locks the current AI subtitle player integration state. No new player behavior is introduced here.

The AI subtitle player integration is feature-flagged:

```powershell
$env:VITE_ENABLE_AI_SUBTITLE_PLAYER="1"
```

When the flag is not set to `1`, the previous player behavior is preserved.

## Runtime Behavior

- AI subtitles are exposed to the player only when `VITE_ENABLE_AI_SUBTITLE_PLAYER=1`.
- AI subtitles are manual-only.
- AI subtitles are not selected automatically.
- AI subtitles do not replace official, human, source, or embedded subtitle options.
- AI subtitles stay in fallback priority.
- In the player subtitle menu, the option appears under the AI fallback section.
- Runtime verification confirmed that selecting `AI Türkçe Altyazı` displays subtitles on screen.
- Runtime verification confirmed that Turkish characters render correctly.
- Runtime verification confirmed that the player does not crash.

## Backend Contract

The player uses the read-only VTT endpoint:

```text
/api/ai-subtitles/vtt?title=...&season=...&episode=...&language=tr
```

The backend SRT/VTT files are served read-only from the prepared AI subtitle library.

The player does not trigger:

- AI subtitle generation
- cache generation
- force regeneration
- subtitle pipeline execution

## Priority Lock

AI subtitle candidates must remain fallback candidates:

- `source_priority`: `fallback`
- `is_ai`: `true`
- `is_official`: `false`
- `is_human`: `false`

Official, human, source, and embedded subtitles must stay ahead of AI fallback subtitles.

## Verified State

- Backend VTT endpoint works.
- VTT response is valid `WEBVTT`.
- `AI Türkçe Altyazı` appears in the player menu under AI fallback when the feature flag is enabled.
- AI fallback does not appear ahead of source/official subtitle options.
- AI fallback is not auto-selected.
- User selection loads the VTT subtitle.
- Subtitles appear on screen after user selection.
- Turkish characters are intact.
- Player remains stable.

