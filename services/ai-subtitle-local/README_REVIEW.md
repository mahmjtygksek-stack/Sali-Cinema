# Sali AI Subtitle Review Pack

This tool stays inside the local subtitle lab. It does not touch the React/Vite app, `server.mjs`, `DetailView`, or the player.

`review_subtitle.py` creates a review pack for QA-flagged subtitle cues:

- standalone HTML review page
- JSON review report
- TSV spreadsheet-friendly export

It does not edit SRT files.

## Inputs

Required:

- source English SRT/VTT
- final Turkish SRT
- QA report JSON or benchmark JSON

Raw Turkish can be passed manually. If the passed raw path does not exist, the tool tries to find the pipeline intermediate from the benchmark input and `max_cues` values.

If a benchmark JSON has no `issues` list, use `--benchmark`. The tool will build a deterministic review pack from the final SRT and benchmark metadata:

- long subtitle lines
- cues with more than 2 lines
- common untranslated English commands
- known awkward literal Turkish patterns
- reasoning/thinking leaks
- mojibake scan warnings
- correction-memory applied cues

You can still pass a detailed QA report explicitly with `--qa-report`.

## Command

```powershell
cd C:\Users\PC\Desktop\sali_cinema_keyboard_fixed_clean\services\ai-subtitle-local

.\.venv\Scripts\python.exe review_subtitle.py `
  --source test_samples/real_episode.en.srt `
  --raw output/the_wire_s05e01.first100.v4.raw-tr.srt `
  --final output/the_wire_s05e01.first100.v4.ai-tr.srt `
  --qa output/the_wire_s05e01.first100.v4.benchmark.json `
  --output-html output/the_wire_s05e01.first100.review.html `
  --output-json output/the_wire_s05e01.first100.review.json `
  --output-tsv output/the_wire_s05e01.first100.review.tsv
```

## Full Episode Benchmark Review

```powershell
cd C:\Users\PC\Desktop\sali_cinema_keyboard_fixed_clean\services\ai-subtitle-local

.\.venv\Scripts\python.exe review_subtitle.py `
  --source test_samples/real_episode.en.srt `
  --final output/the_wire_s05e01.full.v1.ai-tr.srt `
  --benchmark output/the_wire_s05e01.full.v1.benchmark.json `
  --out-prefix output/the_wire_s05e01.full.v1.review
```

This produces:

- `output/the_wire_s05e01.full.v1.review.html`
- `output/the_wire_s05e01.full.v1.review.json`
- `output/the_wire_s05e01.full.v1.review.tsv`

If auto-detection is not enough:

```powershell
.\.venv\Scripts\python.exe review_subtitle.py `
  --source test_samples/real_episode.en.srt `
  --raw output/real_episode.first100.raw-tr.srt `
  --final output/the_wire_s05e01.first100.v4.ai-tr.srt `
  --qa-report output/real_episode.first100.qa.json `
  --output-html output/the_wire_s05e01.first100.review.html `
  --output-json output/the_wire_s05e01.first100.review.json `
  --output-tsv output/the_wire_s05e01.first100.review.tsv
```

## HTML Contents

Each flagged cue shows:

- cue id
- timestamp
- issue type
- severity
- English source
- raw Turkish
- final Turkish
- suggested fix
- notes field
- empty decision field for future accept/reject workflows

The HTML is a single local file with no external dependency. It includes issue type and severity filters.
It also includes a section filter:

- Critical
- Warning
- Too long
- Already corrected
- Needs human review

Each row includes copy buttons for cue id, final Turkish, and source English.

## Summary Fields

The review summary includes:

- total cues
- flagged cues
- total issues
- critical issues
- warnings
- too long count
- untranslated count
- meaning drift count
- unnatural Turkish count
