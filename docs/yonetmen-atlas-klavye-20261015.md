# Yönetmen filmografisi klavye düzeltmesi — 2026-10-15

Yönetmen ekranı bütün filmleri tek yatay Atlas üzerinde gösterirken App klavye modeli film listesini arşivdeki sütun sayısına göre parçalara bölüyordu. Bu yüzden Kubrick’in 13 filminde sağ yön tuşu ilk altı filmden sonra duruyordu. Fare/dönem seçimiyle sonraki filmlere gidilince Enter ve listeye ekleme de görünen seçimle eşleşmeyebiliyordu.

## Değişiklik

- `src/App.tsx`: yönetmen filmografisi tam `filteredMovies` listesini tek odak satırı olarak kullanır. Mevcut global sağ/sol, Enter ve W işleyicileri aynı mutlak indeksi görür; yukarı/aşağı gizli grid satırına geçmez.
- Arşiv sütun sayısı değişince çalışan odak dönüşümü yalnız yönetmen Atlas’ını atlar. Pencere boyutu değiştiğinde seçili film korunur. İlgili memo/effect bağımlılıklarına `selectedDirector` eklendi.
- Atlas component’i, tasarım/CSS, diğer gridler ve oynatma sistemi değişmedi.

## Hedefli doğrulama

- `node scripts/test-director-atlas-navigation.cjs`: **18/18 PASS**. Test gerçek App AST’sinden filtre/model, klavye closure’ı, seçim ve resize effect’ini çıkarır. 2/4/5/6 sütun, 13 filmin tamamı, ilk/son sınırı, Enter/W, fare/dönem seçimi, yukarı/aşağı, boş/tek sonuç, arama yazımı, Escape/geri, sidebar/modal ve diğer grid davranışları kapsanır.
- Aynı script `--source tmp/director-nav-20261015/baseline/App.tsx --expect-regression` ile **üç eski hatayı doğruladı**: sağda index 5 sınırı, index 12’de Enter/W eşleşmemesi ve resize sonrası index 12’nin gizli row 3/col 0’a dönüşmesi.
- Bağımsız QA, test sözdizimi, App AST ve dar diff kontrolü PASS. Production farkı yalnız üç App bloğudur.
- Browser/E2E, tam proje typecheck ve full regression çalıştırılmadı. Mevcut yönetmen galerisine dönüşte sabit 6 sütun kullanımı ayrı bir responsive risktir; bu görevde değiştirilmedi.

## Masaüstü teslimi

Desteklenen Vite/Rollup frontend derlemesiyle yalnız ana JS modülü hazırlandı ve yedekli masaüstü kurulumu tamamlandı. Baseline kurulu ana modülü byte düzeyinde yeniden üretti; yeni girdi farkı yalnız App.tsx. CSS ve kurulu 17 export/import sözleşmesi korundu. Bağımsız paket QA ve kurulum sonrası kontrolünde diğer 12.427 girdi, packed veri gövdesi ve 12 unpacked dosya aynı.

- Yeni kurulu ASAR: `cbc3e3c23550e279b662662e436cc769a4094c1e6d244edb815abf906bc68067`.
- Rollback: `resources/app.asar.backup-director-nav-20261015`, SHA-256 `14abf48368242a3b6bb83bcdf2241d25d7f83ed8253160a98f6f3db2708ba8bb`.
- Kurulum yardımcıları/raporları: `tmp/director-nav-20261015/delivery/`. `verify-contract.cjs` ve `verify-package.cjs` prepared/installed PASS; süreç kontrolü ve atomik değiştirme kullanıldı. Çalışan uygulama zorla kapatılmadı.
- Yalnız HTTP arayüz cache'i yenilendi; altı storage/cookie dosyasının hash'i aynı. Medya tamponuna dokunulmadı. Normal uygulama açılışı kullanıcıya bırakıldı; canlı UI/E2E doğrulaması yapılmadı.
