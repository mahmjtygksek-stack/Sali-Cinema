# Subtitle Presets

Presets keep long season commands in JSON files so you can run a whole season with one short command.

This system is isolated inside `services/ai-subtitle-local` and does not touch the main React/Vite app.

## Title Config

Title configs live in `configs/titles/`.

Example:

```json
{
  "title": "the_wire",
  "display_name": "The Wire",
  "default_profile": "crime_slang",
  "default_language": "tr",
  "title_glossary": "glossaries/title/the_wire.json",
  "polish_model": "qwen3:8b",
  "device": "cuda",
  "source": "ai-local"
}
```

## Season Config

Season configs live in `configs/seasons/`.

Example:

```json
{
  "preset_id": "the_wire_s05",
  "title_config": "configs/titles/the_wire.json",
  "season": 5,
  "input_dir": "input_subtitles/the_wire_s05",
  "expected_episodes": null,
  "cache": true,
  "export_library": true,
  "only_missing": false,
  "force": false
}
```

## Preset Commands

```powershell
.\.venv\Scripts\python.exe subtitle_preset.py list
.\.venv\Scripts\python.exe subtitle_preset.py info the_wire_s05
.\.venv\Scripts\python.exe subtitle_preset.py validate the_wire_s05
.\.venv\Scripts\python.exe subtitle_preset.py dry-run the_wire_s05
.\.venv\Scripts\python.exe subtitle_preset.py run the_wire_s05
```

## Direct Season Runner Config

You can also call the season runner directly:

```powershell
.\.venv\Scripts\python.exe run_subtitle_season.py --config configs/seasons/the_wire_s05.json
```

Override examples:

```powershell
.\.venv\Scripts\python.exe run_subtitle_season.py --config configs/seasons/the_wire_s05.json --dry-run
.\.venv\Scripts\python.exe run_subtitle_season.py --config configs/seasons/the_wire_s05.json --only-missing
.\.venv\Scripts\python.exe run_subtitle_season.py --config configs/seasons/the_wire_s05.json --no-cache
```

## Force Warning

`force` should stay `false` unless you really want to regenerate subtitles. It may bypass cache and run the expensive AI pipeline again.
