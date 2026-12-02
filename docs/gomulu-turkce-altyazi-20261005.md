# Kaynaklarda gömülü Türkçe altyazı — 2026-10-05

Source Center'ın ortak kaynak satırına küçük bir altyazı rozeti eklendi. Film ve dizi bölümü arasında başlık/ID filtresi yok; aynı bilgi modeli tüm kaynaklarda kullanılır. Mevcut kaynaklar, dosya boyutu sıralaması, oynatıcı ve input davranışı korunur.

## Bilginin anlamı

- **✓ TR ALTYAZI**: seçilen dosyanın mevcut ffprobe medya bilgisindeki Türkçe altyazı izi doğrulanmıştır.
- **TR ALTYAZI · BİLDİRİLDİ** ve altyazı ikonu: sağlayıcının yapılandırılmış gömülü altyazı bilgisi veya açık subtitle-language etiketi vardır; fiziksel dosya Sali tarafından henüz doğrulanmamıştır. Tooltip bu ayrımı açıklar.
- **TR · ZORUNLU**: bilinen Türkçe izlerin tamamı yalnız zorunlu sahneler içindir; tam film çevirisi olduğu söylenmez.
- Bilgi yok/geçersiz/çelişkiliyse rozet gösterilmez. Bu, kaynakta kesinlikle Türkçe altyazı olmadığı anlamına gelmez.

Türkçe ses/dublaj, yalnız TR/MULTI dosya adı, genel SUBBED ibaresi, haricî SRT/URL veya görüntüye yakılmış altyazı gömülü Türkçe iz kabul edilmez. Standart Stremio `stream.subtitles` URL kayıtları bu amaçla kullanılmaz. AIO'nun `streamData.parsedFile` altyazı metadatası ve sınırları belli SUB(diller) bildirimleri yalnız sağlayıcı beyanıdır; upstream `verified` alanına güvenilmez. Smallcaps Unicode dil etiketleri desteklenir.

## Ana dosyalar ve kararlar

- `source-subtitles.mjs`: küçük, sınırlı ve saf normalizasyon/evidence/context yardımcıları; ham açıklama veya gizli URL çıktı modeline eklenmez.
- `addon-registry.mjs`: yalnız güvenli altyazı beyanını normalize eder; handle, cache, suggestions ve resolve içinde taşır.
- `server.mjs`: mevcut seçili dosya probe/cache bilgisini ve bağlamı kaynak/payload zincirine ekler. Yeni arama zamanı ffprobe/HEAD/indirme isteği yok; mevcut cache kanıtı kullanılır. Yerel cache kanıtı varsa güncel dosyanın isFile/boyut/mtime bilgisi de kontrol edilir; değişmiş veya erişilemeyen dosya doğrulanmış sayılmaz. Kayıtlı seride tam film/sezon/bölüm ve açık seçili dosya kimliği gerekir; belirsiz eski paket kayıtlarına tahmini tik eklenmez. Kesin Türkçe-yok cache sonucu sağlayıcı beyanını bastırır. Kanıtlar profil/binding dosyalarına yeni alan olarak yazılmaz.
- `src/services/sourceProviders.ts`, `SourceSubtitleBadge.tsx`, `DetailView.tsx`: normalize provenance kontrolü ve ortak satırda normal akış/flex-wrap rozeti. Yeni buton/focus/input handler yok; dar alanda metin sarılır.
- `electron-builder.yml`: yeni backend yardımcı modülü aktif paket kapsamına alındı.

Android istemcisine yeni UI/oynatıcı kodu eklenmedi; ortak API alanı opsiyoneldir. Bu teslimat web/Electron Source Center işaretini hedefler.

## Doğrulama ve dağıtım

- Kaynak sağlayıcı UI/SSR/aktif mount ve önceki sıralama/input kontrolleri: **22 grup PASS**, bağımsız tekrar PASS.
- Yeni badge/servis/DetailView ve mevcut bildirimlerden başlayan dar TypeScript import zinciri: PASS.
- Saf altyazı yardımcıları: **111 vaka PASS**; addon registry: **18 grup PASS**. Backend negatif-cache, güncel dosya/bölüm izolasyonu ve eski binding fixture kontrolleri: **339 kontrol / 16 grup PASS**. Bağımsız QA tekrarları ve son iki guard incelemesi PASS.
- Token'sız/dotenv yüklemeyen dar frontend build ve yalnız ilgili üç backend modülünün yedekli dağıtımı: **PASS**. 17 generated frontend dosyası ve üç backend dosyası kaynakla eşleşir; 12.408 diğer arşiv dosyası, 11.688 public dosya ve 12 unpacked dosya korundu. Yeni yardımcı modülün ASAR importları çözüldü.
- Kurulu ASAR, localhost index/giriş JS'i/aktif Source Center chunk'ı/CSS bağımsız byte/hash kontrolü: **PASS**. Sürüm 1.0.101, desktop-unified/contract 4 ve masaüstü zoom 0.72 korundu. Kurulum raporu 105 diğer kurulum dosyası ve 7 profil dosyasının yeniden başlatmadan önce değişmediğini doğruladı.
- Canlı yalnız kaynak listeleme: film ve bölüm istekleri HTTP 200, hatalı provenance alanı yok. Gerçek sağlayıcının 15 ham kaynaklı metadata yanıtında beş Türkçe altyazı beyanı saf yardımcı, gerçek normalizer ve bellekte aynı yanıtı kullanan registry birleşiminde taşındı (15 kaynak / 5 beyan). Ham URL/anahtar/açıklama rapora kopyalanmadı.

Dağıtım yardımcıları `release/source-tr-subtitles-20261005/` altında; build, yeni paket ve iki doğrulanmış eski ASAR yedeği `D:/SaliCinema/task-artifacts/source-tr-subtitles-20261005/` altında tutulur. Atomic kurulum C:'de aynı volume, rollback/hash/boş alan korumalarıyla tamamlandı. Başarılı kurulumun doğrulanmış swap yedeği D:'ye taşınarak korundu; aktif uygulama arşivi aynı kaldı, hiçbir yedek silinmedi.

Browser/E2E, full regression ve gerçek medya oynatması bu görevde çalıştırılmaz. Sağlayıcının bilmediği dil veya uygulama yeniden açıldıktan sonra henüz cache'i olmayan dosya için tahmini ✓ üretilmez. Mevcut üretim sağlayıcı zaman sınırı korunur; son canlı istekte ilgili public sağlayıcı zaman aşımına uğradığından onun beş beyanı canlı listede görülmedi, diğer kaynaklar kullanılabildi. Daha uzun bütçeli tanı örneği yalnız ayrı bellekteki metadata istemcisinde çalıştı; üretim ayarı değiştirilmedi. Bu mevcut sağlayıcı erişim sınırlaması görev dışıdır.
