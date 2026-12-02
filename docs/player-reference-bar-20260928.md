# Referans oynatıcı barı — 1.0.94

Masaüstü native oynatıcı alt barı kullanıcı görseline göre düzenlendi: yıl/başlık solda, CC/hız/dişli/tam ekran sağda; tam genişlikte ince beyaz zaman çizgisi, zamanlar altında, sol altta taşıma düğmeleri ve içerik sekmeleri. Filmde Bölümler gizlenir; dizide korunur. Dişli mevcut ses parçası menüsünü açar. Eklenti kurulum bildirimleri tasarımın parçası değildir.

Değişen dosyalar: `desktop/player-overlay.html`, `desktop/player-ice-glass.css`, `desktop/player-overlay.js`; sürüm için package dosyaları. Buton ID'leri, preload/IPC, medya motoru, kaynaklar ve dış altyazı akışı korundu. Hız simgesinin erişilebilir etiketi mevcut hızı bildirir.

Doğrulama: JS syntax ve diff kontrolü; mevcut `scripts/test-player-ice-glass.cjs` ile gerçek overlay/preload üzerinde **97 kontrol başarılı**. 1920×1080, 1366×768, 1024×576, 800×600 ve 640×480 yerleşimleri; uzun ses/altyazı menüleri; klavye, iptal/hata, preview; gerçek MPV ses değiştirme, altyazı aç/kapat/harici dosya ve oynatma/sarma doğrulandı. `release/diagnostics/ice-glass` raporu ve ekran görüntüleri incelendi. Test izole pencerede/sentetik medya ile yapıldı.

Windows paketi oluşturuldu, değişen overlay dosyalarının ASAR içeriği kaynaklarla birebir karşılaştırıldı. Önceki EXE/ASAR yedeklenerek 1.0.94 kuruldu ve çalışan sürüm doğrulandı. Android ve web fallback oynatıcı tasarımı bu masaüstü değişikliğinin kapsamında değildir.
