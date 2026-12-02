# Kaynak sağlayıcıları — LOTR teşhisi (2026-10-04)

Salt okunur inceleme. Kaynak kodu, sağlayıcı kayıtları ve hesap ayarları değiştirilmedi; test/build/browser veya oynatma yapılmadı. Kurulu masaüstü backend'i üzerinde üç etkin sağlayıcı doğrulandı: SELection 2.35.9, MediaFusion 6.1.6, Comet 2.0.0.

## Canlı bulgular

TMDb kimlikleri yerel resmi metadata köprüsüyle doğrulandı. Aramalar `includeAddons:true` ve `savedSourcesOnly:true` kullandı; RD cloud, yerel arşiv ve Prowlarr taraması başlatılmadı.

| Film | SELection | MediaFusion | Comet |
| --- | --- | --- | --- |
| Yüzük Kardeşliği (120) | İki sorguda 10 ve 14 sonuç | Boş yanıt | 1 sonuç |
| İki Kule (121) | Zaman aşımı | Boş yanıt | 1 sonuç |
| Kralın Dönüşü (122) | Zaman aşımı | Boş yanıt | 1 sonuç |

Yüzük Kardeşliği'nin ikinci sorgusunda kayıtlı RD kaynağı dahil Comet satırı 16. sıradaydı. Sayılar anlık sağlayıcı yanıtlarıdır; oynatılabilirlik doğrulaması değildir.

MediaFusion'ın ham yanıtı `streams:[]`, üst düzey hata alanı yok. Boş sonucun kesin upstream nedeni bu incelemede belirlenmedi; hesap/filtre/katalog nedenlerinden biri kesinmiş gibi sunulmamalı.

Comet'in kayıtlı yapılandırmasında debrid hizmet listesi boş, eski tek-hizmet/API alanları da tanımlı değil. Dönen tek öğe HTTPS URL; torrent kimliği yok. Açıklamanın güvenli kelime sınıflandırması debrid ve bu instance üzerindeki kapalı mod uyarısını gösteriyor. Bu bulgular, film yerine uyarı/placeholder sonucu döndüğünü güçlü biçimde destekliyor. [Resmi Comet kılavuzu](https://github.com/g0ldyy/comet/blob/main/docs/beginner/02-configure-and-install-stremio.md), torrent modu sunucuda kapalıyken torrent-only ayarının placeholder döndürdüğünü açıklıyor; güncel main dokümanı kurulu 2.0.0 ile birebir sürüm kanıtı değildir.

## Aktif kod ve sınırlar

- `addon-registry.mjs` kurulu manifest adresini kullanır. Sali RD Token alanı addonların kendi manifest yapılandırmasına otomatik eklenmez.
- Normalizer geçerli HTTPS URL'yi kaynak kabul eder; etiket önceliği filename → name → title, description kullanılmaz. Comet'in genel adı uyarı açıklamasını örtebilir.
- `src/services/sourceProviders.ts` boş yanıtı açıklamaz; hata/zaman aşımını genel uyarıya çevirir. Yönetim ekranındaki **Etkin**, kayıtlı addonun aramaya katılacağını belirtir; her film için başarılı kaynak garantisi değildir.
- Aktif `DetailView` listesi tüm sonuçları gösterir; SELection adına özel filtre yok. Sıralama nedeniyle diğer sağlayıcılar aşağıda kalabilir.
- Registry aynı URL veya torrent hash/fileIdx çiftini ilk kayıtlı sağlayıcı altında tekilleştirir. Bu LOTR sorgularında yalnız SELection görünmesinin kanıtlanan nedeni olarak tekilleştirme sunulamaz.

Sonraki somut işler: Comet'i debrid hizmetiyle doğru yapılandırmak; MediaFusion'ın kaynak filtrelerini/ayarlarını incelemek; sağlayıcı bazında boş yanıt ve yapılandırma uyarısını kullanıcıya açık göstermek. Bu incelemede bunlar uygulanmadı. Anahtarlar ve özel manifest adresleri çıktıya veya bu rapora kopyalanmadı.

## RD eklendikten sonraki Comet teşhisi

Kullanıcı MediaFusion ve Comet ayarlarına RD eklediğini bildirdi. Güncel üç etkin kayıt ve yeni Comet RD yapılandırması doğrulandı: bir realdebrid hizmeti ve anahtar mevcut; `enableTorrent:false`, `resolutions:{}`. Önceki boş debrid bulgusu artık geçerli değil. MediaFusion Yüzük Kardeşliği aramasında 20 kaynak döndürdü.

Normal kaynak aramasında Comet 6 saniyede zaman aşımına uğradı. Mevcut güvenli JSON istemcisiyle, sadece bellekte daha uzun tanı süresi verilen sorgu daha sonra 1.184 saniyede `RESPONSE_TOO_LARGE` döndürdü: yanıt 2 MiB sınırını aşıyor. Kayıtlı `maxResultsPerResolution:0` sınırsız sonuç istiyor.

Yalnız `maxResultsPerResolution:5` değişikliğiyle yapılan **kaydedilmeyen** sorgu 1.232 saniyede 81.839 byte ve 35 kaynak döndürdü; mevcut normalizer 35'ini de kabul etti, desteklenmeyen kaynak sayaçları sıfır. [Resmi Comet seçim kodu](https://github.com/g0ldyy/comet/blob/main/comet/api/endpoints/stream.py#L119-L165) ve bağımsız QA, 0'ın sınırsız; 5'in çözünürlük başına sınır olduğunu doğruladı. `resolutions:{}` tüm çözünürlüklerin varsayılan açık hali; RD'yi kapatmaz.

Somut çözüm: Comet configure ekranında **Max Results Per Resolution = 5**, ardından yeni manifesti uygulamaya kaydetmek. Bu turda sağlayıcı kaydı, anahtar, kaynak kodu veya global JSON sınırı değiştirilmedi. Sınırlama yanıt boyutunu çözmeye yönelik; Comet scrape/debrid hazırlığı daha önce çalıştığından public instance'ın soğuk aramasında 6 saniyelik süre sınırı ayrı bir risk olarak kalır. Oynatma doğrulanmadı.

## Limit 5 kaydedildikten sonraki kontrol

Kullanıcı hâlâ görünmediğini bildirdi ve filmi Yüzük Kardeşliği olarak belirtti. Güncel Comet kaydı limit5 ve RD tanımlı. İki canlı Fellowship sorgusunda Comet **ready/20** (3.880 ve 4.662 ms); ikinci listede ilk Comet **15. sırada**. SELection16, MediaFusion20 ve kayıtlı RD1 sonucu da vardı. İki Kule ve Kralın Dönüşü için de Comet ready20; ilk Comet sırasıyla13 ve14. Bu koşularda Comet zaman aşımı veya global tekilleştirme kaybı yok.

Aktif UI `DetailView` tüm sonuçları render eder ve Comet hostunu Comet adıyla gösterir. Kaynaklar sağlayıcıya göre gruplu değil, kalite sırasıyla karışıktır. Başlıktaki ChevronDown düğmesinin seçim/filtre handler'ı yok; liste içindeki kaydırma kullanılır. Açık Source Center önceki sonuç state'ini tutabilir; kapatıp Oynat ile yeniden açmak yeni arama başlatır. Bağımsız QA kontrol akışını doğruladı. Gerçek ekran görünümü veya oynatma başarısı doğrulanmadı; kaynak kodu/config/build/browser değişikliği yapılmadı.

## SELection kartındaki dosya ve paket boyutu

Shawshank kartında `58.3 / 117 GB · 54.6 Mbps`, altta `BOYUT 54.3 GB` gösteriliyor. Resmî TMDb köprüsüyle film/IMDb kimliği doğrulandı; mevcut AIO güvenli JSON sorgusunda bu tam metne eşleşen tek stream'in `behaviorHints.videoSize` alanı **58.339.952.712 byte**. Bu **58,34 GB = 54,33 GiB**; iki değer aynı seçili dosya metadata'sıdır, 117 seçili video boyutu değildir. [AIO hazır tamtaro formatter'ı](https://github.com/Viren070/AIOStreams/blob/main/packages/core/src/utils/formatter-definitions.ts#L67), dosya/paket boyutunu bu çift biçiminde; ardından bitrate ve yaş gösterir. Buna göre 117 GB torrent/klasör toplamı, 54,6 Mbps bitrate yorumuyla uyumlu. Gerçek medya Content-Length veya oynatma ölçülmedi.

Aktif `DetailView` byte helper'ı 1024 tabanlı hesabı GB etiketiyle gösteriyor; teknik birim GiB olmalı. Ancak bu helper ondalık olmayan 54 GB üretir; ekran görüntüsündeki 54.3 `BOYUT` kontrolünün mevcut TSX sahibi doğrulanmadığından bu ekranı o implementasyona kesin bağlamamak gerekir. Bu soru için kaynak kodu veya ayar değiştirilmedi.
