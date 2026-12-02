# Gömülü Türkçe altyazı işareti: native oynatıcı düzeltmesi

## Sorun ve karar

Yüzük Kardeşliği'nin SELection 117 GiB kaynağında sağlayıcı yanıtı altyazı dili vermiyordu. Aynı kaynak ham yanıt, normalizasyon ve canlı kaynak listesinde eşleşti; metadata kaybı yoktu. Kullanıcı MPV oynatıcıda Türkçeyi seçmesine rağmen bu bilgi kaynak listesine kaydedilmiyordu. Sağlayıcı user-agent denemesi de eksik metadata'yı sağlamadı; üretim sağlayıcı ayarları değiştirilmedi.

## Değişiklik

- `desktop/media-bridge.cjs`: mevcut IPC örneklemesinde gerçek dosya yolu, track-list başarısı, zaman ve süreç/IPC/yol stabilitesi korunur. Harici ve forced alanları bilinmiyorsa kesin bilgiye dönüştürülmez.
- `desktop/main.cjs`: güvenilen overlay'den alınan aynı oturumun taze snapshot'u backend'e aktarılır. Kayıt hatası oynatıcı durumunu kesmez.
- `server.mjs`, `addon-registry.mjs`, `source-subtitles.mjs`: gerçek kaynak/film/bölüm bağlamına bağlı ayrı native altyazı kanıtı. MPV track ID'leri ffprobe stream index'lerine çevrilmez. Yeni probe veya video indirme isteği eklenmez.
- `src/services/sourceProviders.ts`, `src/components/SourceSubtitleBadge.tsx`: açılan dosyada doğrulanan gömülü Türkçe için tik; geçmişte aynı sağlayıcı, film/bölüm, tam dosya adı ve boyut eşleşmesi için **ÖNCE DOĞRULANDI**. Değişen bağlantı geçmişe dayanarak kesin doğrulanmış sayılmaz. Ortak kaynak satırı bütün film ve bölümleri kapsar.

Geçmiş yalnız hash ve sınırlı kanıt içerir; URL, anahtar veya dosya adı kaydetmez. En fazla 512 kayıt / 256 KiB / 90 gün; yalnız değişiklikte atomik yazılır. Başarısız IPC, yanlış dosya/oturum, Türkçe ses ve harici altyazı tik üretemez. Mevcut kesin negatif kanıt eski ipuçlarından önceliklidir. Kaynaklar, boyut sıralaması, ses/altyazı seçimi ve görünüm ölçeği korunur.

## Doğrulama ve teslimat

Native gerçek metot/IPC handler fixture'ları 7 grup, Source Center UI 22 grup, dar TypeScript ve desktop syntax kontrolleri geçti. Backend saf yardımcı 239 kontrol, registry 19 grup ve aktif backend 509 kontrol / 19 grup geçti. Bağımsız native/UI/backend QA geçti. Token içermeyen frontend derlemesi ve dar ASAR hazırlığı tamamlandı: izinli 5 runtime dosyası ve frontend kodu güncellendi; 12.406 diğer dosya, 11.688 public dosya ve 12 unpacked dosya aynı kaldı.

Yedekli masaüstü kurulumu tamamlandı. Kurulu paket SHA-256 `1c80b095c012e618b0dee8a265dcf291288f858de66503880ce8c5a95f4fe649`; hazırlanan paketle eşit. Diğer 105 kurulum dosyası ve 7 profil dosyası yeniden başlatma öncesinde aynı kaldı. Bağımsız canlı profil/index/aktif Source Center JS/CSS byte kontrolü geçti; sürüm 1.0.101, kontrat 4 ve zoom 0.72 korundu. Salt okunur film/bölüm kaynak listeleri HTTP 200 döndü; geçersiz işaret yok. Bu kontrol video açmadığından native doğrulama sayısı sıfır olması beklenir.

Önceki paket ve atomik swap yedeği `D:/SaliCinema/task-artifacts/source-tr-subtitles-fix-20261005/` altında hash doğrulanarak korundu; hiçbir yedek silinmedi. Aktif paket taşıma sırasında değişmedi.

Önceki oynatmadan track-list saklanmadığı için geriye dönük tik üretilemez. Düzeltme kurulduktan sonra dosyanın tekrar açılması gerekir. Gerçek video oynatma/browser/E2E veya Android build testi yapılmadı.
