from __future__ import annotations

from dataclasses import dataclass
import json
import re
import sys
import urllib.error
import urllib.request
from typing import Any


class OllamaUnavailable(RuntimeError):
    pass


class OllamaBadResponse(RuntimeError):
    pass


@dataclass(frozen=True)
class OllamaConfig:
    model: str = "qwen3:8b"
    url: str = "http://localhost:11434/api/generate"
    timeout: int = 180
    temperature: float = 0.1
    top_p: float = 0.9


def _preview(value: str, limit: int = 300) -> str:
    return re.sub(r"\s+", " ", value).strip()[:limit]


def _strip_model_noise(value: str) -> str:
    value = re.sub(r"<think>.*?</think>", "", value, flags=re.IGNORECASE | re.DOTALL)
    value = re.sub(r"```(?:json)?", "", value, flags=re.IGNORECASE)
    value = value.replace("```", "")

    thinking_match = re.search(r"(?:^|\n)\s*Thinking\.\.\..*?(?=[\[{])", value, flags=re.IGNORECASE | re.DOTALL)
    if thinking_match:
        value = value[: thinking_match.start()] + value[thinking_match.end() :]

    value = value.strip()
    return value


def _try_parse_json_candidate(candidate: str) -> Any | None:
    try:
        return json.loads(candidate)
    except json.JSONDecodeError:
        return None


def _extract_json_payload(value: str) -> Any:
    cleaned = _strip_model_noise(value)

    object_start = cleaned.find("{")
    object_end = cleaned.rfind("}")
    if object_start >= 0 and object_end > object_start:
        payload = _try_parse_json_candidate(cleaned[object_start : object_end + 1])
        if isinstance(payload, dict) and isinstance(payload.get("items"), list):
            return payload

    array_start = cleaned.find("[")
    array_end = cleaned.rfind("]")
    if array_start >= 0 and array_end > array_start:
        payload = _try_parse_json_candidate(cleaned[array_start : array_end + 1])
        if isinstance(payload, list):
            return payload

    payload = _try_parse_json_candidate(cleaned)
    if payload is not None:
        return payload

    raise OllamaBadResponse(f"invalid ollama json preview: {_preview(value)}")


def _validate_polished_items(payload: Any, expected_ids: set[int]) -> dict[int, str]:
    if isinstance(payload, dict):
        for key in ("items", "translations", "cues", "subtitles", "data", "results"):
            if isinstance(payload.get(key), list):
                payload = payload[key]
                break
        else:
            mapped_items: list[dict[str, Any]] = []
            for key, value in payload.items():
                try:
                    cue_id = int(key)
                except (TypeError, ValueError):
                    continue
                if isinstance(value, str):
                    mapped_items.append({"id": cue_id, "text": value})
                elif isinstance(value, dict):
                    text = value.get("text") or value.get("translation") or value.get("turkish") or value.get("tr") or value.get("polished_tr")
                    if isinstance(text, str):
                        mapped_items.append({"id": cue_id, "text": text})
            payload = mapped_items

    if not isinstance(payload, list):
        raise OllamaBadResponse("Ollama cevabi JSON array degil.")

    polished: dict[int, str] = {}
    for item in payload:
        if not isinstance(item, dict):
            continue
        try:
            cue_id = int(item.get("id"))
        except (TypeError, ValueError):
            continue
        text = item.get("text")
        if not isinstance(text, str):
            text = item.get("translation") or item.get("turkish") or item.get("tr") or item.get("polished_tr")
        if cue_id not in expected_ids or not isinstance(text, str):
            continue
        text = text.strip()
        if text:
            polished[cue_id] = text

    return polished


class OllamaPolisher:
    def __init__(self, config: OllamaConfig) -> None:
        self.config = config

    def polish_batch(
        self,
        items: list[dict[str, Any]],
        glossary: dict[str, str],
        profile: Any | None = None,
    ) -> dict[int, str]:
        expected_ids = {int(item["id"]) for item in items}
        prompt = build_prompt(items, glossary, profile)
        response_text = self._generate(prompt)
        try:
            payload = _extract_json_payload(response_text)
        except OllamaBadResponse:
            print(f"[warn] invalid ollama json preview: {_preview(response_text)}", file=sys.stderr)
            raise
        polished = _validate_polished_items(payload, expected_ids)
        if len(items) > 1 and len(polished) < max(1, len(expected_ids) // 2):
            raise OllamaBadResponse(
                f"Ollama returned too few polished cues: {len(polished)}/{len(expected_ids)}"
            )
        return polished

    def _generate(self, prompt: str) -> str:
        body = {
            "model": self.config.model,
            "prompt": prompt,
            "stream": False,
            "format": "json",
            "think": False,
            "options": {
                "temperature": self.config.temperature,
                "top_p": self.config.top_p,
            },
        }
        request = urllib.request.Request(
            self.config.url,
            data=json.dumps(body).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )

        try:
            with urllib.request.urlopen(request, timeout=self.config.timeout) as response:
                payload = json.loads(response.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            detail = exc.read().decode("utf-8", errors="replace").strip()
            if "model" in detail.lower() and "not found" in detail.lower():
                raise OllamaUnavailable(
                    f"Ollama modeli bulunamadi: {self.config.model}. "
                    f"Once `ollama pull {self.config.model}` calistir."
                ) from exc
            raise OllamaUnavailable(f"Ollama HTTP hata verdi ({exc.code}): {detail}") from exc
        except urllib.error.URLError as exc:
            raise OllamaUnavailable(
                "Ollama kapali veya http://localhost:11434 erisilemiyor. "
                "Once `ollama serve`, sonra `ollama pull qwen3:8b` calistir."
            ) from exc
        except TimeoutError as exc:
            raise OllamaUnavailable("Ollama cevap vermedi, istek zaman asimina ugradi.") from exc

        model_response = payload.get("response")
        if not isinstance(model_response, str) or not model_response.strip():
            raise OllamaBadResponse("Ollama bos cevap dondurdu.")
        return model_response


def _profile_block(profile: Any | None) -> str:
    if profile is None:
        return ""

    style_rules = "\n".join(f"- {rule}" for rule in getattr(profile, "style_rules", []) or [])
    avoid = "\n".join(f"- {item}" for item in getattr(profile, "avoid", []) or [])
    return f"""Profile:
- name: {getattr(profile, "name", "default")}
- description: {getattr(profile, "description", "")}
- tone: {getattr(profile, "tone", "")}

Profile style rules:
{style_rules or "- Use natural Turkish subtitle language."}

Avoid:
{avoid or "- literal translation"}
"""


def build_prompt(items: list[dict[str, Any]], glossary: dict[str, str], profile: Any | None = None) -> str:
    glossary_json = json.dumps(glossary, ensure_ascii=False, indent=2)
    items_json = json.dumps(items, ensure_ascii=False, indent=2)
    profile_text = _profile_block(profile)
    profile_name = (getattr(profile, "name", "") or "").lower()
    if profile_name == "comedy":
        genre_guidance = """Genre guidance:
- You are editing comedy/sketch subtitles, not crime-drama subtitles.
- Preserve joke rhythm, setup/punchline timing, awkward pauses, and character voice.
- Do not flatten jokes into formal Turkish.
- Translate idioms and cultural phrasing by meaning, not word by word.
- Keep banter conversational, short, and funny when the English is funny.
- If a line is only a fragment, polish it as a fragment and do not steal meaning from the next cue.
- Names and intentional mispronunciations must be preserved when they are part of the joke.
"""
    else:
        genre_guidance = """Genre guidance:
- Match the requested profile and title context.
- Preserve character voice, tone, jargon, and emotional intent.
- Translate idioms by meaning, not word by word.
- If a line is only a fragment, polish it as a fragment and do not steal meaning from the next cue.
"""

    return f"""/no_think
Do not output reasoning.
Do not output thinking.
Do not output analysis.
Do not explain.
Do not use markdown.
Return JSON only.

Base editor rules:
- You are not a literal translator.
- You are a senior Turkish subtitle editor.
- The raw Turkish translation may be awkward, literal, or wrong.
- Use the English source line as the source of truth.
- Use raw Turkish only as helper context.
- Rewrite only the Turkish subtitle text.
- Be bold when the raw Turkish sounds bad.
- Do not translate word by word.
- Do not preserve machine-translation phrasing.
- Do not leave common English commands untranslated.
- Do not translate idioms literally.
- Preserve meaning, tone, genre language, jargon, and character attitude.
- Prefer short, natural Turkish subtitle lines.
- Keep subtitles fluent, cinematic, and readable.
- Use previous/next cue fields only as conversation context.
- Output JSON only for the current cue ids listed in Cues.
- Do not output context-only neighboring cues.

Real episode hardening:
- If raw Turkish is awkward, rewrite boldly from the English source.
- Idioms, jokes, short answers, commands and cultural phrasing must sound like natural Turkish subtitles.
- Keep proper nouns, brands and names only when they are actually names.
- Do not over-invent slang, but preserve the requested profile tone.
- Avoid stiff formal Turkish unless a character is deliberately formal.

{genre_guidance}

Command examples:
- Roger that = Anlaşıldı.
- Copy that = Anlaşıldı.
- Ten-hut = Dikkat!
- Stand by = Beklemede kal.

Deal/payment examples:
- split it = bölüşmek / pay etmek
- fair = adil / hakkaniyetli
- package = paket / anlaşma / pay, choose by context

Street/crime examples:
- snitch = ötmek / ispiyonlamak / muhbir
- play dumb = aptala yatmak
- stay sharp = ayık ol / tetikte ol
- load it = yükle / kanıtı koy / makineye bağla, choose by context

Short answer examples:
- Yeah = Evet / Aynen
- Nah = Yok / Hayır
- Look = Bak
- Man = dostum / oğlum / ulan, choose by character/context

{profile_text}

Safety rules:
- Do not change cue id.
- Do not change timestamp.
- Do not remove cues.
- Do not add new cues.
- Do not add new scenes or new lines.
- Do not explain.
- Do not output markdown.
- Return JSON only.
- Keep meaning faithful.
- Keep Turkish natural.
- Keep subtitles short and readable.
- Max 2 subtitle lines when possible.
- If glossary has a term, use its intended Turkish meaning.
- When glossary value contains multiple options, choose the most natural option for context.
- If a glossary entry includes an example rewrite, follow that rewrite style.

Output JSON object format:
{{
  "items": [
    {{
      "id": 1,
      "text": "Polished Turkish subtitle"
    }}
  ]
}}

Strict output rules:
- Use only the key "items".
- Each item must contain only "id" and "text".
- The "id" must exactly match an input cue id.
- Do not return "data", "cues", "timestamp", "source_en", "raw_tr", "prev_*" or "next_*" fields.
- Do not echo the input JSON.
- Do not omit any current batch cue unless the input cue text is empty.

Merged glossary terms:
{glossary_json}

Cues:
{items_json}
"""
