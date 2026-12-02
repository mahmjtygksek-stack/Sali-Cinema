from __future__ import annotations

from dataclasses import replace
from datetime import datetime, timezone
import json
from pathlib import Path
import re
import sys
from typing import Any

from apply_subtitle_review import load_memory, save_memory
from encoding_guard import clean_json_strings, clean_known_mojibake, scan_srt_for_mojibake
from quality_stages import _generate_json
from quality_style import load_style_bible, style_prompt_block
from subtitle_io import SubtitleCue, read_subtitle, validate_structure, write_srt


LAB_ROOT = Path(__file__).resolve().parent
DEFAULT_OLLAMA_URL = "http://localhost:11434/api/generate"

MODEL_EXPLANATION_RE = re.compile(
    r"\b(thinking|analysis|reasoning|json|markdown|here is|i need to|okay, the user|"
    r"ceviri:|açıklama:|not:|öneri:)\b",
    re.IGNORECASE,
)
ENGLISH_LEFTOVER_RE = re.compile(
    r"\b(roger that|copy that|ten-hut|stand by|nah|yeah|okay|all right|you know|"
    r"some of us|what is it|come on|bro|dude)\b",
    re.IGNORECASE,
)


def _safe_slug(value: str) -> str:
    slug = re.sub(r"[^a-z0-9_-]+", "_", str(value or "").strip().lower())
    return re.sub(r"_+", "_", slug).strip("_") or "untitled"


def _season_dir(season: int) -> str:
    return f"season_{season:02d}"


def _episode_dir(episode: int) -> str:
    return f"episode_{episode:02d}"


def watch_report_path(title: str, season: int, episode: int) -> Path:
    return LAB_ROOT / "review" / _safe_slug(title) / _season_dir(season) / _episode_dir(episode) / "watch_reports.json"


def watch_auto_fix_paths(title: str, season: int, episode: int) -> tuple[Path, Path]:
    root = LAB_ROOT / "review" / _safe_slug(title) / _season_dir(season) / _episode_dir(episode)
    return root / "watch_auto_fix_report.json", root / "watch_auto_fix_report.md"


def library_srt_path(title: str, season: int, episode: int, language: str = "tr") -> Path:
    return LAB_ROOT / "library" / "subtitles" / _safe_slug(title) / _season_dir(season) / _episode_dir(episode) / f"{language}.ai.srt"


def memory_path(title: str) -> Path:
    return LAB_ROOT / "work" / "memory" / _safe_slug(title) / "correction_memory.json"


def context_paths(title: str, season: int, episode: int) -> dict[str, Path]:
    root = LAB_ROOT / "work" / "context" / _safe_slug(title) / _season_dir(season) / _episode_dir(episode)
    return {
        "semantic_units": root / "semantic_units.json",
        "source_analysis": root / "source_analysis.json",
    }


def _read_json(path: Path, default: Any) -> Any:
    if not path.exists():
        return default
    try:
        return clean_json_strings(json.loads(path.read_text(encoding="utf-8-sig")))
    except Exception as exc:
        print(f"[warn] could not read {path}: {exc}", file=sys.stderr)
        return default


def _write_json(path: Path, payload: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(clean_json_strings(payload), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def _write_md(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


def _flat(text: str) -> str:
    return re.sub(r"\s+", " ", clean_known_mojibake(str(text or "")).replace("\n", " ")).strip()


def _cue_timestamp(cue: SubtitleCue) -> str:
    return f"{cue.start} --> {cue.end}"


def _cue_row(cue: SubtitleCue) -> dict[str, Any]:
    return {"id": cue.index, "timestamp": _cue_timestamp(cue), "text": cue.text}


def _cue_map(cues: list[SubtitleCue]) -> dict[int, SubtitleCue]:
    return {cue.index: cue for cue in cues}


def _time_to_seconds(value: str) -> float:
    raw = str(value or "").strip().replace(",", ".")
    parts = raw.split(":")
    try:
        if len(parts) == 3:
            hours, minutes, seconds = parts
            return int(hours) * 3600 + int(minutes) * 60 + float(seconds)
        if len(parts) == 2:
            minutes, seconds = parts
            return int(minutes) * 60 + float(seconds)
        return float(raw)
    except Exception as exc:
        raise ValueError(f"invalid time value: {value}") from exc


def _srt_time_to_seconds(value: str) -> float:
    return _time_to_seconds(value.replace(",", "."))


def load_watch_reports(title: str, season: int, episode: int) -> list[dict[str, Any]]:
    payload = _read_json(watch_report_path(title, season, episode), {"items": []})
    if isinstance(payload, list):
        return [row for row in payload if isinstance(row, dict)]
    items = payload.get("items") if isinstance(payload, dict) else []
    return [row for row in items if isinstance(row, dict)]


def _write_watch_reports(title: str, season: int, episode: int, reports: list[dict[str, Any]]) -> None:
    _write_json(
        watch_report_path(title, season, episode),
        {
            "title": _safe_slug(title),
            "season": int(season),
            "episode": int(episode),
            "items": reports,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        },
    )


def _is_report_resolved(report: dict[str, Any]) -> bool:
    return bool(report.get("processed")) or str(report.get("status", "")).lower() == "resolved"


def _mark_reports_resolved(
    reports: list[dict[str, Any]],
    applied_cue_ids: list[int],
    *,
    fix_summary: str,
    only_report_ids: set[str] | None = None,
) -> int:
    applied = {int(cue_id) for cue_id in applied_cue_ids if int(cue_id) > 0}
    if not applied:
        return 0
    processed_at = datetime.now(timezone.utc).isoformat()
    count = 0
    for report in reports:
        report_id = str(report.get("report_id") or "")
        if only_report_ids is not None and report_id not in only_report_ids:
            continue
        report_ids = set(_target_ids_from_reports([report]))
        matched = sorted(applied.intersection(report_ids))
        if not matched:
            continue
        report["status"] = "resolved"
        report["processed"] = True
        report["processed_at"] = processed_at
        report["applied_cue_ids"] = matched
        report["fix_summary"] = fix_summary
        count += 1
    return count


def _mark_already_changed_reports(reports: list[dict[str, Any]], current_cues: list[SubtitleCue]) -> int:
    by_id = _cue_map(current_cues)
    processed_at = datetime.now(timezone.utc).isoformat()
    count = 0
    for report in reports:
        if _is_report_resolved(report):
            continue
        cue_ids = _target_ids_from_reports([report])
        if not cue_ids:
            continue
        reported_text = _flat(report.get("current_turkish") or (report.get("current_cue") or {}).get("text") or "")
        if not reported_text:
            continue
        changed_ids: list[int] = []
        for cue_id in cue_ids:
            cue = by_id.get(cue_id)
            if cue and _flat(cue.text) != reported_text:
                changed_ids.append(cue_id)
        if not changed_ids:
            continue
        report["status"] = "resolved"
        report["processed"] = True
        report["processed_at"] = processed_at
        report["applied_cue_ids"] = changed_ids
        report["fix_summary"] = "already resolved before lifecycle tracking; current SRT differs from reported bad text"
        count += 1
    return count


def list_watch_reports(*, title: str, season: int, episode: int, top: int | None = None) -> int:
    reports = load_watch_reports(title, season, episode)
    if not reports:
        print(f"[info] no watch reports found: {watch_report_path(title, season, episode)}")
        return 0
    rows = reports[:top] if top else reports
    for number, row in enumerate(rows, start=1):
        cue_ids = row.get("guessed_cue_ids") or row.get("cue_ids") or []
        if not cue_ids and isinstance(row.get("current_cue"), dict):
            cue_ids = row["current_cue"].get("ids") or row["current_cue"].get("id") or []
        timestamp = row.get("timestamp_range") or {}
        status = "resolved" if _is_report_resolved(row) else str(row.get("status") or "open")
        print(f"\n#{number} | status={status} | cues={cue_ids} | {timestamp.get('start')} -> {timestamp.get('end')}")
        print(f"current: {_flat(row.get('current_turkish', ''))}")
        surrounding = row.get("surrounding_turkish") or {}
        previous = surrounding.get("previous") if isinstance(surrounding, dict) else []
        next_rows = surrounding.get("next") if isinstance(surrounding, dict) else []
        if previous:
            print("previous:")
            for cue in previous:
                print(f"  - {_flat(cue.get('text', ''))}")
        if next_rows:
            print("next:")
            for cue in next_rows:
                print(f"  - {_flat(cue.get('text', ''))}")
    print(f"\n[ok] reports: {len(reports)}")
    return 0


def clear_watch_reports(*, title: str, season: int, episode: int, resolved: bool) -> int:
    reports = load_watch_reports(title, season, episode)
    if not reports:
        print(f"[info] no watch reports found: {watch_report_path(title, season, episode)}")
        return 0
    if not resolved:
        print("[error] only --resolved clear is supported for safety", file=sys.stderr)
        return 1
    keep = [row for row in reports if not _is_report_resolved(row)]
    removed = [row for row in reports if _is_report_resolved(row)]
    if removed:
        archive_path = watch_report_path(title, season, episode).with_name("watch_reports.resolved_archive.json")
        existing = _read_json(archive_path, {"items": []})
        archived_items = existing.get("items") if isinstance(existing, dict) else []
        if not isinstance(archived_items, list):
            archived_items = []
        archived_items.extend(removed)
        _write_json(
            archive_path,
            {
                "title": _safe_slug(title),
                "season": int(season),
                "episode": int(episode),
                "items": archived_items,
                "updated_at": datetime.now(timezone.utc).isoformat(),
            },
        )
    _write_watch_reports(title, season, episode, keep)
    print(f"[ok] removed resolved reports: {len(removed)}")
    if removed:
        print(f"[ok] archived: {watch_report_path(title, season, episode).with_name('watch_reports.resolved_archive.json')}")
    print(f"[ok] remaining reports: {len(keep)}")
    return 0


def reset_watch_reports(*, title: str, season: int, episode: int, items: str) -> int:
    reports = load_watch_reports(title, season, episode)
    if not reports:
        print(f"[info] no watch reports found: {watch_report_path(title, season, episode)}")
        return 0
    wanted: set[int] = set()
    for chunk in str(items or "").split(","):
        chunk = chunk.strip()
        if not chunk:
            continue
        try:
            wanted.add(int(chunk))
        except ValueError:
            print(f"[error] invalid report number: {chunk}", file=sys.stderr)
            return 1
    if not wanted:
        print("[error] no report numbers supplied", file=sys.stderr)
        return 1
    reset_count = 0
    for number, report in enumerate(reports, start=1):
        if number not in wanted:
            continue
        report["status"] = "open"
        report["processed"] = False
        report.pop("processed_at", None)
        report.pop("applied_cue_ids", None)
        report.pop("fix_summary", None)
        reset_count += 1
    _write_watch_reports(title, season, episode, reports)
    print(f"[ok] reset reports: {reset_count}")
    return 0


def _target_ids_from_reports(reports: list[dict[str, Any]]) -> list[int]:
    ids: list[int] = []
    for row in reports:
        candidates = row.get("guessed_cue_ids") or row.get("cue_ids") or []
        if not candidates and isinstance(row.get("current_cue"), dict):
            candidates = row["current_cue"].get("ids") or row["current_cue"].get("id") or []
        if not isinstance(candidates, list):
            candidates = [candidates]
        for value in candidates:
            try:
                cue_id = int(value)
            except Exception:
                continue
            if cue_id > 0 and cue_id not in ids:
                ids.append(cue_id)
    return sorted(ids)


def _target_ids_from_range(cues: list[SubtitleCue], start: str, end: str) -> list[int]:
    start_seconds = _time_to_seconds(start)
    end_seconds = _time_to_seconds(end)
    if end_seconds < start_seconds:
        start_seconds, end_seconds = end_seconds, start_seconds
    target: list[int] = []
    for cue in cues:
        cue_start = _srt_time_to_seconds(cue.start)
        cue_end = _srt_time_to_seconds(cue.end)
        if cue_end >= start_seconds and cue_start <= end_seconds:
            target.append(cue.index)
    return target


def _nearby(cue_ids: list[int], by_id: dict[int, SubtitleCue], radius: int = 3) -> list[dict[str, Any]]:
    if not cue_ids:
        return []
    wanted = range(max(1, min(cue_ids) - radius), max(cue_ids) + radius + 1)
    return [_cue_row(by_id[cue_id]) for cue_id in wanted if cue_id in by_id]


def _memory_snippets(memory: dict[str, Any], limit: int = 25) -> list[dict[str, Any]]:
    items = memory.get("items") if isinstance(memory, dict) else []
    if not isinstance(items, list):
        return []
    return [item for item in items if isinstance(item, dict)][:limit]


def _load_context(title: str, season: int, episode: int) -> dict[str, Any]:
    paths = context_paths(title, season, episode)
    return {
        "semantic_units": _read_json(paths["semantic_units"], {}),
        "source_analysis": _read_json(paths["source_analysis"], {}),
    }


def _semantic_for_ids(semantic_units: Any, cue_ids: list[int]) -> list[dict[str, Any]]:
    units = semantic_units.get("units") if isinstance(semantic_units, dict) else semantic_units
    if not isinstance(units, list):
        return []
    wanted = set(cue_ids)
    matches: list[dict[str, Any]] = []
    for unit in units:
        if not isinstance(unit, dict):
            continue
        unit_ids = unit.get("cue_ids") or unit.get("ids") or []
        try:
            normalized_ids = {int(value) for value in unit_ids}
        except Exception:
            normalized_ids = set()
        if wanted.intersection(normalized_ids):
            matches.append(unit)
    return matches[:5]


def _build_fix_prompt(context: dict[str, Any]) -> str:
    return f"""/no_think
Do not output reasoning.
Do not output analysis.
Do not explain.
Do not use markdown.
Return JSON only.

You are a senior Turkish subtitle doctor for Key & Peele.
Fix ONLY the target Turkish cues.
Use English source as truth.
Use surrounding dialogue, semantic unit context, comedy timing, style bible, and correction memory.
Keep punchlines natural in Turkish.
Fix awkward split cues, literal translation, filler words, wrong tone, and bad comedy rhythm.
Do not invent new meaning.
Do not add or remove cue ids.
Keep each cue short and subtitle-friendly.
Max 2 lines per cue.

Return exactly:
{{"items":[{{"id":123,"text":"Daha doğal Türkçe altyazı"}}],"confidence":0.0,"reason":"short reason"}}

Context:
{json.dumps(context, ensure_ascii=False, indent=2)[:18000]}
"""


def _build_retry_prompt(context: dict[str, Any], target_ids: list[int]) -> str:
    return f"""/no_think
Return JSON only. No markdown. No explanation.

Fix these exact Turkish subtitle cue ids: {target_ids}
You must return one item for every requested id.
Use the English source as truth and the current Turkish only as the bad line to improve.
Do not add or remove cue ids.
Do not change timestamps.
Keep Turkish natural, short, and subtitle-friendly.

JSON schema:
{{"items":[{{"id":{target_ids[0] if target_ids else 1},"text":"Düzeltilmiş Türkçe"}}],"confidence":0.75,"reason":"short"}}

Data:
{json.dumps(context, ensure_ascii=False, indent=2)[:12000]}
"""


def _validate_model_rows(payload: Any, target_ids: list[int]) -> tuple[list[dict[str, Any]], float, str]:
    if isinstance(payload, dict):
        rows = payload.get("items")
        raw_confidence = payload.get("confidence", 0.0)
        raw_reason = payload.get("reason", "targeted_fix")
    elif isinstance(payload, list):
        rows = payload
        raw_confidence = 0.75
        raw_reason = "targeted_fix_list_response"
    else:
        return [], 0.0, "model returned non-object JSON"
    if not isinstance(rows, list):
        return [], 0.0, "model response has no items list"
    normalized: list[dict[str, Any]] = []
    expected = sorted(target_ids)
    for row in rows:
        if not isinstance(row, dict):
            continue
        try:
            cue_id = int(row.get("id") or row.get("cue_id") or row.get("cueId") or row.get("index"))
        except Exception:
            continue
        text_value = (
            row.get("text")
            or row.get("turkish")
            or row.get("tr")
            or row.get("translation")
            or row.get("fixed_text")
            or row.get("suggested_text")
            or ""
        )
        text = clean_known_mojibake(str(text_value).strip())
        if cue_id in expected and text:
            normalized.append({"id": cue_id, "text": text})
    actual = sorted(row["id"] for row in normalized)
    if actual != expected:
        return [], 0.0, f"model ids {actual} did not match target ids {expected}"
    for row in normalized:
        text = row["text"]
        if MODEL_EXPLANATION_RE.search(text):
            return [], 0.0, f"model explanation leak in cue {row['id']}"
        lines = [line for line in text.splitlines() if line.strip()]
        if not lines or len(lines) > 2 or any(len(line.strip()) > 62 for line in lines):
            return [], 0.0, f"unsafe line length in cue {row['id']}"
    try:
        confidence = float(raw_confidence)
    except Exception:
        confidence = 0.0
    confidence = max(0.0, min(1.0, confidence))
    return normalized, confidence, clean_known_mojibake(str(raw_reason).strip())


def _english_leftover_count(cues: list[SubtitleCue]) -> int:
    return sum(1 for cue in cues if ENGLISH_LEFTOVER_RE.search(cue.text))


def validate_final(source_cues: list[SubtitleCue], final_cues: list[SubtitleCue], output_path: Path) -> dict[str, Any]:
    ids = [cue.index for cue in final_cues]
    missing_ids = [idx for idx in range(1, len(source_cues) + 1) if idx not in set(ids)]
    duplicate_ids = sorted({idx for idx in ids if ids.count(idx) > 1})
    empty_blocks = [cue.index for cue in final_cues if not cue.text.strip()]
    broken_order = ids != sorted(ids)
    structure_errors = validate_structure(source_cues, final_cues)
    model_explanations = [cue.index for cue in final_cues if MODEL_EXPLANATION_RE.search(cue.text)]
    too_long = [
        cue.index
        for cue in final_cues
        if len([line for line in cue.text.splitlines() if line.strip()]) > 2
        or any(len(line.strip()) > 62 for line in cue.text.splitlines() if line.strip())
    ]
    timestamp_invalid: list[int] = []
    for cue in final_cues:
        try:
            if _srt_time_to_seconds(cue.end) <= _srt_time_to_seconds(cue.start):
                timestamp_invalid.append(cue.index)
        except Exception:
            timestamp_invalid.append(cue.index)
    return {
        "cue_count": len(final_cues),
        "source_cue_count": len(source_cues),
        "structure_errors": structure_errors,
        "empty_blocks": empty_blocks,
        "missing_ids": missing_ids,
        "duplicate_ids": duplicate_ids,
        "broken_order": broken_order,
        "timestamps_valid": not timestamp_invalid,
        "timestamp_invalid": timestamp_invalid,
        "model_explanations": model_explanations,
        "english_leftovers": [cue.index for cue in final_cues if ENGLISH_LEFTOVER_RE.search(cue.text)][:30],
        "too_long_lines": too_long[:30],
        "mojibake_warnings": scan_srt_for_mojibake(output_path) if output_path.exists() else [],
    }


def _upsert_memory_item(memory: dict[str, Any], entry: dict[str, Any]) -> None:
    items = memory.setdefault("items", [])
    key = (entry.get("original_english_pattern", ""), entry.get("bad_turkish_pattern", ""))
    for index, existing in enumerate(items):
        if not isinstance(existing, dict):
            continue
        existing_key = (existing.get("original_english_pattern", ""), existing.get("bad_turkish_pattern", ""))
        if existing_key == key:
            items[index] = entry
            return
    items.append(entry)


def targeted_auto_fix(
    *,
    title: str,
    season: int,
    episode: int,
    source_path: Path,
    srt_path: Path,
    target_ids: list[int],
    apply: bool,
    mode: str,
    model: str = "qwen3:8b",
    ollama_url: str = DEFAULT_OLLAMA_URL,
) -> int:
    if not target_ids:
        print("[info] no target cues found")
        return 0
    source_cues = read_subtitle(source_path)
    current_cues = read_subtitle(srt_path)
    source_by_id = _cue_map(source_cues)
    current_by_id = _cue_map(current_cues)
    target_ids = [cue_id for cue_id in sorted(set(target_ids)) if cue_id in current_by_id and cue_id in source_by_id]
    if not target_ids:
        print("[info] target cues do not exist in source/final SRT")
        return 0

    context = _load_context(title, season, episode)
    memory_file = memory_path(title)
    memory = load_memory(memory_file, title)
    style = load_style_bible(profile="comedy", title=title)
    report_json, report_md = watch_auto_fix_paths(title, season, episode)
    before_leftovers = _english_leftover_count(current_cues)

    prompt_context = {
        "title": title,
        "season": season,
        "episode": episode,
        "mode": mode,
        "target_cues": [
            {
                "id": cue_id,
                "timestamp": _cue_timestamp(current_by_id[cue_id]),
                "source_en": source_by_id[cue_id].text,
                "current_tr": current_by_id[cue_id].text,
            }
            for cue_id in target_ids
        ],
        "surrounding_english": _nearby(target_ids, source_by_id, radius=3),
        "surrounding_turkish": _nearby(target_ids, current_by_id, radius=3),
        "semantic_units": _semantic_for_ids(context.get("semantic_units"), target_ids),
        "source_analysis_summary": context.get("source_analysis", {}).get("summary")
        if isinstance(context.get("source_analysis"), dict)
        else context.get("source_analysis"),
        "style_bible": json.loads(style_prompt_block(style)),
        "correction_memory": _memory_snippets(memory),
    }

    changed: list[dict[str, Any]] = []
    skipped: list[dict[str, Any]] = []
    rows: list[dict[str, Any]] = []
    confidence = 0.0
    reason = ""
    try:
        payload = _generate_json(_build_fix_prompt(prompt_context), model=model, ollama_url=ollama_url, timeout=240)
        rows, confidence, reason = _validate_model_rows(payload, target_ids)
        if not rows:
            payload = _generate_json(_build_retry_prompt(prompt_context, target_ids), model=model, ollama_url=ollama_url, timeout=240)
            rows, confidence, reason = _validate_model_rows(payload, target_ids)
    except Exception as exc:
        skipped.append({"cue_ids": target_ids, "reason": f"model failed: {exc}"})

    if rows:
        replacement = {row["id"]: row["text"] for row in rows}
        next_cues = [
            replace(cue, text=replacement[cue.index]) if cue.index in replacement else cue
            for cue in current_cues
        ]
        validation_probe_path = srt_path
        validation = validate_final(source_cues, next_cues, validation_probe_path)
        after_leftovers = _english_leftover_count(next_cues)
        changed_lines_safe = all(
            cue.index not in replacement
            or (
                cue.text.strip()
                and not MODEL_EXPLANATION_RE.search(cue.text)
                and len([line for line in cue.text.splitlines() if line.strip()]) <= 2
                and all(len(line.strip()) <= 62 for line in cue.text.splitlines() if line.strip())
            )
            for cue in next_cues
        )
        safe = (
            not validation["structure_errors"]
            and not validation["empty_blocks"]
            and not validation["missing_ids"]
            and not validation["duplicate_ids"]
            and validation["broken_order"] is False
            and validation["timestamps_valid"] is True
            and not validation["model_explanations"]
            and changed_lines_safe
            and after_leftovers <= before_leftovers
        )
        if safe:
            for row in rows:
                cue_id = row["id"]
                changed.append(
                    {
                        "cue_id": cue_id,
                        "timestamp": _cue_timestamp(current_by_id[cue_id]),
                        "source_en": source_by_id[cue_id].text,
                        "before": current_by_id[cue_id].text,
                        "after": row["text"],
                    }
                )
                _upsert_memory_item(
                    memory,
                    {
                        "original_english_pattern": source_by_id[cue_id].text,
                        "bad_turkish_pattern": current_by_id[cue_id].text,
                        "approved_turkish_correction": row["text"],
                        "reason": f"watch targeted fix: {reason}",
                        "category": mode,
                        "cue_ids": [cue_id],
                        "updated_at": datetime.now(timezone.utc).isoformat(),
                    },
                )
            if apply:
                write_srt(srt_path, next_cues)
                save_memory(memory_file, memory)
                validation = validate_final(source_cues, read_subtitle(srt_path), srt_path)
        else:
            skipped.append({"cue_ids": target_ids, "reason": "safety validation failed", "validation": validation})
            changed = []
    else:
        validation = validate_final(source_cues, current_cues, srt_path)

    report = {
        "ok": not skipped and bool(changed) if apply else bool(changed),
        "mode": mode,
        "title": title,
        "season": season,
        "episode": episode,
        "source": str(source_path),
        "srt": str(srt_path),
        "target_cues": target_ids,
        "apply": apply,
        "confidence": confidence,
        "reason": reason,
        "changed_count": len(changed),
        "changed": changed,
        "skipped": skipped,
        "final_validation": validation,
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }
    _write_json(report_json, report)
    _write_md(report_md, _report_markdown(report))
    print(f"[ok] target cues: {target_ids}")
    print(f"[ok] changed cues: {len(changed)}")
    print(f"[ok] apply: {apply}")
    print(f"[ok] report: {report_json}")
    print(f"[ok] structure errors: {len(validation.get('structure_errors', []))}")
    if skipped:
        print(f"[warn] skipped: {len(skipped)}")
        return 2 if apply else 0
    return 0


def _report_markdown(report: dict[str, Any]) -> str:
    lines = [
        "# Watch Auto Fix Report",
        "",
        f"- Mode: {report.get('mode')}",
        f"- Title: {report.get('title')} S{int(report.get('season', 0)):02d}E{int(report.get('episode', 0)):02d}",
        f"- Target cues: {', '.join(str(value) for value in report.get('target_cues', []))}",
        f"- Apply: {report.get('apply')}",
        f"- Changed cues: {report.get('changed_count')}",
        f"- Confidence: {report.get('confidence')}",
        f"- Reason: {report.get('reason')}",
        "",
        "## Changes",
    ]
    for row in report.get("changed", []):
        lines.extend(
            [
                "",
                f"### Cue {row['cue_id']} - {row['timestamp']}",
                "",
                f"- English: {row['source_en']}",
                f"- Before: {row['before']}",
                f"- After: {row['after']}",
            ]
        )
    if report.get("skipped"):
        lines.extend(["", "## Skipped"])
        for row in report["skipped"]:
            lines.append(f"- {row.get('cue_ids')}: {row.get('reason')}")
    lines.extend(["", "## Final Validation", "", "```json", json.dumps(report.get("final_validation", {}), ensure_ascii=False, indent=2), "```", ""])
    return "\n".join(lines)


def auto_fix_watch_reports(
    *,
    title: str,
    season: int,
    episode: int,
    source_path: Path,
    srt_path: Path,
    apply: bool,
    include_resolved: bool = False,
    model: str = "qwen3:8b",
    ollama_url: str = DEFAULT_OLLAMA_URL,
) -> int:
    reports = load_watch_reports(title, season, episode)
    if not include_resolved:
        already_resolved = _mark_already_changed_reports(reports, read_subtitle(srt_path))
        if already_resolved:
            _write_watch_reports(title, season, episode, reports)
            print(f"[ok] marked already-resolved reports: {already_resolved}")
        reports = [row for row in reports if not _is_report_resolved(row)]
    if not reports:
        print("[info] no unresolved watch reports to process")
        return 0
    target_ids = _target_ids_from_reports(reports)
    result = targeted_auto_fix(
        title=title,
        season=season,
        episode=episode,
        source_path=source_path,
        srt_path=srt_path,
        target_ids=target_ids,
        apply=apply,
        mode="watch_report",
        model=model,
        ollama_url=ollama_url,
    )
    if apply:
        report_json, _report_md = watch_auto_fix_paths(title, season, episode)
        payload = _read_json(report_json, {})
        changed_ids = [int(row.get("cue_id")) for row in payload.get("changed", []) if isinstance(row, dict) and row.get("cue_id")]
        if changed_ids:
            all_reports = load_watch_reports(title, season, episode)
            active_report_ids = {str(row.get("report_id") or "") for row in reports}
            resolved_count = _mark_reports_resolved(
                all_reports,
                changed_ids,
                fix_summary=f"watch-auto-fix applied {len(changed_ids)} cue(s)",
                only_report_ids=active_report_ids,
            )
            _write_watch_reports(title, season, episode, all_reports)
            print(f"[ok] marked resolved reports: {resolved_count}")
    return result


def fix_range(
    *,
    title: str,
    season: int,
    episode: int,
    source_path: Path,
    srt_path: Path,
    start: str,
    end: str,
    apply: bool,
    model: str = "qwen3:8b",
    ollama_url: str = DEFAULT_OLLAMA_URL,
) -> int:
    current_cues = read_subtitle(srt_path)
    target_ids = _target_ids_from_range(current_cues, start, end)
    return targeted_auto_fix(
        title=title,
        season=season,
        episode=episode,
        source_path=source_path,
        srt_path=srt_path,
        target_ids=target_ids,
        apply=apply,
        mode=f"time_range:{start}-{end}",
        model=model,
        ollama_url=ollama_url,
    )
