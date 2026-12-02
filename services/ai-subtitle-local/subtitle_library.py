from __future__ import annotations

import argparse
from datetime import datetime, timezone
import json
from pathlib import Path
import re
import shutil
import sys
from typing import Any

from encoding_guard import scan_srt_for_mojibake
from subtitle_io import SubtitleCue, read_subtitle


LAB_ROOT = Path(__file__).resolve().parent
DEFAULT_LIBRARY_ROOT = LAB_ROOT / "library" / "subtitles"
REASONING_LEAK_RE = re.compile(
    r"(<think>|</think>|Thinking\.{0,3}|I need to|Okay,\s+the user|analysis:|reasoning)",
    re.IGNORECASE,
)


def _safe_slug(value: str) -> str:
    value = value.strip().lower().replace(" ", "_")
    return re.sub(r"[^a-z0-9_-]+", "_", value).strip("_") or "unknown"


def _season_slug(value: int) -> str:
    return f"season_{value:02d}"


def _episode_slug(value: int) -> str:
    return f"episode_{value:02d}"


def _source_slug(value: str) -> str:
    value = _safe_slug(value)
    if value.startswith("ai"):
        return "ai"
    return value


def _resolve(path: str | Path) -> Path:
    value = Path(path)
    if value.is_absolute():
        return value
    return LAB_ROOT / value


def _library_root(path: str | Path | None = None) -> Path:
    if not path:
        return DEFAULT_LIBRARY_ROOT
    return _resolve(path)


def _entry_dir(root: Path, title: str, season: int, episode: int) -> Path:
    return root / _safe_slug(title) / _season_slug(season) / _episode_slug(episode)


def _subtitle_filename(language: str, source: str) -> str:
    return f"{_safe_slug(language)}.{_source_slug(source)}.srt"


def _metadata_path(root: Path, title: str, season: int, episode: int) -> Path:
    return _entry_dir(root, title, season, episode) / "metadata.json"


def _quality_path(root: Path, title: str, season: int, episode: int) -> Path:
    return _entry_dir(root, title, season, episode) / "quality.json"


def _subtitle_path(root: Path, title: str, season: int, episode: int, language: str, source: str) -> Path:
    return _entry_dir(root, title, season, episode) / _subtitle_filename(language, source)


def _index_path(root: Path) -> Path:
    return root / "index.json"


def _read_json(path: Path) -> dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8"))


def _write_json(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def _read_json_optional(path: Path | None) -> dict[str, Any]:
    if not path or not path.exists():
        return {}
    try:
        payload = _read_json(path)
    except Exception:
        return {}
    return payload if isinstance(payload, dict) else {}


def _cue_count(cues: list[SubtitleCue]) -> int:
    return len(cues)


def _structure_errors(cues: list[SubtitleCue]) -> list[str]:
    errors: list[str] = []
    if not cues:
        return ["no subtitle cues found"]

    previous_index = 0
    for position, cue in enumerate(cues, start=1):
        if cue.index <= 0:
            errors.append(f"cue {position} has invalid id: {cue.index}")
        if cue.index <= previous_index:
            errors.append(f"cue {position} id is not increasing: {cue.index} after {previous_index}")
        previous_index = cue.index
        if not cue.start or not cue.end:
            errors.append(f"cue {cue.index} has missing timestamp")
        if "-->" in cue.text:
            errors.append(f"cue {cue.index} text contains timestamp marker")
    return errors


def _reasoning_leaks(cues: list[SubtitleCue]) -> list[dict[str, Any]]:
    leaks: list[dict[str, Any]] = []
    for cue in cues:
        if REASONING_LEAK_RE.search(cue.text):
            leaks.append(
                {
                    "cue_id": cue.index,
                    "timestamp": f"{cue.start} --> {cue.end}",
                    "text": cue.text,
                }
            )
    return leaks


def _benchmark_summary(benchmark: dict[str, Any]) -> dict[str, Any]:
    return {
        key: benchmark.get(key)
        for key in (
            "cache_hit",
            "total_seconds",
            "qa_issues_found",
            "fixed_cues",
            "correction_applied_cues",
            "too_long_lines",
        )
        if key in benchmark
    }


def build_quality(input_path: Path, benchmark_path: Path | None = None) -> dict[str, Any]:
    cues = read_subtitle(input_path)
    structure_errors = _structure_errors(cues)
    mojibake_warnings = scan_srt_for_mojibake(input_path)
    reasoning_leaks = _reasoning_leaks(cues)
    benchmark = _read_json_optional(benchmark_path)
    return {
        "structure_errors": structure_errors,
        "mojibake_warnings": mojibake_warnings,
        "reasoning_leaks": len(reasoning_leaks),
        "reasoning_leak_items": reasoning_leaks,
        "cue_count": _cue_count(cues),
        "benchmark_summary": _benchmark_summary(benchmark),
    }


def _quality_blocks_export(quality: dict[str, Any]) -> list[str]:
    errors: list[str] = []
    if quality.get("structure_errors"):
        errors.append(f"structure_errors: {len(quality['structure_errors'])}")
    if quality.get("mojibake_warnings"):
        errors.append(f"mojibake_warnings: {len(quality['mojibake_warnings'])}")
    if int(quality.get("reasoning_leaks") or 0) > 0:
        errors.append(f"reasoning_leaks: {quality['reasoning_leaks']}")
    if int(quality.get("cue_count") or 0) <= 0:
        errors.append("cue_count: 0")
    return errors


def _load_index(root: Path) -> dict[str, Any]:
    path = _index_path(root)
    if not path.exists():
        return {"version": 1, "updated_at": "", "items": []}
    try:
        payload = _read_json(path)
    except Exception:
        return {"version": 1, "updated_at": "", "items": []}
    if not isinstance(payload.get("items"), list):
        payload["items"] = []
    payload.setdefault("version", 1)
    payload.setdefault("updated_at", "")
    return payload


def _update_index(root: Path, metadata: dict[str, Any], exported_file: Path) -> None:
    index = _load_index(root)
    item = {
        "title": metadata["title"],
        "season": metadata["season"],
        "episode": metadata["episode"],
        "language": metadata["language"],
        "source": metadata["source"],
        "profile": metadata["profile"],
        "cache_key": metadata["cache_key"],
        "exported_file": str(exported_file),
        "metadata": str(exported_file.parent / "metadata.json"),
        "quality": str(exported_file.parent / "quality.json"),
        "status": metadata["status"],
    }
    items = [
        current
        for current in index["items"]
        if not (
            current.get("title") == item["title"]
            and int(current.get("season", -1)) == item["season"]
            and int(current.get("episode", -1)) == item["episode"]
            and current.get("language") == item["language"]
            and current.get("source") == item["source"]
        )
    ]
    items.append(item)
    items.sort(key=lambda row: (str(row.get("title")), int(row.get("season", 0)), int(row.get("episode", 0)), str(row.get("language"))))
    index["items"] = items
    index["updated_at"] = datetime.now(timezone.utc).isoformat()
    _write_json(_index_path(root), index)


def export_subtitle(args: argparse.Namespace) -> int:
    input_path = _resolve(args.input)
    benchmark_path = _resolve(args.benchmark) if args.benchmark else None
    root = _library_root(args.library_root)

    if not input_path.exists():
        print(f"[error] input SRT not found: {input_path}", file=sys.stderr)
        return 2
    quality = build_quality(input_path, benchmark_path)
    blockers = _quality_blocks_export(quality)
    if blockers:
        print("[error] export blocked: " + ", ".join(blockers), file=sys.stderr)
        return 3

    output_path = _subtitle_path(root, args.title, args.season, args.episode, args.language, args.source)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(input_path, output_path)

    metadata = {
        "title": _safe_slug(args.title),
        "season": int(args.season),
        "episode": int(args.episode),
        "language": _safe_slug(args.language),
        "source": args.source,
        "profile": args.profile,
        "cache_key": args.cache_key,
        "input_file": str(input_path),
        "exported_file": str(output_path),
        "created_at": datetime.now(timezone.utc).isoformat(),
        "cue_count": quality["cue_count"],
        "subtitle_type": "ai_generated",
        "status": "ready",
    }

    _write_json(output_path.parent / "metadata.json", metadata)
    _write_json(output_path.parent / "quality.json", quality)
    _update_index(root, metadata, output_path)

    print(f"[ok] exported subtitle: {output_path}")
    print(f"[ok] metadata wrote: {output_path.parent / 'metadata.json'}")
    print(f"[ok] quality wrote: {output_path.parent / 'quality.json'}")
    print(f"[ok] index wrote: {_index_path(root)}")
    print(f"[ok] cue count: {quality['cue_count']}")
    return 0


def list_library(args: argparse.Namespace) -> int:
    root = _library_root(args.library_root)
    index = _load_index(root)
    items = index.get("items", [])
    print(f"[ok] library subtitles: {len(items)}")
    for item in items:
        print(
            f"{item.get('title')} S{int(item.get('season', 0)):02d}E{int(item.get('episode', 0)):02d} "
            f"{item.get('language')} | {item.get('source')} | {item.get('status')} | {item.get('exported_file')}"
        )
    return 0


def info_library(args: argparse.Namespace) -> int:
    root = _library_root(args.library_root)
    metadata_path = _metadata_path(root, args.title, args.season, args.episode)
    quality_path = _quality_path(root, args.title, args.season, args.episode)
    if not metadata_path.exists():
        print(f"[error] metadata not found: {metadata_path}", file=sys.stderr)
        return 2
    metadata = _read_json(metadata_path)
    quality = _read_json_optional(quality_path)
    print(json.dumps({"metadata": metadata, "quality": quality}, ensure_ascii=False, indent=2))
    return 0


def validate_library(args: argparse.Namespace) -> int:
    root = _library_root(args.library_root)
    source = getattr(args, "source", "ai-local")
    subtitle_path = _subtitle_path(root, args.title, args.season, args.episode, args.language, source)
    if not subtitle_path.exists() and source != "ai-local":
        subtitle_path = _subtitle_path(root, args.title, args.season, args.episode, args.language, "ai-local")
    if not subtitle_path.exists():
        print(f"[error] exported subtitle not found: {subtitle_path}", file=sys.stderr)
        return 2

    quality = build_quality(subtitle_path)
    _write_json(_quality_path(root, args.title, args.season, args.episode), quality)
    blockers = _quality_blocks_export(quality)
    if blockers:
        print("[error] validation failed: " + ", ".join(blockers), file=sys.stderr)
        return 3
    print(f"[ok] valid subtitle: {subtitle_path}")
    print(f"[ok] cue count: {quality['cue_count']}")
    print("[ok] structure errors: 0")
    print("[ok] mojibake warnings: 0")
    print("[ok] reasoning leaks: 0")
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Export and manage clean AI subtitles in a local library.")
    parser.add_argument("--library-root", default=str(DEFAULT_LIBRARY_ROOT), help="Subtitle library root.")
    subparsers = parser.add_subparsers(dest="command", required=True)

    export_parser = subparsers.add_parser("export", help="Export a clean final SRT into the subtitle library.")
    export_parser.add_argument("--input", required=True)
    export_parser.add_argument("--title", required=True)
    export_parser.add_argument("--season", required=True, type=int)
    export_parser.add_argument("--episode", required=True, type=int)
    export_parser.add_argument("--language", required=True)
    export_parser.add_argument("--source", required=True)
    export_parser.add_argument("--profile", required=True)
    export_parser.add_argument("--cache-key", required=True)
    export_parser.add_argument("--benchmark", default=None)
    export_parser.set_defaults(func=export_subtitle)

    list_parser = subparsers.add_parser("list", help="List exported subtitles.")
    list_parser.set_defaults(func=list_library)

    info_parser = subparsers.add_parser("info", help="Show metadata and quality for one exported subtitle.")
    info_parser.add_argument("--title", required=True)
    info_parser.add_argument("--season", required=True, type=int)
    info_parser.add_argument("--episode", required=True, type=int)
    info_parser.add_argument("--language", required=True)
    info_parser.set_defaults(func=info_library)

    validate_parser = subparsers.add_parser("validate", help="Validate one exported subtitle.")
    validate_parser.add_argument("--title", required=True)
    validate_parser.add_argument("--season", required=True, type=int)
    validate_parser.add_argument("--episode", required=True, type=int)
    validate_parser.add_argument("--language", required=True)
    validate_parser.add_argument("--source", default="ai-local")
    validate_parser.set_defaults(func=validate_library)

    return parser


def main() -> int:
    args = build_parser().parse_args()
    return args.func(args)


if __name__ == "__main__":
    raise SystemExit(main())
