from __future__ import annotations

import argparse
import importlib
import json
import py_compile
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from encoding_guard import scan_srt_for_mojibake
from subtitle_io import read_subtitle, validate_structure


ROOT = Path(__file__).resolve().parent
REPORTS_DIR = ROOT / "reports"

CORE_SCRIPTS = [
    "translate_subtitle.py",
    "polish_subtitle.py",
    "qa_subtitle.py",
    "process_subtitle.py",
    "review_subtitle.py",
    "add_correction.py",
    "subtitle_cache.py",
    "cache_subtitle.py",
    "subtitle_library.py",
    "batch_subtitles.py",
    "manifest_builder.py",
    "run_subtitle_season.py",
    "subtitle_preset.py",
]

CORE_MODULES = [Path(name).stem for name in CORE_SCRIPTS] + [
    "encoding_guard",
    "subtitle_io",
]

REQUIRED_DIRS = [
    "cache/subtitles",
    "configs/seasons",
    "configs/titles",
    "library/subtitles",
    "input_subtitles/the_wire_s05",
]

REQUIRED_FILES = {
    "season_config": "configs/seasons/the_wire_s05.json",
    "title_config": "configs/titles/the_wire.json",
    "library_index": "library/subtitles/index.json",
    "library_final": "library/subtitles/the_wire/season_05/episode_01/tr.ai.srt",
    "source_srt": "test_samples/real_episode.en.srt",
}

REASONING_PATTERNS = (
    "Thinking...",
    "<think>",
    "</think>",
    "I need to",
    "Okay, the user",
    "analysis:",
    "markdown",
)


class HealthReport:
    def __init__(self, smoke: bool = False) -> None:
        self.smoke = smoke
        self.checks: list[dict[str, Any]] = []
        self.started_at = datetime.now(timezone.utc)

    def add(self, name: str, ok: bool, message: str = "", **extra: Any) -> None:
        row = {
            "name": name,
            "ok": bool(ok),
            "message": message,
        }
        row.update(extra)
        self.checks.append(row)

    @property
    def ok(self) -> bool:
        return all(row["ok"] for row in self.checks)

    def as_json(self) -> dict[str, Any]:
        failed = [row for row in self.checks if not row["ok"]]
        return {
            "status": "ok" if self.ok else "fail",
            "mode": "smoke" if self.smoke else "full",
            "started_at": self.started_at.isoformat(),
            "finished_at": datetime.now(timezone.utc).isoformat(),
            "checks_total": len(self.checks),
            "checks_failed": len(failed),
            "checks": self.checks,
        }


def rel(path: Path) -> str:
    try:
        return str(path.relative_to(ROOT))
    except ValueError:
        return str(path)


def run_command(args: list[str], timeout: int = 60) -> tuple[bool, str, str, int]:
    result = subprocess.run(
        args,
        cwd=ROOT,
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        timeout=timeout,
    )
    return result.returncode == 0, result.stdout.strip(), result.stderr.strip(), result.returncode


def check_compile(report: HealthReport) -> None:
    if report.smoke:
        names = ["subtitle_preset.py", "run_subtitle_season.py", "subtitle_io.py", "encoding_guard.py"]
    else:
        names = CORE_SCRIPTS + ["encoding_guard.py", "subtitle_io.py", "health_check.py"]

    failed: list[str] = []
    for name in names:
        path = ROOT / name
        try:
            py_compile.compile(str(path), doraise=True)
        except Exception as exc:  # pragma: no cover - health tool reports exact error
            failed.append(f"{name}: {exc}")

    report.add(
        "python_compile",
        not failed,
        "all selected python files compile" if not failed else "compile errors found",
        files_checked=len(names),
        failures=failed,
    )


def check_imports(report: HealthReport) -> None:
    if report.smoke:
        names = ["subtitle_preset", "run_subtitle_season", "subtitle_io", "encoding_guard"]
    else:
        names = CORE_MODULES

    failed: list[str] = []
    for name in names:
        try:
            importlib.import_module(name)
        except Exception as exc:  # pragma: no cover - health tool reports exact error
            failed.append(f"{name}: {exc}")

    report.add(
        "python_import",
        not failed,
        "all selected python modules import" if not failed else "import errors found",
        modules_checked=len(names),
        failures=failed,
    )


def check_required_paths(report: HealthReport) -> None:
    missing_dirs = [path for path in REQUIRED_DIRS if not (ROOT / path).is_dir()]
    missing_files = [label for label, path in REQUIRED_FILES.items() if not (ROOT / path).is_file()]
    report.add(
        "required_paths",
        not missing_dirs and not missing_files,
        "required folders and files exist" if not missing_dirs and not missing_files else "missing required paths",
        missing_dirs=missing_dirs,
        missing_files=missing_files,
    )


def check_cache(report: HealthReport) -> None:
    cache_root = ROOT / "cache/subtitles"
    entries = [path for path in cache_root.iterdir() if path.is_dir()] if cache_root.exists() else []
    valid_entries = [path.name for path in entries if (path / "final.srt").is_file() and (path / "metadata.json").is_file()]
    report.add(
        "cache_entries",
        len(valid_entries) >= 1,
        "cache has at least one valid entry" if valid_entries else "no valid cache entry found",
        count=len(valid_entries),
        entries=valid_entries[:10],
    )


def _count_reasoning_leaks(text: str) -> list[str]:
    lowered = text.lower()
    found: list[str] = []
    for pattern in REASONING_PATTERNS:
        if pattern.lower() in lowered:
            found.append(pattern)
    return found


def check_library_final(report: HealthReport) -> None:
    source_path = ROOT / REQUIRED_FILES["source_srt"]
    final_path = ROOT / REQUIRED_FILES["library_final"]
    if not source_path.exists() or not final_path.exists():
        report.add("library_final_srt", False, "source or library final SRT missing")
        return

    source_cues = read_subtitle(source_path)
    final_cues = read_subtitle(final_path)
    structure_errors = validate_structure(source_cues, final_cues)
    mojibake = scan_srt_for_mojibake(final_path)
    final_text = "\n".join(cue.text for cue in final_cues)
    reasoning = _count_reasoning_leaks(final_text)
    cue_count_ok = len(final_cues) == 751

    report.add(
        "library_final_srt",
        cue_count_ok and not structure_errors and not mojibake and not reasoning,
        "library final SRT is clean" if cue_count_ok and not structure_errors and not mojibake and not reasoning else "library final SRT failed health checks",
        cue_count=len(final_cues),
        expected_cue_count=751,
        structure_errors=structure_errors,
        mojibake_warnings=mojibake[:20],
        reasoning_leaks=reasoning,
        file=rel(final_path),
    )


def check_preset_cli(report: HealthReport) -> None:
    tests = [
        ("preset_list", [sys.executable, "subtitle_preset.py", "list"], 30),
        ("preset_validate", [sys.executable, "subtitle_preset.py", "validate", "the_wire_s05"], 30),
        ("preset_dry_run_cache_hit", [sys.executable, "subtitle_preset.py", "dry-run", "the_wire_s05"], 90),
    ]
    for name, args, timeout in tests:
        ok, stdout, stderr, code = run_command(args, timeout=timeout)
        cache_hit_ok = True
        if name == "preset_dry_run_cache_hit":
            cache_hit_ok = "cache_hits=1" in stdout or '"cache_hits": 1' in stdout
        report.add(
            name,
            ok and cache_hit_ok,
            "ok" if ok and cache_hit_ok else "command failed or cache hit missing",
            exit_code=code,
            stdout_tail=stdout[-800:],
            stderr_tail=stderr[-800:],
        )


def write_reports(payload: dict[str, Any]) -> tuple[Path, Path]:
    REPORTS_DIR.mkdir(parents=True, exist_ok=True)
    json_path = REPORTS_DIR / "health_check.latest.json"
    md_path = REPORTS_DIR / "health_check.latest.md"
    json_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    lines = [
        "# Sali AI Subtitle Local Health Check",
        "",
        f"- Status: {payload['status']}",
        f"- Mode: {payload['mode']}",
        f"- Checks: {payload['checks_total']}",
        f"- Failed: {payload['checks_failed']}",
        "",
        "| Check | Status | Message |",
        "| --- | --- | --- |",
    ]
    for row in payload["checks"]:
        status = "OK" if row["ok"] else "FAIL"
        message = str(row.get("message", "")).replace("|", "\\|")
        lines.append(f"| {row['name']} | {status} | {message} |")
    lines.append("")
    md_path.write_text("\n".join(lines), encoding="utf-8")
    return json_path, md_path


def print_summary(payload: dict[str, Any], json_path: Path, md_path: Path) -> None:
    print(f"[health] status: {payload['status']}")
    print(f"[health] mode: {payload['mode']}")
    print(f"[health] checks: {payload['checks_total']} failed: {payload['checks_failed']}")
    for row in payload["checks"]:
        label = "ok" if row["ok"] else "fail"
        print(f"[{label}] {row['name']}: {row.get('message', '')}")
    print(f"[report] json: {json_path}")
    print(f"[report] md: {md_path}")


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Final health check for the local AI subtitle system.")
    parser.add_argument("--smoke", action="store_true", help="Run the safe smoke subset. Never starts long generation.")
    return parser


def main() -> int:
    args = build_parser().parse_args()
    report = HealthReport(smoke=args.smoke)

    check_compile(report)
    check_imports(report)
    check_required_paths(report)
    check_cache(report)
    check_library_final(report)
    check_preset_cli(report)

    payload = report.as_json()
    json_path, md_path = write_reports(payload)
    print_summary(payload, json_path, md_path)
    return 0 if report.ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
