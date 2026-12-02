# Sali Cinema Local AI Subtitle Lab

This folder is isolated from the main React/Node app. It only tests local subtitle translation.

## Goal

Translate `.srt` or `.vtt` subtitle files to Turkish while preserving:

- cue count
- cue order
- cue ids / SRT indexes
- timestamps
- empty cue blocks
- valid SRT output

First version uses only NLLB. Qwen polish, Faster-Whisper transcription, and app integration are intentionally left for later.

## Model

Default model:

```text
OpenNMT/nllb-200-3.3B-ct2-int8
```

This is a CTranslate2 int8 build of NLLB-200 3.3B. It is safer for an RTX 4060 than the raw `facebook/nllb-200-3.3B` Transformers model.

Important: first run downloads a large model into the Hugging Face cache. The first command can take a long time depending on disk and internet speed. Later runs reuse the cache.

The OpenNMT CT2 repo may not include `sentencepiece.bpe.model`. If it is missing, the CLI downloads only the tokenizer model from `facebook/nllb-200-3.3B` via `allow_patterns`, not the raw 3.3B weights.

## Setup

PowerShell:

```powershell
cd C:\Users\PC\Desktop\sali_cinema_keyboard_fixed_clean\services\ai-subtitle-local
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

## Test Command

CUDA:

```powershell
.\.venv\Scripts\python.exe translate_subtitle.py --input test_samples/sample.en.srt --output output/sample.ai-tr.srt --source eng_Latn --target tur_Latn --model OpenNMT/nllb-200-3.3B-ct2-int8 --device cuda
```

CPU fallback:

```powershell
.\.venv\Scripts\python.exe translate_subtitle.py --input test_samples/sample.en.srt --output output/sample.ai-tr.srt --source eng_Latn --target tur_Latn --model OpenNMT/nllb-200-3.3B-ct2-int8 --device cpu
```

CPU works but can be very slow with the 3.3B model.

If CUDA starts but translation fails with `cublas64_12.dll is not found or cannot be loaded`, the script automatically switches to CPU. For real CUDA speed on RTX 4060, install the matching NVIDIA CUDA runtime/cuBLAS libraries later.

## CUDA Check

CTranslate2 GPU mode requires the CUDA 12 runtime. If `cublas64_12.dll` cannot be found, CUDA 12 is either not installed or its `bin` folder is not in `PATH`.

Typical CUDA 12 `bin` path:

```text
C:\Program Files\NVIDIA GPU Computing Toolkit\CUDA\v12.x\bin
```

Run the local diagnostic:

```powershell
.\.venv\Scripts\python.exe check_cuda.py
```

## Current Boundaries

- No dubbing.
- No video processing.
- No player integration.
- No `server.mjs` changes.
- No React/Vite changes.
- Input English, output Turkish SRT.
