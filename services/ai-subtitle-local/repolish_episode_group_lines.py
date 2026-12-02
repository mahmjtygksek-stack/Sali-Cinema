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


def _has_reasoning_leak(value: str) -> bool:
    return bool(
        re.search(
            r"\b(?:Thinking|I need to|Okay,\s*the user|analysis|reasoning|markdown)\b",
            value,
            flags=re.IGNORECASE,
        )
    )


def _context(groups: list[list[int]], group_index: int, source: list[SubtitleCue], window: int = 2) -> str:
    parts: list[str] = []
    start = max(0, group_index - window)
    end = min(len(groups), group_index + window + 1)
    for idx in range(start, end):
        ids = [source[pos].index for pos in groups[idx]]
        text = " ".join(_flat(source[pos].text) for pos in groups[idx])
        marker = "CURRENT" if idx == group_index else f"G{idx + 1}"
        parts.append(f"{marker} cue {ids[0]}-{ids[-1]}: {text}")
    return "\n".join(parts)


def _build_prompt(groups: list[dict[str, Any]], context: str, profile: str) -> str:
    return f"""/no_think
Do not output reasoning.
Do not output thinking.
Do not output analysis.
Do not explain.
Do not use markdown.
Return JSON only.

You are a senior Turkish subtitle editor for a comedy sketch show.
Translate from English source only. Do not copy previous Turkish machine translations.

For each group:
- source_en is the full subtitle text shown at one timestamp.
- cue_ids are the original cue ids for that same timestamp.
- line_count is exactly how many Turkish lines you must return.
- Return exactly line_count strings in lines.
- Do not duplicate the same meaning across lines.
- If source_en is one sentence split into two cue ids, split the Turkish sentence naturally.
- Keep names and deliberate mispronunciations: A-Aron, Ba-Lakay, Jay-Kwelin, De-Nice.
- Keep comedy timing and casual Turkish.
- Do not translate idioms word by word.

Important examples:
- "we're gonna take a little roll here" means "yoklama alacağız", not rolling.
- "Did I st-st-st-st-st-stutter?" means "Ke-ke-ke-ke-ke-keledim mi?"
- "Some of us need to leave a few minutes early today." means "Bugün bazılarımız birkaç dakika erken çıkmak zorunda."
- "Yearbook photos." means "Yıllık fotoğrafı."

Profile: {profile}

Context:
{context}

Return this JSON object only:
{{
  "items": [
    {{"group_id": 1, "lines": ["Turkish line 1", "Turkish line 2"]}}
  ]
}}

Groups:
{json.dumps(groups, ensure_ascii=False, indent=2)}
"""


def _ollama_generate(prompt: str, model: str, timeout: int, temperature: float) -> str:
    body = {
        "model": model,
        "prompt": prompt,
        "stream": False,
        "format": "json",
        "think": False,
        "options": {"temperature": temperature, "top_p": 0.9},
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


def _parse_groups(value: str, expected: dict[int, int]) -> dict[int, list[str]]:
    payload = _extract_json_payload(value)
    if isinstance(payload, dict):
        payload = payload.get("items", payload)
    if not isinstance(payload, list):
        raise RuntimeError("Ollama response is not a JSON item list.")

    result: dict[int, list[str]] = {}
    for item in payload:
        if not isinstance(item, dict):
            continue
        try:
            group_id = int(item.get("group_id"))
        except (TypeError, ValueError):
            continue
        lines = item.get("lines")
        if group_id not in expected or not isinstance(lines, list):
            continue
        clean_lines: list[str] = []
        for line in lines:
            if isinstance(line, str) and line.strip():
                clean_lines.append(clean_known_mojibake(line.strip()))
        if len(clean_lines) == expected[group_id] and not any(_has_reasoning_leak(line) for line in clean_lines):
            result[group_id] = clean_lines
    return result


def repolish(args: argparse.Namespace) -> int:
    source = read_subtitle(args.source)
    target = read_subtitle(args.input)
    errors = validate_structure(source, target)
    if errors:
        print("[error] structure mismatch before repolish:", errors, file=sys.stderr)
        return 2

    timing_groups = _group_by_timing(source, target)
    selected: list[tuple[int, list[int]]] = []
    for group_index, positions in enumerate(timing_groups):
        cue_ids = [source[pos].index for pos in positions]
        if args.start_id and cue_ids[-1] < args.start_id:
            continue
        if args.end_id and cue_ids[0] > args.end_id:
            continue
        selected.append((group_index, positions))

    changed: dict[int, str] = {}
    failed_batches = 0
    kept_batches = 0
    start_time = time.perf_counter()

    for offset in range(0, len(selected), args.batch_groups):
        batch = selected[offset : offset + args.batch_groups]
        prompt_groups: list[dict[str, Any]] = []
        expected_line_counts: dict[int, int] = {}
        context_bits: list[str] = []

        for group_index, positions in batch:
            group_id = group_index + 1
            cue_ids = [source[pos].index for pos in positions]
            source_en = " ".join(_flat(source[pos].text) for pos in positions)
            context_bits.append(_context(timing_groups, group_index, source))
            expected_line_counts[group_id] = len(positions)
            prompt_groups.append(
                {
                    "group_id": group_id,
                    "cue_ids": cue_ids,
                    "line_count": len(positions),
                    "timestamp": f"{source[positions[0]].start} --> {source[positions[0]].end}",
                    "source_en": source_en,
                    "source_fragments": [source[pos].text for pos in positions],
                }
            )

        prompt = _build_prompt(prompt_groups, "\n\n".join(context_bits), args.profile)
        try:
            response = _ollama_generate(prompt, args.model, args.timeout, args.temperature)
            parsed = _parse_groups(response, expected_line_counts)
        except (urllib.error.URLError, TimeoutError, RuntimeError) as exc:
            failed_batches += 1
            print(f"[warn] batch {offset // args.batch_groups + 1} kept raw: {exc}", file=sys.stderr)
            continue

        accepted = 0
        for group_index, positions in batch:
            group_id = group_index + 1
            lines = parsed.get(group_id)
            if not lines:
                continue
            for pos, line in zip(positions, lines):
                changed[source[pos].index] = line
                accepted += 1
        if accepted == 0:
            kept_batches += 1

        done = min(offset + args.batch_groups, len(selected))
        print(f"[progress] groups {done}/{len(selected)} cues_changed={len(changed)}")
        sys.stdout.flush()

    output_cues = [replace(cue, text=clean_known_mojibake(changed.get(cue.index, cue.text))) for cue in target]
    output_errors = validate_structure(source, output_cues)
    if output_errors:
        print("[error] structure mismatch after repolish:", output_errors, file=sys.stderr)
        return 3

    write_srt(args.output, output_cues)
    mojibake = scan_srt_for_mojibake(args.output)
    report = {
        "source": str(args.source),
        "input": str(args.input),
        "output": str(args.output),
        "model": args.model,
        "profile": args.profile,
        "cue_count": len(output_cues),
        "groups_total": len(timing_groups),
        "groups_selected": len(selected),
        "cues_changed": len(changed),
        "kept_batches": kept_batches,
        "failed_batches": failed_batches,
        "structure_errors": output_errors,
        "mojibake_warnings": mojibake,
        "seconds": round(time.perf_counter() - start_time, 3),
    }
    if args.report:
        Path(args.report).parent.mkdir(parents=True, exist_ok=True)
        Path(args.report).write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Repolish same-timestamp SRT groups with exact line counts.")
    parser.add_argument("--source", required=True)
    parser.add_argument("--input", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--report")
    parser.add_argument("--model", default="qwen3:8b")
    parser.add_argument("--profile", default="comedy")
    parser.add_argument("--batch-groups", type=int, default=5)
    parser.add_argument("--timeout", type=int, default=240)
    parser.add_argument("--temperature", type=float, default=0.1)
    parser.add_argument("--start-id", type=int, default=0)
    parser.add_argument("--end-id", type=int, default=0)
    return repolish(parser.parse_args())


if __name__ == "__main__":
    raise SystemExit(main())
