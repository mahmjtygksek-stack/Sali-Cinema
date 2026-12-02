# Sali AI Subtitle Pipeline

This runner keeps the subtitle lab isolated from the main Sali Cinema app.
It does not touch React/Vite, `server.mjs`, `DetailView`, or the player.

Pipeline order:

1. Read source SRT/VTT.
2. Translate with NLLB CTranslate2.
3. Polish Turkish with Ollama/Qwen profile rules.
4. Generate QA report.
5. Run QA fix mode.
6. Run deterministic postprocess cleanup.
7. Apply deterministic correction memory.
8. Optionally save/read final SRT through local subtitle cache.
9. Write final AI Turkish SRT.
10. Validate cue count, cue ids, and timestamps.
11. Keep intermediate files in `output/` by default.

## Command

```powershell
cd C:\Users\PC\Desktop\sali_cinema_keyboard_fixed_clean\services\ai-subtitle-local

.\.venv\Scripts\python.exe process_subtitle.py `
  --input test_samples/the_wire_slang.en.srt `
  --output output/the_wire_slang.final.ai-tr.srt `
  --source-lang eng_Latn `
  --target-lang tur_Latn `
  --translation-model OpenNMT/nllb-200-3.3B-ct2-int8 `
  --device cuda `
  --polish-model qwen3:8b `
  --profile crime_slang `
  --title the_wire `
  --title-glossary glossaries/title/the_wire.json
```

Expected intermediate files for `the_wire_slang.en.srt`:

```text
output/the_wire_slang.raw-tr.srt
output/the_wire_slang.polished.srt
output/the_wire_slang.qa.json
output/the_wire_slang.qa-fixed.json
output/the_wire_slang.qa-fixed.srt
output/the_wire_slang.postprocessed.srt
output/the_wire_slang.corrected.srt
output/the_wire_slang.final.ai-tr.srt
```

## Deterministic Postprocess

The final cleanup layer does not call Qwen/Ollama. It is a fast safety pass for exact, low-risk subtitle fixes:

- common English command cleanup such as `Nah. Nah.` -> `Yok, yok.`
- `Roger that`, `Copy that`, `Ten-hut`, `Stand by` cleanup
- known literal Turkish cleanup such as `beni ikiye böl`, `sessiz kalmak işi`, `suç ustası`
- two-line subtitle wrapping with a 42 character line target
- final scan for reasoning leaks, command leaks, three-line cues, and long lines

Standalone command:

```powershell
.\.venv\Scripts\python.exe postprocess_subtitle.py `
  --input output/the_wire_s05e01.first100.v2.ai-tr.srt `
  --output output/the_wire_s05e01.first100.v2.clean.ai-tr.srt `
  --profile crime_slang
```

## Correction Memory

Correction memory runs after postprocess and before the final structure scan. It applies approved human fixes and recurring mistake patterns without calling NLLB, Ollama, or any network service.

Priority:

```text
title > profile > global
```

Standalone command:

```powershell
.\.venv\Scripts\python.exe apply_corrections.py `
  --source output/real_episode.first100.source.srt `
  --input output/the_wire_s05e01.first100.v4.ai-tr.srt `
  --output output/the_wire_s05e01.first100.corrected.ai-tr.srt `
  --profile crime_slang `
  --title the_wire
```

## Subtitle Cache

Use cache when the same input/profile/title/model/correction memory should not be regenerated:

```powershell
.\.venv\Scripts\python.exe process_subtitle.py `
  --input test_samples/real_episode.en.srt `
  --output output/the_wire_s05e01.full.cache-test.ai-tr.srt `
  --device cuda `
  --polish-model qwen3:8b `
  --profile crime_slang `
  --title the_wire `
  --title-glossary glossaries/title/the_wire.json `
  --postprocess `
  --corrections `
  --cache `
  --benchmark-report output/the_wire_s05e01.full.cache-test.benchmark.json
```

Import an existing clean final without running the long pipeline:

```powershell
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

See `README_CACHE.md` for cache key and safety details.

## Default Profile Test

```powershell
.\.venv\Scripts\python.exe process_subtitle.py `
  --input test_samples/sample.en.srt `
  --output output/sample.final.ai-tr.srt `
  --device cuda `
  --polish-model qwen3:8b `
  --profile default
```

The default profile should stay natural and should not inject crime slang.

## Fallbacks

- If CUDA cannot start, `nllb_translator.py` falls back to CPU and logs a warning.
- If NLLB cannot start at all, the pipeline stops with a clean error.
- If Ollama is closed or the polish step fails, raw NLLB Turkish is copied into the polished stage and the pipeline continues.
- If QA report or QA fix fails, the polished candidate is kept as final.
- If the final candidate has structure errors or reasoning leak, the runner falls back to raw NLLB Turkish.
- If no safe valid SRT candidate is available, final output is blocked instead of writing a broken SRT.

## Useful Flags

```text
--skip-polish             Use raw NLLB Turkish without Ollama polish.
--skip-qa                 Skip QA report/fix.
--skip-postprocess        Skip deterministic final cleanup.
--skip-corrections        Skip deterministic correction memory.
--no-keep-intermediate    Delete intermediate files after final output is written.
--device cpu              Force CPU translation.
--profile crime_slang     Use a specific subtitle profile.
--title the_wire          Use title-specific correction memory.
--title-glossary PATH     Merge a title-specific glossary.
--cache                   Use local final-SRT cache.
--cache-save              Save successful final output into cache.
--cache-accept-final PATH Import an existing clean final into cache.
--cache-list              List cache entries.
--cache-info CACHE_KEY    Print cache metadata.
```

## Clean Log Shape

```text
[step] translate
[ok] raw translation wrote: ...
[step] polish
[ok] polished wrote: ...
[step] qa report
[ok] issues found: ...
[step] qa fix
[ok] fixed cues: ...
[step] postprocess
[ok] postprocess changed cues: ...
[step] corrections
[ok] corrections applied: ...
[final] wrote: ...
[ok] structure errors: 0
```
