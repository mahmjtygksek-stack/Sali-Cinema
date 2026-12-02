# Addon medya hatası — 2 Kasım 2026

## Teşhis
Lost Highway / MediaFusion US 4K kaynağı film yerine ElfHosted hata ekranına yönleniyordu. Sağlayıcı `Connection expired` ve `permission_denied` bildiriyordu. Uygulamanın playlist koruması bunu genel “desteklenen doğrudan bir medya dosyası değil” mesajına çeviriyordu. Boyut veya codec kaynaklı bir hata kanıtlanmadı.

Loopback hesap kontrolünde uygulamanın kayıtlı RD anahtarı geçerli, hesap türü `free`, Premium etkinliği `false` döndü. Bu hesapla addon içindeki hesabın aynı olduğu varsayılmadı. Dış hizmet yetkisini veya üyeliği bu kod düzeltmesi yenilemez.

## Değişiklik
- `addon-registry.mjs`: yalnız tam HTTPS/default-port `slate.elfhosted.com/slate.m3u8` ve `/slate.mp4` hata adreslerini ağ isteğinden önce tanır. Doğrulanan yetki hatasına yeniden bağlanma yönlendirmesi; diğer bilinen hata ekranlarına sağlayıcı hatası verir. HTTP 422 kullanır.
- `scripts/test-addon-registry.mjs`: yönlendirme, doğrudan adres, host/path/port sınırı ve gizli bilgi yansıtmama kontrolleri.
- Sağlayıcının serbest metni, URL'leri ve anahtarları kullanıcıya aktarılmaz. Video/Range, özel ağ, DNS pinleme, playlist ve 30 saniyelik medya kontrolleri korunur.

## Doğrulama
- Node sözdizimi: PASS.
- Registry: 24 test grubu PASS.
- Source Center: 509 kontrol / 19 grup PASS.
- Bağımsız eski/yeni modül karşılaştırması: eski genel hata; yeni statik yetki mesajı ve HTTP 422. Aktif backend handler ayrıca doğrulandı.
- Canlı teşhis sınırlı başlık/yanıt incelemesidir; tam film oynatımı yapılmadı. Full build, browser/E2E ve full regression çalıştırılmadı.

## Teslim durumu
Tek modül içeren masaüstü paketi hazır. Diğer 12.427 arşiv girdisi, eski packed body ve 12 unpacked dosya aynı. Hesap, kaynak kayıtları ve medya tamponlarına dokunulmadı.

- Hazır paket SHA256: `49e37daef82db4d5bf8655db4db0f7b78e794b185a6e05fcacfb1151e10e7901`
- Kurulu baseline SHA256: `cbc3e3c23550e279b662662e436cc769a4094c1e6d244edb815abf906bc68067`
- Kullanıcı uygulamayı kapattıktan sonra yedekli atomik kurulum tamamlandı. Kurulu paket hazır paketle eşleşiyor. Geri dönüş: `C:/Users/PC/AppData/Local/Programs/SaliCinema/resources/app.asar.backup-addon-error-20261102`. Zorla kapatma veya tampon/cache temizliği yapılmadı.

Oynatmanın doğrulanması için MediaFusion içindeki debrid yetkisi yenilenmeli; kullanılan RD hesabının Premium erişimi de kontrol edilmeli. Bu adımlar tamamlanmadan kaynağın oynadığı iddia edilmez.
