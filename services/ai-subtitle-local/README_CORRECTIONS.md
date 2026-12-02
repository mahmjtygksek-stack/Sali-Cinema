# Correction Memory

Correction memory is a deterministic final safety layer for recurring subtitle mistakes. It does not call NLLB, Ollama, or any remote service. It only applies approved human fixes while preserving cue id, timestamp, order, and count.

Priority order:

1. `corrections/title/<title>.json`
2. `corrections/profile/<profile>.json`
3. `corrections/global.json`

## Apply Corrections

```powershell
cd C:\Users\PC\Desktop\sali_cinema_keyboard_fixed_clean\services\ai-subtitle-local
.\.venv\Scripts\python.exe apply_corrections.py --source test_samples/real_episode.en.srt --input output/the_wire_s05e01.first100.v4.ai-tr.srt --output output/the_wire_s05e01.first100.corrected.ai-tr.srt --profile crime_slang --title the_wire
```

The command writes a valid SRT even when no correction matches. If a correction is applied, it logs:

```text
[fix] cue 26: bad_pattern -> preferred_tr
```

## Review Template

Create a TSV template from a review pack:

```powershell
.\.venv\Scripts\python.exe apply_corrections.py --make-template --review output/the_wire_s05e01.first100.review.tsv --output output/the_wire_s05e01.first100.corrections.template.tsv
```

Fill `approved_fix` manually. Use `memory_scope` as one of:

- `title`
- `profile`
- `global`
- `episode`

`episode` rows are intentionally skipped during memory import because no persistent episode memory file exists yet.

Import approved rows:

```powershell
.\.venv\Scripts\python.exe apply_corrections.py --import-template output/the_wire_s05e01.first100.corrections.template.tsv --title the_wire --profile crime_slang
```

Import stores both exact English source corrections and bad Turkish pattern corrections when possible. Existing entries are updated instead of duplicated.

## Pipeline

`process_subtitle.py` applies correction memory by default after deterministic postprocess and before final structure scan:

```text
NLLB translate -> Qwen polish -> QA report -> QA fix -> postprocess -> corrections -> final
```

Disable it only for testing:

```powershell
.\.venv\Scripts\python.exe process_subtitle.py ... --skip-corrections
```
