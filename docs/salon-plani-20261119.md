# Film Serileri · Salon Planı

19 Kasım 2026'da Sali Cinema masaüstüne kuruldu. Ana sayfadaki Film Serileri satırı artık bir multipleks: her seri bir koltuk bloğu, her film bir koltuk. Seriler TMDB oy toplamına göre en popülerden başlar, 12'şerli salonlara bölünür. Galeride film adı ya da afişi görünmez; filmler seri içi ekranda kalır.

## Davranış

- Koltuk, `watchedStore` anahtarıyla (`movie-<tmdbId>`) dolar: oynatıcının %90 kancası ya da elle ✓ işaretleme. Salona dönüldüğünde yalnız yeni dolan koltuk oturma animasyonu alır; açılışta mevcut izlenenler sessizdir.
- Koltuk sayıları `getSeriesProgress` ile aynı birleştirmeden gelir (`src/services/seriesSalon.ts`), filtrelerle birebir tutarlıdır.
- Durumlar: tüm filmler izlendiyse **KAPALI GİŞE**; vizyondakiler bitti ama yeni film yoldaysa **YENİSİ YAKINDA**. Seçili serinin sıradaki koltuğu nabız gibi atar.
- Serinin "tamamlandı" sayılması vizyona girmemiş filmleri de gerektirir (mevcut kural değişmedi).

## Perdeye yürüyüş ve seans saati (ikinci teslim)

- Seçili bloğa tıklamak ya da Enter: ışıklar kararır, kamera perdenin merkezine ilerler, perdedeki görsel tam ekran olur ve seri içi ekranın kararmış arka planına dönüşür. Köprü katmanı `document.body` üzerindedir; ana sayfa kapanırken ekranda kalır, seri içi ekran boyanınca çekilir. Dönüşte salon perdeye yakın başlar, geri çekilir ve aynı blok kısa bir halkayla işaretlenir. Hareket yalnız transform/opacity; azaltılmış hareket tercihinde doğrudan açılır.
- App'in odaksız Enter yolu `sali:film-series-open` olayıyla önce galeriye sorar (dikey ok olayıyla aynı desen).
- Perdede seans saati: başlanmamış seride toplam, başlanmışta kalan süre ve "Şimdi başlarsan bitiş · yarın 04:12"; tamamlanınca salonda geçen süre; yeni film bekleyen seride yoldaki film sayısı. Yalnız vizyondaki filmler sayılır.
- Süreler `src/filmSeriesRuntimes.ts` (TMDB `/movie/{id}` runtime; koleksiyon uç noktası süre vermez). Yeniden üretim: uygulama/köprü açıkken `node scripts/build-film-series-runtimes.mjs` (köprü adresi `SALI_TMDB_BRIDGE`); betik token okumaz. 479 filmin vizyondaki 463'ünde süre var; eksik 16'sı vizyona girmemiş.

## Gala geri sayımı (üçüncü teslim, 2026-11-20)

- Vizyon durumu artık TMDB çıkış tarihine göre bugünle karşılaştırılır (tarih yoksa yıl). `FILM_SERIES_RELEASES` aynı üretici betikle `src/filmSeriesRuntimes.ts` içinde; 479 filmin 472'sinde tarih var. Gala günü gelen koltuk kendiliğinden açılır ve seans süresine eklenir.
- Seçili blokta en yakın galanın koltuğunda sayaç ("27 GÜN", "YARIN", "BUGÜN GALA"); perdede "SIRADAKİ GALA" satırı; vizyondakileri biten seride saat gala geri sayımına döner; damga "GALA · 16 HAZ 2027" ya da "TARİH BEKLENİYOR".
- Kurulu paket 36254475, geri dönüş c883d6d8 (`app.asar.backup-salon-gala-20261120`, `tmp\salon-gala-20261120\install-salon.ps1 -Rollback`).

## Dosyalar

- `src/components/FilmSeriesSalonPlan.tsx` / `.css`: galeri; eski `FilmSeriesOrbitGallery` sözleşmesini (props, `data-film-series-*`, `.fso-all`, `sali:film-series-vertical`) korur.
- `src/services/seriesSalon.ts`: koltuk hesabı ve popülerlik sıralaması.
- `src/filmSeriesAccents.ts`: seri vurgu renkleri; `node scripts/build-film-series-accents.mjs` afişlerden yeniden üretir.
- `src/App.tsx`, `src/main.tsx`: lazy import, `loadedItems`/`isVisible` ve sıralama. Eski galeri dosyaları duruyor; geri dönmek için import'u eski haline almak yeterli.

## Doğrulama ve teslim

- `tsc --noEmit` temiz, `node scripts/test-interface-continuity.mjs` geçti. Gerçek katalogla 9 koltuk mantığı kontrolü geçti (118 seride sayılar `getSeriesProgress` ile aynı).
- Kurulu `App.tsx` önceki teslimin sourcemap'inden çıkarıldı; satır sonları dışında bugünkü kaynakla (Salon değişiklikleri geri alınmış haliyle) birebir aynı. Kurulmamış intro çalışması (`EmbyPlayer.tsx`, `introDetection.ts`) derlemede `tmp/intro-web-20261104/baseline` kopyalarıyla değiştirildi. `.env` okunmadı.
- `tmp/salon-plan-20261119/prepare-salon.cjs` eski paket gövdesini bit bit korudu, 11 yeni dosya ekledi, `dist/index.html`'i değiştirdi; 12 unpacked hash eşleşti.
- Kurulu paket SHA-256 `143eb0b2cfeb5bce5c2d07050e3acd7158eb76e1fca2d1e04e64711a5a93a21a`. Geri dönüş kopyası `%LOCALAPPDATA%\Programs\SaliCinema\resources\app.asar.backup-salon-20261119` (`72a0a86a…`). Geri almak için: `tmp\salon-plan-20261119\install-salon.ps1 -Rollback` (uygulama kapalıyken).
- Uygulama penceresinde görsel/uçtan uca test yapılmadı.
