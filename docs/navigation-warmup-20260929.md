# Gezinmede görsel hazırlama ve gizli sahne — 29 Eylül 2026

Masaüstü 1.0.96'ya kuruldu. Kullanıcının menü/afiş akıcılığı talebi kapsamında görünüm, efektler, gezinme ve oynatma özellikleri korundu.

## Bulunan nedenler ve değişiklik
- Ana sayfa komşu hero hazırlaması her odakta iptal edilen 120 ms timer kullanıyordu. Daha hızlı tuş tekrarında işlem başlayamayabiliyordu.
- `src/services/imageWarmup.ts` ve `src/App.tsx`: aynı anda iki yükleme/decode, 16 decoded görsel sınırı, en güncel komşulara öncelik ve mükerrer işi önleme. Komşu hero ve başlık logoları düşük ağ önceliğiyle hazırlanır; seçili görselin mevcut yüksek önceliği korunur. Gizli pencerede yeni iş başlamaz; detay/oynatıcı görünümünde bekleyen komşular temizlenir. Başlamış en fazla iki iş tamamlanabilir.
- `src/components/LivingInfoView.tsx`: kaynak/oynatıcı/bölüm ekranı açıkken veya document gizliyken sürekli planlanan sahne RAF'ı artık iptal edilir. Dönüşte aynı sahne durumuyla tek döngü devam eder. Palet, parçacık ve paralaks efektleri korunur.
- `package.json`, `package-lock.json`: masaüstü 1.0.96. Android ve medya oynatma ayarları değişmedi.

## Doğrulama
- `node scripts/test-navigation-warmup.cjs`: hızlı odak değişimi, eski bekleyen işlerin düşmesi, duplicate önleme, decode sırasında concurrency sınırı, cache hit/eviction, hata sonrası retry, pause/resume ve dispose sonrası geç sonuç PASS. Gerçek scene scheduler gövdesinin gizli/paused/reduced-motion/disposed durumları ve tek döngü kontrolü PASS.
- `node scripts/test-living-info-navigation.cjs`: raf geçişleri ve modal izolasyonu PASS.
- App giriş zinciri hedefli TypeScript ve değişen dosyalar için diff kontrolü PASS.
- Vite ve Windows paketleme PASS; ASAR sürümü, ana arayüz ve LivingInfo dosyaları build çıktısıyla birebir doğrulandı.
- Kurulu `/api/system/profile`: 1.0.96, desktop-unified. HTTP üzerinden sunulan ana JS build ile aynı. Gerçek pencere görünümü ve yön tuşuyla doğru afişe geçiş kontrol edildi.

## Gerçek masaüstü örneği
`scripts/measure-desktop-renderer.cjs`, kurulu renderer üzerinde ilk yön tuşundan sonra 12 saniye ölçer; UI girişi Windows computer-use ile yapıldı. Aynı The Odyssey → The End of Oak Street geçişi, 1067×600 / DPR 1.5:

| Ölçüm | 1.0.95 | 1.0.96 |
|---|---:|---:|
| Kare aralığı p95 | 4,3 ms | 4,2 ms |
| En uzun kare aralığı | 70,8 ms | 54,1 ms |
| 34 ms üstü kare | 1 | 1 |
| Long task | 0 | 0 |
| Toplam renderer task süresi | 354 ms | 315 ms |

Bu tek geçişlik tanılama örneği genel FPS kazanımı veya sıfır takılma garantisi değildir. Native ekran/erişilebilirlik yakalama da ölçüm yüküne katılabilir. İlk ölçümlerde keys=[] çıktığı için bunlar geçiş karşılaştırmasına dahil edilmedi; başlangıç/pencere hazır olma koşulu ve tuş tetiklemeli ölçüm kullanıldı.

Kurulum yedeği `release/navigation-warmup-20260929/previous-*` altında. Geçici CDP portu yalnız 127.0.0.1'de kullanıldı; iş sonunda uygulama tanılama argümanları olmadan yeniden açıldı. Kalıcı startup veya güvenlik ayarı eklenmedi.
