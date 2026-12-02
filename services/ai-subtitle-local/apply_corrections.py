from __future__ import annotations

import argparse
import csv
from dataclasses import dataclass
from pathlib import Path
import sys

from correction_memory import (
    apply_correction_memory,
    ensure_correction_files,
    memory_path_for,
    upsert_bad_pattern,
    upsert_exact_source,
)
from encoding_guard import clean_known_mojibake, detect_mojibake, scan_srt_for_mojibake
from subtitle_io import read_subtitle, validate_structure, write_srt


TEMPLATE_COLUMNS = [
    "cue_id",
    "timestamp",
    "issue_type",
    "severity",
    "source_en",
    "raw_tr",
    "final_tr",
    "suggested_fix",
    "approved_fix",
    "memory_scope",
    "note",
]


@dataclass(frozen=True)
class ApplyCorrectionStats:
    applied: int
    output_path: Path


def apply_corrections_to_file(
    source_path: Path,
    input_path: Path,
    output_path: Path,
    profile: str | None = None,
    title: str | None = None,
    quiet: bool = False,
) -> tuple[int, ApplyCorrectionStats]:
    source_cues = read_subtitle(source_path)
    input_cues = read_subtitle(input_path)

    input_errors = validate_structure(source_cues, input_cues)
    if input_errors:
        for error in input_errors:
            print(f"[error] correction input structure error: {error}", file=sys.stderr)
        return 3, ApplyCorrectionStats(0, output_path)

    corrected, fixes = apply_correction_memory(source_cues, input_cues, profile=profile, title=title)
    output_errors = validate_structure(source_cues, corrected)
    if output_errors:
        for error in output_errors:
            print(f"[error] correction output structure error: {error}", file=sys.stderr)
        return 3, ApplyCorrectionStats(0, output_path)

    write_srt(output_path, corrected)
    mojibake_warnings = scan_srt_for_mojibake(output_path)
    if not quiet:
        for fix in fixes:
            print(f"[fix] cue {fix.cue_id}: {fix.kind} -> preferred_tr ({fix.scope}: {fix.trigger})")
        print(f"[ok] wrote {output_path}")
        print("[ok] structure errors: 0")
        print(f"[ok] corrections applied: {len(fixes)}")
        print(f"[ok] mojibake warnings: {len(mojibake_warnings)}")
    return 0, ApplyCorrectionStats(len(fixes), output_path)


def make_template(review_path: Path, output_path: Path) -> int:
    if not review_path.exists():
        print(f"[error] review TSV not found: {review_path}", file=sys.stderr)
        return 2

    with review_path.open("r", encoding="utf-8-sig", newline="") as source_file:
        reader = csv.DictReader(source_file, delimiter="\t")
        rows = list(reader)

    output_path.parent.mkdir(parents=True, exist_ok=True)
    with output_path.open("w", encoding="utf-8", newline="") as target_file:
        writer = csv.DictWriter(target_file, delimiter="\t", fieldnames=TEMPLATE_COLUMNS, lineterminator="\n")
        writer.writeheader()
        for row in rows:
            writer.writerow(
                {
                    "cue_id": row.get("cue_id", ""),
                    "timestamp": row.get("timestamp", ""),
                    "issue_type": row.get("issue_types", row.get("issue_type", "")),
                    "severity": row.get("severity", ""),
                    "source_en": _clean_field(row.get("english_source", row.get("source_en", ""))),
                    "raw_tr": _clean_field(row.get("raw_turkish", row.get("raw_tr", ""))),
                    "final_tr": _clean_field(row.get("final_turkish", row.get("final_tr", ""))),
                    "suggested_fix": _clean_field(row.get("suggested_fix", "")),
                    "approved_fix": "",
                    "memory_scope": "title",
                    "note": row.get("notes", row.get("note", "")),
                }
            )

    print(f"[ok] template wrote: {output_path}")
    print(f"[ok] rows: {len(rows)}")
    return 0


def import_template(template_path: Path, profile: str | None, title: str | None) -> int:
    if not template_path.exists():
        print(f"[error] correction template not found: {template_path}", file=sys.stderr)
        return 2

    ensure_correction_files(profile=profile, title=title)
    imported = 0
    skipped = 0

    with template_path.open("r", encoding="utf-8-sig", newline="") as source_file:
        reader = csv.DictReader(source_file, delimiter="\t")
        for row in reader:
            approved_raw = (row.get("approved_fix") or "").strip()
            if detect_mojibake(approved_raw):
                print(f"[warn] cleaned mojibake in approved_fix for cue {row.get('cue_id', '')}")
            approved = clean_known_mojibake(approved_raw)
            if not approved:
                skipped += 1
                continue

            scope = (row.get("memory_scope") or "title").strip().lower()
            if scope == "episode":
                skipped += 1
                continue
            try:
                path = _memory_path_for_template_scope(scope, profile=profile, title=title)
            except ValueError as exc:
                print(f"[warn] skipped row {row.get('cue_id', '')}: {exc}")
                skipped += 1
                continue

            note = clean_known_mojibake((row.get("note") or "").strip())
            reason = clean_known_mojibake((row.get("issue_type") or "manual correction").strip())
            changed = False
            source_en = clean_known_mojibake((row.get("source_en") or "").strip())
            final_tr = clean_known_mojibake((row.get("final_tr") or "").strip())
            if source_en:
                changed = upsert_exact_source(path, source_en, approved, profile=profile, note=note) or changed
            if final_tr:
                changed = upsert_bad_pattern(path, final_tr, approved, reason=reason) or changed
            imported += 1 if changed else 0

    print(f"[ok] imported corrections: {imported}")
    print(f"[ok] skipped rows: {skipped}")
    return 0


def _clean_field(value: str | None) -> str:
    return clean_known_mojibake(value or "")


def _memory_path_for_template_scope(scope: str, profile: str | None, title: str | None) -> Path:
    if scope == "global":
        return memory_path_for("global")
    if scope == "profile":
        return memory_path_for("profile", profile)
    if scope == "title":
        return memory_path_for("title", title)
    raise ValueError(f"unsupported memory_scope: {scope}")


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Apply or import deterministic subtitle correction memory.")
    parser.add_argument("--source", help="Source English SRT/VTT path.")
    parser.add_argument("--input", help="Input Turkish SRT/VTT path.")
    parser.add_argument("--output", help="Output path.")
    parser.add_argument("--profile", default="default", help="Correction profile name.")
    parser.add_argument("--title", default=None, help="Title-specific correction memory name.")
    parser.add_argument("--make-template", action="store_true", help="Create correction template TSV from review TSV.")
    parser.add_argument("--review", help="Review TSV path for --make-template.")
    parser.add_argument("--import-template", help="Import approved fixes from a correction template TSV.")
    return parser


def main() -> int:
    args = build_parser().parse_args()

    if args.make_template:
        if not args.review or not args.output:
            print("[error] --make-template requires --review and --output", file=sys.stderr)
            return 2
        return make_template(Path(args.review), Path(args.output))

    if args.import_template:
        return import_template(Path(args.import_template), profile=args.profile, title=args.title)

    if not args.source or not args.input or not args.output:
        print("[error] apply mode requires --source, --input and --output", file=sys.stderr)
        return 2

    code, _stats = apply_corrections_to_file(
        source_path=Path(args.source),
        input_path=Path(args.input),
        output_path=Path(args.output),
        profile=args.profile,
        title=args.title,
    )
    return code


if __name__ == "__main__":
    raise SystemExit(main())
