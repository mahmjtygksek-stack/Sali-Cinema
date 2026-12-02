# Sali AI Subtitle Local - Final Checkpoint

This folder contains the local AI subtitle pipeline only. The main React/Vite app
and player are not integrated here yet.

Checkpoint name:

```text
services/ai-subtitle-local.FINAL-LOCAL-SYSTEM-WORKING
```

## What It Does

- Translates source SRT/VTT subtitles to Turkish with local NLLB.
- Polishes Turkish subtitles with local Ollama/Qwen.
- Runs QA, deterministic postprocess, correction memory, cache, and library export.
- Builds manifests from season folders.
- Runs a whole season from one preset command.

## Shortest Season Command

```powershell
python subtitle_preset.py run the_wire_s05
```

Dry-run without generating anything:

```powershell
python subtitle_preset.py dry-run the_wire_s05
```

Direct config run:

```powershell
python run_subtitle_season.py --config configs/seasons/the_wire_s05.json
```

## Cache

Cache prevents expensive re-generation. If the input subtitle, profile, title,
model options, glossary, and correction memory match an existing cache key, the
final SRT is copied from cache in seconds.

Use force only when you intentionally want to regenerate:

```powershell
python run_subtitle_season.py --config configs/seasons/the_wire_s05.json --force
```

Force ignores cache hits and can trigger a long translation/polish run.

## Library Output

The exported final subtitle is here:

```text
library/subtitles/the_wire/season_05/episode_01/tr.ai.srt
```

Library metadata and quality files live beside it:

```text
library/subtitles/the_wire/season_05/episode_01/metadata.json
library/subtitles/the_wire/season_05/episode_01/quality.json
```

## Health Check

Full safe health check:

```powershell
python health_check.py
```

Smoke check:

```powershell
python health_check.py --smoke
```

Both commands are safe:

- They never pass `--force`.
- They do not start a long pipeline.
- They use preset dry-run/cache checks.
- They fail if the final library subtitle has mojibake, structure errors, or
  reasoning leaks.

Reports are written to:

```text
reports/health_check.latest.json
reports/health_check.latest.md
```

## Not Integrated Yet

This local subtitle system is not wired into the main Sali Cinema player yet.
No changes are made to `server.mjs`, `src/App.tsx`, `DetailView.tsx`, or
`EmbyPlayer.tsx` by this final checkpoint.
