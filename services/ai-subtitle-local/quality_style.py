from __future__ import annotations

from dataclasses import dataclass
import json
from pathlib import Path
from typing import Any


LAB_ROOT = Path(__file__).resolve().parent
STYLE_ROOT = LAB_ROOT / "configs" / "style_bibles"


@dataclass(frozen=True)
class StyleBible:
    name: str
    payload: dict[str, Any]
    sources: list[str]

    @property
    def is_comedy(self) -> bool:
        values = [
            str(self.payload.get("genre", "")),
            str(self.payload.get("tone", "")),
            str(self.payload.get("name", "")),
        ]
        values.extend(str(item) for item in self.payload.get("tags", []) if item)
        return any("comedy" in value.lower() or "komedi" in value.lower() for value in values)


def _resolve(path: str | Path) -> Path:
    value = Path(path)
    if value.is_absolute():
        return value
    return LAB_ROOT / value


def _read_json(path: Path) -> dict[str, Any]:
    payload = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(payload, dict):
        raise ValueError(f"style bible must be a JSON object: {path}")
    return payload


def _deep_merge(base: dict[str, Any], override: dict[str, Any]) -> dict[str, Any]:
    merged = dict(base)
    for key, value in override.items():
        if isinstance(value, dict) and isinstance(merged.get(key), dict):
            merged[key] = _deep_merge(merged[key], value)
        elif isinstance(value, list) and isinstance(merged.get(key), list):
            seen = {json.dumps(item, ensure_ascii=False, sort_keys=True) for item in merged[key]}
            combined = list(merged[key])
            for item in value:
                marker = json.dumps(item, ensure_ascii=False, sort_keys=True)
                if marker not in seen:
                    combined.append(item)
                    seen.add(marker)
            merged[key] = combined
        else:
            merged[key] = value
    return merged


def _candidate_paths(profile: str | None, title: str | None) -> list[Path]:
    paths = [STYLE_ROOT / "default_tr_subtitle_style.json"]
    profile_name = (profile or "").strip().lower()
    if profile_name:
        if profile_name == "comedy":
            paths.append(STYLE_ROOT / "comedy_tr.json")
        paths.append(STYLE_ROOT / f"{profile_name}.json")
    title_name = (title or "").strip().lower()
    if title_name:
        paths.append(STYLE_ROOT / f"{title_name}.json")
    return paths


def load_style_bible(profile: str | None = None, title: str | None = None) -> StyleBible:
    payload: dict[str, Any] = {}
    sources: list[str] = []
    for path in _candidate_paths(profile, title):
        if not path.exists():
            continue
        payload = _deep_merge(payload, _read_json(path))
        sources.append(str(path.relative_to(LAB_ROOT)))
    if not payload:
        payload = {
            "name": "default_tr_subtitle_style",
            "tone": "natural Turkish subtitle dialogue",
            "rules": [
                "Keep meaning faithful.",
                "Use natural spoken Turkish.",
                "Prefer short subtitle-friendly lines.",
            ],
        }
    return StyleBible(name=str(payload.get("name") or "style_bible"), payload=payload, sources=sources)


def style_prompt_block(style: StyleBible) -> str:
    return json.dumps(style.payload, ensure_ascii=False, indent=2)


def write_style_snapshot(path: str | Path, style: StyleBible) -> None:
    output = _resolve(path)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(
        json.dumps(
            {
                "name": style.name,
                "sources": style.sources,
                "style_bible": style.payload,
            },
            ensure_ascii=False,
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )
