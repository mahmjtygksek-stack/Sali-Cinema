# Friends S07E15 intro düğmesi — 4 Kasım 2026

Kullanıcı aynı kaynağı açıp duraklattıktan sonra MPV named pipe üzerinden yalnız `get_property` ve backend üzerinden iki yerel GET ile teşhis yapıldı. Oynatma/seek komutu verilmedi; kaynak, kurulum ve medya tamponları değiştirilmedi.

Gerçek kaynak 1348.426 saniye, gözlenen konum 150.067 saniyedir. Dört chapter vardır: `Chapter 1` 0, `Chapter 2` 172.839, `Chapter 3` 870.912, `Chapter 4` 1280.571. Hiçbiri açık intro etiketi taşımaz. Backend `unavailable / local-audio-unavailable` döndürdü; refreshCount 0. Bu, düğme çiziminden önce intro aralığının bulunmadığını gösterir.

Mevcut sürüm açık chapter veya hazır exact-source kanıtı kullanır; gerçek ses parmak izi çıkarımı yalnız fiziksel yerel dosyalarda çalışır. Bu çevrimiçi kaynak için ses adaptörü yoktur. Dolayısıyla önceki implementasyon kullanıcının bu kullanımını kapsamamaktadır. İlk genel chapter'ın bitişini kesin intro aralığı saymak güvenli değildir; intro öncesi sahneler de bu chapter'da olabilir.

Gerekli devam işi, oynatmayı ve tamponu zorlamadan uzak kaynağa ait doğrulanmış intro aralığı üreten bir adaptördür. Sabit Friends süreleri veya altyazı boşlukları eklenmedi. Teşhis bunu düzeltmiş sayılmaz; üretim değişikliği yapılmadı.

Hafif alternatif olarak TheIntroDB v4 kamu API'si de salt okunur incelendi. Aynı bölüm için dönen sürüm grubunun medyan süresi 1343 saniye (mevcut dosyadan 5.426 saniye farklı), aday intro 134.253–170.530 saniye ve güven .535'tir. `duration_ms` tek başına tam dosya eşleşmesini kanıtlamaz; çok farklı süre sorguları da aynı grubu döndürdü. Aday bitişi mevcut chapter sınırından 2.309 saniye farklıdır. Bu düşük güvenli topluluk verisi doğrulanmış kaynak aralığı gibi uygulanmadı. İki ayrı proje olan theintrodb.org ve introdb.app karıştırılmamalıdır.

Bağımsız 13 offline kontrol, gerçek callback ve engine ile generic/boş chapter durumunda aynı reasonCode'u; açık geçerli chapter durumunda `ready` sonucunu doğruladı. Sentetik fixture süreleri gerçek bölümün intro zamanları olarak kullanılmadı. Kanıt: `tmp/intro-friends-20261104/live-diagnosis.json` ve `remote-fixture.mjs`.
