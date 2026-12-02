from __future__ import annotations

from dataclasses import dataclass
import os
from pathlib import Path
import sys

import ctranslate2
from huggingface_hub import snapshot_download
import sentencepiece as spm


@dataclass(frozen=True)
class NllbConfig:
    model: str = "OpenNMT/nllb-200-3.3B-ct2-int8"
    device: str = "cuda"
    source: str = "eng_Latn"
    target: str = "tur_Latn"
    batch_size: int = 4
    max_input_tokens: int = 256
    max_new_tokens: int = 192


class NllbTranslator:
    def __init__(self, config: NllbConfig) -> None:
        self.config = config
        self.model_dir = Path(snapshot_download(repo_id=config.model))
        self.spm_path = self._find_sentencepiece_model(self.model_dir)
        self.sp = spm.SentencePieceProcessor()
        self.sp.load(str(self.spm_path))

        self.device = config.device
        try:
            self.translator = ctranslate2.Translator(str(self.model_dir), device=config.device)
        except Exception as exc:
            if config.device.lower() == "cuda":
                print(f"[warn] CUDA translator could not start, falling back to CPU: {exc}", file=sys.stderr)
                self.device = "cpu"
                self.translator = ctranslate2.Translator(str(self.model_dir), device="cpu")
            else:
                raise

    def _fallback_to_cpu(self, reason: Exception) -> None:
        if self.device.lower() == "cpu":
            raise reason
        print(f"[warn] CUDA translation failed, switching to CPU: {reason}", file=sys.stderr)
        self.device = "cpu"
        self.translator = ctranslate2.Translator(str(self.model_dir), device="cpu")

    @staticmethod
    def _find_sentencepiece_model(model_dir: Path) -> Path:
        preferred = [
            model_dir / "sentencepiece.bpe.model",
            model_dir / "spm.model",
            model_dir / "sentencepiece.model",
        ]
        for candidate in preferred:
            if candidate.exists():
                return candidate

        matches = list(model_dir.rglob("*.model"))
        if matches:
            return matches[0]

        tokenizer_repo = os.environ.get("NLLB_TOKENIZER_REPO", "facebook/nllb-200-3.3B")
        print(
            f"[info] SentencePiece model not found in CT2 repo. Downloading tokenizer from {tokenizer_repo}.",
            file=sys.stderr,
        )
        tokenizer_dir = Path(snapshot_download(
            repo_id=tokenizer_repo,
            allow_patterns=[
                "sentencepiece.bpe.model",
                "spm.model",
                "sentencepiece.model",
                "*.model",
            ],
        ))

        tokenizer_matches = [
            tokenizer_dir / "sentencepiece.bpe.model",
            tokenizer_dir / "spm.model",
            tokenizer_dir / "sentencepiece.model",
            *tokenizer_dir.rglob("*.model"),
        ]
        for candidate in tokenizer_matches:
            if candidate.exists():
                return candidate

        raise FileNotFoundError(f"SentencePiece model not found under {model_dir} or {tokenizer_repo}")

    def _encode(self, text: str) -> list[str]:
        pieces = self.sp.encode(text, out_type=str)
        pieces = pieces[: self.config.max_input_tokens]
        return [self.config.source, *pieces, "</s>"]

    def _decode(self, pieces: list[str]) -> str:
        cleaned = [
            piece for piece in pieces
            if piece not in {self.config.target, self.config.source, "</s>", "<s>"}
        ]
        return self.sp.decode(cleaned).strip()

    def translate_batch(self, texts: list[str]) -> list[str]:
        if not texts:
            return []

        source_tokens = [self._encode(text) for text in texts]
        target_prefix = [[self.config.target] for _ in source_tokens]
        try:
            results = self.translator.translate_batch(
                source_tokens,
                target_prefix=target_prefix,
                beam_size=4,
                max_decoding_length=self.config.max_new_tokens,
                replace_unknowns=True,
            )
        except Exception as exc:
            self._fallback_to_cpu(exc)
            results = self.translator.translate_batch(
                source_tokens,
                target_prefix=target_prefix,
                beam_size=4,
                max_decoding_length=self.config.max_new_tokens,
                replace_unknowns=True,
            )

        output: list[str] = []
        for result in results:
            hypothesis = result.hypotheses[0] if result.hypotheses else []
            output.append(self._decode(hypothesis))

        return output
