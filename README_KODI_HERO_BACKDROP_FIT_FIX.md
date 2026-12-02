# Kodi Hero Backdrop Fit Fix

Bu patch sadece `src/components/CinemaHero.tsx` içinde hero backdrop katmanını değiştirdi.

Kodi/Fuse tarafında `Hub_SpotlightFanart` backdrop'u hero kutusu içinde kırpılmış bir görsel gibi değil, ekran geneline yayılan fanart layer olarak kullanıyor. Bu yüzden web tarafında da hero görseli `h-[56vh]` kutusuna sıkışmak yerine viewport tabanlı fullscreen layer yapıldı.

Değişiklikler:
- Hero backdrop image `absolute h-full` yerine `fixed inset-0 h-screen w-screen` oldu.
- `object-fit: cover` korunuyor.
- `object-position` `68% center` yapıldı; ana obje sağ/orta-sağ bölgede daha doğal kalır.
- Left/readability scrim, bottom fade ve top vignette fixed fullscreen overlay olarak ayrıldı.
- Kötü zoom/scale animasyonu eklenmedi.
- Hero text, metadata, butonlar, row'lar, navigation, command strip ve kartlara dokunulmadı.
