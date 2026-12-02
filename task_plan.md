# Task Plan

## Amblem Galerisi · ekran yerleşimi · 19 Kasım

- [x] Görünen arka planın ve sağa yaslanan sayacın sebebini belirle, galeri stilini düzelt.
- [ ] Kullanıcının ölçüsünde ayrı Electron penceresiyle görsel kontrol ve yedekli kurulum.

## Amblem Galerisi — 2026-11-18 (19 Kasım’da kuruldu)
- [x] Aktif 118 koleksiyona özel simgeler ve yerel sinema görselleri.
- [x] Ana galeri, arşiv, filtreler ve iki boyutlu klavye gezinmesi.
- [x] Görsel ve teknik kabul, dar paket ve yedekli masaüstü teslimi.


## Masaüstü oynatıcı renk ayarı — 2026-11-09 (tamamlandı)
- [x] Aktif MPV/overlay zinciri ve kurulu paket farklarını incele. Mevcut doygunluk/ton kontrolü yok. NVIDIA sistem ayarlarını tersine çevirme garantisi verilmez.
- [x] Yalnız oynatılan görüntüye uygulanan doygunluk, renk tonu, parlaklık ve kontrast kontrollerini mevcut native overlay menülerine ekle. Nötr varsayılan, anlık önizleme, kalıcı yerel tercih ve sıfırlama.
- [x] Hedefli offline test, bağımsız QA, kaynak/paket farklarını koruyan dar masaüstü teslimi ve kısa sonuç raporu. Kurulu f421b21b, rollback b31a6cc0, dört giriş ve 12 unpacked postinstall bağımsız PASS.
- Sahiplik root plan/kontrat/teslim, worker bridge ve ayrı worker overlay. Eski altyazı işi bu kapsamda sürdürülmez. Build/browser/E2E çalıştırılmaz.

## Resident Evil harici altyazı sarma/senkron sorunu — 2026-11-05 (aktif)
- [x] Duraklatılmış gerçek oturumdan yalnız oynatıcı/track/zaman/senkron durumunu oku; kaynak dosya zamanlaması ile seek veya track yarışını ayır. WEB-DL/TELESYNCfarkı,+8smediaglobaldelay; oynatıcıkapanmadanönceyalnızread. Bağımsızheadless18cue/27seek sabit.
- [ ] Kanıtlanan kök nedene göre mevcut altyazı/senkron altyapısını minimum değişiklikle düzelt; orijinal altyazı, kaynak bağları ve tamponlar korunur.
- [ ] İlgili hedefli testler, bağımsız QA ve kontrollü masaüstü teslimi; kısa sonuç raporu. Yanlış sürüm/FPS altyazısında otomatik kusursuzluk iddiası yok; gerçek sınırlar açık yazılır.
- Root plan/canlı saltokunur teşhis/teslim sahibi. Worker görevleri ilgili dosya sınırları netleştirilerek atanır; intro/başkaPC paketi kapsam dışıdır.

## Başka PC için güncel Windows kurulumu — 2026-11-04 (tamamlandı)
- [x] Kurulu güncel uygulamayı esas alan, kişisel veri içermeyen paket sınırlarını ve taşınabilir araç/disk yolu gereksinimlerini doğrula. 12430active entry/39firstparty patternscan temiz; yapılandırma rehberi ayrı.
- [x] Yalnız gerekli MPV ve yeni PC runtime yolu desteğini ekle; aktif kurulu frontend'i aynen koruyarak temiz staging oluştur. 3desktop entry;12427retained/12unpacked. MPVstandardx64 hash doğrulandı;13worker+4bağımsız offline PASS.
- [x] Hedefli bağımsız doğrulama ve temiz profil başlangıç kontrolü yap; Windows x64 Setup.exe oluştur ve kısa kurulum rehberiyle teslim et. 771063355byte/acf96894; NSIS101fileCRC+SHAexact, gerçekizoleASARbackend+FFmpeg/FFprobe/MPV3frames PASS. docs/windows-baska-pc-kurulum-20261104.md. DestinationPC/GUIE2E denenmedi.
- Kurulu uygulamayı güncelleme; kişisel hesaplar, kaynak bağları ve medya tamponları pakete girmez. Skip Intro işi kullanıcı isteğiyle ertelendi.
- Sahiplik: package_portability yalnız desktop main/media-bridge/env örneği + hedefli test; package_audit saltokunur güvenlik/lisans incelemesi. Root staging/installer/plan/teslim sahibi.

## Friends S07E15 intro görünmüyor — 2026-11-04 (kullanıcı isteğiyle sonraya bırakıldı)
- [x] Aynı gerçek oynatma oturumunun chapter/intro reasonCode/context bilgisini salt okunur al; görünürlük hatası ile uzak kaynak tespit sınırını ayır. MPV4genericchapter/1348.426sn; backend local-audio-unavailable. Kaynak ADhost/UIRDlabel; refresh0.
- [x] Kanıta göre gerekli minimum düzeltmeyi belirle; tahmini Friends süreleri veya altyazı boşluğu ekleme. Mevcut metadata ile kesin intro aralığı yok; generic ilkchapter172.839s coldopen+intro içerdiğinden tamamı atlanamaz. Uzak kaynak ses/segment kanıtı sağlayan ek tespit adaptörü gerekli; bu teşhiste source/kurulum değiştirilmedi.
- Kapsam yalnız bildirilen intro sorunu; eski medya tamponları, hesaplar ve kaynaklar korunur. İlk adım teşhis; kullanıcı aynı kaynağı duraklatarak açınca yalnız get_property/GET yapılır.
- Kullanıcı 4 Kasım'da intro geliştirmesini sonraya bıraktı; devamında yalnız başka PC'ye uygulama kurulum/taşıma yolunu sordu. Intro kapsamında yeni implementasyon başlatılmayacak.

## Yalnız dizi Skip Intro — 2026-11-04 (tamamlandı)
- [x] Aktif web/native intro ve backend kaynak kimliği zincirini dar incele. Eski subtitle-gap/Friends chapter tahmini ve end+10s görünürlük hataları bulundu; mevcut düğme yeniden kullanılacak.
- [x] Kaynak/sürüm bağlı güvenilir chapter + sınırlı, boşta çalışan gerçek ses-parmak-izi tespiti; mevcut web/native oynatıcıya bağla. Web/native tek backend kanıtı, S00/E01/rewind/menu ve fail-closed kaynak guardları tamam.
- [x] Hedefli offline/sentetik ses testleri, bağımsız güvenlik/input/yanlış-pozitif QA ve kısa sonuç raporu. Backend20/web114/native17; bağımsız37 + ASARworker + gerçek3WAV PASS; docs/dizi-skip-intro-20261104.md.
- [x] Gerekli dar masaüstü teslimini kaynak/paket farklarını doğrulayarak tamamla; gerçek doğrulama sınırlarını bildir. Kurulu b31a6cc0/rollbackd7468206;4replace+1new/12425retained/12unpacked PASS. HTTPcache yenilendi,8storagehash aynı; gerçek kullanıcı bölümü üzerinde E2E yapılmadı.
- Kapsam: yalnız dizi introsu; film/jenerik/next episode/Android genişlemesi yok. Tahmini altyazı boşluğu intro kanıtı değildir. Yeni HTTP/Zurg medya indirmesi başlatılmaz; mevcut tampon ve kullanıcı kaynakları korunur.
- Sahiplik: intro_backend yalnız server.mjs/yeni episode-intro.mjs/electron-builder.yml; intro_desktop yalnız desktop/; intro_web yalnız introDetection.ts/EmbyPlayer.tsx/desktop.d.ts. Root plan/kontrat/QA/teslim sahibi.

## Kaynak Merkezi AllDebrid token desteği — 2026-11-02 (aktif)
- [x] Mevcut token/resolve/binding/session sözleşmelerini ve resmi AllDebrid API akışını dar incele. Ayrı allDebridToken/provider opsiyonel; eskiRDvarsayılanı, ortakstream/cache, kesinADdosyaseçimi veproviderli bindingkimliği net.
- [x] RD davranışını koruyarak AllDebrid alanı, sağlayıcı seçimi ve gerçek link/magnet çözümlemeyi bağla. Backend155/UI126/RD23/SourceCenter509 + bağımsız66vealtyazıregresyonları PASS.
- [x] Hedefli backend/UI testleri, bağımsız QA ve yedekli dar masaüstü teslimi; kısa sonuç raporu. Kurulud7468206/rollback49e37dae; 3entryyenilendi+1modüleklendi/12425retained/12unpackedPASS. HTTPcacheyenilendi6storagehashaynı; docs/alldebrid-token-20261102.md.
- Kullanıcı isteği kaynak seçme ekranına AllDebrid token eklenmesi. Gizli değer istenmez/raporlanmaz; mevcut kaynaklar ve tamponlar korunur.

## Paylaşılabilir tek HTML arayüz demosu — 2026-11-02 (aktif)
- [x] Aktif arayüz ve katalogları yeniden kullanarak bağımsız offline demo sınırını belirle. Gerçek App + izole offline servis adaptörleri; public örnek katalog/görseller, gömülü fontlar ve sıfır hesap verisi.
- [x] Kişisel bilgi/anahtar içermeyen tek HTML dosyası üret; menü/arama/detay gezinmesini sağla. Gerçek App/29 component, örnek public309medya/12seri/8yönetmen; 24.39MB tekHTMLe86c7193. Worker28offlinekontrolPASS.
- [x] Hedefli artifact kontrolleri ve kısa raporla paylaşılacak dosyayı teslim et. Bağımsız22PASS, gerçek6katalogloader/A24regresyon ve kaynakmerkezikontratı;13productionhashaynı. docs/paylasilabilir-html-20261102.md. Browser/piksel kontrolü yok.
- Kullanıcı tercihi: yalnız arayüz gezilsin. Ana uygulama/kurulum değişikliği, gerçek oynatma veya API hesabı paylaşımı yok.

## Addon doğrudan medya hatası — 2026-10-30 (aktif)
- [x] Lost Highway ekranındaki UNSUPPORTED_MEDIA hatasının aktif resolve/doğrulama zincirini ve gerçek yanıt türünü belirle. MediaFusion auth-error slate / permission_denied doğrulandı; yerel RD hesabı geçerli ancak Premium aktif değil.
- [x] Minimum düzeltmeyi mevcut addon katmanında uygula; geçerli medya ve geçersiz yanıt regresyonlarını doğrula. Bağımsız 24 registry grubu + 509 Source Center kontrolü PASS; eski/yeni hata regresyonu doğrulandı.
- [x] Bağımsız kontrol, gerekli dar masaüstü teslimi ve kısa sonuç raporu. 2 Kasım kullanıcı kapattıktan sonra yedekli kurulum49e37dae/rollbackcbc3e3c2 tamamlandı. Dış hesap yetkisi çözülmeden film oynatımı doğrulanmış değildir.
- Sahiplik: root araştırma/plan/teslim; addon_error_fix yalnız addon-registry.mjs ve hedefli test yazarı. Hesap, kayıtlı kaynaklar ve medya tamponları korunacak. Dış sağlayıcı yetkisi ayrıca yenilenmeli; kod değişikliği Premium sağlamaz.

**Durum:** Yönetmen Atlas klavye düzeltmesi, bağımsız18offline test ve yedekli masaüstü kurulumu tamamlandı; ASARcbc3e3c2/rollback14abf483.
**Görev:** Yönetmen filmografisinde sağ/sol ile bütün filmlere erişimi ve Enter seçimini düzelt; görünüm ve diğer ekranlar korunsun.

## Güncel Çalışma Sahipliği
- Root plan, kaynak analizi ve teslim/kabul sahibi. director_nav_fix yalnız App.tsx ve hedefli offline test yazarı; director_nav_qa salt okunur bağımsız kontrol yapar.

## Yönetmen Atlas klavye sınırı — 2026-10-15
- [x] Aktif Atlas/model/global input zincirindeki sınırın kök nedenini doğrula.
- [x] Yalnız ilgili model/input mantığına minimum düzeltme ve hedefli offline regresyon uygula. Tekrow + resizeguard + selectedDirectordeps;18PASS/3oldrepro; Appsyntax/diffPASS.
- [x] Bağımsız QA, dar kurulu frontend aktarımı ve kısa sonuç raporu. YalnızmainJS/12427retained/12unpackedPASS; cache6storagehashkorundu; docs/yonetmen-atlas-klavye-20261015.md.

## Güncel Popüler Film açılan afişler — 2026-10-15
- [x] Aktif kart/raf/input ve görsel hazırlama zincirini dar incele; minimum uygulama spec'ini belirle.
- [x] Tek yazarlı UI implementasyonu: normalde portre, seçili/hover yatay; sabit satır yüksekliği, mevcut kart görünümü ve responsive/input korunur.
- [x] Hedefli offline typecheck/SSR/interaction geometri ve bağımsız teknik/görsel kabul yap. Teknik QA PASS; root kaynak/SSR/geometri spec kabulü, gerçek browser/piksel ölçümü yok.
- [x] Dar masaüstü teslim yöntemini doğrula; sonuç ve gerçek doğrulama sınırlarını kısa raporla. 17export contract/baseline byteexact,2entry/12426retained/12unpacked PASS; clearCache5storagehashkorundu; docs/populer-film-afis-acilim-20261015.md.

## Panic Room açılış teşhisi — 2026-10-13
- [x] Kullanıcının kaynağı/semptomu ve ilgili log dosyalarını belirle.
- [x] Son hataları aktif kodda açılış/fallback zinciriyle eşleştir. Installedmain/bridge/server sourcebyteeşleşti; EmbyPlayerNativePlayerLaunch attempt<2yenidençağırır.
- [x] Kanıt ve sınırları kısa açıklama olarak sun. HTTP502veriyüklemehatası;73GB/codec/PCyetersizliğikanıtlanmadı.

## Perde entegrasyonu — 2026-10-12
- [x] Aktif import FilmSeriesOrbitGallery; ortak progress/filter/navigation sözleşmelerini bul.
- [x] Mevcut component ve CSS üzerinde Perde tasarımını uygula. Worker dar5kaynak noEmit PASS ve yazarlık bıraktı.
- [x] Hedefli doğrulama ve bağımsız görsel/interaction incelemesi. DarTS/interface/6SSR ve3boyutstatikgörselPASS.
- [x] İki galeri asset'ini kurulu masaüstüne yedekli aktar; HTTP arayüz cache yenilemesini doğrula. KuruluASARb58160b4/rollback4e5ec6ef; storage6hashkorundu.
- [x] Kısa rapor ve kullanıcıya uygulanmış sonucu bildir. docs/perde-integration-20261012.md; kullanıcı normal uygulama açılışında yeni galeriyi görebilir.

## Daha yaratıcı kompozisyon — 2026-10-12
- [x] Yeni yön: Perde açılan dikey sinema panelleri; Oblik çapraz afiş duvarı ve büyük tipografi.
- [x] İki etkileşimli taslağı mevcut görsellerle oluştur.
- [x] Yerleşim ve seçim davranışını önizleyip teslim et. Final series-creative-drafts.html541010byte/e8437947.

## Daha modern iki taslak — 2026-10-12
- [x] Kullanıcırevizyonu daraltıldı; iki ayrıartdirectionspec+visualizeSKILL/tweakokundu.
- [x] Mevcut8poster+2backdrop653965bytedataset; ikiworker ayrıdosyasınırlarıylaparalelatanmış.
- [x] Prizma merkezişıkderinliklisahne; Panorama değişkenboyutlupanoramikvitrin. Worker statik/basic kontrolleri PASS ve yazarlık bırakıldı.
- [x] Root birleşim, görsel önizleme, yerel seçim/filtre kabulü ve iki final taslağın sunulması.
- Final: thread visualization klasöründeki series-modern-drafts.html; iki varyant,719542byte/ac4e1f64. Eski iki taslak korunur.

## Filmserileri iki taslak — 2026-10-12
- [x] Referans veimagegenbecerisiokundu; ikiartdirectionkararlaştırıldı. Üçgenerationreddindeçıktıoluşmadı.
- [x] VisualizeSKILLtamamı+Tweakcarouselokundu;sekizmevcutafiş509KBdatasethazır.
- [x] İki farklıdesign tekpreviewfragmentineuygulandı;workerstatik/localinteractionvebağımsızCSSPASS,yazarlıkbırakıldı.
- [x] Root1920görselkabulu/1024taşmakontrolüPASS;threadvisualizationdir/series-gallery-drafts.html iki finaltaslak içerir.
- Güncel senkron işi tamamlandı: media_timeout_fix main/bridge, subtitle_sync_ui overlay ve hedefli test yazarlığını bıraktı; source_timeout_qa bağımsız50grup ve paket/kurulum QA PASS. Root plan/dar kurulum/rapor sahibi.

## Altyazı senkronu — 2026-10-08
- [x] Aktif IPC, MPV, altyazı manifesti ve menüyü incele; beş kaynak dosyasının başlangıç kopyasını D: görev artifact alanında sakla.
- [x] MPV delay komutu/snapshot ve medya bağlamında kalıcılık; backend20grupPASS ve yazarlıkbırakıldı.
- [x] Mevcut menüye 0,5 saniye erkene/geçe/sıfırla kontrolleri; klavye/focus ve komut hataları.
- [x] Hedefli offline testler ve bağımsız inceleme50/50PASS; gerçekMPVofflineSRT71sparsePASS.
- [x] Kullanıcı kapatma teyidi sonrası darASAR4e5ec6ef yedekli kuruldu; rollback0ec8eebf, bağımsızkurulumQA/canlıprofilePASS, docs/subtitle-sync-20261008.md tamamlandı.
- Güncel altyazı işi: media_timeout_fix yalnız Downloads içindeki yeni Obsession - duzeltilmis.srt kopyası yazarı; root plan notları ve salt okunur bağımsız dosya doğrulaması sahibi.
- Güncel teşhis: root plan notları ve sonuç açıklaması sahibi; source_timeout_qa aktif import/timeout zincirini salt okunur bağımsız doğruladı.
- Güncel düzeltme: media_timeout_fix yalnız addon-registry.mjs ve scripts/test-addon-registry.mjs yazarı; root bağımsız QA, plan notları ve dar paket/kurulum sahibi.

## Obsession altyazı dosyası — 2026-10-08
- [x] Kullanıcının verdiği klasördeki dosyayı ve aktif import kontrolünü incele.
- [x] Orijinali koruyarak Obsession - duzeltilmis.srt kopyasında1701zaman ayıracını düzelt; worker ve root bağımsız veri/kurulu validator PASS.

## Medya bağlantısı 30 saniye — 2026-10-08
- [x] Aktif timeout kullanımlarını ve önceki diff'i dar kapsamda kontrol et.
- [x] Ayrı medya süresi, hedefli davranış testleri ve bağımsız QA (21/21 PASS).
- [x] Kullanıcı uygulamayı tamamen kapattıktan sonra yalnız addon-registry modülünü yedekli dağıt; kurulu ASAR0ec8eebf ve canlı1.0.101contract4 doğrulandı.
- Depolama temizliği: root explicit manifest, sınır doğrulaması, tek silme yazarı ve ön/son hash sahibi; cleanup_safety_qa salt okunur bağımsız kapsam doğrulaması yapar.
- Root plan/canlı doğrulama/kurulum/rapor sahibi. native_transport kapsam kaynaklarını tamamladı ve yazarlığı bıraktı. relay_throughput kaynak/test/kurulum QA; final_samples_qa son canlı sayısal kanıtların salt okunur bağımsız QA sahibidir.
- Önceki faz kayıtları geçmiş çalışma bilgisidir.

**Kurallar:** Bu dosyalarda **tek-yazar kuralı (single-author rule)** geçerlidir.

## Fazlar
- [x] 1. Mevcut durumun incelenmesi ve teknik işin daraltılması.
- [x] 2. Codex agent'ına backend/Electron IPC görevlerinin devredilmesi.
- [x] 3. Codex'in işinin test edilmesi ve doğrulanması.
- [x] 4. Antigravity agent'ına UI görevlerinin devredilmesi.
- [x] 5. Otomatik kabul kriterleri doğrulandı; gerçek Electron kontrolü manuel adımlara ayrıldı.
- [x] 6. Hazır URL/RD linkli içerikte personal kaynak geri yükleme ve kaynak listesini koruma.
- [x] 7. Bölüm bağlamı doğrulaması, hedefli test, diff incelemesi ve manuel Electron kontrol adımları.
- [x] 8. TMDB olmayan içeriklerde mediaKey bağlamı; dizi bölümünü Source Center'da seçme; Electron'da hazır kaynak sonrası picker erişimini koruma.
- [ ] Kullanıcı: docs/personal-source-binding-20260926.md içindeki gerçek Electron kabul adımlarını uygulama.

## Son talimat — doğrudan kaynak ekranı
- Kullanıcı faz adlandırmasını ve faz raporu işini bıraktı; aynı Source Center entegrasyonu sürüyor.
- [x] Dosya seçiminin yanında mevcut klasör/BDMV IPC seçimini bağla.
- [x] Hedefli picker/IPC ve backend doğrulamaları; sonuç notunu güncelle.
- [x] Son devam talimatı: frontend/Windows paketi hazırla, 1.0.89'u kur, Cars 2 kaydını gerçek backend üzerinden bağla ve doğrula.

## Dosyaları seçim penceresinde göster — 2026-09-27
- Kullanıcı eklemenin çalıştığını doğruladı; sorun klasör diyaloğunun dosyaları gizlemesi.
- [x] Aynı IPC üzerinden dosya görünür seçim ve BDMV işaret dosyasından klasör taraması.
- [x] Hedefli test ve masaüstüne dağıtım: 1.0.90 kuruldu; çalışan backend sürümü doğrulandı.

## Detay ekranında metin çakışmaları — 2026-09-27
- [x] Hero/kadro/seri rafı yerleşimini düzelt; dar TypeScript ve diff kontrolü geçti.
- [x] Masaüstüne uygula: çalışan 1.0.91 sürümü doğrulandı.
- [ ] Güncellenen yerleşimin gerçek Electron ekranında görsel kabulü. Güncel talimata göre ek tarayıcı/E2E testi yapılmadı.

## Benzer Yapımlar aynı alanda — 2026-09-27
- [x] Geniş ekranda iki rafı yan yana, dar ekranda alt alta yerleştir; başlık/kart sınırlarını koru.
- [x] Dar TypeScript kontrolü geçti.
- [x] Kullanıcı onayıyla 1.0.92 paketlendi ve kuruldu; çalışan sürüm ve arayüz dosyası doğrulandı.
- [ ] Gerçek Electron ekranında görsel kabul; browser/E2E testi çalıştırılmadı.

## Yan yana raflarda yön tuşları — 2026-09-27
- Kullanıcı AGENTS.md kısıtlarını kaldırdı ve doğrudan uygulama istedi.
- [x] Geniş ekranda sınır kartından sağ/sol komşu rafa geçiş.
- [x] Gerçek handler üzerinde hedefli davranış testi ve dar TypeScript PASS.
- [x] 1.0.93 paketleme, kurulum ve çalışan dosya doğrulaması.

## Referans oynatıcı barı — 2026-09-28
- [x] Aktif native overlay ve ses/altyazı IPC zinciri incelendi.
- [x] Başlık/araçlar üstte, ince beyaz ray, taşıma ve sekmeler sol altta; mevcut sözleşmeler korundu.
- [x] İzole Electron oynatıcı testi: 97 kontrol PASS; bar ve menü görüntüleri incelendi.
- [x] 1.0.94 paketli overlay dosyaları ve çalışan sürüm doğrulandı, kurulum tamamlandı.
## Menü akıcılığı — 2026-09-29
- Kullanıcı menü/afiş gezinmesindeki takılmayı bildirdi; görünüm ve özellikler korunacak.
- [x] Aktif raf, logo ve detay animasyon zinciri incelendi; izole Electron başlangıç ölçümü alındı.
- [ ] Tekrarlı logo analizi ve görünmeyen afiş çizim/reconciliation yükünü azalt.
- [ ] Hedefli davranış/performance kontrolleri, paketleme ve yedekli kurulum.
- [x] Menü akıcılığı: minimum frontend optimizasyonları, hedefli gerçek React/Electron testleri, 1.0.95 yedekli kurulum ve çalışan kaynak doğrulaması tamamlandı. Ölçüm sınırları docs/menu-akicilik-20260929.md içinde.

## Gerçek masaüstünde kalan takılmalar — 2026-09-29
- [x] Kurulu 1.0.95 penceresi görüldü; geçici localhost CDP ölçümü açıldı.
- [ ] Hızlı gezinmede afiş hazırlamanın ertelenmesini ve gizli sahne işlerini düzelt.
- [ ] Hedefli kuyruk/animasyon doğrulaması, paketleme, kurulum, gerçek pencere karşılaştırması.
- Ön ölçüm tuşları yakalamadı; yalnız boşta 240Hz davranışını gösterir, geçiş ölçümü olarak kullanılmayacak.
- [x] Gerçek masaüstü akıcılık devamı: komşu image queue, scene RAF cancel/resume, hedefli testler, 1.0.96 kurulum ve pencere kontrolü tamamlandı.

## Ana sayfada dikey satır geçişi — 2026-09-29
- [x] Film → dizi geçişinde ölçek/kaydırma geometrisini ve sanal raf DOM değişimini ölç.
- [x] Görünümü koruyarak doğrulanan kök nedenleri düzelt; komşu dikey geçiş hazırlığını mevcut kuyrukla yap.
- [x] Hedefli gerçek Home/Electron doğrulaması, dar typecheck, Windows kurulum ve kısa rapor. Final 1.0.97; ilk taze-profil geçişinde tek 50 ms kare kaldı, sıfır takılma iddiası yok.
## Film serisine girişte yanlış ekran — 2026-09-30
- [x] Aktif koleksiyon geçişi, lazy route, odak ve kaydırma zincirinde kök nedeni doğrula.
- [x] Mevcut tasarımı/geri dönüş odağını koruyan minimum düzeltmeyi uygula.
- [x] Soğuk/hazır route ve farklı seriler için hedefli doğrulama; Windows uygulamasına uygula ve kısa rapor oluştur. 1.0.98 kuruldu, 11 senaryo + dar tsc/ASAR/runtime PASS; native Hobbit girişi görüldü.
## Film serisi yumuşak açılış — 2026-09-30
- [x] Aktif Atlas girişine kısa opacity/transform geçişi ekle; layout, input ve reduced-motion korunsun.
- [x] Hedefli animasyon/route doğrulaması; masaüstü paketi ve kurulum kontrolü. 1.0.99 kuruldu; 14 senaryo, ASAR/runtime PASS, native LOTR açılış sonrası görünüm görüldü.

## RD Token kabul sorunu — 2026-10-03
- [x] Kullanıcının anahtarını yalnız resmî `/user` sorgusuyla doğrula; Premium yanıtı alındı, anahtar hiçbir dosyaya kaydedilmedi.
- [x] Source Center → App → backend token zincirini ve gerçek hata mesajını belirle.
- [x] Kurulu uygulamanın token seçimini ve kayıtlı hesabı secret çıktısı vermeden doğrula; sebebi kısa şekilde raporla. Kurulu 1.0.99 istek token'ını yok sayıyor; kayıtlı token'ın hesabı Free dönüyor.
- Kapsam: hesap/kaynak ayarlarını değiştirme, indirme başlatma, full regression veya build çalıştırma.

## RD Token önceliği düzeltmesi — 2026-10-03
- Kullanıcı teşhis edilen davranışın düzeltilmesini onayladı.
- [x] Mevcut `getBearerToken` içinde dolu manuel anahtarı öne al; boş/whitespace alanda kayıtlı anahtar korunsun.
- [x] Sentetik anahtarlarla hedefli token/endpoint/refresh doğrulaması ve syntax kontrolü. Aktif kaynakta 23 hedefli vaka PASS.
- [x] Kurulu masaüstü backend'ine frontend/config/kaynak verisini koruyarak uygula; kısa sonuç raporu. 1.0.99 backend düzeltmesi yedekli kuruldu; kurulu pakette 23 vaka ve canlı backend doğrulaması PASS.
- Kullanıcı anahtarını dosyaya yazma; `.env` değerlerini veya kaynak kayıtlarını değiştirme. Full build/regression/browser/E2E çalıştırma.

## Nuvio altyapı uyumluluğu — 2026-10-04
- [x] Mevcut provider, RD, izleme/sync ve masaüstü–Android mimarisini hedefli incele.
- [x] Nuvio'nun resmî kaynakları, addon protokolü ve lisansını doğrula.
- [x] Yeniden yazım gerektirmeyen entegrasyon yolu ve sınırlarını kısa raporla açıkla. docs/nuvio-altyapi-uyumluluk-20261004.md.
- Bu incelemede kaynak kodu/config değişikliği, provider kurulumu veya hesap bağlantısı yapılmayacak.

## Ortak kaynak altyapısı uygulaması — 2026-10-04
- Kullanıcı uygulamaya başlamayı onayladı. Mevcut Source Center, RD/personal kaynaklar ve oynatıcı korunacak.
- [x] Kalıcı Stremio HTTP addon kayıtları, güvenli manifest/stream istemcisi ve sınırlı arama/cache.
- [x] Kaynakları mevcut search/resolve zincirinde birleştir; doğru film/bölüm ve torrent dosya indeksi korunsun. Android opak seçimler mevcut route'a bağlandı.
- [x] Source Center içinde addon yönetimi ve gerçek RD hesap durumunu göster.
- [x] Trakt bağlantı/sync ihtiyacını mevcut state sözleşmesiyle değerlendir; hesap yetkisi olmadan geçmiş değiştirme. Uygulama kaydı/OAuth gereksinimi nedeniyle bu temelde sync uygulanmadı; sınır raporlandı.
- [x] Hedefli fixture/endpoint/type doğrulaması, bağımsız review ve kısa sonuç raporu. 17 registry grubu, 243 backend kontrolü/14 grup, 15 UI, 23 RD, 6 Android model testi PASS; dar web tsc ve syntax PASS.
- Kapsam sınırı: yeni scraper kodu çalıştırma ortamı, yeni debrid markaları ve PC'den bağımsız Android backend bu aşamada yok. İlk çalışan temel HTTP addon + mevcut RD/personal/Prowlarr birleşimi.
- Android tam Compose derlemesi offline Gradle plugin cache engeli nedeniyle doğrulanmadı. Build/paketleme/kurulum/browser/full regression yapılmadı; kurulu EXE/APK bu turda değişmedi. Sonuç: docs/kaynak-altyapisi-20261004.md.

## Ortak kaynak altyapısı dağıtım devamı — 2026-10-04
- Kullanıcı devam istedi. İlk hedef hazırlanan kaynak altyapısını masaüstü paketine taşımak ve Android compile açığını hedefli kontrolle kapatmak; Trakt/yeni sağlayıcı markaları/plugin runtime bu devamın kapsamında değil.
- [x] Android compileDebugKotlin ve yalnız SourceChoicesTest doğrulaması; normal tek Gradle çalıştırması PASS, 6 test/0 hata. Kaynak veya dependency/config değişmedi.
- [x] Mevcut dağıtım araçlarını incele; yeni backend modülü + frontend'i birlikte hedefli masaüstü paketine al, sürümü ayırt et. Vite token'sız build ve electron-builder --dir1.0.100 PASS; QA archive/source/import kontrolleri PASS.
- [x] Bağımsız paket/runtime doğrulaması; mevcut kurulumun tam yedeği alındı ve1.0.100 kuruldu.13 aktif kaynak/11.705 dist ve43 import, ASAR hash; canlı3210/profile/index/safe addon listing PASS.5 profil dosyası restart öncesi değişmedi.
- [x] Dağıtım sonucu, gerekli ortam engelleri ve açık sınırları kısa raporla güncelle. docs/kaynak-altyapisi-dagitim-20261004.md; PROJECT/ilk rapor güncel. APK/public feed/Trakt bu devamda yok.
- Full regression/browser/E2E çalıştırma; kaynak/config/kullanıcı verilerini koru. Yalnız ilgili frontend/Electron paketlemesi ve hedefli Android compile/test.
- Masaüstü build/paketleme/yedekli kurulum için kullanıcı açık onayı alındı. İlk otomatik build reddi bu onaydan önceydi; aynı build yeni yetkiyle tekrar denenecek.

## Kaynak sağlayıcı paneli görünmüyor — 2026-10-04
- Kullanıcı1.0.100'de düğmeye basınca panelin görünmediğini bildirdi. Önceki aynı altyapı için açık build/paket/yedekli kurulum yetkisi devam ediyor; tekrar izin istenmeyecek.
- [x] Aktif click/state/render/shell CSS zincirini incele. Panel mount oluyor ama .sali-detail-shell-mode visibility:hidden mirasını alıyor; RD modal/search dışında whitelist yok. Bağımsız QA kök nedeni doğruladı.
- [x] Yalnız sağlayıcı overlay'ini shell görünür istisnasına al; çalışan input/diğer modal/tasarım korunacak. src/index.css visible whitelist tek selector; JS/input değişmedi.
- [x] Önce hatayı yakalayan dar CSS/render kontrat regresyonunu çalıştır, sonra PASS; bağımsız QA. Gerçek eski CSS'de15 PASS +1 FAIL, düzeltme sonrası16/16 PASS ve bağımsız tekrar PASS.
- [x] Token'sız frontend1.0.101 build, mevcut backend/runtime korunarak yedekli kurulum; kurulu ASAR/HTTP/CSS bağımsız PASS.91stage SHA,5protected profile unchanged pre-restart; tam1.0.100 yedeği;13active/11.705dist/43imports, live3210 profile101/index/CSS/provider visible PASS. Rapor docs/kaynak-saglayici-paneli-20261004.md.
- Browser/E2E/full regression yok. Tek yazar: root src/index.css + metadata/dağıtım; UI worker yalnız hedefli test; QA read-only.

## Masaüstü ana ekran ölçeği yüzde 20 küçük — 2026-10-04
- Kullanıcı mevcut ekranı doğrudan sisteme yüzde20 küçültülmüş uygulamayı istedi; içerik, görsel dil ve işlevler korunacak. Görsel taslak isteği sona erdi.
- [x] Aktif Electron ve Home ölçek/ölçü zincirini dar incele; minimum çözümü belirle. Page zoom mevcut; dormant transform wrapper kullanılmayacak, native overlay ayrı.
- [x] Mevcut ölçek mekanizmasını kullanarak gerekli değişikliği uygula; diğer tasarım/input/oynatıcı davranışını koru. YalnızautomaticZoomForDisplay üçauto taban1/1.25/1.5→0.8/1/1.2; explicitoverride/input aynı.
- [x] Yalnız ilgili sentetik geometri/zoom ve syntax kontrolü; bağımsız QA.65 aktif AST/mockassertion + node/PS syntax PASS; browser/E2E yok.
- [x] Full frontend build olmadan değişen dosyayı yedekli kur; kurulu kaynak/runtime doğrula ve kısa rapor.12.426archive/11.705frontend unchanged;105installed+7profile unchanged pre-restart; source/ASAR/liveprofile/index bağımsızPASS. docs/masaustu-olcek-20261004.md.
- Tek yazar root kaynak/dağıtım ve plan; UI/QA dar salt okunur inceleme. Browser/E2E/full regression/Android/hesap/katalog değişikliği yok.

## Masaüstü ölçeği yüzde 10 daha küçük — 2026-10-04
- Kullanıcı mevcut küçültülmüş ölçeği yüzde10 daha azaltmayı istedi: önceki0.8 ×0.9 = orijinalin0.72'si (toplam yüzde28 küçük).
- [x] Mevcut aktifzoom ve önceki doğrulanmış dar ASAR dağıtım zinciri incelendi; yalnızautozoom1.2/1/0.8→1.08/0.9/0.72.
- [x] Hedefli aktifzoom/syntax ve bağımsızQA; öncekiyüzde20 yedeğini koruyarak yeni hedefliASAR hazırla.75 aktif AST/mockassertion + syntax/installerreview PASS;12.426archive files unchanged.
- [x] Yedekli kurulum, kuruluASAR/source/liveHTTP kontrolü ve mevcut kısa raporu güncelle. Installed/prepared/previous SHA vesourceexact/only3numericcomment PASS; safeprofile/index PASS;105install+7profile pre-restartunchanged. Rapor güncel, blocker yok.
- Başka source/özeloverride/işlev/tasarım/fullbuild/E2E/Android/account/provider değişikliği yok. Root tek yazar; QA salt okunur.

## Üç etkin sağlayıcıda yalnız SELection sonuçları — 2026-10-04
- Kullanıcı yönetim ekranında SELection/MediaFusion/Comet etkin olduğu halde kaynaklistesinde yalnızSELection gördüğünü sordu. Teşhis kapsamı; source/config/install değişikliği yok.
- [x] Safe installed provider listing ve ilgili search diagnostics; kullanıcı LOTR dedi. Resmi metadata ile üçleme120/121/122 doğrulandı; yalnız addon/saved-source aramaları yapıldı.
- [x] Aktif normalizasyon/birleşim/UI ve provider konfigürasyonu dar incelendi. MF üç filmde boş; Comet debrid yapılandırması boş ve tek yanıt uyarı/placeholder bulgusu; SELection ilk filmde10-14, diğerlerinde anlık timeout. Comet ilk filmde16.sırada. UI isim filtresi yok; global dedup bu vakada neden olarak kanıtlanmadı. docs/kaynak-saglayici-teshisi-20261004.md.
- Fullbuild/browser/E2E/torrentresolve/oynatma/provider/account mutation veya secret çıktısı yok. UIworker salt kodreview; root plan ve read-only diagnostics.

## Comet RD yapılandırması sonrası kaynak gelmiyor — 2026-10-04
- Kullanıcı Comet/MF içine RD ekledi; MF çalışıyor, Comet çalışmıyor. Sağlanan manifest gizli yapılandırma içeriyor; çıktı veya rapora kopyalanmayacak.
- [x] Güncel Comet RD kaydı doğrulandı: bir realdebrid hizmeti ve anahtar tanımlı; eski boş RD kaydı değiştirilmiş. Aynı LOTR aramasında MF20, Comet6sn timeout; daha uzun salt okunur raw sorgu RESPONSE_TOO_LARGE verdi.
- [x] Neden kanıtlandı: sınırsız maxResultsPerResolution0 Comet yanıtı 2MiB JSON sınırını aşıyor. Yalnız bu değeri5 yapan kaydedilmeyen tanı sorgusu1232ms,81.839byte,35ham/35kabul edilen kaynak döndürdü. Resmi kaynak/bağımsız QA limit semantiğini doğruladı. Global güvenlik limiti artırılmadı; kaynak veya kullanıcı ayarı değiştirilmedi. Yapılandırma çözümü kullanıcıya belirtilecek; soğuk public aramada6sn süre sınırı ayrı kalabilir.
- Test/build/browser/E2E/account/provider mutation/resolve/playback yetkisiz yapılmayacak; root canlı teşhis ve ledgers tek yazarı, QA salt okunur review.

## Comet sınır değişikliğinden sonra hâlâ görünmüyor — 2026-10-04
- Kullanıcı yeni linki ekledikten sonra sonucun değişmediğini bildirdi; yeni Comet kaydı mevcut, sıralama SELection/MF/Comet. Önce güncel canlı evidence alınacak.
- [x] Güncel Comet ayarı5 ve RD tanımlı doğrulandı. Kullanıcı Yüzük Kardeşliği dedi; iki canlı sorguda Comet ready20, ilk satır15. Diğer iki LOTR filminde de Comet ready20. Bu koşularda timeout/dedup kaybı yok.
- [x] Aktif UI tüm kaynakları Comet adıyla render ediyor; başlıktaki ChevronDown yalnız etiket, filtre davranışı yok. Önceki açık panelin state'i kendiliğinden yenilenmez; kaynak penceresini kapatıp Oynat ile açmak yeni arama yapar. Bağımsız QA aynı çıkarımı doğruladı; source değişikliği gerektiren bug kanıtlanmadı. Kısa teşhis raporu güncellendi; code/config/build/browser/playback değişikliği yok.

## SELection dosya boyutu 117 mi54 mü sorusu — 2026-10-04
- [x] Görsel/aktif bytehelper ve resmi AIO formatter ayrımı salt okunur incelendi. Shawshank officialIMDb doğrulandı; tek exactstream metadata58339952712byte =58.34GB=54.33GiB. 117packsize formatıyla uyumlu;54.6Mbpsbitrate. QA resmi tamtaro hazırformatter pair+units doğruladı.
- [x] Kısa teşhisdoc güncellendi; kullanıcıya file/pack+GB/GiB açıklaması. Source/config/test/build/browser/playback veya mediaHEAD yok; BOYUT screenshotowner mevcutTSX doğrulanmadı.

## Kaynak dosya boyutu sıralaması — 2026-10-04
- Kullanıcı son BOYUT ekranının Nuvio olduğunu netleştirdi; Sali Source Center'da dosya boyutu en büyükten en küçüğe sıralama uygulama istedi.
- [x] Aktif merge/display/personal kaynak ve saved manual prefill zinciri dar incelendi. Backend autoplay preference aynen korunacak.
- [x] Mevcut merge helper içinde finite pozitif numeric filesize byte azalan sıralama; bilinmeyenler son, eşitler stabil. Personal onAdded aynı helper'a alındı; manual prefill eski dedup/sıra semantiğini korur.
- [x] Hedefli fixture/integration doğrulaması ve bağımsız QA. 19 fixture grubu + aktif DetailView'den14 AST/mock, dar TypeScript import-chain PASS.
- [x] Önceden açık build/paket/yedekli kurulum yetkisiyle dar frontend dağıtımı, kurulu runtime/archive doğrulama ve kısa sonuç raporu. 17 üretilen frontend dosyası, 12.410 diğer archive dosyası/11.688 public ve12unpacked korunarak dar kurulum PASS; bağımsız installedASAR/liveHTTP PASS. 105install/7profile restartöncesiunchanged; yedeklerD:'dekorundu, sürüm101/zoom0.72aynı. docs/kaynak-boyutu-siralama-20261004.md tamam.
- Full regression/browser/E2E/Android/native/backend otomatik seçim/config/account/provider değişikliği yok; root DetailView/docs/dağıtım, addon_client service/test, QA read-only.
- Bu tur hata: birleşik apply_patch plan contexti yanlış dosyadan geldiği için doğrulama reddedildi; kaynak henüz yazılmamıştı, ayrı patch ile düzeltildi. Windows rg literal *.cjs yolu os123 verdi; rg --files veya -g ile dar gerçek dizin kullanılıyor.
- Dağıtım environment hatası: Vite publiccopy ENOSPC; otomatik policy ownpartial recursivecleanup'ı reddetti. Delete tekrarlanmadı; yalnız başarısız generatedfolder ve duplicate priorzoom swapbackup D:'ye korunarak taşındı (özgünbackupyerinde). Yeni dağıtım yalnız JS/CSS/index, publicarchivebytes korunarak D:artefakt/C:atomicstage+64MBspaceguard ile ilerler.

## Kaynaklarda gömülü Türkçe altyazı işareti — 2026-10-05
- Kullanıcı tüm film/dizi kaynaklarında gömülü Türkçe altyazıyı küçük bir tik/işaretle görmek istedi; mevcut boyut sıralaması/tasarım/oynatma korunacak.
- [x] Aktif addon/saved/RD/personal metadata zinciri ve güvenilir embedded-vs-audio/external/hardsub ayrımı. Upstream beyan reported; mevcut Sali probe cache verified, external/dub/hardsub veto.
- [x] Ortak kaynak modeli üzerinden minimum metadata taşıma + tüm film/bölüm Source Center satırında kompakt işaret. Verified Check, reported görünür BİLDİRİLDİ; forced-only ayrımı, normalflow/flexwrap; eski kaynak/sıralama/input korunur.
- [x] Hedefli fixture/integration/type/syntax ve bağımsız QA; negatif/unknown durumlarında yanlış tik yok. Helper111, registry18grup, UI22grup/darTypeScript, finalbackend339kontrol/16grup PASS. Güncel local stat ve seçili binding dosya kimliği blockerları bağımsız doğrulanarak kapandı.
- [x] Önceki açık altyapı build/yedekli kurulum yetkisiyle dar dağıtım + installed/runtime doğrulama; kısa rapor. Prepared/installedc1436c.., backup845c..; 12408retained/11688public/12unpacked byte korunur.17frontend/3backendexact;105install/7profile pre-restartunchanged. Bağımsızprofile/index/entry/SourceCenterchunk/CSSPASS; version101/zoom0.72aynı. docs/gomulu-turkce-altyazi-20261005.md; backupD:'dekorundu.
- Ek ağ probe/film indirme/hesap/provider ayarı/Android-native oynatıcı refactor/full regression/E2E yok. Root frontend+plan/dağıtım; addon_client backend analiz sonrası somut scope; QA read-only.

## SELection 117 GB kaynakta Türkçe işaret eksik — 2026-10-05
- Kullanıcı Yüzük Kardeşliği SELection4K/HEVC/TrueHDAtmos/REMUX117GB satırında gömülüTürkçe olduğunu fakat yeni işaretin çıkmadığını gösterdi. Önce gerçek rawmetadata→normalize→dedup→API→UI zinciri ayırt edilecek; dosya büyüklüğünden/langTRaudio'dan tahmin yapılmayacak.
- [x] Aynı kaynağın metadata/boyut/kimlik eşleşmesini güvenli sayısal/boolean tanıyla doğrula. Exact117GiB7raw/normalize/aggregate/liveready; rawTRmetadata yok, AIOoptin de aynı. Kullanıcı bizimMPVdeTR seçti; nativecaptureeksik kökneden.
- [x] Kanıtlanan native capture/return-path kök nedeni mevcut source helper/registry/session/desktop IPC üzerinde düzeltildi. Strong exact URL veya hash+explicitindex doğrulanır; weak fullfilename/bytes/provider/context history yalnızreported. Currentnegative/unknownlang/localfingerprint/allmovieepisodeguards mevcut.
- [x] Hedefli fixture/syntax/typecheck ve bağımsız native/UI/backend/prepared/installed QA PASS. Helper239/registry19/backend509-19/native7/UI22; tokenfreecodeonlybuild; prepared/installed1c80b095.., previousc143..,12406retained/11688public/12unpacked unchanged;105install/7profile before restart unchanged. Liveprofile/index/entry/SourceCenter/CSS bytePASS; metadata movie54/episode41 HTTP200/invalid0, nativeproof için userreopen gerekir. Rapor docs/gomulu-turkce-altyazi-duzeltme-20261005.md; iki yedek D:korundu.
- Sharedplan sahibi root; QA salt okunur chainreview. Sourcefreeze açılmadan somutfix scope belirlenir; provider/hesap ayarı/productiontimeout/oynatıcı/fullregression/browser/E2E değişmez.




## Native altyazı işareti hâlâ yok — 2026-10-05
- Kullanıcı yeni kurulum sonrasında aynıSELection117GiB satırında rozet yok ekranı gönderdi; önceki fixture/package/livebyte kontrolleri gerçekcapturekanıtı değildi.
- [x] Kullanıcı aynı kaynağı açıp Türkçe seçince rozetin geldiğini doğruladı; native capture sorunu kalmadı.
- [x] Yeni istek oynatmadan önce tespit; eski capture phase'inde ek kaynak değişikliği gerekmiyor.
- [x] Bu phase kullanıcı doğrulamasıyla kapandı; preplay kontrolü aşağıdaki ayrı kapsamda ilerliyor.
- Rootdiag/plan; QAbridgeprotocol ve workerbackendreturnchainread-only, sourcewriteyetki henüz yok. No browser/E2E/automaticvideoopen/probe/fulltests/provider/env değişikliği.


## Film açılmadan gömülü Türkçe kaynak seçimi — 2026-10-05
- Kullanıcı nativefixin çalıştığını doğruladı: açtım seçtim geldi. Beklenen esasdavranış: kaynak listesinde filmi açmadan gömülüTR olan dosyayı seçmek. Öncekiphasecapturebug varsayımı kapandı; preplaymetadata task başladı.
- [x] Mevcut resolver/ffprobe/media-info/cache/cancellation dar incelendi. Mevcut pinned client + normalizeMediaProbe kullanıldı; raw URL veya cold torrent çözümlemesi eklenmedi.
- [x] Opaque kaynak/oturum + canonical context, görünür/focused satır başına progressive kontrol; global 2 analiz, 128 cache, unknown 30 saniye/positive 5 dakika. En fazla 4 MiB header + 10 saniye + 512 KiB ffprobe output; geçici dosya temizliği ve tüketici bazlı iptal.
- [x] Hedefli test ve dar TS/syntax PASS; gerçek117GiB boş-cache/history cold header proof ve kurulu endpoint preplay verified. Token-free frontend build/ASAR/yedekli kurulum PASS; installed612bd2db.., previous1c80..; 12408retained/11688public/12unpacked unchanged,105install/8profile unchanged before restart. Livefilm59/bölüm50 sources, exactTR1853ms verified. Rapor docs/oynatmadan-turkce-altyazi-20261005.md; backupD:korundu.
- Kullanıcı gerekli preplay metadata analizini yetkilendiriyor; gerçek player autoplay/browser E2E/full regression/Android/provider config görevde yok. Gerçek 117 GiB cold analiz: önceki history/cache/session olmadan media-info verified; 4 MiB, 2046 ms, 1 ffprobe, geçici dosya 0, hesap değişikliği 0. Dar yedekli kurulum sırada.

# Masaüstü Nuvio oynatıcı görünümü — 2026-10-05

- Kullanıcı film açılışındaki masaüstü oynatıcı arayüzünü Nuvio gibi istedi; platform sorusu masaüstü olarak cevaplandı. Kullanıcının açık görsel isteği genel taklit etmeme guideline'ından öncelikli; oynatma altyapısı taşınmaz.
- [x] Resmî desktop referansı incelendi; docs/nuvio-desktop-player-spec-20261005.md somut spec oluşturuldu.
- [x] HTML/CSS tek-yazar uygulaması ve bağımsız selector/menü/spacing incelemesi tamamlandı; iki inherited blur düzeltildi. Root spec üzerinden yerleşimi kabul etti. Gerçek render/pixel karşılaştırması yapılmadı.
- [x] Offline sözleşme 5 grup, seek 8 vaka, native altyazı 7 grup ve syntax/diff PASS. Yalnız iki overlay asset yedekli kuruldu; 12426 retained/11705 frontend/12 unpacked byte aynı, 105 install/8 profile unchanged-before-restart. Live profile101/contract4 ve frontend/overlay byte kontrolü PASS. Rapor docs/nuvio-desktop-player-20261005.md.
- Root spec/plan/teslimat; player_chain_review salt-okunur aktif import/ID/JS/input zincirini inceledi. Varsayılan Electron native overlay; web fallback/Android kapsam dışı. Browser/E2E/gerçek film oynatma/full regression/build yok.
- Teslimat ef38053d..; önceki612bd2db.. package ve swap yedekleri D:/SaliCinema/task-artifacts/nuvio-desktop-player-20261005 altında korundu. Live kontrol scriptindeki Windows ASAR path ayracı hatası path.join ile düzeltildi; ürün kodu/kurulum dosyaları etkilenmedi.

## Kullanıcının gerçek Nuvio ekranına eşleştirme — 2026-10-05
- Önceki spec masaüstü min-width761px override'ını kaçırdı; kullanıcı gerçek ekranlarla kabulü reddetti. Önceki görsel kabul kapandı, yeni referans ikinci fotoğraf + kuruluNuvio1.1.27 JAR player resources.
- [x] Açık ikon şeridi48px/24px, beyaz play, sağ ses slider/süre, üst PiP/fullscreen/close ve gerçek kaynak/format metadatası için spec ve uygulama.
- [x] Mevcut genericIPC üzerinden volume/mute/fit ve native pencere mode bağlantıları; seek/subtitle/session/input korunur.
- [x] Hedefli offline test/bağımsızQA; native uygulama ekranıyla görsel inceleme; yalnız kapsam dosyalarını yedekli dağıt ve raporla. Final 29 grup + 8 seek senaryosu PASS. Gerçek GUI'de ses/altyazı, küçük pencere/tam ekran/normal dönüş ve çıkış doğrulandı; ölçülen altyazı boşluğu küçük pencere çakışmasını giderdi. Kurulu a61a2fd6.., frontend/source-center korunur; docs/nuvio-desktop-player-match-20261005.md tamam.
- YüklüNuvio incelemesi ve native görsel kontrol kullanıcı son mesajı kapsamındadır; full build/full regression/Chrome/browserE2E çalıştırılmaz. Nuvio profili/account/addon credential okunmaz.

## Native oynatıcı tek uygulama penceresi ve Alt+Tab — 2026-10-06
- Kullanıcı film açılınca ek sayfa/pencere gördüğünü ve Alt+Tab kullanamadığını bildirdi. Aynı native oynatma/altyazı/menüler korunarak OS pencere/focus zinciri düzeltilecek; paralel oynatıcı kurulmaz.
- [x] Aktif main/overlay/native host owner, kiosk, topmost, focus ve timer zincirini dar incele; kök nedeni somutlaştır. Zorlanan kiosk/screen-saver topmost + overlay shell type + host activation/timer ve ilgili startup/cleanup yarışları kanıtlandı.
- [x] Minimum pencere/owner/focus/layer düzeltmesi ve hedefli offline senaryolar. Mevcut owned sibling layer mimarisi, Windows toolbar, normal fullscreen, parent content bounds/focus/visibility ve shared run-stop lifecycle düzeltildi. Root main, native_host_bounds C#; native_controls 14 actual AST/VM grup + gerçek frontend effect consumer; bağımsız QA blocker yok.
- [x] Bağımsız QA ve yetkili native GUI Alt+Tab/minimize/restore/mode/close doğrulaması. Gerçek GUI owner/root-owner ve renderer420msretry hatalarını yakaladı; düzeltildi. Final47 hedefli grup PASS; main613f85/C#f019 yedekli kuruldu (ASARbb3e615a/nativeea3). Son close111sn sonra nativeprocess0/reopen0. Rapor docs/native-player-one-window-20261006.md; terminal-quit package/install/live/gui-close raporları.
- Root main.cjs + plan/teslimat tek yazarı. native_host_bounds host analiz; nuvio_match_qa read-only bağımsız kontrol. Full build/regression/browserE2E/Android/Web değişikliği yok.

## Oynatma donması — 2026-10-06
- [x] Memento ve mevcut native oynatıcıda ağ/tampon/decoder ölçümlerini ayır.
- [x] Kanıtlanan kök neden için minimum değişiklik ve hedefli test.
- [x] Bağımsız QA, yedekli masaüstü uygulama ve kısa sonuç raporu. 45 native grup + HTTP/cache PASS; çalışan iki modül doğrulandı. Canlı kaynakta yaklaşık17s ara ilerlememe çıkarımı sürüyor; 0donma iddiası yok.


## Nuvio karşılaştırması sonrası aktarım düzeltmesi — 2026-10-06
- [x] Aktif relay/native kaynak yolunu incele; aynı dosyada kontrollü aktarım ölçümü.
- [x] Dar kök neden düzeltmesini uygula; mevcut kalite/ses/altyazı/pencere davranışını koru.
- [x] Hedefli test ve bağımsız QA. HTTP9 + subtitle7 grup; local/headless uzun sarma geçti (ilk tanısız exit ayrıca raporlanır).
- [x] Direct aktarım yedekli kuruldu ve gerçek GUI kontrol edildi. Sonraki tampon boşalması nedeniyle kesintisizlik kabulü verilmedi.
- [x] Canlıda bulunan cold-seek2s/60s guard ve eski-child cleanup sahipliğini dar düzelt; hedefli ve bağımsız QA62PASS.
- [x] Yedekli dar masaüstü paketi ve çalışan dosya doğrulaması: ASAR10db2da6/bridge72bf060e; frontend/server/native bytes korundu. Gerçek cold seek ve ardından55örnekte cache-pause0; kısa geri sarma canlıda doğrulanamadı, otomatik IPC PASS.
- [x] docs/native-transport-20261006.md sonuç raporu; canlı örnekleme boşlukları, kullanıcı pause ve kontrol şeridi sınırı açıkça belirtildi. 0donma/fullfilm/Nuvioeşdeğerliği garantisi yok.

## Onaylı eski paket temizliği — 2026-10-07
- Kullanıcı toplam disk kullanımının azalmasını ve yapılan tampon işlerinin tamamen korunmasını istedi; eski paketlerin kalıcı silinmesini açıkça onayladı. İşleyiş/kod/config değişikliği yetkilendirilmedi.
- [x] Salt okunur boyut ve aktif yol incelemesi: 188.05GiB toplam, release178.355GiB; release dışı9.692GiB. Kurulu uygulama AppData/Local/Programs/SaliCinema'dan açılır. Android current, desktop feed/latest paketi, runtime/cache ve son oynatma tanıları korunacak.
- [x] Açık silme manifesti, reparse/absolute path/tracked file/runtime referans guardları ve korunan dosya hash başlangıcı. V2 2416hedef173.631GiB bağımsız QA PASS;27101korunan dosya ve5kurulu/nativeyedek SHA başlangıcı alındı.
- [x] Bağımsız QA sonrası yalnız onaylı eski paket dosyalarını sil; taşımak/arşiv oluşturmak yok.2416dosya173.631GiB silindi; C: gerçek boş alan173.636GiB arttı.
- [x] Korunan hashler, tampon/native kurulum yedeği, gerçek disk boşluğu ve son klasör boyutunu doğrula; kısa sonuç raporu.27101SHA+5external/176401immutablemetadata PASS;14.415766GiB kaldı. BağımsızQA deletionlog/absenttargets/criticalhash PASS;docs/storage-cleanup-20261007.md tamamlandı.
