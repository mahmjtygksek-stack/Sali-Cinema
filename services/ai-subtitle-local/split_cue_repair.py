from __future__ import annotations

import argparse
from dataclasses import dataclass
import json
from pathlib import Path
import re
import sys
import time
from typing import Any

from encoding_guard import clean_known_mojibake, scan_srt_for_mojibake
from ollama_polisher import (
    OllamaBadResponse,
    OllamaConfig,
    OllamaUnavailable,
    _extract_json_payload,
    _preview,
    _validate_polished_items,
)
from profile_loader import build_profile_context
from subtitle_io import SubtitleCue, clone_with_text, read_subtitle, validate_structure, write_srt


END_PUNCT_RE = re.compile(r"""[.!?…][)"'\]]*$""")
LOWER_START_RE = re.compile(r"""^[-–—"\s]*(?:[a-z]|[0-9]+|a\s+|an\s+|the\s+)""")
CONTINUATION_START_RE = re.compile(
    r"""^[-–—"\s]*(?:a|an|the|to|for|with|without|from|of|in|on|at|by|and|or|but|so|"""
    r"""because|that|which|who|when|where|while|if|as|is|are|was|were|be|been|being|"""
    r"""early|late|today|tomorrow|yesterday|minutes?|seconds?|hours?)\b""",
    re.IGNORECASE,
)
SPEAKER_PREFIX_RE = re.compile(r"^\s*[-–—]\s*")


@dataclass(frozen=True)
class SplitCueGroup:
    start_pos: int
    cue_ids: list[int]
    reason: str


@dataclass(frozen=True)
class SplitCueRepairStats:
    groups_found: int
    groups_attempted: int
    groups_repaired: int
    cues_changed: int
    kept_groups: int
    invalid_groups: int
    seconds: float
    mojibake_warnings: list[str]


def _flat(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip()


def _strip_speaker(text: str) -> str:
    return SPEAKER_PREFIX_RE.sub("", text).strip()


def _has_end_punctuation(text: str) -> bool:
    return bool(END_PUNCT_RE.search(_strip_speaker(_flat(text))))


def _looks_like_continuation(text: str) -> bool:
    value = _flat(text)
    if not value:
        return False
    if SPEAKER_PREFIX_RE.match(value):
        return False
    return bool(LOWER_START_RE.match(value) or CONTINUATION_START_RE.match(value))


def _is_dialogue_turn_boundary(previous_text: str, next_text: str) -> bool:
    previous = _flat(previous_text)
    current = _flat(next_text)
    if not previous or not current:
        return True
    if SPEAKER_PREFIX_RE.match(current):
        return True
    if _has_end_punctuation(previous) and not _looks_like_continuation(current):
        return True
    return False


def _same_timing(left: SubtitleCue, right: SubtitleCue) -> bool:
    return left.start == right.start and left.end == right.end


def _contiguous_or_close(left: SubtitleCue, right: SubtitleCue) -> bool:
    return left.end == right.start or _same_timing(left, right)


def find_split_cue_groups(
    source_cues: list[SubtitleCue],
    translated_cues: list[SubtitleCue],
    max_group_size: int = 4,
) -> list[SplitCueGroup]:
    """Find cue runs where one English sentence was split across multiple cues."""
    if len(source_cues) != len(translated_cues):
        return []

    groups: list[SplitCueGroup] = []
    consumed: set[int] = set()
    index = 0
    limit = len(source_cues)

    while index < limit - 1:
        if index in consumed:
            index += 1
            continue

        current = source_cues[index]
        next_cue = source_cues[index + 1]
        same_time_continuation = _same_timing(current, next_cue) and not _is_dialogue_turn_boundary(
            current.text, next_cue.text
        )
        sequential_continuation = (
            _contiguous_or_close(current, next_cue)
            and not _has_end_punctuation(current.text)
            and _looks_like_continuation(next_cue.text)
        )

        if not (same_time_continuation or sequential_continuation):
            index += 1
            continue

        cue_positions = [index, index + 1]
        reason = "same_timestamp_continuation" if same_time_continuation else "sequential_continuation"
        cursor = index + 1

        while cursor + 1 < limit and len(cue_positions) < max_group_size:
            left = source_cues[cursor]
            right = source_cues[cursor + 1]
            if not _contiguous_or_close(left, right):
                break
            if _is_dialogue_turn_boundary(left.text, right.text):
                break
            cue_positions.append(cursor + 1)
            cursor += 1
            if _has_end_punctuation(right.text):
                break

        if len(cue_positions) >= 2:
            for pos in cue_positions:
                consumed.add(pos)
            groups.append(
                SplitCueGroup(
                    start_pos=index,
                    cue_ids=[source_cues[pos].index for pos in cue_positions],
                    reason=reason,
                )
            )
            index = cue_positions[-1] + 1
            continue

        index += 1

    return groups


def _profile_prompt(profile_name: str) -> str:
    try:
        context = build_profile_context(profile_name)
    except Exception:
        return "Profile: natural Turkish subtitles."
    profile = context.profile
    rules = "\n".join(f"- {rule}" for rule in profile.style_rules)
    avoid = "\n".join(f"- {item}" for item in profile.avoid)
    return f"""Profile:
- name: {profile.name}
- description: {profile.description}
- tone: {profile.tone}

Style rules:
{rules or "- Use natural Turkish subtitle language."}

Avoid:
{avoid or "- literal translation"}
"""


def _build_split_prompt(items: list[dict[str, Any]], profile_name: str) -> str:
    grouped: dict[int, list[dict[str, Any]]] = {}
    for item in items:
        grouped.setdefault(int(item.get("group", 1)), []).append(item)

    source_joined = "\n".join(
        f"Group {group_id}: " + " ".join(_flat(str(item.get("source_en", ""))) for item in group_items)
        for group_id, group_items in sorted(grouped.items())
    )
    current_joined = "\n".join(
        f"Group {group_id}: " + " ".join(_flat(str(item.get("current_tr", ""))) for item in group_items)
        for group_id, group_items in sorted(grouped.items())
    )
    items_json = json.dumps(items, ensure_ascii=False, indent=2)
    profile_text = _profile_prompt(profile_name)
    return f"""/no_think
Do not output reasoning.
Do not output thinking.
Do not output analysis.
Do not explain.
Do not use markdown.
Return JSON only.

You are a senior Turkish subtitle editor.
The English source sentence may be split across multiple subtitle cues.
The current Turkish translation may have translated each fragment separately and may sound broken.
Multiple groups can be sent in one request. Each group is independent.

Your task:
- Repair ONLY the Turkish text for the given cue ids.
- Keep the exact same number of cues.
- Keep every id exactly as given.
- Do not merge cues.
- Do not remove cues.
- Do not add cues.
- Do not change timestamps.
- Use the English source as truth.
- Rewrite the Turkish so the cue group reads naturally when shown in order.
- Preserve dialogue dashes when the source uses a speaker dash.
- Keep each cue short and subtitle-friendly.
- Prefer at most 2 lines per cue, but do not force a break if one line is better.
- For comedy, preserve rhythm and punchline timing.
- Do not let Turkish text from one group continue into another group.

Bad example:
English split:
1: "- Some of us need to leave"
2: "a few minutes early today."
Bad Turkish:
1: "- Bazılarımızın gitmesi gerek."
2: "Bugün birkaç dakika erken."
Good Turkish:
1: "- Bugün bazılarımızın birkaç dakika"
2: "erken çıkması gerekiyor."

{profile_text}

Joined English context:
{source_joined}

Current Turkish context:
{current_joined}

Return this JSON object only:
{{
  "items": [
    {{
      "id": 1,
      "text": "Natural Turkish subtitle fragment"
    }}
  ]
}}

Cues:
{items_json}
"""


def _ollama_generate(prompt: str, config: OllamaConfig) -> str:
    import urllib.error
    import urllib.request

    body = {
        "model": config.model,
        "prompt": prompt,
        "stream": False,
        "format": "json",
        "think": False,
        "options": {
            "temperature": config.temperature,
            "top_p": config.top_p,
        },
    }
    request = urllib.request.Request(
        config.url,
        data=json.dumps(body).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=config.timeout) as response:
            payload = json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="replace").strip()
        raise OllamaUnavailable(f"Ollama HTTP hata verdi ({exc.code}): {detail}") from exc
    except urllib.error.URLError as exc:
        raise OllamaUnavailable("Ollama kapalı veya http://localhost:11434 erişilemiyor.") from exc
    except TimeoutError as exc:
        raise OllamaUnavailable("Ollama cevap vermedi, istek zaman aşımına uğradı.") from exc

    response_text = payload.get("response")
    if not isinstance(response_text, str) or not response_text.strip():
        raise OllamaBadResponse("Ollama boş cevap döndürdü.")
    return response_text


def _group_items(
    group: SplitCueGroup,
    source_cues: list[SubtitleCue],
    translated_cues: list[SubtitleCue],
    group_number: int = 1,
) -> list[dict[str, Any]]:
    by_id_source = {cue.index: cue for cue in source_cues}
    by_id_target = {cue.index: cue for cue in translated_cues}
    items: list[dict[str, Any]] = []
    for cue_id in group.cue_ids:
        source = by_id_source[cue_id]
        target = by_id_target[cue_id]
        items.append(
            {
                "id": cue_id,
                "group": group_number,
                "timestamp": f"{source.start} --> {source.end}",
                "source_en": source.text,
                "current_tr": target.text,
            }
        )
    return items


def repair_split_cues(
    source_cues: list[SubtitleCue],
    translated_cues: list[SubtitleCue],
    *,
    model: str = "qwen3:8b",
    profile: str = "default",
    ollama_url: str = "http://localhost:11434/api/generate",
    max_groups: int | None = None,
    group_batch_size: int = 6,
    dry_run: bool = False,
) -> tuple[list[SubtitleCue], SplitCueRepairStats]:
    started = time.perf_counter()
    groups = find_split_cue_groups(source_cues, translated_cues)
    selected_groups = groups[:max_groups] if max_groups else groups

    if dry_run or not selected_groups:
        stats = SplitCueRepairStats(
            groups_found=len(groups),
            groups_attempted=0,
            groups_repaired=0,
            cues_changed=0,
            kept_groups=len(groups),
            invalid_groups=0,
            seconds=round(time.perf_counter() - started, 3),
            mojibake_warnings=[],
        )
        return translated_cues, stats

    config = OllamaConfig(model=model, url=ollama_url, timeout=180, temperature=0.1, top_p=0.9)
    output_by_id = {cue.index: cue for cue in translated_cues}
    groups_repaired = 0
    cues_changed = 0
    invalid_groups = 0

    group_batch_size = max(1, min(12, group_batch_size))
    for batch_start in range(0, len(selected_groups), group_batch_size):
        batch_groups = selected_groups[batch_start : batch_start + group_batch_size]
        items: list[dict[str, Any]] = []
        for group_number, group in enumerate(batch_groups, start=1):
            items.extend(
                _group_items(
                    group,
                    source_cues,
                    [output_by_id[cue.index] for cue in translated_cues],
                    group_number=group_number,
                )
            )
        expected_ids = {int(item["id"]) for item in items}
        prompt = _build_split_prompt(items, profile)
        try:
            response_text = _ollama_generate(prompt, config)
            payload = _extract_json_payload(response_text)
            repaired = _validate_polished_items(payload, expected_ids)
        except (OllamaUnavailable, OllamaBadResponse) as exc:
            print(
                f"[warn] split cue repair kept raw groups "
                f"{[group.cue_ids for group in batch_groups]}: {exc}",
                file=sys.stderr,
            )
            invalid_groups += len(batch_groups)
            continue
        except Exception as exc:
            print(
                f"[warn] split cue repair failed groups {[group.cue_ids for group in batch_groups]}: {exc}",
                file=sys.stderr,
            )
            invalid_groups += len(batch_groups)
            continue

        for group in batch_groups:
            group_changed = False
            for cue_id in group.cue_ids:
                text = clean_known_mojibake(str(repaired.get(cue_id, "")).strip())
                if not text:
                    continue
                current = output_by_id[cue_id]
                if text != current.text:
                    output_by_id[cue_id] = clone_with_text(current, text)
                    cues_changed += 1
                    group_changed = True
            if group_changed:
                groups_repaired += 1

    repaired_cues = [output_by_id[cue.index] for cue in translated_cues]
    structure_errors = validate_structure(source_cues, repaired_cues)
    if structure_errors:
        print("[warn] split cue repair produced structure errors; keeping previous subtitle.", file=sys.stderr)
        for error in structure_errors:
            print(f"[warn] {error}", file=sys.stderr)
        repaired_cues = translated_cues
        invalid_groups += len(selected_groups)
        groups_repaired = 0
        cues_changed = 0

    stats = SplitCueRepairStats(
        groups_found=len(groups),
        groups_attempted=len(selected_groups),
        groups_repaired=groups_repaired,
        cues_changed=cues_changed,
        kept_groups=max(0, len(groups) - groups_repaired),
        invalid_groups=invalid_groups,
        seconds=round(time.perf_counter() - started, 3),
        mojibake_warnings=[],
    )
    return repaired_cues, stats


def run_split_cue_repair(
    *,
    source_path: Path,
    input_path: Path,
    output_path: Path,
    model: str = "qwen3:8b",
    profile: str = "default",
    ollama_url: str = "http://localhost:11434/api/generate",
    max_groups: int | None = None,
    group_batch_size: int = 6,
    dry_run: bool = False,
) -> tuple[int, SplitCueRepairStats]:
    source_cues = read_subtitle(source_path)
    input_cues = read_subtitle(input_path)
    errors = validate_structure(source_cues, input_cues)
    if errors:
        for error in errors:
            print(f"[error] split cue repair structure error: {error}", file=sys.stderr)
        return 3, SplitCueRepairStats(0, 0, 0, 0, 0, len(errors), 0, [])

    repaired_cues, stats = repair_split_cues(
        source_cues,
        input_cues,
        model=model,
        profile=profile,
        ollama_url=ollama_url,
        max_groups=max_groups,
        group_batch_size=group_batch_size,
        dry_run=dry_run,
    )
    if dry_run:
        print(f"[ok] split cue groups found: {stats.groups_found}")
        for group in find_split_cue_groups(source_cues, input_cues)[:10]:
            print(f"[group] {group.reason}: {group.cue_ids}")
        return 0, stats

    output_path.parent.mkdir(parents=True, exist_ok=True)
    write_srt(output_path, repaired_cues)
    stats = SplitCueRepairStats(
        groups_found=stats.groups_found,
        groups_attempted=stats.groups_attempted,
        groups_repaired=stats.groups_repaired,
        cues_changed=stats.cues_changed,
        kept_groups=stats.kept_groups,
        invalid_groups=stats.invalid_groups,
        seconds=stats.seconds,
        mojibake_warnings=scan_srt_for_mojibake(output_path),
    )
    print(f"[ok] split cue repair wrote: {output_path}")
    print(f"[ok] split cue groups: {stats.groups_repaired}/{stats.groups_found}")
    print(f"[ok] split cue changed cues: {stats.cues_changed}")
    return 0, stats


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Repair split subtitle cue translations without changing timing.")
    parser.add_argument("--source", required=True, help="Original English/source SRT or VTT.")
    parser.add_argument("--input", required=True, help="Current Turkish SRT.")
    parser.add_argument("--output", required=True, help="Output repaired Turkish SRT.")
    parser.add_argument("--model", default="qwen3:8b", help="Ollama model.")
    parser.add_argument("--profile", default="default", help="Subtitle profile name.")
    parser.add_argument("--ollama-url", default="http://localhost:11434/api/generate", help="Ollama generate API URL.")
    parser.add_argument("--max-groups", type=int, default=None, help="Repair only first N detected groups.")
    parser.add_argument("--group-batch-size", type=int, default=6, help="How many split groups to repair per Ollama call.")
    parser.add_argument("--dry-run", action="store_true", help="Only detect groups; do not write output.")
    return parser


def main() -> int:
    args = build_parser().parse_args()
    code, _stats = run_split_cue_repair(
        source_path=Path(args.source),
        input_path=Path(args.input),
        output_path=Path(args.output),
        model=args.model,
        profile=args.profile,
        ollama_url=args.ollama_url,
        max_groups=args.max_groups,
        group_batch_size=args.group_batch_size,
        dry_run=args.dry_run,
    )
    return code


if __name__ == "__main__":
    raise SystemExit(main())
