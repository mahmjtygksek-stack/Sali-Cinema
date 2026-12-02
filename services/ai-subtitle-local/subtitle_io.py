from __future__ import annotations

from dataclasses import dataclass, replace
from pathlib import Path
import re
import textwrap
from typing import Iterable


TIME_LINE_RE = re.compile(
    r"^\s*(?P<start>\d{1,2}:\d{2}:\d{2}[,.]\d{1,3})\s*-->\s*"
    r"(?P<end>\d{1,2}:\d{2}:\d{2}[,.]\d{1,3})(?P<settings>.*)$"
)


@dataclass(frozen=True)
class SubtitleCue:
    index: int
    start: str
    end: str
    settings: str
    text: str


def _normalize_newlines(value: str) -> str:
    return value.replace("\r\n", "\n").replace("\r", "\n").replace("\ufeff", "")


def _to_srt_time(value: str) -> str:
    value = value.strip().replace(".", ",")
    head, _, millis = value.partition(",")
    millis = (millis + "000")[:3]
    return f"{head},{millis}"


def read_subtitle(path: str | Path) -> list[SubtitleCue]:
    """Read SRT or WebVTT cues while keeping cue order and timing intact."""
    raw = _normalize_newlines(Path(path).read_text(encoding="utf-8-sig"))
    lines = raw.split("\n")

    if lines and lines[0].strip().upper().startswith("WEBVTT"):
      # Drop WebVTT header/comments, then parse cue blocks normally.
      first_blank = next((idx for idx, line in enumerate(lines) if not line.strip()), 0)
      lines = lines[first_blank + 1 :]

    text = "\n".join(lines).strip("\n")
    if not text.strip():
        return []

    blocks = re.split(r"\n\s*\n", text)
    cues: list[SubtitleCue] = []

    for fallback_index, block in enumerate(blocks, start=1):
        block_lines = block.split("\n")
        if not any(line.strip() for line in block_lines):
            continue

        time_index = next((idx for idx, line in enumerate(block_lines) if "-->" in line), -1)
        if time_index < 0:
            continue

        time_match = TIME_LINE_RE.match(block_lines[time_index])
        if not time_match:
            continue

        index = fallback_index
        for line in block_lines[:time_index]:
            stripped = line.strip()
            if stripped.isdigit():
                index = int(stripped)
                break

        cue_text = "\n".join(block_lines[time_index + 1 :]).strip("\n")
        cues.append(
            SubtitleCue(
                index=index,
                start=_to_srt_time(time_match.group("start")),
                end=_to_srt_time(time_match.group("end")),
                settings=time_match.group("settings").strip(),
                text=cue_text,
            )
        )

    return cues


def write_srt(path: str | Path, cues: Iterable[SubtitleCue]) -> None:
    """Write valid SRT. Original cue indexes are preserved when available."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)

    blocks: list[str] = []
    for ordinal, cue in enumerate(cues, start=1):
        index = cue.index if cue.index > 0 else ordinal
        blocks.append(f"{index}\n{cue.start} --> {cue.end}\n{cue.text}".rstrip())

    path.write_text("\n\n".join(blocks) + "\n", encoding="utf-8")


def clone_with_text(cue: SubtitleCue, text: str) -> SubtitleCue:
    return replace(cue, text=text)


def normalize_for_translation(text: str) -> str:
    return re.sub(r"\s+", " ", text.replace("\n", " ")).strip()


def wrap_like_subtitle(text: str, original_text: str, width: int = 42) -> str:
    text = re.sub(r"\s+", " ", text).strip()
    if not text:
        return ""

    original_line_count = max(1, len([line for line in original_text.splitlines() if line.strip()]))
    max_lines = min(2, max(1, original_line_count))
    wrapped = textwrap.wrap(text, width=width, break_long_words=False, break_on_hyphens=False)

    if len(wrapped) <= max_lines:
        return "\n".join(wrapped)

    if max_lines == 1:
        return text

    half = max(1, len(text) // 2)
    split_at = text.rfind(" ", 0, half)
    if split_at < 16:
        split_at = text.find(" ", half)
    if split_at < 0:
        return text

    return f"{text[:split_at].strip()}\n{text[split_at + 1:].strip()}"


def validate_structure(original: list[SubtitleCue], translated: list[SubtitleCue]) -> list[str]:
    errors: list[str] = []
    if len(original) != len(translated):
        errors.append(f"cue count changed: {len(original)} -> {len(translated)}")
        return errors

    for pos, (src, dst) in enumerate(zip(original, translated), start=1):
        if src.index != dst.index:
            errors.append(f"cue {pos} index changed: {src.index} -> {dst.index}")
        if src.start != dst.start or src.end != dst.end:
            errors.append(f"cue {pos} timing changed: {src.start} --> {src.end} / {dst.start} --> {dst.end}")

    return errors
