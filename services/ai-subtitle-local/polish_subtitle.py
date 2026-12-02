from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys
from typing import Iterable

from ollama_polisher import OllamaBadResponse, OllamaConfig, OllamaPolisher, OllamaUnavailable
from profile_loader import build_profile_context
from subtitle_io import clone_with_text, read_subtitle, validate_structure, wrap_like_subtitle, write_srt


def _batched(values: list[int], size: int) -> Iterable[list[int]]:
    for offset in range(0, len(values), size):
        yield values[offset : offset + size]


def _same_source_shape(raw_count: int, source_count: int) -> list[str]:
    if raw_count == source_count:
        return []
    return [f"source/raw cue count mismatch: source={source_count}, raw={raw_count}"]


def polish_subtitle(
    input_path: Path,
    source_path: Path,
    output_path: Path,
    model: str,
    glossary_path: str | None,
    profile_name: str,
    title_glossary_path: str | None,
    batch_size: int,
    ollama_url: str,
) -> int:
    raw_cues = read_subtitle(input_path)
    source_cues = read_subtitle(source_path)
    shape_errors = _same_source_shape(len(raw_cues), len(source_cues))
    if shape_errors:
        for error in shape_errors:
            print(f"[error] {error}", file=sys.stderr)
        return 2

    profile_context = build_profile_context(
        profile_name=profile_name,
        legacy_glossary_path=glossary_path,
        title_glossary_path=title_glossary_path,
    )
    polisher = OllamaPolisher(OllamaConfig(model=model, url=ollama_url))

    polished_cues = list(raw_cues)
    kept_raw = 0
    failed_batches = 0
    polished_batches = 0

    def make_batch(positions: list[int]) -> list[dict]:
        return [
            {
                "id": raw_cues[pos].index,
                "timestamp": f"{raw_cues[pos].start} --> {raw_cues[pos].end}",
                "prev_source_en": source_cues[pos - 1].text if pos > 0 else "",
                "source_en": source_cues[pos].text,
                "next_source_en": source_cues[pos + 1].text if pos + 1 < len(source_cues) else "",
                "prev_raw_tr": raw_cues[pos - 1].text if pos > 0 else "",
                "raw_tr": raw_cues[pos].text,
                "next_raw_tr": raw_cues[pos + 1].text if pos + 1 < len(raw_cues) else "",
            }
            for pos in positions
        ]

    def polish_positions(positions: list[int]) -> tuple[int, int, int]:
        batch = make_batch(positions)
        try:
            polished_by_id = polisher.polish_batch(batch, profile_context.glossary, profile_context.profile)
        except OllamaUnavailable as exc:
            print(
                f"[warn] batch kept raw ({positions[0] + 1}-{positions[-1] + 1}): {exc}",
                file=sys.stderr,
            )
            return (len(positions), 1, 0)
        except (OllamaBadResponse, json.JSONDecodeError, ValueError) as exc:
            if len(positions) > 1:
                midpoint = max(1, len(positions) // 2)
                print(
                    f"[warn] batch retry smaller ({positions[0] + 1}-{positions[-1] + 1}): {exc}",
                    file=sys.stderr,
                )
                left = polish_positions(positions[:midpoint])
                right = polish_positions(positions[midpoint:])
                return (left[0] + right[0], left[1] + right[1], left[2] + right[2])
            print(f"[warn] cue {raw_cues[positions[0]].index} kept raw: {exc}", file=sys.stderr)
            return (len(positions), 1, 0)

        batch_kept_raw = 0
        for pos in positions:
            cue = raw_cues[pos]
            text = polished_by_id.get(cue.index)
            if not text:
                batch_kept_raw += 1
                print(f"[warn] cue {cue.index} kept raw: missing/empty LLM output", file=sys.stderr)
                continue
            polished_cues[pos] = clone_with_text(cue, wrap_like_subtitle(text, cue.text))
        return (batch_kept_raw, 0, 1)

    for positions in _batched(list(range(len(raw_cues))), batch_size):
        batch_kept, batch_failed, batch_polished = polish_positions(list(positions))
        kept_raw += batch_kept
        failed_batches += batch_failed
        polished_batches += batch_polished

    structure_errors = validate_structure(raw_cues, polished_cues)
    if structure_errors:
        for error in structure_errors:
            print(f"[error] {error}", file=sys.stderr)
        return 3

    write_srt(output_path, polished_cues)
    print(f"[ok] wrote {output_path}")
    print(f"[ok] cues: {len(polished_cues)}")
    print("[ok] structure errors: 0")
    print(f"[ok] profile: {profile_context.profile.name}")
    print(f"[ok] polished batches: {polished_batches}")
    if kept_raw or failed_batches:
        print(f"[warn] kept raw cues: {kept_raw}, failed batches: {failed_batches}")
    else:
        print("[ok] kept raw cues: 0")
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Polish raw Turkish SRT subtitles with local Ollama/Qwen.")
    parser.add_argument("--input", required=True, help="Raw Turkish SRT/VTT path.")
    parser.add_argument("--source", required=True, help="Source English SRT/VTT path for context.")
    parser.add_argument("--output", required=True, help="Polished Turkish SRT output path.")
    parser.add_argument("--model", default="qwen3:8b", help="Ollama model name.")
    parser.add_argument("--profile", default="default", help="Subtitle style profile name.")
    parser.add_argument("--glossary", default=None, help="Legacy optional glossary JSON path.")
    parser.add_argument("--title-glossary", default=None, help="Optional title-specific glossary JSON path.")
    parser.add_argument("--batch-size", type=int, default=12, help="Cue batch size, recommended 10-20.")
    parser.add_argument("--ollama-url", default="http://localhost:11434/api/generate", help="Ollama generate API URL.")
    return parser


def main() -> int:
    args = build_parser().parse_args()
    batch_size = max(1, min(20, args.batch_size))
    return polish_subtitle(
        input_path=Path(args.input),
        source_path=Path(args.source),
        output_path=Path(args.output),
        model=args.model,
        glossary_path=args.glossary,
        profile_name=args.profile,
        title_glossary_path=args.title_glossary,
        batch_size=batch_size,
        ollama_url=args.ollama_url,
    )


if __name__ == "__main__":
    raise SystemExit(main())
