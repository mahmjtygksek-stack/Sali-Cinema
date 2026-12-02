from __future__ import annotations

import ctypes.util
import os
import platform
import subprocess
import sys
from pathlib import Path


def print_header(title: str) -> None:
    print(f"\n== {title} ==")


def find_on_path(filename: str) -> list[str]:
    matches: list[str] = []
    for entry in os.environ.get("PATH", "").split(os.pathsep):
        if not entry:
            continue
        candidate = Path(entry) / filename
        if candidate.exists():
            matches.append(str(candidate))
    return matches


def try_load_windows_dll(filename: str) -> tuple[bool, str]:
    if platform.system().lower() != "windows":
        return True, "non-windows"
    try:
        __import__("ctypes").WinDLL(filename)
        return True, "loaded"
    except Exception as exc:
        return False, str(exc)


def get_nvidia_smi_lines() -> list[str]:
    try:
        result = subprocess.run(
            [
                "nvidia-smi",
                "--query-gpu=name,driver_version,memory.total",
                "--format=csv,noheader",
            ],
            check=False,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
        )
    except FileNotFoundError:
        return ["nvidia-smi bulunamadi."]

    output = (result.stdout or result.stderr or "").strip()
    if not output:
        return [f"nvidia-smi bos cikti. exit={result.returncode}"]
    return output.splitlines()


def main() -> int:
    print_header("Python")
    print(f"executable: {sys.executable}")
    print(f"version: {platform.python_version()}")
    print(f"platform: {platform.platform()}")

    print_header("CTranslate2")
    try:
        import ctranslate2
    except Exception as exc:
        print("[error] ctranslate2 import edilemedi.")
        print(f"detail: {exc}")
        return 2

    print("import: ok")
    print(f"version: {getattr(ctranslate2, '__version__', 'unknown')}")

    print_header("CUDA DLL / PATH")
    cublas_matches = find_on_path("cublas64_12.dll")
    cudart_matches = find_on_path("cudart64_12.dll")
    print(f"cublas64_12.dll on PATH: {len(cublas_matches)}")
    for match in cublas_matches[:5]:
        print(f"  - {match}")
    print(f"cudart64_12.dll on PATH: {len(cudart_matches)}")
    for match in cudart_matches[:5]:
        print(f"  - {match}")

    ctypes_cublas = ctypes.util.find_library("cublas64_12")
    print(f"ctypes find cublas64_12: {ctypes_cublas or 'not found'}")
    cublas_loaded, cublas_detail = try_load_windows_dll("cublas64_12.dll")
    cudart_loaded, cudart_detail = try_load_windows_dll("cudart64_12.dll")
    print(f"WinDLL cublas64_12.dll: {'ok' if cublas_loaded else 'missing'}")
    if not cublas_loaded:
        print(f"  detail: {cublas_detail}")
    print(f"WinDLL cudart64_12.dll: {'ok' if cudart_loaded else 'missing'}")
    if not cudart_loaded:
        print(f"  detail: {cudart_detail}")

    print_header("NVIDIA")
    for line in get_nvidia_smi_lines():
        print(line)

    print_header("CUDA Device")
    try:
        device_count = ctranslate2.get_cuda_device_count()
        print(f"cuda device count: {device_count}")
    except Exception as exc:
        print("[warn] CUDA device count okunamadi.")
        print(f"detail: {exc}")
        device_count = 0

    if device_count <= 0:
        print("[warn] CUDA device gorunmuyor. CPU fallback kullanilacak.")
        print("Kontrol et: NVIDIA driver kurulu mu, GPU destekli mi, CUDA runtime PATH icinde mi?")
        return 1

    print("[ok] CTranslate2 CUDA device goruyor.")

    if platform.system().lower() == "windows" and (not cublas_loaded or not cudart_loaded):
        print("[error] CUDA device gorunuyor ama CUDA 12 runtime DLL'leri yuklenemiyor.")
        print("Bu durumda CTranslate2 GPU cevirisi baslarken cublas64_12.dll hatasi verebilir.")
        print("Cozum: CUDA 12 runtime kur veya CUDA 12 bin klasorunu PATH'e ekle.")
        print(r"Ornek PATH: C:\Program Files\NVIDIA GPU Computing Toolkit\CUDA\v12.x\bin")
        return 3

    print_header("Runtime Smoke Test")
    try:
        # This intentionally points to a non-model folder. If CUDA DLLs are missing,
        # CTranslate2 usually fails before model validation and exposes the real runtime error.
        ctranslate2.Translator(str(Path(__file__).parent), device="cuda")
    except Exception as exc:
        message = str(exc)
        if "cublas64_12.dll" in message or "cudart64_12.dll" in message:
            print("[error] CUDA 12 runtime/cuBLAS DLL bulunamadi.")
            print(f"detail: {message}")
            print("Cozum: CUDA 12 bin klasorunu PATH'e ekle veya CUDA 12 runtime kur.")
            print(r"Ornek PATH: C:\Program Files\NVIDIA GPU Computing Toolkit\CUDA\v12.x\bin")
            return 3

        print("[info] CUDA DLL yukleme hatasi gorulmedi.")
        print("[info] Model yuklenmedigi icin smoke test burada durdu; bu beklenen olabilir.")
        print(f"detail: {message}")
        return 0

    print("[ok] CUDA translator smoke test beklenmedik sekilde model hatasi vermeden acti.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
