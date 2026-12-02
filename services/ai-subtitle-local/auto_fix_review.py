from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from apply_subtitle_review import apply_review
from encoding_guard import clean_json_strings, clean_known_mojibake, scan_srt_for_mojibake
from quality_stages import _generate_json
from subtitle_io import SubtitleCue, read_subtitle, validate_structure


LAB_ROOT = Path(__file__).resolve().parent
DEFAULT_OLLAMA_URL = "http://localhost:11434/api/generate"
MODEL_EXPLANATION_RE = re.compile(
    r"\b("
    r"thinking|analysis|reasoning|json|markdown|here is|i need to|i will|okay, the user|"
    r"çeviri:|açıklama:|not:|öneri:"
    r")\b",
    re.IGNORECASE,
)
ENGLISH_LEFTOVER_RE = re.compile(
    r"\b("
    r"roger that|copy that|ten-hut|stand by|nah|yeah|okay|all right|you know|some of us|"
    r"what is it|come on|man\b|bro\b"
    r")\b",
    re.IGNORECASE,
)


def _safe_slug(value: str) -> str:
    slug = re.sub(r"[^a-z0-9_-]+", "_", value.strip().lower())
    return re.sub(r"_+", "_", slug).strip("_")


def _season_dir(season: int) -> str:
    return f"season_{season:02d}"


def _episode_dir(episode: int) -> str:
    return f"episode_{episode:02d}"


def _read_json(path: Path, default: Any) -> Any:
    if not path.exists():
        return default
    try:
        return clean_json_strings(json.loads(path.read_text(encoding="utf-8-sig")))
    except Exception as exc:
        print(f"[warn] could not read JSON {path}: {exc}", file=sys.stderr)
        return default


def _write_json(path: Path, payload: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(clean_json_strings(payload), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def _write_md(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


def _repair_text(text: str) -> str:
    cleaned = clean_known_mojibake(str(text or ""))
    if any(token in cleaned for token in ("Ã", "Ä", "Å", "â€", "Â")):
        try:
            repaired = cleaned.encode("latin1").decode("utf-8")
            cleaned = repaired
        except Exception:
            pass
    return clean_known_mojibake(cleaned).strip()


def _clean_item_strings(item: Any) -> Any:
    if isinstance(item, str):
        return _repair_text(item)
    if isinstance(item, list):
        return [_clean_item_strings(row) for row in item]
    if isinstance(item, dict):
        return {key: _clean_item_strings(value) for key, value in item.items()}
    return item


def _cue_map(cues: list[SubtitleCue]) -> dict[int, SubtitleCue]:
    return {cue.index: cue for cue in cues}


def _rows_from_review(item: dict[str, Any], key: str) -> list[dict[str, Any]]:
    rows = item.get(key)
    if not isinstance(rows, list):
        return []
    result: list[dict[str, Any]] = []
    for row in rows:
        if not isinstance(row, dict):
            continue
        try:
            cue_id = int(row.get("id"))
        except Exception:
            continue
        text = _repair_text(str(row.get("text", "")))
        result.append({"id": cue_id, "text": text})
    return result


def _rows_from_cues(cue_ids: list[int], cues_by_id: dict[int, SubtitleCue]) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for cue_id in cue_ids:
        cue = cues_by_id.get(cue_id)
        if cue:
            rows.append({"id": cue_id, "text": _repair_text(cue.text), "timestamp": f"{cue.start} --> {cue.end}"})
    return rows


def _nearby_rows(cue_ids: list[int], cues_by_id: dict[int, SubtitleCue], radius: int = 2) -> list[dict[str, Any]]:
    if not cue_ids:
        return []
    wanted = set(range(min(cue_ids) - radius, max(cue_ids) + radius + 1))
    return _rows_from_cues(sorted(cue_id for cue_id in wanted if cue_id in cues_by_id), cues_by_id)


def _index_by_cue_ids(items: Any) -> dict[int, list[dict[str, Any]]]:
    index: dict[int, list[dict[str, Any]]] = {}
    candidates = items.get("issues") if isinstance(items, dict) else items
    if not isinstance(candidates, list):
        return index
    for item in candidates:
        if not isinstance(item, dict):
            continue
        ids = item.get("cue_ids") or item.get("ids") or item.get("cues") or [item.get("cue_id") or item.get("id")]
        if not isinstance(ids, list):
            ids = [ids]
        for cue_id in ids:
            try:
                index.setdefault(int(cue_id), []).append(item)
            except Exception:
                continue
    return index


def _find_semantic_unit(semantic_units: Any, item: dict[str, Any], cue_ids: list[int]) -> dict[str, Any] | None:
    units = semantic_units.get("units") if isinstance(semantic_units, dict) else semantic_units
    if not isinstance(units, list):
        return None
    semantic_id = item.get("semantic_unit_id")
    for unit in units:
        if not isinstance(unit, dict):
            continue
        if semantic_id is not None and unit.get("semantic_unit_id") == semantic_id:
            return unit
        unit_ids = unit.get("cue_ids") or unit.get("ids") or []
        if isinstance(unit_ids, list) and set(cue_ids).intersection({int(value) for value in unit_ids if str(value).isdigit()}):
            return unit
    return None


def _memory_snippets(memory: Any, item: dict[str, Any], limit: int = 12) -> list[dict[str, Any]]:
    items = memory.get("items") if isinstance(memory, dict) else []
    if not isinstance(items, list):
        return []
    category = str(item.get("category", "")).lower()
    snippets: list[dict[str, Any]] = []
    for row in items:
        if not isinstance(row, dict):
            continue
        reason = str(row.get("reason", "")).lower()
        row_category = str(row.get("category", "")).lower()
        if category and (category in row_category or category in reason):
            snippets.append(row)
    if len(snippets) < limit:
        snippets.extend(row for row in items if isinstance(row, dict) and row not in snippets)
    return snippets[:limit]


def _is_bad_text(text: str) -> bool:
    stripped = _repair_text(text)
    if not stripped:
        return True
    if MODEL_EXPLANATION_RE.search(stripped):
        return True
    if len([line for line in stripped.splitlines() if line.strip()]) > 2:
        return True
    if any(len(line.strip()) > 62 for line in stripped.splitlines() if line.strip()):
        return True
    if ENGLISH_LEFTOVER_RE.search(stripped):
        return True
    return False


def _validate_candidate_rows(cue_ids: list[int], rows: list[dict[str, Any]]) -> tuple[bool, str]:
    expected = sorted(cue_ids)
    actual: list[int] = []
    for row in rows:
        try:
            cue_id = int(row.get("id"))
        except Exception:
            return False, "candidate row has invalid id"
        actual.append(cue_id)
        text = _repair_text(str(row.get("text", "")))
        if _is_bad_text(text):
            return False, f"candidate text failed safety scan for cue {cue_id}"
    if sorted(actual) != expected:
        return False, f"candidate cue ids do not match expected {expected}"
    return True, "ok"


def _normalize_rows(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [{"id": int(row["id"]), "text": _repair_text(str(row["text"]))} for row in rows]


def _extract_model_candidate(payload: Any, cue_ids: list[int]) -> tuple[list[dict[str, Any]], float, str]:
    if not isinstance(payload, dict):
        return [], 0.0, "model returned non-object JSON"
    rows = payload.get("items")
    if not isinstance(rows, list):
        return [], 0.0, "model response has no items list"
    normalized: list[dict[str, Any]] = []
    for row in rows:
        if not isinstance(row, dict):
            continue
        try:
            normalized.append({"id": int(row.get("id")), "text": _repair_text(str(row.get("text", "")))})
        except Exception:
            continue
    ok, reason = _validate_candidate_rows(cue_ids, normalized)
    if not ok:
        return [], 0.0, reason
    confidence = payload.get("confidence", 0.0)
    try:
        score = float(confidence)
    except Exception:
        score = 0.0
    score = max(0.0, min(1.0, score))
    reason_text = _repair_text(str(payload.get("reason", "")))
    return normalized, score, reason_text or "model_fix"


def _build_prompt(context: dict[str, Any], *, aggressive: bool, second_pass: bool) -> str:
    mode = "aggressive but safe" if aggressive else "safe"
    pass_name = "second pass" if second_pass else "first pass"
    return f"""/no_think
Do not output reasoning.
Do not output analysis.
Do not explain.
Do not use markdown.
Return JSON only.

You are a senior Turkish subtitle fixer for Key & Peele comedy.
Mode: {mode}
Pass: {pass_name}

Your job:
- Fix only the Turkish subtitle text for the given cue ids.
- Use the English source as truth.
- Use current Turkish only as the broken draft.
- Use semantic unit context, surrounding dialogue, comedy tone, QA category, and correction memory.
- Make Turkish natural, fluent, funny when the source is funny, and subtitle-friendly.
- Do not over-formalize.
- Do not invent new meaning.
- Keep each cue short.
- Preserve the exact cue ids and item count.
- Do not change timestamps.
- Do not include explanations in subtitle text.
- If unsure, keep close to the source and lower confidence.

Return exactly this JSON object:
{{"items":[{{"id":123,"text":"Doğal Türkçe altyazı"}}],"confidence":0.0,"reason":"short reason"}}

Context:
{json.dumps(context, ensure_ascii=False, indent=2)[:16000]}
"""


def _model_fix(
    context: dict[str, Any],
    *,
    cue_ids: list[int],
    model: str,
    ollama_url: str,
    aggressive: bool,
    second_pass: bool,
) -> tuple[list[dict[str, Any]], float, str]:
    prompt = _build_prompt(context, aggressive=aggressive, second_pass=second_pass)
    payload = _generate_json(prompt, model=model, ollama_url=ollama_url, timeout=240)
    return _extract_model_candidate(payload, cue_ids)


def _fallback_fix(item: dict[str, Any], cue_ids: list[int], *, aggressive: bool) -> tuple[list[dict[str, Any]], float, str]:
    rows = _normalize_rows(_rows_from_review(item, "suggested_turkish_cues"))
    ok, reason = _validate_candidate_rows(cue_ids, rows)
    if not ok:
        return [], 0.0, reason
    severity = str(item.get("severity", "")).lower()
    category = str(item.get("category", "")).lower()
    score = 0.76 if severity == "high" else 0.72
    if category in {"wrong_meaning", "literal_translation", "split_cue_problem", "awkward_turkish"}:
        score += 0.04
    if aggressive:
        score += 0.04
    return rows, min(score, 0.86), "review_suggestion_fallback"


def _validate_final_srt(source_path: Path, srt_path: Path) -> dict[str, Any]:
    source = read_subtitle(source_path)
    final = read_subtitle(srt_path)
    structure_errors = validate_structure(source, final)
    ids = [cue.index for cue in final]
    missing_ids = [idx for idx in range(1, len(source) + 1) if idx not in set(ids)]
    duplicate_ids = sorted({idx for idx in ids if ids.count(idx) > 1})
    empty_blocks = [cue.index for cue in final if not cue.text.strip()]
    broken_order = ids != sorted(ids)
    explanations = [cue.index for cue in final if MODEL_EXPLANATION_RE.search(cue.text)]
    english_leftovers = [cue.index for cue in final if ENGLISH_LEFTOVER_RE.search(cue.text)]
    too_long = [
        cue.index
        for cue in final
        if len([line for line in cue.text.splitlines() if line.strip()]) > 2
        or any(len(line.strip()) > 62 for line in cue.text.splitlines() if line.strip())
    ]
    mojibake = scan_srt_for_mojibake(srt_path)
    ok = (
        not structure_errors
        and len(final) == len(source)
        and not missing_ids
        and not duplicate_ids
        and not empty_blocks
        and not broken_order
        and not explanations
        and len(english_leftovers) <= 8
        and len(too_long) <= 20
    )
    return {
        "ok": ok,
        "cue_count": len(final),
        "source_cue_count": len(source),
        "structure_errors": structure_errors,
        "empty_blocks": empty_blocks,
        "missing_ids": missing_ids,
        "duplicate_ids": duplicate_ids,
        "broken_order": broken_order,
        "model_explanations": explanations,
        "english_leftovers": english_leftovers[:30],
        "too_long_lines": too_long[:30],
        "mojibake_warnings": mojibake[:30],
    }


def _report_markdown(report: dict[str, Any]) -> str:
    lines = [
        "# Auto Fix Report",
        "",
        f"- Total issues: {report['summary']['total_issues']}",
        f"- Auto-fixed: {report['summary']['auto_fixed_count']}",
        f"- Applied: {report['summary']['applied_count']}",
        f"- Skipped: {report['summary']['skipped_count']}",
        f"- Unresolved: {report['summary']['unresolved_count']}",
        f"- Threshold: {report['summary']['confidence_threshold']}",
        f"- Aggressive: {report['summary']['aggressive']}",
        f"- Second pass: {report['summary']['second_pass']}",
        f"- Apply: {report['summary']['apply']}",
        "",
        "## Changed Examples",
    ]
    for row in report.get("changed_examples", [])[:20]:
        lines.extend(
            [
                "",
                f"### {row['review_id']} ({row['confidence']:.2f})",
                "",
                f"- Cue IDs: {', '.join(str(value) for value in row['cue_ids'])}",
                f"- Category: {row.get('category', '')}",
                f"- Source: {row.get('source_preview', '')}",
                f"- Before: {row.get('before_preview', '')}",
                f"- After: {row.get('after_preview', '')}",
                f"- Reason: {row.get('reason', '')}",
            ]
        )
    if report.get("unresolved"):
        lines.extend(["", "## Unresolved"])
        for row in report["unresolved"][:30]:
            lines.append(f"- {row.get('review_id')}: {row.get('reason')} (confidence {row.get('confidence', 0):.2f})")
    lines.extend(["", "## Final Validation", "", "```json", json.dumps(report.get("final_validation", {}), ensure_ascii=False, indent=2), "```", ""])
    return "\n".join(lines)


def auto_fix_review(
    *,
    title: str,
    season: int,
    episode: int,
    review_path: Path,
    source_path: Path,
    srt_path: Path,
    confidence_threshold: float = 0.70,
    aggressive: bool = False,
    second_pass: bool = False,
    apply: bool = False,
    model: str = "qwen3:8b",
    ollama_url: str = DEFAULT_OLLAMA_URL,
) -> int:
    review = _read_json(review_path, {})
    if not isinstance(review, dict) or not isinstance(review.get("items"), list):
        print(f"[error] invalid review file: {review_path}", file=sys.stderr)
        return 2
    review = _clean_item_strings(review)

    season_path = _season_dir(season)
    episode_path = _episode_dir(episode)
    qa_dir = LAB_ROOT / "work" / "qa" / title / season_path / episode_path
    context_dir = LAB_ROOT / "work" / "context" / title / season_path / episode_path
    memory_path = LAB_ROOT / "work" / "memory" / title / "correction_memory.json"
    report_json = review_path.parent / "auto_fix_report.json"
    report_md = review_path.parent / "auto_fix_report.md"

    qa_report = _read_json(qa_dir / "qa_report.json", {})
    risky_lines = _read_json(qa_dir / "risky_lines.json", {})
    semantic_units = _read_json(context_dir / "semantic_units.json", {})
    source_analysis = _read_json(context_dir / "source_analysis.json", {})
    correction_memory = _read_json(memory_path, {"items": []})

    source_cues = read_subtitle(source_path)
    target_cues = read_subtitle(srt_path)
    source_by_id = _cue_map(source_cues)
    target_by_id = _cue_map(target_cues)
    qa_by_id = _index_by_cue_ids(qa_report)
    risky_by_id = _index_by_cue_ids(risky_lines)

    auto_fixed: list[dict[str, Any]] = []
    skipped: list[dict[str, Any]] = []
    unresolved: list[dict[str, Any]] = []
    changed_examples: list[dict[str, Any]] = []
    updated_items: list[dict[str, Any]] = []

    for raw_item in review["items"]:
        item = _clean_item_strings(raw_item)
        cue_ids = [int(value) for value in item.get("cue_ids", []) if str(value).isdigit()]
        review_id = str(item.get("review_id", ""))
        if not cue_ids:
            item["approved"] = False
            skipped.append({"review_id": review_id, "reason": "no cue_ids", "confidence": 0.0})
            updated_items.append(item)
            continue

        context = {
            "review_id": review_id,
            "cue_ids": cue_ids,
            "category": item.get("category"),
            "severity": item.get("severity"),
            "detected_problem": item.get("detected_problem") or item.get("problem"),
            "why_existing_suggestion_was_better": item.get("why_better"),
            "character_style_note": item.get("character_style_note"),
            "english_cues": _rows_from_review(item, "original_english_cues") or _rows_from_cues(cue_ids, source_by_id),
            "current_turkish_cues": _rows_from_review(item, "current_turkish_cues") or _rows_from_cues(cue_ids, target_by_id),
            "existing_suggested_turkish_cues": _rows_from_review(item, "suggested_turkish_cues"),
            "previous_and_next_english": _nearby_rows(cue_ids, source_by_id, radius=3),
            "previous_and_next_current_turkish": _nearby_rows(cue_ids, target_by_id, radius=3),
            "semantic_unit": _find_semantic_unit(semantic_units, item, cue_ids),
            "qa_signals": [signal for cue_id in cue_ids for signal in qa_by_id.get(cue_id, [])][:12],
            "risk_signals": [signal for cue_id in cue_ids for signal in risky_by_id.get(cue_id, [])][:12],
            "source_analysis_summary": source_analysis.get("summary") if isinstance(source_analysis, dict) else source_analysis,
            "style_profile": "comedy: conversational Turkish, punchline timing, natural short lines, no stiff literal translation",
            "correction_memory": _memory_snippets(correction_memory, item),
        }

        rows: list[dict[str, Any]] = []
        score = 0.0
        reason = ""
        source = "model"
        try:
            rows, score, reason = _model_fix(
                context,
                cue_ids=cue_ids,
                model=model,
                ollama_url=ollama_url,
                aggressive=aggressive,
                second_pass=False,
            )
        except Exception as exc:
            reason = f"model failed: {exc}"
            source = "fallback"

        if second_pass and (not rows or score < confidence_threshold):
            try:
                second_rows, second_score, second_reason = _model_fix(
                    context,
                    cue_ids=cue_ids,
                    model=model,
                    ollama_url=ollama_url,
                    aggressive=True,
                    second_pass=True,
                )
                if second_rows and second_score > score:
                    rows, score, reason, source = second_rows, second_score, second_reason, "model_second_pass"
            except Exception as exc:
                reason = f"{reason}; second pass failed: {exc}"

        if not rows or score < confidence_threshold:
            fallback_rows, fallback_score, fallback_reason = _fallback_fix(item, cue_ids, aggressive=aggressive)
            if fallback_rows and fallback_score > score:
                rows, score, reason, source = fallback_rows, fallback_score, fallback_reason, "review_suggestion"

        if rows and score >= confidence_threshold:
            item["approved"] = True
            item["approved_turkish_cues"] = rows
            item["auto_fix"] = {
                "approved_by": "review-auto-fix",
                "confidence": round(score, 3),
                "source": source,
                "reason": reason,
                "updated_at": datetime.now(timezone.utc).isoformat(),
            }
            auto_fixed.append({"review_id": review_id, "cue_ids": cue_ids, "confidence": score, "source": source, "reason": reason})
            changed_examples.append(
                {
                    "review_id": review_id,
                    "cue_ids": cue_ids,
                    "confidence": score,
                    "category": item.get("category"),
                    "source_preview": " / ".join(row["text"] for row in context["english_cues"])[:240],
                    "before_preview": " / ".join(row["text"] for row in context["current_turkish_cues"])[:240],
                    "after_preview": " / ".join(row["text"] for row in rows)[:240],
                    "reason": reason,
                }
            )
        else:
            item["approved"] = False
            unresolved.append({"review_id": review_id, "cue_ids": cue_ids, "confidence": score, "reason": reason or "below confidence threshold"})
        updated_items.append(item)

    review["items"] = updated_items
    review.setdefault("summary", {})
    review["summary"].update(
        {
            "issues_found": len(updated_items),
            "auto_fixed_items": len(auto_fixed),
            "unresolved_items": len(unresolved),
            "auto_fix_confidence_threshold": confidence_threshold,
            "auto_fix_aggressive": aggressive,
            "auto_fix_second_pass": second_pass,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }
    )
    _write_json(review_path, review)

    apply_code = None
    if apply:
        apply_code = apply_review(
            review_path=review_path,
            srt_path=srt_path,
            output_path=None,
            source_path=source_path,
            memory_path=memory_path,
            title=title,
            report_path=review_path.parent / "applied_corrections_report.json",
        )
        if apply_code != 0:
            print(f"[error] apply-review failed with code {apply_code}", file=sys.stderr)

    validation = _validate_final_srt(source_path, srt_path)
    report = {
        "ok": (apply_code in (None, 0)) and validation["ok"],
        "title": title,
        "season": season,
        "episode": episode,
        "review": str(review_path),
        "srt": str(srt_path),
        "memory": str(memory_path),
        "summary": {
            "total_issues": len(updated_items),
            "auto_fixed_count": len(auto_fixed),
            "applied_count": len(auto_fixed) if apply and apply_code == 0 else 0,
            "skipped_count": len(skipped),
            "unresolved_count": len(unresolved),
            "confidence_threshold": confidence_threshold,
            "aggressive": aggressive,
            "second_pass": second_pass,
            "apply": apply,
        },
        "auto_fixed": auto_fixed,
        "skipped": skipped,
        "unresolved": unresolved,
        "changed_examples": changed_examples,
        "final_validation": validation,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    _write_json(report_json, report)
    _write_md(report_md, _report_markdown(report))

    print(f"[ok] review items: {len(updated_items)}")
    print(f"[ok] auto-fixed: {len(auto_fixed)}")
    print(f"[ok] unresolved: {len(unresolved)}")
    print(f"[ok] report: {report_json}")
    print(f"[ok] report md: {report_md}")
    print(f"[ok] final cues: {validation['cue_count']}/{validation['source_cue_count']}")
    print(f"[ok] structure errors: {len(validation['structure_errors'])}")
    if apply and apply_code != 0:
        return int(apply_code or 1)
    return 0 if validation["ok"] else 4


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Automatically fix final subtitle review issues.")
    parser.add_argument("--title", required=True)
    parser.add_argument("--season", type=int, required=True)
    parser.add_argument("--episode", type=int, required=True)
    parser.add_argument("--review", required=True)
    parser.add_argument("--source", required=True)
    parser.add_argument("--srt", required=True)
    parser.add_argument("--confidence", type=float, default=0.70)
    parser.add_argument("--aggressive", action="store_true")
    parser.add_argument("--second-pass", action="store_true")
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--model", default="qwen3:8b")
    parser.add_argument("--ollama-url", default=DEFAULT_OLLAMA_URL)
    return parser


def main() -> int:
    args = build_parser().parse_args()
    return auto_fix_review(
        title=_safe_slug(args.title),
        season=args.season,
        episode=args.episode,
        review_path=Path(args.review),
        source_path=Path(args.source),
        srt_path=Path(args.srt),
        confidence_threshold=args.confidence,
        aggressive=args.aggressive,
        second_pass=args.second_pass,
        apply=args.apply,
        model=args.model,
        ollama_url=args.ollama_url,
    )


if __name__ == "__main__":
    raise SystemExit(main())
