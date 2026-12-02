from __future__ import annotations

import argparse
import contextlib
import io
import json
from pathlib import Path
import sys
import time
from typing import Any

from correction_memory import apply_correction_memory
from encoding_guard import clean_mojibake_in_cues, scan_srt_for_mojibake
from nllb_translator import NllbConfig, NllbTranslator
from postprocess_subtitle import postprocess_subtitle
from polish_subtitle import polish_subtitle
from quality_pipeline import run_quality_pipeline
from qa_subtitle import run_qa
from split_cue_repair import run_split_cue_repair
from subtitle_cache import (
    attach_benchmark_to_entry,
    build_cache_key,
    cache_info,
    clear_stale,
    list_cache_entries,
    restore_cache_entry,
    save_cache_entry,
    validate_cache_entry,
)
from subtitle_io import (
    SubtitleCue,
    clone_with_text,
    normalize_for_translation,
    read_subtitle,
    validate_structure,
    wrap_like_subtitle,
    write_srt,
)
from subtitle_qa import heuristic_qa


DEFAULT_TRANSLATION_MODEL = "OpenNMT/nllb-200-3.3B-ct2-int8"
DEFAULT_OLLAMA_URL = "http://localhost:11434/api/generate"


def _base_stem(input_path: Path, max_cues: int | None = None) -> str:
    stem = input_path.stem
    for language_suffix in (".en", ".eng", ".source"):
        if stem.lower().endswith(language_suffix):
            stem = stem[: -len(language_suffix)]
            break
    if max_cues:
        stem = f"{stem}.first{max_cues}"
    return stem


def _intermediate_paths(input_path: Path, intermediate_dir: Path, max_cues: int | None = None) -> dict[str, Path]:
    stem = _base_stem(input_path, max_cues)
    paths = {
        "raw": intermediate_dir / f"{stem}.raw-tr.srt",
        "polished": intermediate_dir / f"{stem}.polished.srt",
        "qa_report": intermediate_dir / f"{stem}.qa.json",
        "qa_fixed_report": intermediate_dir / f"{stem}.qa-fixed.json",
        "qa_fixed": intermediate_dir / f"{stem}.qa-fixed.srt",
        "split_repaired": intermediate_dir / f"{stem}.split-repaired.srt",
        "postprocessed": intermediate_dir / f"{stem}.postprocessed.srt",
        "corrected": intermediate_dir / f"{stem}.corrected.srt",
        "quality": intermediate_dir / f"{stem}.quality.srt",
    }
    if max_cues:
        paths["source"] = intermediate_dir / f"{stem}.source.srt"
    return paths


def _batched(values: list[int], size: int) -> list[list[int]]:
    return [values[index : index + size] for index in range(0, len(values), size)]


def _copy_as_srt(source_path: Path, output_path: Path) -> None:
    write_srt(output_path, read_subtitle(source_path))


def _read_json(path: Path) -> dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8"))


def _write_json(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def _read_report_count(path: Path, key: str, default: int = 0) -> int:
    try:
        payload = _read_json(path)
        value = payload.get("summary", {}).get(key, default)
        return int(value)
    except Exception:
        return default


def _call_silenced(func, *args, **kwargs):
    with contextlib.redirect_stdout(io.StringIO()):
        return func(*args, **kwargs)


def _round_seconds(value: float) -> float:
    return round(value, 3)


def _valid_subtitle(path: Path, reference: list[SubtitleCue], dependency: Path | None = None) -> bool:
    if not path.exists():
        return False
    if dependency and dependency.exists() and path.stat().st_mtime < dependency.stat().st_mtime:
        print(f"[resume] ignored stale intermediate: {path}")
        return False
    try:
        candidate = read_subtitle(path)
    except Exception as exc:
        print(f"[resume] ignored unreadable intermediate {path}: {exc}")
        return False
    errors = validate_structure(reference, candidate)
    if errors:
        print(f"[resume] ignored invalid intermediate: {path}")
        for error in errors:
            print(f"[resume] {error}")
        return False
    return True


def _valid_report(path: Path, dependency: Path | None = None) -> bool:
    if not path.exists():
        return False
    if dependency and dependency.exists() and path.stat().st_mtime < dependency.stat().st_mtime:
        print(f"[resume] ignored stale report: {path}")
        return False
    try:
        payload = _read_json(path)
    except Exception as exc:
        print(f"[resume] ignored unreadable report {path}: {exc}")
        return False
    return isinstance(payload.get("summary"), dict)


def _quality_pipeline_stage_ready(path: Path, reference: list[SubtitleCue], dependency: Path | None = None) -> bool:
    if not _valid_subtitle(path, reference, dependency=dependency):
        return False
    report_path = path.with_suffix(".quality.json")
    if not report_path.exists():
        print(f"[resume] ignored quality output without report: {path}")
        return False
    try:
        payload = _read_json(report_path)
    except Exception as exc:
        print(f"[resume] ignored unreadable quality report {report_path}: {exc}")
        return False
    artifacts = payload.get("artifacts") if isinstance(payload, dict) else None
    if not isinstance(artifacts, dict) or not artifacts.get("semantic_units"):
        print(f"[resume] ignored pre-stitcher quality output: {path}")
        return False
    semantic_path = Path(str(artifacts.get("semantic_units")))
    if not semantic_path.exists():
        print(f"[resume] ignored quality output with missing semantic units: {semantic_path}")
        return False
    return True


def _prepare_source(
    input_path: Path,
    paths: dict[str, Path],
    max_cues: int | None,
    resume: bool,
    force: bool,
) -> tuple[Path, int, int]:
    source_cues = read_subtitle(input_path)
    if not source_cues:
        raise ValueError(f"no subtitle cues found: {input_path}")

    if not max_cues:
        return input_path, len(source_cues), len(source_cues)

    if max_cues <= 0:
        raise ValueError("--max-cues must be greater than 0")

    limited = source_cues[:max_cues]
    limited_path = paths["source"]
    if resume and not force and _valid_subtitle(limited_path, limited, dependency=input_path):
        print(f"[resume] source slice ready: {limited_path}")
        return limited_path, len(limited), len(source_cues)

    write_srt(limited_path, limited)
    print(f"[ok] max-cues source wrote: {limited_path} ({len(limited)}/{len(source_cues)} cues)")
    return limited_path, len(limited), len(source_cues)


def _has_reasoning_leak(source_path: Path, raw_path: Path, candidate_path: Path) -> bool:
    try:
        issues = heuristic_qa(
            read_subtitle(source_path),
            read_subtitle(raw_path),
            read_subtitle(candidate_path),
        )
    except Exception:
        return True
    return any(issue.type == "reasoning_leak" for issue in issues)


def _has_reasoning_leak_in_cues(source_path: Path, raw_path: Path, candidate_cues: list[SubtitleCue]) -> bool:
    try:
        issues = heuristic_qa(
            read_subtitle(source_path),
            read_subtitle(raw_path),
            candidate_cues,
        )
    except Exception:
        return True
    return any(issue.type == "reasoning_leak" for issue in issues)


def _quality_counts(source_path: Path, raw_path: Path, candidate_path: Path) -> dict[str, Any]:
    issues = heuristic_qa(read_subtitle(source_path), read_subtitle(raw_path), read_subtitle(candidate_path))
    return {
        "reasoning_leaks": sum(1 for issue in issues if issue.type == "reasoning_leak"),
        "too_long_lines": sum(1 for issue in issues if issue.type == "too_long"),
        "too_many_line_cues": sum(1 for issue in issues if issue.type == "too_many_lines"),
        "mojibake_warnings": scan_srt_for_mojibake(candidate_path),
    }


def _translate(
    input_path: Path,
    output_path: Path,
    source_lang: str,
    target_lang: str,
    model: str,
    device: str,
    batch_size: int,
    max_input_tokens: int,
    max_new_tokens: int,
) -> int:
    source_cues = read_subtitle(input_path)
    if not source_cues:
        print(f"[error] no subtitle cues found: {input_path}", file=sys.stderr)
        return 2

    config = NllbConfig(
        model=model,
        device=device,
        source=source_lang,
        target=target_lang,
        batch_size=max(1, batch_size),
        max_input_tokens=max(64, max_input_tokens),
        max_new_tokens=max(32, max_new_tokens),
    )

    try:
        print(f"[info] loading translation model: {config.model}")
        translator = NllbTranslator(config)
    except Exception as exc:
        print(f"[error] NLLB translator could not start: {exc}", file=sys.stderr)
        return 2

    if translator.device != device:
        print(f"[warn] requested device {device}, using {translator.device}")
    else:
        print(f"[ok] translator device: {translator.device}")

    translated = list(source_cues)
    translatable_indexes = [
        index
        for index, cue in enumerate(source_cues)
        if normalize_for_translation(cue.text)
    ]
    translation_batches = _batched(translatable_indexes, config.batch_size)
    progress_every = max(1, len(translation_batches) // 10) if translation_batches else 1

    failed = 0
    for batch_number, batch_indexes in enumerate(translation_batches, start=1):
        if batch_number == 1 or batch_number == len(translation_batches) or batch_number % progress_every == 0:
            done = min(batch_number * config.batch_size, len(translatable_indexes))
            print(f"[progress] translate {done}/{len(translatable_indexes)} cues")

        batch_texts = [normalize_for_translation(source_cues[index].text) for index in batch_indexes]
        try:
            batch_translations = translator.translate_batch(batch_texts)
        except Exception as batch_error:
            print(f"[warn] translation batch failed, retrying cue-by-cue: {batch_error}", file=sys.stderr)
            batch_translations = []
            for source_text in batch_texts:
                try:
                    batch_translations.extend(translator.translate_batch([source_text]))
                except Exception as cue_error:
                    print(f"[warn] cue translation failed, original kept: {cue_error}", file=sys.stderr)
                    batch_translations.append("")
                    failed += 1

        for cue_index, translated_text in zip(batch_indexes, batch_translations):
            if not translated_text.strip():
                failed += 1
                continue
            translated[cue_index] = clone_with_text(
                source_cues[cue_index],
                wrap_like_subtitle(translated_text, source_cues[cue_index].text),
            )

    errors = validate_structure(source_cues, translated)
    if errors:
        for error in errors:
            print(f"[error] {error}", file=sys.stderr)
        return 3

    write_srt(output_path, translated)
    if failed:
        print(f"[warn] failed cue translations kept original: {failed}")
    return 0


def _write_final(
    source_path: Path,
    raw_path: Path,
    candidate_path: Path,
    output_path: Path,
) -> int:
    source_cues = read_subtitle(source_path)
    candidate_cues = read_subtitle(candidate_path)
    candidate_cues, cleaned_mojibake = clean_mojibake_in_cues(candidate_cues)
    structure_errors = validate_structure(source_cues, candidate_cues)

    if structure_errors:
        print("[warn] final candidate has structure errors, trying raw translation fallback.")
        for error in structure_errors:
            print(f"[warn] {error}")
        candidate_path = raw_path
        candidate_cues, cleaned_mojibake = clean_mojibake_in_cues(read_subtitle(candidate_path))
        structure_errors = validate_structure(source_cues, candidate_cues)

    if structure_errors:
        for error in structure_errors:
            print(f"[error] final structure error: {error}", file=sys.stderr)
        return 3

    if _has_reasoning_leak_in_cues(source_path, raw_path, candidate_cues):
        print("[error] final output blocked: reasoning leak detected.", file=sys.stderr)
        return 3

    write_srt(output_path, candidate_cues)
    mojibake_warnings = scan_srt_for_mojibake(output_path)
    if cleaned_mojibake:
        print(f"[ok] cleaned mojibake cues: {cleaned_mojibake}")
    if mojibake_warnings:
        print(f"[warn] mojibake warnings remain: {len(mojibake_warnings)}")
    print(f"[final] wrote: {output_path}")
    print("[ok] structure errors: 0")
    return 0


def _cleanup(paths: dict[str, Path], final_output: Path) -> None:
    for path in paths.values():
        if path.resolve() == final_output.resolve():
            continue
        try:
            path.unlink(missing_ok=True)
        except OSError as exc:
            print(f"[warn] could not remove intermediate {path}: {exc}")


def _new_benchmark(
    input_path: Path,
    output_path: Path,
    input_cue_count: int,
    cue_count: int,
    args: argparse.Namespace,
) -> dict[str, Any]:
    return {
        "input": str(input_path),
        "output": str(output_path),
        "cue_count": cue_count,
        "input_cue_count": input_cue_count,
        "max_cues": args.max_cues,
        "translate_seconds": 0,
        "polish_seconds": 0,
        "qa_report_seconds": 0,
        "qa_fix_seconds": 0,
        "split_cue_seconds": 0,
        "postprocess_seconds": 0,
        "correction_seconds": 0,
        "quality_pipeline_seconds": 0,
        "total_seconds": 0,
        "average_cues_per_second": 0,
        "translate_cues_per_second": 0,
        "polish_cues_per_second": 0,
        "qa_report_cues_per_second": 0,
        "qa_fix_cues_per_second": 0,
        "split_cue_cues_per_second": 0,
        "postprocess_cues_per_second": 0,
        "correction_cues_per_second": 0,
        "quality_pipeline_cues_per_second": 0,
        "qa_issues_found": 0,
        "fixed_cues": 0,
        "split_cue_groups": 0,
        "split_cue_attempted_groups": 0,
        "split_cue_repaired_groups": 0,
        "split_cue_changed_cues": 0,
        "split_cue_invalid_groups": 0,
        "postprocess_changed_cues": 0,
        "postprocess_command_fixes": 0,
        "postprocess_literal_fixes": 0,
        "postprocess_wrapped_cues": 0,
        "correction_applied_cues": 0,
        "correction_missed_cues": 0,
        "correction_missed_cue_ids": [],
        "correction_debug": [],
        "quality_pipeline": bool(getattr(args, "quality_pipeline", False)),
        "quality_pipeline_changed_cues": 0,
        "quality_pipeline_risky_lines": 0,
        "quality_pipeline_issues_found": 0,
        "quality_pipeline_report": "",
        "quality_pipeline_message": "",
        "kept_raw_cues": 0,
        "structure_errors": [],
        "reasoning_leaks": 0,
        "too_long_lines": 0,
        "too_many_line_cues": 0,
        "mojibake_warnings": [],
        "cache_hit": False,
        "cache_key": "",
        "cache_source": "",
        "cache_saved": False,
        "cache_message": "",
        "resume": bool(args.resume),
        "force": bool(args.force),
        "status": "running",
    }


def _finish_benchmark(
    benchmark: dict[str, Any],
    report_path: Path | None,
    status: str,
    started_at: float,
    source_path: Path | None = None,
    output_path: Path | None = None,
    raw_path: Path | None = None,
) -> None:
    benchmark["status"] = status
    benchmark["total_seconds"] = _round_seconds(time.perf_counter() - started_at)
    total = benchmark["total_seconds"]
    cue_count = max(0, int(benchmark.get("cue_count", 0)))
    benchmark["average_cues_per_second"] = round(cue_count / total, 3) if total > 0 else 0

    for stage in ("translate", "polish", "qa_report", "qa_fix", "split_cue", "postprocess", "correction", "quality_pipeline"):
        seconds = float(benchmark.get(f"{stage}_seconds", 0) or 0)
        benchmark[f"{stage}_cues_per_second"] = round(cue_count / seconds, 3) if seconds > 0 else 0

    if source_path and output_path and output_path.exists():
        try:
            structure_errors = validate_structure(read_subtitle(source_path), read_subtitle(output_path))
            benchmark["structure_errors"] = structure_errors
            if raw_path and raw_path.exists():
                benchmark.update(_quality_counts(source_path, raw_path, output_path))
        except Exception as exc:
            benchmark["structure_errors"] = [f"benchmark validation failed: {exc}"]

    if report_path:
        _write_json(report_path, benchmark)


def _count_kept_raw(raw_path: Path, polished_path: Path) -> int:
    try:
        raw = read_subtitle(raw_path)
        polished = read_subtitle(polished_path)
    except Exception:
        return 0
    return sum(1 for raw_cue, polished_cue in zip(raw, polished) if raw_cue.text.strip() == polished_cue.text.strip())


def _cache_key_from_args(args: argparse.Namespace, input_path: Path):
    return build_cache_key(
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
        quality_pipeline=bool(getattr(args, "quality_pipeline", False)),
    )


def _write_cache_only_benchmark(
    benchmark_path: Path | None,
    input_path: Path,
    output_path: Path,
    cue_count: int,
    input_cue_count: int,
    args: argparse.Namespace,
    cache_key: str,
    status: str,
    started_at: float,
    extra: dict[str, Any] | None = None,
) -> dict[str, Any]:
    benchmark = _new_benchmark(input_path, output_path, input_cue_count, cue_count, args)
    benchmark["cache_key"] = cache_key
    if extra:
        benchmark.update(extra)
    _finish_benchmark(benchmark, benchmark_path, status, started_at, input_path, output_path, output_path if output_path.exists() else None)
    return benchmark


def process(args: argparse.Namespace) -> int:
    total_started_at = time.perf_counter()

    if args.cache_list:
        entries = list_cache_entries(args.cache_dir)
        print(f"[ok] cache entries: {len(entries)}")
        for item in entries:
            print(
                f"{item.get('cache_key')} | {item.get('profile')} | {item.get('title')} | "
                f"{item.get('cue_count')} cues | {item.get('input_filename')}"
            )
        return 0

    if args.cache_info:
        info = cache_info(args.cache_dir, args.cache_info)
        if not info:
            print(f"[error] cache entry not found: {args.cache_info}", file=sys.stderr)
            return 2
        print(json.dumps(info, ensure_ascii=False, indent=2))
        return 0

    if args.cache_clear_stale:
        removed = clear_stale(args.cache_dir)
        print(f"[ok] stale cache entries removed: {removed}")
        return 0

    if not args.input or not args.output:
        print("[error] --input and --output are required for subtitle processing.", file=sys.stderr)
        return 2

    input_path = Path(args.input)
    output_path = Path(args.output)
    intermediate_dir = Path(args.intermediate_dir)
    benchmark_path = Path(args.benchmark_report) if args.benchmark_report else None

    intermediate_dir.mkdir(parents=True, exist_ok=True)
    output_path.parent.mkdir(parents=True, exist_ok=True)

    paths = _intermediate_paths(input_path, intermediate_dir, args.max_cues)
    benchmark: dict[str, Any] | None = None
    source_path: Path | None = None

    try:
        source_path, cue_count, input_cue_count = _prepare_source(
            input_path=input_path,
            paths=paths,
            max_cues=args.max_cues,
            resume=args.resume,
            force=args.force,
        )
        source_cues = read_subtitle(source_path)
        benchmark = _new_benchmark(input_path, output_path, input_cue_count, cue_count, args)
    except Exception as exc:
        print(f"[error] source preparation failed: {exc}", file=sys.stderr)
        if benchmark_path:
            fallback = {
                "input": str(input_path),
                "output": str(output_path),
                "cue_count": 0,
                "structure_errors": [str(exc)],
                "status": "error",
            }
            _write_json(benchmark_path, fallback)
        return 2

    cache_result = None
    cache_enabled = bool(args.cache) and not bool(args.no_cache)
    cache_save_enabled = bool(args.cache_save) and not bool(args.no_cache)
    try:
        cache_result = _cache_key_from_args(args, input_path)
        benchmark["cache_key"] = cache_result.key
    except Exception as exc:
        if cache_enabled or cache_save_enabled or args.cache_accept_final:
            print(f"[error] cache key could not be built: {exc}", file=sys.stderr)
            _finish_benchmark(benchmark, benchmark_path, "cache_key_error", total_started_at)
            return 2

    if args.cache_accept_final:
        if not cache_save_enabled:
            cache_save_enabled = True
        accepted_final = Path(args.cache_accept_final)
        if not accepted_final.exists():
            print(f"[error] cache accepted final not found: {accepted_final}", file=sys.stderr)
            _finish_benchmark(benchmark, benchmark_path, "cache_import_missing_final", total_started_at)
            return 2
        if not cache_result:
            print("[error] cache key missing.", file=sys.stderr)
            _finish_benchmark(benchmark, benchmark_path, "cache_key_error", total_started_at)
            return 2
        try:
            metadata = save_cache_entry(
                cache_dir=args.cache_dir,
                cache_key=cache_result.key,
                fingerprint=cache_result.fingerprint,
                input_path=input_path,
                final_path=accepted_final,
                output_path=output_path,
                profile=args.profile,
                title=args.title,
                cue_count=cue_count,
                source_cues=source_cues,
                benchmark_path=benchmark_path,
            )
            benchmark["cache_hit"] = False
            benchmark["cache_saved"] = True
            benchmark["cache_source"] = str(accepted_final)
            benchmark["cache_message"] = "accepted_final_imported"
            benchmark["cache_metadata"] = metadata
            print(f"[ok] cache key: {cache_result.key}")
            print(f"[ok] imported final into cache: {accepted_final}")
            _finish_benchmark(benchmark, benchmark_path, "cache_imported", total_started_at, source_path, accepted_final, accepted_final)
            attach_benchmark_to_entry(args.cache_dir, cache_result.key, benchmark_path)
            if benchmark_path:
                print(f"[ok] benchmark report wrote: {benchmark_path}")
            return 0
        except Exception as exc:
            print(f"[error] cache import failed: {exc}", file=sys.stderr)
            benchmark["cache_message"] = str(exc)
            _finish_benchmark(benchmark, benchmark_path, "cache_import_error", total_started_at)
            return 2

    if output_path.exists() and not args.force and not args.resume:
        print(f"[error] final output already exists; use --force to overwrite: {output_path}", file=sys.stderr)
        _finish_benchmark(benchmark, benchmark_path, "blocked_output_exists", total_started_at)
        return 2
    if output_path.exists() and args.resume and not args.force:
        print(f"[resume] final output exists and will be refreshed from resumed stages: {output_path}")

    if cache_enabled and cache_result and not args.force:
        valid_cache, cache_reason = validate_cache_entry(args.cache_dir, cache_result.key, source_cues)
        benchmark["cache_message"] = cache_reason
        if valid_cache:
            restore_cache_entry(args.cache_dir, cache_result.key, output_path)
            benchmark["cache_hit"] = True
            benchmark["cache_saved"] = False
            benchmark["cache_source"] = str(Path(args.cache_dir) / cache_result.key / "final.srt")
            print(f"[cache] hit: {cache_result.key}")
            print(f"[final] wrote from cache: {output_path}")
            _finish_benchmark(benchmark, benchmark_path, "ok", total_started_at, source_path, output_path, output_path)
            if benchmark_path:
                print(f"[ok] benchmark report wrote: {benchmark_path}")
            return 0
        print(f"[cache] miss: {cache_result.key} ({cache_reason})")

    requested_polish_batch_size = args.batch_size or args.polish_batch_size
    polish_batch_limit = 6 if args.profile == "crime_slang" else 10
    polish_batch_size = max(1, min(polish_batch_limit, requested_polish_batch_size))
    qa_batch_size = max(1, min(20, args.batch_size or args.qa_batch_size))

    print(f"[info] cues: {cue_count}")
    if args.max_cues and input_cue_count != cue_count:
        print(f"[info] max-cues active: {cue_count}/{input_cue_count}")
    if polish_batch_size != requested_polish_batch_size:
        print(
            "[info] polish batch capped for Ollama stability: "
            f"{polish_batch_size} (requested {requested_polish_batch_size})"
        )

    print("[step] translate")
    translate_started = time.perf_counter()
    if args.resume and not args.force and _valid_subtitle(paths["raw"], source_cues, dependency=source_path):
        print(f"[resume] raw translation ready: {paths['raw']}")
        translate_code = 0
    else:
        translate_code = _translate(
            input_path=source_path,
            output_path=paths["raw"],
            source_lang=args.source_lang,
            target_lang=args.target_lang,
            model=args.translation_model,
            device=args.device,
            batch_size=args.translation_batch_size,
            max_input_tokens=args.max_input_tokens,
            max_new_tokens=args.max_new_tokens,
        )
    benchmark["translate_seconds"] = _round_seconds(time.perf_counter() - translate_started)
    if translate_code != 0:
        print("[error] pipeline stopped at translate step.", file=sys.stderr)
        _finish_benchmark(benchmark, benchmark_path, "translate_error", total_started_at)
        return translate_code
    print(f"[ok] raw translation wrote: {paths['raw']}")

    polished_source = paths["raw"]
    print("[step] polish")
    polish_started = time.perf_counter()
    if args.skip_polish:
        print("[warn] polish skipped by --skip-polish; raw translation will be used.")
        if not (args.resume and not args.force and _valid_subtitle(paths["polished"], source_cues, dependency=paths["raw"])):
            _copy_as_srt(paths["raw"], paths["polished"])
    elif args.resume and not args.force and _valid_subtitle(paths["polished"], source_cues, dependency=paths["raw"]):
        print(f"[resume] polished subtitle ready: {paths['polished']}")
        polished_source = paths["polished"]
    else:
        polish_code = _call_silenced(
            polish_subtitle,
            input_path=paths["raw"],
            source_path=source_path,
            output_path=paths["polished"],
            model=args.polish_model,
            glossary_path=None,
            profile_name=args.profile,
            title_glossary_path=args.title_glossary,
            batch_size=polish_batch_size,
            ollama_url=args.ollama_url,
        )
        if polish_code != 0:
            print("[warn] polish unavailable or failed; raw translation kept as polished candidate.")
            _copy_as_srt(paths["raw"], paths["polished"])
        else:
            polished_source = paths["polished"]
    benchmark["polish_seconds"] = _round_seconds(time.perf_counter() - polish_started)
    benchmark["kept_raw_cues"] = _count_kept_raw(paths["raw"], paths["polished"])
    print(f"[ok] polished wrote: {paths['polished']}")

    final_candidate = polished_source
    if args.skip_qa:
        print("[step] qa report")
        print("[warn] QA skipped by --skip-qa.")
    else:
        print("[step] qa report")
        report_started = time.perf_counter()
        if args.resume and not args.force and _valid_report(paths["qa_report"], dependency=paths["polished"]):
            print(f"[resume] QA report ready: {paths['qa_report']}")
            report_code = 0
        else:
            report_code = _call_silenced(
                run_qa,
                source_path=source_path,
                raw_path=paths["raw"],
                polished_path=paths["polished"],
                report_path=paths["qa_report"],
                output_path=None,
                mode="report",
                model=args.polish_model,
                profile_name=args.profile,
                legacy_glossary_path=None,
                title_glossary_path=args.title_glossary,
                batch_size=qa_batch_size,
                ollama_url=args.ollama_url,
            )
        benchmark["qa_report_seconds"] = _round_seconds(time.perf_counter() - report_started)
        if report_code != 0:
            print("[warn] QA report failed; polished candidate will be preserved as final.")
        else:
            benchmark["qa_issues_found"] = _read_report_count(paths["qa_report"], "issues_found")
            print(f"[ok] issues found: {benchmark['qa_issues_found']}")

        print("[step] qa fix")
        fix_started = time.perf_counter()
        if args.resume and not args.force and _valid_subtitle(paths["qa_fixed"], source_cues, dependency=paths["polished"]) and _valid_report(paths["qa_fixed_report"], dependency=paths["qa_fixed"]):
            print(f"[resume] QA fixed subtitle ready: {paths['qa_fixed']}")
            fix_code = 0
        else:
            fix_code = _call_silenced(
                run_qa,
                source_path=source_path,
                raw_path=paths["raw"],
                polished_path=paths["polished"],
                report_path=paths["qa_fixed_report"],
                output_path=paths["qa_fixed"],
                mode="fix",
                model=args.polish_model,
                profile_name=args.profile,
                legacy_glossary_path=None,
                title_glossary_path=args.title_glossary,
                batch_size=qa_batch_size,
                ollama_url=args.ollama_url,
            )
        benchmark["qa_fix_seconds"] = _round_seconds(time.perf_counter() - fix_started)
        if fix_code != 0:
            print("[warn] QA fix failed; polished candidate will be preserved as final.")
        else:
            final_candidate = paths["qa_fixed"]
            benchmark["fixed_cues"] = _read_report_count(paths["qa_fixed_report"], "fixed_cues")
            print(f"[ok] fixed cues: {benchmark['fixed_cues']}")

    if args.split_cue_repair:
        print("[step] split cue repair")
        split_started = time.perf_counter()
        if args.resume and not args.force and _valid_subtitle(paths["split_repaired"], source_cues, dependency=final_candidate):
            print(f"[resume] split cue repair ready: {paths['split_repaired']}")
            final_candidate = paths["split_repaired"]
        else:
            split_code, split_stats = _call_silenced(
                run_split_cue_repair,
                source_path=source_path,
                input_path=final_candidate,
                output_path=paths["split_repaired"],
                model=args.polish_model,
                profile=args.profile,
                ollama_url=args.ollama_url,
                max_groups=args.split_cue_max_groups,
                group_batch_size=args.split_cue_batch_size,
                dry_run=False,
            )
            if split_code != 0:
                print("[warn] split cue repair failed; previous safe candidate will be preserved.")
            else:
                final_candidate = paths["split_repaired"]
                benchmark["split_cue_groups"] = split_stats.groups_found
                benchmark["split_cue_attempted_groups"] = split_stats.groups_attempted
                benchmark["split_cue_repaired_groups"] = split_stats.groups_repaired
                benchmark["split_cue_changed_cues"] = split_stats.cues_changed
                benchmark["split_cue_invalid_groups"] = split_stats.invalid_groups
                benchmark["mojibake_warnings"] = split_stats.mojibake_warnings
                print(
                    "[ok] split cue groups repaired: "
                    f"{split_stats.groups_repaired}/{split_stats.groups_found}"
                )
                print(f"[ok] split cue changed cues: {split_stats.cues_changed}")
        benchmark["split_cue_seconds"] = _round_seconds(time.perf_counter() - split_started)
    else:
        print("[step] split cue repair")
        print("[warn] split cue repair skipped by --skip-split-cue-repair.")

    if args.postprocess:
        print("[step] postprocess")
        postprocess_started = time.perf_counter()
        if args.resume and not args.force and _valid_subtitle(paths["postprocessed"], source_cues, dependency=final_candidate):
            print(f"[resume] postprocessed subtitle ready: {paths['postprocessed']}")
            final_candidate = paths["postprocessed"]
        else:
            postprocess_code, postprocess_stats = _call_silenced(
                postprocess_subtitle,
                input_path=final_candidate,
                output_path=paths["postprocessed"],
                reference_path=source_path,
                profile=args.profile,
            )
            if postprocess_code != 0:
                print("[warn] postprocess failed; previous safe candidate will be preserved.")
            else:
                final_candidate = paths["postprocessed"]
                benchmark["postprocess_changed_cues"] = postprocess_stats.changed_cues
                benchmark["postprocess_command_fixes"] = postprocess_stats.command_fixes
                benchmark["postprocess_literal_fixes"] = postprocess_stats.literal_fixes
                benchmark["postprocess_wrapped_cues"] = postprocess_stats.wrapped_cues
                benchmark["mojibake_warnings"] = scan_srt_for_mojibake(paths["postprocessed"])
                print(f"[ok] postprocess changed cues: {postprocess_stats.changed_cues}")
        benchmark["postprocess_seconds"] = _round_seconds(time.perf_counter() - postprocess_started)
    else:
        print("[step] postprocess")
        print("[warn] postprocess skipped by --skip-postprocess.")

    if args.corrections:
        print("[step] corrections")
        correction_started = time.perf_counter()
        if args.resume and not args.force and _valid_subtitle(paths["corrected"], source_cues, dependency=final_candidate):
            print(f"[resume] corrected subtitle ready: {paths['corrected']}")
            final_candidate = paths["corrected"]
        else:
            try:
                corrected_cues, correction_fixes, correction_debug = apply_correction_memory(
                    source_cues,
                    read_subtitle(final_candidate),
                    profile=args.profile,
                    title=args.title,
                    collect_debug=True,
                )
                correction_errors = validate_structure(source_cues, corrected_cues)
                if correction_errors:
                    for error in correction_errors:
                        print(f"[warn] correction structure error: {error}")
                    print("[warn] corrections failed; previous safe candidate will be preserved.")
                else:
                    write_srt(paths["corrected"], corrected_cues)
                    final_candidate = paths["corrected"]
                    benchmark["correction_applied_cues"] = len(correction_fixes)
                    correction_debug_payload = [
                        {
                            "cue_id": item.cue_id,
                            "matched": item.matched,
                            "reason": item.reason,
                            "source_en": item.source_en,
                            "approved_fix": item.approved_fix,
                        }
                        for item in correction_debug
                    ]
                    missed = [item for item in correction_debug_payload if not item["matched"]]
                    benchmark["correction_debug"] = correction_debug_payload
                    benchmark["correction_missed_cues"] = len(missed)
                    benchmark["correction_missed_cue_ids"] = [item["cue_id"] for item in missed]
                    benchmark["mojibake_warnings"] = scan_srt_for_mojibake(paths["corrected"])
                    for fix in correction_fixes:
                        print(f"[fix] cue {fix.cue_id}: {fix.kind} -> preferred_tr ({fix.scope}: {fix.trigger})")
                    print(f"[ok] corrections applied: {len(correction_fixes)}")
            except Exception as exc:
                print(f"[warn] corrections failed; previous safe candidate will be preserved: {exc}")
        benchmark["correction_seconds"] = _round_seconds(time.perf_counter() - correction_started)
    else:
        print("[step] corrections")
        print("[warn] correction memory skipped by --skip-corrections.")

    if args.quality_pipeline:
        print("[step] quality pipeline")
        quality_started = time.perf_counter()
        if args.resume and not args.force and _quality_pipeline_stage_ready(paths["quality"], source_cues, dependency=final_candidate):
            print(f"[resume] quality pipeline subtitle ready: {paths['quality']}")
            final_candidate = paths["quality"]
        else:
            try:
                result = run_quality_pipeline(
                    source_path=source_path,
                    raw_path=paths["raw"],
                    candidate_path=final_candidate,
                    output_path=paths["quality"],
                    profile_name=args.profile,
                    title=args.title,
                    model=args.polish_model,
                    ollama_url=args.ollama_url,
                    work_root=args.quality_work_dir,
                    resume=args.resume,
                    force=args.force,
                    skip_backtranslation=args.skip_backtranslation,
                    risk_threshold=args.risk_threshold,
                )
                benchmark["quality_pipeline_changed_cues"] = result.changed_cues
                benchmark["quality_pipeline_risky_lines"] = result.risk_count
                benchmark["quality_pipeline_issues_found"] = result.qa_issues_found
                benchmark["quality_pipeline_report"] = str(result.report_path)
                benchmark["quality_pipeline_message"] = result.message
                if result.ok:
                    final_candidate = paths["quality"]
                    print(f"[ok] quality pipeline wrote: {paths['quality']}")
                    print(f"[ok] quality pipeline changed cues: {result.changed_cues}")
                    print(f"[ok] quality pipeline risky lines: {result.risk_count}")
                else:
                    print(f"[warn] quality pipeline fallback preserved: {result.message}")
            except Exception as exc:
                benchmark["quality_pipeline_message"] = str(exc)
                print(f"[warn] quality pipeline failed; previous safe candidate preserved: {exc}")
        benchmark["quality_pipeline_seconds"] = _round_seconds(time.perf_counter() - quality_started)
    else:
        print("[step] quality pipeline")
        print("[warn] quality pipeline skipped by default; use --quality-pipeline.")

    final_code = _write_final(source_path, paths["raw"], final_candidate, output_path)
    if final_code != 0:
        _finish_benchmark(benchmark, benchmark_path, "final_error", total_started_at, source_path, output_path, paths["raw"])
        return final_code

    if (cache_enabled or cache_save_enabled) and cache_result:
        try:
            metadata = save_cache_entry(
                cache_dir=args.cache_dir,
                cache_key=cache_result.key,
                fingerprint=cache_result.fingerprint,
                input_path=input_path,
                final_path=output_path,
                output_path=output_path,
                profile=args.profile,
                title=args.title,
                cue_count=cue_count,
                source_cues=source_cues,
                benchmark_path=benchmark_path,
            )
            benchmark["cache_saved"] = True
            benchmark["cache_source"] = str(output_path)
            benchmark["cache_metadata"] = metadata
            print(f"[cache] saved: {cache_result.key}")
        except Exception as exc:
            benchmark["cache_saved"] = False
            benchmark["cache_message"] = str(exc)
            print(f"[warn] cache save failed: {exc}")

    _finish_benchmark(benchmark, benchmark_path, "ok", total_started_at, source_path, output_path, paths["raw"])
    if benchmark.get("cache_saved") and cache_result:
        attach_benchmark_to_entry(args.cache_dir, cache_result.key, benchmark_path)
    if benchmark_path:
        print(f"[ok] benchmark report wrote: {benchmark_path}")

    if not args.keep_intermediate:
        _cleanup(paths, output_path)

    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Run NLLB -> Qwen polish -> QA -> final Turkish subtitle pipeline.")
    parser.add_argument("--input", default=None, help="Input source .srt or .vtt path.")
    parser.add_argument("--output", default=None, help="Final AI Turkish .srt output path.")
    parser.add_argument("--source-lang", default="eng_Latn", help="NLLB source language code.")
    parser.add_argument("--target-lang", default="tur_Latn", help="NLLB target language code.")
    parser.add_argument("--translation-model", default=DEFAULT_TRANSLATION_MODEL, help="Hugging Face CT2 NLLB model.")
    parser.add_argument("--device", default="cuda", choices=["cuda", "cpu"], help="Preferred CTranslate2 device.")
    parser.add_argument("--polish-model", default="qwen3:8b", help="Ollama model for polish and semantic QA.")
    parser.add_argument("--profile", default="default", help="Subtitle profile name.")
    parser.add_argument("--title-glossary", default=None, help="Optional title-specific glossary JSON path.")
    parser.add_argument("--skip-polish", action="store_true", help="Use raw NLLB translation without Ollama polish.")
    parser.add_argument("--skip-qa", action="store_true", help="Skip QA report/fix and write polished candidate as final.")
    parser.add_argument(
        "--split-cue-repair",
        dest="split_cue_repair",
        action="store_true",
        default=True,
        help="Repair split sentence cues after QA while preserving timing.",
    )
    parser.add_argument(
        "--skip-split-cue-repair",
        dest="split_cue_repair",
        action="store_false",
        help="Skip split sentence cue repair.",
    )
    parser.add_argument(
        "--split-cue-max-groups",
        type=int,
        default=None,
        help="Repair only the first N detected split cue groups.",
    )
    parser.add_argument(
        "--split-cue-batch-size",
        type=int,
        default=6,
        help="How many split cue groups to repair per Ollama request.",
    )
    parser.add_argument("--postprocess", dest="postprocess", action="store_true", default=True, help="Run deterministic final cleanup.")
    parser.add_argument("--skip-postprocess", dest="postprocess", action="store_false", help="Skip deterministic final cleanup.")
    parser.add_argument("--corrections", dest="corrections", action="store_true", default=True, help="Apply deterministic correction memory.")
    parser.add_argument("--skip-corrections", dest="corrections", action="store_false", help="Skip deterministic correction memory.")
    parser.add_argument("--quality-pipeline", action="store_true", help="Run modular context-aware quality pipeline after legacy stages.")
    parser.add_argument("--quality-work-dir", default="work", help="Quality pipeline work directory.")
    parser.add_argument("--skip-backtranslation", action="store_true", help="Skip optional quality back-translation QA placeholder.")
    parser.add_argument("--risk-threshold", type=int, default=55, help="Risk score threshold for targeted quality fixes.")
    parser.add_argument("--human-review", action="store_true", help="Reserved: generate human review artifacts through the quality pipeline.")
    parser.add_argument("--qa-only", action="store_true", help="Reserved: run quality QA-only mode.")
    parser.add_argument("--force-stage", default="", help="Reserved quality stage name to force.")
    parser.add_argument("--title", default=None, help="Optional title-specific correction memory name, for example the_wire.")
    parser.add_argument("--resume", action="store_true", help="Reuse valid intermediate files and continue from the last safe stage.")
    parser.add_argument("--force", action="store_true", help="Overwrite final output and regenerate intermediates.")
    parser.add_argument("--max-cues", type=int, default=None, help="Process only the first N cues for benchmarking.")
    parser.add_argument("--batch-size", type=int, default=None, help="Shared polish/QA batch size, max 20.")
    parser.add_argument("--intermediate-dir", default="output", help="Directory for intermediate files.")
    parser.add_argument("--benchmark-report", default=None, help="Optional benchmark JSON report path.")
    parser.add_argument("--keep-intermediate", dest="keep_intermediate", action="store_true", default=True)
    parser.add_argument("--no-keep-intermediate", dest="keep_intermediate", action="store_false")
    parser.add_argument("--cache", action="store_true", help="Use subtitle cache before running the long pipeline.")
    parser.add_argument("--no-cache", dest="no_cache", action="store_true", help="Disable cache lookup and cache save.")
    parser.add_argument("--cache-dir", default="cache/subtitles", help="Subtitle cache directory.")
    parser.add_argument("--cache-save", action="store_true", help="Save final subtitle into cache after a successful run.")
    parser.add_argument("--cache-accept-final", default=None, help="Import an existing clean final SRT into cache without running the pipeline.")
    parser.add_argument("--cache-list", action="store_true", help="List subtitle cache entries and exit.")
    parser.add_argument("--cache-info", default=None, help="Print metadata for one cache key and exit.")
    parser.add_argument("--cache-clear-stale", action="store_true", help="Remove incomplete cache entries and exit.")
    parser.add_argument("--translation-batch-size", type=int, default=4, help="NLLB cue batch size.")
    parser.add_argument("--polish-batch-size", type=int, default=12, help="Ollama polish cue batch size.")
    parser.add_argument("--qa-batch-size", type=int, default=12, help="Ollama QA cue batch size.")
    parser.add_argument("--max-input-tokens", type=int, default=256, help="NLLB max input tokens per cue.")
    parser.add_argument("--max-new-tokens", type=int, default=192, help="NLLB max generated tokens per cue.")
    parser.add_argument("--ollama-url", default=DEFAULT_OLLAMA_URL, help="Ollama generate API URL.")
    return parser


def main() -> int:
    return process(build_parser().parse_args())


if __name__ == "__main__":
    raise SystemExit(main())
