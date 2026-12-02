# Başka PC için Windows kurulumu — 4 Kasım 2026

Güncel kurulu 1.0.101 sürümünden Windows 10/11 x64 NSIS kurulum dosyası üretildi. Mevcut PC'ye kurulmadı; çalışan uygulama, hesaplar ve medya tamponları değiştirilmedi.

## Teslim

- `exports/windows-20261104/Sali-Cinema-Setup-1.0.101-x64.exe`
- Boyut: 771.063.355 bayt; yaklaşık 771 MB / 735,34 MiB.
- Açılan uygulama yükü: 1.312.186.406 bayt; yaklaşık 1,31 GB, kullanıcı verileri/tamponlar hariç.
- SHA256: `acf9689470e8387752d92494a4b2bb49203b5ae511344277b63a2260fe7071ce`.
- Yanındaki `KURULUM-NOTLARI.txt`, yeni PC için hesap/katalog ve disk ayarlarını anlatır.

## Değişiklik ve paketleme kararı

- `desktop/main.cjs`: geçerli paket içi MPV yolu, açıkça ayarlanmış `MPV_PATH` yoksa başlatmadan önce yapılandırılır; boş ortam örneği açıklamaları güncellendi.
- `desktop/media-bridge.cjs`: açık kök ayarı → mevcut `D:\SaliCinema` → kullanıcı verisi `media-bridge` sırası. MPV'de açık yol → paketli araç → mevcut harici kurulum sırası. Otomatik tampon taşıması/silmesi yok.
- `desktop/desktop.env.example`: yeni kurulum davranışı ve araç override açıklamaları.
- `scripts/test-desktop-portability.cjs`: yalnız ilgili çevrimdışı Windows yol/başlangıç/oynatıcı doğrulamaları.
- Aktif kurulu ASAR temel alındı. 12.430 aktif kayıt korundu; yalnız yukarıdaki 3 desktop kaydı değişti, 12.427 kayıt ve 12 unpacked dosya aynı kaldı. 11.705 frontend dosyası birebir aynı. Eski append işlemlerinden kalan 2.993.398 bayt kullanılmayan gövde temiz pakete alınmadı.
- Electron, FFmpeg/FFprobe, native host ve Android aktarım APK'sı mevcut kurulumdan hash kontrolüyle alındı. MPV, upstream'in bağlantı verdiği Shinchiro 20261104 standart x86_64 derlemesidir; eski PC'deki v3 CPU gereksinimi taşınmadı. SHA256 doğrulandı, bildirim/lisans metinleri eklendi.
- Kişisel env, profil, kaynak bağları, addon anahtarları, izleme verisi, log, eski ASAR yedekleri ve medya cache klasörleri paket dışında. Frontend yeniden build edilmedi; ayrı staging üzerinden `electron-builder --prepackaged --win nsis --publish never` kullanıldı.
- Kanıt ve hazırlama betikleri `tmp/transfer-package-20261104/` içinde. Başarılı doğrulama sonrası yalnız bu görevin `win-unpacked` ve `payload-extracted` kopyalarını kaldırma komutu, mutlak yol/containment kontrollerine rağmen otomatik güvenlik denetimi tarafından çalıştırılmadan reddedildi. Yaklaşık 2,62 GB geçici doğrulama kopyası yerinde kaldı; kurulum dosyası etkilenmedi. Kullanıcı medya tamponu hedeflenmedi.

## Doğrulama

- Worker 13 hedefli offline vaka ve 3 CJS syntax kontrolü: PASS.
- Bağımsız QA 4 ek vaka: gerçek config yazıcısı ve direct native spawn, Unicode/boşluklu kullanıcı yolu, açık ayar önceliği, yazılamayan eski kökün açık hata davranışı: PASS.
- Bağımsız arşiv QA: tüm aktif içerik ve integrity blokları, frontend/unpacked dosyalar, dosya allowlist ve kişisel veri yokluğu: PASS.
- İzole Electron 43.2.0 oturumunda paketli gerçek ASAR backend başlatıldı; HTML/JS HTTP 200, hesaplar boş, FFmpeg ile sentetik video üretimi, FFprobe okuma ve paket MPV ile 3 kare çözme: PASS. BrowserWindow/tray/login kaydı oluşturulmadı.
- NSIS çalıştırılmadan iç payload açıldı; CRC testi ve 101 dosyanın staging ile boyut/SHA256 karşılaştırması: PASS. Builder'ın eklediği `resources/elevate.exe` bu sayıya dahildir.
- Kurulu ASAR halen `b31a6cc0371df0356d344ebfe6f8a40a7fd4d607db6808deb2342fc40d47fdf9`.
- İlk test harness'inde saltokunur `resourcesPath` ataması düzeltilerek test tekrarlandı. Builder config yolu mutlak yapıldı. SFX payload'ı 7za doğrudan gördüğü için doğrulayıcı nested-7z varsayımından düzeltildi; üretim kodu bu araç hataları için değiştirilmedi.

## Kullanım sınırları

Yeni PC'de kendi `TMDB_TOKEN` bilgisi `%APPDATA%\sali-cinema\desktop.env` içine yazılıp uygulama yeniden başlatılmalı; debrid ve addonlar mevcut Kaynak Merkezi'nden kurulmalıdır. Eski PC dosya yolları aktarılmaz. Zurg/rclone/WinFsp tabanlı Z: arşivi ayrıca yapılandırılır; doğrudan kaynak ve kişisel dosya oynatımı için gerekmez. Mevcut fakat yazılamayan D: kökü varsa açık `SALI_MEDIA_BRIDGE_ROOT` ayarı gerekir.

Installer Authenticode imzası taşımıyor; mevcut kopyada da imza yoktu. Windows indirme/kurulum uyarısı gösterebilir. Yeni fiziksel PC'de installer UI ve ekran kartıyla tam film oynatma henüz denenmedi; browser/E2E/full regression çalıştırılmadı. Bu paket ertelenen uzak kaynak Skip Intro tespitini genişletmez.

MPV/FFmpeg lisans ve kaynak provenance bağlantıları pakette bulunur; kamuya açık yeniden dağıtım için tüm statik bağımlılıkların eşleşen kaynak/bildirim kapsamı sertifikalandırılmadı. Bu kişisel taşıma paketi için yapılan teknik doğrulama böyle bir sertifika değildir.
