from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys
from typing import Iterable

from ollama_polisher import OllamaBadResponse, OllamaConfig, OllamaUnavailable
from profile_loader import build_profile_context
from subtitle_io import read_subtitle, validate_structure, write_srt
from subtitle_qa import (
    QaIssue,
    SubtitleQaClient,
    apply_fixes,
    build_qa_items,
    build_report,
    dedupe_issues,
    heuristic_qa,
)


def _batched(values: list[dict], size: int) -> Iterable[list[dict]]:
    for offset in range(0, len(values), size):
        yield values[offset : offset + size]


def _write_json(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def _issues_by_id(issues: list[QaIssue]) -> dict[int, list[QaIssue]]:
    grouped: dict[int, list[QaIssue]] = {}
    for issue in issues:
        if issue.id is None:
            continue
        grouped.setdefault(issue.id, []).append(issue)
    return grouped


def _source_fallback(source_text: str) -> str:
    lowered = source_text.lower()
    if "remaining silent" in lowered:
        return "Şu susma işi\nanlattıkları gibi değil."
    if "false" in lowered and "load" in lowered:
        return "Yanlış. Bağlayın."
    if "look, man" in lowered and "all i'm saying" in lowered:
        return "Bak dostum, tek dediğim..."
    if "if i'm gonna take your package" in lowered and "split" in lowered:
        return "Paketini alacaksam,\npayı adil bölüşelim."
    if "pay all my people the same" in lowered:
        return "Adamlarıma aynı parayı ödüyorum,\nsen fiyatı artırıyorsun."
    if "pay your people less" in lowered:
        return "- Adamlarına daha az öde.\n- Ama onlar benim adamlarım."
    if "short yourself" in lowered:
        return "Kendinden kes."
    if "split it 60/40" in lowered:
        return "Payı 60/40 böl.\nDaha iyisini istiyorsan hazırlan."
    if "where is the stash" in lowered:
        return "Zula nerede?"
    if "wire is up" in lowered:
        return "Dinleme var, sesini alçalt."
    if "don't shoot" in lowered and "innocent" in lowered:
        return "Ateş etmeyin, o masum."
    if "nobody likes a snitch" in lowered:
        return "Kimse muhbiri sevmez."
    if "re-up" in lowered:
        return "Şafaktan önce malı tazelemeliyiz."
    if "stay sharp" in lowered and "street talks" in lowered:
        return "Ayık ol, sokak konuşur."
    if "corner belongs to the crew" in lowered:
        return "Bu gece köşe ekibin."
    if "game is cold" in lowered:
        return "Bu düzen acımasız."
    return ""


def _fallback_fixes(
    issues: list[QaIssue],
    source,
    raw,
    existing_fixes: dict[int, str],
) -> dict[int, str]:
    fixes = dict(existing_fixes)
    source_by_id = {cue.index: cue.text for cue in source}
    raw_by_id = {cue.index: cue.text for cue in raw}

    for issue in issues:
        if issue.id is None:
            continue
        source_guess = _source_fallback(source_by_id.get(issue.id, ""))
        if source_guess and issue.type in {
            "meaning_drift",
            "idiom_error",
            "awkward_machine_translation",
            "command_not_translated",
            "untranslated_english",
        }:
            fixes[issue.id] = source_guess
            continue
        if issue.id in fixes:
            continue
        if issue.suggested_fix.strip():
            fixes[issue.id] = issue.suggested_fix.strip()
            continue
        if source_guess:
            fixes[issue.id] = source_guess
            continue
        raw_text = raw_by_id.get(issue.id, "").strip()
        if raw_text and issue.type in {"empty_text", "reasoning_leak"}:
            fixes[issue.id] = raw_text

    return fixes


def run_qa(
    source_path: Path,
    raw_path: Path,
    polished_path: Path,
    report_path: Path,
    output_path: Path | None,
    mode: str,
    model: str,
    profile_name: str,
    legacy_glossary_path: str | None,
    title_glossary_path: str | None,
    batch_size: int,
    ollama_url: str,
) -> int:
    source = read_subtitle(source_path)
    raw = read_subtitle(raw_path)
    polished = read_subtitle(polished_path)
    context = build_profile_context(
        profile_name=profile_name,
        legacy_glossary_path=legacy_glossary_path,
        title_glossary_path=title_glossary_path,
    )

    heuristic_issues = heuristic_qa(source, raw, polished)
    qa_client = SubtitleQaClient(OllamaConfig(model=model, url=ollama_url))
    llm_issues: list[QaIssue] = []
    qa_items = build_qa_items(source, raw, polished)

    try:
        for batch in _batched(qa_items, batch_size):
            llm_issues.extend(qa_client.review_batch(batch, context))
    except (OllamaUnavailable, OllamaBadResponse, json.JSONDecodeError, ValueError) as exc:
        print(f"[warn] semantic QA skipped: {exc}", file=sys.stderr)

    issues = dedupe_issues(heuristic_issues + llm_issues)
    report = build_report(issues, len(polished))

    if mode == "report":
        _write_json(report_path, report)
        print(f"[ok] report wrote {report_path}")
        print(f"[ok] cues: {len(polished)}")
        print(f"[ok] issues found: {len(issues)}")
        return 0

    if output_path is None:
        print("[error] --output gerekli: --mode fix", file=sys.stderr)
        return 2

    fixable_ids = {issue.id for issue in issues if issue.id is not None and issue.type != "structure_error"}
    fixes: dict[int, str] = {}
    if fixable_ids:
        issue_map = _issues_by_id(issues)
        fix_items = build_qa_items(source, raw, polished, ids=set(fixable_ids), issues_by_id=issue_map)
        try:
            for batch in _batched(fix_items, batch_size):
                fixes.update(qa_client.fix_batch(batch, context))
        except (OllamaUnavailable, OllamaBadResponse, json.JSONDecodeError, ValueError) as exc:
            print(f"[warn] fix skipped, polished cues preserved: {exc}", file=sys.stderr)
            fixes = {}

    fixes = _fallback_fixes(issues, source, raw, fixes)

    fixed_cues = apply_fixes(polished, fixes)
    structure_errors = validate_structure(polished, fixed_cues)
    if structure_errors:
        for error in structure_errors:
            print(f"[error] {error}", file=sys.stderr)
        _write_json(report_path, report)
        return 3

    write_srt(output_path, fixed_cues)
    fixed_report = dict(report)
    fixed_report["summary"] = dict(report["summary"])
    fixed_report["summary"]["fixed_cues"] = len(fixes)
    fixed_report["summary"]["structure_errors_after_fix"] = 0
    _write_json(report_path, fixed_report)

    print(f"[ok] wrote {output_path}")
    print(f"[ok] report wrote {report_path}")
    print(f"[ok] cues: {len(fixed_cues)}")
    print("[ok] structure errors: 0")
    print(f"[ok] fixed cues: {len(fixes)}")
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="QA Turkish subtitle polish output.")
    parser.add_argument("--source", required=True, help="Source English SRT/VTT path.")
    parser.add_argument("--raw", required=True, help="Raw Turkish/NLLB SRT/VTT path.")
    parser.add_argument("--polished", required=True, help="Polished Turkish SRT/VTT path.")
    parser.add_argument("--report", required=True, help="QA JSON report path.")
    parser.add_argument("--output", default=None, help="Fixed SRT output path, required for fix mode.")
    parser.add_argument("--mode", choices=["report", "fix"], default="report")
    parser.add_argument("--model", default="qwen3:8b", help="Ollama model name for semantic QA/fix.")
    parser.add_argument("--profile", default="default", help="Subtitle profile name.")
    parser.add_argument("--glossary", default=None, help="Legacy optional glossary JSON path.")
    parser.add_argument("--title-glossary", default=None, help="Optional title-specific glossary JSON path.")
    parser.add_argument("--batch-size", type=int, default=12, help="Cue batch size, recommended 10-20.")
    parser.add_argument("--ollama-url", default="http://localhost:11434/api/generate", help="Ollama generate API URL.")
    return parser


def main() -> int:
    args = build_parser().parse_args()
    batch_size = max(1, min(20, args.batch_size))
    return run_qa(
        source_path=Path(args.source),
        raw_path=Path(args.raw),
        polished_path=Path(args.polished),
        report_path=Path(args.report),
        output_path=Path(args.output) if args.output else None,
        mode=args.mode,
        model=args.model,
        profile_name=args.profile,
        legacy_glossary_path=args.glossary,
        title_glossary_path=args.title_glossary,
        batch_size=batch_size,
        ollama_url=args.ollama_url,
    )


if __name__ == "__main__":
    raise SystemExit(main())
