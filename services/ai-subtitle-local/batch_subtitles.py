from __future__ import annotations

import argparse
from datetime import datetime, timezone
import json
from pathlib import Path
import subprocess
import sys
import time
from typing import Any

from process_subtitle import DEFAULT_TRANSLATION_MODEL
from subtitle_cache import build_cache_key, list_cache_entries, restore_cache_entry, validate_cache_entry
from subtitle_io import read_subtitle
from subtitle_library import build_quality


LAB_ROOT = Path(__file__).resolve().parent
BATCH_ROOT = LAB_ROOT / "batch"
REPORTS_ROOT = BATCH_ROOT / "reports"
OUTPUT_ROOT = LAB_ROOT / "output" / "batch"
LIBRARY_ROOT = LAB_ROOT / "library" / "subtitles"


def _resolve(path: str | Path) -> Path:
    value = Path(path)
    if value.is_absolute():
        return value
    return LAB_ROOT / value


def _safe_slug(value: str) -> str:
    return "".join(char.lower() if char.isalnum() else "_" for char in value).strip("_") or "unknown"


def _episode_code(season: int, episode: int) -> str:
    return f"s{season:02d}e{episode:02d}"


def _batch_output_path(item: dict[str, Any]) -> Path:
    title = _safe_slug(str(item["title"]))
    language = str(item.get("language") or "tr")
    season = int(item["season"])
    episode = int(item["episode"])
    return OUTPUT_ROOT / title / f"{_episode_code(season, episode)}.{language}.ai.srt"


def _batch_benchmark_path(item: dict[str, Any]) -> Path:
    output = _batch_output_path(item)
    return output.with_suffix(".benchmark.json")


def _library_subtitle_path(item: dict[str, Any]) -> Path:
    title = _safe_slug(str(item["title"]))
    season = int(item["season"])
    episode = int(item["episode"])
    language = _safe_slug(str(item.get("language") or "tr"))
    source = str(item.get("source") or "ai-local")
    source_part = "ai" if source.startswith("ai") else _safe_slug(source)
    return LIBRARY_ROOT / title / f"season_{season:02d}" / f"episode_{episode:02d}" / f"{language}.{source_part}.srt"


def _manifest_report_paths(manifest_path: Path) -> tuple[Path, Path]:
    stem = manifest_path.stem
    return REPORTS_ROOT / f"{stem}.report.json", REPORTS_ROOT / f"{stem}.report.md"


def _load_manifest(path: Path) -> list[dict[str, Any]]:
    if not path.exists():
        raise FileNotFoundError(f"manifest not found: {path}")
    payload = json.loads(path.read_text(encoding="utf-8-sig"))
    if not isinstance(payload, list):
        raise ValueError("manifest root must be a JSON array")
    normalized: list[dict[str, Any]] = []
    required = ("title", "season", "episode", "input")
    for index, item in enumerate(payload, start=1):
        if not isinstance(item, dict):
            raise ValueError(f"manifest item {index} must be an object")
        missing = [key for key in required if key not in item or str(item.get(key)).strip() == ""]
        if missing:
            raise ValueError(f"manifest item {index} missing: {', '.join(missing)}")
        clean = dict(item)
        clean.setdefault("language", "tr")
        clean.setdefault("profile", "default")
        clean.setdefault("title_glossary", None)
        clean.setdefault("polish_model", "qwen3:8b")
        clean.setdefault("device", "cuda")
        clean.setdefault("source", "ai-local")
        clean.setdefault("source_lang", "eng_Latn")
        clean.setdefault("target_lang", "tur_Latn")
        clean.setdefault("translation_model", DEFAULT_TRANSLATION_MODEL)
        normalized.append(clean)
    return normalized


def _write_json(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def _read_json_optional(path: Path) -> dict[str, Any]:
    if not path.exists():
        return {}
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return {}
    return payload if isinstance(payload, dict) else {}


def _safe_remove_generated_output(path: Path) -> None:
    if not path.exists():
        return
    resolved = path.resolve()
    output_root = OUTPUT_ROOT.resolve()
    try:
        resolved.relative_to(output_root)
    except ValueError:
        raise ValueError(f"refusing to remove non-batch output: {path}")
    path.unlink()


def _comparable_fingerprint(fingerprint: dict[str, Any]) -> dict[str, Any]:
    ignored = {"input_filename", "title_glossary_path"}
    return {key: value for key, value in fingerprint.items() if key not in ignored}


def _find_compatible_cache_entry(cache_dir: str, fingerprint: dict[str, Any], source_cues: list[Any]) -> tuple[str, str]:
    target = _comparable_fingerprint(fingerprint)
    for metadata in list_cache_entries(cache_dir):
        cache_key = str(metadata.get("cache_key") or "")
        cached_fingerprint = metadata.get("fingerprint")
        if not cache_key or not isinstance(cached_fingerprint, dict):
            continue
        if _comparable_fingerprint(cached_fingerprint) != target:
            continue
        valid, reason = validate_cache_entry(cache_dir, cache_key, source_cues)
        if valid:
            return cache_key, "compatible_content_ok"
        return "", f"compatible_cache_invalid:{reason}"
    return "", "metadata_missing"


def _cache_state(item: dict[str, Any], input_path: Path, cache_dir: str) -> tuple[str, bool, str]:
    try:
        source_cues = read_subtitle(input_path)
        result = build_cache_key(
            input_path=input_path,
            profile=str(item.get("profile") or "default"),
            title=str(item.get("title") or ""),
            title_glossary=item.get("title_glossary"),
            source_lang=str(item.get("source_lang") or "eng_Latn"),
            target_lang=str(item.get("target_lang") or "tur_Latn"),
            translation_model=str(item.get("translation_model") or DEFAULT_TRANSLATION_MODEL),
            polish_model=str(item.get("polish_model") or "qwen3:8b"),
            postprocess=True,
            corrections=True,
            skip_polish=False,
            skip_qa=False,
            max_cues=item.get("max_cues"),
            quality_pipeline=bool(item.get("quality_pipeline")),
        )
        valid, reason = validate_cache_entry(cache_dir, result.key, source_cues)
        if not valid:
            compatible_key, compatible_reason = _find_compatible_cache_entry(cache_dir, result.fingerprint, source_cues)
            if compatible_key:
                return compatible_key, True, compatible_reason
        return result.key, valid, reason
    except Exception as exc:
        return "", False, str(exc)


def _write_cache_restore_benchmark(
    benchmark_path: Path,
    input_path: Path,
    output_path: Path,
    cache_key: str,
    cache_reason: str,
    started_at: float,
) -> dict[str, Any]:
    source_cues = read_subtitle(input_path)
    quality = build_quality(output_path)
    total_seconds = round(time.perf_counter() - started_at, 3)
    benchmark = {
        "input": str(input_path),
        "output": str(output_path),
        "cue_count": quality.get("cue_count", 0),
        "input_cue_count": len(source_cues),
        "translate_seconds": 0,
        "polish_seconds": 0,
        "qa_report_seconds": 0,
        "qa_fix_seconds": 0,
        "postprocess_seconds": 0,
        "correction_seconds": 0,
        "total_seconds": total_seconds,
        "average_cues_per_second": round((quality.get("cue_count", 0) or 0) / total_seconds, 3) if total_seconds > 0 else 0,
        "qa_issues_found": 0,
        "fixed_cues": 0,
        "kept_raw_cues": 0,
        "structure_errors": quality.get("structure_errors", []),
        "reasoning_leaks": quality.get("reasoning_leaks", 0),
        "mojibake_warnings": quality.get("mojibake_warnings", []),
        "cache_hit": True,
        "cache_key": cache_key,
        "cache_source": str(Path("cache/subtitles") / cache_key / "final.srt"),
        "cache_saved": False,
        "cache_message": cache_reason,
        "status": "ok",
    }
    _write_json(benchmark_path, benchmark)
    return benchmark


def _run_command(command: list[str]) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        command,
        cwd=str(LAB_ROOT),
        text=True,
        encoding="utf-8",
        errors="replace",
        capture_output=True,
    )


def _process_command(item: dict[str, Any], output_path: Path, benchmark_path: Path, args: argparse.Namespace) -> list[str]:
    command = [
        sys.executable,
        "process_subtitle.py",
        "--input",
        str(item["input"]),
        "--output",
        str(output_path),
        "--device",
        str(item.get("device") or "cuda"),
        "--polish-model",
        str(item.get("polish_model") or "qwen3:8b"),
        "--profile",
        str(item.get("profile") or "default"),
        "--title",
        str(item.get("title")),
        "--postprocess",
        "--corrections",
        "--benchmark-report",
        str(benchmark_path),
    ]
    title_glossary = item.get("title_glossary")
    if title_glossary:
        command.extend(["--title-glossary", str(title_glossary)])
    if item.get("source_lang"):
        command.extend(["--source-lang", str(item["source_lang"])])
    if item.get("target_lang"):
        command.extend(["--target-lang", str(item["target_lang"])])
    if item.get("translation_model"):
        command.extend(["--translation-model", str(item["translation_model"])])
    if item.get("batch_size"):
        command.extend(["--batch-size", str(item["batch_size"])])
    if item.get("quality_pipeline"):
        command.append("--quality-pipeline")
    if item.get("risk_threshold"):
        command.extend(["--risk-threshold", str(item["risk_threshold"])])
    if item.get("skip_backtranslation"):
        command.append("--skip-backtranslation")
    if args.cache:
        command.append("--cache")
    if args.force:
        command.append("--force")
    if getattr(args, "resume", False):
        command.append("--resume")
    max_cues = item.get("max_cues")
    if max_cues:
        command.extend(["--max-cues", str(max_cues)])
    return command


def _export_command(item: dict[str, Any], output_path: Path, benchmark_path: Path, cache_key: str) -> list[str]:
    return [
        sys.executable,
        "subtitle_library.py",
        "export",
        "--input",
        str(output_path),
        "--title",
        str(item["title"]),
        "--season",
        str(item["season"]),
        "--episode",
        str(item["episode"]),
        "--language",
        str(item.get("language") or "tr"),
        "--source",
        str(item.get("source") or "ai-local"),
        "--profile",
        str(item.get("profile") or "default"),
        "--cache-key",
        cache_key,
        "--benchmark",
        str(benchmark_path),
    ]


def _episode_report_base(item: dict[str, Any], input_path: Path, output_path: Path, cache_key: str, cache_hit: bool) -> dict[str, Any]:
    return {
        "title": item.get("title"),
        "season": int(item.get("season")),
        "episode": int(item.get("episode")),
        "input": str(input_path),
        "output": str(output_path),
        "cache_key": cache_key,
        "cache_hit": cache_hit,
        "library_exported": False,
        "cue_count": 0,
        "structure_errors": [],
        "mojibake_warnings": [],
        "reasoning_leaks": 0,
        "status": "pending",
        "error": "",
    }


def _quality_into_report(row: dict[str, Any], output_path: Path, benchmark: dict[str, Any] | None = None) -> None:
    if output_path.exists():
        quality = build_quality(output_path)
        row["cue_count"] = quality.get("cue_count", 0)
        row["structure_errors"] = quality.get("structure_errors", [])
        row["mojibake_warnings"] = quality.get("mojibake_warnings", [])
        row["reasoning_leaks"] = quality.get("reasoning_leaks", 0)
    if benchmark:
        row["cache_hit"] = bool(benchmark.get("cache_hit"))
        row["benchmark_status"] = benchmark.get("status")
        row["total_seconds"] = benchmark.get("total_seconds", 0)


def _summarize(rows: list[dict[str, Any]], started_at: float) -> dict[str, Any]:
    return {
        "total_items": len(rows),
        "completed": sum(1 for row in rows if row.get("status") == "completed"),
        "skipped": sum(1 for row in rows if row.get("status") == "skipped"),
        "failed": sum(1 for row in rows if row.get("status") == "failed"),
        "cache_hits": sum(1 for row in rows if row.get("cache_hit") is True),
        "cache_misses": sum(1 for row in rows if row.get("cache_hit") is False),
        "exported": sum(1 for row in rows if row.get("library_exported") is True),
        "total_seconds": round(time.perf_counter() - started_at, 3),
    }


def _write_markdown(path: Path, report: dict[str, Any]) -> None:
    summary = report["summary"]
    lines = [
        "# Batch Subtitle Report",
        "",
        f"- Manifest: `{report['manifest']}`",
        f"- Total items: `{summary['total_items']}`",
        f"- Completed: `{summary['completed']}`",
        f"- Skipped: `{summary['skipped']}`",
        f"- Failed: `{summary['failed']}`",
        f"- Cache hits: `{summary['cache_hits']}`",
        f"- Cache misses: `{summary['cache_misses']}`",
        f"- Exported: `{summary['exported']}`",
        f"- Total seconds: `{summary['total_seconds']}`",
        "",
        "| Episode | Status | Cache | Exported | Cues | Errors | Output |",
        "| --- | --- | --- | --- | ---: | --- | --- |",
    ]
    for row in report["per_episode"]:
        episode = f"{row['title']} S{int(row['season']):02d}E{int(row['episode']):02d}"
        errors = row.get("error") or "; ".join(row.get("structure_errors") or [])
        lines.append(
            f"| {episode} | {row.get('status')} | {row.get('cache_hit')} | "
            f"{row.get('library_exported')} | {row.get('cue_count', 0)} | "
            f"{errors or '-'} | `{row.get('output')}` |"
        )
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def _write_report(json_path: Path, md_path: Path, manifest_path: Path, rows: list[dict[str, Any]], started_at: float, dry_run: bool) -> dict[str, Any]:
    report = {
        "manifest": str(manifest_path),
        "dry_run": dry_run,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "summary": _summarize(rows, started_at),
        "per_episode": rows,
    }
    _write_json(json_path, report)
    _write_markdown(md_path, report)
    return report


def _run_dry_item(item: dict[str, Any], args: argparse.Namespace) -> dict[str, Any]:
    input_path = _resolve(item["input"])
    output_path = _batch_output_path(item)
    library_path = _library_subtitle_path(item)
    cache_key = ""
    cache_hit = False
    cache_reason = ""
    row = _episode_report_base(item, input_path, output_path, cache_key, cache_hit)
    row["output"] = str(output_path)
    row["library_path"] = str(library_path)
    row["input_exists"] = input_path.exists()
    row["library_exists"] = library_path.exists()
    if input_path.exists():
        cache_key, cache_hit, cache_reason = _cache_state(item, input_path, args.cache_dir)
        row["cache_key"] = cache_key
        row["cache_hit"] = cache_hit
        row["cache_reason"] = cache_reason
        row["status"] = "dry_run"
    else:
        row["status"] = "failed"
        row["error"] = f"input not found: {input_path}"
    return row


def _run_item(item: dict[str, Any], args: argparse.Namespace) -> dict[str, Any]:
    input_path = _resolve(item["input"])
    output_path = _batch_output_path(item)
    benchmark_path = _batch_benchmark_path(item)
    library_path = _library_subtitle_path(item)
    cache_key = ""
    cache_hit = False
    cache_reason = ""
    row = _episode_report_base(item, input_path, output_path, cache_key, cache_hit)
    row["library_path"] = str(library_path)

    if not input_path.exists():
        row["status"] = "failed"
        row["error"] = f"input not found: {input_path}"
        return row

    cache_key, cache_hit, cache_reason = _cache_state(item, input_path, args.cache_dir)
    row["cache_key"] = cache_key
    row["cache_hit"] = cache_hit
    row["cache_reason"] = cache_reason

    if args.only_missing and library_path.exists():
        row["status"] = "skipped"
        row["library_exported"] = True
        _quality_into_report(row, library_path)
        return row

    if output_path.exists() and not args.force and not getattr(args, "resume", False):
        _safe_remove_generated_output(output_path)
    elif output_path.exists() and getattr(args, "resume", False):
        row["resume_existing_output"] = True
    if benchmark_path.exists() and not args.force and not getattr(args, "resume", False):
        _safe_remove_generated_output(benchmark_path)
    elif benchmark_path.exists() and getattr(args, "resume", False):
        row["resume_existing_benchmark"] = True

    output_path.parent.mkdir(parents=True, exist_ok=True)
    if args.cache and cache_hit and cache_reason == "compatible_content_ok":
        restore_started = time.perf_counter()
        restore_cache_entry(args.cache_dir, cache_key, output_path)
        benchmark = _write_cache_restore_benchmark(
            benchmark_path,
            input_path,
            output_path,
            cache_key,
            cache_reason,
            restore_started,
        )
        row["process_stdout"] = f"[cache] compatible hit: {cache_key}\n[final] wrote from cache: {output_path}\n"
        row["process_stderr"] = ""
        _quality_into_report(row, output_path, benchmark)
        blockers = []
        if row["structure_errors"]:
            blockers.append(f"structure_errors: {len(row['structure_errors'])}")
        if row["mojibake_warnings"]:
            blockers.append(f"mojibake_warnings: {len(row['mojibake_warnings'])}")
        if int(row["reasoning_leaks"] or 0) > 0:
            blockers.append(f"reasoning_leaks: {row['reasoning_leaks']}")
        if blockers:
            row["status"] = "failed"
            row["error"] = "quality blocked export: " + ", ".join(blockers)
            return row

        if args.export_library:
            export_result = _run_command(_export_command(item, output_path, benchmark_path, cache_key))
            row["export_stdout"] = export_result.stdout[-4000:]
            row["export_stderr"] = export_result.stderr[-4000:]
            if export_result.returncode != 0:
                row["status"] = "failed"
                row["error"] = (export_result.stderr or export_result.stdout or f"library export failed: {export_result.returncode}").strip()
                return row
            row["library_exported"] = True
        row["status"] = "completed"
        return row

    process_result = _run_command(_process_command(item, output_path, benchmark_path, args))
    row["process_stdout"] = process_result.stdout[-4000:]
    row["process_stderr"] = process_result.stderr[-4000:]
    benchmark = _read_json_optional(benchmark_path)
    if process_result.returncode != 0:
        row["status"] = "failed"
        row["error"] = (process_result.stderr or process_result.stdout or f"process_subtitle failed: {process_result.returncode}").strip()
        _quality_into_report(row, output_path, benchmark)
        return row

    _quality_into_report(row, output_path, benchmark)
    blockers = []
    if row["structure_errors"]:
        blockers.append(f"structure_errors: {len(row['structure_errors'])}")
    if row["mojibake_warnings"]:
        blockers.append(f"mojibake_warnings: {len(row['mojibake_warnings'])}")
    if int(row["reasoning_leaks"] or 0) > 0:
        blockers.append(f"reasoning_leaks: {row['reasoning_leaks']}")
    if blockers:
        row["status"] = "failed"
        row["error"] = "quality blocked export: " + ", ".join(blockers)
        return row

    if args.export_library:
        export_result = _run_command(_export_command(item, output_path, benchmark_path, cache_key))
        row["export_stdout"] = export_result.stdout[-4000:]
        row["export_stderr"] = export_result.stderr[-4000:]
        if export_result.returncode != 0:
            row["status"] = "failed"
            row["error"] = (export_result.stderr or export_result.stdout or f"library export failed: {export_result.returncode}").strip()
            return row
        row["library_exported"] = True

    row["status"] = "completed"
    return row


def run_batch(args: argparse.Namespace) -> int:
    started_at = time.perf_counter()
    manifest_path = _resolve(args.manifest)
    json_report_path, md_report_path = _manifest_report_paths(manifest_path)

    try:
        items = _load_manifest(manifest_path)
    except Exception as exc:
        print(f"[error] manifest could not be loaded: {exc}", file=sys.stderr)
        return 2

    rows: list[dict[str, Any]] = []
    for item in items:
        label = f"{item['title']} S{int(item['season']):02d}E{int(item['episode']):02d}"
        print(f"[batch] {label}")
        try:
            row = _run_dry_item(item, args) if args.dry_run else _run_item(item, args)
        except Exception as exc:
            row = _episode_report_base(item, _resolve(item["input"]), _batch_output_path(item), "", False)
            row["status"] = "failed"
            row["error"] = str(exc)
        rows.append(row)
        print(f"[batch] {label}: {row['status']}")

    report = _write_report(json_report_path, md_report_path, manifest_path, rows, started_at, args.dry_run)
    print(f"[ok] report json wrote: {json_report_path}")
    print(f"[ok] report md wrote: {md_report_path}")
    print(
        "[ok] summary: "
        f"completed={report['summary']['completed']} "
        f"skipped={report['summary']['skipped']} "
        f"failed={report['summary']['failed']} "
        f"cache_hits={report['summary']['cache_hits']} "
        f"exported={report['summary']['exported']}"
    )
    return 1 if report["summary"]["failed"] else 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Run multiple subtitle jobs from a JSON manifest.")
    parser.add_argument("--manifest", required=True, help="Batch manifest JSON path.")
    parser.add_argument("--cache", action="store_true", help="Pass --cache to process_subtitle.py.")
    parser.add_argument("--cache-dir", default="cache/subtitles", help="Subtitle cache directory.")
    parser.add_argument("--export-library", action="store_true", help="Export clean final subtitles to library.")
    parser.add_argument("--dry-run", action="store_true", help="Inspect inputs/cache/library state without processing.")
    parser.add_argument("--force", action="store_true", help="Regenerate and overwrite batch outputs.")
    parser.add_argument("--resume", action="store_true", help="Pass --resume to process_subtitle.py and keep valid intermediates.")
    parser.add_argument("--only-missing", action="store_true", help="Skip episodes already exported in library.")
    return parser


def main() -> int:
    return run_batch(build_parser().parse_args())


if __name__ == "__main__":
    raise SystemExit(main())
