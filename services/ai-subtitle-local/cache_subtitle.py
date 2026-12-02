from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys

from process_subtitle import DEFAULT_TRANSLATION_MODEL
from subtitle_cache import (
    build_cache_key,
    cache_info,
    clear_stale,
    list_cache_entries,
    save_cache_entry,
)
from subtitle_io import read_subtitle


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Manage local AI subtitle cache.")
    parser.add_argument("--cache-dir", default="cache/subtitles", help="Cache directory.")
    parser.add_argument("--list", action="store_true", help="List cache entries.")
    parser.add_argument("--info", default=None, help="Print one cache entry metadata.")
    parser.add_argument("--clear-stale", action="store_true", help="Remove incomplete cache entries.")
    parser.add_argument("--import-final", action="store_true", help="Import an existing final SRT into cache.")
    parser.add_argument("--input", default=None, help="Source English SRT/VTT for import.")
    parser.add_argument("--final", default=None, help="Clean final Turkish SRT for import.")
    parser.add_argument("--profile", default="default", help="Subtitle profile.")
    parser.add_argument("--title", default=None, help="Title correction memory name.")
    parser.add_argument("--title-glossary", default=None, help="Title glossary JSON path.")
    parser.add_argument("--source-lang", default="eng_Latn")
    parser.add_argument("--target-lang", default="tur_Latn")
    parser.add_argument("--translation-model", default=DEFAULT_TRANSLATION_MODEL)
    parser.add_argument("--polish-model", default="qwen3:8b")
    parser.add_argument("--skip-polish", action="store_true")
    parser.add_argument("--skip-qa", action="store_true")
    parser.add_argument("--skip-postprocess", dest="postprocess", action="store_false", default=True)
    parser.add_argument("--skip-corrections", dest="corrections", action="store_false", default=True)
    parser.add_argument("--max-cues", type=int, default=None)
    return parser


def main() -> int:
    args = build_parser().parse_args()

    if args.list:
        entries = list_cache_entries(args.cache_dir)
        print(f"[ok] cache entries: {len(entries)}")
        for entry in entries:
            print(
                f"{entry.get('cache_key')} | {entry.get('profile')} | {entry.get('title')} | "
                f"{entry.get('cue_count')} cues | {entry.get('input_filename')}"
            )
        return 0

    if args.info:
        metadata = cache_info(args.cache_dir, args.info)
        if not metadata:
            print(f"[error] cache entry not found: {args.info}", file=sys.stderr)
            return 2
        print(json.dumps(metadata, ensure_ascii=False, indent=2))
        return 0

    if args.clear_stale:
        removed = clear_stale(args.cache_dir)
        print(f"[ok] stale cache entries removed: {removed}")
        return 0

    if args.import_final:
        if not args.input or not args.final:
            print("[error] --import-final requires --input and --final", file=sys.stderr)
            return 2
        input_path = Path(args.input)
        final_path = Path(args.final)
        if not input_path.exists():
            print(f"[error] input not found: {input_path}", file=sys.stderr)
            return 2
        if not final_path.exists():
            print(f"[error] final not found: {final_path}", file=sys.stderr)
            return 2

        cache_result = build_cache_key(
            input_path=input_path,
            profile=args.profile,
            title=args.title,
            title_glossary=args.title_glossary,
            source_lang=args.source_lang,
            target_lang=args.target_lang,
            translation_model=args.translation_model,
            polish_model=args.polish_model,
            postprocess=args.postprocess,
            corrections=args.corrections,
            skip_polish=args.skip_polish,
            skip_qa=args.skip_qa,
            max_cues=args.max_cues,
        )
        source_cues = read_subtitle(input_path)
        metadata = save_cache_entry(
            cache_dir=args.cache_dir,
            cache_key=cache_result.key,
            fingerprint=cache_result.fingerprint,
            input_path=input_path,
            final_path=final_path,
            output_path=final_path,
            profile=args.profile,
            title=args.title,
            cue_count=len(source_cues),
            source_cues=source_cues,
        )
        print(f"[ok] imported final into cache: {final_path}")
        print(f"[ok] cache key: {cache_result.key}")
        print(json.dumps(metadata, ensure_ascii=False, indent=2))
        return 0

    print("[error] provide --list, --info, --clear-stale, or --import-final", file=sys.stderr)
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
