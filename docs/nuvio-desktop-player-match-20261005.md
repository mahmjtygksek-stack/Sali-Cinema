# Nuvio masaüstü oynatıcı referansına uyarlama — 2026-10-05

Kullanıcının ikinci ekran görüntüsü ve bilgisayardaki Nuvio 1.1.27 masaüstü görünümü esas alınarak Electron'ın aktif native oynatıcı arayüzü yeniden düzenlendi ve kurulu Sali Cinema'ya uygulandı. Önceki tasarım masaüstündeki 761 px üzeri yerleşimi kaçırmıştı; kapsül görünümü yerine açık ikon şeridi, beyaz dairesel oynat/duraklat, sağda ses çubuğu ve süre, üstte küçük pencere/tam ekran/kapat yerleşimi kullanıldı. Mevcut MPV oynatma motoru korundu.

## Ana dosyalar ve davranış

- `desktop/player-overlay.html`, `desktop/player-ice-glass.css`: ikonlar, zaman çizgisi, gerçek kalite/codec/sağlayıcı bilgisi, ses ve altyazı menüleri; dar ve kısa pencerelerde uyumlu yerleşim.
- `desktop/player-overlay.js`: ses/sessize alma, görüntüyü sığdır/doldur, pencere düğmeleri, menü odağı ve pencere yüksekliğine göre altyazı boşluğu. Ses yazımları birleştirilip sıralanır; eski durum sorgusu yeni kullanıcı seçimini geri alamaz.
- `desktop/main.cjs`: aynı native oturumla küçük pencere ve tam ekran geçişleri; normal pencere durumunu geri yükleme, kapanış sırasında oturum ve pencere yaşam döngüsü koruması.
- `desktop/media-bridge.cjs`: doğrulanmış MPV ses, mute, fit ve altyazı boşluğu komutları; ses aralığı 0–200, başlangıç 100.
- `desktop/native-video-host/VideoHost.cs`: native görüntü penceresi overlay'in gerçek konum ve boyutunu takip eder.

İleri/geri sarma, önizleme, izleme geçmişi, ses/altyazı seçimi ve dış altyazı ekleme korunur. Önceki 10 saniye sarma, bilgi, bölüm, kadro ve ayarlar kontrolleri bulut/kaynak menüsünden erişilebilir. Kaynak Merkezi ve oynatmadan önce Türkçe altyazı kontrolü değişmedi. Web fallback ve Android bu görevin kapsamına alınmadı.

Canlı kontrolde 640×360 küçük pencerede sabit altyazı boşluğunun yetersiz olduğu görüldü. Alt kontrol alanının gerçek yüksekliği ölçülerek MPV altyazı marjına dönüştürüldü; boyut değişimleri ve komut kuyruğu korunarak düzeltildi. Kontroller gizlenince normal marj geri gelir. Eski boolean komutların 170/48 davranışı uyumluluk için devam eder.

## Doğrulama

Hedefli offline testler ve bağımsız inceleme başarılı:

- `test-native-player-layout.cjs`: 5 grup.
- `test-native-player-window-volume.cjs`: 8 grup.
- `test-native-player-controls.cjs`: 9 grup.
- `test-native-source-subtitles.cjs`: 7 grup.
- `test-native-seek-recovery.mjs`: 8 senaryo.

Toplam **29 grup + 8 sarma senaryosu**. İlgili JS/CJS syntax kontrolleri ve kapsamlı olmayan diff kontrolü geçti. Bağımsız QA ses/pencere yarışlarını, oturum kapanışını ve 203–1440 px yüksekliklerde altyazı dönüşümünü kontrol etti.

Kurulu uygulamada Law & Order: SVU S01E01 ile oynat/duraklat, sessize alma, sesi 100→47→100 değiştirme, gömülü altyazıyı kapat/aç, ses/altyazı/kaynak menüleri, tam ekran→küçük pencere→tam ekran→normal pencere ve bölüm listesine çıkış doğrulandı. Küçük pencerede altyazı alt şeridin üstünde kaldı; çıkışta native süreçler kapandı. Örnek dosyada tek ses parçası bulunduğundan alternatif ses parçasına geçiş için canlı doğrulama iddiası yoktur. Bu oynatma kontrolü doğal olarak bölümün devam etme konumunu güncelledi.

## Kurulu teslimat ve yedek

Sürüm **1.0.101**, contract **4**, ana uygulama ölçeği **0.72** korundu. Yalnız beş ASAR dosyası ve native host güncellendi. Diğer 12.423 arşiv dosyası, 11.705 frontend dosyası ve 12 unpacked dosya byte olarak korundu. Frontend veya tüm proje build'i yapılmadı; yalnız ilk host değişikliği için mevcut C# derleme yöntemi kullanıldı. Son altyazı düzeltmesi aynı doğrulanmış host'u yeniden kullandı.

Kurulu `app.asar` SHA-256: `a61a2fd6ef4ffd9414c1881d8da658baf34b2b8ec77511bb46c1813b1879836c`.

Paket, kurulum ve salt okunur canlı doğrulama raporları ile iki geri dönüş yedeği:
`D:/SaliCinema/task-artifacts/nuvio-desktop-player-match-20261005-subtitle-clearance/`.
İlk görsel revizyon yedekleri ayrıca `D:/SaliCinema/task-artifacts/nuvio-desktop-player-match-20261005-final/` altında korundu.

Kurulum öncesi/sonrası 104 korunan kurulum dosyası ve yeniden başlatmadan önce 8 profil dosyası aynı kaldı. Chromium'un kilitli ve değişken `debug.log` dosyası yalnız hash karşılaştırmasından çıkarıldı; kurulum bu dosyaya yazmadı. Kurulu beş asset, native host, frontend HTTP içeriği ve Source Center zinciri doğrulandı. Tarayıcı/Chrome E2E veya full regression çalıştırılmadı.

## Sınırlar

Referans yerleşimi uygulandı; Inter/Segoe yazı tipi ve uzun başlıkların tek satır kısaltması korunduğundan piksel seviyesinde birebirlik iddiası yoktur. Farklı DPI'lı birden fazla monitör ve başka ASS/bitmap altyazı dosyaları canlı olarak denenmedi. İncelemede Cars 2'nin daha önce bağlanan yerel dosyasının diskte bulunmadığı da görüldü; bu ayrı sorun bu görevde değiştirilmedi.
