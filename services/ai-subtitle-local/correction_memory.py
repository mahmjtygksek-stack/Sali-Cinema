from __future__ import annotations

from dataclasses import dataclass
import json
from pathlib import Path
import re
from typing import Any

from encoding_guard import clean_json_strings, clean_known_mojibake
from subtitle_io import SubtitleCue, clone_with_text


CORRECTIONS_DIR = Path(__file__).resolve().parent / "corrections"


@dataclass(frozen=True)
class CorrectionFix:
    cue_id: int
    scope: str
    kind: str
    trigger: str
    before: str
    after: str


@dataclass(frozen=True)
class CorrectionDebug:
    cue_id: int
    matched: bool
    reason: str
    source_en: str
    approved_fix: str


def empty_memory() -> dict[str, Any]:
    return {"version": 1, "exact_source": [], "bad_patterns": [], "phrases": []}


def memory_path_for(scope: str, value: str | None = None) -> Path:
    scope = scope.strip().lower()
    if scope == "global":
        return CORRECTIONS_DIR / "global.json"
    if scope == "profile":
        if not value:
            raise ValueError("profile memory requires a profile name")
        return CORRECTIONS_DIR / "profile" / f"{_safe_name(value)}.json"
    if scope == "title":
        if not value:
            raise ValueError("title memory requires a title name")
        return CORRECTIONS_DIR / "title" / f"{_safe_name(value)}.json"
    raise ValueError(f"unsupported correction memory scope: {scope}")


def ensure_correction_files(profile: str | None = None, title: str | None = None) -> None:
    for directory in (CORRECTIONS_DIR, CORRECTIONS_DIR / "profile", CORRECTIONS_DIR / "title"):
        directory.mkdir(parents=True, exist_ok=True)
    for path in (memory_path_for("global"),):
        _ensure_file(path)
    if profile:
        _ensure_file(memory_path_for("profile", profile))
    if title:
        _ensure_file(memory_path_for("title", title))


def load_memory_file(path: Path) -> dict[str, Any]:
    if not path.exists():
        return empty_memory()
    try:
        payload = json.loads(path.read_text(encoding="utf-8-sig"))
    except Exception:
        return empty_memory()
    if not isinstance(payload, dict):
        return empty_memory()
    memory = empty_memory()
    memory.update(clean_json_strings(payload))
    for key in ("exact_source", "bad_patterns", "phrases"):
        if not isinstance(memory.get(key), list):
            memory[key] = []
    return memory


def save_memory_file(path: Path, memory: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    clean = empty_memory()
    clean.update(clean_json_strings(memory))
    path.write_text(json.dumps(clean, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def load_correction_stack(profile: str | None = None, title: str | None = None) -> list[tuple[str, Path, dict[str, Any]]]:
    ensure_correction_files(profile=profile, title=title)
    stack: list[tuple[str, Path, dict[str, Any]]] = []
    if title:
        path = memory_path_for("title", title)
        stack.append(("title", path, load_memory_file(path)))
    if profile:
        path = memory_path_for("profile", profile)
        stack.append(("profile", path, load_memory_file(path)))
    path = memory_path_for("global")
    stack.append(("global", path, load_memory_file(path)))
    return stack


def apply_correction_memory(
    source_cues: list[SubtitleCue],
    turkish_cues: list[SubtitleCue],
    profile: str | None = None,
    title: str | None = None,
    collect_debug: bool = False,
) -> tuple[list[SubtitleCue], list[CorrectionFix]] | tuple[list[SubtitleCue], list[CorrectionFix], list[CorrectionDebug]]:
    stack = load_correction_stack(profile=profile, title=title)
    corrected: list[SubtitleCue] = []
    fixes: list[CorrectionFix] = []
    debug: list[CorrectionDebug] = []
    debug_targets = _debug_targets(stack)

    for source_cue, current_cue in zip(source_cues, turkish_cues):
        current_text = clean_known_mojibake(current_cue.text)
        replacement: tuple[str, str, str, str] | None = None
        target = _debug_target_for_cue(debug_targets, source_cue)

        source_norm = _norm(source_cue.text)
        for scope, _path, memory in stack:
            replacement = _match_exact_source(source_norm, memory, scope)
            if replacement:
                break

        if not replacement:
            for scope, _path, memory in stack:
                replacement = _match_exact_source_by_cue_id(source_cue.index, memory, scope)
                if replacement:
                    break

        if not replacement:
            current_norm = _norm(current_text)
            for scope, _path, memory in stack:
                replacement = _match_bad_pattern(current_norm, memory, scope)
                if replacement:
                    break

        if replacement:
            scope, kind, trigger, preferred = replacement
            preferred = clean_known_mojibake(preferred.strip())
            if preferred and preferred != current_text.strip():
                before = current_text
                current_text = preferred
                fixes.append(
                    CorrectionFix(
                        cue_id=current_cue.index,
                        scope=scope,
                        kind=kind,
                        trigger=trigger,
                        before=before,
                        after=current_text,
                    )
                )
        corrected.append(clone_with_text(current_cue, current_text))

        if collect_debug and target:
            approved = clean_known_mojibake(str(target.get("approved_fix", "")).strip())
            matched = bool(approved and _norm(current_text) == _norm(approved))
            if replacement and matched:
                reason = "applied" if fixes and fixes[-1].cue_id == current_cue.index else "already_correct"
            elif replacement:
                reason = "matched_but_text_differs"
            elif _norm(str(target.get("source_en", ""))) == source_norm:
                reason = "source_matched_but_not_applied"
            else:
                reason = "source_mismatch"
            debug.append(
                CorrectionDebug(
                    cue_id=current_cue.index,
                    matched=matched,
                    reason=reason,
                    source_en=source_cue.text,
                    approved_fix=approved,
                )
            )

    if len(turkish_cues) > len(corrected):
        corrected.extend(turkish_cues[len(corrected) :])
    if collect_debug:
        return corrected, fixes, debug
    return corrected, fixes


def upsert_exact_source(
    path: Path,
    source: str,
    preferred_tr: str,
    profile: str | None = None,
    note: str = "",
    cue_id: int | None = None,
) -> bool:
    source = clean_known_mojibake(source.strip())
    preferred_tr = clean_known_mojibake(preferred_tr.strip())
    if not source or not preferred_tr:
        return False

    memory = load_memory_file(path)
    entries = memory.setdefault("exact_source", [])
    normalized = _norm(source)
    payload = {"source": source, "preferred_tr": preferred_tr}
    if cue_id is not None:
        payload["cue_id"] = str(cue_id)
    if profile:
        payload["profile"] = profile
    if note:
        payload["note"] = note

    changed = _upsert(entries, "source", normalized, payload)
    if changed or _memory_file_differs(path, memory):
        save_memory_file(path, memory)
    return changed


def upsert_bad_pattern(path: Path, bad_pattern: str, preferred_tr: str, reason: str = "", cue_id: int | None = None) -> bool:
    bad_pattern = clean_known_mojibake(bad_pattern.strip())
    preferred_tr = clean_known_mojibake(preferred_tr.strip())
    if not bad_pattern or not preferred_tr:
        return False

    memory = load_memory_file(path)
    entries = memory.setdefault("bad_patterns", [])
    normalized = _norm(bad_pattern)
    payload = {"bad_pattern": bad_pattern, "preferred_tr": preferred_tr}
    if cue_id is not None:
        payload["cue_id"] = str(cue_id)
    if reason:
        payload["reason"] = reason

    changed = _upsert(entries, "bad_pattern", normalized, payload)
    if changed or _memory_file_differs(path, memory):
        save_memory_file(path, memory)
    return changed


def _ensure_file(path: Path) -> None:
    if path.exists():
        return
    save_memory_file(path, empty_memory())


def _memory_file_differs(path: Path, memory: dict[str, Any]) -> bool:
    if not path.exists():
        return True
    clean = empty_memory()
    clean.update(clean_json_strings(memory))
    expected = json.dumps(clean, ensure_ascii=False, indent=2) + "\n"
    try:
        current = path.read_text(encoding="utf-8-sig")
    except Exception:
        return True
    return current != expected


def _safe_name(value: str) -> str:
    value = value.strip().lower().replace(" ", "_")
    return re.sub(r"[^a-z0-9_-]+", "_", value).strip("_") or "default"


def _norm(value: str) -> str:
    value = clean_known_mojibake(value)
    value = value.replace("\ufeff", " ").casefold()
    value = value.replace("\u2019", "'").replace("\u2018", "'").replace("`", "'")
    value = re.sub(r"[\u2010-\u2015-]+", " ", value)
    value = re.sub(r"[^\w\s]", " ", value.replace("\n", " "), flags=re.UNICODE)
    value = value.replace("_", " ")
    value = re.sub(r"\s+", " ", value).strip()
    return value


def _preferred(entry: Any) -> str:
    if not isinstance(entry, dict):
        return ""
    value = entry.get("preferred_tr", "")
    return clean_known_mojibake(value) if isinstance(value, str) else ""


def _match_exact_source(source_norm: str, memory: dict[str, Any], scope: str) -> tuple[str, str, str, str] | None:
    for key in ("exact_source", "phrases"):
        for entry in memory.get(key, []):
            if not isinstance(entry, dict):
                continue
            source = entry.get("source")
            if not isinstance(source, str) or not source.strip():
                continue
            if _norm(source) == source_norm:
                preferred = _preferred(entry)
                if preferred.strip():
                    return scope, "exact_source", source, preferred
    return None


def _match_exact_source_by_cue_id(cue_id: int, memory: dict[str, Any], scope: str) -> tuple[str, str, str, str] | None:
    for key in ("exact_source", "phrases"):
        for entry in memory.get(key, []):
            if not isinstance(entry, dict):
                continue
            entry_cue_id = _entry_cue_id(entry)
            if entry_cue_id != cue_id:
                continue
            source = entry.get("source")
            if not isinstance(source, str) or not source.strip():
                continue
            preferred = _preferred(entry)
            if preferred.strip():
                return scope, "exact_source", source, preferred
    return None


def _match_bad_pattern(current_norm: str, memory: dict[str, Any], scope: str) -> tuple[str, str, str, str] | None:
    for key in ("bad_patterns", "phrases"):
        for entry in memory.get(key, []):
            if not isinstance(entry, dict):
                continue
            pattern = entry.get("bad_pattern")
            if not isinstance(pattern, str) or not pattern.strip():
                continue
            if _norm(pattern) in current_norm:
                preferred = _preferred(entry)
                if preferred.strip():
                    return scope, "bad_pattern", pattern, preferred
    return None


def _entry_cue_id(entry: dict[str, Any]) -> int | None:
    value = entry.get("cue_id")
    if value is None:
        note = entry.get("note") or entry.get("reason")
        if isinstance(note, str):
            match = re.search(r"\bcue\s+(\d+)\b", note, re.IGNORECASE)
            value = match.group(1) if match else None
    try:
        return int(str(value)) if value is not None and str(value).strip() else None
    except ValueError:
        return None


def _debug_targets(stack: list[tuple[str, Path, dict[str, Any]]]) -> list[dict[str, Any]]:
    targets: list[dict[str, Any]] = []
    seen: set[tuple[int | None, str]] = set()
    for scope, _path, memory in stack:
        for entry in memory.get("exact_source", []):
            if not isinstance(entry, dict):
                continue
            source = entry.get("source")
            preferred = _preferred(entry)
            if not isinstance(source, str) or not source.strip() or not preferred.strip():
                continue
            cue_id = _entry_cue_id(entry)
            key = (cue_id, _norm(source))
            if key in seen:
                continue
            seen.add(key)
            targets.append(
                {
                    "cue_id": cue_id,
                    "source_norm": _norm(source),
                    "source_en": source,
                    "approved_fix": preferred,
                    "scope": scope,
                }
            )
    return targets


def _debug_target_for_cue(targets: list[dict[str, Any]], source_cue: SubtitleCue) -> dict[str, Any] | None:
    source_norm = _norm(source_cue.text)
    for target in targets:
        if target.get("cue_id") == source_cue.index:
            return target
    for target in targets:
        if target.get("source_norm") == source_norm:
            return target
    return None


def _upsert(entries: list[Any], key: str, normalized_key: str, payload: dict[str, str]) -> bool:
    for index, entry in enumerate(entries):
        if not isinstance(entry, dict):
            continue
        value = entry.get(key)
        if isinstance(value, str) and _norm(value) == normalized_key:
            if entry == payload:
                return False
            merged = dict(entry)
            merged.update(payload)
            entries[index] = merged
            return True
    entries.append(payload)
    return True
