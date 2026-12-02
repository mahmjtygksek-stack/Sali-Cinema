# Masaüstü oynatma donması — 2026-10-06

Memento'da ölçülen neden tamponun boşalmasıdır. Uygulamadaki üç tampon yönetimi hatası ve sunucudaki ilk blok indirme gecikmesi düzeltildi; iki modül yedekli olarak masaüstüne kuruldu. Kaynak/ağ kapasitesi sınırlaması devam ediyor; kesintisiz oynatma kabulü verilmedi.

## Teşhis

- Aynı SELection 4K HEVC/HDR dosyası 62.18 GB (58 GiB), süre 1:53:28. Başlangıç ölçümünde video ve ses toplamı yaklaşık 83 Mbps. Donanım çözme `d3d11va`; kare/decoder/gecikmiş kare kaybı sıfır.
- Önceki MPV kaydı 3:13, 5:11 ve 6:46 konumlarında sıfır tampon ve yaklaşık 17/21/34 saniye bekleme gösterdi. Kullanıcı duraklatınca tampon yaklaşık 103 saniyeye doldu.
- Aktif kaynak zaten mevcut yerel cache relay üzerinden oynuyordu. Örnek isteklerde sürekli seek/iptal veya cache bypass bulunmadı.
- Aynı soğuk 32 MiB aralıkta cache yolu 36.35 Mbps, doğrudan kaynak 50.37 Mbps ölçüldü; dönen byte hash'leri aynıydı. Bunlar sınırlı tanı örnekleridir; bağlantının sürekli hızını veya iyileşme yüzdesini kanıtlamaz.

## Değişiklikler

- `desktop/media-bridge.cjs`: sağlık örnekleri tek seferde çalışır; eski process/pipe/seek sonuçları uygulanmaz. Tampon eşiği yazıları sıralanır ve kayıtlı değer yalnız başarılı MPV yanıtından sonra güncellenir; timeout yeniden denemeyi engellemez. Seek watchdog büyüyen veya istatistiği bilinmeyen tamponu silmez; gözlem boyunca tamamen sabit kalan okumayı bir kez kurtarır.
- `server.mjs`: ön plandaki ilk blok sürerken diğer bloklar da mevcut eşzamanlılık sınırı içinde indirilmeye başlar. İlk blok için yer ayrılır; sıralı byte teslimi, ortak blok tüketicileri, seek iptali, backpressure ve arka plan davranışı korunur.
- Hedefli testler: `scripts/test-native-buffer-policy.mjs` (yeni), `scripts/test-native-seek-recovery.mjs`, `scripts/test-stream-cache-regressions.mjs`.

Kalite/codec, RAM tampon boyutları, arayüz, ses/altyazı seçimi ve önceki tek pencere/Alt+Tab düzeltmeleri değiştirilmedi. Memento'ya özel koşul yok; ilgili ortak masaüstü native oynatma ve cache yolu kullanılır. Web/Android oynatıcıları kapsam dışı.

## Doğrulama ve kurulum

- Tampon politikası 15, seek recovery 14, native controls 9, source subtitles 7 grup: **45 grup PASS**. Gerçek HTTP/cache testleri: geciken ilk blokta paralel indirme, eşzamanlılık sınırı, background sırası, client/seek/invalid-range iptali, byte bütünlüğü ve backpressure PASS.
- Bağımsız QA ve syntax kontrolleri PASS. Gerçek Windows named-pipe kontrolü, eski sağlık yazısı timeout olduğunda yeni seek'in doğru eşikle çalıştığını doğruladı. Full regression, frontend build ve browser/E2E çalıştırılmadı.
- Yalnız bridge/server ASAR içine güncellendi. Diğer 12,426 dosya, 11,705 frontend dosyası ve 12 unpacked dosya byte olarak korundu; native host değişmedi. Çalışan 1.0.101/contract 4 üzerinde servis edilen frontend ve yeni modül hash'leri doğrulandı.
- Kurulu ASAR SHA256: `5ec404bbad4887e1c208daeea7c9ca8cd28ecf9d2b466ab0123b40d7ecebf584`. Eski arşiv D: kopyası ve C: atomik değiştirme yedeğinde korunur.
- Kanıtlar: `D:/SaliCinema/task-artifacts/playback-freeze-20261006/` altında `package-report.json`, `install-report.json`, `live-report.json`, `playback-samples.json`. Tanı örnekleri kaynak URL'si, session veya credential içermez.

## Canlı sonuç ve kalan sınır

Aynı Memento dosyası yaklaşık 6:56 konumundan açıldı; gerçek görüntü, gömülü Türkçe altyazı ve ses/altyazı menüleri doğrulandı. Yaklaşık beş dakika ileri sarıldı; kullanıcı duraklatması sırasında tampon dolduktan sonra devam etti. Son altı örnekte 25.078 saniye gerçek zamanda 25.109 saniye oynatma ilerledi, tampon 77.953→73.949 saniye, kare kaybı sıfırdı. Bu kısa pencere sağlıklıdır; soğuk seek gecikmesi ölçülmedi. Kontrol sonunda film başlangıç konumuna yakın 6:52'ye geri alınıp duraklatıldı; İngilizce DTS sesi ve Türkçe altyazısı korundu.

Düzeltmeden sonraki ilk oynatma penceresinde tampon 0.584 saniyeye kadar düştü. İki örnek arasındaki 51.810 saniye gerçek zamana karşı 34.743 saniye video ilerlemesi, yaklaşık **17.067 saniye ara ilerlememe** olduğunu gösteriyor; ara durum örneklenmediğinden kesin cache-pause süresi değildir. Dolayısıyla donmanın tamamen kalktığı veya belirli oranda azaldığı söylenemez.

Kaynak teslimi uzun süre video bitrate'inin altında kalırsa sonlu tampon yine tükenir. Aynı kaliteyi koruyarak ağdan bağımsız izleme için mevcut kişisel dosya yoluyla tamamı indirilmiş dosya kullanılabilir. Kaynak otomatik değiştirilmedi veya kalite düşürülmedi. Başka filmlerde canlı kabul ve filmin tamamı boyunca kesintisizlik doğrulanmadı; ortak kod regresyonları hedefli testlerle kontrol edildi. `cache-speed` oynatıcı okuma hızı, relay son blok hızı ise tek blok ölçümüdür; ikisi sürdürülebilir origin ağ hızı olarak raporlanmamalı. Alanların anlamı için [MPV resmî kılavuzu](https://mpv.io/manual/master/) esas alındı.
