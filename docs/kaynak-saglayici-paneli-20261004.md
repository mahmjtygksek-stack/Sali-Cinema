# Kaynak sağlayıcı paneli görünürlüğü — 2026-10-04

## Kök neden ve düzeltme

`LivingInfoView` film/bölüm kaynak ekranını `DetailView sourceCenterOnly` ile açar. Kabuk `.sali-detail-shell-mode` üzerinden `visibility:hidden` alır; eski CSS yalnız RD kaynak ve arama overlay'lerini görünür yapıyordu. Yeni sağlayıcı paneli bu overlay'lerin kardeşi olduğundan tıklama/state/render çalışsa da gizli görünürlük mirası alıyordu. `z-index` yeterliydi; sorun click veya API değildi.

`src/index.css`: mevcut `visibility:visible` istisna listesine yalnız `[data-sali-source-providers="true"]` eklendi. Gizli detay tabanı, RD/arama katmanları, input/close JavaScript'i, kaynak/hesap verileri ve panel tasarımı değiştirilmedi. `package.json`/`package-lock.json` masaüstü düzeltmesini ayırt etmek için 1.0.101'e eşitlendi.

## Hedefli doğrulama

`scripts/test-source-providers-ui.mjs` yeni kontrolü, aktif DetailView mount'unu TSX AST ile doğrular, gerçek SourceProvidersPanel'i server-render eder ve gerçek CSS'nin görünürlük mirası/selector sırasını kontrol eder. Browser, effect veya network çalıştırmaz.

- Gerçek eski CSS: önceki 15 vaka PASS, yeni vaka FAIL; sağlayıcı overlay/dialog `hidden`.
- Tek selector düzeltmesi sonrası: **16/16 PASS**, test syntax PASS. Bağımsız QA tekrarında PASS.
- Kabuk tabanı gizli; RD/arama/sağlayıcı overlay'leri ve dialog görünür; normal modun görünürlüğü korunur. Katman sırası provider1800 > RD1150.
- Token'sız Vite production frontend build PASS; ilgili metadata/CSS/test diff kontrolü PASS.

## Dağıtım

1.0.101 paketi `release/source-provider-panel-20261004/desktop/win-unpacked` altında hazırlandı ve yedekli kuruldu. Önceki aynı altyapı için kullanıcının açık build/paketleme/yedekli kurulum yetkisi devam ediyor. Önceki güvenli staging/backup/rollback installer ve bağımsız archive/runtime verifier yalnız task/sürüm literal'larıyla yeniden kullanıldı; verifier ayrıca derlenmiş CSS görünürlük istisnalarını kontrol eder.

Hazırlanan ASAR bağımsız QA PASS:13 aktif kaynak ve11.705 dist dosyası/file set birebir,43 modül referansı, sürüm1.0.101 ve mevcut APK/manifest byte eşitliği doğrulandı. Derlenmiş CSS kabuk gizli + sağlayıcı/RD/arama görünür sözleşmesi PASS. Kurulum91 staging dosyasını SHA ile doğruladı;5 korunan profil dosyası restart öncesi değişmedi. Eski1.0.100 tam kurulum `release/source-provider-panel-20261004/previous-install-1.0.100` altında korunur; kurulu EXE/ASAR hazırlananla eşleşir.

Kurulu bağımsız QA PASS: tam ASAR SHA hazırlananla aynı; localhost3210 profile `1.0.101` / `desktop-unified` / contract4, HTTP index ve referans verdiği `/assets/index-Cl46y930.css` byte'ları ASAR ile birebir. Gerçek sunulan CSS'de shell hidden + provider/RD/arama visible kontrolü PASS. Safe addon listing GET no-store/0 kayıt doğrulandı; upstream/account isteği veya mutation yapılmadı.

Public feed/NSIS, Android APK, gerçek addon/hesap yetkilendirmesi, browser/E2E ve full regression bu hata düzeltmesinin kapsamında değildir. Önceki byte/API testleri shell görünürlük mirasını kapsamıyordu; yeni regresyon bu açığı kapatır. Açık teslimat blocker'ı yok.
