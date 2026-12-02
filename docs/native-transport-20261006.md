# Masaüstü aktarım ve sarma incelemesi — 2026-10-06

Memento'da ölçülen donma, GPU kare kaybından değil tamponun boşalmasından kaynaklandı. Aktarım ve uzak sarma sonrası tampon yönetimi düzeltmeleri masaüstüne yedekli kuruldu. Hedefli testler geçti; sınırlı canlı kontrolde iyileşme görüldü. Filmin tamamında kesintisizlik doğrulanmış değildir.

## Kanıt ve değişiklik

- Eski native yol, her 128 MiB okumayı 64 adet 2 MiB disk-cache bloğuna bölüyordu. Sıralı teslim blok indirmesi ve disk kaydını bekliyordu; hazır sonraki bloklar eşzamanlılık yuvalarını tutabiliyordu. Her isteğin yeni TLS bağlantısı açtığı varsayılmadı.
- Aynı dosyanın iki soğuk 64 MiB aralığında, oynatıcı kapalıyken eski cache yolu **43.51/44.26 Mbps**, mevcut kesintisiz Range relay **69.87/52.09 Mbps** ölçüldü. İkinci çiftte sıra ters çevrildi; her çiftin dönen byte hash'leri eşit. Bunlar sınırlı aktarım örnekleridir, sürdürülebilir hat hızı veya Nuvio karşılaştırması değildir.
- `server.mjs`, `resolveNativePlaybackSource`: remote native primary artık mevcut `transport=direct` localhost relay; mevcut `transport=cache` fallback olarak korunur. URL yenileme, pinned addon istemcisi, iptal ve altyazı/session bağlamı aynı zincirde kalır. Gerçek upstream adresi MPV'ye verilmez. Yerel/BDMV/Zurg yolları değişmedi.
- Canlı ilk kurulumda uzak seek zorunlu 2 saniye tamponla devam etti; 60 saniyelik seek guard sağlık ayarının yükselmesini baskıladı. `desktop/media-bridge.cjs` artık gerçek kaynak ve MPV `seekable-ranges` eşleşmesiyle hedefin RAM'de olduğunu doğrular. En az 15 saniye ileri tampon payı bulunan warm hedeflerde ve yerel dosyada 2 saniye korunur; remote cold/unknown hedef mevcut 8/16/24 saniye politikasını kullanır. Cold seek onayı sonrası sağlık yönetimi hemen devralır. Eski process/pipe/source/generation sonuçlarının yeni oynatıcıyı etkilemesi engellenir.

Kalite, codec, RAM tampon sınırı, arayüz, kaynak listesi, ses/altyazı seçimi ve önceki tek pencere/Alt+Tab düzeltmeleri korunur. Web/Android kapsam dışı. Remote native primary artık kalıcı disk cache'i ısıtmaz; MPV'nin RAM tamponu kullanılır. RAM dışında kalan uzak noktalara tekrar dönmek veri indirmeyi gerektirebilir. Disk cache fallback, web ve probe için durur.

## Hedefli doğrulamalar

- `scripts/test-native-transport-policy.mjs`: 9 grup PASS. Sürekli Range byte bütünlüğü/erken teslim, client iptali, aynı client seek değişimi, bağımsız client, geçersiz Range, süresi dolmuş URL yenileme, cache fallback/reuse, yerel/Zurg ve altyazı/source sözleşmeleri.
- `scripts/test-native-source-subtitles.cjs`: 7 grup PASS; bağımsız QA tekrar doğruladı.
- `scripts/test-playback-long-seek.mjs`: yerel HTTP ve GUI'siz MPV fixture PASS. 650 saniyelik dosyada 600 saniye ileri/60 saniye geri geçişleri yaklaşık 172–234 ms; her yönde 12 saniye devam ve sıfır buffering örneği. İlk çalıştırma tanısız exit 1 verdi; değişmeden tekrar çalıştırma geçti. Bu fixture gerçek internet kaynağının gecikmesini kanıtlamaz.
- `scripts/test-native-seek-cache-policy.mjs`: 30 grup; `scripts/test-native-buffer-policy.mjs`: 15 grup; `scripts/test-native-seek-recovery.mjs`: 17 senaryo PASS. Warm/cold/unknown ayrımı, IPC/setter sıralaması, sağlık devri, eski child kapanışı ve iptal sınırları doğrulandı. Son bridge hash'i üzerinde bağımsız QA aynı 62 kontrolü tekrar geçti.
- `scripts/test-playback-release-contract.mjs` yeni primary/fallback sözleşmesine uyarlandı; disk cache için geçersiz warm-playback iddiası çıkarıldı. Full release gate çalıştırılmadı.
- Syntax/diff kontrolleri ve bağımsız kaynak/kurulum QA geçti. Full regression, frontend/native build, Chrome/browser E2E çalıştırılmadı.

## İlk canlı kontrol: yalnız direct aktarım düzeltmesi

Aynı SELection Memento dosyası: 62.18 GB / 58 GiB, 1:53:28, HEVC 3840×1632 PQ, D3D11VA. 7 ses/16 altyazı; İngilizce DTS ses 1 ve gömülü Türkçe altyazı 15 korundu. Gerçek ses/altyazı menüleri ve Türkçe görüntü doğrulandı.

- Üç sürekli örnekleme penceresinde toplam **163.745 saniye gerçek zamana karşı 163.832 saniye oynatma**, cache-pause sıfır. Aradaki zamanlar sürekli örneklenmedi; bütün izleme için kesintisizlik iddiası yok.
- Başlangıçta örnekleyici başlangıcından ilk yeniden ilerlemeye 21.407 saniye geçti; bunun 13.160 saniyesi doğrudan cache-pause olarak gözlendi.
- Yaklaşık 10 dakika ileri sarma sonrası yeniden ilerleme UI eyleminden **3.082–4.098 saniye**, geri sarma **5.575–6.587 saniye** aralığında. Örnekleme çözünürlüğü yaklaşık 1 saniye.
- Geri sarma sonrasında 22:25 konumunda tampon boşaldı; `pause=false` ve `paused-for-cache=true` ile **en az 14.117 saniye** gerçek donma gözlendi. Sonraki örnekte toparlandı; kesin bitiş zamanı ölçülmedi. Growing cache ve sıfır decoder kaybı, wedged read/decoder hatası göstermiyor.
- 378 sayısal örnekte frame/decoder/gecikmiş kare kaybı sıfır. `cache-speed` MPV okuma hızıdır; direct yolun boş/stale relay sayaçlarından sürdürülebilir internet hızı çıkarılmadı.

Bu ilk canlı kabul, donmanın tamamen çözüldüğünü kanıtlamadı ve cold-seek düzeltmesine gerekçe oldu. Speedtest 92–93 Mbps, medya sunucusunun aynı hızı sürdüreceğini göstermez. Nuvio'da aynı film, aynı dosya ve CDN kullanıldığının kanıtı değildir.

## Son düzeltme ile canlı kontrol

Aynı Memento kaynağında 220 sayısal örnek bağımsız olarak incelendi. Kalite, donanım çözme, ses 1 / Türkçe altyazı 15 ve 7 ses / 16 altyazı sayısı korundu; tüm örneklerde frame/decoder/gecikmiş kare kaybı sıfır.

- Başlangıçta örnekleme sırasında 5 cache-pause örneği görüldü; ilk ve son bekleme örneği arasında 4.071 saniye vardı. 15:11:39.823 UTC'de ilerleme başladı. Bu, açılıştan itibaren toplam bekleme süresi değildir.
- 15:13:57 civarında yaklaşık 9 dakika ileri sarma, önceki RAM aralığı dışında gerçekleşti. 26:35 konumunda tampon beklemesi ve 16 saniyelik hedef gözlendi. Son bekleme örneği ile sonraki pencere arasında 23.967 saniye örnekleme boşluğu bulunduğundan kesin devam gecikmesi ölçülemedi.
- Uzak sarma sonrası **54.685 saniye gerçek zamana karşı 54.721 saniye oynatma** ölçüldü. Bu 55 örneğin tamamında kullanıcı pause, cache-pause ve underrun false; tampon 12.949–15.641 saniye aralığında kaldı. Bu pencere içinde yeniden donma görülmedi.
- Son `warm-back` etiketli pencere gerçekte 28:55 konumunda kullanıcı tarafından duraklatılmıştı: `pause=true`, `paused-for-cache=false`, yaklaşık 98 saniye tampon. Kısa geri sarma veya donma testi sayılmadı. Pencere yeniden etkinleştirildikten sonra kontrol şeridi görüntülenemediği için canlı kısa geri sarma doğrulaması tamamlanamadı; otomatik IPC testi geçti. Bu görevde değişmeyen pencere/overlay katmanına ayrı refactor yapılmadı.

Örnekleme boşlukları ve kullanıcı duraklatması kesintisiz oynatma süresine eklenmedi. Canlı sonuç, bütün film veya bütün kaynaklarda sıfır donma kabulü değildir.

## Kurulum ve kalan sınırlar

İlk dar kurulum 14:21:35 UTC'de yalnız `server.mjs` değiştirilerek yapıldı. ASAR `f0449eaf113c1f3db59739c1e28dfbc36a92235e48123fc8f28c26a401c5cd5c`; diğer 12,427 dosya ve 11,705 frontend dosyası byte olarak korundu. Native host değişmedi. Çalışan 1.0.101/contract 4 ve servis edilen frontend byte eşitliği doğrulandı.

Son kurulum 15:05:43 UTC'de yalnız `desktop/media-bridge.cjs` değiştirilerek yapıldı. Kurulu ASAR SHA256: `10db2da6eded481dc9f5171ee94885e11a9a279938f3481e7a1d639d4b8d61b8`; bridge: `72bf060eb97be31f63c5bc83dcfbf772e103c7b162af20d948b69f55b356f0cf`. Bağımsız QA, diğer 12,416 packed + 12 unpacked dosyanın aynı kaldığını ve ilk direct server'ın korunduğunu doğruladı. Çalışan 1.0.101/contract 4, frontend ve Source Center byte eşitliği PASS. Frontend/native yeniden build edilmedi.

Kanıtlar `D:/SaliCinema/task-artifacts/native-transport-20261006/` altında. Önceki ASAR hem `previous-app.asar` hem kurulum klasöründeki `.backup-native-transport-20261006` dosyasında checksum ile doğrulandı. URL/session/credential rapora yazılmadı.

Son paket, canlı örnekler ve önceki direct arşiv yedeği `D:/SaliCinema/task-artifacts/native-seek-20261006/` altında; kurulum klasöründe `.backup-native-seek-20261006` yedeği de korunur. Yedeklerin hash eşitliği doğrulandı.

Uygulama ve hedefli doğrulamalar tamamlandı; canlı kabul yukarıdaki ölçülen pencerelerle sınırlıdır. Cold seek, erken başlayıp yeniden donmak yerine daha fazla başlangıç tamponu bekleyebilir. Kaynak hızı uzun süre dosyanın gerektirdiği hızın altında kalırsa sonlu tampon bunu tamamen ortadan kaldıramaz. Speedtest 92–93 Mbps, RD/CDN hızının aynı olacağını göstermez; kalite otomatik düşürülmedi.
