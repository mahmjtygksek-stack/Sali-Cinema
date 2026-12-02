# Subtitle Pipeline Benchmark

This benchmark stays inside `services/ai-subtitle-local/`.
It does not touch the React/Vite app, `server.mjs`, or the player.

## What It Measures

- input cue count
- output cue count
- translate seconds
- polish seconds
- QA report seconds
- QA fix seconds
- total seconds
- average cues per second
- QA issues found
- fixed cues
- kept raw cues
- structure errors
- reasoning leaks
- too-long subtitle issues
- 3-line subtitle issues

## Real Episode Setup

Put a real long episode subtitle here:

```text
services/ai-subtitle-local/test_samples/real_episode.en.srt
```

If `test_samples/real_episode.en.srt` does not exist yet, use `sample.en.srt` or `the_wire_slang.en.srt` for a smoke test.

## Full Long Benchmark

```powershell
cd C:\Users\PC\Desktop\sali_cinema_keyboard_fixed_clean\services\ai-subtitle-local

.\.venv\Scripts\python.exe process_subtitle.py `
  --input test_samples/real_episode.en.srt `
  --output output/real_episode.final.ai-tr.srt `
  --source-lang eng_Latn `
  --target-lang tur_Latn `
  --translation-model OpenNMT/nllb-200-3.3B-ct2-int8 `
  --device cuda `
  --polish-model qwen3:8b `
  --profile crime_slang `
  --resume `
  --batch-size 20 `
  --benchmark-report output/real_episode.benchmark.json
```

## First 100 Cues

```powershell
.\.venv\Scripts\python.exe process_subtitle.py `
  --input test_samples/real_episode.en.srt `
  --output output/real_episode.first100.final.ai-tr.srt `
  --device cuda `
  --polish-model qwen3:8b `
  --profile crime_slang `
  --max-cues 100 `
  --resume `
  --batch-size 20 `
  --benchmark-report output/real_episode.first100.benchmark.json
```

## Benchmark Wrapper

`benchmark_subtitle.py` calls the same safe pipeline. If `--benchmark-report` is omitted, it creates one next to the final output.

```powershell
.\.venv\Scripts\python.exe benchmark_subtitle.py `
  --input test_samples/sample.en.srt `
  --output output/sample.benchmark.final.ai-tr.srt `
  --device cuda `
  --polish-model qwen3:8b `
  --profile default `
  --max-cues 10 `
  --resume `
  --batch-size 20
```

## Resume And Force

Use `--resume` for long files. It reuses only valid intermediates:

```text
*.raw-tr.srt
*.polished.srt
*.qa.json
*.qa-fixed.json
*.qa-fixed.srt
```

Resume will ignore an intermediate if:

- cue count changed
- cue id order changed
- timestamps changed
- file cannot be read
- report JSON is invalid
- the intermediate is older than the file it depends on

Final output is protected. If the final `.srt` already exists, the runner stops unless `--force` is used.

Use `--force` when you want to regenerate everything:

```powershell
.\.venv\Scripts\python.exe process_subtitle.py `
  --input test_samples/sample.en.srt `
  --output output/sample.benchmark.final.ai-tr.srt `
  --device cuda `
  --polish-model qwen3:8b `
  --profile default `
  --resume `
  --force `
  --benchmark-report output/sample.benchmark.json
```

## Custom Intermediate Directory

```powershell
.\.venv\Scripts\python.exe process_subtitle.py `
  --input test_samples/real_episode.en.srt `
  --output output/real_episode.final.ai-tr.srt `
  --intermediate-dir output/real_episode_work `
  --resume `
  --benchmark-report output/real_episode.benchmark.json
```

## Benchmark JSON Shape

```json
{
  "input": "test_samples/real_episode.en.srt",
  "output": "output/real_episode.final.ai-tr.srt",
  "cue_count": 1000,
  "translate_seconds": 0,
  "polish_seconds": 0,
  "qa_report_seconds": 0,
  "qa_fix_seconds": 0,
  "total_seconds": 0,
  "average_cues_per_second": 0,
  "qa_issues_found": 0,
  "fixed_cues": 0,
  "structure_errors": [],
  "reasoning_leaks": 0,
  "too_long_lines": 0,
  "status": "ok"
}
```

## Safety Rules

- Final cue count must match the processed source cue count.
- Cue ids must stay unchanged.
- Timestamps must stay unchanged.
- Final output is blocked if a reasoning/thinking leak remains.
- Broken intermediates are not reused.
- Successful intermediates are preserved if a later stage fails.
