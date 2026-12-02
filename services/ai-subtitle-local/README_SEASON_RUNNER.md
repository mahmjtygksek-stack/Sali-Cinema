# One Command Season Runner

`run_subtitle_season.py` scans a season folder, builds a manifest, validates it, runs the batch pipeline, and writes one run report folder.

It is isolated inside `services/ai-subtitle-local` and does not touch the main React/Vite app.

## Normal Run

```powershell
.\.venv\Scripts\python.exe run_subtitle_season.py --input-dir input_subtitles/the_wire_s05 --title the_wire --season 5 --profile crime_slang --language tr --title-glossary glossaries/title/the_wire.json --polish-model qwen3:8b --device cuda --cache --export-library
```

Each run creates a new folder:

```text
runs/the_wire_s05_YYYYMMDD_HHMMSS/
```

Inside it:

```text
manifest.json
manifest.report.json
batch.report.json
batch.report.md
season.summary.json
season.summary.md
```

## Dry Run

Dry-run scans and validates the folder, then checks cache/library state without producing subtitles.

```powershell
.\.venv\Scripts\python.exe run_subtitle_season.py --input-dir input_subtitles/the_wire_s05 --title the_wire --season 5 --dry-run
```

## Cache

`--cache` lets the runner restore already generated subtitles instantly. If a compatible cached subtitle exists, the full AI pipeline is skipped.

## Only Missing

`--only-missing` skips episodes that already exist in `library/subtitles/`.

```powershell
.\.venv\Scripts\python.exe run_subtitle_season.py --input-dir input_subtitles/the_wire_s05 --title the_wire --season 5 --only-missing --cache --export-library
```

## Force

`--force` is for deliberate regeneration. It can bypass cache and may run the expensive AI pipeline.

```powershell
.\.venv\Scripts\python.exe run_subtitle_season.py --input-dir input_subtitles/the_wire_s05 --title the_wire --season 5 --force --export-library
```

## Summary

`season.summary.json` includes:

- total items
- completed, skipped, failed
- cache hits and misses
- exported count
- total cue count
- structure errors
- mojibake warnings
- reasoning leaks
- run paths

`season.summary.md` gives the same information in a readable table.
