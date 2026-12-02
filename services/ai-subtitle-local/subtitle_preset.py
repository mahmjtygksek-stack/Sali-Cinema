from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys
from typing import Any

import run_subtitle_season
from apply_subtitle_review import apply_review
from auto_fix_review import auto_fix_review
from autonomous_semantic_audit import AuditConfig, run_autonomous_audit
from watch_reports import (
    auto_fix_watch_reports,
    clear_watch_reports,
    fix_range,
    library_srt_path,
    list_watch_reports,
    reset_watch_reports,
)


LAB_ROOT = Path(__file__).resolve().parent
SEASON_CONFIG_DIR = LAB_ROOT / "configs" / "seasons"


def _resolve(path: str | Path) -> Path:
    value = Path(path)
    if value.is_absolute():
        return value
    return LAB_ROOT / value


def _read_json(path: Path) -> dict[str, Any]:
    payload = json.loads(path.read_text(encoding="utf-8-sig"))
    if not isinstance(payload, dict):
        raise ValueError(f"config must be a JSON object: {path}")
    return payload


def _preset_path(preset: str) -> Path:
    path = Path(preset)
    if path.suffix.lower() == ".json" or path.parent != Path("."):
        resolved = _resolve(path)
        if resolved.exists():
            return resolved
    return SEASON_CONFIG_DIR / f"{preset}.json"


def _base_args(config_path: Path, dry_run: bool = False, overrides: argparse.Namespace | None = None) -> argparse.Namespace:
    base = argparse.Namespace(
        config=str(config_path),
        input_dir=None,
        title=None,
        season=None,
        profile=None,
        language=None,
        title_glossary=None,
        polish_model=None,
        device=None,
        source=None,
        quality_pipeline=None,
        risk_threshold=None,
        skip_backtranslation=None,
        episode=None,
        expected_episodes=None,
        cache=None,
        cache_dir="cache/subtitles",
        export_library=None,
        dry_run=dry_run,
        force=None,
        resume=None,
        only_missing=None,
    )
    if overrides:
        for name in (
            "quality_pipeline",
            "risk_threshold",
            "skip_backtranslation",
            "episode",
            "expected_episodes",
            "cache",
            "cache_dir",
            "export_library",
            "force",
            "resume",
            "only_missing",
        ):
            if hasattr(overrides, name):
                value = getattr(overrides, name)
                if value is not None:
                    setattr(base, name, value)
    return base


def _load_resolved(preset: str, dry_run: bool = False, overrides: argparse.Namespace | None = None) -> argparse.Namespace:
    path = _preset_path(preset)
    if not path.exists():
        raise FileNotFoundError(f"preset not found: {path}")
    return run_subtitle_season.resolve_config_args(_base_args(path, dry_run=dry_run, overrides=overrides))


def _validate_resolved(args: argparse.Namespace) -> tuple[list[str], list[str]]:
    errors: list[str] = []
    warnings: list[str] = []
    if not args.config_path or not Path(args.config_path).exists():
        errors.append(f"season config not found: {args.config_path}")
    if not args.title_config_path or not Path(args.title_config_path).exists():
        errors.append(f"title config not found: {args.title_config_path}")
    input_dir = _resolve(args.input_dir)
    if not input_dir.exists() or not input_dir.is_dir():
        errors.append(f"input_dir not found: {input_dir}")
    title_glossary = getattr(args, "title_glossary", "")
    if title_glossary and not _resolve(title_glossary).exists():
        errors.append(f"title_glossary not found: {_resolve(title_glossary)}")
    if args.force:
        warnings.append("force is enabled; cache can be bypassed and expensive regeneration may run")
    return errors, warnings


def list_presets(_args: argparse.Namespace) -> int:
    SEASON_CONFIG_DIR.mkdir(parents=True, exist_ok=True)
    presets = sorted(SEASON_CONFIG_DIR.glob("*.json"))
    if not presets:
        print("[info] no presets found")
        return 0
    for path in presets:
        try:
            payload = _read_json(path)
            preset_id = payload.get("preset_id") or path.stem
            title = ""
            title_config_ref = payload.get("title_config")
            if title_config_ref:
                title_config_path = _resolve(title_config_ref)
                if title_config_path.exists():
                    title = _read_json(title_config_path).get("display_name") or _read_json(title_config_path).get("title") or ""
            print(f"{preset_id} | season={payload.get('season')} | input={payload.get('input_dir')} | {title}")
        except Exception as exc:
            print(f"{path.stem} | invalid: {exc}")
    return 0


def info_preset(args: argparse.Namespace) -> int:
    try:
        resolved = _load_resolved(args.preset)
    except Exception as exc:
        print(f"[error] {exc}", file=sys.stderr)
        return 1
    payload = {
        "preset_id": resolved.preset_id,
        "config_path": resolved.config_path,
        "title_config_path": resolved.title_config_path,
        "title": resolved.title,
        "season": resolved.season,
        "input_dir": resolved.input_dir,
        "profile": resolved.profile,
        "language": resolved.language,
        "title_glossary": resolved.title_glossary,
        "polish_model": resolved.polish_model,
        "device": resolved.device,
        "source": resolved.source,
        "cache": resolved.cache,
        "export_library": resolved.export_library,
        "only_missing": resolved.only_missing,
        "force": resolved.force,
        "quality_pipeline": getattr(resolved, "quality_pipeline", False),
        "risk_threshold": getattr(resolved, "risk_threshold", 55),
        "skip_backtranslation": getattr(resolved, "skip_backtranslation", False),
        "episode": getattr(resolved, "episode", None),
        "resume": getattr(resolved, "resume", False),
    }
    print(json.dumps(payload, ensure_ascii=False, indent=2))
    return 0


def validate_preset(args: argparse.Namespace) -> int:
    try:
        resolved = _load_resolved(args.preset)
        errors, warnings = _validate_resolved(resolved)
    except Exception as exc:
        print(f"[error] {exc}", file=sys.stderr)
        return 1
    for warning in warnings:
        print(f"[warn] {warning}")
    if errors:
        print("[error] preset validation failed")
        for error in errors:
            print(f"- {error}")
        return 1
    print(f"[ok] preset valid: {resolved.preset_id or args.preset}")
    print(f"[ok] title: {resolved.title} S{resolved.season:02d}")
    print(f"[ok] input_dir: {_resolve(resolved.input_dir)}")
    return 0


def run_preset(args: argparse.Namespace, dry_run: bool = False) -> int:
    try:
        resolved = _load_resolved(args.preset, dry_run=dry_run, overrides=args)
        errors, warnings = _validate_resolved(resolved)
    except Exception as exc:
        print(f"[error] {exc}", file=sys.stderr)
        return 1
    for warning in warnings:
        print(f"[warn] {warning}")
    if errors:
        print("[error] preset validation failed", file=sys.stderr)
        for error in errors:
            print(f"- {error}", file=sys.stderr)
        return 1
    return run_subtitle_season.run_season(resolved)


def autonomous_final_audit_preset(args: argparse.Namespace) -> int:
    try:
        resolved = _load_resolved(args.preset)
        episode = int(args.episode)
        source_path = _episode_file(resolved.input_dir, int(resolved.season), episode)
        if source_path is None:
            raise FileNotFoundError(f"episode source not found: S{int(resolved.season):02d}E{episode:02d}")
        srt_path = library_srt_path(resolved.title, int(resolved.season), episode)
        if not srt_path.exists():
            raise FileNotFoundError(f"library SRT not found: {srt_path}")
        report = run_autonomous_audit(
            title=resolved.title,
            season=int(resolved.season),
            episode=episode,
            source_path=source_path,
            srt_path=srt_path,
            profile=resolved.profile,
            apply=bool(args.apply),
            config=AuditConfig(
                overall_threshold=int(args.overall_threshold),
                meaning_threshold=int(args.meaning_threshold),
                comedy_threshold=int(args.comedy_threshold),
                max_passes=max(1, min(2, int(args.max_passes))),
                judge_batch_size=max(1, int(args.judge_batch_size)),
                rewrite_batch_size=max(1, int(args.rewrite_batch_size)),
                request_timeout=max(30, int(args.timeout)),
                max_response_retries=max(0, int(args.response_retries)),
            ),
            candidate_model=args.candidate_model or resolved.polish_model,
            judge_model=args.judge_model or resolved.polish_model,
            arbiter_model=args.arbiter_model or args.judge_model or resolved.polish_model,
            ollama_url=args.ollama_url,
            resume=bool(args.resume),
        )
    except Exception as exc:
        print(f"[error] autonomous final audit failed: {exc}", file=sys.stderr)
        return 1
    return 0 if report.get("status") == "ok" else 1


def _episode_file(input_dir: str, season: int, episode: int) -> Path | None:
    root = _resolve(input_dir)
    if not root.exists():
        return None
    patterns = [
        f"*S{season:02d}E{episode:02d}*.srt",
        f"*s{season:02d}e{episode:02d}*.srt",
        f"*{season}x{episode:02d}*.srt",
        f"*episode_{episode:02d}*.srt",
        f"*E{episode:02d}*.srt",
    ]
    matches: list[Path] = []
    for pattern in patterns:
        matches.extend(root.glob(pattern))
    if not matches:
        return None
    return sorted(set(matches), key=lambda path: (-path.stat().st_size, path.name))[0]


def apply_review_preset(args: argparse.Namespace) -> int:
    try:
        resolved = _load_resolved(args.preset, dry_run=True, overrides=args)
        errors, warnings = _validate_resolved(resolved)
    except Exception as exc:
        print(f"[error] {exc}", file=sys.stderr)
        return 1
    for warning in warnings:
        print(f"[warn] {warning}")
    if errors:
        print("[error] preset validation failed", file=sys.stderr)
        for error in errors:
            print(f"- {error}", file=sys.stderr)
        return 1
    episode = int(args.episode)
    season_dir = f"season_{int(resolved.season):02d}"
    episode_dir = f"episode_{episode:02d}"
    review_path = _resolve(args.review) if args.review else LAB_ROOT / "review" / resolved.title / season_dir / episode_dir / "final_quality_review.json"
    srt_path = _resolve(args.srt) if args.srt else LAB_ROOT / "library" / "subtitles" / resolved.title / season_dir / episode_dir / "tr.ai.srt"
    source_path = _resolve(args.source) if args.source else _episode_file(resolved.input_dir, int(resolved.season), episode)
    output_path = _resolve(args.output) if args.output else None
    report_path = (
        _resolve(args.report)
        if args.report
        else LAB_ROOT / "review" / resolved.title / season_dir / episode_dir / "applied_corrections_report.json"
    )
    memory_path = _resolve(args.memory) if args.memory else LAB_ROOT / "work" / "memory" / resolved.title / "correction_memory.json"
    if source_path is None:
        print(f"[error] source episode S{int(resolved.season):02d}E{episode:02d} not found in {_resolve(resolved.input_dir)}", file=sys.stderr)
        return 1
    return apply_review(
        review_path=review_path,
        srt_path=srt_path,
        output_path=output_path,
        source_path=source_path,
        memory_path=memory_path,
        title=resolved.title,
        report_path=report_path,
    )


def auto_fix_review_preset(args: argparse.Namespace) -> int:
    try:
        resolved = _load_resolved(args.preset, dry_run=True, overrides=args)
        errors, warnings = _validate_resolved(resolved)
    except Exception as exc:
        print(f"[error] {exc}", file=sys.stderr)
        return 1
    for warning in warnings:
        print(f"[warn] {warning}")
    if errors:
        print("[error] preset validation failed", file=sys.stderr)
        for error in errors:
            print(f"- {error}", file=sys.stderr)
        return 1

    episode = int(args.episode)
    season_dir = f"season_{int(resolved.season):02d}"
    episode_dir = f"episode_{episode:02d}"
    review_path = _resolve(args.review) if args.review else LAB_ROOT / "review" / resolved.title / season_dir / episode_dir / "final_quality_review.json"
    srt_path = _resolve(args.srt) if args.srt else LAB_ROOT / "library" / "subtitles" / resolved.title / season_dir / episode_dir / "tr.ai.srt"
    source_path = _resolve(args.source) if args.source else _episode_file(resolved.input_dir, int(resolved.season), episode)
    if source_path is None:
        print(f"[error] source episode S{int(resolved.season):02d}E{episode:02d} not found in {_resolve(resolved.input_dir)}", file=sys.stderr)
        return 1
    return auto_fix_review(
        title=resolved.title,
        season=int(resolved.season),
        episode=episode,
        review_path=review_path,
        source_path=source_path,
        srt_path=srt_path,
        confidence_threshold=float(args.confidence),
        aggressive=bool(args.aggressive),
        second_pass=bool(args.second_pass),
        apply=bool(args.apply),
        model=args.model,
        ollama_url=args.ollama_url,
    )


def _targeted_episode_paths(args: argparse.Namespace) -> tuple[argparse.Namespace, int, Path, Path] | None:
    try:
        resolved = _load_resolved(args.preset, dry_run=True, overrides=args)
        errors, warnings = _validate_resolved(resolved)
    except Exception as exc:
        print(f"[error] {exc}", file=sys.stderr)
        return None
    for warning in warnings:
        print(f"[warn] {warning}")
    if errors:
        print("[error] preset validation failed", file=sys.stderr)
        for error in errors:
            print(f"- {error}", file=sys.stderr)
        return None
    episode = int(args.episode)
    source_path = _resolve(args.source) if getattr(args, "source", None) else _episode_file(resolved.input_dir, int(resolved.season), episode)
    if source_path is None or not source_path.exists():
        print(f"[error] source episode S{int(resolved.season):02d}E{episode:02d} not found in {_resolve(resolved.input_dir)}", file=sys.stderr)
        return None
    srt_path = _resolve(args.srt) if getattr(args, "srt", None) else library_srt_path(resolved.title, int(resolved.season), episode)
    if not srt_path.exists():
        print(f"[error] final AI SRT not found: {srt_path}", file=sys.stderr)
        return None
    return resolved, episode, source_path, srt_path


def watch_report_list_preset(args: argparse.Namespace) -> int:
    try:
        resolved = _load_resolved(args.preset, dry_run=True, overrides=args)
    except Exception as exc:
        print(f"[error] {exc}", file=sys.stderr)
        return 1
    return list_watch_reports(
        title=resolved.title,
        season=int(resolved.season),
        episode=int(args.episode),
        top=args.top,
    )


def watch_auto_fix_preset(args: argparse.Namespace) -> int:
    paths = _targeted_episode_paths(args)
    if paths is None:
        return 1
    resolved, episode, source_path, srt_path = paths
    return auto_fix_watch_reports(
        title=resolved.title,
        season=int(resolved.season),
        episode=episode,
        source_path=source_path,
        srt_path=srt_path,
        apply=bool(args.apply),
        include_resolved=bool(args.include_resolved),
        model=args.model,
        ollama_url=args.ollama_url,
    )


def watch_report_clear_preset(args: argparse.Namespace) -> int:
    try:
        resolved = _load_resolved(args.preset, dry_run=True, overrides=args)
    except Exception as exc:
        print(f"[error] {exc}", file=sys.stderr)
        return 1
    return clear_watch_reports(
        title=resolved.title,
        season=int(resolved.season),
        episode=int(args.episode),
        resolved=bool(args.resolved),
    )


def watch_report_reset_preset(args: argparse.Namespace) -> int:
    try:
        resolved = _load_resolved(args.preset, dry_run=True, overrides=args)
    except Exception as exc:
        print(f"[error] {exc}", file=sys.stderr)
        return 1
    return reset_watch_reports(
        title=resolved.title,
        season=int(resolved.season),
        episode=int(args.episode),
        items=args.items,
    )


def fix_range_preset(args: argparse.Namespace) -> int:
    paths = _targeted_episode_paths(args)
    if paths is None:
        return 1
    resolved, episode, source_path, srt_path = paths
    return fix_range(
        title=resolved.title,
        season=int(resolved.season),
        episode=episode,
        source_path=source_path,
        srt_path=srt_path,
        start=args.from_time,
        end=args.to_time,
        apply=bool(args.apply),
        model=args.model,
        ollama_url=args.ollama_url,
    )


def _add_run_overrides(parser: argparse.ArgumentParser) -> None:
    parser.add_argument("--quality-pipeline", action=argparse.BooleanOptionalAction, default=None, help="Override quality pipeline setting.")
    parser.add_argument("--risk-threshold", type=int, default=None, help="Override quality risk threshold.")
    parser.add_argument("--skip-backtranslation", action=argparse.BooleanOptionalAction, default=None, help="Override optional back-translation QA.")
    parser.add_argument("--episode", type=int, default=None, help="Process only one episode.")
    parser.add_argument("--expected-episodes", type=int, default=None, help="Override expected episode count.")
    parser.add_argument("--cache", action=argparse.BooleanOptionalAction, default=None, help="Override cache usage.")
    parser.add_argument("--cache-dir", default=None, help="Override cache directory.")
    parser.add_argument("--export-library", action=argparse.BooleanOptionalAction, default=None, help="Override library export.")
    parser.add_argument("--force", action=argparse.BooleanOptionalAction, default=None, help="Override force rebuild.")
    parser.add_argument("--resume", action="store_true", default=None, help="Resume from valid partial work.")
    parser.add_argument("--only-missing", action=argparse.BooleanOptionalAction, default=None, help="Override only-missing mode.")


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Manage Sali AI subtitle season presets.")
    subparsers = parser.add_subparsers(dest="command", required=True)

    subparsers.add_parser("list", help="List season presets.")

    info = subparsers.add_parser("info", help="Show resolved preset details.")
    info.add_argument("preset")

    validate = subparsers.add_parser("validate", help="Validate a preset.")
    validate.add_argument("preset")

    run = subparsers.add_parser("run", help="Run a preset.")
    run.add_argument("preset")
    _add_run_overrides(run)

    dry = subparsers.add_parser("dry-run", help="Dry-run a preset.")
    dry.add_argument("preset")
    _add_run_overrides(dry)

    apply_review_parser = subparsers.add_parser("apply-review", help="Apply approved final quality review corrections.")
    apply_review_parser.add_argument("preset")
    apply_review_parser.add_argument("--episode", type=int, required=True)
    apply_review_parser.add_argument("--review", default=None)
    apply_review_parser.add_argument("--srt", default=None)
    apply_review_parser.add_argument("--output", default=None)
    apply_review_parser.add_argument("--source", default=None)
    apply_review_parser.add_argument("--memory", default=None)
    apply_review_parser.add_argument("--report", default=None)

    auto_fix_parser = subparsers.add_parser("review-auto-fix", help="Automatically fix review issues and optionally apply safe corrections.")
    auto_fix_parser.add_argument("preset")
    auto_fix_parser.add_argument("--episode", type=int, required=True)
    auto_fix_parser.add_argument("--review", default=None)
    auto_fix_parser.add_argument("--srt", default=None)
    auto_fix_parser.add_argument("--source", default=None)
    auto_fix_parser.add_argument("--confidence", type=float, default=0.70)
    auto_fix_parser.add_argument("--aggressive", action="store_true")
    auto_fix_parser.add_argument("--second-pass", action="store_true")
    auto_fix_parser.add_argument("--apply", action="store_true")
    auto_fix_parser.add_argument("--model", default="qwen3:8b")
    auto_fix_parser.add_argument("--ollama-url", default="http://localhost:11434/api/generate")

    autonomous_parser = subparsers.add_parser(
        "autonomous-final-audit",
        help="Independently judge semantic units and apply only verified improvements.",
    )
    autonomous_parser.add_argument("preset")
    autonomous_parser.add_argument("--episode", type=int, required=True)
    autonomous_parser.add_argument("--overall-threshold", type=int, default=85)
    autonomous_parser.add_argument("--meaning-threshold", type=int, default=90)
    autonomous_parser.add_argument("--comedy-threshold", type=int, default=75)
    autonomous_parser.add_argument("--max-passes", type=int, choices=(1, 2), default=2)
    autonomous_parser.add_argument("--candidate-model", default=None)
    autonomous_parser.add_argument("--judge-model", default=None)
    autonomous_parser.add_argument("--arbiter-model", default=None)
    autonomous_parser.add_argument("--judge-batch-size", type=int, default=2)
    autonomous_parser.add_argument("--rewrite-batch-size", type=int, default=1)
    autonomous_parser.add_argument("--timeout", type=int, default=300)
    autonomous_parser.add_argument("--response-retries", type=int, default=2)
    autonomous_parser.add_argument("--ollama-url", default="http://localhost:11434/api/generate")
    autonomous_parser.add_argument("--resume", action="store_true")
    autonomous_parser.add_argument("--apply", action="store_true")

    watch_list_parser = subparsers.add_parser("watch-report-list", help="List bad subtitle reports captured from the player.")
    watch_list_parser.add_argument("preset")
    watch_list_parser.add_argument("--episode", type=int, required=True)
    watch_list_parser.add_argument("--top", type=int, default=None)

    watch_fix_parser = subparsers.add_parser("watch-auto-fix", help="Auto-fix only player-reported bad subtitle cues.")
    watch_fix_parser.add_argument("preset")
    watch_fix_parser.add_argument("--episode", type=int, required=True)
    watch_fix_parser.add_argument("--source", default=None)
    watch_fix_parser.add_argument("--srt", default=None)
    watch_fix_parser.add_argument("--apply", action="store_true")
    watch_fix_parser.add_argument("--include-resolved", action="store_true")
    watch_fix_parser.add_argument("--model", default="qwen3:8b")
    watch_fix_parser.add_argument("--ollama-url", default="http://localhost:11434/api/generate")

    watch_clear_parser = subparsers.add_parser("watch-report-clear", help="Clear or archive processed watch reports.")
    watch_clear_parser.add_argument("preset")
    watch_clear_parser.add_argument("--episode", type=int, required=True)
    watch_clear_parser.add_argument("--resolved", action="store_true", help="Archive and remove resolved reports only.")

    watch_reset_parser = subparsers.add_parser("watch-report-reset", help="Mark selected watch reports as unresolved again.")
    watch_reset_parser.add_argument("preset")
    watch_reset_parser.add_argument("--episode", type=int, required=True)
    watch_reset_parser.add_argument("--items", required=True, help="Comma-separated report numbers, e.g. 1,2")

    fix_range_parser = subparsers.add_parser("fix-range", help="Auto-fix only cues in a selected playback time range.")
    fix_range_parser.add_argument("preset")
    fix_range_parser.add_argument("--episode", type=int, required=True)
    fix_range_parser.add_argument("--from", dest="from_time", required=True)
    fix_range_parser.add_argument("--to", dest="to_time", required=True)
    fix_range_parser.add_argument("--source", default=None)
    fix_range_parser.add_argument("--srt", default=None)
    fix_range_parser.add_argument("--apply", action="store_true")
    fix_range_parser.add_argument("--model", default="qwen3:8b")
    fix_range_parser.add_argument("--ollama-url", default="http://localhost:11434/api/generate")
    return parser


def main() -> int:
    args = build_parser().parse_args()
    if args.command == "list":
        return list_presets(args)
    if args.command == "info":
        return info_preset(args)
    if args.command == "validate":
        return validate_preset(args)
    if args.command == "run":
        return run_preset(args, dry_run=False)
    if args.command == "dry-run":
        return run_preset(args, dry_run=True)
    if args.command == "apply-review":
        return apply_review_preset(args)
    if args.command == "review-auto-fix":
        return auto_fix_review_preset(args)
    if args.command == "autonomous-final-audit":
        return autonomous_final_audit_preset(args)
    if args.command == "watch-report-list":
        return watch_report_list_preset(args)
    if args.command == "watch-auto-fix":
        return watch_auto_fix_preset(args)
    if args.command == "watch-report-clear":
        return watch_report_clear_preset(args)
    if args.command == "watch-report-reset":
        return watch_report_reset_preset(args)
    if args.command == "fix-range":
        return fix_range_preset(args)
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
