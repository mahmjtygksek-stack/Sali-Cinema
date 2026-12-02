from __future__ import annotations

import argparse
from pathlib import Path
import sys

from tqdm import tqdm

from nllb_translator import NllbConfig, NllbTranslator
from subtitle_io import (
    clone_with_text,
    normalize_for_translation,
    read_subtitle,
    validate_structure,
    wrap_like_subtitle,
    write_srt,
)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Translate SRT/VTT subtitles to Turkish with local NLLB CTranslate2.")
    parser.add_argument("--input", required=True, help="Input .srt or .vtt file")
    parser.add_argument("--output", required=True, help="Output .srt file")
    parser.add_argument("--source", default="eng_Latn", help="NLLB source language code")
    parser.add_argument("--target", default="tur_Latn", help="NLLB target language code")
    parser.add_argument("--model", default="OpenNMT/nllb-200-3.3B-ct2-int8", help="Hugging Face CT2 model repo")
    parser.add_argument("--device", default="cuda", choices=["cuda", "cpu"], help="CTranslate2 device")
    parser.add_argument("--batch-size", type=int, default=4, help="Cue batch size")
    parser.add_argument("--max-input-tokens", type=int, default=256, help="Max input tokens per cue")
    parser.add_argument("--max-new-tokens", type=int, default=192, help="Max generated tokens per cue")
    return parser.parse_args()


def batched(values: list[int], size: int) -> list[list[int]]:
    return [values[index:index + size] for index in range(0, len(values), size)]


def main() -> int:
    args = parse_args()
    input_path = Path(args.input)
    output_path = Path(args.output)

    cues = read_subtitle(input_path)
    if not cues:
        print(f"[error] No subtitle cues found in {input_path}", file=sys.stderr)
        return 2

    config = NllbConfig(
        model=args.model,
        device=args.device,
        source=args.source,
        target=args.target,
        batch_size=max(1, args.batch_size),
        max_input_tokens=max(64, args.max_input_tokens),
        max_new_tokens=max(32, args.max_new_tokens),
    )

    print(f"[info] Loading model: {config.model}")
    print("[info] First run downloads a large model into the Hugging Face cache.")
    translator = NllbTranslator(config)
    print(f"[info] Translator ready on device: {translator.device}")

    translated = list(cues)
    translatable_indexes = [
        index for index, cue in enumerate(cues)
        if normalize_for_translation(cue.text)
    ]

    failed = 0
    for batch_indexes in tqdm(batched(translatable_indexes, config.batch_size), desc="Translating cues"):
        batch_texts = [normalize_for_translation(cues[index].text) for index in batch_indexes]
        try:
            batch_translations = translator.translate_batch(batch_texts)
        except Exception as batch_error:
            print(f"[warn] Batch failed, retrying cue-by-cue: {batch_error}", file=sys.stderr)
            batch_translations = []
            for source_text in batch_texts:
                try:
                    batch_translations.extend(translator.translate_batch([source_text]))
                except Exception as cue_error:
                    print(f"[warn] Cue translation failed, keeping original: {cue_error}", file=sys.stderr)
                    batch_translations.append("")
                    failed += 1

        for cue_index, translated_text in zip(batch_indexes, batch_translations):
            if not translated_text.strip():
                failed += 1
                continue
            wrapped = wrap_like_subtitle(translated_text, cues[cue_index].text)
            translated[cue_index] = clone_with_text(cues[cue_index], wrapped)

    errors = validate_structure(cues, translated)
    if errors:
        for error in errors:
            print(f"[error] {error}", file=sys.stderr)
        return 3

    write_srt(output_path, translated)
    print(f"[ok] Wrote: {output_path}")
    print(f"[ok] Cue count: {len(cues)}")
    if failed:
        print(f"[warn] Failed cue translations kept original: {failed}", file=sys.stderr)

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
