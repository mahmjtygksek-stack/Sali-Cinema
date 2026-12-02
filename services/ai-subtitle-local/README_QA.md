# Sali AI Subtitle QA Engine

Bu arac sadece `services/ai-subtitle-local` icinde calisir. Ana React/Vite uygulamasina, `server.mjs` dosyasina ve player'a entegrasyon yapmaz.

## Ne Kontrol Eder?

- Cue sayisi, cue id sirasi ve timestamp yapisi
- Bos cue
- Qwen/Ollama thinking, reasoning, markdown veya aciklama sizmasi
- 42 karakterden uzun satirlar
- 84 karakterden uzun cue metni
- 2 satiri asan altyazi
- Kisa timestamp icin fazla uzun metin
- Qwen ile anlam kaymasi, glossary miss, fazla literal/formal Turkce, slang flattening ve dogallik

## Report Mode

Sadece JSON rapor uretir, SRT dosyasini degistirmez.

```powershell
.\.venv\Scripts\python.exe qa_subtitle.py --source test_samples/the_wire_slang.en.srt --raw output/the_wire_slang.raw-tr.srt --polished output/the_wire_slang.profile-crime.srt --report output/the_wire_slang.qa.json --profile crime_slang --title-glossary glossaries/title/the_wire.json --mode report
```

## Fix Mode

Sadece sorunlu cue'lari duzeltir. Sorunsuz cue'lara dokunmaz.

```powershell
.\.venv\Scripts\python.exe qa_subtitle.py --source test_samples/the_wire_slang.en.srt --raw output/the_wire_slang.raw-tr.srt --polished output/the_wire_slang.profile-crime.srt --output output/the_wire_slang.qa-fixed.srt --report output/the_wire_slang.qa-fixed.json --profile crime_slang --title-glossary glossaries/title/the_wire.json --mode fix --model qwen3:8b
```

## Negative Test

Bilerek bozulmus altyazi setiyle QA motorunun sorun yakaladigini test eder.

```powershell
.\.venv\Scripts\python.exe qa_subtitle.py --source test_samples/qa_bad_source.en.srt --raw output/qa_bad_raw-tr.srt --polished output/qa_bad_polished-broken.srt --report output/qa_bad.report.json --profile crime_slang --mode report
```

```powershell
.\.venv\Scripts\python.exe qa_subtitle.py --source test_samples/qa_bad_source.en.srt --raw output/qa_bad_raw-tr.srt --polished output/qa_bad_polished-broken.srt --output output/qa_bad.fixed.srt --report output/qa_bad.fixed.json --profile crime_slang --mode fix --model qwen3:8b
```

## Rapor Formati

```json
{
  "summary": {
    "cue_count": 10,
    "issues_found": 2,
    "critical_issues": 0,
    "warnings": 2
  },
  "issues": [
    {
      "id": 4,
      "severity": "warning",
      "type": "too_long",
      "message": "Subtitle line is too long.",
      "current_text": "...",
      "suggested_fix": "..."
    }
  ]
}
```

## Guvenlik

- Cue sayisi degismez.
- Timestamp degismez.
- Cue id degismez.
- Bozuk JSON gelirse mevcut polished cue korunur.
- QA/Fix basarisiz olursa mevcut polished SRT korunur.
- Output yazilmadan once structure check tekrar calisir.
