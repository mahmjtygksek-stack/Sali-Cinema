# Safe Correction Authoring

This tool lets you add correction-memory entries without editing TSV/Excel files.
All reads accept UTF-8-SIG / UTF-8. All writes use UTF-8.

It only changes files under `corrections/`. It does not edit the main app, player,
or any SRT unless you explicitly run the separate pipeline.

## 1. Create a cue fix file

```powershell
.\.venv\Scripts\python.exe add_correction.py --make-fix-file --cue-id 26 --source test_samples/real_episode.en.srt --raw output/real_episode.first100.raw-tr.srt --final output/the_wire_s05e01.first100.v9.ai-tr.srt --out output/fix_cue_26.txt
```

Open `output/fix_cue_26.txt` in a UTF-8 safe editor and edit only the
`approved_fix` block:

```text
approved_fix:
<<<
Your approved Turkish subtitle here.
>>>
```

Keep the `<<<` and `>>>` markers.

## 2. Import one fix file

```powershell
.\.venv\Scripts\python.exe add_correction.py --import-fix-file output/fix_cue_26.txt --title the_wire --profile crime_slang --scope title
```

Scopes:

- `title`: writes `corrections/title/<title>.json`
- `profile`: writes `corrections/profile/<profile>.json`
- `global`: writes `corrections/global.json`

Priority in the pipeline remains:

```text
title > profile > global
```

## 3. Import JSON corrections

```json
[
  {
    "cue_id": 26,
    "approved_fix": "Yanlış. Bağlayın.",
    "scope": "title"
  }
]
```

If the JSON only has `cue_id` and `approved_fix`, pass `--source` and `--final`
so the tool can find the English source and current final text:

```powershell
.\.venv\Scripts\python.exe add_correction.py --import-json output/manual_corrections.json --source test_samples/real_episode.en.srt --final output/the_wire_s05e01.first100.v9.ai-tr.srt --title the_wire --profile crime_slang
```

You can also include `source_en` and `current_final` in each JSON item.

## Mojibake guard

On import, the tool runs the existing mojibake guard and writes correction memory
with `ensure_ascii=False`. If duplicate source or bad-pattern entries already
exist, they are updated instead of duplicated.
