# Ana sayfa satır geçişleri — 1.0.97

Kapsam: Güncel Popüler Film → Güncel Popüler Dizi başta olmak üzere ana sayfa raflarında gezinme. Görünüm, kart ölçüleri, içerikler, parlamalar ve oynatma özellikleri korunuyor.

## Bulgu ve değişiklikler

- `src/components/VirtualShelf.tsx`: dikey gezinmede App sütunu sıfırladığı için terk edilen sanal rafın penceresi başa dönüyordu. Derin film rafında 12 kart silinip yeniden ekleniyordu. Son odak penceresi artık tutuluyor; tamamlanan yatay kaydırma olayları mevcut pencereyi gereksiz değiştirmiyor. Yeni veri/raf ve pasif dokunmatik kaydırma da kontrol edildi.
- `src/components/MediaCard.tsx`: `sizes` gerçek 217/410 px kart ölçülerine uyarlandı. Tarayıcı ekran yoğunluğuna uygun srcset adayını seçiyor. Odak gölgesi sabit bir katman üzerinden 220 ms opacity geçişiyle çiziliyor; bulanık gölge yarıçapı her karede yeniden rasterize edilmiyor. Odaklı/odaksız poster ve yatay kartın son görüntüsü karşılaştırmada birebir aynı çıktı.
- `src/App.tsx`: mevcut 2 eşzamanlı/16 decoded görsel kuyruk, dikey hedefin ilk hero/logo ve ilk üç kartını da hazırlıyor. Pasif sanal rafın ilk kartları DOM'da bulunmasa da modelden hazırlanıyor. Ana sayfanın dikey kaydırması Chromium'un yerleşik smooth scroll akışında; reduced motion kullanıldığında anlık. Diğer ekranların kaydırma yöntemi korunuyor.
- `desktop/main.cjs`: yalnız gizli açılış penceresinde ilk dizi rafı capture/raster hazırlığı yapılıyor. Sentetik yön tuşu gönderilmiyor, React odağı ve seçili medya değişmiyor. Viewport finally ile sıfırlanıyor; görünür pencere hazırlığı tamamen atlıyor. Mevcut `mainWindowReadyForDisplay` kapısı hazırlık bitmeden pencereyi göstermiyor.
- `package.json` / `package-lock.json`: Windows sürümü 1.0.97. Yeni bağımlılık yok.

Ölçek hesabı ilk şüpheydi; aktif masaüstü zincirinde CSS transform ölçeği 1 ölçüldü ve geometri doğru çıktı. Bu yüzden o hesap gereksiz değiştirilmedi. Trace, ilk geçişte GPU raster/flush sıçramasını gösterdi; yalnız React render süresini azaltmak yeterli değildi.

## Hedefli doğrulama

- `node scripts/test-navigation-warmup.cjs`: dikey hedef/sütun sıfırı, doğru responsive kaynak/DPI, dedup/16 kaynak sınırı; mevcut queue/scene kontrolleri PASS.
- `scripts/test-virtual-shelf.cjs` gerçek React/Electron: DOM kimliği, geç kalan yatay glide, pasif kaydırma, yeni veri/raf, küçük/boş liste, seçim ve ölçüler PASS. Dört son durumun görsel karşılaştırması 0 farklı piksel. Görsel karşılaştırmanın geçici önceki component fixture'ı yalnız bu çalışma çıktısında tutuluyor; yoksa sonraki çalıştırma onu atlıyor.
- `scripts/test-home-row-navigation.cjs --source --verify --prepare`: gerçek Home/input/desktop hazırlık fonksiyonu; film/dizi/seri, hızlı Up/Down, dar pencere, hedef konumu, görünür pencereyi atlama, capture hatasında konumu geri alma PASS.
- `scripts/test-menu-performance.cjs`: 1200 kart/60 odak; geometri, selection/filter/resize, görünür piksel ve mevcut satır memo yapısı PASS.
- LivingInfo klavye testi, App giriş zincirinde dar TypeScript, main/test script syntax ve diff kontrolü PASS. Full regression/Android build çalıştırılmadı.

## Ölçüm ve sınırları

Önceki 1.0.96'nın birebir paketli frontend ve açılış hazırlığı ile final kod, aynı izole Electron harness'inde ölçüldü: 1067×600 CSS viewport, DPR 1.5, taze profil. Her sürüm için bir ölçüm koşusu; genel FPS garantisi değildir.

| Kontrol | 1.0.96 | Final 1.0.97 |
| --- | --- | --- |
| İlk film→dizi, p95 kare aralığı | 100 ms | 33.3 ms |
| İlk film→dizi, en uzun kare | 116.7 ms | 50 ms |
| İlk film→dizi, 34 ms üzeri kare | 3 | 1 |
| Derin film rafını terk ederken silinen/eklenen kart | 12 / 12 | 0 / 0 |
| Hazır film/dizi/seri geçişleri, p95 | ~16.8 ms | ~16.8 ms |

Sıfır takılma iddiası yok: taze profilde ilk geçişte tek 50 ms kare kaldı. İzole renderer 60 Hz ölçülür; kullanıcının gerçek monitör FPS ölçümüyle karıştırılmamalı. Sonraki geçişlerde 34 ms üzeri kare görülmedi.

Gerçek kurulu 1.0.96'da native Down gözlemi de alındı (12 saniye, 141.6 ms max; Sky snapshot yükü dahil). Final native zaman ölçümü için geçici localhost debug portuyla yeniden başlatma otomatik denetimde `blocked by policy` ile reddedildi; komut tekrarlanmadı. Finalde native pencere açılış/Down/Up görsel kontrolü yapılır, performans sonuçları izole renderer olarak raporlanır.

## Dağıtım

Frontend ve Windows unpacked paket hazırlandı. ASAR içindeki main ve tüm frontend JS/CSS dosyaları kaynak çıktısıyla birebir doğrulandı. Kurulu EXE/ASAR yedeklenerek 1.0.97 güncellendi; kullanıcı verileri değiştirilmedi. Çalışan backend `desktop-unified` 1.0.97, installed main ve HTTP frontend bytes, normal başlangıçta debug9444'ün kapalı olması PASS. Native açılış/Down/Up görüntüsü de kontrol edildi. Kurulum 2026-09-30 başında tamamlandı.

Çıktılar: `release/diagnostics/home-row-baseline-prepared/report.json`, `home-row-prepared-final/report.json`, `virtual-shelf/report.json`, `menu-performance/report.json`. Kurulum: `release/home-rows-20260929/install-final.ps1`.
