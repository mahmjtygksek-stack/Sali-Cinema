# Oynatmadan gömülü Türkçe altyazı kontrolü

Kaynak Merkezi açıldığında görünen veya klavyeyle odaklanan kaynaklar arka planda kontrol edilir. Film açılmadan dosyada Türkçe altyazı doğrulanırsa mevcut **✓ TR ALTYAZI** işareti görünür. Ortak film/bölüm kaynak ekranı kullanıldığı için özellik tek bir filme bağlı değildir; özel bölümlerde sezon 0 korunur.

## Değişen aktif dosyalar

- `src/components/DetailView.tsx`: kaynak satırlarının görünürlük/odak kontrolü, ilerleyen sonuçlar ve ekran kapanışı/oynatma/bağlam değişiminde iptal.
- `src/services/sourceProviders.ts`: opak kaynak veya hazır oturum kimliğiyle `/api/source-subtitles/check` isteği; iki eşzamanlı istek, tekrar ve geç sonuç koruması.
- `src/components/SourceSubtitleBadge.tsx`: kontrol ve doğrulanamama durumu; doğrulanmış, sağlayıcı bildirimi ve geçmiş kanıt ayrımı.
- `server.mjs`: eşleştirme korumalı metadata endpoint'i, mevcut güvenli medya istemcisi ve ffprobe üzerinden sınırlı dosya başlığı analizi.
- `addon-registry.mjs`: etkin sağlayıcı ve tam film/bölüm bağlamına bağlı kaynak bilgisine backend erişimi.
- `source-subtitles.mjs`: ortak analiz kuyruğu, tüketici bazlı iptal ve süreli önbellek.

## Teknik sınırlar

Her analiz en fazla **4 MiB** dosya başlığı, **10 saniye** toplam süre ve **512 KiB** ffprobe çıktısıyla sınırlıdır. Global eşzamanlı analiz sayısı 2; önbellek 128 kayıt, doğrulanmış sonuç 5 dakika, bilinmeyen sonuç 30 saniyedir. ffprobe yalnız korumalı geçici yerel dosyayı okur; URL, codec/süre veya eksik altyazı dizisi normal oynatma önbelleğine yazılmaz. Geçici dosya iptal/hata/başarı sonunda kaldırılır.

Kısmi dosyada altyazının bulunamaması **Türkçe yok** anlamına gelmez; “Altyazı doğrulanamadı” gösterilir. Sağlayıcı bilgisi ayrı bildirim olarak kalır. Hazır olmayan torrent için otomatik torrent ekleme, dosya seçme veya unrestrict yapılmaz. Dil metadata'sı olmayan, başlığından okunamayan veya erişilemeyen kaynaklarda önceden kesin tik verilemez. Türkçe ses ve dış altyazı gömülü altyazı sayılmaz.

## Doğrulama ve kurulum

- Hedefli testler: subtitle helper **322**, yeni backend **85 kontrol/7 grup**, mevcut backend **509 kontrol/19 grup**, addon registry **19 grup**, mevcut UI **22 grup**, yeni UI **8 grup**; dar Source Center TypeScript ve syntax kontrolleri PASS.
- Salt okunur frontend incelemesindeki görünürlük önerisi uygulandı: `rootMargin: 0px`, IntersectionObserver yoksa gerçek satır geometrisi kullanılır. Kuyruk, sezon 0, yanlış kimlik/provenance, iptal ve geç sonuçlar doğrulandı.
- Gerçek SELection Yüzük Kardeşliği **126023154932 byte (117 GiB)** kaynağı, önceki native session/media cache/history yüklenmeden aktif backend handler ile kontrol edildi: **media-info verified**, forced-only değil, **4194304 byte**, **2046 ms**, bir ffprobe; oynatıcı ve hesap mutasyonu yok, geçici dosya kalmadı.
- Masaüstü kurulumundan sonra gerçek endpoint aynı kaynağı filmi açmadan **1853 ms** içinde doğruladı. Film ve bölüm kaynak listeleri HTTP 200; aktif index/main/Source Center/CSS kurulu arşivle birebir eşleşti.
- Dar frontend build ve ASAR kurulumunda 12408 korunmuş dosya, 11688 public dosya, 12 unpacked dosya değişmedi. EXE/Electron zoom/input/oynatıcı değişmedi; 105 kurulum dosyası ve 8 profil dosyası yeniden başlatmadan önce değişmedi.
- Kurulu arşiv SHA-256: `612bd2dbd642165607a743a5ddc7211f36a6aae8e04d9340a7a769250508a968`. Önceki arşiv ve atomik kurulum yedeği `D:/SaliCinema/task-artifacts/source-tr-subtitles-preplay-20261005/` altında checksum ile korunur. Sürüm 1.0.101 ve mevcut görsel ölçek korunur.

Full regression, browser/E2E, gerçek video oynatma, tam film indirme, Android build veya sağlayıcı/hesap ayarı değişikliği yapılmadı.
