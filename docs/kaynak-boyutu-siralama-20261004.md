# Kaynak dosya boyutu sıralaması — 2026-10-04

Source Center listesi artık sağlayıcı ve kayıt türünden bağımsız olarak dosya boyutu **büyükten küçüğe** sıralanır. Pozitif, sonlu numeric `filesize` byte değeri kullanılır; eksik/geçersiz/0 boyutlar sonda, eşit boyutlar mevcut sıralarında kalır. Açıklama, dosya adı, torrent/paket toplamı ve bitrate boyut olarak yorumlanmaz. Son gönderilen BOYUT ekranı kullanıcının açıklamasıyla Nuvio'ya aittir.

## Değişiklik

- `src/services/sourceProviders.ts`: mevcut `mergeSourceSuggestions` tekilleştirmesinden sonra stabil boyut sıralaması. Giriş dizileri/kaynak nesneleri değiştirilmez; ilk gelen duplicate ve kaynak/film/bölüm kimlikleri korunur.
- `src/components/DetailView.tsx`: sonradan eklenen kişisel dosya aynı birleşime alınır. Manuel kayıtlı link alanının ön doldurması özgün grup sırasındaki tekilleştirmeden kalan kaynak üzerinden yapılır; liste sırası bu seçimi değiştirmez.
- `scripts/test-source-providers-ui.mjs`: byte sıralaması, eşit/geçersiz boyutlar, giriş/kimlik koruma ve yanıltıcı paket/açıklama alanlarını kapsayan üç fixture grubu.

Backend `compareSourcePreference`, otomatik oynatma, oynatıcı, sağlayıcı ayarları, tasarım ve masaüstü zoom davranışı değiştirilmedi. Yeni bağımlılık yok.

## Doğrulama

- `node --import tsx scripts/test-source-providers-ui.mjs`: **19 grup PASS**, bağımsız tekrar PASS.
- Aktif DetailView saved-source bloğu/personal callback'inden çıkarılan bağımsız AST/mock kontrolü: **14 assertion PASS**; boyut sırası ve manuel link ön doldurması birlikte doğrulandı.
- DetailView + kaynak servisi + mevcut web/desktop tip bildirimleri ve import zincirine yönelik TypeScript `noEmit`: PASS.
- Token'sız, dotenv yüklemeyen Vite arayüz derlemesi: PASS. Browser/E2E, full regression, Android/native build veya gerçek medya oynatması çalıştırılmadı.

## Masaüstü dağıtımı

Önceki aynı kaynak altyapısı için açık build/paketleme/yedekli kurulum yetkisiyle dar arayüz paketi hazırlandı. Sürüm 1.0.101 korunur; yalnız `dist/index.html` ve üretilen `dist/assets/*.js`/`*.css` yenilenir. 12.410 mevcut arşiv dosyası, bunların içindeki 11.688 public görsel/veri dosyası ve 12 unpacked dosya byte/hash ile korundu; 17 üretilen frontend dosyası build ile eşleşti.

İlk public dosya kopyalayan build C: diskinde ENOSPC verdi; kurulu uygulama değişmedi. Kendi yarım build klasörünü temizleme işlemi otomatik policy tarafından reddedildi. Silme tekrarlanmadı: klasör ve önceki zoom görevindeki duplicate swap yedeği D:'ye korunarak taşındı, özgün zoom yedeği yerinde kaldı. Son build `copyPublicDir:false` kullanır ve mevcut arşivdeki görselleri yeniden kopyalamadan korur.

Dağıtım yardımcıları `release/source-size-order-20261004/` içindedir. Build, hazırlanan ASAR ve doğrulanmış önceki ASAR `D:/SaliCinema/task-artifacts/source-size-order-20261004/` altında tutulur. Atomic staging/target/swap yedeği C:'de aynı volume'dadır; kurulum boş alan, reparse ve hash kontrolleri yapar. ReplaceFile kısmi hata durumunda rollback, yalnız başarı flag'ine bağlı değildir; target varlığı/hash'i kontrol edilir ve doğrulanmış eski arşiv geri yüklenir. Yeni installer'ın gerçek AST rollback/restart bloğu altı hata/başarı senaryosunda 18 bağımsız mock assertion ile PASS; gerçek kurulum/profil mutasyonu yapılmadan doğrulandı.

Yedekli kurulum tamamlandı ve uygulama orijinal EXE üzerinden yeniden açıldı. Bağımsız kurulu ASAR/hash/backend/desktop/zoom kontrolü PASS; localhost'tan sunulan index, giriş JS'i ve aktif Source Center chunk'ı yeni arşivle birebir eşleşti. Kurulum raporu **105 diğer kurulum dosyasının ve 7 profil dosyasının yeniden başlatmadan önce değişmediğini** doğruladı. Hazırlanan gerçek minified sıralama helper'ında ayrıca altı assertion PASS; Source Center dışındaki 12 JS chunk'ında yalnız hashed import/reference adları farklı, üç CSS dosyası byte olarak aynı.

Başarılı kurulumdan sonra doğrulanmış atomic swap yedeği de aynı D: artefakt dizinine `swap-backup.asar` olarak taşındı; aktif kurulu arşive dokunulmadı. C: yaklaşık 950 MB boş bırakıldı, hiçbir yedek silinmedi. Kaynak penceresi yeniden açıldığında yeni sıralama uygulanır; gerçek ekran/oynatma testi yapılmadı.

Boyutu sağlayıcının bildirmediği kaynağın gerçek boyutu bu işlemde ağdan ölçülmez; kaynağın listede kalması ve sona yerleşmesi tercih edilir. Ayrı indirme/HEAD/torrent çözme işlemi başlatılmaz.
