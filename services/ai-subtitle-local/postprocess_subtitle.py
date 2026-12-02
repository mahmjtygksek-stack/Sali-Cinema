from __future__ import annotations

import argparse
from dataclasses import dataclass
from pathlib import Path
import re
import textwrap

from encoding_guard import clean_known_mojibake, scan_srt_for_mojibake
from subtitle_io import SubtitleCue, clone_with_text, read_subtitle, validate_structure, write_srt


MAX_LINE_CHARS = 42
MAX_CUE_CHARS = 84

REASONING_RE = re.compile(
    r"(<think>|</think>|```|thinking\.{0,3}|i need to|okay,\s*the user|analysis|reasoning|return json|json only)",
    re.IGNORECASE,
)

COMMAND_EXACT = {
    "nah": "Yok.",
    "nah nah": "Yok, yok.",
    "roger that": "Anla\u015f\u0131ld\u0131.",
    "copy that": "Anla\u015f\u0131ld\u0131.",
    "ten hut": "Dikkat!",
    "stand by": "Beklemede kal.",
    "all right": "Tamam.",
    "okay": "Tamam.",
    "yeah": "Evet.",
    "nope": "Yok.",
    "shit": "Siktir.",
    "damn": "Lanet olsun.",
}

COMMAND_INLINE = (
    (re.compile(r"\broger that\.?\b", re.IGNORECASE), "Anla\u015f\u0131ld\u0131."),
    (re.compile(r"\bcopy that\.?\b", re.IGNORECASE), "Anla\u015f\u0131ld\u0131."),
    (re.compile(r"\bten[-\s]?hut!?\b", re.IGNORECASE), "Dikkat!"),
    (re.compile(r"\bstand by\.?\b", re.IGNORECASE), "Beklemede kal."),
)

ENGLISH_COMMAND_SCAN = re.compile(
    r"\b(nah|roger that|copy that|ten[-\s]?hut|stand by|all right|okay|yeah|nope)\b",
    re.IGNORECASE,
)

KNOWN_BAD_SCAN = re.compile(
    r"(yalan,\s*y\u00fckleyin|beni ikiye b\u00f6l|sessiz kalmak i\u015fi|su\u00e7 ustas\u0131|roger that|ten[-\s]?hut)",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class PostprocessStats:
    changed_cues: int
    command_fixes: int
    literal_fixes: int
    wrapped_cues: int
    reasoning_leaks: int
    english_command_leaks: int
    known_bad_patterns: int
    too_many_line_cues: int
    too_long_lines: int
    mojibake_warnings: int


def _flat(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip()


def _command_key(text: str) -> str:
    return re.sub(r"[^a-z]+", " ", text.lower()).strip()


def _cleanup_commands(text: str) -> tuple[str, int]:
    flat = _flat(text)
    key = _command_key(flat)
    if key in COMMAND_EXACT:
        return COMMAND_EXACT[key], 1

    changed = 0
    cleaned = text
    for pattern, replacement in COMMAND_INLINE:
        cleaned, count = pattern.subn(replacement, cleaned)
        changed += count
    return cleaned, changed


def _cleanup_known_literals(text: str) -> tuple[str, int]:
    cleaned = text
    changed = 0

    if re.search(r"beni ikiye b\u00f6l", cleaned, flags=re.IGNORECASE):
        cleaned = "Paketini alacaksam,\npay\u0131 adil b\u00f6l\u00fc\u015felim."
        changed += 1

    replacements = (
        (r"\bBu sessiz kalmak i\u015fi\b", "Bu susma meselesi"),
        (r"\bsessiz kalmak i\u015fi\b", "susma meselesi"),
        (r"\bsu\u00e7 ustas\u0131\b", "su\u00e7 dehas\u0131"),
        (r"\bRoger that\b", "Anla\u015f\u0131ld\u0131"),
        (r"\bTen[-\s]?hut\b", "Dikkat"),
    )
    for pattern, replacement in replacements:
        cleaned, count = re.subn(pattern, replacement, cleaned, flags=re.IGNORECASE)
        changed += count

    return cleaned, changed


def _best_split(text: str, width: int = MAX_LINE_CHARS) -> str:
    text = _flat(text)
    if len(text) <= width:
        return text

    split_candidates: list[tuple[int, int]] = []
    half = len(text) / 2
    for match in re.finditer(r"\s+", text):
        index = match.start()
        left = text[:index].strip()
        right = text[match.end() :].strip()
        if not left or not right:
            continue
        if len(left) > width or len(right) > width:
            continue
        punctuation_bonus = -8 if left[-1:] in ",.;:!?" else 0
        score = int(abs(index - half)) + punctuation_bonus
        split_candidates.append((score, index))

    if split_candidates:
        _, split_at = min(split_candidates, key=lambda item: item[0])
        return f"{text[:split_at].strip()}\n{text[split_at:].strip()}"

    wrapped = textwrap.wrap(text, width=width, break_long_words=False, break_on_hyphens=False)
    if len(wrapped) <= 2:
        return "\n".join(wrapped)
    return f"{wrapped[0]}\n{' '.join(wrapped[1:])}"


def _wrap_subtitle_text(text: str) -> tuple[str, bool]:
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    if 1 <= len(lines) <= 2 and all(len(line) <= MAX_LINE_CHARS for line in lines):
        return "\n".join(lines), False

    wrapped = _best_split(text)
    return wrapped, wrapped != text


def _scan(cues: list[SubtitleCue]) -> dict[str, int]:
    reasoning_leaks = 0
    english_command_leaks = 0
    known_bad_patterns = 0
    too_many_line_cues = 0
    too_long_lines = 0

    for cue in cues:
        text = cue.text
        if REASONING_RE.search(text):
            reasoning_leaks += 1
        if ENGLISH_COMMAND_SCAN.search(text):
            english_command_leaks += 1
        if KNOWN_BAD_SCAN.search(text):
            known_bad_patterns += 1

        lines = [line.strip() for line in text.splitlines() if line.strip()]
        if len(lines) > 2:
            too_many_line_cues += 1
        too_long_lines += sum(1 for line in lines if len(line) > MAX_LINE_CHARS)
        if len(_flat(text)) > MAX_CUE_CHARS:
            too_long_lines += 1

    return {
        "reasoning_leaks": reasoning_leaks,
        "english_command_leaks": english_command_leaks,
        "known_bad_patterns": known_bad_patterns,
        "too_many_line_cues": too_many_line_cues,
        "too_long_lines": too_long_lines,
    }


def postprocess_subtitle(
    input_path: Path,
    output_path: Path,
    reference_path: Path | None = None,
    profile: str = "default",
) -> tuple[int, PostprocessStats]:
    del profile
    original_cues = read_subtitle(reference_path) if reference_path else read_subtitle(input_path)
    input_cues = read_subtitle(input_path)

    processed: list[SubtitleCue] = []
    changed_cues = 0
    command_fixes = 0
    literal_fixes = 0
    wrapped_cues = 0

    for cue in input_cues:
        text = clean_known_mojibake(cue.text)
        cleaned, command_count = _cleanup_commands(text)
        cleaned, literal_count = _cleanup_known_literals(cleaned)
        cleaned, did_wrap = _wrap_subtitle_text(cleaned)
        cleaned = clean_known_mojibake(cleaned)

        command_fixes += command_count
        literal_fixes += literal_count
        wrapped_cues += 1 if did_wrap else 0
        if cleaned != cue.text:
            changed_cues += 1
        processed.append(clone_with_text(cue, cleaned))

    structure_errors = validate_structure(original_cues, processed)
    if structure_errors:
        for error in structure_errors:
            print(f"[error] postprocess structure error: {error}")
        return 3, PostprocessStats(changed_cues, command_fixes, literal_fixes, wrapped_cues, 0, 0, 0, 0, 0, 0)

    scan = _scan(processed)
    stats = PostprocessStats(
        changed_cues=changed_cues,
        command_fixes=command_fixes,
        literal_fixes=literal_fixes,
        wrapped_cues=wrapped_cues,
        reasoning_leaks=scan["reasoning_leaks"],
        english_command_leaks=scan["english_command_leaks"],
        known_bad_patterns=scan["known_bad_patterns"],
        too_many_line_cues=scan["too_many_line_cues"],
        too_long_lines=scan["too_long_lines"],
        mojibake_warnings=0,
    )

    if stats.reasoning_leaks:
        print(f"[error] postprocess blocked: reasoning leaks remain: {stats.reasoning_leaks}")
        return 3, stats
    if stats.english_command_leaks:
        print(f"[warn] english command-like text remains: {stats.english_command_leaks}")
    if stats.known_bad_patterns:
        print(f"[warn] known bad literal patterns remain: {stats.known_bad_patterns}")
    if stats.too_many_line_cues:
        print(f"[warn] cues with more than two lines: {stats.too_many_line_cues}")
    if stats.too_long_lines:
        print(f"[warn] long subtitle lines remain: {stats.too_long_lines}")

    write_srt(output_path, processed)
    mojibake_warnings = scan_srt_for_mojibake(output_path)
    if mojibake_warnings:
        print(f"[warn] mojibake warnings remain: {len(mojibake_warnings)}")
        stats = PostprocessStats(
            changed_cues=stats.changed_cues,
            command_fixes=stats.command_fixes,
            literal_fixes=stats.literal_fixes,
            wrapped_cues=stats.wrapped_cues,
            reasoning_leaks=stats.reasoning_leaks,
            english_command_leaks=stats.english_command_leaks,
            known_bad_patterns=stats.known_bad_patterns,
            too_many_line_cues=stats.too_many_line_cues,
            too_long_lines=stats.too_long_lines,
            mojibake_warnings=len(mojibake_warnings),
        )
    return 0, stats


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Deterministic subtitle final cleanup.")
    parser.add_argument("--input", required=True, help="Input Turkish SRT/VTT path.")
    parser.add_argument("--output", required=True, help="Cleaned output SRT path.")
    parser.add_argument("--reference", default=None, help="Optional reference subtitle for structure validation.")
    parser.add_argument("--profile", default="default", help="Profile name, reserved for deterministic profile rules.")
    return parser


def main() -> int:
    args = build_parser().parse_args()
    code, stats = postprocess_subtitle(
        input_path=Path(args.input),
        output_path=Path(args.output),
        reference_path=Path(args.reference) if args.reference else None,
        profile=args.profile,
    )
    if code != 0:
        return code
    print(f"[ok] wrote {args.output}")
    print("[ok] structure errors: 0")
    print(f"[ok] changed cues: {stats.changed_cues}")
    print(f"[ok] command fixes: {stats.command_fixes}")
    print(f"[ok] literal fixes: {stats.literal_fixes}")
    print(f"[ok] wrapped cues: {stats.wrapped_cues}")
    print(f"[ok] reasoning leaks: {stats.reasoning_leaks}")
    print(f"[ok] english command leaks: {stats.english_command_leaks}")
    print(f"[ok] mojibake warnings: {stats.mojibake_warnings}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
