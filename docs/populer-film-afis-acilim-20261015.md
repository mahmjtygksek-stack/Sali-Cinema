# Popüler film afiş açılımı — 2026-10-15

Ana sayfadaki **Güncel Popüler Film** rafı normalde dikey afiş gösterir. Fareyle üzerine gelinen veya klavye/kumandayla seçilen kart aynı yükseklikte yatay açılır. Hover sırasında tek kart açılır; fare ayrıldığında klavye seçimi geri gelir.

## Uygulama

- `src/App.tsx`: yalnız ilgili rafa `expandOnFocus` eklendi. Kaydırma yeni kart geometrisini kullanır; görsel hazırlama ölçülen raf genişliği ve DPR ile ilk yatay kartı ve sonraki dikey afişleri hazırlar.
- `src/components/VirtualShelf.tsx`: 217 px normal genişlik, en fazla 310×16/9 px açık genişlik, 310 px görsel yüksekliği, 20 px aralık ve sabit 370 px raf alanı. Dar pencerelerde genişlik rafla sınırlanır. Sanal pencere/park edilen odak korunur.
- `src/components/MediaCard.tsx`: poster ile yatay görsel arasında geçiş. Yatay görsel yalnız açılan kartta istenir; yüklenene kadar poster görünür kalır. Diğer kart modları mevcut çıktısını korur.
- `src/index.css`: yalnız bu modda 300 ms genişlik/konum, 200 ms görsel geçişi; azaltılmış hareket tercihinde animasyon kapalı.

Hover sırasında otomatik yatay kaydırma yapılmaz: animasyon sürerken hedefin fare altından kaçması önlenir. Fare ayrılınca klavye odağının tam görünürlüğü yeniden sağlanır. Dokunma hover durumu oluşturmaz.

## Hedefli doğrulama

- `node scripts/test-popular-film-rail.cjs`: geometri/ters indeks, hover/klavye/dokunma önceliği, parked pencere, geç scroll, veri/raf değişimi, son kart, dar pencere/resize, görsel yükleme, gerçek React SSR, dört eski kart karşılaştırması ve App kaydırma bloğunda 20 durum PASS. MediaCard/VirtualShelf/Media sözleşmesi için dar TypeScript ve App sözdizimi PASS.
- `node scripts/test-navigation-warmup.cjs`: ölçülen genişlik/DPR, dikey hedef, sınırlı görsel kuyruğu ve mevcut sahne kontrolleri PASS.
- Bağımsız QA: 12 eski raf SSR karşılaştırması ve hover geometrisinin 21.600 ara durumu PASS. Bulunan DPR ve hover kaydırma sorunları düzeltildi ve testlerle kapsandı.

Root art-direction kabulü kaynak, SSR ve geometri incelemesine dayanır. Gerçek tarayıcı/piksel, fare hit-test ve compositor performans ölçümü yapılmadı; bu sonuçlar sıfır takılma garantisi değildir. Electron/Android tam derlemesi veya full regression çalıştırılmadı.

## Masaüstü teslimi

Yedekli masaüstü kurulumu tamamlandı. Desteklenen Vite/Rollup derlemesinde kurulu 17 export alias'ı kaynak kökenleriyle sabitlendi; başlangıç JS/CSS çıktısı kurulu dosyalarla byte düzeyinde eşleşti. Yeni kaynak girdilerinin farkı yalnız dört UI dosyasıdır. Yerel ortam dosyaları derlemeye yüklenmedi.

Kurulu arşivde yalnız `dist/assets/index-CdSKkDc6.js` ve `dist/assets/index-B5dQXE5Z.css` değiştirildi. Diğer 12.426 arşiv girdisi, packed veri gövdesi ve 12 unpacked çalışma zamanı dosyası doğrulandı. Kurulu oynatıcı/detay/Perde modülleri ve backend dosyaları korundu; tüm grafiğin derlenen sürümü pakete taşınmadı.

- Kurulu ASAR SHA-256: `14abf48368242a3b6bb83bcdf2241d25d7f83ed8253160a98f6f3db2708ba8bb`.
- Önceki sürüm: kurulumun `resources/app.asar.backup-popular-rail-20261015` dosyası; SHA-256 `b58160b4a1e0dc2a85053ec2cd1eb3ca6ac45166de0f47a3c016c8b105239583`.
- `verify-contract.cjs`, `verify-package.cjs` prepared/installed kontrolleri ve installer/maintenance sözdizimi PASS. Yardımcılar ve kanıtlar `tmp/popular-rail-20261015/delivery/` altındadır.
- Yalnız Electron HTTP arayüz cache'i yenilendi. Beş mevcut storage/cookie dosyasının hash'i aynı; medya tamponu temizlenmedi. Uygulama zorla kapatılmadı, normal uygulama açılışı kullanıcıya bırakıldı.
