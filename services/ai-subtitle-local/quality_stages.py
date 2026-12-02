from __future__ import annotations

from dataclasses import dataclass
import json
import re
import sys
import urllib.error
import urllib.request
from typing import Any

from ollama_polisher import OllamaBadResponse, _extract_json_payload, _preview
from quality_context import SegmentGroup, cue_to_item
from quality_style import StyleBible, style_prompt_block
from subtitle_io import SubtitleCue, clone_with_text, wrap_like_subtitle


@dataclass
class StageStats:
    changed_cues: int = 0
    failed_groups: int = 0
    processed_groups: int = 0
    kept_cues: int = 0


def _flat(text: str) -> str:
    return re.sub(r"\s+", " ", text.replace("\n", " ")).strip()


def _generate_json(prompt: str, *, model: str, ollama_url: str, timeout: int = 240) -> Any:
    body = {
        "model": model,
        "prompt": prompt,
        "stream": False,
        "format": "json",
        "think": False,
        "options": {
            "temperature": 0.18,
            "top_p": 0.9,
        },
    }
    try:
        request = urllib.request.Request(
            ollama_url,
            data=json.dumps(body).encode("utf-8"),
            headers={"Content-Type": "application/json"},
        )
        with urllib.request.urlopen(request, timeout=timeout) as response:
            payload = json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"Ollama HTTP error {exc.code}: {detail}") from exc
    except urllib.error.URLError as exc:
        raise RuntimeError("Ollama is not reachable; quality stage will keep current subtitles.") from exc

    response_text = str(payload.get("response") or "")
    if not response_text.strip():
        raise OllamaBadResponse("empty Ollama response")
    return _extract_json_payload(response_text)


def _items_from_payload(payload: Any, expected_ids: set[int]) -> dict[int, str]:
    items = payload.get("items") if isinstance(payload, dict) else payload
    if not isinstance(items, list):
        raise OllamaBadResponse("quality stage response must contain items list")
    result: dict[int, str] = {}
    for item in items:
        if not isinstance(item, dict):
            continue
        try:
            cue_id = int(item.get("id"))
        except Exception:
            continue
        if cue_id not in expected_ids:
            continue
        text = item.get("text") or item.get("turkish") or item.get("tr") or item.get("translation")
        if isinstance(text, str) and text.strip():
            result[cue_id] = text.strip()
    return result


def _group_payload(
    group: SegmentGroup,
    source_by_id: dict[int, SubtitleCue],
    raw_by_id: dict[int, SubtitleCue],
    current_by_id: dict[int, SubtitleCue],
) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for cue_id in group.cue_ids:
        source = source_by_id[cue_id]
        raw = raw_by_id.get(cue_id)
        current = current_by_id[cue_id]
        rows.append(
            {
                "id": cue_id,
                "timestamp": f"{current.start} --> {current.end}",
                "source_en": source.text,
                "raw_tr": raw.text if raw else "",
                "current_tr": current.text,
            }
        )
    return rows


def _build_prompt(
    *,
    stage_name: str,
    instruction: str,
    group: SegmentGroup,
    rows: list[dict[str, Any]],
    analysis: dict[str, Any],
    style: StyleBible,
    extra_rules: list[str] | None = None,
) -> str:
    extra = "\n".join(f"- {rule}" for rule in (extra_rules or []))
    return f"""/no_think
Do not output reasoning.
Do not output analysis.
Do not explain.
Do not use markdown.
Return JSON only.

You are a senior Turkish subtitle editor.
Stage: {stage_name}

Instruction:
{instruction}

Hard rules:
- Return exactly this JSON shape: {{"items":[{{"id":1,"text":"Turkish subtitle"}}]}}
- Preserve every cue id in the current batch.
- Do not add or remove cues.
- Do not change timestamps.
- Keep meaning faithful to source English.
- Use raw Turkish only as a helper; it may be wrong.
- Use natural, fluent, cinematic Turkish.
- Keep subtitles short and readable.
- Prefer max 2 lines.
- Do not over-explain jokes.
{extra}

Episode analysis:
{json.dumps(analysis, ensure_ascii=False, indent=2)[:5000]}

Style bible:
{style_prompt_block(style)[:5000]}

Previous context:
{json.dumps(group.prev_context, ensure_ascii=False, indent=2)}

Current batch:
{json.dumps(rows, ensure_ascii=False, indent=2)}

Next context:
{json.dumps(group.next_context, ensure_ascii=False, indent=2)}
"""


def rewrite_groups(
    *,
    stage_name: str,
    instruction: str,
    source_cues: list[SubtitleCue],
    raw_cues: list[SubtitleCue],
    current_cues: list[SubtitleCue],
    groups: list[SegmentGroup],
    analysis: dict[str, Any],
    style: StyleBible,
    model: str,
    ollama_url: str,
    target_ids: set[int] | None = None,
    extra_rules: list[str] | None = None,
) -> tuple[list[SubtitleCue], StageStats]:
    source_by_id = {cue.index: cue for cue in source_cues}
    raw_by_id = {cue.index: cue for cue in raw_cues}
    current_by_id = {cue.index: cue for cue in current_cues}
    output_by_id = dict(current_by_id)
    stats = StageStats()

    for group in groups:
        active_ids = [cue_id for cue_id in group.cue_ids if target_ids is None or cue_id in target_ids]
        if not active_ids:
            continue
        rows = _group_payload(group, source_by_id, raw_by_id, current_by_id)
        rows = [row for row in rows if int(row["id"]) in set(active_ids)]
        prompt = _build_prompt(
            stage_name=stage_name,
            instruction=instruction,
            group=group,
            rows=rows,
            analysis=analysis,
            style=style,
            extra_rules=extra_rules,
        )
        expected_ids = {int(row["id"]) for row in rows}
        try:
            payload = _generate_json(prompt, model=model, ollama_url=ollama_url)
            translated = _items_from_payload(payload, expected_ids)
        except Exception as exc:
            print(f"[warn] {stage_name} group {group.group_id} kept: {exc}", file=sys.stderr)
            stats.failed_groups += 1
            stats.kept_cues += len(rows)
            continue

        stats.processed_groups += 1
        for cue_id in expected_ids:
            cue = output_by_id[cue_id]
            text = translated.get(cue_id)
            if not text:
                stats.kept_cues += 1
                continue
            wrapped = wrap_like_subtitle(text, cue.text)
            if _flat(wrapped) != _flat(cue.text):
                stats.changed_cues += 1
            output_by_id[cue_id] = clone_with_text(cue, wrapped)

    return [output_by_id[cue.index] for cue in current_cues], stats


def stage_json(cues: list[SubtitleCue], stats: StageStats | None = None) -> dict[str, Any]:
    return {
        "stats": {
            "changed_cues": stats.changed_cues if stats else 0,
            "failed_groups": stats.failed_groups if stats else 0,
            "processed_groups": stats.processed_groups if stats else 0,
            "kept_cues": stats.kept_cues if stats else 0,
        },
        "items": [cue_to_item(cue) for cue in cues],
    }


def detect_quality_issue_ids(report: dict[str, Any], risk: dict[str, Any], threshold: int) -> set[int]:
    ids: set[int] = set()
    for issue in report.get("issues", []):
        try:
            if issue.get("severity") in {"high", "critical", "medium"}:
                ids.add(int(issue.get("id")))
        except Exception:
            continue
    for item in risk.get("items", []):
        try:
            if int(item.get("risk_score", 0)) >= threshold:
                ids.add(int(item.get("id")))
                for cue_id in item.get("semantic_cue_ids", []) or []:
                    ids.add(int(cue_id))
        except Exception:
            continue
    return ids


def issue_preview(exc: Exception) -> str:
    return _preview(str(exc))
