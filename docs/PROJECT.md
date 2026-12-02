# Sali Cinema — Proje Haritası

Son kaynak incelemesi: **2026-09-26**. Bu belge çalışma ağacındaki kodu özetler; kurulu uygulamanın aynı sürümde olduğunu veya kodun testlerden geçtiğini garanti etmez. Bu incelemede test, typecheck, lint ve build çalıştırılmadı. Çalışma kuralları için önce [AGENTS.md](../AGENTS.md) okunmalı.

## Amaç ve çalışma akışı

Film/dizi keşfi, film serileri ve stüdyo koleksiyonları, kaynak seçimi, oynatma, altyazı, izleme listesi ve kaldığın yerden devam özelliklerini birleştiren kişisel medya uygulaması. TMDb içerik bilgisi sağlar; video kaynakları Real-Debrid, bağlı yerel arşiv veya kullanıcı tarafından eklenen dosyalardır.

- **Web:** `index.html` → `src/main.tsx` → `src/App.tsx`. Ekran geçişleri büyük ölçüde React state ile yönetilir; ağır ekranlar lazy yüklenir.
- **Sunucu:** `server.mjs`, Express API'lerini ve geliştirmede Vite middleware'ini aynı süreçte çalıştırır. Production'da hazır `dist/` içeriğini sunar.
- **Masaüstü:** Electron aynı sunucuyu başlatıp React arayüzünü loopback adresinden açar. Aynı backend LAN üzerinden eşleşmiş Android istemcisine hizmet verir.
- **Android:** WebView sarmalayıcısı değil, ayrı Kotlin/Compose istemcisidir. Katalog, kaynak, senkronizasyon ve ağ üzerinden oynatma için ortak backend'i kullanır; cihazdaki dosyaları doğrudan da açabilir.

## Teknoloji ve komutlar

Node **22–24**, ESM sunucu (`.mjs`), Electron tarafında CommonJS (`.cjs`); React 19, TypeScript 5.8, Vite 6, Tailwind 4. `motion` animasyon, `lucide-react` ikon sağlar. Express 4 HTTP katmanı, `dotenv` konfigürasyon, `ffmpeg-static`/`ffprobe-static` medya işleme ve analiz, `electron-updater` güncelleme içindir. `electron-builder` Windows paketleri üretir. `sharp`/`png-to-ico` görsel üretim araçlarıdır. Bazı frontend bağımlılıkları `devDependencies` altında bulunur; bu sınıflandırma kullanılmadıkları anlamına gelmez.

| Script | Rolü / önemli ayrım |
| --- | --- |
| `dev`, `dev:rd` | `server.mjs`: API + Vite; varsayılan port 3001. |
| `dev:vite` | Yalnız Vite, port 3000; `/api` isteklerini 3001'e proxy eder. Backend ayrıca gerekir. |
| `start` | Mevcut frontend çıktısıyla production sunucusu; build yapmaz. |
| `build`, `start:fast`, `start:prod` | Vite çıktısı üretimi; son ikisi ardından production başlatır. |
| `desktop:start`, `desktop:pack`, `desktop:internal`, `desktop:dist` | Çalıştırma/paketleme; build adımları içerir. `electron-builder.yml` paket kapsamını belirler. |
| `android:release`, `android:internal` | Android dağıtım araçları; sürüm bilgisi `package.json` → Gradle. |
| `build:*preload`, `catalog:export`, `build-search-titles.mjs` | Katalog kaynakları, `public/catalogs` JSON'ları ve arama indekslerinin üretimi. |

`package-lock.json` bağımlılık kilididir. `package.json` içindeki `saliCinema` alanı Android sürüm/paket ve güncelleme sözleşmelerini de taşır. `vite.config.ts` proxy, ön yükleme ve vendor chunk ayrımlarını içerir; `@` alias'ı repo köküne işaret eder.

## Aktif frontend dosyaları

- `src/App.tsx`: ana ekran/state koordinasyonu, katalog rafları, arama, koleksiyon geçişleri, izleme durumu, kaynak/oynatıcı akışı ve global klavye navigasyonu.
- `src/components/`: `CinemaHero`, `BrandHubs`, `MediaCard`, `VirtualShelf`; ana film serisi galerisi `FilmSeriesOrbitGallery`, seri içi ekran `FilmSeriesAtlas`; yönetmen ekranı `DirectorTemporalAtlas`. `LivingInfoView` detay deneyimi, `DetailView` kaynak merkezi ve bölüm/kaynak çözümleme, `EmbyPlayer` oynatma koordinasyonu. `PersonalMediaScreen` kişisel dosyalar, `DevicePairingPanel` telefon eşleştirmesidir.
- `src/types.ts`, `src/data.ts`: temel medya/koleksiyon modelleri ve başlangıç verileri. `*Preloaded.ts`, `*.generated.ts`, kronoloji/yıl dosyaları katalog girdileridir. `src/index.css` ve bileşen CSS'leri görünümü taşır; `src/desktop.d.ts` Electron köprüsünün frontend tip sözleşmesidir.
- `public/catalogs/`: çalışma zamanında yüklenen katalog ve arama JSON'ları; diğer `public/` klasörleri afiş/logo varlıklarıdır. `sw.js` uygulama kabuğu için service worker içerir; indirilebilir film deposu değildir.
- UI akıcılığı: `MediaGrid` satır memo yapısını, `VirtualShelf` pasif rafın son penceresini korur. `MediaCard` gerçek kart genişliğine göre responsive görsel seçer; odak parlamasının sabit katmanı opacity ile geçiş yapar. `src/services/imageWarmup.ts` App'te yatay/dikey komşuları 2 eşzamanlı/16 decoded kaynak sınırıyla hazırlar.
- Ana sayfa dikey gezinmesi native smooth scroll kullanır. Electron `prepareHomeNavigationSurfaces` yalnız gizli açılışta ilk dizi rafını rasterize eder ve viewport'u sıfırlar; `mainWindowReadyForDisplay` kapısı korunmalıdır. Teknik ölçüm sınırları ve hedefli testler: `docs/home-row-akicilik-20260929.md`.

### `src/services/` ile kökteki `services/` farklıdır

| Konum | Görev |
| --- | --- |
| `src/services/tmdb.ts`, `tmdbTransport.ts`, `livingInfo.ts` | Katalog/detay/bölüm bilgisi; önce `/api/tmdb`, gerektiğinde yapılandırılmış doğrudan geliştirme erişimi. |
| `catalogStore.ts` | Katalog JSON'larını lazy yükleme, istek tekilleştirme, bellek snapshot'ları ve ön yükleme. |
| `catalogSearch.ts`, `catalogSearchRemote.ts`, `useCatalogSearch.ts` | Türkçe/orijinal başlık ve alias eşleştirme, yerel/uzak arama koordinasyonu. |
| `watchedStore.ts`, `seriesProgress.ts`, `syncStore.ts` | İzlendi/bölüm ilerlemesi, tamamlanan seriler, ortak durum ve kalıcı senkronizasyon outbox'ı. |
| `networkTimeout.ts`, `introDetection.ts`, `aiSubtitles.ts` | İptal edilebilir API zaman aşımı, jenerik atlama hesapları, yerel AI altyazı keşfi ve aday doğrulama. |
| `services/ai-subtitle-local/` | Ayrı Python altyazı üretim/iyileştirme hattı: NLLB/CTranslate2 çeviri, isteğe bağlı Ollama düzeltme, kalite kontrol, profiller/sözlükler, correction memory ve kütüphane manifestleri. Express bu hattın ürettiği kütüphaneyi okuyabilir; her oynatmada Python hattı çalışmaz. |

## Backend ve API sınırları

`server.mjs` büyük ve merkezi bir modüldür: kaynak bağlama/çözümleme, TMDb proxy, yerel arşiv indeksleme, cihaz eşleştirme, JSON durum saklama, altyazılar, medya oturumları, byte-range relay/cache, FFmpeg işleri, mobil katalog ve güncelleme dağıtımı burada birleşir. İlgili endpoint ve yardımcılarını birlikte incelemek gerekir.

| Endpoint ailesi | Görev |
| --- | --- |
| `/api/system/profile`, `/api/*/health` | Sürüm/sözleşme, kapasite ve servis durumu. |
| `/api/tmdb`, `/api/mobile/{home,detail,search}`, `/api/mobile/tv/:id/season/:season` | Web proxy ve Android katalog verisi. |
| `/api/real-debrid/{search,resolve}` | Kayıtlı/yerel/cloud kaynak bulma, link veya magnet çözümleme. |
| `/api/real-debrid/stream/:sessionId`, `media-info`, `status`, `refresh`, `prefetch` | Oturuma bağlı medya aktarımı, analiz, kaynak yenileme ve ön yükleme. |
| `/api/real-debrid/segment-playback/*`, `transcode-audio/*`, `storyboard/*`, `preview-frame/*` | Bölümlü oynatma, ses uyumluluğu, seek önizlemesi ve iş temizliği. |
| `/api/personal-media`, `/:id/play`, `/:id/progress`, `/:id/bind` | Kayıtlı kişisel dosyalar, oynatma/ilerleme ve içeriğe bağlama. `/api/local-library/*` bağlı arşivin indeks/prefetch yönetimidir. |
| `/api/subtitles/*`, `/api/ai-subtitles/*`, `/api/real-debrid/{subtitles,audio-tracks}/*` | Altyazı kataloğu/cache/üretimi, AI kütüphanesi ve gömülü parça bilgileri. |
| `/api/pairing/*`, `/api/sync/{state,merge}` | Eşleştirme ve paylaşılan kullanıcı durumu. |
| `/api/mobile/{release,apk}`, `/api/desktop-updates/*` | Güncelleme metadatası ve paket sunumu. |

Frontend göreli API URL'leri kullanır. Sunucu yerel ağ erişim sınırı, eşleşmiş cihaz kimliği, hassas istek kısıtları ve async hata middleware'i uygular. Medya oturum ID'si erişim yetkisi yerine geçmez. Dosya yollarını HTTP üzerinden keyfi kaydetmek yerine güvenilir dosya seçicisi ve opak ID modeli korunur.

## Electron ve Android

- `desktop/main.cjs`: uygulama/pencere/tray yaşam döngüsü, kullanıcı ortamı, backend, port seçimi, IPC, güncellemeler ve native oynatıcı pencereleri. `backend-port.cjs` port çakışmalarını yönetir; varsayılan masaüstü portu 3210'dur, kesin port çalışma anında seçilebilir.
- `desktop/preload.cjs`: izinli `window.saliDesktop` API'si. Renderer'da `contextIsolation` ve sandbox açıktır, Node entegrasyonu kapalıdır; IPC göndereni doğrulanır.
- `desktop/media-bridge.cjs`: Zurg/rclone bağlı arşiv ve cache süreçlerinin yönetimi, MPV çalıştırma/komutları. `native-video-host/VideoHost.cs` Windows video host'udur. `player-overlay.{html,js,css}`, `player-ice-glass.css`, `player-overlay-preload.cjs` native oynatıcı kontrolleri ve köprüsüdür.
- `android-app/app/src/main/java/com/salicinema/app/`: `MainActivity` navigasyon, `ui/MainViewModel` uygulama koordinasyonu; `data/SaliApi` Retrofit sözleşmesi, `SaliRepository` HTTP/auth, `BackendStore` DataStore saklama, `SyncMergePolicy` birleştirme. Compose ekran/bileşenleri `ui/` altındadır; Coil görselleri yükler. `DeviceMediaViewModel`/`DeviceMediaScreen` SAF dosyaları ve PC kütüphanesini yönetir.
- Android'in aktif `PlayerScreen` fonksiyonu **`ExoPlayerScreen.kt`** içindedir (Media3/ExoPlayer). `PlayerScreen.kt` içindeki `LegacyVlcPlayerScreen` ve libVLC bağımlılığını aktif varsayılan oynatıcıyla karıştırma. `player/PlaybackPolicy.kt` ve `PlaybackDiagnostics.kt` oynatma kararları/ölçümleridir.

## Medya, altyazı ve input

- Kaynak çözümlemesi ortak `streamUrl`/`nativeSessionId` sözleşmesini üretir. `EmbyPlayer` masaüstü köprüsü varsa MPV'ye geçer; tarayıcıda HTML video ve gerektiğinde HLS/MSE, bölümlü oynatma veya uyumluluk fallback'lerini yönetir. HLS.js mevcut kodda CDN'den dinamik yüklenir; npm bağımlılığı değildir.
- Sunucu byte-range, disk blok cache'i, prefetch, ses remux ve segment oturumlarını yönetir. Seek ve ses değişiminde zaman çizelgesi, iptal edilen istekler ve eski oturumların temizliği beraber korunmalıdır. Android Media3 HTTP kimlik doğrulaması ve yerel `content://` erişimi kullanır.
- Altyazı yolları: gömülü parçalar, elle eklenen SRT/VTT (native tarafta ASS/SSA da), OpenSubtitles, cache ve yerel AI kütüphanesi. Sunucu VTT sunumu/zaman kaydırma sağlar. `generate-turkish` hazır Türkçe/yerel AI sonucu yoksa yapılandırılmış OpenAI çeviri yolunu kullanabilir; Python yerel hattından ayrıdır. AI aday etiketleri, kaynak önceliği ve kullanıcı seçimi korunmalı.
- `App.tsx` capture aşamasındaki klavye olaylarıyla raf/satır/kart odağını, arama ve modal önceliğini yönetir. `KeyboardNavigationGuide` görsel rehberdir; tek input merkezi değildir. `EmbyPlayer` ve native overlay kendi oynatma/menu kısayollarına sahiptir. Ok/Enter/Escape akışı, input/textarea odağı, event yayılımı ve geri dönüş odağı yeni ekranlarda korunmalı. Electron `before-input-event` F11'i yönetir, reload/zoom kısayollarını sınırlar. Android dokunma ve geri navigasyonunu kendi Compose katmanında uygular.

## Saklama ve konfigürasyon

- Sunucu `.env.local` ardından `.env` yükler; gizli değerleri rapora/renderer'a taşımamak gerekir. Başlıca değişken grupları: `PORT`, `HOST`, `TMDB_TOKEN`, `REAL_DEBRID_TOKEN`, `SALI_RUNTIME_ROOT`, `SALI_CACHE_ROOT`, `LOCAL_LIBRARY_ROOTS`, `STREAM_CACHE_*`, `SEGMENT_PLAYBACK_*`, OpenSubtitles ve AI sağlayıcı ayarları. Örnekler `.env.example` ve `desktop/desktop.env.example` içindedir.
- Varsayılan sunucu verisi repo `data/` altında; paketli masaüstünde `app.getPath("userData")` altındaki `desktop.env` ve `data/` kullanılır. `real-debrid-sources.json`, `personal-media.json`, `local-library-index.json`, `paired-devices.json`, `shared-user-state.json` kalıcı JSON depolarıdır. Medya cache kökü ayrı yönlendirilebilir; cache ile kullanıcı durumunu karıştırma.
- Web'de localStorage watched/resume/watchlist ve sync snapshot/outbox tutar. Android DataStore eşleştirme/backend ve kullanıcı durumunu; kişisel dosya katmanı kalıcı URI izinleri ve yerel tercihleri tutar. Paylaşılan sync revision/operation kimlikleri ve silme işaretleri korunmalıdır.

## Doğrulama ve geliştirme kuralları

- `lint`: `tsc --noEmit` + `lint:runtime` (`node --check`); ESLint scripti yok. `tsconfig.json` ağırlıkla `src`, sunucu, Vite ve `.mjs` scriptlerini kapsar; TypeScript kontrolü Electron CJS davranışını doğrulamaz.
- `scripts/test-*.mjs`/`.cjs`: Node tabanlı katalog/arama, arayüz sözleşmesi, sync/pairing, backend güvenliği, cache/seek/oynatma ve kişisel dosya testleri. `desktop/run-smoke.mjs` Electron smoke akışıdır. Android `src/test` JUnit politika/sync testleri, `src/androidTest` cihaz oynatma ve Compose testleridir.
- `release:quality`/`release:all` geniş test/build/paket zincirleridir; rutin doğrulama diye otomatik çalıştırma. AGENTS.md uyarınca yalnız ilgili hedefli doğrulama; full regression, tüm proje build'i ve browser/E2E için açık kullanıcı isteği gerekir.
- Yeni özellikte mevcut servisleri, `Media`/`PlayerSource` ve backend/Android modellerini birlikte koru. Kaynak bağlamı (`tmdbId`, tür, sezon/bölüm) kaybolmamalı; kayıtlı kaynak ekleme diğer kaynakları silmemeli. Aramada ortak çok dilli eşleştirmeyi, UI'da lazy katalog/virtual shelf ve iptal edilebilir istek pattern'lerini kullan.
- Kaynak dosya eklemek paketli uygulamaya eklemek değildir: `electron-builder.yml` kapsamı, preload tipleri, Android sözleşmesi ve katalog üretim zinciri gerektiğinde ayrıca değerlendirilir. Kaynak değişikliği kurulu EXE/APK'yi kendiliğinden güncellemez.

## Aktif kodu geçmiş kopyalardan ayırma

Giriş/import zinciri ve paket kapsamı esas alınmalı. Aynı isimli kök `types.ts`/`a24Preloaded.ts` dosyalarını `src/` sürümlerinin yerine varsayma. Film serisi için App'in kullandığı `OrbitGallery`/`Atlas` girişlerini izle; diğer taslak/önceki bileşenlerin diskte olması kullanım kanıtı değildir.

`*_backup*`, `*.bak`, `AFTER-*`, `before-*`, `services/ai-subtitle-local.*`, kökteki `fix-*`/`patch-*` ve eski `README_*FIX*` dosyaları tarihsel çalışma malzemesidir; normal başlangıç yolu değildir. `node_modules`, `dist`, `build`, `release`, `media-output`, `tmp_video_frames`, `image_generate` ve geçici klasörleri görev gerektirmedikçe tarama. Generated/preloaded kataloglar ise bazı aktif yükleme/üretim yollarının girdisidir; sırf üretilmiş oldukları için yedek sayılmaz.

**2026-09-27 güncellemesi:** `PersonalSourcePicker.tsx`, `DetailView` içindeki aktif Source Center'a bağlandı. Electron dosya/klasör seçicisi → opak ID → `/:id/bind` → `personal:` resolve akışı kullanılır. `savedSourcesOnly` hazır kaynaklı içeriklerde de kayıtlı seçimleri geri getirir; TMDB olmayan içeriklerde mediaKey/type kimliği desteklenir. Son doğrulama ve kurulum notu: `docs/personal-source-binding-20260926.md`.

**2026-10-04 kaynak altyapısı güncellemesi:** `server.mjs` → `addon-registry.mjs` aktif Stremio HTTP manifest/stream adaptörüdür; kayıtlar mevcut `DATA_ROOT/addons.json` altında tutulur. `SourceProvidersPanel` ve `src/services/sourceProviders.ts`, `DetailView` Source Center'a bağlıdır. `/api/addons` yönetimi ve `/api/real-debrid/account` güvenli hesap durumunu sunar. `includeAddons` ile mevcut search sonuçları birleşir; `addon:` opak seçimleri aynı resolve endpointinde doğru TMDb/IMDb/sezon/bölüm bağlamıyla çözülür. Doğrudan HTTPS ikili video güvenli `/api/addons/playback/:sessionId` relay'inden, torrent ise mevcut RD üzerinden gider; geçici addon sonuçları kalıcı RD binding değildir.

Android `Models`/`MainViewModel`/`SourceScreen` birleşik ve opak kaynak seçimlerini mevcut oynatıcıya taşır; PC backend bağı devam eder. Yeni hedefli kontroller `test-addon-registry.mjs`, `test-addon-source-center.cjs`, `test-source-providers-ui.mjs` ve `SourceChoicesTest.kt` içindedir. Trakt, yeni debrid sağlayıcıları, plugin runtime ve playlist/özel-header addonları bu aşamada uygulanmadı. Test sonuçları, Android derleme ortamı sınırı ve dağıtılmamış kaynak değişikliği ayrımı: `docs/kaynak-altyapisi-20261004.md`.

**Aynı gün dağıtım devamı:** Windows 1.0.100 yeni frontend+addon backend ile yedekli kuruldu; ASAR/source/loopback doğrulaması PASS. Production frontend token'sız `envDir:false`/boş VITE_TMDB_TOKEN ile üretildi; backend env/profile korunur. Android MainViewModel/SourceScreen normal hedefli Gradle compile ve SourceChoicesTest6 PASS; APK bu devamda güncellenmedi. Paket/kurulum kanıtı ve internal dağıtım sınırları: `docs/kaynak-altyapisi-dagitim-20261004.md`.

**Sağlayıcı paneli görünürlük düzeltmesi:** `DetailView sourceCenterOnly` kabuğu `src/index.css` içindeki `.sali-detail-shell-mode` ile gizlenir. Yeni sibling overlay bu kabukta görünür istisna gerektirir; sağlayıcı paneli selector'ı1.0.101'de eklendi. Tabanı genel olarak görünür yapmak yerine yalnız ilgili overlay'i muaf tut. Yeni CSS inheritance/aktif-render regresyonuyla UI suite16 PASS; detay/dağıtım: `docs/kaynak-saglayici-paneli-20261004.md`.
