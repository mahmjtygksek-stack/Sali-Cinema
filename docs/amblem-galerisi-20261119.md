# Film Serileri · Amblem Galerisi

19 Kasım 2026 tarihinde Sali Cinema masaüstüne kuruldu. Ana sayfadaki Film Serileri bölümü ve **Tümünü gör** arşivi aynı amblemleri ve izleme ilerlemesini gösteriyor. Masaüstü galerisinde her sayfada iki sıra ve üç sütun var. Dar pencerelerde sütun sayısı azalıyor.

## Görseller

118 koleksiyonun her birinin kendi TMDB koleksiyon kimliğine bağlı ayrı bir amblemi var. Seçilen taslaktaki altı görsel doğrudan kullanıldı. Diğer 112 seri için çizilen siluetlerin içinde ilgili serinin yerel katalog görseli kullanıldı. Yeni görseller toplam 4.147.930 bayt ve çevrimdışı yükleniyor.

`scripts/film-series-emblems/` içindeki çizimleri veya taslaktan gelen görselleri güncelledikten sonra `node scripts/film-series-emblems/render.cjs` dağıtılacak WebP dosyalarını yeniden üretir. Yeni bir koleksiyon eklendiğinde ona özel çizim de eklenmelidir. `scripts/test-film-series-emblems.cjs` katalogdaki her kimlik için görseli, saydamlığı, benzersizliği ve kenarlardaki taşmayı denetler.

## Arayüz

`src/components/SeriesEmblemCard.tsx` ve eşlik eden CSS her iki görünümün kartlarını tanımlar. `FilmSeriesOrbitGallery.tsx` ve CSS dosyası ana sayfadaki sayfalamayı, dokunmayı ve iki boyutlu gezinmeyi yönetir. `src/App.tsx` içindeki arşiv akışı, detaydan dönüşte koleksiyonu kimliğiyle bulur. Koleksiyon bu sırada filtreden çıkmışsa odak en yakın geçerli karta döner.

## Doğrulama ve teslim

- Görseller için `node scripts/test-film-series-emblems.cjs` geçti. 118 farklı amblemin önizlemesi incelendi.
- `node scripts/test-series-progress.mjs` 118 koleksiyonda izleme durumlarını doğruladı.
- 15 hedefli çevrimdışı gezinme testi geçti. Son karta erişim, filtrelenmiş ve boş arşivler, detaydan dönüş, kolon sayısı değişimi, dokunma ve görsel yükleme hatası kapsandı.
- Kurulum sonrası 129 paket girdisi ve 118 amblemin kaynakla birebir eşleştiği doğrulandı. Önceki paketten 12.429 giriş korundu. Uygulama penceresinde uçtan uca test yapılmadı.
- Kurulu paket SHA-256 değeri `72a0a86a74f33667611ecbc3dbf5eb03508d5dd2ac5fa43c8b2779ce25412efd`. Geri dönüş kopyası `%LOCALAPPDATA%\Programs\SaliCinema\resources\app.asar.backup-emblem-20261118`. Önceki paketin özeti kurulumdan sonra doğrulandı.
