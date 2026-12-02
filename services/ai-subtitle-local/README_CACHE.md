# Sali AI Subtitle Cache

AI subtitle generation can take a long time. The cache stores a clean final SRT for the same:

- input subtitle file hash
- profile
- title
- polish model
- NLLB model/language options
- title glossary hash
- correction memory hash
- postprocess on/off
- corrections on/off

If all of those match, `process_subtitle.py --cache` restores `final.srt` from `cache/subtitles/<cache_key>/` instead of running NLLB, Ollama, QA, postprocess, and corrections again.

## Cache Entry

Each entry contains:

```text
cache/subtitles/<cache_key>/
  final.srt
  metadata.json
  benchmark.json   optional
```

`metadata.json` stores the source hash, profile, title, input filename, output filename, model info, title glossary hash, correction memory hash, created time, cue count, status, and final file hash.

## Import Existing Clean Final

```powershell
cd C:\Users\PC\Desktop\sali_cinema_keyboard_fixed_clean\services\ai-subtitle-local

.\.venv\Scripts\python.exe process_subtitle.py `
  --input test_samples/real_episode.en.srt `
  --output output/the_wire_s05e01.full.v2.clean3.ai-tr.srt `
  --profile crime_slang `
  --title the_wire `
  --title-glossary glossaries/title/the_wire.json `
  --polish-model qwen3:8b `
  --postprocess `
  --corrections `
  --cache-save `
  --cache-accept-final output/the_wire_s05e01.full.v2.clean3.ai-tr.srt `
  --benchmark-report output/the_wire_s05e01.full.v2.clean3.cache-import.benchmark.json
```

This command does not run the long AI pipeline. It validates the existing final SRT, blocks mojibake/structure errors, and writes it into cache.

## Cache Hit Test

```powershell
.\.venv\Scripts\python.exe process_subtitle.py `
  --input test_samples/real_episode.en.srt `
  --output output/the_wire_s05e01.full.cache-test.ai-tr.srt `
  --device cuda `
  --polish-model qwen3:8b `
  --profile crime_slang `
  --title-glossary glossaries/title/the_wire.json `
  --title the_wire `
  --postprocess `
  --corrections `
  --cache `
  --benchmark-report output/the_wire_s05e01.full.cache-test.benchmark.json
```

Expected:

- finishes in seconds
- `cache_hit: true` in benchmark
- output SRT is byte-identical to the cached clean final

## Force Regenerate

Use `--force` with `--cache` to ignore a cache hit, regenerate, and update the cache after success.

```powershell
.\.venv\Scripts\python.exe process_subtitle.py ... --cache --force
```

## Disable Cache

```powershell
.\.venv\Scripts\python.exe process_subtitle.py ... --no-cache
```

## List And Inspect

```powershell
.\.venv\Scripts\python.exe process_subtitle.py --cache-list
.\.venv\Scripts\python.exe process_subtitle.py --cache-info CACHE_KEY
```

Or use the helper:

```powershell
.\.venv\Scripts\python.exe cache_subtitle.py --list
.\.venv\Scripts\python.exe cache_subtitle.py --info CACHE_KEY
.\.venv\Scripts\python.exe cache_subtitle.py --clear-stale
```

## Safety

Cache save is blocked if:

- final SRT cue count differs from input
- cue ids or timestamps changed
- mojibake is detected
- final file is missing or unreadable
- cache metadata is missing or mismatched

The main React/Vite app is not involved.
