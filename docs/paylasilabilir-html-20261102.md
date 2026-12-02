# Tek HTML arayüz demosu — 2 Kasım 2026

Çıktı: `exports/Sali-Cinema-Arayuz-Demo.html` (24.389.970 bayt, yaklaşık 24 MB). Dosya tek başına paylaşılmak ve tarayıcıda açılmak üzere hazırlandı.

Gerçek App ve mevcut bileşenler kullanıldı. Ana ekran, film/dizi, seri galerisi ve içi, yönetmen atlası, markalar, detaylar, arama, liste ve kaynak merkezi örnek verilerle gezilebilir. CSS, Outfit/JetBrains Mono fontları ve görseller dosyanın içindedir.

İhraca özel servis adaptörleri yalnız `tmp/share-html-20261102/` içinde bulunur. Production kaynakları ve kurulum değiştirilmedi. Ortam dosyaları, kişisel kayıtlar, dosya yolları ve hesap anahtarları alınmadı. Depolama bellek içindedir; gerçek oynatma ve dış bağlantılar kapalıdır.

Katalog örneklemi: 309 medya, 12 seri/53 parça, 8 yönetmen ve marka örnekleri. Yerel görseli olmayan başlıklar isimli SVG kullanır; sezon/bölüm ve kaynak örnekleri açıkça demo olarak etiketlenir. Tam katalog veya oynatma uygulaması değildir.

## Doğrulama
- İhraca özel esbuild derlemesi; full uygulama build'i yapılmadı.
- Worker: 28 hedefli offline kontrol ve JavaScript sözdizimi PASS.
- Bağımsız QA: 22 kontrol PASS; gerçek catalogStore'un altı yükleyicisi, livingInfo dönüşümleri ve DetailView kaynak arama fonksiyonu VM ortamında doğrulandı.
- İlk A24 katalog eşleştirme hatası düzeltildi ve altı katalog için regresyon eklendi.
- Dış kaynak/CSP, credential taraması ve 13 production dosyasının değişmezliği PASS.
- Browser/E2E, React DOM mount ve piksel/görsel kontrolü yapılmadı.

SHA256: `e86c7193d959bdc98299736c30cf2d439bc61ad3a1df3b6e3b4dc85153c41ee7`.
