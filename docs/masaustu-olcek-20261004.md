# Masaüstü arayüz ölçeği — 2026-10-04

Kullanıcının isteği: mevcut ekranı yüzde20 küçült; içerik, görsel dil ve işlevleri koru.

- `desktop/main.cjs` içindeki mevcut otomatik ekran ölçeği kullanıldı. Tabanlar `1 → 0.8`, `1.25 → 1`, `1.5 → 1.2` oldu. Yeni transform katmanı veya frontend yerleşimi eklenmedi.
- Ekran eşikleri, 180ms move/resize debounce, idempotence, IPC state bildirimi ve geçerli `SALI_DESKTOP_ZOOM` override davranışı aynı. Bu kullanıcı profilinde override tanımlı olmadığı, yalnız bu public ayar okunarak doğrulandı.
- Ana Electron penceresindeki sabit px/rem kart, düğme ve ikonlar küçülür; daha çok içerik sığar. Responsive vw/vh arka plan ve yerleşim ekranı doldurmaya devam eder. Her ekran pikselinin aynı oranda küçültüldüğü iddiası yok.
- Native video yüzeyi ve ayrı oynatıcı overlay penceresi bu page zoom'u kullanmaz. Android, frontend/CSS, kaynak sağlayıcıları, katalog ve hesap ayarları değişmedi.

## Doğrulama ve dağıtım

- Bağımsız aktif AST/mock testi:65 assertion PASS. Eşikler, yüzde20 oranı, sentetik override, pencere guard'ları, tekrar çağrı, debounce, monitör değişimi ve yayınlanan state doğrulandı. Node ve installer PowerShell syntax PASS.
- `release/desktop-ui-scale-20261004/prepare.cjs`, kurulu `1.0.101` arşivinde yalnız izinli zoom bloğunu değiştirir. Source main ile exact eşitlik ve arşivde12.427 dosyanın kapsam/hash kontrolü PASS; diğer12.426 dosya aynı.12 unpacked dosya değişmez. EXE ve sürüm metadata korunur; frontend/full build yapılmadı.
- `install.ps1` sabit/reparse olmayan hedefler, prepared/previous/staging SHA, atomik ASAR değişimi ve doğrulanmış rollback uygular. Önceki arşiv görev klasöründeki `previous-app.asar` içinde korunur.
- Yedekli kurulum exit0; uygulama aynı EXE yolundan yeniden açıldı. Diğer105 kurulum dosyası ve7 korunan profil dosyası restart öncesi aynı; önceki ve swap yedekleri hash ile doğrulandı.
- Son bağımsız kurulu QA PASS: installed/prepared/previous ASAR SHA doğru; kurulu main kaynakla birebir ve eski main'den yalnız izinli zoom bloğuyla farklı.11.705 frontend dosyasının gerçek içerik SHA'ları öncekiyle aynı. Canlı `/api/system/profile`200 / `1.0.101` / `desktop-unified`; HTTP giriş sayfası kurulu ve önceki ASAR ile birebir.

Browser/E2E/full regression veya gerçek pencere görsel kabulü çalıştırılmadı. Bu bir ölçek değişikliğidir; yeni performans garantisi verilmez.

## Ek yüzde10 küçültme

Kullanıcının devam isteğiyle mevcut ölçek ayrıca0.9 ile çarpıldı: `1.2 → 1.08`, `1 → 0.9`, `0.8 → 0.72`. Böylece ilk halinin yüzde72'si, toplam yüzde28 küçük olur. Yalnız aynı otomatik zoom bloğu değişir; explicit override ve diğer işlevler korunur. Dağıtım `release/desktop-ui-scale-extra10-20261004/` altında ayrıdır; önceki yüzde20 artefakt/yedekleri saklanır.

- Bağımsız dar75 AST/mockassertion, source/prepare Node syntax ve installerPS syntax/review PASS. Eşikler, oranlar, overrides, first-load, debounce/idempotence/monitor/state kontrol edildi. Önceki installer'dan yalnız görev/staging path ve mesaj literal'ları farklıdır.
- Yeni prepare12.427 arşiv dosyasını doğruladı,12.426 dosya ve12 unpacked dosya aynı. Full build yapılmadı.
- Yedekli installer exit0, uygulama orijinal EXE'den yeniden açıldı. Son bağımsız installed/prepared/previous ASAR SHA, installed main/source byte eşitliği ve yalnız izinli blok farkı PASS. Diğer105 install ve7 korunan profil dosyası restart öncesi aynı; yedek hash doğru. Safe profile200/1.0.101/desktop-unified ve HTTP index eski/kurulu ASAR ile birebir. Açık blocker yok; native görsel kontrol çalıştırılmadı.
