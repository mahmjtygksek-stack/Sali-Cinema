# Medya bağlantısı bekleme süresi — 2026-10-08

Kullanıcının isteğiyle addon medya bağlantısının açılma sınırı 6 saniyeden 30 saniyeye çıkarıldı.

- `addon-registry.mjs`: ayrı `mediaTimeoutMs` varsayılanı ve üst sınırı 30000 ms; bağlantı başlıkları ve başlangıç dosya doğrulaması kullanır. JSON/manifest/kaynak adresi doğrulama süresi 6000 ms kalır. İptal, SSRF, güvenli başlıklar, DNS pinleme ve yönlendirme davranışları korunur.
- `scripts/test-addon-registry.mjs`: varsayılan/sınır değerleri ve kısa JSON süresini aşan gecikmeli medya yanıtı doğrulanır; test fixture'ları kısa medya süresini açıkça belirtir.

Doğrulama: `node --check addon-registry.mjs` ve 21/21 addon registry testi başarılı. Bağımsız QA testleri ve dar masaüstü paketini doğruladı. Full build, browser/E2E ve gerçek kaynak oynatma yapılmadı.

Dar paket yalnız `addon-registry.mjs` değiştirir; diğer 12427 ASAR entry, eski packed veri baytları ve 12 unpacked entry korunur. Paket `D:/SaliCinema/task-artifacts/media-timeout-20261008/app.asar` içinde hazırdır (SHA256 `0ec8eebf6ce973aaaf64cfa1f9eb4f5296b13d860c848a457068673065307be6`).

**Masaüstüne kuruldu:** kullanıcı uygulamayı kapattıktan sonra süreçleri zorla kapatmadan atomik kurulum tamamlandı. Kurulu ASAR yukarıdaki paketle aynı; geri dönüş yedeği `C:/Users/PC/AppData/Local/Programs/SaliCinema/resources/app.asar.backup-media-timeout-20261008` içinde korunur. Bağımsız kurulum QA başarılı; yeniden açılan uygulamanın canlı backend profili 1.0.101, contract4, desktop-unified ve ok olarak doğrulandı. Stream cache ve sparse range cache etkin kaldı.

Sınır: bağlantı başlıkları için 30 saniye ve ardından başlangıç dosya doğrulaması için ayrı 30 saniye tanınır. Bu, geciken bağlantıları daha uzun bekler; harici kaynağın her durumda açılacağını garanti etmez. Tampon, UI ve yerel arşiv davranışı değiştirilmedi.
