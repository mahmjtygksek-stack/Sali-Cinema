from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
import re
import shutil
import sys
import time
import textwrap
import urllib.error
import urllib.request
from typing import Any, Callable, Iterable

from encoding_guard import clean_known_mojibake, scan_srt_for_mojibake
from quality_style import load_style_bible, style_prompt_block
from subtitle_io import SubtitleCue, clone_with_text, read_subtitle, validate_structure, write_srt


LAB_ROOT = Path(__file__).resolve().parent
DEFAULT_OLLAMA_URL = "http://localhost:11434/api/generate"
AUDIT_PROMPT_VERSION = "2026-07-10-v3"

MODEL_EXPLANATION_RE = re.compile(
    r"(?:<think>|</think>|\bthinking\b|\bi need to\b|\bokay,? the user\b|"
    r"\bhere(?:'s| is) (?:the|my) (?:translation|analysis)\b|\bas an ai\b)",
    re.IGNORECASE,
)
ENGLISH_LEFTOVER_RE = re.compile(
    r"\b(?:roger that|copy that|ten-hut|stand by|all right|okay|nah|nope|"
    r"i need to|the user|thinking)\b",
    re.IGNORECASE,
)
COMEDY_SIGNAL_RE = re.compile(
    r"(?:\?|!|\b(?:joke|funny|laugh|slap-ass|come on|man|dude|hell|damn|shit|"
    r"black|white|republican|race|crazy|wild)\b)",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class AuditConfig:
    overall_threshold: int = 85
    meaning_threshold: int = 90
    comedy_threshold: int = 75
    max_passes: int = 2
    # qwen3:8b is much more reliable with small, schema-constrained batches.
    judge_batch_size: int = 2
    rewrite_batch_size: int = 1
    meaningful_gain: int = 3
    request_timeout: int = 300
    max_response_retries: int = 2


def _resolve(path: str | Path) -> Path:
    value = Path(path)
    return value if value.is_absolute() else LAB_ROOT / value


def _read_json(path: Path, default: Any) -> Any:
    if not path.exists():
        return default
    try:
        return json.loads(path.read_text(encoding="utf-8-sig"))
    except Exception:
        return default


def _write_json(path: Path, payload: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(path.suffix + ".tmp")
    temp.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    temp.replace(path)


def _clean_text(value: Any) -> str:
    text = clean_known_mojibake(str(value or "")).replace("\r\n", "\n").replace("\r", "\n").strip()
    if any(token in text for token in ("Ãƒ", "Ã„", "Ã…", "Ã¢â‚¬", "Ã‚")):
        try:
            text = text.encode("latin1").decode("utf-8")
        except Exception:
            pass
    return clean_known_mojibake(text).strip()


def _flat(value: Any) -> str:
    return re.sub(r"\s+", " ", _clean_text(value)).strip()


def _slug(value: str) -> str:
    return re.sub(r"_+", "_", re.sub(r"[^a-z0-9_-]+", "_", value.lower())).strip("_")


def _chunks(rows: list[Any], size: int) -> Iterable[list[Any]]:
    for position in range(0, len(rows), max(1, size)):
        yield rows[position : position + max(1, size)]


def _hash_payload(payload: Any) -> str:
    encoded = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def _score(value: Any, default: int = 0) -> int:
    try:
        return max(0, min(100, int(round(float(value)))))
    except Exception:
        return default


def _boolean(value: Any) -> bool:
    if isinstance(value, bool):
        return value
    return str(value or "").strip().lower() in {"1", "true", "yes", "y"}


def _semantic_items(path: Path) -> list[dict[str, Any]]:
    payload = _read_json(path, {})
    items = payload.get("items") if isinstance(payload, dict) else payload
    if not isinstance(items, list):
        raise ValueError(f"semantic units not found: {path}")
    result: list[dict[str, Any]] = []
    for item in items:
        if not isinstance(item, dict):
            continue
        try:
            unit_id = int(item.get("unit_id") or item.get("semantic_unit_id"))
            cue_ids = [int(value) for value in item.get("cue_ids", [])]
        except Exception:
            continue
        if not cue_ids:
            continue
        result.append(
            {
                "unit_id": unit_id,
                "cue_ids": cue_ids,
                "timestamps": item.get("timestamps", []),
                "original_english_cues": [_clean_text(value) for value in item.get("original_english_cues", [])],
                "joined_english": _clean_text(item.get("joined_english") or item.get("joined_source")),
                "reason": _clean_text(item.get("reason")),
                "kind": _clean_text(item.get("kind")),
                "recommended_turkish_split_strategy": _clean_text(
                    item.get("recommended_turkish_split_strategy")
                ),
            }
        )
    if not result:
        raise ValueError(f"semantic units are empty: {path}")
    return result



def _validate_semantic_coverage(units: list[dict[str, Any]], cue_ids: list[int]) -> None:
    flattened = [int(cue_id) for unit in units for cue_id in unit.get("cue_ids", [])]
    counts: dict[int, int] = {}
    for cue_id in flattened:
        counts[cue_id] = counts.get(cue_id, 0) + 1
    expected = set(cue_ids)
    actual = set(flattened)
    missing = sorted(expected - actual)
    unknown = sorted(actual - expected)
    duplicates = sorted(cue_id for cue_id, count in counts.items() if count > 1)
    if missing or unknown or duplicates:
        raise RuntimeError(
            "semantic unit coverage is invalid: "
            f"missing={missing[:20]}, unknown={unknown[:20]}, duplicates={duplicates[:20]}"
        )


def _memory_items(path: Path) -> list[dict[str, Any]]:
    payload = _read_json(path, {})
    rows = payload.get("items") if isinstance(payload, dict) else []
    if not isinstance(rows, list):
        return []
    clean: list[dict[str, Any]] = []
    for row in rows:
        if not isinstance(row, dict):
            continue
        clean.append(
            {
                "original_english_pattern": _clean_text(
                    row.get("original_english_pattern") or row.get("source")
                ),
                "bad_turkish_pattern": _clean_text(row.get("bad_turkish_pattern") or row.get("bad_pattern")),
                "approved_turkish_correction": _clean_text(
                    row.get("approved_turkish_correction") or row.get("preferred_tr")
                ),
                "category": _clean_text(row.get("category")),
                "reason": _clean_text(row.get("reason")),
                "character_style_note": _clean_text(row.get("character_style_note")),
            }
        )
    return clean


def _relevant_memory(source: str, rows: list[dict[str, Any]], limit: int = 8) -> list[dict[str, Any]]:
    source_words = {word.lower() for word in re.findall(r"[A-Za-z][A-Za-z'-]{2,}", source)}
    ranked: list[tuple[int, dict[str, Any]]] = []
    for row in rows:
        pattern = row.get("original_english_pattern", "")
        words = {word.lower() for word in re.findall(r"[A-Za-z][A-Za-z'-]{2,}", pattern)}
        overlap = len(source_words.intersection(words))
        if overlap:
            ranked.append((overlap, row))
    ranked.sort(key=lambda item: -item[0])
    return [row for _, row in ranked[:limit]]


def _unit_context(
    unit: dict[str, Any],
    *,
    position: int,
    units: list[dict[str, Any]],
    source_by_id: dict[int, SubtitleCue],
    current_by_id: dict[int, SubtitleCue],
    memory: list[dict[str, Any]],
) -> dict[str, Any]:
    cue_ids = unit["cue_ids"]
    current_rows = [
        {
            "id": cue_id,
            "timestamp": f"{current_by_id[cue_id].start} --> {current_by_id[cue_id].end}",
            "source_en": source_by_id[cue_id].text,
            "current_tr": current_by_id[cue_id].text,
        }
        for cue_id in cue_ids
    ]

    def nearby_row(other: dict[str, Any]) -> dict[str, Any]:
        ids = other["cue_ids"]
        return {
            "unit_id": other["unit_id"],
            "cue_ids": ids,
            "source_en": " / ".join(source_by_id[value].text for value in ids),
            "current_tr": " / ".join(current_by_id[value].text for value in ids),
        }

    previous = [nearby_row(value) for value in units[max(0, position - 2) : position]]
    following = [nearby_row(value) for value in units[position + 1 : position + 3]]
    joined_source = unit.get("joined_english") or " / ".join(row["source_en"] for row in current_rows)
    return {
        "unit_id": unit["unit_id"],
        "cue_ids": cue_ids,
        "kind": unit.get("kind", ""),
        "stitch_reason": unit.get("reason", ""),
        "split_strategy": unit.get("recommended_turkish_split_strategy", ""),
        "is_comedy_signal": bool(COMEDY_SIGNAL_RE.search(joined_source)),
        "joined_source_en": joined_source,
        "cues": current_rows,
        "previous_context": previous,
        "next_context": following,
        "correction_memory": _relevant_memory(joined_source, memory),
    }


class AuditModelResponseError(RuntimeError):
    """Raised when Ollama repeatedly returns output that does not match the requested schema."""


JUDGE_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "items": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "unit_id": {"type": "integer"},
                    "meaning_score": {"type": "integer", "minimum": 0, "maximum": 100},
                    "natural_turkish_score": {"type": "integer", "minimum": 0, "maximum": 100},
                    "comedy_score": {"type": "integer", "minimum": 0, "maximum": 100},
                    "context_score": {"type": "integer", "minimum": 0, "maximum": 100},
                    "split_score": {"type": "integer", "minimum": 0, "maximum": 100},
                    "overall_score": {"type": "integer", "minimum": 0, "maximum": 100},
                    "is_comedy_unit": {"type": "boolean"},
                    "contradiction": {"type": "boolean"},
                    "missing_meaning": {"type": "boolean"},
                    "invented_meaning": {"type": "boolean"},
                    "wrong_subject_object": {"type": "boolean"},
                    "wrong_question_statement": {"type": "boolean"},
                    "sarcasm_lost": {"type": "boolean"},
                    "punchline_lost": {"type": "boolean"},
                    "idiom_error": {"type": "boolean"},
                    "slang_filler_error": {"type": "boolean"},
                    "fragmented_turkish": {"type": "boolean"},
                    "back_translation_drift": {"type": "boolean"},
                    "issue_types": {"type": "array", "items": {"type": "string"}},
                    "short_reason": {"type": "string"},
                },
                "required": [
                    "unit_id", "meaning_score", "natural_turkish_score", "comedy_score",
                    "context_score", "split_score", "overall_score", "is_comedy_unit",
                    "contradiction", "missing_meaning", "invented_meaning",
                    "wrong_subject_object", "wrong_question_statement", "sarcasm_lost",
                    "punchline_lost", "idiom_error", "slang_filler_error",
                    "fragmented_turkish", "back_translation_drift", "issue_types",
                    "short_reason"
                ],
            },
        }
    },
    "required": ["items"],
}

CANDIDATE_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "items": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "unit_id": {"type": "integer"},
                    "candidates": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "candidate_id": {"type": "string"},
                                "items": {
                                    "type": "array",
                                    "items": {
                                        "type": "object",
                                        "properties": {
                                            "id": {"type": "integer"},
                                            "text": {"type": "string"},
                                        },
                                        "required": ["id", "text"],
                                    },
                                },
                            },
                            "required": ["candidate_id", "items"],
                        },
                    },
                },
                "required": ["unit_id", "candidates"],
            },
        }
    },
    "required": ["items"],
}

ARBITER_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "items": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "unit_id": {"type": "integer"},
                    "selected": {"type": "string", "enum": ["current", "c1", "c2", "c3"]},
                    "short_reason": {"type": "string"},
                },
                "required": ["unit_id", "selected", "short_reason"],
            },
        }
    },
    "required": ["items"],
}


def _judge_schema(expected_ids: set[int]) -> dict[str, Any]:
    """Build a request-specific schema so Ollama cannot invent another unit id."""
    ids = sorted(int(value) for value in expected_ids)
    row_schema = json.loads(json.dumps(JUDGE_SCHEMA["properties"]["items"]["items"]))
    if len(ids) == 1:
        row_schema["properties"]["unit_id"] = {"type": "integer", "const": ids[0]}
    else:
        row_schema["properties"]["unit_id"] = {"type": "integer", "enum": ids}
    row_schema["additionalProperties"] = False
    return {
        "type": "object",
        "properties": {
            "items": {
                "type": "array",
                "items": row_schema,
                "minItems": len(ids),
                "maxItems": len(ids),
            }
        },
        "required": ["items"],
        "additionalProperties": False,
    }


def _candidate_schema(expected: dict[int, list[int]]) -> dict[str, Any]:
    ids = sorted(int(value) for value in expected)
    row_schema = json.loads(json.dumps(CANDIDATE_SCHEMA["properties"]["items"]["items"]))
    row_schema["properties"]["unit_id"] = (
        {"type": "integer", "const": ids[0]} if len(ids) == 1
        else {"type": "integer", "enum": ids}
    )
    row_schema["properties"]["candidates"]["minItems"] = 3
    row_schema["properties"]["candidates"]["maxItems"] = 3
    row_schema["additionalProperties"] = False
    return {
        "type": "object",
        "properties": {"items": {"type": "array", "items": row_schema,
                                  "minItems": len(ids), "maxItems": len(ids)}},
        "required": ["items"],
        "additionalProperties": False,
    }


def _arbiter_schema(expected_ids: set[int]) -> dict[str, Any]:
    ids = sorted(int(value) for value in expected_ids)
    row_schema = json.loads(json.dumps(ARBITER_SCHEMA["properties"]["items"]["items"]))
    row_schema["properties"]["unit_id"] = (
        {"type": "integer", "const": ids[0]} if len(ids) == 1
        else {"type": "integer", "enum": ids}
    )
    row_schema["additionalProperties"] = False
    return {
        "type": "object",
        "properties": {"items": {"type": "array", "items": row_schema,
                                  "minItems": len(ids), "maxItems": len(ids)}},
        "required": ["items"],
        "additionalProperties": False,
    }


def _payload_rows(payload: Any) -> list[Any]:
    """Accept common model wrappers without weakening semantic validation."""
    if isinstance(payload, dict):
        for key in ("items", "judgements", "judgments", "results", "result", "data"):
            value = payload.get(key)
            if isinstance(value, list):
                return value
            if isinstance(value, dict):
                return [value]
        if "unit_id" in payload or "scores" in payload:
            return [payload]
        # Some small models key rows by unit id: {"8": {...}}.
        mapped = []
        for key, value in payload.items():
            if isinstance(value, dict) and str(key).lstrip("-").isdigit():
                row = dict(value)
                row.setdefault("unit_id", int(key))
                mapped.append(row)
        if mapped:
            return mapped
    if isinstance(payload, list):
        return payload
    return []


def _json_candidates(value: str) -> list[Any]:
    """Decode every valid JSON object/array in a response, preferring the full response first."""
    cleaned = value.strip().replace("```json", "").replace("```", "").strip()
    candidates: list[Any] = []
    try:
        candidates.append(json.loads(cleaned))
    except Exception:
        pass
    decoder = json.JSONDecoder()
    for position, char in enumerate(cleaned):
        if char not in "{[":
            continue
        try:
            parsed, _ = decoder.raw_decode(cleaned[position:])
        except Exception:
            continue
        if not any(parsed == existing for existing in candidates):
            candidates.append(parsed)
    return candidates


def _ollama_raw_response(
    prompt: str,
    *,
    model: str,
    ollama_url: str,
    timeout: int,
    schema: dict[str, Any],
    temperature: float,
) -> str:
    body = {
        "model": model,
        "prompt": prompt,
        "stream": False,
        "format": schema,
        "think": False,
        "options": {
            "temperature": temperature,
            "top_p": 0.9,
            "num_ctx": 8192,
        },
    }

    def request_once(payload: dict[str, Any]) -> str:
        request = urllib.request.Request(
            ollama_url,
            data=json.dumps(payload).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(request, timeout=timeout) as response:
            outer = json.loads(response.read().decode("utf-8"))
        text = str(outer.get("response") or "")
        if not text.strip():
            raise AuditModelResponseError("Ollama returned an empty response")
        return text

    try:
        return request_once(body)
    except urllib.error.HTTPError as exc:
        # Older Ollama builds may not accept a JSON schema in `format`.
        detail = exc.read().decode("utf-8", errors="replace")
        if exc.code not in {400, 422}:
            raise RuntimeError(f"Ollama HTTP error {exc.code}: {detail}") from exc
        fallback = dict(body)
        fallback["format"] = "json"
        try:
            return request_once(fallback)
        except Exception as fallback_exc:
            raise RuntimeError(
                f"Ollama rejected structured output and JSON fallback failed: {detail}"
            ) from fallback_exc
    except urllib.error.URLError as exc:
        raise RuntimeError(
            "Ollama is not reachable. Start Ollama and make sure the configured model is installed."
        ) from exc


def _cache_call(
    *,
    cache_path: Path,
    fingerprint_payload: Any,
    prompt: str,
    model: str,
    ollama_url: str,
    resume: bool,
    validator: Callable[[Any], bool],
    schema: dict[str, Any],
    stage: str,
    timeout: int = 300,
    max_retries: int = 2,
    temperature: float = 0.05,
) -> tuple[Any, bool]:
    fingerprint = _hash_payload(
        {
            "prompt_version": AUDIT_PROMPT_VERSION,
            "stage": stage,
            "model": model,
            "payload": fingerprint_payload,
            "prompt_sha256": hashlib.sha256(prompt.encode("utf-8")).hexdigest(),
        }
    )
    if resume and cache_path.exists():
        cached = _read_json(cache_path, {})
        cached_response = cached.get("response") if isinstance(cached, dict) else None
        if (
            isinstance(cached, dict)
            and cached.get("fingerprint") == fingerprint
            and cached_response is not None
            and validator(cached_response)
        ):
            print(f"[audit] cache hit: {cache_path.name}")
            return cached_response, True
        if isinstance(cached, dict) and cached.get("fingerprint") == fingerprint:
            print(f"[audit] invalid cache ignored: {cache_path.name}")

    print(f"[audit] cache miss: {cache_path.name}")
    errors: list[str] = []
    raw_response = ""
    for attempt in range(1, max(0, max_retries) + 2):
        retry_suffix = ""
        if attempt > 1:
            retry_suffix = (
                "\n\nCRITICAL RETRY: Your previous output did not match the required JSON schema. "
                "Return only the requested JSON object. Do not repeat the input data."
            )
        try:
            raw_response = _ollama_raw_response(
                prompt + retry_suffix,
                model=model,
                ollama_url=ollama_url,
                timeout=timeout,
                schema=schema,
                temperature=temperature,
            )
            parsed = next((item for item in _json_candidates(raw_response) if validator(item)), None)
            if parsed is None:
                raise AuditModelResponseError("response JSON did not satisfy the stage validator")
            _write_json(
                cache_path,
                {
                    "fingerprint": fingerprint,
                    "prompt_version": AUDIT_PROMPT_VERSION,
                    "stage": stage,
                    "model": model,
                    "created_at": datetime.now(timezone.utc).isoformat(),
                    "attempt": attempt,
                    "response": parsed,
                    "raw_response": raw_response,
                },
            )
            return parsed, False
        except Exception as exc:
            errors.append(f"attempt {attempt}: {exc}")
            print(f"[audit] {stage} response retry {attempt}: {exc}", file=sys.stderr)

    _write_json(
        cache_path,
        {
            "fingerprint": fingerprint,
            "prompt_version": AUDIT_PROMPT_VERSION,
            "stage": stage,
            "model": model,
            "created_at": datetime.now(timezone.utc).isoformat(),
            "valid": False,
            "errors": errors,
            "raw_response": raw_response,
        },
    )
    raise AuditModelResponseError(f"{stage} failed after retries: {'; '.join(errors)}")

def _judge_prompt(contexts: list[dict[str, Any]], style_block: str) -> str:
    expected_ids = [int(row["unit_id"]) for row in contexts]
    template_items = []
    for unit_id in expected_ids:
        template_items.append(
            {
                "unit_id": unit_id,
                "meaning_score": 0,
                "natural_turkish_score": 0,
                "comedy_score": 0,
                "context_score": 0,
                "split_score": 0,
                "overall_score": 0,
                "is_comedy_unit": False,
                "contradiction": False,
                "missing_meaning": False,
                "invented_meaning": False,
                "wrong_subject_object": False,
                "wrong_question_statement": False,
                "sarcasm_lost": False,
                "punchline_lost": False,
                "idiom_error": False,
                "slang_filler_error": False,
                "fragmented_turkish": False,
                "back_translation_drift": False,
                "issue_types": [],
                "short_reason": "brief audit reason",
            }
        )
    template = json.dumps({"items": template_items}, ensure_ascii=False, separators=(",", ":"))
    return f"""/no_think
Do not output reasoning or analysis prose.
Do not use markdown.
Return one JSON object only.

You are an independent bilingual semantic judge for professional Turkish comedy subtitles.
You did not create these translations. Judge them strictly and independently.

Compare each full English semantic unit with its Turkish cue split and surrounding dialogue.
Evaluate exact meaning, omissions, inventions, subject/object, question vs statement, sarcasm,
joke/punchline, idioms, slang/fillers, natural spoken Turkish, character tone, and cue split integrity.
A fluent Turkish line that changes the English meaning must receive a low meaning score.

MANDATORY OUTPUT CONTRACT:
- Return exactly {len(expected_ids)} item(s).
- The unit_id values must be exactly: {expected_ids}
- Do not renumber units from 1.
- Keep every required field.
- Scores are integers from 0 to 100.
- Do not suggest fixes in this step.

Use this exact JSON shape, preserving the shown unit IDs:
{template}

Style bible:
{style_block[:5000]}

Units:
{json.dumps(contexts, ensure_ascii=False, indent=2)[:26000]}
"""


def _parse_judgements(payload: Any, expected_ids: set[int]) -> dict[int, dict[str, Any]]:
    rows = _payload_rows(payload)
    if not rows:
        return {}

    expected_order = sorted(int(value) for value in expected_ids)
    dict_rows = [dict(row) for row in rows if isinstance(row, dict)]
    if not dict_rows:
        return {}

    # With a one-unit request, a wrong/missing model-supplied ID is harmless: the
    # request itself identifies the only possible semantic unit.
    if len(expected_order) == 1 and len(dict_rows) == 1:
        dict_rows[0]["unit_id"] = expected_order[0]
    elif len(dict_rows) == len(expected_order):
        seen: set[int] = set()
        invalid = False
        for row in dict_rows:
            try:
                uid = int(row.get("unit_id"))
            except Exception:
                invalid = True
                break
            if uid not in expected_ids or uid in seen:
                invalid = True
                break
            seen.add(uid)
        if invalid:
            # Batch output order is constrained to input order by the prompt.
            for uid, row in zip(expected_order, dict_rows):
                row["unit_id"] = uid

    result: dict[int, dict[str, Any]] = {}
    for row in dict_rows:
        try:
            unit_id = int(row.get("unit_id"))
        except Exception:
            continue
        if unit_id not in expected_ids:
            continue

        nested_scores = row.get("scores") if isinstance(row.get("scores"), dict) else {}
        def field(name: str, *aliases: str, default: Any = None) -> Any:
            for key in (name, *aliases):
                if key in row:
                    return row.get(key)
                if key in nested_scores:
                    return nested_scores.get(key)
            return default

        meaning = _score(field("meaning_score", "meaning", default=0))
        natural = _score(field("natural_turkish_score", "natural_score", "natural_turkish", default=0))
        comedy = _score(field("comedy_score", "humor_score", "humour_score", default=100), 100)
        context = _score(field("context_score", "context", default=0))
        split = _score(field("split_score", "cue_split_score", "readability_score", default=0))
        overall_raw = field("overall_score", "overall", "score", default=None)
        if overall_raw is None:
            overall = round((meaning * 0.42) + (natural * 0.20) + (comedy * 0.12) + (context * 0.16) + (split * 0.10))
        else:
            overall = _score(overall_raw)

        issue_types = field("issue_types", "issues", "issue_type", default=[])
        if isinstance(issue_types, str):
            issue_types = [value.strip() for value in re.split(r"[,;|]", issue_types) if value.strip()]
        if not isinstance(issue_types, list):
            issue_types = []

        result[unit_id] = {
            "unit_id": unit_id,
            "meaning_score": meaning,
            "natural_turkish_score": natural,
            "comedy_score": comedy,
            "context_score": context,
            "split_score": split,
            "overall_score": overall,
            "is_comedy_unit": _boolean(field("is_comedy_unit", "is_comedy", default=False)),
            "contradiction": _boolean(field("contradiction", default=False)),
            "missing_meaning": _boolean(field("missing_meaning", "omission", default=False)),
            "invented_meaning": _boolean(field("invented_meaning", "addition", default=False)),
            "wrong_subject_object": _boolean(field("wrong_subject_object", default=False)),
            "wrong_question_statement": _boolean(field("wrong_question_statement", default=False)),
            "sarcasm_lost": _boolean(field("sarcasm_lost", default=False)),
            "punchline_lost": _boolean(field("punchline_lost", "joke_lost", default=False)),
            "idiom_error": _boolean(field("idiom_error", default=False)),
            "slang_filler_error": _boolean(field("slang_filler_error", "filler_error", default=False)),
            "fragmented_turkish": _boolean(field("fragmented_turkish", "bad_split", default=False)),
            "back_translation_drift": _boolean(field("back_translation_drift", "meaning_drift", default=False)),
            "issue_types": [_clean_text(value) for value in issue_types if _clean_text(value)],
            "short_reason": _clean_text(field("short_reason", "reason", "explanation", default="")),
        }
    return result


def _is_flagged(judge: dict[str, Any], config: AuditConfig) -> tuple[bool, list[str]]:
    reasons: list[str] = []
    if judge["overall_score"] < config.overall_threshold:
        reasons.append("overall_below_threshold")
    if judge["meaning_score"] < config.meaning_threshold:
        reasons.append("meaning_below_threshold")
    if judge["is_comedy_unit"] and judge["comedy_score"] < config.comedy_threshold:
        reasons.append("comedy_below_threshold")
    for key in (
        "contradiction",
        "missing_meaning",
        "invented_meaning",
        "wrong_subject_object",
        "wrong_question_statement",
        "back_translation_drift",
        "fragmented_turkish",
        "slang_filler_error",
        "punchline_lost",
    ):
        if judge.get(key):
            reasons.append(key)
    return bool(reasons), reasons


def _candidate_prompt(contexts: list[dict[str, Any]], judgements: dict[int, dict[str, Any]], style_block: str) -> str:
    rows = []
    for context in contexts:
        row = dict(context)
        row["judge_findings"] = judgements.get(int(context["unit_id"]), {})
        rows.append(row)
    return f"""/no_think
Do not output reasoning or analysis prose.
Do not use markdown.
Return JSON only.

You are a senior Turkish subtitle adapter for comedy dialogue.
For every flagged semantic unit, create exactly three genuinely different Turkish correction candidates.
Work on the complete semantic unit, then split it back across the exact existing cue IDs.

Priorities in order:
1. preserve exact English meaning
2. natural spoken Turkish
3. preserve comedy, sarcasm, setup and punchline
4. preserve character voice
5. subtitle readability
6. exact cue IDs and split count

Never change timestamps or cue IDs. Never leave a cue empty. Never put explanations in subtitle text.
Each candidate must include every cue ID exactly once and use at most two lines per cue.

Return exactly:
{{"items":[{{"unit_id":1,"candidates":[
  {{"candidate_id":"c1","items":[{{"id":1,"text":"Turkish"}}]}},
  {{"candidate_id":"c2","items":[{{"id":1,"text":"Turkish"}}]}},
  {{"candidate_id":"c3","items":[{{"id":1,"text":"Turkish"}}]}}
]}}]}}

Style bible:
{style_block[:5000]}

Flagged units:
{json.dumps(rows, ensure_ascii=False, indent=2)[:28000]}
"""


def _safe_candidate_rows(rows: Any, expected_ids: list[int]) -> list[dict[str, Any]] | None:
    if not isinstance(rows, list):
        return None
    result: list[dict[str, Any]] = []
    for row in rows:
        if not isinstance(row, dict):
            return None
        try:
            cue_id = int(row.get("id"))
        except Exception:
            return None
        text = _clean_text(row.get("text"))
        if not text:
            return None
        flat_text = re.sub(r"\s+", " ", text.replace("\n", " ")).strip()
        lines = textwrap.wrap(
            flat_text,
            width=44,
            break_long_words=False,
            break_on_hyphens=False,
        )
        if not lines:
            return None
        if len(lines) > 2 or any(len(line) > 62 for line in lines):
            return None
        text = "\n".join(lines)
        if MODEL_EXPLANATION_RE.search(text) or ENGLISH_LEFTOVER_RE.search(text):
            return None
        result.append({"id": cue_id, "text": text})
    if sorted(row["id"] for row in result) != sorted(expected_ids) or len(result) != len(expected_ids):
        return None
    return sorted(result, key=lambda row: expected_ids.index(row["id"]))


def _parse_candidates(payload: Any, expected: dict[int, list[int]]) -> dict[int, list[dict[str, Any]]]:
    rows = _payload_rows(payload)
    if not rows:
        return {}
    dict_rows = [dict(row) for row in rows if isinstance(row, dict)]
    expected_order = sorted(expected)
    if len(expected_order) == 1 and len(dict_rows) == 1:
        dict_rows[0]["unit_id"] = expected_order[0]
    elif len(dict_rows) == len(expected_order):
        for uid, row in zip(expected_order, dict_rows):
            try:
                current = int(row.get("unit_id"))
            except Exception:
                current = -1
            if current not in expected:
                row["unit_id"] = uid
    rows = dict_rows
    result: dict[int, list[dict[str, Any]]] = {}
    for row in rows:
        if not isinstance(row, dict):
            continue
        try:
            unit_id = int(row.get("unit_id"))
        except Exception:
            continue
        if unit_id not in expected:
            continue
        candidates = row.get("candidates")
        if not isinstance(candidates, list):
            continue
        valid: list[dict[str, Any]] = []
        for number, candidate in enumerate(candidates[:3], start=1):
            if not isinstance(candidate, dict):
                continue
            candidate_rows = _safe_candidate_rows(candidate.get("items"), expected[unit_id])
            if candidate_rows:
                valid.append(
                    {
                        # Normalise IDs so the arbiter can always select c1/c2/c3.
                        "candidate_id": f"c{number}",
                        "items": candidate_rows,
                    }
                )
        if len(valid) == 3:
            result[unit_id] = valid
    return result


def _arbiter_prompt(
    contexts: list[dict[str, Any]],
    candidates: dict[int, list[dict[str, Any]]],
    style_block: str,
) -> str:
    rows = []
    for context in contexts:
        rows.append(
            {
                **context,
                "options": [
                    {"candidate_id": "current", "items": [
                        {"id": cue["id"], "text": cue["current_tr"]} for cue in context["cues"]
                    ]},
                    *candidates.get(int(context["unit_id"]), []),
                ],
            }
        )
    return f"""/no_think
Do not output analysis prose.
Do not use markdown.
Return JSON only.

You are an independent bilingual subtitle arbiter. You did not generate the options.
Compare current, c1, c2, and c3 against the English semantic unit, surrounding dialogue,
character voice, comedy timing, style bible, and correction memory.
Select the genuinely best option. You may select current when none is clearly better.

Return exactly:
{{"items":[{{"unit_id":1,"selected":"current|c1|c2|c3","short_reason":"brief internal reason"}}]}}

Never rewrite text. Only select an existing candidate ID.

Style bible:
{style_block[:5000]}

Units and options:
{json.dumps(rows, ensure_ascii=False, indent=2)[:30000]}
"""


def _parse_arbiter(payload: Any, expected_ids: set[int]) -> dict[int, dict[str, str]]:
    rows = _payload_rows(payload)
    if not rows:
        return {}
    dict_rows = [dict(row) for row in rows if isinstance(row, dict)]
    expected_order = sorted(expected_ids)
    if len(expected_order) == 1 and len(dict_rows) == 1:
        dict_rows[0]["unit_id"] = expected_order[0]
    elif len(dict_rows) == len(expected_order):
        for uid, row in zip(expected_order, dict_rows):
            try:
                current = int(row.get("unit_id"))
            except Exception:
                current = -1
            if current not in expected_ids:
                row["unit_id"] = uid
    rows = dict_rows
    result: dict[int, dict[str, str]] = {}
    for row in rows:
        if not isinstance(row, dict):
            continue
        try:
            unit_id = int(row.get("unit_id"))
        except Exception:
            continue
        selected = str(row.get("selected") or "").lower().strip()
        if unit_id in expected_ids and selected in {"current", "c1", "c2", "c3"}:
            result[unit_id] = {
                "selected": selected,
                "short_reason": _clean_text(row.get("short_reason")),
            }
    return result



def _run_judge_requests(
    contexts: list[dict[str, Any]],
    *,
    style_block: str,
    cache_dir: Path,
    cache_prefix: str,
    model: str,
    ollama_url: str,
    resume: bool,
    config: AuditConfig,
) -> tuple[dict[int, dict[str, Any]], int, int, list[dict[str, Any]]]:
    """Judge batches, then automatically retry missing units one-by-one."""
    results: dict[int, dict[str, Any]] = {}
    cache_hits = 0
    cache_misses = 0
    failures: list[dict[str, Any]] = []
    for batch_no, batch in enumerate(_chunks(contexts, config.judge_batch_size), start=1):
        expected = {int(row["unit_id"]) for row in batch}
        try:
            payload, hit = _cache_call(
                cache_path=cache_dir / f"{cache_prefix}_batch_{batch_no:04d}.json",
                fingerprint_payload=batch,
                prompt=_judge_prompt(batch, style_block),
                model=model,
                ollama_url=ollama_url,
                resume=resume,
                validator=lambda value, ids=expected: bool(_parse_judgements(value, ids)),
                schema=_judge_schema(expected),
                stage=cache_prefix,
                timeout=config.request_timeout,
                max_retries=config.max_response_retries,
                temperature=0.0,
            )
            cache_hits += int(hit)
            cache_misses += int(not hit)
            results.update(_parse_judgements(payload, expected))
        except Exception as exc:
            cache_misses += 1
            failures.append({"stage": cache_prefix, "batch": batch_no, "error": str(exc)})

        missing = [row for row in batch if int(row["unit_id"]) not in results]
        # A one-item batch has already received all configured retries. Repeating
        # the identical request under another cache name only wastes model time.
        if len(batch) == 1:
            missing = []
        for context in missing:
            unit_id = int(context["unit_id"])
            try:
                payload, hit = _cache_call(
                    cache_path=cache_dir / f"{cache_prefix}_unit_{unit_id:06d}.json",
                    fingerprint_payload=context,
                    prompt=_judge_prompt([context], style_block),
                    model=model,
                    ollama_url=ollama_url,
                    resume=resume,
                    validator=lambda value, uid=unit_id: uid in _parse_judgements(value, {uid}),
                    schema=_judge_schema({unit_id}),
                    stage=f"{cache_prefix}_unit",
                    timeout=config.request_timeout,
                    max_retries=config.max_response_retries,
                    temperature=0.0,
                )
                cache_hits += int(hit)
                cache_misses += int(not hit)
                results.update(_parse_judgements(payload, {unit_id}))
            except Exception as exc:
                cache_misses += 1
                failures.append({"stage": cache_prefix, "unit_id": unit_id, "error": str(exc)})
        print(f"[audit] {cache_prefix}: {len(results)}/{len(contexts)}")
    return results, cache_hits, cache_misses, failures


def _run_candidate_requests(
    contexts: list[dict[str, Any]],
    *,
    judgements: dict[int, dict[str, Any]],
    style_block: str,
    cache_dir: Path,
    cache_prefix: str,
    model: str,
    ollama_url: str,
    resume: bool,
    config: AuditConfig,
) -> tuple[dict[int, list[dict[str, Any]]], int, int, list[dict[str, Any]]]:
    results: dict[int, list[dict[str, Any]]] = {}
    cache_hits = 0
    cache_misses = 0
    failures: list[dict[str, Any]] = []
    for batch_no, batch in enumerate(_chunks(contexts, config.rewrite_batch_size), start=1):
        expected = {int(row["unit_id"]): list(row["cue_ids"]) for row in batch}
        try:
            payload, hit = _cache_call(
                cache_path=cache_dir / f"{cache_prefix}_batch_{batch_no:04d}.json",
                fingerprint_payload={
                    "contexts": batch,
                    "judge": {uid: judgements.get(uid, {}) for uid in expected},
                },
                prompt=_candidate_prompt(batch, judgements, style_block),
                model=model,
                ollama_url=ollama_url,
                resume=resume,
                validator=lambda value, exp=expected: bool(_parse_candidates(value, exp)),
                schema=_candidate_schema(expected),
                stage=cache_prefix,
                timeout=config.request_timeout,
                max_retries=config.max_response_retries,
                temperature=0.22,
            )
            cache_hits += int(hit)
            cache_misses += int(not hit)
            results.update(_parse_candidates(payload, expected))
        except Exception as exc:
            cache_misses += 1
            failures.append({"stage": cache_prefix, "batch": batch_no, "error": str(exc)})

        missing = [row for row in batch if int(row["unit_id"]) not in results]
        if len(batch) == 1:
            missing = []
        for context in missing:
            unit_id = int(context["unit_id"])
            unit_expected = {unit_id: list(context["cue_ids"])}
            try:
                payload, hit = _cache_call(
                    cache_path=cache_dir / f"{cache_prefix}_unit_{unit_id:06d}.json",
                    fingerprint_payload={"context": context, "judge": judgements.get(unit_id, {})},
                    prompt=_candidate_prompt([context], judgements, style_block),
                    model=model,
                    ollama_url=ollama_url,
                    resume=resume,
                    validator=lambda value, exp=unit_expected, uid=unit_id: uid in _parse_candidates(value, exp),
                    schema=_candidate_schema(unit_expected),
                    stage=f"{cache_prefix}_unit",
                    timeout=config.request_timeout,
                    max_retries=config.max_response_retries,
                    temperature=0.22,
                )
                cache_hits += int(hit)
                cache_misses += int(not hit)
                results.update(_parse_candidates(payload, unit_expected))
            except Exception as exc:
                cache_misses += 1
                failures.append({"stage": cache_prefix, "unit_id": unit_id, "error": str(exc)})
        print(f"[audit] {cache_prefix}: {len(results)}/{len(contexts)}")
    return results, cache_hits, cache_misses, failures


def _run_arbiter_requests(
    contexts: list[dict[str, Any]],
    *,
    candidates: dict[int, list[dict[str, Any]]],
    style_block: str,
    cache_dir: Path,
    cache_prefix: str,
    model: str,
    ollama_url: str,
    resume: bool,
    config: AuditConfig,
) -> tuple[dict[int, dict[str, str]], int, int, list[dict[str, Any]]]:
    results: dict[int, dict[str, str]] = {}
    cache_hits = 0
    cache_misses = 0
    failures: list[dict[str, Any]] = []
    for batch_no, batch in enumerate(_chunks(contexts, config.rewrite_batch_size), start=1):
        expected = {int(row["unit_id"]) for row in batch}
        batch_candidates = {uid: candidates[uid] for uid in expected if uid in candidates}
        try:
            payload, hit = _cache_call(
                cache_path=cache_dir / f"{cache_prefix}_batch_{batch_no:04d}.json",
                fingerprint_payload={"contexts": batch, "candidates": batch_candidates},
                prompt=_arbiter_prompt(batch, batch_candidates, style_block),
                model=model,
                ollama_url=ollama_url,
                resume=resume,
                validator=lambda value, ids=expected: bool(_parse_arbiter(value, ids)),
                schema=_arbiter_schema(expected),
                stage=cache_prefix,
                timeout=config.request_timeout,
                max_retries=config.max_response_retries,
                temperature=0.0,
            )
            cache_hits += int(hit)
            cache_misses += int(not hit)
            results.update(_parse_arbiter(payload, expected))
        except Exception as exc:
            cache_misses += 1
            failures.append({"stage": cache_prefix, "batch": batch_no, "error": str(exc)})

        missing = [row for row in batch if int(row["unit_id"]) not in results]
        if len(batch) == 1:
            missing = []
        for context in missing:
            unit_id = int(context["unit_id"])
            try:
                payload, hit = _cache_call(
                    cache_path=cache_dir / f"{cache_prefix}_unit_{unit_id:06d}.json",
                    fingerprint_payload={"context": context, "candidates": candidates.get(unit_id, [])},
                    prompt=_arbiter_prompt([context], candidates, style_block),
                    model=model,
                    ollama_url=ollama_url,
                    resume=resume,
                    validator=lambda value, uid=unit_id: uid in _parse_arbiter(value, {uid}),
                    schema=_arbiter_schema({unit_id}),
                    stage=f"{cache_prefix}_unit",
                    timeout=config.request_timeout,
                    max_retries=config.max_response_retries,
                    temperature=0.0,
                )
                cache_hits += int(hit)
                cache_misses += int(not hit)
                results.update(_parse_arbiter(payload, {unit_id}))
            except Exception as exc:
                cache_misses += 1
                failures.append({"stage": cache_prefix, "unit_id": unit_id, "error": str(exc)})
        print(f"[audit] {cache_prefix}: {len(results)}/{len(contexts)}")
    return results, cache_hits, cache_misses, failures


def _context_with_translation(context: dict[str, Any], rows: list[dict[str, Any]]) -> dict[str, Any]:
    row_by_id = {int(row["id"]): row["text"] for row in rows}
    updated = dict(context)
    updated["cues"] = [
        {**cue, "current_tr": row_by_id.get(int(cue["id"]), cue["current_tr"])} for cue in context["cues"]
    ]
    return updated


def _candidate_for_selection(
    unit_id: int,
    selected: str,
    candidates: dict[int, list[dict[str, Any]]],
) -> list[dict[str, Any]] | None:
    for candidate in candidates.get(unit_id, []):
        if candidate["candidate_id"].lower() == selected:
            return candidate["items"]
    return None


def _proven_improvement(
    before: dict[str, Any],
    after: dict[str, Any],
    *,
    config: AuditConfig,
) -> tuple[bool, str]:
    if after["meaning_score"] <= before["meaning_score"]:
        return False, "meaning_score_did_not_improve"
    if after["overall_score"] < before["overall_score"] + config.meaningful_gain:
        return False, "overall_gain_not_meaningful"
    if after["natural_turkish_score"] < before["natural_turkish_score"] - 2:
        return False, "natural_turkish_regressed"
    if before.get("is_comedy_unit") and after["comedy_score"] < before["comedy_score"] - 2:
        return False, "comedy_regressed"
    if after["context_score"] < before["context_score"] - 2:
        return False, "context_regressed"
    if after["split_score"] < before["split_score"] - 2:
        return False, "split_regressed"
    if any(after.get(key) for key in ("contradiction", "invented_meaning", "wrong_subject_object")):
        return False, "critical_semantic_issue_remains"
    return True, "verified_improvement"


def _validate_final(source: list[SubtitleCue], before: list[SubtitleCue], final: list[SubtitleCue], path: Path) -> dict[str, Any]:
    structure_errors = validate_structure(source, final)
    ids = [cue.index for cue in final]
    expected_ids = [cue.index for cue in source]
    duplicate_ids = sorted({value for value in ids if ids.count(value) > 1})
    missing_ids = [value for value in expected_ids if value not in set(ids)]
    empty_blocks = [cue.index for cue in final if not cue.text.strip()]
    broken_order = ids != expected_ids
    explanations = [cue.index for cue in final if MODEL_EXPLANATION_RE.search(cue.text)]
    english_before = [cue.index for cue in before if ENGLISH_LEFTOVER_RE.search(cue.text)]
    english_after = [cue.index for cue in final if ENGLISH_LEFTOVER_RE.search(cue.text)]
    too_long = [
        cue.index
        for cue in final
        if len([line for line in cue.text.splitlines() if line.strip()]) > 2
        or any(len(line.strip()) > 62 for line in cue.text.splitlines() if line.strip())
    ]
    mojibake = scan_srt_for_mojibake(path) if path.exists() else []
    timestamps_unchanged = all(
        left.start == right.start and left.end == right.end and left.settings == right.settings
        for left, right in zip(source, final)
    ) and len(source) == len(final)
    ok = (
        len(final) == len(source)
        and not structure_errors
        and not empty_blocks
        and not missing_ids
        and not duplicate_ids
        and not broken_order
        and timestamps_unchanged
        and not explanations
        and len(english_after) <= len(english_before)
        and not mojibake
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
        "timestamps_unchanged": timestamps_unchanged,
        "model_explanations": explanations,
        "english_leftovers_before": english_before,
        "english_leftovers_after": english_after,
        "too_long_lines": too_long,
        "mojibake_warnings": mojibake,
    }


def _score_average(items: Iterable[dict[str, Any]]) -> dict[str, float]:
    rows = list(items)
    keys = (
        "meaning_score",
        "natural_turkish_score",
        "comedy_score",
        "context_score",
        "split_score",
        "overall_score",
    )
    if not rows:
        return {key: 0.0 for key in keys}
    return {key: round(sum(float(row.get(key, 0)) for row in rows) / len(rows), 2) for key in keys}


def _update_memory(
    path: Path,
    *,
    title: str,
    applied: list[dict[str, Any]],
) -> int:
    payload = _read_json(path, {"version": 1, "title": title, "items": []})
    if not isinstance(payload, dict):
        payload = {"version": 1, "title": title, "items": []}
    rows = payload.get("items")
    if not isinstance(rows, list):
        rows = []
    updated = 0
    for item in applied:
        source_key = _flat(item["source_en"]).casefold()
        existing = next(
            (
                row
                for row in rows
                if isinstance(row, dict)
                and _flat(row.get("original_english_pattern") or row.get("source")).casefold() == source_key
            ),
            None,
        )
        memory_row = {
            "original_english_pattern": item["source_en"],
            "bad_turkish_pattern": item["before_tr"],
            "approved_turkish_correction": item["after_tr"],
            "approved_turkish_cues": item["after_rows"],
            "reason": item["apply_reason"],
            "category": "autonomous_semantic_audit",
            "character_style_note": "Key & Peele comedy: faithful meaning, natural spoken Turkish, preserve setup/punchline.",
            "cue_ids": item["cue_ids"],
            "before_scores": item["before_scores"],
            "after_scores": item["after_scores"],
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }
        if existing is None:
            rows.append(memory_row)
        else:
            existing.update(memory_row)
        updated += 1
    payload["items"] = rows
    payload["updated_at"] = datetime.now(timezone.utc).isoformat()
    _write_json(path, payload)
    return updated


def _markdown(report: dict[str, Any]) -> str:
    summary = report["summary"]
    scores = report["scores"]
    lines = [
        "# Autonomous Semantic Audit",
        "",
        f"- Total semantic units checked: {summary['total_semantic_units_checked']}",
        f"- Automatically flagged: {summary['flagged_units']}",
        f"- Safely corrected: {summary['corrected_units']}",
        f"- Unchanged: {summary['unchanged_units']}",
        f"- Unresolved: {summary['unresolved_units']}",
        f"- Independence mode: {summary['independence_mode']}",
        f"- Judge model: {summary['judge_model']}",
        f"- Candidate model: {summary['candidate_model']}",
        f"- Arbiter model: {summary['arbiter_model']}",
        "",
        "## Average Scores",
        "",
        f"- Before: {json.dumps(scores['before'], ensure_ascii=False)}",
        f"- After: {json.dumps(scores['after'], ensure_ascii=False)}",
        "",
        "## Corrected Units",
        "",
    ]
    for item in report.get("corrected", []):
        lines.extend(
            [
                f"### Unit {item['unit_id']} - cues {', '.join(str(value) for value in item['cue_ids'])}",
                "",
                f"- English: {item['source_en']}",
                f"- Before: {item['before_tr']}",
                f"- After: {item['after_tr']}",
                f"- Selected: {item['selected_candidate']}",
                f"- Reason: {item['apply_reason']}",
                f"- Scores: {item['before_scores']['overall_score']} -> {item['after_scores']['overall_score']} overall; "
                f"{item['before_scores']['meaning_score']} -> {item['after_scores']['meaning_score']} meaning",
                "",
            ]
        )
    if report.get("unresolved"):
        lines.extend(["## Unresolved Units", ""])
        for item in report["unresolved"]:
            lines.append(
                f"- Unit {item['unit_id']} cues {item['cue_ids']}: {item.get('reason', 'uncertain')}"
            )
    lines.extend(
        [
            "",
            "## Final Validation",
            "",
            "```json",
            json.dumps(report["final_validation"], ensure_ascii=False, indent=2),
            "```",
            "",
        ]
    )
    return "\n".join(lines)


def run_autonomous_audit(
    *,
    title: str,
    season: int,
    episode: int,
    source_path: str | Path,
    srt_path: str | Path,
    profile: str,
    apply: bool,
    config: AuditConfig,
    candidate_model: str = "qwen3:8b",
    judge_model: str | None = None,
    arbiter_model: str | None = None,
    ollama_url: str = DEFAULT_OLLAMA_URL,
    resume: bool = False,
) -> dict[str, Any]:
    started = time.perf_counter()
    title_slug = _slug(title)
    judge_model = judge_model or candidate_model
    arbiter_model = arbiter_model or judge_model
    independence_mode = (
        "separate_models"
        if len({candidate_model, judge_model, arbiter_model}) > 1
        else "role_isolated_same_model"
    )

    source_file = _resolve(source_path)
    final_file = _resolve(srt_path)
    season_dir = f"season_{season:02d}"
    episode_dir = f"episode_{episode:02d}"
    context_dir = LAB_ROOT / "work" / "context" / title_slug / season_dir / episode_dir
    memory_path = LAB_ROOT / "work" / "memory" / title_slug / "correction_memory.json"
    semantic_path = context_dir / "semantic_units.json"
    audit_cache = LAB_ROOT / "work" / "autonomous_audit" / title_slug / season_dir / episode_dir
    report_json = LAB_ROOT / "output" / "audit" / f"{title_slug}_s{season:02d}e{episode:02d}.autonomous_audit.json"
    report_md = report_json.with_suffix(".md")
    audit_cache.mkdir(parents=True, exist_ok=True)

    source_cues = read_subtitle(source_file)
    initial_cues = read_subtitle(final_file)
    initial_errors = validate_structure(source_cues, initial_cues)
    if initial_errors:
        raise RuntimeError(f"final SRT structure is already invalid: {initial_errors}")
    units = _semantic_items(semantic_path)
    _validate_semantic_coverage(units, [cue.index for cue in source_cues])
    source_by_id = {cue.index: cue for cue in source_cues}
    working_by_id = {cue.index: cue for cue in initial_cues}
    memory = _memory_items(memory_path)
    style = load_style_bible(profile, title_slug)
    style_block = style_prompt_block(style)

    contexts = [
        _unit_context(
            unit,
            position=position,
            units=units,
            source_by_id=source_by_id,
            current_by_id=working_by_id,
            memory=memory,
        )
        for position, unit in enumerate(units)
    ]
    contexts_by_id = {int(row["unit_id"]): row for row in contexts}

    print(f"[audit] semantic units: {len(contexts)}")
    baseline, cache_hits, cache_misses, model_failures = _run_judge_requests(
        contexts,
        style_block=style_block,
        cache_dir=audit_cache,
        cache_prefix="baseline_judge",
        model=judge_model,
        ollama_url=ollama_url,
        resume=resume,
        config=config,
    )
    # Keep an immutable copy. The working score map is updated only after a proven fix.
    original_baseline = json.loads(json.dumps(baseline, ensure_ascii=False))
    _write_json(
        audit_cache / "progress.json",
        {
            "stage": "baseline_complete",
            "checked": len(baseline),
            "total": len(contexts),
            "cache_hits": cache_hits,
            "cache_misses": cache_misses,
            "model_failures": model_failures,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        },
    )

    flagged: dict[int, list[str]] = {}
    unresolved: list[dict[str, Any]] = []
    for context in contexts:
        unit_id = int(context["unit_id"])
        judge = baseline.get(unit_id)
        if judge is None:
            unresolved.append({"unit_id": unit_id, "cue_ids": context["cue_ids"], "reason": "judge_missing"})
            continue
        is_flagged, reasons = _is_flagged(judge, config)
        if is_flagged:
            flagged[unit_id] = reasons
    print(f"[audit] flagged units: {len(flagged)}")

    corrected: list[dict[str, Any]] = []
    settled_ids: set[int] = set()
    candidate_history: dict[int, list[dict[str, Any]]] = {}

    for pass_no in range(1, config.max_passes + 1):
        pending_ids = [unit_id for unit_id in flagged if unit_id not in settled_ids]
        if not pending_ids:
            break
        print(f"[audit] correction pass {pass_no}: {len(pending_ids)} units")
        pending_contexts = [contexts_by_id[value] for value in pending_ids]
        pass_candidates, hits, misses, failures = _run_candidate_requests(
            pending_contexts,
            judgements=baseline,
            style_block=style_block,
            cache_dir=audit_cache,
            cache_prefix=f"pass_{pass_no}_candidates",
            model=candidate_model,
            ollama_url=ollama_url,
            resume=resume,
            config=config,
        )
        cache_hits += hits
        cache_misses += misses
        model_failures.extend(failures)
        candidate_history.update(pass_candidates)

        candidate_ids = [value for value in pending_ids if value in pass_candidates]
        candidate_context_list = [contexts_by_id[value] for value in candidate_ids]
        arbiter_results, hits, misses, failures = _run_arbiter_requests(
            candidate_context_list,
            candidates=pass_candidates,
            style_block=style_block,
            cache_dir=audit_cache,
            cache_prefix=f"pass_{pass_no}_arbiter",
            model=arbiter_model,
            ollama_url=ollama_url,
            resume=resume,
            config=config,
        )
        cache_hits += hits
        cache_misses += misses
        model_failures.extend(failures)

        selected_rows: dict[int, list[dict[str, Any]]] = {}
        candidate_contexts: list[dict[str, Any]] = []
        for unit_id in candidate_ids:
            decision = arbiter_results.get(unit_id)
            if not decision:
                continue
            selected = decision["selected"]
            if selected == "current":
                settled_ids.add(unit_id)
                unresolved.append(
                    {
                        "unit_id": unit_id,
                        "cue_ids": contexts_by_id[unit_id]["cue_ids"],
                        "reason": "arbiter_kept_current",
                        "arbiter_reason": decision.get("short_reason", ""),
                    }
                )
                continue
            rows = _candidate_for_selection(unit_id, selected, pass_candidates)
            if not rows:
                continue
            selected_rows[unit_id] = rows
            candidate_contexts.append(_context_with_translation(contexts_by_id[unit_id], rows))

        verified, hits, misses, failures = _run_judge_requests(
            candidate_contexts,
            style_block=style_block,
            cache_dir=audit_cache,
            cache_prefix=f"pass_{pass_no}_verify",
            model=judge_model,
            ollama_url=ollama_url,
            resume=resume,
            config=config,
        )
        cache_hits += hits
        cache_misses += misses
        model_failures.extend(failures)

        for unit_id, rows in selected_rows.items():
            before_scores = baseline[unit_id]
            after_scores = verified.get(unit_id)
            if not after_scores:
                if pass_no == config.max_passes:
                    unresolved.append(
                        {"unit_id": unit_id, "cue_ids": contexts_by_id[unit_id]["cue_ids"], "reason": "verification_missing"}
                    )
                    settled_ids.add(unit_id)
                continue
            accepted, reason = _proven_improvement(before_scores, after_scores, config=config)
            if not accepted:
                if pass_no == config.max_passes:
                    unresolved.append(
                        {
                            "unit_id": unit_id,
                            "cue_ids": contexts_by_id[unit_id]["cue_ids"],
                            "reason": reason,
                            "before_scores": before_scores,
                            "after_scores": after_scores,
                        }
                    )
                    settled_ids.add(unit_id)
                continue
            context = contexts_by_id[unit_id]
            before_tr = " / ".join(working_by_id[value].text for value in context["cue_ids"])
            for row in rows:
                cue_id = int(row["id"])
                working_by_id[cue_id] = clone_with_text(working_by_id[cue_id], row["text"])
            after_tr = " / ".join(working_by_id[value].text for value in context["cue_ids"])
            selected = arbiter_results.get(unit_id, {}).get("selected", "")
            corrected.append(
                {
                    "unit_id": unit_id,
                    "cue_ids": context["cue_ids"],
                    "source_en": context["joined_source_en"],
                    "before_tr": before_tr,
                    "after_tr": after_tr,
                    "after_rows": rows,
                    "flag_reasons": flagged[unit_id],
                    "selected_candidate": selected,
                    "arbiter_reason": arbiter_results.get(unit_id, {}).get("short_reason", ""),
                    "apply_reason": reason,
                    "before_scores": before_scores,
                    "after_scores": after_scores,
                    "pass": pass_no,
                }
            )
            settled_ids.add(unit_id)
            baseline[unit_id] = after_scores

        for unit_id in pending_ids:
            if unit_id not in pass_candidates and pass_no == config.max_passes:
                unresolved.append(
                    {"unit_id": unit_id, "cue_ids": contexts_by_id[unit_id]["cue_ids"], "reason": "candidate_generation_failed"}
                )
                settled_ids.add(unit_id)

        _write_json(
            audit_cache / "progress.json",
            {
                "stage": f"correction_pass_{pass_no}_complete",
                "checked": len(original_baseline),
                "total": len(contexts),
                "flagged": len(flagged),
                "corrected": len(corrected),
                "settled": len(settled_ids),
                "cache_hits": cache_hits,
                "cache_misses": cache_misses,
                "model_failures": model_failures,
                "updated_at": datetime.now(timezone.utc).isoformat(),
            },
        )

    final_cues = [working_by_id[cue.index] for cue in initial_cues]
    validation_probe = audit_cache / "final_validation_probe.srt"
    write_srt(validation_probe, final_cues)
    validation = _validate_final(source_cues, initial_cues, final_cues, validation_probe)

    # Keep one final unresolved record per semantic unit.
    unresolved_by_id: dict[int, dict[str, Any]] = {}
    for row in unresolved:
        try:
            unresolved_by_id[int(row["unit_id"])] = row
        except Exception:
            continue
    unresolved = [unresolved_by_id[key] for key in sorted(unresolved_by_id)]

    backup_path: Path | None = None
    memory_updates = 0
    applied_to_srt = False
    baseline_complete = len(original_baseline) == len(contexts)
    if apply and corrected and not baseline_complete:
        print(
            "[audit] apply skipped: baseline audit is incomplete; rerun with --resume.",
            file=sys.stderr,
        )
    if apply and corrected and baseline_complete:
        if not validation["ok"]:
            raise RuntimeError(f"autonomous audit refused to write invalid SRT: {validation}")
        stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        backup_path = final_file.with_name(f"{final_file.stem}.autonomous-backup.{stamp}{final_file.suffix}")
        shutil.copy2(final_file, backup_path)
        temp_output = final_file.with_suffix(final_file.suffix + ".autonomous.tmp")
        write_srt(temp_output, final_cues)
        temp_validation = _validate_final(source_cues, initial_cues, read_subtitle(temp_output), temp_output)
        if not temp_validation["ok"]:
            temp_output.unlink(missing_ok=True)
            raise RuntimeError(f"temporary autonomous output failed validation: {temp_validation}")
        temp_output.replace(final_file)
        validation = _validate_final(source_cues, initial_cues, read_subtitle(final_file), final_file)
        if not validation["ok"]:
            shutil.copy2(backup_path, final_file)
            raise RuntimeError("final validation failed after write; backup restored")
        memory_updates = _update_memory(memory_path, title=title_slug, applied=corrected)
        applied_to_srt = True

    after_scores = dict(baseline)
    before_score_rows: list[dict[str, Any]] = []
    after_score_rows: list[dict[str, Any]] = []
    corrected_by_id = {row["unit_id"]: row for row in corrected}
    for context in contexts:
        unit_id = int(context["unit_id"])
        if unit_id in corrected_by_id:
            before_score_rows.append(corrected_by_id[unit_id]["before_scores"])
            after_score_rows.append(corrected_by_id[unit_id]["after_scores"])
        elif unit_id in original_baseline:
            before_score_rows.append(original_baseline[unit_id])
            after_score_rows.append(after_scores.get(unit_id, original_baseline[unit_id]))

    fully_checked = baseline_complete
    report_status = "ok" if validation["ok"] and fully_checked else ("partial" if validation["ok"] else "blocked")
    report = {
        "status": report_status,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "summary": {
            "title": title_slug,
            "season": season,
            "episode": episode,
            "total_semantic_units": len(contexts),
            "total_semantic_units_checked": len(original_baseline),
            "flagged_units": len(flagged),
            "corrected_units": len(corrected),
            "unchanged_units": len(contexts) - len(corrected),
            "unresolved_units": len({int(row["unit_id"]) for row in unresolved}),
            "apply_requested": apply,
            "applied_to_srt": applied_to_srt,
            "overall_threshold": config.overall_threshold,
            "meaning_threshold": config.meaning_threshold,
            "comedy_threshold": config.comedy_threshold,
            "max_passes": config.max_passes,
            "independence_mode": independence_mode,
            "judge_model": judge_model,
            "candidate_model": candidate_model,
            "arbiter_model": arbiter_model,
            "cache_hits": cache_hits,
            "cache_misses": cache_misses,
            "judge_batch_size": config.judge_batch_size,
            "rewrite_batch_size": config.rewrite_batch_size,
            "request_timeout": config.request_timeout,
            "prompt_version": AUDIT_PROMPT_VERSION,
            "model_failure_events": len(model_failures),
            "memory_updates": memory_updates,
            "seconds": round(time.perf_counter() - started, 3),
        },
        "scores": {
            "before": _score_average(before_score_rows),
            "after": _score_average(after_score_rows),
        },
        "corrected": corrected,
        "unresolved": unresolved,
        "flagged": [
            {
                "unit_id": unit_id,
                "cue_ids": contexts_by_id[unit_id]["cue_ids"],
                "reasons": reasons,
                "scores": original_baseline.get(unit_id, {}),
            }
            for unit_id, reasons in flagged.items()
        ],
        "model_failures": model_failures,
        "final_validation": validation,
        "backup_path": str(backup_path) if backup_path else None,
        "srt_path": str(final_file),
        "source_path": str(source_file),
        "semantic_units_path": str(semantic_path),
        "correction_memory_path": str(memory_path),
        "audit_cache_dir": str(audit_cache),
    }
    _write_json(report_json, report)
    report_md.parent.mkdir(parents=True, exist_ok=True)
    report_md.write_text(_markdown(report), encoding="utf-8")
    print(f"[audit] report: {report_json}")
    print(f"[audit] corrected: {len(corrected)}")
    print(f"[audit] unresolved: {report['summary']['unresolved_units']}")
    print(f"[audit] final valid: {validation['ok']}")
    return report

