# Batch Subtitle Runner

`batch_subtitles.py` processes multiple subtitle jobs from one JSON manifest. It is isolated inside `services/ai-subtitle-local` and does not touch the main React/Vite app.

## Manifest

Create a JSON array under `batch/manifests/`:

```json
[
  {
    "title": "the_wire",
    "season": 5,
    "episode": 1,
    "input": "test_samples/real_episode.en.srt",
    "language": "tr",
    "profile": "crime_slang",
    "title_glossary": "glossaries/title/the_wire.json",
    "polish_model": "qwen3:8b",
    "device": "cuda",
    "source": "ai-local"
  }
]
```

Batch output path:

```text
output/batch/the_wire/s05e01.tr.ai.srt
```

Reports:

```text
batch/reports/the_wire_s05.test.report.json
batch/reports/the_wire_s05.test.report.md
```

## Dry Run

Dry-run checks the manifest, input file, cache state, and library state. It does not run translation or export subtitles.

```powershell
.\.venv\Scripts\python.exe batch_subtitles.py --manifest batch/manifests/the_wire_s05.test.json --dry-run
```

## Cached Batch

Use cache so existing subtitles are restored instantly instead of running the full AI pipeline again.

```powershell
.\.venv\Scripts\python.exe batch_subtitles.py --manifest batch/manifests/the_wire_s05.test.json --cache --export-library
```

For each item, the runner calls `process_subtitle.py` with postprocess, corrections, cache, and a benchmark report. If the final SRT is clean, it exports it to `library/subtitles/`.

## Force

`--force` passes `--force` to `process_subtitle.py`. Cache hits are ignored and the subtitle is regenerated.

```powershell
.\.venv\Scripts\python.exe batch_subtitles.py --manifest batch/manifests/the_wire_s05.test.json --force --export-library
```

## Only Missing

`--only-missing` skips episodes that are already exported in the subtitle library.

```powershell
.\.venv\Scripts\python.exe batch_subtitles.py --manifest batch/manifests/the_wire_s05.test.json --cache --export-library --only-missing
```

## Report Fields

The JSON and Markdown reports include:

- total items
- completed, skipped, failed
- cache hits and misses
- exported count
- total seconds
- per-episode input/output paths
- cue count
- structure errors
- mojibake warnings
- reasoning leaks
- error messages, if any

If one episode fails, the batch keeps going and records the failure in the report.
