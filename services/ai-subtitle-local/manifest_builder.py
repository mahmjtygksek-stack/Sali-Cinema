from __future__ import annotations

import argparse
from datetime import datetime, timezone
import json
from pathlib import Path
import re
import sys
from typing import Any


LAB_ROOT = Path(__file__).resolve().parent
REPORTS_ROOT = LAB_ROOT / "batch" / "reports"


def _resolve(path: str | Path) -> Path:
    value = Path(path)
    if value.is_absolute():
        return value
    return LAB_ROOT / value


def _safe_slug(value: str) -> str:
    return "".join(char.lower() if char.isalnum() else "_" for char in value).strip("_") or "unknown"


def _report_paths(title: str | None, season: int | None, manifest: Path | None = None) -> tuple[Path, Path]:
    if title and season:
        stem = f"{_safe_slug(title)}_s{season:02d}.manifest-build"
    elif manifest:
        stem = f"{manifest.stem}.manifest-build"
    else:
        stem = "manifest-build"
    return REPORTS_ROOT / f"{stem}.report.json", REPORTS_ROOT / f"{stem}.report.md"


def _write_json(path: Path, payload: dict[str, Any] | list[dict[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def _read_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8-sig"))


def _strip_language_suffix(stem: str) -> str:
    return re.sub(r"(?i)(?:[._ -](?:en|eng|english|tr|tur|turkish))$", "", stem)


def parse_episode(filename: str, default_season: int | None = None) -> tuple[int | None, int | None, str]:
    stem = _strip_language_suffix(Path(filename).stem)

    patterns = [
        ("sxxexx", re.compile(r"(?i)(?:^|[._ -])s(?P<season>\d{1,2})e(?P<episode>\d{1,3})(?:[._ -]|$)")),
        ("x-format", re.compile(r"(?i)(?:^|[._ -])(?P<season>\d{1,2})x(?P<episode>\d{1,3})(?:[._ -]|$)")),
        ("episode", re.compile(r"(?i)(?:^|[._ -])(?:episode|ep)[._ -]?(?P<episode>\d{1,3})(?:[._ -]|$)")),
        ("e-only", re.compile(r"(?i)(?:^|[._ -])e(?P<episode>\d{1,3})(?:[._ -]|$)")),
    ]
    for label, pattern in patterns:
        match = pattern.search(stem)
        if not match:
            continue
        season = int(match.groupdict().get("season") or default_season or 0)
        episode = int(match.group("episode"))
        return (season or None), episode, label

    tokens = [token for token in re.split(r"[._ \-]+", stem) if token]
    numeric_tokens = [token for token in tokens if token.isdigit() and 1 <= len(token) <= 3]
    if len(numeric_tokens) == 1 and default_season is not None:
        return default_season, int(numeric_tokens[0]), "numeric-only"

    return default_season, None, "unmatched"


def _scan_input_dir(input_dir: Path, season: int | None) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    if not input_dir.exists():
        raise FileNotFoundError(f"input dir not found: {input_dir}")
    if not input_dir.is_dir():
        raise NotADirectoryError(f"input path is not a directory: {input_dir}")

    matched: list[dict[str, Any]] = []
    ignored: list[dict[str, Any]] = []
    for path in sorted(input_dir.glob("*.srt")):
        parsed_season, episode, pattern = parse_episode(path.name, season)
        row = {
            "file": str(path),
            "filename": path.name,
            "size": path.stat().st_size,
            "season": parsed_season,
            "episode": episode,
            "pattern": pattern,
        }
        if episode is None or parsed_season is None:
            row["reason"] = "episode could not be parsed"
            ignored.append(row)
            continue
        if season is not None and parsed_season != season:
            row["reason"] = f"season mismatch: parsed S{parsed_season:02d}, expected S{season:02d}"
            ignored.append(row)
            continue
        matched.append(row)
    return matched, ignored


def _choose_episodes(matched: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    by_episode: dict[int, list[dict[str, Any]]] = {}
    for row in matched:
        by_episode.setdefault(int(row["episode"]), []).append(row)

    selected: list[dict[str, Any]] = []
    duplicates: list[dict[str, Any]] = []
    for episode, rows in sorted(by_episode.items()):
        rows_sorted = sorted(rows, key=lambda row: (int(row["size"]), str(row["filename"])), reverse=True)
        chosen = rows_sorted[0]
        selected.append(chosen)
        if len(rows_sorted) > 1:
            duplicates.append(
                {
                    "episode": episode,
                    "chosen": chosen["filename"],
                    "candidates": [row["filename"] for row in rows_sorted],
                    "reason": "selected largest file",
                }
            )
    return selected, duplicates


def _missing_episodes(selected: list[dict[str, Any]], expected_episodes: int | None) -> list[int]:
    if not expected_episodes:
        return []
    found = {int(row["episode"]) for row in selected}
    return [episode for episode in range(1, expected_episodes + 1) if episode not in found]


def _manifest_item(row: dict[str, Any], args: argparse.Namespace) -> dict[str, Any]:
    item = {
        "title": args.title,
        "season": int(row["season"]),
        "episode": int(row["episode"]),
        "input": str(Path(row["file"]).relative_to(LAB_ROOT)) if Path(row["file"]).is_relative_to(LAB_ROOT) else str(row["file"]),
        "language": args.language,
        "profile": args.profile,
        "polish_model": args.polish_model,
        "device": args.device,
        "source": args.source,
    }
    if args.title_glossary:
        item["title_glossary"] = args.title_glossary
    if getattr(args, "quality_pipeline", False):
        item["quality_pipeline"] = True
        item["risk_threshold"] = int(getattr(args, "risk_threshold", 55) or 55)
        item["skip_backtranslation"] = bool(getattr(args, "skip_backtranslation", False))
    return item


def _build_report(
    *,
    mode: str,
    input_dir: Path | None,
    manifest_output: Path | None,
    scanned_files: int,
    matched_files: list[dict[str, Any]],
    ignored_files: list[dict[str, Any]],
    duplicate_episodes: list[dict[str, Any]],
    missing_episodes: list[int],
    validation_errors: list[str],
) -> dict[str, Any]:
    status = "ok" if not validation_errors else "failed"
    return {
        "mode": mode,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "input_dir": str(input_dir) if input_dir else "",
        "manifest_output": str(manifest_output) if manifest_output else "",
        "scanned_files": scanned_files,
        "matched_files": matched_files,
        "ignored_files": ignored_files,
        "duplicate_episodes": duplicate_episodes,
        "missing_episodes": missing_episodes,
        "validation_errors": validation_errors,
        "status": status,
    }


def _write_markdown(path: Path, report: dict[str, Any]) -> None:
    lines = [
        "# Manifest Build Report",
        "",
        f"- Mode: `{report['mode']}`",
        f"- Status: `{report['status']}`",
        f"- Input dir: `{report['input_dir'] or '-'}`",
        f"- Manifest output: `{report['manifest_output'] or '-'}`",
        f"- Scanned files: `{report['scanned_files']}`",
        f"- Matched files: `{len(report['matched_files'])}`",
        f"- Ignored files: `{len(report['ignored_files'])}`",
        f"- Duplicate episodes: `{len(report['duplicate_episodes'])}`",
        f"- Missing episodes: `{', '.join(map(str, report['missing_episodes'])) or '-'}`",
        "",
        "## Matched",
        "",
        "| Episode | Pattern | Size | File |",
        "| ---: | --- | ---: | --- |",
    ]
    for row in report["matched_files"]:
        lines.append(f"| {row.get('episode')} | {row.get('pattern')} | {row.get('size')} | `{row.get('filename')}` |")
    lines.extend(["", "## Ignored", "", "| File | Reason |", "| --- | --- |"])
    for row in report["ignored_files"]:
        lines.append(f"| `{row.get('filename')}` | {row.get('reason')} |")
    lines.extend(["", "## Duplicates", "", "| Episode | Chosen | Candidates |", "| ---: | --- | --- |"])
    for row in report["duplicate_episodes"]:
        lines.append(f"| {row.get('episode')} | `{row.get('chosen')}` | `{', '.join(row.get('candidates', []))}` |")
    if report["validation_errors"]:
        lines.extend(["", "## Validation Errors", ""])
        lines.extend(f"- {error}" for error in report["validation_errors"])
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def _write_report(json_path: Path, md_path: Path, report: dict[str, Any]) -> None:
    _write_json(json_path, report)
    _write_markdown(md_path, report)


def _print_scan_table(selected: list[dict[str, Any]], ignored: list[dict[str, Any]], duplicates: list[dict[str, Any]], missing: list[int]) -> None:
    print("episode | pattern      | size      | file")
    print("--------+--------------+-----------+----------------")
    for row in selected:
        print(f"{int(row['episode']):>7} | {row['pattern']:<12} | {int(row['size']):>9} | {row['filename']}")
    for row in ignored:
        print(f"[ignore] {row['filename']}: {row.get('reason')}")
    for row in duplicates:
        print(f"[warn] duplicate episode {row['episode']}: chose {row['chosen']} from {', '.join(row['candidates'])}")
    if missing:
        print(f"[warn] missing episodes: {', '.join(map(str, missing))}")


def build_manifest(args: argparse.Namespace) -> int:
    input_dir = _resolve(args.input_dir)
    output_path = _resolve(args.output) if args.output else None
    json_report, md_report = _report_paths(args.title, args.season, output_path)
    validation_errors: list[str] = []

    try:
        matched, ignored = _scan_input_dir(input_dir, args.season)
        selected, duplicates = _choose_episodes(matched)
        missing = _missing_episodes(selected, args.expected_episodes)
        manifest = [_manifest_item(row, args) for row in selected]
    except Exception as exc:
        report = _build_report(
            mode="dry-run" if args.dry_run else "build",
            input_dir=input_dir,
            manifest_output=output_path,
            scanned_files=0,
            matched_files=[],
            ignored_files=[],
            duplicate_episodes=[],
            missing_episodes=[],
            validation_errors=[str(exc)],
        )
        _write_report(json_report, md_report, report)
        print(f"[error] {exc}", file=sys.stderr)
        return 1

    if not selected:
        validation_errors.append("no subtitle files matched")
    if output_path is None and not args.dry_run:
        validation_errors.append("--output is required unless --dry-run is used")

    report = _build_report(
        mode="dry-run" if args.dry_run else "build",
        input_dir=input_dir,
        manifest_output=output_path,
        scanned_files=len(matched) + len(ignored),
        matched_files=selected,
        ignored_files=ignored,
        duplicate_episodes=duplicates,
        missing_episodes=missing,
        validation_errors=validation_errors,
    )

    _print_scan_table(selected, ignored, duplicates, missing)
    if not args.dry_run and not validation_errors and output_path:
        _write_json(output_path, manifest)
        print(f"[ok] manifest wrote: {output_path}")
    elif args.dry_run:
        print("[ok] dry-run: manifest not written")

    _write_report(json_report, md_report, report)
    print(f"[ok] report json wrote: {json_report}")
    print(f"[ok] report md wrote: {md_report}")
    return 1 if validation_errors else 0


def validate_manifest(args: argparse.Namespace) -> int:
    manifest_path = _resolve(args.manifest)
    errors: list[str] = []
    duplicate_episodes: list[dict[str, Any]] = []
    matched_rows: list[dict[str, Any]] = []
    title = None
    season = None

    try:
        payload = _read_json(manifest_path)
        if not isinstance(payload, list):
            raise ValueError("manifest root must be a JSON array")
    except Exception as exc:
        payload = []
        errors.append(f"manifest could not be read: {exc}")

    seen: dict[tuple[str, int, int], int] = {}
    required = ("title", "season", "episode", "input", "profile")
    for index, item in enumerate(payload, start=1):
        if not isinstance(item, dict):
            errors.append(f"item {index}: must be an object")
            continue
        if title is None:
            title = str(item.get("title") or "")
        if season is None and item.get("season") is not None:
            try:
                season = int(item.get("season"))
            except Exception:
                season = None
        for key in required:
            if key not in item or str(item.get(key)).strip() == "":
                errors.append(f"item {index}: missing {key}")
        try:
            item_season = int(item.get("season"))
            item_episode = int(item.get("episode"))
            key = (str(item.get("title")), item_season, item_episode)
            seen[key] = seen.get(key, 0) + 1
            input_path = _resolve(item.get("input", ""))
            if not input_path.exists():
                errors.append(f"item {index}: input not found: {input_path}")
            title_glossary = item.get("title_glossary")
            if title_glossary and not _resolve(title_glossary).exists():
                errors.append(f"item {index}: title_glossary not found: {_resolve(title_glossary)}")
            matched_rows.append(
                {
                    "filename": Path(str(item.get("input"))).name,
                    "file": str(input_path),
                    "season": item_season,
                    "episode": item_episode,
                    "size": input_path.stat().st_size if input_path.exists() else 0,
                    "pattern": "manifest",
                }
            )
        except Exception as exc:
            errors.append(f"item {index}: invalid season/episode/input: {exc}")

    for (dup_title, dup_season, dup_episode), count in sorted(seen.items()):
        if count > 1:
            errors.append(f"duplicate episode: {dup_title} S{dup_season:02d}E{dup_episode:02d}")
            duplicate_episodes.append({"title": dup_title, "season": dup_season, "episode": dup_episode, "count": count})

    missing = _missing_episodes(matched_rows, args.expected_episodes)
    json_report, md_report = _report_paths(title, season, manifest_path)
    report = _build_report(
        mode="validate",
        input_dir=None,
        manifest_output=manifest_path,
        scanned_files=len(payload),
        matched_files=matched_rows,
        ignored_files=[],
        duplicate_episodes=duplicate_episodes,
        missing_episodes=missing,
        validation_errors=errors,
    )
    _write_report(json_report, md_report, report)

    if errors:
        print("[error] manifest validation failed")
        for error in errors:
            print(f"- {error}")
        return 1
    print(f"[ok] manifest valid: {manifest_path}")
    print(f"[ok] report json wrote: {json_report}")
    print(f"[ok] report md wrote: {md_report}")
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Build or validate batch subtitle manifests from SRT folders.")
    parser.add_argument("--input-dir", help="Folder containing source SRT files.")
    parser.add_argument("--title", help="Title slug, for example the_wire.")
    parser.add_argument("--season", type=int, help="Season number used for matching and manifest items.")
    parser.add_argument("--profile", default="default", help="Subtitle profile.")
    parser.add_argument("--language", default="tr", help="Target subtitle language.")
    parser.add_argument("--title-glossary", default="", help="Optional title glossary path.")
    parser.add_argument("--polish-model", default="qwen3:8b", help="Ollama polish model.")
    parser.add_argument("--device", default="cuda", help="Translation device.")
    parser.add_argument("--source", default="ai-local", help="Library source label.")
    parser.add_argument("--quality-pipeline", action=argparse.BooleanOptionalAction, default=False, help="Enable the modular quality pipeline in generated items.")
    parser.add_argument("--risk-threshold", type=int, default=55, help="Quality pipeline risk threshold.")
    parser.add_argument("--skip-backtranslation", action=argparse.BooleanOptionalAction, default=False, help="Skip optional quality back-translation stage.")
    parser.add_argument("--output", help="Manifest output path.")
    parser.add_argument("--expected-episodes", type=int, help="Report missing episodes from 1..N.")
    parser.add_argument("--dry-run", action="store_true", help="Scan and report without writing a manifest.")
    parser.add_argument("--manifest", help="Manifest path for validation.")
    parser.add_argument("--validate", action="store_true", help="Validate an existing manifest.")
    return parser


def main() -> int:
    args = build_parser().parse_args()
    if args.validate:
        if not args.manifest:
            print("[error] --manifest is required with --validate", file=sys.stderr)
            return 2
        return validate_manifest(args)
    missing = [name for name in ("input_dir", "title", "season") if getattr(args, name) in (None, "")]
    if missing:
        print(f"[error] missing required args for build: {', '.join('--' + name.replace('_', '-') for name in missing)}", file=sys.stderr)
        return 2
    return build_manifest(args)


if __name__ == "__main__":
    raise SystemExit(main())
