from __future__ import annotations

import argparse
from dataclasses import replace
import json
from pathlib import Path
import re
import sys
import time
import urllib.error
import urllib.request
from typing import Any

from encoding_guard import clean_known_mojibake, scan_srt_for_mojibake
from ollama_polisher import _extract_json_payload
from subtitle_io import SubtitleCue, read_subtitle, validate_structure, write_srt


def _flat(value: str) -> str:
    return re.sub(r"\s+", " ", value.replace("\n", " ")).strip()


def _has_reasoning_leak(value: str) -> bool:
    return bool(
        re.search(
            r"\b(?:Thinking|I need to|Okay,\s*the user|analysis|reasoning|markdown)\b",
            value,
            flags=re.IGNORECASE,
        )
    )


def _group_by_timing(source: list[SubtitleCue], target: list[SubtitleCue]) -> list[list[int]]:
    groups: list[list[int]] = []
    index = 0
    limit = min(len(source), len(target))
    while index < limit:
        start = index
        timing = (source[index].start, source[index].end)
        index += 1
        while index < limit and (source[index].start, source[index].end) == timing:
            index += 1
        groups.append(list(range(start, index)))
    return groups


def _build_prompt(
    batch: list[dict[str, Any]],
    previous_context: str,
    next_context: str,
    profile: str,
) -> str:
    return f"""/no_think
Do not output reasoning.
Do not output thinking.
Do not output analysis.
Do not explain.
Do not use markdown.
Return JSON only.

You are a senior Turkish subtitle editor for a comedy sketch show.
Use the English source as the only source of truth.
You are producing fresh Turkish subtitles, not repairing a literal machine translation.

Task:
- Rewrite only Turkish subtitle text for the cue ids in Cues.
- Keep every cue id exactly as given.
- Keep the same number of cues.
- Do not add or remove cues.
- Do not change timestamps.
- Cues with the same group_id share the same timestamp and are displayed together.
- For split sentence groups, translate the full group meaning once and distribute it naturally across the cues.
- Do not repeat the same meaning in both cues of a same-timestamp group.
- If multiple cues share the same timestamp, make them read naturally together.
- Preserve punchline timing and character voice.
- Keep intentional names and mispronunciations, such as A-Aron, Ba-Lakay, Jay-Kwelin, De-Nice.
- Do not translate jokes word by word.
- Keep Turkish natural, short, and subtitle-friendly.
- Prefer one readable line per cue; two lines only if needed.
- Use casual Turkish for banter, not stiff formal Turkish.
- Do not over-explain jokes.
- Do not censor ordinary comedy language when the source is rude.
- Classroom "take a little roll here" means taking attendance: "yoklama almak", not rolling.
- "Did I st-st-stutter?" means "Ke-ke-ke-ke-ke-keledim mi?", not deafness.
- "Some of us need to leave / a few minutes early today" should become one clean idea split across cues, not two complete sentences.
- If an English line is only a sentence fragment, its Turkish cue may also be a natural fragment.

Profile: {profile}

Previous context:
{previous_context}

Next context:
{next_context}

Return JSON object only:
{{
  "items": [
    {{"id": 1, "text": "Natural Turkish subtitle"}}
  ]
}}

Cues:
{json.dumps(batch, ensure_ascii=False, indent=2)}
"""


def _ollama_generate(prompt: str, model: str, timeout: int, temperature: float) -> str:
    body = {
        "model": model,
        "prompt": prompt,
        "stream": False,
        "format": "json",
        "think": False,
        "options": {
            "temperature": temperature,
            "top_p": 0.9,
        },
    }
    request = urllib.request.Request(
        "http://localhost:11434/api/generate",
        data=json.dumps(body).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(request, timeout=timeout) as response:
        payload = json.loads(response.read().decode("utf-8"))
    value = payload.get("response")
    if not isinstance(value, str) or not value.strip():
        raise RuntimeError("Ollama returned an empty response.")
    return value


def _parse_items(value: str, expected_ids: set[int]) -> dict[int, str]:
    payload = _extract_json_payload(value)
    if isinstance(payload, dict):
        payload = payload.get("items", payload)
    if not isinstance(payload, list):
        raise RuntimeError("Ollama response is not a JSON item list.")

    result: dict[int, str] = {}
    for item in payload:
        if not isinstance(item, dict):
            continue
        try:
            cue_id = int(item.get("id"))
        except (TypeError, ValueError):
            continue
        text = item.get("text")
        if cue_id in expected_ids and isinstance(text, str) and text.strip():
            result[cue_id] = clean_known_mojibake(text.strip())
    return result


def _context_for_groups(
    groups: list[list[int]],
    group_index: int,
    source: list[SubtitleCue],
    window: int = 2,
) -> str:
    parts: list[str] = []
    start = max(0, group_index - window)
    end = min(len(groups), group_index + window + 1)
    for idx in range(start, end):
        ids = [source[pos].index for pos in groups[idx]]
        text = " ".join(_flat(source[pos].text) for pos in groups[idx])
        prefix = "CURRENT" if idx == group_index else f"G{idx + 1}"
        parts.append(f"{prefix} ids {ids[0]}-{ids[-1]}: {text}")
    return "\n".join(parts)


def repolish(args: argparse.Namespace) -> int:
    source = read_subtitle(args.source)
    target = read_subtitle(args.input)
    errors = validate_structure(source, target)
    if errors:
        print("[error] structure mismatch before repolish:", errors, file=sys.stderr)
        return 2

    groups = _group_by_timing(source, target)
    changed: dict[int, str] = {}
    kept_batches = 0
    failed_batches = 0
    start_time = time.perf_counter()

    selected_groups: list[tuple[int, list[int]]] = []
    for group_index, positions in enumerate(groups):
        cue_ids = [source[pos].index for pos in positions]
        if args.start_id and cue_ids[-1] < args.start_id:
            continue
        if args.end_id and cue_ids[0] > args.end_id:
            continue
        selected_groups.append((group_index, positions))

    for offset in range(0, len(selected_groups), args.batch_groups):
        batch_groups = selected_groups[offset : offset + args.batch_groups]
        items: list[dict[str, Any]] = []
        expected_ids: set[int] = set()
        context_bits: list[str] = []

        for group_index, positions in batch_groups:
            context_bits.append(_context_for_groups(groups, group_index, source))
            group_ids = [source[pos].index for pos in positions]
            group_source = " ".join(_flat(source[pos].text) for pos in positions)
            for pos in positions:
                cue_id = source[pos].index
                expected_ids.add(cue_id)
                items.append(
                    {
                        "id": cue_id,
                        "group_id": group_index + 1,
                        "group_cue_ids": group_ids,
                        "position_in_group": positions.index(pos) + 1,
                        "group_size": len(positions),
                        "timestamp": f"{source[pos].start} --> {source[pos].end}",
                        "group_source_en": group_source,
                        "source_en": source[pos].text,
                    }
                )

        previous_context = "\n\n".join(context_bits[: max(1, len(context_bits) // 2)])
        next_context = "\n\n".join(context_bits[max(1, len(context_bits) // 2) :])
        prompt = _build_prompt(items, previous_context, next_context, args.profile)

        try:
            response = _ollama_generate(prompt, args.model, args.timeout, args.temperature)
            parsed = _parse_items(response, expected_ids)
        except (urllib.error.URLError, TimeoutError, RuntimeError) as exc:
            failed_batches += 1
            print(f"[warn] batch {offset // args.batch_groups + 1} kept raw: {exc}", file=sys.stderr)
            continue

        accepted = 0
        for cue_id, text in parsed.items():
            if _has_reasoning_leak(text):
                continue
            changed[cue_id] = text
            accepted += 1
        if accepted == 0:
            kept_batches += 1

        done = min(offset + args.batch_groups, len(selected_groups))
        print(f"[progress] groups {done}/{len(selected_groups)} cues_changed={len(changed)}")
        sys.stdout.flush()

    output_cues: list[SubtitleCue] = []
    for cue in target:
        text = changed.get(cue.index, cue.text)
        output_cues.append(replace(cue, text=clean_known_mojibake(text)))

    output_errors = validate_structure(source, output_cues)
    if output_errors:
        print("[error] structure mismatch after repolish:", output_errors, file=sys.stderr)
        return 3

    write_srt(args.output, output_cues)
    mojibake = scan_srt_for_mojibake(args.output)
    seconds = time.perf_counter() - start_time
    report = {
        "source": str(args.source),
        "input": str(args.input),
        "output": str(args.output),
        "model": args.model,
        "profile": args.profile,
        "cue_count": len(output_cues),
        "groups_total": len(groups),
        "groups_selected": len(selected_groups),
        "cues_changed": len(changed),
        "kept_batches": kept_batches,
        "failed_batches": failed_batches,
        "structure_errors": output_errors,
        "mojibake_warnings": mojibake,
        "seconds": round(seconds, 3),
    }
    if args.report:
        Path(args.report).parent.mkdir(parents=True, exist_ok=True)
        Path(args.report).write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Repolish an SRT using source English grouped timing context.")
    parser.add_argument("--source", required=True)
    parser.add_argument("--input", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--report")
    parser.add_argument("--model", default="qwen3:8b")
    parser.add_argument("--profile", default="comedy")
    parser.add_argument("--batch-groups", type=int, default=5)
    parser.add_argument("--timeout", type=int, default=240)
    parser.add_argument("--temperature", type=float, default=0.15)
    parser.add_argument("--start-id", type=int, default=0)
    parser.add_argument("--end-id", type=int, default=0)
    return repolish(parser.parse_args())


if __name__ == "__main__":
    raise SystemExit(main())
