from __future__ import annotations

import argparse
from dataclasses import dataclass
from datetime import datetime, timezone
import json
from pathlib import Path
import re
import sys
import time
from typing import Any

from encoding_guard import clean_mojibake_in_cues, scan_srt_for_mojibake
from postprocess_subtitle import postprocess_subtitle
from quality_context import analyze_source, group_segments, groups_to_json, infer_season_episode, safe_slug, write_json
from quality_stages import _generate_json, detect_quality_issue_ids, rewrite_groups, stage_json
from quality_style import load_style_bible, write_style_snapshot
from semantic_stitcher import (
    SemanticUnit,
    build_semantic_units,
    rewrite_semantic_units,
    semantic_risk_items,
    semantic_units_to_json,
    validate_semantic_units,
)
from subtitle_io import SubtitleCue, clone_with_text, read_subtitle, validate_structure, wrap_like_subtitle, write_srt
from subtitle_qa import build_report, heuristic_qa


LAB_ROOT = Path(__file__).resolve().parent
DEFAULT_OLLAMA_URL = "http://localhost:11434/api/generate"


@dataclass
class QualityPipelineResult:
    ok: bool
    output_path: Path
    report_path: Path
    changed_cues: int
    risk_count: int
    qa_issues_found: int
    message: str = ""


def _resolve(path: str | Path) -> Path:
    value = Path(path)
    if value.is_absolute():
        return value
    return LAB_ROOT / value


def _write_report(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def _valid_stage(path: Path, reference: list[SubtitleCue], dependency: Path | None = None) -> bool:
    if not path.exists():
        return False
    if dependency and dependency.exists() and path.stat().st_mtime < dependency.stat().st_mtime:
        return False
    try:
        return not validate_structure(reference, read_subtitle(path))
    except Exception:
        return False


def _season_episode_dirs(title: str | None, input_path: Path) -> tuple[str, str, int, int]:
    season, episode = infer_season_episode(input_path)
    title_slug = safe_slug(title or input_path.stem)
    return title_slug, f"season_{season:02d}", season, episode


def _quality_dirs(work_root: Path, title: str, season_dir: str, episode: int) -> dict[str, Path]:
    episode_dir = f"episode_{episode:02d}" if episode else "episode_00"
    return {
        "context": work_root / "context" / title / season_dir / episode_dir,
        "stages": work_root / "stages" / title / season_dir / episode_dir,
        "qa": work_root / "qa" / title / season_dir / episode_dir,
        "review": LAB_ROOT / "review" / title / season_dir / episode_dir,
        "memory": work_root / "memory" / title,
    }


def _load_correction_memory(title: str) -> dict[str, Any]:
    path = LAB_ROOT / "work" / "memory" / title / "correction_memory.json"
    if not path.exists():
        return {"path": str(path), "items": []}
    try:
        payload = json.loads(path.read_text(encoding="utf-8-sig"))
    except Exception as exc:
        return {"path": str(path), "items": [], "error": str(exc)}
    items = payload.get("items") if isinstance(payload, dict) else []
    if not isinstance(items, list):
        items = []
    compact: list[dict[str, Any]] = []
    for item in items[:120]:
        if not isinstance(item, dict):
            continue
        compact.append(
            {
                "original_english_pattern": item.get("original_english_pattern") or item.get("source") or "",
                "bad_turkish_pattern": item.get("bad_turkish_pattern") or item.get("bad_pattern") or "",
                "approved_turkish_correction": item.get("approved_turkish_correction") or item.get("preferred_tr") or "",
                "category": item.get("category") or "",
                "reason": item.get("reason") or "",
                "character_style_note": item.get("character_style_note") or "",
            }
        )
    return {"path": str(path), "items": compact}


def _write_stage(stage_dir: Path, name: str, cues: list[SubtitleCue], payload: dict[str, Any]) -> Path:
    srt_path = stage_dir / f"{name}.srt"
    json_path = stage_dir / f"{name}.json"
    write_srt(srt_path, cues)
    _write_report(json_path, payload)
    return srt_path


def _read_or_write_copy(
    *,
    path: Path,
    source_cues: list[SubtitleCue],
    cues: list[SubtitleCue],
    payload: dict[str, Any],
    resume: bool,
    force: bool,
    dependency: Path | None,
) -> list[SubtitleCue]:
    if resume and not force and _valid_stage(path, source_cues, dependency):
        print(f"[quality] resume: {path}")
        return read_subtitle(path)
    write_srt(path, cues)
    _write_report(path.with_suffix(".json"), payload)
    return cues


def _score_issues(
    source: list[SubtitleCue],
    raw: list[SubtitleCue],
    candidate: list[SubtitleCue],
    *,
    semantic_units: list[SemanticUnit] | None = None,
    profile_name: str = "",
    correction_memory: dict[str, Any] | None = None,
) -> tuple[dict[str, Any], dict[str, Any]]:
    issues = heuristic_qa(source, raw, candidate)
    report = build_report(issues, len(candidate))
    by_id: dict[int, list[Any]] = {}
    for issue in issues:
        if issue.id is not None:
            by_id.setdefault(int(issue.id), []).append(issue)

    source_by_id = {cue.index: cue for cue in source}
    risk_items: list[dict[str, Any]] = []
    for cue in candidate:
        score = 0
        reasons: list[str] = []
        cue_issues = by_id.get(cue.index, [])
        for issue in cue_issues:
            score += {"critical": 60, "high": 45, "medium": 25, "warning": 15}.get(issue.severity, 10)
            reasons.append(issue.type)
        text = cue.text.replace("\n", " ")
        source_text = source_by_id.get(cue.index, cue).text.replace("\n", " ")
        if len(text) > 84:
            score += 20
            reasons.append("line_too_long")
        if re.search(r"\b(yeah|nah|okay|roger|ten-hut|some of us|you know)\b", text, re.IGNORECASE):
            score += 35
            reasons.append("english_leftover_or_literal")
        if re.search(r"(?:\bve|\bde|\bda|\bki|\bama|\bçünkü|\bbir|\bbirkaç|,|-|—|…|\.\.\.)\s*$", text, re.IGNORECASE):
            score += 20
            reasons.append("dangling_turkish_fragment")
        if re.search(r"\b(joke|funny|race|black|white|damn|shit|hell)\b", source_text, re.IGNORECASE):
            score += 12
            reasons.append("comedy_or_culture_sensitive")
        if profile_name == "comedy" and (len(text) < 18 or not re.search(r"[.!?]$", text)):
            score += 8
            reasons.append("comedy_fragment_sensitivity")
        for memory_item in (correction_memory or {}).get("items", []):
            bad_pattern = str(memory_item.get("bad_turkish_pattern") or "").strip()
            if bad_pattern and bad_pattern.lower() in text.lower():
                score += 45
                reasons.append("correction_memory_bad_pattern")
                break
        if reasons:
            risk_items.append(
                {
                    "id": cue.index,
                    "timestamp": f"{cue.start} --> {cue.end}",
                    "risk_score": min(100, score),
                    "reasons": sorted(set(reasons)),
                    "source_en": source_text,
                    "current_tr": text,
                }
            )
    if semantic_units:
        semantic_items = semantic_risk_items(
            units=semantic_units,
            source_by_id=source_by_id,
            current_by_id={cue.index: cue for cue in candidate},
            profile_name=profile_name,
        )
        risk_items.extend(semantic_items)
    risk_items.sort(key=lambda item: (-int(item["risk_score"]), int(item["id"])))
    risk_report = {
        "summary": {
            "cue_count": len(candidate),
            "risky_lines": len(risk_items),
            "highest_risk": int(risk_items[0]["risk_score"]) if risk_items else 0,
        },
        "items": risk_items,
    }
    return report, risk_report


def _write_human_review(
    path_md: Path,
    path_json: Path,
    risk: dict[str, Any],
    *,
    semantic_units: list[SemanticUnit] | None = None,
    current_cues: list[SubtitleCue] | None = None,
    limit_ratio: float = 0.1,
) -> None:
    items = risk.get("items", [])
    limit = max(1, int(max(1, risk.get("summary", {}).get("cue_count", len(items))) * limit_ratio))
    selected = items[: min(len(items), limit)]
    path_json.parent.mkdir(parents=True, exist_ok=True)
    path_json.write_text(
        json.dumps(
            {
                "summary": risk.get("summary", {}),
                "items": selected,
                "semantic_units": semantic_units_to_json(semantic_units)["items"] if semantic_units else [],
            },
            ensure_ascii=False,
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )
    lines = [
        "# Human Review",
        "",
        f"- Flagged cues: {len(selected)}",
        f"- Semantic units: {len(semantic_units or [])}",
        "",
    ]
    if semantic_units and current_cues:
        current_by_id = {cue.index: cue for cue in current_cues}
        semantic_by_id = {unit.unit_id: unit for unit in semantic_units}
        lines.extend(["## Risky Semantic Units", ""])
        shown_units: set[int] = set()
        for item in selected:
            unit_id = item.get("semantic_unit_id")
            if not unit_id or int(unit_id) in shown_units:
                continue
            unit = semantic_by_id.get(int(unit_id))
            if not unit:
                continue
            shown_units.add(int(unit_id))
            current_text = " / ".join(current_by_id[cue_id].text for cue_id in unit.cue_ids if cue_id in current_by_id)
            lines.extend(
                [
                    f"### Semantic unit {unit.unit_id} - cues {', '.join(str(cue_id) for cue_id in unit.cue_ids)}",
                    "",
                    f"**Issue category:** {item.get('issue_category', 'semantic_unit_mistranslated')}",
                    "",
                    f"**Severity / score:** {item.get('risk_score', '')}",
                    "",
                    f"**Reconstructed EN:** {unit.joined_source}",
                    "",
                    f"**Current TR split:** {current_text}",
                    "",
                    f"**Stitch reason:** {unit.reason}",
                    "",
                    f"**Suggested better Turkish split:** {item.get('suggested_fix', '')}",
                    "",
                    "**Approved fix:**",
                    "",
                    "",
                ]
            )
        lines.extend(["## Individual Risky Cues", ""])
    for item in selected:
        lines.extend(
            [
                f"## Cue {item['id']} - risk {item['risk_score']}",
                "",
                f"`{item['timestamp']}`",
                "",
                f"**EN:** {item['source_en']}",
                "",
                f"**TR:** {item['current_tr']}",
                "",
                f"**Reasons:** {', '.join(item['reasons'])}",
                "",
                "**Approved fix:**",
                "",
                "",
            ]
        )
    path_md.write_text("\n".join(lines), encoding="utf-8")


def _run_back_translation_qa(
    *,
    source: list[SubtitleCue],
    current: list[SubtitleCue],
    risk: dict[str, Any],
    model: str,
    ollama_url: str,
    limit: int = 20,
) -> dict[str, Any]:
    risky = risk.get("items", [])[:limit]
    if not risky:
        return {
            "skipped": False,
            "model": model,
            "summary": {"checked": 0, "issues_found": 0},
            "items": [],
        }

    source_by_id = {cue.index: cue for cue in source}
    current_by_id = {cue.index: cue for cue in current}
    rows: list[dict[str, Any]] = []
    for item in risky:
        try:
            cue_id = int(item.get("id"))
        except Exception:
            continue
        if cue_id not in source_by_id or cue_id not in current_by_id:
            continue
        rows.append(
            {
                "id": cue_id,
                "timestamp": f"{current_by_id[cue_id].start} --> {current_by_id[cue_id].end}",
                "source_en": source_by_id[cue_id].text,
                "current_tr": current_by_id[cue_id].text,
                "risk_reasons": item.get("reasons", []),
            }
        )

    prompt = f"""/no_think
Do not output reasoning.
Do not output analysis.
Do not explain.
Do not use markdown.
Return JSON only.

You are a Turkish subtitle back-translation QA editor.
For each cue, mentally back-translate the Turkish subtitle to English and compare it with the source English.
Find only real quality problems. Do not nitpick good subtitles.

Return exactly:
{{"items":[{{"id":1,"severity":"ok|warning|high","issue_type":"ok|meaning_drift|literal|tone_loss|untranslated_english|too_long|unnatural_turkish","message":"short reason","suggested_fix":"optional Turkish fix"}}]}}

Rows:
{json.dumps(rows, ensure_ascii=False, indent=2)}
"""
    try:
        payload = _generate_json(prompt, model=model, ollama_url=ollama_url, timeout=240)
    except Exception as exc:
        return {
            "skipped": False,
            "model": model,
            "error": str(exc),
            "summary": {"checked": len(rows), "issues_found": 0},
            "items": [],
        }

    raw_items = payload.get("items") if isinstance(payload, dict) else payload
    if not isinstance(raw_items, list):
        return {
            "skipped": False,
            "model": model,
            "error": "invalid_json_shape",
            "summary": {"checked": len(rows), "issues_found": 0},
            "items": [],
        }

    expected_ids = {int(row["id"]) for row in rows}
    items: list[dict[str, Any]] = []
    for raw_item in raw_items:
        if not isinstance(raw_item, dict):
            continue
        try:
            cue_id = int(raw_item.get("id"))
        except Exception:
            continue
        if cue_id not in expected_ids:
            continue
        severity = str(raw_item.get("severity") or "warning").lower()
        issue_type = str(raw_item.get("issue_type") or "meaning_drift")
        source_cue = source_by_id[cue_id]
        current_cue = current_by_id[cue_id]
        items.append(
            {
                "id": cue_id,
                "timestamp": f"{current_cue.start} --> {current_cue.end}",
                "severity": severity if severity in {"ok", "warning", "high", "critical"} else "warning",
                "issue_type": issue_type,
                "message": str(raw_item.get("message") or "").strip(),
                "suggested_fix": str(raw_item.get("suggested_fix") or "").strip(),
                "source_en": source_cue.text,
                "current_tr": current_cue.text,
            }
        )

    issue_count = sum(1 for item in items if item.get("severity") != "ok" and item.get("issue_type") != "ok")
    return {
        "skipped": False,
        "model": model,
        "summary": {"checked": len(rows), "issues_found": issue_count},
        "items": items,
    }


def _optimize_length(cues: list[SubtitleCue]) -> list[SubtitleCue]:
    optimized: list[SubtitleCue] = []
    for cue in cues:
        optimized.append(clone_with_text(cue, wrap_like_subtitle(cue.text, cue.text)))
    return optimized


def _write_vtt_from_srt(srt_path: Path, vtt_path: Path) -> None:
    cues = read_subtitle(srt_path)
    blocks = ["WEBVTT", ""]
    for cue in cues:
        blocks.append(f"{cue.start.replace(',', '.')} --> {cue.end.replace(',', '.')}")
        blocks.append(cue.text)
        blocks.append("")
    vtt_path.write_text("\n".join(blocks), encoding="utf-8")


def run_quality_pipeline(
    *,
    source_path: str | Path,
    raw_path: str | Path,
    candidate_path: str | Path,
    output_path: str | Path,
    profile_name: str = "default",
    title: str | None = None,
    model: str = "qwen3:8b",
    ollama_url: str = DEFAULT_OLLAMA_URL,
    work_root: str | Path = "work",
    resume: bool = False,
    force: bool = False,
    skip_backtranslation: bool = False,
    risk_threshold: int = 55,
) -> QualityPipelineResult:
    started = time.perf_counter()
    source_file = _resolve(source_path)
    raw_file = _resolve(raw_path)
    candidate_file = _resolve(candidate_path)
    output_file = _resolve(output_path)
    work_dir = _resolve(work_root)
    output_file.parent.mkdir(parents=True, exist_ok=True)

    source = read_subtitle(source_file)
    raw = read_subtitle(raw_file)
    candidate = read_subtitle(candidate_file)
    structure_errors = validate_structure(source, candidate)
    if structure_errors:
        message = "candidate structure mismatch; legacy candidate preserved"
        write_srt(output_file, candidate)
        return QualityPipelineResult(False, output_file, output_file.with_suffix(".quality.json"), 0, 0, 0, message)

    title_slug, season_dir, _season, episode = _season_episode_dirs(title, source_file)
    dirs = _quality_dirs(work_dir, title_slug, season_dir, episode)
    for directory in dirs.values():
        directory.mkdir(parents=True, exist_ok=True)

    report_path = output_file.with_suffix(".quality.json")
    style = load_style_bible(profile_name, title_slug)
    correction_memory = _load_correction_memory(title_slug)
    write_style_snapshot(dirs["context"] / "style_bible.snapshot.json", style)

    print("[quality] source analysis")
    analysis_path = dirs["context"] / "source_analysis.json"
    if resume and not force and analysis_path.exists():
        analysis = json.loads(analysis_path.read_text(encoding="utf-8"))
    else:
        analysis = analyze_source(source, profile_name, style.payload)
    analysis["correction_memory"] = correction_memory
    write_json(analysis_path, analysis)

    print("[quality] segment groups")
    groups_path = dirs["context"] / "segment_groups.json"
    groups = group_segments(source, group_size=12, context_window=3)
    if not (resume and not force and groups_path.exists()):
        write_json(groups_path, groups_to_json(groups))

    print("[quality] sentence reconstruction")
    semantic_units_path = dirs["context"] / "semantic_units.json"
    semantic_units = build_semantic_units(source)
    semantic_errors = validate_semantic_units(semantic_units, source)
    semantic_payload = semantic_units_to_json(semantic_units)
    semantic_payload["validation_errors"] = semantic_errors
    if not (resume and not force and semantic_units_path.exists()):
        write_json(semantic_units_path, semantic_payload)

    print("[quality] draft")
    draft_srt = dirs["stages"] / "draft_translation.srt"
    if resume and not force and _valid_stage(draft_srt, source, dependency=semantic_units_path):
        print(f"[quality] resume: {draft_srt}")
        draft = read_subtitle(draft_srt)
        semantic_draft_report: dict[str, Any] = {"resumed": True}
    else:
        draft, semantic_stats, semantic_draft_report = rewrite_semantic_units(
            source_cues=source,
            current_cues=candidate,
            units=semantic_units,
            style=style,
            model=model,
            ollama_url=ollama_url,
            batch_size=4,
            batch_cache_dir=dirs["stages"] / "semantic_batches",
            resume=resume,
            force=force,
            correction_memory=correction_memory,
        )
        if validate_structure(source, draft):
            draft = candidate
            semantic_draft_report["fallback"] = "semantic draft invalid; candidate preserved"
        _write_stage(
            dirs["stages"],
            "draft_translation",
            draft,
            {
                **stage_json(draft),
                "semantic_reconstruction": semantic_draft_report,
                "semantic_stats": {
                    "units_total": semantic_stats.units_total,
                    "units_stitched": semantic_stats.units_stitched,
                    "units_attempted": semantic_stats.units_attempted,
                    "units_rewritten": semantic_stats.units_rewritten,
                    "cues_changed": semantic_stats.cues_changed,
                    "failed_units": semantic_stats.failed_units,
                    "seconds": semantic_stats.seconds,
                },
            },
        )

    print("[quality] adaptation rewrite")
    adapted_srt = dirs["stages"] / "adapted_translation.srt"
    if resume and not force and _valid_stage(adapted_srt, source, dependency=draft_srt):
        adapted = read_subtitle(adapted_srt)
        adapted_stats = None
    else:
        adapted, adapted_stats = rewrite_groups(
            stage_name="adaptation_rewriter",
            instruction=(
                "Rewrite the current Turkish subtitles into natural Turkish dialogue. "
                "Fix literal English structure. Keep the same meaning and character voice."
            ),
            source_cues=source,
            raw_cues=draft,
            current_cues=draft,
            groups=groups,
            analysis=analysis,
            style=style,
            model=model,
            ollama_url=ollama_url,
            extra_rules=[
                "If the raw Turkish is awkward, ignore it and use the English source as truth.",
                "Do not invent new plot information.",
            ],
        )
        if validate_structure(source, adapted):
            adapted = candidate
        _write_stage(dirs["stages"], "adapted_translation", adapted, stage_json(adapted, adapted_stats))

    print("[quality] comedy/punchline rewrite")
    genre_srt = dirs["stages"] / "genre_rewrite.srt"
    if not style.is_comedy and profile_name != "comedy":
        genre = adapted
        _write_stage(dirs["stages"], "genre_rewrite", genre, {"skipped": True, "reason": "non_comedy_profile"})
    elif resume and not force and _valid_stage(genre_srt, source, dependency=adapted_srt):
        genre = read_subtitle(genre_srt)
    else:
        risky_source_ids = {int(item["id"]) for item in analysis.get("risky_lines", [])}
        genre, genre_stats = rewrite_groups(
            stage_name="comedy_punchline_rewriter",
            instruction=(
                "Improve only lines that need comedy timing, punchline impact, sarcasm, irony, "
                "or culturally natural Turkish. Do not over-explain jokes."
            ),
            source_cues=source,
            raw_cues=draft,
            current_cues=adapted,
            groups=groups,
            analysis=analysis,
            style=style,
            model=model,
            ollama_url=ollama_url,
            target_ids=risky_source_ids or None,
            extra_rules=[
                "Preserve joke effect rather than literal wording.",
                "Keep punchlines sharp and short.",
                "Avoid formal Turkish unless the character is being formal.",
            ],
        )
        if validate_structure(source, genre):
            genre = adapted
        _write_stage(dirs["stages"], "genre_rewrite", genre, stage_json(genre, genre_stats))

    print("[quality] consistency")
    memory_path = dirs["memory"] / "translation_memory.json"
    memory_payload = {
        "updated_at": datetime.now(timezone.utc).isoformat(),
        "title": title_slug,
        "profile": profile_name,
        "style_sources": style.sources,
        "preferred_terms": style.payload.get("preferred_turkish_equivalents", {}),
        "do_not_translate": style.payload.get("do_not_translate", []),
    }
    _write_report(memory_path, memory_payload)
    consistent = genre
    _write_stage(dirs["stages"], "consistency", consistent, stage_json(consistent))

    print("[quality] QA + risk")
    qa_report, risk_report = _score_issues(
        source,
        draft,
        consistent,
        semantic_units=semantic_units,
        profile_name=profile_name,
        correction_memory=correction_memory,
    )
    qa_report_path = dirs["qa"] / "qa_report.json"
    risk_path = dirs["qa"] / "risky_lines.json"
    _write_report(qa_report_path, qa_report)
    _write_report(risk_path, risk_report)

    if skip_backtranslation:
        back_translation_report = {"skipped": True, "reason": "skip_backtranslation"}
    else:
        print("[quality] back-translation QA")
        back_translation_report = _run_back_translation_qa(
            source=source,
            current=consistent,
            risk=risk_report,
            model=model,
            ollama_url=ollama_url,
        )
    back_translation_path = dirs["qa"] / "back_translation_qa.json"
    _write_report(back_translation_path, back_translation_report)

    _write_human_review(
        dirs["review"] / "human_review.md",
        dirs["review"] / "human_review.json",
        risk_report,
        semantic_units=semantic_units,
        current_cues=consistent,
    )

    print("[quality] targeted QA fix")
    target_ids = detect_quality_issue_ids(qa_report, risk_report, risk_threshold)
    fixed_srt = dirs["stages"] / "targeted_qa_fix.srt"
    if not target_ids:
        fixed = consistent
        _write_stage(dirs["stages"], "targeted_qa_fix", fixed, {"skipped": True, "reason": "no_risky_cues"})
    elif resume and not force and _valid_stage(fixed_srt, source, dependency=risk_path):
        fixed = read_subtitle(fixed_srt)
    else:
        fixed, fix_stats = rewrite_groups(
            stage_name="targeted_qa_fix",
            instruction=(
                "Fix only genuinely problematic Turkish subtitle lines. Keep already-good lines unchanged. "
                "Focus on meaning errors, literal wording, comedy loss, and unnatural Turkish."
            ),
            source_cues=source,
            raw_cues=draft,
            current_cues=consistent,
            groups=groups,
            analysis=analysis,
            style=style,
            model=model,
            ollama_url=ollama_url,
            target_ids=target_ids,
            extra_rules=[
                "Do not rewrite the whole episode.",
                "Only improve target cue ids.",
                "If unsure, preserve the current Turkish.",
            ],
        )
        if validate_structure(source, fixed):
            fixed = consistent
        _write_stage(dirs["stages"], "targeted_qa_fix", fixed, stage_json(fixed, fix_stats))

    print("[quality] readability optimize")
    optimized = _optimize_length(fixed)
    optimized, _cleaned = clean_mojibake_in_cues(optimized)
    final_errors = validate_structure(source, optimized)
    if final_errors:
        write_srt(output_file, candidate)
        ok = False
        message = "quality final invalid; legacy candidate preserved"
    else:
        write_srt(output_file, optimized)
        postprocess_subtitle(input_path=output_file, output_path=output_file, reference_path=source_file, profile=profile_name)
        _write_vtt_from_srt(output_file, output_file.with_suffix(".vtt"))
        ok = True
        message = "ok"

    final_qa, final_risk = _score_issues(
        source,
        draft,
        read_subtitle(output_file),
        semantic_units=semantic_units,
        profile_name=profile_name,
        correction_memory=correction_memory,
    )
    changed = sum(
        1
        for before, after in zip(candidate, read_subtitle(output_file))
        if before.text.strip() != after.text.strip()
    )
    final_report = {
        "status": "ok" if ok else "fallback",
        "message": message,
        "input": str(source_file),
        "raw": str(raw_file),
        "candidate": str(candidate_file),
        "output": str(output_file),
        "work_root": str(work_dir),
        "style_bible": style.sources,
        "cue_count": len(source),
        "changed_cues": changed,
        "qa_issues_found": final_qa.get("summary", {}).get("issues_found", 0),
        "risk_count": final_risk.get("summary", {}).get("risky_lines", 0),
        "structure_errors": validate_structure(source, read_subtitle(output_file)),
        "semantic_unit_errors": semantic_errors,
        "semantic_units": semantic_payload.get("summary", {}),
        "mojibake_warnings": scan_srt_for_mojibake(output_file),
        "seconds": round(time.perf_counter() - started, 3),
        "artifacts": {
            "source_analysis": str(analysis_path),
            "segment_groups": str(groups_path),
            "semantic_units": str(semantic_units_path),
            "semantic_draft": str(draft_srt),
            "qa_report": str(qa_report_path),
            "risky_lines": str(risk_path),
            "back_translation_qa": str(back_translation_path),
            "human_review_md": str(dirs["review"] / "human_review.md"),
            "human_review_json": str(dirs["review"] / "human_review.json"),
        },
    }
    _write_report(report_path, final_report)
    return QualityPipelineResult(
        ok=ok,
        output_path=output_file,
        report_path=report_path,
        changed_cues=changed,
        risk_count=int(final_report["risk_count"]),
        qa_issues_found=int(final_report["qa_issues_found"]),
        message=message,
    )


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Run modular context-aware Turkish subtitle quality pipeline.")
    parser.add_argument("--source", required=True, help="Original English SRT/VTT.")
    parser.add_argument("--raw", required=True, help="Raw Turkish draft SRT.")
    parser.add_argument("--candidate", required=True, help="Current Turkish candidate SRT.")
    parser.add_argument("--output", required=True, help="Quality pipeline output SRT.")
    parser.add_argument("--profile", default="default")
    parser.add_argument("--title", default=None)
    parser.add_argument("--model", default="qwen3:8b")
    parser.add_argument("--ollama-url", default=DEFAULT_OLLAMA_URL)
    parser.add_argument("--work-root", default="work")
    parser.add_argument("--resume", action="store_true")
    parser.add_argument("--force", action="store_true")
    parser.add_argument("--skip-backtranslation", action="store_true")
    parser.add_argument("--risk-threshold", type=int, default=55)
    return parser


def main() -> int:
    args = build_parser().parse_args()
    result = run_quality_pipeline(
        source_path=args.source,
        raw_path=args.raw,
        candidate_path=args.candidate,
        output_path=args.output,
        profile_name=args.profile,
        title=args.title,
        model=args.model,
        ollama_url=args.ollama_url,
        work_root=args.work_root,
        resume=args.resume,
        force=args.force,
        skip_backtranslation=args.skip_backtranslation,
        risk_threshold=args.risk_threshold,
    )
    print(f"[quality] {result.message}")
    print(f"[quality] wrote: {result.output_path}")
    print(f"[quality] report: {result.report_path}")
    return 0 if result.ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
