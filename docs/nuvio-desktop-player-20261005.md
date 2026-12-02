# Masaüstü oynatıcı görünümü — 2026-10-05

Kullanıcının Nuvio masaüstü isteği, aktif Electron native overlay'e uygulandı ve kurulu masaüstüne yedekli aktarıldı. [Resmî Nuvio desktop arayüzü](https://github.com/NuvioMedia/NuvioDesktop/tree/91827354ec31e054ff62d8563ea8ecbb829b01ef/composeApp/src/desktopMain/resources/player-ui) görsel referans olarak incelendi; Nuvio kodu veya oynatma altyapısı aktarılmadı. Somut tasarım: `docs/nuvio-desktop-player-spec-20261005.md`.

- Ana dosyalar: `desktop/player-overlay.html`, `desktop/player-ice-glass.css`. Beyaz 10px zaman çizgisi; solda oynatma/10 saniye sarma/hız/altyazı/ses kapsülü; sağda süreler; üst sağda mevcut tam ekran/kapatma. Nötr koyu menüler ve hafif fade kullanılır.
- Mevcut Bilgi/Bölümler/Oyuncular alanları, ses ve altyazı menüleri, dışarıdan altyazı ekleme, DOM ID/ARIA, klavye odağı ve preview geometrisi korundu. Uzun track adları kesilir; seçenekler kaydırılır. Menülerin dışa taşması mevcut dinamik clamp ile sınırlandırılır.
- JS hover hesabı nedeniyle thumb16px bırakıldı. Footer hesabı1280×720'de≈147px,1600×900'de≈162px; mevcut170px altyazı boşluğuna sığar. Responsive yerleşim ve reduced-motion korunur. Eski stilden miras kalan iki blur kaldırıldı.
- Native bridge, input, seek, auto-hide, video engine, backend, Source Center/preplay TR kontrolü, web fallback ve Android değiştirilmedi. Kurulu diğer12426 dosya (11705 frontend dosyası dahil),12 unpacked dosya byte aynı. EXE ve diğer105 kurulum dosyası ile8 profil dosyası restart öncesinde aynı kaldı. Zoom ayarı korunur.

## Hedefli doğrulama

- `node scripts/test-native-player-layout.cjs`:5 offline DOM/CSS/gerçek JS clamp sözleşme grubu PASS. Kurulum sonrası da PASS.
- `node scripts/test-native-seek-recovery.mjs`:8 fixture PASS.
- `node scripts/test-native-source-subtitles.cjs`:7 native handler/bridge grubu PASS.
- `node --check desktop/player-overlay.js` ve dar `git diff --check`:PASS.
- Bağımsız QA: ID/hidden/focus/track anchor/menü scroll/uzun metin ve footer incelemesi PASS. Root görsel spec incelemesi kabul edildi; gerçek render ile pixel karşılaştırması yapılmadı.
- `release/nuvio-desktop-player-20261005/verify-live.cjs`:kurulu overlay2 dosya exact; server1.0.101/contract4; aktif frontend/index/Source Center/CSS byte eşleşmesi PASS. İlk kontrol scriptindeki ASAR alt yol ayracı Windows `path.join` ile düzeltildi, sonra PASS.

## Kurulum ve sınırlar

Full build, frontend build, browser/E2E veya gerçek film oynatma testi çalıştırılmadı. Yalnız iki statik oynatıcı asset'i kurulu arşivde değiştirildi. Paket hash'i `ef38053d38f3a04d271d6ecd8474454750e627e15538bdce92256e3dae680d23`; önceki paket ve atomik swap yedeği `D:/SaliCinema/task-artifacts/nuvio-desktop-player-20261005/` altında SHA256 doğrulanarak korundu. Paket/kurulum/live sonuçları aynı dizinde JSON raporlarıdır.

Mevcut native tam ekran/Bilgi/Oyuncular düğmelerinin toast davranışı bu görsel görevde genişletilmedi; yeni PiP/Fit vb. işlevler eklenmedi. Olağan native pencere minimum1280×720; olağandışı çok kısa (<≈200px) pencerelerde mevcut JS'nin100px minimum menü clamp'i sınır oluşturabilir. Gerçek video üzerinde görüntü, DPI ve font render kabulü ayrıca yapılmadığından pixel-perfect eşleşme iddiası yoktur.
