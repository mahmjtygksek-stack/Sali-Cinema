# Masaüstü oynatıcı renk ayarı

9 Kasım 2026

Masaüstü native oynatıcının alt çubuğuna **Görüntü ayarları** düğmesi eklendi. Doygunluk, renk tonu, parlaklık ve kontrast ayrı ayarlanır. Varsayılan değerler 0, aralık -100 ile +100. Sıfırla bütün değerleri nötr yapar. Tercih tüm film ve bölümlerde kullanılır.

## Uygulama

- `desktop/media-bridge.cjs` MPV GPU özelliklerini doğrulanmış IPC üzerinden değiştirir. Dört değer tam profil olarak doğrulanır, yazımlar sıraya alınır ve oyuncu oturumu değişirse eski istek reddedilir. MPV onayı ve geri okuma sonrasında ayrı `config/video-color.json` dosyası atomik kaydedilir. Dosya mevcut medya kökünün config klasöründedir.
- Kaydedilmiş tercihler normal açılışta ve güvenli yeniden denemede MPV komut satırına eklenir. Böylece eski dosyaya özgü watch-later renkleri genel tercihi geçersiz kılamaz. Kaydetme hatasında hata gösterilir, önceki kayıt korunur, o anki görüntü sonraki durum sorgusunda gösterilir.
- `desktop/player-overlay.html`, `player-overlay.js`, `player-ice-glass.css` mevcut menü stilini kullanır. 80 ms giriş birleştirmesi ve tek bekleyen IPC, hızlı sürüklemeleri ve sıfırlamayı sıralar. Menü kısa pencerede kayar. Klavye aralık ayarı ve Escape odağı kapsanır.
- Yazılım video filtresi veya dönüştürme eklenmedi. Kontroller mevcut GPU video çıkışına uygulanır. Genel NVIDIA yapılandırması, masaüstü ve diğer programlar bu özellik tarafından değiştirilmez.

## Doğrulama

- `node scripts/test-native-video-color.cjs` 10 grup geçti.
- `node scripts/test-native-video-color-ui.cjs` 15 grup geçti.
- Mevcut native player controls 12, layout 5, subtitle sync UI 20, window/volume 8 ve portability 13 grup geçti. İki eski UI fixture'ına yeni fonksiyon/değişken bağlantıları eklendi.
- Bağımsız QA renk/ses kuyrukları, eski isteğin reddi sonrası bekleyen sıfırlama, kesirli değerler ve dar pencere taşmasını kontrol etti. Bulunan sorunlar teslim öncesinde düzeltildi.
- Kurulu MPV `--no-config` ile dört renk seçeneği ve watch-later seçeneklerini kabul etti. Medya açılmadı.
- Kurulu sürümden türetilen dört dosyalık teslim üzerinde yeni bridge 10 ve UI 15 grup ayrıca geçti. ASAR hazırlığında 12.426 hedef dışı dosyanın metadatası, 610.927.668 bayt orijinal gövde ve 12 unpacked dosya doğrulandı. Kaynaktaki önceki başka görev değişiklikleri pakete taşınmadı.

## Sınırlar ve teslim

Bu ayarlar NVIDIA Digital Vibrance/renk tonu etkisini görüntü üzerinde elle dengelemeye yarar. Sürücünün kırptığı renk ayrıntısını geri oluşturma veya otomatik ekran kalibrasyonu iddiası yoktur. Gerçek monitörde görsel değerlendirme, browser/E2E ve full build yapılmadı. Kapsam masaüstü native MPV oynatıcısıdır.

Kurulu paket SHA-256 `f421b21b83942b757d226bf031034d29b0661f056e1773a455b10d0f42f96374`. Kullanıcı uygulamayı tamamen kapattıktan sonra yedekli kurulum tamamlandı. Geri dönüş kopyası kurulu uygulamanın `resources/app.asar.backup-color-20261109` dosyasında, önceki paket özeti `b31a6cc0` ile doğrulandı. İlk kurulum denemesi açık uygulama kontrolünde dosya değiştirmeden durdu. Sandbox içinden süreç görünürlüğü eksik olduğundan kesin kontrol kurulumun kendi dış ortam kontrolüyle yapıldı.

Bağımsız kurulum sonrası kontrol dört hedefin onaylı içeriğini, 12 unpacked hash değerini, aktif/yedek paket özetlerini ve kurulum makbuzunu doğruladı. Görevde üretilen geçici hazır ASAR kopyası doğrulama sonrasında silindi, geri dönüş kopyası tutuldu.
