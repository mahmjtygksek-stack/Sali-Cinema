# Sali Cinema UI Scale 150 Fix

Bu patch, ekranı tarayıcı zoom %150 hissine yaklaştırır.

Amaç:
- Hero ve kartlar daha büyük / sinematik görünür.
- İlk ekranda Güncel Filmler ana shelf olarak büyük görünür.
- Güncel Diziler sadece kısmen görünür.
- Film Serileri ilk ekranda görünmez.

Dokunulmayanlar:
- Detached command strip
- Klavye navigasyon mantığı
- Row order
- Kart overlap fix
- Browser scroll kilidi

Teknik:
- `src/index.css` içine virtual 150% zoom eklendi.
- App root `sali-viewport-zoom` wrapper içine alındı.
- Hero vh değerleri scale ile fiziksel olarak aynı oranı koruyacak şekilde ayarlandı.
