# Masaüstü oynatıcı: tek uygulama ve Alt+Tab

6 Ekim 2026 — Windows/Electron düzeltmesi kurulu uygulamaya yedekli uygulandı.

## Sonuç

Film oynatımı ana Sali Cinema penceresine bağlı çalışır. Video yüzeyi ve kontrol katmanı ayrı görev çubuğu/Alt+Tab girdisi oluşturmaz; normal ve tam ekran oynatım başka uygulamalara geçişi engellemez. Küçültme, geri açma ve pencere boyutu değişiklikleri katmanlara birlikte uygulanır. PiP yalnız kullanıcı seçtiğinde üstte kalır.

MPV için gereken video host ve şeffaf Electron kontrol katmanı korunur; teknik olarak tek HWND'ye dönüştürülmedi. Oynatıcı tasarımı, medya motoru, ses/altyazı menüleri, kaynak merkezi ve oynatmadan önce altyazı kontrolü korunmuştur. Web ve Android kodu bu görevde değişmedi.

## Ana dosyalar ve kararlar

- `desktop/main.cjs`: zorlanan kiosk/screen-saver topmost ve gecikmeli odak çalma kaldırıldı. Overlay Windows toolbar/owned/skipTaskbar olarak ana pencerenin içerik sınırlarını izler. Odak ve görünürlük senkronizasyonu arka plandaki uygulamayı öne getirmez.
- `desktop/native-video-host/VideoHost.cs`: `TOOLWINDOW`/`NOACTIVATE`, owner doğrulaması, görünürlük ve foreground denetimi. Owner ataması `base.CreateHandle()` sonrasına alındı; WinForms'un gizli TaskbarOwner ataması önceki owner'ı ezebiliyordu. Electron overlay'in kendisinin root-owner olduğu durum ayrıca tanınır. Video kontrol katmanının altında tutulur; başka uygulama öndeyken Z sırası değiştirilmez. Sağlıklı timer döngüsü ayrıntılı tanılama üretmez.
- `scripts/test-native-player-app-window.cjs`: gerçek main fonksiyonlarını/IPC callback'lerini AST+VM ile çalıştırır. Aktif `NativePlayerLaunch` effect'i de TSX'ten çıkarılarak tüketici sözleşmesi doğrulanır.
- `scripts/test-native-video-host-windowing.cjs`: owner ataması, foreground, katman sırası ve görünürlük sözleşmeleri.

Başlatma ilk await'ten önce tek oturumla rezerve edilir. Geç tamamlanan başlatma, eski pencere callback'i ve eşzamanlı stop yeni oynatımı etkilemez. Stop ortak promise kullanır; pencere/host temizliği bitmeden rezervasyon bırakılmaz.

Gerçek GUI kontrolü iki kapanış nedenini ortaya çıkardı: MPV'nin başarısız exit'i native fallback'i; iptal rejection'ı ise frontend'in 420 ms yeniden denemesini tetikliyordu. Güvenilir kullanıcı quit/stop önce oturumu iptal eder, cleanup sonrası `{ok:true,cancelled:true}` döndürür. Mevcut frontend `onClose` yoluna gider. Gerçek başlatma hatalarının kurtarma davranışı korunur; frontend rebuild gerekmedi.

## Doğrulama

Hedefli çevrimdışı kontrollerin **47 grubu geçti**:

| Test | Grup |
|---|---:|
| `test-native-player-app-window.cjs` | 14 |
| `test-native-player-window-volume.cjs` | 8 |
| `test-native-video-host-windowing.cjs` | 9 |
| `test-native-player-controls.cjs` | 9 |
| `test-native-source-subtitles.cjs` | 7 |

Syntax, kapsamla sınırlı diff kontrolü ve mevcut derleme komutuyla yalnız x64 C# host derlemesi geçti. Bağımsız QA son kaynak/test hash'lerini, IPC güvenini, cleanup ve gerçek frontend yeniden deneme sözleşmesini doğruladı. Full regression, frontend/full build ve browser/Chrome E2E çalıştırılmadı.

Kurulu uygulamada SVU S01E01 Payback kaynağıyla gerçek görüntü ve gömülü İngilizce altyazı görüldü. Alt+Tab ile Explorer'a gidiş/dönüş, normal/tam ekran, küçültme/geri açma, PiP ve ses/altyazı kontrolleri doğrulandı. Son kapanış revizyonunda tekrar oynatma ve kapatma yapıldı; bölüm seçicisine dönüldü. Kapatmadan 111 saniye sonraki gözlemde ekran aynı kaldı ve MPV/video host süreç sayısı sıfırdı; yeniden açılma olmadı. Sonuç `terminal-quit/gui-close-report.json` içinde kayıtlıdır. İzleme konumu bu canlı deneme sırasında doğal olarak ilerledi.

## Kurulum ve geri dönüş

Sürüm `1.0.101`, sözleşme `4`. Son main hash'i `613f8523…`, C# kaynak `f01906d6…`, native helper `ea3fac74…`, kurulu ASAR `bb3e615a…`.

Yalnız main ve gerekli native helper teslim edildi. Son main paketinde kalan 12.427 dosya, 11.705 frontend dosyası ve 12 unpacked dosya byte karşılaştırmasıyla aynı kaldı. HTTP üzerinden sunulan frontend ve Source Center da kurulu arşivle birebir doğrulandı. Profil/hesapları sıfırlayan işlem yapılmadı.

Tam hash'ler, orijinal ASAR/helper yedekleri ve kurulum raporları `D:/SaliCinema/task-artifacts/native-player-one-window-20261006/` altında; nihai main paketi ve package/install/live raporları `terminal-quit/` altındadır. Önceki `close-fix/` raporu ara sürüme aittir. Kurulum checksum kontrolleri ve aynı diskte atomik değiştirme kullanır; uygulama süreçleri çıkmadan değiştirme yapılmaz.

Canlı kabul mevcut Windows makinesi içindir. Birden fazla monitör, farklı DPI kombinasyonları ve diğer Windows sürümleri canlı doğrulanmadı. Kaynak ekranındaki mevcut yerel arşiv erişim uyarısı bu pencere görevinin dışındadır.
