from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import shutil
from typing import Any

from correction_memory import memory_path_for
from encoding_guard import scan_srt_for_mojibake
from subtitle_io import SubtitleCue, read_subtitle, validate_structure


LAB_ROOT = Path(__file__).resolve().parent
CACHE_SCHEMA_VERSION = 1
QUALITY_PIPELINE_VERSION = 2


@dataclass(frozen=True)
class CacheKeyResult:
    key: str
    fingerprint: dict[str, Any]


def resolve_lab_path(path: str | Path | None) -> Path | None:
    if not path:
        return None
    value = Path(path)
    if value.is_absolute():
        return value
    return LAB_ROOT / value


def resolve_cache_dir(cache_dir: str | Path) -> Path:
    value = Path(cache_dir)
    if value.is_absolute():
        return value
    return LAB_ROOT / value


def file_hash(path: str | Path | None) -> str:
    resolved = resolve_lab_path(path)
    if not resolved or not resolved.exists() or not resolved.is_file():
        return ""
    digest = hashlib.sha256()
    with resolved.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _json_hash(payload: Any) -> str:
    raw = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()


def _hash_paths(paths: list[Path]) -> str:
    payload: list[dict[str, str]] = []
    for path in paths:
        payload.append(
            {
                "path": str(path.relative_to(LAB_ROOT)) if path.is_relative_to(LAB_ROOT) else str(path),
                "sha256": file_hash(path),
            }
        )
    return _json_hash(payload)


def correction_memory_paths(profile: str | None = None, title: str | None = None) -> list[Path]:
    paths = []
    if title:
        paths.append(memory_path_for("title", title))
    if profile:
        paths.append(memory_path_for("profile", profile))
    paths.append(memory_path_for("global"))
    return paths


def build_cache_key(
    *,
    input_path: str | Path,
    profile: str | None,
    title: str | None,
    title_glossary: str | Path | None,
    source_lang: str,
    target_lang: str,
    translation_model: str,
    polish_model: str,
    postprocess: bool,
    corrections: bool,
    skip_polish: bool = False,
    skip_qa: bool = False,
    max_cues: int | None = None,
    quality_pipeline: bool = False,
) -> CacheKeyResult:
    input_resolved = resolve_lab_path(input_path)
    if not input_resolved or not input_resolved.exists():
        raise FileNotFoundError(f"cache input not found: {input_path}")

    glossary_path = resolve_lab_path(title_glossary)
    memory_paths = correction_memory_paths(profile=profile, title=title) if corrections else []
    fingerprint = {
        "schema": CACHE_SCHEMA_VERSION,
        "input_sha256": file_hash(input_resolved),
        "input_filename": input_resolved.name,
        "source_lang": source_lang,
        "target_lang": target_lang,
        "translation_model": translation_model,
        "polish_model": polish_model,
        "profile": profile or "default",
        "title": title or "",
        "title_glossary_path": str(title_glossary or ""),
        "title_glossary_sha256": file_hash(glossary_path),
        "correction_memory_sha256": _hash_paths(memory_paths),
        "postprocess": bool(postprocess),
        "corrections": bool(corrections),
        "skip_polish": bool(skip_polish),
        "skip_qa": bool(skip_qa),
        "max_cues": max_cues,
    }
    if quality_pipeline:
        style_paths = [
            LAB_ROOT / "configs" / "style_bibles" / "default_tr_subtitle_style.json",
            LAB_ROOT / "configs" / "style_bibles" / f"{profile or 'default'}.json",
        ]
        if title:
            style_paths.append(LAB_ROOT / "configs" / "style_bibles" / f"{title}.json")
        fingerprint.update(
            {
                "quality_pipeline": True,
                "quality_pipeline_version": QUALITY_PIPELINE_VERSION,
                "quality_style_bible_sha256": _hash_paths([path for path in style_paths if path.exists()]),
            }
        )
    return CacheKeyResult(key=_json_hash(fingerprint)[:32], fingerprint=fingerprint)


def entry_dir(cache_dir: str | Path, cache_key: str) -> Path:
    return resolve_cache_dir(cache_dir) / cache_key


def final_path_for(cache_dir: str | Path, cache_key: str) -> Path:
    return entry_dir(cache_dir, cache_key) / "final.srt"


def metadata_path_for(cache_dir: str | Path, cache_key: str) -> Path:
    return entry_dir(cache_dir, cache_key) / "metadata.json"


def benchmark_path_for(cache_dir: str | Path, cache_key: str) -> Path:
    return entry_dir(cache_dir, cache_key) / "benchmark.json"


def read_metadata(cache_dir: str | Path, cache_key: str) -> dict[str, Any] | None:
    path = metadata_path_for(cache_dir, cache_key)
    if not path.exists():
        return None
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return None
    return payload if isinstance(payload, dict) else None


def validate_cache_entry(cache_dir: str | Path, cache_key: str, reference_cues: list[SubtitleCue]) -> tuple[bool, str]:
    metadata = read_metadata(cache_dir, cache_key)
    if not metadata:
        return False, "metadata_missing"
    if metadata.get("cache_key") != cache_key:
        return False, "metadata_key_mismatch"
    if metadata.get("status") != "ok":
        return False, "metadata_status_not_ok"

    cached_final = final_path_for(cache_dir, cache_key)
    if not cached_final.exists():
        return False, "final_missing"
    try:
        cached_cues = read_subtitle(cached_final)
    except Exception as exc:
        return False, f"final_unreadable:{exc}"
    errors = validate_structure(reference_cues, cached_cues)
    if errors:
        return False, "structure_error:" + "; ".join(errors[:3])
    if scan_srt_for_mojibake(cached_final):
        return False, "mojibake_detected"
    return True, "ok"


def restore_cache_entry(cache_dir: str | Path, cache_key: str, output_path: str | Path) -> Path:
    cached_final = final_path_for(cache_dir, cache_key)
    output = Path(output_path)
    output.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(cached_final, output)
    return output


def save_cache_entry(
    *,
    cache_dir: str | Path,
    cache_key: str,
    fingerprint: dict[str, Any],
    input_path: str | Path,
    final_path: str | Path,
    output_path: str | Path,
    profile: str | None,
    title: str | None,
    cue_count: int,
    source_cues: list[SubtitleCue],
    benchmark_path: str | Path | None = None,
) -> dict[str, Any]:
    final = Path(final_path)
    if not final.exists():
        raise FileNotFoundError(f"cache final not found: {final}")
    final_cues = read_subtitle(final)
    structure_errors = validate_structure(source_cues, final_cues)
    if structure_errors:
        raise ValueError("cache save blocked by structure errors: " + "; ".join(structure_errors[:3]))
    mojibake = scan_srt_for_mojibake(final)
    if mojibake:
        raise ValueError(f"cache save blocked by mojibake warnings: {len(mojibake)}")

    directory = entry_dir(cache_dir, cache_key)
    directory.mkdir(parents=True, exist_ok=True)
    cached_final = directory / "final.srt"
    shutil.copy2(final, cached_final)

    copied_benchmark = ""
    if benchmark_path:
        source_benchmark = Path(benchmark_path)
        if source_benchmark.exists():
            copied_benchmark = str(directory / "benchmark.json")
            shutil.copy2(source_benchmark, copied_benchmark)

    metadata = {
        "schema": CACHE_SCHEMA_VERSION,
        "cache_key": cache_key,
        "source_hash": fingerprint.get("input_sha256", ""),
        "fingerprint": fingerprint,
        "profile": profile or "default",
        "title": title or "",
        "input_filename": Path(input_path).name,
        "output_filename": Path(output_path).name,
        "model_info": {
            "translation_model": fingerprint.get("translation_model", ""),
            "polish_model": fingerprint.get("polish_model", ""),
            "source_lang": fingerprint.get("source_lang", ""),
            "target_lang": fingerprint.get("target_lang", ""),
        },
        "title_glossary_hash": fingerprint.get("title_glossary_sha256", ""),
        "correction_memory_hash": fingerprint.get("correction_memory_sha256", ""),
        "created_at": datetime.now(timezone.utc).isoformat(),
        "cue_count": cue_count,
        "final_sha256": file_hash(cached_final),
        "benchmark": copied_benchmark,
        "status": "ok",
    }
    metadata_path_for(cache_dir, cache_key).write_text(
        json.dumps(metadata, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    return metadata


def attach_benchmark_to_entry(cache_dir: str | Path, cache_key: str, benchmark_path: str | Path | None) -> bool:
    if not benchmark_path:
        return False
    source_benchmark = Path(benchmark_path)
    if not source_benchmark.exists():
        return False
    metadata = read_metadata(cache_dir, cache_key)
    if not metadata:
        return False
    cached_benchmark = benchmark_path_for(cache_dir, cache_key)
    cached_benchmark.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(source_benchmark, cached_benchmark)
    metadata["benchmark"] = str(cached_benchmark)
    metadata["benchmark_sha256"] = file_hash(cached_benchmark)
    metadata_path_for(cache_dir, cache_key).write_text(
        json.dumps(metadata, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    return True


def list_cache_entries(cache_dir: str | Path = "cache/subtitles") -> list[dict[str, Any]]:
    root = resolve_cache_dir(cache_dir)
    if not root.exists():
        return []
    entries: list[dict[str, Any]] = []
    for child in sorted(root.iterdir()):
        if not child.is_dir():
            continue
        metadata = read_metadata(root, child.name)
        if metadata:
            entries.append(metadata)
    return entries


def cache_info(cache_dir: str | Path, cache_key: str) -> dict[str, Any] | None:
    return read_metadata(cache_dir, cache_key)


def clear_stale(cache_dir: str | Path = "cache/subtitles") -> int:
    root = resolve_cache_dir(cache_dir)
    if not root.exists():
        return 0
    removed = 0
    for child in root.iterdir():
        if not child.is_dir():
            continue
        metadata = read_metadata(root, child.name)
        final = child / "final.srt"
        if metadata and metadata.get("cache_key") == child.name and final.exists():
            continue
        shutil.rmtree(child, ignore_errors=True)
        removed += 1
    return removed
