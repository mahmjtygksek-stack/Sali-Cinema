from __future__ import annotations

import argparse
from datetime import datetime, timezone
import json
from pathlib import Path
import sys
import time
from typing import Any

import batch_subtitles
import manifest_builder


LAB_ROOT = Path(__file__).resolve().parent
RUNS_ROOT = LAB_ROOT / "runs"


def _resolve(path: str | Path) -> Path:
    value = Path(path)
    if value.is_absolute():
        return value
    return LAB_ROOT / value


def _safe_slug(value: str) -> str:
    return "".join(char.lower() if char.isalnum() else "_" for char in value).strip("_") or "unknown"


def _write_json(path: Path, payload: dict[str, Any] | list[dict[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def _read_json(path: Path) -> dict[str, Any]:
    payload = json.loads(path.read_text(encoding="utf-8-sig"))
    if not isinstance(payload, dict):
        raise ValueError(f"config must be a JSON object: {path}")
    return payload


def _unique_run_dir(title: str, season: int) -> Path:
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    base = RUNS_ROOT / f"{_safe_slug(title)}_s{season:02d}_{stamp}"
    if not base.exists():
        base.mkdir(parents=True, exist_ok=False)
        return base
    for index in range(2, 100):
        candidate = RUNS_ROOT / f"{_safe_slug(title)}_s{season:02d}_{stamp}_{index}"
        if not candidate.exists():
            candidate.mkdir(parents=True, exist_ok=False)
            return candidate
    raise RuntimeError("could not create unique run directory")


def _manifest_item(row: dict[str, Any], args: argparse.Namespace) -> dict[str, Any]:
    return manifest_builder._manifest_item(
        row,
        argparse.Namespace(
            title=args.title,
            language=args.language,
            profile=args.profile,
            title_glossary=args.title_glossary,
            polish_model=args.polish_model,
            device=args.device,
            source=args.source,
            quality_pipeline=getattr(args, "quality_pipeline", False),
            risk_threshold=getattr(args, "risk_threshold", 55),
            skip_backtranslation=getattr(args, "skip_backtranslation", False),
        ),
    )


def _validate_manifest_items(items: list[dict[str, Any]]) -> list[str]:
    errors: list[str] = []
    required = ("title", "season", "episode", "input", "profile")
    seen: set[tuple[str, int, int]] = set()

    for index, item in enumerate(items, start=1):
        for key in required:
            if key not in item or str(item.get(key)).strip() == "":
                errors.append(f"item {index}: missing {key}")
        try:
            key = (str(item["title"]), int(item["season"]), int(item["episode"]))
        except Exception as exc:
            errors.append(f"item {index}: invalid title/season/episode: {exc}")
            continue
        if key in seen:
            errors.append(f"duplicate episode: {key[0]} S{key[1]:02d}E{key[2]:02d}")
        seen.add(key)

        input_path = _resolve(item.get("input", ""))
        if not input_path.exists():
            errors.append(f"item {index}: input not found: {input_path}")
        title_glossary = item.get("title_glossary")
        if title_glossary and not _resolve(title_glossary).exists():
            errors.append(f"item {index}: title_glossary not found: {_resolve(title_glossary)}")
    return errors


def _build_manifest_stage(args: argparse.Namespace, run_dir: Path) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    input_dir = _resolve(args.input_dir)
    manifest_path = run_dir / "manifest.json"

    try:
        matched, ignored = manifest_builder._scan_input_dir(input_dir, args.season)
        selected, duplicates = manifest_builder._choose_episodes(matched)
        missing = manifest_builder._missing_episodes(selected, args.expected_episodes)
        validation_errors = []
        episode_filter = getattr(args, "episode", None)
        if episode_filter not in (None, ""):
            selected = [row for row in selected if int(row.get("episode", 0)) == int(episode_filter)]
            duplicates = [row for row in duplicates if int(row.get("episode", 0)) == int(episode_filter)]
            missing = []
            if not selected:
                validation_errors.append(f"episode filter found no match: E{int(episode_filter):02d}")

        items = [_manifest_item(row, args) for row in selected]
        if not selected:
            validation_errors.append("no subtitle files matched")
        validation_errors.extend(_validate_manifest_items(items))
    except Exception as exc:
        items = []
        selected = []
        ignored = []
        duplicates = []
        missing = []
        validation_errors = [str(exc)]

    _write_json(manifest_path, items)
    report = manifest_builder._build_report(
        mode="dry-run" if args.dry_run else "build",
        input_dir=input_dir,
        manifest_output=manifest_path,
        scanned_files=len(selected) + len(ignored),
        matched_files=selected,
        ignored_files=ignored,
        duplicate_episodes=duplicates,
        missing_episodes=missing,
        validation_errors=validation_errors,
    )
    _write_json(run_dir / "manifest.report.json", report)
    return items, report


def _batch_args(args: argparse.Namespace) -> argparse.Namespace:
    return argparse.Namespace(
        manifest="",
        cache=bool(args.cache),
        cache_dir=args.cache_dir,
        export_library=bool(args.export_library),
        dry_run=bool(args.dry_run),
        force=bool(args.force),
        resume=bool(getattr(args, "resume", False)),
        only_missing=bool(args.only_missing),
    )


def _run_batch_stage(
    items: list[dict[str, Any]],
    args: argparse.Namespace,
    run_dir: Path,
    manifest_path: Path,
    started_at: float,
) -> dict[str, Any]:
    rows: list[dict[str, Any]] = []
    batch_args = _batch_args(args)

    for item in items:
        label = f"{item['title']} S{int(item['season']):02d}E{int(item['episode']):02d}"
        print(f"[season] {label}")
        try:
            row = batch_subtitles._run_dry_item(item, batch_args) if args.dry_run else batch_subtitles._run_item(item, batch_args)
        except Exception as exc:
            row = batch_subtitles._episode_report_base(
                item,
                batch_subtitles._resolve(item["input"]),
                batch_subtitles._batch_output_path(item),
                "",
                False,
            )
            row["status"] = "failed"
            row["error"] = str(exc)
        rows.append(row)
        print(f"[season] {label}: {row['status']}")

    return batch_subtitles._write_report(
        run_dir / "batch.report.json",
        run_dir / "batch.report.md",
        manifest_path,
        rows,
        started_at,
        args.dry_run,
    )


def _count_issue_items(rows: list[dict[str, Any]], key: str) -> int:
    total = 0
    for row in rows:
        value = row.get(key)
        if isinstance(value, list):
            total += len(value)
        elif isinstance(value, int):
            total += value
    return total


def _season_summary(
    args: argparse.Namespace,
    run_dir: Path,
    manifest_path: Path,
    manifest_report: dict[str, Any],
    batch_report: dict[str, Any] | None,
    started_at: float,
) -> dict[str, Any]:
    manifest_errors = manifest_report.get("validation_errors") or []
    rows = (batch_report or {}).get("per_episode", [])
    summary = (batch_report or {}).get("summary", {})
    failed = int(summary.get("failed", 0) or 0)
    status = "dry_run" if args.dry_run and not manifest_errors and failed == 0 else "ok"
    if manifest_errors or failed > 0:
        status = "failed"

    return {
        "preset_id": getattr(args, "preset_id", "") or "",
        "config_path": getattr(args, "config_path", "") or "",
        "title_config_path": getattr(args, "title_config_path", "") or "",
        "title": args.title,
        "season": args.season,
        "status": status,
        "dry_run": bool(args.dry_run),
        "created_at": datetime.now(timezone.utc).isoformat(),
        "total_items": int(summary.get("total_items", len(rows)) or 0),
        "completed": int(summary.get("completed", 0) or 0),
        "skipped": int(summary.get("skipped", 0) or 0),
        "failed": failed,
        "cache_hits": int(summary.get("cache_hits", 0) or 0),
        "cache_misses": int(summary.get("cache_misses", 0) or 0),
        "exported": int(summary.get("exported", 0) or 0),
        "total_cues": sum(int(row.get("cue_count", 0) or 0) for row in rows),
        "structure_errors": _count_issue_items(rows, "structure_errors"),
        "mojibake_warnings": _count_issue_items(rows, "mojibake_warnings"),
        "reasoning_leaks": _count_issue_items(rows, "reasoning_leaks"),
        "manifest_errors": manifest_errors,
        "total_seconds": round(time.perf_counter() - started_at, 3),
        "run_dir": str(run_dir),
        "manifest_path": str(manifest_path),
        "manifest_report_path": str(run_dir / "manifest.report.json"),
        "batch_report_path": str(run_dir / "batch.report.json") if batch_report else "",
        "episodes": rows,
    }


def _write_summary_markdown(path: Path, summary: dict[str, Any]) -> None:
    lines = [
        "# Sali AI Subtitle Season Run",
        "",
        f"- Title: `{summary['title']}`",
        f"- Season: `{summary['season']}`",
        f"- Status: `{summary['status']}`",
        f"- Episodes found: `{summary['total_items']}`",
        f"- Completed: `{summary['completed']}`",
        f"- Skipped: `{summary['skipped']}`",
        f"- Failed: `{summary['failed']}`",
        f"- Cache hits: `{summary['cache_hits']}`",
        f"- Cache misses: `{summary['cache_misses']}`",
        f"- Exported: `{summary['exported']}`",
        f"- Total cues: `{summary['total_cues']}`",
        f"- Errors: `structure={summary['structure_errors']}, mojibake={summary['mojibake_warnings']}, reasoning={summary['reasoning_leaks']}`",
        f"- Run dir: `{summary['run_dir']}`",
        "",
        "| Episode | Input | Status | Cache | Export | Cue Count | Issues |",
        "| ---: | --- | --- | --- | --- | ---: | --- |",
    ]
    for row in summary.get("episodes", []):
        issues = []
        if row.get("error"):
            issues.append(str(row["error"]))
        if row.get("structure_errors"):
            issues.append(f"structure:{len(row['structure_errors'])}")
        if row.get("mojibake_warnings"):
            issues.append(f"mojibake:{len(row['mojibake_warnings'])}")
        if int(row.get("reasoning_leaks") or 0) > 0:
            issues.append(f"reasoning:{row.get('reasoning_leaks')}")
        lines.append(
            f"| {int(row.get('episode', 0)):02d} | `{row.get('input', '')}` | {row.get('status')} | "
            f"{row.get('cache_hit')} | {row.get('library_exported')} | {row.get('cue_count', 0)} | "
            f"{'; '.join(issues) or '-'} |"
        )
    if summary.get("manifest_errors"):
        lines.extend(["", "## Manifest Errors", ""])
        lines.extend(f"- {error}" for error in summary["manifest_errors"])
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def run_season(args: argparse.Namespace) -> int:
    started_at = time.perf_counter()
    run_dir = _unique_run_dir(args.title, args.season)
    manifest_path = run_dir / "manifest.json"
    print(f"[season] run dir: {run_dir}")

    items, manifest_report = _build_manifest_stage(args, run_dir)
    if manifest_report.get("validation_errors"):
        summary = _season_summary(args, run_dir, manifest_path, manifest_report, None, started_at)
        _write_json(run_dir / "season.summary.json", summary)
        _write_summary_markdown(run_dir / "season.summary.md", summary)
        print("[error] manifest validation failed", file=sys.stderr)
        print(f"[ok] summary wrote: {run_dir / 'season.summary.json'}")
        return 1

    batch_report = _run_batch_stage(items, args, run_dir, manifest_path, started_at)
    summary = _season_summary(args, run_dir, manifest_path, manifest_report, batch_report, started_at)
    _write_json(run_dir / "season.summary.json", summary)
    _write_summary_markdown(run_dir / "season.summary.md", summary)

    print(f"[ok] manifest wrote: {run_dir / 'manifest.json'}")
    print(f"[ok] manifest report wrote: {run_dir / 'manifest.report.json'}")
    print(f"[ok] batch report wrote: {run_dir / 'batch.report.json'}")
    print(f"[ok] summary wrote: {run_dir / 'season.summary.json'}")
    print(
        "[ok] season summary: "
        f"status={summary['status']} completed={summary['completed']} skipped={summary['skipped']} "
        f"failed={summary['failed']} cache_hits={summary['cache_hits']} exported={summary['exported']}"
    )
    return 0 if summary["status"] in ("ok", "dry_run") else 1


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Build manifest and run a whole subtitle season in one command.")
    parser.add_argument("--config", help="Season preset config path.")
    parser.add_argument("--input-dir", default=None, help="Folder containing source SRT files.")
    parser.add_argument("--title", default=None, help="Title slug, for example the_wire.")
    parser.add_argument("--season", default=None, type=int, help="Season number.")
    parser.add_argument("--profile", default=None, help="Subtitle profile.")
    parser.add_argument("--language", default=None, help="Target subtitle language.")
    parser.add_argument("--title-glossary", default=None, help="Optional title glossary path.")
    parser.add_argument("--polish-model", default=None, help="Ollama polish model.")
    parser.add_argument("--device", default=None, help="Translation device.")
    parser.add_argument("--source", default=None, help="Library source label.")
    parser.add_argument("--quality-pipeline", action=argparse.BooleanOptionalAction, default=None, help="Enable the modular quality pipeline for this season.")
    parser.add_argument("--risk-threshold", type=int, default=None, help="Quality pipeline risk threshold.")
    parser.add_argument("--skip-backtranslation", action=argparse.BooleanOptionalAction, default=None, help="Skip optional quality back-translation stage.")
    parser.add_argument("--episode", type=int, default=None, help="Process only one episode from the scanned season.")
    parser.add_argument("--expected-episodes", type=int, help="Report missing episodes from 1..N.")
    parser.add_argument("--cache", action=argparse.BooleanOptionalAction, default=None, help="Use subtitle cache during batch processing.")
    parser.add_argument("--cache-dir", default="cache/subtitles", help="Subtitle cache directory.")
    parser.add_argument("--export-library", action=argparse.BooleanOptionalAction, default=None, help="Export clean subtitles to library.")
    parser.add_argument("--dry-run", action="store_true", help="Scan, validate, and report cache/library state without producing subtitles.")
    parser.add_argument("--force", action=argparse.BooleanOptionalAction, default=None, help="Regenerate subtitles even when cache exists.")
    parser.add_argument("--resume", action="store_true", default=None, help="Reuse valid intermediate files and continue missing stages.")
    parser.add_argument("--only-missing", action=argparse.BooleanOptionalAction, default=None, help="Skip episodes already present in the subtitle library.")
    return parser


def _pick(cli_value: Any, *fallbacks: Any) -> Any:
    if cli_value not in (None, ""):
        return cli_value
    for value in fallbacks:
        if value not in (None, ""):
            return value
    return None


def resolve_config_args(args: argparse.Namespace) -> argparse.Namespace:
    season_config: dict[str, Any] = {}
    title_config: dict[str, Any] = {}
    config_path = ""
    title_config_path = ""

    if args.config:
        config = _resolve(args.config)
        if not config.exists():
            raise FileNotFoundError(f"season config not found: {config}")
        season_config = _read_json(config)
        config_path = str(config)

        title_config_ref = season_config.get("title_config")
        if not title_config_ref:
            raise ValueError("season config missing title_config")
        title_config_file = _resolve(title_config_ref)
        if not title_config_file.exists():
            raise FileNotFoundError(f"title config not found: {title_config_file}")
        title_config = _read_json(title_config_file)
        title_config_path = str(title_config_file)

    resolved = argparse.Namespace(**vars(args))
    resolved.preset_id = str(season_config.get("preset_id") or "")
    resolved.config_path = config_path
    resolved.title_config_path = title_config_path
    resolved.title = _pick(args.title, title_config.get("title"))
    resolved.input_dir = _pick(args.input_dir, season_config.get("input_dir"))
    resolved.season = _pick(args.season, season_config.get("season"))
    resolved.profile = _pick(args.profile, title_config.get("default_profile"), "default")
    resolved.language = _pick(args.language, title_config.get("default_language"), "tr")
    resolved.title_glossary = _pick(args.title_glossary, title_config.get("title_glossary"), "")
    resolved.polish_model = _pick(args.polish_model, title_config.get("polish_model"), "qwen3:8b")
    resolved.device = _pick(args.device, title_config.get("device"), "cuda")
    resolved.source = _pick(args.source, title_config.get("source"), "ai-local")
    resolved.expected_episodes = _pick(args.expected_episodes, season_config.get("expected_episodes"))
    resolved.cache = bool(_pick(args.cache, season_config.get("cache"), True))
    resolved.export_library = bool(_pick(args.export_library, season_config.get("export_library"), True))
    resolved.only_missing = bool(_pick(args.only_missing, season_config.get("only_missing"), False))
    resolved.force = bool(_pick(args.force, season_config.get("force"), False))
    resolved.resume = bool(_pick(args.resume, season_config.get("resume"), False))
    resolved.episode = _pick(args.episode, season_config.get("episode"))
    resolved.quality_pipeline = bool(_pick(args.quality_pipeline, season_config.get("quality_pipeline"), title_config.get("quality_pipeline"), False))
    resolved.risk_threshold = int(_pick(args.risk_threshold, season_config.get("risk_threshold"), title_config.get("risk_threshold"), 55))
    resolved.skip_backtranslation = bool(_pick(args.skip_backtranslation, season_config.get("skip_backtranslation"), title_config.get("skip_backtranslation"), False))

    missing = [
        name
        for name in ("input_dir", "title", "season")
        if getattr(resolved, name, None) in (None, "")
    ]
    if missing:
        formatted = ", ".join("--" + name.replace("_", "-") for name in missing)
        raise ValueError(f"missing required args: {formatted}")

    resolved.season = int(resolved.season)
    if resolved.expected_episodes is not None:
        resolved.expected_episodes = int(resolved.expected_episodes)
    if resolved.episode is not None:
        resolved.episode = int(resolved.episode)
    return resolved


def main() -> int:
    try:
        args = resolve_config_args(build_parser().parse_args())
    except Exception as exc:
        print(f"[error] {exc}", file=sys.stderr)
        return 2
    return run_season(args)


if __name__ == "__main__":
    raise SystemExit(main())
