# Masaüstü oynatıcı görünüm spec'i

Kullanıcı Nuvio masaüstü görünümünü istedi. Resmî görsel referans: [desktop/player-ui](https://github.com/NuvioMedia/NuvioDesktop/tree/91827354ec31e054ff62d8563ea8ecbb829b01ef/composeApp/src/desktopMain/resources/player-ui). Sali'nin çalışan oynatıcı ve menü kodu kullanılır; Nuvio kaynak kodu aktarılmaz.

- Siyah/şeffaf video yüzeyi; beyaz kontrol ikonları, nötr koyu yüzeyler. Üstte 160px ve altta 220px hafif siyah gradient. Glow, buz mavisi, blur veya cam dock yok.
- Kenar boşlukları: 768–1023 genişlikte20px, 1024–1439'da24px,1440+'da28px. Alt boşluk20/24/28px. Başlık22/24/28px,700weight; uzun başlık tek satır ellipsis, mevcut yıl küçük12px. Mevcut metadata/quality DOM korunur.
- Üst sağda42–44px yuvarlak koyu şeffaf ikon düğmeleri: mevcut fullscreen ve close. Fullscreen işlevi mevcut davranış olarak kalır. Yeni işlevsiz PiP/Fit/Sources düğmesi eklenmez.
- Altta başlık → tam genişlik timeline → kontrol satırı. Timeline10px beyaz ilerleme/.28opacity rail; mevcut hover hesabına uymak için dairesel beyaz thumb16px ve reference-player class korunur. Mevcut range ve parent/preview geometrisi korunur. Hover preview mevcut sprite, nötr6pxradius.
- Timeline altında sol tarafta24pxradius,1px beyaz.20border,black.50fill kontrol kapsülü. Sıra: mevcutplay (görünür güncel Oynat/Duraklat etiketi), geri10, ileri10, hız1×, altyazı, ses. Düğmeler44pxheight, ikon18px, font12px, nötr hover. Menu anchor ve menüleri kapsül içinde clip etme; overflowvisible.
- Sağda mevcut geçen/kalan/toplam süre, tabular12–14pxwhite; zaman düğümlerinin ID ve JS güncellemeleri değişmez. Mevcut Bilgi/Bölümler/Oyuncular ve Ekip aynı satırda kapsülden sonra kompakt nötr düğmeler olarak korunur; yeterli genişlik yoksa sonraki satıra taşınır. Bölümler movie'de mevcut şekilde hidden kalır.
- Audio/subtitle menüleri koyu#16171d,24pxradius, beyaz.12border, seçili satır#26384f ve açık mavi fokus. Mevcut dinamik --menu-shift/--menu-max-height, scroll, external subtitle import ve ARIA korunur. Uzun dosya/dil adlarında ellipsis/wordwrap; panel ekran dışına çıkmaz.
- Fade120–180ms; yalnızopacity/transform, reduced-motion kısa. AutoHide3600ms, menu/focus/seek görünürlüğü, native subtitle170pxlift korunur; normal footer170px'i aşmamalı, dar/çok kısa pencerelerde kompakt responsive kurallar kullanılmalı.
- Desktop native overlay HTML/CSS kapsamı; webfallback, Android, backend, IPC, videoengine/seek/preview ağ davranışı değişmez. Root görsel yerleşimi bu spec üzerinden kabul eder; pixel-perfect ekran karşılaştırması yapılmadıkça birebir görsel test yapıldı denmez.
