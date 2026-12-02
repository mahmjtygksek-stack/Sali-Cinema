# Yalnız dizi Skip Intro — 4 Kasım 2026

Masaüstü native oynatıcı ve web oynatıcı mevcut “İntroyu Atla” düğmesini ortak, kaynak/sürüm bağlı intro kanıtıyla kullanır. Film, jenerik, sonraki bölüm ve Android davranışı genişletilmedi.

## Davranış

- Yalnız geçerli dizi/TMDb/sezon/bölüm bağlamında çalışır; S00 ve ilk bölüm desteklenir. Aralık başlangıcında görünür, intro bitişinde kapanır, geri sarılınca yeniden görünür.
- Önce açık isimli, sınırları doğrulanmış chapter kullanılır. Altyazı boşluğu ve Friends ikinci chapter tahmini kaldırıldı; eski v3 localStorage tahminleri okunmaz.
- Ses analizi aynı dizinin aynı sezonunda en az üç farklı bölümün gerçek Chromaprint parmak izine ve iki tutarlı referansa dayanır. Tekrarlanan logo, sessizlik, kopya bölüm ve belirsiz eşleşmeler reddedilir. Sonuç bulunamadığında düğme gösterilmez.
- Düğme ses/altyazı menüleri ve seek sırasında gizlenir. Native görünür introda S ve tıklama kesin bitişe seek yapar; diğer durumda mevcut S altyazı davranışı korunur. Web S altyazı kısayolunu korur; düğme klavye Enter/Space ile çalışır.

## Mimari ve dosyalar

- `episode-intro.mjs`: chapter doğrulama, Chromaprint çıkarımı/eşleştirme, kaynak bazlı hash cache, fiziksel dosya uygunluğu ve boşta çalışma kuyruğu.
- `server.mjs`: `GET /api/real-debrid/intro/:sessionId`; ortak `{status, sessionId, sourceKey, intro, reasonCode?}` sözleşmesi. Native kayıt ve playback lease exportları. Endpoint yeni probe veya medya indirmesi başlatmaz.
- `desktop/main.cjs`, `desktop/player-overlay.js`: mevcut IPC/status akışına bağlama, oturum/context/yol doğrulama, stale sonuç ve menü/input korumaları, kapanışta analiz iptali. HTML/CSS/preload görünümü korunur.
- `src/services/introDetection.ts`, `src/components/EmbyPlayer.tsx`, `src/desktop.d.ts`: eski tahmin/cache yerine iptal edilebilir, timeoutlu backend sorgusu ve kesin kaynak süresi kontrolü. Kaynak değişiminde eski yanıt geçersizleşir.
- `electron-builder.yml`: yalnız yeni modül paket listesine eklendi.

Aralıklar 10–180 saniye; bitiş ilk 600 saniye ve bölümün ilk %25'i içinde olmalıdır. Güven en az .9. Kaynak sürümü değişince önceki intro kullanılmaz; native run başlangıcı kimliği upstream yenilemesinden sonra eski tampon chapter bilgisinin yeni kaynağa yazılmasını engeller.

## Performans ve saklama

Ses analizi yalnız gözlenen fiziksel yerel dosyalarda, son playback etkinliğinden 25 saniye sonra ve aktif stream isteği yokken çalışır. Oynatma başlayınca iptal edilir; filmin yerel oynatılması da analizi erteler. Eşleştirme worker thread'inde; çıkarım tek thread/düşük öncelik, timeout, çıktı sınırı ve file-only protocol kullanır. Ağ/mapped drive bilinmeyenken hotpath senkron stat yapmaz.

HTTP, Zurg, UNC veya ağ sürücülerinden analiz için video indirilmez. Mevcut blok tamponları birleştirilmez veya silinmez. `DATA_ROOT/episode-intros.json` en çok 128 kaynak/4 MiB/90 günlük hash kimlik, süre ve fingerprint taşır; anahtar, URL veya düz dosya yolu saklamaz. Mevcut hesap ve kullanıcı verileri değiştirilmedi.

## Hedefli doğrulama

- Backend: `test-episode-intro.mjs` 20 grup; üç sentetik WAV üzerinde gerçek Chromaprint çıkarımı ve ortak tema tespiti PASS.
- Web: `test-web-intro.cjs` 114 kontrol; native: `test-native-intro.cjs` 17 grup PASS.
- Mevcut native controls 12, subtitle UI 15, native source subtitle 8 grup; subtitle 322 ve preplay 85 kontrol PASS. Bazı eski fixture'lar yeni stale-status sözleşmesine uyarlandı; kanıt kontrolleri korundu.
- Bağımsız gerçek main → server → engine sözleşmesi 37 kontrol, stale ownership 3; source/lease edge 6 ve binary sınırları 4 PASS.
- Gerçek Electron 43.2.0 içinde küçük ASAR → ESM import → engine → worker → fingerprint consensus READY, exit 0. BrowserWindow açılmadı; izole test profili kullanıldı.
- Dar TypeScript/parse/syntax ve kaynak/paket hash kontrolleri PASS. Full regression, tüm proje build'i, browser/E2E veya gerçek kullanıcı bölümü üzerinde uçtan uca oynatma yapılmadı.

## Teslim

Yedekli kurulum tamamlandı. Kurulu `app.asar` SHA256: `b31a6cc0371df0356d344ebfe6f8a40a7fd4d607db6808deb2342fc40d47fdf9`.

Rollback: `C:/Users/PC/AppData/Local/Programs/SaliCinema/resources/app.asar.backup-intro-20261104`; SHA256 `d746820620b7359404d0c76c98ca3210f75482b329446f03c741cbb36293a7f7`.

Yalnız Emby compiled JS, server, native main ve overlay yenilendi; intro modülü eklendi. Diğer 12.425 kayıt, 12 unpacked dosya ve önceki packed gövde birebir korundu. Ana arayüz, Perde, CSS ve vendor dosyaları değişmedi. Görev dışı önceden mevcut 90 saniyelik remux kaynak farkı dar artifact dönüşümünde dışarıda bırakıldı; kurulu oynatma davranışı korundu. Üretim kaynağı bu nedenle değiştirilmedi. Yalnız Electron HTTP arayüz cache'i yenilendi; 8 storage/cookie dosyasının hash'i korundu. Medya tamponu temizliği yapılmadı.

Teslim kanıtları `tmp/intro-20261104/delivery/`, bağımsız raporlar `tmp/intro-independent-20261104/` altında.

## Sınırlar

Her dizide hemen düğme çıkacağı garanti değildir. Uzak kaynağın güvenilir chapter bilgisi yoksa ve o tam sürüm için hazır ses kanıtı bulunmuyorsa düğme görünmez. Yerel ses analizi için aynı sezondan yeterli bölümün daha önce gözlenmesi ve boşta analiz zamanı gerekir. Paket FFmpeg bu ortamda Chromaprint desteklemediğinden destekli mevcut PATH FFmpeg kullanılır; başka kurulumda `INTRO_FFMPEG_PATH` ile destekli araç belirtilebilir. Uygun araç yoksa chapter yolu çalışmaya devam eder. Algoritma testleri gerçek bölüm üzerinde kusursuz tespit garantisi değildir.
