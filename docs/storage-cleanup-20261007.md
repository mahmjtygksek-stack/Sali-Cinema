# Eski paket temizliği — 2026-10-07

Kullanıcı eski paketleri kalıcı silerek toplam disk kullanımını azaltmayı onayladı; tampon, oynatıcı ve mevcut işleyişin korunmasını özellikle istedi.

## Sonuç

- Proje klasörü **188,05 GiB → 14,42 GiB** oldu. Windows özellikler ekranı bu birimi GB olarak gösterir.
- Yalnız `release/` altındaki doğrulanmış **2.416 eski paket dosyası**, toplam **186.434.710.052 bayt / 173,63 GiB**, silindi.
- C: kullanılabilir alanı **12.329.848.832 → 198.769.684.480 bayt** arttı; gözlenen kazanım **173,64 GiB**. Sistem arka plan işlemleri nedeniyle dosya toplamından yaklaşık 5 MB farklıdır.
- Paketler başka diske taşınmadı veya yeniden arşivlenmedi. D: üzerinde yalnız yaklaşık 70 MB manifest, dosya envanteri ve doğrulama kaydı oluşturuldu; toplam depolama da yaklaşık 173,6 GiB azaldı.

## Kapsam ve korunanlar

Eski setup/portable/APK/ASAR kopyaları ile paket metadata'sı doğrulanan 27 eski Electron dağıtımının motor binary'leri, 14 eski kısmi kurulumun exe kopyaları ve 48 eski ASAR eşinin belirli unpacked binary'leri temizlendi. Recursive klasör silme yapılmadı; her dosya sabit liste, mutlak yol, reparse, tracked dosya, boyut ve tarih kontrollerinden geçti.

Kaynak kodu, arayüz, ayarlar, kişisel kaynaklar, kataloglar, modeller, ana `node_modules`, `dist`, `public`, `data`, `.git` ve Android kaynakları değişmedi. `release/android/current`, `release/desktop/win-unpacked`, mevcut desktop feed/1.0.87 paketleri, araçlar ve son oynatma tanıları korundu. `D:/SaliCinema` tampon/cache/player/config/data/update depolarına ve Electron kullanıcı verisine dokunulmadı. Kurulu uygulama ve son native seek geri dönüş yedeği korundu.

## Hedefli doğrulama

- Bağımsız QA: manifest sınırları, sabit paket kökleri, korunan yollar ve 2.970 dosya/üst dizin kontrolünde hata yok; release içinden çalışan süreç yok.
- Silinen 2.416 dosyanın tamamı manifestle eşleşti ve son kontrolde yoktu.
- Silinmeyen **176.401 dosyada** boyut/tarih karşılaştırması geçti; üç değişebilir plan dosyası hariç tutuldu. Doğrulama anında kalan toplam dosya sayısı 176.404'tü; yeni sonuç raporu daha sonra eklendi.
- **27.101 korunan dosyanın SHA-256 değeri ve 5 kurulu uygulama/native/yedek kanıtı aynı kaldı.** Kurulu ASAR `10db2da6…`, native host `ea3fac74…`, son geri dönüş ASAR'ı `f0449eaf…` olarak korundu.
- Son kontrol `pass=true`, `changes=[]`. Kaynak değişikliği, test, build, yeniden kurulum veya oynatma işlemi yapılmadı.
- Bağımsız son QA, silme günlüğü/hedeflerin yokluğu ile beş dış ve on kritik kaynak/feed hash'ini yeniden doğruladı; hata yok.

Audit: `D:/SaliCinema/task-artifacts/storage-cleanup-20261007/` içindeki `delete-manifest-v2.json`, `protected-before-v2.json`, `delete-result-v2.json`, `verification-v2.json`. Manifest SHA-256: `1fa560c08b0623d8cb7b5c90714603c87d62d8cc49be65ec80cd42ab44306015`.

İlk fingerprint denemesi, audit helper'daki yanlış hatırlanan `prepared-app.asar` yolu nedeniyle silmeden önce durdu. Gerçek `native-seek-20261006/app.asar` metadata ile bulunup yalnız helper yolu düzeltildi; sonraki fingerprint ve temizlik geçti. Repo desktop feed'inin 1.0.87, kurulu uygulamanın 1.0.101 olması önceden mevcut durumdur; bu görevde feed değiştirilmedi.
