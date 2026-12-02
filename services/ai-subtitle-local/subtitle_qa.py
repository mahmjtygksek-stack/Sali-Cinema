from __future__ import annotations

from dataclasses import dataclass
import json
import re
from difflib import SequenceMatcher
import urllib.error
import urllib.request
from typing import Any

from ollama_polisher import OllamaBadResponse, OllamaConfig, OllamaUnavailable, _extract_json_payload, _preview
from profile_loader import ProfileContext
from subtitle_io import SubtitleCue, clone_with_text, validate_structure, wrap_like_subtitle


ISSUE_TYPES = {
    "structure_error",
    "timestamp_changed",
    "cue_missing",
    "empty_text",
    "reasoning_leak",
    "too_long",
    "too_many_lines",
    "meaning_drift",
    "glossary_miss",
    "too_literal",
    "too_formal",
    "unnatural_turkish",
    "slang_flattened",
    "untranslated_english",
    "idiom_error",
    "wrong_register",
    "crime_slang_flattened",
    "command_not_translated",
    "awkward_machine_translation",
}

CRITICAL_TYPES = {"structure_error", "timestamp_changed", "cue_missing", "empty_text", "meaning_drift"}
LEAK_RE = re.compile(
    r"(<think>|</think>|```|thinking\.{0,3}|reasoning|analysis|return json|json only|açıklama|aciklama)",
    re.IGNORECASE,
)
TIME_RE = re.compile(r"(?P<h>\d{1,2}):(?P<m>\d{2}):(?P<s>\d{2}),(?P<ms>\d{3})")
LEAK_RE = re.compile(
    r"(<think>|</think>|```|thinking\.{0,3}|reasoning|analysis|return json|json only|(?:^|\n)\s*(?:açıklama|aciklama)\s*:)",
    re.IGNORECASE,
)
BAD_LITERAL_REWRITES = {
    "bu oyun ve oyun soğuk": ("too_literal", "This is literal Turkish; use a natural crime-drama subtitle.", "Bu düzen acımasız."),
    "köşe bu gece ekibe ait": ("too_literal", "This is literal Turkish; use natural street language.", "Bu gece köşe ekibin."),
    "yeniden yüklememiz gerek": ("too_literal", "Re-up was translated literally.", "Şafaktan önce malı tazelemeliyiz."),
    "kimse bir ispiyoncuyu sevmez": ("glossary_miss", "Snitch is not using the preferred glossary tone.", "Kimse muhbiri sevmez."),
    "keskin kal": ("too_literal", "Stay sharp was translated literally.", "Ayık ol, sokak konuşur."),
    "dinleme yukarıda": ("glossary_miss", "Wire is up should be natural Turkish.", "Dinleme var, sesini alçalt."),
    "suç ustası": ("too_literal", "Crime term sounds like literal machine Turkish.", ""),
    "bu sessiz kalmak işi": ("awkward_machine_translation", "Awkward machine-translation Turkish survived polish.", "Şu susma işi\nanlattıkları gibi değil."),
    "sessiz kalmak işi": ("awkward_machine_translation", "Awkward machine-translation Turkish survived polish.", "Şu susma işi\nanlattıkları gibi değil."),
    "yalan, yükleyin": ("meaning_drift", "Line is likely context-drifted and machine-like.", "Yanlış. Bağlayın."),
    "beni ikiye böl ve adil ol": ("idiom_error", "Split/fair idiom was translated literally.", "Paketini alacaksam,\npayı adil bölüşelim."),
    "ikiye böl ve adil ol": ("idiom_error", "Split/fair idiom was translated literally.", "Paketini alacaksam,\npayı adil bölüşelim."),
}
MEANING_DRIFT_PAIRS = (
    ("don't shoot", ("ateş edin", "vurun"), "Ateş etmeyin, o masum."),
    ("no guns", ("silahları çıkarın", "silah çekin"), "Silah yok."),
    ("he is innocent", ("suçlu",), "O masum."),
    ("let him go", ("tutuklayın", "içeri alın"), "Bırakın gitsin."),
    ("pay all my people the same", ("adamlarına daha az", "adamlarına az"), "Adamlarıma aynı parayı ödüyorum,\nsen fiyatı artırıyorsun."),
)
UNTRANSLATED_COMMANDS = {
    "roger that": ("command_not_translated", "Anlaşıldı."),
    "copy that": ("command_not_translated", "Anlaşıldı."),
    "ten-hut": ("command_not_translated", "Dikkat!"),
    "stand by": ("command_not_translated", "Beklemede kal."),
}
FORMAL_REGISTER_PATTERNS = (
    "tarafınızdan",
    "şahsınız",
    "müteakip",
    "icra etmek",
    "intikal etmek",
)
ENGLISH_LEAK_RE = re.compile(
    r"\b(roger that|copy that|ten-hut|stand by|yeah|nah|look, man)\b",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class QaIssue:
    id: int | None
    severity: str
    type: str
    message: str
    current_text: str
    suggested_fix: str = ""

    def to_json(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "severity": self.severity,
            "type": self.type,
            "message": self.message,
            "current_text": self.current_text,
            "suggested_fix": self.suggested_fix,
        }


def _seconds(value: str) -> float:
    match = TIME_RE.match(value)
    if not match:
        return 0.0
    return (
        int(match.group("h")) * 3600
        + int(match.group("m")) * 60
        + int(match.group("s"))
        + int(match.group("ms")) / 1000
    )


def _duration(cue: SubtitleCue) -> float:
    return max(0.0, _seconds(cue.end) - _seconds(cue.start))


def _flat(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip()


def _similarity_key(text: str) -> str:
    text = _flat(text).lower()
    text = re.sub(r"[^\wığüşöçİĞÜŞÖÇ]+", " ", text, flags=re.IGNORECASE)
    return re.sub(r"\s+", " ", text).strip()


def _similarity(left: str, right: str) -> float:
    left_key = _similarity_key(left)
    right_key = _similarity_key(right)
    if not left_key or not right_key:
        return 0.0
    return SequenceMatcher(None, left_key, right_key).ratio()


def _severity(issue_type: str) -> str:
    return "critical" if issue_type in CRITICAL_TYPES else "warning"


def _issue(
    cue_id: int | None,
    issue_type: str,
    message: str,
    current_text: str = "",
    suggested_fix: str = "",
) -> QaIssue:
    return QaIssue(
        id=cue_id,
        severity=_severity(issue_type),
        type=issue_type if issue_type in ISSUE_TYPES else "unnatural_turkish",
        message=message,
        current_text=current_text,
        suggested_fix=suggested_fix,
    )


def heuristic_qa(source: list[SubtitleCue], raw: list[SubtitleCue], polished: list[SubtitleCue]) -> list[QaIssue]:
    issues: list[QaIssue] = []

    for message in validate_structure(raw, polished):
        issue_type = "timestamp_changed" if "timing changed" in message else "structure_error"
        issues.append(_issue(None, issue_type, message))

    if len(source) != len(polished):
        issues.append(_issue(None, "cue_missing", f"source/polished cue count mismatch: {len(source)} -> {len(polished)}"))

    for pos, cue in enumerate(polished):
        cue_id = cue.index
        current_text = cue.text
        lines = [line.strip() for line in current_text.splitlines() if line.strip()]
        flat_text = _flat(current_text)

        if not flat_text:
            issues.append(_issue(cue_id, "empty_text", "Subtitle cue is empty.", current_text))
            continue

        if LEAK_RE.search(current_text):
            issues.append(_issue(cue_id, "reasoning_leak", "Thinking/reasoning/markdown text leaked into subtitle.", current_text))

        english_leak = ENGLISH_LEAK_RE.search(current_text)
        if english_leak:
            leaked = english_leak.group(1).lower()
            issue_type, suggested_fix = UNTRANSLATED_COMMANDS.get(leaked, ("untranslated_english", ""))
            issues.append(
                _issue(
                    cue_id,
                    issue_type,
                    "Common English command/short answer was left untranslated.",
                    current_text,
                    suggested_fix,
                )
            )

        formal_hit = next((pattern for pattern in FORMAL_REGISTER_PATTERNS if pattern in flat_text.lower()), "")
        if formal_hit:
            issues.append(
                _issue(
                    cue_id,
                    "wrong_register",
                    f"Register sounds too formal for natural crime-drama subtitles: {formal_hit}",
                    current_text,
                )
            )

        if len(lines) > 2:
            issues.append(_issue(cue_id, "too_many_lines", "Subtitle has more than two lines.", current_text))

        long_lines = [line for line in lines if len(line) > 42]
        if long_lines:
            issues.append(_issue(cue_id, "too_long", "Subtitle line is longer than 42 characters.", current_text))

        if len(flat_text) > 84:
            issues.append(_issue(cue_id, "too_long", "Subtitle cue is longer than 84 characters.", current_text))

        if _duration(cue) < 2.0 and len(flat_text) > 56:
            issues.append(_issue(cue_id, "too_long", "Subtitle is too long for a short timestamp.", current_text))

        if pos < len(source):
            src = source[pos]
            source_flat = _flat(src.text).lower()
            polished_flat = flat_text.lower()
            if cue.index != src.index:
                issues.append(_issue(cue_id, "structure_error", f"Cue id order changed near source cue {src.index}.", current_text))
            if cue.start != src.start or cue.end != src.end:
                issues.append(_issue(cue_id, "timestamp_changed", "Timestamp differs from source cue.", current_text))

            current_raw = raw[pos].text if pos < len(raw) else ""
            current_raw_similarity = _similarity(current_text, current_raw)
            for neighbor_offset, label in ((-1, "previous"), (1, "next")):
                neighbor_pos = pos + neighbor_offset
                if neighbor_pos < 0 or neighbor_pos >= len(raw):
                    continue
                neighbor_similarity = _similarity(current_text, raw[neighbor_pos].text)
                if neighbor_similarity >= 0.78 and neighbor_similarity - current_raw_similarity >= 0.18:
                    issues.append(
                        _issue(
                            cue_id,
                            "meaning_drift",
                            f"Polished text appears to have drifted into the {label} cue.",
                            current_text,
                            current_raw,
                        )
                    )
                    break

            for bad_literal, (issue_type, message, suggested_fix) in BAD_LITERAL_REWRITES.items():
                if bad_literal in polished_flat:
                    issues.append(_issue(cue_id, issue_type, message, current_text, suggested_fix))

            for source_phrase, bad_outputs, suggested_fix in MEANING_DRIFT_PAIRS:
                if source_phrase in source_flat and any(bad in polished_flat for bad in bad_outputs):
                    issues.append(
                        _issue(
                            cue_id,
                            "meaning_drift",
                            "Polished Turkish contradicts the English source meaning.",
                            current_text,
                            suggested_fix,
                        )
                    )

    return issues


def build_report(issues: list[QaIssue], cue_count: int) -> dict[str, Any]:
    critical = sum(1 for issue in issues if issue.severity == "critical")
    warnings = sum(1 for issue in issues if issue.severity == "warning")
    return {
        "summary": {
            "cue_count": cue_count,
            "issues_found": len(issues),
            "critical_issues": critical,
            "warnings": warnings,
        },
        "issues": [issue.to_json() for issue in issues],
    }


def dedupe_issues(issues: list[QaIssue]) -> list[QaIssue]:
    seen: set[tuple[int | None, str, str]] = set()
    deduped: list[QaIssue] = []
    for issue in issues:
        key = (issue.id, issue.type, issue.message)
        if key in seen:
            continue
        seen.add(key)
        deduped.append(issue)
    return deduped


def _profile_block(context: ProfileContext) -> str:
    profile = context.profile
    style_rules = "\n".join(f"- {rule}" for rule in profile.style_rules)
    avoid = "\n".join(f"- {item}" for item in profile.avoid)
    glossary = json.dumps(context.glossary, ensure_ascii=False, indent=2)
    return f"""Profile:
- name: {profile.name}
- description: {profile.description}
- tone: {profile.tone}

Profile style rules:
{style_rules or "- Use natural Turkish subtitle language."}

Avoid:
{avoid or "- literal translation"}

Glossary terms:
{glossary}
"""


class SubtitleQaClient:
    def __init__(self, config: OllamaConfig) -> None:
        self.config = config

    def review_batch(
        self,
        items: list[dict[str, Any]],
        context: ProfileContext,
    ) -> list[QaIssue]:
        prompt = build_qa_prompt(items, context)
        payload = self._generate_json(prompt)
        return validate_qa_issues(payload, {int(item["id"]) for item in items}, items)

    def fix_batch(
        self,
        items: list[dict[str, Any]],
        context: ProfileContext,
    ) -> dict[int, str]:
        prompt = build_fix_prompt(items, context)
        payload = self._generate_json(prompt)
        return validate_fix_items(payload, {int(item["id"]) for item in items})

    def _generate_json(self, prompt: str) -> Any:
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
                response_payload = json.loads(response.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            detail = exc.read().decode("utf-8", errors="replace").strip()
            raise OllamaUnavailable(f"Ollama HTTP hata verdi ({exc.code}): {detail}") from exc
        except urllib.error.URLError as exc:
            raise OllamaUnavailable(
                "Ollama kapali veya http://localhost:11434 erisilemiyor. "
                "Once `ollama serve`, sonra modeli calistir."
            ) from exc
        except TimeoutError as exc:
            raise OllamaUnavailable("Ollama cevap vermedi, istek zaman asimina ugradi.") from exc

        model_response = response_payload.get("response")
        if not isinstance(model_response, str) or not model_response.strip():
            raise OllamaBadResponse("Ollama bos cevap dondurdu.")

        try:
            return _extract_json_payload(model_response)
        except OllamaBadResponse:
            raise OllamaBadResponse(f"invalid qa json preview: {_preview(model_response)}")


def build_qa_prompt(items: list[dict[str, Any]], context: ProfileContext) -> str:
    items_json = json.dumps(items, ensure_ascii=False, indent=2)
    return f"""/no_think
Do not output reasoning.
Do not output thinking.
Do not output analysis.
Do not explain.
Do not use markdown.
Return JSON only.

You are a Turkish subtitle QA editor.
You will compare:
- English source subtitle
- raw Turkish translation
- polished Turkish subtitle
- profile rules
- glossary terms

Your job:
- Find only real subtitle quality problems.
- Do not over-edit.
- Do not rewrite good subtitles.
- Preserve meaning.
- Preserve slang tone when profile requires it.
- Check meaning drift, glossary misses, too literal translation, too formal Turkish, unnatural Turkish and slang flattening.
- Use previous/next cue fields as context for short answers and dialogue flow.
- Flag untranslated English commands and short answers.
- Flag literal idiom translations, awkward machine translation, wrong register and flattened crime slang.
- Check common police/military commands: Roger that, Copy that, Ten-hut, Stand by.
- Check The Wire style lines for natural Turkish street/police tone without inventing excessive slang.

Allowed issue types:
{sorted(ISSUE_TYPES)}

Output JSON object format:
{{
  "issues": [
    {{
      "id": 4,
      "severity": "warning",
      "type": "too_long",
      "message": "Subtitle line is too long.",
      "suggested_fix": "Shorter natural Turkish subtitle"
    }}
  ]
}}

If no real problems exist, return:
{{"issues":[]}}

{_profile_block(context)}

Cues:
{items_json}
"""


def build_fix_prompt(items: list[dict[str, Any]], context: ProfileContext) -> str:
    items_json = json.dumps(items, ensure_ascii=False, indent=2)
    return f"""/no_think
Do not output reasoning.
Do not output thinking.
Do not output analysis.
Do not explain.
Do not use markdown.
Return JSON only.

You are fixing only problematic Turkish subtitle cues.
Use English source as truth.
Use raw Turkish as helper.
Use polished Turkish as current version.
Use previous/next cue fields only as context.
Fix only the Turkish text.
Do not change id.
Do not change timestamp.
Do not add or remove cues.
Keep meaning faithful.
Keep profile tone and glossary terms.
Keep subtitles short, natural and readable.
Fix literal idioms, untranslated English commands, awkward machine Turkish and wrong register boldly.
Do not invent unrelated slang.
Max 2 subtitle lines when possible.

Output JSON object format:
{{
  "items": [
    {{
      "id": 4,
      "text": "Fixed Turkish subtitle"
    }}
  ]
}}

{_profile_block(context)}

Problematic cues:
{items_json}
"""


def validate_qa_issues(payload: Any, expected_ids: set[int], items: list[dict[str, Any]]) -> list[QaIssue]:
    if isinstance(payload, dict) and isinstance(payload.get("issues"), list):
        payload = payload["issues"]
    elif isinstance(payload, dict) and isinstance(payload.get("items"), list):
        payload = payload["items"]
    elif isinstance(payload, dict) and isinstance(payload.get("data"), list):
        payload = payload["data"]
    elif isinstance(payload, dict) and isinstance(payload.get("results"), list):
        payload = payload["results"]
    elif isinstance(payload, list):
        pass
    else:
        raise OllamaBadResponse("QA cevabi issues listesi degil.")

    current_by_id = {int(item["id"]): str(item.get("polished_tr", "")) for item in items}
    issues: list[QaIssue] = []
    for issue in payload:
        if not isinstance(issue, dict):
            continue
        if not any(key in issue for key in ("type", "message", "suggested_fix")):
            continue
        try:
            cue_id = int(issue.get("id"))
        except (TypeError, ValueError):
            continue
        if cue_id not in expected_ids:
            continue
        issue_type = str(issue.get("type") or "unnatural_turkish")
        if issue_type not in ISSUE_TYPES:
            issue_type = "unnatural_turkish"
        severity = str(issue.get("severity") or _severity(issue_type)).lower()
        if severity not in {"critical", "warning", "info"}:
            severity = _severity(issue_type)
        message = str(issue.get("message") or issue_type)
        suggested_fix = str(issue.get("suggested_fix") or "")
        issues.append(
            QaIssue(
                id=cue_id,
                severity=severity,
                type=issue_type,
                message=message,
                current_text=current_by_id.get(cue_id, ""),
                suggested_fix=suggested_fix,
            )
        )
    return issues


def validate_fix_items(payload: Any, expected_ids: set[int]) -> dict[int, str]:
    if isinstance(payload, dict) and isinstance(payload.get("items"), list):
        payload = payload["items"]
    elif isinstance(payload, dict) and isinstance(payload.get("data"), list):
        payload = payload["data"]
    elif isinstance(payload, dict) and isinstance(payload.get("results"), list):
        payload = payload["results"]
    elif isinstance(payload, list):
        pass
    else:
        raise OllamaBadResponse("Fix cevabi items listesi degil.")

    fixed: dict[int, str] = {}
    for item in payload:
        if not isinstance(item, dict):
            continue
        try:
            cue_id = int(item.get("id"))
        except (TypeError, ValueError):
            continue
        text = item.get("text") or item.get("translation") or item.get("turkish") or item.get("tr")
        if cue_id in expected_ids and isinstance(text, str) and text.strip():
            fixed[cue_id] = text.strip()
    return fixed


def build_qa_items(
    source: list[SubtitleCue],
    raw: list[SubtitleCue],
    polished: list[SubtitleCue],
    ids: set[int] | None = None,
    issues_by_id: dict[int, list[QaIssue]] | None = None,
) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    max_count = min(len(source), len(raw), len(polished))
    for pos in range(max_count):
        cue_id = polished[pos].index
        if ids is not None and cue_id not in ids:
            continue
        item = {
            "id": cue_id,
            "timestamp": f"{polished[pos].start} --> {polished[pos].end}",
            "prev_source_en": source[pos - 1].text if pos > 0 else "",
            "source_en": source[pos].text,
            "next_source_en": source[pos + 1].text if pos + 1 < len(source) else "",
            "prev_raw_tr": raw[pos - 1].text if pos > 0 else "",
            "raw_tr": raw[pos].text,
            "next_raw_tr": raw[pos + 1].text if pos + 1 < len(raw) else "",
            "prev_polished_tr": polished[pos - 1].text if pos > 0 else "",
            "polished_tr": polished[pos].text,
            "next_polished_tr": polished[pos + 1].text if pos + 1 < len(polished) else "",
        }
        if issues_by_id:
            item["issues"] = [issue.to_json() for issue in issues_by_id.get(cue_id, [])]
        items.append(item)
    return items


def apply_fixes(
    polished: list[SubtitleCue],
    fixes: dict[int, str],
) -> list[SubtitleCue]:
    fixed_cues: list[SubtitleCue] = []
    for cue in polished:
        text = fixes.get(cue.index)
        if text:
            fixed_cues.append(clone_with_text(cue, wrap_like_subtitle(text, cue.text)))
        else:
            fixed_cues.append(cue)
    return fixed_cues
