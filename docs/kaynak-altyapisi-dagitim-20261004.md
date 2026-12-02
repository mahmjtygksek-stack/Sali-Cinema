# Kaynak altyapısı dağıtımı — 2026-10-04

**Windows 1.0.100 kuruldu ve çalışan backend doğrulandı.** Yeni Source Center paneli ve addon backend'i aynı pakette teslim edildi. Önceki kurulum `release/source-infrastructure-20261004/previous-install-1.0.99` altında eksiksiz korunuyor. Mevcut hesap, kaynak ve izleme profilinin yolu değişmedi.

## Kapsam ve dosyalar

- `package.json` / `package-lock.json`: yalnız masaüstü sürümü 1.0.100 olarak eşitlendi; dependency veya Android sürümü değiştirilmedi.
- İlk kaynak uygulamasındaki `addon-registry.mjs`, `server.mjs`, Source Center ve diğer aktif masaüstü dosyaları mevcut `electron-builder.yml` kapsamıyla birlikte paketlendi; bu devamda yeni özellik/refactor yapılmadı.
- Vite build'i `envDir:false` ve boş `import.meta.env.VITE_TMDB_TOKEN` define kullanır. Böylece frontend'e yapılandırılmış token gömülmez; backend'in mevcut `desktop.env` dosyası korunur.
- `release/source-infrastructure-20261004/desktop/win-unpacked`: hazırlanan masaüstü paketi. `install.ps1`: exact path/reparse kontrolü, mevcut uninstall/resource dosyalarını koruyan staging, SHA doğrulaması, tam yedek, swap/rollback ve yeniden başlatma. `verify-package.cjs` / `package-verification.json`: bağımsız hazırlanan/kurulu paket ve loopback doğrulaması. `install-report.json`: yedekli kurulum sonucu.

## Hedefli doğrulama

| Kontrol | Sonuç |
| --- | --- |
| Token'sız Vite production frontend build | PASS, 2.126 modül. |
| `electron-builder --win --dir --publish never` | PASS; mevcut icon, native host ve FFmpeg/FFprobe kullanıldı. |
| Bağımsız hazırlanan ve kurulu ASAR kontrolü | 13 aktif kaynak + 11.705 frontend dosyası birebir, tam frontend dosya seti ve 43 modül referansı PASS. Kurulu ASAR SHA hazırlananla aynı. |
| Paket güvenlik kapsamı | `.env` / profil / veri / credential dosya adları dışarıda; frontend JWT/private-key imza taraması PASS. |
| Kurulum | 91 paket dosyası staging SHA PASS; 5 korunan profil dosyası restart öncesi değişmedi; kurulu EXE/ASAR hazırlananla eşleşti. Tam önceki kurulum yedekli. |
| Çalışan loopback 3210 | `/api/system/profile`: `1.0.100`, `desktop-unified`, contract 4. HTTP index byte'ları yeni ASAR ile aynı. `/api/addons`: güvenli public alanlar/no-store PASS; 0 kayıt. |
| Android | Tek normal `compileDebugKotlin` + `testDebugUnitTest --tests com.salicinema.app.data.SourceChoicesTest`: BUILD SUCCESSFUL; 6 test, 0 hata, 0 atlanan. MainViewModel/SourceScreen compile açığı kapandı. |
| Installer PowerShell syntax, ilgili metadata/docs diff | PASS. |

Paket/import ve kurulum path/profile/rollback sınırları çalıştırılmadan bağımsız QA tarafından incelendi. Kurulumdan sonra QA aynı archive/runtime kontrollerini tekrar geçti; açık teslimat blocker'ı yok.

## Sınırlar

- Bu, private/internal `--dir` kurulumudur; EXE metadata `1.0.100.0`, Authenticode `NotSigned`. Public imzalı NSIS veya otomatik güncelleme feed'i yayınlanmadı.
- Android kaynak kodu ve unit testi doğrulandı; yeni APK üretilmedi veya telefona kurulmadı. Masaüstündeki mevcut Android APK/manifest byte'ları aynen korundu.
- Gerçek addon eklenmedi, hesap yetkilendirilmedi veya dış kaynakla medya oynatma testi yapılmadı. Kurulu listing kontrolü yalnız safe GET'tir; browser/E2E ve full regression çalıştırılmadı.
- İlk sandbox Vite config hatasından sonra otomatik review açık build yetkisi olmadığı için işlemi reddetti. Kullanıcı sonrasında build/paket/yedekli kurulum için açık onay verdi; aynı hedefli build ve kurulum bu yetkiyle tamamlandı. Android'in geçici daemon/SDK erişim diagnostic'leri otomatik fallback/up-to-date görevlerle final başarılı sonucu engellemedi; config/dependency upgrade yapılmadı.
- Trakt, yeni debrid markaları ve plugin runtime bu devamda eklenmedi. Özellik kapsamı ve desteklenmeyen addon türleri: [kaynak altyapısı raporu](kaynak-altyapisi-20261004.md).

Kullanım: film/bölümün Source Center ekranı → **Kaynak sağlayıcıları** → manifest ekle. Kayıt henüz olmadığı için kurulum kendiliğinden üçüncü taraf sağlayıcı etkinleştirmez.
