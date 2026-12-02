# Masaüstü altyazı senkronu — 2026-10-08

Kaynak, hedefli doğrulama ve yedekli masaüstü kurulumu tamamlandı. Uygulama normal yeniden açıldı; canlı profil ve bağımsız kurulum kontrolü geçti.

## Davranış

- Mevcut CC menüsüne **Erkene al**, **Geçe al**, **Sıfırla** eklendi. Adım 0,5 saniye, sınır ±120 saniye; negatif erkene, pozitif geçe alır.
- Gösterge yalnız oynatıcı ve kayıt onayından sonra güncellenir. Hızlı tıklamalar sıraya alınır; eski oturum/yanıtlar reddedilir. Klavye tuşları filmi yanlışlıkla sarmaz veya duraklatmaz.
- Film/bölümün mevcut external-subtitles manifestine delaySeconds kaydedilir; eski kayıtlar sıfır kabul edilir. Sonraki native açılışa açık sub-delay uygulanır. Tercih, kapalı durumu ve diğer kayıtlar korunur.
- MPV altyazı yükleme hatası artık yutulmaz; başarısız import kaydedildi olarak görünmez. Import yanıtı aynı medya için oturum ve pencere durumunu korur.
- SRT veya film dosyasının zamanları değiştirilmedi; videoya remux/gömme veya indirme yapılmadı.

## Dosyalar

- desktop/main.cjs: mevcut manifest, güvenli IPC kuyruğu ve sonraki açılışa ayar aktarımı.
- desktop/media-bridge.cjs: MPV delay komutu/snapshot ve import hata kontrolü.
- desktop/player-overlay.html/js/css: mevcut menü, doğrulanmış gösterge, odak ve dar ekran davranışı.
- scripts/test-native-player-controls.cjs; yeni test-native-subtitle-sync.cjs ve test-native-subtitle-sync-ui.cjs; window-volume testinde yeni poll state için tek satırlık fixture güncellemesi.

## Doğrulama

Bağımsız **50/50 hedefli grup PASS**: controls12, sync8, UI15, source-subtitles7, window/volume8. Syntax, markup/CSS ve mevcut kontrol ID'lerinin korunması PASS. Bozuk ACK, hızlı giriş, eski oturum, import hatası, sıfır ve manifest ayrımı test edildi.

Kurulu MPV ile yalnız sentetik yerel medya kullanıldı: Obsession'ın kayıtlı düzeltilmiş SRT'si external track olarak yüklenir; ilk cue 01:10.380, 01:11'de aktiftir; ±0,5 saniye readback PASS. Gerçek remote film açılmadı; bu kontrol filmin konuşmalarıyla doğru hizasını kanıtlamaz.

Paket yalnız beş desktop entry'sini değiştirir; diğer12423entry, önceki packed payload ve12unpacked dosya doğrulandı. 30 saniye medya bağlantısı ve tampon/native host korunur. Full build, browser/E2E veya full regression yapılmadı.

## Dağıtım ve sınırlar

Kurulu paket SHA256: 4e5ec6ef3c4ca9c634354ae2f74b84bb8b37cac107dec8c95a3b10d70dce0459. Kullanıcı uygulamayı kapattıktan sonra atomic replace yapıldı; hiçbir süreç zorla kapatılmadı. Aynı resources dizinindeki app.asar.backup-subtitle-sync-20261008 yedeği önceki0ec8eebf paketidir. Beş kaynak dosyası ve diğer paket içeriği kurulum sonrası bağımsız doğrulandı.

Canlı profil: ok=true,1.0.101,contract4,desktop-unified;streamCache/sparseRangeCache=true. D:/SaliCinema/task-artifacts/subtitle-sync-20261008 altında paket, install-report.json, live-report.json ve offline MPV kanıtı bulunur. Açılış logundaki Node fs.Stats deprecation uyarısı kapsam dışı bırakıldı.

Gerçek Obsession kaynağındaki kayma miktarı bilinmiyor; otomatik/keyfi offset atanmadı. Sabit zaman kaydırma farklı FPS veya farklı film kurgusundan gelen giderek büyüyen kaymayı çözmez. Önceden mevcut çok uzun preferred dosya adının sanitize kesilmesi ayrı kapsam dışı risktir; kullanıcının kısa corrected dosyası etkilenmez. Canlı desktop görsel kontrolü çalıştırılmadı.
