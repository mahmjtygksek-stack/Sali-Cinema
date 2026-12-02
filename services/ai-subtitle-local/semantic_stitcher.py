from __future__ import annotations

from dataclasses import dataclass
import json
from pathlib import Path
import re
import sys
import time
from typing import Any

from quality_stages import _generate_json
from quality_style import StyleBible, style_prompt_block
from subtitle_io import SubtitleCue, clone_with_text, wrap_like_subtitle


TERMINAL_RE = re.compile(r"""[.!?][)"'\]]*$""")
INCOMPLETE_END_RE = re.compile(r"""(?:,|--|-|:|;|\.\.\.|…|—|–)\s*$""")
CONTINUATION_START_RE = re.compile(
    r"""^\s*(?:[a-z]|and\b|or\b|but\b|so\b|because\b|that\b|which\b|who\b|when\b|where\b|"""
    r"""while\b|if\b|as\b|to\b|for\b|with\b|without\b|from\b|of\b|in\b|on\b|at\b|by\b|"""
    r"""a\b|an\b|the\b|some\b|any\b|few\b|minutes?\b|seconds?\b|hours?\b)""",
    re.IGNORECASE,
)
SPEAKER_RE = re.compile(r"^\s*[-–—]\s+")
TURKISH_DANGLING_RE = re.compile(
    r"""(?:\bve|\bde|\bda|\bki|\bama|\bçünkü|\bile|\biçin|\bile|\bbir|\bbirkaç|,|-|—|…|\.\.\.)\s*$""",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class SemanticUnit:
    unit_id: int
    cue_ids: list[int]
    timestamps: list[str]
    source_texts: list[str]
    joined_source: str
    reason: str
    kind: str
    recommended_split_strategy: str


@dataclass(frozen=True)
class SemanticRewriteStats:
    units_total: int
    units_stitched: int
    units_attempted: int
    units_rewritten: int
    cues_changed: int
    failed_units: int
    seconds: float


def _flat(text: str) -> str:
    return re.sub(r"\s+", " ", text.replace("\n", " ")).strip()


def _strip_speaker(text: str) -> str:
    return SPEAKER_RE.sub("", _flat(text)).strip()


def _has_terminal(text: str) -> bool:
    return bool(TERMINAL_RE.search(_strip_speaker(text)))


def _ends_incomplete(text: str) -> bool:
    value = _strip_speaker(text)
    if not value:
        return False
    if INCOMPLETE_END_RE.search(value):
        return True
    if _has_terminal(value):
        return False
    words = re.findall(r"[A-Za-z0-9']+", value)
    return len(words) <= 7


def _starts_continuation(text: str) -> bool:
    value = _strip_speaker(text)
    if not value:
        return False
    if SPEAKER_RE.match(_flat(text)):
        return False
    return bool(CONTINUATION_START_RE.match(value))


def _same_dialogue_turn(left: SubtitleCue, right: SubtitleCue) -> bool:
    left_text = _flat(left.text)
    right_text = _flat(right.text)
    if not left_text or not right_text:
        return False
    if SPEAKER_RE.match(right_text) and _has_terminal(left_text):
        return False
    return True


def _should_stitch(left: SubtitleCue, right: SubtitleCue) -> tuple[bool, str]:
    left_text = _flat(left.text)
    right_text = _flat(right.text)
    if not left_text or not right_text:
        return False, ""
    if left.end == right.start and _ends_incomplete(left_text) and _starts_continuation(right_text):
        return True, "incomplete_clause_continuation"
    if left.start == right.start and left.end == right.end and _same_dialogue_turn(left, right):
        return True, "same_timestamp_fragment"
    if INCOMPLETE_END_RE.search(_strip_speaker(left_text)) and _same_dialogue_turn(left, right):
        return True, "dash_comma_ellipsis_continuation"
    if _ends_incomplete(left_text) and _starts_continuation(right_text):
        return True, "short_fragment_continuation"
    return False, ""


def _classify_unit(cues: list[SubtitleCue], reason: str) -> str:
    joined = " ".join(_flat(cue.text) for cue in cues)
    if any(SPEAKER_RE.match(_flat(cue.text)) for cue in cues):
        if "?" in joined:
            return "dialogue_question_fragment"
        return "dialogue_fragment"
    if re.search(r"\b(joke|funny|laugh|damn|shit|hell|black|white|dude|man|bro|okay|yeah|nah)\b", joined, re.I):
        return "joke_or_punchline"
    if "fragment" in reason or "continuation" in reason:
        return "fragment"
    return "complete_sentence"


def build_semantic_units(cues: list[SubtitleCue], *, max_unit_size: int = 5) -> list[SemanticUnit]:
    units: list[SemanticUnit] = []
    pos = 0
    unit_id = 1
    while pos < len(cues):
        current = [cues[pos]]
        reasons: list[str] = []
        cursor = pos
        while cursor + 1 < len(cues) and len(current) < max_unit_size:
            stitch, reason = _should_stitch(cues[cursor], cues[cursor + 1])
            if not stitch:
                break
            current.append(cues[cursor + 1])
            reasons.append(reason)
            cursor += 1
            if _has_terminal(cues[cursor].text) and not _ends_incomplete(cues[cursor].text):
                break

        reason_text = ",".join(sorted(set(reasons))) if reasons else "complete_sentence"
        kind = _classify_unit(current, reason_text)
        strategy = (
            "translate joined English meaning, then re-split Turkish naturally across original cue timings"
            if len(current) > 1
            else "single cue; preserve timing and subtitle readability"
        )
        units.append(
            SemanticUnit(
                unit_id=unit_id,
                cue_ids=[cue.index for cue in current],
                timestamps=[f"{cue.start} --> {cue.end}" for cue in current],
                source_texts=[cue.text for cue in current],
                joined_source=" ".join(_flat(cue.text) for cue in current),
                reason=reason_text,
                kind=kind,
                recommended_split_strategy=strategy,
            )
        )
        pos += len(current)
        unit_id += 1
    return units


def semantic_units_to_json(units: list[SemanticUnit]) -> dict[str, Any]:
    seen: set[int] = set()
    duplicates: list[int] = []
    for unit in units:
        for cue_id in unit.cue_ids:
            if cue_id in seen:
                duplicates.append(cue_id)
            seen.add(cue_id)
    return {
        "summary": {
            "unit_count": len(units),
            "stitched_units": sum(1 for unit in units if len(unit.cue_ids) > 1),
            "covered_cues": len(seen),
            "duplicate_cue_ids": duplicates,
        },
        "items": [
            {
                "unit_id": unit.unit_id,
                "cue_ids": unit.cue_ids,
                "timestamps": unit.timestamps,
                "original_english_cues": unit.source_texts,
                "joined_english": unit.joined_source,
                "reason": unit.reason,
                "kind": unit.kind,
                "recommended_turkish_split_strategy": unit.recommended_split_strategy,
            }
            for unit in units
        ],
    }


def validate_semantic_units(units: list[SemanticUnit], cues: list[SubtitleCue]) -> list[str]:
    expected = [cue.index for cue in cues]
    actual = [cue_id for unit in units for cue_id in unit.cue_ids]
    errors: list[str] = []
    if actual != expected:
        missing = [cue_id for cue_id in expected if cue_id not in actual]
        duplicates = sorted({cue_id for cue_id in actual if actual.count(cue_id) > 1})
        if missing:
            errors.append(f"semantic unit cue coverage missing ids: {missing[:20]}")
        if duplicates:
            errors.append(f"semantic unit cue coverage duplicated ids: {duplicates[:20]}")
        if not missing and not duplicates:
            errors.append("semantic unit cue order changed")
    return errors


def _unit_prompt(
    *,
    units: list[SemanticUnit],
    source_by_id: dict[int, SubtitleCue],
    current_by_id: dict[int, SubtitleCue],
    style: StyleBible,
    correction_memory: dict[str, Any] | None = None,
) -> str:
    rows: list[dict[str, Any]] = []
    for unit in units:
        rows.append(
            {
                "unit_id": unit.unit_id,
                "cue_ids": unit.cue_ids,
                "reason": unit.reason,
                "kind": unit.kind,
                "joined_source_en": unit.joined_source,
                "source_cues": [
                    {
                        "id": cue_id,
                        "timestamp": f"{source_by_id[cue_id].start} --> {source_by_id[cue_id].end}",
                        "text": source_by_id[cue_id].text,
                        "current_tr": current_by_id[cue_id].text,
                    }
                    for cue_id in unit.cue_ids
                ],
                "recommended_split_strategy": unit.recommended_split_strategy,
            }
        )

    return f"""/no_think
Do not output reasoning.
Do not output analysis.
Do not explain.
Do not use markdown.
Return JSON only.

You are a senior Turkish subtitle adapter.
You are given semantic units reconstructed from fragmented subtitle cues.
Translate the complete English meaning of each unit, then split the Turkish naturally back into the exact original cue ids.

Hard rules:
- Return exactly this JSON shape: {{"units":[{{"unit_id":1,"items":[{{"id":1,"text":"Turkish cue"}}],"issue_category":"none|bad_fragment_join|unnatural_split|semantic_unit_mistranslated|continuation_error|wrong_question_statement_shift|dangling_turkish_fragment","suggested_better_split":"short note"}}]}}
- Preserve every cue id.
- Do not add, remove, or duplicate cue ids.
- Do not change timestamps.
- Do not leave empty cue text unless the current cue is empty.
- Use source English joined meaning as truth.
- Current Turkish may be wrong or fragment-by-fragment.
- Keep Turkish natural when read across cue boundaries.
- Preserve comedy timing and punchline rhythm.
- Do not turn statements into questions unless English is a question.
- Max 2 lines per cue.
- Do not over-explain.

Style bible:
{style_prompt_block(style)[:5000]}

Correction memory:
{json.dumps(correction_memory or {}, ensure_ascii=False, indent=2)[:5000]}

Semantic units:
{json.dumps(rows, ensure_ascii=False, indent=2)}
"""


def _items_from_unit_payload(payload: Any, expected_ids: set[int]) -> tuple[dict[int, str], list[dict[str, Any]]]:
    units = payload.get("units") if isinstance(payload, dict) else payload
    if not isinstance(units, list):
        raise ValueError("semantic stitcher response must contain units list")
    texts: dict[int, str] = {}
    meta: list[dict[str, Any]] = []
    for unit in units:
        if not isinstance(unit, dict):
            continue
        raw_items = unit.get("items")
        if not isinstance(raw_items, list):
            continue
        meta.append(
            {
                "unit_id": unit.get("unit_id"),
                "issue_category": unit.get("issue_category") or "none",
                "suggested_better_split": unit.get("suggested_better_split") or "",
            }
        )
        for item in raw_items:
            if not isinstance(item, dict):
                continue
            try:
                cue_id = int(item.get("id"))
            except Exception:
                continue
            if cue_id not in expected_ids:
                continue
            text = item.get("text")
            if isinstance(text, str) and text.strip():
                texts[cue_id] = text.strip()
    return texts, meta


def rewrite_semantic_units(
    *,
    source_cues: list[SubtitleCue],
    current_cues: list[SubtitleCue],
    units: list[SemanticUnit],
    style: StyleBible,
    model: str,
    ollama_url: str,
    batch_size: int = 4,
    batch_cache_dir: str | Path | None = None,
    resume: bool = False,
    force: bool = False,
    correction_memory: dict[str, Any] | None = None,
) -> tuple[list[SubtitleCue], SemanticRewriteStats, dict[str, Any]]:
    started = time.perf_counter()
    source_by_id = {cue.index: cue for cue in source_cues}
    output_by_id = {cue.index: cue for cue in current_cues}
    stitched = [unit for unit in units if len(unit.cue_ids) > 1]
    stats_units_attempted = 0
    stats_units_rewritten = 0
    failed_units = 0
    cues_changed = 0
    unit_reports: list[dict[str, Any]] = []
    batch_events: list[dict[str, Any]] = []
    cache_dir = Path(batch_cache_dir) if batch_cache_dir else None
    if cache_dir:
        cache_dir.mkdir(parents=True, exist_ok=True)

    for start in range(0, len(stitched), max(1, batch_size)):
        batch = stitched[start : start + max(1, batch_size)]
        batch_index = start // max(1, batch_size) + 1
        expected_ids = {cue_id for unit in batch for cue_id in unit.cue_ids}
        current_snapshot = dict(output_by_id)
        stats_units_attempted += len(batch)
        cache_path = cache_dir / f"semantic_batch_{batch_index:04d}.json" if cache_dir else None
        translated: dict[int, str] = {}
        meta: list[dict[str, Any]] = []
        loaded_from_cache = False

        if cache_path and resume and not force and cache_path.exists():
            try:
                cached = json.loads(cache_path.read_text(encoding="utf-8"))
                cached_ids = {int(cue_id) for cue_id in cached.get("expected_ids", [])}
                if cached_ids == expected_ids:
                    translated = {int(key): str(value) for key, value in (cached.get("texts") or {}).items() if value}
                    meta = cached.get("meta") if isinstance(cached.get("meta"), list) else []
                    loaded_from_cache = expected_ids.issubset(set(translated))
                    if loaded_from_cache:
                        print(
                            f"[quality] semantic resume: skipped completed batch {batch_index} "
                            f"({len(batch)} units)",
                            flush=True,
                        )
                        batch_events.append(
                            {
                                "batch": batch_index,
                                "event": "skipped_completed_output",
                                "unit_ids": [unit.unit_id for unit in batch],
                                "cue_ids": sorted(expected_ids),
                                "cache_path": str(cache_path),
                            }
                        )
            except Exception as exc:
                print(f"[warn] semantic cache ignored batch {batch_index}: {exc}", file=sys.stderr, flush=True)

        if not loaded_from_cache:
            prompt = _unit_prompt(
                units=batch,
                source_by_id=source_by_id,
                current_by_id=current_snapshot,
                style=style,
                correction_memory=correction_memory,
            )
            print(
                f"[quality] semantic process missing batch {batch_index} "
                f"({len(batch)} units, {len(expected_ids)} cues)",
                flush=True,
            )
            batch_events.append(
                {
                    "batch": batch_index,
                    "event": "processed_missing_chunk",
                    "unit_ids": [unit.unit_id for unit in batch],
                    "cue_ids": sorted(expected_ids),
                }
            )
            try:
                payload = _generate_json(prompt, model=model, ollama_url=ollama_url, timeout=75)
                translated, meta = _items_from_unit_payload(payload, expected_ids)
            except Exception as exc:
                print(
                    f"[warn] semantic batch {batch_index} failed, retrying unit-by-unit: {exc}",
                    file=sys.stderr,
                    flush=True,
                )
                translated = {}
                meta = []
                unit_failures = 0
                for unit in batch:
                    unit_ids = set(unit.cue_ids)
                    try:
                        unit_prompt = _unit_prompt(
                            units=[unit],
                            source_by_id=source_by_id,
                            current_by_id=current_snapshot,
                            style=style,
                        )
                        unit_payload = _generate_json(unit_prompt, model=model, ollama_url=ollama_url, timeout=75)
                        unit_translated, unit_meta = _items_from_unit_payload(unit_payload, unit_ids)
                        translated.update(unit_translated)
                        meta.extend(unit_meta)
                    except Exception as unit_exc:
                        unit_failures += 1
                        print(
                            f"[warn] semantic stitcher kept unit {unit.unit_id}: {unit_exc}",
                            file=sys.stderr,
                            flush=True,
                        )
                if unit_failures:
                    failed_units += unit_failures
                    batch_events[-1]["unit_failures"] = unit_failures
                if not translated:
                    batch_events[-1]["event"] = "failed_kept_current"
                    batch_events[-1]["error"] = str(exc)
                    continue

            try:
                if cache_path:
                    cache_path.write_text(
                        json.dumps(
                            {
                                "batch": batch_index,
                                "unit_ids": [unit.unit_id for unit in batch],
                                "expected_ids": sorted(expected_ids),
                                "texts": {str(key): value for key, value in sorted(translated.items())},
                                "meta": meta,
                                "model": model,
                                "created_at": time.time(),
                            },
                            ensure_ascii=False,
                            indent=2,
                        )
                        + "\n",
                        encoding="utf-8",
                    )
            except Exception as exc:
                print(
                    f"[warn] semantic cache write failed for batch {batch_index}: {exc}",
                    file=sys.stderr,
                    flush=True,
                )

        changed_unit_ids: set[int] = set()
        for cue_id in expected_ids:
            text = translated.get(cue_id)
            if not text:
                continue
            current = output_by_id[cue_id]
            wrapped = wrap_like_subtitle(text, current.text)
            if _flat(wrapped) != _flat(current.text):
                cues_changed += 1
                changed_unit_ids.update(unit.unit_id for unit in batch if cue_id in unit.cue_ids)
            output_by_id[cue_id] = clone_with_text(current, wrapped)
        stats_units_rewritten += len(changed_unit_ids)
        for unit in batch:
            unit_reports.append(
                {
                    "unit_id": unit.unit_id,
                    "cue_ids": unit.cue_ids,
                    "changed": unit.unit_id in changed_unit_ids,
                    "reason": unit.reason,
                    "kind": unit.kind,
                    "joined_source": unit.joined_source,
                    "current_turkish_after": [output_by_id[cue_id].text for cue_id in unit.cue_ids],
                    "model_meta": [item for item in meta if item.get("unit_id") == unit.unit_id],
                }
            )

    output = [output_by_id[cue.index] for cue in current_cues]
    stats = SemanticRewriteStats(
        units_total=len(units),
        units_stitched=len(stitched),
        units_attempted=stats_units_attempted,
        units_rewritten=stats_units_rewritten,
        cues_changed=cues_changed,
        failed_units=failed_units,
        seconds=round(time.perf_counter() - started, 3),
    )
    report = {
        "summary": {
            "units_total": stats.units_total,
            "stitched_units": stats.units_stitched,
            "units_attempted": stats.units_attempted,
            "units_rewritten": stats.units_rewritten,
            "cues_changed": stats.cues_changed,
            "failed_units": stats.failed_units,
            "seconds": stats.seconds,
        },
        "items": unit_reports,
        "batch_events": batch_events,
    }
    return output, stats, report


def semantic_risk_items(
    *,
    units: list[SemanticUnit],
    source_by_id: dict[int, SubtitleCue],
    current_by_id: dict[int, SubtitleCue],
    profile_name: str,
) -> list[dict[str, Any]]:
    risk_items: list[dict[str, Any]] = []
    comedy_bonus = 18 if profile_name == "comedy" else 0
    for unit in units:
        if len(unit.cue_ids) <= 1:
            continue
        reasons = {"semantic_unit_risk", unit.reason, unit.kind}
        score = 30 + comedy_bonus + min(25, 5 * len(unit.cue_ids))
        tr_texts = [current_by_id[cue_id].text for cue_id in unit.cue_ids if cue_id in current_by_id]
        dangling = [
            cue_id
            for cue_id, text in zip(unit.cue_ids, tr_texts)
            if TURKISH_DANGLING_RE.search(_flat(text))
        ]
        if dangling:
            score += 20
            reasons.add("dangling_turkish_fragment")
        if any("?" in _flat(text) for text in tr_texts) != ("?" in unit.joined_source):
            score += 12
            reasons.add("wrong_question_statement_shift")
        risk_items.append(
            {
                "id": unit.cue_ids[0],
                "semantic_unit_id": unit.unit_id,
                "semantic_cue_ids": unit.cue_ids,
                "timestamp": f"{source_by_id[unit.cue_ids[0]].start} --> {source_by_id[unit.cue_ids[-1]].end}",
                "risk_score": min(100, score),
                "reasons": sorted(reasons),
                "source_en": unit.joined_source,
                "current_tr": " / ".join(_flat(text) for text in tr_texts),
                "issue_category": "dangling_turkish_fragment" if dangling else "semantic_unit_mistranslated",
            }
        )
    return risk_items
