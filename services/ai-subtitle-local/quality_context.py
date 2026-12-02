from __future__ import annotations

from dataclasses import dataclass
import json
from pathlib import Path
import re
from typing import Any

from subtitle_io import SubtitleCue, normalize_for_translation


LAB_ROOT = Path(__file__).resolve().parent


RISKY_SOURCE_RE = re.compile(
    r"\b(joke|funny|some of us|you know|come on|nah|yeah|okay|look|man|"
    r"what the|hell|damn|shit|race|black|white|bro|dude)\b",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class SegmentGroup:
    group_id: int
    cue_ids: list[int]
    prev_context: list[dict[str, Any]]
    items: list[dict[str, Any]]
    next_context: list[dict[str, Any]]


def _flat(text: str) -> str:
    return normalize_for_translation(text)


def cue_to_item(cue: SubtitleCue) -> dict[str, Any]:
    return {
        "id": cue.index,
        "timestamp": f"{cue.start} --> {cue.end}",
        "text": cue.text,
    }


def infer_season_episode(input_path: str | Path) -> tuple[int, int]:
    name = Path(input_path).name
    patterns = [
        r"[Ss](\d{1,2})[Ee](\d{1,2})",
        r"(\d{1,2})x(\d{1,2})",
        r"season[_ .-]*(\d{1,2}).*episode[_ .-]*(\d{1,2})",
    ]
    for pattern in patterns:
        match = re.search(pattern, name, re.IGNORECASE)
        if match:
            return int(match.group(1)), int(match.group(2))
    episode_match = re.search(r"(?:episode|ep|e)[_ .-]*(\d{1,2})", name, re.IGNORECASE)
    if episode_match:
        return 0, int(episode_match.group(1))
    return 0, 0


def safe_slug(value: str | None, fallback: str = "untitled") -> str:
    raw = (value or fallback).strip().lower()
    raw = re.sub(r"[^a-z0-9_-]+", "_", raw)
    raw = re.sub(r"_+", "_", raw).strip("_")
    return raw or fallback


def analyze_source(cues: list[SubtitleCue], profile: str, style_payload: dict[str, Any]) -> dict[str, Any]:
    risky_lines: list[dict[str, Any]] = []
    recurring: dict[str, int] = {}
    total_words = 0
    question_count = 0
    exclamation_count = 0

    for cue in cues:
        text = _flat(cue.text)
        words = re.findall(r"[A-Za-z][A-Za-z'-]+", text)
        total_words += len(words)
        question_count += text.count("?")
        exclamation_count += text.count("!")

        for word in words:
            lowered = word.lower()
            if len(lowered) >= 4:
                recurring[lowered] = recurring.get(lowered, 0) + 1

        risk_reasons = []
        if RISKY_SOURCE_RE.search(text):
            risk_reasons.append("slang_or_comedy_signal")
        if "..." in text or "--" in text:
            risk_reasons.append("fragment_or_interruption")
        if "?" in text or "!" in text:
            risk_reasons.append("tone_sensitive")
        if len(text) > 85:
            risk_reasons.append("long_source_line")
        if risk_reasons:
            risky_lines.append(
                {
                    "id": cue.index,
                    "timestamp": f"{cue.start} --> {cue.end}",
                    "source": text,
                    "reasons": risk_reasons,
                }
            )

    recurring_terms = [
        {"term": term, "count": count}
        for term, count in sorted(recurring.items(), key=lambda item: (-item[1], item[0]))
        if count >= 3
    ][:40]

    return {
        "cue_count": len(cues),
        "profile": profile,
        "style_name": style_payload.get("name", ""),
        "summary": (
            f"{len(cues)} subtitle cues, average {round(total_words / max(1, len(cues)), 2)} "
            "English words per cue."
        ),
        "tone": style_payload.get("tone", ""),
        "slang_level": style_payload.get("slang_level", "medium"),
        "profanity_intensity": style_payload.get("profanity_intensity", "medium"),
        "question_count": question_count,
        "exclamation_count": exclamation_count,
        "recurring_terms": recurring_terms,
        "risky_lines": risky_lines,
        "risky_line_count": len(risky_lines),
    }


def group_segments(
    cues: list[SubtitleCue],
    *,
    group_size: int = 12,
    context_window: int = 3,
) -> list[SegmentGroup]:
    groups: list[SegmentGroup] = []
    position = 0
    group_id = 1
    while position < len(cues):
        end = min(len(cues), position + max(4, group_size))
        while end < len(cues) and end - position < 20:
            text = _flat(cues[end - 1].text)
            if text.endswith((".", "?", "!", "...")):
                break
            next_text = _flat(cues[end].text)
            if next_text.startswith("-") and text.startswith("-"):
                end += 1
                continue
            break

        prev_start = max(0, position - context_window)
        next_end = min(len(cues), end + context_window)
        current = cues[position:end]
        groups.append(
            SegmentGroup(
                group_id=group_id,
                cue_ids=[cue.index for cue in current],
                prev_context=[cue_to_item(cue) for cue in cues[prev_start:position]],
                items=[cue_to_item(cue) for cue in current],
                next_context=[cue_to_item(cue) for cue in cues[end:next_end]],
            )
        )
        position = end
        group_id += 1
    return groups


def groups_to_json(groups: list[SegmentGroup]) -> list[dict[str, Any]]:
    return [
        {
            "group_id": group.group_id,
            "cue_ids": group.cue_ids,
            "prev_context": group.prev_context,
            "items": group.items,
            "next_context": group.next_context,
        }
        for group in groups
    ]


def write_json(path: str | Path, payload: Any) -> None:
    output = Path(path)
    if not output.is_absolute():
        output = LAB_ROOT / output
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
