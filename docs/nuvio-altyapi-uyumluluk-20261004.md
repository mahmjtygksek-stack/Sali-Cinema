# Nuvio altyapı uyumluluğu — 2026-10-04

## Sonuç
Nuvio'daki addon, kaynak toplama, hesap yönetimi ve Trakt işlevlerinin benzerleri Sali Cinema'nın mevcut mimarisine entegre edilebilir. Bu, Nuvio uygulamasını tek paket olarak taşımak değildir; mevcut backend ve oynatıcıya protokol/API adaptörleri eklemeyi gerektirir. Bu belge uygulanmış özellik değil, hedefli uyumluluk incelemesidir.

## Mevcut durum ve gerekli parçalar

| Alan | Sali Cinema'da mevcut | Gerekli geliştirme |
| --- | --- | --- |
| Kaynak toplama | RD cloud/saved, Prowlarr fallback, Source Center, personal sources | Stremio manifest/stream istemcisi; kaynakları kimlikleri korunarak tek listede toplama |
| Debrid | Real-Debrid resolve/refresh/cache, manuel token önceliği | Hesap bağlama/doğrulama arayüzü; ek debrid servisleri istenirse ayrı adaptörler |
| Addon yönetimi | Aktif kaynak zincirinde bulunmadı | Manifest URL ekleme, aç/kapat/kaldır, kalıcı kayıt, kaynak timeout ve hata durumu |
| İzleme | watchedStore, seriesProgress, syncStore, backend shared state/outbox | Trakt OAuth bağlantısı, geçmiş/liste eşlemesi, tekrar deneme ve çatışma çözümü |
| Cihazlar | Electron aynı backend'i LAN'da eşleşmiş Android'e sunar | Android sözleşmesi/ekranlarına yeni kaynakları bağlama; PC'den bağımsız kullanım ayrı çalışma |

## Mevcut kodla entegrasyon yolu
- `server.mjs` içindeki mevcut search/resolve ve provider akışı kullanılmalı; paralel kaynak sistemi kurulmasın. Yeni addon istemcisi ayrı küçük modülde tutulup bu akışa bağlanabilir.
- `getProviderSuggestions` bugün yalnız Prowlarr toplar ve ağırlıkla RD eşleşmesi bulunmadığında çağrılır. Saved/cloud kaynağı bulunduğundaki erken dönüşler incelenmeden yalnız bu fonksiyona addon eklemek yeterli değildir.
- `DetailView` Source Center ve `App` resolve zinciri aynı kalıcı kaynak kimliğini, türü, TMDb/IMDb kimliğini ve sezon/bölümü taşımalı. Mevcut personal/RD kaynakları yeni sonuçlarla silinmemeli.
- Backend'de TMDb `external_ids` zaten okunuyor; frontend `Media` tipinde genel IMDb kimliği yok. Addon/Trakt istekleri başlıkla tahmin yerine kararlı medya kimliği üzerinden eşlenmeli.
- Addon `url`, `infoHash`, `fileIdx`, `proxyHeaders`, altyazı ve binge bilgileri mevcut player/session modeline açıkça dönüştürülmeli. HTTP header isteyen kaynaklar ile torrent dosya indeksleri doğrudan RD linki gibi varsayılmamalı. İlk desteklenen kaynak türleri belirtilmeli; bütün addonlar otomatik uyumlu sayılmamalı.
- Trakt mevcut watched/shared sync'e köprü olarak eklenmeli. Yerel kayıtları topluca değiştirmek yerine kimlik eşlemesi ve tekrar eden işlem önleme kullanılmalı. Bize ait Trakt uygulama kaydı ve kullanıcı hesap yetkilendirmesi gerekir.

## Uygulama sırası
1. Addon manifest/stream desteği, kaynak normalizasyonu ve mevcut Source Center'a birleştirme.
2. Debrid hesap durumunu yönetme, kaynak sıralama/filtreleme ve backend zaman aşımı/iptal/cache yönetimi.
3. Trakt bağlantısı ve mevcut izleme kayıtlarını koruyan senkronizasyon.
4. Android UI/API uyumu; gerekirse PC'den bağımsız backend/istemci çalışması.

Kabul testleri: doğru film/bölüm, aynı kaynağın tekilleştirilmesi, kayıtlı/personal kaynakların korunması, yavaş/bozuk addon izolasyonu, özel header ve dosya indeksleri, Trakt tekrar/çatışma ve hesap yenileme. Kaynak araması Home gezinmesini bloke etmemeli; sınırlı paralellik, timeout, iptal ve cache kullanılmalı. Bu entegrasyon sıfır donma garantisi vermez.

## Taşınabilirlik ve lisans
NuvioMobile Kotlin/Compose Multiplatform, NuvioTV Kotlin/Compose/Media3 kullanıyor. Sali Cinema'nın React/Electron arayüzüne doğrudan kopyalanabilir bir Node backend paketi olarak değerlendirilmemeli. Resmî repolar GPL-3.0; doğrudan kod kopyalama/uyarlama halinde lisans koşulları dikkate alınmalı. Önerilen yol, belgelenmiş protokol/API için Sali'nin mevcut mimarisinde kendi adaptörlerini geliştirmek.

Stremio uyumlu HTTP addon ile Nuvio plugin/scraper çalıştırma ortamı farklı kapsamlardır. Nuvio'nun barındırdığı hesap servisi ve bütün cihaz desteği yalnız addon desteği eklemekle taşınmaz. Mevcut Android ağ oynatımı PC backend'ine bağlı kalır.

## Resmî kaynaklar
- [NuvioMobile mimari ve lisans](https://github.com/NuvioMedia/NuvioMobile)
- [NuvioTV mevcut addon/plugin/Trakt akışı](https://github.com/NuvioMedia/NuvioTV/blob/dev/docs/essential-mode.md)
- [Stremio addon kaynakları](https://github.com/Stremio/stremio-addon-sdk/blob/master/docs/api/README.md), [manifest](https://github.com/Stremio/stremio-addon-sdk/blob/master/docs/api/responses/manifest.md), [stream](https://github.com/Stremio/stremio-addon-sdk/blob/master/docs/api/responses/stream.md)
- [Trakt resmî API](https://github.com/trakt/trakt-api)

Bu tur source code/config değiştirilmedi, addon kurulmadı, hesap bağlanmadı; test veya build çalıştırılmadı.
