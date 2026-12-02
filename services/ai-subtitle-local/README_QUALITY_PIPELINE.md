# Quality Pipeline

This is a modular, optional subtitle quality layer. It does not replace the old
NLLB/Qwen/QA pipeline. The old pipeline remains the fallback.

## What It Adds

- Style bible loading from `configs/style_bibles/`
- Source analysis
- Segment grouping with context windows
- Draft stage using the existing raw Turkish output
- Natural Turkish adaptation rewrite
- Optional comedy/punchline rewrite
- Consistency memory snapshot
- QA report
- Risk scoring
- Human review pack for only risky lines
- Targeted QA fix
- Readability/final export

## Existing Pipeline Safety

The normal command still works without the new layer:

```powershell
python process_subtitle.py --input test_samples/sample.en.srt --output output/sample.final.ai-tr.srt
```

The quality layer only runs when requested:

```powershell
python process_subtitle.py --input input_subtitles/key_and_peele_s03/Key.and.Peele.S03E03.en.srt --output output/key_and_peele.s03e03.quality.ai-tr.srt --profile comedy --title key_and_peele --quality-pipeline --resume
```

If the quality layer fails or produces invalid structure, the previous safe
candidate is preserved.

## Direct Quality CLI

```powershell
python quality_pipeline.py --source test_samples/sample.en.srt --raw output/sample.raw-tr.srt --candidate output/sample.corrected.srt --output output/sample.quality.ai-tr.srt --profile comedy --title key_and_peele --resume
```

## Artifacts

The pipeline writes:

- `work/context/{title}/season_xx/episode_xx/source_analysis.json`
- `work/context/{title}/season_xx/episode_xx/segment_groups.json`
- `work/stages/{title}/season_xx/episode_xx/*.srt`
- `work/stages/{title}/season_xx/episode_xx/*.json`
- `work/qa/{title}/season_xx/episode_xx/qa_report.json`
- `work/qa/{title}/season_xx/episode_xx/risky_lines.json`
- `review/{title}/season_xx/episode_xx/human_review.md`
- `review/{title}/season_xx/episode_xx/human_review.json`

## Key & Peele

The Key & Peele style bible lives at:

```text
configs/style_bibles/key_and_peele.json
```

It contains comedy-specific rules and recurring sketch/name rules. It guides the
model but does not copy reference subtitles.
