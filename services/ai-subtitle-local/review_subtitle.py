from __future__ import annotations

import argparse
import csv
from dataclasses import dataclass
from html import escape
import json
from pathlib import Path
import re
from typing import Any

from encoding_guard import detect_mojibake, scan_srt_for_mojibake
from subtitle_io import SubtitleCue, read_subtitle


LINE_MAX = 42
TOTAL_MAX = 84

ISSUE_BUCKETS = {
    "too_long": "too_long",
    "too_many_lines": "too_long",
    "untranslated_english": "untranslated",
    "command_not_translated": "untranslated",
    "meaning_drift": "meaning_drift",
    "correction_missed": "meaning_drift",
    "unnatural_turkish": "unnatural_turkish",
    "awkward_machine_translation": "unnatural_turkish",
    "too_literal": "unnatural_turkish",
    "idiom_error": "unnatural_turkish",
    "wrong_register": "unnatural_turkish",
    "crime_slang_flattened": "unnatural_turkish",
    "slang_flattened": "unnatural_turkish",
}

SECTION_ORDER = [
    "Critical",
    "Warning",
    "Too long",
    "Already corrected",
    "Needs human review",
]

COMMON_ENGLISH_PATTERNS: tuple[tuple[str, str], ...] = (
    (r"\bRoger that\.?\b", "Roger that remained untranslated."),
    (r"\bCopy that\.?\b", "Copy that remained untranslated."),
    (r"\bTen-hut!?\b", "Ten-hut remained untranslated."),
    (r"\bStand by\.?\b", "Stand by remained untranslated."),
    (r"\bNah\.?\b", "Nah remained untranslated."),
    (r"\bNope\.?\b", "Nope remained untranslated."),
    (r"\bYeah\.?\b", "Yeah remained untranslated."),
    (r"\bOkay\.?\b", "Okay remained untranslated."),
    (r"\bAll right\.?\b", "All right remained untranslated."),
)

REASONING_LEAK_RE = re.compile(
    r"(<think>|</think>|Thinking\.{0,3}|I need to|Okay,\s+the user|analysis:|reasoning)",
    re.IGNORECASE,
)

UNNATURAL_PATTERNS: tuple[tuple[str, str, str], ...] = (
    (r"Yalan,\s*y[uü]kle", "meaning_drift", "Suspicious literal translation: Yalan, yukle."),
    (r"beni ikiye b[oö]l", "idiom_error", "Suspicious literal idiom: beni ikiye bol."),
    (r"sessiz kalmak i[sş]i", "unnatural_turkish", "Awkward Turkish phrase: sessiz kalmak isi."),
    (r"su[cç] ustas[ıi]", "too_literal", "Likely literal phrase: suc ustasi."),
    (r"Keskin kal", "too_literal", "Likely literal command: Keskin kal."),
)

SEVERITY_RANKING = {"critical": 3, "warning": 2, "info": 1}


@dataclass(frozen=True)
class ReviewIssue:
    id: int
    severity: str
    type: str
    message: str
    current_text: str
    suggested_fix: str = ""
    notes: str = ""


def _base_stem(input_path: Path, max_cues: int | None = None) -> str:
    stem = input_path.stem
    for language_suffix in (".en", ".eng", ".source"):
        if stem.lower().endswith(language_suffix):
            stem = stem[: -len(language_suffix)]
            break
    if max_cues:
        stem = f"{stem}.first{max_cues}"
    return stem


def _read_json(path: Path) -> dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8"))


def _write_json(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def _load_issues(path: Path) -> tuple[list[ReviewIssue], dict[str, Any]]:
    payload = _read_json(path)
    raw_issues = payload.get("issues")
    if not isinstance(raw_issues, list):
        return [], payload

    issues: list[ReviewIssue] = []
    for item in raw_issues:
        if not isinstance(item, dict):
            continue
        try:
            cue_id = int(item.get("id", item.get("cue_id")))
        except (TypeError, ValueError):
            continue
        issues.append(
            ReviewIssue(
                id=cue_id,
                severity=str(item.get("severity") or "warning").lower(),
                type=str(item.get("type") or item.get("issue_type") or "unknown"),
                message=str(item.get("message") or item.get("notes") or ""),
                current_text=str(item.get("current_text") or item.get("final_tr") or ""),
                suggested_fix=str(item.get("suggested_fix") or ""),
                notes=str(item.get("notes") or ""),
            )
        )
    return issues, payload


def _candidate_intermediate_paths(
    benchmark: dict[str, Any] | None,
    output_dir: Path,
    suffix: str,
) -> list[Path]:
    candidates: list[Path] = []
    if benchmark:
        input_value = benchmark.get("input")
        max_cues = benchmark.get("max_cues")
        try:
            max_cues_int = int(max_cues) if max_cues else None
        except (TypeError, ValueError):
            max_cues_int = None
        if isinstance(input_value, str) and input_value.strip():
            stem = _base_stem(Path(input_value), max_cues_int)
            candidates.append(output_dir / f"{stem}.{suffix}")
    return candidates


def _resolve_existing(path_value: str | None, candidates: list[Path], label: str) -> Path:
    path = _resolve_existing_optional(path_value, candidates, label)
    if path:
        return path
    looked = "\n".join(f"  - {candidate}" for candidate in candidates) or "  - no candidates"
    raise FileNotFoundError(f"{label} not found. Looked at:\n{looked}")


def _resolve_existing_optional(path_value: str | None, candidates: list[Path], label: str) -> Path | None:
    if path_value:
        path = Path(path_value)
        if path.exists():
            return path
        raise FileNotFoundError(f"{label} not found: {path}")

    for candidate in candidates:
        if candidate.exists():
            return candidate
    return None


def _resolve_qa_report(
    qa_path_value: str | None,
    qa_report_value: str | None,
    final_path: Path,
) -> tuple[Path, dict[str, Any] | None]:
    benchmark_payload: dict[str, Any] | None = None

    if qa_report_value:
        report_path = Path(qa_report_value)
        if not report_path.exists():
            raise FileNotFoundError(f"QA report not found: {report_path}")
        issues, _ = _load_issues(report_path)
        if issues:
            return report_path, benchmark_payload
        raise ValueError(f"QA report has no issue list: {report_path}")

    if not qa_path_value:
        raise ValueError("--qa, --qa-report, or --benchmark is required.")

    qa_path = Path(qa_path_value)
    if not qa_path.exists():
        raise FileNotFoundError(f"QA/benchmark file not found: {qa_path}")

    issues, payload = _load_issues(qa_path)
    if issues:
        return qa_path, benchmark_payload

    benchmark_payload = payload
    candidates = _candidate_intermediate_paths(benchmark_payload, final_path.parent, "qa.json")
    candidates.extend(_candidate_intermediate_paths(benchmark_payload, Path("output"), "qa.json"))
    candidates.extend(_candidate_intermediate_paths(benchmark_payload, final_path.parent, "qa-fixed.json"))
    candidates.extend(_candidate_intermediate_paths(benchmark_payload, Path("output"), "qa-fixed.json"))

    for candidate in candidates:
        if not candidate.exists():
            continue
        candidate_issues, _ = _load_issues(candidate)
        if candidate_issues:
            return candidate, benchmark_payload

    looked = "\n".join(f"  - {candidate}" for candidate in candidates) or "  - no candidates"
    raise ValueError(
        "Benchmark JSON has no issue list and no automatic QA report was found.\n"
        "Use --benchmark for deterministic full-episode review generation, or pass --qa-report.\n"
        f"Looked at:\n{looked}"
    )


def _cue_by_position(cues: list[SubtitleCue], position: int) -> SubtitleCue | None:
    if 0 <= position < len(cues):
        return cues[position]
    return None


def _normalized_text_lines(text: str) -> list[str]:
    return [line.strip() for line in text.splitlines() if line.strip()]


def _detect_deterministic_issues(
    source: list[SubtitleCue],
    final: list[SubtitleCue],
    final_path: Path,
    benchmark: dict[str, Any] | None,
) -> list[ReviewIssue]:
    issues: list[ReviewIssue] = []

    for cue in final:
        text = cue.text.strip()
        lines = _normalized_text_lines(cue.text)
        joined = " ".join(lines)
        long_lines = [line for line in lines if len(line) > LINE_MAX]
        total_len = len(joined)

        if not text and (_cue_by_position(source, cue.index - 1) or cue.index <= len(source)):
            issues.append(
                ReviewIssue(
                    id=cue.index,
                    severity="critical",
                    type="empty_text",
                    message="Final subtitle text is empty.",
                    current_text=cue.text,
                )
            )

        if REASONING_LEAK_RE.search(cue.text):
            issues.append(
                ReviewIssue(
                    id=cue.index,
                    severity="critical",
                    type="reasoning_leak",
                    message="Reasoning/thinking text leaked into final subtitle.",
                    current_text=cue.text,
                )
            )

        if len(lines) > 2:
            issues.append(
                ReviewIssue(
                    id=cue.index,
                    severity="warning",
                    type="too_many_lines",
                    message=f"Subtitle has {len(lines)} lines. Keep at most 2 lines.",
                    current_text=cue.text,
                )
            )

        if long_lines or total_len > TOTAL_MAX:
            detail = []
            if long_lines:
                detail.append("line lengths: " + ", ".join(str(len(line)) for line in long_lines))
            if total_len > TOTAL_MAX:
                detail.append(f"total length: {total_len}")
            issues.append(
                ReviewIssue(
                    id=cue.index,
                    severity="warning",
                    type="too_long",
                    message="Subtitle may be too long. " + "; ".join(detail),
                    current_text=cue.text,
                )
            )

        for pattern, message in COMMON_ENGLISH_PATTERNS:
            if re.search(pattern, cue.text, re.IGNORECASE):
                issues.append(
                    ReviewIssue(
                        id=cue.index,
                        severity="warning",
                        type="untranslated_english",
                        message=message,
                        current_text=cue.text,
                    )
                )

        for pattern, issue_type, message in UNNATURAL_PATTERNS:
            if re.search(pattern, cue.text, re.IGNORECASE):
                issues.append(
                    ReviewIssue(
                        id=cue.index,
                        severity="warning",
                        type=issue_type,
                        message=message,
                        current_text=cue.text,
                    )
                )

        mojibake_patterns = detect_mojibake(cue.text)
        if mojibake_patterns:
            issues.append(
                ReviewIssue(
                    id=cue.index,
                    severity="critical",
                    type="mojibake",
                    message="Possible mojibake in final text: " + ", ".join(mojibake_patterns[:6]),
                    current_text=cue.text,
                )
            )

    for warning in scan_srt_for_mojibake(final_path):
        try:
            cue_id = int(warning.get("cue_id"))
        except (TypeError, ValueError):
            continue
        issues.append(
            ReviewIssue(
                id=cue_id,
                severity="critical",
                type="mojibake",
                message="Mojibake scan warning: " + ", ".join(warning.get("patterns") or []),
                current_text=str(warning.get("text") or ""),
            )
        )

    if benchmark:
        for item in benchmark.get("correction_debug") or []:
            if not isinstance(item, dict):
                continue
            try:
                cue_id = int(item.get("cue_id"))
            except (TypeError, ValueError):
                continue
            final_cue = _cue_by_position(final, cue_id - 1)
            matched = bool(item.get("matched"))
            reason = str(item.get("reason") or "")
            approved_fix = str(item.get("approved_fix") or "")
            if matched:
                issues.append(
                    ReviewIssue(
                        id=cue_id,
                        severity="info",
                        type="already_corrected",
                        message=f"Correction memory {reason or 'matched'} this cue.",
                        current_text=final_cue.text if final_cue else "",
                        suggested_fix=approved_fix,
                    )
                )
            else:
                issues.append(
                    ReviewIssue(
                        id=cue_id,
                        severity="critical",
                        type="correction_missed",
                        message=f"Correction memory missed this cue: {reason or 'no match'}.",
                        current_text=final_cue.text if final_cue else "",
                        suggested_fix=approved_fix,
                    )
                )

    return issues


def _build_review_items(
    source: list[SubtitleCue],
    raw: list[SubtitleCue],
    final: list[SubtitleCue],
    issues: list[ReviewIssue],
) -> list[dict[str, Any]]:
    grouped: dict[int, list[ReviewIssue]] = {}
    for issue in issues:
        if issue.id <= 0:
            continue
        grouped.setdefault(issue.id, []).append(issue)

    items: list[dict[str, Any]] = []
    for cue_id in sorted(grouped):
        position = cue_id - 1
        final_cue = _cue_by_position(final, position)
        source_cue = _cue_by_position(source, position)
        raw_cue = _cue_by_position(raw, position)
        first_issue = grouped[cue_id][0]
        timestamp = ""
        if final_cue:
            timestamp = f"{final_cue.start} --> {final_cue.end}"
        elif source_cue:
            timestamp = f"{source_cue.start} --> {source_cue.end}"

        issue_payload = [
            {
                "type": issue.type,
                "severity": issue.severity,
                "message": issue.message,
                "suggested_fix": issue.suggested_fix,
                "current_text": issue.current_text,
            }
            for issue in grouped[cue_id]
        ]
        issue_types = sorted({issue.type for issue in grouped[cue_id]})
        severity = _strongest_severity(issue.severity for issue in grouped[cue_id])
        final_text = final_cue.text if final_cue else first_issue.current_text
        source_text = source_cue.text if source_cue else ""
        raw_text = raw_cue.text if raw_cue else ""
        suggested_fix = "\n".join(issue.suggested_fix for issue in grouped[cue_id] if issue.suggested_fix.strip())
        item = {
            "cue_id": cue_id,
            "id": cue_id,
            "timestamp": timestamp,
            "section": _section_for_item(issue_types, severity),
            "severity": severity,
            "issue_types": issue_types,
            "issues": issue_payload,
            "source_en": source_text,
            "english_source": source_text,
            "raw_tr": raw_text,
            "raw_turkish": raw_text,
            "final_tr": final_text,
            "final_turkish": final_text,
            "suggested_fix": suggested_fix,
            "notes": "\n".join(issue.notes for issue in grouped[cue_id] if issue.notes.strip()),
            "decision": "",
        }
        items.append(item)
    return items


def _strongest_severity(values) -> str:
    return max(values, key=lambda value: SEVERITY_RANKING.get(str(value).lower(), 0), default="warning")


def _section_for_item(issue_types: list[str], severity: str) -> str:
    issue_set = set(issue_types)
    if severity == "critical":
        return "Critical"
    if issue_set == {"already_corrected"}:
        return "Already corrected"
    if issue_set & {"too_long", "too_many_lines"}:
        return "Too long"
    if issue_set & {
        "meaning_drift",
        "unnatural_turkish",
        "awkward_machine_translation",
        "too_literal",
        "idiom_error",
        "wrong_register",
        "crime_slang_flattened",
        "slang_flattened",
        "untranslated_english",
        "command_not_translated",
    }:
        return "Needs human review"
    return "Warning"


def _summary(
    total_cues: int,
    issues: list[ReviewIssue],
    items: list[dict[str, Any]],
    benchmark: dict[str, Any] | None = None,
) -> dict[str, Any]:
    critical = sum(1 for issue in issues if issue.severity == "critical")
    warnings = sum(1 for issue in issues if issue.severity == "warning")
    info = sum(1 for issue in issues if issue.severity == "info")
    bucket_counts = {
        "too_long": 0,
        "untranslated": 0,
        "meaning_drift": 0,
        "unnatural_turkish": 0,
    }
    for issue in issues:
        bucket = ISSUE_BUCKETS.get(issue.type)
        if bucket in bucket_counts:
            bucket_counts[bucket] += 1

    summary: dict[str, Any] = {
        "total_cues": total_cues,
        "flagged_cues": len(items),
        "total_issues": len(issues),
        "critical_issues": critical,
        "warnings": warnings,
        "info": info,
        "too_long_count": bucket_counts["too_long"],
        "untranslated_count": bucket_counts["untranslated"],
        "meaning_drift_count": bucket_counts["meaning_drift"],
        "unnatural_turkish_count": bucket_counts["unnatural_turkish"],
        "mojibake_warnings": sum(1 for issue in issues if issue.type == "mojibake"),
        "correction_applied_cues": sum(1 for item in items if "already_corrected" in item["issue_types"]),
    }
    if benchmark:
        summary.update(
            {
                "benchmark_qa_issues_found": benchmark.get("qa_issues_found", 0),
                "benchmark_fixed_cues": benchmark.get("fixed_cues", 0),
                "benchmark_reasoning_leaks": benchmark.get("reasoning_leaks", 0),
                "benchmark_status": benchmark.get("status", ""),
            }
        )
    return summary


def _write_tsv(path: Path, items: list[dict[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.writer(handle, delimiter="\t")
        writer.writerow(
            [
                "cue_id",
                "timestamp",
                "section",
                "severity",
                "issue_types",
                "source_en",
                "raw_tr",
                "final_tr",
                "suggested_fix",
                "notes",
                "decision",
            ]
        )
        for item in items:
            writer.writerow(
                [
                    item["cue_id"],
                    item["timestamp"],
                    item["section"],
                    item["severity"],
                    ", ".join(item["issue_types"]),
                    item["source_en"],
                    item["raw_tr"],
                    item["final_tr"],
                    item["suggested_fix"],
                    item["notes"],
                    item["decision"],
                ]
            )


def _html_text(value: str) -> str:
    return escape(value).replace("\n", "<br>")


def _copy_button(label: str, value: str) -> str:
    return f'<button class="copy" type="button" data-copy="{escape(value, quote=True)}">{escape(label)}</button>'


def _write_html(path: Path, summary: dict[str, Any], items: list[dict[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    issue_types = sorted({issue_type for item in items for issue_type in item["issue_types"]})
    severities = sorted({item["severity"] for item in items})
    sections = [section for section in SECTION_ORDER if any(item["section"] == section for item in items)]

    type_options = "\n".join(f'<option value="{escape(issue_type)}">{escape(issue_type)}</option>' for issue_type in issue_types)
    severity_options = "\n".join(f'<option value="{escape(severity)}">{escape(severity)}</option>' for severity in severities)
    section_options = "\n".join(f'<option value="{escape(section)}">{escape(section)}</option>' for section in sections)

    cards_by_section: dict[str, list[str]] = {section: [] for section in sections}
    for item in items:
        issues_html = "".join(
            f'<div class="issue"><span class="chip">{escape(issue["type"])}</span> '
            f'<span class="severity {escape(issue["severity"])}">{escape(issue["severity"])}</span>'
            f'<p>{escape(issue["message"])}</p></div>'
            for issue in item["issues"]
        )
        card = f"""
<article class="card" data-section="{escape(item['section'])}" data-types="{escape(' '.join(item['issue_types']))}" data-severity="{escape(item['severity'])}">
  <header>
    <div>
      <span class="cue">#{item['cue_id']}</span>
      <span class="time">{escape(item['timestamp'])}</span>
      {_copy_button('Copy cue id', str(item['cue_id']))}
    </div>
    <span class="severity {escape(item['severity'])}">{escape(item['severity'])}</span>
  </header>
  <section class="issues">{issues_html}</section>
  <div class="grid">
    <div><h3>English Source {_copy_button('Copy source English', item['source_en'])}</h3><p>{_html_text(item['source_en'])}</p></div>
    <div><h3>Raw Turkish</h3><p>{_html_text(item['raw_tr']) or '<span class="muted">-</span>'}</p></div>
    <div><h3>Final Turkish {_copy_button('Copy final', item['final_tr'])}</h3><p>{_html_text(item['final_tr'])}</p></div>
    <div><h3>Suggested Fix</h3><p>{_html_text(item['suggested_fix']) or '<span class="muted">-</span>'}</p></div>
  </div>
  <div class="review-grid">
    <label>Notes<textarea placeholder="Review note">{escape(item['notes'])}</textarea></label>
    <label>Decision<select><option value="">Empty</option><option>Accept</option><option>Reject</option><option>Needs fix</option></select></label>
  </div>
</article>
"""
        cards_by_section.setdefault(item["section"], []).append(card)

    grouped_sections = []
    for section in SECTION_ORDER:
        cards = cards_by_section.get(section)
        if not cards:
            continue
        grouped_sections.append(
            f"""
<section class="review-section" data-section-group="{escape(section)}">
  <h2>{escape(section)} <span>{len(cards)} cue</span></h2>
  {''.join(cards)}
</section>
"""
        )

    summary_cards = "\n".join(
        f'<div class="stat"><span>{escape(key.replace("_", " ").title())}</span><strong>{escape(str(value))}</strong></div>'
        for key, value in summary.items()
    )

    html = f"""<!doctype html>
<html lang="tr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Sali Subtitle Review</title>
  <style>
    :root {{ color-scheme: dark; --bg:#070707; --panel:#121316; --line:#2a2c31; --text:#f4f4f4; --muted:#9c9ca3; --accent:#00d69a; }}
    * {{ box-sizing: border-box; }}
    body {{ margin:0; background:radial-gradient(circle at 30% 0%, #17231e, #070707 42%); color:var(--text); font:15px/1.5 system-ui, -apple-system, Segoe UI, sans-serif; }}
    main {{ width:min(1480px, calc(100vw - 48px)); margin:32px auto 64px; }}
    h1 {{ margin:0 0 8px; font-size:32px; letter-spacing:-.02em; }}
    h2 {{ margin:34px 0 12px; font-size:20px; letter-spacing:.02em; text-transform:uppercase; }}
    h2 span {{ color:var(--muted); font-size:13px; margin-left:10px; }}
    .muted {{ color:var(--muted); }}
    .summary {{ display:grid; grid-template-columns:repeat(auto-fit, minmax(150px, 1fr)); gap:12px; margin:24px 0; }}
    .stat {{ padding:14px 16px; background:rgba(255,255,255,.055); border:1px solid rgba(255,255,255,.08); border-radius:12px; }}
    .stat span {{ display:block; color:var(--muted); font-size:12px; text-transform:uppercase; letter-spacing:.08em; }}
    .stat strong {{ display:block; margin-top:4px; font-size:24px; }}
    .filters {{ display:flex; gap:12px; flex-wrap:wrap; align-items:center; position:sticky; top:0; z-index:5; padding:12px 0; background:linear-gradient(#070707, rgba(7,7,7,.86)); backdrop-filter:blur(16px); }}
    select, textarea {{ background:#0b0c0f; color:var(--text); border:1px solid var(--line); border-radius:10px; padding:10px 12px; }}
    textarea {{ width:100%; min-height:78px; resize:vertical; }}
    .card {{ margin:16px 0; padding:18px; background:rgba(18,19,22,.92); border:1px solid rgba(255,255,255,.1); border-radius:16px; box-shadow:0 20px 50px rgba(0,0,0,.28); }}
    .card header {{ display:flex; justify-content:space-between; gap:16px; align-items:center; padding-bottom:12px; border-bottom:1px solid var(--line); }}
    .cue {{ font-size:22px; font-weight:800; margin-right:12px; }}
    .time {{ color:var(--muted); font-family:ui-monospace, SFMono-Regular, Consolas, monospace; }}
    .copy {{ margin-left:10px; border:1px solid rgba(255,255,255,.14); border-radius:999px; background:#0b0c0f; color:#f4f4f4; padding:5px 8px; font-size:11px; font-weight:700; cursor:pointer; }}
    .copy:hover {{ border-color:rgba(255,255,255,.34); background:#15171b; }}
    .severity, .chip {{ display:inline-flex; align-items:center; border-radius:999px; padding:4px 9px; font-size:12px; font-weight:700; text-transform:uppercase; letter-spacing:.05em; }}
    .severity.critical {{ background:#5c151b; color:#ffb7bd; }}
    .severity.warning {{ background:#4c3714; color:#ffd38a; }}
    .severity.info {{ background:#17304d; color:#aad4ff; }}
    .chip {{ background:#202229; color:#e9e9ed; margin-right:8px; }}
    .issues {{ display:flex; flex-wrap:wrap; gap:10px; margin:14px 0; }}
    .issue {{ flex:1 1 280px; min-width:240px; padding:12px; background:#0b0c0f; border:1px solid var(--line); border-radius:12px; }}
    .issue p {{ margin:8px 0 0; color:#d1d1d6; }}
    .grid {{ display:grid; grid-template-columns:repeat(4, minmax(0, 1fr)); gap:12px; }}
    .grid > div {{ min-height:118px; padding:14px; background:#090a0c; border:1px solid var(--line); border-radius:12px; }}
    h3 {{ margin:0 0 8px; color:var(--accent); font-size:12px; text-transform:uppercase; letter-spacing:.1em; }}
    p {{ margin:0; white-space:normal; }}
    .review-grid {{ display:grid; grid-template-columns:1fr 220px; gap:12px; margin-top:12px; }}
    label {{ display:flex; flex-direction:column; gap:8px; color:var(--muted); font-size:12px; text-transform:uppercase; letter-spacing:.08em; }}
    @media (max-width:1000px) {{ .grid {{ grid-template-columns:1fr 1fr; }} .review-grid {{ grid-template-columns:1fr; }} }}
    @media (max-width:640px) {{ main {{ width:calc(100vw - 24px); }} .grid {{ grid-template-columns:1fr; }} }}
  </style>
</head>
<body>
<main>
  <h1>Sali Subtitle Review</h1>
  <p class="muted">Flagged cues for manual review. This file is local and standalone.</p>
  <section class="summary">{summary_cards}</section>
  <div class="filters">
    <label>Section<select id="sectionFilter"><option value="">All</option>{section_options}</select></label>
    <label>Issue Type<select id="typeFilter"><option value="">All</option>{type_options}</select></label>
    <label>Severity<select id="severityFilter"><option value="">All</option>{severity_options}</select></label>
    <span id="visibleCount" class="muted"></span>
  </div>
  <section id="cards">{''.join(grouped_sections)}</section>
</main>
<script>
const sectionFilter = document.getElementById('sectionFilter');
const typeFilter = document.getElementById('typeFilter');
const severityFilter = document.getElementById('severityFilter');
const cards = [...document.querySelectorAll('.card')];
const visibleCount = document.getElementById('visibleCount');
function applyFilters() {{
  const sectionValue = sectionFilter.value;
  const typeValue = typeFilter.value;
  const severityValue = severityFilter.value;
  let visible = 0;
  for (const card of cards) {{
    const sectionOk = !sectionValue || card.dataset.section === sectionValue;
    const typeOk = !typeValue || card.dataset.types.split(' ').includes(typeValue);
    const severityOk = !severityValue || card.dataset.severity === severityValue;
    const show = sectionOk && typeOk && severityOk;
    card.style.display = show ? '' : 'none';
    if (show) visible++;
  }}
  for (const group of document.querySelectorAll('.review-section')) {{
    const shownCards = [...group.querySelectorAll('.card')].some((card) => card.style.display !== 'none');
    group.style.display = shownCards ? '' : 'none';
  }}
  visibleCount.textContent = visible + ' cues visible';
}}
sectionFilter.addEventListener('change', applyFilters);
typeFilter.addEventListener('change', applyFilters);
severityFilter.addEventListener('change', applyFilters);
document.querySelectorAll('[data-copy]').forEach((button) => {{
  button.addEventListener('click', async () => {{
    const value = button.getAttribute('data-copy') || '';
    try {{
      await navigator.clipboard.writeText(value);
      const original = button.textContent;
      button.textContent = 'Copied';
      setTimeout(() => {{ button.textContent = original; }}, 900);
    }} catch (error) {{
      window.prompt('Copy value', value);
    }}
  }});
}});
applyFilters();
</script>
</body>
</html>
"""
    path.write_text(html, encoding="utf-8")


def _build_review_payload(
    source_path: Path,
    raw_path: Path | None,
    final_path: Path,
    issues: list[ReviewIssue],
    output_json: Path,
    output_html: Path,
    output_tsv: Path,
    benchmark: dict[str, Any] | None = None,
    qa_payload: dict[str, Any] | None = None,
    qa_report_path: Path | None = None,
) -> dict[str, Any]:
    source = read_subtitle(source_path)
    raw = read_subtitle(raw_path) if raw_path else []
    final = read_subtitle(final_path)

    items = _build_review_items(source, raw, final, issues)
    summary = _summary(len(final), issues, items, benchmark)
    review = {
        "summary": summary,
        "paths": {
            "source": str(source_path),
            "raw": str(raw_path) if raw_path else "",
            "final": str(final_path),
            "qa_report": str(qa_report_path) if qa_report_path else "",
        },
        "qa_summary": (qa_payload or {}).get("summary", {}),
        "benchmark_summary": {
            key: benchmark.get(key)
            for key in (
                "status",
                "cue_count",
                "qa_issues_found",
                "fixed_cues",
                "correction_applied_cues",
                "correction_missed_cues",
                "reasoning_leaks",
                "too_long_lines",
                "too_many_line_cues",
                "mojibake_warnings",
            )
            if benchmark
        },
        "items": items,
    }

    _write_json(output_json, review)
    _write_html(output_html, summary, items)
    _write_tsv(output_tsv, items)
    return review


def build_review_pack(
    source_path: Path,
    raw_path: Path,
    final_path: Path,
    qa_report_path: Path,
    output_json: Path,
    output_html: Path,
    output_tsv: Path,
) -> dict[str, Any]:
    issues, qa_payload = _load_issues(qa_report_path)
    if not issues:
        raise ValueError(f"QA report has no issue list: {qa_report_path}")
    return _build_review_payload(
        source_path=source_path,
        raw_path=raw_path,
        final_path=final_path,
        issues=issues,
        output_json=output_json,
        output_html=output_html,
        output_tsv=output_tsv,
        qa_payload=qa_payload,
        qa_report_path=qa_report_path,
    )


def build_benchmark_review_pack(
    source_path: Path,
    raw_path: Path | None,
    final_path: Path,
    benchmark_path: Path,
    output_json: Path,
    output_html: Path,
    output_tsv: Path,
    qa_report_path: Path | None = None,
) -> dict[str, Any]:
    benchmark = _read_json(benchmark_path)
    source = read_subtitle(source_path)
    final = read_subtitle(final_path)

    issues: list[ReviewIssue] = []
    qa_payload: dict[str, Any] | None = None
    if qa_report_path:
        report_issues, qa_payload = _load_issues(qa_report_path)
        issues.extend(report_issues)

    benchmark_issues, _ = _load_issues(benchmark_path)
    issues.extend(benchmark_issues)
    if not benchmark_issues:
        issues.extend(_detect_deterministic_issues(source, final, final_path, benchmark))

    return _build_review_payload(
        source_path=source_path,
        raw_path=raw_path,
        final_path=final_path,
        issues=issues,
        output_json=output_json,
        output_html=output_html,
        output_tsv=output_tsv,
        benchmark=benchmark,
        qa_payload=qa_payload,
        qa_report_path=qa_report_path,
    )


def _output_paths(args: argparse.Namespace) -> tuple[Path, Path, Path]:
    if args.out_prefix:
        prefix = Path(args.out_prefix)
        output_html = Path(args.output_html) if args.output_html else Path(str(prefix) + ".html")
        output_json = Path(args.output_json) if args.output_json else Path(str(prefix) + ".json")
        output_tsv = Path(args.output_tsv) if args.output_tsv else Path(str(prefix) + ".tsv")
        return output_html, output_json, output_tsv

    missing = [
        name
        for name, value in (
            ("--output-html", args.output_html),
            ("--output-json", args.output_json),
            ("--output-tsv", args.output_tsv),
        )
        if not value
    ]
    if missing:
        raise ValueError("Missing output paths: " + ", ".join(missing))
    return Path(args.output_html), Path(args.output_json), Path(args.output_tsv)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Build flagged subtitle cue review pack.")
    parser.add_argument("--source", required=True, help="Source English SRT/VTT path.")
    parser.add_argument("--raw", default=None, help="Raw Turkish SRT path. Optional for benchmark mode.")
    parser.add_argument("--final", required=True, help="Final Turkish SRT path.")
    parser.add_argument("--qa", default=None, help="QA report JSON or benchmark JSON path.")
    parser.add_argument("--qa-report", default=None, help="Explicit qa_subtitle.py report JSON path.")
    parser.add_argument("--benchmark", default=None, help="Benchmark JSON path.")
    parser.add_argument("--out-prefix", default=None, help="Output prefix for .html/.json/.tsv files.")
    parser.add_argument("--output-html", default=None, help="Standalone HTML review output path.")
    parser.add_argument("--output-json", default=None, help="JSON review output path.")
    parser.add_argument("--output-tsv", default=None, help="TSV review output path.")
    return parser


def main() -> int:
    args = build_parser().parse_args()
    final_path = Path(args.final)
    if not final_path.exists():
        print(f"[error] final subtitle not found: {final_path}")
        return 2

    try:
        output_html, output_json, output_tsv = _output_paths(args)

        if args.benchmark:
            benchmark_path = Path(args.benchmark)
            if not benchmark_path.exists():
                raise FileNotFoundError(f"benchmark not found: {benchmark_path}")
            benchmark_payload = _read_json(benchmark_path)
            raw_candidates = []
            raw_candidates.extend(_candidate_intermediate_paths(benchmark_payload, final_path.parent, "raw-tr.srt"))
            raw_candidates.extend(_candidate_intermediate_paths(benchmark_payload, Path("output"), "raw-tr.srt"))
            raw_path = _resolve_existing_optional(args.raw, raw_candidates, "raw Turkish SRT")
            qa_report_path = Path(args.qa_report) if args.qa_report else None
            if qa_report_path and not qa_report_path.exists():
                raise FileNotFoundError(f"QA report not found: {qa_report_path}")
            review = build_benchmark_review_pack(
                source_path=Path(args.source),
                raw_path=raw_path,
                final_path=final_path,
                benchmark_path=benchmark_path,
                output_json=output_json,
                output_html=output_html,
                output_tsv=output_tsv,
                qa_report_path=qa_report_path,
            )
        else:
            qa_report_path, benchmark_payload = _resolve_qa_report(args.qa, args.qa_report, final_path)
            raw_candidates = []
            raw_candidates.extend(_candidate_intermediate_paths(benchmark_payload, final_path.parent, "raw-tr.srt"))
            raw_candidates.extend(_candidate_intermediate_paths(benchmark_payload, Path("output"), "raw-tr.srt"))
            raw_path = _resolve_existing(args.raw, raw_candidates, "raw Turkish SRT")
            review = build_review_pack(
                source_path=Path(args.source),
                raw_path=raw_path,
                final_path=final_path,
                qa_report_path=qa_report_path,
                output_json=output_json,
                output_html=output_html,
                output_tsv=output_tsv,
            )
    except Exception as exc:
        print(f"[error] review pack failed: {exc}")
        return 2

    summary = review["summary"]
    print(f"[ok] review json wrote: {output_json}")
    print(f"[ok] review html wrote: {output_html}")
    print(f"[ok] review tsv wrote: {output_tsv}")
    print(f"[ok] total cues: {summary['total_cues']}")
    print(f"[ok] flagged cues: {summary['flagged_cues']}")
    print(f"[ok] critical issues: {summary['critical_issues']}")
    print(f"[ok] warnings: {summary['warnings']}")
    print(f"[ok] mojibake warnings: {summary['mojibake_warnings']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
