# Ortak kaynak altyapısı — 2026-10-04

İlk çalışan temel, mevcut Source Center ve search/resolve/oynatıcı zincirine eklendi. Nuvio kaynak kodu kopyalanmadı; belgelenmiş Stremio HTTP protokolü için ayrı adaptör yazıldı. Kaynak doğrulamasından sonra **Windows 1.0.100 yedekli kuruldu**; Android compile/test geçti, yeni APK üretilmedi. Dağıtım kanıtı: [dağıtım raporu](kaynak-altyapisi-dagitim-20261004.md).

## Davranış

- Source Center'daki **Kaynak sağlayıcıları** panelinden HTTPS manifest ekleme, etkinleştirme/devre dışı bırakma ve silme yapılabilir. Panel ayrıca manuel veya kayıtlı RD anahtarının geçerliliğini, Premium durumunu ve süresini kontrol eder; anahtar kullanıcıya veya loglara geri döndürülmez.
- Etkin addon varsa kayıtlı RD/personal kaynaklar ile addon sonuçları birlikte görünür. Kaynak yoksa mevcut yerel arşiv, RD bulut ve Prowlarr aramaları da sınırlı süreyle çalışır. Kayıtlı kaynaklar korunur; hızlı kayıtlı-kaynak yolu gereksiz bulut taramasına dönüşmez. Addon yokken eski arama akışı sürer.
- Addon eşlemesi sunucunun TMDb `external_ids` yanıtından alınan IMDb kimliğiyle yapılır. Film/dizi, TMDb, sezon ve bölüm bağlamı opak `addon:` seçiminden resolve işlemine kadar doğrulanır. Özel bölüm sezonu 0 desteklenir; başlıkla başka film tahmin edilmez.
- Destek: doğrulanmış doğrudan HTTPS video dosyaları ve RD üzerinden `infoHash`/`fileIdx` torrent kaynakları. Dosya indeksi 0 korunur; dizi paketinde belirsiz/çelişkili bölüm veya yanlış seçili dosya-link eşleşmesi oynatılmaz. Arama torrent eklemez; seçilen kaynak resolve edilir. Hazır torrent, doğrulanmış dosya indeksinde generic dosya adı yüzünden tekrar eklenmez.
- Android ortak backend'den gelen hazır veya opak kaynak seçeneklerini gösterir. Kullanıcının seçtiği opak kaynak başarıyla çözüldükten sonra mevcut oynatıcı açılır; geç kalan yanıt başka film/bölümü açmaz.

## Teknik kararlar ve API

- `addon-registry.mjs`: kalıcı kayıt, manifest doğrulama, HTTP istemcisi, kaynak normalizasyonu ve kısa ömürlü opak kaynak kimlikleri. En çok 32 addon; ortak 3 ağ slotu, sınırlı kuyruk/sonuç/cache; provider isteği 6 saniye, addon arama bütçesi en çok 6,5 saniye. Bütçe dolunca hazır sonuçlar korunur; eksik/zaman aşımı sonuçları cache'e girmez. Kullanıcı iptali bütün bekleyen işi durdurur.
- `data/addons.json` mevcut `DATA_ROOT` altında atomik yazılır. Yapılandırılmış manifest URL'si gizli parametre içerebilir: yalnız bu depoda tutulur; listeleme API'si URL yolunu/parametrelerini döndürmez. Bozuk kayıt dosyası korunur, diğer medya kaynakları çalışmaya devam eder. Addon arama cache'i 60 saniye, opak kimlikler 15 dakika bellekte yaşar; geçici URL'ler RD kaynak deposuna yazılmaz.
- DNS cevapları ve yönlendirmeler doğrulanır; özel/yerel ağ adresleri engellenir ve bağlantı doğrulanmış adrese sabitlenir. Oynatıcı/ffprobe doğrudan dış URL yerine aynı güvenli istemciyi kullanan loopback relay'e gider. MIME ve ilk ikili dosya imzası kontrol edilir; Range/HEAD ve küçük başlangıç istekleri aynı doğrulanmış prefix üzerinden sunulur. Cache kimliği sağlayıcı, içerik ve URL'yi kapsar.
- `/api/addons`: GET liste; POST kayıt. `/api/addons/:id`: PATCH etkinlik, DELETE kaldırma. Değişiklikler mevcut eşleştirme kontrolüne ek olarak yerel masaüstü erişimi/origin kontrolü ister; eşleşmiş Android okuyabilir ve kaynak çözebilir.
- `/api/real-debrid/search`: eklemeli `includeAddons` alanı, birleşik `savedSources`/`suggestions` ve güvenli `providers` tanıları. `/api/real-debrid/resolve`: `addon:` yanında mevcut `personal:` ve RD desteği. `/api/real-debrid/account`: yalnız güvenli hesap durumunu döndürür. `/api/addons/playback/:sessionId`: mevcut oturum/eşleştirme modeliyle ikili medya relay'i.
- Panelde iptal edilebilir istekler, eski sonuçları atma, Tab odağı, Escape/Backspace ve önceki odağa dönüş korunur. App ve DetailView capture navigasyonu bu panel açıkken devreye girmez.

## Ana dosyalar

- Backend: yeni `addon-registry.mjs`; `server.mjs` içinde ilgili arama, resolve, hesap ve relay yardımcıları/endpointleri. `electron-builder.yml` yeni modülü paket kapsamına alır.
- Web: yeni `SourceProvidersPanel.tsx`, `src/services/sourceProviders.ts`; `DetailView.tsx` panel ve birleşik liste; `App.tsx` kaynak bağlamı ve modal input önceliği.
- Android: `data/Models.kt`, `ui/MainViewModel.kt`, `ui/screens/SourceScreen.kt`; mevcut Retrofit ve ExoPlayer akışı kullanılır.
- Hedefli testler: `scripts/test-addon-registry.mjs`, `scripts/test-addon-source-center.cjs`, `scripts/test-source-providers-ui.mjs`, Android `SourceChoicesTest.kt`. Yeni dependency veya paralel oynatıcı eklenmedi.

## Doğrulama

| Kontrol | Sonuç |
| --- | --- |
| `node scripts/test-addon-registry.mjs` | 17 fixture grubu PASS: DNS/redirect, medya imzası, cache, iptal, zaman aşımı ve hazır sonuçların korunması. |
| `node scripts/test-addon-source-center.cjs` | 243 aktif backend kontrolü / 14 grup PASS: endpoint/middleware, birleşim, bağlam, dosya indeksi ve hazır torrent tekrar kullanımı, relay/Range/HEAD ve eski davranış. |
| `node --import tsx scripts/test-source-providers-ui.mjs` | 15 vaka PASS: birleştirme, güvenli mesaj, hesap durumu, istek yaşam döngüsü ve klavye odağı. |
| `node scripts/test-rd-token-priority.cjs` | Önceki RD düzeltmesi için 23 vaka PASS. |
| İlgili web dosyalarıyla TypeScript program kontrolü | PASS, emit yok. |
| `node --check server.mjs`, `node --check addon-registry.mjs`, `git diff --check` | PASS. |
| Gerçek `Models.kt` + `SourceChoicesTest.kt`, yerel Kotlin compiler/JUnit | 6 test PASS; bağımsız QA tekrarında da PASS. |
| Devam turunda normal Gradle `compileDebugKotlin` + yalnız `SourceChoicesTest` | PASS: MainViewModel/SourceScreen derlendi; 6 test/0 hata, BUILD SUCCESSFUL. |

Bağımsız QA backend/UI sözleşmelerini ve son arama-bütçesi değişikliğini tekrar doğruladı; açık blocker bulunmadı. İlk bütçe testindeki timeout sınıflandırma hatası düzeltildi; final 17 grup geçti.

## Sınırlar / sonraki adım

- İlk offline Android kontrolü AGP 8.9.1 cache çözümlemesinde durdu; devam turundaki tek normal hedefli Gradle çalıştırması compile/test açığını kapattı. Yeni APK paketleme/telefon kurulumu yapılmadı; dependency/config upgrade yok.
- Canlı addon kurulumu, gerçek medya oynatımı, browser/E2E ve full regression yapılmadı. Devam turunda yalnız ilgili frontend/masaüstü paketi build edilip yedekli kuruldu ve loopback doğrulandı. Fixture başarısı bütün üçüncü taraf addonların veya donmasız oynatmanın garantisi değildir.
- HLS/DASH playlist, özel `proxyHeaders`, `externalUrl`/YouTube/NZB ve addon tarafından verilen ayrı altyazı kaynakları bu adaptörde desteklenmez. Mevcut altyazı/ses sistemi korunur. Relay tek mutlak byte-range destekler; suffix/çoklu range reddedilir.
- Trakt bağlantısı/senkronizasyonu uygulanmadı: bize ait uygulama kaydı ve kullanıcı OAuth yetkisi gerekir; mevcut izleme geçmişi değiştirilmedi. Yeni debrid markaları, plugin/scraper kodu çalıştırma ortamı ve PC'den bağımsız Android backend bu temelin dışında kalır.
- Frontend ve yeni backend modülü birlikte paketlenmelidir; yalnız eski backend hotfix'i yeterli değildir. Windows 1.0.100 dağıtımında bu bütünlük kurulu ASAR/source ve HTTP entry kontrolleriyle doğrulandı.
