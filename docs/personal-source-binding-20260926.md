# Personal source binding — Windows/Electron

## 2026-09-27: kurulu masaüstü güncellemesi

- Source Center sağındaki **Yeni kaynak ekle** alanında **PC'den dosya seç** ve **Klasör / BDMV seç** bulunur. Çoklu video seçiminde bağlanacak dosya ayrıca seçilir; tek dosya doğrudan kaydedilir.
- Yeni IPC/upload sistemi eklenmedi. Mevcut `choosePersonalMedia(folder)`, opak ID ve personal binding yolları kullanıldı.
- `scripts/test-personal-source-picker.cjs`: gerçek bileşen kodu ve IPC handler'ı izole Node ortamında doğrulandı; dosya/BDMV, çoklu seçim, iptal, hatalar, kapanmış bileşene geç cevap, bölüm bağlamı ve güvenilir IPC kontrolleri geçti. Native Windows diyaloğunun görsel testi değildir.
- `scripts/test-personal-media.mjs`: erişilemeyen izole arşiv kökü aktifken kayıt/geri yükleme/resolve, çoklu kaynak ve RD kaydının korunması, bölüm izolasyonu ve byte-range testleri geçti.
- DetailView/PersonalSourcePicker için dar TypeScript kontrolü, backend sözdizimi ve diff kontrolleri geçti. İlk TS kontrolünde bileşenin JSX `key` tipi düzeltildi; paket metadata karşılaştırması builder'ın package.json dönüşümü nedeniyle semantik sürüm kontrolüyle yapıldı.
- Son devam talimatıyla yalnız Vite frontend ve Windows unpacked paket hazırlandı. **1.0.89 kurulu masaüstüne geçirildi**, önceki EXE/ASAR yedeklendi; Android yeniden derlenmedi. Full regression/browser/Electron E2E çalıştırılmadı.
- Kurulu backend üzerinden **Arabalar 2 (TMDB 49013)** mevcut Cars II BDMV videosuna bağlandı. Kayıtlı kaynak listesinde görünmesi, native playback oturumu ve gerçek dosyadan `206` byte-range yanıtı doğrulandı. Video görsel/ses oynatma bu turda otomatik açılmadı.
- Paket/verifikasyon çıktıları: `release/desktop-personal-source-20260927/`, `release/personal-source-20260927/verification.json`. Aşağıdaki eski doğrulama notları önceki adımı anlatır.

Kaynak seçimi mevcut Electron `dialog.showOpenDialog`, `PersonalMediaLibrary.register`, `bind`, `personal:` ve mevcut player üzerinden devam eder. Dosya bulunduğu yerde kalır; HTTP üzerinden path kaydetme endpoint'i eklenmedi.

## Değişiklikler
- `src/components/DetailView.tsx`: Hazır URL/gömülü RD linki bulunan içerikte de kalıcı personal ve RD kayıtlarını getirip kaynaklarla birleştirir. Link düzenleme/çözümleme sırasında saved kaynaklar listede kalır. Electron'da otomatik bulunan yerel kaynak da seçilebilir satır olur; Source Center ve picker erişilebilir kalır.
- `server.mjs`: Mevcut search endpoint'inde `listSavedSources + savedSourcesOnly`, kayıt olmasa da boş liste döndürür; cloud veya yerel arşiv taramasına geçmez.
- `src/components/PersonalSourcePicker.tsx`: Dizi bölümü seçilmeden native picker başlatılmaz; bağlam eksikse sezon ve bölüm numarası girilebilir. Seçim üst bileşenin arama, bind ve player bağlamını birlikte günceller.
- `src/components/LivingInfoView.tsx`: TMDB kimliği olmayan dizide mevcut bölüm düğmesi Electron Source Center'a açılır.
- `personal-media.mjs`: Mevcut TMDB anahtarları korunur. TMDB kimliği olmayan katalog içerikleri aynı kayıt yapısında kararlı mediaKey/type anahtarıyla bağlanır; dizide sezon/bölüm ayrıca ayrılır. Eksik/null/boş sezon yanlışlıkla sezon 0'a bağlanmaz. Açık sezon 0 desteklenir.
- `scripts/test-personal-media.mjs`: Çoklu kaynak, saved magnet korunması, token'sız listeleme/resolve, bölüm izolasyonu ve taşınmış dosya hatası kapsamı genişletildi.

## Doğrulama
- `node scripts/test-personal-media.mjs`: PASS.
- `node --check personal-media.mjs` ve `node --check server.mjs`: PASS.
- Değişen üç TSX dosyası için TypeScript transpile/sözdizimi kontrolü: PASS (tam typecheck değildir).
- TMDB olmayan film/dizi için API bind, listeleme, player session, yeniden yükleme ve type/season/episode izolasyonu: PASS.
- Runtime/test git diff'i incelendi; `git diff --check`: PASS.
- Full build, full regression ve browser/Electron E2E çalıştırılmadı.

## Manuel Electron kontrolü
1. SALI SOURCE CENTER'da **PC'den dosya seç** ile bir video seç; Windows native diyalog açılmalı, **PC Dosyası** kaynak listesine eklenmeli. Satırı seçince mevcut player açılmalı.
2. Source Center'ı kapat/aç ve uygulamayı yeniden başlat; personal kaynak görünmeli. Bunu hazır URL veya mevcut RD linki olan bir filmde de dene.
3. Aynı filme ikinci dosyayı ekle, sonra aynı dosyayı yeniden seç; diğer personal/RD/magnet kaynakları kalmalı, tekrar seçim kopya oluşturmamalı.
4. Diyaloğu iptal et; hata oluşmamalı ve listedeki kaynaklar kalmalı. Klavyeyle Tab/Enter üzerinden seçimi de kontrol et.
5. Bir dizi bölümünden dosya ekle; kaynak yalnız o bölümde görünmeli. Farklı bölümde görünmemeli.
6. Oynatıcı kapalıyken test videosunu geçici yeniden adlandır; kaynak satırını seçince dosyanın taşınmış/diskin bağlı olmadığı açıklaması görülmeli. Ardından eski adını geri ver.
7. TMDB kimliği olmayan bir dizide BÖLÜMLER'e bas; Source Center'da sezon/bölüm girip **Bölümü seç**, sonra **PC'den dosya seç** ile ekle. Yeniden açıp aynı bölüm numaralarını seçince kayıt görünmeli.
8. Otomatik yerel kaynak bulunan içerikte Source Center açık kalmalı; hazır kaynak satırından oynatılabilmeli ve başka PC dosyası eklenebilmeli.

Kalan doğrulama: Gerçek native diyalog, React etkileşimi ve video oynatma yukarıdaki manuel adımlarla kabul edilmeli. Otomatik test sahte video byte'larıyla API/native session yolunu doğrular.

## 2026-09-27 — Dosyaları görünür seçici (1.0.90)

Kullanıcı eklemenin çalıştığını doğruladı; Windows klasör seçicisi dosyaları gizliyordu. `desktop/main.cjs` içindeki aynı IPC artık Klasör / BDMV düğmesinde tüm dosyaları gösterir. Klasör içindeki bir dosya seçilip **Bulunduğu klasörü ekle** denir. `index.bdmv` / `MovieObject.bdmv` normal dosya düğmesinden de seçilebilir; mevcut klasör taramasına yönlenir, iki işaret dosyası birlikte seçilirse tek tarama yapılır. Tek video seçimi ve kaynak bağlamı korunur.

Hedefli picker/IPC testi, main.cjs syntax ve diff kontrolü geçti. Mevcut frontend çıktısıyla yalnız Windows paketlendi, 1.0.90 kuruldu ve çalışan backend sürümü doğrulandı. Tam regresyon/frontend build/native pencere görsel otomasyonu çalıştırılmadı.
