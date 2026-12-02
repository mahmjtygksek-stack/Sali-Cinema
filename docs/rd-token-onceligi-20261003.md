# RD Token önceliği düzeltmesi — 2026-10-03

## Değişiklik
- `server.mjs`: `getBearerToken` dolu manuel anahtarı öncelikli seçer. Boş, whitespace veya string olmayan girişte kayıtlı `REAL_DEBRID_TOKEN` kullanılır; iki değer de yoksa mevcut eksik-token hatası korunur.
- Aynı yardımcı fonksiyonu kullanan search, resolve ve stream refresh tutarlı şekilde seçilen anahtarı kullanır. Geçersiz manuel anahtarda başka hesaba sessiz geçiş yapılmaz.
- UI, IPC ve endpoint sözleşmeleri korunur. Manuel anahtar config'e veya kaynak kaydına yazılmaz.
- `scripts/test-rd-token-priority.cjs`: aktif helper ve gerçek route/refresh handler'ları sentetik bağımlılıklarla çalıştırılır; gerçek ağ/config erişimi yoktur.

## Doğrulama
- Eski kurulu 1.0.99 paketi manuel öncelik assertion'ında beklenen şekilde FAIL; kök neden yeniden üretildi.
- Kaynak, hazırlanan paket ve kurulan paket: **23 hedefli vaka PASS**. Manuel öncelik, boş alan fallback, eksik token, invalid token, personal media bypass, bölüm bağlamı ve stream refresh kontrol edildi.
- Server/test syntax ve dar diff kontrolü PASS.
- Masaüstü arşivindeki 12.426 dosyanın hash/boyut/unpack durumu doğrulandı; yalnız `server.mjs` değişti.
- Canlı masaüstü backend'i 1.0.99/desktop-unified; port 3210 kurulu `SaliCinema.exe` tarafından sunuluyor. Kurulu server kaynakla birebir aynı; boş-link isteği upstream/kayıt yapmadan 400 dönüyor.

## Masaüstüne uygulama ve sınırlar
Frontend veya tüm proje build edilmeden mevcut kurulu paket üzerinde backend düzeltmesi hazırlandı. Önceki arşiv `release/rd-token-priority-20261003/previous-app.asar` altında saklandı; atomic değişim sonrası uygulama yeniden başlatıldı. EXE, frontend, unpacked medya araçları, config ve kayıtlı kaynaklar değiştirilmedi. Sürüm 1.0.99 olarak kaldı.

Gerçek film oynatma veya browser/E2E/full regression çalıştırılmadı. Kullanıcı RD Token alanına kendi anahtarını yeniden girmelidir; alan boş bırakılırsa halen mevcut kayıtlı hesabı kullanır.
