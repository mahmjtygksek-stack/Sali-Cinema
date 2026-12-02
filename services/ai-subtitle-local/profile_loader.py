from __future__ import annotations

from dataclasses import dataclass
import json
from pathlib import Path
from typing import Any


LAB_ROOT = Path(__file__).resolve().parent


@dataclass(frozen=True)
class SubtitleProfile:
    name: str
    description: str
    style_rules: list[str]
    tone: str
    avoid: list[str]


@dataclass(frozen=True)
class ProfileContext:
    profile: SubtitleProfile
    glossary: dict[str, str]


def _resolve_path(path: str | Path) -> Path:
    value = Path(path)
    if value.is_absolute():
        return value
    return LAB_ROOT / value


def _read_json_object(path: Path) -> dict[str, Any]:
    payload = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(payload, dict):
        raise ValueError(f"JSON object bekleniyordu: {path}")
    return payload


def load_profile(name: str | None) -> SubtitleProfile:
    profile_name = (name or "default").strip() or "default"
    path = LAB_ROOT / "profiles" / f"{profile_name}.json"
    if not path.exists():
        raise FileNotFoundError(f"Profile bulunamadi: {path}")

    payload = _read_json_object(path)
    return SubtitleProfile(
        name=str(payload.get("name") or profile_name),
        description=str(payload.get("description") or ""),
        style_rules=[str(item) for item in payload.get("style_rules", []) if str(item).strip()],
        tone=str(payload.get("tone") or ""),
        avoid=[str(item) for item in payload.get("avoid", []) if str(item).strip()],
    )


def load_glossary(path: str | Path | None) -> dict[str, str]:
    if not path:
        return {}
    glossary_path = _resolve_path(path)
    if not glossary_path.exists():
        raise FileNotFoundError(f"Glossary bulunamadi: {glossary_path}")
    payload = _read_json_object(glossary_path)
    return {str(key): str(value) for key, value in payload.items()}


def load_profile_glossary(profile_name: str) -> dict[str, str]:
    path = LAB_ROOT / "glossaries" / "profile" / f"{profile_name}.json"
    if not path.exists():
        return {}
    return load_glossary(path)


def merge_glossaries(*glossaries: dict[str, str]) -> dict[str, str]:
    merged: dict[str, str] = {}
    for glossary in glossaries:
        merged.update(glossary)
    return merged


def build_profile_context(
    profile_name: str | None = "default",
    legacy_glossary_path: str | None = None,
    title_glossary_path: str | None = None,
) -> ProfileContext:
    profile = load_profile(profile_name)
    default_glossary = load_profile_glossary("default")
    profile_glossary = load_profile_glossary(profile.name)
    legacy_glossary = load_glossary(legacy_glossary_path)
    title_glossary = load_glossary(title_glossary_path)

    return ProfileContext(
        profile=profile,
        glossary=merge_glossaries(default_glossary, profile_glossary, legacy_glossary, title_glossary),
    )
