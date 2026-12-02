# Autonomous Semantic Audit

Bu modül, mevcut Türkçe altyazıyı İngilizce kaynakla semantik birimler üzerinden karşılaştırır; yalnızca bağımsız doğrulamada puanı gerçekten yükselen düzeltmeleri uygular.

## Çalıştırma

Proje klasöründe:

```powershell
cd C:\Users\PC\Desktop\sali_cinema_keyboard_fixed_clean\services\ai-subtitle-local
.\.venv\Scripts\python.exe subtitle_preset.py autonomous-final-audit key_and_peele_s03 --episode 3 --apply --resume
```

Varsayılan güvenli ayarlar:

- Judge batch: `2`
- Candidate/arbiter batch: `1`
- Maksimum düzeltme turu: `2`
- İstek timeout: `300` saniye
- Geçersiz model cevabı için tekrar: `2`

Qwen 3 8B hâlâ JSON formatını bozarsa daha küçük judge batch kullan:

```powershell
.\.venv\Scripts\python.exe subtitle_preset.py autonomous-final-audit key_and_peele_s03 --episode 3 --judge-batch-size 1 --rewrite-batch-size 1 --response-retries 3 --apply --resume
```

Farklı modeller kuruluysa roller ayrılabilir:

```powershell
.\.venv\Scripts\python.exe subtitle_preset.py autonomous-final-audit key_and_peele_s03 --episode 3 --candidate-model qwen3:8b --judge-model MODEL_ADI --arbiter-model MODEL_ADI --apply --resume
```

## Güvenlik davranışı

- Geçersiz eski cache cevapları otomatik olarak reddedilir.
- Yeni cache fingerprint'i prompt sürümünü, model adını, aşamayı ve gerçek prompt hash'ini içerir.
- Batch cevabı eksikse eksik semantik birimler tek tek yeniden denenir.
- Bütün semantik birimler judge tarafından kontrol edilmeden `--apply` final SRT'yi değiştirmez.
- Uygulamadan önce yedek alınır.
- Cue sayısı, ID, timestamp, sıra, boş blok, model açıklaması, İngilizce kalıntı ve mojibake kontrol edilir.
- Doğrulama başarısızsa dosya yazılmaz; yazma sonrası hata olursa yedek geri yüklenir.

## Resume

Ara çıktılar burada tutulur:

```text
work/autonomous_audit/key_and_peele/season_03/episode_03/
```

İş yarıda kalırsa aynı komutu `--resume` ile tekrar çalıştır. Geçerli cache dosyaları kullanılır; geçersiz olanlar yeniden üretilir.

## Raporlar

```text
output/audit/key_and_peele_s03e03.autonomous_audit.json
output/audit/key_and_peele_s03e03.autonomous_audit.md
```

Canlı ilerleme özeti:

```text
work/autonomous_audit/key_and_peele/season_03/episode_03/progress.json
```

Rapor durumu:

- `ok`: Tüm semantik birimler kontrol edildi ve final yapı geçerli.
- `partial`: Bazı model cevapları tamamlanamadı; final SRT uygulanmaz. `--resume` ile devam et.
- `blocked`: Yapısal doğrulama başarısız; final SRT yazılmaz.
