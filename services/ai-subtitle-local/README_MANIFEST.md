# Manifest Builder

`manifest_builder.py` scans a folder of `.srt` files and creates a JSON manifest for `batch_subtitles.py`.

This tool is isolated inside `services/ai-subtitle-local`. It does not touch the main React/Vite app.

## Supported Names

The episode number can be detected from names like:

```text
The.Wire.S05E01.en.srt
The.Wire.5x01.en.srt
the_wire_s05e01.en.srt
S05E01.en.srt
episode_01.en.srt
e01.en.srt
01.en.srt
```

If only `01.en.srt` is used, pass `--season` so the season can be assigned.

## Dry Run

Dry-run scans the folder and writes a report, but it does not create a manifest.

```powershell
.\.venv\Scripts\python.exe manifest_builder.py --input-dir input_subtitles/the_wire_s05 --title the_wire --season 5 --profile crime_slang --language tr --title-glossary glossaries/title/the_wire.json --polish-model qwen3:8b --device cuda --dry-run
```

## Build Manifest

```powershell
.\.venv\Scripts\python.exe manifest_builder.py --input-dir input_subtitles/the_wire_s05 --title the_wire --season 5 --profile crime_slang --language tr --title-glossary glossaries/title/the_wire.json --polish-model qwen3:8b --device cuda --output batch/manifests/the_wire_s05.auto.json
```

The report is written to:

```text
batch/reports/the_wire_s05.manifest-build.report.json
batch/reports/the_wire_s05.manifest-build.report.md
```

## Validate Manifest

```powershell
.\.venv\Scripts\python.exe manifest_builder.py --manifest batch/manifests/the_wire_s05.auto.json --validate
```

Validation checks:

- manifest JSON can be read
- required fields exist
- input files exist
- `title_glossary` exists when provided
- duplicate episodes are reported

## Expected Episodes

Use `--expected-episodes` to report missing episode numbers.

```powershell
.\.venv\Scripts\python.exe manifest_builder.py --input-dir input_subtitles/the_wire_s05 --title the_wire --season 5 --expected-episodes 10 --dry-run
```

## Run Batch From Auto Manifest

```powershell
.\.venv\Scripts\python.exe batch_subtitles.py --manifest batch/manifests/the_wire_s05.auto.json --cache --export-library
```

If the subtitle is already in cache, batch should finish quickly and export the clean SRT to `library/subtitles/`.
