from __future__ import annotations

from pathlib import Path

from process_subtitle import build_parser, process


def main() -> int:
    parser = build_parser()
    parser.description = "Benchmark the local AI subtitle pipeline on short or long SRT/VTT files."
    args = parser.parse_args()

    if not args.benchmark_report:
        output_path = Path(args.output)
        args.benchmark_report = str(output_path.with_name(f"{output_path.stem}.benchmark.json"))

    print(f"[info] benchmark report: {args.benchmark_report}")
    return process(args)


if __name__ == "__main__":
    raise SystemExit(main())
