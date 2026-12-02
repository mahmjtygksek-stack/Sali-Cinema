# Perde film serileri — 12 Ekim 2026

Onaylanan Perde tasarımı mevcut `FilmSeriesOrbitGallery` içine uygulandı. Seçili seri genişler; diğer afişler dar dikey panellerde görünür. Başlık, katalog sayısı, filtreler ve izlenme durumu gerçek veriyi kullanır.

- Ana kaynaklar: `src/components/FilmSeriesOrbitGallery.tsx`, `src/components/FilmSeriesOrbitGallery.css`.
- Mevcut App/import zinciri, seri açılışı, arama ve ortak progress servisleri korunur. Yeni paralel ekran eklenmedi.
- Sekiz/dört öğelik döngüsel pencere tüm kataloğa erişir. Footer okları seçili indeks üzerinden ilerler; klavye/Enter, focus eşleşmesi ve dokunma kaydırma korunur.
- Seçili afiş öncelikli, diğerleri küçük görsel/lazy yükleme kullanır. Hatalı afiş fallback'i koleksiyon veya kaynak değiştiğinde sıfırlanır. Azaltılmış hareket tercihi desteklenir.

Doğrulama: beş aktif kaynakla dar TypeScript `noEmit`, mevcut interface continuity testi, altı SSR durum kontrolü ve 1920/1024/320 statik görsel yerleşim kontrolü PASS. Genel build, regression veya uygulama browser/E2E testi çalıştırılmadı. Gerçek cihazda uzun gezinme performansı bu kontrollerle ölçülmüş sayılmaz.

Masaüstü paketi: yalnız mevcut galeri JS/CSS modülü hedefli derlendi; kurulu React, ikon ve filtre/progress exportları kullanıldı. Hazır ASAR `b58160b4…39583`; önceki kurulu paket `4e5ec6ef…0459`. İki entry dışında 12.426 entry ve paket gövdesi byte eşitliğinde korundu; 12 unpacked dosya doğrulandı. Paket sürümü 1.0.101 kalır.

Kurulum tamamlandı: kullanıcı uygulamayı kapattıktan sonra doğrulanmış paket yedekli atomik aktarım ile kuruldu. Kurulu ASAR ve iki asset derlenen çıktıyla eşleşiyor. Geri dönüş yedeği `resources/app.asar.backup-perde-20261012` önceki hash ile doğrulandı.

Aynı asset adlarının eski görünümü göstermemesi için yalnız Electron arayüz HTTP cache'i yenilendi. Helper sonucu: 6 local storage/cookie dosyası hash eşitliğinde korundu; BrowserWindow açılmadı, medya tamponu temizliği çağrılmadı. İlk doğrudan GUI process çağrısı sonuç alamadığı için explicit Hidden/Wait/redirect çağrısıyla bakım tamamlandı. Medya/oynatıcı, ayarlar, izlenme kayıtları ve kaynak eşleştirmeleri bu görevde değiştirilmedi.

Bağımsız son kurulum incelemesi de PASS: kurulu paket ve geri dönüş yedeği hashleri, iki asset byte eşitliği ve HTTP cache helper sonucu doğrulandı; askıda helper süreci yok. Uygulama normal açılış için kapalı bırakıldı.
