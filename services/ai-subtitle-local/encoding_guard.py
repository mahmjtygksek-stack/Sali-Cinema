from __future__ import annotations

import argparse
from dataclasses import replace
from pathlib import Path
import re
from typing import Any

from subtitle_io import SubtitleCue, read_subtitle, write_srt


KNOWN_MOJIBAKE_REPLACEMENTS: tuple[tuple[str, str], ...] = (
    ("�imdi", "Şimdi"),
    ("�imdi,", "Şimdi,"),
    ("a��klamad�n", "açıklamadın"),
    ("A��klamad�n", "Açıklamadın"),
    ("a��klama", "açıklama"),
    ("A��klama", "Açıklama"),
    ("Yanl??", "Yanl\u0131\u015f"),
    ("Ba?lay?n", "Ba\u011flay\u0131n"),
    ("Anla??ld?", "Anla\u015f\u0131ld\u0131"),
    ("Anla??ld?.", "Anla\u015f\u0131ld\u0131."),
    ("Ay?k", "Ay\u0131k"),
    ("?u", "\u015eu"),
    ("?ki", "\u0130ki"),
    ("?ok", "\u00e7ok"),
    ("i?i", "i\u015fi"),
    ("i?e", "i\u015fe"),
    ("i?,", "i\u015f,"),
    ("i?.", "i\u015f."),
    ("anlatt?klar?", "anlatt\u0131klar\u0131"),
    ("anlat?ld???", "anlat\u0131ld\u0131\u011f\u0131"),
    ("de?il", "de\u011fil"),
    ("b?y?k", "b\u00fcy\u00fck"),
    ("b?y?d?k?e", "b\u00fcy\u00fcd\u00fck\u00e7e"),
    ("k?zartmas?", "k\u0131zartmas\u0131"),
    ("Nabz?m?", "Nabz\u0131m\u0131"),
    ("At?yor", "At\u0131yor"),
    ("silah?n", "silah\u0131n"),
    ("oldu?unu", "oldu\u011funu"),
    ("s?yl?yorsa", "s\u00f6yl\u00fcyorsa"),
    ("s?yl?yor", "s\u00f6yl\u00fcyor"),
    ("s?yler", "s\u00f6yler"),
    ("ger?e?i", "ger\u00e7e\u011fi"),
    ("yan?lmaz", "yan\u0131lmaz"),
    ("ko?u?turmalar", "ko\u015fu\u015fturmalar"),
    ("ko?u?turma", "ko\u015fu\u015fturma"),
    ("ko\u015fu?turma", "ko\u015fu\u015fturma"),
    ("ko\u015eu?turma", "ko\u015fu\u015fturma"),
    ("kazand?r?yor", "kazand\u0131r\u0131yor"),
    ("pay?", "pay\u0131"),
    ("Pay?", "Pay\u0131"),
    ("b?l??elim", "b\u00f6l\u00fc\u015felim"),
    ("g?zel", "g\u00fczel"),
    ("k?za", "k\u0131za"),
    ("su?tan", "su\u00e7tan"),
    ("su? dehas?", "su\u00e7 dehas\u0131"),
    ("su? ustas?", "su\u00e7 ustas\u0131"),
    ("anl?yorsan", "anl\u0131yorsan"),
    ("Orta??n", "Orta\u011f\u0131n"),
    ("orta??n", "orta\u011f\u0131n"),
    ("al?yorum", "al\u0131yorum"),
    ("B?lb?l", "B\u00fclb\u00fcl"),
    ("b?lb?l", "b\u00fclb\u00fcl"),
    ("?t?yor", "\u00f6t\u00fcyor"),
    ("?stlen", "\u00fcstlen"),
    ("Dinlenme odas?na", "Dinlenme odas\u0131na"),
    ("B?t?n", "B\u00fct\u00fcn"),
    ("inan?r", "inan\u0131r"),
    ("Paketimi alacaksan, pay? adil b?l??elim.", "Paketimi alacaksan, pay\u0131 adil b\u00f6l\u00fc\u015felim."),
)

MOJIBAKE_GENERIC_RE = re.compile(
    r"(\ufffd|[A-Za-z\u00c7\u011e\u0130\u00d6\u015e\u00dc\u00e7\u011f\u0131\u00f6\u015f\u00fc]\?[A-Za-z\u00c7\u011e\u0130\u00d6\u015e\u00dc\u00e7\u011f\u0131\u00f6\u015f\u00fc]|\?[A-Za-z\u00c7\u011e\u0130\u00d6\u015e\u00dc\u00e7\u011f\u0131\u00f6\u015f\u00fc])"
)


def detect_mojibake(text: str) -> list[str]:
    warnings: list[str] = []
    if "\ufffd" in text:
        warnings.append("replacement_character")
    for bad, _good in KNOWN_MOJIBAKE_REPLACEMENTS:
        if bad in text:
            warnings.append(bad)
    for match in MOJIBAKE_GENERIC_RE.finditer(text):
        token = match.group(0)
        if token not in warnings:
            warnings.append(token)
    return warnings


def clean_known_mojibake(text: str) -> str:
    cleaned = text
    for bad, good in KNOWN_MOJIBAKE_REPLACEMENTS:
        cleaned = cleaned.replace(bad, good)
    return cleaned


def assert_no_mojibake(text: str) -> None:
    warnings = detect_mojibake(text)
    if warnings:
        preview = ", ".join(warnings[:10])
        raise ValueError(f"mojibake detected: {preview}")


def scan_srt_for_mojibake(path: str | Path) -> list[dict[str, Any]]:
    warnings: list[dict[str, Any]] = []
    for cue in read_subtitle(path):
        found = detect_mojibake(cue.text)
        if found:
            warnings.append(
                {
                    "cue_id": cue.index,
                    "timestamp": f"{cue.start} --> {cue.end}",
                    "patterns": found,
                    "text": cue.text,
                }
            )
    return warnings


def clean_mojibake_in_cues(cues: list[SubtitleCue]) -> tuple[list[SubtitleCue], int]:
    cleaned_cues: list[SubtitleCue] = []
    changed = 0
    for cue in cues:
        cleaned_text = clean_known_mojibake(cue.text)
        if cleaned_text != cue.text:
            changed += 1
        cleaned_cues.append(replace(cue, text=cleaned_text))
    return cleaned_cues, changed


def clean_json_strings(value: Any) -> Any:
    if isinstance(value, str):
        return clean_known_mojibake(value)
    if isinstance(value, list):
        return [clean_json_strings(item) for item in value]
    if isinstance(value, dict):
        return {key: clean_json_strings(item) for key, item in value.items()}
    return value


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Scan or clean subtitle mojibake.")
    parser.add_argument("--scan", help="SRT/VTT file to scan for mojibake.")
    parser.add_argument("--clean", help="SRT/VTT file to clean.")
    parser.add_argument("--output", help="Output path for --clean.")
    return parser


def main() -> int:
    args = build_parser().parse_args()
    if args.scan:
        path = Path(args.scan)
        if not path.exists():
            print(f"[error] scan target not found: {path}")
            return 2
        warnings = scan_srt_for_mojibake(path)
        print(f"[ok] scanned: {path}")
        print(f"[ok] mojibake warnings: {len(warnings)}")
        for warning in warnings[:20]:
            print(f"[warn] cue {warning['cue_id']}: {', '.join(warning['patterns'])}")
        return 0

    if args.clean:
        if not args.output:
            print("[error] --clean requires --output")
            return 2
        input_path = Path(args.clean)
        output_path = Path(args.output)
        cues = read_subtitle(input_path)
        cleaned, changed = clean_mojibake_in_cues(cues)
        write_srt(output_path, cleaned)
        warnings = scan_srt_for_mojibake(output_path)
        print(f"[ok] wrote: {output_path}")
        print(f"[ok] cleaned cues: {changed}")
        print(f"[ok] mojibake warnings: {len(warnings)}")
        return 0

    print("[error] provide --scan or --clean")
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
