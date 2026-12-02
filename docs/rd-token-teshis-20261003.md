# RD Token kabul sorunu — 2026-10-03

## Sonuç
Kurulu masaüstü 1.0.99, Source Center'a girilen anahtar yerine sunucuda kayıtlı `REAL_DEBRID_TOKEN` değerini kullanıyor. Kayıtlı anahtarın hesabı Real-Debrid `/user` sorgusunda **Free**, kullanıcının ilettiği farklı anahtar ise önceki doğrudan sorguda **Premium** döndü. Premium gerektiren işlem bu nedenle `permission_denied` hatası alıyor.

## İncelenen zincir
- `src/components/DetailView.tsx`: RD Token alanı ve manuel çözümleme isteği.
- `src/App.tsx`: token'ın `/api/real-debrid/resolve` isteğine aktarılması.
- `server.mjs`: `getBearerToken`, `rdFetch` ve hata açıklaması.
- `desktop/main.cjs`: runtime `desktop.env` yüklemesi. Kurulu ASAR içindeki token yardımcı fonksiyonu da aynı önceliği kullanıyor.

## Hedefli kontroller
- Çalışan `/api/system/profile`: 1.0.99, desktop-unified.
- Çalışan `/api/real-debrid/health`: HTTP 200, tokenConfigured=true.
- Kurulu token fonksiyonu/config ile bellek içi değerlendirme: girilen anahtar yok sayılıyor.
- Resmî `/user` hesap sorguları: kullanıcı anahtarı HTTP 200/Premium; kayıtlı anahtar HTTP 200/Free.

Anahtarlar, kullanıcı adı ve e-posta rapora yazılmadı. Config ve kaynak kod değiştirilmedi; indirme başlatılmadı, build/full regression/browser testi çalıştırılmadı.

## Gerekli düzeltme
Manuel RD Token alanı doluysa onun öncelikli seçilmesi, boşsa kayıtlı token'a dönülmesi gerekiyor. Bu tur yalnız teşhis yapıldı; düzeltme henüz uygulanmadı.

Sonraki kullanıcı onayıyla düzeltme uygulandı; sonuç: [RD Token önceliği düzeltmesi](rd-token-onceligi-20261003.md).
