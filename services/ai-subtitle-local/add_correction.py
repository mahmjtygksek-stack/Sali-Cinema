from __future__ import annotations

import argparse
import json
from pathlib import Path
import re
import sys
from typing import Any

from correction_memory import ensure_correction_files, memory_path_for, upsert_bad_pattern, upsert_exact_source
from encoding_guard import clean_known_mojibake, detect_mojibake
from subtitle_io import SubtitleCue, read_subtitle


FIX_KEYS = ("cue_id", "timestamp", "source_en", "raw_tr", "current_final", "approved_fix")
BLOCK_KEYS = ("source_en", "raw_tr", "current_final", "approved_fix")
SCOPES = {"title", "profile", "global"}


def _read_text(path: Path) -> str:
    for encoding in ("utf-8-sig", "utf-8"):
        try:
            return path.read_text(encoding=encoding)
        except UnicodeDecodeError:
            continue
    return path.read_text(encoding="utf-8", errors="replace")


def _write_text(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


def _cue_text(cue: SubtitleCue | None) -> str:
    return cue.text if cue else ""


def _timestamp(cue: SubtitleCue | None) -> str:
    return f"{cue.start} --> {cue.end}" if cue else ""


def _find_cue(cues: list[SubtitleCue], cue_id: int, label: str) -> SubtitleCue:
    for cue in cues:
        if cue.index == cue_id:
            return cue
    if 1 <= cue_id <= len(cues):
        fallback = cues[cue_id - 1]
        if fallback.index == cue_id:
            return fallback
    raise ValueError(f"cue id not found in {label}: {cue_id}")


def _load_context(
    cue_id: int,
    source_path: Path | None,
    raw_path: Path | None,
    final_path: Path | None,
) -> dict[str, str]:
    source_cue = _find_cue(read_subtitle(source_path), cue_id, str(source_path)) if source_path else None
    raw_cue = _find_cue(read_subtitle(raw_path), cue_id, str(raw_path)) if raw_path else None
    final_cue = _find_cue(read_subtitle(final_path), cue_id, str(final_path)) if final_path else None
    timestamp = _timestamp(final_cue) or _timestamp(source_cue) or _timestamp(raw_cue)
    return {
        "cue_id": str(cue_id),
        "timestamp": timestamp,
        "source_en": _cue_text(source_cue),
        "raw_tr": _cue_text(raw_cue),
        "current_final": _cue_text(final_cue),
    }


def _make_fix_file(args: argparse.Namespace) -> int:
    required = {
        "--cue-id": args.cue_id,
        "--source": args.source,
        "--raw": args.raw,
        "--final": args.final,
        "--out": args.out,
    }
    missing = [name for name, value in required.items() if value in (None, "")]
    if missing:
        print(f"[error] --make-fix-file missing: {', '.join(missing)}", file=sys.stderr)
        return 2

    try:
        context = _load_context(args.cue_id, Path(args.source), Path(args.raw), Path(args.final))
    except Exception as exc:
        print(f"[error] fix file could not be built: {exc}", file=sys.stderr)
        return 2

    text = (
        "# Sali correction fix file - UTF-8\n"
        "# Edit only the approved_fix block. Keep <<< and >>> markers.\n"
        f"cue_id: {context['cue_id']}\n"
        f"timestamp: {context['timestamp']}\n"
        "\n"
        "source_en:\n"
        "<<<\n"
        f"{context['source_en']}\n"
        ">>>\n"
        "\n"
        "raw_tr:\n"
        "<<<\n"
        f"{context['raw_tr']}\n"
        ">>>\n"
        "\n"
        "current_final:\n"
        "<<<\n"
        f"{context['current_final']}\n"
        ">>>\n"
        "\n"
        "approved_fix:\n"
        "<<<\n"
        "\n"
        ">>>\n"
    )
    out_path = Path(args.out)
    _write_text(out_path, text)
    print(f"[ok] fix file wrote: {out_path}")
    return 0


def _parse_fix_file(path: Path) -> dict[str, str]:
    text = _read_text(path).replace("\r\n", "\n").replace("\r", "\n")
    fields: dict[str, str] = {}
    for key in BLOCK_KEYS:
        match = re.search(rf"(?ms)^{re.escape(key)}:\s*\n<<<\n(.*?)\n>>>\s*", text)
        if match:
            fields[key] = match.group(1).strip("\n")

    for key in FIX_KEYS:
        if key in fields:
            continue
        match = re.search(rf"(?m)^{re.escape(key)}:\s*(.*)$", text)
        if match:
            fields[key] = match.group(1).strip()

    return {key: clean_known_mojibake(value) for key, value in fields.items()}


def _scope_path(scope: str, title: str | None, profile: str | None) -> Path:
    scope = scope.strip().lower()
    if scope not in SCOPES:
        raise ValueError("scope must be one of: title, profile, global")
    ensure_correction_files(profile=profile, title=title)
    if scope == "title":
        if not title:
            raise ValueError("--scope title requires --title")
        return memory_path_for("title", title)
    if scope == "profile":
        if not profile:
            raise ValueError("--scope profile requires --profile")
        return memory_path_for("profile", profile)
    return memory_path_for("global")


def _clean_approved_fix(value: str, source_name: str) -> str:
    before = value.strip()
    after = clean_known_mojibake(before).strip()
    if detect_mojibake(before):
        print(f"[warn] mojibake cleaned while importing: {source_name}")
    remaining = detect_mojibake(after)
    if remaining:
        print(f"[warn] possible mojibake remains in {source_name}: {', '.join(remaining[:8])}")
    return after


def _import_correction(
    *,
    memory_path: Path,
    cue_id: int | None,
    timestamp: str,
    source_en: str,
    current_final: str,
    approved_fix: str,
    profile: str | None,
) -> int:
    approved_fix = _clean_approved_fix(approved_fix, f"cue {cue_id or '?'}")
    if not approved_fix:
        print(f"[skip] empty approved_fix for cue {cue_id or '?'}")
        return 0

    changed = 0
    note_parts = []
    if cue_id is not None:
        note_parts.append(f"cue {cue_id}")
    if timestamp:
        note_parts.append(timestamp)
    note = " / ".join(note_parts)

    if source_en.strip():
        if upsert_exact_source(memory_path, source_en, approved_fix, profile=profile, note=note, cue_id=cue_id):
            changed += 1
    if current_final.strip():
        if upsert_bad_pattern(memory_path, current_final, approved_fix, reason=note or "manual correction", cue_id=cue_id):
            changed += 1

    if changed:
        print(f"[fix] cue {cue_id or '?'}: correction memory updated")
    else:
        print(f"[ok] cue {cue_id or '?'}: existing correction already up to date")
    return changed


def _import_fix_file(args: argparse.Namespace) -> int:
    try:
        memory_path = _scope_path(args.scope, args.title, args.profile)
        fields = _parse_fix_file(Path(args.import_fix_file))
        cue_id = _optional_int(fields.get("cue_id"))
        if cue_id is None:
            raise ValueError("fix file is missing a valid cue_id")
        changed = _import_correction(
            memory_path=memory_path,
            cue_id=cue_id,
            timestamp=fields.get("timestamp", ""),
            source_en=fields.get("source_en", ""),
            current_final=fields.get("current_final", ""),
            approved_fix=fields.get("approved_fix", ""),
            profile=args.profile,
        )
    except Exception as exc:
        print(f"[error] fix file import failed: {exc}", file=sys.stderr)
        return 2
    print(f"[ok] memory file: {memory_path}")
    print(f"[ok] imported corrections: {changed}")
    return 0


def _optional_int(value: Any) -> int | None:
    if value is None or str(value).strip() == "":
        return None
    try:
        return int(str(value).strip())
    except ValueError:
        return None


def _read_json(path: Path) -> Any:
    return json.loads(_read_text(path))


def _import_json(args: argparse.Namespace) -> int:
    try:
        payload = _read_json(Path(args.import_json))
    except Exception as exc:
        print(f"[error] JSON import failed: {exc}", file=sys.stderr)
        return 2
    if not isinstance(payload, list):
        print("[error] JSON correction file must be a list", file=sys.stderr)
        return 2

    for row_number, row in enumerate(payload, start=1):
        if not isinstance(row, dict):
            continue
        if _optional_int(row.get("cue_id")) is not None and not str(row.get("source_en") or "").strip() and not args.source:
            print(
                f"[error] row {row_number}: cue_id import requires --source or source_en in the JSON item",
                file=sys.stderr,
            )
            return 2

    total_changed = 0
    for row_number, row in enumerate(payload, start=1):
        if not isinstance(row, dict):
            print(f"[skip] row {row_number}: not an object")
            continue
        cue_id = _optional_int(row.get("cue_id"))
        if cue_id is None:
            print(f"[skip] row {row_number}: missing valid cue_id")
            continue
        scope = str(row.get("scope") or args.scope or "title").strip().lower()
        approved_fix = str(row.get("approved_fix") or "")
        if not approved_fix.strip():
            print(f"[skip] row {row_number}: empty approved_fix")
            continue

        source_en = str(row.get("source_en") or "")
        current_final = str(row.get("current_final") or row.get("final_tr") or "")
        timestamp = str(row.get("timestamp") or "")

        if cue_id is not None and (not source_en or not current_final) and (args.source or args.final):
            try:
                context = _load_context(
                    cue_id,
                    Path(args.source) if args.source else None,
                    None,
                    Path(args.final) if args.final else None,
                )
                source_en = source_en or context["source_en"]
                current_final = current_final or context["current_final"]
                timestamp = timestamp or context["timestamp"]
            except Exception as exc:
                print(f"[skip] row {row_number}: context lookup failed: {exc}")
                continue

        if not source_en.strip() and not current_final.strip():
            print(f"[skip] row {row_number}: provide source_en/current_final or pass --source/--final with cue_id")
            continue
        if cue_id is not None and not source_en.strip():
            print(f"[skip] row {row_number}: cue_id import requires a resolved source_en")
            continue

        try:
            memory_path = _scope_path(scope, args.title, args.profile)
            total_changed += _import_correction(
                memory_path=memory_path,
                cue_id=cue_id,
                timestamp=timestamp,
                source_en=source_en,
                current_final=current_final,
                approved_fix=approved_fix,
                profile=args.profile,
            )
        except Exception as exc:
            print(f"[skip] row {row_number}: {exc}")
            continue

    print(f"[ok] imported corrections: {total_changed}")
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Safely author subtitle correction memory entries.")
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--make-fix-file", action="store_true", help="Create a UTF-8 fix file for one cue.")
    mode.add_argument("--import-fix-file", help="Import one UTF-8 fix file into correction memory.")
    mode.add_argument("--import-json", help="Import a JSON list of manual corrections.")

    parser.add_argument("--cue-id", type=int, help="Cue id to use with --make-fix-file.")
    parser.add_argument("--source", help="Source English SRT path.")
    parser.add_argument("--raw", help="Raw Turkish SRT path.")
    parser.add_argument("--final", help="Current final Turkish SRT path.")
    parser.add_argument("--out", help="Output path for --make-fix-file.")
    parser.add_argument("--title", help="Title memory name, for example the_wire.")
    parser.add_argument("--profile", help="Profile memory name, for example crime_slang.")
    parser.add_argument("--scope", default="title", help="Correction scope: title, profile, or global.")
    return parser


def main() -> int:
    args = build_parser().parse_args()
    if args.make_fix_file:
        return _make_fix_file(args)
    if args.import_fix_file:
        return _import_fix_file(args)
    if args.import_json:
        return _import_json(args)
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
