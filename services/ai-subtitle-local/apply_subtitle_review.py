from __future__ import annotations

import argparse
from dataclasses import replace
from datetime import datetime, timezone
import json
from pathlib import Path
import re
import sys
from typing import Any

from encoding_guard import clean_json_strings, clean_known_mojibake, scan_srt_for_mojibake
from subtitle_io import SubtitleCue, read_subtitle, validate_structure, write_srt


LAB_ROOT = Path(__file__).resolve().parent


def _resolve(path: str | Path) -> Path:
    value = Path(path)
    if value.is_absolute():
        return value
    return LAB_ROOT / value


def _safe_slug(value: str) -> str:
    value = value.strip().lower().replace(" ", "_")
    return re.sub(r"[^a-z0-9_-]+", "_", value).strip("_") or "default"


def _season_episode_dir(title: str, season: int, episode: int) -> Path:
    return LAB_ROOT / "review" / _safe_slug(title) / f"season_{season:02d}" / f"episode_{episode:02d}"


def _library_srt_path(title: str, season: int, episode: int, language: str = "tr") -> Path:
    return (
        LAB_ROOT
        / "library"
        / "subtitles"
        / _safe_slug(title)
        / f"season_{season:02d}"
        / f"episode_{episode:02d}"
        / f"{language}.ai.srt"
    )


def _source_srt_path(title: str, season: int, episode: int) -> Path:
    # Current manifest convention used by Key & Peele and the season runner.
    title_slug = _safe_slug(title)
    candidates = [
        LAB_ROOT
        / "input_subtitles"
        / f"{title_slug}_s{season:02d}"
        / f"{title.replace('_', '.').title().replace(' ', '.')}.S{season:02d}E{episode:02d}.en.srt",
        LAB_ROOT
        / "input_subtitles"
        / f"{title_slug}_s{season:02d}"
        / f"Key.and.Peele.S{season:02d}E{episode:02d}.en.srt",
    ]
    for candidate in candidates:
        if candidate.exists():
            return candidate
    folder = LAB_ROOT / "input_subtitles" / f"{title_slug}_s{season:02d}"
    if folder.exists():
        matches = sorted(folder.glob(f"*S{season:02d}E{episode:02d}*.srt"))
        if matches:
            return matches[0]
    raise FileNotFoundError(f"source subtitle not found for {title} S{season:02d}E{episode:02d}")


def _memory_path(title: str) -> Path:
    return LAB_ROOT / "work" / "memory" / _safe_slug(title) / "correction_memory.json"


def _empty_memory(title: str) -> dict[str, Any]:
    return {
        "version": 1,
        "title": _safe_slug(title),
        "updated_at": None,
        "items": [],
    }


def load_review(path: Path) -> dict[str, Any]:
    payload = json.loads(path.read_text(encoding="utf-8-sig"))
    if not isinstance(payload, dict):
        raise ValueError("review file must be a JSON object")
    items = payload.get("items")
    if not isinstance(items, list):
        raise ValueError("review file must contain an items list")
    return clean_json_strings(payload)


def load_memory(path: Path, title: str) -> dict[str, Any]:
    if not path.exists():
        return _empty_memory(title)
    try:
        payload = json.loads(path.read_text(encoding="utf-8-sig"))
    except Exception:
        return _empty_memory(title)
    if not isinstance(payload, dict):
        return _empty_memory(title)
    memory = _empty_memory(title)
    memory.update(clean_json_strings(payload))
    if not isinstance(memory.get("items"), list):
        memory["items"] = []
    return memory


def save_memory(path: Path, memory: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    memory["updated_at"] = datetime.now(timezone.utc).isoformat()
    path.write_text(json.dumps(clean_json_strings(memory), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def _timestamp(cue: SubtitleCue) -> str:
    return f"{cue.start} --> {cue.end}"


def _approved_texts(item: dict[str, Any]) -> list[dict[str, Any]]:
    texts = item.get("approved_turkish_cues")
    if not texts:
        texts = item.get("suggested_turkish_cues")
    if not isinstance(texts, list):
        return []
    result: list[dict[str, Any]] = []
    for row in texts:
        if not isinstance(row, dict):
            continue
        try:
            cue_id = int(row.get("id"))
        except Exception:
            continue
        text = row.get("text")
        if isinstance(text, str) and text.strip():
            result.append({"id": cue_id, "text": clean_known_mojibake(text.strip())})
    return result


def _review_text_join(item: dict[str, Any], key: str) -> str:
    rows = item.get(key)
    if not isinstance(rows, list):
        return ""
    texts: list[str] = []
    for row in rows:
        if isinstance(row, dict) and isinstance(row.get("text"), str):
            text = clean_known_mojibake(row["text"].strip())
            if text:
                texts.append(text)
    return " / ".join(texts)


def _upsert_memory_item(memory: dict[str, Any], entry: dict[str, Any]) -> None:
    items = memory.setdefault("items", [])
    key = (str(entry.get("original_english_pattern", "")), str(entry.get("bad_turkish_pattern", "")))
    for pos, existing in enumerate(items):
        existing_key = (
            str(existing.get("original_english_pattern", "")),
            str(existing.get("bad_turkish_pattern", "")),
        )
        if existing_key == key:
            items[pos] = entry
            return
    items.append(entry)


def apply_review(
    *,
    review_path: Path,
    srt_path: Path,
    output_path: Path | None = None,
    source_path: Path | None = None,
    memory_path: Path | None = None,
    title: str = "key_and_peele",
    report_path: Path | None = None,
) -> int:
    review = load_review(review_path)
    source_cues = read_subtitle(source_path) if source_path else None
    current_cues = read_subtitle(srt_path)
    by_id = {cue.index: cue for cue in current_cues}
    source_by_id = {cue.index: cue for cue in source_cues} if source_cues else {}

    output = output_path or srt_path
    memory_file = memory_path or _memory_path(title)
    report = report_path or review_path.parent / "applied_corrections_report.json"
    memory = load_memory(memory_file, title)

    approved_items = [item for item in review.get("items", []) if bool(item.get("approved"))]
    applied: list[dict[str, Any]] = []
    skipped: list[dict[str, Any]] = []
    changed_by_id: dict[int, str] = {}

    for item in approved_items:
        review_id = item.get("review_id")
        proposed = _approved_texts(item)
        cue_ids = [int(cue_id) for cue_id in item.get("cue_ids", []) if str(cue_id).isdigit()]
        proposed_ids = [row["id"] for row in proposed]
        if not proposed:
            skipped.append({"review_id": review_id, "reason": "no approved_turkish_cues or suggested_turkish_cues"})
            continue
        if sorted(proposed_ids) != sorted(cue_ids):
            skipped.append({"review_id": review_id, "reason": "approved cue ids do not match review cue_ids"})
            continue
        missing = [cue_id for cue_id in proposed_ids if cue_id not in by_id]
        if missing:
            skipped.append({"review_id": review_id, "reason": f"cue ids not found: {missing}"})
            continue

        for row in proposed:
            changed_by_id[row["id"]] = row["text"]

        approved_joined = " / ".join(row["text"] for row in proposed)
        source_joined = " / ".join(source_by_id[cue_id].text for cue_id in cue_ids if cue_id in source_by_id)
        current_joined = _review_text_join(item, "current_turkish_cues") or str(item.get("current_turkish", ""))
        problem = str(item.get("detected_problem") or item.get("problem", ""))
        memory_entry = {
            "original_english_pattern": clean_known_mojibake(source_joined or str(item.get("original_english", ""))),
            "bad_turkish_pattern": clean_known_mojibake(current_joined),
            "approved_turkish_correction": approved_joined,
            "reason": clean_known_mojibake(problem),
            "category": clean_known_mojibake(str(item.get("category", "manual_review"))),
            "character_style_note": clean_known_mojibake(str(item.get("character_style_note", ""))),
            "cue_ids": cue_ids,
            "review_id": review_id,
        }
        _upsert_memory_item(memory, memory_entry)
        applied.append({"review_id": review_id, "cue_ids": cue_ids, "texts": proposed})

    corrected: list[SubtitleCue] = []
    for cue in current_cues:
        if cue.index in changed_by_id:
            corrected.append(replace(cue, text=changed_by_id[cue.index]))
        else:
            corrected.append(cue)

    if source_cues:
        errors = validate_structure(source_cues, corrected)
    else:
        errors = validate_structure(current_cues, corrected)
    if errors:
        print("[error] corrected SRT failed validation; output not written", file=sys.stderr)
        for error in errors:
            print(f"- {error}", file=sys.stderr)
        return 3

    write_srt(output, corrected)
    mojibake = scan_srt_for_mojibake(output)
    save_memory(memory_file, memory)
    payload = {
        "ok": not errors,
        "review": str(review_path),
        "input_srt": str(srt_path),
        "output_srt": str(output),
        "memory": str(memory_file),
        "approved_review_items": len(approved_items),
        "applied_review_items": len(applied),
        "applied_cues": sorted(changed_by_id),
        "skipped": skipped,
        "structure_errors": errors,
        "mojibake_warnings": mojibake,
        "cue_count": len(corrected),
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }
    report.parent.mkdir(parents=True, exist_ok=True)
    report.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"[ok] applied review items: {len(applied)}")
    print(f"[ok] applied cues: {len(changed_by_id)}")
    print(f"[ok] wrote: {output}")
    print(f"[ok] memory: {memory_file}")
    print(f"[ok] report: {report}")
    print(f"[ok] structure errors: {len(errors)}")
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Apply approved subtitle review corrections safely.")
    parser.add_argument("--review", required=True, help="final_quality_review.json path.")
    parser.add_argument("--srt", required=True, help="Target SRT to patch.")
    parser.add_argument("--output", help="Output SRT path. Defaults to --srt in-place.")
    parser.add_argument("--source", help="Source English SRT for validation and memory context.")
    parser.add_argument("--memory", help="Correction memory path.")
    parser.add_argument("--title", default="key_and_peele", help="Title slug for default memory path.")
    parser.add_argument("--report", help="Applied corrections report path.")
    return parser


def main() -> int:
    args = build_parser().parse_args()
    return apply_review(
        review_path=_resolve(args.review),
        srt_path=_resolve(args.srt),
        output_path=_resolve(args.output) if args.output else None,
        source_path=_resolve(args.source) if args.source else None,
        memory_path=_resolve(args.memory) if args.memory else None,
        title=args.title,
        report_path=_resolve(args.report) if args.report else None,
    )


if __name__ == "__main__":
    raise SystemExit(main())
