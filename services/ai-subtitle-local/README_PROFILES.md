# Sali AI Subtitle Profiles

Bu sistem sadece lokal altyazi lab icindir. Ana React/Vite uygulamasina, `server.mjs` dosyasina ve player entegrasyonuna dokunmaz.

## Mantik

Polish promptu su sirayla kurulur:

1. Base subtitle editor rules
2. Profile style rules
3. Profile glossary
4. Title-specific glossary

Glossary onceligi:

1. `--title-glossary`
2. `--glossary` legacy parametresi
3. `glossaries/profile/<profile>.json`
4. global/default glossary

## Profile Kullanimi

Crime slang + The Wire title glossary:

```powershell
.\.venv\Scripts\python.exe polish_subtitle.py --input output/the_wire_slang.raw-tr.srt --source test_samples/the_wire_slang.en.srt --output output/the_wire_slang.profile-crime.srt --model qwen3:8b --profile crime_slang --title-glossary glossaries/title/the_wire.json
```

Default polish:

```powershell
.\.venv\Scripts\python.exe polish_subtitle.py --input output/sample.ai-tr.cuda.srt --source test_samples/sample.en.srt --output output/sample.profile-default.srt --model qwen3:8b --profile default
```

Eski `--glossary` hala calisir:

```powershell
.\.venv\Scripts\python.exe polish_subtitle.py --input output/the_wire_slang.raw-tr.srt --source test_samples/the_wire_slang.en.srt --output output/the_wire_slang.legacy.srt --model qwen3:8b --glossary glossaries/the_wire.json
```

## Eklenen Profiller

- `default`
- `crime_slang`
- `police_drama`
- `mafia`
- `drug_cartel`
- `superhero`
- `sci_fi`
- `fantasy`
- `comedy`
- `historical`
- `war`
- `legal_drama`
- `medical_drama`
- `anime`

## Guvenlik

- Cue sayisi degismez.
- Cue id degismez.
- Timestamp degismez.
- Bozuk JSON gelirse ilgili batch ham Turkce olarak korunur.
- Ollama/Qwen thinking temizleme ve JSON object/array parser devam eder.
