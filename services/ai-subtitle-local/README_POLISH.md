# Sali AI Subtitle Local Pro - Qwen Polish Lab

Bu klasor ana Sali Cinema uygulamasindan izoledir. React/Vite, `server.mjs` ve player entegrasyonuna dokunmaz.

## Amac

NLLB ile uretilen ham Turkce SRT dosyasini, cue id, timestamp ve sirayi bozmadan daha dogal ve altyazi dostu Turkceye duzeltir.

## Gerekenler

1. Ollama kurulu olmali.
2. Ollama servisinin acik olmasi gerekir:

```powershell
ollama serve
```

3. Varsayilan model:

```powershell
ollama pull qwen3:8b
```

Model buyuktur. Ilk calistirmada indirme uzun surebilir.

## Komut

Lab klasorunde:

```powershell
.\.venv\Scripts\python.exe polish_subtitle.py --input output/sample.ai-tr.cuda.srt --source test_samples/sample.en.srt --output output/sample.ai-tr.polished.srt --model qwen3:8b --glossary glossaries/the_wire.json
```

Model degistirmek icin:

```powershell
.\.venv\Scripts\python.exe polish_subtitle.py --input output/sample.ai-tr.cuda.srt --source test_samples/sample.en.srt --output output/sample.ai-tr.polished.srt --model qwen2.5:7b --glossary glossaries/the_wire.json
```

## Garanti Edilen Yapilar

- Cue sayisi degismez.
- Cue id degismez.
- Timestamp degismez.
- Cikti gecerli SRT olur.
- LLM bir cue icin bozuk JSON veya bos metin dondururse o cue ham Turkce haliyle korunur.
- Ollama kapaliysa temiz hata mesaji basilir.

## Test Ornekleri

The Wire tarzi sozluk testi:

```powershell
.\.venv\Scripts\python.exe polish_subtitle.py --input output/the_wire_slang.raw-tr.srt --source test_samples/the_wire_slang.en.srt --output output/the_wire_slang.polished.srt --model qwen3:8b --glossary glossaries/the_wire.json
```

## Notlar

- `source` dosyasi sadece baglam icindir. Degistirilen dosya `input` icindeki ham Turkce altyazidir.
- Batch boyutu varsayilan 12 cue'dur. 10-20 arasi onerilir.
- Qwen bazen dusunme/markdown kalintisi yazabilir; script JSON parse etmeden once bunlari temizler.
- Gercek bolum modunda her cue icin onceki/sonraki cue baglami modele verilir; cikti yine sadece mevcut cue id'leri icin JSON olur.
- Crime/The Wire profili literal deyim, polis komutu, sokak dili ve asiri resmi Turkceyi daha agresif duzeltir.
