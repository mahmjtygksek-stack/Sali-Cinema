# Kaynak Merkezi AllDebrid — 2 Kasım 2026

RD Token altında maskeli **AllDebrid Token** alanı ve **Çözümleme hesabı** seçimi eklendi. AD anahtarı girilince AllDebrid seçilir. Manuel link/magnet ve torrent türündeki addon kaynakları seçilen hesapla çözülür; URL döndüren addon kendi yapılandırmasını kullanır.

## Ana dosyalar ve kararlar
- `src/components/DetailView.tsx`, `src/App.tsx`: doğrudan ve App callback çözümleme yolları, kaynak arama ve kaydedilmiş sağlayıcı seçimi; mevcut klavye davranışı korunur.
- `src/services/sourceProviders.ts`: aynı magnetin RD ve AD kayıtları birbirini silmeden gösterilir.
- `alldebrid.mjs`: resmi Bearer API, link/unlock, magnet upload/status/files, sınırlı istek/işlem süreleri ve iptal; dış hatalar sabit Türkçe mesajlara çevrilir.
- `server.mjs`: mevcut endpointler ve stream/session/cache/altyazı hattı kullanılır. `debridProvider` opsiyoneldir; eski istemciler RD varsayılanını kullanır. `allDebridToken` RD tokenından ayrıdır; opsiyonel sunucu değişkeni `ALLDEBRID_API_KEY`.
- AD/RD kaynak kimlikleri ayrı; eski RD kimlikleri korunur. Anahtarlar tarayıcı kalıcı deposuna veya kaynak kayıtlarına yazılmaz. AD URL yenilemesinde aynı dosya yolu korunur.
- AD dosya ağacında orijinal torrent indeksi bulunmadığından kesin dosya adı, sezon/bölüm veya tek video kanıtı gerekir; belirsiz çoklu video 422 verir. AD cloud kütüphane araması eklenmedi.
- `electron-builder.yml`: yeni kök modül paket listesine eklendi.

## Hedefli doğrulama
- AllDebrid backend: 155 kontrol; UI: 126; mevcut RD öncelik: 23; Source Center: 509.
- Altyazı regresyonları: 85 + 322 kontrol ve 8 UI grubu. Bağımsız uç durum fixture: 66 assertion. Sözdizimi, dar TypeScript, SSR/AST ve diff kontrolleri PASS.
- RD test fixture'ı gerçek req/res iptal olaylarını temsil etmek için EventEmitter ile uyarlandı; mevcut 23 assertion korundu.
- Canlı AD anahtarı/API/CDN/tam film oynatma, browser/E2E veya piksel kontrolü yapılmadı. Anahtarın ve hesabın gerçek yetkisi kullanıcı tarafından girildikten sonra doğrulanabilir.

## Masaüstü teslim
Dar frontend derlemesi baseline main/LivingInfo çıktısını kurulu dosyalarla byte düzeyinde eşleştirdi. Yalnız görev kapsamındaki üç kaynak farkı, 17 export ve 24 bağımlılık bağlantısı doğrulandı. CSS, vendor, oynatıcı ve galeri dosyaları korundu; full proje build'i yapılmadı.

Yedekli kurulum tamamlandı: iki frontend JS + server değişti, `alldebrid.mjs` eklendi. Diğer 12.425 arşiv girdisi, eski packed body ve 12 unpacked dosya aynı. Kurulum sonrasında paket karşılaştırması PASS. Yalnız HTTP arayüz cache'i yenilendi; altı depolama/cookie dosyasının hash'i aynı kaldı, medya tamponları temizlenmedi.

- Kurulu ASAR SHA256: `d746820620b7359404d0c76c98ca3210f75482b329446f03c741cbb36293a7f7`
- Rollback: `C:/Users/PC/AppData/Local/Programs/SaliCinema/resources/app.asar.backup-alldebrid-20261102`
- Rollback SHA256: `49e37daef82db4d5bf8655db4db0f7b78e794b185a6e05fcacfb1151e10e7901`

Normal uygulama açılışı ve gerçek AllDebrid anahtarıyla kaynak denemesi kullanıcıya bırakıldı. API sözleşmesi: https://docs.alldebrid.com/.
